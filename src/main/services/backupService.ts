import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { BackupRecordDTO } from '../../shared/types';
import { PosDatabase, compactDateKey, nowIso } from '../db/connection';
import { PosAppError } from '../utils/errors';

interface BackupRow {
  id: number;
  file_path: string;
  backup_type: 'auto' | 'manual' | 'pre_restore';
  file_size_bytes: number;
  checksum_sha256: string;
  created_by: number | null;
  created_by_name: string | null;
  created_at: string;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function sqlStringLiteral(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

export class BackupService {
  public readonly defaultBackupDir: string;

  constructor(private readonly db: PosDatabase, backupDir?: string) {
    this.defaultBackupDir = backupDir ?? path.join(path.dirname(db.dbPath), 'backups');
    try {
      fs.mkdirSync(this.defaultBackupDir, { recursive: true });
    } catch (err) {
      throw new PosAppError(
        'storage',
        'Failed to initialize local backup directory.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  listBackups(): BackupRecordDTO[] {
    const rows = this.db.raw
      .prepare(
        `SELECT b.*, u.full_name AS created_by_name
         FROM backup_history b
         LEFT JOIN users u ON u.id = b.created_by
         ORDER BY b.id DESC
         LIMIT 50`
      )
      .all() as unknown as BackupRow[];

    return rows.map((r) => ({
      id: r.id,
      filePath: r.file_path,
      backupType: r.backup_type,
      fileSizeBytes: r.file_size_bytes,
      checksumSha256: r.checksum_sha256,
      createdBy: r.created_by,
      createdByName: r.created_by_name,
      createdAt: r.created_at
    }));
  }

  private verifyBackupIntegrity(backupFilePath: string): void {
    if (!fs.existsSync(backupFilePath)) {
      throw new PosAppError('storage', 'Backup file does not exist.');
    }
    const stat = fs.statSync(backupFilePath);
    if (stat.size === 0) {
      throw new PosAppError('storage', 'Backup file is empty and cannot be used.');
    }

    let checkDb: DatabaseSync | null = null;
    try {
      checkDb = new DatabaseSync(backupFilePath, { readOnly: true });
      const integrity = checkDb.prepare('PRAGMA integrity_check').get() as
        | { integrity_check: string }
        | undefined;
      if (!integrity || integrity.integrity_check !== 'ok') {
        throw new PosAppError('database', 'Backup file failed SQLite integrity verification.');
      }

      const requiredTables = ['restaurant_settings', 'users', 'orders', 'payments', 'menu_items'];
      for (const tbl of requiredTables) {
        const exists = checkDb
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
          .get(tbl);
        if (!exists) {
          throw new PosAppError(
            'database',
            `Backup file is incomplete: missing required table "${tbl}".`
          );
        }
      }
    } catch (err) {
      if (err instanceof PosAppError) throw err;
      throw new PosAppError(
        'database',
        'Backup file is corrupted or not a valid POS database.',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      try {
        checkDb?.close();
      } catch {
        // ignore
      }
    }
  }

  createBackup(input: {
    backupType: 'auto' | 'manual' | 'pre_restore';
    destinationPath?: string;
    actingUserId?: number | null;
  }): BackupRecordDTO {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const targetPath =
      input.destinationPath ??
      path.join(this.defaultBackupDir, `pos-backup-${input.backupType}-${stamp}.sqlite`);

    try {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }

      // VACUUM INTO creates an atomic, consistent standalone SQLite snapshot
      this.db.raw.exec(`VACUUM INTO ${sqlStringLiteral(targetPath)};`);
      this.verifyBackupIntegrity(targetPath);

      const stat = fs.statSync(targetPath);
      const checksum = sha256File(targetPath);
      const now = nowIso();

      const info = this.db.raw
        .prepare(
          `INSERT INTO backup_history (
            file_path, backup_type, file_size_bytes, checksum_sha256, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(targetPath, input.backupType, stat.size, checksum, input.actingUserId ?? null, now);

      return this.listBackups().find((b) => b.id === Number(info.lastInsertRowid))!;
    } catch (err) {
      if (err instanceof PosAppError) throw err;
      throw new PosAppError(
        'storage',
        'Failed to create local database backup.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  ensureDailyAutoBackup(): BackupRecordDTO | null {
    const todayPrefix = compactDateKey();
    const todayIsoPrefix = `${todayPrefix.slice(0, 4)}-${todayPrefix.slice(4, 6)}-${todayPrefix.slice(6, 8)}`;
    const existingToday = this.db.raw
      .prepare(
        "SELECT id FROM backup_history WHERE backup_type = 'auto' AND substr(created_at, 1, 10) = ? LIMIT 1"
      )
      .get(todayIsoPrefix);

    if (existingToday) return null;

    const created = this.createBackup({ backupType: 'auto', actingUserId: null });

    // Retain the 10 most recent auto-backups to keep local storage tidy
    const autoRows = this.db.raw
      .prepare("SELECT id, file_path FROM backup_history WHERE backup_type = 'auto' ORDER BY id DESC")
      .all() as Array<{ id: number; file_path: string }>;
    for (const stale of autoRows.slice(10)) {
      try {
        if (fs.existsSync(stale.file_path)) fs.unlinkSync(stale.file_path);
        this.db.raw.prepare('DELETE FROM backup_history WHERE id = ?').run(stale.id);
      } catch {
        // non-fatal cleanup error
      }
    }

    return created;
  }

  restoreBackup(input: { backupFilePath: string; actingUserId: number }): void {
    // 1. Validate backup file BEFORE touching the live database
    this.verifyBackupIntegrity(input.backupFilePath);

    // 2. Create a safety pre-restore snapshot so nothing is ever lost
    this.createBackup({
      backupType: 'pre_restore',
      actingUserId: input.actingUserId
    });

    // 3. Close live DB, replace main file & clear WAL/SHM sidecars, then reopen
    try {
      this.db.close();
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${this.db.dbPath}${suffix}`;
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      }
      fs.copyFileSync(input.backupFilePath, this.db.dbPath);
      this.db.reopenAfterRestore();
    } catch (err) {
      try {
        this.db.reopenAfterRestore();
      } catch {
        // ignore secondary error
      }
      throw new PosAppError(
        'storage',
        'Failed to restore database from backup file.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }
}

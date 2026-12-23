import type { BackupRecordDTO } from '../../../../../shared/types';
import { sha256Hex } from '../crypto';
import { AndroidDatabase, compactDateKey, nowIso } from '../database';
import { PosAppError } from '../errors';
import {
  readAppTextFile,
  saveAndShareBinaryFile,
  uint8ToBase64,
  writeAppTextFile
} from '../fileHelper';

const BACKUP_TABLES = [
  'restaurant_settings',
  'app_secrets',
  'users',
  'restaurant_tables',
  'menu_categories',
  'menu_items',
  'menu_item_sizes',
  'menu_item_addons',
  'order_sequences',
  'orders',
  'order_items',
  'bills',
  'payments',
  'cash_sessions',
  'backup_history'
] as const;

const REQUIRED_TABLES = ['restaurant_settings', 'users', 'orders', 'payments', 'menu_items'] as const;

interface BackupPayload {
  format: 'restaurant-pos-android-backup-v1';
  createdAt: string;
  checksumSha256: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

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

function sqlIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

export class AndroidBackupService {
  constructor(private readonly db: AndroidDatabase) {}

  async listBackups(): Promise<BackupRecordDTO[]> {
    const rows = await this.db.queryAll<BackupRow>(
      `SELECT b.*, u.full_name AS created_by_name
       FROM backup_history b
       LEFT JOIN users u ON u.id = b.created_by
       ORDER BY b.id DESC
       LIMIT 50`
    );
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

  private async buildBackupJson(): Promise<{ json: string; checksum: string; byteLength: number }> {
    const tables: Record<string, Array<Record<string, unknown>>> = {};
    for (const table of BACKUP_TABLES) {
      tables[table] = await this.db.queryAll<Record<string, unknown>>(
        `SELECT * FROM ${sqlIdent(table)}`
      );
    }
    const createdAt = nowIso();
    const tablesJson = JSON.stringify(tables);
    const checksum = await sha256Hex(tablesJson);
    const payload: BackupPayload = {
      format: 'restaurant-pos-android-backup-v1',
      createdAt,
      checksumSha256: checksum,
      tables
    };
    const json = JSON.stringify(payload, null, 2);
    const byteLength = new TextEncoder().encode(json).byteLength;
    return { json, checksum, byteLength };
  }

  async createBackup(input: {
    backupType: 'auto' | 'manual' | 'pre_restore';
    actingUserId?: number | null;
    shareExternally?: boolean;
  }): Promise<BackupRecordDTO> {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const relPath = `backups/pos-backup-${input.backupType}-${stamp}.posbackup.json`;

    const { json, checksum, byteLength } = await this.buildBackupJson();
    await writeAppTextFile(relPath, json);

    if (input.shareExternally) {
      const base64Data = uint8ToBase64(new TextEncoder().encode(json));
      await saveAndShareBinaryFile({
        fileName: `restaurant-pos-backup-${compactDateKey()}.posbackup.json`,
        base64Data,
        title: 'Restaurant POS Backup'
      });
    }

    const now = nowIso();
    const info = await this.db.run(
      `INSERT INTO backup_history (
        file_path, backup_type, file_size_bytes, checksum_sha256, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [relPath, input.backupType, byteLength, checksum, input.actingUserId ?? null, now]
    );

    const list = await this.listBackups();
    return list.find((b) => b.id === info.lastId)!;
  }

  async ensureDailyAutoBackup(): Promise<BackupRecordDTO | null> {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const existing = await this.db.queryOne<{ id: number }>(
      "SELECT id FROM backup_history WHERE backup_type = 'auto' AND created_at LIKE ? LIMIT 1",
      [`${todayPrefix}%`]
    );
    if (existing) return null;
    return this.createBackup({ backupType: 'auto' });
  }

  private async validatePayload(rawJson: string): Promise<BackupPayload> {
    let parsed: BackupPayload;
    try {
      parsed = JSON.parse(rawJson) as BackupPayload;
    } catch {
      throw new PosAppError('storage', 'Selected file is not valid JSON backup data.');
    }

    if (!parsed || parsed.format !== 'restaurant-pos-android-backup-v1' || !parsed.tables) {
      throw new PosAppError('database', 'Backup file format is unrecognized or incompatible.');
    }

    for (const req of REQUIRED_TABLES) {
      if (!Array.isArray(parsed.tables[req])) {
        throw new PosAppError('database', `Backup file is incomplete: missing "${req}" table.`);
      }
    }

    const computed = await sha256Hex(JSON.stringify(parsed.tables));
    if (computed !== parsed.checksumSha256) {
      throw new PosAppError('database', 'Backup checksum verification failed. File may be corrupted.');
    }
    return parsed;
  }

  async restoreFromJsonContent(rawJson: string, actingUserId: number): Promise<boolean> {
    const payload = await this.validatePayload(rawJson);

    // Safety pre-restore backup before touching live tables
    await this.createBackup({
      backupType: 'pre_restore',
      actingUserId
    });

    await this.db.runInTransaction(async () => {
      await this.db.execute('PRAGMA foreign_keys = OFF;');
      try {
        for (const table of [...BACKUP_TABLES].reverse()) {
          await this.db.run(`DELETE FROM ${sqlIdent(table)}`);
        }

        for (const table of BACKUP_TABLES) {
          const rows = payload.tables[table];
          if (!Array.isArray(rows) || rows.length === 0) continue;

          for (const row of rows) {
            const cols = Object.keys(row);
            if (cols.length === 0) continue;
            const colList = cols.map(sqlIdent).join(', ');
            const placeholders = cols.map(() => '?').join(', ');
            const values = cols.map((c) => row[c] ?? null);
            await this.db.run(
              `INSERT INTO ${sqlIdent(table)} (${colList}) VALUES (${placeholders})`,
              values
            );
          }
        }
      } finally {
        await this.db.execute('PRAGMA foreign_keys = ON;');
      }
    });

    return true;
  }

  async restoreFromStoredPath(backupFilePath: string, actingUserId: number): Promise<boolean> {
    const content = await readAppTextFile(backupFilePath);
    return this.restoreFromJsonContent(content, actingUserId);
  }
}

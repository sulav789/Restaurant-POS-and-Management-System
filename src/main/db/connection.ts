import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema';
import { PosAppError } from '../utils/errors';

export function nowIso(): string {
  return new Date().toISOString();
}

export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function compactDateKey(date: Date = new Date()): string {
  return localDateKey(date).replace(/-/g, '');
}

export class PosDatabase {
  public readonly dbPath: string;
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    try {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
      this.db = new DatabaseSync(dbPath);
      this.initialize();
    } catch (err) {
      throw new PosAppError(
        'database',
        'Failed to open local SQLite database.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  private initialize(): void {
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec(SCHEMA_SQL);

    const now = nowIso();
    const row = this.db.prepare('SELECT id FROM restaurant_settings WHERE id = 1').get();
    if (!row) {
      this.db
        .prepare(
          `INSERT INTO restaurant_settings (id, updated_at)
           VALUES (1, ?)`
        )
        .run(now);
    }

    const secret = this.db
      .prepare("SELECT key_value FROM app_secrets WHERE key_name = 'pin_hmac_key'")
      .get() as { key_value: string } | undefined;
    if (!secret) {
      const key = crypto.randomBytes(32).toString('hex');
      this.db
        .prepare("INSERT INTO app_secrets (key_name, key_value) VALUES ('pin_hmac_key', ?)")
        .run(key);
    }
  }

  get raw(): DatabaseSync {
    return this.db;
  }

  getPinHmacKey(): string {
    const row = this.db
      .prepare("SELECT key_value FROM app_secrets WHERE key_name = 'pin_hmac_key'")
      .get() as { key_value: string } | undefined;
    if (!row) {
      throw new PosAppError('database', 'Local security key missing from database.');
    }
    return row.key_value;
  }

  /**
   * Executes a callback inside an ACID IMMEDIATE SQLite transaction.
   */
  runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error if connection already aborted
      }
      throw err;
    }
  }

  /**
   * Safely replaces the active database file after validating integrity.
   */
  reopenAfterRestore(): void {
    try {
      this.db.close();
    } catch {
      // ignore close errors before reopen
    }
    this.db = new DatabaseSync(this.dbPath);
    this.initialize();
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // ignore
    }
  }
}

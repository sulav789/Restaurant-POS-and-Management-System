import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { SCHEMA_SQL } from '../../../../shared/schema';
import { randomHex } from './crypto';
import { PosAppError } from './errors';

const DB_NAME = 'restaurant_pos_android';
const DB_VERSION = 1;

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

export interface RunResult {
  changes: number;
  lastId: number;
}

export class AndroidDatabase {
  private readonly sqlite: SQLiteConnection;
  private db: SQLiteDBConnection | null = null;
  private lockChain: Promise<void> = Promise.resolve();
  private inTx = false;

  constructor() {
    this.sqlite = new SQLiteConnection(CapacitorSQLite);
  }

  async init(): Promise<void> {
    if (this.db) return;
    try {
      const ret = await this.sqlite.checkConnectionsConsistency();
      const isConn = (await this.sqlite.isConnection(DB_NAME, false)).result;
      if (ret.result && isConn) {
        this.db = await this.sqlite.retrieveConnection(DB_NAME, false);
      } else {
        this.db = await this.sqlite.createConnection(
          DB_NAME,
          false,
          'no-encryption',
          DB_VERSION,
          false
        );
      }
      await this.db.open();
      await this.initializeSchema();
    } catch (err) {
      throw new PosAppError(
        'database',
        'Failed to open local Android SQLite database.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  private async initializeSchema(): Promise<void> {
    const conn = this.requireConn();
    await conn.execute('PRAGMA foreign_keys = ON;', false);
    await conn.execute(SCHEMA_SQL, false);
    await conn.execute(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );`,
      false
    );

    const mig = await this.queryOne<{ version: number }>(
      'SELECT version FROM schema_migrations WHERE version = ?',
      [DB_VERSION]
    );
    if (!mig) {
      await this.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [
        DB_VERSION,
        nowIso()
      ]);
    }

    const row = await this.queryOne<{ id: number }>(
      'SELECT id FROM restaurant_settings WHERE id = 1'
    );
    if (!row) {
      await this.run('INSERT INTO restaurant_settings (id, updated_at) VALUES (1, ?)', [nowIso()]);
    }

    const secret = await this.queryOne<{ key_value: string }>(
      "SELECT key_value FROM app_secrets WHERE key_name = 'pin_hmac_key'"
    );
    if (!secret) {
      await this.run("INSERT INTO app_secrets (key_name, key_value) VALUES ('pin_hmac_key', ?)", [
        randomHex(32)
      ]);
    }
  }

  private requireConn(): SQLiteDBConnection {
    if (!this.db) {
      throw new PosAppError('database', 'Android SQLite database is not initialized.');
    }
    return this.db;
  }

  async queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const conn = this.requireConn();
    const res = await conn.query(sql, params as never[]);
    return (res.values ?? []) as T[];
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | undefined> {
    const rows = await this.queryAll<T>(sql, params);
    return rows[0];
  }

  async run(sql: string, params: unknown[] = []): Promise<RunResult> {
    const conn = this.requireConn();
    const res = await conn.run(sql, params as never[], !this.inTx);
    return {
      changes: Number(res.changes?.changes ?? 0),
      lastId: Number(res.changes?.lastId ?? 0)
    };
  }

  async execute(sql: string): Promise<void> {
    const conn = this.requireConn();
    await conn.execute(sql, !this.inTx);
  }

  async getPinHmacKey(): Promise<string> {
    const row = await this.queryOne<{ key_value: string }>(
      "SELECT key_value FROM app_secrets WHERE key_name = 'pin_hmac_key'"
    );
    if (!row) {
      throw new PosAppError('database', 'Local security key missing from database.');
    }
    return row.key_value;
  }

  /**
   * Serializes write transactions with a Promise mutex so concurrent async calls
   * never interleave BEGIN/COMMIT on the single SQLite connection.
   */
  async runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.lockChain;
    this.lockChain = new Promise<void>((resolve) => {
      release = resolve;
    });

    await prev;
    const conn = this.requireConn();
    this.inTx = true;
    await conn.execute('BEGIN IMMEDIATE;', false);
    try {
      const result = await fn();
      await conn.execute('COMMIT;', false);
      return result;
    } catch (err) {
      try {
        await conn.execute('ROLLBACK;', false);
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      this.inTx = false;
      release();
    }
  }

  async close(): Promise<void> {
    if (this.db) {
      try {
        await this.sqlite.closeConnection(DB_NAME, false);
      } catch {
        // ignore
      }
      this.db = null;
    }
  }
}

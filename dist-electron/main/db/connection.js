"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PosDatabase = void 0;
exports.nowIso = nowIso;
exports.localDateKey = localDateKey;
exports.compactDateKey = compactDateKey;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_sqlite_1 = require("node:sqlite");
const schema_1 = require("./schema");
const errors_1 = require("../utils/errors");
function nowIso() {
    return new Date().toISOString();
}
function localDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}
function compactDateKey(date = new Date()) {
    return localDateKey(date).replace(/-/g, '');
}
class PosDatabase {
    dbPath;
    db;
    constructor(dbPath) {
        this.dbPath = dbPath;
        try {
            const dir = node_path_1.default.dirname(dbPath);
            node_fs_1.default.mkdirSync(dir, { recursive: true });
            this.db = new node_sqlite_1.DatabaseSync(dbPath);
            this.initialize();
        }
        catch (err) {
            throw new errors_1.PosAppError('database', 'Failed to open local SQLite database.', err instanceof Error ? err.message : String(err));
        }
    }
    initialize() {
        this.db.exec('PRAGMA journal_mode = WAL;');
        this.db.exec('PRAGMA foreign_keys = ON;');
        this.db.exec('PRAGMA busy_timeout = 5000;');
        this.db.exec(schema_1.SCHEMA_SQL);
        const now = nowIso();
        const row = this.db.prepare('SELECT id FROM restaurant_settings WHERE id = 1').get();
        if (!row) {
            this.db
                .prepare(`INSERT INTO restaurant_settings (id, updated_at)
           VALUES (1, ?)`)
                .run(now);
        }
        const secret = this.db
            .prepare("SELECT key_value FROM app_secrets WHERE key_name = 'pin_hmac_key'")
            .get();
        if (!secret) {
            const key = node_crypto_1.default.randomBytes(32).toString('hex');
            this.db
                .prepare("INSERT INTO app_secrets (key_name, key_value) VALUES ('pin_hmac_key', ?)")
                .run(key);
        }
    }
    get raw() {
        return this.db;
    }
    getPinHmacKey() {
        const row = this.db
            .prepare("SELECT key_value FROM app_secrets WHERE key_name = 'pin_hmac_key'")
            .get();
        if (!row) {
            throw new errors_1.PosAppError('database', 'Local security key missing from database.');
        }
        return row.key_value;
    }
    /**
     * Executes a callback inside an ACID IMMEDIATE SQLite transaction.
     */
    runInTransaction(fn) {
        this.db.exec('BEGIN IMMEDIATE;');
        try {
            const result = fn();
            this.db.exec('COMMIT;');
            return result;
        }
        catch (err) {
            try {
                this.db.exec('ROLLBACK;');
            }
            catch {
                // ignore rollback error if connection already aborted
            }
            throw err;
        }
    }
    /**
     * Safely replaces the active database file after validating integrity.
     */
    reopenAfterRestore() {
        try {
            this.db.close();
        }
        catch {
            // ignore close errors before reopen
        }
        this.db = new node_sqlite_1.DatabaseSync(this.dbPath);
        this.initialize();
    }
    close() {
        try {
            this.db.close();
        }
        catch {
            // ignore
        }
    }
}
exports.PosDatabase = PosDatabase;
//# sourceMappingURL=connection.js.map
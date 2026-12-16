"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BackupService = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_sqlite_1 = require("node:sqlite");
const connection_1 = require("../db/connection");
const errors_1 = require("../utils/errors");
function sha256File(filePath) {
    const hash = node_crypto_1.default.createHash('sha256');
    hash.update(node_fs_1.default.readFileSync(filePath));
    return hash.digest('hex');
}
function sqlStringLiteral(val) {
    return `'${val.replace(/'/g, "''")}'`;
}
class BackupService {
    db;
    defaultBackupDir;
    constructor(db, backupDir) {
        this.db = db;
        this.defaultBackupDir = backupDir ?? node_path_1.default.join(node_path_1.default.dirname(db.dbPath), 'backups');
        try {
            node_fs_1.default.mkdirSync(this.defaultBackupDir, { recursive: true });
        }
        catch (err) {
            throw new errors_1.PosAppError('storage', 'Failed to initialize local backup directory.', err instanceof Error ? err.message : String(err));
        }
    }
    listBackups() {
        const rows = this.db.raw
            .prepare(`SELECT b.*, u.full_name AS created_by_name
         FROM backup_history b
         LEFT JOIN users u ON u.id = b.created_by
         ORDER BY b.id DESC
         LIMIT 50`)
            .all();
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
    verifyBackupIntegrity(backupFilePath) {
        if (!node_fs_1.default.existsSync(backupFilePath)) {
            throw new errors_1.PosAppError('storage', 'Backup file does not exist.');
        }
        const stat = node_fs_1.default.statSync(backupFilePath);
        if (stat.size === 0) {
            throw new errors_1.PosAppError('storage', 'Backup file is empty and cannot be used.');
        }
        let checkDb = null;
        try {
            checkDb = new node_sqlite_1.DatabaseSync(backupFilePath, { readOnly: true });
            const integrity = checkDb.prepare('PRAGMA integrity_check').get();
            if (!integrity || integrity.integrity_check !== 'ok') {
                throw new errors_1.PosAppError('database', 'Backup file failed SQLite integrity verification.');
            }
            const requiredTables = ['restaurant_settings', 'users', 'orders', 'payments', 'menu_items'];
            for (const tbl of requiredTables) {
                const exists = checkDb
                    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
                    .get(tbl);
                if (!exists) {
                    throw new errors_1.PosAppError('database', `Backup file is incomplete: missing required table "${tbl}".`);
                }
            }
        }
        catch (err) {
            if (err instanceof errors_1.PosAppError)
                throw err;
            throw new errors_1.PosAppError('database', 'Backup file is corrupted or not a valid POS database.', err instanceof Error ? err.message : String(err));
        }
        finally {
            try {
                checkDb?.close();
            }
            catch {
                // ignore
            }
        }
    }
    createBackup(input) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const targetPath = input.destinationPath ??
            node_path_1.default.join(this.defaultBackupDir, `pos-backup-${input.backupType}-${stamp}.sqlite`);
        try {
            node_fs_1.default.mkdirSync(node_path_1.default.dirname(targetPath), { recursive: true });
            if (node_fs_1.default.existsSync(targetPath)) {
                node_fs_1.default.unlinkSync(targetPath);
            }
            // VACUUM INTO creates an atomic, consistent standalone SQLite snapshot
            this.db.raw.exec(`VACUUM INTO ${sqlStringLiteral(targetPath)};`);
            this.verifyBackupIntegrity(targetPath);
            const stat = node_fs_1.default.statSync(targetPath);
            const checksum = sha256File(targetPath);
            const now = (0, connection_1.nowIso)();
            const info = this.db.raw
                .prepare(`INSERT INTO backup_history (
            file_path, backup_type, file_size_bytes, checksum_sha256, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)`)
                .run(targetPath, input.backupType, stat.size, checksum, input.actingUserId ?? null, now);
            return this.listBackups().find((b) => b.id === Number(info.lastInsertRowid));
        }
        catch (err) {
            if (err instanceof errors_1.PosAppError)
                throw err;
            throw new errors_1.PosAppError('storage', 'Failed to create local database backup.', err instanceof Error ? err.message : String(err));
        }
    }
    ensureDailyAutoBackup() {
        const todayPrefix = (0, connection_1.compactDateKey)();
        const todayIsoPrefix = `${todayPrefix.slice(0, 4)}-${todayPrefix.slice(4, 6)}-${todayPrefix.slice(6, 8)}`;
        const existingToday = this.db.raw
            .prepare("SELECT id FROM backup_history WHERE backup_type = 'auto' AND substr(created_at, 1, 10) = ? LIMIT 1")
            .get(todayIsoPrefix);
        if (existingToday)
            return null;
        const created = this.createBackup({ backupType: 'auto', actingUserId: null });
        // Retain the 10 most recent auto-backups to keep local storage tidy
        const autoRows = this.db.raw
            .prepare("SELECT id, file_path FROM backup_history WHERE backup_type = 'auto' ORDER BY id DESC")
            .all();
        for (const stale of autoRows.slice(10)) {
            try {
                if (node_fs_1.default.existsSync(stale.file_path))
                    node_fs_1.default.unlinkSync(stale.file_path);
                this.db.raw.prepare('DELETE FROM backup_history WHERE id = ?').run(stale.id);
            }
            catch {
                // non-fatal cleanup error
            }
        }
        return created;
    }
    restoreBackup(input) {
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
                if (node_fs_1.default.existsSync(sidecar)) {
                    node_fs_1.default.unlinkSync(sidecar);
                }
            }
            node_fs_1.default.copyFileSync(input.backupFilePath, this.db.dbPath);
            this.db.reopenAfterRestore();
        }
        catch (err) {
            try {
                this.db.reopenAfterRestore();
            }
            catch {
                // ignore secondary error
            }
            throw new errors_1.PosAppError('storage', 'Failed to restore database from backup file.', err instanceof Error ? err.message : String(err));
        }
    }
}
exports.BackupService = BackupService;
//# sourceMappingURL=backupService.js.map
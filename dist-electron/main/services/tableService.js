"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TableService = void 0;
const connection_1 = require("../db/connection");
const errors_1 = require("../utils/errors");
class TableService {
    db;
    constructor(db) {
        this.db = db;
    }
    listTables() {
        const rows = this.db.raw
            .prepare(`SELECT t.id, t.table_number, t.table_name, t.status, t.sort_order,
                (SELECT COUNT(*) FROM orders o
                 WHERE o.table_id = t.id
                   AND o.status != 'cancelled'
                   AND NOT (o.status = 'completed' AND o.payment_status = 'paid')) AS active_order_count,
                (SELECT o.order_number FROM orders o
                 WHERE o.table_id = t.id
                   AND o.status != 'cancelled'
                   AND NOT (o.status = 'completed' AND o.payment_status = 'paid')
                 ORDER BY o.id DESC LIMIT 1) AS active_order_number,
                (SELECT COALESCE(SUM(o.total_amount), 0) FROM orders o
                 WHERE o.table_id = t.id
                   AND o.status != 'cancelled'
                   AND NOT (o.status = 'completed' AND o.payment_status = 'paid')) AS active_order_total
         FROM restaurant_tables t
         ORDER BY t.sort_order ASC, t.table_number ASC`)
            .all();
        return rows.map((r) => ({
            id: r.id,
            tableNumber: r.table_number,
            tableName: r.table_name,
            status: r.active_order_count > 0 ? 'occupied' : r.status,
            sortOrder: r.sort_order,
            activeOrderCount: r.active_order_count,
            activeOrderNumber: r.active_order_number,
            activeOrderTotal: r.active_order_count > 0 ? Number(r.active_order_total ?? 0) : null
        }));
    }
    createTable(input) {
        const tableName = input.tableName.trim();
        if (!tableName) {
            throw new errors_1.PosAppError('application', 'Table name is required.');
        }
        return this.db.runInTransaction(() => {
            const nextNum = input.tableNumber ??
                (this.db.raw
                    .prepare('SELECT COALESCE(MAX(table_number), 0) + 1 as n FROM restaurant_tables')
                    .get().n);
            if (!Number.isInteger(nextNum) || nextNum < 1) {
                throw new errors_1.PosAppError('application', 'Table number must be a positive integer.');
            }
            const duplicate = this.db.raw
                .prepare('SELECT id FROM restaurant_tables WHERE table_number = ?')
                .get(nextNum);
            if (duplicate) {
                throw new errors_1.PosAppError('application', `Table number ${nextNum} already exists.`);
            }
            const now = (0, connection_1.nowIso)();
            const info = this.db.raw
                .prepare(`INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
           VALUES (?, ?, 'available', ?, ?, ?)`)
                .run(nextNum, tableName, nextNum, now, now);
            const id = Number(info.lastInsertRowid);
            return {
                id,
                tableNumber: nextNum,
                tableName,
                status: 'available',
                sortOrder: nextNum,
                activeOrderCount: 0,
                activeOrderNumber: null,
                activeOrderTotal: null
            };
        });
    }
    updateTable(input) {
        return this.db.runInTransaction(() => {
            const existing = this.db.raw
                .prepare('SELECT * FROM restaurant_tables WHERE id = ?')
                .get(input.id);
            if (!existing) {
                throw new errors_1.PosAppError('application', 'Table not found.');
            }
            const nextNumber = input.tableNumber ?? existing.table_number;
            if (!Number.isInteger(nextNumber) || nextNumber < 1) {
                throw new errors_1.PosAppError('application', 'Table number must be a positive integer.');
            }
            if (nextNumber !== existing.table_number) {
                const dup = this.db.raw
                    .prepare('SELECT id FROM restaurant_tables WHERE table_number = ? AND id != ?')
                    .get(nextNumber, input.id);
                if (dup) {
                    throw new errors_1.PosAppError('application', `Table number ${nextNumber} already exists.`);
                }
            }
            const nextName = input.tableName !== undefined ? input.tableName.trim() : existing.table_name;
            if (!nextName) {
                throw new errors_1.PosAppError('application', 'Table name cannot be empty.');
            }
            const activeCount = this.db.raw
                .prepare(`SELECT COUNT(*) as cnt FROM orders
             WHERE table_id = ?
               AND status != 'cancelled'
               AND NOT (status = 'completed' AND payment_status = 'paid')`)
                .get(input.id).cnt;
            let nextStatus = input.status ?? existing.status;
            if (activeCount > 0 && nextStatus !== 'occupied') {
                throw new errors_1.PosAppError('application', 'Cannot mark an occupied table as available or reserved while it has active orders.');
            }
            this.db.raw
                .prepare(`UPDATE restaurant_tables
           SET table_number = ?, table_name = ?, status = ?, sort_order = ?, updated_at = ?
           WHERE id = ?`)
                .run(nextNumber, nextName, nextStatus, nextNumber, (0, connection_1.nowIso)(), input.id);
            const updated = this.listTables().find((t) => t.id === input.id);
            if (!updated)
                throw new errors_1.PosAppError('database', 'Failed to load updated table.');
            return updated;
        });
    }
    deleteTable(id) {
        this.db.runInTransaction(() => {
            const existing = this.db.raw
                .prepare('SELECT id FROM restaurant_tables WHERE id = ?')
                .get(id);
            if (!existing) {
                throw new errors_1.PosAppError('application', 'Table not found.');
            }
            const activeCount = this.db.raw
                .prepare(`SELECT COUNT(*) as cnt FROM orders
             WHERE table_id = ?
               AND status != 'cancelled'
               AND NOT (status = 'completed' AND payment_status = 'paid')`)
                .get(id).cnt;
            if (activeCount > 0) {
                throw new errors_1.PosAppError('application', 'Cannot delete a table that currently has active orders.');
            }
            this.db.raw.prepare('DELETE FROM restaurant_tables WHERE id = ?').run(id);
        });
    }
    configureTableCount(targetCount) {
        if (!Number.isInteger(targetCount) || targetCount < 0 || targetCount > 200) {
            throw new errors_1.PosAppError('application', 'Total number of tables must be an integer between 0 and 200.');
        }
        this.db.runInTransaction(() => {
            const currentTables = this.db.raw
                .prepare('SELECT id, table_number FROM restaurant_tables ORDER BY table_number ASC')
                .all();
            if (targetCount > currentTables.length) {
                const toAdd = targetCount - currentTables.length;
                let nextNum = currentTables.length > 0
                    ? currentTables[currentTables.length - 1].table_number + 1
                    : 1;
                const now = (0, connection_1.nowIso)();
                const ins = this.db.raw.prepare(`INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
           VALUES (?, ?, 'available', ?, ?, ?)`);
                for (let i = 0; i < toAdd; i++) {
                    ins.run(nextNum, `Table ${nextNum}`, nextNum, now, now);
                    nextNum++;
                }
            }
            else if (targetCount < currentTables.length) {
                const removeCount = currentTables.length - targetCount;
                const candidates = currentTables.slice(-removeCount).reverse();
                for (const t of candidates) {
                    const activeCount = this.db.raw
                        .prepare(`SELECT COUNT(*) as cnt FROM orders
                 WHERE table_id = ?
                   AND status != 'cancelled'
                   AND NOT (status = 'completed' AND payment_status = 'paid')`)
                        .get(t.id).cnt;
                    if (activeCount > 0) {
                        throw new errors_1.PosAppError('application', `Cannot reduce table count: Table #${t.table_number} currently has active orders.`);
                    }
                    this.db.raw.prepare('DELETE FROM restaurant_tables WHERE id = ?').run(t.id);
                }
            }
        });
        return this.listTables();
    }
    syncTableOccupancy(tableId) {
        if (!tableId)
            return;
        const activeCount = this.db.raw
            .prepare(`SELECT COUNT(*) as cnt FROM orders
           WHERE table_id = ?
             AND status != 'cancelled'
             AND NOT (status = 'completed' AND payment_status = 'paid')`)
            .get(tableId).cnt;
        const row = this.db.raw
            .prepare('SELECT status FROM restaurant_tables WHERE id = ?')
            .get(tableId);
        if (!row)
            return;
        const nextStatus = activeCount > 0 ? 'occupied' : 'available';
        if (row.status !== nextStatus) {
            this.db.raw
                .prepare('UPDATE restaurant_tables SET status = ?, updated_at = ? WHERE id = ?')
                .run(nextStatus, (0, connection_1.nowIso)(), tableId);
        }
    }
}
exports.TableService = TableService;
//# sourceMappingURL=tableService.js.map
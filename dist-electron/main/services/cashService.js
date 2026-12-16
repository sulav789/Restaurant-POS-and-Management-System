"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CashService = void 0;
const calculations_1 = require("../../shared/calculations");
const connection_1 = require("../db/connection");
const errors_1 = require("../utils/errors");
class CashService {
    db;
    constructor(db) {
        this.db = db;
    }
    getCashSalesSince(openedAt, closedAt) {
        const sql = closedAt
            ? `SELECT COALESCE(SUM(p.amount), 0) AS total
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.payment_method = 'cash' AND o.status != 'cancelled'
           AND p.paid_at >= ? AND p.paid_at <= ?`
            : `SELECT COALESCE(SUM(p.amount), 0) AS total
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.payment_method = 'cash' AND o.status != 'cancelled'
           AND p.paid_at >= ?`;
        const row = (closedAt
            ? this.db.raw.prepare(sql).get(openedAt, closedAt)
            : this.db.raw.prepare(sql).get(openedAt));
        return (0, calculations_1.roundMoney)(Number(row.total));
    }
    toDto(row) {
        const recordedCashSales = this.getCashSalesSince(row.opened_at, row.closed_at);
        const expectedCashBalance = row.status === 'open'
            ? (0, calculations_1.roundMoney)(Number(row.opening_balance) + recordedCashSales)
            : (0, calculations_1.roundMoney)(Number(row.expected_cash_balance));
        return {
            id: row.id,
            sessionDate: row.session_date,
            openingBalance: (0, calculations_1.roundMoney)(Number(row.opening_balance)),
            recordedCashSales,
            expectedCashBalance,
            closingBalance: row.closing_balance !== null ? (0, calculations_1.roundMoney)(Number(row.closing_balance)) : null,
            variance: row.variance !== null ? (0, calculations_1.roundMoney)(Number(row.variance)) : null,
            notes: row.notes,
            status: row.status,
            openedBy: row.opened_by,
            openedByName: row.opened_by_name,
            closedBy: row.closed_by,
            closedByName: row.closed_by_name,
            openedAt: row.opened_at,
            closedAt: row.closed_at
        };
    }
    listCashSessions() {
        const rows = this.db.raw
            .prepare(`SELECT c.*, uo.full_name AS opened_by_name, uc.full_name AS closed_by_name
         FROM cash_sessions c
         JOIN users uo ON uo.id = c.opened_by
         LEFT JOIN users uc ON uc.id = c.closed_by
         ORDER BY c.id DESC
         LIMIT 60`)
            .all();
        return rows.map((r) => this.toDto(r));
    }
    getActiveCashSession() {
        const row = this.db.raw
            .prepare(`SELECT c.*, uo.full_name AS opened_by_name, uc.full_name AS closed_by_name
         FROM cash_sessions c
         JOIN users uo ON uo.id = c.opened_by
         LEFT JOIN users uc ON uc.id = c.closed_by
         WHERE c.status = 'open'
         ORDER BY c.id DESC
         LIMIT 1`)
            .get();
        return row ? this.toDto(row) : null;
    }
    openCashSession(input) {
        const opening = Number(input.openingBalance);
        if (Number.isNaN(opening) || opening < 0) {
            throw new errors_1.PosAppError('application', 'Opening cash balance must be NPR 0 or greater.');
        }
        const id = this.db.runInTransaction(() => {
            const openExisting = this.db.raw
                .prepare("SELECT id FROM cash_sessions WHERE status = 'open' LIMIT 1")
                .get();
            if (openExisting) {
                throw new errors_1.PosAppError('application', 'An open cash balance session is already active. Please close it first.');
            }
            const now = (0, connection_1.nowIso)();
            const info = this.db.raw
                .prepare(`INSERT INTO cash_sessions (
            session_date, opening_balance, expected_cash_balance, notes, status, opened_by, opened_at
          ) VALUES (?, ?, ?, ?, 'open', ?, ?)`)
                .run((0, connection_1.localDateKey)(), (0, calculations_1.roundMoney)(opening), (0, calculations_1.roundMoney)(opening), (input.notes ?? '').trim(), input.actingUserId, now);
            return Number(info.lastInsertRowid);
        });
        return this.listCashSessions().find((s) => s.id === id);
    }
    closeCashSession(input) {
        const closing = Number(input.closingBalance);
        if (Number.isNaN(closing) || closing < 0) {
            throw new errors_1.PosAppError('application', 'Closing cash balance must be NPR 0 or greater.');
        }
        this.db.runInTransaction(() => {
            const row = this.db.raw
                .prepare('SELECT * FROM cash_sessions WHERE id = ?')
                .get(input.sessionId);
            if (!row) {
                throw new errors_1.PosAppError('application', 'Cash session not found.');
            }
            if (row.status !== 'open') {
                throw new errors_1.PosAppError('application', 'This cash session is already closed.');
            }
            const now = (0, connection_1.nowIso)();
            const cashSales = this.getCashSalesSince(row.opened_at, now);
            const expected = (0, calculations_1.roundMoney)(Number(row.opening_balance) + cashSales);
            const actualClosing = (0, calculations_1.roundMoney)(closing);
            const variance = (0, calculations_1.roundMoney)(actualClosing - expected);
            const mergedNotes = input.notes?.trim() ? input.notes.trim() : row.notes;
            this.db.raw
                .prepare(`UPDATE cash_sessions
           SET expected_cash_balance = ?, closing_balance = ?, variance = ?,
               notes = ?, status = 'closed', closed_by = ?, closed_at = ?
           WHERE id = ?`)
                .run(expected, actualClosing, variance, mergedNotes, input.actingUserId, now, input.sessionId);
        });
        return this.listCashSessions().find((s) => s.id === input.sessionId);
    }
}
exports.CashService = CashService;
//# sourceMappingURL=cashService.js.map
import type { CashSessionDTO } from '../../../../../shared/types';
import { roundMoney } from '../../../../../shared/calculations';
import { AndroidDatabase, localDateKey, nowIso } from '../database';
import { PosAppError } from '../errors';

interface CashRow {
  id: number;
  session_date: string;
  opening_balance: number;
  expected_cash_balance: number;
  closing_balance: number | null;
  variance: number | null;
  notes: string;
  status: 'open' | 'closed';
  opened_by: number;
  opened_by_name: string;
  closed_by: number | null;
  closed_by_name: string | null;
  opened_at: string;
  closed_at: string | null;
}

export class AndroidCashService {
  constructor(private readonly db: AndroidDatabase) {}

  private async getCashSalesSince(openedAt: string, closedAt?: string | null): Promise<number> {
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

    const row = closedAt
      ? await this.db.queryOne<{ total: number }>(sql, [openedAt, closedAt])
      : await this.db.queryOne<{ total: number }>(sql, [openedAt]);
    return roundMoney(Number(row?.total ?? 0));
  }

  private async toDto(row: CashRow): Promise<CashSessionDTO> {
    const recordedCashSales = await this.getCashSalesSince(row.opened_at, row.closed_at);
    const expectedCashBalance =
      row.status === 'open'
        ? roundMoney(Number(row.opening_balance) + recordedCashSales)
        : roundMoney(Number(row.expected_cash_balance));

    return {
      id: row.id,
      sessionDate: row.session_date,
      openingBalance: roundMoney(Number(row.opening_balance)),
      recordedCashSales,
      expectedCashBalance,
      closingBalance: row.closing_balance !== null ? roundMoney(Number(row.closing_balance)) : null,
      variance: row.variance !== null ? roundMoney(Number(row.variance)) : null,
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

  async listCashSessions(): Promise<CashSessionDTO[]> {
    const rows = await this.db.queryAll<CashRow>(
      `SELECT c.*, uo.full_name AS opened_by_name, uc.full_name AS closed_by_name
       FROM cash_sessions c
       JOIN users uo ON uo.id = c.opened_by
       LEFT JOIN users uc ON uc.id = c.closed_by
       ORDER BY c.id DESC
       LIMIT 60`
    );
    return Promise.all(rows.map((r) => this.toDto(r)));
  }

  async getActiveCashSession(): Promise<CashSessionDTO | null> {
    const row = await this.db.queryOne<CashRow>(
      `SELECT c.*, uo.full_name AS opened_by_name, uc.full_name AS closed_by_name
       FROM cash_sessions c
       JOIN users uo ON uo.id = c.opened_by
       LEFT JOIN users uc ON uc.id = c.closed_by
       WHERE c.status = 'open'
       ORDER BY c.id DESC
       LIMIT 1`
    );
    return row ? this.toDto(row) : null;
  }

  async openCashSession(input: {
    openingBalance: number;
    notes?: string;
    actingUserId: number;
  }): Promise<CashSessionDTO> {
    const opening = Number(input.openingBalance);
    if (Number.isNaN(opening) || opening < 0) {
      throw new PosAppError('application', 'Opening cash balance must be NPR 0 or greater.');
    }

    const id = await this.db.runInTransaction(async () => {
      const openExisting = await this.db.queryOne<{ id: number }>(
        "SELECT id FROM cash_sessions WHERE status = 'open' LIMIT 1"
      );
      if (openExisting) {
        throw new PosAppError(
          'application',
          'An open cash balance session is already active. Please close it first.'
        );
      }

      const now = nowIso();
      const info = await this.db.run(
        `INSERT INTO cash_sessions (
          session_date, opening_balance, expected_cash_balance, notes, status, opened_by, opened_at
        ) VALUES (?, ?, ?, ?, 'open', ?, ?)`,
        [
          localDateKey(),
          roundMoney(opening),
          roundMoney(opening),
          (input.notes ?? '').trim(),
          input.actingUserId,
          now
        ]
      );
      return info.lastId;
    });

    const list = await this.listCashSessions();
    return list.find((s) => s.id === id)!;
  }

  async closeCashSession(input: {
    sessionId: number;
    closingBalance: number;
    notes?: string;
    actingUserId: number;
  }): Promise<CashSessionDTO> {
    const closing = Number(input.closingBalance);
    if (Number.isNaN(closing) || closing < 0) {
      throw new PosAppError('application', 'Closing cash balance must be NPR 0 or greater.');
    }

    await this.db.runInTransaction(async () => {
      const row = await this.db.queryOne<{
        id: number;
        opening_balance: number;
        opened_at: string;
        status: string;
        notes: string;
      }>('SELECT id, opening_balance, opened_at, status, notes FROM cash_sessions WHERE id = ?', [
        input.sessionId
      ]);

      if (!row) {
        throw new PosAppError('application', 'Cash session not found.');
      }
      if (row.status !== 'open') {
        throw new PosAppError('application', 'This cash session is already closed.');
      }

      const now = nowIso();
      const cashSales = await this.getCashSalesSince(row.opened_at, now);
      const expected = roundMoney(Number(row.opening_balance) + cashSales);
      const actualClosing = roundMoney(closing);
      const variance = roundMoney(actualClosing - expected);
      const mergedNotes = input.notes?.trim() ? input.notes.trim() : row.notes;

      await this.db.run(
        `UPDATE cash_sessions
         SET expected_cash_balance = ?, closing_balance = ?, variance = ?,
             notes = ?, status = 'closed', closed_by = ?, closed_at = ?
         WHERE id = ?`,
        [expected, actualClosing, variance, mergedNotes, input.actingUserId, now, input.sessionId]
      );
    });

    const list = await this.listCashSessions();
    return list.find((s) => s.id === input.sessionId)!;
  }
}

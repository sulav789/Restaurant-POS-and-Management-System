import type { TableDTO, TableStatus } from '../../shared/types';
import { PosDatabase, nowIso } from '../db/connection';
import { PosAppError } from '../utils/errors';

interface TableRow {
  id: number;
  table_number: number;
  table_name: string;
  status: TableStatus;
  sort_order: number;
  active_order_count: number;
  active_order_number: string | null;
  active_order_total: number | null;
}

export class TableService {
  constructor(private readonly db: PosDatabase) {}

  listTables(): TableDTO[] {
    const rows = this.db.raw
      .prepare(
        `SELECT t.id, t.table_number, t.table_name, t.status, t.sort_order,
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
         ORDER BY t.sort_order ASC, t.table_number ASC`
      )
      .all() as unknown as TableRow[];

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

  createTable(input: { tableNumber?: number; tableName: string }): TableDTO {
    const tableName = input.tableName.trim();
    if (!tableName) {
      throw new PosAppError('application', 'Table name is required.');
    }

    return this.db.runInTransaction(() => {
      const nextNum =
        input.tableNumber ??
        ((
          this.db.raw
            .prepare('SELECT COALESCE(MAX(table_number), 0) + 1 as n FROM restaurant_tables')
            .get() as { n: number }
        ).n);

      if (!Number.isInteger(nextNum) || nextNum < 1) {
        throw new PosAppError('application', 'Table number must be a positive integer.');
      }

      const duplicate = this.db.raw
        .prepare('SELECT id FROM restaurant_tables WHERE table_number = ?')
        .get(nextNum);
      if (duplicate) {
        throw new PosAppError('application', `Table number ${nextNum} already exists.`);
      }

      const now = nowIso();
      const info = this.db.raw
        .prepare(
          `INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
           VALUES (?, ?, 'available', ?, ?, ?)`
        )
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

  updateTable(input: {
    id: number;
    tableNumber?: number;
    tableName?: string;
    status?: TableStatus;
  }): TableDTO {
    return this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT * FROM restaurant_tables WHERE id = ?')
        .get(input.id) as
        | { id: number; table_number: number; table_name: string; status: TableStatus; sort_order: number }
        | undefined;
      if (!existing) {
        throw new PosAppError('application', 'Table not found.');
      }

      const nextNumber = input.tableNumber ?? existing.table_number;
      if (!Number.isInteger(nextNumber) || nextNumber < 1) {
        throw new PosAppError('application', 'Table number must be a positive integer.');
      }
      if (nextNumber !== existing.table_number) {
        const dup = this.db.raw
          .prepare('SELECT id FROM restaurant_tables WHERE table_number = ? AND id != ?')
          .get(nextNumber, input.id);
        if (dup) {
          throw new PosAppError('application', `Table number ${nextNumber} already exists.`);
        }
      }

      const nextName =
        input.tableName !== undefined ? input.tableName.trim() : existing.table_name;
      if (!nextName) {
        throw new PosAppError('application', 'Table name cannot be empty.');
      }

      const activeCount = (
        this.db.raw
          .prepare(
            `SELECT COUNT(*) as cnt FROM orders
             WHERE table_id = ?
               AND status != 'cancelled'
               AND NOT (status = 'completed' AND payment_status = 'paid')`
          )
          .get(input.id) as { cnt: number }
      ).cnt;

      let nextStatus = input.status ?? existing.status;
      if (activeCount > 0 && nextStatus !== 'occupied') {
        throw new PosAppError(
          'application',
          'Cannot mark an occupied table as available or reserved while it has active orders.'
        );
      }

      this.db.raw
        .prepare(
          `UPDATE restaurant_tables
           SET table_number = ?, table_name = ?, status = ?, sort_order = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(nextNumber, nextName, nextStatus, nextNumber, nowIso(), input.id);

      const updated = this.listTables().find((t) => t.id === input.id);
      if (!updated) throw new PosAppError('database', 'Failed to load updated table.');
      return updated;
    });
  }

  deleteTable(id: number): void {
    this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT id FROM restaurant_tables WHERE id = ?')
        .get(id);
      if (!existing) {
        throw new PosAppError('application', 'Table not found.');
      }
      const activeCount = (
        this.db.raw
          .prepare(
            `SELECT COUNT(*) as cnt FROM orders
             WHERE table_id = ?
               AND status != 'cancelled'
               AND NOT (status = 'completed' AND payment_status = 'paid')`
          )
          .get(id) as { cnt: number }
      ).cnt;
      if (activeCount > 0) {
        throw new PosAppError(
          'application',
          'Cannot delete a table that currently has active orders.'
        );
      }
      this.db.raw.prepare('DELETE FROM restaurant_tables WHERE id = ?').run(id);
    });
  }

  configureTableCount(targetCount: number): TableDTO[] {
    if (!Number.isInteger(targetCount) || targetCount < 0 || targetCount > 200) {
      throw new PosAppError(
        'application',
        'Total number of tables must be an integer between 0 and 200.'
      );
    }

    this.db.runInTransaction(() => {
      const currentTables = this.db.raw
        .prepare('SELECT id, table_number FROM restaurant_tables ORDER BY table_number ASC')
        .all() as Array<{ id: number; table_number: number }>;

      if (targetCount > currentTables.length) {
        const toAdd = targetCount - currentTables.length;
        let nextNum =
          currentTables.length > 0
            ? currentTables[currentTables.length - 1].table_number + 1
            : 1;
        const now = nowIso();
        const ins = this.db.raw.prepare(
          `INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
           VALUES (?, ?, 'available', ?, ?, ?)`
        );
        for (let i = 0; i < toAdd; i++) {
          ins.run(nextNum, `Table ${nextNum}`, nextNum, now, now);
          nextNum++;
        }
      } else if (targetCount < currentTables.length) {
        const removeCount = currentTables.length - targetCount;
        const candidates = currentTables.slice(-removeCount).reverse();
        for (const t of candidates) {
          const activeCount = (
            this.db.raw
              .prepare(
                `SELECT COUNT(*) as cnt FROM orders
                 WHERE table_id = ?
                   AND status != 'cancelled'
                   AND NOT (status = 'completed' AND payment_status = 'paid')`
              )
              .get(t.id) as { cnt: number }
          ).cnt;
          if (activeCount > 0) {
            throw new PosAppError(
              'application',
              `Cannot reduce table count: Table #${t.table_number} currently has active orders.`
            );
          }
          this.db.raw.prepare('DELETE FROM restaurant_tables WHERE id = ?').run(t.id);
        }
      }
    });

    return this.listTables();
  }

  syncTableOccupancy(tableId: number | null): void {
    if (!tableId) return;
    const activeCount = (
      this.db.raw
        .prepare(
          `SELECT COUNT(*) as cnt FROM orders
           WHERE table_id = ?
             AND status != 'cancelled'
             AND NOT (status = 'completed' AND payment_status = 'paid')`
        )
        .get(tableId) as { cnt: number }
    ).cnt;
    const row = this.db.raw
      .prepare('SELECT status FROM restaurant_tables WHERE id = ?')
      .get(tableId) as { status: TableStatus } | undefined;
    if (!row) return;

    const nextStatus: TableStatus = activeCount > 0 ? 'occupied' : 'available';
    if (row.status !== nextStatus) {
      this.db.raw
        .prepare('UPDATE restaurant_tables SET status = ?, updated_at = ? WHERE id = ?')
        .run(nextStatus, nowIso(), tableId);
    }
  }
}

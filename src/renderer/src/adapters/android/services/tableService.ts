import type { TableDTO, TableStatus } from '../../../../../shared/types';
import { AndroidDatabase, nowIso } from '../database';
import { PosAppError } from '../errors';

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

export class AndroidTableService {
  constructor(private readonly db: AndroidDatabase) {}

  async listTables(): Promise<TableDTO[]> {
    const rows = await this.db.queryAll<TableRow>(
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
    );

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

  async createTable(input: { tableNumber?: number; tableName: string }): Promise<TableDTO> {
    const tableName = input.tableName.trim();
    if (!tableName) {
      throw new PosAppError('application', 'Table name is required.');
    }

    return this.db.runInTransaction(async () => {
      const nextNumRow = await this.db.queryOne<{ n: number }>(
        'SELECT COALESCE(MAX(table_number), 0) + 1 as n FROM restaurant_tables'
      );
      const nextNum = input.tableNumber ?? Number(nextNumRow?.n ?? 1);
      if (!Number.isInteger(nextNum) || nextNum < 1) {
        throw new PosAppError('application', 'Table number must be a positive integer.');
      }

      const dup = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM restaurant_tables WHERE table_number = ?',
        [nextNum]
      );
      if (dup) {
        throw new PosAppError('application', `Table number ${nextNum} already exists.`);
      }

      const now = nowIso();
      const info = await this.db.run(
        `INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
         VALUES (?, ?, 'available', ?, ?, ?)`,
        [nextNum, tableName, nextNum, now, now]
      );

      return {
        id: info.lastId,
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

  async updateTable(input: {
    id: number;
    tableNumber?: number;
    tableName?: string;
    status?: TableStatus;
  }): Promise<TableDTO> {
    return this.db.runInTransaction(async () => {
      const existing = await this.db.queryOne<{
        id: number;
        table_number: number;
        table_name: string;
        status: TableStatus;
      }>('SELECT id, table_number, table_name, status FROM restaurant_tables WHERE id = ?', [
        input.id
      ]);
      if (!existing) {
        throw new PosAppError('application', 'Table not found.');
      }

      const nextNumber = input.tableNumber ?? existing.table_number;
      if (!Number.isInteger(nextNumber) || nextNumber < 1) {
        throw new PosAppError('application', 'Table number must be a positive integer.');
      }
      if (nextNumber !== existing.table_number) {
        const dup = await this.db.queryOne<{ id: number }>(
          'SELECT id FROM restaurant_tables WHERE table_number = ? AND id != ?',
          [nextNumber, input.id]
        );
        if (dup) {
          throw new PosAppError('application', `Table number ${nextNumber} already exists.`);
        }
      }

      const nextName =
        input.tableName !== undefined ? input.tableName.trim() : existing.table_name;
      if (!nextName) {
        throw new PosAppError('application', 'Table name cannot be empty.');
      }

      const activeRow = await this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM orders
         WHERE table_id = ?
           AND status != 'cancelled'
           AND NOT (status = 'completed' AND payment_status = 'paid')`,
        [input.id]
      );
      const activeCount = Number(activeRow?.cnt ?? 0);

      const nextStatus = input.status ?? existing.status;
      if (activeCount > 0 && nextStatus !== 'occupied') {
        throw new PosAppError(
          'application',
          'Cannot mark an occupied table as available or reserved while it has active orders.'
        );
      }

      await this.db.run(
        `UPDATE restaurant_tables
         SET table_number = ?, table_name = ?, status = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
        [nextNumber, nextName, nextStatus, nextNumber, nowIso(), input.id]
      );

      const updated = (await this.listTables()).find((t) => t.id === input.id);
      if (!updated) throw new PosAppError('database', 'Failed to load updated table.');
      return updated;
    });
  }

  async deleteTable(id: number): Promise<void> {
    await this.db.runInTransaction(async () => {
      const existing = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM restaurant_tables WHERE id = ?',
        [id]
      );
      if (!existing) {
        throw new PosAppError('application', 'Table not found.');
      }
      const activeRow = await this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM orders
         WHERE table_id = ?
           AND status != 'cancelled'
           AND NOT (status = 'completed' AND payment_status = 'paid')`,
        [id]
      );
      if (Number(activeRow?.cnt ?? 0) > 0) {
        throw new PosAppError(
          'application',
          'Cannot delete a table that currently has active orders.'
        );
      }
      await this.db.run('DELETE FROM restaurant_tables WHERE id = ?', [id]);
    });
  }

  async configureTableCount(targetCount: number): Promise<TableDTO[]> {
    if (!Number.isInteger(targetCount) || targetCount < 0 || targetCount > 200) {
      throw new PosAppError(
        'application',
        'Total number of tables must be an integer between 0 and 200.'
      );
    }

    await this.db.runInTransaction(async () => {
      const currentTables = await this.db.queryAll<{ id: number; table_number: number }>(
        'SELECT id, table_number FROM restaurant_tables ORDER BY table_number ASC'
      );

      if (targetCount > currentTables.length) {
        const toAdd = targetCount - currentTables.length;
        let nextNum =
          currentTables.length > 0
            ? currentTables[currentTables.length - 1].table_number + 1
            : 1;
        const now = nowIso();
        for (let i = 0; i < toAdd; i++) {
          await this.db.run(
            `INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
             VALUES (?, ?, 'available', ?, ?, ?)`,
            [nextNum, `Table ${nextNum}`, nextNum, now, now]
          );
          nextNum++;
        }
      } else if (targetCount < currentTables.length) {
        const removeCount = currentTables.length - targetCount;
        const candidates = currentTables.slice(-removeCount).reverse();
        for (const t of candidates) {
          const activeRow = await this.db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) as cnt FROM orders
             WHERE table_id = ?
               AND status != 'cancelled'
               AND NOT (status = 'completed' AND payment_status = 'paid')`,
            [t.id]
          );
          if (Number(activeRow?.cnt ?? 0) > 0) {
            throw new PosAppError(
              'application',
              `Cannot reduce table count: Table #${t.table_number} currently has active orders.`
            );
          }
          await this.db.run('DELETE FROM restaurant_tables WHERE id = ?', [t.id]);
        }
      }
    });

    return this.listTables();
  }

  async syncTableOccupancy(tableId: number | null): Promise<void> {
    if (!tableId) return;
    const activeRow = await this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM orders
       WHERE table_id = ?
         AND status != 'cancelled'
         AND NOT (status = 'completed' AND payment_status = 'paid')`,
      [tableId]
    );
    const row = await this.db.queryOne<{ status: TableStatus }>(
      'SELECT status FROM restaurant_tables WHERE id = ?',
      [tableId]
    );
    if (!row) return;

    const nextStatus: TableStatus = Number(activeRow?.cnt ?? 0) > 0 ? 'occupied' : 'available';
    if (row.status !== nextStatus) {
      await this.db.run('UPDATE restaurant_tables SET status = ?, updated_at = ? WHERE id = ?', [
        nextStatus,
        nowIso(),
        tableId
      ]);
    }
  }
}

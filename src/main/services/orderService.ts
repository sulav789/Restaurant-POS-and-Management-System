import {
  type BillDTO,
  type DiscountType,
  type OrderDTO,
  type OrderItemAddonSnapshot,
  type OrderItemDTO,
  type OrderStatus,
  type OrderType,
  type PaymentDTO,
  type PaymentMethod,
  type PaymentStatus
} from '../../shared/types';
import { calculateOrderTotals, roundMoney } from '../../shared/calculations';
import { PosDatabase, compactDateKey, nowIso } from '../db/connection';
import { PosAppError } from '../utils/errors';
import { AuthService } from './authService';
import { SettingsService } from './settingsService';
import { TableService } from './tableService';

interface OrderRow {
  id: number;
  order_number: string;
  order_type: OrderType;
  table_id: number | null;
  table_label: string | null;
  status: OrderStatus;
  payment_status: PaymentStatus;
  customer_name: string;
  customer_phone: string;
  subtotal: number;
  service_charge_percent: number;
  service_charge_amount: number;
  discount_type: DiscountType;
  discount_value: number;
  discount_amount: number;
  discount_authorized_by: number | null;
  total_amount: number;
  created_by: number;
  created_by_name: string;
  sent_to_kitchen_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string;
  created_at: string;
  updated_at: string;
}

interface OrderItemRow {
  id: number;
  order_id: number;
  menu_item_id: number | null;
  item_name: string;
  size_id: number | null;
  size_name: string | null;
  unit_price: number;
  addons_json: string;
  addons_unit_total: number;
  quantity: number;
  line_total: number;
}

interface BillRow {
  id: number;
  order_id: number;
  bill_number: string;
  split_label: string;
  items_json: string;
  subtotal: number;
  service_charge_amount: number;
  discount_amount: number;
  total_amount: number;
  status: 'unpaid' | 'paid' | 'void';
  created_by: number;
  paid_at: string | null;
  created_at: string;
}

interface PaymentRow {
  id: number;
  order_id: number;
  bill_id: number;
  payment_method: PaymentMethod;
  amount: number;
  manual_confirmation_ref: string;
  confirmed_by: number;
  confirmed_by_name: string;
  paid_at: string;
}

export interface OrderCartItemInput {
  menuItemId: number;
  sizeId?: number | null;
  addonIds?: number[];
  quantity: number;
}

export interface CreateOrderInput {
  orderType: OrderType;
  tableId?: number | null;
  customerName?: string;
  customerPhone?: string;
  items: OrderCartItemInput[];
  createdBy: number;
}

export interface UpdatePendingOrderInput {
  orderId: number;
  orderType: OrderType;
  tableId?: number | null;
  customerName?: string;
  customerPhone?: string;
  items: OrderCartItemInput[];
}

export interface OrderFilter {
  status?: OrderStatus | 'all';
  orderType?: OrderType | 'all';
  paymentStatus?: PaymentStatus | 'all';
  startDate?: string;
  endDate?: string;
  search?: string;
  limit?: number;
}

export class OrderService {
  private readonly settingsService: SettingsService;
  private readonly tableService: TableService;
  private readonly authService: AuthService;

  constructor(private readonly db: PosDatabase) {
    this.settingsService = new SettingsService(db);
    this.tableService = new TableService(db);
    this.authService = new AuthService(db);
  }

  private generateOrderNumber(date: Date = new Date()): string {
    const seqDate = compactDateKey(date);
    const row = this.db.raw
      .prepare(
        `INSERT INTO order_sequences (seq_date, last_seq)
         VALUES (?, 1)
         ON CONFLICT(seq_date) DO UPDATE SET last_seq = last_seq + 1
         RETURNING last_seq`
      )
      .get(seqDate) as { last_seq: number };
    return `${seqDate}-${String(row.last_seq).padStart(3, '0')}`;
  }

  private resolveCartItems(
    orderType: OrderType,
    items: OrderCartItemInput[]
  ): Array<{
    menuItemId: number;
    itemName: string;
    sizeId: number | null;
    sizeName: string | null;
    unitPrice: number;
    addons: OrderItemAddonSnapshot[];
    addonsUnitTotal: number;
    quantity: number;
    lineTotal: number;
  }> {
    if (!items || items.length === 0) {
      throw new PosAppError('application', 'An order must contain at least one food item.');
    }

    return items.map((entry) => {
      if (!Number.isInteger(entry.quantity) || entry.quantity < 1) {
        throw new PosAppError('application', 'Item quantity must be at least 1.');
      }

      const menuItem = this.db.raw
        .prepare('SELECT id, name, dine_in_price, takeaway_price, has_sizes FROM menu_items WHERE id = ?')
        .get(entry.menuItemId) as
        | {
            id: number;
            name: string;
            dine_in_price: number;
            takeaway_price: number;
            has_sizes: number;
          }
        | undefined;

      if (!menuItem) {
        throw new PosAppError('application', 'Selected food item no longer exists in the menu.');
      }

      let sizeId: number | null = null;
      let sizeName: string | null = null;
      let unitPrice =
        orderType === 'dine_in' ? Number(menuItem.dine_in_price) : Number(menuItem.takeaway_price);

      if (menuItem.has_sizes === 1) {
        if (!entry.sizeId) {
          throw new PosAppError('application', `Please select a size for "${menuItem.name}".`);
        }
        const sizeRow = this.db.raw
          .prepare(
            'SELECT id, size_name, dine_in_price, takeaway_price FROM menu_item_sizes WHERE id = ? AND menu_item_id = ?'
          )
          .get(entry.sizeId, menuItem.id) as
          | { id: number; size_name: string; dine_in_price: number; takeaway_price: number }
          | undefined;
        if (!sizeRow) {
          throw new PosAppError(
            'application',
            `Selected size is not valid for "${menuItem.name}".`
          );
        }
        sizeId = sizeRow.id;
        sizeName = sizeRow.size_name;
        unitPrice =
          orderType === 'dine_in'
            ? Number(sizeRow.dine_in_price)
            : Number(sizeRow.takeaway_price);
      }

      const addons: OrderItemAddonSnapshot[] = [];
      let addonsUnitTotal = 0;
      const uniqueAddonIds = Array.from(new Set(entry.addonIds ?? []));
      for (const addonId of uniqueAddonIds) {
        const addonRow = this.db.raw
          .prepare(
            'SELECT id, addon_name, dine_in_price, takeaway_price FROM menu_item_addons WHERE id = ? AND menu_item_id = ?'
          )
          .get(addonId, menuItem.id) as
          | { id: number; addon_name: string; dine_in_price: number; takeaway_price: number }
          | undefined;
        if (!addonRow) {
          throw new PosAppError(
            'application',
            `Selected add-on is not valid for "${menuItem.name}".`
          );
        }
        const addonPrice =
          orderType === 'dine_in'
            ? Number(addonRow.dine_in_price)
            : Number(addonRow.takeaway_price);
        addons.push({
          addonId: addonRow.id,
          addonName: addonRow.addon_name,
          price: roundMoney(addonPrice)
        });
        addonsUnitTotal = roundMoney(addonsUnitTotal + addonPrice);
      }

      const lineTotal = roundMoney((unitPrice + addonsUnitTotal) * entry.quantity);

      return {
        menuItemId: menuItem.id,
        itemName: menuItem.name,
        sizeId,
        sizeName,
        unitPrice: roundMoney(unitPrice),
        addons,
        addonsUnitTotal,
        quantity: entry.quantity,
        lineTotal
      };
    });
  }

  private hydrateOrders(rows: OrderRow[]): OrderDTO[] {
    if (rows.length === 0) return [];
    const orderIds = rows.map((r) => r.id);
    const placeholders = orderIds.map(() => '?').join(',');

    const itemRows = this.db.raw
      .prepare(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`)
      .all(...orderIds) as unknown as OrderItemRow[];

    const billRows = this.db.raw
      .prepare(`SELECT * FROM bills WHERE order_id IN (${placeholders}) ORDER BY id ASC`)
      .all(...orderIds) as unknown as BillRow[];

    const paymentRows = this.db.raw
      .prepare(
        `SELECT p.*, u.full_name AS confirmed_by_name
         FROM payments p
         JOIN users u ON u.id = p.confirmed_by
         WHERE p.order_id IN (${placeholders})
         ORDER BY p.id ASC`
      )
      .all(...orderIds) as unknown as PaymentRow[];

    const paymentsByBill = new Map<number, PaymentDTO[]>();
    for (const p of paymentRows) {
      const list = paymentsByBill.get(p.bill_id) ?? [];
      list.push({
        id: p.id,
        orderId: p.order_id,
        billId: p.bill_id,
        paymentMethod: p.payment_method,
        amount: Number(p.amount),
        manualConfirmationRef: p.manual_confirmation_ref,
        confirmedBy: p.confirmed_by,
        confirmedByName: p.confirmed_by_name,
        paidAt: p.paid_at
      });
      paymentsByBill.set(p.bill_id, list);
    }

    const billsByOrder = new Map<number, BillDTO[]>();
    for (const b of billRows) {
      let parsedItems: BillDTO['items'] = [];
      try {
        parsedItems = JSON.parse(b.items_json) as BillDTO['items'];
      } catch {
        parsedItems = [];
      }
      const list = billsByOrder.get(b.order_id) ?? [];
      list.push({
        id: b.id,
        orderId: b.order_id,
        billNumber: b.bill_number,
        splitLabel: b.split_label,
        items: parsedItems,
        subtotal: Number(b.subtotal),
        serviceChargeAmount: Number(b.service_charge_amount),
        discountAmount: Number(b.discount_amount),
        totalAmount: Number(b.total_amount),
        status: b.status,
        createdBy: b.created_by,
        paidAt: b.paid_at,
        createdAt: b.created_at,
        payments: paymentsByBill.get(b.id) ?? []
      });
      billsByOrder.set(b.order_id, list);
    }

    const itemsByOrder = new Map<number, OrderItemDTO[]>();
    for (const it of itemRows) {
      let addons: OrderItemAddonSnapshot[] = [];
      try {
        addons = JSON.parse(it.addons_json) as OrderItemAddonSnapshot[];
      } catch {
        addons = [];
      }
      const list = itemsByOrder.get(it.order_id) ?? [];
      list.push({
        id: it.id,
        orderId: it.order_id,
        menuItemId: it.menu_item_id,
        itemName: it.item_name,
        sizeId: it.size_id,
        sizeName: it.size_name,
        unitPrice: Number(it.unit_price),
        addons,
        addonsUnitTotal: Number(it.addons_unit_total),
        quantity: it.quantity,
        lineTotal: Number(it.line_total)
      });
      itemsByOrder.set(it.order_id, list);
    }

    return rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      orderType: r.order_type,
      tableId: r.table_id,
      tableLabel: r.table_label,
      status: r.status,
      paymentStatus: r.payment_status,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      subtotal: Number(r.subtotal),
      serviceChargePercent: Number(r.service_charge_percent),
      serviceChargeAmount: Number(r.service_charge_amount),
      discountType: r.discount_type,
      discountValue: Number(r.discount_value),
      discountAmount: Number(r.discount_amount),
      discountAuthorizedBy: r.discount_authorized_by,
      totalAmount: Number(r.total_amount),
      createdBy: r.created_by,
      createdByName: r.created_by_name,
      sentToKitchenAt: r.sent_to_kitchen_at,
      completedAt: r.completed_at,
      cancelledAt: r.cancelled_at,
      cancelReason: r.cancel_reason,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      items: itemsByOrder.get(r.id) ?? [],
      bills: billsByOrder.get(r.id) ?? []
    }));
  }

  getOrderById(orderId: number): OrderDTO {
    const row = this.db.raw
      .prepare(
        `SELECT o.*, u.full_name AS created_by_name
         FROM orders o
         JOIN users u ON u.id = o.created_by
         WHERE o.id = ?`
      )
      .get(orderId) as unknown as OrderRow | undefined;
    if (!row) {
      throw new PosAppError('application', 'Order not found.');
    }
    return this.hydrateOrders([row])[0];
  }

  listOrders(filter: OrderFilter = {}): OrderDTO[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.status && filter.status !== 'all') {
      clauses.push('o.status = ?');
      params.push(filter.status);
    }
    if (filter.orderType && filter.orderType !== 'all') {
      clauses.push('o.order_type = ?');
      params.push(filter.orderType);
    }
    if (filter.paymentStatus && filter.paymentStatus !== 'all') {
      clauses.push('o.payment_status = ?');
      params.push(filter.paymentStatus);
    }
    if (filter.startDate) {
      clauses.push('substr(o.created_at, 1, 10) >= ?');
      params.push(filter.startDate);
    }
    if (filter.endDate) {
      clauses.push('substr(o.created_at, 1, 10) <= ?');
      params.push(filter.endDate);
    }
    if (filter.search && filter.search.trim() !== '') {
      const q = `%${filter.search.trim()}%`;
      clauses.push(
        '(o.order_number LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ? OR COALESCE(o.table_label, \'\') LIKE ?)'
      );
      params.push(q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitClause = filter.limit ? `LIMIT ${Math.max(1, Math.min(500, filter.limit))}` : 'LIMIT 300';

    const rows = this.db.raw
      .prepare(
        `SELECT o.*, u.full_name AS created_by_name
         FROM orders o
         JOIN users u ON u.id = o.created_by
         ${where}
         ORDER BY o.id DESC
         ${limitClause}`
      )
      .all(...params) as unknown as OrderRow[];

    return this.hydrateOrders(rows);
  }

  createOrder(input: CreateOrderInput): OrderDTO {
    const orderId = this.db.runInTransaction(() => {
      let tableId: number | null = null;
      let tableLabel = 'Takeaway';

      if (input.orderType === 'dine_in') {
        if (!input.tableId) {
          throw new PosAppError('application', 'Please select a table for a dine-in order.');
        }
        const table = this.db.raw
          .prepare('SELECT id, table_name FROM restaurant_tables WHERE id = ?')
          .get(input.tableId) as { id: number; table_name: string } | undefined;
        if (!table) {
          throw new PosAppError('application', 'Selected table does not exist.');
        }
        tableId = table.id;
        tableLabel = table.table_name;
      }

      const resolvedItems = this.resolveCartItems(input.orderType, input.items);
      const subtotal = roundMoney(resolvedItems.reduce((acc, i) => acc + i.lineTotal, 0));
      const settings = this.settingsService.getSettings();
      const totals = calculateOrderTotals({
        subtotal,
        serviceChargeEnabled: settings.serviceChargeEnabled,
        serviceChargePercent: settings.serviceChargePercent,
        discountType: 'none',
        discountValue: 0
      });

      const orderNumber = this.generateOrderNumber();
      const now = nowIso();

      const info = this.db.raw
        .prepare(
          `INSERT INTO orders (
            order_number, order_type, table_id, table_label, status, payment_status,
            customer_name, customer_phone, subtotal, service_charge_percent,
            service_charge_amount, discount_type, discount_value, discount_amount,
            total_amount, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'pending', 'unpaid', ?, ?, ?, ?, ?, 'none', 0, 0, ?, ?, ?, ?)`
        )
        .run(
          orderNumber,
          input.orderType,
          tableId,
          tableLabel,
          (input.customerName ?? '').trim(),
          (input.customerPhone ?? '').trim(),
          totals.subtotal,
          totals.serviceChargePercent,
          totals.serviceChargeAmount,
          totals.totalAmount,
          input.createdBy,
          now,
          now
        );

      const newOrderId = Number(info.lastInsertRowid);
      const insItem = this.db.raw.prepare(
        `INSERT INTO order_items (
          order_id, menu_item_id, item_name, size_id, size_name, unit_price,
          addons_json, addons_unit_total, quantity, line_total, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const item of resolvedItems) {
        insItem.run(
          newOrderId,
          item.menuItemId,
          item.itemName,
          item.sizeId,
          item.sizeName,
          item.unitPrice,
          JSON.stringify(item.addons),
          item.addonsUnitTotal,
          item.quantity,
          item.lineTotal,
          now
        );
      }

      this.tableService.syncTableOccupancy(tableId);
      return newOrderId;
    });

    return this.getOrderById(orderId);
  }

  updatePendingOrder(input: UpdatePendingOrderInput): OrderDTO {
    this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT * FROM orders WHERE id = ?')
        .get(input.orderId) as unknown as OrderRow | undefined;

      if (!existing) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (existing.status !== 'pending' || existing.sent_to_kitchen_at !== null) {
        throw new PosAppError(
          'application',
          'This order has already been sent to the kitchen and can no longer be edited.'
        );
      }
      if (existing.payment_status !== 'unpaid') {
        throw new PosAppError('application', 'Cannot edit an order that already has payments.');
      }

      let nextTableId: number | null = null;
      let nextTableLabel = 'Takeaway';
      if (input.orderType === 'dine_in') {
        if (!input.tableId) {
          throw new PosAppError('application', 'Please select a table for a dine-in order.');
        }
        const table = this.db.raw
          .prepare('SELECT id, table_name FROM restaurant_tables WHERE id = ?')
          .get(input.tableId) as { id: number; table_name: string } | undefined;
        if (!table) {
          throw new PosAppError('application', 'Selected table does not exist.');
        }
        nextTableId = table.id;
        nextTableLabel = table.table_name;
      }

      const resolvedItems = this.resolveCartItems(input.orderType, input.items);
      const subtotal = roundMoney(resolvedItems.reduce((acc, i) => acc + i.lineTotal, 0));
      const settings = this.settingsService.getSettings();
      const totals = calculateOrderTotals({
        subtotal,
        serviceChargeEnabled: settings.serviceChargeEnabled,
        serviceChargePercent: settings.serviceChargePercent,
        discountType: existing.discount_type,
        discountValue: Number(existing.discount_value)
      });

      const now = nowIso();
      this.db.raw
        .prepare(
          `UPDATE orders
           SET order_type = ?, table_id = ?, table_label = ?, customer_name = ?,
               customer_phone = ?, subtotal = ?, service_charge_percent = ?,
               service_charge_amount = ?, discount_amount = ?, total_amount = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.orderType,
          nextTableId,
          nextTableLabel,
          (input.customerName ?? '').trim(),
          (input.customerPhone ?? '').trim(),
          totals.subtotal,
          totals.serviceChargePercent,
          totals.serviceChargeAmount,
          totals.discountAmount,
          totals.totalAmount,
          now,
          input.orderId
        );

      this.db.raw.prepare('DELETE FROM order_items WHERE order_id = ?').run(input.orderId);
      const insItem = this.db.raw.prepare(
        `INSERT INTO order_items (
          order_id, menu_item_id, item_name, size_id, size_name, unit_price,
          addons_json, addons_unit_total, quantity, line_total, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of resolvedItems) {
        insItem.run(
          input.orderId,
          item.menuItemId,
          item.itemName,
          item.sizeId,
          item.sizeName,
          item.unitPrice,
          JSON.stringify(item.addons),
          item.addonsUnitTotal,
          item.quantity,
          item.lineTotal,
          now
        );
      }

      // Void any stale unpaid bills since items changed
      this.db.raw
        .prepare("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'")
        .run(input.orderId);

      if (existing.table_id !== nextTableId) {
        this.tableService.syncTableOccupancy(existing.table_id);
      }
      this.tableService.syncTableOccupancy(nextTableId);
    });

    return this.getOrderById(input.orderId);
  }

  sendToKitchen(orderId: number): OrderDTO {
    this.db.runInTransaction(() => {
      const order = this.db.raw
        .prepare('SELECT id, status FROM orders WHERE id = ?')
        .get(orderId) as { id: number; status: OrderStatus } | undefined;
      if (!order) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (order.status !== 'pending') {
        throw new PosAppError(
          'application',
          `Only pending orders can be sent to the kitchen (current status: ${order.status}).`
        );
      }
      const itemCount = (
        this.db.raw.prepare('SELECT COUNT(*) as cnt FROM order_items WHERE order_id = ?').get(orderId) as {
          cnt: number;
        }
      ).cnt;
      if (itemCount === 0) {
        throw new PosAppError('application', 'Cannot send an empty order to the kitchen.');
      }

      const now = nowIso();
      this.db.raw
        .prepare(
          "UPDATE orders SET status = 'preparing', sent_to_kitchen_at = ?, updated_at = ? WHERE id = ?"
        )
        .run(now, now, orderId);
    });

    return this.getOrderById(orderId);
  }

  updateOrderStatus(orderId: number, nextStatus: 'preparing' | 'completed'): OrderDTO {
    this.db.runInTransaction(() => {
      const order = this.db.raw
        .prepare('SELECT id, status, table_id FROM orders WHERE id = ?')
        .get(orderId) as { id: number; status: OrderStatus; table_id: number | null } | undefined;
      if (!order) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (order.status === 'cancelled') {
        throw new PosAppError('application', 'Cancelled orders cannot change status.');
      }

      const now = nowIso();
      if (nextStatus === 'preparing') {
        if (order.status !== 'pending') {
          throw new PosAppError('application', 'Order is already preparing or completed.');
        }
        this.db.raw
          .prepare(
            "UPDATE orders SET status = 'preparing', sent_to_kitchen_at = COALESCE(sent_to_kitchen_at, ?), updated_at = ? WHERE id = ?"
          )
          .run(now, now, orderId);
      } else {
        if (order.status === 'pending') {
          throw new PosAppError(
            'application',
            'Order must be sent to the kitchen (Preparing) before marking Completed.'
          );
        }
        this.db.raw
          .prepare("UPDATE orders SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?")
          .run(now, now, orderId);
      }

      this.tableService.syncTableOccupancy(order.table_id);
    });

    return this.getOrderById(orderId);
  }

  cancelOrder(input: {
    orderId: number;
    actingUserId: number;
    reason?: string;
    overridePin?: string;
  }): OrderDTO {
    this.db.runInTransaction(() => {
      const actor = this.authService.getUserById(input.actingUserId);
      if (!actor || !actor.isActive) {
        throw new PosAppError('application', 'Active user session required.');
      }

      let authorizedBy = actor.id;
      if (!actor.permissions.cancel_order) {
        if (!input.overridePin) {
          throw new PosAppError(
            'application',
            'You do not have permission to cancel orders. Manager or Admin PIN authorization is required.'
          );
        }
        const approver = this.authService.verifyOverridePin(input.overridePin, 'cancel_order');
        authorizedBy = approver.id;
      }

      const order = this.db.raw
        .prepare('SELECT id, status, payment_status, table_id FROM orders WHERE id = ?')
        .get(input.orderId) as
        | { id: number; status: OrderStatus; payment_status: PaymentStatus; table_id: number | null }
        | undefined;
      if (!order) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (order.status === 'cancelled') {
        throw new PosAppError('application', 'Order is already cancelled.');
      }
      if (order.payment_status !== 'unpaid') {
        throw new PosAppError(
          'application',
          'Cannot cancel an order that already has recorded payments.'
        );
      }

      const now = nowIso();
      this.db.raw
        .prepare(
          `UPDATE orders
           SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(now, authorizedBy, (input.reason ?? '').trim(), now, input.orderId);

      this.db.raw
        .prepare("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'")
        .run(input.orderId);

      this.tableService.syncTableOccupancy(order.table_id);
    });

    return this.getOrderById(input.orderId);
  }

  transferOrderTable(orderId: number, targetTableId: number): OrderDTO {
    this.db.runInTransaction(() => {
      const order = this.db.raw
        .prepare('SELECT id, order_type, table_id, status FROM orders WHERE id = ?')
        .get(orderId) as
        | { id: number; order_type: OrderType; table_id: number | null; status: OrderStatus }
        | undefined;

      if (!order) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (order.order_type !== 'dine_in') {
        throw new PosAppError('application', 'Only dine-in orders can be transferred between tables.');
      }
      if (order.status === 'cancelled' || order.status === 'completed') {
        throw new PosAppError(
          'application',
          'Only active (pending or preparing) orders can be transferred.'
        );
      }
      if (order.table_id === targetTableId) {
        throw new PosAppError('application', 'Order is already assigned to this table.');
      }

      const targetTable = this.db.raw
        .prepare('SELECT id, table_name FROM restaurant_tables WHERE id = ?')
        .get(targetTableId) as { id: number; table_name: string } | undefined;
      if (!targetTable) {
        throw new PosAppError('application', 'Target table not found.');
      }

      const oldTableId = order.table_id;
      this.db.raw
        .prepare('UPDATE orders SET table_id = ?, table_label = ?, updated_at = ? WHERE id = ?')
        .run(targetTable.id, targetTable.table_name, nowIso(), orderId);

      this.tableService.syncTableOccupancy(oldTableId);
      this.tableService.syncTableOccupancy(targetTable.id);
    });

    return this.getOrderById(orderId);
  }

  mergeOrders(targetOrderId: number, sourceOrderIds: number[]): OrderDTO {
    const cleanSources = Array.from(new Set(sourceOrderIds.filter((id) => id !== targetOrderId)));
    if (cleanSources.length === 0) {
      throw new PosAppError('application', 'Select at least one other order to merge.');
    }

    this.db.runInTransaction(() => {
      const target = this.db.raw
        .prepare('SELECT * FROM orders WHERE id = ?')
        .get(targetOrderId) as unknown as OrderRow | undefined;
      if (!target) {
        throw new PosAppError('application', 'Target order not found.');
      }
      if (target.status === 'cancelled' || target.payment_status !== 'unpaid') {
        throw new PosAppError(
          'application',
          'Target order must be active and unpaid to merge other orders into it.'
        );
      }

      const affectedTables = new Set<number>();
      if (target.table_id) affectedTables.add(target.table_id);

      const now = nowIso();
      for (const srcId of cleanSources) {
        const src = this.db.raw
          .prepare('SELECT * FROM orders WHERE id = ?')
          .get(srcId) as unknown as OrderRow | undefined;
        if (!src) {
          throw new PosAppError('application', `Source order #${srcId} not found.`);
        }
        if (src.status === 'cancelled' || src.payment_status !== 'unpaid') {
          throw new PosAppError(
            'application',
            `Order ${src.order_number} cannot be merged because it is cancelled or already has payments.`
          );
        }
        if (src.table_id) affectedTables.add(src.table_id);

        this.db.raw
          .prepare('UPDATE order_items SET order_id = ? WHERE order_id = ?')
          .run(targetOrderId, srcId);

        this.db.raw
          .prepare("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'")
          .run(srcId);

        this.db.raw
          .prepare(
            `UPDATE orders
             SET status = 'cancelled',
                 cancelled_at = ?,
                 cancel_reason = ?,
                 merged_into_order_id = ?,
                 subtotal = 0,
                 service_charge_amount = 0,
                 discount_amount = 0,
                 total_amount = 0,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(now, `Merged into ${target.order_number}`, targetOrderId, now, srcId);
      }

      const subtotalRow = this.db.raw
        .prepare('SELECT COALESCE(SUM(line_total), 0) AS subtotal FROM order_items WHERE order_id = ?')
        .get(targetOrderId) as { subtotal: number };

      const settings = this.settingsService.getSettings();
      const totals = calculateOrderTotals({
        subtotal: Number(subtotalRow.subtotal),
        serviceChargeEnabled: settings.serviceChargeEnabled,
        serviceChargePercent: settings.serviceChargePercent,
        discountType: target.discount_type,
        discountValue: Number(target.discount_value)
      });

      this.db.raw
        .prepare(
          `UPDATE orders
           SET subtotal = ?, service_charge_percent = ?, service_charge_amount = ?,
               discount_amount = ?, total_amount = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          totals.subtotal,
          totals.serviceChargePercent,
          totals.serviceChargeAmount,
          totals.discountAmount,
          totals.totalAmount,
          now,
          targetOrderId
        );

      this.db.raw
        .prepare("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'")
        .run(targetOrderId);

      for (const tableId of affectedTables) {
        this.tableService.syncTableOccupancy(tableId);
      }
    });

    return this.getOrderById(targetOrderId);
  }
}

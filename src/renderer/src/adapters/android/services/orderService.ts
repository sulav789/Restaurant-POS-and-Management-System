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
} from '../../../../../shared/types';
import { calculateOrderTotals, roundMoney } from '../../../../../shared/calculations';
import { AndroidDatabase, compactDateKey, nowIso } from '../database';
import { PosAppError } from '../errors';
import { AndroidAuthService } from './authService';
import { AndroidSettingsService } from './settingsService';
import { AndroidTableService } from './tableService';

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

interface ResolvedCartLine {
  menuItemId: number;
  itemName: string;
  sizeId: number | null;
  sizeName: string | null;
  unitPrice: number;
  addons: OrderItemAddonSnapshot[];
  addonsUnitTotal: number;
  quantity: number;
  lineTotal: number;
}

export class AndroidOrderService {
  private readonly authService: AndroidAuthService;
  private readonly settingsService: AndroidSettingsService;
  private readonly tableService: AndroidTableService;

  constructor(private readonly db: AndroidDatabase) {
    this.authService = new AndroidAuthService(db);
    this.settingsService = new AndroidSettingsService(db);
    this.tableService = new AndroidTableService(db);
  }

  private async nextOrderNumber(): Promise<string> {
    const dateKey = compactDateKey();
    const row = await this.db.queryOne<{ last_seq: number }>(
      'SELECT last_seq FROM order_sequences WHERE seq_date = ?',
      [dateKey]
    );
    const nextSeq = row ? row.last_seq + 1 : 1;
    if (row) {
      await this.db.run('UPDATE order_sequences SET last_seq = ? WHERE seq_date = ?', [
        nextSeq,
        dateKey
      ]);
    } else {
      await this.db.run('INSERT INTO order_sequences (seq_date, last_seq) VALUES (?, ?)', [
        dateKey,
        nextSeq
      ]);
    }
    return `ORD-${dateKey}-${String(nextSeq).padStart(4, '0')}`;
  }

  private async resolveCartLines(
    orderType: OrderType,
    items: OrderCartItemInput[]
  ): Promise<ResolvedCartLine[]> {
    if (!items || items.length === 0) {
      throw new PosAppError('application', 'Order must contain at least one item.');
    }

    const lines: ResolvedCartLine[] = [];
    for (const entry of items) {
      if (!Number.isInteger(entry.quantity) || entry.quantity < 1) {
        throw new PosAppError('application', 'Item quantity must be a positive integer.');
      }

      const item = await this.db.queryOne<{
        id: number;
        name: string;
        dine_in_price: number;
        takeaway_price: number;
        has_sizes: number;
      }>('SELECT id, name, dine_in_price, takeaway_price, has_sizes FROM menu_items WHERE id = ?', [
        entry.menuItemId
      ]);
      if (!item) {
        throw new PosAppError('application', 'One of the selected menu items no longer exists.');
      }

      let unitPrice =
        orderType === 'dine_in' ? Number(item.dine_in_price) : Number(item.takeaway_price);
      let sizeId: number | null = null;
      let sizeName: string | null = null;

      if (item.has_sizes === 1) {
        const sizes = await this.db.queryAll<{
          id: number;
          size_name: string;
          dine_in_price: number;
          takeaway_price: number;
        }>('SELECT id, size_name, dine_in_price, takeaway_price FROM menu_item_sizes WHERE menu_item_id = ?', [
          item.id
        ]);
        if (sizes.length > 0) {
          const chosen = entry.sizeId ? sizes.find((s) => s.id === entry.sizeId) : sizes[0];
          if (!chosen) {
            throw new PosAppError('application', `Invalid size selected for "${item.name}".`);
          }
          sizeId = chosen.id;
          sizeName = chosen.size_name;
          unitPrice =
            orderType === 'dine_in'
              ? Number(chosen.dine_in_price)
              : Number(chosen.takeaway_price);
        }
      }

      const addons: OrderItemAddonSnapshot[] = [];
      let addonsUnitTotal = 0;
      const uniqueAddonIds = Array.from(new Set(entry.addonIds ?? []));
      for (const aId of uniqueAddonIds) {
        const ad = await this.db.queryOne<{
          id: number;
          addon_name: string;
          dine_in_price: number;
          takeaway_price: number;
        }>(
          'SELECT id, addon_name, dine_in_price, takeaway_price FROM menu_item_addons WHERE id = ? AND menu_item_id = ?',
          [aId, item.id]
        );
        if (!ad) {
          throw new PosAppError('application', `Invalid add-on selected for "${item.name}".`);
        }
        const price = roundMoney(
          orderType === 'dine_in' ? Number(ad.dine_in_price) : Number(ad.takeaway_price)
        );
        addons.push({ addonId: ad.id, addonName: ad.addon_name, price });
        addonsUnitTotal = roundMoney(addonsUnitTotal + price);
      }

      unitPrice = roundMoney(unitPrice);
      const lineTotal = roundMoney((unitPrice + addonsUnitTotal) * entry.quantity);
      lines.push({
        menuItemId: item.id,
        itemName: item.name,
        sizeId,
        sizeName,
        unitPrice,
        addons,
        addonsUnitTotal,
        quantity: entry.quantity,
        lineTotal
      });
    }

    return lines;
  }

  private async hydrateOrders(orderRows: OrderRow[]): Promise<OrderDTO[]> {
    if (orderRows.length === 0) return [];
    const orderIds = orderRows.map((o) => o.id);
    const placeholders = orderIds.map(() => '?').join(',');

    const itemRows = await this.db.queryAll<OrderItemRow>(
      `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`,
      orderIds
    );
    const billRows = await this.db.queryAll<BillRow>(
      `SELECT * FROM bills WHERE order_id IN (${placeholders}) ORDER BY id ASC`,
      orderIds
    );
    const payRows = await this.db.queryAll<PaymentRow>(
      `SELECT p.*, u.full_name AS confirmed_by_name
       FROM payments p
       JOIN users u ON u.id = p.confirmed_by
       WHERE p.order_id IN (${placeholders})
       ORDER BY p.id ASC`,
      orderIds
    );

    const paymentsByBill = new Map<number, PaymentDTO[]>();
    for (const p of payRows) {
      const arr = paymentsByBill.get(p.bill_id) ?? [];
      arr.push({
        id: p.id,
        orderId: p.order_id,
        billId: p.bill_id,
        paymentMethod: p.payment_method,
        amount: roundMoney(Number(p.amount)),
        manualConfirmationRef: p.manual_confirmation_ref,
        confirmedBy: p.confirmed_by,
        confirmedByName: p.confirmed_by_name,
        paidAt: p.paid_at
      });
      paymentsByBill.set(p.bill_id, arr);
    }

    const billsByOrder = new Map<number, BillDTO[]>();
    for (const b of billRows) {
      let parsedItems: BillDTO['items'] = [];
      try {
        parsedItems = JSON.parse(b.items_json) as BillDTO['items'];
      } catch {
        parsedItems = [];
      }
      const arr = billsByOrder.get(b.order_id) ?? [];
      arr.push({
        id: b.id,
        orderId: b.order_id,
        billNumber: b.bill_number,
        splitLabel: b.split_label,
        items: parsedItems,
        subtotal: roundMoney(Number(b.subtotal)),
        serviceChargeAmount: roundMoney(Number(b.service_charge_amount)),
        discountAmount: roundMoney(Number(b.discount_amount)),
        totalAmount: roundMoney(Number(b.total_amount)),
        status: b.status,
        createdBy: b.created_by,
        paidAt: b.paid_at,
        createdAt: b.created_at,
        payments: paymentsByBill.get(b.id) ?? []
      });
      billsByOrder.set(b.order_id, arr);
    }

    const itemsByOrder = new Map<number, OrderItemDTO[]>();
    for (const it of itemRows) {
      let addons: OrderItemAddonSnapshot[] = [];
      try {
        addons = JSON.parse(it.addons_json) as OrderItemAddonSnapshot[];
      } catch {
        addons = [];
      }
      const arr = itemsByOrder.get(it.order_id) ?? [];
      arr.push({
        id: it.id,
        orderId: it.order_id,
        menuItemId: it.menu_item_id,
        itemName: it.item_name,
        sizeId: it.size_id,
        sizeName: it.size_name,
        unitPrice: roundMoney(Number(it.unit_price)),
        addons,
        addonsUnitTotal: roundMoney(Number(it.addons_unit_total)),
        quantity: it.quantity,
        lineTotal: roundMoney(Number(it.line_total))
      });
      itemsByOrder.set(it.order_id, arr);
    }

    return orderRows.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      orderType: o.order_type,
      tableId: o.table_id,
      tableLabel: o.table_label,
      status: o.status,
      paymentStatus: o.payment_status,
      customerName: o.customer_name,
      customerPhone: o.customer_phone,
      subtotal: roundMoney(Number(o.subtotal)),
      serviceChargePercent: Number(o.service_charge_percent),
      serviceChargeAmount: roundMoney(Number(o.service_charge_amount)),
      discountType: o.discount_type,
      discountValue: roundMoney(Number(o.discount_value)),
      discountAmount: roundMoney(Number(o.discount_amount)),
      discountAuthorizedBy: o.discount_authorized_by,
      totalAmount: roundMoney(Number(o.total_amount)),
      createdBy: o.created_by,
      createdByName: o.created_by_name,
      sentToKitchenAt: o.sent_to_kitchen_at,
      completedAt: o.completed_at,
      cancelledAt: o.cancelled_at,
      cancelReason: o.cancel_reason,
      createdAt: o.created_at,
      updatedAt: o.updated_at,
      items: itemsByOrder.get(o.id) ?? [],
      bills: billsByOrder.get(o.id) ?? []
    }));
  }

  async getOrderById(orderId: number): Promise<OrderDTO> {
    const row = await this.db.queryOne<OrderRow>(
      `SELECT o.*, u.full_name AS created_by_name
       FROM orders o
       JOIN users u ON u.id = o.created_by
       WHERE o.id = ?`,
      [orderId]
    );
    if (!row) {
      throw new PosAppError('application', 'Order not found.');
    }
    const hydrated = await this.hydrateOrders([row]);
    return hydrated[0];
  }

  async listOrders(filter?: OrderFilter): Promise<OrderDTO[]> {
    const where: string[] = [];
    const params: unknown[] = [];

    if (filter?.status && filter.status !== 'all') {
      where.push('o.status = ?');
      params.push(filter.status);
    }
    if (filter?.orderType && filter.orderType !== 'all') {
      where.push('o.order_type = ?');
      params.push(filter.orderType);
    }
    if (filter?.paymentStatus && filter.paymentStatus !== 'all') {
      where.push('o.payment_status = ?');
      params.push(filter.paymentStatus);
    }
    if (filter?.search && filter.search.trim()) {
      const q = `%${filter.search.trim()}%`;
      where.push(
        '(o.order_number LIKE ? OR o.table_label LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)'
      );
      params.push(q, q, q, q);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const limit = filter?.limit ?? 200;

    const rows = await this.db.queryAll<OrderRow>(
      `SELECT o.*, u.full_name AS created_by_name
       FROM orders o
       JOIN users u ON u.id = o.created_by
       ${whereClause}
       ORDER BY o.id DESC
       LIMIT ?`,
      [...params, limit]
    );

    const hydrated = await this.hydrateOrders(rows);
    if (filter?.startDate || filter?.endDate) {
      return hydrated.filter((o) => {
        const dt = new Date(o.createdAt);
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const d = String(dt.getDate()).padStart(2, '0');
        const day = `${y}-${m}-${d}`;
        if (filter.startDate && day < filter.startDate) return false;
        if (filter.endDate && day > filter.endDate) return false;
        return true;
      });
    }
    return hydrated;
  }

  async createOrder(input: CreateOrderInput): Promise<OrderDTO> {
    const orderId = await this.db.runInTransaction(async () => {
      let tableId: number | null = null;
      let tableLabel: string | null = null;

      if (input.orderType === 'dine_in') {
        if (!input.tableId) {
          throw new PosAppError('application', 'Please select a table for a dine-in order.');
        }
        const tbl = await this.db.queryOne<{ id: number; table_name: string }>(
          'SELECT id, table_name FROM restaurant_tables WHERE id = ?',
          [input.tableId]
        );
        if (!tbl) {
          throw new PosAppError('application', 'Selected table does not exist.');
        }
        tableId = tbl.id;
        tableLabel = tbl.table_name;
      }

      const lines = await this.resolveCartLines(input.orderType, input.items);
      const subtotal = roundMoney(lines.reduce((sum, l) => sum + l.lineTotal, 0));
      const settings = await this.settingsService.getSettings();
      const totals = calculateOrderTotals({
        subtotal,
        serviceChargeEnabled: settings.serviceChargeEnabled,
        serviceChargePercent: settings.serviceChargePercent,
        discountType: 'none',
        discountValue: 0
      });

      const orderNumber = await this.nextOrderNumber();
      const now = nowIso();

      const info = await this.db.run(
        `INSERT INTO orders (
          order_number, order_type, table_id, table_label, status, payment_status,
          customer_name, customer_phone, subtotal, service_charge_percent, service_charge_amount,
          discount_type, discount_value, discount_amount, total_amount, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'pending', 'unpaid', ?, ?, ?, ?, ?, 'none', 0, 0, ?, ?, ?, ?)`,
        [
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
        ]
      );
      const newOrderId = info.lastId;

      for (const l of lines) {
        await this.db.run(
          `INSERT INTO order_items (
            order_id, menu_item_id, item_name, size_id, size_name, unit_price,
            addons_json, addons_unit_total, quantity, line_total, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newOrderId,
            l.menuItemId,
            l.itemName,
            l.sizeId,
            l.sizeName,
            l.unitPrice,
            JSON.stringify(l.addons),
            l.addonsUnitTotal,
            l.quantity,
            l.lineTotal,
            now
          ]
        );
      }

      if (tableId) {
        await this.tableService.syncTableOccupancy(tableId);
      }
      return newOrderId;
    });

    return this.getOrderById(orderId);
  }

  async updatePendingOrder(input: UpdatePendingOrderInput): Promise<OrderDTO> {
    await this.db.runInTransaction(async () => {
      const existing = await this.db.queryOne<{
        id: number;
        status: OrderStatus;
        table_id: number | null;
        discount_type: DiscountType;
        discount_value: number;
        payment_status: PaymentStatus;
      }>(
        'SELECT id, status, table_id, discount_type, discount_value, payment_status FROM orders WHERE id = ?',
        [input.orderId]
      );

      if (!existing) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (existing.status !== 'pending') {
        throw new PosAppError(
          'application',
          'Orders can only be edited before they are sent to the kitchen.'
        );
      }
      if (existing.payment_status !== 'unpaid') {
        throw new PosAppError('application', 'Cannot edit an order that already has payments.');
      }

      let tableId: number | null = null;
      let tableLabel: string | null = null;
      if (input.orderType === 'dine_in') {
        if (!input.tableId) {
          throw new PosAppError('application', 'Please select a table for a dine-in order.');
        }
        const tbl = await this.db.queryOne<{ id: number; table_name: string }>(
          'SELECT id, table_name FROM restaurant_tables WHERE id = ?',
          [input.tableId]
        );
        if (!tbl) {
          throw new PosAppError('application', 'Selected table does not exist.');
        }
        tableId = tbl.id;
        tableLabel = tbl.table_name;
      }

      const lines = await this.resolveCartLines(input.orderType, input.items);
      const subtotal = roundMoney(lines.reduce((sum, l) => sum + l.lineTotal, 0));
      const settings = await this.settingsService.getSettings();
      const totals = calculateOrderTotals({
        subtotal,
        serviceChargeEnabled: settings.serviceChargeEnabled,
        serviceChargePercent: settings.serviceChargePercent,
        discountType: existing.discount_type,
        discountValue: Number(existing.discount_value)
      });

      const now = nowIso();
      await this.db.run(
        `UPDATE orders
         SET order_type = ?, table_id = ?, table_label = ?, customer_name = ?, customer_phone = ?,
             subtotal = ?, service_charge_percent = ?, service_charge_amount = ?,
             discount_amount = ?, total_amount = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.orderType,
          tableId,
          tableLabel,
          (input.customerName ?? '').trim(),
          (input.customerPhone ?? '').trim(),
          totals.subtotal,
          totals.serviceChargePercent,
          totals.serviceChargeAmount,
          totals.discountAmount,
          totals.totalAmount,
          now,
          input.orderId
        ]
      );

      await this.db.run('DELETE FROM order_items WHERE order_id = ?', [input.orderId]);
      for (const l of lines) {
        await this.db.run(
          `INSERT INTO order_items (
            order_id, menu_item_id, item_name, size_id, size_name, unit_price,
            addons_json, addons_unit_total, quantity, line_total, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            input.orderId,
            l.menuItemId,
            l.itemName,
            l.sizeId,
            l.sizeName,
            l.unitPrice,
            JSON.stringify(l.addons),
            l.addonsUnitTotal,
            l.quantity,
            l.lineTotal,
            now
          ]
        );
      }

      await this.db.run("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'", [
        input.orderId
      ]);

      if (existing.table_id && existing.table_id !== tableId) {
        await this.tableService.syncTableOccupancy(existing.table_id);
      }
      if (tableId) {
        await this.tableService.syncTableOccupancy(tableId);
      }
    });

    return this.getOrderById(input.orderId);
  }

  async sendToKitchen(orderId: number): Promise<OrderDTO> {
    await this.db.runInTransaction(async () => {
      const order = await this.db.queryOne<{ id: number; status: OrderStatus }>(
        'SELECT id, status FROM orders WHERE id = ?',
        [orderId]
      );
      if (!order) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (order.status !== 'pending') {
        throw new PosAppError(
          'application',
          'Only pending orders can be sent to the kitchen.'
        );
      }
      const now = nowIso();
      await this.db.run(
        "UPDATE orders SET status = 'preparing', sent_to_kitchen_at = ?, updated_at = ? WHERE id = ?",
        [now, now, orderId]
      );
    });
    return this.getOrderById(orderId);
  }

  async updateOrderStatus(orderId: number, nextStatus: 'preparing' | 'completed'): Promise<OrderDTO> {
    await this.db.runInTransaction(async () => {
      const order = await this.db.queryOne<{
        id: number;
        status: OrderStatus;
        table_id: number | null;
        sent_to_kitchen_at: string | null;
      }>('SELECT id, status, table_id, sent_to_kitchen_at FROM orders WHERE id = ?', [orderId]);
      if (!order) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (order.status === 'cancelled') {
        throw new PosAppError('application', 'Cannot update status of a cancelled order.');
      }
      const now = nowIso();
      if (nextStatus === 'preparing') {
        await this.db.run(
          `UPDATE orders
           SET status = 'preparing',
               sent_to_kitchen_at = COALESCE(sent_to_kitchen_at, ?),
               updated_at = ?
           WHERE id = ?`,
          [now, now, orderId]
        );
      } else {
        await this.db.run(
          `UPDATE orders
           SET status = 'completed',
               completed_at = COALESCE(completed_at, ?),
               updated_at = ?
           WHERE id = ?`,
          [now, now, orderId]
        );
      }
      await this.tableService.syncTableOccupancy(order.table_id);
    });
    return this.getOrderById(orderId);
  }

  async cancelOrder(input: {
    orderId: number;
    actingUserId: number;
    reason?: string;
    overridePin?: string;
  }): Promise<OrderDTO> {
    await this.db.runInTransaction(async () => {
      const actor = await this.authService.getUserById(input.actingUserId);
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
        const approver = await this.authService.verifyOverridePin(input.overridePin, 'cancel_order');
        authorizedBy = approver.id;
      }

      const order = await this.db.queryOne<{
        id: number;
        status: OrderStatus;
        payment_status: PaymentStatus;
        table_id: number | null;
      }>('SELECT id, status, payment_status, table_id FROM orders WHERE id = ?', [input.orderId]);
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
      await this.db.run(
        `UPDATE orders
         SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ?
         WHERE id = ?`,
        [now, authorizedBy, (input.reason ?? '').trim(), now, input.orderId]
      );
      await this.db.run("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'", [
        input.orderId
      ]);
      await this.tableService.syncTableOccupancy(order.table_id);
    });

    return this.getOrderById(input.orderId);
  }

  async transferOrderTable(orderId: number, targetTableId: number): Promise<OrderDTO> {
    await this.db.runInTransaction(async () => {
      const order = await this.db.queryOne<{
        id: number;
        order_type: OrderType;
        table_id: number | null;
        status: OrderStatus;
      }>('SELECT id, order_type, table_id, status FROM orders WHERE id = ?', [orderId]);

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

      const targetTable = await this.db.queryOne<{ id: number; table_name: string }>(
        'SELECT id, table_name FROM restaurant_tables WHERE id = ?',
        [targetTableId]
      );
      if (!targetTable) {
        throw new PosAppError('application', 'Target table not found.');
      }

      const oldTableId = order.table_id;
      await this.db.run(
        'UPDATE orders SET table_id = ?, table_label = ?, updated_at = ? WHERE id = ?',
        [targetTable.id, targetTable.table_name, nowIso(), orderId]
      );

      await this.tableService.syncTableOccupancy(oldTableId);
      await this.tableService.syncTableOccupancy(targetTable.id);
    });

    return this.getOrderById(orderId);
  }

  async mergeOrders(targetOrderId: number, sourceOrderIds: number[]): Promise<OrderDTO> {
    const cleanSources = Array.from(new Set(sourceOrderIds.filter((id) => id !== targetOrderId)));
    if (cleanSources.length === 0) {
      throw new PosAppError('application', 'Select at least one other order to merge.');
    }

    await this.db.runInTransaction(async () => {
      const target = await this.db.queryOne<OrderRow>('SELECT * FROM orders WHERE id = ?', [
        targetOrderId
      ]);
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
        const src = await this.db.queryOne<OrderRow>('SELECT * FROM orders WHERE id = ?', [srcId]);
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

        await this.db.run('UPDATE order_items SET order_id = ? WHERE order_id = ?', [
          targetOrderId,
          srcId
        ]);
        await this.db.run("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'", [
          srcId
        ]);
        await this.db.run(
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
           WHERE id = ?`,
          [now, `Merged into ${target.order_number}`, targetOrderId, now, srcId]
        );
      }

      const subtotalRow = await this.db.queryOne<{ subtotal: number }>(
        'SELECT COALESCE(SUM(line_total), 0) AS subtotal FROM order_items WHERE order_id = ?',
        [targetOrderId]
      );

      const settings = await this.settingsService.getSettings();
      const totals = calculateOrderTotals({
        subtotal: Number(subtotalRow?.subtotal ?? 0),
        serviceChargeEnabled: settings.serviceChargeEnabled,
        serviceChargePercent: settings.serviceChargePercent,
        discountType: target.discount_type,
        discountValue: Number(target.discount_value)
      });

      await this.db.run(
        `UPDATE orders
         SET subtotal = ?, service_charge_percent = ?, service_charge_amount = ?,
             discount_amount = ?, total_amount = ?, updated_at = ?
         WHERE id = ?`,
        [
          totals.subtotal,
          totals.serviceChargePercent,
          totals.serviceChargeAmount,
          totals.discountAmount,
          totals.totalAmount,
          now,
          targetOrderId
        ]
      );

      await this.db.run("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'", [
        targetOrderId
      ]);

      for (const tableId of affectedTables) {
        await this.tableService.syncTableOccupancy(tableId);
      }
    });

    return this.getOrderById(targetOrderId);
  }
}

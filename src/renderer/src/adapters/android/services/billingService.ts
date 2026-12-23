import type { BillDTO, DiscountType, OrderDTO, PaymentMethod } from '../../../../../shared/types';
import { calculateOrderTotals, roundMoney, toPaisa } from '../../../../../shared/calculations';
import { AndroidDatabase, nowIso } from '../database';
import { PosAppError } from '../errors';
import { AndroidAuthService } from './authService';
import { AndroidOrderService } from './orderService';
import { AndroidSettingsService } from './settingsService';
import { AndroidTableService } from './tableService';

export interface SplitByItemsGroup {
  label?: string;
  items: Array<{ orderItemId: number; quantity: number }>;
}

export interface SplitBillInput {
  orderId: number;
  mode: 'equal' | 'by_items';
  splitCount?: number;
  groups?: SplitByItemsGroup[];
  actingUserId: number;
}

export interface PaymentAllocationInput {
  paymentMethod: PaymentMethod;
  amount: number;
  manualConfirmationRef?: string;
}

export class AndroidBillingService {
  private readonly authService: AndroidAuthService;
  private readonly orderService: AndroidOrderService;
  private readonly settingsService: AndroidSettingsService;
  private readonly tableService: AndroidTableService;

  constructor(private readonly db: AndroidDatabase) {
    this.authService = new AndroidAuthService(db);
    this.orderService = new AndroidOrderService(db);
    this.settingsService = new AndroidSettingsService(db);
    this.tableService = new AndroidTableService(db);
  }

  async applyDiscount(input: {
    orderId: number;
    discountType: DiscountType;
    discountValue: number;
    actingUserId: number;
    overridePin?: string;
  }): Promise<OrderDTO> {
    await this.db.runInTransaction(async () => {
      const actor = await this.authService.getUserById(input.actingUserId);
      if (!actor || !actor.isActive) {
        throw new PosAppError('application', 'Active user session required.');
      }

      let authorizedBy = actor.id;
      if (input.discountType !== 'none' && !actor.permissions.apply_discount) {
        if (!input.overridePin) {
          throw new PosAppError(
            'application',
            'Discount authorization required. Enter an authorized Manager or Admin PIN.'
          );
        }
        const approver = await this.authService.verifyOverridePin(
          input.overridePin,
          'apply_discount'
        );
        authorizedBy = approver.id;
      }

      const order = await this.db.queryOne<{
        id: number;
        status: string;
        payment_status: string;
        subtotal: number;
        service_charge_percent: number;
      }>(
        'SELECT id, status, payment_status, subtotal, service_charge_percent FROM orders WHERE id = ?',
        [input.orderId]
      );

      if (!order) {
        throw new PosAppError('application', 'Order not found.');
      }
      if (order.status === 'cancelled') {
        throw new PosAppError('application', 'Cannot apply discount to a cancelled order.');
      }
      if (order.payment_status !== 'unpaid') {
        throw new PosAppError(
          'application',
          'Cannot modify discount after payments have been recorded.'
        );
      }

      if (input.discountType === 'percent' && (input.discountValue < 0 || input.discountValue > 100)) {
        throw new PosAppError('application', 'Discount percentage must be between 0 and 100.');
      }
      if (input.discountType === 'fixed' && input.discountValue < 0) {
        throw new PosAppError('application', 'Discount amount cannot be negative.');
      }

      const scPercent = Number(order.service_charge_percent);
      const totals = calculateOrderTotals({
        subtotal: Number(order.subtotal),
        serviceChargeEnabled: scPercent > 0,
        serviceChargePercent: scPercent,
        discountType: input.discountType,
        discountValue: input.discountValue
      });

      await this.db.run(
        `UPDATE orders
         SET discount_type = ?, discount_value = ?, discount_amount = ?,
             discount_authorized_by = ?, total_amount = ?, updated_at = ?
         WHERE id = ?`,
        [
          totals.discountType,
          totals.discountValue,
          totals.discountAmount,
          input.discountType === 'none' ? null : authorizedBy,
          totals.totalAmount,
          nowIso(),
          input.orderId
        ]
      );

      await this.db.run("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'", [
        input.orderId
      ]);
    });

    return this.orderService.getOrderById(input.orderId);
  }

  private async nextBillNumber(orderNumber: string, suffix: string): Promise<string> {
    const row = await this.db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM bills WHERE order_id IN (SELECT id FROM orders WHERE order_number = ?)',
      [orderNumber]
    );
    return `BILL-${orderNumber}-${suffix}-${Number(row?.cnt ?? 0) + 1}`;
  }

  async ensureFullBill(orderId: number, actingUserId: number): Promise<BillDTO> {
    const order = await this.orderService.getOrderById(orderId);
    if (order.status === 'cancelled') {
      throw new PosAppError('application', 'Cannot generate a bill for a cancelled order.');
    }

    const activeBills = order.bills.filter((b) => b.status !== 'void');
    if (activeBills.length === 1 && toPaisa(activeBills[0].totalAmount) === toPaisa(order.totalAmount)) {
      return activeBills[0];
    }

    if (activeBills.some((b) => b.status === 'paid')) {
      throw new PosAppError(
        'application',
        'Order already has split or paid bills. Manage existing bills directly.'
      );
    }

    await this.db.runInTransaction(async () => {
      await this.db.run("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'", [
        orderId
      ]);

      const snapshotItems = order.items.map((it) => ({
        orderItemId: it.id,
        itemName: it.itemName,
        sizeName: it.sizeName,
        addonsSummary: it.addons.map((a) => a.addonName).join(', '),
        quantity: it.quantity,
        lineTotal: it.lineTotal
      }));

      const billNumber = await this.nextBillNumber(order.orderNumber, 'FULL');
      await this.db.run(
        `INSERT INTO bills (
          order_id, bill_number, split_label, items_json,
          subtotal, service_charge_amount, discount_amount, total_amount,
          status, created_by, created_at
        ) VALUES (?, ?, 'Full Bill', ?, ?, ?, ?, ?, 'unpaid', ?, ?)`,
        [
          orderId,
          billNumber,
          JSON.stringify(snapshotItems),
          order.subtotal,
          order.serviceChargeAmount,
          order.discountAmount,
          order.totalAmount,
          actingUserId,
          nowIso()
        ]
      );
    });

    const refreshed = await this.orderService.getOrderById(orderId);
    return refreshed.bills.find((b) => b.status !== 'void')!;
  }

  async splitOrderBill(input: SplitBillInput): Promise<OrderDTO> {
    await this.db.runInTransaction(async () => {
      const actor = await this.authService.getUserById(input.actingUserId);
      if (!actor || !actor.isActive || !actor.permissions.split_bill) {
        throw new PosAppError('application', 'You do not have permission to split bills.');
      }

      const order = await this.orderService.getOrderById(input.orderId);
      if (order.status === 'cancelled') {
        throw new PosAppError('application', 'Cannot split a cancelled order.');
      }
      if (order.paymentStatus !== 'unpaid' || order.bills.some((b) => b.status === 'paid')) {
        throw new PosAppError(
          'application',
          'Cannot split an order that already has paid bills.'
        );
      }

      await this.db.run("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'", [
        order.id
      ]);

      const now = nowIso();
      if (input.mode === 'equal') {
        const count = input.splitCount ?? 2;
        if (!Number.isInteger(count) || count < 2 || count > 20) {
          throw new PosAppError('application', 'Split count must be between 2 and 20.');
        }

        const totalPaisa = toPaisa(order.totalAmount);
        const subPaisa = toPaisa(order.subtotal);
        const scPaisa = toPaisa(order.serviceChargeAmount);
        const discPaisa = toPaisa(order.discountAmount);

        const baseTotal = Math.floor(totalPaisa / count);
        const baseSub = Math.floor(subPaisa / count);
        const baseSc = Math.floor(scPaisa / count);
        const baseDisc = Math.floor(discPaisa / count);

        for (let i = 0; i < count; i++) {
          const isLast = i === count - 1;
          const partTotal = isLast ? (totalPaisa - baseTotal * (count - 1)) / 100 : baseTotal / 100;
          const partSub = isLast ? (subPaisa - baseSub * (count - 1)) / 100 : baseSub / 100;
          const partSc = isLast ? (scPaisa - baseSc * (count - 1)) / 100 : baseSc / 100;
          const partDisc = isLast ? (discPaisa - baseDisc * (count - 1)) / 100 : baseDisc / 100;

          const billNo = await this.nextBillNumber(order.orderNumber, `S${i + 1}`);
          await this.db.run(
            `INSERT INTO bills (
              order_id, bill_number, split_label, items_json,
              subtotal, service_charge_amount, discount_amount, total_amount,
              status, created_by, created_at
            ) VALUES (?, ?, ?, '[]', ?, ?, ?, ?, 'unpaid', ?, ?)`,
            [
              order.id,
              billNo,
              `Split ${i + 1} of ${count}`,
              roundMoney(partSub),
              roundMoney(partSc),
              roundMoney(partDisc),
              roundMoney(partTotal),
              input.actingUserId,
              now
            ]
          );
        }
      } else {
        const groups = input.groups ?? [];
        if (groups.length < 2) {
          throw new PosAppError('application', 'Please create at least 2 bill groups to split.');
        }

        const itemMap = new Map(order.items.map((it) => [it.id, it]));
        const allocatedQty = new Map<number, number>();
        const groupSubtotals: number[] = [];
        const groupItemsJson: string[] = [];

        for (const g of groups) {
          if (!g.items || g.items.length === 0) {
            throw new PosAppError(
              'application',
              'Each split bill group must include at least one item.'
            );
          }
          let gSub = 0;
          const snapshotList: BillDTO['items'] = [];

          for (const sel of g.items) {
            const orig = itemMap.get(sel.orderItemId);
            if (!orig) {
              throw new PosAppError('application', 'Invalid order item selected for split.');
            }
            if (!Number.isInteger(sel.quantity) || sel.quantity < 1) {
              throw new PosAppError('application', 'Split item quantity must be at least 1.');
            }
            const used = (allocatedQty.get(orig.id) ?? 0) + sel.quantity;
            if (used > orig.quantity) {
              throw new PosAppError(
                'application',
                `Allocated quantity for "${orig.itemName}" exceeds ordered quantity.`
              );
            }
            allocatedQty.set(orig.id, used);

            const unitWithAddons = roundMoney(orig.unitPrice + orig.addonsUnitTotal);
            const partLineTotal = roundMoney(unitWithAddons * sel.quantity);
            gSub = roundMoney(gSub + partLineTotal);
            snapshotList.push({
              orderItemId: orig.id,
              itemName: orig.itemName,
              sizeName: orig.sizeName,
              addonsSummary: orig.addons.map((a) => a.addonName).join(', '),
              quantity: sel.quantity,
              lineTotal: partLineTotal
            });
          }

          groupSubtotals.push(gSub);
          groupItemsJson.push(JSON.stringify(snapshotList));
        }

        for (const orig of order.items) {
          const used = allocatedQty.get(orig.id) ?? 0;
          if (used !== orig.quantity) {
            throw new PosAppError(
              'application',
              `All items must be assigned when splitting. "${orig.itemName}" has ${orig.quantity - used} unassigned quantity.`
            );
          }
        }

        const orderSubPaisa = toPaisa(order.subtotal);
        const orderScPaisa = toPaisa(order.serviceChargeAmount);
        const orderDiscPaisa = toPaisa(order.discountAmount);
        const orderTotalPaisa = toPaisa(order.totalAmount);

        let runningSc = 0;
        let runningDisc = 0;
        let runningTotal = 0;

        for (let idx = 0; idx < groups.length; idx++) {
          const g = groups[idx];
          const isLast = idx === groups.length - 1;
          const gSub = groupSubtotals[idx];
          const ratio = orderSubPaisa > 0 ? toPaisa(gSub) / orderSubPaisa : 1 / groups.length;

          const scPaisa = isLast ? orderScPaisa - runningSc : Math.round(orderScPaisa * ratio);
          const discPaisa = isLast
            ? orderDiscPaisa - runningDisc
            : Math.round(orderDiscPaisa * ratio);
          const totalPaisa = isLast
            ? orderTotalPaisa - runningTotal
            : toPaisa(gSub) + scPaisa - discPaisa;

          runningSc += scPaisa;
          runningDisc += discPaisa;
          runningTotal += totalPaisa;

          const billNo = await this.nextBillNumber(order.orderNumber, `S${idx + 1}`);
          await this.db.run(
            `INSERT INTO bills (
              order_id, bill_number, split_label, items_json,
              subtotal, service_charge_amount, discount_amount, total_amount,
              status, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?)`,
            [
              order.id,
              billNo,
              g.label?.trim() || `Split ${idx + 1} of ${groups.length}`,
              groupItemsJson[idx],
              roundMoney(gSub),
              roundMoney(scPaisa / 100),
              roundMoney(discPaisa / 100),
              roundMoney(totalPaisa / 100),
              input.actingUserId,
              now
            ]
          );
        }
      }
    });

    return this.orderService.getOrderById(input.orderId);
  }

  async payBill(input: {
    billId: number;
    payments: PaymentAllocationInput[];
    actingUserId: number;
    markOrderCompleted?: boolean;
  }): Promise<OrderDTO> {
    const orderId = await this.db.runInTransaction(async () => {
      const actor = await this.authService.getUserById(input.actingUserId);
      if (!actor || !actor.isActive || !actor.permissions.process_payment) {
        throw new PosAppError('application', 'You do not have permission to process payments.');
      }

      const bill = await this.db.queryOne<{
        id: number;
        order_id: number;
        total_amount: number;
        status: 'unpaid' | 'paid' | 'void';
      }>('SELECT id, order_id, total_amount, status FROM bills WHERE id = ?', [input.billId]);

      if (!bill) {
        throw new PosAppError('application', 'Bill not found.');
      }
      if (bill.status !== 'unpaid') {
        throw new PosAppError('application', `Bill is already ${bill.status}.`);
      }

      const order = await this.db.queryOne<{
        id: number;
        status: string;
        table_id: number | null;
        total_amount: number;
      }>('SELECT id, status, table_id, total_amount FROM orders WHERE id = ?', [bill.order_id]);
      if (!order || order.status === 'cancelled') {
        throw new PosAppError('application', 'Cannot pay a cancelled order.');
      }

      if (!input.payments || input.payments.length === 0) {
        throw new PosAppError('application', 'Please allocate at least one payment method.');
      }

      const settings = await this.settingsService.getSettings();
      let allocatedPaisa = 0;

      for (const p of input.payments) {
        if (!settings.enabledPaymentMethods.includes(p.paymentMethod)) {
          throw new PosAppError(
            'application',
            `Payment method "${p.paymentMethod}" is currently disabled in Restaurant Settings.`
          );
        }
        const pPaisa = toPaisa(p.amount);
        if (pPaisa <= 0 || Number.isNaN(pPaisa)) {
          throw new PosAppError('application', 'All payment amounts must be greater than NPR 0.');
        }
        allocatedPaisa += pPaisa;
      }

      const billPaisa = toPaisa(Number(bill.total_amount));
      if (allocatedPaisa !== billPaisa) {
        throw new PosAppError(
          'application',
          `Payment mismatch: allocated NPR ${(allocatedPaisa / 100).toFixed(2)} does not equal bill amount NPR ${(billPaisa / 100).toFixed(2)}.`
        );
      }

      const now = nowIso();
      for (const p of input.payments) {
        const ref =
          p.paymentMethod === 'cash'
            ? (p.manualConfirmationRef ?? '').trim()
            : (p.manualConfirmationRef ?? '').trim() || 'Manually confirmed by staff';
        await this.db.run(
          `INSERT INTO payments (
            order_id, bill_id, payment_method, amount, manual_confirmation_ref, confirmed_by, paid_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [order.id, bill.id, p.paymentMethod, roundMoney(p.amount), ref, input.actingUserId, now]
        );
      }

      await this.db.run("UPDATE bills SET status = 'paid', paid_at = ? WHERE id = ?", [now, bill.id]);

      const unpaidRow = await this.db.queryOne<{ cnt: number }>(
        "SELECT COUNT(*) as cnt FROM bills WHERE order_id = ? AND status = 'unpaid'",
        [order.id]
      );
      const paidRow = await this.db.queryOne<{ s: number }>(
        "SELECT COALESCE(SUM(total_amount), 0) as s FROM bills WHERE order_id = ? AND status = 'paid'",
        [order.id]
      );

      const nextPaymentStatus =
        Number(unpaidRow?.cnt ?? 0) === 0 &&
        toPaisa(Number(paidRow?.s ?? 0)) >= toPaisa(Number(order.total_amount))
          ? 'paid'
          : 'partial';

      let nextOrderStatus = order.status;
      if (nextPaymentStatus === 'paid' && input.markOrderCompleted && order.status !== 'completed') {
        nextOrderStatus = 'completed';
      }

      await this.db.run(
        `UPDATE orders
         SET payment_status = ?,
             status = ?,
             completed_at = CASE WHEN ? = 'completed' AND completed_at IS NULL THEN ? ELSE completed_at END,
             updated_at = ?
         WHERE id = ?`,
        [nextPaymentStatus, nextOrderStatus, nextOrderStatus, now, now, order.id]
      );

      await this.tableService.syncTableOccupancy(order.table_id);
      return order.id;
    });

    return this.orderService.getOrderById(orderId);
  }
}

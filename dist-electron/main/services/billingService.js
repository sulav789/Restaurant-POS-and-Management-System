"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BillingService = void 0;
const calculations_1 = require("../../shared/calculations");
const connection_1 = require("../db/connection");
const errors_1 = require("../utils/errors");
const authService_1 = require("./authService");
const orderService_1 = require("./orderService");
const settingsService_1 = require("./settingsService");
const tableService_1 = require("./tableService");
class BillingService {
    db;
    authService;
    orderService;
    settingsService;
    tableService;
    constructor(db) {
        this.db = db;
        this.authService = new authService_1.AuthService(db);
        this.orderService = new orderService_1.OrderService(db);
        this.settingsService = new settingsService_1.SettingsService(db);
        this.tableService = new tableService_1.TableService(db);
    }
    applyDiscount(input) {
        this.db.runInTransaction(() => {
            const actor = this.authService.getUserById(input.actingUserId);
            if (!actor || !actor.isActive) {
                throw new errors_1.PosAppError('application', 'Active user session required.');
            }
            let authorizedBy = actor.id;
            if (input.discountType !== 'none' && !actor.permissions.apply_discount) {
                if (!input.overridePin) {
                    throw new errors_1.PosAppError('application', 'Discount authorization required. Enter an authorized Manager or Admin PIN.');
                }
                const approver = this.authService.verifyOverridePin(input.overridePin, 'apply_discount');
                authorizedBy = approver.id;
            }
            const order = this.db.raw
                .prepare('SELECT id, status, payment_status, subtotal, service_charge_percent FROM orders WHERE id = ?')
                .get(input.orderId);
            if (!order) {
                throw new errors_1.PosAppError('application', 'Order not found.');
            }
            if (order.status === 'cancelled') {
                throw new errors_1.PosAppError('application', 'Cannot apply discount to a cancelled order.');
            }
            if (order.payment_status !== 'unpaid') {
                throw new errors_1.PosAppError('application', 'Cannot modify discount after payments have been recorded.');
            }
            if (input.discountType === 'percent' && (input.discountValue < 0 || input.discountValue > 100)) {
                throw new errors_1.PosAppError('application', 'Discount percentage must be between 0 and 100.');
            }
            if (input.discountType === 'fixed' && input.discountValue < 0) {
                throw new errors_1.PosAppError('application', 'Discount amount cannot be negative.');
            }
            const scPercent = Number(order.service_charge_percent);
            const totals = (0, calculations_1.calculateOrderTotals)({
                subtotal: Number(order.subtotal),
                serviceChargeEnabled: scPercent > 0,
                serviceChargePercent: scPercent,
                discountType: input.discountType,
                discountValue: input.discountValue
            });
            this.db.raw
                .prepare(`UPDATE orders
           SET discount_type = ?, discount_value = ?, discount_amount = ?,
               discount_authorized_by = ?, total_amount = ?, updated_at = ?
           WHERE id = ?`)
                .run(totals.discountType, totals.discountValue, totals.discountAmount, input.discountType === 'none' ? null : authorizedBy, totals.totalAmount, (0, connection_1.nowIso)(), input.orderId);
            // Void stale unpaid bills
            this.db.raw
                .prepare("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'")
                .run(input.orderId);
        });
        return this.orderService.getOrderById(input.orderId);
    }
    nextBillNumber(orderNumber, suffix) {
        const existingCount = this.db.raw.prepare('SELECT COUNT(*) as cnt FROM bills WHERE order_id IN (SELECT id FROM orders WHERE order_number = ?)').get(orderNumber).cnt;
        return `BILL-${orderNumber}-${suffix}-${existingCount + 1}`;
    }
    ensureFullBill(orderId, actingUserId) {
        const order = this.orderService.getOrderById(orderId);
        if (order.status === 'cancelled') {
            throw new errors_1.PosAppError('application', 'Cannot generate a bill for a cancelled order.');
        }
        const activeBills = order.bills.filter((b) => b.status !== 'void');
        if (activeBills.length === 1 && (0, calculations_1.toPaisa)(activeBills[0].totalAmount) === (0, calculations_1.toPaisa)(order.totalAmount)) {
            return activeBills[0];
        }
        if (activeBills.some((b) => b.status === 'paid')) {
            throw new errors_1.PosAppError('application', 'Order already has split or paid bills. Manage existing bills directly.');
        }
        this.db.runInTransaction(() => {
            this.db.raw
                .prepare("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'")
                .run(orderId);
            const snapshotItems = order.items.map((it) => ({
                orderItemId: it.id,
                itemName: it.itemName,
                sizeName: it.sizeName,
                addonsSummary: it.addons.map((a) => a.addonName).join(', '),
                quantity: it.quantity,
                lineTotal: it.lineTotal
            }));
            const billNumber = this.nextBillNumber(order.orderNumber, 'FULL');
            this.db.raw
                .prepare(`INSERT INTO bills (
            order_id, bill_number, split_label, items_json,
            subtotal, service_charge_amount, discount_amount, total_amount,
            status, created_by, created_at
          ) VALUES (?, ?, 'Full Bill', ?, ?, ?, ?, ?, 'unpaid', ?, ?)`)
                .run(orderId, billNumber, JSON.stringify(snapshotItems), order.subtotal, order.serviceChargeAmount, order.discountAmount, order.totalAmount, actingUserId, (0, connection_1.nowIso)());
        });
        const refreshed = this.orderService.getOrderById(orderId);
        return refreshed.bills.find((b) => b.status !== 'void');
    }
    splitOrderBill(input) {
        this.db.runInTransaction(() => {
            const actor = this.authService.getUserById(input.actingUserId);
            if (!actor || !actor.isActive || !actor.permissions.split_bill) {
                throw new errors_1.PosAppError('application', 'You do not have permission to split bills.');
            }
            const order = this.orderService.getOrderById(input.orderId);
            if (order.status === 'cancelled') {
                throw new errors_1.PosAppError('application', 'Cannot split a cancelled order.');
            }
            if (order.paymentStatus !== 'unpaid' || order.bills.some((b) => b.status === 'paid')) {
                throw new errors_1.PosAppError('application', 'Cannot split an order that already has paid bills.');
            }
            this.db.raw
                .prepare("UPDATE bills SET status = 'void' WHERE order_id = ? AND status = 'unpaid'")
                .run(order.id);
            const now = (0, connection_1.nowIso)();
            const insBill = this.db.raw.prepare(`INSERT INTO bills (
          order_id, bill_number, split_label, items_json,
          subtotal, service_charge_amount, discount_amount, total_amount,
          status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?)`);
            if (input.mode === 'equal') {
                const count = input.splitCount ?? 2;
                if (!Number.isInteger(count) || count < 2 || count > 20) {
                    throw new errors_1.PosAppError('application', 'Split count must be between 2 and 20.');
                }
                const totalPaisa = (0, calculations_1.toPaisa)(order.totalAmount);
                const subPaisa = (0, calculations_1.toPaisa)(order.subtotal);
                const scPaisa = (0, calculations_1.toPaisa)(order.serviceChargeAmount);
                const discPaisa = (0, calculations_1.toPaisa)(order.discountAmount);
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
                    const billNo = this.nextBillNumber(order.orderNumber, `S${i + 1}`);
                    insBill.run(order.id, billNo, `Split ${i + 1} of ${count}`, '[]', (0, calculations_1.roundMoney)(partSub), (0, calculations_1.roundMoney)(partSc), (0, calculations_1.roundMoney)(partDisc), (0, calculations_1.roundMoney)(partTotal), input.actingUserId, now);
                }
            }
            else {
                const groups = input.groups ?? [];
                if (groups.length < 2) {
                    throw new errors_1.PosAppError('application', 'Please create at least 2 bill groups to split.');
                }
                const itemMap = new Map(order.items.map((it) => [it.id, it]));
                const allocatedQty = new Map();
                const groupSubtotals = [];
                const groupItemsJson = [];
                for (const g of groups) {
                    if (!g.items || g.items.length === 0) {
                        throw new errors_1.PosAppError('application', 'Each split bill group must include at least one item.');
                    }
                    let gSub = 0;
                    const snapshotList = [];
                    for (const sel of g.items) {
                        const orig = itemMap.get(sel.orderItemId);
                        if (!orig) {
                            throw new errors_1.PosAppError('application', 'Invalid order item selected for split.');
                        }
                        if (!Number.isInteger(sel.quantity) || sel.quantity < 1) {
                            throw new errors_1.PosAppError('application', 'Split item quantity must be at least 1.');
                        }
                        const used = (allocatedQty.get(orig.id) ?? 0) + sel.quantity;
                        if (used > orig.quantity) {
                            throw new errors_1.PosAppError('application', `Allocated quantity for "${orig.itemName}" exceeds ordered quantity.`);
                        }
                        allocatedQty.set(orig.id, used);
                        const unitWithAddons = (0, calculations_1.roundMoney)(orig.unitPrice + orig.addonsUnitTotal);
                        const partLineTotal = (0, calculations_1.roundMoney)(unitWithAddons * sel.quantity);
                        gSub = (0, calculations_1.roundMoney)(gSub + partLineTotal);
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
                        throw new errors_1.PosAppError('application', `All items must be assigned when splitting. "${orig.itemName}" has ${orig.quantity - used} unassigned quantity.`);
                    }
                }
                const orderSubPaisa = (0, calculations_1.toPaisa)(order.subtotal);
                const orderScPaisa = (0, calculations_1.toPaisa)(order.serviceChargeAmount);
                const orderDiscPaisa = (0, calculations_1.toPaisa)(order.discountAmount);
                const orderTotalPaisa = (0, calculations_1.toPaisa)(order.totalAmount);
                let runningSc = 0;
                let runningDisc = 0;
                let runningTotal = 0;
                groups.forEach((g, idx) => {
                    const isLast = idx === groups.length - 1;
                    const gSub = groupSubtotals[idx];
                    const ratio = orderSubPaisa > 0 ? (0, calculations_1.toPaisa)(gSub) / orderSubPaisa : 1 / groups.length;
                    const scPaisa = isLast ? orderScPaisa - runningSc : Math.round(orderScPaisa * ratio);
                    const discPaisa = isLast
                        ? orderDiscPaisa - runningDisc
                        : Math.round(orderDiscPaisa * ratio);
                    const totalPaisa = isLast
                        ? orderTotalPaisa - runningTotal
                        : (0, calculations_1.toPaisa)(gSub) + scPaisa - discPaisa;
                    runningSc += scPaisa;
                    runningDisc += discPaisa;
                    runningTotal += totalPaisa;
                    const billNo = this.nextBillNumber(order.orderNumber, `S${idx + 1}`);
                    insBill.run(order.id, billNo, g.label?.trim() || `Split ${idx + 1} of ${groups.length}`, groupItemsJson[idx], (0, calculations_1.roundMoney)(gSub), (0, calculations_1.roundMoney)(scPaisa / 100), (0, calculations_1.roundMoney)(discPaisa / 100), (0, calculations_1.roundMoney)(totalPaisa / 100), input.actingUserId, now);
                });
            }
        });
        return this.orderService.getOrderById(input.orderId);
    }
    payBill(input) {
        const orderId = this.db.runInTransaction(() => {
            const actor = this.authService.getUserById(input.actingUserId);
            if (!actor || !actor.isActive || !actor.permissions.process_payment) {
                throw new errors_1.PosAppError('application', 'You do not have permission to process payments.');
            }
            const bill = this.db.raw
                .prepare('SELECT * FROM bills WHERE id = ?')
                .get(input.billId);
            if (!bill) {
                throw new errors_1.PosAppError('application', 'Bill not found.');
            }
            if (bill.status !== 'unpaid') {
                throw new errors_1.PosAppError('application', `Bill is already ${bill.status}.`);
            }
            const order = this.db.raw
                .prepare('SELECT id, status, table_id, total_amount FROM orders WHERE id = ?')
                .get(bill.order_id);
            if (!order || order.status === 'cancelled') {
                throw new errors_1.PosAppError('application', 'Cannot pay a cancelled order.');
            }
            if (!input.payments || input.payments.length === 0) {
                throw new errors_1.PosAppError('application', 'Please allocate at least one payment method.');
            }
            const settings = this.settingsService.getSettings();
            let allocatedPaisa = 0;
            for (const p of input.payments) {
                if (!settings.enabledPaymentMethods.includes(p.paymentMethod)) {
                    throw new errors_1.PosAppError('application', `Payment method "${p.paymentMethod}" is currently disabled in Restaurant Settings.`);
                }
                const pPaisa = (0, calculations_1.toPaisa)(p.amount);
                if (pPaisa <= 0 || Number.isNaN(pPaisa)) {
                    throw new errors_1.PosAppError('application', 'All payment amounts must be greater than NPR 0.');
                }
                allocatedPaisa += pPaisa;
            }
            const billPaisa = (0, calculations_1.toPaisa)(Number(bill.total_amount));
            if (allocatedPaisa !== billPaisa) {
                throw new errors_1.PosAppError('application', `Payment mismatch: allocated NPR ${(allocatedPaisa / 100).toFixed(2)} does not equal bill amount NPR ${(billPaisa / 100).toFixed(2)}.`);
            }
            const now = (0, connection_1.nowIso)();
            const insPay = this.db.raw.prepare(`INSERT INTO payments (
          order_id, bill_id, payment_method, amount, manual_confirmation_ref, confirmed_by, paid_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`);
            for (const p of input.payments) {
                const ref = p.paymentMethod === 'cash'
                    ? (p.manualConfirmationRef ?? '').trim()
                    : (p.manualConfirmationRef ?? '').trim() || 'Manually confirmed by staff';
                insPay.run(order.id, bill.id, p.paymentMethod, (0, calculations_1.roundMoney)(p.amount), ref, input.actingUserId, now);
            }
            this.db.raw
                .prepare("UPDATE bills SET status = 'paid', paid_at = ? WHERE id = ?")
                .run(now, bill.id);
            const unpaidBillsCount = this.db.raw
                .prepare("SELECT COUNT(*) as cnt FROM bills WHERE order_id = ? AND status = 'unpaid'")
                .get(order.id).cnt;
            const paidBillsSum = this.db.raw
                .prepare("SELECT COALESCE(SUM(total_amount), 0) as s FROM bills WHERE order_id = ? AND status = 'paid'")
                .get(order.id).s;
            const nextPaymentStatus = unpaidBillsCount === 0 && (0, calculations_1.toPaisa)(Number(paidBillsSum)) >= (0, calculations_1.toPaisa)(Number(order.total_amount))
                ? 'paid'
                : 'partial';
            let nextOrderStatus = order.status;
            if (nextPaymentStatus === 'paid' && input.markOrderCompleted && order.status !== 'completed') {
                nextOrderStatus = 'completed';
            }
            this.db.raw
                .prepare(`UPDATE orders
           SET payment_status = ?,
               status = ?,
               completed_at = CASE WHEN ? = 'completed' AND completed_at IS NULL THEN ? ELSE completed_at END,
               updated_at = ?
           WHERE id = ?`)
                .run(nextPaymentStatus, nextOrderStatus, nextOrderStatus, now, now, order.id);
            this.tableService.syncTableOccupancy(order.table_id);
            return order.id;
        });
        return this.orderService.getOrderById(orderId);
    }
}
exports.BillingService = BillingService;
//# sourceMappingURL=billingService.js.map
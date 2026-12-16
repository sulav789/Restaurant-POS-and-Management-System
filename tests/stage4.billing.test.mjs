import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PosDatabase } = require('../dist-electron/main/db/connection.js');
const { AuthService } = require('../dist-electron/main/services/authService.js');
const { MenuService } = require('../dist-electron/main/services/menuService.js');
const { TableService } = require('../dist-electron/main/services/tableService.js');
const { OrderService } = require('../dist-electron/main/services/orderService.js');
const { BillingService } = require('../dist-electron/main/services/billingService.js');
const { PrinterService } = require('../dist-electron/main/services/printerService.js');

function setupEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-stage4-'));
  const db = new PosDatabase(path.join(dir, 'pos.sqlite'));
  const auth = new AuthService(db);
  const admin = auth.completeInitialSetup({ username: 'admin', password: 'password123', pin: '1234' });
  const cashier = auth.createUser({
    username: 'cashier1',
    fullName: 'Anita Gurung',
    role: 'Cashier',
    pin: '7777'
  });
  return {
    dir,
    db,
    admin,
    cashier,
    menu: new MenuService(db),
    tables: new TableService(db),
    orders: new OrderService(db),
    billing: new BillingService(db),
    printer: new PrinterService(db),
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('Stage 4: Discount authorization, split payments validation, and table release', async () => {
  const { dir, cashier, menu, tables, orders, billing, printer, cleanup } = setupEnv();
  try {
    const t = tables.listTables();
    const burger = menu.listMenuItems().find((i) => i.name === 'Chicken Burger'); // 360 dine-in
    const momo = menu.listMenuItems().find((i) => i.name === 'Chicken Momo'); // 220 dine-in

    const order = orders.createOrder({
      orderType: 'dine_in',
      tableId: t[0].id,
      items: [
        { menuItemId: burger.id, quantity: 2 }, // 720
        { menuItemId: momo.id, quantity: 5 } // 1100
      ],
      createdBy: cashier.id
    });
    // Subtotal = 1820, SC 10% = 182, Gross = 2002
    assert.equal(order.totalAmount, 2002);

    // Cashier lacks apply_discount permission -> requires Manager/Admin override PIN
    assert.throws(() => {
      billing.applyDiscount({
        orderId: order.id,
        discountType: 'fixed',
        discountValue: 2,
        actingUserId: cashier.id
      });
    }, /Discount authorization required/);

    const discounted = billing.applyDiscount({
      orderId: order.id,
      discountType: 'fixed',
      discountValue: 2,
      actingUserId: cashier.id,
      overridePin: '1234'
    });
    assert.equal(discounted.totalAmount, 2000);

    const bill = billing.ensureFullBill(order.id, cashier.id);
    assert.equal(bill.totalAmount, 2000);

    // Split payment mismatch must be rejected
    assert.throws(() => {
      billing.payBill({
        billId: bill.id,
        payments: [
          { paymentMethod: 'cash', amount: 1000 },
          { paymentMethod: 'fonepay', amount: 500 }
        ],
        actingUserId: cashier.id
      });
    }, /Payment mismatch/);

    // Exact split payment across Cash + Fonepay + eSewa = 2000
    orders.sendToKitchen(order.id);
    const paidOrder = billing.payBill({
      billId: bill.id,
      payments: [
        { paymentMethod: 'cash', amount: 1000 },
        { paymentMethod: 'fonepay', amount: 500, manualConfirmationRef: 'FP-9981' },
        { paymentMethod: 'esewa', amount: 500 }
      ],
      actingUserId: cashier.id,
      markOrderCompleted: true
    });

    assert.equal(paidOrder.paymentStatus, 'paid');
    assert.equal(paidOrder.status, 'completed');
    assert.equal(paidOrder.bills[0].payments.length, 3);

    // Table 1 is automatically released back to available
    const t1 = tables.listTables().find((x) => x.id === t[0].id);
    assert.equal(t1.status, 'available');

    // Generate PDF invoice and 58mm/80mm receipt HTML
    const pdfPath = path.join(dir, 'invoice.pdf');
    await printer.generateInvoicePdf({ orderId: paidOrder.id, outputPath: pdfPath });
    assert.ok(fs.existsSync(pdfPath));
    assert.ok(fs.statSync(pdfPath).size > 500);
    const html = printer.buildReceiptHtml(paidOrder, paidOrder.bills[0], {
      restaurantName: 'Test Kitchen',
      address: 'Kathmandu',
      phone: '01-4444444',
      tagline: '',
      receiptFooter: 'Thanks',
      currencyCode: 'NPR',
      serviceChargeEnabled: true,
      serviceChargePercent: 10,
      receiptWidth: '58mm',
      printerName: '',
      enabledPaymentMethods: ['cash', 'fonepay', 'esewa', 'khalti'],
      themeMode: 'light',
      setupCompleted: true,
      updatedAt: ''
    });
    assert.ok(html.includes('58mm'));
    assert.ok(html.includes('Fonepay QR (Manual)'));
  } finally {
    cleanup();
  }
});

test('Stage 4: Split bills equally and by items preserve exact total', () => {
  const { cashier, menu, orders, billing, cleanup } = setupEnv();
  try {
    const tea = menu.listMenuItems().find((i) => i.name === 'Masala Tea'); // 75 takeaway
    const momo = menu.listMenuItems().find((i) => i.name === 'Chicken Momo'); // 210 takeaway

    const order = orders.createOrder({
      orderType: 'takeaway',
      items: [
        { menuItemId: tea.id, quantity: 2 }, // 150
        { menuItemId: momo.id, quantity: 1 } // 210
      ],
      createdBy: cashier.id
    });
    // Subtotal 360 + 10% SC (36) = 396

    // Equal 3-way split
    const eqSplit = billing.splitOrderBill({
      orderId: order.id,
      mode: 'equal',
      splitCount: 3,
      actingUserId: cashier.id
    });
    const activeEq = eqSplit.bills.filter((b) => b.status !== 'void');
    assert.equal(activeEq.length, 3);
    assert.equal(
      activeEq.reduce((s, b) => s + b.totalAmount, 0),
      396
    );

    // Split by items
    const teaItem = eqSplit.items.find((i) => i.itemName === 'Masala Tea');
    const momoItem = eqSplit.items.find((i) => i.itemName === 'Chicken Momo');
    const itemSplit = billing.splitOrderBill({
      orderId: order.id,
      mode: 'by_items',
      groups: [
        { label: 'Guest A', items: [{ orderItemId: teaItem.id, quantity: 2 }] },
        { label: 'Guest B', items: [{ orderItemId: momoItem.id, quantity: 1 }] }
      ],
      actingUserId: cashier.id
    });
    const activeByItems = itemSplit.bills.filter((b) => b.status !== 'void');
    assert.equal(activeByItems.length, 2);
    assert.equal(
      Math.round(activeByItems.reduce((s, b) => s + b.totalAmount, 0) * 100),
      39600
    );

    // Pay first split only -> order becomes partial
    const afterFirst = billing.payBill({
      billId: activeByItems[0].id,
      payments: [{ paymentMethod: 'cash', amount: activeByItems[0].totalAmount }],
      actingUserId: cashier.id
    });
    assert.equal(afterFirst.paymentStatus, 'partial');

    // Pay second split -> order becomes paid
    const afterSecond = billing.payBill({
      billId: activeByItems[1].id,
      payments: [{ paymentMethod: 'khalti', amount: activeByItems[1].totalAmount }],
      actingUserId: cashier.id
    });
    assert.equal(afterSecond.paymentStatus, 'paid');
  } finally {
    cleanup();
  }
});

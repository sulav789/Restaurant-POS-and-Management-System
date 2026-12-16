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
const { OrderService } = require('../dist-electron/main/services/orderService.js');
const { BillingService } = require('../dist-electron/main/services/billingService.js');
const { ReportService } = require('../dist-electron/main/services/reportService.js');
const { CashService } = require('../dist-electron/main/services/cashService.js');

function setupEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-stage5-'));
  const db = new PosDatabase(path.join(dir, 'pos.sqlite'));
  const auth = new AuthService(db);
  const admin = auth.completeInitialSetup({ username: 'admin', password: 'password123', pin: '1234' });
  return {
    dir,
    db,
    admin,
    menu: new MenuService(db),
    orders: new OrderService(db),
    billing: new BillingService(db),
    reports: new ReportService(db),
    cash: new CashService(db),
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('Stage 5: Dashboard summary, sales reports, Excel/PDF exports, and cash balance tracking', async () => {
  const { dir, admin, menu, orders, billing, reports, cash, cleanup } = setupEnv();
  try {
    // Open cash session with NPR 5,000
    const opened = cash.openCashSession({
      openingBalance: 5000,
      notes: 'Morning float',
      actingUserId: admin.id
    });
    assert.equal(opened.openingBalance, 5000);
    assert.equal(opened.status, 'open');

    // Second concurrent open session must fail
    assert.throws(() => {
      cash.openCashSession({ openingBalance: 1000, actingUserId: admin.id });
    }, /already active/);

    const momo = menu.listMenuItems().find((i) => i.name === 'Chicken Momo'); // 210 takeaway
    const order = orders.createOrder({
      orderType: 'takeaway',
      items: [{ menuItemId: momo.id, quantity: 2 }], // 420 + 42 SC = 462
      createdBy: admin.id
    });
    const bill = billing.ensureFullBill(order.id, admin.id);
    billing.payBill({
      billId: bill.id,
      payments: [
        { paymentMethod: 'cash', amount: 262 },
        { paymentMethod: 'esewa', amount: 200 }
      ],
      actingUserId: admin.id,
      markOrderCompleted: true
    });

    // Dashboard summary matches exact DB payments
    const dash = reports.getDashboardSummary();
    assert.equal(dash.todayTotalSales, 462);
    assert.equal(dash.todayCashPayments, 262);
    assert.equal(dash.todayQrPayments, 200);
    assert.equal(dash.todayOrderCount, 1);

    // Daily/Weekly/Monthly reports
    const daily = reports.getSalesReport({ period: 'daily' });
    assert.equal(daily.totalSales, 462);
    assert.equal(daily.totalOrders, 1);
    assert.equal(daily.bestSellingItems[0].itemName, 'Chicken Momo');

    const weekly = reports.getSalesReport({ period: 'weekly' });
    assert.equal(weekly.totalSales, 462);

    const monthly = reports.getSalesReport({ period: 'monthly' });
    assert.equal(monthly.totalSales, 462);

    // Excel & PDF export
    const xlsxPath = path.join(dir, 'report.xlsx');
    const pdfPath = path.join(dir, 'report.pdf');
    await reports.exportReportExcel({ period: 'daily', outputPath: xlsxPath });
    await reports.exportReportPdf({ period: 'daily', outputPath: pdfPath });
    assert.ok(fs.existsSync(xlsxPath) && fs.statSync(xlsxPath).size > 1000);
    assert.ok(fs.existsSync(pdfPath) && fs.statSync(pdfPath).size > 500);

    // Active cash session reflects expected cash balance = 5000 + 262 = 5262
    const active = cash.getActiveCashSession();
    assert.equal(active.recordedCashSales, 262);
    assert.equal(active.expectedCashBalance, 5262);

    // Close cash session with actual 5250 -> variance -12
    const closed = cash.closeCashSession({
      sessionId: active.id,
      closingBalance: 5250,
      actingUserId: admin.id
    });
    assert.equal(closed.status, 'closed');
    assert.equal(closed.expectedCashBalance, 5262);
    assert.equal(closed.variance, -12);
  } finally {
    cleanup();
  }
});

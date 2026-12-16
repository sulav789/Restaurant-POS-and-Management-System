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

function setupEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-stage3-'));
  const db = new PosDatabase(path.join(dir, 'pos.sqlite'));
  const auth = new AuthService(db);
  const admin = auth.completeInitialSetup({ username: 'admin', password: 'password123', pin: '1234' });
  const waiter = auth.createUser({
    username: 'waiter1',
    fullName: 'Suman Rai',
    role: 'Waiter',
    pin: '2222'
  });
  return {
    db,
    admin,
    waiter,
    menu: new MenuService(db),
    tables: new TableService(db),
    orders: new OrderService(db),
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('Stage 3: Unique order numbering, dine-in vs takeaway pricing, editing before kitchen, and kitchen lock', () => {
  const { admin, waiter, menu, tables, orders, cleanup } = setupEnv();
  try {
    const tableList = tables.listTables();
    const pizza = menu.listMenuItems().find((i) => i.name === 'Chicken Pizza');
    const medium = pizza.sizes.find((s) => s.sizeName === 'Medium');
    const extraCheese = pizza.addons.find((a) => a.addonName === 'Extra Cheese');

    // Order 1: Dine-in on Table 1
    const o1 = orders.createOrder({
      orderType: 'dine_in',
      tableId: tableList[0].id,
      customerName: 'Aarav',
      items: [{ menuItemId: pizza.id, sizeId: medium.id, addonIds: [extraCheese.id], quantity: 2 }],
      createdBy: waiter.id
    });

    // Order 2: Takeaway created immediately after
    const o2 = orders.createOrder({
      orderType: 'takeaway',
      items: [{ menuItemId: pizza.id, sizeId: medium.id, addonIds: [], quantity: 1 }],
      createdBy: waiter.id
    });

    assert.match(o1.orderNumber, /^\d{8}-001$/);
    assert.match(o2.orderNumber, /^\d{8}-002$/);
    assert.notEqual(o1.orderNumber, o2.orderNumber);

    // Dine-in vs Takeaway prices differ: Medium Chicken Pizza (760 dine-in + 120 cheese = 880 * 2 = 1760 subtotal)
    assert.equal(o1.subtotal, 1760);
    assert.equal(o1.serviceChargeAmount, 176); // 10%
    assert.equal(o1.totalAmount, 1936);

    // Takeaway: Medium Chicken Pizza = 740 subtotal + 10% = 814
    assert.equal(o2.subtotal, 740);
    assert.equal(o2.totalAmount, 814);

    // Table 1 is now occupied
    const t1After = tables.listTables().find((t) => t.id === tableList[0].id);
    assert.equal(t1After.status, 'occupied');

    // Edit o1 before sending to kitchen
    const o1Edited = orders.updatePendingOrder({
      orderId: o1.id,
      orderType: 'dine_in',
      tableId: tableList[0].id,
      customerName: 'Aarav K.',
      items: [{ menuItemId: pizza.id, sizeId: medium.id, addonIds: [extraCheese.id], quantity: 1 }]
    });
    assert.equal(o1Edited.subtotal, 880);
    assert.equal(o1Edited.customerName, 'Aarav K.');

    // Waiter manually sends o1 to kitchen -> status becomes preparing
    const o1Kitchen = orders.sendToKitchen(o1.id);
    assert.equal(o1Kitchen.status, 'preparing');
    assert.ok(o1Kitchen.sentToKitchenAt);

    // Editing after sending to kitchen must fail
    assert.throws(() => {
      orders.updatePendingOrder({
        orderId: o1.id,
        orderType: 'dine_in',
        tableId: tableList[0].id,
        items: [{ menuItemId: pizza.id, sizeId: medium.id, quantity: 3 }]
      });
    }, /already been sent to the kitchen/);

    // Waiter cannot cancel without override PIN; Admin PIN works
    assert.throws(() => {
      orders.cancelOrder({ orderId: o2.id, actingUserId: waiter.id, reason: 'Changed mind' });
    }, /Manager or Admin PIN/);

    const o2Cancelled = orders.cancelOrder({
      orderId: o2.id,
      actingUserId: waiter.id,
      reason: 'Customer left',
      overridePin: '1234'
    });
    assert.equal(o2Cancelled.status, 'cancelled');
    assert.equal(admin.id > 0, true);
  } finally {
    cleanup();
  }
});

test('Stage 3: Table transfer, merging orders across tables, and search/filter', () => {
  const { waiter, menu, tables, orders, cleanup } = setupEnv();
  try {
    const t = tables.listTables();
    const momo = menu.listMenuItems().find((i) => i.name === 'Chicken Momo');
    const tea = menu.listMenuItems().find((i) => i.name === 'Masala Tea');

    const o1 = orders.createOrder({
      orderType: 'dine_in',
      tableId: t[0].id,
      customerName: 'Prakash',
      customerPhone: '9841000001',
      items: [{ menuItemId: momo.id, quantity: 2 }],
      createdBy: waiter.id
    });

    const o2 = orders.createOrder({
      orderType: 'dine_in',
      tableId: t[1].id,
      items: [{ menuItemId: tea.id, quantity: 3 }],
      createdBy: waiter.id
    });

    // Transfer o2 from Table 2 -> Table 3
    const o2Transferred = orders.transferOrderTable(o2.id, t[2].id);
    assert.equal(o2Transferred.tableId, t[2].id);

    let tableSnapshot = tables.listTables();
    assert.equal(tableSnapshot.find((x) => x.id === t[1].id).status, 'available');
    assert.equal(tableSnapshot.find((x) => x.id === t[2].id).status, 'occupied');

    // Merge o2 (Table 3) into o1 (Table 1)
    const merged = orders.mergeOrders(o1.id, [o2.id]);
    assert.equal(merged.items.length, 2);
    assert.equal(merged.subtotal, 220 * 2 + 80 * 3); // 440 + 240 = 680

    tableSnapshot = tables.listTables();
    assert.equal(tableSnapshot.find((x) => x.id === t[2].id).status, 'available');
    assert.equal(tableSnapshot.find((x) => x.id === t[0].id).status, 'occupied');

    // Search by phone number
    const byPhone = orders.listOrders({ search: '9841000001' });
    assert.equal(byPhone.length, 1);
    assert.equal(byPhone[0].id, o1.id);
  } finally {
    cleanup();
  }
});

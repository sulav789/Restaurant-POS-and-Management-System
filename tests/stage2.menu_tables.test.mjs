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
const { SettingsService } = require('../dist-electron/main/services/settingsService.js');

function setupDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-stage2-'));
  const db = new PosDatabase(path.join(dir, 'pos.sqlite'));
  const auth = new AuthService(db);
  auth.completeInitialSetup({ username: 'admin', password: 'password123', pin: '1234' });
  return {
    db,
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('Stage 2: Menu CRUD works after deleting all sample data and supports sizes, add-ons, and dine-in/takeaway prices', () => {
  const { db, cleanup } = setupDb();
  try {
    const menu = new MenuService(db);

    // Verify sample data can be completely deleted
    for (const cat of menu.listCategories()) {
      menu.deleteCategory(cat.id);
    }
    assert.equal(menu.listCategories().length, 0);
    assert.equal(menu.listMenuItems().length, 0);

    // Create custom category and item with sizes and add-ons
    const pizzaCat = menu.createCategory('Woodfired Pizza');
    const item = menu.saveMenuItem({
      categoryId: pizzaCat.id,
      name: 'Himalayan Chicken Pizza',
      dineInPrice: 700,
      takeawayPrice: 680,
      hasSizes: true,
      sizes: [
        { sizeName: 'Small', dineInPrice: 550, takeawayPrice: 520 },
        { sizeName: 'Medium', dineInPrice: 780, takeawayPrice: 750 },
        { sizeName: 'Large', dineInPrice: 1050, takeawayPrice: 1000 }
      ],
      addons: [
        { addonName: 'Extra Cheese', dineInPrice: 120, takeawayPrice: 120 },
        { addonName: 'Extra Toppings', dineInPrice: 100, takeawayPrice: 90 }
      ]
    });

    assert.equal(item.sizes.length, 3);
    assert.equal(item.addons.length, 2);
    assert.equal(item.sizes[1].dineInPrice, 780);
    assert.equal(item.sizes[1].takeawayPrice, 750);

    // Edit item
    const updated = menu.saveMenuItem({
      id: item.id,
      categoryId: pizzaCat.id,
      name: 'Chicken Pizza',
      dineInPrice: 720,
      takeawayPrice: 690,
      hasSizes: true,
      sizes: [
        { sizeName: 'Small', dineInPrice: 560, takeawayPrice: 530 },
        { sizeName: 'Large', dineInPrice: 1100, takeawayPrice: 1050 }
      ],
      addons: [{ addonName: 'Extra Cheese', dineInPrice: 130, takeawayPrice: 130 }]
    });
    assert.equal(updated.name, 'Chicken Pizza');
    assert.equal(updated.sizes.length, 2);
    assert.equal(updated.addons.length, 1);
  } finally {
    cleanup();
  }
});

test('Stage 2: Table CRUD, bulk table count configuration, and restaurant settings persistence', () => {
  const { db, cleanup } = setupDb();
  try {
    const tables = new TableService(db);
    const settings = new SettingsService(db);

    assert.equal(tables.listTables().length, 12);

    // Increase table count to 15
    tables.configureTableCount(15);
    assert.equal(tables.listTables().length, 15);

    // Decrease table count to 6
    tables.configureTableCount(6);
    assert.equal(tables.listTables().length, 6);

    // Add custom table & update name/status
    const vip = tables.createTable({ tableNumber: 99, tableName: 'Garden Patio 1' });
    assert.equal(vip.tableNumber, 99);
    const updatedVip = tables.updateTable({
      id: vip.id,
      tableName: 'Garden Patio VIP',
      status: 'reserved'
    });
    assert.equal(updatedVip.status, 'reserved');
    assert.equal(updatedVip.tableName, 'Garden Patio VIP');

    tables.deleteTable(vip.id);
    assert.equal(tables.listTables().length, 6);

    // Restaurant settings
    const updatedSettings = settings.updateSettings({
      restaurantName: 'Kathmandu Courtyard',
      address: 'Jhamsikhel, Lalitpur',
      phone: '01-5551234',
      serviceChargeEnabled: true,
      serviceChargePercent: 10,
      receiptWidth: '58mm',
      themeMode: 'dark'
    });
    assert.equal(updatedSettings.restaurantName, 'Kathmandu Courtyard');
    assert.equal(updatedSettings.receiptWidth, '58mm');
    assert.equal(updatedSettings.themeMode, 'dark');
  } finally {
    cleanup();
  }
});

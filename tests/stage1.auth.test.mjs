import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PosDatabase } = require('../dist-electron/main/db/connection.js');
const { AuthService } = require('../dist-electron/main/services/authService.js');
const { SettingsService } = require('../dist-electron/main/services/settingsService.js');

function createTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-stage1-'));
  const dbPath = path.join(dir, 'pos.sqlite');
  const db = new PosDatabase(dbPath);
  return {
    db,
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('Stage 1: Initial Admin setup runs once, hashes credentials, seeds demo data, and supports password/PIN login', () => {
  const { db, cleanup } = createTempDb();
  try {
    const auth = new AuthService(db);
    const settings = new SettingsService(db);

    assert.equal(auth.getSetupStatus().setupCompleted, false);

    const admin = auth.completeInitialSetup({
      restaurantName: 'Pokhara Spice House',
      username: 'owner',
      fullName: 'Sita Gurung',
      password: 'secret-password',
      pin: '1234'
    });

    assert.equal(admin.role, 'Admin');
    assert.equal(admin.permissions.manage_users, true);
    assert.equal(auth.getSetupStatus().setupCompleted, true);
    assert.equal(settings.getSettings().restaurantName, 'Pokhara Spice House');

    // Second initial setup must be rejected
    assert.throws(() => {
      auth.completeInitialSetup({
        username: 'attacker',
        password: 'password123'
      });
    }, /Initial setup has already been completed/);

    // Verify password & PIN are hashed, never stored in plain text
    const rawUser = db.raw.prepare('SELECT password_hash, pin_hash FROM users WHERE id = ?').get(admin.id);
    assert.notEqual(rawUser.password_hash, 'secret-password');
    assert.ok(rawUser.password_hash.includes(':'));
    assert.notEqual(rawUser.pin_hash, '1234');
    assert.ok(rawUser.pin_hash.includes(':'));

    // Login via password and PIN
    const loggedByPwd = auth.loginWithPassword('owner', 'secret-password');
    assert.equal(loggedByPwd.id, admin.id);
    const loggedByPin = auth.loginWithPin('1234');
    assert.equal(loggedByPin.id, admin.id);

    // Invalid credentials fail
    assert.throws(() => auth.loginWithPassword('owner', 'wrong'), /Invalid username or password/);
    assert.throws(() => auth.loginWithPin('9999'), /Invalid staff PIN/);

    // Sample data was initialized in SQLite
    const categoriesCount = db.raw.prepare('SELECT COUNT(*) as c FROM menu_categories').get().c;
    const tablesCount = db.raw.prepare('SELECT COUNT(*) as c FROM restaurant_tables').get().c;
    assert.ok(categoriesCount >= 8);
    assert.equal(tablesCount, 12);
  } finally {
    cleanup();
  }
});

test('Stage 1: Staff CRUD, roles, granular permissions, and override PIN verification', () => {
  const { db, cleanup } = createTempDb();
  try {
    const auth = new AuthService(db);
    const admin = auth.completeInitialSetup({
      username: 'admin',
      password: 'admin-password',
      pin: '0000'
    });

    const cashier = auth.createUser({
      username: 'cashier1',
      fullName: 'Ram Thapa',
      role: 'Cashier',
      password: 'cashier-password',
      pin: '1122'
    });
    assert.equal(cashier.role, 'Cashier');
    assert.equal(cashier.permissions.process_payment, true);
    assert.equal(cashier.permissions.apply_discount, false);
    assert.equal(cashier.permissions.manage_menu, false);

    const waiter = auth.createUser({
      username: 'waiter1',
      fullName: 'Bikash Rai',
      role: 'Waiter',
      pin: '3344'
    });
    assert.equal(waiter.role, 'Waiter');
    assert.equal(waiter.permissions.send_to_kitchen, true);
    assert.equal(waiter.permissions.process_payment, false);

    // Duplicate PIN must be rejected
    assert.throws(() => {
      auth.createUser({
        username: 'manager1',
        fullName: 'Maya Shrestha',
        role: 'Manager',
        pin: '1122'
      });
    }, /already assigned/);

    // Admin can grant discount permission to cashier and reset PIN
    const updatedCashier = auth.updateUser(
      {
        id: cashier.id,
        pin: '5566',
        permissions: { apply_discount: true }
      },
      admin.id
    );
    assert.equal(updatedCashier.permissions.apply_discount, true);
    assert.throws(() => auth.loginWithPin('1122'), /Invalid staff PIN/);
    assert.equal(auth.loginWithPin('5566').id, cashier.id);

    // Override PIN verification checks permission
    assert.throws(() => auth.verifyOverridePin('3344', 'apply_discount'), /not authorized/);
    assert.equal(auth.verifyOverridePin('0000', 'apply_discount').id, admin.id);

    // Delete staff without history works; deleting self fails
    assert.throws(() => auth.deleteUser(admin.id, admin.id), /cannot delete/);
    auth.deleteUser(waiter.id, admin.id);
    assert.equal(auth.listUsers().length, 2);
  } finally {
    cleanup();
  }
});

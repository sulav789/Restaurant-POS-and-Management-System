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
const { BackupService } = require('../dist-electron/main/services/backupService.js');

test('Stage 6: Auto backup, manual backup, corrupt file rejection, and full data restoration + persistence across reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-stage6-'));
  const dbPath = path.join(dir, 'pos.sqlite');
  let db = new PosDatabase(dbPath);

  try {
    const auth = new AuthService(db);
    const settings = new SettingsService(db);
    const backup = new BackupService(db);

    const admin = auth.completeInitialSetup({
      restaurantName: 'Original Everest Bistro',
      username: 'admin',
      password: 'password123',
      pin: '1234'
    });

    // Automatic daily backup runs once per day
    const auto1 = backup.ensureDailyAutoBackup();
    assert.ok(auto1);
    assert.equal(backup.ensureDailyAutoBackup(), null);

    // Manual backup
    const manualPath = path.join(dir, 'manual-snapshot.sqlite');
    const manual = backup.createBackup({
      backupType: 'manual',
      destinationPath: manualPath,
      actingUserId: admin.id
    });
    assert.ok(fs.existsSync(manual.filePath));

    // Mutate settings after backup
    settings.updateSettings({ restaurantName: 'Mutated Name After Backup' });
    assert.equal(settings.getSettings().restaurantName, 'Mutated Name After Backup');

    // Corrupt backup file must be rejected without damaging live DB
    const corruptPath = path.join(dir, 'corrupt.sqlite');
    fs.writeFileSync(corruptPath, 'NOT A SQLITE DATABASE', 'utf8');
    assert.throws(() => {
      backup.restoreBackup({ backupFilePath: corruptPath, actingUserId: admin.id });
    }, /corrupted|not a valid/i);
    assert.equal(settings.getSettings().restaurantName, 'Mutated Name After Backup');

    // Restore valid manual backup
    backup.restoreBackup({ backupFilePath: manualPath, actingUserId: admin.id });
    assert.equal(settings.getSettings().restaurantName, 'Original Everest Bistro');

    // Simulate application restart by closing and reopening DB
    db.close();
    db = new PosDatabase(dbPath);
    const reopenedSettings = new SettingsService(db);
    const reopenedAuth = new AuthService(db);
    assert.equal(reopenedSettings.getSettings().restaurantName, 'Original Everest Bistro');
    assert.equal(reopenedAuth.loginWithPin('1234').username, 'admin');
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

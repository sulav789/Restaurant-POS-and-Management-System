import { app, BrowserWindow, dialog } from 'electron';
import path from 'node:path';
import { PosDatabase } from './db/connection';
import { registerIpcHandlers } from './ipc/registerHandlers';
import { AuthService } from './services/authService';
import { BackupService } from './services/backupService';

let mainWindow: BrowserWindow | null = null;
let database: PosDatabase | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: 'Swastik-Inspired Restaurant POS & Management System',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    const indexPath = path.join(__dirname, '../../dist/index.html');
    void mainWindow.loadFile(indexPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  try {
    const dataDir = path.join(app.getPath('userData'), 'pos-data');
    const dbPath = path.join(dataDir, 'restaurant-pos.sqlite');
    database = new PosDatabase(dbPath);

    const authService = new AuthService(database);
    if (authService.getSetupStatus().setupCompleted) {
      try {
        const backupService = new BackupService(database);
        backupService.ensureDailyAutoBackup();
      } catch {
        // Auto-backup failures are non-blocking at startup and visible in Backup screen
      }
    }

    registerIpcHandlers(database, () => mainWindow);
    createWindow();

    if (process.argv.includes('--smoke-test') && mainWindow) {
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          const hasPosApi = await mainWindow?.webContents.executeJavaScript(
            'Boolean(window.posApi && typeof window.posApi.auth?.getSetupStatus === "function")'
          );
          const setupStatus = authService.getSetupStatus();
          console.log('ELECTRON_SMOKE_OK', JSON.stringify({ hasPosApi, setupStatus }));
          database?.close();
          app.exit(hasPosApi ? 0 : 1);
        } catch (err) {
          console.error('ELECTRON_SMOKE_FAIL', err);
          database?.close();
          app.exit(1);
        }
      });
    }
  } catch (err) {
    dialog.showErrorBox(
      'Database Initialization Error',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    database?.close();
    app.quit();
  }
});

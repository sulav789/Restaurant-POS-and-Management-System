"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const node_path_1 = __importDefault(require("node:path"));
const connection_1 = require("./db/connection");
const registerHandlers_1 = require("./ipc/registerHandlers");
const authService_1 = require("./services/authService");
const backupService_1 = require("./services/backupService");
let mainWindow = null;
let database = null;
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
        width: 1360,
        height: 860,
        minWidth: 1024,
        minHeight: 700,
        title: 'Swastik-Inspired Restaurant POS & Management System',
        autoHideMenuBar: true,
        webPreferences: {
            preload: node_path_1.default.join(__dirname, '../preload/index.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
        }
    });
    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    if (devServerUrl) {
        void mainWindow.loadURL(devServerUrl);
    }
    else {
        const indexPath = node_path_1.default.join(__dirname, '../../dist/index.html');
        void mainWindow.loadFile(indexPath);
    }
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}
electron_1.app.whenReady().then(() => {
    try {
        const dataDir = node_path_1.default.join(electron_1.app.getPath('userData'), 'pos-data');
        const dbPath = node_path_1.default.join(dataDir, 'restaurant-pos.sqlite');
        database = new connection_1.PosDatabase(dbPath);
        const authService = new authService_1.AuthService(database);
        if (authService.getSetupStatus().setupCompleted) {
            try {
                const backupService = new backupService_1.BackupService(database);
                backupService.ensureDailyAutoBackup();
            }
            catch {
                // Auto-backup failures are non-blocking at startup and visible in Backup screen
            }
        }
        (0, registerHandlers_1.registerIpcHandlers)(database, () => mainWindow);
        createWindow();
        if (process.argv.includes('--smoke-test') && mainWindow) {
            mainWindow.webContents.once('did-finish-load', async () => {
                try {
                    const hasPosApi = await mainWindow?.webContents.executeJavaScript('Boolean(window.posApi && typeof window.posApi.auth?.getSetupStatus === "function")');
                    const setupStatus = authService.getSetupStatus();
                    console.log('ELECTRON_SMOKE_OK', JSON.stringify({ hasPosApi, setupStatus }));
                    database?.close();
                    electron_1.app.exit(hasPosApi ? 0 : 1);
                }
                catch (err) {
                    console.error('ELECTRON_SMOKE_FAIL', err);
                    database?.close();
                    electron_1.app.exit(1);
                }
            });
        }
    }
    catch (err) {
        electron_1.dialog.showErrorBox('Database Initialization Error', err instanceof Error ? err.message : String(err));
        electron_1.app.quit();
    }
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        database?.close();
        electron_1.app.quit();
    }
});
//# sourceMappingURL=index.js.map
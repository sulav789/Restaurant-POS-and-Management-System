"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerIpcHandlers = registerIpcHandlers;
const electron_1 = require("electron");
const connection_1 = require("../db/connection");
const authService_1 = require("../services/authService");
const backupService_1 = require("../services/backupService");
const billingService_1 = require("../services/billingService");
const cashService_1 = require("../services/cashService");
const menuService_1 = require("../services/menuService");
const orderService_1 = require("../services/orderService");
const printerService_1 = require("../services/printerService");
const reportService_1 = require("../services/reportService");
const settingsService_1 = require("../services/settingsService");
const tableService_1 = require("../services/tableService");
const errors_1 = require("../utils/errors");
function registerIpcHandlers(db, getMainWindow) {
    const authService = new authService_1.AuthService(db);
    const settingsService = new settingsService_1.SettingsService(db);
    const menuService = new menuService_1.MenuService(db);
    const tableService = new tableService_1.TableService(db);
    const orderService = new orderService_1.OrderService(db);
    const billingService = new billingService_1.BillingService(db);
    const printerService = new printerService_1.PrinterService(db);
    const reportService = new reportService_1.ReportService(db);
    const cashService = new cashService_1.CashService(db);
    const backupService = new backupService_1.BackupService(db);
    let currentUserId = null;
    function requireSession(requiredPermission) {
        if (currentUserId === null) {
            throw new errors_1.PosAppError('application', 'Please sign in to perform this action.');
        }
        const user = authService.getUserById(currentUserId);
        if (!user || !user.isActive) {
            currentUserId = null;
            throw new errors_1.PosAppError('application', 'Your user session is no longer active.');
        }
        if (requiredPermission && !user.permissions[requiredPermission]) {
            throw new errors_1.PosAppError('application', 'You do not have permission to perform this action.');
        }
        return user;
    }
    function handle(channel, fn) {
        electron_1.ipcMain.handle(channel, async (_event, ...args) => {
            try {
                const data = await fn(...args);
                return { ok: true, data };
            }
            catch (err) {
                return { ok: false, error: (0, errors_1.classifyError)(err) };
            }
        });
    }
    // ---- Setup & Authentication ----
    handle('auth:getSetupStatus', () => authService.getSetupStatus());
    handle('auth:completeInitialSetup', (input) => {
        const admin = authService.completeInitialSetup(input);
        try {
            backupService.ensureDailyAutoBackup();
        }
        catch {
            // Non-fatal if initial auto backup cannot run immediately
        }
        return admin;
    });
    handle('auth:loginWithPassword', (username, password) => {
        const user = authService.loginWithPassword(username, password);
        currentUserId = user.id;
        return user;
    });
    handle('auth:loginWithPin', (pin) => {
        const user = authService.loginWithPin(pin);
        currentUserId = user.id;
        return user;
    });
    handle('auth:logout', () => {
        currentUserId = null;
        return true;
    });
    handle('auth:getCurrentUser', () => {
        if (currentUserId === null)
            return null;
        const user = authService.getUserById(currentUserId);
        if (!user || !user.isActive) {
            currentUserId = null;
            return null;
        }
        return user;
    });
    handle('auth:listUsers', () => {
        requireSession('manage_users');
        return authService.listUsers();
    });
    handle('auth:createUser', (input) => {
        requireSession('manage_users');
        return authService.createUser(input);
    });
    handle('auth:updateUser', (input) => {
        const actor = requireSession('manage_users');
        return authService.updateUser(input, actor.id);
    });
    handle('auth:deleteUser', (userId) => {
        const actor = requireSession('manage_users');
        authService.deleteUser(userId, actor.id);
        return true;
    });
    // ---- Settings ----
    handle('settings:get', () => settingsService.getSettings());
    handle('settings:update', (input) => {
        // Allow themeMode toggle by any signed-in user; all other settings require manage_settings
        const keys = Object.keys(input).filter((k) => input[k] !== undefined);
        const onlyTheme = keys.length === 1 && keys[0] === 'themeMode';
        if (onlyTheme) {
            requireSession();
        }
        else {
            requireSession('manage_settings');
        }
        return settingsService.updateSettings(input);
    });
    // ---- Menu ----
    handle('menu:listCategories', () => {
        requireSession();
        return menuService.listCategories();
    });
    handle('menu:createCategory', (name, sortOrder) => {
        requireSession('manage_menu');
        return menuService.createCategory(name, sortOrder);
    });
    handle('menu:updateCategory', (id, name, sortOrder) => {
        requireSession('manage_menu');
        return menuService.updateCategory(id, name, sortOrder);
    });
    handle('menu:deleteCategory', (id) => {
        requireSession('manage_menu');
        menuService.deleteCategory(id);
        return true;
    });
    handle('menu:listItems', (categoryId) => {
        requireSession();
        return menuService.listMenuItems(categoryId);
    });
    handle('menu:saveItem', (input) => {
        requireSession('manage_menu');
        return menuService.saveMenuItem(input);
    });
    handle('menu:deleteItem', (id) => {
        requireSession('manage_menu');
        menuService.deleteMenuItem(id);
        return true;
    });
    // ---- Tables ----
    handle('tables:list', () => {
        requireSession();
        return tableService.listTables();
    });
    handle('tables:create', (input) => {
        requireSession('manage_tables');
        return tableService.createTable(input);
    });
    handle('tables:update', (input) => {
        requireSession('manage_tables');
        return tableService.updateTable(input);
    });
    handle('tables:delete', (id) => {
        requireSession('manage_tables');
        tableService.deleteTable(id);
        return true;
    });
    handle('tables:configureCount', (targetCount) => {
        requireSession('manage_tables');
        return tableService.configureTableCount(targetCount);
    });
    // ---- Orders ----
    handle('orders:list', (filter) => {
        requireSession('view_orders');
        return orderService.listOrders(filter);
    });
    handle('orders:get', (orderId) => {
        requireSession('view_orders');
        return orderService.getOrderById(orderId);
    });
    handle('orders:create', (input) => {
        const actor = requireSession('create_order');
        return orderService.createOrder({ ...input, createdBy: actor.id });
    });
    handle('orders:updatePending', (input) => {
        requireSession('edit_pending_order');
        return orderService.updatePendingOrder(input);
    });
    handle('orders:sendToKitchen', (orderId) => {
        requireSession('send_to_kitchen');
        return orderService.sendToKitchen(orderId);
    });
    handle('orders:updateStatus', (orderId, status) => {
        requireSession('manage_order_status');
        return orderService.updateOrderStatus(orderId, status);
    });
    handle('orders:cancel', (input) => {
        const actor = requireSession();
        return orderService.cancelOrder({
            orderId: input.orderId,
            actingUserId: actor.id,
            reason: input.reason,
            overridePin: input.overridePin
        });
    });
    handle('orders:transferTable', (orderId, targetTableId) => {
        requireSession('transfer_merge_tables');
        return orderService.transferOrderTable(orderId, targetTableId);
    });
    handle('orders:merge', (targetOrderId, sourceOrderIds) => {
        requireSession('transfer_merge_tables');
        return orderService.mergeOrders(targetOrderId, sourceOrderIds);
    });
    // ---- Billing & Payments ----
    handle('billing:applyDiscount', (input) => {
        const actor = requireSession();
        return billingService.applyDiscount({
            ...input,
            actingUserId: actor.id
        });
    });
    handle('billing:ensureFullBill', (orderId) => {
        const actor = requireSession('process_payment');
        return billingService.ensureFullBill(orderId, actor.id);
    });
    handle('billing:split', (input) => {
        const actor = requireSession('split_bill');
        return billingService.splitOrderBill({ ...input, actingUserId: actor.id });
    });
    handle('billing:payBill', (input) => {
        const actor = requireSession('process_payment');
        return billingService.payBill({
            ...input,
            actingUserId: actor.id
        });
    });
    // ---- Printing & PDF Invoices ----
    handle('printer:list', async () => {
        requireSession();
        const win = getMainWindow();
        if (!win) {
            throw new errors_1.PosAppError('printer', 'Application window is not ready to query printers.');
        }
        const list = await win.webContents.getPrintersAsync();
        return list.map((p) => {
            const extra = p;
            return {
                name: p.name,
                displayName: p.displayName || p.name,
                isDefault: Boolean(extra.isDefault),
                status: Number(extra.status ?? 0)
            };
        });
    });
    handle('printer:getReceiptHtml', (orderId, billId) => {
        requireSession();
        const order = orderService.getOrderById(orderId);
        const settings = settingsService.getSettings();
        const bill = billId
            ? order.bills.find((b) => b.id === billId) ?? null
            : order.bills.find((b) => b.status !== 'void') ?? null;
        return printerService.buildReceiptHtml(order, bill, settings);
    });
    handle('printer:printReceipt', async (orderId, billId) => {
        requireSession('print_receipt');
        const mainWin = getMainWindow();
        if (!mainWin) {
            throw new errors_1.PosAppError('printer', 'Main window unavailable for printing.');
        }
        const order = orderService.getOrderById(orderId);
        const settings = settingsService.getSettings();
        const bill = billId
            ? order.bills.find((b) => b.id === billId) ?? null
            : order.bills.find((b) => b.status !== 'void') ?? null;
        const printers = await mainWin.webContents.getPrintersAsync();
        if (printers.length === 0) {
            throw new errors_1.PosAppError('printer', 'No printers are installed or connected on this device. Connect a 58mm/80mm thermal printer or export a PDF invoice.');
        }
        let deviceName = settings.printerName.trim();
        if (deviceName) {
            const found = printers.find((p) => p.name === deviceName);
            if (!found) {
                throw new errors_1.PosAppError('printer', `Configured printer "${deviceName}" is unavailable or disconnected. Please check the printer cable/power or select another printer in Restaurant Settings.`);
            }
        }
        else {
            const def = printers.find((p) => Boolean(p.isDefault)) ??
                printers[0];
            deviceName = def.name;
        }
        const html = printerService.buildReceiptHtml(order, bill, settings);
        const printWin = new electron_1.BrowserWindow({
            show: false,
            webPreferences: {
                sandbox: true,
                contextIsolation: true
            }
        });
        try {
            await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
            await new Promise((resolve, reject) => {
                printWin.webContents.print({
                    silent: Boolean(settings.printerName.trim()),
                    printBackground: true,
                    deviceName
                }, (success, failureReason) => {
                    if (!success) {
                        reject(new errors_1.PosAppError('printer', 'Receipt printing failed or the printer could not be reached.', failureReason || 'Print job rejected'));
                    }
                    else {
                        resolve();
                    }
                });
            });
            return true;
        }
        finally {
            if (!printWin.isDestroyed()) {
                printWin.close();
            }
        }
    });
    handle('printer:saveInvoicePdf', async (orderId, billId) => {
        requireSession();
        const order = orderService.getOrderById(orderId);
        const win = getMainWindow();
        const res = await electron_1.dialog.showSaveDialog(win ?? undefined, {
            title: 'Save PDF Invoice',
            defaultPath: `Invoice-${order.orderNumber}.pdf`,
            filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
        });
        if (res.canceled || !res.filePath) {
            return null;
        }
        return await printerService.generateInvoicePdf({
            orderId,
            billId,
            outputPath: res.filePath
        });
    });
    // ---- Reports & Analytics ----
    handle('reports:dashboard', () => {
        requireSession('access_dashboard');
        return reportService.getDashboardSummary();
    });
    handle('reports:sales', (input) => {
        requireSession('view_reports');
        return reportService.getSalesReport(input);
    });
    handle('reports:exportExcel', async (input) => {
        requireSession('export_reports');
        const win = getMainWindow();
        const res = await electron_1.dialog.showSaveDialog(win ?? undefined, {
            title: 'Export Sales Report (Excel)',
            defaultPath: `sales-report-${input.period}-${(0, connection_1.compactDateKey)()}.xlsx`,
            filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
        });
        if (res.canceled || !res.filePath)
            return null;
        return await reportService.exportReportExcel({
            ...input,
            outputPath: res.filePath
        });
    });
    handle('reports:exportPdf', async (input) => {
        requireSession('export_reports');
        const win = getMainWindow();
        const res = await electron_1.dialog.showSaveDialog(win ?? undefined, {
            title: 'Export Sales Report (PDF)',
            defaultPath: `sales-report-${input.period}-${(0, connection_1.compactDateKey)()}.pdf`,
            filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
        });
        if (res.canceled || !res.filePath)
            return null;
        return await reportService.exportReportPdf({
            ...input,
            outputPath: res.filePath
        });
    });
    // ---- Cash Management ----
    handle('cash:list', () => {
        requireSession('manage_cash');
        return cashService.listCashSessions();
    });
    handle('cash:getActive', () => {
        requireSession('manage_cash');
        return cashService.getActiveCashSession();
    });
    handle('cash:open', (input) => {
        const actor = requireSession('manage_cash');
        return cashService.openCashSession({ ...input, actingUserId: actor.id });
    });
    handle('cash:close', (input) => {
        const actor = requireSession('manage_cash');
        return cashService.closeCashSession({ ...input, actingUserId: actor.id });
    });
    // ---- Backup & Restore ----
    handle('backup:list', () => {
        requireSession('manage_backup');
        return backupService.listBackups();
    });
    handle('backup:createManual', async () => {
        const actor = requireSession('manage_backup');
        const win = getMainWindow();
        const res = await electron_1.dialog.showSaveDialog(win ?? undefined, {
            title: 'Create Local Backup',
            defaultPath: `restaurant-pos-backup-${(0, connection_1.compactDateKey)()}.sqlite`,
            filters: [{ name: 'SQLite Backup File', extensions: ['sqlite', 'db'] }]
        });
        if (res.canceled || !res.filePath)
            return null;
        return backupService.createBackup({
            backupType: 'manual',
            destinationPath: res.filePath,
            actingUserId: actor.id
        });
    });
    handle('backup:createAutoNow', () => {
        const actor = requireSession('manage_backup');
        return backupService.createBackup({
            backupType: 'manual',
            actingUserId: actor.id
        });
    });
    handle('backup:restore', async (backupFilePath) => {
        const actor = requireSession('manage_backup');
        let targetPath = backupFilePath;
        if (!targetPath) {
            const win = getMainWindow();
            const res = await electron_1.dialog.showOpenDialog(win ?? undefined, {
                title: 'Select Backup File to Restore',
                properties: ['openFile'],
                filters: [{ name: 'SQLite Backup File', extensions: ['sqlite', 'db'] }]
            });
            if (res.canceled || res.filePaths.length === 0) {
                return null;
            }
            targetPath = res.filePaths[0];
        }
        backupService.restoreBackup({
            backupFilePath: targetPath,
            actingUserId: actor.id
        });
        return true;
    });
}
//# sourceMappingURL=registerHandlers.js.map
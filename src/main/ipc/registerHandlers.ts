import { BrowserWindow, dialog, ipcMain } from 'electron';
import type {
  AppErrorInfo,
  DiscountType,
  OrderType,
  PermissionKey,
  PrinterDeviceDTO,
  TableStatus,
  UserRole
} from '../../shared/types';
import { PosDatabase, compactDateKey } from '../db/connection';
import { AuthService, type CreateUserInput, type InitialSetupInput, type UpdateUserInput } from '../services/authService';
import { BackupService } from '../services/backupService';
import { BillingService, type PaymentAllocationInput, type SplitBillInput } from '../services/billingService';
import { CashService } from '../services/cashService';
import { MenuService, type UpsertMenuItemInput } from '../services/menuService';
import {
  OrderService,
  type CreateOrderInput,
  type OrderFilter,
  type UpdatePendingOrderInput
} from '../services/orderService';
import { PrinterService } from '../services/printerService';
import { ReportService } from '../services/reportService';
import { SettingsService, type UpdateSettingsInput } from '../services/settingsService';
import { TableService } from '../services/tableService';
import { PosAppError, classifyError } from '../utils/errors';

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AppErrorInfo };

export function registerIpcHandlers(
  db: PosDatabase,
  getMainWindow: () => BrowserWindow | null
): void {
  const authService = new AuthService(db);
  const settingsService = new SettingsService(db);
  const menuService = new MenuService(db);
  const tableService = new TableService(db);
  const orderService = new OrderService(db);
  const billingService = new BillingService(db);
  const printerService = new PrinterService(db);
  const reportService = new ReportService(db);
  const cashService = new CashService(db);
  const backupService = new BackupService(db);

  let currentUserId: number | null = null;

  function requireSession(requiredPermission?: PermissionKey) {
    if (currentUserId === null) {
      throw new PosAppError('application', 'Please sign in to perform this action.');
    }
    const user = authService.getUserById(currentUserId);
    if (!user || !user.isActive) {
      currentUserId = null;
      throw new PosAppError('application', 'Your user session is no longer active.');
    }
    if (requiredPermission && !user.permissions[requiredPermission]) {
      throw new PosAppError(
        'application',
        'You do not have permission to perform this action.'
      );
    }
    return user;
  }

  function handle<TArgs extends unknown[], TResult>(
    channel: string,
    fn: (...args: TArgs) => Promise<TResult> | TResult
  ) {
    ipcMain.handle(channel, async (_event, ...args: unknown[]): Promise<IpcResult<TResult>> => {
      try {
        const data = await fn(...(args as TArgs));
        return { ok: true, data };
      } catch (err) {
        return { ok: false, error: classifyError(err) };
      }
    });
  }

  // ---- Setup & Authentication ----
  handle('auth:getSetupStatus', () => authService.getSetupStatus());

  handle('auth:completeInitialSetup', (input: InitialSetupInput) => {
    const admin = authService.completeInitialSetup(input);
    try {
      backupService.ensureDailyAutoBackup();
    } catch {
      // Non-fatal if initial auto backup cannot run immediately
    }
    return admin;
  });

  handle('auth:loginWithPassword', (username: string, password: string) => {
    const user = authService.loginWithPassword(username, password);
    currentUserId = user.id;
    return user;
  });

  handle('auth:loginWithPin', (pin: string) => {
    const user = authService.loginWithPin(pin);
    currentUserId = user.id;
    return user;
  });

  handle('auth:logout', () => {
    currentUserId = null;
    return true;
  });

  handle('auth:getCurrentUser', () => {
    if (currentUserId === null) return null;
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

  handle('auth:createUser', (input: CreateUserInput) => {
    requireSession('manage_users');
    return authService.createUser(input);
  });

  handle('auth:updateUser', (input: UpdateUserInput) => {
    const actor = requireSession('manage_users');
    return authService.updateUser(input, actor.id);
  });

  handle('auth:deleteUser', (userId: number) => {
    const actor = requireSession('manage_users');
    authService.deleteUser(userId, actor.id);
    return true;
  });

  // ---- Settings ----
  handle('settings:get', () => settingsService.getSettings());

  handle('settings:update', (input: UpdateSettingsInput) => {
    // Allow themeMode toggle by any signed-in user; all other settings require manage_settings
    const keys = Object.keys(input).filter(
      (k) => (input as Record<string, unknown>)[k] !== undefined
    );
    const onlyTheme = keys.length === 1 && keys[0] === 'themeMode';
    if (onlyTheme) {
      requireSession();
    } else {
      requireSession('manage_settings');
    }
    return settingsService.updateSettings(input);
  });

  // ---- Menu ----
  handle('menu:listCategories', () => {
    requireSession();
    return menuService.listCategories();
  });

  handle('menu:createCategory', (name: string, sortOrder?: number) => {
    requireSession('manage_menu');
    return menuService.createCategory(name, sortOrder);
  });

  handle('menu:updateCategory', (id: number, name: string, sortOrder?: number) => {
    requireSession('manage_menu');
    return menuService.updateCategory(id, name, sortOrder);
  });

  handle('menu:deleteCategory', (id: number) => {
    requireSession('manage_menu');
    menuService.deleteCategory(id);
    return true;
  });

  handle('menu:listItems', (categoryId?: number) => {
    requireSession();
    return menuService.listMenuItems(categoryId);
  });

  handle('menu:saveItem', (input: UpsertMenuItemInput) => {
    requireSession('manage_menu');
    return menuService.saveMenuItem(input);
  });

  handle('menu:deleteItem', (id: number) => {
    requireSession('manage_menu');
    menuService.deleteMenuItem(id);
    return true;
  });

  // ---- Tables ----
  handle('tables:list', () => {
    requireSession();
    return tableService.listTables();
  });

  handle('tables:create', (input: { tableNumber?: number; tableName: string }) => {
    requireSession('manage_tables');
    return tableService.createTable(input);
  });

  handle(
    'tables:update',
    (input: { id: number; tableNumber?: number; tableName?: string; status?: TableStatus }) => {
      requireSession('manage_tables');
      return tableService.updateTable(input);
    }
  );

  handle('tables:delete', (id: number) => {
    requireSession('manage_tables');
    tableService.deleteTable(id);
    return true;
  });

  handle('tables:configureCount', (targetCount: number) => {
    requireSession('manage_tables');
    return tableService.configureTableCount(targetCount);
  });

  // ---- Orders ----
  handle('orders:list', (filter?: OrderFilter) => {
    requireSession('view_orders');
    return orderService.listOrders(filter);
  });

  handle('orders:get', (orderId: number) => {
    requireSession('view_orders');
    return orderService.getOrderById(orderId);
  });

  handle(
    'orders:create',
    (input: Omit<CreateOrderInput, 'createdBy'>) => {
      const actor = requireSession('create_order');
      return orderService.createOrder({ ...input, createdBy: actor.id });
    }
  );

  handle('orders:updatePending', (input: UpdatePendingOrderInput) => {
    requireSession('edit_pending_order');
    return orderService.updatePendingOrder(input);
  });

  handle('orders:sendToKitchen', (orderId: number) => {
    requireSession('send_to_kitchen');
    return orderService.sendToKitchen(orderId);
  });

  handle('orders:updateStatus', (orderId: number, status: 'preparing' | 'completed') => {
    requireSession('manage_order_status');
    return orderService.updateOrderStatus(orderId, status);
  });

  handle(
    'orders:cancel',
    (input: { orderId: number; reason?: string; overridePin?: string }) => {
      const actor = requireSession();
      return orderService.cancelOrder({
        orderId: input.orderId,
        actingUserId: actor.id,
        reason: input.reason,
        overridePin: input.overridePin
      });
    }
  );

  handle('orders:transferTable', (orderId: number, targetTableId: number) => {
    requireSession('transfer_merge_tables');
    return orderService.transferOrderTable(orderId, targetTableId);
  });

  handle('orders:merge', (targetOrderId: number, sourceOrderIds: number[]) => {
    requireSession('transfer_merge_tables');
    return orderService.mergeOrders(targetOrderId, sourceOrderIds);
  });

  // ---- Billing & Payments ----
  handle(
    'billing:applyDiscount',
    (input: {
      orderId: number;
      discountType: DiscountType;
      discountValue: number;
      overridePin?: string;
    }) => {
      const actor = requireSession();
      return billingService.applyDiscount({
        ...input,
        actingUserId: actor.id
      });
    }
  );

  handle('billing:ensureFullBill', (orderId: number) => {
    const actor = requireSession('process_payment');
    return billingService.ensureFullBill(orderId, actor.id);
  });

  handle(
    'billing:split',
    (input: Omit<SplitBillInput, 'actingUserId'>) => {
      const actor = requireSession('split_bill');
      return billingService.splitOrderBill({ ...input, actingUserId: actor.id });
    }
  );

  handle(
    'billing:payBill',
    (input: {
      billId: number;
      payments: PaymentAllocationInput[];
      markOrderCompleted?: boolean;
    }) => {
      const actor = requireSession('process_payment');
      return billingService.payBill({
        ...input,
        actingUserId: actor.id
      });
    }
  );

  // ---- Printing & PDF Invoices ----
  handle('printer:list', async (): Promise<PrinterDeviceDTO[]> => {
    requireSession();
    const win = getMainWindow();
    if (!win) {
      throw new PosAppError('printer', 'Application window is not ready to query printers.');
    }
    const list = await win.webContents.getPrintersAsync();
    return list.map((p) => {
      const extra = p as unknown as { isDefault?: boolean; status?: number };
      return {
        name: p.name,
        displayName: p.displayName || p.name,
        isDefault: Boolean(extra.isDefault),
        status: Number(extra.status ?? 0)
      };
    });
  });

  handle('printer:getReceiptHtml', (orderId: number, billId?: number) => {
    requireSession();
    const order = orderService.getOrderById(orderId);
    const settings = settingsService.getSettings();
    const bill = billId
      ? order.bills.find((b) => b.id === billId) ?? null
      : order.bills.find((b) => b.status !== 'void') ?? null;
    return printerService.buildReceiptHtml(order, bill, settings);
  });

  handle('printer:printReceipt', async (orderId: number, billId?: number) => {
    requireSession('print_receipt');
    const mainWin = getMainWindow();
    if (!mainWin) {
      throw new PosAppError('printer', 'Main window unavailable for printing.');
    }

    const order = orderService.getOrderById(orderId);
    const settings = settingsService.getSettings();
    const bill = billId
      ? order.bills.find((b) => b.id === billId) ?? null
      : order.bills.find((b) => b.status !== 'void') ?? null;

    const printers = await mainWin.webContents.getPrintersAsync();
    if (printers.length === 0) {
      throw new PosAppError(
        'printer',
        'No printers are installed or connected on this device. Connect a 58mm/80mm thermal printer or export a PDF invoice.'
      );
    }

    let deviceName = settings.printerName.trim();
    if (deviceName) {
      const found = printers.find((p) => p.name === deviceName);
      if (!found) {
        throw new PosAppError(
          'printer',
          `Configured printer "${deviceName}" is unavailable or disconnected. Please check the printer cable/power or select another printer in Restaurant Settings.`
        );
      }
    } else {
      const def =
        printers.find((p) => Boolean((p as unknown as { isDefault?: boolean }).isDefault)) ??
        printers[0];
      deviceName = def.name;
    }

    const html = printerService.buildReceiptHtml(order, bill, settings);
    const printWin = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true
      }
    });

    try {
      await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await new Promise<void>((resolve, reject) => {
        printWin.webContents.print(
          {
            silent: Boolean(settings.printerName.trim()),
            printBackground: true,
            deviceName
          },
          (success, failureReason) => {
            if (!success) {
              reject(
                new PosAppError(
                  'printer',
                  'Receipt printing failed or the printer could not be reached.',
                  failureReason || 'Print job rejected'
                )
              );
            } else {
              resolve();
            }
          }
        );
      });
      return true;
    } finally {
      if (!printWin.isDestroyed()) {
        printWin.close();
      }
    }
  });

  handle('printer:saveInvoicePdf', async (orderId: number, billId?: number) => {
    requireSession();
    const order = orderService.getOrderById(orderId);
    const win = getMainWindow();
    const res = await dialog.showSaveDialog(win ?? undefined!, {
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

  handle(
    'reports:sales',
    (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) => {
      requireSession('view_reports');
      return reportService.getSalesReport(input);
    }
  );

  handle(
    'reports:exportExcel',
    async (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) => {
      requireSession('export_reports');
      const win = getMainWindow();
      const res = await dialog.showSaveDialog(win ?? undefined!, {
        title: 'Export Sales Report (Excel)',
        defaultPath: `sales-report-${input.period}-${compactDateKey()}.xlsx`,
        filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
      });
      if (res.canceled || !res.filePath) return null;
      return await reportService.exportReportExcel({
        ...input,
        outputPath: res.filePath
      });
    }
  );

  handle(
    'reports:exportPdf',
    async (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) => {
      requireSession('export_reports');
      const win = getMainWindow();
      const res = await dialog.showSaveDialog(win ?? undefined!, {
        title: 'Export Sales Report (PDF)',
        defaultPath: `sales-report-${input.period}-${compactDateKey()}.pdf`,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
      });
      if (res.canceled || !res.filePath) return null;
      return await reportService.exportReportPdf({
        ...input,
        outputPath: res.filePath
      });
    }
  );

  // ---- Cash Management ----
  handle('cash:list', () => {
    requireSession('manage_cash');
    return cashService.listCashSessions();
  });

  handle('cash:getActive', () => {
    requireSession('manage_cash');
    return cashService.getActiveCashSession();
  });

  handle('cash:open', (input: { openingBalance: number; notes?: string }) => {
    const actor = requireSession('manage_cash');
    return cashService.openCashSession({ ...input, actingUserId: actor.id });
  });

  handle('cash:close', (input: { sessionId: number; closingBalance: number; notes?: string }) => {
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
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Create Local Backup',
      defaultPath: `restaurant-pos-backup-${compactDateKey()}.sqlite`,
      filters: [{ name: 'SQLite Backup File', extensions: ['sqlite', 'db'] }]
    });
    if (res.canceled || !res.filePath) return null;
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

  handle('backup:restore', async (backupFilePath?: string) => {
    const actor = requireSession('manage_backup');
    let targetPath = backupFilePath;
    if (!targetPath) {
      const win = getMainWindow();
      const res = await dialog.showOpenDialog(win ?? undefined!, {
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

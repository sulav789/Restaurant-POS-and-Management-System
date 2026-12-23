import { App as CapApp } from '@capacitor/app';
import type { PosApi } from '../../../../shared/api';
import type { PermissionKey } from '../../../../shared/types';
import { AndroidDatabase } from './database';
import { PosAppError } from './errors';
import { AndroidAuthService } from './services/authService';
import { AndroidBackupService } from './services/backupService';
import { AndroidBillingService } from './services/billingService';
import { AndroidCashService } from './services/cashService';
import { AndroidMenuService } from './services/menuService';
import { AndroidOrderService } from './services/orderService';
import { AndroidPrinterService } from './services/printerService';
import { AndroidReportService } from './services/reportService';
import { AndroidSettingsService } from './services/settingsService';
import { AndroidTableService } from './services/tableService';

let cachedApi: PosApi | null = null;
let cachedDb: AndroidDatabase | null = null;

export async function createAndroidPosApi(): Promise<PosApi> {
  if (cachedApi) return cachedApi;

  const db = new AndroidDatabase();
  await db.init();
  cachedDb = db;

  const authService = new AndroidAuthService(db);
  const settingsService = new AndroidSettingsService(db);
  const menuService = new AndroidMenuService(db);
  const tableService = new AndroidTableService(db);
  const orderService = new AndroidOrderService(db);
  const billingService = new AndroidBillingService(db);
  const printerService = new AndroidPrinterService(db);
  const reportService = new AndroidReportService(db);
  const cashService = new AndroidCashService(db);
  const backupService = new AndroidBackupService(db);

  // Run non-blocking daily auto backup if setup is completed
  try {
    const setup = await authService.getSetupStatus();
    if (setup.setupCompleted) {
      await backupService.ensureDailyAutoBackup();
    }
  } catch {
    // Non-fatal at startup
  }

  // Handle Android lifecycle (re-ensure DB connection on resume)
  CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive && cachedDb) {
      void cachedDb.init();
    }
  });

  let currentUserId: number | null = null;

  async function requireSession(requiredPermission?: PermissionKey) {
    if (currentUserId === null) {
      throw new PosAppError('application', 'Please sign in to perform this action.');
    }
    const user = await authService.getUserById(currentUserId);
    if (!user || !user.isActive) {
      currentUserId = null;
      throw new PosAppError('application', 'Your user session is no longer active.');
    }
    if (requiredPermission && !user.permissions[requiredPermission]) {
      throw new PosAppError('application', 'You do not have permission to perform this action.');
    }
    return user;
  }

  cachedApi = {
    auth: {
      getSetupStatus: () => authService.getSetupStatus(),
      completeInitialSetup: async (input) => {
        const admin = await authService.completeInitialSetup(input);
        try {
          await backupService.ensureDailyAutoBackup();
        } catch {
          // Non-fatal
        }
        return admin;
      },
      loginWithPassword: async (username, password) => {
        const user = await authService.loginWithPassword(username, password);
        currentUserId = user.id;
        return user;
      },
      loginWithPin: async (pin) => {
        const user = await authService.loginWithPin(pin);
        currentUserId = user.id;
        return user;
      },
      logout: async () => {
        currentUserId = null;
        return true;
      },
      getCurrentUser: async () => {
        if (currentUserId === null) return null;
        const user = await authService.getUserById(currentUserId);
        if (!user || !user.isActive) {
          currentUserId = null;
          return null;
        }
        return user;
      },
      listUsers: async () => {
        await requireSession('manage_users');
        return authService.listUsers();
      },
      createUser: async (input) => {
        await requireSession('manage_users');
        return authService.createUser(input);
      },
      updateUser: async (input) => {
        const actor = await requireSession('manage_users');
        return authService.updateUser(input, actor.id);
      },
      deleteUser: async (userId) => {
        const actor = await requireSession('manage_users');
        await authService.deleteUser(userId, actor.id);
        return true;
      }
    },

    settings: {
      get: () => settingsService.getSettings(),
      update: async (input) => {
        const keys = Object.keys(input).filter(
          (k) => (input as Record<string, unknown>)[k] !== undefined
        );
        const onlyTheme = keys.length === 1 && keys[0] === 'themeMode';
        if (onlyTheme) {
          await requireSession();
        } else {
          await requireSession('manage_settings');
        }
        return settingsService.updateSettings(input);
      }
    },

    menu: {
      listCategories: async () => {
        await requireSession();
        return menuService.listCategories();
      },
      createCategory: async (name, sortOrder) => {
        await requireSession('manage_menu');
        return menuService.createCategory(name, sortOrder);
      },
      updateCategory: async (id, name, sortOrder) => {
        await requireSession('manage_menu');
        return menuService.updateCategory(id, name, sortOrder);
      },
      deleteCategory: async (id) => {
        await requireSession('manage_menu');
        await menuService.deleteCategory(id);
        return true;
      },
      listItems: async (categoryId) => {
        await requireSession();
        return menuService.listMenuItems(categoryId);
      },
      saveItem: async (input) => {
        await requireSession('manage_menu');
        return menuService.saveMenuItem(input);
      },
      deleteItem: async (id) => {
        await requireSession('manage_menu');
        await menuService.deleteMenuItem(id);
        return true;
      }
    },

    tables: {
      list: async () => {
        await requireSession();
        return tableService.listTables();
      },
      create: async (input) => {
        await requireSession('manage_tables');
        return tableService.createTable(input);
      },
      update: async (input) => {
        await requireSession('manage_tables');
        return tableService.updateTable(input);
      },
      delete: async (id) => {
        await requireSession('manage_tables');
        await tableService.deleteTable(id);
        return true;
      },
      configureCount: async (targetCount) => {
        await requireSession('manage_tables');
        return tableService.configureTableCount(targetCount);
      }
    },

    orders: {
      list: async (filter) => {
        await requireSession('view_orders');
        return orderService.listOrders(filter);
      },
      get: async (orderId) => {
        await requireSession('view_orders');
        return orderService.getOrderById(orderId);
      },
      create: async (input) => {
        const actor = await requireSession('create_order');
        return orderService.createOrder({ ...input, createdBy: actor.id });
      },
      updatePending: async (input) => {
        await requireSession('edit_pending_order');
        return orderService.updatePendingOrder(input);
      },
      sendToKitchen: async (orderId) => {
        await requireSession('send_to_kitchen');
        return orderService.sendToKitchen(orderId);
      },
      updateStatus: async (orderId, status) => {
        await requireSession('manage_order_status');
        return orderService.updateOrderStatus(orderId, status);
      },
      cancel: async (input) => {
        const actor = await requireSession();
        return orderService.cancelOrder({
          orderId: input.orderId,
          actingUserId: actor.id,
          reason: input.reason,
          overridePin: input.overridePin
        });
      },
      transferTable: async (orderId, targetTableId) => {
        await requireSession('transfer_merge_tables');
        return orderService.transferOrderTable(orderId, targetTableId);
      },
      merge: async (targetOrderId, sourceOrderIds) => {
        await requireSession('transfer_merge_tables');
        return orderService.mergeOrders(targetOrderId, sourceOrderIds);
      }
    },

    billing: {
      applyDiscount: async (input) => {
        const actor = await requireSession();
        return billingService.applyDiscount({ ...input, actingUserId: actor.id });
      },
      ensureFullBill: async (orderId) => {
        const actor = await requireSession('process_payment');
        return billingService.ensureFullBill(orderId, actor.id);
      },
      split: async (input) => {
        const actor = await requireSession('split_bill');
        return billingService.splitOrderBill({ ...input, actingUserId: actor.id });
      },
      payBill: async (input) => {
        const actor = await requireSession('process_payment');
        return billingService.payBill({ ...input, actingUserId: actor.id });
      }
    },

    printer: {
      list: async () => {
        await requireSession();
        return printerService.listPrinters();
      },
      getReceiptHtml: async (orderId, billId) => {
        await requireSession();
        return printerService.getReceiptHtml(orderId, billId);
      },
      printReceipt: async (orderId, billId) => {
        await requireSession('print_receipt');
        return printerService.printReceipt(orderId, billId);
      },
      saveInvoicePdf: async (orderId, billId) => {
        await requireSession();
        return printerService.saveInvoicePdf(orderId, billId);
      }
    },

    reports: {
      dashboard: async () => {
        await requireSession('access_dashboard');
        return reportService.getDashboardSummary();
      },
      sales: async (input) => {
        await requireSession('view_reports');
        return reportService.getSalesReport(input);
      },
      exportExcel: async (input) => {
        await requireSession('export_reports');
        return reportService.exportReportExcel(input);
      },
      exportPdf: async (input) => {
        await requireSession('export_reports');
        return reportService.exportReportPdf(input);
      }
    },

    cash: {
      list: async () => {
        await requireSession('manage_cash');
        return cashService.listCashSessions();
      },
      getActive: async () => {
        await requireSession('manage_cash');
        return cashService.getActiveCashSession();
      },
      open: async (input) => {
        const actor = await requireSession('manage_cash');
        return cashService.openCashSession({ ...input, actingUserId: actor.id });
      },
      close: async (input) => {
        const actor = await requireSession('manage_cash');
        return cashService.closeCashSession({ ...input, actingUserId: actor.id });
      }
    },

    backup: {
      list: async () => {
        await requireSession('manage_backup');
        return backupService.listBackups();
      },
      createManual: async () => {
        const actor = await requireSession('manage_backup');
        return backupService.createBackup({
          backupType: 'manual',
          actingUserId: actor.id,
          shareExternally: true
        });
      },
      createAutoNow: async () => {
        const actor = await requireSession('manage_backup');
        return backupService.createBackup({
          backupType: 'manual',
          actingUserId: actor.id
        });
      },
      restore: async (backupFilePath) => {
        const actor = await requireSession('manage_backup');
        if (!backupFilePath) {
          return null;
        }
        return backupService.restoreFromStoredPath(backupFilePath, actor.id);
      },
      restoreFromContent: async (jsonContent) => {
        const actor = await requireSession('manage_backup');
        return backupService.restoreFromJsonContent(jsonContent, actor.id);
      }
    }
  };

  return cachedApi;
}

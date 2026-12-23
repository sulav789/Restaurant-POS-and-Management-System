import { contextBridge, ipcRenderer } from 'electron';
import type {
  BackupRecordDTO,
  BillDTO,
  CashSessionDTO,
  DashboardSummaryDTO,
  DiscountType,
  MenuCategoryDTO,
  MenuItemDTO,
  OrderDTO,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  PrinterDeviceDTO,
  RestaurantSettingsDTO,
  SalesReportDTO,
  TableDTO,
  TableStatus,
  UserDTO,
  UserPermissions,
  UserRole
} from '../shared/types';
import type { PosApi } from '../shared/api';
import type { IpcResult } from '../main/ipc/registerHandlers';

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (!res.ok) {
    const err = new Error(res.error.message) as Error & {
      category?: string;
      details?: string;
    };
    err.category = res.error.category;
    err.details = res.error.details;
    throw err;
  }
  return res.data;
}

export const posApi: PosApi = {
  auth: {
    getSetupStatus: () =>
      invoke<{ setupCompleted: boolean; userCount: number }>('auth:getSetupStatus'),
    completeInitialSetup: (input: {
      restaurantName?: string;
      username: string;
      fullName?: string;
      password?: string;
      pin?: string;
    }) => invoke<UserDTO>('auth:completeInitialSetup', input),
    loginWithPassword: (username: string, password: string) =>
      invoke<UserDTO>('auth:loginWithPassword', username, password),
    loginWithPin: (pin: string) => invoke<UserDTO>('auth:loginWithPin', pin),
    logout: () => invoke<boolean>('auth:logout'),
    getCurrentUser: () => invoke<UserDTO | null>('auth:getCurrentUser'),
    listUsers: () => invoke<UserDTO[]>('auth:listUsers'),
    createUser: (input: {
      username: string;
      fullName: string;
      role: UserRole;
      password?: string;
      pin?: string;
      permissions?: Partial<UserPermissions>;
    }) => invoke<UserDTO>('auth:createUser', input),
    updateUser: (input: {
      id: number;
      username?: string;
      fullName?: string;
      role?: UserRole;
      password?: string;
      pin?: string | null;
      permissions?: Partial<UserPermissions>;
      isActive?: boolean;
    }) => invoke<UserDTO>('auth:updateUser', input),
    deleteUser: (userId: number) => invoke<boolean>('auth:deleteUser', userId)
  },

  settings: {
    get: () => invoke<RestaurantSettingsDTO>('settings:get'),
    update: (input: Partial<RestaurantSettingsDTO>) =>
      invoke<RestaurantSettingsDTO>('settings:update', input)
  },

  menu: {
    listCategories: () => invoke<MenuCategoryDTO[]>('menu:listCategories'),
    createCategory: (name: string, sortOrder?: number) =>
      invoke<MenuCategoryDTO>('menu:createCategory', name, sortOrder),
    updateCategory: (id: number, name: string, sortOrder?: number) =>
      invoke<MenuCategoryDTO>('menu:updateCategory', id, name, sortOrder),
    deleteCategory: (id: number) => invoke<boolean>('menu:deleteCategory', id),
    listItems: (categoryId?: number) => invoke<MenuItemDTO[]>('menu:listItems', categoryId),
    saveItem: (input: {
      id?: number;
      categoryId: number;
      name: string;
      dineInPrice: number;
      takeawayPrice: number;
      hasSizes: boolean;
      sortOrder?: number;
      sizes?: Array<{ sizeName: string; dineInPrice: number; takeawayPrice: number }>;
      addons?: Array<{ addonName: string; dineInPrice: number; takeawayPrice: number }>;
    }) => invoke<MenuItemDTO>('menu:saveItem', input),
    deleteItem: (id: number) => invoke<boolean>('menu:deleteItem', id)
  },

  tables: {
    list: () => invoke<TableDTO[]>('tables:list'),
    create: (input: { tableNumber?: number; tableName: string }) =>
      invoke<TableDTO>('tables:create', input),
    update: (input: {
      id: number;
      tableNumber?: number;
      tableName?: string;
      status?: TableStatus;
    }) => invoke<TableDTO>('tables:update', input),
    delete: (id: number) => invoke<boolean>('tables:delete', id),
    configureCount: (targetCount: number) => invoke<TableDTO[]>('tables:configureCount', targetCount)
  },

  orders: {
    list: (filter?: {
      status?: OrderStatus | 'all';
      orderType?: OrderType | 'all';
      paymentStatus?: PaymentStatus | 'all';
      startDate?: string;
      endDate?: string;
      search?: string;
      limit?: number;
    }) => invoke<OrderDTO[]>('orders:list', filter),
    get: (orderId: number) => invoke<OrderDTO>('orders:get', orderId),
    create: (input: {
      orderType: OrderType;
      tableId?: number | null;
      customerName?: string;
      customerPhone?: string;
      items: Array<{
        menuItemId: number;
        sizeId?: number | null;
        addonIds?: number[];
        quantity: number;
      }>;
    }) => invoke<OrderDTO>('orders:create', input),
    updatePending: (input: {
      orderId: number;
      orderType: OrderType;
      tableId?: number | null;
      customerName?: string;
      customerPhone?: string;
      items: Array<{
        menuItemId: number;
        sizeId?: number | null;
        addonIds?: number[];
        quantity: number;
      }>;
    }) => invoke<OrderDTO>('orders:updatePending', input),
    sendToKitchen: (orderId: number) => invoke<OrderDTO>('orders:sendToKitchen', orderId),
    updateStatus: (orderId: number, status: 'preparing' | 'completed') =>
      invoke<OrderDTO>('orders:updateStatus', orderId, status),
    cancel: (input: { orderId: number; reason?: string; overridePin?: string }) =>
      invoke<OrderDTO>('orders:cancel', input),
    transferTable: (orderId: number, targetTableId: number) =>
      invoke<OrderDTO>('orders:transferTable', orderId, targetTableId),
    merge: (targetOrderId: number, sourceOrderIds: number[]) =>
      invoke<OrderDTO>('orders:merge', targetOrderId, sourceOrderIds)
  },

  billing: {
    applyDiscount: (input: {
      orderId: number;
      discountType: DiscountType;
      discountValue: number;
      overridePin?: string;
    }) => invoke<OrderDTO>('billing:applyDiscount', input),
    ensureFullBill: (orderId: number) => invoke<BillDTO>('billing:ensureFullBill', orderId),
    split: (input: {
      orderId: number;
      mode: 'equal' | 'by_items';
      splitCount?: number;
      groups?: Array<{
        label?: string;
        items: Array<{ orderItemId: number; quantity: number }>;
      }>;
    }) => invoke<OrderDTO>('billing:split', input),
    payBill: (input: {
      billId: number;
      payments: Array<{
        paymentMethod: PaymentMethod;
        amount: number;
        manualConfirmationRef?: string;
      }>;
      markOrderCompleted?: boolean;
    }) => invoke<OrderDTO>('billing:payBill', input)
  },

  printer: {
    list: () => invoke<PrinterDeviceDTO[]>('printer:list'),
    getReceiptHtml: (orderId: number, billId?: number) =>
      invoke<string>('printer:getReceiptHtml', orderId, billId),
    printReceipt: (orderId: number, billId?: number) =>
      invoke<boolean>('printer:printReceipt', orderId, billId),
    saveInvoicePdf: (orderId: number, billId?: number) =>
      invoke<string | null>('printer:saveInvoicePdf', orderId, billId)
  },

  reports: {
    dashboard: () => invoke<DashboardSummaryDTO>('reports:dashboard'),
    sales: (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) =>
      invoke<SalesReportDTO>('reports:sales', input),
    exportExcel: (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) =>
      invoke<string | null>('reports:exportExcel', input),
    exportPdf: (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) =>
      invoke<string | null>('reports:exportPdf', input)
  },

  cash: {
    list: () => invoke<CashSessionDTO[]>('cash:list'),
    getActive: () => invoke<CashSessionDTO | null>('cash:getActive'),
    open: (input: { openingBalance: number; notes?: string }) =>
      invoke<CashSessionDTO>('cash:open', input),
    close: (input: { sessionId: number; closingBalance: number; notes?: string }) =>
      invoke<CashSessionDTO>('cash:close', input)
  },

  backup: {
    list: () => invoke<BackupRecordDTO[]>('backup:list'),
    createManual: () => invoke<BackupRecordDTO | null>('backup:createManual'),
    createAutoNow: () => invoke<BackupRecordDTO>('backup:createAutoNow'),
    restore: (backupFilePath?: string) => invoke<boolean | null>('backup:restore', backupFilePath)
  }
};

export type { PosApi };

contextBridge.exposeInMainWorld('__isElectronPos', true);
contextBridge.exposeInMainWorld('posApi', posApi);

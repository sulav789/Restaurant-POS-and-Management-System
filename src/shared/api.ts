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
} from './types';

export interface PosApi {
  auth: {
    getSetupStatus: () => Promise<{ setupCompleted: boolean; userCount: number }>;
    completeInitialSetup: (input: {
      restaurantName?: string;
      username: string;
      fullName?: string;
      password?: string;
      pin?: string;
    }) => Promise<UserDTO>;
    loginWithPassword: (username: string, password: string) => Promise<UserDTO>;
    loginWithPin: (pin: string) => Promise<UserDTO>;
    logout: () => Promise<boolean>;
    getCurrentUser: () => Promise<UserDTO | null>;
    listUsers: () => Promise<UserDTO[]>;
    createUser: (input: {
      username: string;
      fullName: string;
      role: UserRole;
      password?: string;
      pin?: string;
      permissions?: Partial<UserPermissions>;
    }) => Promise<UserDTO>;
    updateUser: (input: {
      id: number;
      username?: string;
      fullName?: string;
      role?: UserRole;
      password?: string;
      pin?: string | null;
      permissions?: Partial<UserPermissions>;
      isActive?: boolean;
    }) => Promise<UserDTO>;
    deleteUser: (userId: number) => Promise<boolean>;
  };

  settings: {
    get: () => Promise<RestaurantSettingsDTO>;
    update: (input: Partial<RestaurantSettingsDTO>) => Promise<RestaurantSettingsDTO>;
  };

  menu: {
    listCategories: () => Promise<MenuCategoryDTO[]>;
    createCategory: (name: string, sortOrder?: number) => Promise<MenuCategoryDTO>;
    updateCategory: (id: number, name: string, sortOrder?: number) => Promise<MenuCategoryDTO>;
    deleteCategory: (id: number) => Promise<boolean>;
    listItems: (categoryId?: number) => Promise<MenuItemDTO[]>;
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
    }) => Promise<MenuItemDTO>;
    deleteItem: (id: number) => Promise<boolean>;
  };

  tables: {
    list: () => Promise<TableDTO[]>;
    create: (input: { tableNumber?: number; tableName: string }) => Promise<TableDTO>;
    update: (input: {
      id: number;
      tableNumber?: number;
      tableName?: string;
      status?: TableStatus;
    }) => Promise<TableDTO>;
    delete: (id: number) => Promise<boolean>;
    configureCount: (targetCount: number) => Promise<TableDTO[]>;
  };

  orders: {
    list: (filter?: {
      status?: OrderStatus | 'all';
      orderType?: OrderType | 'all';
      paymentStatus?: PaymentStatus | 'all';
      startDate?: string;
      endDate?: string;
      search?: string;
      limit?: number;
    }) => Promise<OrderDTO[]>;
    get: (orderId: number) => Promise<OrderDTO>;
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
    }) => Promise<OrderDTO>;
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
    }) => Promise<OrderDTO>;
    sendToKitchen: (orderId: number) => Promise<OrderDTO>;
    updateStatus: (orderId: number, status: 'preparing' | 'completed') => Promise<OrderDTO>;
    cancel: (input: { orderId: number; reason?: string; overridePin?: string }) => Promise<OrderDTO>;
    transferTable: (orderId: number, targetTableId: number) => Promise<OrderDTO>;
    merge: (targetOrderId: number, sourceOrderIds: number[]) => Promise<OrderDTO>;
  };

  billing: {
    applyDiscount: (input: {
      orderId: number;
      discountType: DiscountType;
      discountValue: number;
      overridePin?: string;
    }) => Promise<OrderDTO>;
    ensureFullBill: (orderId: number) => Promise<BillDTO>;
    split: (input: {
      orderId: number;
      mode: 'equal' | 'by_items';
      splitCount?: number;
      groups?: Array<{
        label?: string;
        items: Array<{ orderItemId: number; quantity: number }>;
      }>;
    }) => Promise<OrderDTO>;
    payBill: (input: {
      billId: number;
      payments: Array<{
        paymentMethod: PaymentMethod;
        amount: number;
        manualConfirmationRef?: string;
      }>;
      markOrderCompleted?: boolean;
    }) => Promise<OrderDTO>;
  };

  printer: {
    list: () => Promise<PrinterDeviceDTO[]>;
    getReceiptHtml: (orderId: number, billId?: number) => Promise<string>;
    printReceipt: (orderId: number, billId?: number) => Promise<boolean>;
    saveInvoicePdf: (orderId: number, billId?: number) => Promise<string | null>;
  };

  reports: {
    dashboard: () => Promise<DashboardSummaryDTO>;
    sales: (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) => Promise<SalesReportDTO>;
    exportExcel: (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) => Promise<string | null>;
    exportPdf: (input: { period: 'daily' | 'weekly' | 'monthly'; anchorDate?: string }) => Promise<string | null>;
  };

  cash: {
    list: () => Promise<CashSessionDTO[]>;
    getActive: () => Promise<CashSessionDTO | null>;
    open: (input: { openingBalance: number; notes?: string }) => Promise<CashSessionDTO>;
    close: (input: { sessionId: number; closingBalance: number; notes?: string }) => Promise<CashSessionDTO>;
  };

  backup: {
    list: () => Promise<BackupRecordDTO[]>;
    createManual: () => Promise<BackupRecordDTO | null>;
    createAutoNow: () => Promise<BackupRecordDTO>;
    restore: (backupFilePath?: string) => Promise<boolean | null>;
    restoreFromContent?: (jsonContent: string, fileName?: string) => Promise<boolean>;
  };
}

export type UserRole = 'Admin' | 'Manager' | 'Cashier' | 'Waiter';

export type PermissionKey =
  | 'access_dashboard'
  | 'access_pos'
  | 'create_order'
  | 'edit_pending_order'
  | 'send_to_kitchen'
  | 'manage_order_status'
  | 'cancel_order'
  | 'transfer_merge_tables'
  | 'manage_tables'
  | 'process_payment'
  | 'apply_discount'
  | 'split_bill'
  | 'print_receipt'
  | 'view_orders'
  | 'manage_menu'
  | 'view_reports'
  | 'export_reports'
  | 'manage_cash'
  | 'manage_users'
  | 'manage_settings'
  | 'manage_backup';

export type UserPermissions = Record<PermissionKey, boolean>;

export const ALL_PERMISSION_KEYS: PermissionKey[] = [
  'access_dashboard',
  'access_pos',
  'create_order',
  'edit_pending_order',
  'send_to_kitchen',
  'manage_order_status',
  'cancel_order',
  'transfer_merge_tables',
  'manage_tables',
  'process_payment',
  'apply_discount',
  'split_bill',
  'print_receipt',
  'view_orders',
  'manage_menu',
  'view_reports',
  'export_reports',
  'manage_cash',
  'manage_users',
  'manage_settings',
  'manage_backup'
];

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  access_dashboard: 'Access Management Dashboard',
  access_pos: 'Access POS Screen',
  create_order: 'Create Orders',
  edit_pending_order: 'Edit Orders Before Kitchen',
  send_to_kitchen: 'Send Orders to Kitchen',
  manage_order_status: 'Update Order Status',
  cancel_order: 'Cancel Orders',
  transfer_merge_tables: 'Transfer & Merge Table Orders',
  manage_tables: 'Add / Edit / Delete Tables',
  process_payment: 'Process Payments & Bills',
  apply_discount: 'Apply Discounts',
  split_bill: 'Split Customer Bills',
  print_receipt: 'Print & Reprint Receipts',
  view_orders: 'View All Orders & History',
  manage_menu: 'Manage Menu, Categories, Sizes & Add-ons',
  view_reports: 'View Sales Reports & Analytics',
  export_reports: 'Export Excel & PDF Reports',
  manage_cash: 'Manage Opening & Closing Cash',
  manage_users: 'Manage Staff Accounts & Permissions',
  manage_settings: 'Manage Restaurant Settings',
  manage_backup: 'Create & Restore Backups'
};

export function getDefaultPermissionsForRole(role: UserRole): UserPermissions {
  const base: UserPermissions = {
    access_dashboard: false,
    access_pos: false,
    create_order: false,
    edit_pending_order: false,
    send_to_kitchen: false,
    manage_order_status: false,
    cancel_order: false,
    transfer_merge_tables: false,
    manage_tables: false,
    process_payment: false,
    apply_discount: false,
    split_bill: false,
    print_receipt: false,
    view_orders: false,
    manage_menu: false,
    view_reports: false,
    export_reports: false,
    manage_cash: false,
    manage_users: false,
    manage_settings: false,
    manage_backup: false
  };

  if (role === 'Admin') {
    for (const key of ALL_PERMISSION_KEYS) base[key] = true;
    return base;
  }

  if (role === 'Manager') {
    return {
      ...base,
      access_dashboard: true,
      access_pos: true,
      create_order: true,
      edit_pending_order: true,
      send_to_kitchen: true,
      manage_order_status: true,
      cancel_order: true,
      transfer_merge_tables: true,
      manage_tables: true,
      process_payment: true,
      apply_discount: true,
      split_bill: true,
      print_receipt: true,
      view_orders: true,
      view_reports: true,
      export_reports: true,
      manage_cash: true
    };
  }

  if (role === 'Cashier') {
    return {
      ...base,
      access_pos: true,
      create_order: true,
      edit_pending_order: true,
      send_to_kitchen: true,
      manage_order_status: true,
      process_payment: true,
      split_bill: true,
      print_receipt: true,
      view_orders: true,
      manage_cash: true
    };
  }

  // Waiter
  return {
    ...base,
    access_pos: true,
    create_order: true,
    edit_pending_order: true,
    send_to_kitchen: true,
    manage_order_status: true,
    transfer_merge_tables: true,
    view_orders: true
  };
}

export type AppErrorCategory = 'application' | 'database' | 'printer' | 'storage';

export interface AppErrorInfo {
  category: AppErrorCategory;
  message: string;
  details?: string;
}

export type ThemeMode = 'light' | 'dark';
export type ReceiptWidth = '58mm' | '80mm';
export type PaymentMethod = 'cash' | 'fonepay' | 'esewa' | 'khalti';
export type TableStatus = 'available' | 'occupied' | 'reserved';
export type OrderType = 'dine_in' | 'takeaway';
export type OrderStatus = 'pending' | 'preparing' | 'completed' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid';
export type DiscountType = 'none' | 'percent' | 'fixed';

export interface UserDTO {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
  permissions: UserPermissions;
  hasPassword: boolean;
  hasPin: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantSettingsDTO {
  restaurantName: string;
  address: string;
  phone: string;
  tagline: string;
  receiptFooter: string;
  currencyCode: string;
  serviceChargeEnabled: boolean;
  serviceChargePercent: number;
  receiptWidth: ReceiptWidth;
  printerName: string;
  enabledPaymentMethods: PaymentMethod[];
  themeMode: ThemeMode;
  setupCompleted: boolean;
  updatedAt: string;
}

export interface TableDTO {
  id: number;
  tableNumber: number;
  tableName: string;
  status: TableStatus;
  sortOrder: number;
  activeOrderCount?: number;
  activeOrderNumber?: string | null;
  activeOrderTotal?: number | null;
}

export interface MenuCategoryDTO {
  id: number;
  name: string;
  sortOrder: number;
}

export interface MenuItemSizeDTO {
  id: number;
  menuItemId: number;
  sizeName: string;
  dineInPrice: number;
  takeawayPrice: number;
  sortOrder: number;
}

export interface MenuItemAddonDTO {
  id: number;
  menuItemId: number;
  addonName: string;
  dineInPrice: number;
  takeawayPrice: number;
  sortOrder: number;
}

export interface MenuItemDTO {
  id: number;
  categoryId: number;
  categoryName?: string;
  name: string;
  dineInPrice: number;
  takeawayPrice: number;
  hasSizes: boolean;
  sortOrder: number;
  sizes: MenuItemSizeDTO[];
  addons: MenuItemAddonDTO[];
}

export interface OrderItemAddonSnapshot {
  addonId: number | null;
  addonName: string;
  price: number;
}

export interface OrderItemDTO {
  id: number;
  orderId: number;
  menuItemId: number | null;
  itemName: string;
  sizeId: number | null;
  sizeName: string | null;
  unitPrice: number;
  addons: OrderItemAddonSnapshot[];
  addonsUnitTotal: number;
  quantity: number;
  lineTotal: number;
}

export interface PaymentDTO {
  id: number;
  orderId: number;
  billId: number;
  paymentMethod: PaymentMethod;
  amount: number;
  manualConfirmationRef: string;
  confirmedBy: number;
  confirmedByName: string;
  paidAt: string;
}

export interface BillDTO {
  id: number;
  orderId: number;
  billNumber: string;
  splitLabel: string;
  items: Array<{
    orderItemId: number;
    itemName: string;
    sizeName: string | null;
    addonsSummary: string;
    quantity: number;
    lineTotal: number;
  }>;
  subtotal: number;
  serviceChargeAmount: number;
  discountAmount: number;
  totalAmount: number;
  status: 'unpaid' | 'paid' | 'void';
  createdBy: number;
  paidAt: string | null;
  createdAt: string;
  payments: PaymentDTO[];
}

export interface OrderDTO {
  id: number;
  orderNumber: string;
  orderType: OrderType;
  tableId: number | null;
  tableLabel: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customerName: string;
  customerPhone: string;
  subtotal: number;
  serviceChargePercent: number;
  serviceChargeAmount: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  discountAuthorizedBy: number | null;
  totalAmount: number;
  createdBy: number;
  createdByName: string;
  sentToKitchenAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
  updatedAt: string;
  items: OrderItemDTO[];
  bills: BillDTO[];
}

export interface DashboardSummaryDTO {
  todayTotalSales: number;
  todayOrderCount: number;
  todayCashPayments: number;
  todayQrPayments: number;
  occupiedTables: number;
  availableTables: number;
  reservedTables: number;
  recentOrders: OrderDTO[];
  bestSellingItems: Array<{
    itemName: string;
    quantitySold: number;
    revenue: number;
  }>;
  dailyChart: Array<{ label: string; sales: number; orders: number }>;
  weeklyChart: Array<{ label: string; sales: number; orders: number }>;
  monthlyChart: Array<{ label: string; sales: number; orders: number }>;
}

export interface SalesReportDTO {
  period: 'daily' | 'weekly' | 'monthly';
  startDate: string;
  endDate: string;
  totalSales: number;
  totalOrders: number;
  totalSubtotal: number;
  totalServiceCharge: number;
  totalDiscount: number;
  paymentBreakdown: Array<{
    method: PaymentMethod;
    amount: number;
    transactionCount: number;
  }>;
  trend: Array<{
    label: string;
    sales: number;
    orders: number;
  }>;
  bestSellingItems: Array<{
    itemName: string;
    quantitySold: number;
    revenue: number;
  }>;
  orders: Array<{
    orderNumber: string;
    orderType: OrderType;
    tableLabel: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    subtotal: number;
    serviceChargeAmount: number;
    discountAmount: number;
    totalAmount: number;
    createdAt: string;
    createdByName: string;
  }>;
}

export interface CashSessionDTO {
  id: number;
  sessionDate: string;
  openingBalance: number;
  recordedCashSales: number;
  expectedCashBalance: number;
  closingBalance: number | null;
  variance: number | null;
  notes: string;
  status: 'open' | 'closed';
  openedBy: number;
  openedByName: string;
  closedBy: number | null;
  closedByName: string | null;
  openedAt: string;
  closedAt: string | null;
}

export interface BackupRecordDTO {
  id: number;
  filePath: string;
  backupType: 'auto' | 'manual' | 'pre_restore';
  fileSizeBytes: number;
  checksumSha256: string;
  createdBy: number | null;
  createdByName: string | null;
  createdAt: string;
}

export interface PrinterDeviceDTO {
  name: string;
  displayName: string;
  isDefault: boolean;
  status: number;
}

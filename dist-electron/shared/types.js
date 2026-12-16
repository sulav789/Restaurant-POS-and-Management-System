"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PERMISSION_LABELS = exports.ALL_PERMISSION_KEYS = void 0;
exports.getDefaultPermissionsForRole = getDefaultPermissionsForRole;
exports.ALL_PERMISSION_KEYS = [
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
exports.PERMISSION_LABELS = {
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
function getDefaultPermissionsForRole(role) {
    const base = {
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
        for (const key of exports.ALL_PERMISSION_KEYS)
            base[key] = true;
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
//# sourceMappingURL=types.js.map
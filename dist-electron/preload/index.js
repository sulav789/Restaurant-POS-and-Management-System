"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.posApi = void 0;
const electron_1 = require("electron");
async function invoke(channel, ...args) {
    const res = (await electron_1.ipcRenderer.invoke(channel, ...args));
    if (!res.ok) {
        const err = new Error(res.error.message);
        err.category = res.error.category;
        err.details = res.error.details;
        throw err;
    }
    return res.data;
}
exports.posApi = {
    auth: {
        getSetupStatus: () => invoke('auth:getSetupStatus'),
        completeInitialSetup: (input) => invoke('auth:completeInitialSetup', input),
        loginWithPassword: (username, password) => invoke('auth:loginWithPassword', username, password),
        loginWithPin: (pin) => invoke('auth:loginWithPin', pin),
        logout: () => invoke('auth:logout'),
        getCurrentUser: () => invoke('auth:getCurrentUser'),
        listUsers: () => invoke('auth:listUsers'),
        createUser: (input) => invoke('auth:createUser', input),
        updateUser: (input) => invoke('auth:updateUser', input),
        deleteUser: (userId) => invoke('auth:deleteUser', userId)
    },
    settings: {
        get: () => invoke('settings:get'),
        update: (input) => invoke('settings:update', input)
    },
    menu: {
        listCategories: () => invoke('menu:listCategories'),
        createCategory: (name, sortOrder) => invoke('menu:createCategory', name, sortOrder),
        updateCategory: (id, name, sortOrder) => invoke('menu:updateCategory', id, name, sortOrder),
        deleteCategory: (id) => invoke('menu:deleteCategory', id),
        listItems: (categoryId) => invoke('menu:listItems', categoryId),
        saveItem: (input) => invoke('menu:saveItem', input),
        deleteItem: (id) => invoke('menu:deleteItem', id)
    },
    tables: {
        list: () => invoke('tables:list'),
        create: (input) => invoke('tables:create', input),
        update: (input) => invoke('tables:update', input),
        delete: (id) => invoke('tables:delete', id),
        configureCount: (targetCount) => invoke('tables:configureCount', targetCount)
    },
    orders: {
        list: (filter) => invoke('orders:list', filter),
        get: (orderId) => invoke('orders:get', orderId),
        create: (input) => invoke('orders:create', input),
        updatePending: (input) => invoke('orders:updatePending', input),
        sendToKitchen: (orderId) => invoke('orders:sendToKitchen', orderId),
        updateStatus: (orderId, status) => invoke('orders:updateStatus', orderId, status),
        cancel: (input) => invoke('orders:cancel', input),
        transferTable: (orderId, targetTableId) => invoke('orders:transferTable', orderId, targetTableId),
        merge: (targetOrderId, sourceOrderIds) => invoke('orders:merge', targetOrderId, sourceOrderIds)
    },
    billing: {
        applyDiscount: (input) => invoke('billing:applyDiscount', input),
        ensureFullBill: (orderId) => invoke('billing:ensureFullBill', orderId),
        split: (input) => invoke('billing:split', input),
        payBill: (input) => invoke('billing:payBill', input)
    },
    printer: {
        list: () => invoke('printer:list'),
        getReceiptHtml: (orderId, billId) => invoke('printer:getReceiptHtml', orderId, billId),
        printReceipt: (orderId, billId) => invoke('printer:printReceipt', orderId, billId),
        saveInvoicePdf: (orderId, billId) => invoke('printer:saveInvoicePdf', orderId, billId)
    },
    reports: {
        dashboard: () => invoke('reports:dashboard'),
        sales: (input) => invoke('reports:sales', input),
        exportExcel: (input) => invoke('reports:exportExcel', input),
        exportPdf: (input) => invoke('reports:exportPdf', input)
    },
    cash: {
        list: () => invoke('cash:list'),
        getActive: () => invoke('cash:getActive'),
        open: (input) => invoke('cash:open', input),
        close: (input) => invoke('cash:close', input)
    },
    backup: {
        list: () => invoke('backup:list'),
        createManual: () => invoke('backup:createManual'),
        createAutoNow: () => invoke('backup:createAutoNow'),
        restore: (backupFilePath) => invoke('backup:restore', backupFilePath)
    }
};
electron_1.contextBridge.exposeInMainWorld('__isElectronPos', true);
electron_1.contextBridge.exposeInMainWorld('posApi', exports.posApi);
//# sourceMappingURL=index.js.map
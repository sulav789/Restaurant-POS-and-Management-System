"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportService = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const exceljs_1 = __importDefault(require("exceljs"));
const pdfkit_1 = __importDefault(require("pdfkit"));
const calculations_1 = require("../../shared/calculations");
const connection_1 = require("../db/connection");
const errors_1 = require("../utils/errors");
const orderService_1 = require("./orderService");
const settingsService_1 = require("./settingsService");
const tableService_1 = require("./tableService");
function addDays(dateStr, delta) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    return (0, connection_1.localDateKey)(dt);
}
function getDateRange(period, anchorDate) {
    const anchor = anchorDate || (0, connection_1.localDateKey)();
    if (period === 'daily') {
        return { startDate: anchor, endDate: anchor };
    }
    if (period === 'weekly') {
        const [y, m, d] = anchor.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const day = dt.getDay(); // 0=Sun..6=Sat
        const mondayOffset = day === 0 ? -6 : 1 - day;
        const startDate = addDays(anchor, mondayOffset);
        const endDate = addDays(startDate, 6);
        return { startDate, endDate };
    }
    const [y, m] = anchor.split('-').map(Number);
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 0);
    return { startDate: (0, connection_1.localDateKey)(start), endDate: (0, connection_1.localDateKey)(end) };
}
function localTimestampPrefix(isoTimestamp) {
    const dt = new Date(isoTimestamp);
    return (0, connection_1.localDateKey)(dt);
}
class ReportService {
    db;
    orderService;
    tableService;
    settingsService;
    constructor(db) {
        this.db = db;
        this.orderService = new orderService_1.OrderService(db);
        this.tableService = new tableService_1.TableService(db);
        this.settingsService = new settingsService_1.SettingsService(db);
    }
    getPaidPaymentsBetween(startDate, endDate) {
        const rows = this.db.raw
            .prepare(`SELECT p.payment_method, p.amount, p.paid_at
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE o.status != 'cancelled'`)
            .all();
        return rows.filter((r) => {
            const localDay = localTimestampPrefix(r.paid_at);
            return localDay >= startDate && localDay <= endDate;
        });
    }
    getDashboardSummary() {
        const today = (0, connection_1.localDateKey)();
        const todayPayments = this.getPaidPaymentsBetween(today, today);
        let todayCashPayments = 0;
        let todayQrPayments = 0;
        for (const p of todayPayments) {
            if (p.payment_method === 'cash') {
                todayCashPayments = (0, calculations_1.roundMoney)(todayCashPayments + Number(p.amount));
            }
            else {
                todayQrPayments = (0, calculations_1.roundMoney)(todayQrPayments + Number(p.amount));
            }
        }
        const todayTotalSales = (0, calculations_1.roundMoney)(todayCashPayments + todayQrPayments);
        const allOrders = this.orderService.listOrders({ limit: 500 });
        const todayOrders = allOrders.filter((o) => o.status !== 'cancelled' && localTimestampPrefix(o.createdAt) === today);
        const tables = this.tableService.listTables();
        const occupiedTables = tables.filter((t) => t.status === 'occupied').length;
        const availableTables = tables.filter((t) => t.status === 'available').length;
        const reservedTables = tables.filter((t) => t.status === 'reserved').length;
        const bestSellingItems = this.db.raw
            .prepare(`SELECT oi.item_name AS itemName,
                SUM(oi.quantity) AS quantitySold,
                ROUND(SUM(oi.line_total), 2) AS revenue
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.status != 'cancelled'
         GROUP BY oi.item_name
         ORDER BY quantitySold DESC, revenue DESC
         LIMIT 8`)
            .all();
        const paidOrders = allOrders.filter((o) => o.status !== 'cancelled' && o.paymentStatus === 'paid');
        // Daily chart: last 7 days
        const dailyChart = [];
        for (let i = 6; i >= 0; i--) {
            const dayStr = addDays(today, -i);
            const dayOrders = paidOrders.filter((o) => localTimestampPrefix(o.createdAt) === dayStr);
            dailyChart.push({
                label: dayStr.slice(5),
                sales: (0, calculations_1.roundMoney)(dayOrders.reduce((s, o) => s + o.totalAmount, 0)),
                orders: dayOrders.length
            });
        }
        // Weekly chart: last 6 weeks
        const weeklyChart = [];
        for (let w = 5; w >= 0; w--) {
            const anchor = addDays(today, -w * 7);
            const { startDate, endDate } = getDateRange('weekly', anchor);
            const wkOrders = paidOrders.filter((o) => {
                const d = localTimestampPrefix(o.createdAt);
                return d >= startDate && d <= endDate;
            });
            weeklyChart.push({
                label: `${startDate.slice(5)}`,
                sales: (0, calculations_1.roundMoney)(wkOrders.reduce((s, o) => s + o.totalAmount, 0)),
                orders: wkOrders.length
            });
        }
        // Monthly chart: last 6 months
        const monthlyChart = [];
        const now = new Date();
        for (let m = 5; m >= 0; m--) {
            const dt = new Date(now.getFullYear(), now.getMonth() - m, 1);
            const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
            const moOrders = paidOrders.filter((o) => localTimestampPrefix(o.createdAt).startsWith(ym));
            monthlyChart.push({
                label: dt.toLocaleDateString('en-US', { month: 'short' }),
                sales: (0, calculations_1.roundMoney)(moOrders.reduce((s, o) => s + o.totalAmount, 0)),
                orders: moOrders.length
            });
        }
        return {
            todayTotalSales,
            todayOrderCount: todayOrders.length,
            todayCashPayments,
            todayQrPayments,
            occupiedTables,
            availableTables,
            reservedTables,
            recentOrders: allOrders.slice(0, 8),
            bestSellingItems,
            dailyChart,
            weeklyChart,
            monthlyChart
        };
    }
    getSalesReport(input) {
        const { startDate, endDate } = getDateRange(input.period, input.anchorDate);
        const allOrders = this.orderService.listOrders({ limit: 500 });
        const ordersInRange = allOrders.filter((o) => {
            if (o.status === 'cancelled')
                return false;
            const d = localTimestampPrefix(o.createdAt);
            return d >= startDate && d <= endDate;
        });
        const paidOrders = ordersInRange.filter((o) => o.paymentStatus === 'paid');
        const totalSales = (0, calculations_1.roundMoney)(paidOrders.reduce((s, o) => s + o.totalAmount, 0));
        const totalSubtotal = (0, calculations_1.roundMoney)(paidOrders.reduce((s, o) => s + o.subtotal, 0));
        const totalServiceCharge = (0, calculations_1.roundMoney)(paidOrders.reduce((s, o) => s + o.serviceChargeAmount, 0));
        const totalDiscount = (0, calculations_1.roundMoney)(paidOrders.reduce((s, o) => s + o.discountAmount, 0));
        const payments = this.getPaidPaymentsBetween(startDate, endDate);
        const methods = ['cash', 'fonepay', 'esewa', 'khalti'];
        const paymentBreakdown = methods.map((m) => {
            const matching = payments.filter((p) => p.payment_method === m);
            return {
                method: m,
                amount: (0, calculations_1.roundMoney)(matching.reduce((s, p) => s + Number(p.amount), 0)),
                transactionCount: matching.length
            };
        });
        // Trend buckets
        const trend = [];
        if (input.period === 'daily') {
            const buckets = new Map();
            for (const o of paidOrders) {
                const hour = `${String(new Date(o.createdAt).getHours()).padStart(2, '0')}:00`;
                const cur = buckets.get(hour) ?? { sales: 0, orders: 0 };
                cur.sales = (0, calculations_1.roundMoney)(cur.sales + o.totalAmount);
                cur.orders += 1;
                buckets.set(hour, cur);
            }
            for (const [label, val] of Array.from(buckets.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
                trend.push({ label, sales: val.sales, orders: val.orders });
            }
        }
        else {
            let cur = startDate;
            while (cur <= endDate) {
                const dayOrders = paidOrders.filter((o) => localTimestampPrefix(o.createdAt) === cur);
                trend.push({
                    label: cur.slice(5),
                    sales: (0, calculations_1.roundMoney)(dayOrders.reduce((s, o) => s + o.totalAmount, 0)),
                    orders: dayOrders.length
                });
                cur = addDays(cur, 1);
            }
        }
        const itemStats = new Map();
        for (const o of paidOrders) {
            for (const it of o.items) {
                const cur = itemStats.get(it.itemName) ?? { quantitySold: 0, revenue: 0 };
                cur.quantitySold += it.quantity;
                cur.revenue = (0, calculations_1.roundMoney)(cur.revenue + it.lineTotal);
                itemStats.set(it.itemName, cur);
            }
        }
        const bestSellingItems = Array.from(itemStats.entries())
            .map(([itemName, val]) => ({
            itemName,
            quantitySold: val.quantitySold,
            revenue: val.revenue
        }))
            .sort((a, b) => b.quantitySold - a.quantitySold || b.revenue - a.revenue);
        return {
            period: input.period,
            startDate,
            endDate,
            totalSales,
            totalOrders: paidOrders.length,
            totalSubtotal,
            totalServiceCharge,
            totalDiscount,
            paymentBreakdown,
            trend,
            bestSellingItems,
            orders: ordersInRange.map((o) => ({
                orderNumber: o.orderNumber,
                orderType: o.orderType,
                tableLabel: o.tableLabel ?? 'Takeaway',
                status: o.status,
                paymentStatus: o.paymentStatus,
                subtotal: o.subtotal,
                serviceChargeAmount: o.serviceChargeAmount,
                discountAmount: o.discountAmount,
                totalAmount: o.totalAmount,
                createdAt: o.createdAt,
                createdByName: o.createdByName
            }))
        };
    }
    async exportReportExcel(input) {
        const report = this.getSalesReport(input);
        const settings = this.settingsService.getSettings();
        try {
            node_fs_1.default.mkdirSync(node_path_1.default.dirname(input.outputPath), { recursive: true });
            const wb = new exceljs_1.default.Workbook();
            wb.creator = settings.restaurantName;
            const summarySheet = wb.addWorksheet('Summary');
            summarySheet.addRow([settings.restaurantName, `${report.period.toUpperCase()} SALES REPORT`]);
            summarySheet.addRow(['Date Range', `${report.startDate} to ${report.endDate}`]);
            summarySheet.addRow(['Total Sales (NPR)', report.totalSales]);
            summarySheet.addRow(['Total Paid Orders', report.totalOrders]);
            summarySheet.addRow(['Subtotal (NPR)', report.totalSubtotal]);
            summarySheet.addRow(['Service Charge (NPR)', report.totalServiceCharge]);
            summarySheet.addRow(['Discounts (NPR)', report.totalDiscount]);
            summarySheet.addRow([]);
            summarySheet.addRow(['Payment Method', 'Transactions', 'Amount (NPR)']);
            for (const p of report.paymentBreakdown) {
                summarySheet.addRow([p.method.toUpperCase(), p.transactionCount, p.amount]);
            }
            const itemsSheet = wb.addWorksheet('Best Selling Items');
            itemsSheet.addRow(['Item Name', 'Quantity Sold', 'Revenue (NPR)']);
            for (const it of report.bestSellingItems) {
                itemsSheet.addRow([it.itemName, it.quantitySold, it.revenue]);
            }
            const ordersSheet = wb.addWorksheet('Orders');
            ordersSheet.addRow([
                'Order Number',
                'Type',
                'Table',
                'Status',
                'Payment Status',
                'Subtotal (NPR)',
                'Service Charge (NPR)',
                'Discount (NPR)',
                'Total (NPR)',
                'Staff',
                'Created At'
            ]);
            for (const o of report.orders) {
                ordersSheet.addRow([
                    o.orderNumber,
                    o.orderType,
                    o.tableLabel,
                    o.status,
                    o.paymentStatus,
                    o.subtotal,
                    o.serviceChargeAmount,
                    o.discountAmount,
                    o.totalAmount,
                    o.createdByName,
                    o.createdAt
                ]);
            }
            await wb.xlsx.writeFile(input.outputPath);
            return input.outputPath;
        }
        catch (err) {
            throw new errors_1.PosAppError('storage', 'Failed to export Excel sales report.', err instanceof Error ? err.message : String(err));
        }
    }
    async exportReportPdf(input) {
        const report = this.getSalesReport(input);
        const settings = this.settingsService.getSettings();
        try {
            node_fs_1.default.mkdirSync(node_path_1.default.dirname(input.outputPath), { recursive: true });
        }
        catch (err) {
            throw new errors_1.PosAppError('storage', 'Failed to prepare directory for PDF sales report.', err instanceof Error ? err.message : String(err));
        }
        await new Promise((resolve, reject) => {
            const doc = new pdfkit_1.default({ size: 'A4', margin: 45 });
            const stream = node_fs_1.default.createWriteStream(input.outputPath);
            stream.on('finish', resolve);
            stream.on('error', (err) => reject(new errors_1.PosAppError('storage', 'Failed to write PDF report file.', err.message)));
            doc.on('error', (err) => reject(new errors_1.PosAppError('application', 'Failed to generate PDF report.', err.message)));
            doc.pipe(stream);
            doc.fontSize(18).font('Helvetica-Bold').text(settings.restaurantName, { align: 'center' });
            doc
                .fontSize(12)
                .font('Helvetica-Bold')
                .text(`${report.period.toUpperCase()} SALES REPORT`, { align: 'center' });
            doc
                .fontSize(10)
                .font('Helvetica')
                .text(`Period: ${report.startDate} to ${report.endDate}`, { align: 'center' });
            doc.moveDown(1);
            doc.fontSize(11).font('Helvetica-Bold').text('Sales Summary');
            doc.fontSize(10).font('Helvetica');
            doc.text(`Total Paid Sales: ${(0, calculations_1.formatNpr)(report.totalSales)}`);
            doc.text(`Total Paid Orders: ${report.totalOrders}`);
            doc.text(`Subtotal: ${(0, calculations_1.formatNpr)(report.totalSubtotal)}`);
            doc.text(`Service Charge: ${(0, calculations_1.formatNpr)(report.totalServiceCharge)}`);
            doc.text(`Discounts: ${(0, calculations_1.formatNpr)(report.totalDiscount)}`);
            doc.moveDown(0.8);
            doc.fontSize(11).font('Helvetica-Bold').text('Payment Method Breakdown');
            doc.fontSize(10).font('Helvetica');
            for (const p of report.paymentBreakdown) {
                doc.text(`• ${p.method.toUpperCase()}: ${(0, calculations_1.formatNpr)(p.amount)} (${p.transactionCount} transactions)`);
            }
            doc.moveDown(0.8);
            doc.fontSize(11).font('Helvetica-Bold').text('Best-Selling Items');
            doc.fontSize(10).font('Helvetica');
            if (report.bestSellingItems.length === 0) {
                doc.text('No paid item sales recorded for this period.');
            }
            else {
                for (const it of report.bestSellingItems.slice(0, 15)) {
                    doc.text(`• ${it.itemName} — Qty: ${it.quantitySold} | Revenue: ${(0, calculations_1.formatNpr)(it.revenue)}`);
                }
            }
            doc.moveDown(0.8);
            doc.fontSize(11).font('Helvetica-Bold').text('Order Records');
            doc.fontSize(9).font('Helvetica');
            for (const o of report.orders.slice(0, 40)) {
                doc.text(`${o.orderNumber} | ${o.orderType} (${o.tableLabel}) | ${o.status}/${o.paymentStatus} | ${(0, calculations_1.formatNpr)(o.totalAmount)}`);
            }
            doc.end();
        });
        return input.outputPath;
    }
}
exports.ReportService = ReportService;
//# sourceMappingURL=reportService.js.map
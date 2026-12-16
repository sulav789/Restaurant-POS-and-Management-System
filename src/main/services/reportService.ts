import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type {
  DashboardSummaryDTO,
  PaymentMethod,
  SalesReportDTO
} from '../../shared/types';
import { formatNpr, roundMoney } from '../../shared/calculations';
import { PosDatabase, localDateKey } from '../db/connection';
import { PosAppError } from '../utils/errors';
import { OrderService } from './orderService';
import { SettingsService } from './settingsService';
import { TableService } from './tableService';

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return localDateKey(dt);
}

function getDateRange(
  period: 'daily' | 'weekly' | 'monthly',
  anchorDate?: string
): { startDate: string; endDate: string } {
  const anchor = anchorDate || localDateKey();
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
  return { startDate: localDateKey(start), endDate: localDateKey(end) };
}

function localTimestampPrefix(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  return localDateKey(dt);
}

export class ReportService {
  private readonly orderService: OrderService;
  private readonly tableService: TableService;
  private readonly settingsService: SettingsService;

  constructor(private readonly db: PosDatabase) {
    this.orderService = new OrderService(db);
    this.tableService = new TableService(db);
    this.settingsService = new SettingsService(db);
  }

  private getPaidPaymentsBetween(startDate: string, endDate: string) {
    const rows = this.db.raw
      .prepare(
        `SELECT p.payment_method, p.amount, p.paid_at
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE o.status != 'cancelled'`
      )
      .all() as Array<{ payment_method: PaymentMethod; amount: number; paid_at: string }>;

    return rows.filter((r) => {
      const localDay = localTimestampPrefix(r.paid_at);
      return localDay >= startDate && localDay <= endDate;
    });
  }

  getDashboardSummary(): DashboardSummaryDTO {
    const today = localDateKey();
    const todayPayments = this.getPaidPaymentsBetween(today, today);

    let todayCashPayments = 0;
    let todayQrPayments = 0;
    for (const p of todayPayments) {
      if (p.payment_method === 'cash') {
        todayCashPayments = roundMoney(todayCashPayments + Number(p.amount));
      } else {
        todayQrPayments = roundMoney(todayQrPayments + Number(p.amount));
      }
    }
    const todayTotalSales = roundMoney(todayCashPayments + todayQrPayments);

    const allOrders = this.orderService.listOrders({ limit: 500 });
    const todayOrders = allOrders.filter(
      (o) => o.status !== 'cancelled' && localTimestampPrefix(o.createdAt) === today
    );

    const tables = this.tableService.listTables();
    const occupiedTables = tables.filter((t) => t.status === 'occupied').length;
    const availableTables = tables.filter((t) => t.status === 'available').length;
    const reservedTables = tables.filter((t) => t.status === 'reserved').length;

    const bestSellingItems = this.db.raw
      .prepare(
        `SELECT oi.item_name AS itemName,
                SUM(oi.quantity) AS quantitySold,
                ROUND(SUM(oi.line_total), 2) AS revenue
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.status != 'cancelled'
         GROUP BY oi.item_name
         ORDER BY quantitySold DESC, revenue DESC
         LIMIT 8`
      )
      .all() as Array<{ itemName: string; quantitySold: number; revenue: number }>;

    const paidOrders = allOrders.filter((o) => o.status !== 'cancelled' && o.paymentStatus === 'paid');

    // Daily chart: last 7 days
    const dailyChart: Array<{ label: string; sales: number; orders: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const dayStr = addDays(today, -i);
      const dayOrders = paidOrders.filter((o) => localTimestampPrefix(o.createdAt) === dayStr);
      dailyChart.push({
        label: dayStr.slice(5),
        sales: roundMoney(dayOrders.reduce((s, o) => s + o.totalAmount, 0)),
        orders: dayOrders.length
      });
    }

    // Weekly chart: last 6 weeks
    const weeklyChart: Array<{ label: string; sales: number; orders: number }> = [];
    for (let w = 5; w >= 0; w--) {
      const anchor = addDays(today, -w * 7);
      const { startDate, endDate } = getDateRange('weekly', anchor);
      const wkOrders = paidOrders.filter((o) => {
        const d = localTimestampPrefix(o.createdAt);
        return d >= startDate && d <= endDate;
      });
      weeklyChart.push({
        label: `${startDate.slice(5)}`,
        sales: roundMoney(wkOrders.reduce((s, o) => s + o.totalAmount, 0)),
        orders: wkOrders.length
      });
    }

    // Monthly chart: last 6 months
    const monthlyChart: Array<{ label: string; sales: number; orders: number }> = [];
    const now = new Date();
    for (let m = 5; m >= 0; m--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const moOrders = paidOrders.filter((o) => localTimestampPrefix(o.createdAt).startsWith(ym));
      monthlyChart.push({
        label: dt.toLocaleDateString('en-US', { month: 'short' }),
        sales: roundMoney(moOrders.reduce((s, o) => s + o.totalAmount, 0)),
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

  getSalesReport(input: {
    period: 'daily' | 'weekly' | 'monthly';
    anchorDate?: string;
  }): SalesReportDTO {
    const { startDate, endDate } = getDateRange(input.period, input.anchorDate);
    const allOrders = this.orderService.listOrders({ limit: 500 });

    const ordersInRange = allOrders.filter((o) => {
      if (o.status === 'cancelled') return false;
      const d = localTimestampPrefix(o.createdAt);
      return d >= startDate && d <= endDate;
    });

    const paidOrders = ordersInRange.filter((o) => o.paymentStatus === 'paid');
    const totalSales = roundMoney(paidOrders.reduce((s, o) => s + o.totalAmount, 0));
    const totalSubtotal = roundMoney(paidOrders.reduce((s, o) => s + o.subtotal, 0));
    const totalServiceCharge = roundMoney(
      paidOrders.reduce((s, o) => s + o.serviceChargeAmount, 0)
    );
    const totalDiscount = roundMoney(paidOrders.reduce((s, o) => s + o.discountAmount, 0));

    const payments = this.getPaidPaymentsBetween(startDate, endDate);
    const methods: PaymentMethod[] = ['cash', 'fonepay', 'esewa', 'khalti'];
    const paymentBreakdown = methods.map((m) => {
      const matching = payments.filter((p) => p.payment_method === m);
      return {
        method: m,
        amount: roundMoney(matching.reduce((s, p) => s + Number(p.amount), 0)),
        transactionCount: matching.length
      };
    });

    // Trend buckets
    const trend: Array<{ label: string; sales: number; orders: number }> = [];
    if (input.period === 'daily') {
      const buckets = new Map<string, { sales: number; orders: number }>();
      for (const o of paidOrders) {
        const hour = `${String(new Date(o.createdAt).getHours()).padStart(2, '0')}:00`;
        const cur = buckets.get(hour) ?? { sales: 0, orders: 0 };
        cur.sales = roundMoney(cur.sales + o.totalAmount);
        cur.orders += 1;
        buckets.set(hour, cur);
      }
      for (const [label, val] of Array.from(buckets.entries()).sort((a, b) =>
        a[0].localeCompare(b[0])
      )) {
        trend.push({ label, sales: val.sales, orders: val.orders });
      }
    } else {
      let cur = startDate;
      while (cur <= endDate) {
        const dayOrders = paidOrders.filter((o) => localTimestampPrefix(o.createdAt) === cur);
        trend.push({
          label: cur.slice(5),
          sales: roundMoney(dayOrders.reduce((s, o) => s + o.totalAmount, 0)),
          orders: dayOrders.length
        });
        cur = addDays(cur, 1);
      }
    }

    const itemStats = new Map<string, { quantitySold: number; revenue: number }>();
    for (const o of paidOrders) {
      for (const it of o.items) {
        const cur = itemStats.get(it.itemName) ?? { quantitySold: 0, revenue: 0 };
        cur.quantitySold += it.quantity;
        cur.revenue = roundMoney(cur.revenue + it.lineTotal);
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

  async exportReportExcel(input: {
    period: 'daily' | 'weekly' | 'monthly';
    anchorDate?: string;
    outputPath: string;
  }): Promise<string> {
    const report = this.getSalesReport(input);
    const settings = this.settingsService.getSettings();

    try {
      fs.mkdirSync(path.dirname(input.outputPath), { recursive: true });
      const wb = new ExcelJS.Workbook();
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
    } catch (err) {
      throw new PosAppError(
        'storage',
        'Failed to export Excel sales report.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async exportReportPdf(input: {
    period: 'daily' | 'weekly' | 'monthly';
    anchorDate?: string;
    outputPath: string;
  }): Promise<string> {
    const report = this.getSalesReport(input);
    const settings = this.settingsService.getSettings();

    try {
      fs.mkdirSync(path.dirname(input.outputPath), { recursive: true });
    } catch (err) {
      throw new PosAppError(
        'storage',
        'Failed to prepare directory for PDF sales report.',
        err instanceof Error ? err.message : String(err)
      );
    }

    await new Promise<void>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 45 });
      const stream = fs.createWriteStream(input.outputPath);
      stream.on('finish', resolve);
      stream.on('error', (err) =>
        reject(new PosAppError('storage', 'Failed to write PDF report file.', err.message))
      );
      doc.on('error', (err) =>
        reject(new PosAppError('application', 'Failed to generate PDF report.', err.message))
      );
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
      doc.text(`Total Paid Sales: ${formatNpr(report.totalSales)}`);
      doc.text(`Total Paid Orders: ${report.totalOrders}`);
      doc.text(`Subtotal: ${formatNpr(report.totalSubtotal)}`);
      doc.text(`Service Charge: ${formatNpr(report.totalServiceCharge)}`);
      doc.text(`Discounts: ${formatNpr(report.totalDiscount)}`);
      doc.moveDown(0.8);

      doc.fontSize(11).font('Helvetica-Bold').text('Payment Method Breakdown');
      doc.fontSize(10).font('Helvetica');
      for (const p of report.paymentBreakdown) {
        doc.text(
          `• ${p.method.toUpperCase()}: ${formatNpr(p.amount)} (${p.transactionCount} transactions)`
        );
      }
      doc.moveDown(0.8);

      doc.fontSize(11).font('Helvetica-Bold').text('Best-Selling Items');
      doc.fontSize(10).font('Helvetica');
      if (report.bestSellingItems.length === 0) {
        doc.text('No paid item sales recorded for this period.');
      } else {
        for (const it of report.bestSellingItems.slice(0, 15)) {
          doc.text(`• ${it.itemName} — Qty: ${it.quantitySold} | Revenue: ${formatNpr(it.revenue)}`);
        }
      }
      doc.moveDown(0.8);

      doc.fontSize(11).font('Helvetica-Bold').text('Order Records');
      doc.fontSize(9).font('Helvetica');
      for (const o of report.orders.slice(0, 40)) {
        doc.text(
          `${o.orderNumber} | ${o.orderType} (${o.tableLabel}) | ${o.status}/${o.paymentStatus} | ${formatNpr(o.totalAmount)}`
        );
      }

      doc.end();
    });

    return input.outputPath;
  }
}

import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import type {
  DashboardSummaryDTO,
  PaymentMethod,
  SalesReportDTO
} from '../../../../../shared/types';
import { formatNpr, roundMoney } from '../../../../../shared/calculations';
import { AndroidDatabase, compactDateKey, localDateKey } from '../database';
import { saveAndShareBinaryFile, uint8ToBase64 } from '../fileHelper';
import { AndroidOrderService } from './orderService';
import { AndroidSettingsService } from './settingsService';
import { AndroidTableService } from './tableService';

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
    const day = dt.getDay();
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
  return localDateKey(new Date(isoTimestamp));
}

export class AndroidReportService {
  private readonly orderService: AndroidOrderService;
  private readonly tableService: AndroidTableService;
  private readonly settingsService: AndroidSettingsService;

  constructor(private readonly db: AndroidDatabase) {
    this.orderService = new AndroidOrderService(db);
    this.tableService = new AndroidTableService(db);
    this.settingsService = new AndroidSettingsService(db);
  }

  private async getPaidPaymentsBetween(startDate: string, endDate: string) {
    const rows = await this.db.queryAll<{
      payment_method: PaymentMethod;
      amount: number;
      paid_at: string;
    }>(
      `SELECT p.payment_method, p.amount, p.paid_at
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE o.status != 'cancelled'`
    );
    return rows.filter((r) => {
      const localDay = localTimestampPrefix(r.paid_at);
      return localDay >= startDate && localDay <= endDate;
    });
  }

  async getDashboardSummary(): Promise<DashboardSummaryDTO> {
    const today = localDateKey();
    const todayPayments = await this.getPaidPaymentsBetween(today, today);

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

    const allOrders = await this.orderService.listOrders({ limit: 500 });
    const todayOrders = allOrders.filter(
      (o) => o.status !== 'cancelled' && localTimestampPrefix(o.createdAt) === today
    );

    const tables = await this.tableService.listTables();
    const occupiedTables = tables.filter((t) => t.status === 'occupied').length;
    const availableTables = tables.filter((t) => t.status === 'available').length;
    const reservedTables = tables.filter((t) => t.status === 'reserved').length;

    const bestSellingItems = await this.db.queryAll<{
      itemName: string;
      quantitySold: number;
      revenue: number;
    }>(
      `SELECT oi.item_name AS itemName,
              SUM(oi.quantity) AS quantitySold,
              ROUND(SUM(oi.line_total), 2) AS revenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'cancelled'
       GROUP BY oi.item_name
       ORDER BY quantitySold DESC, revenue DESC
       LIMIT 8`
    );

    const paidOrders = allOrders.filter(
      (o) => o.status !== 'cancelled' && o.paymentStatus === 'paid'
    );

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

    const monthlyChart: Array<{ label: string; sales: number; orders: number }> = [];
    const now = new Date();
    for (let m = 5; m >= 0; m--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const prefix = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const mOrders = paidOrders.filter((o) => localTimestampPrefix(o.createdAt).startsWith(prefix));
      monthlyChart.push({
        label: prefix,
        sales: roundMoney(mOrders.reduce((s, o) => s + o.totalAmount, 0)),
        orders: mOrders.length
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
      recentOrders: allOrders.slice(0, 12),
      bestSellingItems,
      dailyChart,
      weeklyChart,
      monthlyChart
    };
  }

  async getSalesReport(input: {
    period: 'daily' | 'weekly' | 'monthly';
    anchorDate?: string;
  }): Promise<SalesReportDTO> {
    const { startDate, endDate } = getDateRange(input.period, input.anchorDate);
    const allOrders = await this.orderService.listOrders({ limit: 5000 });
    const periodOrders = allOrders.filter((o) => {
      if (o.status === 'cancelled') return false;
      const day = localTimestampPrefix(o.createdAt);
      return day >= startDate && day <= endDate;
    });

    const paidOrders = periodOrders.filter((o) => o.paymentStatus === 'paid');
    const payments = await this.getPaidPaymentsBetween(startDate, endDate);

    const methods: PaymentMethod[] = ['cash', 'fonepay', 'esewa', 'khalti'];
    const paymentBreakdown = methods.map((method) => {
      const matching = payments.filter((p) => p.payment_method === method);
      return {
        method,
        amount: roundMoney(matching.reduce((s, p) => s + Number(p.amount), 0)),
        transactionCount: matching.length
      };
    });

    const itemMap = new Map<string, { quantitySold: number; revenue: number }>();
    for (const o of periodOrders) {
      for (const it of o.items) {
        const cur = itemMap.get(it.itemName) ?? { quantitySold: 0, revenue: 0 };
        cur.quantitySold += it.quantity;
        cur.revenue = roundMoney(cur.revenue + it.lineTotal);
        itemMap.set(it.itemName, cur);
      }
    }

    const bestSellingItems = Array.from(itemMap.entries())
      .map(([itemName, stats]) => ({ itemName, ...stats }))
      .sort((a, b) => b.quantitySold - a.quantitySold || b.revenue - a.revenue);

    const trendMap = new Map<string, { sales: number; orders: number }>();
    for (const o of paidOrders) {
      const day = localTimestampPrefix(o.createdAt);
      const cur = trendMap.get(day) ?? { sales: 0, orders: 0 };
      cur.sales = roundMoney(cur.sales + o.totalAmount);
      cur.orders += 1;
      trendMap.set(day, cur);
    }

    const trend = Array.from(trendMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, v]) => ({ label, ...v }));

    return {
      period: input.period,
      startDate,
      endDate,
      totalSales: roundMoney(paidOrders.reduce((s, o) => s + o.totalAmount, 0)),
      totalOrders: periodOrders.length,
      totalSubtotal: roundMoney(paidOrders.reduce((s, o) => s + o.subtotal, 0)),
      totalServiceCharge: roundMoney(paidOrders.reduce((s, o) => s + o.serviceChargeAmount, 0)),
      totalDiscount: roundMoney(paidOrders.reduce((s, o) => s + o.discountAmount, 0)),
      paymentBreakdown,
      trend,
      bestSellingItems,
      orders: periodOrders.map((o) => ({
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
  }): Promise<string | null> {
    const report = await this.getSalesReport(input);
    const settings = await this.settingsService.getSettings();

    const workbook = new ExcelJS.Workbook();
    workbook.creator = settings.restaurantName;
    workbook.created = new Date();

    const summarySheet = workbook.addWorksheet('Summary');
    summarySheet.columns = [
      { header: 'Metric', key: 'metric', width: 32 },
      { header: 'Value', key: 'value', width: 26 }
    ];
    summarySheet.addRows([
      { metric: 'Restaurant', value: settings.restaurantName },
      { metric: 'Report Period', value: `${report.period.toUpperCase()} (${report.startDate} to ${report.endDate})` },
      { metric: 'Currency', value: 'NPR' },
      { metric: 'Total Paid Sales (NPR)', value: report.totalSales },
      { metric: 'Total Orders', value: report.totalOrders },
      { metric: 'Subtotal (NPR)', value: report.totalSubtotal },
      { metric: 'Service Charge (NPR)', value: report.totalServiceCharge },
      { metric: 'Discount Given (NPR)', value: report.totalDiscount }
    ]);

    summarySheet.addRow({});
    summarySheet.addRow({ metric: 'Payment Method Breakdown', value: 'Amount (NPR)' });
    for (const pm of report.paymentBreakdown) {
      summarySheet.addRow({
        metric: `${pm.method.toUpperCase()} (${pm.transactionCount} txns)`,
        value: pm.amount
      });
    }

    const ordersSheet = workbook.addWorksheet('Orders');
    ordersSheet.columns = [
      { header: 'Order #', key: 'orderNumber', width: 20 },
      { header: 'Type', key: 'orderType', width: 12 },
      { header: 'Table', key: 'tableLabel', width: 14 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Payment', key: 'paymentStatus', width: 12 },
      { header: 'Subtotal', key: 'subtotal', width: 14 },
      { header: 'Service Charge', key: 'serviceChargeAmount', width: 16 },
      { header: 'Discount', key: 'discountAmount', width: 14 },
      { header: 'Total (NPR)', key: 'totalAmount', width: 15 },
      { header: 'Staff', key: 'createdByName', width: 18 },
      { header: 'Created At', key: 'createdAt', width: 24 }
    ];
    for (const o of report.orders) {
      ordersSheet.addRow(o);
    }

    const itemsSheet = workbook.addWorksheet('Best Selling Items');
    itemsSheet.columns = [
      { header: 'Item Name', key: 'itemName', width: 30 },
      { header: 'Quantity Sold', key: 'quantitySold', width: 16 },
      { header: 'Revenue (NPR)', key: 'revenue', width: 18 }
    ];
    for (const it of report.bestSellingItems) {
      itemsSheet.addRow(it);
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const base64Data = uint8ToBase64(new Uint8Array(buffer));
    return saveAndShareBinaryFile({
      fileName: `sales-report-${input.period}-${compactDateKey()}.xlsx`,
      base64Data,
      title: `Sales Report (${input.period})`
    });
  }

  async exportReportPdf(input: {
    period: 'daily' | 'weekly' | 'monthly';
    anchorDate?: string;
  }): Promise<string | null> {
    const report = await this.getSalesReport(input);
    const settings = await this.settingsService.getSettings();

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    let y = 48;

    doc.setFontSize(17);
    doc.setFont('helvetica', 'bold');
    doc.text(`${settings.restaurantName} — Sales Report`, 42, y);
    y += 20;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Period: ${report.period.toUpperCase()} (${report.startDate} to ${report.endDate})`, 42, y);
    y += 20;
    doc.line(42, y, 553, y);
    y += 18;

    doc.setFontSize(11);
    doc.text(`Total Paid Sales: ${formatNpr(report.totalSales)}`, 42, y);
    y += 16;
    doc.text(`Total Orders: ${report.totalOrders}`, 42, y);
    y += 16;
    doc.text(`Service Charge Collected: ${formatNpr(report.totalServiceCharge)}`, 42, y);
    y += 16;
    doc.text(`Discounts Granted: ${formatNpr(report.totalDiscount)}`, 42, y);
    y += 22;

    doc.setFont('helvetica', 'bold');
    doc.text('Payment Breakdown', 42, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    for (const pm of report.paymentBreakdown) {
      doc.text(`${pm.method.toUpperCase()}: ${formatNpr(pm.amount)} (${pm.transactionCount} txns)`, 52, y);
      y += 15;
    }

    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.text('Top Selling Items', 42, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    for (const it of report.bestSellingItems.slice(0, 15)) {
      if (y > 750) {
        doc.addPage();
        y = 48;
      }
      doc.text(`${it.itemName} — Qty: ${it.quantitySold} — ${formatNpr(it.revenue)}`, 52, y);
      y += 15;
    }

    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    return saveAndShareBinaryFile({
      fileName: `sales-report-${input.period}-${compactDateKey()}.pdf`,
      base64Data,
      title: `Sales Report (${input.period})`
    });
  }
}

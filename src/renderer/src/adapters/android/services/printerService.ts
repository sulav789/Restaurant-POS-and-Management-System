import { jsPDF } from 'jspdf';
import type {
  BillDTO,
  OrderDTO,
  PrinterDeviceDTO,
  RestaurantSettingsDTO
} from '../../../../../shared/types';
import { formatNpr } from '../../../../../shared/calculations';
import { AndroidDatabase } from '../database';
import { PosAppError } from '../errors';
import { saveAndShareBinaryFile } from '../fileHelper';
import { AndroidOrderService } from './orderService';
import { AndroidSettingsService } from './settingsService';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function methodLabel(method: string): string {
  switch (method) {
    case 'cash':
      return 'Cash';
    case 'fonepay':
      return 'Fonepay QR';
    case 'esewa':
      return 'eSewa QR';
    case 'khalti':
      return 'Khalti QR';
    default:
      return method;
  }
}

export class AndroidPrinterService {
  private readonly orderService: AndroidOrderService;
  private readonly settingsService: AndroidSettingsService;

  constructor(private readonly db: AndroidDatabase) {
    this.orderService = new AndroidOrderService(db);
    this.settingsService = new AndroidSettingsService(db);
  }

  async listPrinters(): Promise<PrinterDeviceDTO[]> {
    return [
      {
        name: 'android-system-print',
        displayName: 'Android System Print / Save as PDF',
        isDefault: true,
        status: 0
      }
    ];
  }

  buildReceiptHtml(order: OrderDTO, bill: BillDTO | null, settings: RestaurantSettingsDTO): string {
    const is58 = settings.receiptWidth === '58mm';
    const widthMm = is58 ? '58mm' : '80mm';
    const fontSize = is58 ? '10px' : '12px';

    const displayItems =
      bill && bill.items.length > 0
        ? bill.items.map((it) => ({
            name: it.itemName + (it.sizeName ? ` (${it.sizeName})` : ''),
            addons: it.addonsSummary,
            qty: it.quantity,
            total: it.lineTotal
          }))
        : order.items.map((it) => ({
            name: it.itemName + (it.sizeName ? ` (${it.sizeName})` : ''),
            addons: it.addons.map((a) => a.addonName).join(', '),
            qty: it.quantity,
            total: it.lineTotal
          }));

    const subtotal = bill ? bill.subtotal : order.subtotal;
    const scAmount = bill ? bill.serviceChargeAmount : order.serviceChargeAmount;
    const discountAmount = bill ? bill.discountAmount : order.discountAmount;
    const totalAmount = bill ? bill.totalAmount : order.totalAmount;
    const payments = bill ? bill.payments : order.bills.flatMap((b) => b.payments);

    const itemRows = displayItems
      .map(
        (it) => `
        <tr>
          <td class="item-col">
            <div>${escapeHtml(it.name)}</div>
            ${it.addons ? `<div class="addons">+ ${escapeHtml(it.addons)}</div>` : ''}
          </td>
          <td class="qty-col">${it.qty}</td>
          <td class="amt-col">${it.total.toFixed(2)}</td>
        </tr>`
      )
      .join('');

    const paymentRows =
      payments.length > 0
        ? `
      <div class="divider"></div>
      <div class="section-title">Payments</div>
      ${payments
        .map(
          (p) => `
        <div class="row">
          <span>${escapeHtml(methodLabel(p.paymentMethod))}${
            p.paymentMethod !== 'cash' ? ' (Manual)' : ''
          }</span>
          <span>${formatNpr(p.amount)}</span>
        </div>`
        )
        .join('')}`
        : '';

    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${widthMm} auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body {
      width: ${widthMm};
      margin: 0 auto;
      padding: 4px 6px;
      font-family: 'Consolas', 'Courier New', monospace;
      font-size: ${fontSize};
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .title { font-size: ${is58 ? '13px' : '15px'}; font-weight: 700; margin-bottom: 2px; }
    .muted { font-size: ${is58 ? '9px' : '10px'}; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; gap: 6px; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; border-bottom: 1px dashed #000; padding-bottom: 3px; font-size: ${
      is58 ? '9px' : '11px'
    }; }
    td { padding: 3px 0; vertical-align: top; }
    .qty-col { text-align: center; width: 28px; }
    .amt-col { text-align: right; white-space: nowrap; }
    .addons { font-size: ${is58 ? '8px' : '10px'}; color: #333; }
    .total-row { font-size: ${is58 ? '12px' : '14px'}; font-weight: 700; }
    .section-title { font-weight: 700; margin-bottom: 2px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="title">${escapeHtml(settings.restaurantName)}</div>
    ${settings.tagline ? `<div class="muted">${escapeHtml(settings.tagline)}</div>` : ''}
    ${settings.address ? `<div class="muted">${escapeHtml(settings.address)}</div>` : ''}
    ${settings.phone ? `<div class="muted">Tel: ${escapeHtml(settings.phone)}</div>` : ''}
  </div>
  <div class="divider"></div>
  <div class="row"><span>Order:</span><span class="bold">${escapeHtml(order.orderNumber)}</span></div>
  ${bill ? `<div class="row"><span>Bill:</span><span>${escapeHtml(bill.billNumber)} (${escapeHtml(bill.splitLabel)})</span></div>` : ''}
  <div class="row"><span>Type:</span><span>${order.orderType === 'dine_in' ? `Dine-in (${escapeHtml(order.tableLabel ?? '')})` : 'Takeaway'}</span></div>
  ${order.customerName ? `<div class="row"><span>Customer:</span><span>${escapeHtml(order.customerName)}</span></div>` : ''}
  <div class="row"><span>Date:</span><span>${new Date(order.createdAt).toLocaleString()}</span></div>
  <div class="divider"></div>
  <table>
    <thead>
      <tr>
        <th>Item</th>
        <th class="qty-col">Qty</th>
        <th class="amt-col">NPR</th>
      </tr>
    </thead>
    <tbody>
      ${itemRows}
    </tbody>
  </table>
  <div class="divider"></div>
  <div class="row"><span>Subtotal</span><span>${formatNpr(subtotal)}</span></div>
  ${scAmount > 0 ? `<div class="row"><span>Service Charge (${order.serviceChargePercent}%)</span><span>${formatNpr(scAmount)}</span></div>` : ''}
  ${discountAmount > 0 ? `<div class="row"><span>Discount</span><span>- ${formatNpr(discountAmount)}</span></div>` : ''}
  <div class="row total-row"><span>TOTAL</span><span>${formatNpr(totalAmount)}</span></div>
  ${paymentRows}
  <div class="divider"></div>
  <div class="center muted">${escapeHtml(settings.receiptFooter || 'Thank you!')}</div>
</body>
</html>`;
  }

  async getReceiptHtml(orderId: number, billId?: number): Promise<string> {
    const order = await this.orderService.getOrderById(orderId);
    const settings = await this.settingsService.getSettings();
    const bill = billId
      ? order.bills.find((b) => b.id === billId) ?? null
      : order.bills.find((b) => b.status !== 'void') ?? null;
    return this.buildReceiptHtml(order, bill, settings);
  }

  async printReceipt(orderId: number, billId?: number): Promise<boolean> {
    const html = await this.getReceiptHtml(orderId, billId);
    // Use hidden iframe + window.print() which invokes Android PrintManager on WebView
    if (typeof document !== 'undefined' && typeof window.print === 'function') {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      try {
        const doc = iframe.contentWindow?.document;
        if (doc) {
          doc.open();
          doc.write(html);
          doc.close();
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          return true;
        }
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 1500);
      }
    }
    throw new PosAppError(
      'printer',
      'Direct thermal printing is not available. Use Export PDF Invoice to print or share.'
    );
  }

  async saveInvoicePdf(orderId: number, billId?: number): Promise<string | null> {
    const order = await this.orderService.getOrderById(orderId);
    const settings = await this.settingsService.getSettings();
    const bill = billId
      ? order.bills.find((b) => b.id === billId) ?? null
      : order.bills.find((b) => b.status !== 'void') ?? null;

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    let y = 48;

    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.restaurantName, 297.5, y, { align: 'center' });
    y += 18;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    if (settings.tagline) {
      doc.text(settings.tagline, 297.5, y, { align: 'center' });
      y += 14;
    }
    if (settings.address) {
      doc.text(settings.address, 297.5, y, { align: 'center' });
      y += 14;
    }
    if (settings.phone) {
      doc.text(`Tel: ${settings.phone}`, 297.5, y, { align: 'center' });
      y += 14;
    }

    y += 8;
    doc.line(42, y, 553, y);
    y += 18;

    doc.setFontSize(11);
    doc.text(`Order #: ${order.orderNumber}`, 42, y);
    doc.text(`Date: ${new Date(order.createdAt).toLocaleString()}`, 330, y);
    y += 16;

    doc.text(
      `Type: ${order.orderType === 'dine_in' ? `Dine-in (${order.tableLabel ?? ''})` : 'Takeaway'}`,
      42,
      y
    );
    if (bill) {
      doc.text(`Bill #: ${bill.billNumber} (${bill.splitLabel})`, 330, y);
    }
    y += 16;

    if (order.customerName) {
      doc.text(`Customer: ${order.customerName} ${order.customerPhone}`, 42, y);
      y += 16;
    }

    y += 6;
    doc.line(42, y, 553, y);
    y += 16;

    doc.setFont('helvetica', 'bold');
    doc.text('Item', 42, y);
    doc.text('Qty', 390, y, { align: 'right' });
    doc.text('Amount (NPR)', 553, y, { align: 'right' });
    y += 8;
    doc.line(42, y, 553, y);
    y += 16;
    doc.setFont('helvetica', 'normal');

    const rows =
      bill && bill.items.length > 0
        ? bill.items.map((it) => ({
            title: `${it.itemName}${it.sizeName ? ` (${it.sizeName})` : ''}${
              it.addonsSummary ? ` + ${it.addonsSummary}` : ''
            }`,
            qty: it.quantity,
            total: it.lineTotal
          }))
        : order.items.map((it) => ({
            title: `${it.itemName}${it.sizeName ? ` (${it.sizeName})` : ''}${
              it.addons.length ? ` + ${it.addons.map((a) => a.addonName).join(', ')}` : ''
            }`,
            qty: it.quantity,
            total: it.lineTotal
          }));

    for (const r of rows) {
      if (y > 740) {
        doc.addPage();
        y = 48;
      }
      doc.text(r.title.slice(0, 58), 42, y);
      doc.text(String(r.qty), 390, y, { align: 'right' });
      doc.text(r.total.toFixed(2), 553, y, { align: 'right' });
      y += 18;
    }

    y += 6;
    doc.line(42, y, 553, y);
    y += 18;

    const subtotal = bill ? bill.subtotal : order.subtotal;
    const sc = bill ? bill.serviceChargeAmount : order.serviceChargeAmount;
    const disc = bill ? bill.discountAmount : order.discountAmount;
    const total = bill ? bill.totalAmount : order.totalAmount;

    doc.text(`Subtotal: ${formatNpr(subtotal)}`, 553, y, { align: 'right' });
    y += 16;
    if (sc > 0) {
      doc.text(`Service Charge (${order.serviceChargePercent}%): ${formatNpr(sc)}`, 553, y, {
        align: 'right'
      });
      y += 16;
    }
    if (disc > 0) {
      doc.text(`Discount: - ${formatNpr(disc)}`, 553, y, { align: 'right' });
      y += 16;
    }
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Payable: ${formatNpr(total)}`, 553, y, { align: 'right' });
    y += 28;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.receiptFooter || 'Thank you for dining with us!', 297.5, y, {
      align: 'center'
    });

    const dataUri = doc.output('datauristring');
    const base64Data = dataUri.split(',')[1] ?? '';
    return saveAndShareBinaryFile({
      fileName: `Invoice-${order.orderNumber}.pdf`,
      base64Data,
      title: `Invoice ${order.orderNumber}`
    });
  }
}

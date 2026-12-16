import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type {
  BillDTO,
  OrderDTO,
  PrinterDeviceDTO,
  RestaurantSettingsDTO
} from '../../shared/types';
import { formatNpr } from '../../shared/calculations';
import { PosDatabase } from '../db/connection';
import { PosAppError } from '../utils/errors';
import { OrderService } from './orderService';
import { SettingsService } from './settingsService';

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

export class PrinterService {
  private readonly orderService: OrderService;
  private readonly settingsService: SettingsService;

  constructor(private readonly db: PosDatabase) {
    this.orderService = new OrderService(db);
    this.settingsService = new SettingsService(db);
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
      margin: 0;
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
  <div class="row"><span>Date:</span><span>${escapeHtml(new Date(order.createdAt).toLocaleString())}</span></div>
  <div class="row"><span>Staff:</span><span>${escapeHtml(order.createdByName)}</span></div>
  ${order.customerName ? `<div class="row"><span>Customer:</span><span>${escapeHtml(order.customerName)}</span></div>` : ''}
  ${order.customerPhone ? `<div class="row"><span>Phone:</span><span>${escapeHtml(order.customerPhone)}</span></div>` : ''}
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
  ${
    scAmount > 0
      ? `<div class="row"><span>Service Charge (${order.serviceChargePercent}%)</span><span>${formatNpr(scAmount)}</span></div>`
      : ''
  }
  ${
    discountAmount > 0
      ? `<div class="row"><span>Discount</span><span>-${formatNpr(discountAmount)}</span></div>`
      : ''
  }
  <div class="row total-row"><span>TOTAL</span><span>${formatNpr(totalAmount)}</span></div>
  ${paymentRows}
  <div class="divider"></div>
  <div class="center muted">${escapeHtml(settings.receiptFooter || 'Thank you!')}</div>
</body>
</html>`;
  }

  async generateInvoicePdf(input: {
    orderId: number;
    billId?: number;
    outputPath: string;
  }): Promise<string> {
    const order = this.orderService.getOrderById(input.orderId);
    const settings = this.settingsService.getSettings();
    const bill = input.billId
      ? order.bills.find((b) => b.id === input.billId) ?? null
      : order.bills.find((b) => b.status !== 'void') ?? null;

    try {
      fs.mkdirSync(path.dirname(input.outputPath), { recursive: true });
    } catch (err) {
      throw new PosAppError(
        'storage',
        'Failed to prepare directory for PDF invoice.',
        err instanceof Error ? err.message : String(err)
      );
    }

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

    await new Promise<void>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 45 });
      const stream = fs.createWriteStream(input.outputPath);
      stream.on('finish', resolve);
      stream.on('error', (err) =>
        reject(new PosAppError('storage', 'Failed to write PDF invoice file.', err.message))
      );
      doc.on('error', (err) =>
        reject(new PosAppError('application', 'Failed to render PDF invoice.', err.message))
      );

      doc.pipe(stream);

      // Fixed default invoice header
      doc.fontSize(20).font('Helvetica-Bold').text(settings.restaurantName, { align: 'center' });
      if (settings.tagline) {
        doc.fontSize(10).font('Helvetica').text(settings.tagline, { align: 'center' });
      }
      if (settings.address || settings.phone) {
        doc
          .fontSize(10)
          .text([settings.address, settings.phone ? `Tel: ${settings.phone}` : ''].filter(Boolean).join(' | '), {
            align: 'center'
          });
      }

      doc.moveDown(0.8);
      doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.8);

      doc.fontSize(13).font('Helvetica-Bold').text('INVOICE');
      doc.fontSize(10).font('Helvetica');
      doc.text(`Order No: ${order.orderNumber}`);
      if (bill) {
        doc.text(`Bill No: ${bill.billNumber} (${bill.splitLabel})`);
      }
      doc.text(
        `Order Type: ${order.orderType === 'dine_in' ? `Dine-in (${order.tableLabel ?? ''})` : 'Takeaway'}`
      );
      doc.text(`Date: ${new Date(order.createdAt).toLocaleString()}`);
      doc.text(`Staff: ${order.createdByName}`);
      if (order.customerName) doc.text(`Customer: ${order.customerName}`);
      if (order.customerPhone) doc.text(`Phone: ${order.customerPhone}`);

      doc.moveDown(0.8);
      doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);

      const startY = doc.y;
      doc.font('Helvetica-Bold').fontSize(10);
      doc.text('Item', 45, startY, { width: 320 });
      doc.text('Qty', 370, startY, { width: 50, align: 'right' });
      doc.text('Amount (NPR)', 430, startY, { width: 120, align: 'right' });
      doc.moveDown(0.5);
      doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.4);

      doc.font('Helvetica').fontSize(10);
      for (const item of displayItems) {
        const y = doc.y;
        const label = item.addons ? `${item.name}\n  + ${item.addons}` : item.name;
        doc.text(label, 45, y, { width: 320 });
        const afterY = doc.y;
        doc.text(String(item.qty), 370, y, { width: 50, align: 'right' });
        doc.text(item.total.toFixed(2), 430, y, { width: 120, align: 'right' });
        doc.y = Math.max(afterY, y + 14) + 4;
      }

      doc.moveDown(0.4);
      doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.6);

      const writeSummaryRow = (label: string, val: string, bold = false) => {
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10);
        doc.text(label, 300, y, { width: 130, align: 'right' });
        doc.text(val, 435, y, { width: 115, align: 'right' });
        doc.moveDown(0.4);
      };

      writeSummaryRow('Subtotal:', formatNpr(subtotal));
      if (scAmount > 0) {
        writeSummaryRow(`Service Charge (${order.serviceChargePercent}%):`, formatNpr(scAmount));
      }
      if (discountAmount > 0) {
        writeSummaryRow('Discount:', `-${formatNpr(discountAmount)}`);
      }
      writeSummaryRow('Total Payable:', formatNpr(totalAmount), true);

      if (payments.length > 0) {
        doc.moveDown(0.6);
        doc.font('Helvetica-Bold').fontSize(10).text('Payment Details', 45);
        doc.font('Helvetica').fontSize(10);
        for (const p of payments) {
          doc.text(
            `• ${methodLabel(p.paymentMethod)}: ${formatNpr(p.amount)} (${
              p.paymentMethod === 'cash' ? 'Cash' : `Manually confirmed by ${p.confirmedByName}`
            }${p.manualConfirmationRef ? ` — ${p.manualConfirmationRef}` : ''})`,
            45
          );
        }
      }

      doc.moveDown(1.5);
      doc
        .font('Helvetica')
        .fontSize(10)
        .text(settings.receiptFooter || 'Thank you for dining with us!', 45, doc.y, {
          align: 'center'
        });

      doc.end();
    });

    return input.outputPath;
  }

  /**
   * Lists OS-installed printers via Electron BrowserWindow.
   */
  async listAvailablePrinters(
    getPrintersFn: () => Promise<PrinterDeviceDTO[]>
  ): Promise<PrinterDeviceDTO[]> {
    try {
      return await getPrintersFn();
    } catch (err) {
      throw new PosAppError(
        'printer',
        'Unable to query system printers.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }
}

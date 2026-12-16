import { useEffect, useState } from 'react';
import { FileDown, Printer, Percent, Scissors, CheckCircle2 } from 'lucide-react';
import type {
  BillDTO,
  DiscountType,
  OrderDTO,
  PaymentMethod
} from '../../../shared/types';
import { formatNpr, roundMoney, toPaisa } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';
import { ModalDialog } from './ModalDialog';

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  fonepay: 'Fonepay QR (Manual)',
  esewa: 'eSewa QR (Manual)',
  khalti: 'Khalti QR (Manual)'
};

interface BillingModalProps {
  open: boolean;
  order: OrderDTO | null;
  onClose: () => void;
  onOrderUpdated: (order: OrderDTO) => void;
}

export function BillingModal({ open, order, onClose, onOrderUpdated }: BillingModalProps) {
  const { user, settings, reportError } = useApp();
  const [workingOrder, setWorkingOrder] = useState<OrderDTO | null>(order);
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  // Discount controls
  const [discountType, setDiscountType] = useState<DiscountType>('none');
  const [discountValue, setDiscountValue] = useState('0');
  const [discountPin, setDiscountPin] = useState('');

  // Split controls
  const [showSplit, setShowSplit] = useState(false);
  const [splitMode, setSplitMode] = useState<'equal' | 'by_items'>('equal');
  const [splitCount, setSplitCount] = useState(2);
  const [itemAssign, setItemAssign] = useState<Record<number, number>>({});

  // Payment allocations
  const [allocations, setAllocations] = useState<
    Array<{ paymentMethod: PaymentMethod; amount: string; manualConfirmationRef: string }>
  >([]);
  const [markCompleted, setMarkCompleted] = useState(true);

  // Receipt preview
  const [receiptHtml, setReceiptHtml] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !order) return;
    setWorkingOrder(order);
    setDiscountType(order.discountType);
    setDiscountValue(String(order.discountValue || 0));
    setDiscountPin('');
    setShowSplit(false);
    setReceiptHtml(null);

    const assign: Record<number, number> = {};
    order.items.forEach((it, idx) => {
      assign[it.id] = idx % 2;
    });
    setItemAssign(assign);

    void ensureInitialBill(order);
  }, [open, order?.id]);

  async function ensureInitialBill(target: OrderDTO) {
    const activeBills = target.bills.filter((b) => b.status !== 'void');
    if (activeBills.length > 0) {
      const firstUnpaid = activeBills.find((b) => b.status === 'unpaid') ?? activeBills[0];
      setSelectedBillId(firstUnpaid.id);
      resetAllocations(firstUnpaid);
      return;
    }

    if (!user?.permissions.process_payment) return;
    try {
      const bill = await window.posApi.billing.ensureFullBill(target.id);
      const refreshed = await window.posApi.orders.get(target.id);
      setWorkingOrder(refreshed);
      onOrderUpdated(refreshed);
      setSelectedBillId(bill.id);
      resetAllocations(bill);
    } catch (err) {
      reportError(err);
    }
  }

  function resetAllocations(bill: BillDTO | undefined) {
    if (!bill) return;
    const enabled = settings?.enabledPaymentMethods ?? ['cash'];
    const defaultMethod = enabled[0] ?? 'cash';
    setAllocations([
      {
        paymentMethod: defaultMethod,
        amount: bill.totalAmount.toFixed(2),
        manualConfirmationRef: ''
      }
    ]);
  }

  if (!open || !workingOrder) return null;

  const activeBills = workingOrder.bills.filter((b) => b.status !== 'void');
  const activeBill =
    activeBills.find((b) => b.id === selectedBillId) ?? activeBills[0] ?? null;

  const enabledMethods = settings?.enabledPaymentMethods ?? ['cash'];

  const allocatedTotal = roundMoney(
    allocations.reduce((s, a) => s + (Number.parseFloat(a.amount) || 0), 0)
  );
  const billTotal = activeBill ? activeBill.totalAmount : workingOrder.totalAmount;
  const remaining = roundMoney(billTotal - allocatedTotal);
  const exactMatch = activeBill ? toPaisa(allocatedTotal) === toPaisa(billTotal) : false;

  async function handleApplyDiscount() {
    if (!workingOrder) return;
    setBusy(true);
    try {
      const updated = await window.posApi.billing.applyDiscount({
        orderId: workingOrder.id,
        discountType,
        discountValue: Number.parseFloat(discountValue) || 0,
        overridePin: discountPin.trim() || undefined
      });
      const bill = await window.posApi.billing.ensureFullBill(updated.id);
      const refreshed = await window.posApi.orders.get(updated.id);
      setWorkingOrder(refreshed);
      onOrderUpdated(refreshed);
      setSelectedBillId(bill.id);
      resetAllocations(bill);
      setDiscountPin('');
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleSplitBill() {
    if (!workingOrder) return;
    setBusy(true);
    try {
      let updated: OrderDTO;
      if (splitMode === 'equal') {
        updated = await window.posApi.billing.split({
          orderId: workingOrder.id,
          mode: 'equal',
          splitCount
        });
      } else {
        const groups: Array<{ label: string; items: Array<{ orderItemId: number; quantity: number }> }> =
          Array.from({ length: splitCount }, (_, i) => ({
            label: `Guest ${i + 1}`,
            items: []
          }));
        for (const it of workingOrder.items) {
          const gIdx = Math.min(splitCount - 1, Math.max(0, itemAssign[it.id] ?? 0));
          groups[gIdx].items.push({ orderItemId: it.id, quantity: it.quantity });
        }
        updated = await window.posApi.billing.split({
          orderId: workingOrder.id,
          mode: 'by_items',
          groups
        });
      }

      setWorkingOrder(updated);
      onOrderUpdated(updated);
      const firstUnpaid = updated.bills.find((b) => b.status === 'unpaid');
      if (firstUnpaid) {
        setSelectedBillId(firstUnpaid.id);
        resetAllocations(firstUnpaid);
      }
      setShowSplit(false);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handlePayBill() {
    if (!activeBill || !workingOrder) return;
    setBusy(true);
    try {
      const updated = await window.posApi.billing.payBill({
        billId: activeBill.id,
        payments: allocations.map((a) => ({
          paymentMethod: a.paymentMethod,
          amount: Number.parseFloat(a.amount) || 0,
          manualConfirmationRef: a.manualConfirmationRef
        })),
        markOrderCompleted: markCompleted && workingOrder.status === 'preparing'
      });
      setWorkingOrder(updated);
      onOrderUpdated(updated);
      const nextUnpaid = updated.bills.find((b) => b.status === 'unpaid');
      if (nextUnpaid) {
        setSelectedBillId(nextUnpaid.id);
        resetAllocations(nextUnpaid);
      }
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handlePrintThermal() {
    if (!workingOrder) return;
    setBusy(true);
    try {
      await window.posApi.printer.printReceipt(workingOrder.id, activeBill?.id);
    } catch (err) {
      reportError(err, 'printer');
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePdf() {
    if (!workingOrder) return;
    setBusy(true);
    try {
      await window.posApi.printer.saveInvoicePdf(workingOrder.id, activeBill?.id);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewReceipt() {
    if (!workingOrder) return;
    try {
      const html = await window.posApi.printer.getReceiptHtml(workingOrder.id, activeBill?.id);
      setReceiptHtml(html);
    } catch (err) {
      reportError(err);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      wide
      title={`Billing & Invoice — ${workingOrder.orderNumber}`}
      footer={
        <>
          <button type="button" className="btn" onClick={() => void handlePreviewReceipt()}>
            Preview {settings?.receiptWidth ?? '80mm'} Receipt
          </button>
          {user?.permissions.print_receipt ? (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handlePrintThermal()}
            >
              <Printer size={16} />
              Print Receipt
            </button>
          ) : null}
          <button type="button" className="btn" disabled={busy} onClick={() => void handleSavePdf()}>
            <FileDown size={16} />
            Save PDF Invoice
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="stack-md">
        {/* Order Summary Header */}
        <div className="card" style={{ padding: 12 }}>
          <div className="row-between">
            <div>
              <strong>
                {workingOrder.orderType === 'dine_in'
                  ? `Dine-in (${workingOrder.tableLabel})`
                  : 'Takeaway'}
              </strong>
              {workingOrder.customerName ? (
                <span className="muted"> • {workingOrder.customerName}</span>
              ) : null}
              {workingOrder.customerPhone ? (
                <span className="muted"> ({workingOrder.customerPhone})</span>
              ) : null}
            </div>
            <div className="row-wrap">
              <span className="badge badge-neutral">{workingOrder.status}</span>
              <span
                className={`badge ${
                  workingOrder.paymentStatus === 'paid'
                    ? 'badge-success'
                    : workingOrder.paymentStatus === 'partial'
                      ? 'badge-warning'
                      : 'badge-danger'
                }`}
              >
                {workingOrder.paymentStatus}
              </span>
            </div>
          </div>
          <div className="row-between muted" style={{ marginTop: 8 }}>
            <span>Subtotal: {formatNpr(workingOrder.subtotal)}</span>
            <span>
              Service Charge ({workingOrder.serviceChargePercent}%):{' '}
              {formatNpr(workingOrder.serviceChargeAmount)}
            </span>
            <span>Discount: -{formatNpr(workingOrder.discountAmount)}</span>
            <strong style={{ color: 'var(--text)' }}>
              Total: {formatNpr(workingOrder.totalAmount)}
            </strong>
          </div>
        </div>

        {/* Discount & Split Bill Controls (when unpaid) */}
        {workingOrder.paymentStatus === 'unpaid' && workingOrder.status !== 'cancelled' ? (
          <div className="grid-2">
            <div className="card" style={{ padding: 12 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Percent size={15} /> Discount
                </strong>
                {!user?.permissions.apply_discount ? (
                  <span className="badge badge-warning">PIN Auth Required</span>
                ) : null}
              </div>
              <div className="row-wrap">
                <select
                  className="select"
                  style={{ width: 120 }}
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                >
                  <option value="none">None</option>
                  <option value="percent">Percent (%)</option>
                  <option value="fixed">Fixed (NPR)</option>
                </select>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input"
                  style={{ width: 100 }}
                  disabled={discountType === 'none'}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                />
                {!user?.permissions.apply_discount && discountType !== 'none' ? (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    className="input"
                    style={{ width: 120 }}
                    placeholder="Admin/Mgr PIN"
                    value={discountPin}
                    onChange={(e) => setDiscountPin(e.target.value.replace(/\D/g, ''))}
                  />
                ) : null}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => void handleApplyDiscount()}
                >
                  Apply
                </button>
              </div>
            </div>

            {user?.permissions.split_bill ? (
              <div className="card" style={{ padding: 12 }}>
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Scissors size={15} /> Split Bill
                  </strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setShowSplit((s) => !s)}
                  >
                    {showSplit ? 'Hide Split Options' : 'Split Between Customers'}
                  </button>
                </div>
                {showSplit ? (
                  <div className="stack-sm">
                    <div className="row-wrap">
                      <select
                        className="select"
                        style={{ width: 140 }}
                        value={splitMode}
                        onChange={(e) => setSplitMode(e.target.value as 'equal' | 'by_items')}
                      >
                        <option value="equal">Equal Split</option>
                        <option value="by_items">Split by Items</option>
                      </select>
                      <input
                        type="number"
                        min={2}
                        max={10}
                        className="input"
                        style={{ width: 85 }}
                        value={splitCount}
                        onChange={(e) =>
                          setSplitCount(Math.max(2, Math.min(10, Number(e.target.value) || 2)))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void handleSplitBill()}
                      >
                        Create Split Bills
                      </button>
                    </div>
                    {splitMode === 'by_items' ? (
                      <div className="stack-sm" style={{ maxHeight: 150, overflowY: 'auto' }}>
                        {workingOrder.items.map((it) => (
                          <div key={it.id} className="row-between" style={{ fontSize: '0.82rem' }}>
                            <span>
                              {it.itemName} × {it.quantity} ({formatNpr(it.lineTotal)})
                            </span>
                            <select
                              className="select"
                              style={{ width: 110, padding: '4px 8px' }}
                              value={itemAssign[it.id] ?? 0}
                              onChange={(e) =>
                                setItemAssign((prev) => ({
                                  ...prev,
                                  [it.id]: Number(e.target.value)
                                }))
                              }
                            >
                              {Array.from({ length: splitCount }, (_, i) => (
                                <option key={i} value={i}>
                                  Guest {i + 1}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="muted">
                    Split equally or assign food items across multiple customer bills.
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Bill Selector Tabs (for split bills) */}
        {activeBills.length > 0 ? (
          <div className="row-wrap">
            {activeBills.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`btn btn-sm ${activeBill?.id === b.id ? 'btn-primary' : ''}`}
                onClick={() => {
                  setSelectedBillId(b.id);
                  resetAllocations(b);
                }}
              >
                {b.splitLabel}: {formatNpr(b.totalAmount)} ({b.status})
              </button>
            ))}
          </div>
        ) : null}

        {/* Payment Panel */}
        {activeBill ? (
          activeBill.status === 'paid' ? (
            <div className="card" style={{ borderColor: 'var(--success)' }}>
              <div className="row-between">
                <strong style={{ color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={18} /> Bill Paid ({activeBill.billNumber})
                </strong>
                <strong className="num">{formatNpr(activeBill.totalAmount)}</strong>
              </div>
              <div className="stack-sm" style={{ marginTop: 10 }}>
                {activeBill.payments.map((p) => (
                  <div key={p.id} className="row-between" style={{ fontSize: '0.86rem' }}>
                    <span>
                      {PAYMENT_LABELS[p.paymentMethod]}
                      {p.manualConfirmationRef ? ` — ${p.manualConfirmationRef}` : ''}
                    </span>
                    <span className="num">{formatNpr(p.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : user?.permissions.process_payment ? (
            <div className="card">
              <div className="row-between" style={{ marginBottom: 10 }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Settle {activeBill.splitLabel} — {formatNpr(activeBill.totalAmount)}
                </h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    setAllocations((prev) => [
                      ...prev,
                      {
                        paymentMethod: enabledMethods[0] ?? 'cash',
                        amount: Math.max(0, remaining).toFixed(2),
                        manualConfirmationRef: ''
                      }
                    ])
                  }
                >
                  + Add Split Payment
                </button>
              </div>

              <p className="muted" style={{ marginTop: 0 }}>
                QR payments (Fonepay, eSewa, Khalti) are recorded as manually confirmed by staff after
                checking the customer&apos;s transfer.
              </p>

              <div className="stack-sm">
                {allocations.map((alloc, idx) => (
                  <div key={idx} className="row-wrap">
                    <select
                      className="select"
                      style={{ width: 200 }}
                      value={alloc.paymentMethod}
                      onChange={(e) => {
                        const val = e.target.value as PaymentMethod;
                        setAllocations((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, paymentMethod: val } : a))
                        );
                      }}
                    >
                      {enabledMethods.map((m) => (
                        <option key={m} value={m}>
                          {PAYMENT_LABELS[m]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="input num"
                      style={{ width: 140 }}
                      value={alloc.amount}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAllocations((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, amount: val } : a))
                        );
                      }}
                    />
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 160 }}
                      placeholder={
                        alloc.paymentMethod === 'cash'
                          ? 'Cash note (optional)'
                          : 'Staff confirmation ref (optional)'
                      }
                      value={alloc.manualConfirmationRef}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAllocations((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, manualConfirmationRef: val } : a
                          )
                        );
                      }}
                    />
                    {allocations.length > 1 ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          setAllocations((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="row-between" style={{ marginTop: 14 }}>
                <div className="stack-sm" style={{ gap: 2 }}>
                  <span className="num">
                    Allocated: <strong>{formatNpr(allocatedTotal)}</strong> | Remaining:{' '}
                    <strong style={{ color: exactMatch ? 'var(--success)' : 'var(--danger)' }}>
                      {formatNpr(remaining)}
                    </strong>
                  </span>
                  {workingOrder.status === 'preparing' ? (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.83rem' }}>
                      <input
                        type="checkbox"
                        checked={markCompleted}
                        onChange={(e) => setMarkCompleted(e.target.checked)}
                      />
                      Mark order as Completed when final bill is paid
                    </label>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="btn btn-success btn-lg"
                  disabled={busy || !exactMatch}
                  onClick={() => void handlePayBill()}
                >
                  Confirm &amp; Mark Paid
                </button>
              </div>
            </div>
          ) : null
        ) : null}

        {/* Thermal Receipt Preview */}
        {receiptHtml ? (
          <div className="card" style={{ padding: 12 }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <strong>Thermal Receipt Preview ({settings?.receiptWidth ?? '80mm'})</strong>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setReceiptHtml(null)}
              >
                Hide Preview
              </button>
            </div>
            <iframe
              title="Receipt Preview"
              srcDoc={receiptHtml}
              style={{
                width: '100%',
                height: 300,
                border: '1px solid var(--border)',
                borderRadius: 8,
                background: '#fff'
              }}
            />
          </div>
        ) : null}
      </div>
    </ModalDialog>
  );
}

import { useEffect, useState } from 'react';
import { Ban, Check, CreditCard, Edit, Search, Send } from 'lucide-react';
import type { OrderDTO, OrderStatus, OrderType } from '../../../shared/types';
import { formatNpr } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';
import { ModalDialog } from '../components/ModalDialog';
import { BillingModal } from '../components/BillingModal';

export function OrdersPage({
  onEditOrderInPos
}: {
  onEditOrderInPos: (orderId: number) => void;
}) {
  const { user, reportError } = useApp();
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<OrderType | 'all'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [billingOrder, setBillingOrder] = useState<OrderDTO | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OrderDTO | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelPin, setCancelPin] = useState('');

  async function loadOrders() {
    try {
      const list = await window.posApi.orders.list({
        status: statusFilter,
        orderType: typeFilter,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        search: search || undefined,
        limit: 300
      });
      setOrders(list);
    } catch (err) {
      reportError(err);
    }
  }

  useEffect(() => {
    void loadOrders();
  }, [statusFilter, typeFilter, startDate, endDate]);

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    try {
      await window.posApi.orders.cancel({
        orderId: cancelTarget.id,
        reason: cancelReason,
        overridePin: cancelPin.trim() || undefined
      });
      setCancelTarget(null);
      setCancelReason('');
      setCancelPin('');
      await loadOrders();
    } catch (err) {
      reportError(err);
    }
  }

  return (
    <div className="stack-md">
      {/* Search & Filters */}
      <div className="card">
        <div className="row-wrap">
          <div style={{ position: 'relative', flex: '1 1 240px' }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)'
              }}
            />
            <input
              type="search"
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search order no, customer name, phone, or table..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadOrders();
              }}
            />
          </div>

          <select
            className="select"
            style={{ width: 150 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as OrderStatus | 'all')}
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="preparing">Preparing</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select
            className="select"
            style={{ width: 140 }}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as OrderType | 'all')}
          >
            <option value="all">All Types</option>
            <option value="dine_in">Dine-in</option>
            <option value="takeaway">Takeaway</option>
          </select>

          <input
            type="date"
            className="input"
            style={{ width: 150 }}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="Start Date"
          />
          <input
            type="date"
            className="input"
            style={{ width: 150 }}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            title="End Date"
          />
          <button type="button" className="btn btn-primary" onClick={() => void loadOrders()}>
            Search
          </button>
        </div>
      </div>

      {/* Orders Grid */}
      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Order No</th>
                <th>Type / Table</th>
                <th>Customer</th>
                <th>Status</th>
                <th>Payment</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 20 }}>
                    No orders match the current filters.
                  </td>
                </tr>
              ) : (
                orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {ord.orderNumber}
                    </td>
                    <td>{ord.orderType === 'dine_in' ? ord.tableLabel : 'Takeaway'}</td>
                    <td>
                      {ord.customerName || ord.customerPhone
                        ? `${ord.customerName}${ord.customerPhone ? ` (${ord.customerPhone})` : ''}`
                        : '—'}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          ord.status === 'completed'
                            ? 'badge-success'
                            : ord.status === 'preparing'
                              ? 'badge-warning'
                              : ord.status === 'cancelled'
                                ? 'badge-danger'
                                : 'badge-info'
                        }`}
                      >
                        {ord.status}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          ord.paymentStatus === 'paid'
                            ? 'badge-success'
                            : ord.paymentStatus === 'partial'
                              ? 'badge-warning'
                              : 'badge-neutral'
                        }`}
                      >
                        {ord.paymentStatus}
                      </span>
                    </td>
                    <td className="num" style={{ textAlign: 'right', fontWeight: 700 }}>
                      {formatNpr(ord.totalAmount)}
                    </td>
                    <td style={{ fontSize: '0.8rem' }}>
                      {new Date(ord.createdAt).toLocaleString()}
                    </td>
                    <td>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        {ord.status === 'pending' && user?.permissions.edit_pending_order ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onEditOrderInPos(ord.id)}
                          >
                            <Edit size={13} />
                            Edit
                          </button>
                        ) : null}
                        {ord.status === 'pending' && user?.permissions.send_to_kitchen ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() =>
                              void window.posApi.orders
                                .sendToKitchen(ord.id)
                                .then(loadOrders)
                                .catch(reportError)
                            }
                          >
                            <Send size={13} />
                            Kitchen
                          </button>
                        ) : null}
                        {ord.status === 'preparing' && user?.permissions.manage_order_status ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              void window.posApi.orders
                                .updateStatus(ord.id, 'completed')
                                .then(loadOrders)
                                .catch(reportError)
                            }
                          >
                            <Check size={13} />
                            Complete
                          </button>
                        ) : null}
                        {ord.status !== 'cancelled' &&
                        (user?.permissions.process_payment || user?.permissions.print_receipt) ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-success"
                            onClick={() => setBillingOrder(ord)}
                          >
                            <CreditCard size={13} />
                            {ord.paymentStatus === 'paid' ? 'Bill / Reprint' : 'Bill & Pay'}
                          </button>
                        ) : null}
                        {ord.status !== 'cancelled' && ord.paymentStatus === 'unpaid' ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => {
                              setCancelTarget(ord);
                              setCancelReason('');
                              setCancelPin('');
                            }}
                          >
                            <Ban size={13} />
                            Cancel
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancel Order Authorization Modal */}
      <ModalDialog
        open={Boolean(cancelTarget)}
        title={`Cancel Order ${cancelTarget?.orderNumber ?? ''}`}
        onClose={() => setCancelTarget(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCancelTarget(null)}>
              Keep Order
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void handleConfirmCancel()}
            >
              Confirm Cancel Order
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <div className="field">
            <label>Cancellation Reason (Optional)</label>
            <input
              className="input"
              placeholder="e.g. Customer changed mind"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
          {!user?.permissions.cancel_order ? (
            <div className="field">
              <label>Manager / Admin Authorization PIN</label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                className="input"
                placeholder="Enter authorized staff PIN"
                value={cancelPin}
                onChange={(e) => setCancelPin(e.target.value.replace(/\D/g, ''))}
              />
            </div>
          ) : null}
        </div>
      </ModalDialog>

      <BillingModal
        open={Boolean(billingOrder)}
        order={billingOrder}
        onClose={() => setBillingOrder(null)}
        onOrderUpdated={(updated) => {
          setBillingOrder(updated);
          void loadOrders();
        }}
      />
    </div>
  );
}

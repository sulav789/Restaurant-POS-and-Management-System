import { useEffect, useState } from 'react';
import { ArrowRightLeft, Merge, Plus, Settings2, Trash2, Edit2 } from 'lucide-react';
import type { OrderDTO, TableDTO, TableStatus } from '../../../shared/types';
import { formatNpr } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';
import { ModalDialog } from '../components/ModalDialog';
import { BillingModal } from '../components/BillingModal';

interface TablesPageProps {
  onStartDineInOrder: (tableId: number) => void;
  onEditOrderInPos: (orderId: number) => void;
}

export function TablesPage({ onStartDineInOrder, onEditOrderInPos }: TablesPageProps) {
  const { user, reportError } = useApp();
  const [tables, setTables] = useState<TableDTO[]>([]);
  const [activeOrders, setActiveOrders] = useState<OrderDTO[]>([]);

  // Selected table inspection modal
  const [selectedTable, setSelectedTable] = useState<TableDTO | null>(null);
  const [transferTargetId, setTransferTargetId] = useState<number | ''>('');
  const [transferOrderId, setTransferOrderId] = useState<number | null>(null);
  const [mergeSelectedIds, setMergeSelectedIds] = useState<number[]>([]);
  const [billingOrder, setBillingOrder] = useState<OrderDTO | null>(null);

  // Admin table CRUD & count modal
  const [showAddEditModal, setShowAddEditModal] = useState(false);
  const [editingTable, setEditingTable] = useState<TableDTO | null>(null);
  const [formNumber, setFormNumber] = useState('');
  const [formName, setFormName] = useState('');
  const [formStatus, setFormStatus] = useState<TableStatus>('available');
  const [bulkCount, setBulkCount] = useState('');

  async function loadData() {
    try {
      const [tbls, orders] = await Promise.all([
        window.posApi.tables.list(),
        window.posApi.orders.list({ limit: 200 })
      ]);
      setTables(tbls);
      setBulkCount(String(tbls.length));
      setActiveOrders(
        orders.filter(
          (o) =>
            o.status !== 'cancelled' && !(o.status === 'completed' && o.paymentStatus === 'paid')
        )
      );
    } catch (err) {
      reportError(err);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const tableOrders = selectedTable
    ? activeOrders.filter((o) => o.tableId === selectedTable.id)
    : [];

  async function handleSaveTable() {
    try {
      const num = Number.parseInt(formNumber, 10);
      if (editingTable) {
        await window.posApi.tables.update({
          id: editingTable.id,
          tableNumber: Number.isNaN(num) ? undefined : num,
          tableName: formName,
          status: formStatus
        });
      } else {
        await window.posApi.tables.create({
          tableNumber: Number.isNaN(num) ? undefined : num,
          tableName: formName
        });
      }
      setShowAddEditModal(false);
      await loadData();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleConfigureCount() {
    try {
      const count = Number.parseInt(bulkCount, 10);
      await window.posApi.tables.configureCount(count);
      await loadData();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleDeleteTable(id: number) {
    try {
      await window.posApi.tables.delete(id);
      setSelectedTable(null);
      await loadData();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleTransfer() {
    if (!transferOrderId || !transferTargetId) return;
    try {
      await window.posApi.orders.transferTable(transferOrderId, Number(transferTargetId));
      setTransferOrderId(null);
      setTransferTargetId('');
      setSelectedTable(null);
      await loadData();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleMerge(targetOrderId: number) {
    if (mergeSelectedIds.length === 0) return;
    try {
      await window.posApi.orders.merge(targetOrderId, mergeSelectedIds);
      setMergeSelectedIds([]);
      setSelectedTable(null);
      await loadData();
    } catch (err) {
      reportError(err);
    }
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div className="row-wrap">
          <span className="badge badge-success">
            Available: {tables.filter((t) => t.status === 'available').length}
          </span>
          <span className="badge badge-danger">
            Occupied: {tables.filter((t) => t.status === 'occupied').length}
          </span>
          <span className="badge badge-info">
            Reserved: {tables.filter((t) => t.status === 'reserved').length}
          </span>
        </div>

        {user?.permissions.manage_tables ? (
          <div className="row-wrap">
            <div className="row-wrap" style={{ gap: 6 }}>
              <Settings2 size={16} className="muted" />
              <span className="muted">Total Tables:</span>
              <input
                type="number"
                min={0}
                max={200}
                className="input num"
                style={{ width: 80 }}
                value={bulkCount}
                onChange={(e) => setBulkCount(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handleConfigureCount()}
              >
                Apply Count
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditingTable(null);
                setFormNumber(
                  String(
                    tables.length > 0
                      ? Math.max(...tables.map((t) => t.tableNumber)) + 1
                      : 1
                  )
                );
                setFormName(
                  `Table ${
                    tables.length > 0 ? Math.max(...tables.map((t) => t.tableNumber)) + 1 : 1
                  }`
                );
                setFormStatus('available');
                setShowAddEditModal(true);
              }}
            >
              <Plus size={15} />
              Add Table
            </button>
          </div>
        ) : null}
      </div>

      {tables.length === 0 ? (
        <div className="card">
          <div className="muted">
            No restaurant tables configured yet. Add tables above to start dine-in service.
          </div>
        </div>
      ) : (
        <div className="tables-grid">
          {tables.map((table) => (
            <button
              key={table.id}
              type="button"
              className={`table-tile status-${table.status}`}
              onClick={() => {
                if (table.status === 'available' && !user?.permissions.manage_tables) {
                  onStartDineInOrder(table.id);
                } else {
                  setSelectedTable(table);
                  setMergeSelectedIds([]);
                  setTransferOrderId(null);
                }
              }}
            >
              <div className="row-between" style={{ width: '100%' }}>
                <strong style={{ fontSize: '1.05rem' }}>{table.tableName}</strong>
                <span className="num muted">#{table.tableNumber}</span>
              </div>
              <span
                className={`badge ${
                  table.status === 'available'
                    ? 'badge-success'
                    : table.status === 'occupied'
                      ? 'badge-danger'
                      : 'badge-info'
                }`}
              >
                {table.status.toUpperCase()}
              </span>
              {table.activeOrderCount && table.activeOrderCount > 0 ? (
                <div style={{ marginTop: 'auto', fontSize: '0.82rem' }}>
                  <div>
                    {table.activeOrderCount} active ({table.activeOrderNumber})
                  </div>
                  <strong className="num">{formatNpr(table.activeOrderTotal ?? 0)}</strong>
                </div>
              ) : (
                <div className="muted" style={{ marginTop: 'auto', fontSize: '0.8rem' }}>
                  Click to start order or manage
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Table Action & Orders Modal */}
      <ModalDialog
        open={Boolean(selectedTable)}
        wide
        title={selectedTable ? `${selectedTable.tableName} (#${selectedTable.tableNumber})` : 'Table'}
        onClose={() => setSelectedTable(null)}
        footer={
          <>
            {user?.permissions.manage_tables && selectedTable ? (
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEditingTable(selectedTable);
                    setFormNumber(String(selectedTable.tableNumber));
                    setFormName(selectedTable.tableName);
                    setFormStatus(selectedTable.status);
                    setSelectedTable(null);
                    setShowAddEditModal(true);
                  }}
                >
                  <Edit2 size={15} />
                  Edit Table
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void handleDeleteTable(selectedTable.id)}
                >
                  <Trash2 size={15} />
                  Delete Table
                </button>
              </>
            ) : null}
            {selectedTable && user?.permissions.create_order ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const id = selectedTable.id;
                  setSelectedTable(null);
                  onStartDineInOrder(id);
                }}
              >
                New Dine-in Order
              </button>
            ) : null}
          </>
        }
      >
        {selectedTable ? (
          <div className="stack-md">
            {tableOrders.length === 0 ? (
              <div className="muted">No active orders on this table.</div>
            ) : (
              tableOrders.map((ord) => (
                <div key={ord.id} className="card" style={{ padding: 12 }}>
                  <div className="row-between">
                    <div>
                      <strong className="num">{ord.orderNumber}</strong>
                      <span className="muted"> • {ord.items.length} items</span>
                    </div>
                    <div className="row-wrap">
                      <span className="badge badge-neutral">{ord.status}</span>
                      <strong className="num">{formatNpr(ord.totalAmount)}</strong>
                    </div>
                  </div>
                  <div className="row-wrap" style={{ marginTop: 10 }}>
                    {ord.status === 'pending' && user?.permissions.edit_pending_order ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setSelectedTable(null);
                          onEditOrderInPos(ord.id);
                        }}
                      >
                        Edit Order
                      </button>
                    ) : null}
                    {ord.status === 'pending' && user?.permissions.send_to_kitchen ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          void window.posApi.orders
                            .sendToKitchen(ord.id)
                            .then(loadData)
                            .catch(reportError)
                        }
                      >
                        Send to Kitchen
                      </button>
                    ) : null}
                    {ord.status === 'preparing' && user?.permissions.manage_order_status ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          void window.posApi.orders
                            .updateStatus(ord.id, 'completed')
                            .then(loadData)
                            .catch(reportError)
                        }
                      >
                        Mark Completed
                      </button>
                    ) : null}
                    {user?.permissions.process_payment ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-success"
                        onClick={() => setBillingOrder(ord)}
                      >
                        Billing &amp; Pay
                      </button>
                    ) : null}
                    {user?.permissions.transfer_merge_tables &&
                    (ord.status === 'pending' || ord.status === 'preparing') ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setTransferOrderId(ord.id)}
                      >
                        <ArrowRightLeft size={14} />
                        Transfer Table
                      </button>
                    ) : null}
                  </div>

                  {transferOrderId === ord.id ? (
                    <div className="row-wrap" style={{ marginTop: 10 }}>
                      <select
                        className="select"
                        style={{ width: 210 }}
                        value={transferTargetId}
                        onChange={(e) =>
                          setTransferTargetId(e.target.value ? Number(e.target.value) : '')
                        }
                      >
                        <option value="">Select target table...</option>
                        {tables
                          .filter((t) => t.id !== selectedTable.id)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.tableName} ({t.status})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => void handleTransfer()}
                      >
                        Confirm Transfer
                      </button>
                    </div>
                  ) : null}

                  {/* Merge other active unpaid orders into this order */}
                  {user?.permissions.transfer_merge_tables &&
                  ord.paymentStatus === 'unpaid' &&
                  activeOrders.filter((o) => o.id !== ord.id && o.paymentStatus === 'unpaid').length >
                    0 ? (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                      <div className="muted" style={{ marginBottom: 6 }}>
                        <Merge size={13} style={{ verticalAlign: 'middle' }} /> Merge other unpaid
                        orders into {ord.orderNumber}:
                      </div>
                      <div className="row-wrap">
                        {activeOrders
                          .filter((o) => o.id !== ord.id && o.paymentStatus === 'unpaid')
                          .map((candidate) => (
                            <label
                              key={candidate.id}
                              style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.82rem' }}
                            >
                              <input
                                type="checkbox"
                                checked={mergeSelectedIds.includes(candidate.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setMergeSelectedIds((p) => [...p, candidate.id]);
                                  } else {
                                    setMergeSelectedIds((p) => p.filter((x) => x !== candidate.id));
                                  }
                                }}
                              />
                              {candidate.orderNumber} ({candidate.tableLabel})
                            </label>
                          ))}
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={mergeSelectedIds.length === 0}
                          onClick={() => void handleMerge(ord.id)}
                        >
                          Merge Selected
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        ) : null}
      </ModalDialog>

      {/* Add / Edit Table Modal */}
      <ModalDialog
        open={showAddEditModal}
        title={editingTable ? `Edit ${editingTable.tableName}` : 'Add New Table'}
        onClose={() => setShowAddEditModal(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setShowAddEditModal(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void handleSaveTable()}>
              Save Table
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <div className="field">
            <label>Table Number</label>
            <input
              type="number"
              min={1}
              className="input"
              value={formNumber}
              onChange={(e) => setFormNumber(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Table Name / Label</label>
            <input
              className="input"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
          </div>
          {editingTable ? (
            <div className="field">
              <label>Status Display</label>
              <select
                className="select"
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as TableStatus)}
              >
                <option value="available">Available</option>
                <option value="reserved">Reserved</option>
                <option value="occupied">Occupied</option>
              </select>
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
          void loadData();
        }}
      />
    </div>
  );
}

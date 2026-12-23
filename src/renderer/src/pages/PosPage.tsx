import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, Search, Send, ShoppingBag, Trash2, UtensilsCrossed } from 'lucide-react';
import type {
  MenuCategoryDTO,
  MenuItemDTO,
  OrderDTO,
  OrderType,
  TableDTO
} from '../../../shared/types';
import { calculateOrderTotals, formatNpr, roundMoney } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';
import { ModalDialog } from '../components/ModalDialog';
import { BillingModal } from '../components/BillingModal';

interface CartLine {
  key: string;
  menuItem: MenuItemDTO;
  sizeId: number | null;
  sizeName: string | null;
  addonIds: number[];
  addonNames: string[];
  quantity: number;
}

interface PosPageProps {
  initialTableId: number | null;
  editingOrderId: number | null;
  onClearPreset: () => void;
}

export function PosPage({ initialTableId, editingOrderId, onClearPreset }: PosPageProps) {
  const { user, settings, reportError } = useApp();
  const [categories, setCategories] = useState<MenuCategoryDTO[]>([]);
  const [items, setItems] = useState<MenuItemDTO[]>([]);
  const [tables, setTables] = useState<TableDTO[]>([]);

  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [selectedTableId, setSelectedTableId] = useState<number | null>(initialTableId);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);

  const [activeOrder, setActiveOrder] = useState<OrderDTO | null>(null);
  const [billingOpen, setBillingOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');

  // Variant/Add-on selection modal
  const [variantItem, setVariantItem] = useState<MenuItemDTO | null>(null);
  const [chosenSizeId, setChosenSizeId] = useState<number | null>(null);
  const [chosenAddonIds, setChosenAddonIds] = useState<number[]>([]);

  async function loadCatalogAndTables() {
    try {
      const [cats, menuItems, tableList] = await Promise.all([
        window.posApi.menu.listCategories(),
        window.posApi.menu.listItems(),
        window.posApi.tables.list()
      ]);
      setCategories(cats);
      setItems(menuItems);
      setTables(tableList);
    } catch (err) {
      reportError(err);
    }
  }

  useEffect(() => {
    void loadCatalogAndTables();
  }, []);

  useEffect(() => {
    if (initialTableId) {
      setOrderType('dine_in');
      setSelectedTableId(initialTableId);
      setActiveOrder(null);
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
    }
  }, [initialTableId]);

  useEffect(() => {
    if (!editingOrderId) return;
    void (async () => {
      try {
        const ord = await window.posApi.orders.get(editingOrderId);
        const allMenu = await window.posApi.menu.listItems();
        setActiveOrder(ord);
        setOrderType(ord.orderType);
        setSelectedTableId(ord.tableId);
        setCustomerName(ord.customerName);
        setCustomerPhone(ord.customerPhone);

        const loadedLines: CartLine[] = [];
        for (const oi of ord.items) {
          const foundMenu = allMenu.find((m) => m.id === oi.menuItemId);
          if (!foundMenu) continue;
          const addonIds = oi.addons
            .map((a) => a.addonId)
            .filter((id): id is number => id !== null);
          loadedLines.push({
            key: `${foundMenu.id}-${oi.sizeId ?? 'none'}-${addonIds.sort().join(',')}`,
            menuItem: foundMenu,
            sizeId: oi.sizeId,
            sizeName: oi.sizeName,
            addonIds,
            addonNames: oi.addons.map((a) => a.addonName),
            quantity: oi.quantity
          });
        }
        setCart(loadedLines);
      } catch (err) {
        reportError(err);
      }
    })();
  }, [editingOrderId]);

  function getLineUnitPrice(line: CartLine): number {
    let base =
      orderType === 'dine_in' ? line.menuItem.dineInPrice : line.menuItem.takeawayPrice;
    if (line.menuItem.hasSizes && line.sizeId) {
      const sz = line.menuItem.sizes.find((s) => s.id === line.sizeId);
      if (sz) {
        base = orderType === 'dine_in' ? sz.dineInPrice : sz.takeawayPrice;
      }
    }
    const addonTotal = line.addonIds.reduce((sum, aid) => {
      const ad = line.menuItem.addons.find((a) => a.id === aid);
      if (!ad) return sum;
      return roundMoney(sum + (orderType === 'dine_in' ? ad.dineInPrice : ad.takeawayPrice));
    }, 0);
    return roundMoney(base + addonTotal);
  }

  function getCatalogDisplayPrice(item: MenuItemDTO): string {
    if (item.hasSizes && item.sizes.length > 0) {
      const prices = item.sizes.map((s) =>
        orderType === 'dine_in' ? s.dineInPrice : s.takeawayPrice
      );
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      return minP === maxP ? formatNpr(minP) : `${formatNpr(minP)} – ${formatNpr(maxP)}`;
    }
    return formatNpr(orderType === 'dine_in' ? item.dineInPrice : item.takeawayPrice);
  }

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (selectedCategoryId !== 'all' && it.categoryId !== selectedCategoryId) return false;
      if (q && !it.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, selectedCategoryId, searchQuery]);

  const subtotal = useMemo(() => {
    return roundMoney(
      cart.reduce((sum, line) => sum + getLineUnitPrice(line) * line.quantity, 0)
    );
  }, [cart, orderType]);

  const totals = useMemo(() => {
    return calculateOrderTotals({
      subtotal,
      serviceChargeEnabled: settings?.serviceChargeEnabled ?? true,
      serviceChargePercent: settings?.serviceChargePercent ?? 10,
      discountType: activeOrder?.discountType ?? 'none',
      discountValue: activeOrder?.discountValue ?? 0
    });
  }, [subtotal, settings, activeOrder?.discountType, activeOrder?.discountValue]);

  const isLockedInKitchen = Boolean(
    activeOrder && (activeOrder.status !== 'pending' || activeOrder.sentToKitchenAt)
  );

  function addItemToCart(item: MenuItemDTO, sizeId: number | null, addonIds: number[]) {
    if (isLockedInKitchen) return;
    const sortedAddons = [...addonIds].sort((a, b) => a - b);
    const key = `${item.id}-${sizeId ?? 'none'}-${sortedAddons.join(',')}`;
    const sizeObj = sizeId ? item.sizes.find((s) => s.id === sizeId) ?? null : null;
    const addonNames = sortedAddons
      .map((id) => item.addons.find((a) => a.id === id)?.addonName)
      .filter((n): n is string => Boolean(n));

    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          key,
          menuItem: item,
          sizeId,
          sizeName: sizeObj?.sizeName ?? null,
          addonIds: sortedAddons,
          addonNames,
          quantity: 1
        }
      ];
    });
  }

  function handleMenuItemClick(item: MenuItemDTO) {
    if (isLockedInKitchen) return;
    if (item.hasSizes || item.addons.length > 0) {
      setVariantItem(item);
      setChosenSizeId(item.hasSizes ? (item.sizes[0]?.id ?? null) : null);
      setChosenAddonIds([]);
      return;
    }
    addItemToCart(item, null, []);
  }

  async function saveOrder(): Promise<OrderDTO | null> {
    if (cart.length === 0) {
      reportError(new Error('Please add at least one food item to the order.'));
      return null;
    }
    if (orderType === 'dine_in' && !selectedTableId) {
      reportError(new Error('Please select a table for the dine-in order.'));
      return null;
    }

    setBusy(true);
    try {
      const payloadItems = cart.map((c) => ({
        menuItemId: c.menuItem.id,
        sizeId: c.sizeId,
        addonIds: c.addonIds,
        quantity: c.quantity
      }));

      let saved: OrderDTO;
      if (activeOrder) {
        saved = await window.posApi.orders.updatePending({
          orderId: activeOrder.id,
          orderType,
          tableId: orderType === 'dine_in' ? selectedTableId : null,
          customerName,
          customerPhone,
          items: payloadItems
        });
      } else {
        saved = await window.posApi.orders.create({
          orderType,
          tableId: orderType === 'dine_in' ? selectedTableId : null,
          customerName,
          customerPhone,
          items: payloadItems
        });
      }
      setActiveOrder(saved);
      await loadCatalogAndTables();
      return saved;
    } catch (err) {
      reportError(err);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleSendToKitchen() {
    let target = activeOrder;
    if (!target || !isLockedInKitchen) {
      target = await saveOrder();
      if (!target) return;
    }
    if (target.status !== 'pending') return;

    setBusy(true);
    try {
      const sent = await window.posApi.orders.sendToKitchen(target.id);
      setActiveOrder(sent);
      await loadCatalogAndTables();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenBilling() {
    let target = activeOrder;
    if (!target) {
      target = await saveOrder();
      if (!target) return;
    } else if (!isLockedInKitchen) {
      target = await saveOrder();
      if (!target) return;
    }
    setBillingOpen(true);
  }

  function resetNewOrder() {
    setActiveOrder(null);
    setCart([]);
    setCustomerName('');
    setCustomerPhone('');
    setSelectedTableId(null);
    onClearPreset();
  }

  const totalItemCount = useMemo(
    () => cart.reduce((sum, l) => sum + l.quantity, 0),
    [cart]
  );

  return (
    <div className={`pos-layout ${mobileTab === 'cart' ? 'mobile-show-cart' : 'mobile-show-catalog'}`}>
      <div className="pos-mobile-tabs">
        <button
          type="button"
          className={`btn ${mobileTab === 'catalog' ? 'btn-primary' : ''}`}
          onClick={() => setMobileTab('catalog')}
        >
          Menu Items
        </button>
        <button
          type="button"
          className={`btn ${mobileTab === 'cart' ? 'btn-primary' : ''}`}
          onClick={() => setMobileTab('cart')}
        >
          Cart ({totalItemCount}) · {formatNpr(totals.totalAmount)}
        </button>
      </div>
      {/* Left: Categories, Search & Name+Price Food Grid (NO images, NO quick-order shortcuts) */}
      <div className="pos-catalog">
        <div className="card" style={{ padding: 12 }}>
          <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
            <div className="row-wrap">
              <button
                type="button"
                className={`btn ${orderType === 'dine_in' ? 'btn-primary' : ''}`}
                disabled={isLockedInKitchen}
                onClick={() => setOrderType('dine_in')}
              >
                <UtensilsCrossed size={16} />
                Dine-in
              </button>
              <button
                type="button"
                className={`btn ${orderType === 'takeaway' ? 'btn-primary' : ''}`}
                disabled={isLockedInKitchen}
                onClick={() => setOrderType('takeaway')}
              >
                <ShoppingBag size={16} />
                Takeaway
              </button>

              {orderType === 'dine_in' ? (
                <select
                  className="select"
                  style={{ width: 175 }}
                  disabled={isLockedInKitchen}
                  value={selectedTableId ?? ''}
                  onChange={(e) =>
                    setSelectedTableId(e.target.value ? Number(e.target.value) : null)
                  }
                >
                  <option value="">Select Table...</option>
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.tableName} ({t.status})
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <div style={{ position: 'relative', minWidth: 230, flex: '1 1 220px', maxWidth: 320 }}>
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
                placeholder="Search food items..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Category Pills */}
        <div className="category-pills">
          <button
            type="button"
            className={`category-pill ${selectedCategoryId === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedCategoryId('all')}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`category-pill ${selectedCategoryId === cat.id ? 'active' : ''}`}
              onClick={() => setSelectedCategoryId(cat.id)}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Food Items Grid (Names & Prices Only, NO Images) */}
        <div className="pos-items-grid">
          {filteredItems.length === 0 ? (
            <div className="card" style={{ gridColumn: '1 / -1' }}>
              <div className="muted">
                No menu items match this filter. Admin can add items in Menu Management.
              </div>
            </div>
          ) : (
            filteredItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="pos-item-card"
                disabled={isLockedInKitchen}
                onClick={() => handleMenuItemClick(item)}
              >
                <div>
                  <div className="pos-item-name">{item.name}</div>
                  {item.hasSizes ? (
                    <div className="muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                      {item.sizes.map((s) => s.sizeName).join(' / ')}
                    </div>
                  ) : null}
                </div>
                <div className="pos-item-price">{getCatalogDisplayPrice(item)}</div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right: Cart & Order Summary */}
      <div className="pos-cart">
        <div
          style={{
            padding: '12px 14px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <div>
            <strong style={{ fontSize: '0.96rem' }}>
              {activeOrder ? `Order ${activeOrder.orderNumber}` : 'New Order'}
            </strong>
            {activeOrder ? (
              <div className="muted" style={{ fontSize: '0.76rem' }}>
                Status: {activeOrder.status.toUpperCase()} • {activeOrder.paymentStatus.toUpperCase()}
              </div>
            ) : null}
          </div>
          <button type="button" className="btn btn-sm" onClick={resetNewOrder}>
            New Order
          </button>
        </div>

        {/* Optional Customer Information */}
        <div
          style={{
            padding: '10px 12px',
            borderBottom: '1px solid var(--border)',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8
          }}
        >
          <input
            className="input"
            placeholder="Customer name (optional)"
            disabled={isLockedInKitchen}
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
          <input
            className="input"
            placeholder="Phone (optional)"
            disabled={isLockedInKitchen}
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
          />
        </div>

        {isLockedInKitchen ? (
          <div
            style={{
              padding: '8px 12px',
              background: 'var(--warning-soft)',
              color: 'var(--warning)',
              fontSize: '0.8rem',
              fontWeight: 600
            }}
          >
            Sent to kitchen — item editing is locked.
          </div>
        ) : null}

        <div className="pos-cart-items">
          {cart.length === 0 ? (
            <div className="muted" style={{ textAlign: 'center', marginTop: 32 }}>
              Tap items on the left to add them to this order.
            </div>
          ) : (
            cart.map((line) => {
              const unitP = getLineUnitPrice(line);
              const lineTotal = roundMoney(unitP * line.quantity);
              return (
                <div key={line.key} className="pos-cart-row">
                  <div className="row-between">
                    <strong style={{ fontSize: '0.88rem' }}>
                      {line.menuItem.name}
                      {line.sizeName ? ` (${line.sizeName})` : ''}
                    </strong>
                    <strong className="num" style={{ fontSize: '0.88rem' }}>
                      {formatNpr(lineTotal)}
                    </strong>
                  </div>
                  {line.addonNames.length > 0 ? (
                    <div className="muted" style={{ fontSize: '0.76rem' }}>
                      + {line.addonNames.join(', ')}
                    </div>
                  ) : null}
                  <div className="row-between" style={{ marginTop: 7 }}>
                    <span className="muted num">{formatNpr(unitP)} each</span>
                    {!isLockedInKitchen ? (
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((l) =>
                                  l.key === line.key ? { ...l, quantity: l.quantity - 1 } : l
                                )
                                .filter((l) => l.quantity > 0)
                            )
                          }
                        >
                          <Minus size={13} />
                        </button>
                        <span className="num" style={{ minWidth: 20, textAlign: 'center', fontWeight: 700 }}>
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            setCart((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, quantity: l.quantity + 1 } : l
                              )
                            )
                          }
                        >
                          <Plus size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label="Remove item"
                          onClick={() =>
                            setCart((prev) => prev.filter((l) => l.key !== line.key))
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ) : (
                      <span className="num" style={{ fontWeight: 700 }}>
                        Qty: {line.quantity}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="pos-cart-summary">
          <div className="row-between">
            <span className="muted">Subtotal</span>
            <span className="num">{formatNpr(totals.subtotal)}</span>
          </div>
          {totals.serviceChargeAmount > 0 ? (
            <div className="row-between">
              <span className="muted">Service Charge ({totals.serviceChargePercent}%)</span>
              <span className="num">{formatNpr(totals.serviceChargeAmount)}</span>
            </div>
          ) : null}
          {totals.discountAmount > 0 ? (
            <div className="row-between">
              <span className="muted">Discount</span>
              <span className="num">-{formatNpr(totals.discountAmount)}</span>
            </div>
          ) : null}
          <div className="row-between" style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: 2 }}>
            <span>Payable</span>
            <span className="num">{formatNpr(totals.totalAmount)}</span>
          </div>

          <div className="stack-sm" style={{ marginTop: 8 }}>
            {!isLockedInKitchen ? (
              <div className="grid-2" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || cart.length === 0}
                  onClick={() => void saveOrder()}
                >
                  {activeOrder ? 'Save Changes' : 'Save Order'}
                </button>
                {user?.permissions.send_to_kitchen ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || cart.length === 0}
                    onClick={() => void handleSendToKitchen()}
                  >
                    <Send size={15} />
                    Send to Kitchen
                  </button>
                ) : null}
              </div>
            ) : null}

            {user?.permissions.process_payment ? (
              <button
                type="button"
                className="btn btn-success btn-lg"
                disabled={busy || cart.length === 0}
                onClick={() => void handleOpenBilling()}
              >
                Bill &amp; Payment
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Size & Add-on Selection Modal */}
      <ModalDialog
        open={Boolean(variantItem)}
        title={variantItem ? `Configure ${variantItem.name}` : 'Configure Item'}
        onClose={() => setVariantItem(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setVariantItem(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (!variantItem) return;
                addItemToCart(variantItem, chosenSizeId, chosenAddonIds);
                setVariantItem(null);
              }}
            >
              Add to Order
            </button>
          </>
        }
      >
        {variantItem ? (
          <div className="stack-md">
            {variantItem.hasSizes ? (
              <div className="stack-sm">
                <strong>Select Size ({orderType === 'dine_in' ? 'Dine-in' : 'Takeaway'} Price)</strong>
                <div className="grid-3">
                  {variantItem.sizes.map((sz) => (
                    <button
                      key={sz.id}
                      type="button"
                      className={`btn ${chosenSizeId === sz.id ? 'btn-primary' : ''}`}
                      style={{ flexDirection: 'column', height: 'auto', padding: 10 }}
                      onClick={() => setChosenSizeId(sz.id)}
                    >
                      <span>{sz.sizeName}</span>
                      <span className="num" style={{ fontSize: '0.82rem' }}>
                        {formatNpr(orderType === 'dine_in' ? sz.dineInPrice : sz.takeawayPrice)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {variantItem.addons.length > 0 ? (
              <div className="stack-sm">
                <strong>Add-ons / Extra Toppings</strong>
                {variantItem.addons.map((ad) => {
                  const checked = chosenAddonIds.includes(ad.id);
                  const price = orderType === 'dine_in' ? ad.dineInPrice : ad.takeawayPrice;
                  return (
                    <label
                      key={ad.id}
                      className="row-between card"
                      style={{ padding: '10px 12px', cursor: 'pointer' }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setChosenAddonIds((prev) => [...prev, ad.id]);
                            } else {
                              setChosenAddonIds((prev) => prev.filter((id) => id !== ad.id));
                            }
                          }}
                        />
                        {ad.addonName}
                      </span>
                      <span className="num">+{formatNpr(price)}</span>
                    </label>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </ModalDialog>

      <BillingModal
        open={billingOpen}
        order={activeOrder}
        onClose={() => setBillingOpen(false)}
        onOrderUpdated={(updated) => {
          setActiveOrder(updated);
          void loadCatalogAndTables();
        }}
      />
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import type { MenuCategoryDTO, MenuItemDTO } from '../../../shared/types';
import { formatNpr } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';
import { ModalDialog } from '../components/ModalDialog';

export function MenuPage() {
  const { reportError } = useApp();
  const [categories, setCategories] = useState<MenuCategoryDTO[]>([]);
  const [items, setItems] = useState<MenuItemDTO[]>([]);
  const [filterCatId, setFilterCatId] = useState<number | 'all'>('all');

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<MenuCategoryDTO | null>(null);
  const [catName, setCatName] = useState('');

  // Item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemDTO | null>(null);
  const [itemCategoryId, setItemCategoryId] = useState<number>(0);
  const [itemName, setItemName] = useState('');
  const [dineInPrice, setDineInPrice] = useState('0');
  const [takeawayPrice, setTakeawayPrice] = useState('0');
  const [hasSizes, setHasSizes] = useState(false);
  const [sizes, setSizes] = useState<
    Array<{ sizeName: string; dineInPrice: string; takeawayPrice: string }>
  >([]);
  const [addons, setAddons] = useState<
    Array<{ addonName: string; dineInPrice: string; takeawayPrice: string }>
  >([]);

  async function loadAll() {
    try {
      const [cats, menuItems] = await Promise.all([
        window.posApi.menu.listCategories(),
        window.posApi.menu.listItems()
      ]);
      setCategories(cats);
      setItems(menuItems);
    } catch (err) {
      reportError(err);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function saveCategory() {
    try {
      if (editingCat) {
        await window.posApi.menu.updateCategory(editingCat.id, catName);
      } else {
        await window.posApi.menu.createCategory(catName);
      }
      setCatModalOpen(false);
      await loadAll();
    } catch (err) {
      reportError(err);
    }
  }

  async function deleteCategory(id: number) {
    try {
      await window.posApi.menu.deleteCategory(id);
      if (filterCatId === id) setFilterCatId('all');
      await loadAll();
    } catch (err) {
      reportError(err);
    }
  }

  function openNewItemModal() {
    if (categories.length === 0) {
      reportError(new Error('Please create a food category before adding food items.'));
      return;
    }
    setEditingItem(null);
    setItemCategoryId(
      filterCatId !== 'all' ? filterCatId : categories[0].id
    );
    setItemName('');
    setDineInPrice('0');
    setTakeawayPrice('0');
    setHasSizes(false);
    setSizes([
      { sizeName: 'Small', dineInPrice: '0', takeawayPrice: '0' },
      { sizeName: 'Medium', dineInPrice: '0', takeawayPrice: '0' },
      { sizeName: 'Large', dineInPrice: '0', takeawayPrice: '0' }
    ]);
    setAddons([]);
    setItemModalOpen(true);
  }

  function openEditItemModal(item: MenuItemDTO) {
    setEditingItem(item);
    setItemCategoryId(item.categoryId);
    setItemName(item.name);
    setDineInPrice(String(item.dineInPrice));
    setTakeawayPrice(String(item.takeawayPrice));
    setHasSizes(item.hasSizes);
    setSizes(
      item.sizes.length > 0
        ? item.sizes.map((s) => ({
            sizeName: s.sizeName,
            dineInPrice: String(s.dineInPrice),
            takeawayPrice: String(s.takeawayPrice)
          }))
        : [{ sizeName: 'Regular', dineInPrice: String(item.dineInPrice), takeawayPrice: String(item.takeawayPrice) }]
    );
    setAddons(
      item.addons.map((a) => ({
        addonName: a.addonName,
        dineInPrice: String(a.dineInPrice),
        takeawayPrice: String(a.takeawayPrice)
      }))
    );
    setItemModalOpen(true);
  }

  async function saveItem() {
    try {
      await window.posApi.menu.saveItem({
        id: editingItem?.id,
        categoryId: itemCategoryId,
        name: itemName,
        dineInPrice: Number.parseFloat(dineInPrice) || 0,
        takeawayPrice: Number.parseFloat(takeawayPrice) || 0,
        hasSizes,
        sizes: hasSizes
          ? sizes.map((s) => ({
              sizeName: s.sizeName,
              dineInPrice: Number.parseFloat(s.dineInPrice) || 0,
              takeawayPrice: Number.parseFloat(s.takeawayPrice) || 0
            }))
          : [],
        addons: addons.map((a) => ({
          addonName: a.addonName,
          dineInPrice: Number.parseFloat(a.dineInPrice) || 0,
          takeawayPrice: Number.parseFloat(a.takeawayPrice) || 0
        }))
      });
      setItemModalOpen(false);
      await loadAll();
    } catch (err) {
      reportError(err);
    }
  }

  async function deleteItem(id: number) {
    try {
      await window.posApi.menu.deleteItem(id);
      await loadAll();
    } catch (err) {
      reportError(err);
    }
  }

  const visibleItems =
    filterCatId === 'all' ? items : items.filter((i) => i.categoryId === filterCatId);

  return (
    <div className="stack-md">
      {/* Categories Management */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            Food Categories
          </h3>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setEditingCat(null);
              setCatName('');
              setCatModalOpen(true);
            }}
          >
            <Plus size={14} />
            Add Category
          </button>
        </div>

        <div className="row-wrap">
          <button
            type="button"
            className={`category-pill ${filterCatId === 'all' ? 'active' : ''}`}
            onClick={() => setFilterCatId('all')}
          >
            All ({items.length})
          </button>
          {categories.map((cat) => (
            <div key={cat.id} className="row-wrap" style={{ gap: 4 }}>
              <button
                type="button"
                className={`category-pill ${filterCatId === cat.id ? 'active' : ''}`}
                onClick={() => setFilterCatId(cat.id)}
              >
                {cat.name}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Edit category"
                onClick={() => {
                  setEditingCat(cat);
                  setCatName(cat.name);
                  setCatModalOpen(true);
                }}
              >
                <Edit2 size={12} />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Delete category"
                onClick={() => void deleteCategory(cat.id)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Menu Items Table */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            Menu Items (Single Restaurant Menu)
          </h3>
          <button type="button" className="btn btn-primary btn-sm" onClick={openNewItemModal}>
            <Plus size={14} />
            Add Food Item
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Food Item</th>
                <th>Dine-in Price</th>
                <th>Takeaway Price</th>
                <th>Sizes</th>
                <th>Add-ons</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 20 }}>
                    No food items found. Click &ldquo;Add Food Item&rdquo; to create your menu.
                  </td>
                </tr>
              ) : (
                visibleItems.map((item) => (
                  <tr key={item.id}>
                    <td>{item.categoryName}</td>
                    <td style={{ fontWeight: 700 }}>{item.name}</td>
                    <td className="num">
                      {item.hasSizes
                        ? item.sizes.map((s) => `${s.sizeName}: ${s.dineInPrice}`).join(', ')
                        : formatNpr(item.dineInPrice)}
                    </td>
                    <td className="num">
                      {item.hasSizes
                        ? item.sizes.map((s) => `${s.sizeName}: ${s.takeawayPrice}`).join(', ')
                        : formatNpr(item.takeawayPrice)}
                    </td>
                    <td>{item.hasSizes ? item.sizes.map((s) => s.sizeName).join(', ') : 'Standard'}</td>
                    <td>
                      {item.addons.length > 0
                        ? item.addons.map((a) => `${a.addonName} (+${a.dineInPrice})`).join(', ')
                        : '—'}
                    </td>
                    <td>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openEditItemModal(item)}
                        >
                          <Edit2 size={13} />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => void deleteItem(item.id)}
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Category Modal */}
      <ModalDialog
        open={catModalOpen}
        title={editingCat ? 'Edit Category' : 'New Category'}
        onClose={() => setCatModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCatModalOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void saveCategory()}>
              Save Category
            </button>
          </>
        }
      >
        <div className="field">
          <label>Category Name</label>
          <input
            className="input"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            autoFocus
          />
        </div>
      </ModalDialog>

      {/* Food Item Modal */}
      <ModalDialog
        open={itemModalOpen}
        wide
        title={editingItem ? `Edit ${editingItem.name}` : 'Add Food Item'}
        onClose={() => setItemModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setItemModalOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void saveItem()}>
              Save Food Item
            </button>
          </>
        }
      >
        <div className="stack-md">
          <div className="grid-2">
            <div className="field">
              <label>Category</label>
              <select
                className="select"
                value={itemCategoryId}
                onChange={(e) => setItemCategoryId(Number(e.target.value))}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Food Item Name</label>
              <input
                className="input"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                required
              />
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={hasSizes}
              onChange={(e) => setHasSizes(e.target.checked)}
            />
            Configure multiple item sizes (e.g. Small, Medium, Large)
          </label>

          {!hasSizes ? (
            <div className="grid-2">
              <div className="field">
                <label>Dine-in Price (NPR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input num"
                  value={dineInPrice}
                  onChange={(e) => setDineInPrice(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Takeaway Price (NPR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input num"
                  value={takeawayPrice}
                  onChange={(e) => setTakeawayPrice(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="card" style={{ padding: 12 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <strong>Item Sizes</strong>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    setSizes((p) => [...p, { sizeName: '', dineInPrice: '0', takeawayPrice: '0' }])
                  }
                >
                  + Add Size
                </button>
              </div>
              <div className="stack-sm">
                {sizes.map((sz, idx) => (
                  <div key={idx} className="row-wrap">
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder="Size name (e.g. Small)"
                      value={sz.sizeName}
                      onChange={(e) =>
                        setSizes((p) =>
                          p.map((x, i) => (i === idx ? { ...x, sizeName: e.target.value } : x))
                        )
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      className="input num"
                      style={{ width: 130 }}
                      placeholder="Dine-in NPR"
                      value={sz.dineInPrice}
                      onChange={(e) =>
                        setSizes((p) =>
                          p.map((x, i) => (i === idx ? { ...x, dineInPrice: e.target.value } : x))
                        )
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      className="input num"
                      style={{ width: 130 }}
                      placeholder="Takeaway NPR"
                      value={sz.takeawayPrice}
                      onChange={(e) =>
                        setSizes((p) =>
                          p.map((x, i) => (i === idx ? { ...x, takeawayPrice: e.target.value } : x))
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSizes((p) => p.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Add-ons / Extra Toppings */}
          <div className="card" style={{ padding: 12 }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <strong>Add-ons &amp; Extra Toppings</strong>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setAddons((p) => [
                    ...p,
                    { addonName: '', dineInPrice: '0', takeawayPrice: '0' }
                  ])
                }
              >
                + Add Add-on
              </button>
            </div>
            {addons.length === 0 ? (
              <div className="muted">No add-ons configured for this item.</div>
            ) : (
              <div className="stack-sm">
                {addons.map((ad, idx) => (
                  <div key={idx} className="row-wrap">
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder="Add-on name (e.g. Extra Cheese)"
                      value={ad.addonName}
                      onChange={(e) =>
                        setAddons((p) =>
                          p.map((x, i) => (i === idx ? { ...x, addonName: e.target.value } : x))
                        )
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      className="input num"
                      style={{ width: 130 }}
                      placeholder="Dine-in NPR"
                      value={ad.dineInPrice}
                      onChange={(e) =>
                        setAddons((p) =>
                          p.map((x, i) => (i === idx ? { ...x, dineInPrice: e.target.value } : x))
                        )
                      }
                    />
                    <input
                      type="number"
                      min={0}
                      className="input num"
                      style={{ width: 130 }}
                      placeholder="Takeaway NPR"
                      value={ad.takeawayPrice}
                      onChange={(e) =>
                        setAddons((p) =>
                          p.map((x, i) => (i === idx ? { ...x, takeawayPrice: e.target.value } : x))
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setAddons((p) => p.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}

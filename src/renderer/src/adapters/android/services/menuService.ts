import type {
  MenuCategoryDTO,
  MenuItemAddonDTO,
  MenuItemDTO,
  MenuItemSizeDTO
} from '../../../../../shared/types';
import { roundMoney } from '../../../../../shared/calculations';
import { AndroidDatabase, nowIso } from '../database';
import { PosAppError } from '../errors';

interface CategoryRow {
  id: number;
  name: string;
  sort_order: number;
}

interface ItemRow {
  id: number;
  category_id: number;
  category_name: string;
  name: string;
  dine_in_price: number;
  takeaway_price: number;
  has_sizes: number;
  sort_order: number;
}

interface SizeRow {
  id: number;
  menu_item_id: number;
  size_name: string;
  dine_in_price: number;
  takeaway_price: number;
  sort_order: number;
}

interface AddonRow {
  id: number;
  menu_item_id: number;
  addon_name: string;
  dine_in_price: number;
  takeaway_price: number;
  sort_order: number;
}

export interface UpsertMenuItemInput {
  id?: number;
  categoryId: number;
  name: string;
  dineInPrice: number;
  takeawayPrice: number;
  hasSizes: boolean;
  sortOrder?: number;
  sizes?: Array<{ sizeName: string; dineInPrice: number; takeawayPrice: number }>;
  addons?: Array<{ addonName: string; dineInPrice: number; takeawayPrice: number }>;
}

export class AndroidMenuService {
  constructor(private readonly db: AndroidDatabase) {}

  async listCategories(): Promise<MenuCategoryDTO[]> {
    const rows = await this.db.queryAll<CategoryRow>(
      'SELECT id, name, sort_order FROM menu_categories ORDER BY sort_order ASC, name ASC'
    );
    return rows.map((r) => ({ id: r.id, name: r.name, sortOrder: r.sort_order }));
  }

  async createCategory(name: string, sortOrder?: number): Promise<MenuCategoryDTO> {
    const cleaned = name.trim();
    if (!cleaned) {
      throw new PosAppError('application', 'Category name is required.');
    }

    return this.db.runInTransaction(async () => {
      const existing = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM menu_categories WHERE name = ? COLLATE NOCASE',
        [cleaned]
      );
      if (existing) {
        throw new PosAppError('application', `Category "${cleaned}" already exists.`);
      }
      const nextRow = await this.db.queryOne<{ nextSort: number }>(
        'SELECT COALESCE(MAX(sort_order), 0) + 1 as nextSort FROM menu_categories'
      );
      const nextSort = sortOrder ?? Number(nextRow?.nextSort ?? 1);
      const now = nowIso();
      const info = await this.db.run(
        'INSERT INTO menu_categories (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)',
        [cleaned, nextSort, now, now]
      );
      return { id: info.lastId, name: cleaned, sortOrder: nextSort };
    });
  }

  async updateCategory(id: number, name: string, sortOrder?: number): Promise<MenuCategoryDTO> {
    const cleaned = name.trim();
    if (!cleaned) {
      throw new PosAppError('application', 'Category name is required.');
    }

    return this.db.runInTransaction(async () => {
      const existing = await this.db.queryOne<CategoryRow>(
        'SELECT id, name, sort_order FROM menu_categories WHERE id = ?',
        [id]
      );
      if (!existing) {
        throw new PosAppError('application', 'Category not found.');
      }
      const dup = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM menu_categories WHERE name = ? COLLATE NOCASE AND id != ?',
        [cleaned, id]
      );
      if (dup) {
        throw new PosAppError('application', `Category "${cleaned}" already exists.`);
      }
      const nextSort = sortOrder ?? existing.sort_order;
      await this.db.run(
        'UPDATE menu_categories SET name = ?, sort_order = ?, updated_at = ? WHERE id = ?',
        [cleaned, nextSort, nowIso(), id]
      );
      return { id, name: cleaned, sortOrder: nextSort };
    });
  }

  async deleteCategory(id: number): Promise<void> {
    await this.db.runInTransaction(async () => {
      const existing = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM menu_categories WHERE id = ?',
        [id]
      );
      if (!existing) {
        throw new PosAppError('application', 'Category not found.');
      }
      await this.db.run('DELETE FROM menu_categories WHERE id = ?', [id]);
    });
  }

  async listMenuItems(categoryId?: number): Promise<MenuItemDTO[]> {
    const items = categoryId
      ? await this.db.queryAll<ItemRow>(
          `SELECT m.*, c.name AS category_name
           FROM menu_items m
           JOIN menu_categories c ON c.id = m.category_id
           WHERE m.category_id = ?
           ORDER BY m.sort_order ASC, m.name ASC`,
          [categoryId]
        )
      : await this.db.queryAll<ItemRow>(
          `SELECT m.*, c.name AS category_name
           FROM menu_items m
           JOIN menu_categories c ON c.id = m.category_id
           ORDER BY c.sort_order ASC, m.sort_order ASC, m.name ASC`
        );

    const sizes = await this.db.queryAll<SizeRow>(
      'SELECT * FROM menu_item_sizes ORDER BY sort_order ASC, id ASC'
    );
    const addons = await this.db.queryAll<AddonRow>(
      'SELECT * FROM menu_item_addons ORDER BY sort_order ASC, id ASC'
    );

    const sizeMap = new Map<number, MenuItemSizeDTO[]>();
    for (const s of sizes) {
      const arr = sizeMap.get(s.menu_item_id) ?? [];
      arr.push({
        id: s.id,
        menuItemId: s.menu_item_id,
        sizeName: s.size_name,
        dineInPrice: roundMoney(Number(s.dine_in_price)),
        takeawayPrice: roundMoney(Number(s.takeaway_price)),
        sortOrder: s.sort_order
      });
      sizeMap.set(s.menu_item_id, arr);
    }

    const addonMap = new Map<number, MenuItemAddonDTO[]>();
    for (const a of addons) {
      const arr = addonMap.get(a.menu_item_id) ?? [];
      arr.push({
        id: a.id,
        menuItemId: a.menu_item_id,
        addonName: a.addon_name,
        dineInPrice: roundMoney(Number(a.dine_in_price)),
        takeawayPrice: roundMoney(Number(a.takeaway_price)),
        sortOrder: a.sort_order
      });
      addonMap.set(a.menu_item_id, arr);
    }

    return items.map((it) => ({
      id: it.id,
      categoryId: it.category_id,
      categoryName: it.category_name,
      name: it.name,
      dineInPrice: roundMoney(Number(it.dine_in_price)),
      takeawayPrice: roundMoney(Number(it.takeaway_price)),
      hasSizes: it.has_sizes === 1,
      sortOrder: it.sort_order,
      sizes: sizeMap.get(it.id) ?? [],
      addons: addonMap.get(it.id) ?? []
    }));
  }

  async saveMenuItem(input: UpsertMenuItemInput): Promise<MenuItemDTO> {
    const name = input.name.trim();
    if (!name) {
      throw new PosAppError('application', 'Menu item name is required.');
    }

    const dineIn = roundMoney(Number(input.dineInPrice));
    const takeaway = roundMoney(Number(input.takeawayPrice));
    if (Number.isNaN(dineIn) || dineIn < 0 || Number.isNaN(takeaway) || takeaway < 0) {
      throw new PosAppError('application', 'Prices must be NPR 0 or greater.');
    }

    const sizes = (input.sizes ?? []).filter((s) => s.sizeName.trim().length > 0);
    if (input.hasSizes && sizes.length === 0) {
      throw new PosAppError(
        'application',
        'Items with sizes enabled must define at least one size option.'
      );
    }
    for (const s of sizes) {
      if (Number(s.dineInPrice) < 0 || Number(s.takeawayPrice) < 0) {
        throw new PosAppError('application', 'Size prices cannot be negative.');
      }
    }

    const addons = (input.addons ?? []).filter((a) => a.addonName.trim().length > 0);
    for (const a of addons) {
      if (Number(a.dineInPrice) < 0 || Number(a.takeawayPrice) < 0) {
        throw new PosAppError('application', 'Add-on prices cannot be negative.');
      }
    }

    const itemId = await this.db.runInTransaction(async () => {
      const cat = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM menu_categories WHERE id = ?',
        [input.categoryId]
      );
      if (!cat) {
        throw new PosAppError('application', 'Selected category does not exist.');
      }

      const now = nowIso();
      let targetId: number;

      if (input.id) {
        const existing = await this.db.queryOne<{ id: number; sort_order: number }>(
          'SELECT id, sort_order FROM menu_items WHERE id = ?',
          [input.id]
        );
        if (!existing) {
          throw new PosAppError('application', 'Menu item not found.');
        }
        const dup = await this.db.queryOne<{ id: number }>(
          'SELECT id FROM menu_items WHERE category_id = ? AND name = ? COLLATE NOCASE AND id != ?',
          [input.categoryId, name, input.id]
        );
        if (dup) {
          throw new PosAppError(
            'application',
            `Item "${name}" already exists in the selected category.`
          );
        }
        await this.db.run(
          `UPDATE menu_items
           SET category_id = ?, name = ?, dine_in_price = ?, takeaway_price = ?,
               has_sizes = ?, sort_order = ?, updated_at = ?
           WHERE id = ?`,
          [
            input.categoryId,
            name,
            dineIn,
            takeaway,
            input.hasSizes ? 1 : 0,
            input.sortOrder ?? existing.sort_order,
            now,
            input.id
          ]
        );
        targetId = input.id;
        await this.db.run('DELETE FROM menu_item_sizes WHERE menu_item_id = ?', [targetId]);
        await this.db.run('DELETE FROM menu_item_addons WHERE menu_item_id = ?', [targetId]);
      } else {
        const dup = await this.db.queryOne<{ id: number }>(
          'SELECT id FROM menu_items WHERE category_id = ? AND name = ? COLLATE NOCASE',
          [input.categoryId, name]
        );
        if (dup) {
          throw new PosAppError(
            'application',
            `Item "${name}" already exists in the selected category.`
          );
        }
        const nextRow = await this.db.queryOne<{ nextSort: number }>(
          'SELECT COALESCE(MAX(sort_order), 0) + 1 as nextSort FROM menu_items WHERE category_id = ?',
          [input.categoryId]
        );
        const nextSort = input.sortOrder ?? Number(nextRow?.nextSort ?? 1);
        const info = await this.db.run(
          `INSERT INTO menu_items (
            category_id, name, dine_in_price, takeaway_price, has_sizes, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            input.categoryId,
            name,
            dineIn,
            takeaway,
            input.hasSizes ? 1 : 0,
            nextSort,
            now,
            now
          ]
        );
        targetId = info.lastId;
      }

      if (input.hasSizes) {
        for (let idx = 0; idx < sizes.length; idx++) {
          const s = sizes[idx];
          await this.db.run(
            `INSERT INTO menu_item_sizes (menu_item_id, size_name, dine_in_price, takeaway_price, sort_order)
             VALUES (?, ?, ?, ?, ?)`,
            [
              targetId,
              s.sizeName.trim(),
              roundMoney(Number(s.dineInPrice)),
              roundMoney(Number(s.takeawayPrice)),
              idx + 1
            ]
          );
        }
      }

      for (let idx = 0; idx < addons.length; idx++) {
        const a = addons[idx];
        await this.db.run(
          `INSERT INTO menu_item_addons (menu_item_id, addon_name, dine_in_price, takeaway_price, sort_order)
           VALUES (?, ?, ?, ?, ?)`,
          [
            targetId,
            a.addonName.trim(),
            roundMoney(Number(a.dineInPrice)),
            roundMoney(Number(a.takeawayPrice)),
            idx + 1
          ]
        );
      }

      return targetId;
    });

    const all = await this.listMenuItems();
    const saved = all.find((it) => it.id === itemId);
    if (!saved) throw new PosAppError('database', 'Failed to load saved menu item.');
    return saved;
  }

  async deleteMenuItem(id: number): Promise<void> {
    await this.db.runInTransaction(async () => {
      const existing = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM menu_items WHERE id = ?',
        [id]
      );
      if (!existing) {
        throw new PosAppError('application', 'Menu item not found.');
      }
      await this.db.run('DELETE FROM menu_items WHERE id = ?', [id]);
    });
  }
}

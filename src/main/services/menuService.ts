import type {
  MenuCategoryDTO,
  MenuItemAddonDTO,
  MenuItemDTO,
  MenuItemSizeDTO
} from '../../shared/types';
import { roundMoney } from '../../shared/calculations';
import { PosDatabase, nowIso } from '../db/connection';
import { PosAppError } from '../utils/errors';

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
  sizes?: Array<{
    sizeName: string;
    dineInPrice: number;
    takeawayPrice: number;
  }>;
  addons?: Array<{
    addonName: string;
    dineInPrice: number;
    takeawayPrice: number;
  }>;
}

export class MenuService {
  constructor(private readonly db: PosDatabase) {}

  listCategories(): MenuCategoryDTO[] {
    const rows = this.db.raw
      .prepare('SELECT id, name, sort_order FROM menu_categories ORDER BY sort_order ASC, name ASC')
      .all() as unknown as CategoryRow[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      sortOrder: r.sort_order
    }));
  }

  createCategory(name: string, sortOrder?: number): MenuCategoryDTO {
    const cleaned = name.trim();
    if (!cleaned) {
      throw new PosAppError('application', 'Category name is required.');
    }

    return this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT id FROM menu_categories WHERE name = ? COLLATE NOCASE')
        .get(cleaned);
      if (existing) {
        throw new PosAppError('application', `Category "${cleaned}" already exists.`);
      }
      const nextSort =
        sortOrder ??
        ((
          this.db.raw
            .prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 as nextSort FROM menu_categories')
            .get() as { nextSort: number }
        ).nextSort);
      const now = nowIso();
      const info = this.db.raw
        .prepare(
          'INSERT INTO menu_categories (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)'
        )
        .run(cleaned, nextSort, now, now);

      return {
        id: Number(info.lastInsertRowid),
        name: cleaned,
        sortOrder: nextSort
      };
    });
  }

  updateCategory(id: number, name: string, sortOrder?: number): MenuCategoryDTO {
    const cleaned = name.trim();
    if (!cleaned) {
      throw new PosAppError('application', 'Category name is required.');
    }

    return this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT * FROM menu_categories WHERE id = ?')
        .get(id) as CategoryRow | undefined;
      if (!existing) {
        throw new PosAppError('application', 'Menu category not found.');
      }
      const duplicate = this.db.raw
        .prepare('SELECT id FROM menu_categories WHERE name = ? COLLATE NOCASE AND id != ?')
        .get(cleaned, id);
      if (duplicate) {
        throw new PosAppError('application', `Category "${cleaned}" already exists.`);
      }

      const nextSort = sortOrder ?? existing.sort_order;
      this.db.raw
        .prepare(
          'UPDATE menu_categories SET name = ?, sort_order = ?, updated_at = ? WHERE id = ?'
        )
        .run(cleaned, nextSort, nowIso(), id);

      return { id, name: cleaned, sortOrder: nextSort };
    });
  }

  deleteCategory(id: number): void {
    this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT id FROM menu_categories WHERE id = ?')
        .get(id);
      if (!existing) {
        throw new PosAppError('application', 'Menu category not found.');
      }
      this.db.raw.prepare('DELETE FROM menu_categories WHERE id = ?').run(id);
    });
  }

  listMenuItems(categoryId?: number): MenuItemDTO[] {
    const itemSql = `
      SELECT m.id, m.category_id, c.name AS category_name, m.name,
             m.dine_in_price, m.takeaway_price, m.has_sizes, m.sort_order
      FROM menu_items m
      JOIN menu_categories c ON c.id = m.category_id
      ${categoryId ? 'WHERE m.category_id = ?' : ''}
      ORDER BY c.sort_order ASC, m.sort_order ASC, m.name ASC
    `;
    const items = (
      categoryId
        ? this.db.raw.prepare(itemSql).all(categoryId)
        : this.db.raw.prepare(itemSql).all()
    ) as unknown as ItemRow[];

    if (items.length === 0) return [];

    const sizeRows = this.db.raw
      .prepare('SELECT * FROM menu_item_sizes ORDER BY sort_order ASC, id ASC')
      .all() as unknown as SizeRow[];
    const addonRows = this.db.raw
      .prepare('SELECT * FROM menu_item_addons ORDER BY sort_order ASC, id ASC')
      .all() as unknown as AddonRow[];

    const sizeMap = new Map<number, MenuItemSizeDTO[]>();
    for (const s of sizeRows) {
      const list = sizeMap.get(s.menu_item_id) ?? [];
      list.push({
        id: s.id,
        menuItemId: s.menu_item_id,
        sizeName: s.size_name,
        dineInPrice: Number(s.dine_in_price),
        takeawayPrice: Number(s.takeaway_price),
        sortOrder: s.sort_order
      });
      sizeMap.set(s.menu_item_id, list);
    }

    const addonMap = new Map<number, MenuItemAddonDTO[]>();
    for (const a of addonRows) {
      const list = addonMap.get(a.menu_item_id) ?? [];
      list.push({
        id: a.id,
        menuItemId: a.menu_item_id,
        addonName: a.addon_name,
        dineInPrice: Number(a.dine_in_price),
        takeawayPrice: Number(a.takeaway_price),
        sortOrder: a.sort_order
      });
      addonMap.set(a.menu_item_id, list);
    }

    return items.map((item) => ({
      id: item.id,
      categoryId: item.category_id,
      categoryName: item.category_name,
      name: item.name,
      dineInPrice: Number(item.dine_in_price),
      takeawayPrice: Number(item.takeaway_price),
      hasSizes: item.has_sizes === 1,
      sortOrder: item.sort_order,
      sizes: sizeMap.get(item.id) ?? [],
      addons: addonMap.get(item.id) ?? []
    }));
  }

  private validatePrice(value: number, label: string): number {
    const num = Number(value);
    if (Number.isNaN(num) || num < 0) {
      throw new PosAppError('application', `${label} must be 0 or greater.`);
    }
    return roundMoney(num);
  }

  saveMenuItem(input: UpsertMenuItemInput): MenuItemDTO {
    const name = input.name.trim();
    if (!name) {
      throw new PosAppError('application', 'Food item name is required.');
    }
    const dineInPrice = this.validatePrice(input.dineInPrice, 'Dine-in price');
    const takeawayPrice = this.validatePrice(input.takeawayPrice, 'Takeaway price');

    const sizes = (input.sizes ?? [])
      .map((s) => ({
        sizeName: s.sizeName.trim(),
        dineInPrice: this.validatePrice(s.dineInPrice, `Size "${s.sizeName}" dine-in price`),
        takeawayPrice: this.validatePrice(s.takeawayPrice, `Size "${s.sizeName}" takeaway price`)
      }))
      .filter((s) => s.sizeName.length > 0);

    if (input.hasSizes && sizes.length === 0) {
      throw new PosAppError(
        'application',
        'Please add at least one size variant when item sizes are enabled.'
      );
    }

    const sizeNamesSeen = new Set<string>();
    for (const s of sizes) {
      const key = s.sizeName.toLowerCase();
      if (sizeNamesSeen.has(key)) {
        throw new PosAppError('application', `Duplicate size name "${s.sizeName}".`);
      }
      sizeNamesSeen.add(key);
    }

    const addons = (input.addons ?? [])
      .map((a) => ({
        addonName: a.addonName.trim(),
        dineInPrice: this.validatePrice(a.dineInPrice, `Add-on "${a.addonName}" dine-in price`),
        takeawayPrice: this.validatePrice(
          a.takeawayPrice,
          `Add-on "${a.addonName}" takeaway price`
        )
      }))
      .filter((a) => a.addonName.length > 0);

    const addonNamesSeen = new Set<string>();
    for (const a of addons) {
      const key = a.addonName.toLowerCase();
      if (addonNamesSeen.has(key)) {
        throw new PosAppError('application', `Duplicate add-on name "${a.addonName}".`);
      }
      addonNamesSeen.add(key);
    }

    const itemId = this.db.runInTransaction(() => {
      const cat = this.db.raw
        .prepare('SELECT id FROM menu_categories WHERE id = ?')
        .get(input.categoryId);
      if (!cat) {
        throw new PosAppError('application', 'Selected category does not exist.');
      }

      const now = nowIso();
      let targetId: number;

      if (input.id) {
        const existing = this.db.raw
          .prepare('SELECT id, sort_order FROM menu_items WHERE id = ?')
          .get(input.id) as { id: number; sort_order: number } | undefined;
        if (!existing) {
          throw new PosAppError('application', 'Menu item not found.');
        }

        const duplicate = this.db.raw
          .prepare(
            'SELECT id FROM menu_items WHERE category_id = ? AND name = ? COLLATE NOCASE AND id != ?'
          )
          .get(input.categoryId, name, input.id);
        if (duplicate) {
          throw new PosAppError(
            'application',
            `Food item "${name}" already exists in this category.`
          );
        }

        this.db.raw
          .prepare(
            `UPDATE menu_items
             SET category_id = ?, name = ?, dine_in_price = ?, takeaway_price = ?,
                 has_sizes = ?, sort_order = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            input.categoryId,
            name,
            dineInPrice,
            takeawayPrice,
            input.hasSizes ? 1 : 0,
            input.sortOrder ?? existing.sort_order,
            now,
            input.id
          );
        targetId = input.id;

        this.db.raw.prepare('DELETE FROM menu_item_sizes WHERE menu_item_id = ?').run(targetId);
        this.db.raw.prepare('DELETE FROM menu_item_addons WHERE menu_item_id = ?').run(targetId);
      } else {
        const duplicate = this.db.raw
          .prepare(
            'SELECT id FROM menu_items WHERE category_id = ? AND name = ? COLLATE NOCASE'
          )
          .get(input.categoryId, name);
        if (duplicate) {
          throw new PosAppError(
            'application',
            `Food item "${name}" already exists in this category.`
          );
        }

        const nextSort =
          input.sortOrder ??
          ((
            this.db.raw
              .prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 as nextSort FROM menu_items')
              .get() as { nextSort: number }
          ).nextSort);

        const info = this.db.raw
          .prepare(
            `INSERT INTO menu_items (
              category_id, name, dine_in_price, takeaway_price, has_sizes, sort_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            input.categoryId,
            name,
            dineInPrice,
            takeawayPrice,
            input.hasSizes ? 1 : 0,
            nextSort,
            now,
            now
          );
        targetId = Number(info.lastInsertRowid);
      }

      if (input.hasSizes) {
        const insSize = this.db.raw.prepare(
          `INSERT INTO menu_item_sizes (menu_item_id, size_name, dine_in_price, takeaway_price, sort_order)
           VALUES (?, ?, ?, ?, ?)`
        );
        sizes.forEach((s, idx) => {
          insSize.run(targetId, s.sizeName, s.dineInPrice, s.takeawayPrice, idx + 1);
        });
      }

      const insAddon = this.db.raw.prepare(
        `INSERT INTO menu_item_addons (menu_item_id, addon_name, dine_in_price, takeaway_price, sort_order)
         VALUES (?, ?, ?, ?, ?)`
      );
      addons.forEach((a, idx) => {
        insAddon.run(targetId, a.addonName, a.dineInPrice, a.takeawayPrice, idx + 1);
      });

      return targetId;
    });

    const item = this.listMenuItems().find((m) => m.id === itemId);
    if (!item) {
      throw new PosAppError('database', 'Menu item could not be reloaded after saving.');
    }
    return item;
  }

  deleteMenuItem(id: number): void {
    this.db.runInTransaction(() => {
      const existing = this.db.raw.prepare('SELECT id FROM menu_items WHERE id = ?').get(id);
      if (!existing) {
        throw new PosAppError('application', 'Menu item not found.');
      }
      this.db.raw.prepare('DELETE FROM menu_items WHERE id = ?').run(id);
    });
  }
}

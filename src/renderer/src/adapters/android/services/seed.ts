import { SAMPLE_CATEGORIES, SAMPLE_ITEMS } from '../../../../../shared/seedData';
import { AndroidDatabase, nowIso } from '../database';

export async function seedInitialDemoDataAndroid(
  db: AndroidDatabase,
  tableCount = 12
): Promise<void> {
  const now = nowIso();
  const catRow = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM menu_categories');
  if ((catRow?.cnt ?? 0) === 0) {
    const categoryIds = new Map<string, number>();
    for (let i = 0; i < SAMPLE_CATEGORIES.length; i++) {
      const cat = SAMPLE_CATEGORIES[i];
      const info = await db.run(
        'INSERT INTO menu_categories (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)',
        [cat, i + 1, now, now]
      );
      categoryIds.set(cat, info.lastId);
    }

    for (let idx = 0; idx < SAMPLE_ITEMS.length; idx++) {
      const item = SAMPLE_ITEMS[idx];
      const catId = categoryIds.get(item.category);
      if (!catId) continue;
      const hasSizes = item.sizes && item.sizes.length > 0 ? 1 : 0;
      const info = await db.run(
        `INSERT INTO menu_items (category_id, name, dine_in_price, takeaway_price, has_sizes, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [catId, item.name, item.dineInPrice, item.takeawayPrice, hasSizes, idx + 1, now, now]
      );
      const itemId = info.lastId;
      if (item.sizes) {
        for (let s = 0; s < item.sizes.length; s++) {
          const sz = item.sizes[s];
          await db.run(
            `INSERT INTO menu_item_sizes (menu_item_id, size_name, dine_in_price, takeaway_price, sort_order)
             VALUES (?, ?, ?, ?, ?)`,
            [itemId, sz.sizeName, sz.dineInPrice, sz.takeawayPrice, s + 1]
          );
        }
      }
      if (item.addons) {
        for (let a = 0; a < item.addons.length; a++) {
          const ad = item.addons[a];
          await db.run(
            `INSERT INTO menu_item_addons (menu_item_id, addon_name, dine_in_price, takeaway_price, sort_order)
             VALUES (?, ?, ?, ?, ?)`,
            [itemId, ad.addonName, ad.dineInPrice, ad.takeawayPrice, a + 1]
          );
        }
      }
    }
  }

  const tblRow = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM restaurant_tables');
  if ((tblRow?.cnt ?? 0) === 0) {
    for (let i = 1; i <= tableCount; i++) {
      await db.run(
        `INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
         VALUES (?, ?, 'available', ?, ?, ?)`,
        [i, `Table ${i}`, i, now, now]
      );
    }
  }
}

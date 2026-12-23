"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedInitialDemoData = seedInitialDemoData;
const connection_1 = require("./connection");
const seedData_1 = require("../../shared/seedData");
/**
 * Seeds editable demonstration data on initial setup ONLY if tables/menu are empty.
 * Never hardcoded into business logic; all rows can be freely edited or deleted.
 */
function seedInitialDemoData(db, tableCount = 12) {
    const raw = db.raw;
    const now = (0, connection_1.nowIso)();
    const existingCategories = raw.prepare('SELECT COUNT(*) as cnt FROM menu_categories').get().cnt;
    if (existingCategories === 0) {
        const insertCat = raw.prepare('INSERT INTO menu_categories (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)');
        const categoryIds = new Map();
        seedData_1.SAMPLE_CATEGORIES.forEach((cat, idx) => {
            const info = insertCat.run(cat, idx + 1, now, now);
            categoryIds.set(cat, Number(info.lastInsertRowid));
        });
        const insertItem = raw.prepare(`INSERT INTO menu_items (category_id, name, dine_in_price, takeaway_price, has_sizes, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
        const insertSize = raw.prepare(`INSERT INTO menu_item_sizes (menu_item_id, size_name, dine_in_price, takeaway_price, sort_order)
       VALUES (?, ?, ?, ?, ?)`);
        const insertAddon = raw.prepare(`INSERT INTO menu_item_addons (menu_item_id, addon_name, dine_in_price, takeaway_price, sort_order)
       VALUES (?, ?, ?, ?, ?)`);
        seedData_1.SAMPLE_ITEMS.forEach((item, idx) => {
            const catId = categoryIds.get(item.category);
            if (!catId)
                return;
            const hasSizes = item.sizes && item.sizes.length > 0 ? 1 : 0;
            const info = insertItem.run(catId, item.name, item.dineInPrice, item.takeawayPrice, hasSizes, idx + 1, now, now);
            const itemId = Number(info.lastInsertRowid);
            item.sizes?.forEach((sz, sIdx) => {
                insertSize.run(itemId, sz.sizeName, sz.dineInPrice, sz.takeawayPrice, sIdx + 1);
            });
            item.addons?.forEach((ad, aIdx) => {
                insertAddon.run(itemId, ad.addonName, ad.dineInPrice, ad.takeawayPrice, aIdx + 1);
            });
        });
    }
    const existingTables = raw.prepare('SELECT COUNT(*) as cnt FROM restaurant_tables').get().cnt;
    if (existingTables === 0) {
        const insertTable = raw.prepare(`INSERT INTO restaurant_tables (table_number, table_name, status, sort_order, created_at, updated_at)
       VALUES (?, ?, 'available', ?, ?, ?)`);
        for (let i = 1; i <= tableCount; i++) {
            insertTable.run(i, `Table ${i}`, i, now, now);
        }
    }
}
//# sourceMappingURL=seed.js.map
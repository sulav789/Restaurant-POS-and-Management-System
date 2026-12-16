"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedInitialDemoData = seedInitialDemoData;
const connection_1 = require("./connection");
const SAMPLE_CATEGORIES = [
    'Pizza',
    'Burger',
    'Momo',
    'Chowmein',
    'Snacks',
    'Beverages',
    'Coffee',
    'Desserts'
];
const SAMPLE_ITEMS = [
    {
        category: 'Pizza',
        name: 'Margherita Pizza',
        dineInPrice: 550,
        takeawayPrice: 530,
        sizes: [
            { sizeName: 'Small', dineInPrice: 450, takeawayPrice: 430 },
            { sizeName: 'Medium', dineInPrice: 650, takeawayPrice: 630 },
            { sizeName: 'Large', dineInPrice: 880, takeawayPrice: 860 }
        ],
        addons: [
            { addonName: 'Extra Cheese', dineInPrice: 120, takeawayPrice: 120 },
            { addonName: 'Extra Toppings', dineInPrice: 100, takeawayPrice: 100 }
        ]
    },
    {
        category: 'Pizza',
        name: 'Chicken Pizza',
        dineInPrice: 680,
        takeawayPrice: 660,
        sizes: [
            { sizeName: 'Small', dineInPrice: 540, takeawayPrice: 520 },
            { sizeName: 'Medium', dineInPrice: 760, takeawayPrice: 740 },
            { sizeName: 'Large', dineInPrice: 1020, takeawayPrice: 990 }
        ],
        addons: [
            { addonName: 'Extra Cheese', dineInPrice: 120, takeawayPrice: 120 },
            { addonName: 'Extra Toppings', dineInPrice: 110, takeawayPrice: 110 }
        ]
    },
    {
        category: 'Burger',
        name: 'Chicken Burger',
        dineInPrice: 360,
        takeawayPrice: 350,
        addons: [
            { addonName: 'Extra Cheese', dineInPrice: 70, takeawayPrice: 70 },
            { addonName: 'Fried Egg', dineInPrice: 50, takeawayPrice: 50 }
        ]
    },
    {
        category: 'Burger',
        name: 'Crispy Veg Burger',
        dineInPrice: 290,
        takeawayPrice: 280,
        addons: [{ addonName: 'Extra Cheese', dineInPrice: 70, takeawayPrice: 70 }]
    },
    {
        category: 'Momo',
        name: 'Chicken Momo',
        dineInPrice: 220,
        takeawayPrice: 210,
        addons: [{ addonName: 'Extra Jhol', dineInPrice: 40, takeawayPrice: 40 }]
    },
    {
        category: 'Momo',
        name: 'Buff Momo',
        dineInPrice: 190,
        takeawayPrice: 180,
        addons: [{ addonName: 'Extra Jhol', dineInPrice: 40, takeawayPrice: 40 }]
    },
    {
        category: 'Momo',
        name: 'Veg Momo',
        dineInPrice: 160,
        takeawayPrice: 150
    },
    {
        category: 'Chowmein',
        name: 'Chicken Chowmein',
        dineInPrice: 260,
        takeawayPrice: 250
    },
    {
        category: 'Chowmein',
        name: 'Veg Chowmein',
        dineInPrice: 200,
        takeawayPrice: 190
    },
    {
        category: 'Snacks',
        name: 'French Fries',
        dineInPrice: 210,
        takeawayPrice: 200,
        sizes: [
            { sizeName: 'Small', dineInPrice: 160, takeawayPrice: 150 },
            { sizeName: 'Large', dineInPrice: 250, takeawayPrice: 240 }
        ]
    },
    {
        category: 'Snacks',
        name: 'Chicken Sekuwa',
        dineInPrice: 420,
        takeawayPrice: 410
    },
    {
        category: 'Beverages',
        name: 'Fresh Lime Soda',
        dineInPrice: 140,
        takeawayPrice: 130
    },
    {
        category: 'Beverages',
        name: 'Masala Tea',
        dineInPrice: 80,
        takeawayPrice: 75
    },
    {
        category: 'Coffee',
        name: 'Cappuccino',
        dineInPrice: 220,
        takeawayPrice: 210,
        addons: [{ addonName: 'Extra Espresso Shot', dineInPrice: 80, takeawayPrice: 80 }]
    },
    {
        category: 'Coffee',
        name: 'Cold Coffee',
        dineInPrice: 250,
        takeawayPrice: 240,
        addons: [{ addonName: 'Vanilla Ice Cream Scoop', dineInPrice: 90, takeawayPrice: 90 }]
    },
    {
        category: 'Desserts',
        name: 'Chocolate Cake',
        dineInPrice: 320,
        takeawayPrice: 310
    },
    {
        category: 'Desserts',
        name: 'Brownie with Ice Cream',
        dineInPrice: 350,
        takeawayPrice: 330
    }
];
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
        SAMPLE_CATEGORIES.forEach((cat, idx) => {
            const info = insertCat.run(cat, idx + 1, now, now);
            categoryIds.set(cat, Number(info.lastInsertRowid));
        });
        const insertItem = raw.prepare(`INSERT INTO menu_items (category_id, name, dine_in_price, takeaway_price, has_sizes, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
        const insertSize = raw.prepare(`INSERT INTO menu_item_sizes (menu_item_id, size_name, dine_in_price, takeaway_price, sort_order)
       VALUES (?, ?, ?, ?, ?)`);
        const insertAddon = raw.prepare(`INSERT INTO menu_item_addons (menu_item_id, addon_name, dine_in_price, takeaway_price, sort_order)
       VALUES (?, ?, ?, ?, ?)`);
        SAMPLE_ITEMS.forEach((item, idx) => {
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
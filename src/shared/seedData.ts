export interface SeedItem {
  category: string;
  name: string;
  dineInPrice: number;
  takeawayPrice: number;
  sizes?: Array<{ sizeName: string; dineInPrice: number; takeawayPrice: number }>;
  addons?: Array<{ addonName: string; dineInPrice: number; takeawayPrice: number }>;
}

export const SAMPLE_CATEGORIES = [
  'Pizza',
  'Burger',
  'Momo',
  'Chowmein',
  'Snacks',
  'Beverages',
  'Coffee',
  'Desserts'
];

export const SAMPLE_ITEMS: SeedItem[] = [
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

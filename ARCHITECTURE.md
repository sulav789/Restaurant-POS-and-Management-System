# Restaurant POS & Management System — Architecture & Design Specification

## 1. Requirements & Scope Summary
A single-device, 100% offline-first desktop Restaurant POS & Management System tailored for the Nepalese hospitality market (fine dining, casual dining, cafes, fast food, bakeries).

- **Currency:** NPR (`Rs.` / `NPR`)
- **Language:** English only
- **Connectivity:** Zero internet dependency; no cloud sync, remote database, or external APIs
- **Strictly Excluded Modules (Not Implemented):** Inventory/stock/ingredient tracking, suppliers, purchases, expenses, payroll, waiter commissions/tips, loyalty points, mandatory customer registration, online delivery, table reservations management, Kitchen Display System (KDS), printed KOT, automatic tax calculations, refunds, shift/opening-hour restrictions, activity logs, customer-facing secondary displays, multi-branch/multi-menu/scheduled menus, item availability toggles, food image galleries, special food instructions, quick-order shortcuts, item codes, advanced cash drawer hardware control, and multi-device sync.

---

## 2. Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| Desktop Runtime | **Electron 45** | Cross-platform single-device desktop shell (Windows/macOS/Linux), silent/dialog thermal printing via `webContents.print`, local file dialogs, zero external server. |
| Frontend UI | **React 19 + TypeScript + Vite** | Fast touch-ready POS UI, strict type safety, light & dark themes, responsive layouts. |
| Local Database | **SQLite (`node:sqlite` `DatabaseSync`)** | Built directly into Node.js 24 / Electron 45—zero native C++ compilation needed on Windows, ACID transactions (`BEGIN IMMEDIATE`), WAL mode, foreign keys, `VACUUM INTO` backups. |
| Local Authentication | **Node `crypto` (`scryptSync` + `timingSafeEqual`)** | Industry-standard salted password and PIN hashing stored strictly locally. |
| PDF Generation | **PDFKit** | Deterministic offline generation of fixed-layout PDF invoices and Daily/Weekly/Monthly sales reports. |
| Excel Export | **ExcelJS** | Offline `.xlsx` workbook generation matching local SQLite records. |
| Thermal Printing | **Electron `BrowserWindow` + `webContents.print`** | Supports 58mm and 80mm receipt templates, printer discovery via `getPrintersAsync()`, and explicit printer error reporting. |
| Testing | **Node `node:test` + `assert`** | Fast unit and integration testing against real temporary SQLite databases for auth, RBAC, order numbering, billing math, split payments, reports, and backups. |

---

## 3. Application Architecture

The system follows a strict **Electron IPC 3-Layer Architecture**:

```text
┌─────────────────────────────────────────────────────────────┐
│ Renderer Process (React 19 + TypeScript)                    │
│  - Pages: Setup, Login, Dashboard, POS, Tables, Orders,     │
│           Billing, Menu, Reports, Cash, Users, Settings,    │
│           Backup & Restore                                  │
│  - Strict error-only notification banner (App/DB/Printer/   │
│    Local Storage errors)                                    │
└──────────────────────────┬──────────────────────────────────┘
                           │ contextBridge (window.posApi)
┌──────────────────────────▼──────────────────────────────────┐
│ Preload Script (Typed, Whitelisted IPC Bridge)              │
└──────────────────────────┬──────────────────────────────────┘
                           │ ipcMain.handle(...)
┌──────────────────────────▼──────────────────────────────────┐
│ Main Process (Node.js Services + SQLite)                    │
│  - Database Engine (WAL, FK, Migrations, Seed Data)         │
│  - Auth & RBAC Service (scrypt, PIN, permissions)           │
│  - Menu & Settings Service                                  │
│  - Table & Order Service (atomic order numbering, merge,    │
│    transfer, split bills)                                   │
│  - Billing, Payment, PDF & Thermal Printer Service          │
│  - Reports, Analytics, Excel & PDF Export Service           │
│  - Cash Balance & Backup/Restore Service                    │
└─────────────────────────────────────────────────────────────┘
```

All business logic, calculations, authorization checks, and transactions execute in the **Main Process** against SQLite—never trusted solely to frontend state.

---

## 4. Database Structure (SQLite)

- `restaurant_settings`: Singleton row (`id = 1`) storing restaurant profile, service charge settings, receipt width (`58mm`/`80mm`), printer name, enabled payment methods, theme mode, and `setup_completed`.
- `users`: Local accounts with `username`, `full_name`, `role` (`Admin`, `Manager`, `Cashier`, `Waiter`), `password_hash`, `pin_hash`, `pin_lookup_digest`, `permissions_json`, `is_active`.
- `app_secrets`: Local HMAC key used for fast, unique PIN lookup before `scrypt` verification.
- `restaurant_tables`: `table_number`, `table_name`, `status` (`available`, `occupied`, `reserved`), `sort_order`.
- `menu_categories`: Single-menu food categories.
- `menu_items`: Item name, category link, `dine_in_price`, `takeaway_price`, `has_sizes`.
- `menu_item_sizes`: Size variants (`Small`, `Medium`, `Large`) with separate dine-in and takeaway prices.
- `menu_item_addons`: Extra toppings/add-ons per item with separate dine-in and takeaway prices.
- `order_sequences`: Atomic `YYYYMMDD` counter ensuring unique `YYYYMMDD-NNN` order numbers under rapid local creation.
- `orders`: `order_number`, `order_type` (`dine_in`, `takeaway`), `table_id`, `table_label`, `status` (`pending`, `preparing`, `completed`, `cancelled`), `payment_status`, optional `customer_name` / `customer_phone`, subtotal, service charge, discount, total, creator, timestamps.
- `order_items`: Immutable snapshots of item name, size, unit price, add-ons JSON, quantity, and line total.
- `bills`: Full or split bills (`Full Bill`, `Split 1 of N`) linked to orders.
- `payments`: Split-capable payment records (`cash`, `fonepay`, `esewa`, `khalti`) with manual staff confirmation metadata.
- `cash_sessions`: Daily opening cash balance, expected cash balance, closing cash balance, and variance.
- `backup_history`: Metadata and SHA-256 checksums for automatic, manual, and pre-restore backups.

---

## 5. Module Organization

```text
src/
  main/
    db/
      connection.ts       # SQLite initialization, pragmas, transaction helper
      schema.ts           # DDL statements
      seed.ts             # Editable sample Nepalese restaurant data (first launch only)
    services/
      authService.ts      # First-time setup, password/PIN auth, RBAC, user CRUD
      settingsService.ts  # Restaurant settings & theme persistence
      menuService.ts      # Categories, items, sizes, add-ons CRUD
      tableService.ts     # Tables CRUD, bulk table count config, status updates
      orderService.ts     # Atomic order numbers, create/edit/kitchen/cancel/transfer/merge
      billingService.ts   # Split bills, discounts, split payments, exact-sum validation
      printerService.ts   # 58mm/80mm receipt HTML/PDF & Electron printer integration
      reportService.ts    # Daily/Weekly/Monthly analytics, PDF & Excel exports
      cashService.ts      # Opening/expected/closing cash balance
      backupService.ts    # Auto-backup, manual backup, integrity-verified restore
    ipc/
      registerHandlers.ts # Typed IPC channel registration & session enforcement
    index.ts              # Electron lifecycle & window management
  preload/
    index.ts              # Safe contextBridge API
  shared/
    types.ts              # Shared TypeScript interfaces, roles, permissions, error codes
    calculations.ts       # Pure money/rounding helpers (2-decimal paisa precision)
  renderer/
    src/
      components/         # Reusable UI primitives, modals, charts, error banner
      pages/              # Setup, Login, Dashboard, POS, Tables, Orders, Menu,
                          # Reports, Cash, Users, Settings, Backup
      context/            # Auth & Theme context
      App.tsx
      main.tsx
tests/
  stage1.auth.test.mjs
  stage2.menu_tables.test.mjs
  stage3.orders.test.mjs
  stage4.billing.test.mjs
  stage5.reports_cash.test.mjs
  stage6.backup.test.mjs
```

---

## 6. Phased Development Plan

1. **Stage 1: Foundation & Authentication** — Project scaffold, SQLite engine, first-time Admin setup, password & PIN login, 4 roles & granular permissions, main app shell, Light/Dark mode, Management Dashboard skeleton.
2. **Stage 2: Menu & Restaurant Configuration** — Single-menu categories, items, sizes, add-ons, dine-in/takeaway pricing, restaurant settings, table configuration, editable sample data initialization.
3. **Stage 3: POS & Order Management** — Fast POS screen (names & prices only, search, categories, dine-in/takeaway), visual table management, order creation/editing before kitchen, manual Send to Kitchen, status workflow, transfer, merge, order search/filtering.
4. **Stage 4: Billing, Split Payments & Receipt Printing** — Fixed invoice layout, discount authorization (including Manager/Admin PIN override), split bills, Cash/Fonepay/eSewa/Khalti split payments, PDF invoices, 58mm/80mm thermal printing & reprinting, printer error handling.
5. **Stage 5: Reports, Analytics & Cash Management** — Daily/Weekly/Monthly reports, graphical SVG analytics charts, Excel (`.xlsx`) & PDF exports, opening/expected/closing cash balances.
6. **Stage 6: Local Reliability & Backup/Restore** — Automatic backups on startup, manual backup creation, integrity-verified restore with confirmation & pre-restore snapshot, strict error-only notifications.
7. **Stage 7: End-to-End Verification & Polish** — Full automated test suite, Electron build/typecheck, live app verification, UI polish.

# Restaurant POS & Management System (Single-Device Offline Prototype)

A 100% offline-first desktop Restaurant Point of Sale (POS) and Management System built for the Nepalese hospitality market (fine dining, casual dining, cafes, fast food, bakeries), inspired by Swastik Restaurant POS workflows with an original implementation and UI.

## Key Capabilities

- **Single-Device Offline SQLite Persistence:** Uses Node/Electron built-in SQLite (`node:sqlite`) in WAL mode with foreign keys and `BEGIN IMMEDIATE` ACID transactions—zero internet, cloud, or external server dependencies.
- **First-Time Setup & Secure Local Auth:** One-time Admin setup with salted `scrypt` hashed passwords and numeric PINs (`4–6` digits). Supports Quick PIN login, Username + Password login, four roles (`Admin`, `Manager`, `Cashier`, `Waiter`), and per-user granular permissions.
- **POS & Kitchen Workflow:** Dine-in & Takeaway ordering with separate pricing, manual item search, category filtering, item sizes & add-ons, names-and-prices-only item cards, optional customer name/phone, editing pending orders before sending to kitchen, manual Send to Kitchen, status tracking (`pending`, `preparing`, `completed`, `cancelled`), and unique `YYYYMMDD-NNN` daily order numbers.
- **Visual Table Management:** Color-coded table statuses (`Available`, `Occupied`, `Reserved` display), configurable table count, table CRUD, order transfer across tables, and order merging across tables.
- **Billing, Split Bills & Receipts:** Discount authorization (with Manager/Admin PIN override), equal & item-level split bills, split payments across Cash, Fonepay QR, eSewa QR, and Khalti QR (manual staff confirmation), exact-sum validation, fixed-layout PDF invoice generation, and `58mm`/`80mm` thermal receipt printing & reprinting.
- **Reports, Analytics & Cash Balance:** Fixed Management Dashboard, Daily/Weekly/Monthly reports, SVG sales & payment charts, `.xlsx` Excel and `.pdf` exports, and basic opening/expected/closing cash balance tracking.
- **Backup & Restore:** Automatic daily local backups, manual backups, integrity verification (`PRAGMA integrity_check`), pre-restore safety snapshot, and confirmation-gated restore.

## Running & Testing

```powershell
# Install dependencies
npm install

# Type-check Main, Preload, and Renderer
npm run typecheck

# Build Electron main/preload + Vite React renderer
npm run build

# Run automated Stage 1–6 integration tests against SQLite
npm test

# Launch the desktop application
npm start
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full schema, module layout, and architecture specification.


_
**
Setup file - https://drive.google.com/file/d/19LGSy1fVzpwjcb5FTZ6MYIfPSDm8EGMU/view?usp=sharing
**_

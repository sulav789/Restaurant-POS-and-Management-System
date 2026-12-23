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

## Android Application (Capacitor)

The project also supports a completely independent, offline-first **Android** application using Capacitor 7 and native Android SQLite (`@capacitor-community/sqlite`). Windows Desktop and Android share the React frontend and `src/shared/` business logic, while maintaining separate local databases and platform adapters (`src/renderer/src/adapters/`).

### Android Prerequisites
- **Node.js LTS** (v20+ / v22+ / v26+)
- **JDK 21** (`JAVA_HOME` pointing to JDK 21)
- **Android SDK** (`ANDROID_HOME` with Platform API 35 and Build Tools 35.0.0)

### Android Build & APK Commands

```powershell
# Build the React frontend and sync Capacitor assets into android/
npm run android:build

# Sync Capacitor configuration/plugins without rebuilding frontend
npm run android:sync

# Open the native Android project in Android Studio
npm run android:open

# Run on a connected Android device or emulator
npm run android:run

# Build the debug APK directly
npm run android:apk
```

Debug APK output:
`android/app/build/outputs/apk/debug/app-debug.apk`

### Release Signing
To build a signed release APK/AAB, create `android/keystore.properties` (excluded from version control) with:
```properties
storeFile=path/to/your-release.keystore
storePassword=YOUR_STORE_PASSWORD
keyAlias=YOUR_KEY_ALIAS
keyPassword=YOUR_KEY_PASSWORD
```
Then run `cd android && .\gradlew.bat assembleRelease`.

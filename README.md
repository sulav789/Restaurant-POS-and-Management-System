<div align="center">

<img src="docs/banner.svg" alt="Restaurant POS & Management System" width="100%" />

**Offline-first point of sale for restaurants, cafes and bakeries in Nepal**

[![Download](https://img.shields.io/badge/Download-Windows_%26_Android-16a34a?style=for-the-badge)](https://restoposweb.vercel.app/)
[![Releases](https://img.shields.io/badge/View-Releases-1f2937?style=for-the-badge&logo=github)](https://github.com/sulav789/Restaurant-POS-and-Management-System/releases)

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-7-119EFF?logo=capacitor&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local-003B57?logo=sqlite&logoColor=white)

[Features](#features) · [Getting started](#getting-started) · [Roadmap](#roadmap) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

</div>

---

## Overview

Restaurant POS & Management System is a locally operated Point of Sale application that helps restaurants manage orders, tables, billing, payments, reports, employees, and daily operations.

The project supports two independent applications:

- **Windows Desktop:** Built with Electron and SQLite.
- **Android:** Built with Capacitor and native SQLite.

Both platforms share the React frontend and reusable business logic while maintaining separate local databases. This allows each application to operate independently without requiring an internet connection or cloud service.

> **Note:** Windows–Android synchronization is not currently implemented. Both applications operate independently.

---

## Features

### Point of Sale & Order Management
- Dine-in and takeaway ordering.
- Fast menu search and category filtering.
- Configurable item sizes and add-ons.
- Separate dine-in and takeaway prices.
- Order editing before sending to the kitchen.
- Manual Send to Kitchen workflow.
- Order status management.
- Unique daily order numbering.
- Order transfer between tables.
- Order merging across tables.

### Table Management
- Visual restaurant table management.
- Configurable table count.
- Create, edit, and delete tables.
- Table status indicators.
- Available, occupied, and reserved display statuses.
- Assign and transfer orders between tables.

### Billing & Payments
- Full and split billing.
- Equal and item-based bill splitting.
- Discount management with authorization.
- Split payments.
- Cash payments.
- Fonepay QR payments.
- eSewa QR payments.
- Khalti QR payments.
- Manual payment confirmation.
- PDF invoice generation.
- Receipt printing and reprinting.

**Note:** QR payment methods currently rely on manual staff confirmation; automatic payment gateway verification is not included.

### Reports & Analytics
- Management dashboard.
- Daily sales reports.
- Weekly sales reports.
- Monthly sales reports.
- Sales and payment analytics.
- Graphical reporting.
- PDF report exports.
- Excel (`.xlsx`) exports.

### Cash Management
- Opening cash balance.
- Expected cash balance.
- Closing cash balance.
- Cash variance tracking.

### User Management & Security
- First-time administrator setup.
- Username and password authentication.
- Quick PIN login.
- Four user roles:
  - Admin
  - Manager
  - Cashier
  - Waiter
- Role-based access control.
- Granular permissions.
- Locally stored password and PIN hashes.

### Backup & Restore
- Automatic local backups.
- Manual backup creation.
- Database integrity verification.
- Backup history.
- Restore confirmation.
- Safety snapshot before restoring.

### Offline Functionality
- Local database storage.
- No mandatory cloud account.
- No external server dependency.
- Independent operation on Windows and Android.

---

## Screenshots

Screenshots will be added as the application interface is finalized.

<!-- Add your screenshots here. Example:

### Windows Desktop

![Dashboard](screenshots/desktop-dashboard.png)

![POS Interface](screenshots/desktop-pos.png)

### Android

![Android Dashboard](screenshots/android-dashboard.png)

![Android POS](screenshots/android-pos.png)

-->

---

## Platforms & Architecture

| Component | Windows Desktop | Android |
|---|---|---|
| Frontend | React + TypeScript | React + TypeScript |
| Runtime | Electron | Capacitor |
| Database | SQLite (`node:sqlite`) | Native SQLite |
| Storage | Local | Local |
| Internet required | No | No |
| Cloud synchronization | Not implemented | Not implemented |

### Architecture Overview

```text
              Shared Application Code
                       |
              React + TypeScript
                       |
             Shared Business Logic
                       |
             Platform Adapter Layer
                  /         \
                 /           \
        Windows Desktop      Android
             |                 |
          Electron          Capacitor
             |                 |
       SQLite Database    Native SQLite
             |                 |
       Windows Data       Android Data
```

Each platform maintains its own database and local application data. Changes made on one platform do not automatically appear on the other.

---

## Technology Stack

| Technology | Purpose |
|---|---|
| React 19 | User interface |
| TypeScript | Application logic and type safety |
| Vite | Frontend build tooling |
| Electron | Windows desktop runtime |
| Capacitor 7 | Android runtime |
| SQLite | Local database |
| `@capacitor-community/sqlite` | Android SQLite integration |
| ExcelJS | Excel exports |
| PDFKit / jsPDF | PDF generation |
| Lucide React | Icons |
| Node.js | Desktop services and development tooling |
| Gradle | Android build system |

---

## Project Structure

```text
Restaurant-POS-and-Management-System/
│
├── android/                  # Native Android project
│
├── src/
│   ├── main/                 # Electron main process and services
│   ├── preload/              # Electron preload and IPC bridge
│   ├── shared/               # Shared types and business logic
│   └── renderer/             # React application
│       └── src/
│           ├── adapters/     # Platform-specific adapters
│           ├── components/   # Reusable UI components
│           ├── pages/        # Application pages
│           └── context/      # Application contexts
│
├── tests/                    # Automated tests
│
├── package.json
├── capacitor.config.ts
├── ARCHITECTURE.md
├── README.md
└── .gitignore
```

---

## Getting Started

### Prerequisites

- Node.js 24 or later
- npm
- Git

For Android development:

- JDK 21
- Android Studio
- Android SDK
- Android Platform API 35
- Android Build Tools 35

### Clone the Repository

```bash
git clone https://github.com/sulav789/Restaurant-POS-and-Management-System.git

cd Restaurant-POS-and-Management-System
```

### Install Dependencies

```bash
npm install
```

---

## Windows Desktop

### Run in Development / Local Environment

```bash
npm start
```

### Type Checking

```bash
npm run typecheck
```

### Run Tests

```bash
npm test
```

### Build Application

```bash
npm run build
```

### Create Windows Installer

```bash
npm run dist
```

The generated installer is saved in the `release/` directory.

---

## Android

The Android application uses Capacitor and native SQLite for independent offline operation.

### Build Android Application

```bash
npm run android:build
```

### Synchronize Capacitor

```bash
npm run android:sync
```

### Open Android Studio

```bash
npm run android:open
```

### Run on Android Device or Emulator

```bash
npm run android:run
```

### Generate Debug APK

```bash
npm run android:apk
```

Default debug APK location:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### Android Release Build

A signed release APK or Android App Bundle (AAB) can be generated using Android Studio or Gradle after configuring a private signing keystore.

**Important:** Never commit your keystore, signing passwords, or private credentials to GitHub.

---

## Testing & Reliability

The project includes automated tests for important application functionality, including:

- Authentication.
- User permissions.
- Menu and table management.
- Order management.
- Billing calculations.
- Split payments.
- Reports and cash management.
- Database backup and restore.

Run the available test suite:

```bash
npm test
```

Run TypeScript checks:

```bash
npm run typecheck
```

---

## Roadmap

The following items represent potential future development. They are not all implemented features.

- [x] Windows desktop application.
- [x] Android application.
- [x] Offline-first architecture.
- [x] Independent local databases.
- [x] Shared frontend and business logic.
- [ ] Windows–Android companion mode.
- [ ] Local network communication.
- [ ] Secure device pairing and authentication.
- [ ] Cross-device data synchronization.
- [ ] Synchronization conflict handling.
- [ ] Optional remote connectivity.
- [ ] Additional restaurant management modules.

### Future Windows–Android Companion Mode

The planned companion architecture will allow Android devices to connect to a Windows-hosted POS service.

The intended design is:

- Windows remains the primary database owner.
- Android connects through an authenticated API.
- Initial connectivity is planned over the same local Wi-Fi network.
- Synchronization and offline queue handling will be developed separately.
- Standalone Android functionality will remain available.

---

## Current Limitations

The current project focuses on standalone, offline restaurant operations.

The following are not currently included:

- Automatic Windows–Android synchronization.
- Cloud database or cloud backup.
- Multi-branch management.
- Automatic payment gateway verification.
- Inventory and ingredient tracking.
- Supplier and purchase management.
- Payroll management.
- Online ordering and delivery integration.

These limitations may change in future versions.

---

## Contributing

Contributions, suggestions, and bug reports are welcome.

If you find an issue:

1. Check whether the issue has already been reported.
2. Open a GitHub Issue.
3. Include a clear description of the problem.
4. Include reproduction steps where possible.
5. Mention whether the issue occurs on Windows, Android, or both.

For significant changes, discuss the proposed implementation before submitting a pull request.

---

## License

No open-source license has currently been selected for this repository.

Until a license is added, all rights remain with the copyright holder. Public availability does not automatically grant permission to reuse, distribute, or modify the source code.

---

## Author

**Sulav Thakur**

Developer & Creative Technologist

- GitHub: [@sulav789](https://github.com/sulav789)
- Project Repository: [Restaurant POS & Management System](https://github.com/sulav789/Restaurant-POS-and-Management-System)

---

<p align="center">
  <strong>Restaurant POS &amp; Management System</strong><br />
  Built for simple, reliable, offline restaurant operations.
</p>


## License

Copyright (c) 2026 Sulav Thakur.

You are free to use, copy, modify, distribute, and use this software for personal or commercial purposes, subject to the terms and conditions of the MIT License.

See the LICENSE file for details.
[LICENSE](LICENSE)

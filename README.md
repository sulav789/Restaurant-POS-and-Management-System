# 🍽️ Nepali Restaurant POS & Management System

**A single-device, offline-first Restaurant Point of Sale and Management System built for the Nepalese hospitality industry.**

Manage restaurant orders, tables, menus, billing, payments, staff permissions, receipts, reports, and backups — all from one desktop application, without requiring an internet connection.

<p align="center">
  **Version 1.0.0** · **Offline-First** · **Windows x64**
</p>

---

## 📌 Overview

Nepali Restaurant POS is a desktop-based restaurant management application designed for restaurants, cafes, bakeries, fast-food outlets, and other food-service businesses in Nepal.

The application focuses on simplifying daily restaurant operations through an integrated POS interface, table management, order processing, billing, payment tracking, reporting, and local database management.

Built with Electron, React, TypeScript, and SQLite, the application operates independently on a single device without relying on cloud services or external database servers.

### Key Highlights

- 100% offline-first operation.
- Local SQLite database persistence.
- Role-based authentication and permissions.
- Dine-in and takeaway order management.
- Visual restaurant table management.
- Split billing and multiple payment methods.
- Thermal receipt printing.
- PDF invoices and Excel reports.
- Automatic and manual database backups.

---

## ✨ Features

### 1. Point of Sale (POS)

- Dine-in and takeaway order processing.
- Separate dine-in and takeaway pricing.
- Menu categories and item search.
- Item sizes and add-ons.
- Optional customer name and phone number.
- Order editing before kitchen submission.
- Manual Send to Kitchen workflow.
- Unique daily order numbering.

### 2. Table Management

- Visual table management interface.
- Configurable restaurant table count.
- Table creation, editing, and deletion.
- Table status tracking:
  - Available
  - Occupied
  - Reserved
- Order transfers between tables.
- Order merging across tables.

### 3. Order & Kitchen Workflow

- Centralized order management.
- Pending order editing.
- Manual kitchen submission.
- Order status tracking:
  - Pending
  - Preparing
  - Completed
  - Cancelled
- Order search and filtering.
- Unique daily order identification.

### 4. Billing & Payments

- Automatic bill calculation.
- Authorized discounts with Manager/Admin PIN verification.
- Equal split billing.
- Item-based split billing.
- Multiple payment methods:
  - Cash
  - Fonepay QR
  - eSewa QR
  - Khalti QR
- Split payments.
- Payment amount validation.
- Payment confirmation tracking.

**Note:** QR payments are recorded through manual staff confirmation. Direct payment gateway verification is not currently implemented.

### 5. Invoices & Receipt Printing

- PDF invoice generation.
- Fixed-layout invoice formatting.
- 58mm thermal receipt support.
- 80mm thermal receipt support.
- Receipt reprinting.
- Printer discovery and error reporting.

### 6. Reports & Analytics

- Management dashboard.
- Daily sales reports.
- Weekly sales reports.
- Monthly sales reports.
- Sales and payment visualizations.
- Excel (.xlsx) report exports.
- PDF report exports.
- Cash balance tracking:
  - Opening balance
  - Expected balance
  - Closing balance
  - Cash variance

### 7. User Management & Security

- First-time administrator setup.
- Username and password authentication.
- Quick PIN login.
- Secure password and PIN hashing.
- Four user roles:
  - Admin
  - Manager
  - Cashier
  - Waiter
- Individual user permissions.
- Protected administrative operations.
- Local authentication and authorization.

### 8. Backup & Restore

- Automatic daily local backups.
- Manual backup creation.
- Database integrity verification.
- SHA-256 backup checksums.
- Pre-restore safety snapshots.
- Confirmation-based database restoration.

---

## 🛠️ Technology Stack

| Component | Technology |
|---|---|
| Desktop Framework | Electron 45 |
| Frontend | React 19 |
| Programming Language | TypeScript 5 |
| Frontend Build Tool | Vite 6 |
| Database | SQLite (`node:sqlite`) |
| Runtime | Node.js |
| PDF Generation | PDFKit |
| Excel Generation | ExcelJS |
| Icons | Lucide React |
| Packaging | electron-builder |
| Testing | Node.js Test Runner |

---

## 🏗️ Application Architecture

The application follows a three-layer Electron architecture designed to separate the user interface from privileged operations and database access.

```text
┌──────────────────────────────────────┐
│          RENDERER PROCESS            │
│                                      │
│          React + TypeScript          │
│                                      │
│  Dashboard | POS | Tables | Orders   │
│  Billing | Reports | Users | Settings│
└──────────────────┬───────────────────┘
                   │
                   ▼
┌──────────────────────────────────────┐
│           PRELOAD PROCESS            │
│                                      │
│       Typed & Whitelisted IPC        │
│          Context Bridge              │
└──────────────────┬───────────────────┘
                   │
                   ▼
┌──────────────────────────────────────┐
│            MAIN PROCESS              │
│                                      │
│       Business Logic & Services      │
│                                      │
│  Authentication | Authorization      │
│  Orders | Billing | Reports          │
│  Printing | Backup & Restore          │
└──────────────────┬───────────────────┘
                   │
                   ▼
┌──────────────────────────────────────┐
│             SQLITE DATABASE          │
│                                      │
│       Local Persistent Storage       │
│       WAL Mode & Transactions        │
└──────────────────────────────────────┘
```

**Architecture principles:**

- Business logic executes in the Electron Main Process.
- Renderer access is provided through a controlled IPC bridge.
- Database operations use SQLite transactions.
- Foreign key constraints maintain relational integrity.
- WAL mode supports reliable local database operations.
- Application data is stored locally.

For detailed technical documentation, database design, module organization, and architecture decisions, see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## 💻 System Requirements

### Minimum Requirements

| Component | Specification |
|---|---|
| Operating System | Windows 10 / 11 (64-bit) |
| Processor | Dual-core x64, 2.0 GHz or higher |
| RAM | 4 GB |
| Storage | 1 GB available space |
| Display | 1366 × 768 |
| Architecture | x64 |
| Internet | Not required for offline operations |

### Recommended Requirements

| Component | Specification |
|---|---|
| Operating System | Windows 11 (64-bit) |
| Processor | Intel Core i3 / AMD Ryzen 3 or better |
| RAM | 8 GB or higher |
| Storage | SSD with 2 GB available space |
| Display | 1920 × 1080 |

*System requirements are initial estimates and should be validated through hardware testing.*

### Optional Peripherals

- 58mm / 80mm thermal receipt printer.
- A4 printer.
- Keyboard and mouse.

---

## 📥 Installation

### Option 1: Download the Windows Installer

1. Visit the [GitHub Repository](https://github.com/sulav789/Restaurant-POS-and-Management-System).
2. Open the available setup download.
3. Download the Windows installer.
4. Run the installer and follow the installation instructions.
5. Launch Nepali Restaurant POS from the desktop shortcut or Start Menu.

**Installer:** [Download Setup](https://drive.google.com/file/d/19LGSy1fVzpwjcb5FTZ6MYIfPSDm8EGMU/view?usp=sharing)

### Option 2: Run from Source

#### Prerequisites

- Node.js 24 or a compatible version supporting the required Electron runtime.
- npm.
- Git.

#### Clone the Repository

```bash
git clone https://github.com/sulav789/Restaurant-POS-and-Management-System.git
```

Navigate to the project directory:

```bash
cd Restaurant-POS-and-Management-System
```

#### Install Dependencies

```bash
npm install
```

#### Run Type Checking

```bash
npm run typecheck
```

#### Run Tests

```bash
npm test
```

#### Build the Application

```bash
npm run build
```

#### Launch the Application

```bash
npm start
```

---

## 📦 Build & Distribution

The project uses electron-builder for Windows application packaging.

### Generate an unpacked Windows build

```bash
npm run pack:win
```

### Generate a Windows installer

```bash
npm run dist
```

The generated distribution files are saved in the `release/` directory.

The Windows installer uses NSIS and supports:

- Custom installation directory.
- Desktop shortcut creation.
- Start Menu shortcut creation.
- Application installation and uninstallation.

---

## 🧪 Testing

The project includes automated integration tests using Node.js's built-in test runner.

Tests cover major application components, including:

- Authentication and user permissions.
- Menu and table management.
- Order processing and numbering.
- Billing and payment calculations.
- Reports and cash management.
- Database backup and restoration.

Run the complete test suite:

```bash
npm test
```

Run TypeScript checks:

```bash
npm run typecheck
```

---

## ⚠️ Current Scope & Limitations

Version 1.0.0 is designed as a single-device offline desktop application.

The following capabilities are outside the current implementation scope:

- Inventory and ingredient tracking.
- Supplier and purchase management.
- Expense and payroll management.
- Customer loyalty programs.
- Online delivery management.
- Dedicated Kitchen Display System (KDS).
- Printed Kitchen Order Tickets (KOT).
- Automatic online payment verification.
- Automatic tax calculations.
- Multi-device synchronization.
- Multi-branch restaurant management.
- Cloud database synchronization.

These features may be considered for future development.

---

## 🗺️ Development Roadmap

| Feature | Status |
|---|---|
| Authentication & Role Management | Implemented |
| Menu & Restaurant Configuration | Implemented |
| POS & Order Management | Implemented |
| Table Management | Implemented |
| Billing & Split Payments | Implemented |
| PDF Invoices & Thermal Printing | Implemented |
| Reports & Analytics | Implemented |
| Cash Management | Implemented |
| Backup & Restore | Implemented |
| Inventory Management | Planned |
| Supplier Management | Planned |
| Expense Management | Planned |
| Multi-device Synchronization | Planned |
| Online Payment Verification | Planned |

*Roadmap items are proposed future enhancements, not promises of inclusion in a particular release.*

---

## 🔄 Version History

### Version 1.0.0 — Initial Release

- Initial desktop application release.
- Offline-first SQLite architecture.
- Authentication and role-based permissions.
- Restaurant menu and table management.
- POS and order processing.
- Billing and split payment functionality.
- PDF invoices and thermal printing.
- Reports and analytics.
- Local database backup and restore.

For future updates, see [GitHub Releases](https://github.com/sulav789/Restaurant-POS-and-Management-System/releases).

---

## 🤝 Contributions

Contributions, suggestions, and bug reports are welcome.

If you discover an issue or have an idea for improvement:

1. Fork the repository.
2. Create a new feature or fix branch.
3. Make your changes.
4. Test your changes.
5. Submit a Pull Request with a clear explanation.

For significant changes, consider opening an Issue first to discuss the proposed implementation.

---

## 🔐 License

This project is intended to follow an open-source development model, with the possibility of future commercial editions.

The specific open-source license has not yet been selected. Until a `LICENSE` file is added, no additional permissions to copy, modify, or redistribute the source code should be assumed.

---

## 👨‍💻 Developer

**Sulav Thakur**

GitHub: [@sulav789](https://github.com/sulav789)

Project: [Nepali Restaurant POS & Management System](https://github.com/sulav789/Restaurant-POS-and-Management-System)

---

<p align="center">
  **Built with a focus on simplicity, reliability, and offline-first restaurant operations.**
</p>

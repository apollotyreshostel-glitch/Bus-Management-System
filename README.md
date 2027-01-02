# BUS MANAGEMENT SYSTEM (v2.0)
## Smart Gate Entry, Bus Tracking & Fleet Analytics

An enterprise-grade Bus Management and Gate Entry Tracking Web Application designed with a premium white-and-violet theme, role-based access control (RBAC), QR code generator/scanner, atomic IN/OUT transaction logging, headcount monitoring, and live reporting.

---

## 1. Accounts & Super Admin Initialization

Super Admin accounts are stored in the dedicated MongoDB `superadmins` collection (`superAdminId`, `name`, `email`, `username`, bcrypt `passwordHash`, `role: SUPER_ADMIN`, `isActive`, timestamps). **No passwords are hardcoded in source code.**

Configure initial account variables in `Back-end/.env` (or Render Environment Variables) before first startup:

- `SUPERADMIN_ID` (optional, defaults to `SA-0001`)
- `SUPERADMIN_NAME`
- `SUPERADMIN_USERNAME`
- `SUPERADMIN_EMAIL`
- `SUPERADMIN_PASSWORD` (change after first login)
- Optional: `ADMIN_PASSWORD`, `SECURITY_PASSWORD` for initial non-Super-Admin accounts.

---

## 2. Quick Start Commands

### Prerequisites
- Node.js 18+
- Active internet connection for cloud MongoDB Atlas database (or configure local MongoDB in `Back-end/.env`)

### Running Backend and Frontend

```bash
# Terminal 1: Start Backend API (Port 5000)
cd "Back-end"
npm start
# (or: npm run dev)

# Terminal 2: Start Frontend (Vite on http://localhost:5173)
cd "Front-end"
npm run dev
```

### Seeding Accounts Idempotently
```bash
cd "Back-end"
npm run seed
```

### Running Comprehensive Integration Test Suite
```bash
cd "Back-end"
npm test
```

---

## 3. Architecture & Technical Highlights

- **Backend**: Node.js, Express, Mongoose, JWT (`jsonwebtoken`), Bcrypt (`bcryptjs`), ExcelJS, PDFKit, QRCode, Helmet, Rate Limiter.
- **Frontend**: React 18, Vite, React Router 6, Recharts, Lucide Icons, React Hot Toast, Html5Qrcode.
- **Race-Condition Safe IN/OUT Engine**: Single atomic `findOneAndUpdate` ensures multiple simultaneous scans never corrupt the ledger.
- **Tamper-Proof Audit Ledger**: Transactions are append-only. Corrections create a new record preserving original state and mandatory justification.
- **Design System**: Premium White & Violet/Purple theme inspired by enterprise management dashboards, complete with glassmorphism, responsive mobile-first gate scanner, and live digital clock.

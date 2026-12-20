# ProjectSight

ProjectSight is a tender and contract workspace built for the frontend internship project at Shahzad Khan Govt. Contractor & Interior Decorator. It supports the workflow from tender intake through bid preparation to awarded project delivery.

## Run locally

Requires Node.js 22 or newer and npm. MySQL 8 is supported for relational persistence.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [http://localhost:5173](http://localhost:5173). Choose **Explore demo workspace** to use a private copy of the illustrative tender data, or register to start empty. The demo uses fictional authorities, projects and contracts. The development API listens on port 4000, and Vite proxies API traffic through the UI origin.

Without a database URL, records persist in a workspace-local `.data/store.json` file. This adapter is intended for single-process development.

## MySQL

Create an empty MySQL database named `projectsight`. Give the application account access to that database. The server applies [database/schema.sql](database/schema.sql) on startup. Copy `.env.example` to `.env` and set:

```dotenv
DATABASE_URL=mysql://projectsight:YOUR_URL_ENCODED_PASSWORD@127.0.0.1:3306/projectsight
JWT_SECRET=YOUR_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
CLIENT_ORIGIN=http://localhost:5173
```

Entity tables use typed business columns, indexed foreign keys and decimal monetary amounts. Structured analysis output and review parameters use JSON columns. Tender references are unique per account. A tender has at most one current quotation, risk snapshot and awarded project. Archiving a tender preserves its linked records.

## Workflows

- **Tenders** support search, filters, sorting, editing, archiving, activity and document uploads.
- **Documents** support searchable PDF, DOC, DOCX and text. Deterministic AI-assisted analysis extracts labeled fields and flags relevant clauses for verification. Scanned documents require a searchable copy or transcription.
- **Commercial preparation** includes BOQ line items, estimate allowances, a compliance checklist, risk snapshots, weighted bid/no-bid recommendations and a printable quotation.
- **Project delivery** starts from a Won tender and supports project costs, progress, tasks and milestones.
- **Notifications** are derived from tender and project records. Read state persists per workspace account.

Direct cost uses quantity × rate with line rounding to two decimals. Overhead and contingency apply to direct cost. Profit applies to direct cost plus overhead and contingency. Tax applies after profit.

## Verification and production build

```powershell
npm.cmd test
npm.cmd run build
npm.cmd start
```

The built app is served by Express at [http://127.0.0.1:4000](http://127.0.0.1:4000). To run integration tests against MySQL, set `TEST_DATABASE_URL` to a disposable database. Tests write fixtures there.

For deployment behind HTTPS, set `NODE_ENV=production`, a stable `JWT_SECRET`, the deployed `CLIENT_ORIGIN`, and `DATABASE_URL`. Set `HOST=0.0.0.0` if your hosting environment requires it. The production setting uses a Secure session cookie. Demo access is disabled by default in production.

Production startup fails when `DATABASE_URL` is missing, `JWT_SECRET` is weak or placeholder, `CLIENT_ORIGIN` is not HTTP(S), or demo access is explicitly enabled. JSON storage is for local-development and tests only. `RESET_MAIL_WEBHOOK` must be HTTPS in production and must not contain credentials.

Password recovery in development exposes the generated reset link in the recovery page. Production email delivery requires `RESET_MAIL_WEBHOOK`, an HTTPS endpoint accepting `{ email, resetUrl }` and returning 2xx. Set `RESET_MAIL_TOKEN` for optional Bearer authentication. Reset tokens expire after 30 minutes and successful resets invalidate previous sessions.

The deterministic analysis provider lives in [server/aiService.js](server/aiService.js). Risk and bid recommendations are advisory.


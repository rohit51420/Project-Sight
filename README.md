# ProjectSight

ProjectSight is a full-stack tender and contract management workspace built for the internship project at **Shahzad Khan Govt. Contractor & Interior Decorator**. It manages the complete lifecycle from tender intake and document analysis through commercial bid preparation to awarded project delivery.

**Live Deployment:** [https://project-sight-sls9.onrender.com](https://project-sight-sls9.onrender.com)

---

## Core Workflows

- **Tenders:** Search, filter, sort, create, edit, archive, track activity, and manage linked tender documents.
- **Documents & Analysis:** Upload searchable PDF, DOC, DOCX, or UTF-8 TXT files (up to 8 MB, max 20 files per tender). Includes bounded worker extraction, SHA-256 integrity checksums, deterministic summary/clause analysis, document Q&A, and revision comparison. *(Scanned PDFs require a searchable copy or transcription.)*
- **Commercial Preparation:** Manage BOQ line items, estimate allowances (overhead, contingency, profit, tax), compliance checklists, risk snapshots, weighted bid/no-bid recommendations, and printable quotations.
- **Project Delivery:** Convert **Won** tenders into active projects with cost tracking, progress updates, tasks, and milestones.
- **Notifications:** Derived automatically from tender and project records, with per-account read state persistence.

### Cost Calculation Rules
- **Direct cost:** `quantity × rate` (rounded half-up to 2 decimals per line item)
- **Overhead & Contingency:** Applied to direct cost
- **Profit:** Applied to `direct cost + overhead + contingency`
- **Tax:** Applied after profit

---

## Tech Stack

- **Frontend:** React, Vite, Lucide Icons
- **Backend:** Node.js 22+, Express
- **Database:** MySQL 8 / TiDB Cloud Serverless (with JSON-file fallback for single-process local development)
- **Deployment:** Render (Web Service) + TiDB Cloud Starter (`ap-southeast-1`)

---

## Run Locally

### Prerequisites
- Node.js **22+** and npm
- Optional: MySQL 8 (without `DATABASE_URL`, the server automatically persists data to `.data/store.json` for single-process local development)

### Setup
```powershell
npm.cmd ci
npm.cmd run dev

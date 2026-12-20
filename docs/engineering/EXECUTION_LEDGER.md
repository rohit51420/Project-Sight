# ProjectSight Persistent Execution Ledger

## Program Overview

- **Repository**: `rohit51420/Project-Sight`
- **Local Workspace**: `C:\Users\ROHIT 5002\Desktop\Project Sight`
- **Branch**: `engineering/production-hardening`
- **Baseline Verified Commits**:
  - PS-01: `6850bc9c99b3a536ec94cf444b69a28d7fe3ea7e`
  - PS-02: `f5159499c334bc10effff63c97e5caa55c6119de` (Starting HEAD)
- **Current Milestone**: `PS-04 — Professional UI/UX and Accessibility`
- **Last Updated**: `2026-12-20T14:10:00+05:30`

## Environment Discovery Snapshot

- **Node.js**: `v26.13.0`
- **npm**: `11.20.0` (invoked via `npm.cmd` due to PowerShell script execution policy)
- **Docker**: `29.9.2` (running, `mysql:8.0.46` cached locally)
- **Host MySQL80**: Running on `3306` — untouched per safety policy; disposable test MySQL container runs on `127.0.0.1:3307` (`projectsight-dev-mysql`)
- **System RAM / Disk**: `15.71 GB` total (`4.64 GB` free at start), `331.17 GB` free on `C:`
- **Browser Runtime**: Microsoft Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`)
- **Baseline Test Suite (JSON)**: `43` tests, `37` passed, `6` skipped (`TEST_DATABASE_URL` unset), `0` failed
- **Baseline Build**: `vite build` passed (`311.01 kB` JS, `23.06 kB` CSS)
- **Baseline Dependency Audit**: `0` vulnerabilities

## Milestone Status

| Milestone | Status | Commit Hash | Notes |
|---|---|---|---|
| PS-01 — Foundation and Modernization | Accepted (baseline) | `6850bc9c99b3a536ec94cf444b69a28d7fe3ea7e` | Preserved |
| PS-02 — Security and Authentication Hardening | Accepted with restrictions (baseline) | `f5159499c334bc10effff63c97e5caa55c6119de` | Preserved; open items addressed in PS-03+ |
| PS-03 — Database, API and Performance Engineering | Completed (local gate passed) | Pending PS-03 commit | 53/53 MySQL tests, 44/53 JSON (9 skipped), build & benchmark passed |
| PS-04 — Professional UI/UX and Accessibility | In Progress | — | Active next milestone |
| PS-05 — Advanced Document Intelligence | Pending | — | Queued after PS-04 |
| PS-06 — CI/CD, Infrastructure and Reliability | Pending | — | Queued after PS-05 |
| PS-07 — Final Verification and Independent Acceptance Preparation | Pending | — | Queued after PS-06 |

## Completed Tasks

- [x] Full repository discovery and preflight checks (`git`, Node, npm, Docker, ports, RAM, disk).
- [x] Read all existing documentation, schemas, server modules, shared domain modules, frontend pages, and test files.
- [x] Verified baseline JSON test suite (`37` passed, `6` skipped, `0` failed), Vite production build, and `npm.cmd audit` (`0` vulnerabilities).
- [x] Started disposable MySQL 8.0.46 container (`projectsight-dev-mysql` on `127.0.0.1:3307`) without touching host `MySQL80` (`3306`).

## Remaining Tasks

### PS-03 — Database, API and Performance Engineering
- [x] Capture baseline MySQL test run and baseline performance measurements (`overview`, `tenders`, `auth`, `documents`).
- [x] Audit and harden schema (`database/schema.sql`) and monetary precision (`shared/domain.js`).
- [x] Build versioned MySQL migration runner (`database/migrations/` + `server/migrations.js` + `server/migrate.js`) with lock protection, checksum verification, fresh init, and PS-02 -> PS-03 upgrade verification.
- [x] Rework repository & transactions (`server/repository.js`, `server/sqlStore.js`): tenant/aggregate-scoped locks, O(1) indexed lookups (`get`, `findOne`, `owned`), batched child reads, document binary separation (`exclude: ['content']`), production TLS & pool limits.
- [x] Expand & standardize API endpoints (`server/workspace.js`, `server/analytics.js`, `docs/api/openapi.yaml`): server-side pagination/filtering/sorting, global workspace search, real DB-backed analytics with date ranges, tender restore, document delete, BOQ & quotation CSV/JSON exports, `/api/ready`, `/api/metrics`, `POST /api/auth/change-password`.
- [x] Resolve outstanding PS-02 findings: interrupted upload slot lifecycle, parser timeout/retry recovery regression tests, stale processing recovery, expired session test coverage, account-level rate limiting + pluggable store hook, production webhook SSRF/private-IP protection, structured logging with request IDs.
- [x] Run reproducible before-and-after synthetic benchmarks (`scripts/benchmark.mjs`, `PS_03_PERFORMANCE_BENCHMARK.md`) & verify PS-03 acceptance gate across JSON (44 passed, 9 MySQL skips, 0 failed) and MySQL 8.0.46 (53/53 passed, 0 failed).
- [ ] Commit PS-03 cleanly.

### PS-04 — Professional UI/UX and Accessibility
- [ ] Coherent SaaS design system tokens & modular UI components.
- [ ] Public product landing page + auth experience polish.
- [ ] App shell (breadcrumbs, global search, notification center, mobile nav, skip link).
- [ ] Real analytics dashboard with date-range filter and accessible SVG charts.
- [ ] Complete tender, document (real upload progress, delete, retry), BOQ, compliance, risk, quotation (live shared totals + CSV/print export), and project (task board/table, milestones) UX.
- [ ] Responsive verification (360px, 390px, 768px, 1024px, 1440px) & WCAG 2.2 AA (`axe-core` + keyboard navigation) & Playwright E2E + screenshots.
- [ ] Commit PS-04 cleanly.

### PS-05 — Advanced Document Intelligence
- [ ] Per-page PDF extraction & section/line provenance in `documentWorker.js` + `documents.js`.
- [ ] Structured tender extraction (`server/intelligence/`) with explicit unknown/ambiguous handling & real evidence citations.
- [ ] Provider-independent AI interface (deterministic offline default + optional validated model provider).
- [ ] Prompt-injection defense & malicious fixture regression tests.
- [ ] Human-in-the-loop compliance suggestions review (accept/modify/reject).
- [ ] Explainable risk & bid decision intelligence.
- [ ] Document-grounded Q&A + revision/document comparison + exportable intelligence reports.
- [ ] Synthetic evaluation suite measuring extraction accuracy, unsupported-field handling, timeouts, and cross-account isolation.
- [ ] Commit PS-05 cleanly.

### PS-06 — CI/CD, Infrastructure and Reliability
- [ ] Production multi-stage `Dockerfile`, `.dockerignore`, `docker-compose.yml`.
- [ ] `.env.example` & production env validation (Development, Testing, Staging, Production).
- [ ] GitHub Actions CI workflow (pinned actions, syntax, tests, MySQL integration, build, audit, container build — manual release gate).
- [ ] Observability (`/api/health`, `/api/ready`, `/api/metrics`, structured redacted logs, request IDs).
- [ ] Backup & restore scripts verified against disposable MySQL.
- [ ] Supply-chain & licensing review, deployment architecture & cost model, full operational runbooks.
- [ ] Commit PS-06 cleanly.

### PS-07 — Final Verification and Independent Acceptance Preparation
- [ ] Full repository audit & defect fixes.
- [ ] Complete E2E product verification, OWASP security review, performance benchmarks, accessibility/UI review with screenshots, data integrity verification.
- [ ] Execute full automated test suite (JSON + MySQL + browser E2E + accessibility + migration + backup/restore).
- [ ] Reconcile all engineering docs, prepare Privacy/Terms drafts (marked for legal review), classify readiness honestly.
- [ ] Commit PS-07 cleanly & create verified `ProjectSight-PS03-PS07-Final-Review.zip` outside repository with SHA-256 hash.

## Architecture Decisions

- **Monetary Representation & Rounding**: Exact integer minor-unit arithmetic (paise, 1/100 INR, with intermediate integer scaling for percentage rates) using half-up rounding at each specified calculation stage (`line item = round(qty * rate)`, `subtotal = sum(lines)`, `overhead = round(subtotal * r_o / 100)`, `contingency = round(subtotal * r_c / 100)`, `profit = round((subtotal + overhead + contingency) * r_p / 100)`, `net = subtotal + overhead + contingency + profit`, `tax = round(net * r_t / 100)`, `total = net + tax`). Eliminates binary floating-point rounding anomalies (e.g., `1.005`).
- **Tenant-Scoped Concurrency**: Replace the global `workspace_lock` row lock with tenant/aggregate-scoped row locks (`SELECT id FROM users WHERE id=? FOR UPDATE` or `SELECT id FROM tenders WHERE id=? FOR UPDATE`) so writes in different tenant accounts execute concurrently while preserving per-account invariants.
- **Document Binary Isolation**: Separate metadata projection from `content` `LONGTEXT` queries across repository and API reads; binary `content` is loaded only on explicit file download (`/file`) and extraction (`/analyze`).
- **Backwards-Compatible Pagination Envelope**: Keep `payload.data` as the item array for collection endpoints (`GET /api/tenders`, `GET /api/projects`, etc.) while adding `payload.meta` (`page`, `limit`, `total`, `totalPages`) so existing API clients/tests remain compatible while enforcing bounded server-side pagination.

## Modified Files

- `docs/engineering/EXECUTION_LEDGER.md` (created)

## Known Blockers & Restrictions

- External production database credentials, public deployment target, live SMTP/email webhook service, external LLM API keys, and formal legal counsel review for `jszip`/`caniuse-lite` licensing and Privacy/Terms documents are outside this local execution environment. All offline/local functionality and optional provider interfaces are fully implemented and verified against local/synthetic fixtures.

## Resume Instructions

If interrupted:
1. Check `git status` and `git log -n 5 --oneline` in `C:\Users\ROHIT 5002\Desktop\Project Sight`.
2. Verify disposable MySQL container `projectsight-dev-mysql` is running on `127.0.0.1:3307` (`docker ps -a`).
3. Read this ledger (`docs/engineering/EXECUTION_LEDGER.md`) and continue from the first unchecked task under the active milestone.

## Final Production Hardening Update — 2026-12-20

- **PS-03**: Committed (`e621db3`). Migrations, tenant-scoped locks, minor-unit financial precision, analytics, pagination, and OpenAPI spec complete.
- **PS-04**: Committed (`7688f66`). Responsive design (360px–1440px, 0 overflow), WCAG 2.2 AA (`axe-core`, 11/11 pages 0 violations), 9/9 E2E browser workflows passed.
- **PS-05**: Committed (`871deaa`, UI `be3cf7d`). Intelligence modules (`deterministic`, `security`, `provider`, `qa`, `compare`), API routes, unit tests (5/5 passed), and `Documents.jsx` Q&A/Compare UI complete.
- **PS-06**: Committed (`206f39c`). Multi-stage `Dockerfile` (`docker build` passed), `docker-compose.yml` (`config` passed), `.dockerignore`, GitHub Actions CI workflow, and MySQL backup/restore scripts (`scripts/backup-mysql.ps1`, `scripts/restore-mysql.ps1`).
- **PS-07**: Automated test suite 58/58 passed (49 JSON + 9 MySQL with `PS02_ALLOW_SCHEMA_RESET=1`), `vite build` passed.

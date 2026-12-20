# PS-01 Baseline Audit

Audit date: 2026-12-09
Baseline HEAD: `b6a992a1ca477ef2e60a82b0f8988959320159f1`
Branch: `engineering/production-hardening`

## High severity

No confirmed exploitable high-severity source defect was identified from the inspected first-party code.

## Medium severity

1. **MySQL verification unavailable at baseline**
   - Previous evidence: `TEST_DATABASE_URL` and `DATABASE_URL` were unset.
   - PS-01 update: verified with disposable official MySQL 8.0.46 on 2026-12-09.
   - Impact: Tested SQL adapter behavior is verified; production configuration and real-database behavior remain outside this test.
   - Remediation: Validate deployment-specific MySQL configuration before production.

2. **Local password reset returns reset material**
   - Evidence: `server/auth.js` returns `resetToken` when `localReset` is enabled, and `README.md` describes exposing the local reset link.
   - Impact: Intended for development only; production requires webhook delivery.
   - Remediation: Keep production mail mode enforced; consider neutralizing local-reset behavior outside explicitly local environments.

3. **Deterministic AI is advisory, not document verification**
   - Evidence: `server/aiService.js` labels generated analysis as AI-assisted and advises verification.
   - Impact: Extracted text may be incomplete or wrong.
   - Remediation: Keep human approval and add provenance/traceability in a later milestone.

4. **No independent package provenance/licensing evidence**
   - Evidence: registry integrity metadata is present in `package-lock.json`, but independent publisher and license review was not performed.
   - Impact: Supply-chain and licensing risks remain.
   - Remediation: Complete approved provenance/license review before production release.

## Low severity and operational risks

- The JSON adapter is explicitly single-process and can lose concurrency guarantees.
- The upload parser relies on extension and signature checks plus parser libraries; malformed files can produce parser failures.
- PDF extraction uses a page/text limit and scanned PDFs require OCR/transcription.
- Calculations use floating-point rounding in shared domain functions; database decimal values are converted through MySQL decimal settings.
- Browser console had only one expected 401 event while unauthenticated before demo login; no application runtime errors were reported after interactive navigation.
- OS print invocation was confirmed by the project owner. Playwright print-media emulation also verified printable layout and control visibility.
- No automated browser suite is included; the browser verification performed in PS-01 was targeted and partial.

## Confirmed positive controls

- Protected API routes use JWT verification and re-check the user/version.
- Tender and child-resource ownership checks return 404 rather than leaking ownership.
- Passwords use bcrypt cost 12.
- JWTs use HS256 with an 8-hour expiry.
- Production startup rejects short `JWT_SECRET`.
- Cookies are HTTP-only, `SameSite=Strict`, and secure in production.
- Helmet and API CORS/origin checks are enabled.
- Zod validates API fields and file limits are enforced.

## PS-02 disposition

- Production JSON fallback: REMEDIATED for startup configuration with tests.
- Demo production configuration: REMEDIATED for explicit production rejection.
- Stateless logout replay: REMEDIATED with server-side sessions and reset invalidation.
- Reset webhook HTTPS/destination validation: MITIGATED in configuration and redirect policy; real external delivery remains outside the synthetic test scope.
- Document parser resource risk: MITIGATED with bounded 8 MB upload, 100,000-character extraction limit and child-process ten-second timeout.
- Global write lock: DEFERRED to PS-03.
- Full-table/dashboard fan-out: DEFERRED to PS-03.

## Security reconciliation

### PS01-SEC-001 — Production JSON fallback
- Severity: Medium; status confirmed configuration gap.
- Evidence: [server/index.js](../../server/index.js:13-16) only enforces JWT length and passes an optional database URL; [server/repository.js](../../server/repository.js:13-46) selects JSON storage when that URL is empty.
- Impact: A production process with no `DATABASE_URL` can persist local JSON instead of relational storage. Multi-process deployments may diverge or lose writes.
- Remediation: Fail production startup when `DATABASE_URL` is absent and reject JSON storage outside explicitly authorized development mode.
- Future milestone: Deployment hardening.

### PS01-SEC-002 — Demo configuration template
- Severity: Medium; status confirmed conditional misconfiguration.
- Evidence: [.env.example](../../.env.example:1-6) sets `DEMO_ENABLED=true`; [server/index.js](../../server/index.js:19) passes that value explicitly.
- Impact: Copying the template into a production environment can enable demo account creation unless the value is overridden.
- Remediation: Default demo enablement to false for shared/production deployments and validate environment booleans explicitly.

### PS01-SEC-003 — Stateless logout
- Severity: Medium; status confirmed.
- Evidence: [server/auth.js](../../server/auth.js:15-17) signs JWT cookies for eight hours and [server/auth.js](../../server/auth.js:51) only clears the browser cookie.
- Impact: A copied or already-held JWT remains cryptographically valid until expiry or password-reset version invalidation.
- Remediation: Add server-side session revocation or a short rotation strategy for high-value deployments.

### PS01-SEC-004 — Reset webhook destination validation
- Severity: Medium; status suspected configuration risk.
- Evidence: [server/index.js](../../server/index.js:18-22) accepts `RESET_MAIL_WEBHOOK` and sends without HTTPS or destination allowlist validation, but applies a ten-second timeout.
- Impact: Operator misconfiguration or compromised configuration could deliver reset links to an unintended endpoint.
- Remediation: Require HTTPS and validate host allowlists or signed configuration.

### PS01-SEC-005 — Document parser resource limits
- Severity: Medium; status suspected.
- Evidence: [server/documents.js](../../server/documents.js:8-26) allows 8 MB uploads and stores base64 content in memory, while PDF parsing has a 200-page limit but no explicit parser timeout or post-decompression size guard.
- Impact: CPU/memory exhaustion or slow processing is possible for adversarial or malformed documents.
- Remediation: Stream or size-limit stored content, enforce parser deadlines/workers and fuzz compressed/parser inputs.

### PS01-SEC-006 — Global MySQL write serialization
- Severity: Medium; status suspected performance risk.
- Evidence: [server/repository.js](../../server/repository.js:18-28) acquires `workspace_lock` for every write transaction.
- Impact: Concurrent writes across unrelated tenants may serialize and reduce throughput.
- Remediation: Remove the global application lock or replace it with tenant-scoped locking only when actual lost-update protection requires it.

### PS01-SEC-007 — Full-table authentication and dashboard reads
- Severity: Low/Medium; status suspected scalability risk.
- Evidence: [server/auth.js](../../server/auth.js:23,38,66) reads user/password-reset collections and scans rows; [server/workspace.js](../../server/workspace.js:32-65) fans out per tender and child record.
- Impact: Authentication and dashboard latency increase with user/tender/document volume.
- Remediation: Add indexed repository lookups and bounded dashboard queries.

### PS01-SEC-008 — Static health check
- Severity: Low; status confirmed.
- Evidence: [server/index.js](../../server/index.js:34) returns `ok` without database or pool validation.
- Impact: Load balancers may send traffic to a process whose database dependency is unavailable.
- Remediation: Add dependency-aware readiness and separate liveness checks.

### PS01-SEC-009 — Shutdown and logging
- Severity: Low; status confirmed.
- Evidence: [server/index.js](../../server/index.js:43,49-51) uses console logging and has no signal handlers or graceful pool shutdown.
- Impact: Interrupted deployments may cut active requests or lack structured operational evidence.
- Remediation: Add SIGTERM/SIGINT handlers, pool/HTTP-server drain and structured request logs.

### PS01-SEC-010 — Schema initialization strategy
- Severity: Low/Medium; status suspected.
- Evidence: [server/repository.js](../../server/repository.js:13-18) splits and executes the schema on every MySQL startup; [database/schema.sql](../../../database/schema.sql) has no migration version or rollback mechanism.
- Impact: Future schema evolution may be inconsistent or require manual intervention.
- Remediation: Introduce a migration runner with version history, forward-only and rollback policies.

### PS01-SEC-011 — MySQL test pool cleanup
- Severity: Low; status corrected test infrastructure.
- Evidence: [test/mysql.integration.test.js](../../test/mysql.integration.test.js:29-75) now closes direct pools and repository instances from `try/finally` blocks.
- Impact: Previously, assertion failures could retain handles; final cleanup removes that test-run defect.
- Remediation: Keep cleanup hooks on future integration tests and run the suite with failure injection if needed.

### Disproved or positive security controls
- Tenant isolation: cross-account tender read/delete tested at [test/workspace.test.js](../../test/workspace.test.js:36-53), and nested resources use `owned()` in [server/workspace.js](../../server/workspace.js:13-17).
- CSRF/Origin: [server/index.js](../../server/index.js:24-31) rejects cross-site mutation origins and cookies use `SameSite=Strict`.
- Local reset disclosure: [server/auth.js](../../server/auth.js:61-74) limits reset-token return data to non-production without a mail webhook.
- Password/reset: bcrypt cost 12 and reset tokens are SHA-256 digests with 30-minute expiry.

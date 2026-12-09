# Risk Register

| ID | Severity | Risk | Evidence | Mitigation / status |
|---|---|---|---|---|
| PS01-R1 | Low | MySQL behavior is verified only for a disposable 8.0.46 configuration | Official MySQL 8.0.46 integration suite passed | Validate production-like versions and configuration before production |
| PS01-R2 | Medium | Independent provenance unavailable | Lockfile integrity exists; registry publisher/CI evidence not collected | Manual dependency governance review |
| PS01-R3 | Medium | Document extraction is not guaranteed accurate | `server/aiService.js` is deterministic and advisory | Human verification remains required |
| PS01-R4 | Low | JSON storage is development-only | `server/repository.js` writes a local file and serializes in one process | Do not use for production or concurrent deployments |
| PS01-R5 | Low | Malformed document extraction may fail | Parser and 8 MB upload limits exist | Return parse failures cleanly; add fuzz/corpus tests later |
| PS01-R6 | Low | Browser suite is partial | No browser test framework is included | Browser verification checklist remains for full workflow coverage |
| PS01-R7 | Low | Lifecycle scripts were not executed | `npm ci --ignore-scripts` was used | Verify package behavior and provenance independently |
| PS01-R8 | Closed | OS print invocation/layout evidence was completed | Owner screenshots confirm Windows dialog; Playwright print media verifies the layout and hides controls | No PS-01 print implementation defect remains |
| PS01-SEC-001 | Medium | Production may silently use JSON storage | `server/index.js` and `server/repository.js` | Fail startup in production without `DATABASE_URL` |
| PS01-SEC-002 | Medium | `.env.example` can enable demo accounts in production | `DEMO_ENABLED=true` and production demo handling | Default demo access to false and validate boolean configuration |
| PS01-SEC-003 | Medium | Logout does not revoke a retained JWT | Cookie-only logout; eight-hour JWT expiry | Add server-side session revocation or shorter lifecycle |
| PS01-SEC-004 | Medium | Reset-mail endpoint may not be HTTPS/allowlisted | External webhook fetch has timeout but no scheme/destination validation | Require HTTPS and allowlist |
| PS01-SEC-005 | Medium | Document parser/resource exhaustion risk | 8 MB memory upload and parser without explicit timeout/decompression guard | Add parser deadlines and decompression/content limits |
| PS01-SEC-006 | Medium | Global MySQL write lock may serialize unrelated writes | `workspace_lock` row locked for every write | Rework locking if benchmark evidence identifies contention |
| PS01-SEC-007 | Low/Medium | User and dashboard reads do not scale well | Full collection scans and per-tender fan-out | Add indexed lookup and bounded queries |
| PS01-SEC-008 | Low | Health check does not verify dependencies | `/api/health` returns static status | Separate liveness/readiness |
| PS01-SEC-009 | Low | No graceful shutdown or structured logging | No signal handlers or structured logger | Add drain/structured logging |
| PS01-SEC-010 | Low/Medium | Schema initialization has no migration lifecycle | Startup executes schema repeatedly without version history | Add migration runner |
| PS01-SEC-011 | Low/Closed | MySQL test connections lacked assertion-failure `finally` coverage | PS-01 test cleanup now uses `try/finally` for repository and pool lifecycle | Re-run failure-injection cleanup verification in later milestone |

# Security Test Matrix

| Identifier | Area | Coverage |
|---|---|---|
| SEC-CFG-001 | Production config | Missing database and weak/unsafe JWT |
| SEC-CFG-002 | Production config | Demo and HTTPS webhook restrictions |
| SEC-AUTH-001 | Sessions/reset | Logout replay and reset invalidation |
| SEC-AUTH-002 | CSRF/Origin | Missing CSRF and attacker Origin rejection |
| SEC-AUTH-003 | Password validation | 72-byte boundary and login failure consistency |
| Existing workspace suite | Authorization/documents | Cross-account tender access and invalid upload |
| MySQL suite | Sessions/upgrade | Session persistence and PS-01-to-PS-02 upgrade |

The JSON suite skips MySQL-specific tests and reports them explicitly.

## Final PS-02 Verification Update — 2026-12-09

This update supersedes earlier test counts and readiness statements.

- JavaScript syntax validation: PASS.
- Final JSON suite: 43 tests, 37 passed, 6 MySQL-specific skips, 0 failures.
- Final targeted MySQL regression: 12 passed, 0 failures.
- Document security: 13 passed, including corrupted directory checksum rejection.
- Earlier full MySQL-enabled suite: 42 passed before the final corrections.
- Production build: PASS.
- Git working-tree diff check: PASS.
- Earlier dependency audit: zero reported vulnerabilities.
- Manual browser verification: 13 checks reported passed by the operator.

### Outstanding limitations

- Direct parser retry and timeout recovery regression coverage remains incomplete.
- Interrupted-upload resource lifecycle requires further verification and hardening.
- Document parser process isolation is not an operating-system security sandbox.
- Distributed rate limiting, production database TLS, migration governance,
  commercial licensing and external password-reset delivery remain unresolved.
- Manual browser verification is not independent automated acceptance evidence.

### Milestone disposition

Candidate for restricted independent PS-02 acceptance only.
Authorized scope remains local synthetic-data operation.
Public deployment, real customer data and commercial operation are not authorized.
PS-03 is the next milestone after independent acceptance.

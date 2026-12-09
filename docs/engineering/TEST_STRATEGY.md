# Test Strategy

## Existing automated tests

`npm.cmd test` uses Node's built-in test runner and the JSON development adapter.

Current coverage includes:

- Registration, login, logout, duplicate registration and password reset.
- Tender create/read/update/archive and cross-account ownership isolation.
- Document upload signatures and extraction.
- BOQ, compliance, risk, quotation and project workflows.
- Notifications and overdue task derivation.
- INR formatting and estimate tax order.
- React Router 7 route matching, direct memory navigation, history, parameters and queries.
- Zod 4 required, optional/default, email, password, date, numeric, enum and collection constraints.

## Browser verification performed

Using the shared browser page with JSON storage and synthetic accounts:

| Test | Result | Evidence |
|---|---|---|
| Registration and empty-dashboard redirect | PASS | Synthetic account `ps01-routing-browser@example.test` created |
| Invalid password | PASS | HTTP 401 and "Email or password is incorrect." displayed |
| Valid login and logout | PASS | Login reached `/`; logout returned `/login` |
| Protected direct navigation after logout | PASS | `/projects` redirected to `/login` |
| Tender create/edit/search/filter/archive | PASS | Synthetic tender persisted, search returned it, Won and Archived states persisted |
| BOQ add/edit/delete | PASS | `12 x 125 = 1500`; delete removed the row |
| Estimate totals/save/refresh | PASS | Saved 10/6/12/20 rates; total `2338.56` persisted |
| Compliance add/edit/readiness/refresh | PASS | Pending to Complete changed readiness 0% to 100% |
| Risk assessment/save/refresh | PASS | Saved Medium assessment survived refresh |
| Bid recommendation inputs/save/refresh | PASS | Saved 85/15/95 inputs and score 94/100 |
| Quotation save/preview/refresh | PASS | Approved status and `2338.56` total persisted |
| Safe document upload/analyze | PASS | TXT metadata and extracted analysis persisted |
| Invalid document upload | PASS | Fake PDF returned HTTP 415 and user-facing validation |
| Project create/edit/task/milestone refresh | PASS | Project, task and milestone records survived refresh |
| Notification read-state | PASS | Synthetic overdue task produced 1 unread alert; mark-all read persisted |
| Settings/profile save/refresh | PASS | Organization, alerts, name and organization persisted |
| Print quotation | PASS | Owner screenshots confirmed Windows print-dialog invocation. Playwright print-media emulation rendered the quotation, hid application/print controls, retained the table and all totals/terms, and produced a 45,074-byte sanitized screenshot. Chromium PDF protocol is unavailable in the integrated browser |
| Back/forward navigation | PASS in route unit test | Memory-router back/forward assertions |
| Invalid route direct navigation | PASS | `/no-such-route` rendered in-app 404 state |

No browser runtime exceptions were reported by the runtime-error collector. Expected invalid login and invalid upload network responses were observed.

The React Router regression test now imports route patterns from [shared/routes.js](../../shared/routes.js), which is also consumed by [src/App.jsx](../../src/App.jsx). It exercises public/protected route patterns, nested root matching, dynamic parameters, optional tender tabs, query navigation, direct memory navigation, back/forward and invalid routes. It does not execute `Guard` or assert rendered authentication state; authentication guards are verified through the real browser.

## MySQL verification

Verified against one authorized disposable Docker environment:

- Official image: `mysql@sha256:62fb722c78b24245ddff1796a0fcee4a49cc5b87e0aaaf20c92d1da9e0a2497b`
- Resolved server version: MySQL `8.0.46`
- Container: `projectsight-ps01-mysql`
- Database: `projectsight_ps01_test`
- Dedicated test user: `projectsight_ps01`
- Binding: `127.0.0.1:3307`
- Resource limits: `1` CPU and `1073741824` bytes (`1 GB`) memory
- Storage: dedicated named volume `projectsight-ps01-mysql-data`

Results:

- Complete suite with `TEST_DATABASE_URL`: 11 tests passed, 0 failed.
- Focused MySQL file: 5 tests passed, 0 failed.
- JSON suite with `TEST_DATABASE_URL` unset: 6 passed, 5 MySQL tests skipped, 0 failed.
- Existing authentication/workflow tests also ran through the MySQL adapter in the complete MySQL run.

Database-specific coverage includes connectivity, repeated schema initialization, close/reopen persistence, tender/project persistence, document persistence, unique email/tender-reference constraints, tender foreign-key restrictions, transaction rollback and financial/date/JSON round trips. JSON/MySQL parity passed for the tested fields.

All temporary credentials, the named container and the named volume were removed after verification. The existing `MySQL80` service was not stopped or modified.

## Regression-test quality

- Existing JSON assertions were not weakened; the suite is explicit about its adapter mode.
- `test/workspace.test.js` asserts cross-tenant tender read/delete isolation and password-reset single-use behavior.
- `test/migration.test.js` now imports [shared/routes.js](../../shared/routes.js), which is consumed by [src/App.jsx](../../src/App.jsx), instead of maintaining an independent route mirror.
- The route test verifies matching/navigation API behavior but does not execute `Guard`; browser evidence verifies the real guard and logout redirect.
- `test/mysql.integration.test.js` is skipped unless `TEST_DATABASE_URL` is configured. It cannot silently pass JSON adapter behavior because skip reasons are visible and MySQL-specific assertions require the URL.
- The focused MySQL suite uses unconditional `try/finally` cleanup for direct pools, close/reopen repositories, transaction/document repositories and JSON/MySQL parity repositories. Forced assertion or transaction failure still executes repository/pool closure.
- The MySQL run was isolated and synthetic; no real database was used.

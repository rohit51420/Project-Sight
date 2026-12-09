# ProjectSight Architecture

## Runtime

- React 18 single-page application built with Vite.
- React Router 7.18.7 provides browser routing.
- Express 5 API serves `/api` routes and, in production, the Vite build from `dist/`.
- JSON file storage is the default development adapter. It writes `.data/store.json`.
- MySQL 8 is supported through `DATABASE_URL` and `database/schema.sql`.

## Frontend

- `src/main.jsx` installs `BrowserRouter` and the session provider.
- `src/App.jsx` defines public authentication routes and protected workspace routes.
- `src/services.jsx` owns Axios API access and session/workspace loading.
- `src/pages/` contains dashboard, tender, commercial, document, project and account screens.
- `shared/domain.js` and `shared/forms.js` define shared enums, calculations and form schemas.

## Backend

- `server/index.js` creates the app, API middleware, authentication protection and error handling.
- `server/auth.js` handles registration, login, demo access, logout, profile and password reset.
- `server/workspace.js` exposes tender, document, BOQ, compliance, risk, quotation and project endpoints.
- `server/repository.js` selects the JSON or MySQL adapter.
- `server/sqlStore.js` projects entity objects onto parameterized MySQL SQL.
- `server/documents.js` validates and extracts PDF/DOC/DOCX/TXT content.
- `server/aiService.js` provides deterministic extraction and advisory risk/bid calculations.
- `server/validation.js` contains Zod validation schemas.

## Storage and tenancy

All business resources are partitioned by the authenticated user through parent ownership. Tender child records use tender ownership; project and child project records use project/tender ownership. SQL foreign keys and uniqueness constraints enforce parts of the model.

The JSON adapter is intended for single-process development and is not a MySQL compatibility test.

## Production configuration caveat

Production startup validates JWT secret length but does not currently require `DATABASE_URL`. An absent database URL activates the JSON adapter. Deployment configuration must therefore prevent fallback; this is an unresolved deployment-hardening risk, not a confirmed unauthorized-access defect.

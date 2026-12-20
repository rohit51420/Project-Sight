# Security Model

## Trust boundaries

- Browser to Express API.
- Authenticated user to tenant-owned resources.
- JSON/MySQL adapters to the application.
- API process to reset-mail webhook.
- API process to document parser child process.

## Protected assets

- Password hashes.
- JWT signing secret.
- Session identifiers and revocation state.
- Password-reset tokens.
- Tenant tender, project, document and commercial records.
- Upload content and extracted text.

## Threat model

The model covers unauthenticated request abuse, stolen or replayed sessions, cross-account access, reset-token reuse, malicious documents, webhook misconfiguration and demo-account exhaustion.

## Security invariants

- Production requires MySQL and a strong JWT secret.
- Production cannot enable demo accounts.
- Mutations require trusted Origin and matching CSRF cookie/header values.
- Every protected resource is resolved under the authenticated user.
- Logout and password reset revoke server-side sessions.
- Reset tokens are random, hashed, expiring and single-use.
- Document parsing runs in a bounded child process with a ten-second timeout.
- Logs contain event identifiers and sanitized fields, not passwords or reset tokens.

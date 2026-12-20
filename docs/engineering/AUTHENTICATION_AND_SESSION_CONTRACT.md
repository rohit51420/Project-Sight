# Authentication and Session Contract

## Password validation

Passwords require at least eight characters and no more than 72 UTF-8 bytes. Registration, login and reset use the same byte-length rule. Passwords are hashed with bcrypt cost 12 and never returned.

## Session lifecycle

The session cookie contains a JWT with user subject, user-version and server session identifier claims. Server-side `sessions` rows bind the session to the user and expiry. Logout removes the current session. Password reset removes every session for the user.

## Cookie policy

- HTTP-only session cookie.
- HTTP-only password/session cookie clear attributes match.
- `SameSite=Strict`.
- Secure cookie flag in production.
- CSRF cookie is readable by the same-origin frontend and uses `SameSite=Strict`.
- Path `/`.

## Expiry and revocation

JWT and server-session expiry is eight hours. Revoked, expired or malformed sessions return 401. Server restart invalidates sessions when it uses a random local signing secret.

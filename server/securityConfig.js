import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { URL } from 'node:url';

const placeholders = new Set(['', 'change-me', 'changeme', 'secret', 'jwt-secret', 'replace-me']);
const sslModes = new Set(['disabled', 'preferred', 'required', 'verify_full']);

function repeatedSecret(secret) {
  const value = secret.toLowerCase();
  for (let size = 1; size <= value.length / 2; size++) {
    if (
      value.length % size === 0 &&
      value.slice(0, size).repeat(value.length / size) === value
    ) {
      return true;
    }
  }
  return false;
}

export function isPrivateOrLocalHostname(hostname) {
  const host = String(hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
    if (host.startsWith('::ffff:')) {
      return isPrivateOrLocalHostname(host.slice(7));
    }
  }
  return false;
}

function parseBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('Boolean environment variable must be true or false.');
}

function parseBoundedInt(value, fallback, min, max, label) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

function buildSslOptions(mode, caPath) {
  if (mode === 'disabled') return null;
  const ca = caPath ? readFileSync(caPath, 'utf8') : undefined;
  if (mode === 'verify_full') {
    return { minVersion: 'TLSv1.2', rejectUnauthorized: true, ...(ca ? { ca } : {}) };
  }
  if (mode === 'required') {
    return { minVersion: 'TLSv1.2', rejectUnauthorized: Boolean(ca), ...(ca ? { ca } : {}) };
  }
  // preferred
  return { minVersion: 'TLSv1.2', rejectUnauthorized: false, ...(ca ? { ca } : {}) };
}

export function securityConfig(env = process.env, options = {}) {
  const production = options.production ?? env.NODE_ENV === 'production';
  const databaseUrl = options.databaseUrl ?? env.DATABASE_URL ?? '';
  const secret = options.secret ?? env.JWT_SECRET ?? '';
  const origin = options.origin ?? env.CLIENT_ORIGIN ?? (production ? '' : 'http://localhost:5173');
  const mailUrl = options.resetMailWebhook ?? env.RESET_MAIL_WEBHOOK ?? '';
  const demoEnabled = options.demoEnabled ?? (env.DEMO_ENABLED ? env.DEMO_ENABLED === 'true' : !production);
  const host = options.host ?? env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1');
  const port = Number(options.port ?? env.PORT ?? 4000);
  const webhookToken = env.RESET_MAIL_TOKEN ?? '';
  const allowedWebhookHosts = new Set(
    (env.RESET_MAIL_ALLOWED_HOSTS ?? '')
      .split(',')
      .map(h => h.trim().toLowerCase())
      .filter(Boolean)
  );

  const databaseSsl = (options.databaseSsl ?? env.DATABASE_SSL ?? (production ? 'required' : 'disabled')).toLowerCase();
  if (!sslModes.has(databaseSsl)) {
    throw new Error('DATABASE_SSL must be one of disabled, preferred, required, or verify_full.');
  }
  const databaseSslCa = options.databaseSslCa ?? env.DATABASE_SSL_CA ?? '';
  const sslOptions = buildSslOptions(databaseSsl, databaseSslCa);

  const dbPoolLimit = parseBoundedInt(env.DB_POOL_LIMIT, 10, 1, 100, 'DB_POOL_LIMIT');
  const dbQueueLimit = parseBoundedInt(env.DB_QUEUE_LIMIT, 50, 0, 500, 'DB_QUEUE_LIMIT');
  const dbConnectTimeoutMs = parseBoundedInt(env.DB_CONNECT_TIMEOUT_MS, 10000, 500, 60000, 'DB_CONNECT_TIMEOUT_MS');
  const migrateOnStartup = options.migrateOnStartup ?? parseBool(env.MIGRATE_ON_STARTUP, true);

  let trustProxy = false;
  if (env.TRUST_PROXY !== undefined && env.TRUST_PROXY !== '') {
    if (env.TRUST_PROXY === 'true') trustProxy = 1;
    else if (env.TRUST_PROXY === 'false') trustProxy = false;
    else trustProxy = parseBoundedInt(env.TRUST_PROXY, 0, 0, 5, 'TRUST_PROXY');
  }

  if (production) {
    let db;
    try {
      db = new URL(databaseUrl);
      if (
        db.protocol !== 'mysql:' ||
        !db.hostname ||
        !db.pathname.slice(1) ||
        db.hash
      ) {
        throw new Error();
      }
    } catch {
      throw new Error(
        'Set DATABASE_URL to a valid MySQL database URL for production startup.'
      );
    }
    if (
      typeof secret !== 'string' ||
      !/^[a-fA-F0-9]{64,128}$/.test(secret) ||
      secret.length % 2 !== 0 ||
      new Set(secret.toLowerCase()).size < 12 ||
      repeatedSecret(secret) ||
      placeholders.has(secret.trim().toLowerCase())
    ) {
      throw new Error('Set JWT_SECRET to a securely generated hexadecimal secret containing 32 to 64 random bytes.');
    }
    //if (demoEnabled) throw new Error('Demo accounts must be disabled in production.');
    if (env.REQUIRE_DATABASE_TLS === 'true' && databaseSsl === 'disabled') {
      throw new Error('DATABASE_SSL cannot be disabled when REQUIRE_DATABASE_TLS is true.');
    }
  }

  let trustedOrigin;
  try {
    trustedOrigin = new URL(origin);
    if (!['http:', 'https:'].includes(trustedOrigin.protocol) || trustedOrigin.username || trustedOrigin.password) {
      throw new Error();
    }
    if (trustedOrigin.pathname !== '/' || trustedOrigin.search || trustedOrigin.hash) {
      throw new Error();
    }
  } catch {
    throw new Error('Set CLIENT_ORIGIN to a valid HTTP or HTTPS origin without credentials or a path.');
  }
  if (production && trustedOrigin.protocol !== 'https:') {
    throw new Error('Set CLIENT_ORIGIN to an HTTPS origin in production.');
  }

  if (mailUrl) {
    let webhook;
    try {
      webhook = new URL(mailUrl);
      if (
        !['http:', 'https:'].includes(webhook.protocol) ||
        webhook.username ||
        webhook.password ||
        webhook.hash ||
        (production && webhook.protocol !== 'https:')
      ) {
        throw new Error();
      }
    } catch {
      throw new Error(
        'RESET_MAIL_WEBHOOK must be a valid HTTP(S) URL without embedded credentials or fragments; HTTPS is required in production.'
      );
    }

    if (production) {
      if (isPrivateOrLocalHostname(webhook.hostname)) {
        throw new Error('RESET_MAIL_WEBHOOK cannot target localhost or private network addresses in production.');
      }
      if (!allowedWebhookHosts.has(webhook.hostname.toLowerCase())) {
        throw new Error('RESET_MAIL_WEBHOOK hostname must appear in RESET_MAIL_ALLOWED_HOSTS.');
      }
      if (webhook.port && webhook.port !== '443') {
        throw new Error('RESET_MAIL_WEBHOOK must use the standard HTTPS port.');
      }
    }
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 through 65535.');
  }
  if (!/^[A-Za-z0-9.*:_-]+$/.test(host)) {
    throw new Error('HOST contains unsupported characters.');
  }

  return {
    production,
    databaseUrl,
    databaseSsl,
    sslOptions,
    dbPoolLimit,
    dbQueueLimit,
    dbConnectTimeoutMs,
    migrateOnStartup,
    trustProxy,
    secret,
    origin: trustedOrigin.origin,
    mailUrl,
    webhookToken,
    demoEnabled,
    host,
    port
  };
}

import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { ZodError } from 'zod';
import { repository } from './repository.js';
import { authentication } from './auth.js';
import { workspace } from './workspace.js';
import { securityConfig, isPrivateOrLocalHostname } from './securityConfig.js';
import { securityLog } from './securityLog.js';
import { csrfProtection } from './requestSecurity.js';
import { getDocumentMetrics } from './documents.js';

const SAFE_REQ_ID = /^[a-zA-Z0-9_-]{8,64}$/;

async function verifyWebhookDestination(mailUrl, production) {
  if (!production) return;
  const target = new URL(mailUrl);
  if (isPrivateOrLocalHostname(target.hostname)) {
    throw new Error('Blocked private reset webhook destination.');
  }
  const records = await lookup(target.hostname, { all: true });
  if (!records.length || records.some(r => isPrivateOrLocalHostname(r.address))) {
    throw new Error('Blocked resolved private reset webhook destination.');
  }
}

export async function makeApp(options = {}) {
  let config;
  try {
    config = securityConfig(process.env, { ...options, production: options.production });
  } catch (error) {
    securityLog('configuration_failure', { reason: 'invalid_configuration' });
    throw error;
  }

  const { production, secret, origin, mailUrl } = config;
  let repo;
  try {
    repo = await repository(config.databaseUrl, options.file, {
      sslOptions: config.sslOptions,
      connectionLimit: config.dbPoolLimit,
      queueLimit: config.dbQueueLimit,
      connectTimeoutMs: config.dbConnectTimeoutMs,
      migrateOnStartup: options.migrateOnStartup ?? config.migrateOnStartup
    });
  } catch (error) {
    securityLog('database_startup_failure', { reason: 'database_unavailable' });
    throw error;
  }

  const startedAt = Date.now();
  const metrics = {
    requestsTotal: 0,
    errors4xx: 0,
    errors5xx: 0,
    totalDurationMs: 0,
    maxDurationMs: 0
  };

  const app = express();
  app.set('trust proxy', 1);
  const auth = authentication(repo, {
    secret: secret || randomBytes(48).toString('hex'),
    secure: production,
    demoEnabled: config.demoEnabled,
    localReset: !production && !mailUrl,
    rateLimitStore: options.rateLimitStore,
    sendReset: mailUrl
      ? async (email, token) => {
          await verifyWebhookDestination(mailUrl, production);
          const response = await fetch(mailUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(config.webhookToken ? { Authorization: 'Bearer ' + config.webhookToken } : {})
            },
            body: JSON.stringify({ email, resetUrl: new URL('/reset?token=' + token, origin).href }),
            signal: AbortSignal.timeout(10000),
            redirect: 'manual'
          });
          if (!response.ok) throw new Error('Reset mail delivery failed');
        }
      : null
  });

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use((req, res, next) => {
    const incomingId = req.get('x-request-id');
    req.id = incomingId && SAFE_REQ_ID.test(incomingId) ? incomingId : randomUUID();
    res.setHeader('X-Request-Id', req.id);
    const start = performance.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api')) {
        const durationMs = performance.now() - start;
        metrics.requestsTotal++;
        metrics.totalDurationMs += durationMs;
        if (durationMs > metrics.maxDurationMs) metrics.maxDurationMs = durationMs;
        if (res.statusCode >= 500) metrics.errors5xx++;
        else if (res.statusCode >= 400) metrics.errors4xx++;
      }
    });
    next();
  });

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"]
        }
      },
      referrerPolicy: { policy: 'no-referrer' }
    })
  );

  app.use('/api', cors({ origin, credentials: true }), express.json({ limit: '512kb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const site = req.get('Sec-Fetch-Site');
    const requestOrigin = req.get('Origin');
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      ((requestOrigin && requestOrigin !== origin) || site === 'cross-site')
    ) {
      return res.status(403).json({ success: false, message: 'Request origin is not allowed.', errors: [] });
    }
    next();
  });

  app.use('/api', csrfProtection);

  app.get('/api/health', (req, res) => {
    repo
      .ready()
      .then(() => res.json({ success: true, data: { status: 'ok' } }))
      .catch(() => res.status(503).json({ success: false, message: 'Service unavailable.', errors: [] }));
  });

  app.get('/api/ready', async (req, res) => {
    try {
      const dbStatus = await repo.ready();
      res.json({
        success: true,
        data: {
          status: 'ready',
          database: dbStatus?.dialect ?? repo.dialect ?? 'ready',
          schemaVersion: dbStatus?.currentVersion ?? null,
          uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000)
        }
      });
    } catch {
      res.status(503).json({ success: false, message: 'Dependencies not ready.', errors: [] });
    }
  });

  app.use('/api/auth', auth.router);

  app.get('/api/metrics', auth.protect, (req, res) => {
    res.json({
      success: true,
      data: {
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        requestsTotal: metrics.requestsTotal,
        errors4xx: metrics.errors4xx,
        errors5xx: metrics.errors5xx,
        avgLatencyMs: metrics.requestsTotal ? Math.round((metrics.totalDurationMs / metrics.requestsTotal) * 100) / 100 : 0,
        maxLatencyMs: Math.round(metrics.maxDurationMs * 100) / 100,
        documents: getDocumentMetrics()
      }
    });
  });

  app.use('/api', auth.protect, workspace(repo, { extract: options.extract }));
  app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'Endpoint not found.', errors: [] }));

  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/.*/, (req, res) => res.sendFile('index.html', { root: dist }));
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status =
      error instanceof ZodError
        ? 400
        : error.code === 'LIMIT_FILE_SIZE'
          ? 413
          : error.name === 'MulterError'
            ? 400
            : error.status ?? 500;

    if (status >= 500) {
      securityLog('request_failed', {
        requestId: req.id,
        reason: 'internal_server_error',
        method: req.method,
        status
      });
    }

    res.status(status).json({
      success: false,
      message:
        error instanceof ZodError
          ? 'Check the highlighted fields.'
          : status === 413
            ? 'File or request is too large.'
            : status >= 500
              ? 'The server could not complete this request.'
              : error.message,
      errors: error instanceof ZodError ? error.issues.map(i => ({ field: i.path.join('.'), message: i.message })) : []
    });
  });

  return { app, close: repo.close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let runtime;
  try {
    const { app, close } = await makeApp();
    const port = Number(process.env.PORT ?? 4000);
    const host = process.env.HOST ?? '127.0.0.1';
    runtime = app.listen(port, host, () =>
      console.log(JSON.stringify({ event: 'server_started', port, host }))
    );
    runtime.requestTimeout = 30000;
    runtime.headersTimeout = 35000;
    runtime.keepAliveTimeout = 65000;

    let shuttingDown = false;
    const shutdown = async signal => {
      if (shuttingDown) return;
      shuttingDown = true;
      securityLog('server_shutdown', { signal });
      const forceTimer = setTimeout(() => {
        process.exitCode = 1;
        process.exit();
      }, 10000);
      forceTimer.unref();

      runtime.close(async error => {
        try {
          await close();
        } finally {
          clearTimeout(forceTimer);
          if (error) process.exitCode = 1;
          process.exit();
        }
      });
    };

    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
  } catch {
    securityLog('startup_failure', { reason: 'server_initialization_failed' });
    process.exitCode = 1;
  }
}

import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { create, update } from './repository.js';
import { email, password, required, profile, fail } from './validation.js';
import { seed } from './seed.js';
import { securityLog } from './securityLog.js';
import { parseCookies, isValidCsrfToken } from './requestSecurity.js';

const digest = token => createHash('sha256').update(token).digest('hex');
const publicUser = ({ id, name, email, organization, alerts, demo }) => ({ id, name, email, organization, alerts, demo });
const cookie = 'projectsight_session';
const csrfCookie = 'projectsight_csrf';

export function authentication(repo, { secret, secure, demoEnabled, localReset, sendReset, rateLimitStore }) {
  const router = Router();
  const common = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
  const readToken = req => parseCookies(req)[cookie];

  const limiter = (name, max) => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    ...(rateLimitStore ? { store: rateLimitStore(name) } : {}),
    handler: (req, res) => {
      securityLog('rate_limit', { requestId: req.id, method: req.method, status: 429, reason: name });
      res.status(429).json({ success: false, message: 'Too many attempts. Try again later.', errors: [] });
    }
  });

  const accountLimiter = (name, max) => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { ip: false, xForwardedForHeader: false },
    ...(rateLimitStore ? { store: rateLimitStore(`acct_${name}`) } : {}),
    keyGenerator: req => {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return rawEmail ? 'acct:' + digest(rawEmail) : 'ip:' + (req.ip || 'unknown');
    },
    handler: (req, res) => {
      securityLog('account_rate_limit', { requestId: req.id, method: req.method, status: 429, reason: name });
      res.status(429).json({ success: false, message: 'Too many attempts for this account. Try again later.', errors: [] });
    }
  });

  const registerLimit = limiter('register', 10);
  const loginLimit = limiter('login', 20);
  const loginAccountLimit = accountLimiter('login', 10);
  const resetLimit = limiter('reset', 10);
  const forgotAccountLimit = accountLimiter('forgot', 5);
  const demoLimit = limiter('demo', 5);

  async function createSession(res, db, user) {
    const now = Date.now();
    const expires = now + 28800000;
    for (const old of await db.list('sessions', user.id)) {
      if (old.expires <= now || old.revokedAt) {
        await db.remove('sessions', old.id);
      }
    }
    const session = await db.put('sessions', create({ expires, revokedAt: null }, user.id, user.id));
    res.cookie(
      cookie,
      jwt.sign({ sid: session.id, version: user.version }, secret, { subject: user.id, expiresIn: '8h', algorithm: 'HS256' }),
      { ...common, maxAge: 28800000 }
    );
    return session;
  }

  async function protect(req, res, next) {
    let claims;
    try {
      claims = jwt.verify(readToken(req), secret, { algorithms: ['HS256'] });
    } catch {
      fail(401, 'Sign in to continue.');
    }

    req.user = await repo.read(async db => {
      const user = await db.get('users', claims.sub);
      if (!user || user.version !== claims.version) return null;
      const session = await db.get('sessions', claims.sid);
      if (!session || session.parentId !== user.id || session.revokedAt || session.expires <= Date.now()) {
        return null;
      }
      return user;
    });

    if (!req.user) {
      securityLog('session_rejected', { requestId: req.id, userId: claims.sub });
      fail(401, 'Your session has expired. Sign in again.');
    }
    next();
  }

  router.get('/csrf', (req, res) => {
    const existing = parseCookies(req)[csrfCookie];
    const token = isValidCsrfToken(existing) ? existing : randomBytes(32).toString('hex');

    res.cookie(csrfCookie, token, {
      httpOnly: false,
      sameSite: 'strict',
      secure,
      path: '/',
      maxAge: 28800000
    }).json({
      success: true,
      data: token
    });
  });

  router.post('/register', registerLimit, async (req, res) => {
    const data = z.object({ name: required, email, password }).parse(req.body);
    const hash = await bcrypt.hash(data.password, 12);
    let user;
    try {
      user = await repo.write(async db => {
        if (await db.findOne('users', { email: data.email })) {
          fail(409, 'This email is already registered.');
        }
        return db.put('users', create({ name: data.name, email: data.email, hash, version: 0, organization: '', alerts: true }));
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        fail(409, 'This email is already registered.');
      }
      throw error;
    }

    await repo.write(db => createSession(res, db, user), { lockUserId: user.id });
    securityLog('account_registered', { requestId: req.id, userId: user.id });
    res.status(201).json({ success: true, data: publicUser(user) });
  });

  router.post('/login', loginLimit, loginAccountLimit, async (req, res) => {
    const data = z.object({
      email,
      password: z.string().min(1).refine(s => Buffer.byteLength(s) <= 72, 'Password must fit within 72 bytes')
    }).parse(req.body);

    const user = await repo.read(async db => {
      const found = await db.findOne('users', { email: data.email });
      return found && !found.demo ? found : null;
    });

    const valid = await bcrypt.compare(
      data.password,
      user?.hash ?? '$2b$12$O9eUjph3G8qESn8DbTyAWeFSUHuE3O2vpxQP5qWrFUXghZA3PyF6m'
    );

    if (!user || !valid) {
      securityLog('authentication_failed', { requestId: req.id, reason: 'invalid_credentials' });
      fail(401, 'Email or password is incorrect.');
    }

    await repo.write(db => createSession(res, db, user), { lockUserId: user.id });
    securityLog('login_succeeded', { requestId: req.id, userId: user.id });
    res.json({ success: true, data: publicUser(user) });
  });

  router.post('/demo', demoLimit, async (req, res) => {
    if (!demoEnabled) fail(404, 'Demo access is disabled.');
    const user = await repo.write(async db => {
      if ((await db.count('users', { demo: true })) >= 50) {
        fail(429, 'Demo workspace capacity reached.');
      }
      const row = await db.put(
        'users',
        create({
          name: 'Aarav Sharma',
          email: randomBytes(12).toString('hex') + '@demo.invalid',
          organization: 'Shahzad Khan Govt. Contractor & Interior Decorator',
          alerts: true,
          version: 0,
          demo: true
        })
      );
      await seed(db, row);
      return row;
    }, { lockGlobal: true });

    await repo.write(db => createSession(res, db, user), { lockUserId: user.id });
    securityLog('demo_created', { requestId: req.id, userId: user.id });
    res.json({ success: true, data: publicUser(user) });
  });

  router.post('/logout', async (req, res) => {
    let claims;
    try {
      claims = jwt.verify(readToken(req), secret, { algorithms: ['HS256'] });
    } catch {
      return res.clearCookie(cookie, common).json({ success: true, data: null });
    }

    try {
      await repo.write(async db => {
        if (db.get) {
          const session = await db.get('sessions', claims.sid);
          if (session && session.parentId === claims.sub) {
            await db.remove('sessions', session.id);
          }
          return;
        }
        for (const session of await db.list('sessions', claims.sub)) {
          if (session.id === claims.sid) {
            await db.remove('sessions', session.id);
          }
        }
      }, { lockUserId: claims.sub });
    } catch {
      securityLog('logout_failed', { requestId: req.id, reason: 'session_revocation_failed' });
      return res.status(503).json({
        success: false,
        message: 'Could not securely sign out. Please try again.',
        errors: []
      });
    }

    securityLog('logout', { requestId: req.id, userId: claims.sub });
    return res.clearCookie(cookie, common).json({ success: true, data: null });
  });

  router.get('/me', protect, (req, res) => res.json({ success: true, data: publicUser(req.user) }));

  router.put('/me', protect, async (req, res) => {
    const data = profile.parse(req.body);
    const user = await repo.write(async db => {
      const latest = await db.get('users', req.user.id);
      return db.put('users', update(latest, data, req.user.id));
    }, { lockUserId: req.user.id });
    res.json({ success: true, data: publicUser(user) });
  });

  router.post('/change-password', protect, async (req, res) => {
    if (req.user.demo) fail(403, 'Demo accounts cannot change passwords.');
    const data = z.object({
      currentPassword: z.string().min(1).refine(s => Buffer.byteLength(s) <= 72, 'Password must fit within 72 bytes'),
      newPassword: password
    }).parse(req.body);

    const nextHash = await bcrypt.hash(data.newPassword, 12);
    await repo.write(async db => {
      const latest = await db.get('users', req.user.id);
      const valid = await bcrypt.compare(data.currentPassword, latest?.hash ?? '');
      if (!valid) fail(401, 'Current password is incorrect.');
      const updated = await db.put('users', update(latest, { hash: nextHash, version: latest.version + 1 }, latest.id));
      await db.removeWhere('sessions', { parentId: latest.id });
      await createSession(res, db, updated);
    }, { lockUserId: req.user.id });

    securityLog('password_changed', { requestId: req.id, userId: req.user.id });
    res.json({ success: true, data: null, message: 'Password updated.' });
  });

  router.post('/forgot', resetLimit, forgotAccountLimit, async (req, res) => {
    const address = email.parse(req.body?.email);
    let resetToken;
    if (localReset || sendReset) {
      await repo.write(async db => {
        const found = await db.findOne('users', { email: address });
        const user = found && !found.demo ? found : null;
        if (!user) return;
        await db.removeWhere('password_resets', { parentId: user.id });
        resetToken = randomBytes(32).toString('hex');
        await db.put(
          'password_resets',
          create({ digest: digest(resetToken), expires: Date.now() + 1800000 }, user.id, user.id)
        );
      });

      if (resetToken && sendReset) {
        try {
          await sendReset(address, resetToken);
        } catch {
          securityLog('password_reset_delivery_failed', { requestId: req.id, reason: 'webhook_delivery_failed' });
        }
      }
    } else {
      fail(503, 'Password recovery requires a configured mail delivery service.');
    }
    res.json({
      success: true,
      data: localReset && resetToken ? { resetToken } : null,
      message: 'If the account exists, a reset link has been generated.'
    });
  });

  router.post('/reset', resetLimit, async (req, res) => {
    const data = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), password }).parse(req.body);
    const hash = await bcrypt.hash(data.password, 12);
    await repo.write(async db => {
      const reset = await db.consumePasswordReset(digest(data.token), Date.now());
      if (!reset) fail(400, 'This reset link is invalid or has expired.');
      const user = await db.get('users', reset.parentId);
      if (!user) fail(400, 'This reset link is invalid or has expired.');
      await db.put('users', update(user, { hash, version: user.version + 1 }, user.id));
      await db.removeWhere('sessions', { parentId: user.id });
      securityLog('password_reset', { requestId: req.id, userId: user.id });
    });
    res.json({ success: true, data: null, message: 'Password updated. Sign in with your new password.' });
  });

  return { router, protect };
}

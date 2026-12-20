import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import express from 'express';
import jwt from 'jsonwebtoken';
import { makeApp } from '../server/index.js';
import { securityConfig } from '../server/securityConfig.js';
import { document, extract, limitUploads, runUpload } from '../server/documents.js';
import { create, repository } from '../server/repository.js';

function makeClient(base) {
  let cookie = '', csrfCookie = '', csrf = '';
  return async (method, path, body, expected = 200) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !csrf) {
      const r = await fetch(base + '/api/auth/csrf', { headers: cookie ? { Cookie: cookie } : {} });
      const sc = r.headers.get('set-cookie');
      if (sc) csrfCookie = sc.split(';')[0];
      csrf = (await r.json()).data;
    }
    const res = await fetch(base + '/api' + path, {
      method,
      headers: {
        ...(cookie || csrfCookie ? { Cookie: [cookie, csrfCookie].filter(Boolean).join('; ') } : {}),
        ...(csrf && method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
        ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {})
      },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body)
    });
    for (const sc of res.headers.getSetCookie()) {
      if (sc.startsWith('projectsight_session=')) cookie = sc.split(';')[0];
    }
    const payload = await res.json();
    assert.equal(res.status, expected, JSON.stringify(payload));
    return payload;
  };
}

test('SEC-PS03-CFG-001 production SSRF webhook hosts and DB SSL validation', () => {
  const prod = {
    NODE_ENV: 'production',
    DATABASE_URL: 'mysql://app:pass@db.example.test:3306/projectsight',
    JWT_SECRET: randomBytes(32).toString('hex'),
    CLIENT_ORIGIN: 'https://app.example.test',
    DEMO_ENABLED: 'false'
  };

  for (const host of ['127.0.0.1', 'localhost', '10.0.0.5', '192.168.1.10', '169.254.169.254', '172.16.0.2', '[::1]']) {
    assert.throws(
      () =>
        securityConfig({
          ...prod,
          RESET_MAIL_WEBHOOK: `https://${host}/hook`,
          RESET_MAIL_ALLOWED_HOSTS: host.replace(/^\[|\]$/g, '')
        }),
      /localhost or private/i
    );
  }

  assert.equal(securityConfig(prod).databaseSsl, 'required');
  assert.throws(() => securityConfig({ ...prod, DATABASE_SSL: 'bogus' }), /DATABASE_SSL/);
  assert.throws(
    () => securityConfig({ ...prod, DATABASE_SSL: 'disabled', REQUIRE_DATABASE_TLS: 'true' }),
    /REQUIRE_DATABASE_TLS/
  );
  assert.throws(() => securityConfig({ ...prod, DB_POOL_LIMIT: '0' }), /DB_POOL_LIMIT/);
});

test('SEC-PS03-DOC-001 parser timeout kills child worker and recovers capacity', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'projectsight-worker-timeout-'));
  const hangingWorker = join(folder, 'hangWorker.mjs');
  await writeFile(
    hangingWorker,
    "process.on('message', () => { setTimeout(() => {}, 60000); });\n",
    'utf8'
  );

  try {
    const doc = document({ originalname: 'fixture.txt', buffer: Buffer.from('Tender title: Timeout test') });
    await assert.rejects(
      extract(doc, { workerUrl: pathToFileURL(hangingWorker), timeoutMs: 120 }),
      err => err.status === 504
    );

    // Parser concurrency slot must recover immediately for normal work
    const ok = await extract(doc);
    assert.equal(ok, 'Tender title: Timeout test');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SEC-PS03-DOC-002 parser transient 504/503 preserves prior analysis, handles 409 conflicts, and recovers stale processing', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'projectsight-doc-recovery-'));
  const dbFile = join(folder, 'store.json');
  let mode = 'ok';
  let slowRelease;

  const stubExtract = async () => {
    if (mode === '504') {
      throw Object.assign(new Error('Timeout'), { status: 504 });
    }
    if (mode === '503') {
      throw Object.assign(new Error('Unavailable'), { status: 503 });
    }
    if (mode === 'slow') {
      return new Promise(resolve => {
        slowRelease = () => resolve('Tender title: Updated after concurrency\nAuthority: Works Board\nScope: Civil work');
      });
    }
    return 'Tender title: Lifecycle Test\nAuthority: Civic Division\nDeadline: 2027-06-15\nScope: Complete fit-out.';
  };

  let runtime, server;
  try {
    runtime = await makeApp({
      databaseUrl: '',
      file: dbFile,
      production: false,
      demoEnabled: false,
      secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      origin: 'http://localhost:5173',
      resetMailWebhook: '',
      extract: stubExtract
    });
    server = createServer(runtime.app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const api = makeClient(base);

    await api('POST', '/auth/register', { name: 'Doc Owner', email: `doc-${randomUUID()}@example.test`, password: 'doc-password-882' }, 201);
    const tender = (await api('POST', '/tenders', {
      reference: 'REC-001',
      title: 'Recovery Tender',
      authority: 'Civic Division',
      location: 'Delhi',
      value: 500000,
      deadline: '2027-06-15',
      type: 'Government',
      status: 'Draft'
    }, 201)).data;

    const fd = new FormData();
    fd.append('file', new Blob(['Tender title: Lifecycle Test\nAuthority: Civic Division\nScope: Fit-out']), 'brief.txt');
    const doc = (await api('POST', `/tenders/${tender.id}/documents`, fd, 201)).data;

    // 1. Initial successful analysis
    const first = (await api('POST', `/tenders/${tender.id}/documents/${doc.id}/analyze`)).data;
    assert.equal(first.status, 'Analyzed');
    assert.equal(first.analysis.summary.Title, 'Lifecycle Test');

    // 2. Transient 504 timeout preserves prior analysis
    mode = '504';
    await api('POST', `/tenders/${tender.id}/documents/${doc.id}/analyze`, undefined, 504);
    const after504 = (await api('GET', `/tenders/${tender.id}/documents/${doc.id}`)).data;
    assert.equal(after504.status, 'Analyzed');
    assert.equal(after504.analysis.summary.Title, 'Lifecycle Test');

    // 3. Transient 503 unavailability preserves prior analysis
    mode = '503';
    await api('POST', `/tenders/${tender.id}/documents/${doc.id}/analyze`, undefined, 503);
    const after503 = (await api('GET', `/tenders/${tender.id}/documents/${doc.id}`)).data;
    assert.equal(after503.status, 'Analyzed');
    assert.equal(after503.analysis.summary.Title, 'Lifecycle Test');

    // 4. Concurrent analyze while actively Processing returns 409
    mode = 'slow';
    const inFlight = api('POST', `/tenders/${tender.id}/documents/${doc.id}/analyze`);
    // Wait a tick for the request to transition status to Processing
    await new Promise(r => setTimeout(r, 40));
    await api('POST', `/tenders/${tender.id}/documents/${doc.id}/analyze`, undefined, 409);
    slowRelease();
    const slowDone = (await inFlight).data;
    assert.equal(slowDone.status, 'Analyzed');
    assert.equal(slowDone.analysis.summary.Title, 'Updated after concurrency');

    // 5. Stale Processing recovery (> 5 minutes old)
    await server.close();
    await runtime.close();

    const rawRepo = await repository('', dbFile);
    await rawRepo.write(async db => {
      const row = await db.get('tender_documents', doc.id);
      await db.put('tender_documents', {
        ...row,
        status: 'Processing',
        updatedAt: new Date(Date.now() - 360000).toISOString()
      });
    });
    await rawRepo.close();

    mode = 'ok';
    runtime = await makeApp({
      databaseUrl: '',
      file: dbFile,
      production: false,
      demoEnabled: false,
      secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      origin: 'http://localhost:5173',
      resetMailWebhook: '',
      extract: stubExtract
    });
    server = createServer(runtime.app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const api2 = makeClient('http://127.0.0.1:' + server.address().port);
    await api2('POST', '/auth/login', { email: (await (async () => {
      const r = await repository('', dbFile);
      const u = await r.read(db => db.list('users'));
      await r.close();
      return u[0].email;
    })()), password: 'doc-password-882' });

    const recovered = (await api2('POST', `/tenders/${tender.id}/documents/${doc.id}/analyze`)).data;
    assert.equal(recovered.status, 'Analyzed');
    assert.equal(recovered.analysis.summary.Title, 'Lifecycle Test');
  } finally {
    await new Promise(r => (server?.listening ? server.close(r) : r()));
    await runtime?.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('SEC-PS03-UPLOAD-001 interrupted upload does not release concurrency slot before server processing finishes', async () => {
  const started = [];
  const resolvers = [];
  let slotWaiters = [];

  const app = express();
  app.post(
    '/upload',
    limitUploads,
    runUpload((req, res, next) => {
      req.resume();
      req.once('end', next);
    }),
    async (req, res) => {
      started.push(true);
      slotWaiters.shift()?.();
      await new Promise(resolve => resolvers.push(resolve));
      req._finishUploadWork?.();
      if (!res.writableEnded) res.status(201).json({ ok: true });
    }
  );

  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const waitSlot = () => new Promise(resolve => slotWaiters.push(resolve));

    // Upload 1 enters server processing, then client disconnects mid-processing
    const p1Started = waitSlot();
    const ac1 = new AbortController();
    const req1 = fetch(`${base}/upload`, { method: 'POST', body: 'chunk-1', signal: ac1.signal }).catch(() => {});
    await p1Started;
    ac1.abort();
    await req1;
    await new Promise(r => setTimeout(r, 30));

    // Upload 2 takes the second slot
    const p2Started = waitSlot();
    const req2 = fetch(`${base}/upload`, { method: 'POST', body: 'chunk-2' });
    await p2Started;

    // Upload 3 MUST still be rejected (503) because Upload 1's interrupted slot is held while server work is active!
    const req3 = await fetch(`${base}/upload`, { method: 'POST', body: 'chunk-3' });
    assert.equal(req3.status, 503);

    // Finish Upload 1 and Upload 2 server-side work -> slots recover!
    assert.equal(resolvers.length, 2);
    resolvers.shift()();
    resolvers.shift()();
    const res2 = await req2;
    assert.equal(res2.status, 201);

    // Wait a tick for stream cleanup, then Upload 4 must be admitted cleanly
    await new Promise(r => setTimeout(r, 30));
    const p4Started = waitSlot();
    const req4 = fetch(`${base}/upload`, { method: 'POST', body: 'chunk-4' });
    await p4Started;
    resolvers.shift()();
    const res4 = await req4;
    assert.equal(res4.status, 201);
  } finally {
    while (resolvers.length) resolvers.shift()();
    await new Promise(resolve => server.close(resolve));
  }
});

test('SEC-PS03-AUTH-001 expired JWT, expired server session, and account-level rate limiting', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'projectsight-ps03-auth-'));
  const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const dbFile = join(folder, 'store.json');
  let runtime, server;

  try {
    runtime = await makeApp({
      databaseUrl: '',
      file: dbFile,
      production: false,
      demoEnabled: false,
      secret,
      origin: 'http://localhost:5173',
      resetMailWebhook: ''
    });
    server = createServer(runtime.app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;

    const api = makeClient(base);
    const victimEmail = `victim-${randomUUID()}@example.test`;
    const otherEmail = `other-${randomUUID()}@example.test`;

    const reg = await api('POST', '/auth/register', { name: 'Victim', email: victimEmail, password: 'valid-password-882' }, 201);
    const victimId = reg.data.id;

    // 1. Expired JWT rejected with 401
    const expiredJwt = jwt.sign({ sid: randomUUID(), version: 0 }, secret, { subject: victimId, expiresIn: '-10s', algorithm: 'HS256' });
    const resExpiredJwt = await fetch(base + '/api/auth/me', { headers: { Cookie: 'projectsight_session=' + expiredJwt } });
    assert.equal(resExpiredJwt.status, 401);

    // 2. Active JWT backed by expired server-side session rejected with 401
    await server.close();
    await runtime.close();

    const r = await repository('', dbFile);
    const expiredSid = randomUUID();
    await r.write(async db => {
      await db.put('sessions', {
        id: expiredSid,
        parentId: victimId,
        expires: Date.now() - 5000,
        revokedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: victimId,
        updatedBy: victimId
      });
    });
    await r.close();

    runtime = await makeApp({
      databaseUrl: '',
      file: dbFile,
      production: false,
      demoEnabled: false,
      secret,
      origin: 'http://localhost:5173',
      resetMailWebhook: ''
    });
    server = createServer(runtime.app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base2 = 'http://127.0.0.1:' + server.address().port;

    const validJwtForExpiredSession = jwt.sign({ sid: expiredSid, version: 0 }, secret, {
      subject: victimId,
      expiresIn: '1h',
      algorithm: 'HS256'
    });
    const resExpiredSession = await fetch(base2 + '/api/auth/me', {
      headers: { Cookie: 'projectsight_session=' + validJwtForExpiredSession }
    });
    assert.equal(resExpiredSession.status, 401);

    // 3. Account-level rate limit triggers at 10 per account without blocking other accounts
    const api2 = makeClient(base2);
    await api2('POST', '/auth/register', { name: 'Other', email: otherEmail, password: 'valid-password-882' }, 201);
    for (let i = 0; i < 10; i++) {
      await api2('POST', '/auth/login', { email: victimEmail, password: 'wrong-password' }, 401);
    }
    await api2('POST', '/auth/login', { email: victimEmail, password: 'valid-password-882' }, 429);
    // Other account is unaffected by victim account rate limit
    await api2('POST', '/auth/login', { email: otherEmail, password: 'valid-password-882' }, 200);
  } finally {
    await new Promise(r => (server?.listening ? server.close(r) : r()));
    await runtime?.close();
    await rm(folder, { recursive: true, force: true });
  }
});

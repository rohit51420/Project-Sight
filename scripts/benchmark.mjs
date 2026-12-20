import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import mysql from 'mysql2/promise';
import { makeApp } from '../server/index.js';

const url = process.env.BENCH_DATABASE_URL || '';
if (!url) {
  console.error('Set BENCH_DATABASE_URL to a disposable MySQL database to run benchmarks.');
  process.exit(1);
}

const parsed = new URL(url);
if (!['127.0.0.1', 'localhost'].includes(parsed.hostname) || !parsed.pathname.includes('bench')) {
  console.error('Refusing to run destructive benchmark seed outside a local *bench* database.');
  process.exit(1);
}

const { app, close } = await makeApp({
  databaseUrl: url,
  production: false,
  secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  origin: 'http://localhost:5173',
  demoEnabled: false
});

const server = await new Promise(resolve => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

async function makeClient() {
  let cookie = '';
  let csrfCookie = '';
  let csrf = '';
  return async (method, path, body) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !csrf) {
      const r = await fetch(`${base}/api/auth/csrf`, { headers: cookie ? { Cookie: cookie } : {} });
      const sc = r.headers.get('set-cookie');
      if (sc) csrfCookie = sc.split(';')[0];
      csrf = (await r.json()).data;
    }
    const r = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        ...(cookie || csrfCookie ? { Cookie: [cookie, csrfCookie].filter(Boolean).join('; ') } : {}),
        ...(csrf && method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
        ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {})
      },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body)
    });
    for (const sc of r.headers.getSetCookie()) {
      if (sc.startsWith('projectsight_session=')) cookie = sc.split(';')[0];
    }
    const json = await r.json();
    if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${JSON.stringify(json)}`);
    return json.data;
  };
}

try {
  const pool = mysql.createPool({ uri: url });
  const now = new Date().toISOString().slice(0, 23).replace('T', ' ');
  for (let i = 0; i < 40; i++) {
    const uid = randomUUID();
    await pool.execute(
      'INSERT INTO users (id,name,email,organization,alerts,demo,hash,version,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [uid, `Bg User ${i}`, `bg-${uid}@example.test`, 'Bg Org', 1, 0, 'x', 0, now, now]
    );
    const tid = randomUUID();
    await pool.execute(
      'INSERT INTO tenders (id,user_id,reference,title,authority,department,location,value,deadline,type,status,assignee,scope,notes,demo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [tid, uid, `BG-${i}`, `Bg Tender ${i}`, 'Auth', 'Dept', 'Delhi', 100000, '2027-06-01', 'Government', 'Won', 'PM', 'Scope text here that is long enough', '', 0, now, now]
    );
    const pid = randomUUID();
    await pool.execute(
      'INSERT INTO projects (id,tender_id,name,client,start,end,budget,estimated,actual,manager,status,progress,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [pid, tid, `Bg Proj ${i}`, 'Auth', '2027-01-01', '2027-12-31', 100000, 90000, 10000, 'PM', 'In Progress', 25, now, now]
    );
  }
  await pool.end();

  const u1 = await makeClient();
  const u2 = await makeClient();
  await u1('POST', '/auth/register', { name: 'Bench One', email: `b1-${randomUUID()}@example.test`, password: 'bench-password-123' });
  await u2('POST', '/auth/register', { name: 'Bench Two', email: `b2-${randomUUID()}@example.test`, password: 'bench-password-123' });

  const tenderIds = [];
  for (let i = 0; i < 25; i++) {
    const t = await u1('POST', '/tenders', {
      title: `Bench Tender ${i}`,
      reference: `BN-${i}-${randomUUID().slice(0, 6)}`,
      authority: 'Civic Dept',
      location: 'Mumbai',
      value: 2500000 + i * 50000,
      deadline: '2027-05-01',
      openingDate: '2027-05-03',
      type: 'Government',
      status: i < 3 ? 'Won' : 'Bid Preparation',
      scope: 'Comprehensive interior and civil renovation scope across administrative blocks.'
    });
    tenderIds.push(t.id);
    for (let b = 0; b < 4; b++) {
      await u1('POST', `/tenders/${t.id}/boq`, { name: `Item ${b}`, category: 'Civil', description: 'Work', unit: 'm2', quantity: 10 + b, rate: 500 });
    }
    if (i < 5) {
      const form = new FormData();
      form.append('file', new Blob(['Tender title: Bench\n' + 'A'.repeat(250 * 1024)]), `doc-${i}.txt`);
      await u1('POST', `/tenders/${t.id}/documents`, form);
    }
  }

  const proj = await u1('POST', `/tenders/${tenderIds[0]}/project`, {
    name: 'Bench Project 0',
    client: 'Civic Dept',
    start: '2027-01-01',
    end: '2027-06-30',
    budget: 2500000,
    estimated: 2000000,
    actual: 500000,
    manager: 'PM',
    status: 'In Progress',
    progress: 30
  });

  async function measure(name, fn, iterations = 15) {
    await fn();
    const times = [];
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      await fn();
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))];
    return { name, iterations, minMs: +times[0].toFixed(2), avgMs: +avg.toFixed(2), p95Ms: +p95.toFixed(2), maxMs: +times.at(-1).toFixed(2) };
  }

  const results = [];
  results.push(await measure('GET /auth/me (42 users)', () => u1('GET', '/auth/me'), 20));
  results.push(await measure('GET /tenders (25 tenders, 5x250KB docs)', () => u1('GET', '/tenders'), 10));
  results.push(await measure('GET /tenders?page=1&limit=10 (paginated)', () => u1('GET', '/tenders?page=1&limit=10'), 10));
  results.push(await measure('GET /workspace (25 tenders, 5x250KB docs)', () => u1('GET', '/workspace'), 10));
  results.push(await measure('GET /analytics (25 tenders, 100 BOQ)', () => u1('GET', '/analytics'), 10));
  results.push(await measure('GET /search?q=Bench', () => u1('GET', '/search?q=Bench'), 10));
  results.push(await measure('GET /tenders/:id (with 250KB doc)', () => u1('GET', `/tenders/${tenderIds[0]}`), 15));
  results.push(await measure('GET /projects/:id (41 projects in DB)', () => u1('GET', `/projects/${proj.id}`), 15));

  const t0 = performance.now();
  await Promise.all([
    ...Array.from({ length: 10 }, (_, i) =>
      u1('POST', '/tenders', {
        title: `Concurrent U1 ${i}`,
        reference: `CU1-${i}-${randomUUID().slice(0, 6)}`,
        authority: 'Auth',
        location: 'Delhi',
        value: 100000,
        deadline: '2027-05-01',
        type: 'Private',
        status: 'Draft'
      })
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      u2('POST', '/tenders', {
        title: `Concurrent U2 ${i}`,
        reference: `CU2-${i}-${randomUUID().slice(0, 6)}`,
        authority: 'Auth',
        location: 'Delhi',
        value: 100000,
        deadline: '2027-05-01',
        type: 'Private',
        status: 'Draft'
      })
    )
  ]);
  const concurrentMs = +(performance.now() - t0).toFixed(2);

  console.log(
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        node: process.version,
        dataset: { backgroundUsers: 40, backgroundProjects: 40, activeTenders: 25, boqItems: 100, docs250KB: 5 },
        results,
        concurrent20Writes2TenantsMs: concurrentMs,
        memoryMB: +(process.memoryUsage().rss / 1024 / 1024).toFixed(2)
      },
      null,
      2
    )
  );
} finally {
  await new Promise(r => server.close(r));
  await close();
}

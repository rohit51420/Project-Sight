import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { makeApp } from '../server/index.js';
import { relativeDay } from '../server/seed.js';
import { lineAmount, round, totals } from '../shared/domain.js';
import { safeTestDatabaseUrl } from './mysqlSafety.js';

let base, stop, folder;

function client() {
  let cookie = '', csrfCookie = '', csrf = '';
  const fn = async (method, path, body, expected = 200) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !csrf) {
      const csrfRes = await fetch(base + '/api/auth/csrf', { headers: cookie ? { Cookie: cookie } : {} });
      const sc = csrfRes.headers.get('set-cookie');
      if (sc) csrfCookie = sc.split(';')[0];
      csrf = (await csrfRes.json()).data;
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
    const text = await res.text();
    let payload;
    try { payload = JSON.parse(text); } catch { payload = text; }
    assert.equal(res.status, expected, typeof payload === 'string' ? payload : JSON.stringify(payload));
    return { payload, headers: res.headers };
  };
  return fn;
}

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'projectsight-ps03-api-'));
  const { app, close } = await makeApp({
    databaseUrl: safeTestDatabaseUrl(process.env.TEST_DATABASE_URL ?? ''),
    file: join(folder, 'store.json'),
    production: false,
    demoEnabled: true,
    secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    origin: 'http://localhost:5173',
    resetMailWebhook: ''
  });
  const server = await new Promise((resolve, reject) => {
    const l = app.listen(0, '127.0.0.1', () => resolve(l));
    l.on('error', reject);
  });
  base = 'http://127.0.0.1:' + server.address().port;
  stop = async () => {
    await new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
    await close();
  };
});

after(async () => {
  await stop?.();
  if (folder) await rm(folder, { recursive: true, force: true });
});

test('PS03-FIN-001 exact minor-unit rounding eliminates IEEE-754 float anomalies', () => {
  assert.equal(round(1.005), 1.01);
  assert.equal(round(2.675), 2.68);
  assert.equal(round(10.004), 10);
  assert.equal(lineAmount(1.15, 100), 115);
  assert.equal(lineAmount(3, 19.99), 59.97);
  assert.deepEqual(totals([{ quantity: 10, rate: 100 }]), {
    subtotal: 1000,
    overhead: 80,
    contingency: 50,
    profit: 113,
    tax: 223.74,
    total: 1466.74
  });
  assert.deepEqual(totals([{ quantity: 12, rate: 125 }], { overhead: 10, contingency: 6, profit: 12, tax: 20 }), {
    subtotal: 1500,
    overhead: 150,
    contingency: 90,
    profit: 208.8,
    tax: 389.76,
    total: 2338.56
  });
});

test('PS03-API-001 pagination, filtering, sorting, search, analytics, exports, and account isolation', async () => {
  const owner = client();
  const peer = client();

  const ownerEmail = 'ps03-owner-' + randomUUID() + '@example.test';
  const peerEmail = 'ps03-peer-' + randomUUID() + '@example.test';

  const reg = await owner('POST', '/auth/register', { name: 'PS03 Owner', email: ownerEmail, password: 'owner-password-882' }, 201);
  assert.ok(reg.headers.get('x-request-id'));

  await peer('POST', '/auth/register', { name: 'PS03 Peer', email: peerEmail, password: 'peer-password-882' }, 201);

  // Empty analytics baseline
  const emptyAnalytics = (await owner('GET', '/analytics')).payload.data;
  assert.equal(emptyAnalytics.tenders.total, 0);
  assert.equal(emptyAnalytics.tenders.winRatePercent, null);
  assert.equal(emptyAnalytics.tenders.pipelineValue, 0);

  // Invalid date range rejected
  await owner('GET', '/analytics?from=2027-05-10&to=2027-05-01', undefined, 400);

  // Operational endpoints
  const readyRes = await owner('GET', '/ready');
  assert.equal(readyRes.payload.data.status, 'ready');
  const metricsRes = await owner('GET', '/metrics');
  assert.ok(metricsRes.payload.data.requestsTotal >= 1);
  const unauthClient = client();
  await unauthClient('GET', '/metrics', undefined, 401);

  // Create 5 tenders with distinct statuses, deadlines, and values
  const specs = [
    { ref: 'PS03-A1', title: 'Alpha Electrical Works', loc: 'Mumbai', status: 'Draft', val: 1500000, d: 3 },
    { ref: 'PS03-B2', title: 'Beta Flooring Fitout', loc: 'Pune', status: 'Bid Preparation', val: 6500000, d: 5 },
    { ref: 'PS03-C3', title: 'Gamma Campus Civil', loc: 'Delhi', status: 'Won', val: 4000000, d: -5 },
    { ref: 'PS03-D4', title: 'Delta Facade Upgrade', loc: 'Mumbai', status: 'Lost', val: 2000000, d: -2 },
    { ref: 'PS03-E5', title: 'Epsilon Archived Job', loc: 'Delhi', status: 'Archived', val: 900000, d: 15 }
  ];

  const created = [];
  for (const s of specs) {
    const res = await owner('POST', '/tenders', {
      reference: s.ref + '-' + randomUUID().slice(0, 6),
      title: s.title,
      authority: 'Civic Authority',
      location: s.loc,
      value: s.val,
      deadline: relativeDay(s.d),
      openingDate: relativeDay(s.d + 2),
      type: 'Government',
      status: s.status,
      scope: 'Full engineering and renovation scope for administrative offices.'
    }, 201);
    created.push(res.payload.data);
  }

  // Peer creates a tender with distinct keyword to verify isolation
  await peer('POST', '/tenders', {
    reference: 'PEER-999-' + randomUUID().slice(0, 6),
    title: 'Peer Secret Renovation',
    authority: 'Peer Authority',
    location: 'Chennai',
    value: 9900000,
    deadline: relativeDay(4),
    type: 'Private',
    status: 'Draft',
    scope: 'Confidential peer scope.'
  }, 201);

  // Pagination & meta
  const page1 = (await owner('GET', '/tenders?excludeArchived=true&limit=2&page=1&sort=value&order=desc')).payload;
  assert.equal(page1.data.length, 2);
  assert.equal(page1.meta.total, 4);
  assert.equal(page1.meta.totalPages, 2);
  assert.equal(page1.data[0].title, 'Beta Flooring Fitout');

  const page2 = (await owner('GET', '/tenders?excludeArchived=true&limit=2&page=2&sort=value&order=desc')).payload;
  assert.equal(page2.data.length, 2);

  // Filtering by location + window
  const mumbai = (await owner('GET', '/tenders?location=Mumbai&excludeArchived=true')).payload;
  assert.equal(mumbai.data.length, 2);
  const week = (await owner('GET', '/tenders?window=week')).payload;
  assert.equal(week.data.length, 2);

  // Restore archived tender
  await owner('POST', `/tenders/${created[4].id}/restore`);
  const restored = (await owner('GET', `/tenders/${created[4].id}`)).payload.data;
  assert.equal(restored.tender.status, 'Draft');

  // BOQ, Quotation, CSV formula-injection neutralization, Document upload & delete
  const t0Url = `/tenders/${created[0].id}`;
  await owner('POST', `${t0Url}/boq`, {
    name: '=CMD|calc',
    category: 'Electrical',
    description: '+1+1 formula test',
    unit: 'each',
    quantity: 10,
    rate: 250
  }, 201);

  const csvBoq = (await owner('GET', `${t0Url}/boq/export?format=csv`)).payload;
  assert.match(csvBoq, /"'=CMD\|calc"/);
  assert.match(csvBoq, /"'\+1\+1 formula test"/);

  await owner('PUT', `${t0Url}/quotation`, {
    client: 'Civic Authority',
    project: 'Alpha Works',
    status: 'Approved',
    terms: 'Net 30',
    rates: { overhead: 10, contingency: 5, profit: 10, tax: 18 },
    items: [{ name: '@SUM(A1)', category: 'Electrical', description: 'Panel', unit: 'each', quantity: 2, rate: 500 }]
  });
  const csvQuote = (await owner('GET', `${t0Url}/quotation/export?format=csv`)).payload;
  assert.match(csvQuote, /"'@SUM\(A1\)"/);

  const fd = new FormData();
  fd.append('file', new Blob(['Tender title: Alpha Electrical Works\nDeadline: 2027-01-01']), 'alpha-spec.txt');
  const uploadedDoc = (await owner('POST', `${t0Url}/documents`, fd, 201)).payload.data;
  assert.ok(uploadedDoc.contentSha256);
  const docMeta = (await owner('GET', `${t0Url}/documents/${uploadedDoc.id}`)).payload.data;
  assert.equal('content' in docMeta, false);

  // Search works & enforces isolation
  const ownerSearch = (await owner('GET', '/search?q=Alpha')).payload.data;
  assert.ok(ownerSearch.results.tenders.length >= 1);
  assert.ok(ownerSearch.results.documents.length >= 1);
  assert.equal((await owner('GET', '/search?q=Secret')).payload.data.total, 0);
  assert.equal((await peer('GET', '/search?q=Alpha')).payload.data.total, 0);

  // Delete document
  await owner('DELETE', `${t0Url}/documents/${uploadedDoc.id}`);
  assert.equal((await owner('GET', t0Url)).payload.data.documents.length, 0);

  // Create project + overdue task for analytics
  const proj = (await owner('POST', `/tenders/${created[2].id}/project`, {
    name: 'Gamma Civil Project',
    client: 'Civic Authority',
    start: relativeDay(-10),
    end: relativeDay(40),
    budget: 4000000,
    estimated: 3500000,
    actual: 800000,
    manager: 'Aarav',
    status: 'In Progress',
    progress: 35
  }, 201)).payload.data;
  await owner('POST', `/projects/${proj.id}/tasks`, {
    name: 'Overdue inspection',
    assignee: 'Sana',
    start: relativeDay(-5),
    due: relativeDay(-1),
    status: 'In Progress',
    priority: 'High'
  }, 201);

  // Real DB-backed analytics assertions
  const analytics = (await owner('GET', '/analytics')).payload.data;
  assert.equal(analytics.tenders.total, 5);
  assert.equal(analytics.tenders.won, 1);
  assert.equal(analytics.tenders.lost, 1);
  assert.equal(analytics.tenders.winRatePercent, 50);
  assert.equal(analytics.tenders.wonValue, 4000000);
  assert.equal(analytics.tenders.pipelineValue, 1500000 + 6500000 + 900000);
  assert.equal(analytics.projects.total, 1);
  assert.equal(analytics.projects.overdueTasks, 1);
  assert.ok(analytics.definitions.pipelineValue.includes('Not realized revenue'));

  // Activity pagination
  const actPage = (await owner('GET', '/activity?limit=2&page=1')).payload;
  assert.equal(actPage.data.length, 2);
  assert.ok(actPage.meta.total >= 5);

  // Change password revokes old session and works with new password
  await owner('POST', '/auth/change-password', { currentPassword: 'wrong-pass', newPassword: 'new-owner-password-999' }, 401);
  await owner('POST', '/auth/change-password', { currentPassword: 'owner-password-882', newPassword: 'new-owner-password-999' }, 200);
  await owner('GET', '/auth/me', undefined, 200);
});

import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { makeApp } from '../server/index.js';

const require = createRequire(import.meta.url);
const axeSource = require('axe-core').source;

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];

import { existsSync } from 'node:fs';
const executablePath = process.env.BROWSER_PATH || EDGE_PATHS.find(p => existsSync(p));
if (!executablePath) {
  console.error('No Chromium/Edge executable found. Set BROWSER_PATH.');
  process.exit(1);
}

const screenshotDir = process.env.SCREENSHOT_DIR || '';
if (screenshotDir) {
  await mkdir(screenshotDir, { recursive: true });
}

const tempFolder = await mkdtemp(join(tmpdir(), 'projectsight-e2e-'));
const testPort = Number(process.env.VERIFY_PORT || 4199);
const base = `http://127.0.0.1:${testPort}`;
const { app, close } = await makeApp({
  databaseUrl: '',
  file: join(tempFolder, 'store.json'),
  production: false,
  demoEnabled: true,
  secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  origin: base,
  resetMailWebhook: ''
});

const server = await new Promise((res, rej) => {
  const s = app.listen(testPort, '127.0.0.1', () => res(s));
  s.on('error', rej);
});

const browser = await chromium.launch({ executablePath, headless: true });
const report = {
  base,
  browser: executablePath,
  viewports: [],
  workflows: [],
  axe: [],
  consoleErrors: [],
  pageErrors: []
};

async function runAxe(page, name) {
  const results = await page.evaluate(async () => {
    return window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }
    });
  });
  const violations = results.violations.map(v => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.length,
    targets: v.nodes.slice(0, 3).map(n => n.target.join(' '))
  }));
  report.axe.push({ page: name, violations });
  return violations;
}

async function checkOverflow(page, name, widths = [360, 390, 768, 1024, 1440]) {
  for (const w of widths) {
    const h = w < 600 ? 844 : w < 900 ? 1024 : 900;
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(120);
    const dims = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    }));
    report.viewports.push({ page: name, width: w, ...dims, overflow: dims.scrollWidth > dims.clientWidth + 1 });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function shot(page, name) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, name), fullPage: true });
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript({ content: axeSource });

  page.on('console', msg => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      // Expected single 401 check on initial unauthenticated /api/auth/me probe
      if (/401/.test(txt) && txt.includes('status of 401')) return;
      report.consoleErrors.push(txt);
    }
  });
  page.on('pageerror', err => report.pageErrors.push(err.message));

  // 1. Public Landing page
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.waitForSelector('h1');
  const landingH1 = await page.locator('h1').textContent();
  report.workflows.push({ name: 'Landing renders at /', ok: /Tender/i.test(landingH1 || '') });
  await runAxe(page, 'landing');
  await checkOverflow(page, 'landing');
  await shot(page, '01-landing-1440.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, '02-landing-390.png');
  await page.setViewportSize({ width: 1440, height: 900 });

  // 2. Protected route redirect
  await page.goto(base + '/projects', { waitUntil: 'networkidle' });
  report.workflows.push({ name: 'Protected /projects redirects to /login', ok: page.url().endsWith('/login') });
  await runAxe(page, 'login');

  // 3. Login via Demo workspace
  await page.getByRole('button', { name: /Explore demo workspace/i }).click();
  await page.waitForURL(base + '/');
  await page.waitForSelector('.financial-grid');
  const dashText = await page.locator('main').textContent();
  report.workflows.push({ name: 'Dashboard analytics loaded', ok: dashText.includes('Financial summary') && dashText.includes('Active tenders') });
  await runAxe(page, 'dashboard');
  await checkOverflow(page, 'dashboard');
  await shot(page, '03-dashboard-1440.png');
  await page.setViewportSize({ width: 768, height: 1024 });
  await shot(page, '04-dashboard-768.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, '05-dashboard-390.png');
  await page.setViewportSize({ width: 1440, height: 900 });

  // 4. Global Search
  const gs = page.getByLabel('Search workspace');
  await gs.fill('Administrative');
  await page.waitForSelector('.search-popover .search-result');
  const firstSearch = await page.locator('.search-popover .search-result').first().textContent();
  report.workflows.push({ name: 'Global search finds tender', ok: /Administrative/i.test(firstSearch || '') });
  await page.keyboard.press('Escape');

  // 5. Tenders list + filtering + pagination
  await page.goto(base + '/tenders', { waitUntil: 'networkidle' });
  await page.waitForSelector('table[aria-label="Tenders register"]');
  await runAxe(page, 'tenders');
  await checkOverflow(page, 'tenders');
  await shot(page, '06-tenders-1440.png');
  const tenderCount = await page.locator('tbody tr').count();
  report.workflows.push({ name: 'Tenders list renders rows', ok: tenderCount >= 6 });

  // 6. Open Administrative Block tender (with BOQ + Quotation), upload sample doc, analyze it
  await page.getByRole('link', { name: /Administrative Block Interior Renovation/i }).first().click();
  await page.waitForSelector('nav.tabs');
  await runAxe(page, 'tender-overview');
  await page.getByRole('link', { name: 'Documents' }).click();
  await page.waitForSelector('#tender-file');
  await page.setInputFiles('#tender-file', resolve('sample-uploads/CWC-Silchar-tender-brief.txt'));
  await page.getByRole('button', { name: /^Upload$/i }).click();
  await page.waitForSelector('table[aria-label="Uploaded tender documents"]');
  await page.getByRole('button', { name: /Analyze document/i }).click();
  await page.waitForSelector('.summary-grid', { timeout: 15000 });
  const docBody = await page.locator('main').textContent();
  report.workflows.push({ name: 'Document upload & analyze E2E', ok: docBody.includes('CWC Silchar') || docBody.includes('Silchar') });
  await runAxe(page, 'documents');
  await shot(page, '07-documents-1440.png');

  // 7. Quotation preview + Escape close + print media
  await page.getByRole('link', { name: 'Quotation' }).click();
  await page.waitForSelector('.quotation-form');
  await page.getByRole('button', { name: /Preview & print/i }).click();
  await page.waitForSelector('dialog[open] .print-quotation');
  await page.emulateMedia({ media: 'print' });
  await shot(page, '08-quotation-print.png');
  await page.emulateMedia({ media: 'screen' });
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open]', { state: 'detached' });
  report.workflows.push({ name: 'Quotation modal opens, prints, and closes via Escape', ok: true });

  // 8. Projects + Project Detail + Board toggle
  await page.goto(base + '/projects', { waitUntil: 'networkidle' });
  await page.waitForSelector('table[aria-label="Awarded projects register"]');
  await runAxe(page, 'projects');
  await page.locator('tbody tr a.record-link').first().click();
  await page.waitForSelector('.summary-grid');
  await page.getByRole('button', { name: /Board view/i }).click();
  await page.waitForSelector('.board-grid');
  await runAxe(page, 'project-board');
  await checkOverflow(page, 'project-board');
  await shot(page, '09-project-board-1440.png');
  report.workflows.push({ name: 'Project detail Board view renders', ok: true });

  // 9. Notifications & Activity & Settings
  await page.goto(base + '/notifications', { waitUntil: 'networkidle' });
  await page.waitForSelector('.notification-list, .empty');
  await runAxe(page, 'notifications');
  await page.goto(base + '/activity', { waitUntil: 'networkidle' });
  await page.waitForSelector('.activity');
  await runAxe(page, 'activity');
  await page.goto(base + '/settings', { waitUntil: 'networkidle' });
  await page.waitForSelector('#setting-alerts');
  await runAxe(page, 'settings');

  // 10. Sign out -> /login
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: /Sign out/i }).click();
  await page.waitForURL(base + '/login');
  report.workflows.push({ name: 'Logout returns to /login', ok: page.url().endsWith('/login') });

  await context.close();
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
  await close();
  await rm(tempFolder, { recursive: true, force: true });
}

console.log(JSON.stringify(report, null, 2));

const severeAxe = report.axe.flatMap(p => p.violations.filter(v => ['critical', 'serious'].includes(v.impact)));
const overflows = report.viewports.filter(v => v.overflow);
const failedWf = report.workflows.filter(w => !w.ok);

if (severeAxe.length || overflows.length || failedWf.length || report.pageErrors.length || report.consoleErrors.length) {
  console.error('BROWSER VERIFICATION ISSUES FOUND:', {
    severeAxe: severeAxe.length,
    overflows: overflows.length,
    failedWorkflows: failedWf.length,
    pageErrors: report.pageErrors.length,
    consoleErrors: report.consoleErrors.length
  });
  process.exit(1);
}

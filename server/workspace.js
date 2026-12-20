import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { create, update, parents } from './repository.js';
import { schemas, fail } from './validation.js';
import { aiService } from './aiService.js';
import { upload, runUpload, document, metadata, extract, limitUploads } from './documents.js';
import { active, days, defaultRates, lineAmount, priorities, totals } from '../shared/domain.js';
import { buildNotifications, buildTenderSummary, computeAnalytics, loadWorkspaceBundle } from './analytics.js';
import { deterministicAnalyze, ANALYSIS_VERSION } from './intelligence/deterministic.js';
import { getProviderConfig, runOptionalModelAnalysis } from './intelligence/provider.js';
import { answerDocumentQuestion } from './intelligence/qa.js';
import { compareDocuments } from './intelligence/compare.js';
import { detectPromptInjection } from './intelligence/security.js';

const find = (rows, id) => rows.find(row => row.id === id) ?? fail(404, 'Record not found.');
const add = (db, name, body, parent, user) => db.put(name, create(body, parent, user));
const log = (db, tender, user, message) => add(db, 'activity', { message }, tender, user);
const list = (db, name, id, options) => db.list(name, id, options);

const labels = {
  boq_items: 'BOQ item',
  compliance_requirements: 'Compliance requirement',
  project_tasks: 'Task',
  project_milestones: 'Milestone'
};

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => {
  const d = new Date(s);
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}, 'Invalid date');

function csvCell(value) {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return '"' + str.replace(/"/g, '""') + '"';
}

function toCsv(headers, rows) {
  return [
    headers.map(csvCell).join(','),
    ...rows.map(row => row.map(csvCell).join(','))
  ].join('\r\n');
}

async function owned(db, type, id, userId, options) {
  if (!Object.hasOwn(parents, type)) fail(404, 'Resource not found.');
  const row = await db.owned(type, id, userId, options);
  if (!row) fail(404, 'Record not found.');
  return row;
}

async function tenderDetails(db, tender) {
  const [documents, boq, requirements, assessments, quotes, projects, activity] = await Promise.all([
    list(db, 'tender_documents', tender.id, { exclude: ['content'] }),
    list(db, 'boq_items', tender.id),
    list(db, 'compliance_requirements', tender.id),
    list(db, 'risk_assessments', tender.id),
    list(db, 'quotations', tender.id),
    list(db, 'projects', tender.id),
    list(db, 'activity', tender.id, { orderBy: ['createdAt', 'DESC'], limit: 100 })
  ]);

  const quote = quotes[0];
  const estimate = totals(boq, tender.rates ?? defaultRates);
  const context = { tender, documents, requirements, estimate };
  const risks = aiService.analyzeTenderRisk(context);

  return {
    tender,
    documents: documents.map(metadata),
    boq,
    requirements,
    risks,
    assessment: assessments[0],
    estimate,
    decision: aiService.generateBidRecommendation({
      ...context,
      risks,
      decision: tender.decision ?? { experience: 50, complexity: 50, financial: 50 }
    }),
    quote: quote ? { ...quote, items: await list(db, 'quotation_items', quote.id) } : null,
    project: projects[0],
    activity: activity.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  };
}

const highest = risks =>
  risks.reduce((level, risk) => (priorities.indexOf(risk.severity) > priorities.indexOf(level) ? risk.severity : level), 'Low');

async function projectDetails(db, row) {
  const [tasks, milestones] = await Promise.all([
    list(db, 'project_tasks', row.id),
    list(db, 'project_milestones', row.id)
  ]);
  return { ...row, tasks, milestones };
}

async function overview(db, user) {
  const bundle = await loadWorkspaceBundle(db, user, { activityLimit: 20 });
  const tenders = bundle.tenders.map(t => buildTenderSummary(t, bundle));
  const projects = bundle.projects.map(p => ({
    ...p,
    tasks: bundle.tasksByProject.get(p.id) ?? [],
    milestones: bundle.milestonesByProject.get(p.id) ?? []
  }));
  const notifications = buildNotifications(user, bundle);
  return {
    tenders,
    projects,
    notifications,
    activity: bundle.recentActivity
  };
}

function parsePagination(query, defaultLimit = 50, maxLimit = 100) {
  const pageRaw = query.page !== undefined ? Number(query.page) : 1;
  const limitRaw = query.limit !== undefined ? Number(query.limit) : defaultLimit;
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(maxLimit, limitRaw) : defaultLimit;
  return { page, limit, offset: (page - 1) * limit };
}

export function workspace(repo, options = {}) {
  const router = Router();
  const extractFn = options.extract ?? extract;

  const uploadLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many upload attempts. Try again later.', errors: [] }
  });

  const extractionLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many extraction attempts. Try again later.', errors: [] }
  });

  const handler = (write, fn, status = 200, lockResolver) => async (req, res) => {
    const lockScope = write && lockResolver ? lockResolver(req) : undefined;
    const data = await repo[write ? 'write' : 'read'](db => fn(db, req, req.user.id), lockScope);
    if (data && typeof data === 'object' && Object.hasOwn(data, '_meta') && Object.hasOwn(data, '_items')) {
      return res.status(status).json({ success: true, data: data._items, meta: data._meta });
    }
    res.status(status).json({ success: true, data });
  };

  router.get('/workspace', handler(false, (db, req) => overview(db, req.user)));

  router.get('/analytics', handler(false, async (db, req) => {
    const parsed = z.object({
      from: z.union([daySchema, z.literal('')]).default(''),
      to: z.union([daySchema, z.literal('')]).default('')
    }).refine(v => !v.from || !v.to || v.to >= v.from, {
      path: ['to'],
      message: 'End date must be on or after start date'
    }).parse({
      from: req.query.from ?? '',
      to: req.query.to ?? ''
    });
    return computeAnalytics(db, req.user, parsed);
  }));

  router.get('/search', handler(false, async (db, req, user) => {
    const parsed = z.object({
      q: z.string().trim().min(1, 'Enter a search term.').max(120),
      type: z.enum(['all', 'tenders', 'documents', 'projects', 'compliance', 'boq']).default('all'),
      limit: z.coerce.number().int().min(1).max(50).default(20)
    }).parse({
      q: req.query.q ?? '',
      type: req.query.type ?? 'all',
      limit: req.query.limit ?? 20
    });
    const results = await db.searchWorkspace(user, parsed.q, { type: parsed.type, limit: parsed.limit });
    const total = Object.values(results).reduce((sum, arr) => sum + arr.length, 0);
    return { query: parsed.q, total, results };
  }));

  router.get('/activity', handler(false, async (db, req, user) => {
    const { page, limit, offset } = parsePagination(req.query, 20, 100);
    const tenderId = typeof req.query.tenderId === 'string' && req.query.tenderId.trim() ? req.query.tenderId.trim() : undefined;
    if (tenderId) await owned(db, 'tenders', tenderId, user);
    const res = await db.queryActivity(user, { tenderId, limit, offset });
    return {
      _items: res.items,
      _meta: { page, limit, total: res.total, totalPages: Math.max(1, Math.ceil(res.total / limit)) }
    };
  }));

  router.get('/tenders', handler(false, async (db, req, user) => {
    const { page, limit, offset } = parsePagination(req.query, 50, 100);
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const excludeArchived = req.query.excludeArchived === 'true';
    const location = typeof req.query.location === 'string' ? req.query.location : '';
    const windowFilter = typeof req.query.window === 'string' ? req.query.window : '';
    const valueFilter = typeof req.query.value === 'string' ? req.query.value : '';
    const riskFilter = typeof req.query.risk === 'string' ? req.query.risk : '';
    const quotesFilter = typeof req.query.quotes === 'string' ? req.query.quotes : '';
    const complianceFilter = typeof req.query.compliance === 'string' ? req.query.compliance : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'deadline';
    const order = typeof req.query.order === 'string' ? req.query.order : '';

    const matchedTenders = await db.queryTenders(user, {
      q,
      status,
      excludeArchived,
      location,
      value: valueFilter,
      quotes: quotesFilter,
      compliance: complianceFilter,
      sort,
      order
    });

    // Apply deadline window filter before batch-loading child data
    const windowFiltered = matchedTenders.filter(t => {
      const d = days(t.deadline);
      if (windowFilter === 'week') return active(t) && t.status !== 'Submitted' && d > 0 && d <= 7;
      if (windowFilter === 'expired') return d <= 0;
      return true;
    });

    // Load all distinct locations for user's tenders so filter dropdown stays complete
    const allUserTenders = await db.list('tenders', user);
    const locations = [...new Set(allUserTenders.map(t => t.location).filter(Boolean))].sort();

    // If risk filter is active, evaluate risk across windowFiltered; otherwise paginate first, then hydrate ONLY the current page!
    let targetTenders;
    let total;
    if (riskFilter) {
      const ids = windowFiltered.map(t => t.id);
      const [docs, boq, reqs, quotes] = await Promise.all([
        db.listByParentIds('tender_documents', ids, { exclude: ['content'] }),
        db.listByParentIds('boq_items', ids),
        db.listByParentIds('compliance_requirements', ids),
        db.listByParentIds('quotations', ids)
      ]);
      const bundle = {
        docsByTender: groupByParent(docs),
        boqByTender: groupByParent(boq),
        reqByTender: groupByParent(reqs),
        quoteByTender: new Map(quotes.map(qRow => [qRow.parentId, qRow]))
      };
      const summaries = windowFiltered
        .map(t => buildTenderSummary(t, bundle))
        .filter(t => (riskFilter === 'attention' ? active(t) && ['High', 'Critical'].includes(t.risk) : t.risk === riskFilter));
      total = summaries.length;
      return {
        _items: summaries.slice(offset, offset + limit),
        _meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), locations }
      };
    }

    total = windowFiltered.length;
    targetTenders = windowFiltered.slice(offset, offset + limit);
    const pageIds = targetTenders.map(t => t.id);
    const [docs, boq, reqs, quotes] = await Promise.all([
      db.listByParentIds('tender_documents', pageIds, { exclude: ['content'] }),
      db.listByParentIds('boq_items', pageIds),
      db.listByParentIds('compliance_requirements', pageIds),
      db.listByParentIds('quotations', pageIds)
    ]);
    const bundle = {
      docsByTender: groupByParent(docs),
      boqByTender: groupByParent(boq),
      reqByTender: groupByParent(reqs),
      quoteByTender: new Map(quotes.map(qRow => [qRow.parentId, qRow]))
    };

    return {
      _items: targetTenders.map(t => buildTenderSummary(t, bundle)),
      _meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), locations }
    };
  }));

  router.post('/tenders', handler(true, async (db, req, user) => {
    const data = schemas.tenders.parse(req.body);
    if ((await list(db, 'tenders', user)).some(row => row.reference.toLowerCase() === data.reference.toLowerCase())) {
      fail(409, 'Tender reference already exists.');
    }
    try {
      const row = await add(db, 'tenders', data, user, user);
      await log(db, row.id, user, 'Tender created');
      return row;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') fail(409, 'Tender reference already exists.');
      throw error;
    }
  }, 201, req => ({ lockUserId: req.user.id })));

  router.get('/tenders/:id', handler(false, async (db, req, user) =>
    tenderDetails(db, await owned(db, 'tenders', req.params.id, user))
  ));

  router.put('/tenders/:id', handler(true, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    const data = schemas.tenders.parse(req.body);
    if ((await list(db, 'tenders', user)).some(tender => tender.id !== row.id && tender.reference.toLowerCase() === data.reference.toLowerCase())) {
      fail(409, 'Tender reference already exists.');
    }
    try {
      const saved = await db.put('tenders', update(row, data, user));
      await log(db, row.id, user, row.status === data.status ? 'Tender updated' : 'Tender moved to ' + data.status);
      return saved;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') fail(409, 'Tender reference already exists.');
      throw error;
    }
  }, 200, req => ({ lockUserId: req.user.id })));

  router.delete('/tenders/:id', handler(true, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    if (row.status !== 'Archived') {
      await db.put('tenders', update(row, { status: 'Archived' }, user));
      await log(db, row.id, user, 'Tender archived');
    }
    return { id: row.id, status: 'Archived' };
  }, 200, req => ({ lockTenderId: req.params.id })));

  router.post('/tenders/:id/restore', handler(true, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    if (row.status !== 'Archived') fail(409, 'Only archived tenders can be restored.');
    const saved = await db.put('tenders', update(row, { status: 'Draft' }, user));
    await log(db, row.id, user, 'Tender restored to Draft');
    return saved;
  }, 200, req => ({ lockTenderId: req.params.id })));

  for (const [type, resource] of [
    ['boq_items', 'boq'],
    ['compliance_requirements', 'compliance'],
    ['project_tasks', 'tasks'],
    ['project_milestones', 'milestones']
  ]) {
    const parent = parents[type];
    const prefix = parent + '/:id/' + resource;
    const lockResolver = parent === 'tenders' ? req => ({ lockTenderId: req.params.id }) : req => ({ lockUserId: req.user.id });
    const event = async (db, parentRow, user, verb) =>
      log(db, parent === 'projects' ? parentRow.parentId : parentRow.id, user, labels[type] + ' ' + verb);

    router.get('/' + prefix, handler(false, async (db, req, user) =>
      list(db, type, (await owned(db, parent, req.params.id, user)).id)
    ));

    router.post('/' + prefix, handler(true, async (db, req, user) => {
      const row = await owned(db, parent, req.params.id, user);
      const item = await add(db, type, schemas[type].parse(req.body), row.id, user);
      await event(db, row, user, 'added');
      return item;
    }, 201, lockResolver));

    for (const verb of ['put', 'delete']) {
      router[verb]('/' + prefix + '/:item', handler(true, async (db, req, user) => {
        const row = await owned(db, parent, req.params.id, user);
        const item = find(await list(db, type, row.id), req.params.item);
        if (verb === 'delete') {
          await db.remove(type, item.id);
          await event(db, row, user, 'removed');
          return null;
        }
        const saved = await db.put(type, update(item, schemas[type].parse(req.body), user));
        await event(db, row, user, 'updated');
        return saved;
      }, 200, lockResolver));
    }
  }

  for (const name of ['rates', 'decision']) {
    router.put('/tenders/:id/' + name, handler(true, async (db, req, user) => {
      const row = await owned(db, 'tenders', req.params.id, user);
      const saved = await db.put('tenders', update(row, { [name]: schemas[name].parse(req.body) }, user));
      await log(db, row.id, user, name === 'rates' ? 'Estimate allowances updated' : 'Bid review inputs updated');
      return saved;
    }, 200, req => ({ lockTenderId: req.params.id })));
  }

  router.post('/tenders/:id/risks', handler(true, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    const details = await tenderDetails(db, row);
    const prior = details.assessment;
    const saved = prior
      ? await db.put('risk_assessments', update(prior, { risks: details.risks, level: highest(details.risks) }, user))
      : await add(db, 'risk_assessments', { risks: details.risks, level: highest(details.risks) }, row.id, user);
    await log(db, row.id, user, 'Risk assessment saved');
    return saved;
  }, 201, req => ({ lockTenderId: req.params.id })));

  router.put('/tenders/:id/quotation', handler(true, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    const { items, ...data } = schemas.quotations.parse(req.body);
    const existing = (await list(db, 'quotations', row.id))[0];
    const quote = existing ? await db.put('quotations', update(existing, data, user)) : await add(db, 'quotations', data, row.id, user);
    await db.removeWhere('quotation_items', { parentId: quote.id });
    for (const item of items) await add(db, 'quotation_items', item, quote.id, user);
    await log(db, row.id, user, 'Quotation saved · ' + data.status);
    return quote;
  }, 200, req => ({ lockTenderId: req.params.id })));

  router.get('/tenders/:id/boq/export', async (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const payload = await repo.read(async db => {
      const tender = await owned(db, 'tenders', req.params.id, req.user.id);
      const boq = await list(db, 'boq_items', tender.id);
      const estimate = totals(boq, tender.rates ?? defaultRates);
      return { tender, boq, estimate };
    });

    if (format === 'csv') {
      const rows = payload.boq.map(item => [
        item.name,
        item.category,
        item.description,
        item.unit,
        item.quantity,
        item.rate,
        lineAmount(item.quantity, item.rate)
      ]);
      rows.push(['', '', '', '', '', 'Subtotal', payload.estimate.subtotal]);
      rows.push(['', '', '', '', '', 'Overhead', payload.estimate.overhead]);
      rows.push(['', '', '', '', '', 'Contingency', payload.estimate.contingency]);
      rows.push(['', '', '', '', '', 'Profit', payload.estimate.profit]);
      rows.push(['', '', '', '', '', 'Tax', payload.estimate.tax]);
      rows.push(['', '', '', '', '', 'Final Total', payload.estimate.total]);
      const csv = toCsv(['Item', 'Category', 'Description', 'Unit', 'Quantity', 'Rate (INR)', 'Amount (INR)'], rows);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.attachment(`${payload.tender.reference.replace(/[^a-zA-Z0-9._-]/g, '_')}-boq.csv`).type('text/csv; charset=utf-8').send(csv);
      return;
    }

    res.json({ success: true, data: payload });
  });

  router.get('/tenders/:id/quotation/export', async (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const payload = await repo.read(async db => {
      const tender = await owned(db, 'tenders', req.params.id, req.user.id);
      const quote = (await list(db, 'quotations', tender.id))[0];
      if (!quote) fail(404, 'No quotation saved for this tender.');
      const items = await list(db, 'quotation_items', quote.id);
      const estimate = totals(items, quote.rates ?? defaultRates);
      return { tender: { id: tender.id, reference: tender.reference, title: tender.title }, quote, items, estimate };
    });

    if (format === 'csv') {
      const rows = payload.items.map(item => [
        item.name,
        item.category,
        item.description,
        item.unit,
        item.quantity,
        item.rate,
        lineAmount(item.quantity, item.rate)
      ]);
      rows.push(['', '', '', '', '', 'Subtotal', payload.estimate.subtotal]);
      rows.push(['', '', '', '', '', 'Overhead', payload.estimate.overhead]);
      rows.push(['', '', '', '', '', 'Contingency', payload.estimate.contingency]);
      rows.push(['', '', '', '', '', 'Profit', payload.estimate.profit]);
      rows.push(['', '', '', '', '', 'Tax', payload.estimate.tax]);
      rows.push(['', '', '', '', '', 'Total', payload.estimate.total]);
      const csv = toCsv(['Item', 'Category', 'Description', 'Unit', 'Quantity', 'Rate (INR)', 'Amount (INR)'], rows);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.attachment(`${payload.tender.reference.replace(/[^a-zA-Z0-9._-]/g, '_')}-quotation.csv`).type('text/csv; charset=utf-8').send(csv);
      return;
    }

    res.json({ success: true, data: payload });
  });

  router.get('/projects', handler(false, async (db, req, user) => {
    const { page, limit, offset } = parsePagination(req.query, 50, 100);
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'end';
    const order = typeof req.query.order === 'string' ? req.query.order : 'asc';
    const res = await db.queryProjects(user, { status, q, sort, order, limit, offset });
    const projectIds = res.items.map(p => p.id);
    const [tasks, milestones] = await Promise.all([
      db.listByParentIds('project_tasks', projectIds),
      db.listByParentIds('project_milestones', projectIds)
    ]);
    const tasksByProj = groupByParent(tasks);
    const milestonesByProj = groupByParent(milestones);
    const items = res.items.map(p => ({
      ...p,
      tasks: tasksByProj.get(p.id) ?? [],
      milestones: milestonesByProj.get(p.id) ?? []
    }));
    return {
      _items: items,
      _meta: { page, limit, total: res.total, totalPages: Math.max(1, Math.ceil(res.total / limit)) }
    };
  }));

  router.get('/projects/:id', handler(false, async (db, req, user) =>
    projectDetails(db, await owned(db, 'projects', req.params.id, user))
  ));

  router.post('/tenders/:id/project', handler(true, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    if (row.status !== 'Won') fail(409, 'Change tender status to Won before creating a project.');
    if ((await list(db, 'projects', row.id)).length) fail(409, 'A project already exists for this tender.');
    const saved = await add(db, 'projects', schemas.projects.parse(req.body), row.id, user);
    await log(db, row.id, user, 'Project created');
    return saved;
  }, 201, req => ({ lockTenderId: req.params.id })));

  router.put('/projects/:id', handler(true, async (db, req, user) => {
    const project = await owned(db, 'projects', req.params.id, user);
    const saved = await db.put('projects', update(project, schemas.projects.parse(req.body), user));
    await log(db, project.parentId, user, 'Project updated');
    return saved;
  }, 200, req => ({ lockUserId: req.user.id })));

  router.get('/notifications', handler(false, async (db, req) => {
    const { notifications } = await overview(db, req.user);
    const unreadOnly = req.query.unreadOnly === 'true';
    const filtered = unreadOnly ? notifications.filter(n => !n.read) : notifications;
    const { page, limit, offset } = parsePagination(req.query, 50, 100);
    return {
      _items: filtered.slice(offset, offset + limit),
      _meta: {
        page,
        limit,
        total: filtered.length,
        unreadCount: notifications.filter(n => !n.read).length,
        totalPages: Math.max(1, Math.ceil(filtered.length / limit))
      }
    };
  }));

  router.put('/notifications', handler(true, async (db, req, user) => {
    const { notifications } = await overview(db, req.user);
    if (typeof req.body.read !== 'boolean') fail(400, 'Set a valid read state.');
    const targets = req.body.id ? [find(notifications, req.body.id)] : notifications;
    const current = await list(db, 'notifications', user);
    for (const item of targets) {
      const row = current.find(r => r.key === item.id);
      if (row && !req.body.read) await db.remove('notifications', row.id);
      if (!row && req.body.read) await add(db, 'notifications', { key: item.id, priority: item.priority, link: item.link }, user, user);
    }
    return null;
  }, 200, req => ({ lockUserId: req.user.id })));

  router.post(
    '/tenders/:id/documents',
    uploadLimit,
    async (req, res, next) => {
      await repo.read(db => owned(db, 'tenders', req.params.id, req.user.id));
      next();
    },
    limitUploads,
    runUpload(upload.single('file')),
    async (req, res, next) => {
      try {
        if (req._isUploadAborted?.() || res.writableEnded) {
          return;
        }
        const doc = await repo.write(async db => {
          const row = await owned(db, 'tenders', req.params.id, req.user.id);
          if ((await db.count('tender_documents', { parentId: row.id })) >= 20) {
            fail(409, 'This tender already holds 20 documents.');
          }
          if (req._isUploadAborted?.()) {
            fail(499, 'Upload was interrupted.');
          }
          const created = await add(db, 'tender_documents', document(req.file), row.id, req.user.id);
          await log(db, row.id, req.user.id, 'Document uploaded · ' + created.name);
          return metadata(created);
        }, { lockTenderId: req.params.id });

        if (!res.writableEnded) {
          res.status(201).json({ success: true, data: doc });
        }
      } catch (error) {
        next(error);
      } finally {
        req._finishUploadWork?.();
      }
    }
  );

  router.get('/tenders/:id/documents/:doc', handler(false, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    const doc = find(await list(db, 'tender_documents', row.id, { exclude: ['content'] }), req.params.doc);
    return metadata(doc);
  }));

  router.delete('/tenders/:id/documents/:doc', handler(true, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    const doc = find(await list(db, 'tender_documents', row.id, { exclude: ['content'] }), req.params.doc);
    if (doc.status === 'Processing' && Date.now() - Date.parse(doc.updatedAt) < 300000) {
      fail(409, 'Cannot delete document while analysis is in progress.');
    }
    await db.remove('tender_documents', doc.id);
    await log(db, row.id, user, 'Document removed · ' + doc.name);
    return { id: doc.id };
  }, 200, req => ({ lockTenderId: req.params.id })));

  router.get('/tenders/:id/documents/:doc/file', async (req, res) => {
    const doc = await repo.read(async db => {
      const row = await owned(db, 'tenders', req.params.id, req.user.id);
      const docRow = await db.get('tender_documents', req.params.doc);
      if (!docRow || docRow.parentId !== row.id) fail(404, 'Record not found.');
      return docRow;
    });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.attachment(doc.name).type(doc.type).send(Buffer.from(doc.content, 'base64'));
  });

  router.post('/tenders/:id/documents/:doc/analyze', extractionLimit, async (req, res) => {
    const user = req.user.id;
    const ac = new AbortController();
    const onAbortedClose = () => {
      if (!res.writableFinished) ac.abort();
    };
    res.once('close', onAbortedClose);

    const { previous, doc } = await repo.write(async db => {
      const row = await owned(db, 'tenders', req.params.id, user);
      const docRow = await db.get('tender_documents', req.params.doc);
      if (!docRow || docRow.parentId !== row.id) fail(404, 'Record not found.');

      if (docRow.status === 'Processing' && Date.now() - Date.parse(docRow.updatedAt) < 300000) {
        fail(409, 'Analysis is already in progress.');
      }

      const updated = await db.put('tender_documents', update(docRow, { status: 'Processing', error: null }, user));
      return { previous: metadata(docRow), doc: updated };
    }, { lockTenderId: req.params.id });

    let data;
    try {
      const extractedText = await extractFn(doc, { signal: ac.signal });
      data = {
        status: 'Analyzed',
        analysis: await (async () => {
          const base = deterministicAnalyze({ text: extractedText, name: doc.name });
          const injection = detectPromptInjection(extractedText);
          const provider = getProviderConfig();
          const model = provider.enabled ? await runOptionalModelAnalysis(extractedText) : null;
          return {
            ...base,
            analysisVersion: ANALYSIS_VERSION,
            promptInjection: injection,
            modelAnalysis: model
          };
        })(),
        error: null
      };
    } catch (error) {
      if ([499, 503, 504].includes(error.status)) {
        await repo.write(async db => {
          const current = await db.get('tender_documents', doc.id, { exclude: ['content'] });
          if (!current || current.parentId !== doc.parentId) return;
          if (current.updatedAt !== doc.updatedAt) {
            fail(409, 'A newer analysis is available.');
          }
          await db.put(
            'tender_documents',
            update(
              { ...current, content: doc.content },
              {
                status: previous.status === 'Processing' ? (previous.analysis ? 'Analyzed' : 'Uploaded') : previous.status,
                analysis: previous.analysis ?? null,
                error: previous.error ?? null
              },
              user
            )
          );
        }, { lockTenderId: doc.parentId });

        res.removeListener('close', onAbortedClose);
        if (!res.writableEnded) {
          return res.status(error.status === 499 ? 499 : error.status).json({
            success: false,
            message:
              error.status === 504
                ? 'Document processing timed out. Please retry.'
                : 'Document processing temporarily unavailable. Please retry.',
            errors: []
          });
        }
        return;
      }
      console.error('Document parse error:', error);
      data = {
        status: 'Failed',
        analysis: null,
        error: 'The file could not be parsed.'
      };
    } finally {
      res.removeListener('close', onAbortedClose);
    }

    const saved = await repo.write(async db => {
      const current = await db.get('tender_documents', doc.id);
      if (!current || current.parentId !== doc.parentId) fail(404, 'Record not found.');
      if (current.updatedAt !== doc.updatedAt) {
        fail(409, 'A newer analysis is available.');
      }

      const row = await db.put('tender_documents', update(current, data, user));
      await log(
        db,
        doc.parentId,
        user,
        'Document analysis ' + (data.status === 'Analyzed' ? 'completed' : 'failed') + ' · ' + doc.name
      );
      return row;
    }, { lockTenderId: doc.parentId });

    res.json({ success: true, data: metadata(saved) });
  });

  router.get('/tenders/:id/intelligence/status', handler(false, async (db, req, user) => {
    await owned(db, 'tenders', req.params.id, user);
    return { analysisVersion: ANALYSIS_VERSION, provider: getProviderConfig() };
  }));

  router.post('/tenders/:id/documents/ask', handler(false, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    const question = z.string().trim().min(2).max(500).parse(req.body?.question ?? '');
    const docs = await list(db, 'tender_documents', row.id, { exclude: ['content'] });
    const analyzed = docs.filter(d => d.status === 'Analyzed' && d.analysis);
    return answerDocumentQuestion(question, analyzed);
  }));

  router.post('/tenders/:id/documents/compare', handler(false, async (db, req, user) => {
    const row = await owned(db, 'tenders', req.params.id, user);
    const body = z.object({
      baseDocId: z.string().min(1),
      targetDocId: z.string().min(1)
    }).parse(req.body ?? {});
    const docs = await list(db, 'tender_documents', row.id, { exclude: ['content'] });
    const baseDoc = find(docs, body.baseDocId);
    const targetDoc = find(docs, body.targetDocId);
    return compareDocuments(baseDoc, targetDoc);
  }));

  return router;
}

function groupByParent(rows) {
  const map = new Map();
  for (const row of rows) {
    let bucket = map.get(row.parentId);
    if (!bucket) {
      bucket = [];
      map.set(row.parentId, bucket);
    }
    bucket.push(row);
  }
  return map;
}

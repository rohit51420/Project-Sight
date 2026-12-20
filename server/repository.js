import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { sqlStore } from './sqlStore.js';
import { runMigrations, migrationStatus } from './migrations.js';

export const parents = {
  tenders: 'users',
  tender_documents: 'tenders',
  boq_items: 'tenders',
  compliance_requirements: 'tenders',
  risk_assessments: 'tenders',
  quotations: 'tenders',
  quotation_items: 'quotations',
  projects: 'tenders',
  project_tasks: 'projects',
  project_milestones: 'projects',
  notifications: 'users',
  activity: 'tenders',
  password_resets: 'users',
  sessions: 'users'
};

export const create = (body, parentId, actor) => ({
  ...body,
  id: randomUUID(),
  parentId,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  createdBy: actor,
  updatedBy: actor
});

export const update = (row, body, actor) => ({
  ...row,
  ...body,
  updatedAt: new Date().toISOString(),
  updatedBy: actor
});

function table(name) {
  if (name !== 'users' && !Object.hasOwn(parents, name)) throw new Error('Unknown table');
  return name;
}

function projectRow(row, exclude) {
  if (!row || !exclude?.length) return row;
  const copy = { ...row };
  for (const key of exclude) delete copy[key];
  return copy;
}

function jsonAdapter(draft) {
  const rows = name => (draft[table(name)] ??= []);

  const store = {
    async list(name, parent, options = {}) {
      let result = rows(name).filter(row => (parent === undefined || parent === null ? true : row.parentId === parent));
      if (options.orderBy) {
        const [field, dir = 'ASC'] = Array.isArray(options.orderBy) ? options.orderBy : [options.orderBy, 'ASC'];
        const mult = String(dir).toUpperCase() === 'DESC' ? -1 : 1;
        result = [...result].sort((a, b) => {
          const av = a[field] ?? '';
          const bv = b[field] ?? '';
          if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mult;
          return String(av).localeCompare(String(bv)) * mult;
        });
      }
      if (options.limit != null) {
        const o = Math.max(0, Math.trunc(Number(options.offset ?? 0)));
        const l = Math.max(1, Math.min(1000, Math.trunc(Number(options.limit))));
        result = result.slice(o, o + l);
      }
      return result.map(r => projectRow(r, options.exclude));
    },

    async get(name, id, options = {}) {
      const row = rows(name).find(r => r.id === id) ?? null;
      return projectRow(row, options.exclude);
    },

    async findOne(name, whereObj, options = {}) {
      const entries = Object.entries(whereObj ?? {});
      if (!entries.length) throw new Error('findOne requires criteria');
      const row = rows(name).find(r => entries.every(([k, v]) => r[k] === v)) ?? null;
      return projectRow(row, options.exclude);
    },

    async listByParentIds(name, parentIds, options = {}) {
      const set = new Set(parentIds.filter(Boolean));
      if (!set.size) return [];
      return rows(name)
        .filter(r => set.has(r.parentId))
        .map(r => projectRow(r, options.exclude));
    },

    async owned(type, id, userId, options = {}) {
      if (!Object.hasOwn(parents, type)) return null;
      const row = rows(type).find(r => r.id === id);
      if (!row) return null;
      if (parents[type] === 'users') {
        return row.parentId === userId ? projectRow(row, options.exclude) : null;
      }
      const parentOk = await store.owned(parents[type], row.parentId, userId);
      return parentOk ? projectRow(row, options.exclude) : null;
    },

    async count(name, whereObj = {}) {
      const entries = Object.entries(whereObj);
      if (!entries.length) return rows(name).length;
      return rows(name).filter(r => entries.every(([k, v]) => r[k] === v)).length;
    },

    async put(name, row) {
      draft[table(name)] = [...rows(name).filter(r => r.id !== row.id), row];
      return row;
    },

    async remove(name, id) {
      const before = rows(name).length;
      draft[table(name)] = rows(name).filter(r => r.id !== id);
      return before - draft[name].length;
    },

    async removeWhere(name, whereObj) {
      const entries = Object.entries(whereObj ?? {});
      if (!entries.length) throw new Error('removeWhere requires criteria');
      const before = rows(name).length;
      draft[table(name)] = rows(name).filter(r => !entries.every(([k, v]) => r[k] === v));
      return before - draft[name].length;
    },

    async consumePasswordReset(digestValue, nowMs) {
      const found = rows('password_resets').find(r => r.digest === digestValue && r.expires > nowMs);
      if (!found) return null;
      draft.password_resets = rows('password_resets').filter(r => r.id !== found.id);
      return found;
    },

    async queryTenders(userId, opts = {}) {
      let list = rows('tenders').filter(t => t.parentId === userId);
      if (opts.status && opts.status !== 'all') {
        list = list.filter(t => t.status === opts.status);
      } else if (opts.excludeArchived) {
        list = list.filter(t => t.status !== 'Archived');
      }
      if (opts.location) {
        list = list.filter(t => t.location === opts.location);
      }
      if (opts.q) {
        const needle = opts.q.trim().toLowerCase();
        list = list.filter(t =>
          [t.title, t.reference, t.authority, t.location].some(v => String(v ?? '').toLowerCase().includes(needle))
        );
      }
      if (opts.value === 'under') {
        list = list.filter(t => t.value < 5000000);
      } else if (opts.value === 'over') {
        list = list.filter(t => t.value >= 5000000);
      }
      if (opts.quotes === 'pending') {
        const quoteByTender = new Map(rows('quotations').map(q => [q.parentId, q]));
        list = list.filter(t => !['Won', 'Lost', 'Archived'].includes(t.status) && ['Draft', 'Under Review'].includes(quoteByTender.get(t.id)?.status));
      }
      if (opts.compliance === 'open') {
        const openSet = new Set(rows('compliance_requirements').filter(c => ['Pending', 'Missing'].includes(c.status)).map(c => c.parentId));
        list = list.filter(t => !['Won', 'Lost', 'Archived'].includes(t.status) && openSet.has(t.id));
      }

      const sortField = opts.sort === 'value' ? 'value' : opts.sort === 'created' ? 'createdAt' : opts.sort === 'updated' ? 'updatedAt' : opts.sort === 'title' ? 'title' : 'deadline';
      const defaultDesc = ['value', 'created', 'updated'].includes(opts.sort);
      const desc = opts.order ? opts.order === 'desc' : defaultDesc;
      return [...list].sort((a, b) => {
        const av = a[sortField] ?? '';
        const bv = b[sortField] ?? '';
        let cmp = 0;
        if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
        else cmp = String(av).localeCompare(String(bv));
        if (cmp === 0) cmp = a.id.localeCompare(b.id);
        return desc ? -cmp : cmp;
      });
    },

    async queryProjects(userId, opts = {}) {
      const userTenders = new Set(rows('tenders').filter(t => t.parentId === userId).map(t => t.id));
      let list = rows('projects').filter(p => userTenders.has(p.parentId));
      if (opts.status && opts.status !== 'all') {
        list = list.filter(p => p.status === opts.status);
      }
      if (opts.q) {
        const needle = opts.q.trim().toLowerCase();
        list = list.filter(p => [p.name, p.client, p.manager].some(v => String(v ?? '').toLowerCase().includes(needle)));
      }
      const sortField = opts.sort === 'progress' ? 'progress' : opts.sort === 'budget' ? 'budget' : opts.sort === 'created' ? 'createdAt' : 'end';
      const desc = opts.order === 'desc';
      list = [...list].sort((a, b) => {
        const av = a[sortField] ?? '';
        const bv = b[sortField] ?? '';
        const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
        return (cmp === 0 ? a.id.localeCompare(b.id) : cmp) * (desc ? -1 : 1);
      });
      const total = list.length;
      const o = Math.max(0, Math.trunc(Number(opts.offset ?? 0)));
      const l = Math.max(1, Math.min(1000, Math.trunc(Number(opts.limit ?? 50))));
      return { total, items: list.slice(o, o + l) };
    },

    async queryActivity(userId, opts = {}) {
      const tenderMap = new Map(rows('tenders').filter(t => t.parentId === userId).map(t => [t.id, t]));
      let list = rows('activity').filter(a => tenderMap.has(a.parentId) && (!opts.tenderId || a.parentId === opts.tenderId));
      list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
      const total = list.length;
      const o = Math.max(0, Math.trunc(Number(opts.offset ?? 0)));
      const l = Math.max(1, Math.min(1000, Math.trunc(Number(opts.limit ?? 20))));
      return {
        total,
        items: list.slice(o, o + l).map(a => {
          const t = tenderMap.get(a.parentId);
          return { ...a, tender: { id: t.id, title: t.title, reference: t.reference, status: t.status } };
        })
      };
    },

    async searchWorkspace(userId, query, { type = 'all', limit = 20 } = {}) {
      const needle = query.trim().toLowerCase();
      const cap = Math.max(1, Math.min(50, Math.trunc(Number(limit))));
      const userTenders = rows('tenders').filter(t => t.parentId === userId);
      const tenderMap = new Map(userTenders.map(t => [t.id, t]));
      const out = { tenders: [], documents: [], projects: [], compliance: [], boq: [] };

      if (type === 'all' || type === 'tenders') {
        out.tenders = userTenders
          .filter(t => [t.title, t.reference, t.authority, t.location, t.scope].some(v => String(v ?? '').toLowerCase().includes(needle)))
          .sort((a, b) => a.deadline.localeCompare(b.deadline))
          .slice(0, cap)
          .map(({ id, reference, title, authority, location, status, deadline, value }) => ({ id, reference, title, authority, location, status, deadline, value }));
      }
      if (type === 'all' || type === 'documents') {
        out.documents = rows('tender_documents')
          .filter(d => tenderMap.has(d.parentId) && d.name.toLowerCase().includes(needle))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, cap)
          .map(d => {
            const t = tenderMap.get(d.parentId);
            return { id: d.id, tenderId: d.parentId, name: d.name, extension: d.extension, size: d.size, status: d.status, createdAt: d.createdAt, tenderTitle: t.title, tenderReference: t.reference };
          });
      }
      if (type === 'all' || type === 'projects') {
        out.projects = rows('projects')
          .filter(p => tenderMap.has(p.parentId) && [p.name, p.client, p.manager].some(v => String(v ?? '').toLowerCase().includes(needle)))
          .sort((a, b) => a.end.localeCompare(b.end))
          .slice(0, cap)
          .map(({ id, parentId, name, client, status, progress, end, budget }) => ({ id, tenderId: parentId, name, client, status, progress, end, budget }));
      }
      if (type === 'all' || type === 'compliance') {
        out.compliance = rows('compliance_requirements')
          .filter(c => tenderMap.has(c.parentId) && [c.name, c.document, c.missingDocument].some(v => String(v ?? '').toLowerCase().includes(needle)))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, cap)
          .map(c => ({ id: c.id, tenderId: c.parentId, name: c.name, category: c.category, status: c.status, priority: c.priority, document: c.document, tenderTitle: tenderMap.get(c.parentId).title }));
      }
      if (type === 'all' || type === 'boq') {
        out.boq = rows('boq_items')
          .filter(b => tenderMap.has(b.parentId) && [b.name, b.description, b.category].some(v => String(v ?? '').toLowerCase().includes(needle)))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, cap)
          .map(b => ({ id: b.id, tenderId: b.parentId, name: b.name, category: b.category, unit: b.unit, quantity: b.quantity, rate: b.rate, tenderTitle: tenderMap.get(b.parentId).title }));
      }
      return out;
    }
  };
  return store;
}

export async function repository(url, file = '.data/store.json', dbOptions = {}) {
  if (url) {
    const pool = mysql.createPool({
      uri: url,
      dateStrings: true,
      decimalNumbers: true,
      timezone: 'Z',
      connectionLimit: dbOptions.connectionLimit ?? 10,
      waitForConnections: true,
      queueLimit: dbOptions.queueLimit ?? 50,
      connectTimeout: dbOptions.connectTimeoutMs ?? 10000,
      enableKeepAlive: true,
      ...(dbOptions.sslOptions ? { ssl: dbOptions.sslOptions } : {})
    });

    try {
      if (dbOptions.migrateOnStartup !== false) {
        await runMigrations(pool);
      }
    } catch (error) {
      await pool.end();
      throw error;
    }

    async function run(fn, write, lockScope = {}) {
      const db = await pool.getConnection();
      try {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await db.beginTransaction();
        if (write) {
          if (lockScope.lockTenderId) {
            await db.execute('SELECT id FROM tenders WHERE id=? FOR UPDATE', [lockScope.lockTenderId]);
          } else if (lockScope.lockUserId) {
            await db.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [lockScope.lockUserId]);
          } else if (lockScope.lockGlobal) {
            await db.query('SELECT id FROM workspace_lock WHERE id=1 FOR UPDATE');
          }
        }
        const result = await fn(sqlStore(db));
        await db.commit();
        return result;
      } catch (error) {
        await db.rollback();
        throw error;
      } finally {
        db.release();
      }
    }

    return {
      dialect: 'mysql',
      read: fn => run(fn, false),
      write: (fn, lockScope) => run(fn, true, lockScope),
      ready: async () => {
        await pool.query('SELECT 1');
        const status = await migrationStatus(pool);
        if (status.mismatches.length || status.pending.length) {
          throw new Error('Database schema is out of date.');
        }
        return status;
      },
      close: () => pool.end()
    };
  }

  await mkdir(dirname(file), { recursive: true });
  let state;
  try {
    state = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = {};
  }

  let queue = Promise.resolve();
  return {
    dialect: 'json',
    read: fn => queue.then(() => fn(jsonAdapter(structuredClone(state)))),
    write(fn) {
      const next = queue.then(async () => {
        const draft = structuredClone(state);
        const result = await fn(jsonAdapter(draft));
        await writeFile(file + '.tmp', JSON.stringify(draft), { mode: 0o600 });
        await rename(file + '.tmp', file);
        state = draft;
        return result;
      });
      queue = next.catch(() => {});
      return next;
    },
    ready: async () => ({ dialect: 'json', currentVersion: 'json-dev' }),
    close: async () => {}
  };
}

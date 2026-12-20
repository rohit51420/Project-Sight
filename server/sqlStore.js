// Known entity fields define the projection and parameterized write columns.
export const entities = {
  users: [
    'name',
    'email',
    'organization',
    'alerts',
    'demo',
    'hash',
    'version'
  ],
  tenders: [
    'reference',
    'title',
    'authority',
    'department',
    'location',
    'value',
    'deadline',
    'openingDate',
    'type',
    'status',
    'assignee',
    'scope',
    'notes',
    'demo',
    'rates',
    'decision'
  ],
  tender_documents: [
    'name',
    'type',
    'extension',
    'size',
    'status',
    'contentSha256',
    'content',
    'analysis',
    'error'
  ],
  boq_items: [
    'name',
    'category',
    'description',
    'unit',
    'quantity',
    'rate'
  ],
  compliance_requirements: [
    'name',
    'category',
    'status',
    'document',
    'missingDocument',
    'priority',
    'expiry',
    'remarks'
  ],
  risk_assessments: [
    'risks',
    'level'
  ],
  quotations: [
    'client',
    'project',
    'status',
    'terms',
    'rates'
  ],
  quotation_items: [
    'name',
    'category',
    'description',
    'unit',
    'quantity',
    'rate'
  ],
  projects: [
    'name',
    'client',
    'start',
    'end',
    'budget',
    'estimated',
    'actual',
    'manager',
    'status',
    'progress'
  ],
  project_tasks: [
    'name',
    'assignee',
    'start',
    'due',
    'status',
    'priority'
  ],
  project_milestones: [
    'name',
    'due',
    'status'
  ],
  notifications: [
    'key',
    'priority',
    'link'
  ],
  activity: [
    'message'
  ],
  password_resets: [
    'digest',
    'expires'
  ],
  sessions: [
    'expires',
    'revokedAt'
  ]
};

export const parentColumns = {
  tenders: 'user_id',
  tender_documents: 'tender_id',
  boq_items: 'tender_id',
  compliance_requirements: 'tender_id',
  risk_assessments: 'tender_id',
  quotations: 'tender_id',
  quotation_items: 'quotation_id',
  projects: 'tender_id',
  project_tasks: 'project_id',
  project_milestones: 'project_id',
  notifications: 'user_id',
  activity: 'tender_id',
  password_resets: 'user_id',
  sessions: 'user_id'
};

const dates = new Set(['openingDate', 'expiry']);
const structured = new Set(['rates', 'decision', 'analysis', 'risks']);
const switches = new Set(['alerts', 'demo']);
const snake = key => key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase());
const audit = ['createdAt', 'updatedAt', 'createdBy', 'updatedBy'];

function encode(key, value) {
  if (value == null || (dates.has(key) && !value)) return null;
  if (structured.has(key)) return JSON.stringify(value);
  if (key === 'createdAt' || key === 'updatedAt') return new Date(value);
  return value;
}

function decode(key, value) {
  if (value === null) return dates.has(key) ? '' : undefined;
  if (structured.has(key) && typeof value === 'string') return JSON.parse(value);
  if (switches.has(key)) return Boolean(value);
  if (key === 'createdAt' || key === 'updatedAt') {
    return typeof value === 'string' ? value.replace(' ', 'T') + 'Z' : new Date(value).toISOString();
  }
  return value;
}

export function escapeLike(term) {
  return String(term).replace(/[\\%_]/g, '\\$&');
}

function columns(table, exclude = []) {
  if (!Object.hasOwn(entities, table)) throw new Error('Unknown table');
  const excluded = new Set(exclude);
  const keys = ['id', ...entities[table], ...audit, ...(parentColumns[table] ? ['parentId'] : [])]
    .filter(k => !excluded.has(k));
  return keys.map(key => [key, key === 'parentId' ? parentColumns[table] : snake(key)]);
}

function mapRow(fields, row) {
  return Object.fromEntries(fields.map(([key, col]) => [key, decode(key, row[col])]));
}

function resolveCol(table, key) {
  const fields = columns(table);
  const found = fields.find(([k]) => k === key);
  if (!found) throw new Error(`Unknown column ${key} on ${table}`);
  return found[1];
}

function safePagination(limit, offset) {
  const l = limit == null ? null : Math.max(1, Math.min(1000, Math.trunc(Number(limit))));
  const o = offset == null ? 0 : Math.max(0, Math.trunc(Number(offset)));
  return { l, o };
}

export function sqlStore(db) {
  return {
    async list(name, parent, options = {}) {
      const fields = columns(name, options.exclude);
      const selectCols = fields.map(([, col]) => '`' + col + '`').join(',');
      const whereParts = [];
      const params = [];
      if (parent !== undefined && parent !== null) {
        if (!parentColumns[name]) throw new Error(`Table ${name} has no parent column`);
        whereParts.push('`' + parentColumns[name] + '`=?');
        params.push(parent);
      }
      const whereSql = whereParts.length ? ' WHERE ' + whereParts.join(' AND ') : '';
      let orderSql = '';
      if (options.orderBy) {
        const [field, dir = 'ASC'] = Array.isArray(options.orderBy) ? options.orderBy : [options.orderBy, 'ASC'];
        const col = resolveCol(name, field);
        const safeDir = String(dir).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
        orderSql = ` ORDER BY \`${col}\` ${safeDir}`;
      }
      const { l, o } = safePagination(options.limit, options.offset);
      const limitSql = l !== null ? ` LIMIT ${l} OFFSET ${o}` : '';
      const [rows] = await db.execute(`SELECT ${selectCols} FROM \`${name}\`${whereSql}${orderSql}${limitSql}`, params);
      return rows.map(row => mapRow(fields, row));
    },

    async get(name, id, options = {}) {
      const fields = columns(name, options.exclude);
      const selectCols = fields.map(([, col]) => '`' + col + '`').join(',');
      const [rows] = await db.execute(`SELECT ${selectCols} FROM \`${name}\` WHERE id=? LIMIT 1`, [id]);
      return rows[0] ? mapRow(fields, rows[0]) : null;
    },

    async findOne(name, whereObj, options = {}) {
      const fields = columns(name, options.exclude);
      const selectCols = fields.map(([, col]) => '`' + col + '`').join(',');
      const entries = Object.entries(whereObj ?? {});
      if (!entries.length) throw new Error('findOne requires criteria');
      const clauses = entries.map(([k]) => '`' + resolveCol(name, k) + '`=?');
      const params = entries.map(([, v]) => v);
      const [rows] = await db.execute(
        `SELECT ${selectCols} FROM \`${name}\` WHERE ${clauses.join(' AND ')} LIMIT 1`,
        params
      );
      return rows[0] ? mapRow(fields, rows[0]) : null;
    },

    async listByParentIds(name, parentIds, options = {}) {
      if (!parentColumns[name]) throw new Error(`Table ${name} has no parent column`);
      const unique = [...new Set(parentIds.filter(Boolean))];
      if (!unique.length) return [];
      const fields = columns(name, options.exclude);
      const selectCols = fields.map(([, col]) => '`' + col + '`').join(',');
      const parentCol = parentColumns[name];
      const results = [];
      // Batch in chunks of 500 to stay well within placeholder limits
      for (let i = 0; i < unique.length; i += 500) {
        const chunk = unique.slice(i, i + 500);
        const placeholders = chunk.map(() => '?').join(',');
        const [rows] = await db.execute(
          `SELECT ${selectCols} FROM \`${name}\` WHERE \`${parentCol}\` IN (${placeholders})`,
          chunk
        );
        for (const row of rows) {
          results.push(mapRow(fields, row));
        }
      }
      return results;
    },

    async owned(type, id, userId, options = {}) {
      if (!Object.hasOwn(parentColumns, type)) return null;
      const fields = columns(type, options.exclude);
      const selectCols = fields.map(([, col]) => 'c.`' + col + '`').join(',');
      if (parentColumns[type] === 'user_id') {
        const [rows] = await db.execute(
          `SELECT ${selectCols} FROM \`${type}\` c WHERE c.id=? AND c.user_id=? LIMIT 1`,
          [id, userId]
        );
        return rows[0] ? mapRow(fields, rows[0]) : null;
      }
      if (parentColumns[type] === 'tender_id') {
        const [rows] = await db.execute(
          `SELECT ${selectCols} FROM \`${type}\` c INNER JOIN tenders t ON t.id=c.tender_id WHERE c.id=? AND t.user_id=? LIMIT 1`,
          [id, userId]
        );
        return rows[0] ? mapRow(fields, rows[0]) : null;
      }
      if (parentColumns[type] === 'quotation_id') {
        const [rows] = await db.execute(
          `SELECT ${selectCols} FROM \`${type}\` c INNER JOIN quotations q ON q.id=c.quotation_id INNER JOIN tenders t ON t.id=q.tender_id WHERE c.id=? AND t.user_id=? LIMIT 1`,
          [id, userId]
        );
        return rows[0] ? mapRow(fields, rows[0]) : null;
      }
      if (parentColumns[type] === 'project_id') {
        const [rows] = await db.execute(
          `SELECT ${selectCols} FROM \`${type}\` c INNER JOIN projects p ON p.id=c.project_id INNER JOIN tenders t ON t.id=p.tender_id WHERE c.id=? AND t.user_id=? LIMIT 1`,
          [id, userId]
        );
        return rows[0] ? mapRow(fields, rows[0]) : null;
      }
      return null;
    },

    async count(name, whereObj = {}) {
      columns(name);
      const entries = Object.entries(whereObj);
      const clauses = entries.map(([k]) => '`' + resolveCol(name, k) + '`=?');
      const whereSql = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
      const [rows] = await db.execute(`SELECT COUNT(*) AS total FROM \`${name}\`${whereSql}`, entries.map(([, v]) => v));
      return Number(rows[0]?.total ?? 0);
    },

    async put(name, row) {
      const fields = columns(name);
      const cols = fields.map(([, col]) => '`' + col + '`');
      const updates = cols.filter(col => col !== '`id`').map(col => col + '=VALUES(' + col + ')');
      const values = fields.map(([key]) => encode(key, row[key]));
      await db.execute(
        'INSERT INTO `' + name + '` (' + cols.join(',') + ') VALUES (' + values.map(() => '?').join(',') + ') ON DUPLICATE KEY UPDATE ' + updates.join(','),
        values
      );
      return row;
    },

    async remove(name, id) {
      columns(name);
      const [result] = await db.execute('DELETE FROM `' + name + '` WHERE id=?', [id]);
      return Number(result.affectedRows ?? 0);
    },

    async removeWhere(name, whereObj) {
      columns(name);
      const entries = Object.entries(whereObj ?? {});
      if (!entries.length) throw new Error('removeWhere requires criteria');
      const clauses = entries.map(([k]) => '`' + resolveCol(name, k) + '`=?');
      const [result] = await db.execute(
        'DELETE FROM `' + name + '` WHERE ' + clauses.join(' AND '),
        entries.map(([, v]) => v)
      );
      return Number(result.affectedRows ?? 0);
    },

    async consumePasswordReset(digestValue, nowMs) {
      const [rows] = await db.execute(
        'SELECT id, user_id, digest, expires FROM password_resets WHERE digest=? AND expires>? LIMIT 1 FOR UPDATE',
        [digestValue, nowMs]
      );
      const row = rows[0];
      if (!row) return null;
      const [del] = await db.execute('DELETE FROM password_resets WHERE id=?', [row.id]);
      if (Number(del.affectedRows ?? 0) !== 1) return null;
      return { id: row.id, parentId: row.user_id, digest: row.digest, expires: row.expires };
    },

    async queryTenders(userId, opts = {}) {
      const fields = columns('tenders');
      const selectCols = fields.map(([, col]) => 't.`' + col + '`').join(',');
      const where = ['t.user_id=?'];
      const params = [userId];

      if (opts.status && opts.status !== 'all') {
        where.push('t.status=?');
        params.push(opts.status);
      } else if (opts.excludeArchived) {
        where.push("t.status<>'Archived'");
      }
      if (opts.location) {
        where.push('t.location=?');
        params.push(opts.location);
      }
      if (opts.q) {
        const like = '%' + escapeLike(opts.q.trim()) + '%';
        where.push('(t.title LIKE ? OR t.reference LIKE ? OR t.authority LIKE ? OR t.location LIKE ?)');
        params.push(like, like, like, like);
      }
      if (opts.value === 'under') {
        where.push('t.value < 5000000');
      } else if (opts.value === 'over') {
        where.push('t.value >= 5000000');
      }
      if (opts.quotes === 'pending') {
        where.push("t.status NOT IN ('Won','Lost','Archived') AND EXISTS (SELECT 1 FROM quotations q WHERE q.tender_id=t.id AND q.status IN ('Draft','Under Review'))");
      }
      if (opts.compliance === 'open') {
        where.push("t.status NOT IN ('Won','Lost','Archived') AND EXISTS (SELECT 1 FROM compliance_requirements cr WHERE cr.tender_id=t.id AND cr.status IN ('Pending','Missing'))");
      }

      const sortMap = {
        deadline: 't.deadline',
        value: 't.value',
        created: 't.created_at',
        updated: 't.updated_at',
        title: 't.title'
      };
      const sortCol = sortMap[opts.sort] ?? 't.deadline';
      const dir = opts.order === 'desc' ? 'DESC' : (opts.sort === 'value' || opts.sort === 'created' || opts.sort === 'updated') && !opts.order ? 'DESC' : 'ASC';
      const whereSql = ' WHERE ' + where.join(' AND ');
      const [rows] = await db.execute(
        `SELECT ${selectCols} FROM tenders t${whereSql} ORDER BY ${sortCol} ${dir}, t.id ASC`,
        params
      );
      return rows.map(row => mapRow(fields, row));
    },

    async queryProjects(userId, opts = {}) {
      const fields = columns('projects');
      const selectCols = fields.map(([, col]) => 'p.`' + col + '`').join(',');
      const where = ['t.user_id=?'];
      const params = [userId];
      if (opts.status && opts.status !== 'all') {
        where.push('p.status=?');
        params.push(opts.status);
      }
      if (opts.q) {
        const like = '%' + escapeLike(opts.q.trim()) + '%';
        where.push('(p.name LIKE ? OR p.client LIKE ? OR p.manager LIKE ?)');
        params.push(like, like, like);
      }
      const sortMap = { end: 'p.end', progress: 'p.progress', budget: 'p.budget', created: 'p.created_at' };
      const sortCol = sortMap[opts.sort] ?? 'p.end';
      const dir = opts.order === 'desc' ? 'DESC' : 'ASC';
      const whereSql = ' WHERE ' + where.join(' AND ');
      const [[countRow]] = await db.execute(
        `SELECT COUNT(*) AS total FROM projects p INNER JOIN tenders t ON t.id=p.tender_id${whereSql}`,
        params
      );
      const { l, o } = safePagination(opts.limit ?? 50, opts.offset ?? 0);
      const [rows] = await db.execute(
        `SELECT ${selectCols} FROM projects p INNER JOIN tenders t ON t.id=p.tender_id${whereSql} ORDER BY ${sortCol} ${dir}, p.id ASC LIMIT ${l} OFFSET ${o}`,
        params
      );
      return { total: Number(countRow?.total ?? 0), items: rows.map(row => mapRow(fields, row)) };
    },

    async queryActivity(userId, opts = {}) {
      const fields = columns('activity');
      const where = ['t.user_id=?'];
      const params = [userId];
      if (opts.tenderId) {
        where.push('a.tender_id=?');
        params.push(opts.tenderId);
      }
      const whereSql = ' WHERE ' + where.join(' AND ');
      const [[countRow]] = await db.execute(
        `SELECT COUNT(*) AS total FROM activity a INNER JOIN tenders t ON t.id=a.tender_id${whereSql}`,
        params
      );
      const { l, o } = safePagination(opts.limit ?? 20, opts.offset ?? 0);
      const [rows] = await db.execute(
        `SELECT a.*, t.title AS t_title, t.reference AS t_reference, t.status AS t_status FROM activity a INNER JOIN tenders t ON t.id=a.tender_id${whereSql} ORDER BY a.created_at DESC, a.id ASC LIMIT ${l} OFFSET ${o}`,
        params
      );
      return {
        total: Number(countRow?.total ?? 0),
        items: rows.map(row => ({
          ...mapRow(fields, row),
          tender: { id: row.tender_id, title: row.t_title, reference: row.t_reference, status: row.t_status }
        }))
      };
    },

    async searchWorkspace(userId, query, { type = 'all', limit = 20 } = {}) {
      const like = '%' + escapeLike(query.trim()) + '%';
      const cap = Math.max(1, Math.min(50, Math.trunc(Number(limit))));
      const out = { tenders: [], documents: [], projects: [], compliance: [], boq: [] };

      if (type === 'all' || type === 'tenders') {
        const [rows] = await db.execute(
          `SELECT id, reference, title, authority, location, status, deadline, value FROM tenders WHERE user_id=? AND (title LIKE ? OR reference LIKE ? OR authority LIKE ? OR location LIKE ? OR scope LIKE ?) ORDER BY deadline ASC LIMIT ${cap}`,
          [userId, like, like, like, like, like]
        );
        out.tenders = rows;
      }
      if (type === 'all' || type === 'documents') {
        const [rows] = await db.execute(
          `SELECT d.id, d.tender_id AS tenderId, d.name, d.extension, d.size, d.status, d.created_at AS createdAt, t.title AS tenderTitle, t.reference AS tenderReference FROM tender_documents d INNER JOIN tenders t ON t.id=d.tender_id WHERE t.user_id=? AND d.name LIKE ? ORDER BY d.created_at DESC LIMIT ${cap}`,
          [userId, like]
        );
        out.documents = rows.map(r => ({ ...r, createdAt: decode('createdAt', r.createdAt) }));
      }
      if (type === 'all' || type === 'projects') {
        const [rows] = await db.execute(
          `SELECT p.id, p.tender_id AS tenderId, p.name, p.client, p.status, p.progress, p.end, p.budget FROM projects p INNER JOIN tenders t ON t.id=p.tender_id WHERE t.user_id=? AND (p.name LIKE ? OR p.client LIKE ? OR p.manager LIKE ?) ORDER BY p.end ASC LIMIT ${cap}`,
          [userId, like, like, like]
        );
        out.projects = rows;
      }
      if (type === 'all' || type === 'compliance') {
        const [rows] = await db.execute(
          `SELECT c.id, c.tender_id AS tenderId, c.name, c.category, c.status, c.priority, c.document, t.title AS tenderTitle FROM compliance_requirements c INNER JOIN tenders t ON t.id=c.tender_id WHERE t.user_id=? AND (c.name LIKE ? OR c.document LIKE ? OR c.missing_document LIKE ?) ORDER BY c.updated_at DESC LIMIT ${cap}`,
          [userId, like, like, like]
        );
        out.compliance = rows;
      }
      if (type === 'all' || type === 'boq') {
        const [rows] = await db.execute(
          `SELECT b.id, b.tender_id AS tenderId, b.name, b.category, b.unit, b.quantity, b.rate, t.title AS tenderTitle FROM boq_items b INNER JOIN tenders t ON t.id=b.tender_id WHERE t.user_id=? AND (b.name LIKE ? OR b.description LIKE ? OR b.category LIKE ?) ORDER BY b.updated_at DESC LIMIT ${cap}`,
          [userId, like, like, like]
        );
        out.boq = rows;
      }

      return out;
    }
  };
}

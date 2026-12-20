export const version = '002';
export const name = 'ps03_indexes_and_constraints';

async function hasColumn(conn, table, column) {
  const [rows] = await conn.execute(
    'SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
    [table, column]
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

async function hasIndex(conn, table, indexName) {
  const [rows] = await conn.execute(
    'SELECT COUNT(*) AS count FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
    [table, indexName]
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

async function hasConstraint(conn, table, constraintName) {
  const [rows] = await conn.execute(
    'SELECT COUNT(*) AS count FROM information_schema.table_constraints WHERE table_schema=DATABASE() AND table_name=? AND constraint_name=?',
    [table, constraintName]
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

const columns = [
  ['tender_documents', 'content_sha256', 'CHAR(64) NULL AFTER `status`']
];

const indexes = [
  ['tenders', 'idx_tenders_user_created', '(`user_id`, `created_at`)'],
  ['tenders', 'idx_tenders_user_value', '(`user_id`, `value`)'],
  ['tenders', 'idx_tenders_user_location', '(`user_id`, `location`)'],
  ['tender_documents', 'idx_docs_tender_status', '(`tender_id`, `status`)'],
  ['tender_documents', 'idx_docs_tender_created', '(`tender_id`, `created_at`)'],
  ['tender_documents', 'idx_docs_status_updated', '(`status`, `updated_at`)'],
  ['boq_items', 'idx_boq_tender_cat', '(`tender_id`, `category`)'],
  ['compliance_requirements', 'idx_compliance_tender_status', '(`tender_id`, `status`)'],
  ['compliance_requirements', 'idx_compliance_tender_expiry', '(`tender_id`, `expiry`)'],
  ['projects', 'idx_projects_status_end', '(`status`, `end`)'],
  ['project_tasks', 'idx_tasks_proj_status_due', '(`project_id`, `status`, `due`)'],
  ['project_milestones', 'idx_milestones_proj_status_due', '(`project_id`, `status`, `due`)'],
  ['activity', 'idx_activity_tender_created', '(`tender_id`, `created_at`)'],
  ['password_resets', 'idx_resets_expires', '(`expires`)'],
  ['sessions', 'idx_sessions_user_active', '(`user_id`, `revoked_at`, `expires`)']
];

const constraints = [
  ['tenders', 'chk_tenders_value', 'CHECK (`value` >= 0)'],
  ['tenders', 'chk_tenders_dates', 'CHECK (`opening_date` IS NULL OR `opening_date` >= `deadline`)'],
  ['tender_documents', 'chk_docs_size', 'CHECK (`size` > 0 AND `size` <= 8388608)'],
  ['projects', 'chk_projects_amounts', 'CHECK (`budget` >= 0 AND `estimated` >= 0 AND `actual` >= 0)'],
  ['projects', 'chk_projects_dates', 'CHECK (`end` >= `start`)'],
  ['project_tasks', 'chk_tasks_dates', 'CHECK (`due` >= `start`)']
];

export const definition = JSON.stringify({ columns, indexes, constraints });

export async function up(conn) {
  for (const [table, col, def] of columns) {
    if (!(await hasColumn(conn, table, col))) {
      await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`);
    }
  }

  for (const [table, idx, cols] of indexes) {
    if (!(await hasIndex(conn, table, idx))) {
      await conn.query(`CREATE INDEX \`${idx}\` ON \`${table}\` ${cols}`);
    }
  }

  for (const [table, chk, expr] of constraints) {
    if (!(await hasConstraint(conn, table, chk))) {
      await conn.query(`ALTER TABLE \`${table}\` ADD CONSTRAINT \`${chk}\` ${expr}`);
    }
  }
}

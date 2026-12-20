import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIGRATIONS_DIR = fileURLToPath(new URL('../database/migrations/', import.meta.url));
const LOCK_NAME = 'projectsight_schema_migrations';

function checksum(content) {
  return createHash('sha256').update(content).digest('hex');
}

export async function loadMigrations(dir = MIGRATIONS_DIR) {
  const entries = (await readdir(dir)).filter(f => f.endsWith('.sql') || f.endsWith('.js')).sort();
  const list = [];

  for (const file of entries) {
    const match = file.match(/^(\d+)_(.+)\.(sql|js)$/);
    if (!match) {
      throw new Error(`Invalid migration filename: ${file}`);
    }
    const [, version, name, ext] = match;
    const fullPath = join(dir, file);

    if (ext === 'sql') {
      const sql = await readFile(fullPath, 'utf8');
      const statements = sql
        .split(';')
        .map(s => s.replace(/^\s*--.*$/gm, '').trim())
        .filter(Boolean);
      list.push({
        version,
        name,
        file,
        checksum: checksum(sql.replace(/\r\n/g, '\n')),
        async up(conn) {
          for (const stmt of statements) {
            await conn.query(stmt);
          }
        }
      });
    } else {
      const mod = await import(pathToFileURL(fullPath).href);
      if (typeof mod.up !== 'function') {
        throw new Error(`Migration module ${file} must export up(conn).`);
      }
      const source = typeof mod.definition === 'string' ? mod.definition : await readFile(fullPath, 'utf8');
      list.push({
        version: mod.version ?? version,
        name: mod.name ?? name,
        file,
        checksum: checksum(source.replace(/\r\n/g, '\n')),
        up: mod.up
      });
    }
  }

  // Verify unique deterministic ordering
  const seen = new Set();
  for (const m of list) {
    if (seen.has(m.version)) {
      throw new Error(`Duplicate migration version: ${m.version}`);
    }
    seen.add(m.version);
  }
  return list;
}

export async function runMigrations(pool, options = {}) {
  const migrations = await loadMigrations(options.dir);
  const conn = await pool.getConnection();
  let lockHeld = false;

  try {
    const [[lockRow]] = await conn.query('SELECT GET_LOCK(?, 30) AS acquired', [LOCK_NAME]);
    if (!lockRow || Number(lockRow.acquired) !== 1) {
      throw new Error('Could not acquire migration lock within timeout.');
    }
    lockHeld = true;

    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(64) PRIMARY KEY,
        name VARCHAR(250) NOT NULL,
        checksum CHAR(64) NOT NULL,
        applied_at DATETIME(3) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    const [existing] = await conn.query('SELECT version, name, checksum FROM schema_migrations ORDER BY version ASC');
    const byVersion = new Map(existing.map(row => [row.version, row]));
    const applied = [];

    for (const migration of migrations) {
      const prior = byVersion.get(migration.version);
      if (prior) {
        if (prior.checksum !== migration.checksum) {
          throw new Error(`Migration checksum mismatch for version ${migration.version} (${migration.name}).`);
        }
        continue;
      }

      await migration.up(conn);
      const now = new Date().toISOString().slice(0, 23).replace('T', ' ');
      await conn.execute(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
        [migration.version, migration.name, migration.checksum, now]
      );
      applied.push({ version: migration.version, name: migration.name, checksum: migration.checksum });
    }

    return {
      applied,
      total: migrations.length,
      currentVersion: migrations.at(-1)?.version ?? null
    };
  } finally {
    if (lockHeld) {
      try {
        await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]);
      } catch {
        // Connection close will release the session lock automatically
      }
    }
    conn.release();
  }
}

export async function migrationStatus(pool, options = {}) {
  const migrations = await loadMigrations(options.dir);
  const [rows] = await pool.query('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC');
  const appliedMap = new Map(rows.map(r => [r.version, r]));
  const pending = migrations.filter(m => !appliedMap.has(m.version)).map(m => ({ version: m.version, name: m.name }));
  const mismatches = migrations
    .filter(m => appliedMap.has(m.version) && appliedMap.get(m.version).checksum !== m.checksum)
    .map(m => m.version);
  return {
    appliedCount: rows.length,
    totalCount: migrations.length,
    currentVersion: rows.at(-1)?.version ?? null,
    pending,
    mismatches
  };
}

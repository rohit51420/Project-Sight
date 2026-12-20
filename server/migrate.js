import 'dotenv/config';
import mysql from 'mysql2/promise';
import { securityConfig } from './securityConfig.js';
import { runMigrations, migrationStatus } from './migrations.js';
import { securityLog } from './securityLog.js';

const config = securityConfig(process.env, { production: process.env.NODE_ENV === 'production' });
const url = config.databaseUrl || process.env.TEST_DATABASE_URL || '';

if (!url) {
  console.error('Set DATABASE_URL (or TEST_DATABASE_URL for local testing) to run MySQL migrations.');
  process.exit(1);
}

const checkOnly = process.argv.includes('--status');
const pool = mysql.createPool({
  uri: url,
  dateStrings: true,
  decimalNumbers: true,
  timezone: 'Z',
  connectionLimit: 2,
  ...(config.sslOptions ? { ssl: config.sslOptions } : {})
});

try {
  if (checkOnly) {
    const status = await migrationStatus(pool);
    console.log(JSON.stringify({ event: 'migration_status', ...status }));
    if (status.mismatches.length || status.pending.length) {
      process.exitCode = 1;
    }
  } else {
    const result = await runMigrations(pool);
    console.log(JSON.stringify({ event: 'migrations_completed', ...result }));
  }
} catch (error) {
  securityLog('migration_failed', { reason: 'database_migration_error' });
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

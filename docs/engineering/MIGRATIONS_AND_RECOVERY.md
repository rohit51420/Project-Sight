# Versioned Database Migrations and Recovery

## Migration Architecture

- **Runner**: `server/migrations.js` (`npm.cmd run migrate`, `node server/migrate.js [--status]`).
- **History Table**: `schema_migrations (version, name, checksum, applied_at)`.
- **Migration Definitions**: Ordered sequentially in `database/migrations/` (`001_baseline_schema.sql`, `002_ps03_indexes_and_constraints.js`, ...).
- **Consolidated Reference**: `database/schema.sql` documents the synchronized full schema.

## Safety Guarantees

1. **Advisory Locking**: Migrations acquire MySQL `GET_LOCK('projectsight_schema_migrations', 30)` on a dedicated connection and release it in `finally`, preventing concurrent instances from racing during startup or deploy.
2. **Checksum Verification**: Each migration computes a SHA-256 checksum over its canonical definition. If an already-applied migration's definition is modified, startup/migration fails loudly (`Migration checksum mismatch`) instead of silently drifting.
3. **MySQL DDL Implicit Commit Handling**: Because MySQL DDL (`CREATE TABLE`, `ALTER TABLE`, `CREATE INDEX`) commits implicitly, structural upgrades (`002_ps03_indexes_and_constraints.js`) inspect `information_schema.columns`, `information_schema.statistics`, and `information_schema.table_constraints` before applying each statement. Re-running after an interrupted DDL migration is safe and idempotent.
4. **No Destructive Startup Behavior**: Startup migrations (`MIGRATE_ON_STARTUP=true`) never run `DROP TABLE`, `DROP COLUMN`, or `TRUNCATE`. For multi-instance zero-downtime deployments, set `MIGRATE_ON_STARTUP=false` on app instances and execute `npm.cmd run migrate` as a gated pre-deploy step.

## Upgrade from PS-01 / PS-02

An existing PS-01 or PS-02 MySQL database has no `schema_migrations` table. Running `npm.cmd run migrate` (or startup initialization):

1. Creates `schema_migrations`.
2. Applies `001_baseline_schema.sql` using `CREATE TABLE IF NOT EXISTS` (restoring any missing tables like `sessions` from PS-01 while preserving all existing rows).
3. Applies `002_ps03_indexes_and_constraints.js` using `information_schema` checks to add `tender_documents.content_sha256`, performance indexes, and check constraints without losing existing records.

## Backup Before Upgrade

Always take a logical backup before upgrading an environment containing real or staging records (`mysqldump --single-transaction --routines --triggers --set-gtid-purged=OFF ...`). See PS-06 operational runbooks (`docs/operations/BACKUP_AND_RECOVERY.md`) for tested restore verification.

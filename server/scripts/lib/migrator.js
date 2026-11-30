import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from '../../src/config.js';

export const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db/migrations');

export async function listMigrationFiles() {
  const files = (await fs.readdir(MIGRATIONS_DIR)).filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
  return Promise.all(files.map(async (file) => {
    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    return { version: file.slice(0, 3), name: file, sql, checksum: crypto.createHash('sha256').update(sql).digest('hex') };
  }));
}

/**
 * Forward-only migration runner.
 *  - records version + SHA-256 checksum in schema_migrations; refuses to run if an applied file changed
 *  - serialises concurrent runs with GET_LOCK (two app instances booting at once cannot both migrate)
 *  - never drops or rewrites data; destructive statements are rejected in CI by check-migrations.js
 * MySQL DDL auto-commits, so take a backup first (`npm run backup`) — the deploy runbook does this.
 */
export async function migrate({ log = console, statusOnly = false } = {}) {
  const { default: mysql } = await import('mysql2/promise');
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true, timezone: 'Z', charset: 'utf8mb4_unicode_ci' });
  try {
    await conn.query("SET time_zone = '+00:00'");
    const [[lock]] = await conn.query("SELECT GET_LOCK('natureblends_migrate', 60) AS got");
    if (lock.got !== 1) throw new Error('Could not acquire migration lock (another migration is running)');
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(20) NOT NULL PRIMARY KEY,
      name VARCHAR(190) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      duration_ms INT NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [applied] = await conn.query('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
    const files = await listMigrationFiles();
    const appliedMap = new Map(applied.map((a) => [a.version, a]));
    for (const f of files) {
      const a = appliedMap.get(f.version);
      if (a && a.checksum !== f.checksum) throw new Error(`Migration ${f.name} was modified after being applied. Create a new migration instead.`);
    }
    const pending = files.filter((f) => !appliedMap.has(f.version));
    if (statusOnly) return { applied: applied.map((a) => a.name), pending: pending.map((p) => p.name) };
    for (const f of pending) {
      const t = Date.now();
      log.info('migration_start', { name: f.name });
      await conn.query(f.sql);
      await conn.query('INSERT INTO schema_migrations (version, name, checksum, duration_ms) VALUES (?, ?, ?, ?)', [f.version, f.name, f.checksum, Date.now() - t]);
      log.info('migration_done', { name: f.name, ms: Date.now() - t });
    }
    if (!pending.length) log.info('migrations_up_to_date', { count: files.length });
    return { applied: pending.map((p) => p.name) };
  } finally {
    await conn.query("SELECT RELEASE_LOCK('natureblends_migrate')").catch(() => {});
    await conn.end();
  }
}

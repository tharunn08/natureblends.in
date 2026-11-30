#!/usr/bin/env node
/**
 * CI guard for database safety. Fails the build when a migration:
 *   - contains destructive statements (DROP TABLE/DATABASE/COLUMN, TRUNCATE, DELETE FROM, RENAME, MODIFY/CHANGE COLUMN)
 *     unless the file carries an explicit, reviewed marker:  -- migration:allow-destructive <reason>
 *   - is not named NNN_snake_case.sql or reuses a version number
 *   - has been modified compared to the main branch (applied migrations are immutable)
 */
import { execSync } from 'node:child_process';
import { listMigrationFiles, MIGRATIONS_DIR } from './lib/migrator.js';
import path from 'node:path';

const DESTRUCTIVE = /\b(DROP\s+(TABLE|DATABASE|SCHEMA|COLUMN|INDEX)|TRUNCATE|DELETE\s+FROM|RENAME\s+(TABLE|COLUMN)|MODIFY\s+COLUMN|CHANGE\s+COLUMN|ALTER\s+TABLE\s+\S+\s+DROP)\b/i;
const files = await listMigrationFiles();
const problems = [];
const seen = new Set();

for (const f of files) {
  if (seen.has(f.version)) problems.push(`${f.name}: duplicate version ${f.version}`);
  seen.add(f.version);
  const code = f.sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  if (DESTRUCTIVE.test(code) && !/--\s*migration:allow-destructive\s+\S+/.test(f.sql)) {
    problems.push(`${f.name}: contains a destructive statement. Rewrite it as additive, or add "-- migration:allow-destructive <reason>" after review + backup.`);
  }
}

const base = process.env.MIGRATION_BASE_REF;
if (base) {
  try {
    const rel = path.relative(process.cwd(), MIGRATIONS_DIR);
    const changed = execSync(`git diff --name-status ${base} -- ${rel}`, { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    for (const line of changed) {
      const [status, file] = line.split(/\s+/);
      if (status !== 'A') problems.push(`${file}: existing migrations must never be modified or deleted (status ${status}).`);
    }
  } catch (err) {
    problems.push(`Could not diff migrations against ${base}: ${err.message}`);
  }
}

if (problems.length) {
  console.error('Migration check failed:\n - ' + problems.join('\n - '));
  process.exit(1);
}
console.log(`Migration check passed (${files.length} file${files.length === 1 ? '' : 's'}).`);

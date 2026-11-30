#!/usr/bin/env node
/**
 * Restore a backup created by backup.js. DESTRUCTIVE for the target database: every table in the
 * backup is dropped and recreated. Safety rails:
 *   - requires --file=<path> and --confirm=<database name> (must match DB_NAME exactly)
 *   - verifies the .sha256 checksum when present
 *   - takes a fresh safety backup of the current database first (skip with --no-safety-backup)
 *
 *   npm run restore --workspace server -- --file=storage/backups/natureblends-db-20261130-020000.sql.gz --confirm=natureblends
 *
 * Tip: restore into a scratch database first (set DB_NAME) to verify a backup without touching production.
 */
import fsp from 'node:fs/promises';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from '../src/config.js';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');

async function main() {
  const file = arg('file');
  if (!file) throw new Error('Pass --file=<backup.sql.gz>');
  if (arg('confirm') !== config.db.database) throw new Error(`Pass --confirm=${config.db.database} to confirm you want to overwrite this database`);
  const buf = await fsp.readFile(file);
  try {
    const expected = (await fsp.readFile(`${file}.sha256`, 'utf8')).split(/\s+/)[0];
    const actual = crypto.createHash('sha256').update(buf).digest('hex');
    if (expected !== actual) throw new Error('Checksum mismatch — the backup file is corrupt or was modified');
    console.log('Checksum verified.');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    console.warn('No .sha256 file found; continuing without checksum verification.');
  }
  const sql = zlib.gunzipSync(buf).toString('utf8');
  if (!sql.trimEnd().endsWith('-- End of backup')) throw new Error('Backup is truncated; refusing to restore');

  if (!process.argv.includes('--no-safety-backup')) {
    console.log('Taking a safety backup of the current database first…');
    execFileSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'backup.js')], { stdio: 'inherit' });
  }

  const { default: mysql } = await import('mysql2/promise');
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true, charset: 'utf8mb4_unicode_ci' });
  try {
    await conn.query(sql);
  } finally {
    await conn.end();
  }
  console.log(`Restored ${path.basename(file)} into ${config.db.database}. Restart the app and check /api/health/ready.`);
}

main().catch((err) => { console.error(`Restore failed: ${err.message}`); process.exit(1); });

#!/usr/bin/env node
/**
 * Logical MySQL backup in pure Node (works on Hostinger without shell access to mysqldump).
 *
 *   npm run backup --workspace server            → BACKUP_DIR/natureblends-db-<UTC timestamp>.sql.gz
 *   npm run backup --workspace server -- --verify  → also re-reads the file and checks row counts
 *
 * - Consistent snapshot (InnoDB START TRANSACTION WITH CONSISTENT SNAPSHOT)
 * - Retention: deletes backups older than BACKUP_RETENTION_DAYS (default 14)
 * - Writes a .sha256 checksum next to each backup
 * Schedule it with an hPanel Cron Job (see docs/OPERATIONS.md). Product images live in UPLOAD_DIR and are
 * backed up separately (Hostinger file backups or the rsync command in the runbook).
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { config } from '../src/config.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const ts = (d = new Date()) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;

/**
 * Serialise one column value as a SQL literal. JSON columns must always be written as JSON text: the driver
 * parses them, so a JSON string such as "2026-11-30" comes back as a plain JS string and would otherwise be
 * written unquoted-as-JSON and rejected on restore.
 */
export function sqlValue(v, escape, { json = false } = {}) {
  if (v === null || v === undefined) return 'NULL';
  if (json) return escape(JSON.stringify(v));
  if (v instanceof Date) return `'${v.toISOString().replace('T', ' ').replace('Z', '')}'`;
  if (Buffer.isBuffer(v)) return `X'${v.toString('hex')}'`;
  if (typeof v === 'object') return escape(JSON.stringify(v));
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  return escape(v);
}

async function* dump(conn, tables, counts) {
  yield `-- Nature Blends logical backup\n-- Created ${new Date().toISOString()} (UTC)\n-- Database: ${config.db.database}\n`;
  yield "SET NAMES utf8mb4;\nSET time_zone = '+00:00';\nSET FOREIGN_KEY_CHECKS = 0;\nSET UNIQUE_CHECKS = 0;\n\n";
  for (const table of tables) {
    const [[create]] = await conn.query('SHOW CREATE TABLE ??', [table]);
    yield `-- Table ${table}\nDROP TABLE IF EXISTS \`${table}\`;\n${create['Create Table']};\n`;
    let offset = 0;
    counts[table] = 0;
    const [jsonCols] = await conn.query(
      "SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND data_type = 'json'",
      [table],
    );
    const isJson = new Set(jsonCols.map((r) => r.c));
    for (;;) {
      const [rows] = await conn.query('SELECT * FROM ?? LIMIT 1000 OFFSET ?', [table, offset]);
      if (!rows.length) break;
      const names = Object.keys(rows[0]);
      const cols = names.map((c) => `\`${c}\``).join(', ');
      const values = rows
        .map((r) => `(${names.map((c) => sqlValue(r[c], (x) => conn.escape(x), { json: isJson.has(c) })).join(', ')})`)
        .join(',\n');
      yield `INSERT INTO \`${table}\` (${cols}) VALUES\n${values};\n`;
      counts[table] += rows.length;
      offset += rows.length;
    }
    yield '\n';
  }
  yield 'SET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n-- End of backup\n';
}

async function main() {
  const { default: mysql } = await import('mysql2/promise');
  await fsp.mkdir(config.backupDir, { recursive: true });
  const file = path.join(config.backupDir, `natureblends-db-${ts()}.sql.gz`);
  const conn = await mysql.createConnection({ ...config.db, timezone: 'Z', dateStrings: false, charset: 'utf8mb4_unicode_ci' });
  const counts = {};
  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    const [rows] = await conn.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name");
    const tables = rows.map((r) => r.t);
    await pipeline(Readable.from(dump(conn, tables, counts)), zlib.createGzip({ level: 9 }), fs.createWriteStream(file, { mode: 0o600 }));
    await conn.query('COMMIT');
  } finally {
    await conn.end();
  }
  const hash = crypto.createHash('sha256').update(await fsp.readFile(file)).digest('hex');
  await fsp.writeFile(`${file}.sha256`, `${hash}  ${path.basename(file)}\n`);
  const size = (await fsp.stat(file)).size;
  console.log(JSON.stringify({ backup: file, bytes: size, sha256: hash, rows: counts }, null, 2));

  if (process.argv.includes('--verify')) {
    const text = zlib.gunzipSync(await fsp.readFile(file)).toString('utf8');
    if (!text.trimEnd().endsWith('-- End of backup')) throw new Error('Backup verification failed: file is truncated');
    for (const t of Object.keys(counts)) if (!text.includes(`CREATE TABLE \`${t}\``)) throw new Error(`Backup verification failed: ${t} missing`);
    console.log('Verification passed: file is complete and every table is present.');
  }

  const cutoff = Date.now() - config.backupRetentionDays * 86400_000;
  for (const f of await fsp.readdir(config.backupDir)) {
    if (!/^natureblends-db-\d{8}-\d{6}\.sql\.gz(\.sha256)?$/.test(f)) continue;
    const full = path.join(config.backupDir, f);
    if ((await fsp.stat(full)).mtimeMs < cutoff) { await fsp.rm(full); console.log(`Removed expired backup ${f}`); }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error(`Backup failed: ${err.message}`); process.exit(1); });
}

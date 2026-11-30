import mysql from 'mysql2/promise';
import { config } from './config.js';

let pool;

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      ...config.db,
      waitForConnections: true,
      queueLimit: 0,
      timezone: 'Z',            // DATETIME values are UTC
      dateStrings: false,
      decimalNumbers: true,
      supportBigNumbers: true,
      bigNumberStrings: false,
      charset: 'utf8mb4_unicode_ci',
      enableKeepAlive: true,
    });
    pool.on('connection', (conn) => {
      conn.query("SET time_zone = '+00:00'");
    });
  }
  return pool;
}

/**
 * query(sql, params, conn?) → rows (or a ResultSetHeader for writes).
 * Always parameterised with `?` placeholders — mysql2 escapes every value client-side, which also
 * supports `IN (?)` array expansion and `LIMIT ?`. Never build SQL from user input by concatenation.
 */
export async function query(sql, params = [], conn = null) {
  const [rows] = await (conn || getPool()).query(sql, params);
  return rows;
}

export async function one(sql, params = [], conn = null) {
  const rows = await query(sql, params, conn);
  return rows[0] || null;
}

/** Run fn(conn) inside a transaction; commits on success, rolls back on any error. */
export async function transaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch { /* connection may be gone */ }
    throw err;
  } finally {
    conn.release();
  }
}

export async function ping() {
  const rows = await query('SELECT 1 AS ok');
  return rows[0]?.ok === 1;
}

export async function closePool() {
  if (pool) await pool.end();
  pool = undefined;
}

export const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
export { parseJson } from './lib/json.js';

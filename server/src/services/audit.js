import { query, json } from '../db.js';
import { log } from '../logger.js';

/** Append-only admin audit trail. Never throws into the caller's request. */
export async function audit(req, action, { entityType = null, entityId = null, summary, meta = null } = {}, conn = null) {
  try {
    await query(
      'INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, summary, meta, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req?.admin?.id || null, action, entityType, entityId === null ? null : String(entityId), String(summary).slice(0, 255), json(meta), req?.ip?.slice(0, 45) || null],
      conn,
    );
  } catch (err) {
    log.error('audit_write_failed', { action, err });
    if (conn) throw err; // inside a transaction the audit row is part of the unit of work
  }
}

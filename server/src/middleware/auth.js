import { query, one } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/security.js';
import { httpError } from './http.js';

const COOKIE = { admin: 'nb_admin', customer: 'nb_session' };

/** Role → permissions. Owners can do everything; staff handle day-to-day fulfilment only. */
export const PERMISSIONS = {
  owner: ['*'],
  manager: ['analytics:read', 'catalog:write', 'pricing:write', 'inventory:write', 'orders:write', 'payments:write', 'customers:read', 'coupons:write', 'content:write', 'audit:read', 'export', 'reviews:write'],
  staff: ['orders:write', 'inventory:write', 'customers:read', 'catalog:read'],
};
export const can = (admin, perm) => !!admin && (PERMISSIONS[admin.role] || []).some((p) => p === '*' || p === perm || (perm === 'catalog:read' && p === 'catalog:write'));

function cookieOptions(type) {
  const maxAge = type === 'admin' ? config.adminSessionHours * 3600_000 : config.customerSessionDays * 86400_000;
  return { httpOnly: true, secure: config.cookieSecure, sameSite: type === 'admin' ? 'strict' : 'lax', path: '/', maxAge };
}

export async function createSession(req, res, type, subjectId) {
  const token = randomToken(32);
  const opts = cookieOptions(type);
  await query(
    'INSERT INTO sessions (token_hash, subject_type, subject_id, ip, user_agent, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [sha256(token), type, subjectId, req.ip?.slice(0, 45) || null, (req.get('user-agent') || '').slice(0, 255), new Date(Date.now() + opts.maxAge)],
  );
  res.cookie(COOKIE[type], token, opts);
}

export async function destroySession(req, res, type) {
  const token = req.cookies?.[COOKIE[type]];
  if (token) await query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [sha256(token)]);
  res.clearCookie(COOKIE[type], { path: '/' });
}

export async function revokeAllSessions(type, subjectId, exceptTokenHash = null) {
  await query(
    `UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE subject_type = ? AND subject_id = ? AND revoked_at IS NULL${exceptTokenHash ? ' AND token_hash <> ?' : ''}`,
    exceptTokenHash ? [type, subjectId, exceptTokenHash] : [type, subjectId],
  );
}

async function resolve(req, type) {
  const token = req.cookies?.[COOKIE[type]];
  if (!token || token.length > 100) return null;
  const hash = sha256(token);
  const row = await one(
    `SELECT s.id AS session_id, s.subject_id, s.last_seen_at FROM sessions s
      WHERE s.token_hash = ? AND s.subject_type = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3)`,
    [hash, type],
  );
  if (!row) return null;
  if (Date.now() - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
    query('UPDATE sessions SET last_seen_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.session_id]).catch(() => {});
  }
  return { ...row, token_hash: hash };
}

/** Attach req.customer / req.admin when a valid session cookie is present. Never throws for anonymous users. */
export async function loadSessions(req, _res, next) {
  const wantAdmin = req.path.startsWith('/api/admin');
  if (wantAdmin) {
    const s = await resolve(req, 'admin');
    if (s) {
      const admin = await one('SELECT id, email, name, role, is_active, must_change_password FROM admins WHERE id = ?', [s.subject_id]);
      if (admin?.is_active) req.admin = { ...admin, session_token_hash: s.token_hash };
    }
  } else if (req.path.startsWith('/api')) {
    const s = await resolve(req, 'customer');
    if (s) {
      const c = await one('SELECT id, email, name, phone, is_guest FROM customers WHERE id = ?', [s.subject_id]);
      if (c && !c.is_guest) req.customer = { ...c, session_token_hash: s.token_hash };
    }
  }
  next();
}

export function requireAdmin(permission) {
  return (req, _res, next) => {
    if (!req.admin) return next(httpError(401, 'Please sign in to the admin panel.'));
    if (permission && !can(req.admin, permission)) return next(httpError(403, 'Your role does not allow this action.'));
    next();
  };
}

export function requireCustomer(req, _res, next) {
  if (!req.customer) return next(httpError(401, 'Please sign in to continue.'));
  next();
}

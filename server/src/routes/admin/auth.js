import { Router } from 'express';
import { z } from 'zod';
import { query, one } from '../../db.js';
import { validate, httpError } from '../../middleware/http.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { createSession, destroySession, requireAdmin, revokeAllSessions, PERMISSIONS } from '../../middleware/auth.js';
import { verifyPassword, burnPasswordCheck, hashPassword, passwordProblems } from '../../lib/security.js';
import { audit } from '../../services/audit.js';

const r = Router();
r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// Per-IP and per-account throttling to slow down password guessing.
const ipLimit = rateLimit({ name: 'admin-login-ip', windowMs: 15 * 60_000, max: 20 });
const acctLimit = rateLimit({ name: 'admin-login-acct', windowMs: 15 * 60_000, max: 8, key: (req) => String(req.body?.email || '').toLowerCase() });

const profile = (a) => ({ id: a.id, name: a.name, email: a.email, role: a.role, mustChangePassword: !!a.must_change_password, permissions: PERMISSIONS[a.role] });

r.post('/login', ipLimit, acctLimit, validate(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) })), async (req, res) => {
  const { email, password } = req.valid.body;
  const admin = await one('SELECT * FROM admins WHERE email = ?', [email]);
  const ok = admin && admin.is_active ? await verifyPassword(password, admin.password_hash) : await burnPasswordCheck(password);
  if (!ok) {
    await audit(req, 'auth.login_failed', { entityType: 'admin', entityId: admin?.id ?? null, summary: `Failed admin sign-in for ${email}` });
    throw httpError(401, 'Email or password is incorrect.');
  }
  await query('UPDATE admins SET last_login_at = UTC_TIMESTAMP(3) WHERE id = ?', [admin.id]);
  await createSession(req, res, 'admin', admin.id);
  await audit({ ...req, admin }, 'auth.login', { entityType: 'admin', entityId: admin.id, summary: `${admin.name} signed in` });
  res.json({ admin: profile(admin) });
});

r.post('/logout', async (req, res) => {
  await destroySession(req, res, 'admin');
  res.json({ ok: true });
});

r.get('/me', requireAdmin(), (req, res) => res.json({ admin: profile(req.admin) }));

r.post('/change-password', requireAdmin(), rateLimit({ name: 'admin-pw', windowMs: 15 * 60_000, max: 10 }),
  validate(z.object({ current: z.string().min(1).max(200), password: z.string().min(12).max(200) })), async (req, res) => {
    const a = await one('SELECT password_hash FROM admins WHERE id = ?', [req.admin.id]);
    if (!(await verifyPassword(req.valid.body.current, a.password_hash))) throw httpError(400, 'Current password is incorrect.');
    const problems = passwordProblems(req.valid.body.password);
    if (problems.length) throw httpError(400, `Password needs ${problems.join(', ')}.`);
    await query('UPDATE admins SET password_hash = ?, must_change_password = 0 WHERE id = ?', [await hashPassword(req.valid.body.password), req.admin.id]);
    await revokeAllSessions('admin', req.admin.id, req.admin.session_token_hash);
    await audit(req, 'auth.password_changed', { entityType: 'admin', entityId: req.admin.id, summary: `${req.admin.name} changed their password` });
    res.json({ ok: true });
  });

export default r;

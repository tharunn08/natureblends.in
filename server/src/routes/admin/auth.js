import { Router } from 'express';
import { z } from 'zod';
import { query, one, transaction } from '../../db.js';
import { config } from '../../config.js';
import { validate, httpError } from '../../middleware/http.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { createSession, destroySession, requireAdmin, revokeAllSessions, PERMISSIONS } from '../../middleware/auth.js';
import { verifyPassword, burnPasswordCheck, hashPassword, passwordProblems, safeEqual, sha256, MIN_PASSWORD_LENGTH } from '../../lib/security.js';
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

/*
 * One-time owner setup — the only way to create the first admin without shell access.
 * Available only while (a) ADMIN_SETUP_TOKEN (32+ chars) is set in the server environment and (b) the admins
 * table is empty. The person must present that token; there are no default credentials, and once any admin
 * exists the endpoint is permanently closed (remove the variable afterwards).
 */
const setupLimit = rateLimit({ name: 'admin-setup', windowMs: 15 * 60_000, max: 10 });
const setupAvailable = async () => config.adminSetupToken.length >= 32 && !(await one('SELECT id FROM admins LIMIT 1'));

const recoveryAvailable = () => config.adminRecoveryToken.length >= 32;

r.get('/setup', async (_req, res) => res.json({ available: await setupAvailable(), recovery: recoveryAvailable() }));

r.post('/setup', setupLimit, validate(z.object({
  token: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(190),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
})), async (req, res) => {
  const { token, name, email, password } = req.valid.body;
  if (!(await setupAvailable())) throw httpError(404, 'Owner setup is not available.');
  if (!safeEqual(sha256(token), sha256(config.adminSetupToken))) {
    await audit(req, 'auth.setup_failed', { entityType: 'admin', summary: 'Owner setup attempted with an invalid token' });
    throw httpError(403, 'The setup token is not correct.');
  }
  const problems = passwordProblems(password);
  if (problems.length) throw httpError(400, `Password needs ${problems.join(', ')}.`);
  const passwordHash = await hashPassword(password);
  const adminId = await transaction(async (conn) => {
    // Lock the (empty) table range so two simultaneous setups cannot both succeed.
    if (await one('SELECT id FROM admins LIMIT 1 FOR UPDATE', [], conn)) throw httpError(404, 'Owner setup is not available.');
    const r2 = await query("INSERT INTO admins (name, email, role, password_hash) VALUES (?, ?, 'owner', ?)", [name, email, passwordHash], conn);
    return r2.insertId;
  });
  const admin = await one('SELECT * FROM admins WHERE id = ?', [adminId]);
  await createSession(req, res, 'admin', admin.id);
  await audit({ ...req, admin }, 'auth.owner_setup', { entityType: 'admin', entityId: admin.id, summary: `Owner account created for ${email} via one-time setup` });
  res.status(201).json({ admin: profile(admin) });
});

/*
 * Break-glass password recovery for when an admin forgets their password and no email provider is configured.
 * Available only while ADMIN_RECOVERY_TOKEN (32+ chars) is set in the server environment. The person must know the
 * token AND the admin's email; the password is replaced, every session of that admin is signed out, and the reset is
 * audited. Remove the variable again afterwards.
 */
const recoverLimit = rateLimit({ name: 'admin-recover', windowMs: 15 * 60_000, max: 10 });

r.post('/recover', recoverLimit, validate(z.object({
  token: z.string().min(1).max(200),
  email: z.string().trim().toLowerCase().email().max(190),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
})), async (req, res) => {
  const { token, email, password } = req.valid.body;
  if (!recoveryAvailable()) throw httpError(404, 'Password recovery is not enabled.');
  if (!safeEqual(sha256(token), sha256(config.adminRecoveryToken))) {
    await audit(req, 'auth.recovery_failed', { entityType: 'admin', summary: 'Password recovery attempted with an invalid code' });
    throw httpError(403, 'The recovery code is not correct.');
  }
  const admin = await one('SELECT * FROM admins WHERE email = ? AND is_active = 1', [email]);
  if (!admin) throw httpError(400, 'No active admin account uses that email address.');
  const problems = passwordProblems(password);
  if (problems.length) throw httpError(400, `Password needs ${problems.join(', ')}.`);
  await query('UPDATE admins SET password_hash = ?, must_change_password = 0 WHERE id = ?', [await hashPassword(password), admin.id]);
  await revokeAllSessions('admin', admin.id);
  await createSession(req, res, 'admin', admin.id);
  await audit({ ...req, admin }, 'auth.recovery_reset', { entityType: 'admin', entityId: admin.id, summary: `Password reset with the recovery code for ${email}` });
  res.json({ admin: profile({ ...admin, must_change_password: 0 }) });
});

r.post('/logout', async (req, res) => {
  await destroySession(req, res, 'admin');
  res.json({ ok: true });
});

r.get('/me', requireAdmin(), (req, res) => res.json({ admin: profile(req.admin) }));

r.post('/change-password', requireAdmin(), rateLimit({ name: 'admin-pw', windowMs: 15 * 60_000, max: 10 }),
  validate(z.object({ current: z.string().min(1).max(200), password: z.string().min(MIN_PASSWORD_LENGTH).max(200) })), async (req, res) => {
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

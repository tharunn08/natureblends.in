import { Router } from 'express';
import { z } from 'zod';
import { query, one, transaction } from '../../db.js';
import { config } from '../../config.js';
import { validate, httpError } from '../../middleware/http.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { requireCustomer, createSession, destroySession, revokeAllSessions } from '../../middleware/auth.js';
import { register, login, address, phone, id, email } from '../../lib/schemas.js';
import { hashPassword, verifyPassword, burnPasswordCheck, passwordProblems, randomToken, sha256 } from '../../lib/security.js';
import { audit } from '../../services/audit.js';
import { mergeCartOnLogin } from '../../services/cart.js';
import { sendMail } from '../../services/mailer.js';
import { listProducts } from '../../services/catalog.js';

const r = Router();
r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const authLimit = rateLimit({ name: 'customer-auth', windowMs: 15 * 60_000, max: 10 });

const me = (c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone });

r.post('/auth/register', authLimit, validate(register), async (req, res) => {
  const v = req.valid.body;
  const problems = passwordProblems(v.password);
  if (problems.length) throw httpError(400, `Password needs ${problems.join(', ')}.`, { fields: { password: problems.join(', ') } });
  const hash = await hashPassword(v.password);
  const existing = await one('SELECT id, is_guest FROM customers WHERE email = ?', [v.email]);
  let customerId;
  if (existing && !existing.is_guest) throw httpError(409, 'An account with this email already exists. Please sign in.');
  if (existing) {
    // A guest who ordered before: claim the record so their past orders appear in the account.
    await query('UPDATE customers SET name = ?, phone = COALESCE(?, phone), password_hash = ?, is_guest = 0 WHERE id = ?', [v.name, v.phone || null, hash, existing.id]);
    customerId = existing.id;
  } else {
    customerId = (await query('INSERT INTO customers (email, name, phone, password_hash, is_guest) VALUES (?, ?, ?, ?, 0)', [v.email, v.name, v.phone || null, hash])).insertId;
  }
  await createSession(req, res, 'customer', customerId);
  await mergeCartOnLogin(req, customerId);
  res.status(201).json({ customer: me({ id: customerId, ...v }) });
});

// Per-email throttle on the shared sign-in (in addition to the per-IP authLimit).
const acctLimit = rateLimit({ name: 'login-acct', windowMs: 15 * 60_000, max: 8, key: (req) => String(req.body?.email || '').toLowerCase() });

/**
 * One sign-in page for everyone. The same email + password form signs in a store admin (→ /admin) or a customer
 * (→ their account). An admin match wins; a customer whose email is also an admin still signs in as a customer with
 * the customer password. The error is identical whichever account type exists, so the form reveals nothing.
 */
r.post('/auth/login', authLimit, acctLimit, validate(login), async (req, res) => {
  const { email: em, password } = req.valid.body;
  const admin = await one('SELECT * FROM admins WHERE email = ? AND is_active = 1', [em]);
  const c = await one('SELECT * FROM customers WHERE email = ? AND is_guest = 0', [em]);

  if (admin && (await verifyPassword(password, admin.password_hash))) {
    await query('UPDATE admins SET last_login_at = UTC_TIMESTAMP(3) WHERE id = ?', [admin.id]);
    await createSession(req, res, 'admin', admin.id);
    await audit({ ...req, admin }, 'auth.login', { entityType: 'admin', entityId: admin.id, summary: `${admin.name} signed in (shared sign-in page)` });
    return res.json({ kind: 'admin', redirect: '/admin', admin: { name: admin.name, email: admin.email, role: admin.role } });
  }
  const ok = c ? await verifyPassword(password, c.password_hash) : !admin && (await burnPasswordCheck(password));
  if (!ok) {
    if (admin) await audit(req, 'auth.login_failed', { entityType: 'admin', entityId: admin.id, summary: `Failed sign-in for ${em}` });
    throw httpError(401, 'Email or password is incorrect.');
  }
  await query('UPDATE customers SET last_login_at = UTC_TIMESTAMP(3) WHERE id = ?', [c.id]);
  await createSession(req, res, 'customer', c.id);
  await mergeCartOnLogin(req, c.id);
  res.json({ kind: 'customer', customer: me(c) });
});

r.post('/auth/logout', async (req, res) => {
  await destroySession(req, res, 'customer');
  res.json({ ok: true });
});

r.get('/auth/me', (req, res) => res.json({ customer: req.customer ? me(req.customer) : null }));

r.post('/auth/password-reset/request', rateLimit({ name: 'reset', windowMs: 3600_000, max: 5 }), validate(z.object({ email })), async (req, res) => {
  const c = await one('SELECT id, name, email FROM customers WHERE email = ? AND is_guest = 0', [req.valid.body.email]);
  if (c) {
    const token = randomToken(32);
    await query("INSERT INTO password_resets (subject_type, subject_id, token_hash, expires_at) VALUES ('customer', ?, ?, UTC_TIMESTAMP(3) + INTERVAL 1 HOUR)", [c.id, sha256(token)]);
    await sendMail({ to: c.email, subject: 'Reset your Nature Blends password', text: `Hi ${c.name},\n\nReset your password: ${config.publicUrl}/account/reset?token=${token}\n\nThis link expires in 1 hour. If you did not ask for this, ignore this email.` });
  }
  res.json({ ok: true, message: 'If an account exists for that email, a reset link is on its way.' });
});

r.post('/auth/password-reset/confirm', authLimit, validate(z.object({ token: z.string().min(20).max(100), password: z.string().min(6).max(200) })), async (req, res) => {
  const { token, password } = req.valid.body;
  const problems = passwordProblems(password);
  if (problems.length) throw httpError(400, `Password needs ${problems.join(', ')}.`);
  const row = await one("SELECT * FROM password_resets WHERE token_hash = ? AND subject_type = 'customer' AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)", [sha256(token)]);
  if (!row) throw httpError(400, 'This reset link is invalid or has expired.');
  await transaction(async (conn) => {
    await query('UPDATE customers SET password_hash = ? WHERE id = ?', [await hashPassword(password), row.subject_id], conn);
    await query('UPDATE password_resets SET used_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.id], conn);
  });
  await revokeAllSessions('customer', row.subject_id);
  res.json({ ok: true, message: 'Password updated. Please sign in.' });
});

/* ── Account (signed-in) ── */
r.use('/account', requireCustomer);

r.patch('/account/profile', validate(z.object({ name: z.string().trim().min(1).max(120), phone: phone.optional().nullable() })), async (req, res) => {
  await query('UPDATE customers SET name = ?, phone = ? WHERE id = ?', [req.valid.body.name, req.valid.body.phone || null, req.customer.id]);
  res.json({ customer: me({ ...req.customer, ...req.valid.body }) });
});

r.post('/account/password', authLimit, validate(z.object({ current: z.string().min(1).max(200), password: z.string().min(6).max(200) })), async (req, res) => {
  const c = await one('SELECT password_hash FROM customers WHERE id = ?', [req.customer.id]);
  if (!(await verifyPassword(req.valid.body.current, c.password_hash))) throw httpError(400, 'Current password is incorrect.');
  const problems = passwordProblems(req.valid.body.password);
  if (problems.length) throw httpError(400, `Password needs ${problems.join(', ')}.`);
  await query('UPDATE customers SET password_hash = ? WHERE id = ?', [await hashPassword(req.valid.body.password), req.customer.id]);
  await revokeAllSessions('customer', req.customer.id, req.customer.session_token_hash);
  res.json({ ok: true });
});

r.get('/account/orders', async (req, res) => {
  const orders = await query(
    `SELECT o.order_number, o.placed_at, o.status, o.payment_status, o.payment_method, o.total_paise,
            (SELECT SUM(quantity) FROM order_items WHERE order_id = o.id) AS items,
            (SELECT image_key FROM order_items WHERE order_id = o.id ORDER BY id LIMIT 1) AS image
       FROM orders o WHERE o.customer_id = ? ORDER BY o.placed_at DESC LIMIT 100`,
    [req.customer.id],
  );
  res.json({ orders });
});

r.get('/account/addresses', async (req, res) => {
  res.json({ addresses: await query('SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC', [req.customer.id]) });
});

const addressInput = address.extend({ label: z.string().trim().max(40).optional().nullable(), is_default: z.boolean().default(false) });
async function saveAddress(req, addressId) {
  const a = req.valid.body;
  return transaction(async (conn) => {
    if (a.is_default) await query('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?', [req.customer.id], conn);
    if (addressId) {
      const r2 = await query(
        'UPDATE customer_addresses SET label=?, name=?, phone=?, line1=?, line2=?, city=?, state=?, postal_code=?, is_default=? WHERE id = ? AND customer_id = ?',
        [a.label || null, a.name, a.phone, a.line1, a.line2, a.city, a.state, a.postal_code, a.is_default ? 1 : 0, addressId, req.customer.id], conn,
      );
      if (!r2.affectedRows) throw httpError(404, 'Address not found.');
      return addressId;
    }
    return (await query(
      'INSERT INTO customer_addresses (customer_id, label, name, phone, line1, line2, city, state, postal_code, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [req.customer.id, a.label || null, a.name, a.phone, a.line1, a.line2, a.city, a.state, a.postal_code, a.is_default ? 1 : 0], conn,
    )).insertId;
  });
}
r.post('/account/addresses', validate(addressInput), async (req, res) => res.status(201).json({ id: await saveAddress(req) }));
r.put('/account/addresses/:id', validate(addressInput), async (req, res) => res.json({ id: await saveAddress(req, id.parse(req.params.id)) }));
r.delete('/account/addresses/:id', async (req, res) => {
  await query('DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?', [id.parse(req.params.id), req.customer.id]);
  res.json({ ok: true });
});

r.get('/account/wishlist', async (req, res) => {
  const ids = (await query('SELECT product_id FROM wishlists WHERE customer_id = ? ORDER BY created_at DESC', [req.customer.id])).map((w) => w.product_id);
  const items = ids.length ? (await listProducts({ ids, pageSize: 48 })).items : [];
  res.json({ productIds: ids, items });
});
r.post('/account/wishlist', validate(z.object({ productId: id })), async (req, res) => {
  await query('INSERT IGNORE INTO wishlists (customer_id, product_id) VALUES (?, ?)', [req.customer.id, req.valid.body.productId]);
  res.status(201).json({ ok: true });
});
r.delete('/account/wishlist/:productId', async (req, res) => {
  await query('DELETE FROM wishlists WHERE customer_id = ? AND product_id = ?', [req.customer.id, id.parse(req.params.productId)]);
  res.json({ ok: true });
});

export default r;

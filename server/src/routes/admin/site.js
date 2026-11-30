import { Router } from 'express';
import { z } from 'zod';
import { query, one } from '../../db.js';
import { validate, httpError } from '../../middleware/http.js';
import { requireAdmin, revokeAllSessions } from '../../middleware/auth.js';
import { id, paise } from '../../lib/schemas.js';
import { hashPassword, passwordProblems, randomToken } from '../../lib/security.js';
import { toCsv } from '../../lib/csv.js';
import { audit } from '../../services/audit.js';
import { getSettings, setSetting, CONTENT_KEYS, CONFIG_KEYS } from '../../services/settings.js';
import { config } from '../../config.js';

const r = Router();

/* ───────── Website content ───────── */

r.get('/content', requireAdmin('content:write'), async (_req, res) => {
  const s = await getSettings({ fresh: true });
  res.json({ content: Object.fromEntries(CONTENT_KEYS.map((k) => [k, s[k]])) });
});

const contentSchemas = {
  'content.announcement': z.object({ enabled: z.boolean(), text: z.string().trim().max(160), link: z.string().trim().max(200).optional().nullable() }),
  'content.home': z.object({
    hero_eyebrow: z.string().trim().max(120), hero_title: z.string().trim().min(1).max(160), hero_subtitle: z.string().trim().max(500),
    hero_cta_label: z.string().trim().max(40), hero_cta_link: z.string().trim().max(200), hero_image_key: z.string().trim().max(160).optional().nullable(),
    story_title: z.string().trim().max(160), story_body: z.string().trim().max(2000),
  }),
  'content.promises': z.array(z.string().trim().min(1).max(60)).max(16),
  'content.about': z.object({
    title: z.string().trim().max(160), body: z.string().trim().max(10000), marketed_by: z.string().trim().max(300),
    manufacturers: z.array(z.object({ range: z.string().trim().max(80), name: z.string().trim().max(300) })).max(10),
  }),
  'content.faq': z.array(z.object({ q: z.string().trim().min(1).max(200), a: z.string().trim().min(1).max(2000) })).max(50),
  'content.contact': z.object({ phone: z.string().trim().max(40), email: z.string().trim().max(190), whatsapp: z.string().trim().regex(/^[0-9]{0,15}$/), hours: z.string().trim().max(120), address: z.string().trim().max(300) }),
  'content.social': z.object({ instagram: z.string().trim().url().or(z.literal('')), facebook: z.string().trim().url().or(z.literal('')), youtube: z.string().trim().url().or(z.literal('')) }),
  'content.footer': z.object({ blurb: z.string().trim().max(400) }),
  'content.policies': z.object({ reviewed: z.boolean(), privacy: z.string().max(30000), terms: z.string().max(30000), shipping: z.string().max(30000), returns: z.string().max(30000) }),
};

r.put('/content/:key', requireAdmin('content:write'), async (req, res) => {
  const key = req.params.key;
  const schema = contentSchemas[key];
  if (!schema) throw httpError(404, 'Unknown content block.');
  const value = schema.parse(req.body);
  await setSetting(key, value, req.admin.id);
  await audit(req, 'content.update', { entityType: 'setting', entityId: key, summary: `Updated ${key.replace('content.', '')} content` });
  res.json({ ok: true, value });
});

/* ───────── Store settings ───────── */

const settingSchemas = {
  store: z.object({
    name: z.string().trim().min(1).max(120), tagline: z.string().trim().max(160), legal_name: z.string().trim().max(160), email: z.string().trim().email(),
    phone: z.string().trim().max(40), whatsapp: z.string().trim().regex(/^[0-9]{0,15}$/), currency: z.literal('INR'), timezone: z.string().refine((tz) => {
      try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
    }, 'Unknown timezone'), address: z.string().trim().max(300), gstin: z.string().trim().max(20),
  }),
  tax: z.object({ mode: z.literal('inclusive'), default_rate_bps: z.coerce.number().int().min(0).max(5000), placeholder: z.boolean() }),
  payments: z.object({ cod_enabled: z.boolean() }),
  inventory: z.object({ low_stock_default: z.coerce.number().int().min(0).max(10000) }),
  analytics: z.object({ include_test_orders: z.boolean() }),
  pricing: z.object({ placeholder: z.boolean() }),
};

r.get('/settings', requireAdmin(), async (_req, res) => {
  const s = await getSettings({ fresh: true });
  res.json({
    settings: Object.fromEntries(CONFIG_KEYS.map((k) => [k, s[k]])),
    environment: {
      paymentMode: config.payments.mode,
      razorpayConfigured: !!(config.payments.razorpayKeyId && config.payments.razorpayKeySecret),
      razorpayWebhookConfigured: !!config.payments.razorpayWebhookSecret,
      razorpayKeyMode: config.payments.razorpayKeyId.startsWith('rzp_live_') ? 'live' : config.payments.razorpayKeyId ? 'test' : null,
      publicUrl: config.publicUrl,
      nodeEnv: config.env,
    },
    shippingMethods: await query('SELECT * FROM shipping_methods ORDER BY sort_order, id'),
  });
});

r.put('/settings/:key', requireAdmin('settings:write'), async (req, res) => {
  const schema = settingSchemas[req.params.key];
  if (!schema) throw httpError(404, 'Unknown setting.');
  const value = schema.parse(req.body);
  await setSetting(req.params.key, value, req.admin.id);
  await audit(req, 'settings.update', { entityType: 'setting', entityId: req.params.key, summary: `Updated ${req.params.key} settings`, meta: value });
  res.json({ ok: true });
});

const shippingInput = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,30}$/), name: z.string().trim().min(1).max(80), description: z.string().trim().max(255).optional().nullable(),
  rate_paise: paise, free_above_paise: paise.nullable().optional(), eta_text: z.string().trim().max(60).optional().nullable(), is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(100).default(0),
});
r.post('/shipping-methods', requireAdmin('settings:write'), validate(shippingInput), async (req, res) => {
  const v = req.valid.body;
  await query('INSERT INTO shipping_methods (code, name, description, rate_paise, free_above_paise, eta_text, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [v.code, v.name, v.description, v.rate_paise, v.free_above_paise ?? null, v.eta_text, v.is_active ? 1 : 0, v.sort_order]);
  await audit(req, 'shipping.create', { summary: `Added shipping method ${v.name}` });
  res.status(201).json({ ok: true });
});
r.put('/shipping-methods/:id', requireAdmin('settings:write'), validate(shippingInput), async (req, res) => {
  const v = req.valid.body;
  await query('UPDATE shipping_methods SET code=?, name=?, description=?, rate_paise=?, free_above_paise=?, eta_text=?, is_active=?, sort_order=? WHERE id = ?', [v.code, v.name, v.description, v.rate_paise, v.free_above_paise ?? null, v.eta_text, v.is_active ? 1 : 0, v.sort_order, id.parse(req.params.id)]);
  await audit(req, 'shipping.update', { summary: `Updated shipping method ${v.name}` });
  res.json({ ok: true });
});

/* ───────── Reviews, messages, newsletter ───────── */

r.get('/reviews', requireAdmin('reviews:write'), async (req, res) => {
  const status = z.enum(['pending', 'approved', 'rejected', 'all']).default('pending').parse(req.query.status);
  res.json({ reviews: await query(`SELECT r.*, p.name AS product FROM reviews r JOIN products p ON p.id = r.product_id ${status === 'all' ? '' : 'WHERE r.status = ?'} ORDER BY r.created_at DESC LIMIT 200`, status === 'all' ? [] : [status]) });
});
r.patch('/reviews/:id', requireAdmin('reviews:write'), validate(z.object({ status: z.enum(['approved', 'rejected', 'pending']) })), async (req, res) => {
  await query('UPDATE reviews SET status = ? WHERE id = ?', [req.valid.body.status, id.parse(req.params.id)]);
  await audit(req, 'review.moderate', { entityType: 'review', entityId: req.params.id, summary: `Review ${req.valid.body.status}` });
  res.json({ ok: true });
});

r.get('/messages', requireAdmin('customers:read'), async (_req, res) => {
  res.json({ messages: await query('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 200') });
});
r.patch('/messages/:id', requireAdmin('customers:read'), validate(z.object({ status: z.enum(['new', 'read', 'archived']) })), async (req, res) => {
  await query('UPDATE contact_messages SET status = ? WHERE id = ?', [req.valid.body.status, id.parse(req.params.id)]);
  res.json({ ok: true });
});

r.get('/newsletter-export.csv', requireAdmin('export'), async (_req, res) => {
  const rows = await query('SELECT email, source, created_at FROM newsletter_subscribers WHERE unsubscribed_at IS NULL ORDER BY created_at DESC');
  res.type('text/csv').attachment('natureblends-newsletter.csv').send(toCsv(rows, [{ key: 'email', label: 'Email' }, { key: 'source', label: 'Source' }, { key: 'created_at', label: 'Subscribed (UTC)' }]));
});

/* ───────── Security: admin users, sessions, audit log ───────── */

r.get('/admins', requireAdmin('admins:manage'), async (_req, res) => {
  res.json({ admins: await query('SELECT id, name, email, role, is_active, must_change_password, last_login_at, created_at FROM admins ORDER BY created_at') });
});

r.post('/admins', requireAdmin('admins:manage'), validate(z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email(), role: z.enum(['owner', 'manager', 'staff']) })), async (req, res) => {
  const tempPassword = `${randomToken(9)}9a`;
  const v = req.valid.body;
  const r2 = await query('INSERT INTO admins (name, email, role, password_hash, must_change_password) VALUES (?, ?, ?, ?, 1)', [v.name, v.email, v.role, await hashPassword(tempPassword)]);
  await audit(req, 'admin.create', { entityType: 'admin', entityId: r2.insertId, summary: `Created ${v.role} account for ${v.email}` });
  // The temporary password is shown ONCE to the owner who created it and never stored in plain text.
  res.status(201).json({ id: r2.insertId, temporaryPassword: tempPassword });
});

r.patch('/admins/:id', requireAdmin('admins:manage'), validate(z.object({ role: z.enum(['owner', 'manager', 'staff']).optional(), is_active: z.boolean().optional() })), async (req, res) => {
  const adminId = id.parse(req.params.id);
  if (adminId === req.admin.id) throw httpError(400, 'You cannot change your own role or deactivate yourself.');
  const target = await one('SELECT * FROM admins WHERE id = ?', [adminId]);
  if (!target) throw httpError(404, 'Admin not found.');
  if (target.role === 'owner' && (req.valid.body.role && req.valid.body.role !== 'owner' || req.valid.body.is_active === false)) {
    const owners = await one("SELECT COUNT(*) AS n FROM admins WHERE role = 'owner' AND is_active = 1");
    if (Number(owners.n) <= 1) throw httpError(400, 'At least one active owner is required.');
  }
  await query('UPDATE admins SET role = COALESCE(?, role), is_active = COALESCE(?, is_active) WHERE id = ?', [req.valid.body.role ?? null, req.valid.body.is_active === undefined ? null : req.valid.body.is_active ? 1 : 0, adminId]);
  if (req.valid.body.is_active === false) await revokeAllSessions('admin', adminId);
  await audit(req, 'admin.update', { entityType: 'admin', entityId: adminId, summary: `Updated admin ${target.email}`, meta: req.valid.body });
  res.json({ ok: true });
});

r.post('/admins/:id/reset-password', requireAdmin('admins:manage'), async (req, res) => {
  const adminId = id.parse(req.params.id);
  const target = await one('SELECT email FROM admins WHERE id = ?', [adminId]);
  if (!target) throw httpError(404, 'Admin not found.');
  const tempPassword = `${randomToken(9)}9a`;
  if (passwordProblems(tempPassword).length) throw new Error('temp password policy');
  await query('UPDATE admins SET password_hash = ?, must_change_password = 1 WHERE id = ?', [await hashPassword(tempPassword), adminId]);
  await revokeAllSessions('admin', adminId);
  await audit(req, 'admin.reset_password', { entityType: 'admin', entityId: adminId, summary: `Reset password for ${target.email}` });
  res.json({ temporaryPassword: tempPassword });
});

r.get('/sessions', requireAdmin(), async (req, res) => {
  res.json({
    sessions: await query(
      "SELECT id, ip, user_agent, created_at, last_seen_at, expires_at, token_hash = ? AS current FROM sessions WHERE subject_type = 'admin' AND subject_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(3) ORDER BY last_seen_at DESC",
      [req.admin.session_token_hash, req.admin.id],
    ),
  });
});
r.delete('/sessions/:id', requireAdmin(), async (req, res) => {
  await query("UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE id = ? AND subject_type = 'admin' AND subject_id = ?", [id.parse(req.params.id), req.admin.id]);
  res.json({ ok: true });
});

r.get('/audit-logs', requireAdmin('audit:read'), async (req, res) => {
  const f = z.object({ q: z.string().trim().max(80).optional(), action: z.string().max(60).optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
  const where = ['1=1'];
  const params = [];
  if (f.q) { where.push('(l.summary LIKE ? OR l.entity_id = ?)'); params.push(`%${f.q}%`, f.q); }
  if (f.action) { where.push('l.action LIKE ?'); params.push(`${f.action}%`); }
  const rows = await query(
    `SELECT l.id, l.action, l.entity_type, l.entity_id, l.summary, l.ip, l.created_at, a.name AS admin FROM audit_logs l LEFT JOIN admins a ON a.id = l.admin_id
      WHERE ${where.join(' AND ')} ORDER BY l.created_at DESC, l.id DESC LIMIT 50 OFFSET ?`,
    [...params, (f.page - 1) * 50],
  );
  res.json({ logs: rows, page: f.page });
});

export default r;

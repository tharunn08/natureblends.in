import { Router } from 'express';
import { z } from 'zod';
import { query, one, transaction, json, parseJson } from '../../db.js';
import { validate, httpError } from '../../middleware/http.js';
import { requireAdmin } from '../../middleware/auth.js';
import { id, stockAdjust, couponInput, paise } from '../../lib/schemas.js';
import { ORDER_STATUSES, PAYMENT_STATUSES, allowedNextStatuses } from '../../lib/orderRules.js';
import { toCsv, rupees } from '../../lib/csv.js';
import { resolveRange } from '../../lib/periods.js';
import { audit } from '../../services/audit.js';
import { getSettings } from '../../services/settings.js';
import { recordMovement, updateOrderStatus, setPaymentStatus, refundOrder } from '../../services/orders.js';

const r = Router();
const like = (s) => `%${s.replace(/[\\%_]/g, (m) => '\\' + m)}%`;

/* ───────── Inventory ───────── */

r.get('/inventory', requireAdmin('inventory:write'), async (req, res) => {
  const f = z.object({ filter: z.enum(['all', 'low', 'out']).default('all'), q: z.string().trim().max(80).optional() }).parse(req.query);
  const where = ["p.status <> 'archived'"];
  const params = [];
  if (f.filter === 'low') where.push('v.stock > 0 AND v.stock <= v.low_stock_threshold');
  if (f.filter === 'out') where.push('v.stock <= 0');
  if (f.q) { where.push('(p.name LIKE ? OR v.sku LIKE ? OR v.name LIKE ?)'); params.push(like(f.q), like(f.q), like(f.q)); }
  const rows = await query(
    `SELECT v.id, v.sku, v.name AS variant, v.stock, v.low_stock_threshold, v.is_active, v.price_paise, v.sale_price_paise,
            p.id AS product_id, p.name AS product, c.name AS category,
            (SELECT MAX(created_at) FROM inventory_movements m WHERE m.variant_id = v.id) AS last_movement
       FROM product_variants v JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id
      WHERE ${where.join(' AND ')} ORDER BY v.is_active DESC, (v.stock <= v.low_stock_threshold) DESC, p.name, v.sort_order`,
    params,
  );
  res.json({ variants: rows });
});

r.post('/inventory/:variantId/adjust', requireAdmin('inventory:write'), validate(stockAdjust), async (req, res) => {
  const variantId = id.parse(req.params.variantId);
  const { mode, quantity, reason, note } = req.valid.body;
  const result = await transaction(async (conn) => {
    const v = await one('SELECT v.*, p.name AS product FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ? FOR UPDATE', [variantId], conn);
    if (!v) throw httpError(404, 'Variant not found.');
    const next = mode === 'set' ? quantity : mode === 'add' ? v.stock + quantity : v.stock - quantity;
    if (next < 0) throw httpError(400, `Cannot remove ${quantity}; only ${v.stock} in stock.`);
    if (next === v.stock) return v.stock;
    await query('UPDATE product_variants SET stock = ? WHERE id = ?', [next, variantId], conn);
    await recordMovement(conn, { variantId, change: next - v.stock, stockAfter: next, reason, note, adminId: req.admin.id, refType: 'manual' });
    await audit(req, 'inventory.adjust', { entityType: 'variant', entityId: variantId, summary: `${v.product} (${v.sku}) stock ${v.stock} → ${next} (${reason})` }, conn);
    return next;
  });
  res.json({ stock: result });
});

r.get('/inventory/movements', requireAdmin('inventory:write'), async (req, res) => {
  const f = z.object({ variantId: id.optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
  const rows = await query(
    `SELECT m.*, v.sku, v.name AS variant, p.name AS product, a.name AS admin
       FROM inventory_movements m JOIN product_variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN admins a ON a.id = m.admin_id
      ${f.variantId ? 'WHERE m.variant_id = ?' : ''} ORDER BY m.created_at DESC, m.id DESC LIMIT 50 OFFSET ?`,
    f.variantId ? [f.variantId, (f.page - 1) * 50] : [(f.page - 1) * 50],
  );
  res.json({ movements: rows, page: f.page });
});

r.get('/inventory-export.csv', requireAdmin('export'), async (_req, res) => {
  const rows = await query(
    `SELECT p.name AS product, v.sku, v.name AS variant, v.stock, v.low_stock_threshold, v.price_paise, c.name AS category, v.is_active
       FROM product_variants v JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id WHERE p.status <> 'archived' ORDER BY c.sort_order, p.name`,
  );
  res.type('text/csv').attachment('natureblends-inventory.csv').send(toCsv(rows, [
    { key: 'category', label: 'Category' }, { key: 'product', label: 'Product' }, { key: 'variant', label: 'Variant' }, { key: 'sku', label: 'SKU' },
    { key: 'stock', label: 'Stock' }, { key: 'low_stock_threshold', label: 'Low-stock threshold' }, { label: 'Price (INR)', value: (x) => rupees(x.price_paise) },
    { label: 'Retail value (INR)', value: (x) => rupees(x.price_paise * x.stock) }, { label: 'Active', value: (x) => (x.is_active ? 'yes' : 'no') },
  ]));
});

/* ───────── Orders ───────── */

const orderFilters = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum([...ORDER_STATUSES, 'all', 'open']).default('all'),
  payment: z.enum([...PAYMENT_STATUSES, 'all']).default('all'),
  method: z.enum(['razorpay', 'cod', 'test', 'all']).default('all'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  state: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(10).max(100).default(25),
});

async function orderWhere(f) {
  const where = ['1=1'];
  const params = [];
  if (f.q) { where.push('(o.order_number LIKE ? OR o.email LIKE ? OR o.customer_name LIKE ? OR o.phone LIKE ?)'); params.push(...Array(4).fill(like(f.q))); }
  if (f.status === 'open') where.push("o.status IN ('pending','confirmed','processing','packed')");
  else if (f.status !== 'all') { where.push('o.status = ?'); params.push(f.status); }
  if (f.payment !== 'all') { where.push('o.payment_status = ?'); params.push(f.payment); }
  if (f.method !== 'all') { where.push('o.payment_method = ?'); params.push(f.method); }
  if (f.state) { where.push('o.ship_state = ?'); params.push(f.state); }
  if (f.from || f.to) {
    const settings = await getSettings();
    const range = resolveRange({ preset: 'custom', from: f.from || '2020-01-01', to: f.to || f.from, timeZone: settings.store.timezone });
    where.push('o.placed_at >= ? AND o.placed_at < ?');
    params.push(range.from, range.to);
  }
  return { sql: where.join(' AND '), params };
}

r.get('/orders', requireAdmin('orders:write'), async (req, res) => {
  const f = orderFilters.parse(req.query);
  const w = await orderWhere(f);
  const [rows, count] = await Promise.all([
    query(
      `SELECT o.id, o.order_number, o.customer_name, o.email, o.phone, o.placed_at, o.status, o.payment_status, o.payment_method, o.total_paise, o.ship_city, o.ship_state,
              (SELECT SUM(quantity) FROM order_items WHERE order_id = o.id) AS items
         FROM orders o WHERE ${w.sql} ORDER BY o.placed_at DESC LIMIT ? OFFSET ?`,
      [...w.params, f.pageSize, (f.page - 1) * f.pageSize],
    ),
    one(`SELECT COUNT(*) AS n, COALESCE(SUM(o.total_paise),0) AS value FROM orders o WHERE ${w.sql}`, w.params),
  ]);
  res.json({ orders: rows, total: Number(count.n), value: Number(count.value), page: f.page, pageSize: f.pageSize });
});

r.get('/orders-export.csv', requireAdmin('export'), async (req, res) => {
  const f = orderFilters.parse(req.query);
  const w = await orderWhere(f);
  const rows = await query(`SELECT o.* FROM orders o WHERE ${w.sql} ORDER BY o.placed_at DESC LIMIT 50000`, w.params);
  res.type('text/csv').attachment('natureblends-orders.csv').send(toCsv(rows, [
    { key: 'order_number', label: 'Order' }, { key: 'placed_at', label: 'Placed (UTC)' }, { key: 'status', label: 'Status' }, { key: 'payment_status', label: 'Payment' },
    { key: 'payment_method', label: 'Method' }, { key: 'customer_name', label: 'Customer' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' },
    { label: 'Subtotal', value: (o) => rupees(o.subtotal_paise) }, { label: 'Discount', value: (o) => rupees(o.discount_paise) }, { label: 'Shipping', value: (o) => rupees(o.shipping_paise) },
    { label: 'GST included', value: (o) => rupees(o.tax_paise) }, { label: 'Total', value: (o) => rupees(o.total_paise) }, { label: 'Refunded', value: (o) => rupees(o.refunded_paise) },
    { key: 'coupon_code', label: 'Coupon' }, { key: 'ship_city', label: 'City' }, { key: 'ship_state', label: 'State' }, { key: 'ship_postal_code', label: 'PIN' },
  ]));
});

r.get('/orders/:id', requireAdmin('orders:write'), async (req, res) => {
  const orderId = id.parse(req.params.id);
  const order = await one('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) throw httpError(404, 'Order not found.');
  const [items, history, notes, payments, refunds, customerStats] = await Promise.all([
    query('SELECT * FROM order_items WHERE order_id = ?', [orderId]),
    query('SELECT h.*, a.name AS admin FROM order_status_history h LEFT JOIN admins a ON a.id = h.admin_id WHERE h.order_id = ? ORDER BY h.created_at, h.id', [orderId]),
    query('SELECT n.*, a.name AS admin FROM order_notes n LEFT JOIN admins a ON a.id = n.admin_id WHERE n.order_id = ? ORDER BY n.created_at DESC', [orderId]),
    query('SELECT id, provider, provider_order_id, provider_payment_id, amount_paise, status, verified_at, created_at FROM payments WHERE order_id = ? ORDER BY id', [orderId]),
    query('SELECT r.*, a.name AS admin FROM refunds r LEFT JOIN admins a ON a.id = r.admin_id WHERE r.order_id = ? ORDER BY r.created_at', [orderId]),
    one("SELECT COUNT(*) AS orders, COALESCE(SUM(total_paise),0) AS value FROM orders WHERE customer_id = ? AND status NOT IN ('pending','cancelled')", [order.customer_id]),
  ]);
  const settings = await getSettings();
  res.json({
    order, items, history, notes, payments, refunds,
    customer: { id: order.customer_id, orders: Number(customerStats.orders), value: Number(customerStats.value) },
    nextStatuses: allowedNextStatuses(order.status),
    store: settings.store,
  });
});

r.post('/orders/:id/status', requireAdmin('orders:write'), validate(z.object({
  status: z.enum(ORDER_STATUSES),
  note: z.string().trim().max(255).optional().nullable(),
  restockReturned: z.boolean().default(false),
  trackingNumber: z.string().trim().max(60).optional().nullable(),
  courier: z.string().trim().max(60).optional().nullable(),
})), async (req, res) => {
  const v = req.valid.body;
  await updateOrderStatus(id.parse(req.params.id), v.status, {
    req, note: v.note, restockReturned: v.restockReturned,
    tracking: v.trackingNumber ? { number: v.trackingNumber, courier: v.courier } : null,
  });
  res.json({ ok: true });
});

r.post('/orders/:id/payment-status', requireAdmin('payments:write'), validate(z.object({ status: z.enum(PAYMENT_STATUSES), note: z.string().trim().max(255).optional().nullable() })), async (req, res) => {
  await setPaymentStatus(id.parse(req.params.id), req.valid.body.status, { req, note: req.valid.body.note });
  res.json({ ok: true });
});

r.post('/orders/:id/refunds', requireAdmin('payments:write'), validate(z.object({ amount_paise: paise.refine((x) => x > 0), reason: z.string().trim().max(255).optional().nullable(), restock: z.boolean().default(false) })), async (req, res) => {
  const v = req.valid.body;
  res.json(await refundOrder(id.parse(req.params.id), { amount: v.amount_paise, reason: v.reason, restock: v.restock, req }));
});

r.post('/orders/:id/notes', requireAdmin('orders:write'), validate(z.object({ body: z.string().trim().min(1).max(2000) })), async (req, res) => {
  const orderId = id.parse(req.params.id);
  await query('INSERT INTO order_notes (order_id, admin_id, body) VALUES (?, ?, ?)', [orderId, req.admin.id, req.valid.body.body]);
  res.status(201).json({ ok: true });
});

/* ───────── Customers ───────── */

r.get('/customers', requireAdmin('customers:read'), async (req, res) => {
  const f = z.object({
    q: z.string().trim().max(80).optional(),
    segment: z.enum(['all', 'registered', 'guest', 'repeat', 'new']).default('all'),
    page: z.coerce.number().int().min(1).default(1),
    sort: z.enum(['recent', 'value', 'orders']).default('recent'),
  }).parse(req.query);
  const where = ['1=1'];
  const params = [];
  if (f.q) { where.push('(c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)'); params.push(like(f.q), like(f.q), like(f.q)); }
  if (f.segment === 'registered') where.push('c.is_guest = 0');
  if (f.segment === 'guest') where.push('c.is_guest = 1');
  const having = f.segment === 'repeat' ? 'HAVING orders >= 2' : f.segment === 'new' ? 'HAVING orders = 1' : '';
  const sort = { recent: 'last_order DESC, c.created_at DESC', value: 'value DESC', orders: 'orders DESC' }[f.sort];
  const base = `SELECT c.id, c.name, c.email, c.phone, c.is_guest, c.marketing_opt_in, c.created_at,
                       COUNT(o.id) AS orders, COALESCE(SUM(o.total_paise),0) AS value, MAX(o.placed_at) AS last_order
                  FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status NOT IN ('pending','cancelled') AND o.payment_method <> 'test'
                 WHERE ${where.join(' AND ')} GROUP BY c.id ${having}`;
  const [rows, count] = await Promise.all([
    query(`${base} ORDER BY ${sort} LIMIT 50 OFFSET ?`, [...params, (f.page - 1) * 50]),
    one(`SELECT COUNT(*) AS n FROM (${base}) t`, params),
  ]);
  res.json({ customers: rows, total: Number(count.n), page: f.page, pageSize: 50 });
});

r.get('/customers/:id', requireAdmin('customers:read'), async (req, res) => {
  const customerId = id.parse(req.params.id);
  const c = await one('SELECT id, name, email, phone, is_guest, marketing_opt_in, created_at, last_login_at FROM customers WHERE id = ?', [customerId]);
  if (!c) throw httpError(404, 'Customer not found.');
  const [orders, addresses, favourite] = await Promise.all([
    query('SELECT id, order_number, placed_at, status, payment_status, total_paise FROM orders WHERE customer_id = ? ORDER BY placed_at DESC', [customerId]),
    query('SELECT * FROM customer_addresses WHERE customer_id = ?', [customerId]),
    query(
      `SELECT oi.product_name, SUM(oi.quantity) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.customer_id = ? AND o.status NOT IN ('pending','cancelled') GROUP BY oi.product_name ORDER BY units DESC LIMIT 5`,
      [customerId],
    ),
  ]);
  res.json({ customer: c, orders, addresses, favourite });
});

r.get('/customers-export.csv', requireAdmin('export'), async (_req, res) => {
  const rows = await query(
    `SELECT c.name, c.email, c.phone, c.is_guest, c.marketing_opt_in, c.created_at, COUNT(o.id) AS orders, COALESCE(SUM(o.total_paise),0) AS value
       FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status NOT IN ('pending','cancelled') AND o.payment_method <> 'test'
      GROUP BY c.id ORDER BY value DESC`,
  );
  res.type('text/csv').attachment('natureblends-customers.csv').send(toCsv(rows, [
    { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { label: 'Type', value: (x) => (x.is_guest ? 'guest' : 'registered') },
    { label: 'Marketing opt-in', value: (x) => (x.marketing_opt_in ? 'yes' : 'no') }, { key: 'created_at', label: 'Created (UTC)' }, { key: 'orders', label: 'Orders' },
    { label: 'Lifetime value (INR)', value: (x) => rupees(x.value) },
  ]));
});

/* ───────── Coupons ───────── */

r.get('/coupons', requireAdmin('coupons:write'), async (_req, res) => {
  const rows = await query(
    `SELECT c.*, (SELECT COUNT(*) FROM coupon_usage u WHERE u.coupon_id = c.id) AS used,
            (SELECT COALESCE(SUM(u.discount_paise),0) FROM coupon_usage u WHERE u.coupon_id = c.id) AS discount_given
       FROM coupons c ORDER BY c.is_active DESC, c.created_at DESC`,
  );
  res.json({ coupons: rows.map((c) => ({ ...c, product_ids: parseJson(c.product_ids, []), category_ids: parseJson(c.category_ids, []) })) });
});

function couponParams(v) {
  return [v.code, v.description, v.type, v.value, v.min_order_paise, v.max_discount_paise ?? null, v.starts_at ?? null, v.ends_at ?? null, v.usage_limit ?? null,
    v.per_customer_limit ?? null, v.applies_to, json(v.product_ids), json(v.category_ids), v.is_active ? 1 : 0];
}
const COUPON_COLS = 'code, description, type, value, min_order_paise, max_discount_paise, starts_at, ends_at, usage_limit, per_customer_limit, applies_to, product_ids, category_ids, is_active';

r.post('/coupons', requireAdmin('coupons:write'), validate(couponInput), async (req, res) => {
  const r2 = await query(`INSERT INTO coupons (${COUPON_COLS}) VALUES (${COUPON_COLS.split(',').map(() => '?').join(', ')})`, couponParams(req.valid.body));
  await audit(req, 'coupon.create', { entityType: 'coupon', entityId: r2.insertId, summary: `Created coupon ${req.valid.body.code}` });
  res.status(201).json({ id: r2.insertId });
});

r.put('/coupons/:id', requireAdmin('coupons:write'), validate(couponInput), async (req, res) => {
  const couponId = id.parse(req.params.id);
  await query(`UPDATE coupons SET ${COUPON_COLS.split(', ').map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...couponParams(req.valid.body), couponId]);
  await audit(req, 'coupon.update', { entityType: 'coupon', entityId: couponId, summary: `Updated coupon ${req.valid.body.code}` });
  res.json({ ok: true });
});

r.delete('/coupons/:id', requireAdmin('coupons:write'), async (req, res) => {
  const couponId = id.parse(req.params.id);
  const used = await one('SELECT COUNT(*) AS n FROM coupon_usage WHERE coupon_id = ?', [couponId]);
  if (Number(used.n)) {
    await query('UPDATE coupons SET is_active = 0 WHERE id = ?', [couponId]);
    await audit(req, 'coupon.deactivate', { entityType: 'coupon', entityId: couponId, summary: 'Deactivated a used coupon (kept for reporting)' });
    return res.json({ ok: true, deactivated: true });
  }
  await query('DELETE FROM coupons WHERE id = ?', [couponId]);
  await audit(req, 'coupon.delete', { entityType: 'coupon', entityId: couponId, summary: 'Deleted an unused coupon' });
  res.json({ ok: true });
});

export default r;

import { query, one } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/security.js';
import { computeQuote } from '../lib/pricing.js';
import { getSettings } from './settings.js';
import { httpError } from '../middleware/http.js';

/**
 * Server-side cart. The browser holds only an opaque cart token (httpOnly cookie); every price,
 * discount and total is recomputed from MySQL on every read.
 */
const CART_COOKIE = 'nb_cart';

export async function findCart(req) {
  if (req.customer) {
    const c = await one('SELECT * FROM carts WHERE customer_id = ? ORDER BY updated_at DESC LIMIT 1', [req.customer.id]);
    if (c) return c;
  }
  const token = req.cookies?.[CART_COOKIE];
  if (!token || token.length > 100) return null;
  return one('SELECT * FROM carts WHERE token_hash = ?', [sha256(token)]);
}

export async function getOrCreateCart(req, res) {
  const existing = await findCart(req);
  if (existing) return existing;
  const token = randomToken(24);
  const r = await query('INSERT INTO carts (token_hash, customer_id) VALUES (?, ?)', [sha256(token), req.customer?.id || null]);
  res.cookie(CART_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/', maxAge: 60 * 86400_000 });
  return { id: r.insertId, coupon_code: null, customer_id: req.customer?.id || null };
}

/** After login: move items from the anonymous cart into the customer's cart. */
export async function mergeCartOnLogin(req, customerId) {
  const token = req.cookies?.[CART_COOKIE];
  if (!token) return;
  const anon = await one('SELECT * FROM carts WHERE token_hash = ? AND (customer_id IS NULL OR customer_id = ?)', [sha256(token), customerId]);
  if (!anon) return;
  const target = await one('SELECT * FROM carts WHERE customer_id = ? AND id <> ? ORDER BY updated_at DESC LIMIT 1', [customerId, anon.id]);
  if (!target) {
    await query('UPDATE carts SET customer_id = ? WHERE id = ?', [customerId, anon.id]);
    return;
  }
  await query(
    `INSERT INTO cart_items (cart_id, variant_id, quantity) SELECT ?, variant_id, quantity FROM cart_items WHERE cart_id = ?
     ON DUPLICATE KEY UPDATE quantity = LEAST(20, cart_items.quantity + VALUES(quantity))`,
    [target.id, anon.id],
  );
  await query('DELETE FROM carts WHERE id = ?', [anon.id]);
}

/** Load cart lines joined to live product/variant data. `forUpdate` locks variant rows (checkout). */
export async function loadCartItems(cartId, conn = null, { forUpdate = false } = {}) {
  const rows = await query(
    `SELECT ci.quantity, v.id AS v_id, v.name AS v_name, v.sku, v.price_paise, v.sale_price_paise, v.compare_at_paise, v.stock, v.is_active AS v_active,
            v.low_stock_threshold,
            p.id AS p_id, p.name AS p_name, p.slug, p.category_id, p.status, p.is_visible, p.tax_rate_bps,
            c.name AS category_name,
            (SELECT storage_key FROM product_images WHERE product_id = p.id AND variant_id = v.id ORDER BY is_primary DESC, sort_order LIMIT 1) AS v_image,
            (SELECT storage_key FROM product_images WHERE product_id = p.id ORDER BY (variant_id IS NULL) DESC, is_primary DESC, sort_order LIMIT 1) AS p_image
       FROM cart_items ci
       JOIN product_variants v ON v.id = ci.variant_id
       JOIN products p ON p.id = v.product_id
       JOIN categories c ON c.id = p.category_id
      WHERE ci.cart_id = ?
      ORDER BY ci.added_at, ci.id
      ${forUpdate ? 'FOR UPDATE' : ''}`,
    [cartId],
    conn,
  );
  return rows.map((r) => ({
    quantity: r.quantity,
    variant: { id: r.v_id, name: r.v_name, sku: r.sku, price_paise: r.price_paise, sale_price_paise: r.sale_price_paise, compare_at_paise: r.compare_at_paise, stock: r.stock, is_active: !!r.v_active, image_key: r.v_image },
    product: { id: r.p_id, name: r.p_name, slug: r.slug, category_id: r.category_id, category_name: r.category_name, status: r.status, is_visible: !!r.is_visible, tax_rate_bps: r.tax_rate_bps, image_key: r.p_image },
  }));
}

export async function loadCoupon(code, conn = null, { forUpdate = false } = {}) {
  if (!code) return null;
  return one(`SELECT * FROM coupons WHERE code = ? ${forUpdate ? 'FOR UPDATE' : ''}`, [code], conn);
}

export async function couponUsage(couponId, { customerId = null, email = null } = {}, conn = null) {
  const total = await one('SELECT COUNT(*) AS n FROM coupon_usage WHERE coupon_id = ?', [couponId], conn);
  let byCustomer = 0;
  if (customerId || email) {
    const r = await one(
      'SELECT COUNT(*) AS n FROM coupon_usage cu JOIN customers cu_c ON cu_c.id = cu.customer_id WHERE cu.coupon_id = ? AND (cu.customer_id = ? OR cu_c.email = ?)',
      [couponId, customerId || 0, email || ''],
      conn,
    );
    byCustomer = Number(r.n);
  }
  return { total: Number(total.n), byCustomer };
}

export async function shippingMethods() {
  return query('SELECT code, name, description, rate_paise, free_above_paise, eta_text FROM shipping_methods WHERE is_active = 1 ORDER BY sort_order, id');
}

export async function quoteForCart(cart, { shippingCode = null, customerId = null, email = null, conn = null, forUpdate = false } = {}) {
  const settings = await getSettings();
  const items = cart ? await loadCartItems(cart.id, conn, { forUpdate }) : [];
  const methods = await shippingMethods();
  const method = methods.find((m) => m.code === shippingCode) || methods[0] || null;
  const coupon = cart?.coupon_code ? await loadCoupon(cart.coupon_code, conn, { forUpdate }) : null;
  const usage = coupon ? await couponUsage(coupon.id, { customerId, email }, conn) : undefined;
  const quote = computeQuote({ items, coupon, couponUsage: usage, shippingMethod: method, defaultTaxRateBps: settings.tax.default_rate_bps });
  return { quote, items, coupon, method, methods };
}

export function publicQuote({ quote, methods }) {
  return {
    items: quote.lines.map((l) => ({
      variantId: l.variantId, productId: l.productId, slug: l.productSlug, name: l.productName, variantName: l.variantName, sku: l.sku,
      image: l.imageKey, quantity: l.quantity, unitPrice: l.unitPrice, compareAt: l.compareAt, lineSubtotal: l.lineSubtotal,
      discount: l.discount, lineTotal: l.lineTotal, stock: l.stock, available: l.available,
    })),
    itemCount: quote.itemCount,
    subtotal: quote.subtotal,
    discount: quote.discount,
    shipping: quote.shipping,
    tax: quote.tax,
    total: quote.total,
    coupon: quote.coupon,
    shippingMethod: quote.shippingMethod,
    shippingMethods: methods.map((m) => ({ code: m.code, name: m.name, description: m.description, rate: m.rate_paise, freeAbove: m.free_above_paise, eta: m.eta_text })),
    issues: quote.issues,
    canCheckout: quote.canCheckout,
  };
}

export async function addItem(cart, variantId, quantity) {
  const v = await one(
    `SELECT v.id, v.stock, v.is_active, p.status, p.is_visible FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`,
    [variantId],
  );
  if (!v || !v.is_active || v.status !== 'active' || !v.is_visible) throw httpError(404, 'This product is not available.');
  const existing = await one('SELECT quantity FROM cart_items WHERE cart_id = ? AND variant_id = ?', [cart.id, variantId]);
  const want = Math.min(20, (existing?.quantity || 0) + quantity);
  if (v.stock <= 0) throw httpError(409, 'Sorry, this item is out of stock.');
  if (want > v.stock) throw httpError(409, `Only ${v.stock} left in stock.`);
  await query(
    'INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)',
    [cart.id, variantId, want],
  );
  await query('UPDATE carts SET updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [cart.id]);
}

export async function setQuantity(cart, variantId, quantity) {
  if (quantity <= 0) {
    await query('DELETE FROM cart_items WHERE cart_id = ? AND variant_id = ?', [cart.id, variantId]);
    return;
  }
  const v = await one('SELECT stock FROM product_variants WHERE id = ?', [variantId]);
  if (!v) throw httpError(404, 'Item not found.');
  if (quantity > v.stock) throw httpError(409, v.stock > 0 ? `Only ${v.stock} left in stock.` : 'Sorry, this item is out of stock.');
  const r = await query('UPDATE cart_items SET quantity = ? WHERE cart_id = ? AND variant_id = ?', [quantity, cart.id, variantId]);
  if (!r.affectedRows) throw httpError(404, 'Item is not in your cart.');
}

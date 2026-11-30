import crypto from 'node:crypto';
import { query, one, transaction, json } from '../db.js';
import { config } from '../config.js';
import { log } from '../logger.js';
import { httpError } from '../middleware/http.js';
import { makeOrderNumber, safeEqual, verifyRazorpayPaymentSignature } from '../lib/security.js';
import { canTransition, restockOnTransition, paymentStatusAfterRefund, canSetPaymentStatusManually } from '../lib/orderRules.js';
import { quoteForCart } from './cart.js';
import { getSettings } from './settings.js';
import { createRazorpayOrder, razorpayEnabled, refundRazorpayPayment } from './payments.js';
import { audit } from './audit.js';

/** Signed token that lets a guest open their own confirmation page without an account. */
export function orderAccessToken(orderNumber) {
  return crypto.createHmac('sha256', config.sessionSecret || 'dev-secret').update(`order:${orderNumber}`).digest('base64url').slice(0, 32);
}
export const checkOrderAccessToken = (orderNumber, token) => !!token && safeEqual(orderAccessToken(orderNumber), token);

export function allowedPaymentMethods(settings) {
  const methods = [];
  if (razorpayEnabled()) methods.push('razorpay');
  if (settings.payments.cod_enabled) methods.push('cod');
  if (config.payments.mode === 'test') methods.push('test');
  return methods;
}

async function upsertCustomer(conn, { customer, email, name, phone, marketingOptIn }) {
  if (customer) {
    if (phone && !customer.phone) await query('UPDATE customers SET phone = ? WHERE id = ?', [phone, customer.id], conn);
    return customer.id;
  }
  const existing = await one('SELECT id FROM customers WHERE email = ? FOR UPDATE', [email], conn);
  if (existing) {
    await query('UPDATE customers SET phone = COALESCE(phone, ?), marketing_opt_in = GREATEST(marketing_opt_in, ?) WHERE id = ?', [phone, marketingOptIn ? 1 : 0, existing.id], conn);
    return existing.id;
  }
  const r = await query('INSERT INTO customers (email, name, phone, is_guest, marketing_opt_in) VALUES (?, ?, ?, 1, ?)', [email, name, phone, marketingOptIn ? 1 : 0], conn);
  return r.insertId;
}

export async function recordMovement(conn, { variantId, change, stockAfter, reason, refType = null, refId = null, note = null, adminId = null }) {
  await query(
    'INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, reference_type, reference_id, note, admin_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [variantId, change, stockAfter, reason, refType, refId === null ? null : String(refId), note, adminId],
    conn,
  );
}

async function history(conn, orderId, field, from, to, note = null, adminId = null) {
  await query('INSERT INTO order_status_history (order_id, field, from_value, to_value, note, admin_id) VALUES (?, ?, ?, ?, ?, ?)', [orderId, field, from, to, note, adminId], conn);
}

/**
 * Place an order from the current cart. Everything happens in one MySQL transaction:
 * variant rows are locked (SELECT … FOR UPDATE), prices/discounts are recomputed server-side,
 * stock is decremented with a guarded UPDATE, and an idempotency key prevents duplicate orders
 * from double-clicks or retries.
 */
export async function placeOrder({ cart, input, customer, req }) {
  const settings = await getSettings();
  if (!allowedPaymentMethods(settings).includes(input.paymentMethod)) throw httpError(400, 'That payment method is not available.');

  const prior = await one('SELECT order_number, email FROM orders WHERE idempotency_key = ?', [input.idempotencyKey]);
  if (prior) {
    if (prior.email !== input.email) throw httpError(409, 'Duplicate checkout request.');
    return { orderNumber: prior.order_number, duplicate: true };
  }
  if (!cart) throw httpError(400, 'Your cart is empty.');

  const result = await transaction(async (conn) => {
    const { quote, items, coupon, method } = await quoteForCart(cart, {
      shippingCode: input.shippingMethod, customerId: customer?.id, email: input.email, conn, forUpdate: true,
    });
    if (!items.length) throw httpError(400, 'Your cart is empty.');
    if (!method || method.code !== input.shippingMethod) throw httpError(400, 'Please choose a shipping method.');
    if (!quote.canCheckout) throw httpError(409, 'Some items in your cart need attention.', { issues: quote.issues });
    if (cart.coupon_code && !quote.coupon?.ok) throw httpError(409, quote.coupon?.message || 'Coupon could not be applied.', { coupon: quote.coupon });

    const customerId = await upsertCustomer(conn, { customer, email: input.email, name: input.name, phone: input.phone, marketingOptIn: input.marketingOptIn });
    const s = input.shipping;
    const b = input.billingSameAsShipping ? null : input.billing;
    const status = input.paymentMethod === 'cod' ? 'confirmed' : 'pending';

    let orderId;
    let orderNumber;
    for (let attempt = 0; attempt < 5 && !orderId; attempt++) {
      orderNumber = makeOrderNumber(new Date(), settings.store.timezone);
      try {
        const r = await query(
          `INSERT INTO orders (order_number, customer_id, email, phone, customer_name, status, payment_status, payment_method, currency,
             subtotal_paise, discount_paise, shipping_paise, tax_paise, total_paise, coupon_code, shipping_method_code, shipping_method_name,
             ship_name, ship_phone, ship_line1, ship_line2, ship_city, ship_state, ship_postal_code, ship_country,
             bill_same_as_ship, bill_name, bill_line1, bill_line2, bill_city, bill_state, bill_postal_code, bill_country,
             customer_notes, idempotency_key, confirmed_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderNumber, customerId, input.email, input.phone, input.name, status, input.paymentMethod,
            quote.subtotal, quote.discount, quote.shipping, quote.tax, quote.total, quote.coupon?.ok ? quote.coupon.code : null, method.code, method.name,
            s.name, s.phone, s.line1, s.line2, s.city, s.state, s.postal_code, s.country,
            b ? 0 : 1, b?.name || null, b?.line1 || null, b?.line2 || null, b?.city || null, b?.state || null, b?.postal_code || null, b ? 'IN' : null,
            input.notes, input.idempotencyKey, status === 'confirmed' ? new Date() : null,
          ],
          conn,
        );
        orderId = r.insertId;
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY' && /order_number|uq_orders_number/.test(err.sqlMessage || '')) continue;
        if (err.code === 'ER_DUP_ENTRY' && /idempotency/.test(err.sqlMessage || '')) throw httpError(409, 'This order was already submitted.');
        throw err;
      }
    }
    if (!orderId) throw new Error('Could not allocate an order number');

    for (const [i, l] of quote.lines.entries()) {
      const { product } = items[i];
      await query(
        `INSERT INTO order_items (order_id, product_id, variant_id, category_id, product_name, variant_name, category_name, sku, image_key,
           unit_price_paise, quantity, line_subtotal_paise, discount_paise, tax_rate_bps, tax_paise, line_total_paise)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [orderId, l.productId, l.variantId, l.categoryId, l.productName, l.variantName, product.category_name, l.sku, l.imageKey,
          l.unitPrice, l.quantity, l.lineSubtotal, l.discount, l.taxRateBps, l.tax, l.lineTotal],
        conn,
      );
      const upd = await query('UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?', [l.quantity, l.variantId, l.quantity], conn);
      if (upd.affectedRows !== 1) throw httpError(409, `${l.productName} (${l.variantName}) just sold out.`);
      await recordMovement(conn, { variantId: l.variantId, change: -l.quantity, stockAfter: l.stock - l.quantity, reason: 'order', refType: 'order', refId: orderNumber });
    }
    if (quote.coupon?.ok && coupon) {
      await query('INSERT INTO coupon_usage (coupon_id, order_id, customer_id, discount_paise) VALUES (?, ?, ?, ?)', [coupon.id, orderId, customerId, quote.discount], conn);
    }
    await history(conn, orderId, 'status', null, status, `Order placed (${input.paymentMethod})`);
    await query('DELETE FROM cart_items WHERE cart_id = ?', [cart.id], conn);
    await query('UPDATE carts SET coupon_code = NULL WHERE id = ?', [cart.id], conn);
    await query("INSERT INTO analytics_events (event, visitor_hash, customer_id, order_id) VALUES ('order_placed', ?, ?, ?)", [req.visitorHash || '-', customerId, orderId], conn);
    return { orderId, orderNumber, total: quote.total, customerId };
  });

  let payment = null;
  if (input.paymentMethod === 'razorpay') payment = await startRazorpayPayment(result.orderNumber);
  log.info('order_placed', { order: result.orderNumber, method: input.paymentMethod, total: result.total });
  return { orderNumber: result.orderNumber, payment, accessToken: orderAccessToken(result.orderNumber) };
}

/** Create (or reuse) the Razorpay order for an unpaid order. Safe to call again for "retry payment". */
export async function startRazorpayPayment(orderNumber) {
  const order = await one('SELECT id, order_number, total_paise, status, payment_status, email, phone, customer_name FROM orders WHERE order_number = ?', [orderNumber]);
  if (!order) throw httpError(404, 'Order not found.');
  if (order.payment_status === 'paid') throw httpError(409, 'This order is already paid.');
  if (order.status !== 'pending') throw httpError(409, 'This order can no longer be paid online.');
  let pay = await one("SELECT * FROM payments WHERE order_id = ? AND provider = 'razorpay' AND status = 'created' ORDER BY id DESC LIMIT 1", [order.id]);
  if (!pay) {
    const rp = await createRazorpayOrder({ amount: order.total_paise, receipt: order.order_number, notes: { order_number: order.order_number } });
    await query("INSERT INTO payments (order_id, provider, provider_order_id, amount_paise, status) VALUES (?, 'razorpay', ?, ?, 'created')", [order.id, rp.id, order.total_paise]);
    pay = { provider_order_id: rp.id };
  }
  return {
    provider: 'razorpay',
    keyId: config.payments.razorpayKeyId,
    razorpayOrderId: pay.provider_order_id,
    amount: order.total_paise,
    currency: 'INR',
    prefill: { name: order.customer_name, email: order.email, contact: order.phone },
  };
}

/** Mark a Razorpay payment captured. Idempotent; used by both the browser callback and the webhook. */
export async function capturePayment({ razorpayOrderId, razorpayPaymentId, raw, source }) {
  return transaction(async (conn) => {
    const pay = await one("SELECT * FROM payments WHERE provider = 'razorpay' AND provider_order_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE", [razorpayOrderId], conn);
    if (!pay) throw httpError(404, 'Payment not recognised.');
    const order = await one('SELECT * FROM orders WHERE id = ? FOR UPDATE', [pay.order_id], conn);
    if (order.payment_status === 'paid') return { orderNumber: order.order_number, alreadyPaid: true };
    await query(
      "UPDATE payments SET provider_payment_id = ?, status = 'captured', verified_at = UTC_TIMESTAMP(3), raw = ? WHERE id = ?",
      [razorpayPaymentId, json({ source, ...raw }), pay.id],
      conn,
    );
    await query("UPDATE orders SET payment_status = 'paid' WHERE id = ?", [order.id], conn);
    await history(conn, order.id, 'payment_status', order.payment_status, 'paid', `Razorpay ${razorpayPaymentId} (${source})`);
    if (order.status === 'pending') {
      await query("UPDATE orders SET status = 'confirmed', confirmed_at = UTC_TIMESTAMP(3) WHERE id = ?", [order.id], conn);
      await history(conn, order.id, 'status', 'pending', 'confirmed', 'Payment verified');
    } else if (order.status === 'cancelled') {
      await query('INSERT INTO order_notes (order_id, body) VALUES (?, ?)', [order.id, 'Payment was captured after this order had been cancelled. Refund the customer or reinstate the order.'], conn);
      log.warn('payment_after_cancellation', { order: order.order_number });
    }
    await query("INSERT INTO analytics_events (event, visitor_hash, customer_id, order_id) VALUES ('payment_completed', '-', ?, ?)", [order.customer_id, order.id], conn);
    return { orderNumber: order.order_number, alreadyPaid: false };
  });
}

export async function verifyBrowserPayment({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  const ok = verifyRazorpayPaymentSignature({ orderId: razorpay_order_id, paymentId: razorpay_payment_id, signature: razorpay_signature, secret: config.payments.razorpayKeySecret });
  if (!ok) throw httpError(400, 'Payment verification failed. If money was deducted it will be reconciled automatically — please contact us.');
  return capturePayment({ razorpayOrderId: razorpay_order_id, razorpayPaymentId: razorpay_payment_id, raw: {}, source: 'checkout' });
}

export async function markPaymentFailed(razorpayOrderId, reason) {
  const pay = await one("SELECT p.id, p.order_id, o.payment_status FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.provider_order_id = ? ORDER BY p.id DESC LIMIT 1", [razorpayOrderId]);
  if (!pay || pay.payment_status !== 'pending') return;
  await transaction(async (conn) => {
    await query("UPDATE orders SET payment_status = 'failed' WHERE id = ? AND payment_status = 'pending'", [pay.order_id], conn);
    await history(conn, pay.order_id, 'payment_status', 'pending', 'failed', String(reason || 'Payment failed').slice(0, 255));
  });
}

/** Cancel an order and (per policy) restock. Used by admins and by the stale-payment sweeper. */
async function restockOrder(conn, order, { reason, adminId }) {
  const items = await query('SELECT variant_id, quantity FROM order_items WHERE order_id = ? AND variant_id IS NOT NULL', [order.id], conn);
  for (const it of items) {
    const v = await one('SELECT stock FROM product_variants WHERE id = ? FOR UPDATE', [it.variant_id], conn);
    if (!v) continue;
    await query('UPDATE product_variants SET stock = stock + ? WHERE id = ?', [it.quantity, it.variant_id], conn);
    await recordMovement(conn, { variantId: it.variant_id, change: it.quantity, stockAfter: v.stock + it.quantity, reason, refType: 'order', refId: order.order_number, adminId });
  }
}

export async function updateOrderStatus(orderId, to, { req, note = null, restockReturned = false, tracking = null } = {}) {
  return transaction(async (conn) => {
    const order = await one('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId], conn);
    if (!order) throw httpError(404, 'Order not found.');
    if (order.status === to) return order;
    if (!canTransition(order.status, to)) throw httpError(409, `An order cannot move from ${order.status} to ${to}.`);
    if (to === 'confirmed' && order.payment_method === 'razorpay' && order.payment_status !== 'paid') {
      throw httpError(409, 'Online-payment orders are confirmed automatically once payment is verified.');
    }
    if (restockOnTransition(order.status, to, { restockReturned })) {
      await restockOrder(conn, order, { reason: to === 'cancelled' ? 'cancellation' : 'return', adminId: req?.admin?.id || null });
    }
    const stamp = { confirmed: 'confirmed_at', shipped: 'shipped_at', delivered: 'delivered_at', cancelled: 'cancelled_at' }[to];
    await query(
      `UPDATE orders SET status = ?${stamp ? `, ${stamp} = UTC_TIMESTAMP(3)` : ''}${tracking ? ', tracking_number = ?, courier = ?' : ''} WHERE id = ?`,
      tracking ? [to, tracking.number || null, tracking.courier || null, orderId] : [to, orderId],
      conn,
    );
    await history(conn, orderId, 'status', order.status, to, note, req?.admin?.id || null);
    if (req) await audit(req, 'order.status', { entityType: 'order', entityId: order.order_number, summary: `${order.order_number}: ${order.status} → ${to}`, meta: { restocked: restockOnTransition(order.status, to, { restockReturned }) } }, conn);
    return { ...order, status: to };
  });
}

export async function setPaymentStatus(orderId, to, { req, note }) {
  return transaction(async (conn) => {
    const order = await one('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId], conn);
    if (!order) throw httpError(404, 'Order not found.');
    if (!canSetPaymentStatusManually(order, to)) {
      throw httpError(409, order.payment_method === 'razorpay' ? 'Online payments are updated only by verified Razorpay events.' : 'Test-mode orders can never be marked as paid.');
    }
    await query('UPDATE orders SET payment_status = ? WHERE id = ?', [to, orderId], conn);
    if (to === 'paid' && order.payment_method === 'cod') {
      await query("INSERT INTO payments (order_id, provider, amount_paise, status, verified_at) VALUES (?, 'cod', ?, 'captured', UTC_TIMESTAMP(3))", [orderId, order.total_paise], conn);
    }
    await history(conn, orderId, 'payment_status', order.payment_status, to, note, req.admin.id);
    await audit(req, 'order.payment_status', { entityType: 'order', entityId: order.order_number, summary: `${order.order_number}: payment ${order.payment_status} → ${to}` }, conn);
  });
}

export async function refundOrder(orderId, { amount, reason, restock, req }) {
  const order = await one('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) throw httpError(404, 'Order not found.');
  if (!['paid', 'partially_refunded'].includes(order.payment_status)) throw httpError(409, 'Only paid orders can be refunded.');
  const newStatus = paymentStatusAfterRefund(order.total_paise, order.refunded_paise, amount);
  let providerRefundId = null;
  if (order.payment_method === 'razorpay') {
    if (!razorpayEnabled()) throw httpError(409, 'Razorpay is not configured, so the refund cannot be sent to the customer.');
    const pay = await one("SELECT provider_payment_id FROM payments WHERE order_id = ? AND provider = 'razorpay' AND status = 'captured' ORDER BY id DESC LIMIT 1", [orderId]);
    if (!pay?.provider_payment_id) throw httpError(409, 'No captured Razorpay payment found for this order.');
    const rf = await refundRazorpayPayment(pay.provider_payment_id, amount, { order_number: order.order_number });
    providerRefundId = rf.id;
  }
  await transaction(async (conn) => {
    const locked = await one('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId], conn);
    const status = paymentStatusAfterRefund(locked.total_paise, locked.refunded_paise, amount);
    await query('INSERT INTO refunds (order_id, amount_paise, reason, restocked, provider_refund_id, admin_id) VALUES (?, ?, ?, ?, ?, ?)', [orderId, amount, reason, restock ? 1 : 0, providerRefundId, req.admin.id], conn);
    await query('UPDATE orders SET refunded_paise = refunded_paise + ?, payment_status = ? WHERE id = ?', [amount, status, orderId], conn);
    await history(conn, orderId, 'payment_status', locked.payment_status, status, `Refund ₹${(amount / 100).toFixed(2)}${reason ? `: ${reason}` : ''}`, req.admin.id);
    if (restock && locked.status !== 'cancelled') await restockOrder(conn, locked, { reason: 'return', adminId: req.admin.id });
    await audit(req, 'order.refund', { entityType: 'order', entityId: order.order_number, summary: `Refunded ₹${(amount / 100).toFixed(2)} on ${order.order_number}`, meta: { restock, providerRefundId } }, conn);
  });
  return { paymentStatus: newStatus };
}

/** Unpaid online orders hold stock; release it after `minutes`. Runs on an interval from index.js. */
export async function expireStaleOnlineOrders(minutes = 60) {
  const stale = await query(
    `SELECT id FROM orders WHERE payment_method = 'razorpay' AND status = 'pending' AND payment_status IN ('pending','failed')
       AND placed_at < UTC_TIMESTAMP(3) - INTERVAL ? MINUTE LIMIT 50`,
    [minutes],
  );
  for (const { id } of stale) {
    try {
      await transaction(async (conn) => {
        const order = await one('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id], conn);
        if (order.status !== 'pending' || order.payment_status === 'paid') return;
        await restockOrder(conn, order, { reason: 'cancellation', adminId: null });
        await query("UPDATE orders SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP(3) WHERE id = ?", [id], conn);
        await history(conn, id, 'status', 'pending', 'cancelled', `Payment not completed within ${minutes} minutes`);
      });
    } catch (err) {
      log.error('expire_order_failed', { id, err });
    }
  }
  return stale.length;
}

export async function getOrderForCustomer(orderNumber) {
  const order = await one('SELECT * FROM orders WHERE order_number = ?', [orderNumber]);
  if (!order) return null;
  const [items, timeline] = await Promise.all([
    query('SELECT product_name, variant_name, sku, image_key, unit_price_paise, quantity, line_total_paise, product_id, (SELECT slug FROM products WHERE id = order_items.product_id) AS slug FROM order_items WHERE order_id = ?', [order.id]),
    query("SELECT to_value AS status, created_at FROM order_status_history WHERE order_id = ? AND field = 'status' ORDER BY created_at, id", [order.id]),
  ]);
  return {
    orderNumber: order.order_number,
    status: order.status,
    paymentStatus: order.payment_status,
    paymentMethod: order.payment_method,
    placedAt: order.placed_at,
    email: order.email,
    customerName: order.customer_name,
    totals: { subtotal: order.subtotal_paise, discount: order.discount_paise, shipping: order.shipping_paise, tax: order.tax_paise, total: order.total_paise, refunded: order.refunded_paise },
    coupon: order.coupon_code,
    shippingMethod: order.shipping_method_name,
    shippingAddress: { name: order.ship_name, phone: order.ship_phone, line1: order.ship_line1, line2: order.ship_line2, city: order.ship_city, state: order.ship_state, postalCode: order.ship_postal_code },
    tracking: order.tracking_number ? { number: order.tracking_number, courier: order.courier } : null,
    items: items.map((i) => ({ name: i.product_name, variant: i.variant_name, sku: i.sku, image: i.image_key, unitPrice: i.unit_price_paise, quantity: i.quantity, total: i.line_total_paise, slug: i.slug })),
    timeline,
  };
}

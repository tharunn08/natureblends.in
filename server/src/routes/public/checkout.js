import { Router } from 'express';
import { z } from 'zod';
import { one, query } from '../../db.js';
import { config } from '../../config.js';
import { validate, httpError } from '../../middleware/http.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { checkout as checkoutSchema, email } from '../../lib/schemas.js';
import { findCart, shippingMethods } from '../../services/cart.js';
import { getSettings } from '../../services/settings.js';
import { track, visitorHash } from '../../services/events.js';
import {
  placeOrder, allowedPaymentMethods, verifyBrowserPayment, startRazorpayPayment, getOrderForCustomer, checkOrderAccessToken, orderAccessToken,
} from '../../services/orders.js';

const r = Router();
r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

r.get('/checkout/options', async (req, res) => {
  const settings = await getSettings();
  const methods = allowedPaymentMethods(settings);
  const addresses = req.customer
    ? await query('SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC', [req.customer.id])
    : [];
  res.json({
    paymentMethods: methods.map((m) => ({
      code: m,
      label: { razorpay: 'Pay online (UPI, cards, netbanking)', cod: 'Cash on delivery', test: 'Test order — no payment collected' }[m],
      testMode: m === 'test',
    })),
    paymentMode: config.payments.mode,
    shippingMethods: (await shippingMethods()).map((m) => ({ code: m.code, name: m.name, description: m.description, rate: m.rate_paise, freeAbove: m.free_above_paise, eta: m.eta_text })),
    customer: req.customer ? { name: req.customer.name, email: req.customer.email, phone: req.customer.phone } : null,
    addresses,
  });
});

r.post('/checkout/start', async (req, res) => {
  const cart = await findCart(req);
  if (cart) track(req, res, 'checkout_started');
  res.json({ ok: true });
});

r.post('/checkout', rateLimit({ name: 'checkout', windowMs: 600_000, max: 15 }), validate(checkoutSchema), async (req, res) => {
  const input = req.valid.body;
  if (req.customer && req.customer.email !== input.email) input.email = req.customer.email;
  req.visitorHash = visitorHash(req, res);
  const cart = await findCart(req);
  const result = await placeOrder({ cart, input, customer: req.customer || null, req });
  res.status(result.duplicate ? 200 : 201).json({ ...result, accessToken: result.accessToken || orderAccessToken(result.orderNumber) });
});

const verifySchema = z.object({
  razorpay_order_id: z.string().max(64),
  razorpay_payment_id: z.string().max(64),
  razorpay_signature: z.string().max(256),
});
r.post('/checkout/razorpay/verify', rateLimit({ name: 'verify', windowMs: 600_000, max: 30 }), validate(verifySchema), async (req, res) => {
  const result = await verifyBrowserPayment(req.valid.body);
  res.json({ ok: true, orderNumber: result.orderNumber, accessToken: orderAccessToken(result.orderNumber) });
});

/** Retry payment for an unpaid online order (guest access via signed token). */
r.post('/orders/:number/pay', async (req, res) => {
  const number = String(req.params.number).slice(0, 20);
  const owner = req.customer ? await one('SELECT 1 FROM orders WHERE order_number = ? AND customer_id = ?', [number, req.customer.id]) : null;
  if (!owner && !checkOrderAccessToken(number, req.body?.token)) throw httpError(404, 'Order not found.');
  res.json({ payment: await startRazorpayPayment(number) });
});

/** Confirmation page data: requires the signed token from checkout, or a signed-in owner. */
r.get('/orders/:number', async (req, res) => {
  const number = String(req.params.number).slice(0, 20);
  const order = await getOrderForCustomer(number);
  const isOwner = order && req.customer && req.customer.email === order.email;
  if (!order || (!isOwner && !checkOrderAccessToken(number, req.query.t))) throw httpError(404, 'Order not found.');
  res.json({ order });
});

/** Public order tracking: order number + checkout email (rate-limited against enumeration). */
r.post('/orders/track', rateLimit({ name: 'track', windowMs: 600_000, max: 20 }), validate(z.object({ orderNumber: z.string().trim().toUpperCase().max(20), email })), async (req, res) => {
  const order = await getOrderForCustomer(req.valid.body.orderNumber);
  if (!order || order.email !== req.valid.body.email) throw httpError(404, 'We could not find an order with those details.');
  res.json({ order: { ...order, email: undefined, shippingAddress: { city: order.shippingAddress.city, state: order.shippingAddress.state } } });
});

export default r;

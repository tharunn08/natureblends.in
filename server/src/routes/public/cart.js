import { Router } from 'express';
import { query } from '../../db.js';
import { findCart, getOrCreateCart, addItem, setQuantity, quoteForCart, publicQuote, loadCoupon } from '../../services/cart.js';
import { validate, httpError } from '../../middleware/http.js';
import { cartAdd, cartUpdate, couponApply, id } from '../../lib/schemas.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { track } from '../../services/events.js';

const r = Router();
r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

async function respond(req, res, cart) {
  const shipping = typeof req.query.shipping === 'string' ? req.query.shipping.slice(0, 30) : null;
  const q = await quoteForCart(cart, { shippingCode: shipping, customerId: req.customer?.id, email: req.customer?.email });
  res.json({ cart: publicQuote(q) });
}

r.get('/cart', async (req, res) => respond(req, res, await findCart(req)));

r.post('/cart/items', rateLimit({ name: 'cart', max: 120 }), validate(cartAdd), async (req, res) => {
  const cart = await getOrCreateCart(req, res);
  await addItem(cart, req.valid.body.variantId, req.valid.body.quantity);
  const v = (await query('SELECT product_id FROM product_variants WHERE id = ?', [req.valid.body.variantId]))[0];
  track(req, res, 'add_to_cart', { productId: v?.product_id });
  await respond(req, res, cart);
});

r.patch('/cart/items/:variantId', validate(cartUpdate), async (req, res) => {
  const cart = await findCart(req);
  if (!cart) throw httpError(404, 'Your cart is empty.');
  await setQuantity(cart, id.parse(req.params.variantId), req.valid.body.quantity);
  await respond(req, res, cart);
});

r.delete('/cart/items/:variantId', async (req, res) => {
  const cart = await findCart(req);
  if (cart) await setQuantity(cart, id.parse(req.params.variantId), 0);
  await respond(req, res, cart);
});

r.post('/cart/coupon', rateLimit({ name: 'coupon', windowMs: 600_000, max: 20 }), validate(couponApply), async (req, res) => {
  const cart = await getOrCreateCart(req, res);
  const coupon = await loadCoupon(req.valid.body.code);
  if (!coupon || !coupon.is_active) throw httpError(404, 'This coupon code is not valid.');
  await query('UPDATE carts SET coupon_code = ? WHERE id = ?', [coupon.code, cart.id]);
  const q = await quoteForCart({ ...cart, coupon_code: coupon.code }, { customerId: req.customer?.id, email: req.customer?.email });
  if (!q.quote.coupon?.ok) {
    await query('UPDATE carts SET coupon_code = NULL WHERE id = ?', [cart.id]);
    throw httpError(422, q.quote.coupon?.message || 'This coupon cannot be applied.');
  }
  res.json({ cart: publicQuote(q) });
});

r.delete('/cart/coupon', async (req, res) => {
  const cart = await findCart(req);
  if (cart) await query('UPDATE carts SET coupon_code = NULL WHERE id = ?', [cart.id]);
  await respond(req, res, cart && { ...cart, coupon_code: null });
});

export default r;

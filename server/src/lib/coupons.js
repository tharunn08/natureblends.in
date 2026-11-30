import { parseJson } from './json.js';

/**
 * Server-side coupon rules (pure). Returns { ok, discount, eligibleVariantIds, message }.
 *   percent coupons: value is basis points (1000 = 10%)
 *   fixed coupons:   value is paise
 */
export function evaluateCoupon(coupon, { lines, subtotal, now = new Date(), usage = { total: 0, byCustomer: 0 } }) {
  const fail = (message) => ({ ok: false, discount: 0, eligibleVariantIds: [], message });
  if (!coupon || !coupon.is_active) return fail('This coupon code is not valid.');
  if (coupon.starts_at && new Date(coupon.starts_at) > now) return fail('This coupon is not active yet.');
  if (coupon.ends_at && new Date(coupon.ends_at) <= now) return fail('This coupon has expired.');
  if (coupon.usage_limit !== null && coupon.usage_limit !== undefined && usage.total >= coupon.usage_limit) {
    return fail('This coupon has reached its usage limit.');
  }
  if (coupon.per_customer_limit !== null && coupon.per_customer_limit !== undefined && usage.byCustomer >= coupon.per_customer_limit) {
    return fail('You have already used this coupon.');
  }
  if (subtotal < (coupon.min_order_paise || 0)) {
    return fail(`Add ₹${((coupon.min_order_paise - subtotal) / 100).toFixed(0)} more to use this coupon.`);
  }

  let eligible = lines.filter((l) => l.available !== false);
  if (coupon.applies_to === 'products') {
    const ids = new Set(parseJson(coupon.product_ids, []).map(Number));
    eligible = eligible.filter((l) => ids.has(Number(l.productId)));
  } else if (coupon.applies_to === 'categories') {
    const ids = new Set(parseJson(coupon.category_ids, []).map(Number));
    eligible = eligible.filter((l) => ids.has(Number(l.categoryId)));
  }
  const eligibleSubtotal = eligible.reduce((s, l) => s + l.lineSubtotal, 0);
  if (!eligible.length || eligibleSubtotal <= 0) return fail('This coupon does not apply to the items in your cart.');

  let discount = coupon.type === 'percent' ? Math.floor((eligibleSubtotal * coupon.value) / 10000) : coupon.value;
  if (coupon.max_discount_paise) discount = Math.min(discount, coupon.max_discount_paise);
  discount = Math.max(0, Math.min(discount, eligibleSubtotal));
  if (discount === 0) return fail('This coupon does not reduce your order total.');

  return { ok: true, discount, eligibleVariantIds: eligible.map((l) => l.variantId), message: 'Coupon applied.' };
}

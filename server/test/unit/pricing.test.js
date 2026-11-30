import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeQuote, allocate, inclusiveTax, unitPrice } from '../../src/lib/pricing.js';
import { evaluateCoupon } from '../../src/lib/coupons.js';

const product = (o = {}) => ({ id: 1, name: 'Nandini Sacred Dhoop', slug: 'nandini', category_id: 1, status: 'active', is_visible: 1, tax_rate_bps: null, ...o });
const variant = (o = {}) => ({ id: 11, name: 'Glass jar', sku: 'NB-1', price_paise: 34900, sale_price_paise: null, compare_at_paise: null, stock: 10, is_active: 1, ...o });
const standard = { code: 'standard', name: 'Standard', rate_paise: 6000, free_above_paise: 99900 };

test('unit price uses sale price only when lower than price', () => {
  assert.equal(unitPrice(variant({ sale_price_paise: 29900 })), 29900);
  assert.equal(unitPrice(variant({ sale_price_paise: 39900 })), 34900);
  assert.equal(unitPrice(variant()), 34900);
});

test('allocate always sums to the total and is proportional', () => {
  const parts = allocate(1000, [1, 1, 1]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 1000);
  assert.deepEqual(allocate(0, [5, 5]), [0, 0]);
  assert.deepEqual(allocate(100, [0, 50]), [0, 100]);
});

test('inclusive GST component is extracted, not added', () => {
  assert.equal(inclusiveTax(11800, 1800), 1800);
  assert.equal(inclusiveTax(10500, 500), 500);
  assert.equal(inclusiveTax(10000, 0), 0);
});

test('quote: subtotal, shipping and total computed server-side', () => {
  const q = computeQuote({ items: [{ product: product(), variant: variant(), quantity: 2 }], shippingMethod: standard, defaultTaxRateBps: 1800 });
  assert.equal(q.subtotal, 69800);
  assert.equal(q.shipping, 6000);
  assert.equal(q.total, 75800);
  assert.equal(q.tax, inclusiveTax(69800, 1800));
  assert.equal(q.canCheckout, true);
});

test('quote: free shipping threshold applies after discount', () => {
  const coupon = { code: 'TEN', type: 'percent', value: 1000, is_active: 1, min_order_paise: 0, applies_to: 'all' };
  const items = [{ product: product(), variant: variant({ price_paise: 50000 }), quantity: 2 }];
  const q = computeQuote({ items, coupon, shippingMethod: standard });
  assert.equal(q.subtotal, 100000);
  assert.equal(q.discount, 10000);
  assert.equal(q.shipping, 6000, 'after discount the order is below ₹999 so shipping is charged');
  assert.equal(q.total, 96000);
});

test('quote flags insufficient stock and unavailable products', () => {
  const q = computeQuote({
    items: [
      { product: product(), variant: variant({ stock: 1 }), quantity: 3 },
      { product: product({ id: 2, status: 'archived' }), variant: variant({ id: 12 }), quantity: 1 },
    ],
  });
  assert.equal(q.canCheckout, false);
  assert.deepEqual(q.issues.map((i) => i.code).sort(), ['insufficient_stock', 'unavailable']);
});

test('coupon rules: expiry, minimum, limits, restrictions, caps', () => {
  const lines = [
    { variantId: 1, productId: 1, categoryId: 1, lineSubtotal: 40000 },
    { variantId: 2, productId: 2, categoryId: 2, lineSubtotal: 20000 },
  ];
  const base = { code: 'X', is_active: 1, type: 'percent', value: 2000, min_order_paise: 0, applies_to: 'all' };
  const now = new Date('2026-11-30T10:00:00Z');
  assert.equal(evaluateCoupon({ ...base, ends_at: '2026-11-01T00:00:00Z' }, { lines, subtotal: 60000, now }).ok, false);
  assert.equal(evaluateCoupon({ ...base, starts_at: '2026-12-01T00:00:00Z' }, { lines, subtotal: 60000, now }).ok, false);
  assert.equal(evaluateCoupon({ ...base, min_order_paise: 70000 }, { lines, subtotal: 60000, now }).ok, false);
  assert.equal(evaluateCoupon({ ...base, usage_limit: 5 }, { lines, subtotal: 60000, now, usage: { total: 5, byCustomer: 0 } }).ok, false);
  assert.equal(evaluateCoupon({ ...base, per_customer_limit: 1 }, { lines, subtotal: 60000, now, usage: { total: 0, byCustomer: 1 } }).ok, false);
  assert.equal(evaluateCoupon(base, { lines, subtotal: 60000, now }).discount, 12000);
  assert.equal(evaluateCoupon({ ...base, max_discount_paise: 5000 }, { lines, subtotal: 60000, now }).discount, 5000);
  const cat = evaluateCoupon({ ...base, applies_to: 'categories', category_ids: '[2]' }, { lines, subtotal: 60000, now });
  assert.equal(cat.discount, 4000);
  assert.deepEqual(cat.eligibleVariantIds, [2]);
  assert.equal(evaluateCoupon({ ...base, type: 'fixed', value: 99999999 }, { lines, subtotal: 60000, now }).discount, 60000);
  assert.equal(evaluateCoupon({ ...base, is_active: 0 }, { lines, subtotal: 60000, now }).ok, false);
});

test('coupon discount is allocated only to eligible lines', () => {
  const coupon = { code: 'CAT', is_active: 1, type: 'fixed', value: 3000, min_order_paise: 0, applies_to: 'categories', category_ids: [1] };
  const q = computeQuote({
    items: [
      { product: product({ id: 1, category_id: 1 }), variant: variant({ id: 1 }), quantity: 1 },
      { product: product({ id: 2, category_id: 2 }), variant: variant({ id: 2 }), quantity: 1 },
    ],
    coupon,
  });
  assert.equal(q.discount, 3000);
  assert.equal(q.lines[0].discount, 3000);
  assert.equal(q.lines[1].discount, 0);
});

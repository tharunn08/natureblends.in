/**
 * Server-authoritative pricing. Pure functions — no I/O — so they are unit-tested directly.
 *
 * Model (Indian D2C convention): catalogue prices are MRP-style and INCLUSIVE of GST.
 *   line_subtotal = unit_price × qty               (unit_price = sale price if set, else price)
 *   discount      = coupon discount, allocated across eligible lines (largest remainder, in paise)
 *   tax           = GST component contained in (line_subtotal − line_discount); informational
 *   shipping      = method rate, or 0 when (subtotal − discount) ≥ free_above
 *   total         = subtotal − discount + shipping
 * All values are integers in paise.
 */
import { evaluateCoupon } from './coupons.js';

export function unitPrice(variant) {
  const sale = variant.sale_price_paise;
  return sale !== null && sale !== undefined && sale < variant.price_paise ? sale : variant.price_paise;
}

/** Inclusive tax component: amount × r / (1 + r), r in basis points. */
export function inclusiveTax(amountPaise, rateBps) {
  if (!rateBps || amountPaise <= 0) return 0;
  return Math.round((amountPaise * rateBps) / (10000 + rateBps));
}

/** Split `total` across `weights` proportionally; integer parts that always sum to `total`. */
export function allocate(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const floors = raw.map(Math.floor);
  let rest = total - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    floors[i] += 1;
    rest -= 1;
  }
  return floors;
}

/**
 * @param {object} input
 * @param {Array<{variant, product, quantity}>} input.items  rows freshly loaded from the DB
 * @param {object|null} input.coupon       coupon row or null
 * @param {object} input.couponUsage       { total, byCustomer } usage counts
 * @param {object|null} input.shippingMethod
 * @param {number} input.defaultTaxRateBps
 * @param {Date} [input.now]
 */
export function computeQuote({ items, coupon = null, couponUsage = { total: 0, byCustomer: 0 }, shippingMethod = null, defaultTaxRateBps = 0, now = new Date() }) {
  const issues = [];
  const lines = items.map(({ variant, product, quantity }) => {
    const unit = unitPrice(variant);
    const available = product.status === 'active' && product.is_visible && variant.is_active;
    if (!available) issues.push({ variantId: variant.id, code: 'unavailable', message: `${product.name} is no longer available` });
    else if (variant.stock < quantity) {
      issues.push({
        variantId: variant.id,
        code: variant.stock > 0 ? 'insufficient_stock' : 'out_of_stock',
        message: variant.stock > 0 ? `Only ${variant.stock} left of ${product.name} (${variant.name})` : `${product.name} (${variant.name}) is out of stock`,
        available: variant.stock,
      });
    }
    return {
      variantId: variant.id,
      productId: product.id,
      categoryId: product.category_id,
      productName: product.name,
      productSlug: product.slug,
      variantName: variant.name,
      sku: variant.sku,
      imageKey: variant.image_key || product.image_key || null,
      quantity,
      unitPrice: unit,
      compareAt: unit < variant.price_paise ? variant.price_paise : variant.compare_at_paise || null,
      lineSubtotal: unit * quantity,
      taxRateBps: product.tax_rate_bps ?? defaultTaxRateBps,
      stock: variant.stock,
      available,
    };
  });

  const subtotal = lines.reduce((s, l) => s + l.lineSubtotal, 0);

  let discount = 0;
  let couponResult = null;
  if (coupon) {
    couponResult = evaluateCoupon(coupon, { lines, subtotal, now, usage: couponUsage });
    if (couponResult.ok) {
      discount = couponResult.discount;
      const eligible = new Set(couponResult.eligibleVariantIds);
      const shares = allocate(discount, lines.map((l) => (eligible.has(l.variantId) ? l.lineSubtotal : 0)));
      lines.forEach((l, i) => { l.discount = shares[i]; });
    }
  }
  for (const l of lines) {
    l.discount = l.discount || 0;
    l.lineTotal = l.lineSubtotal - l.discount;
    l.tax = inclusiveTax(l.lineTotal, l.taxRateBps);
  }

  const afterDiscount = subtotal - discount;
  let shipping = 0;
  if (shippingMethod && lines.length) {
    const free = shippingMethod.free_above_paise !== null && shippingMethod.free_above_paise !== undefined && afterDiscount >= shippingMethod.free_above_paise;
    shipping = free ? 0 : shippingMethod.rate_paise;
  }
  const tax = lines.reduce((s, l) => s + l.tax, 0);
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);

  return {
    lines,
    itemCount,
    subtotal,
    discount,
    shipping,
    tax,
    total: afterDiscount + shipping,
    coupon: coupon ? { code: coupon.code, ok: !!couponResult?.ok, message: couponResult?.message || null } : null,
    shippingMethod: shippingMethod ? { code: shippingMethod.code, name: shippingMethod.name, freeAbove: shippingMethod.free_above_paise } : null,
    issues,
    canCheckout: lines.length > 0 && issues.length === 0,
  };
}

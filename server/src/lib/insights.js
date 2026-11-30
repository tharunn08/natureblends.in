/**
 * Rule-based business insights computed ONLY from aggregated database figures (pure function).
 * Each rule has a minimum-data guard so small samples never produce misleading statements.
 * No generative text — every sentence is a template filled with real numbers.
 */
import { pctChange } from './periods.js';

export const MIN_ORDERS_FOR_COMPARISON = 5;
const inr = (p) => '₹' + Math.round(p / 100).toLocaleString('en-IN');
const pct = (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}%`;

export function buildInsights(data) {
  const { current, previous, products = [], categories = [], lowStock = [], idleProducts = [], coupons = [], range } = data;
  const out = [];
  if (!current || current.orders === 0) return out;
  const comparable = previous && current.orders >= MIN_ORDERS_FOR_COMPARISON && previous.orders >= MIN_ORDERS_FOR_COMPARISON;

  if (comparable) {
    const change = pctChange(current.netSales, previous.netSales);
    if (change !== null && Math.abs(change) >= 10) {
      out.push({
        id: 'revenue-change',
        kind: change > 0 ? 'positive' : 'negative',
        priority: 1,
        title: `Net sales ${change > 0 ? 'up' : 'down'} ${pct(change)} vs the comparison period`,
        detail: `${inr(current.netSales)} from ${current.orders} orders, against ${inr(previous.netSales)} from ${previous.orders} orders.`,
        href: '/admin/analytics?section=revenue',
      });
    }
    const aovChange = pctChange(current.aov, previous.aov);
    if (aovChange !== null && Math.abs(aovChange) >= 15) {
      out.push({
        id: 'aov-change',
        kind: aovChange > 0 ? 'positive' : 'info',
        priority: 5,
        title: `Average order value ${aovChange > 0 ? 'rose' : 'fell'} ${pct(aovChange)}`,
        detail: `${inr(current.aov)} per order now, ${inr(previous.aov)} before.`,
        href: '/admin/analytics?section=orders',
      });
    }
  }

  // Product momentum (needs a comparison period with real volume)
  if (previous) {
    const rising = products
      .filter((p) => p.units_cur >= 5 && (p.units_prev === 0 || (p.units_cur - p.units_prev) / p.units_prev >= 0.5))
      .sort((a, b) => b.units_cur - b.units_prev - (a.units_cur - a.units_prev))
      .slice(0, 2);
    for (const p of rising) {
      out.push({
        id: `rising-${p.product_id}`,
        kind: 'positive',
        priority: 2,
        title: `${p.name} is gaining momentum`,
        detail: p.units_prev === 0
          ? `${p.units_cur} units sold this period after none in the comparison period.`
          : `${p.units_cur} units sold, up from ${p.units_prev} (${pct(pctChange(p.units_cur, p.units_prev))}).`,
        href: `/admin/products/${p.product_id}`,
      });
    }
    const falling = products
      .filter((p) => p.units_prev >= 5 && p.units_cur <= p.units_prev * 0.5)
      .sort((a, b) => b.units_prev - b.units_cur - (a.units_prev - a.units_cur))
      .slice(0, 2);
    for (const p of falling) {
      out.push({
        id: `falling-${p.product_id}`,
        kind: 'warning',
        priority: 3,
        title: `Sales of ${p.name} have slowed`,
        detail: `${p.units_cur} units this period vs ${p.units_prev} in the comparison period.`,
        href: `/admin/products/${p.product_id}`,
      });
    }
  }

  // Replenishment — stock running low on items that actually sell
  for (const v of lowStock.filter((x) => x.sold_30d > 0).sort((a, b) => a.stock / a.sold_30d - b.stock / b.sold_30d).slice(0, 3)) {
    const perDay = v.sold_30d / 30;
    const days = v.stock <= 0 ? 0 : Math.floor(v.stock / perDay);
    out.push({
      id: `replenish-${v.variant_id}`,
      kind: v.stock <= 0 ? 'negative' : 'warning',
      priority: v.stock <= 0 ? 0 : 1,
      title: v.stock <= 0 ? `${v.product_name} (${v.variant_name}) is out of stock` : `Replenish ${v.product_name} (${v.variant_name})`,
      detail: v.stock <= 0
        ? `It sold ${v.sold_30d} units in the last 30 days — every day out of stock is lost sales.`
        : `${v.stock} left; at the last 30 days' pace (${v.sold_30d} sold) that is about ${days} day${days === 1 ? '' : 's'} of stock.`,
      href: '/admin/inventory?filter=low',
    });
  }

  // Category concentration
  const catTotal = categories.reduce((s, c) => s + c.revenue_cur, 0);
  if (catTotal > 0 && current.orders >= MIN_ORDERS_FOR_COMPARISON) {
    const top = [...categories].sort((a, b) => b.revenue_cur - a.revenue_cur)[0];
    const share = (top.revenue_cur / catTotal) * 100;
    if (share >= 40) {
      out.push({
        id: 'category-lead',
        kind: 'info',
        priority: 4,
        title: `${top.name} drives ${share.toFixed(0)}% of product revenue`,
        detail: `${inr(top.revenue_cur)} of ${inr(catTotal)} this period.`,
        href: '/admin/analytics?section=categories',
      });
    }
  }

  // Products with no sales — only meaningful when the store is actually selling
  if (range && range.days >= 14 && current.orders >= MIN_ORDERS_FOR_COMPARISON && idleProducts.length) {
    out.push({
      id: 'idle-products',
      kind: 'info',
      priority: 6,
      title: `${idleProducts.length} in-stock product${idleProducts.length === 1 ? '' : 's'} had no sales in this period`,
      detail: idleProducts.slice(0, 4).map((p) => p.name).join(', ') + (idleProducts.length > 4 ? '…' : ''),
      href: '/admin/analytics?section=products&sort=units_asc',
    });
  }

  // Repeat purchasing
  if (comparable && current.customers >= 10 && previous.customers >= 10) {
    const diff = current.repeatRate - previous.repeatRate;
    if (Math.abs(diff) >= 5) {
      out.push({
        id: 'repeat-rate',
        kind: diff > 0 ? 'positive' : 'warning',
        priority: 4,
        title: `Repeat purchase rate ${diff > 0 ? 'up' : 'down'} ${Math.abs(diff).toFixed(0)} points`,
        detail: `${current.repeatRate.toFixed(0)}% of buyers this period had ordered before (was ${previous.repeatRate.toFixed(0)}%).`,
        href: '/admin/analytics?section=customers',
      });
    }
  }

  // Coupons
  const topCoupon = [...coupons].sort((a, b) => b.orders - a.orders)[0];
  if (topCoupon && topCoupon.orders >= 3) {
    out.push({
      id: `coupon-${topCoupon.code}`,
      kind: 'info',
      priority: 7,
      title: `${topCoupon.code} was used on ${topCoupon.orders} orders`,
      detail: `${inr(topCoupon.discount)} discounted on ${inr(topCoupon.revenue)} of order value.`,
      href: '/admin/analytics?section=discounts',
    });
  }

  return out.sort((a, b) => a.priority - b.priority);
}

/**
 * Analytics & business-intelligence queries. All aggregation happens in MySQL; the API returns
 * small, pre-aggregated payloads. Metric definitions live in docs/ANALYTICS_METRICS.md and are
 * mirrored in METRIC_DEFINITIONS below (shown as tooltips in the admin UI).
 */
import { query, one } from '../db.js';
import { getSettings } from './settings.js';
import { COUNTED_STATUSES } from '../lib/orderRules.js';
import {
  resolveRange, comparisonRange, autoGranularity, bucketKeys, bucketSql, bucketSqlParamCount, tzOffsetMinutes, pctChange,
} from '../lib/periods.js';
import { buildInsights } from '../lib/insights.js';
import { config } from '../config.js';

export const METRIC_DEFINITIONS = {
  gross_revenue: 'Gross revenue: sum of item prices × quantities on counted orders, before discounts. Prices include GST. Excludes shipping.',
  net_revenue: 'Net revenue: gross revenue − coupon discounts − refunds issued in the period. Excludes shipping.',
  orders: 'Orders: orders placed in the period that are confirmed or further along (pending, cancelled and test-mode orders are excluded).',
  aov: 'Average order value: total order value (after discounts, including shipping) ÷ number of orders.',
  units: 'Products sold: total units across counted orders.',
  new_customers: 'New customers: customers whose first ever counted order was placed in this period.',
  returning_customers: 'Returning customers: customers who ordered in this period and had ordered before it.',
  pending_orders: 'Pending orders: orders awaiting payment confirmation or manual confirmation right now (not period-based).',
  refunds: 'Refunds: amount refunded during the period (by refund date).',
  conversion: 'Visitor conversion: share of tracked visitors who viewed a product and then placed an order in the period. Uses first-party event tracking only.',
  revenue_trend: 'Revenue (trend): item revenue after discounts, excluding shipping and refunds, grouped by order date.',
  repeat_rate: 'Repeat purchase rate: share of this period\'s customers who have placed two or more counted orders in total.',
  inventory_value: 'Inventory value at retail: stock × current selling price. Cost price is not tracked, so this is not a cost valuation.',
};

async function ctxFrom(params = {}) {
  const settings = await getSettings();
  const timeZone = settings.store.timezone || 'Asia/Kolkata';
  const range = resolveRange({ preset: params.preset, from: params.from, to: params.to, timeZone });
  const prev = comparisonRange(range, params.compare || 'previous_period');
  const granularity = !params.granularity || params.granularity === 'auto' ? autoGranularity(range.days) : params.granularity;
  const includeTest = params.test === '1' ? true : params.test === '0' ? false : !!settings.analytics.include_test_orders;
  const counted = (a = 'o') => `${a}.status IN (${COUNTED_STATUSES.map((s) => `'${s}'`).join(',')})${includeTest ? '' : ` AND ${a}.payment_method <> 'test'`}`;
  const notTest = (a = 'o') => (includeTest ? '1=1' : `${a}.payment_method <> 'test'`);
  return {
    settings, timeZone, range, prev, granularity, includeTest, counted, notTest,
    offset: tzOffsetMinutes(timeZone, range.from),
    categoryId: params.categoryId || null,
    productId: params.productId || null,
  };
}

const itemFilter = (ctx) => {
  const sql = [];
  const p = [];
  if (ctx.categoryId) { sql.push('oi.category_id = ?'); p.push(ctx.categoryId); }
  if (ctx.productId) { sql.push('oi.product_id = ?'); p.push(ctx.productId); }
  return { sql: sql.length ? ' AND ' + sql.join(' AND ') : '', params: p };
};

/* ─────────────── Summary KPIs ─────────────── */

async function periodSummary(ctx, range) {
  const f = itemFilter(ctx);
  const filtered = !!f.sql;
  const [o, items, refunds, cust] = await Promise.all([
    one(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(o.total_paise),0) AS order_value, COALESCE(SUM(o.shipping_paise),0) AS shipping,
              COALESCE(SUM(o.tax_paise),0) AS tax, COALESCE(SUM(o.discount_paise),0) AS discounts
         FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?
         ${filtered ? `AND EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id${f.sql})` : ''}`,
      [range.from, range.to, ...f.params],
    ),
    one(
      `SELECT COALESCE(SUM(oi.quantity),0) AS units, COALESCE(SUM(oi.line_subtotal_paise),0) AS gross, COALESCE(SUM(oi.discount_paise),0) AS item_discounts,
              COALESCE(SUM(oi.line_total_paise),0) AS item_revenue, COUNT(DISTINCT o.id) AS item_orders
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?${f.sql}`,
      [range.from, range.to, ...f.params],
    ),
    one(
      `SELECT COALESCE(SUM(r.amount_paise),0) AS refunded, COUNT(*) AS refund_count
         FROM refunds r JOIN orders o ON o.id = r.order_id WHERE ${ctx.notTest()} AND r.created_at >= ? AND r.created_at < ?`,
      [range.from, range.to],
    ),
    one(
      `SELECT COUNT(*) AS customers, COALESCE(SUM(t.first_at >= ?),0) AS new_customers, COALESCE(SUM(t.lifetime >= 2),0) AS repeaters
         FROM (SELECT o.customer_id,
                      (SELECT MIN(o2.placed_at) FROM orders o2 WHERE o2.customer_id = o.customer_id AND ${ctx.counted('o2')}) AS first_at,
                      (SELECT COUNT(*) FROM orders o3 WHERE o3.customer_id = o.customer_id AND ${ctx.counted('o3')} AND o3.placed_at < ?) AS lifetime
                 FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?
                GROUP BY o.customer_id) t`,
      [range.from, range.to, range.from, range.to],
    ),
  ]);
  const orders = filtered ? Number(items.item_orders) : Number(o.orders);
  const discounts = filtered ? Number(items.item_discounts) : Number(o.discounts);
  const refunded = filtered ? 0 : Number(refunds.refunded);
  const gross = Number(items.gross);
  const customers = Number(cust.customers);
  return {
    orders,
    grossRevenue: gross,
    discounts,
    refunds: refunded,
    refundCount: filtered ? 0 : Number(refunds.refund_count),
    netRevenue: gross - discounts - refunded,
    netSales: gross - discounts - refunded,
    orderValue: Number(o.order_value),
    shipping: Number(o.shipping),
    tax: Number(o.tax),
    units: Number(items.units),
    aov: orders ? Math.round((filtered ? Number(items.item_revenue) : Number(o.order_value)) / orders) : 0,
    customers,
    newCustomers: Number(cust.new_customers),
    returningCustomers: customers - Number(cust.new_customers),
    repeatRate: customers ? (Number(cust.repeaters) / customers) * 100 : 0,
  };
}

async function openOrders(ctx) {
  const rows = await query(
    `SELECT o.status, COUNT(*) AS n FROM orders o WHERE ${ctx.notTest()} AND o.status IN ('pending','confirmed','processing','packed') GROUP BY o.status`,
  );
  const m = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  return { pending: m.pending || 0, toFulfil: (m.confirmed || 0) + (m.processing || 0) + (m.packed || 0) };
}

async function conversion(ctx, range) {
  const r = await one(
    // Buyers follow the same test-order rule as revenue: a test-mode order never counts as a conversion.
    `SELECT COUNT(DISTINCT CASE WHEN e.event = 'product_view' THEN e.visitor_hash END) AS viewers,
            COUNT(DISTINCT CASE WHEN e.event = 'order_placed' AND e.visitor_hash <> '-' AND ${ctx.notTest()} THEN e.visitor_hash END) AS buyers
       FROM analytics_events e LEFT JOIN orders o ON o.id = e.order_id
      WHERE e.created_at >= ? AND e.created_at < ?`,
    [range.from, range.to],
  );
  const viewers = Number(r.viewers);
  return { viewers, buyers: Number(r.buyers), rate: viewers ? (Number(r.buyers) / viewers) * 100 : null };
}

export async function kpis(params) {
  const ctx = await ctxFrom(params);
  const [cur, prev, open, conv, convPrev, spark] = await Promise.all([
    periodSummary(ctx, ctx.range),
    ctx.prev ? periodSummary(ctx, ctx.prev) : null,
    openOrders(ctx),
    conversion(ctx, ctx.range),
    ctx.prev ? conversion(ctx, ctx.prev) : null,
    trendSeries(ctx, ctx.range, ctx.range.days <= 120 ? 'day' : 'week'),
  ]);
  const metric = (key, value, prevValue, opts = {}) => ({
    key,
    value,
    previous: prevValue,
    change: prevValue === null || prevValue === undefined ? null : opts.changeIsPoints ? value - prevValue : pctChange(value, prevValue),
    definition: METRIC_DEFINITIONS[opts.def || key],
    ...opts,
  });
  return {
    range: publicRange(ctx.range),
    comparison: ctx.prev ? publicRange(ctx.prev) : null,
    includesTestOrders: ctx.includeTest,
    testOrdersInRange: Number((await one(
      "SELECT COUNT(*) AS n FROM orders WHERE payment_method = 'test' AND placed_at >= ? AND placed_at < ?",
      [ctx.range.from, ctx.range.to],
    )).n),
    summary: cur,
    metrics: [
      metric('gross_revenue', cur.grossRevenue, prev?.grossRevenue, { format: 'money', spark: spark.map((b) => b.grossRevenue) }),
      metric('net_revenue', cur.netRevenue, prev?.netRevenue, { format: 'money', spark: spark.map((b) => b.revenue) }),
      metric('orders', cur.orders, prev?.orders, { format: 'count', spark: spark.map((b) => b.orders) }),
      metric('aov', cur.aov, prev?.aov, { format: 'money', spark: spark.map((b) => (b.orders ? Math.round(b.revenue / b.orders) : 0)) }),
      metric('units', cur.units, prev?.units, { format: 'count', spark: spark.map((b) => b.units) }),
      metric('new_customers', cur.newCustomers, prev?.newCustomers, { format: 'count' }),
      metric('returning_customers', cur.returningCustomers, prev?.returningCustomers, { format: 'count' }),
      metric('pending_orders', open.pending, null, { format: 'count', snapshot: true, extra: { toFulfil: open.toFulfil } }),
      metric('refunds', cur.refunds, prev?.refunds, { format: 'money', invert: true, extra: { count: cur.refundCount } }),
      conv.viewers > 0
        ? metric('conversion', conv.rate, convPrev?.rate ?? null, { format: 'percent', extra: { viewers: conv.viewers, buyers: conv.buyers }, changeIsPoints: true })
        : { key: 'conversion', value: null, unavailable: 'No tracked product views in this period yet.', definition: METRIC_DEFINITIONS.conversion, format: 'percent' },
    ],
  };
}

const publicRange = (r) => ({ from: r.fromDate, to: r.toDate, days: r.days, preset: r.preset, mode: r.mode });

/* ─────────────── Trends ─────────────── */

async function trendSeries(ctx, range, granularity) {
  const f = itemFilter(ctx);
  const b = bucketSql('o.placed_at', granularity);
  const offsets = Array(bucketSqlParamCount(granularity)).fill(ctx.offset);
  const rows = await query(
    `SELECT ${b} AS k, COUNT(DISTINCT o.id) AS orders, SUM(oi.line_total_paise) AS revenue, SUM(oi.line_subtotal_paise) AS gross, SUM(oi.quantity) AS units
       FROM orders o JOIN order_items oi ON oi.order_id = o.id
      WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?${f.sql}
      GROUP BY k`,
    [...offsets, range.from, range.to, ...f.params],
  );
  const map = new Map(rows.map((r) => [r.k, r]));
  return bucketKeys(range, granularity).map((k) => {
    const r = map.get(k);
    return { key: k, orders: Number(r?.orders || 0), revenue: Number(r?.revenue || 0), grossRevenue: Number(r?.gross || 0), units: Number(r?.units || 0) };
  });
}

export async function trend(params) {
  const ctx = await ctxFrom(params);
  const [current, previous] = await Promise.all([
    trendSeries(ctx, ctx.range, ctx.granularity),
    ctx.prev ? trendSeries(ctx, ctx.prev, ctx.granularity) : null,
  ]);
  return { range: publicRange(ctx.range), comparison: ctx.prev ? publicRange(ctx.prev) : null, granularity: ctx.granularity, current, previous, definition: METRIC_DEFINITIONS.revenue_trend };
}

/* ─────────────── Orders ─────────────── */

export async function orderAnalytics(params) {
  const ctx = await ctxFrom(params);
  const b = bucketSql('o.placed_at', ctx.granularity);
  const offsets = Array(bucketSqlParamCount(ctx.granularity)).fill(ctx.offset);
  const [byStatus, byStatusTrend, frequency, payment] = await Promise.all([
    query(
      `SELECT o.status, COUNT(*) AS orders, COALESCE(SUM(o.total_paise),0) AS value FROM orders o
        WHERE ${ctx.notTest()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY o.status`,
      [ctx.range.from, ctx.range.to],
    ),
    query(
      `SELECT ${b} AS k, o.status, COUNT(*) AS n FROM orders o WHERE ${ctx.notTest()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY k, o.status`,
      [...offsets, ctx.range.from, ctx.range.to],
    ),
    query(
      `SELECT DAYOFWEEK(DATE_ADD(o.placed_at, INTERVAL ? MINUTE)) AS dow, HOUR(DATE_ADD(o.placed_at, INTERVAL ? MINUTE)) AS hr, COUNT(*) AS n
         FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY dow, hr`,
      [ctx.offset, ctx.offset, ctx.range.from, ctx.range.to],
    ),
    query(
      `SELECT o.payment_method, o.payment_status, COUNT(*) AS n, COALESCE(SUM(o.total_paise),0) AS value FROM orders o
        WHERE ${ctx.notTest()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY o.payment_method, o.payment_status`,
      [ctx.range.from, ctx.range.to],
    ),
  ]);
  const keys = bucketKeys(ctx.range, ctx.granularity);
  const statusSeries = keys.map((k) => {
    const row = { key: k };
    for (const r of byStatusTrend.filter((x) => x.k === k)) row[r.status] = Number(r.n);
    return row;
  });
  return {
    range: publicRange(ctx.range),
    granularity: ctx.granularity,
    byStatus: byStatus.map((r) => ({ status: r.status, orders: Number(r.orders), value: Number(r.value) })),
    statusSeries,
    heatmap: frequency.map((r) => ({ dow: Number(r.dow), hour: Number(r.hr), orders: Number(r.n) })),
    payments: payment.map((r) => ({ method: r.payment_method, status: r.payment_status, orders: Number(r.n), value: Number(r.value) })),
  };
}

/* ─────────────── Products & categories ─────────────── */

export async function productPerformance(params, { limit = 200 } = {}) {
  const ctx = await ctxFrom(params);
  const range = ctx.range;
  const prev = ctx.prev || range;
  const sub = (alias) => `(SELECT oi.product_id, SUM(oi.quantity) AS units, SUM(oi.line_total_paise) AS revenue, COUNT(DISTINCT o.id) AS orders
       FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY oi.product_id) ${alias}`;
  const rows = await query(
    `SELECT p.id AS product_id, p.name, p.slug, p.status, c.id AS category_id, c.name AS category,
            COALESCE(cur.units,0) AS units_cur, COALESCE(cur.revenue,0) AS revenue_cur, COALESCE(cur.orders,0) AS orders_cur,
            COALESCE(prv.units,0) AS units_prev, COALESCE(prv.revenue,0) AS revenue_prev,
            (SELECT COALESCE(SUM(v.stock),0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) AS stock,
            (SELECT COUNT(DISTINCT e.visitor_hash) FROM analytics_events e WHERE e.product_id = p.id AND e.event = 'product_view' AND e.created_at >= ? AND e.created_at < ?) AS viewers,
            (SELECT COUNT(DISTINCT e.visitor_hash) FROM analytics_events e WHERE e.product_id = p.id AND e.event = 'add_to_cart' AND e.created_at >= ? AND e.created_at < ?) AS carted,
            (SELECT MAX(o.placed_at) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND ${ctx.counted()}) AS last_sold_at
       FROM products p JOIN categories c ON c.id = p.category_id
       LEFT JOIN ${sub('cur')} ON cur.product_id = p.id
       LEFT JOIN ${sub('prv')} ON prv.product_id = p.id
      WHERE (p.status <> 'archived' OR cur.units > 0)${ctx.categoryId ? ' AND c.id = ?' : ''}
      ORDER BY revenue_cur DESC, units_cur DESC, p.name
      LIMIT ?`,
    [range.from, range.to, range.from, range.to, range.from, range.to, prev.from, prev.to, ...(ctx.categoryId ? [ctx.categoryId] : []), limit],
  );
  const products = rows.map((r) => ({
    product_id: r.product_id, name: r.name, slug: r.slug, status: r.status, category_id: r.category_id, category: r.category,
    units_cur: Number(r.units_cur), revenue_cur: Number(r.revenue_cur), orders_cur: Number(r.orders_cur),
    units_prev: ctx.prev ? Number(r.units_prev) : null, revenue_prev: ctx.prev ? Number(r.revenue_prev) : null,
    change: ctx.prev ? pctChange(Number(r.revenue_cur), Number(r.revenue_prev)) : null,
    stock: Number(r.stock), viewers: Number(r.viewers), carted: Number(r.carted),
    conversion: Number(r.viewers) > 0 ? (Number(r.orders_cur) / Number(r.viewers)) * 100 : null,
    last_sold_at: r.last_sold_at,
  }));
  return { range: publicRange(range), comparison: ctx.prev ? publicRange(ctx.prev) : null, products };
}

export async function categoryPerformance(params) {
  const ctx = await ctxFrom(params);
  const b = bucketSql('o.placed_at', ctx.granularity);
  const offsets = Array(bucketSqlParamCount(ctx.granularity)).fill(ctx.offset);
  const agg = (range) => query(
    `SELECT COALESCE(c.id, oi.category_id) AS category_id, COALESCE(c.name, MAX(oi.category_name), 'Uncategorised') AS name,
            SUM(oi.line_total_paise) AS revenue, SUM(oi.quantity) AS units, COUNT(DISTINCT o.id) AS orders, COUNT(DISTINCT oi.product_id) AS products
       FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN categories c ON c.id = oi.category_id
      WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?
      GROUP BY COALESCE(c.id, oi.category_id), c.name`,
    [range.from, range.to],
  );
  const [cur, prev, series, totals] = await Promise.all([
    agg(ctx.range),
    ctx.prev ? agg(ctx.prev) : [],
    query(
      `SELECT ${b} AS k, oi.category_id, SUM(oi.line_total_paise) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY k, oi.category_id`,
      [...offsets, ctx.range.from, ctx.range.to],
    ),
    one(`SELECT COUNT(*) AS orders FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?`, [ctx.range.from, ctx.range.to]),
  ]);
  const all = await query('SELECT id, name FROM categories ORDER BY sort_order, name');
  const totalRevenue = cur.reduce((s, r) => s + Number(r.revenue), 0);
  const totalOrders = Number(totals.orders);
  const categories = all.map((c) => {
    const r = cur.find((x) => Number(x.category_id) === c.id);
    const p = prev.find((x) => Number(x.category_id) === c.id);
    const revenue = Number(r?.revenue || 0);
    return {
      category_id: c.id, name: c.name, revenue_cur: revenue, units: Number(r?.units || 0), orders: Number(r?.orders || 0), products: Number(r?.products || 0),
      revenue_prev: ctx.prev ? Number(p?.revenue || 0) : null,
      change: ctx.prev ? pctChange(revenue, Number(p?.revenue || 0)) : null,
      share: totalRevenue ? (revenue / totalRevenue) * 100 : 0,
      orderShare: totalOrders ? (Number(r?.orders || 0) / totalOrders) * 100 : 0,
    };
  });
  const keys = bucketKeys(ctx.range, ctx.granularity);
  return {
    range: publicRange(ctx.range),
    granularity: ctx.granularity,
    categories,
    series: keys.map((k) => {
      const row = { key: k };
      for (const s of series.filter((x) => x.k === k)) row[s.category_id] = Number(s.revenue);
      return row;
    }),
  };
}

/* ─────────────── Customers ─────────────── */

export async function customerAnalytics(params) {
  const ctx = await ctxFrom(params);
  const { range } = ctx;
  const lifetime = `(SELECT o2.customer_id, COUNT(*) AS n, SUM(o2.total_paise) AS spend, MIN(o2.placed_at) AS first_at
                      FROM orders o2 WHERE ${ctx.counted('o2')} AND o2.placed_at < ? GROUP BY o2.customer_id)`;
  const [segments, freq, spend, top, cohortRows, registrations] = await Promise.all([
    query(
      `SELECT CASE WHEN f.first_at >= ? THEN 'new' ELSE 'returning' END AS seg, COUNT(*) AS orders, SUM(o.total_paise) AS value, COUNT(DISTINCT o.customer_id) AS customers
         FROM orders o JOIN ${lifetime} f ON f.customer_id = o.customer_id
        WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY seg`,
      [range.from, range.to, range.from, range.to],
    ),
    query(
      `SELECT LEAST(f.n, 4) AS bucket, COUNT(*) AS customers FROM ${lifetime} f
        WHERE f.customer_id IN (SELECT o.customer_id FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?) GROUP BY bucket`,
      [range.to, range.from, range.to],
    ),
    query(
      `SELECT CASE WHEN f.spend < 50000 THEN 0 WHEN f.spend < 100000 THEN 1 WHEN f.spend < 250000 THEN 2 WHEN f.spend < 500000 THEN 3 ELSE 4 END AS bucket, COUNT(*) AS customers
         FROM ${lifetime} f
        WHERE f.customer_id IN (SELECT o.customer_id FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?) GROUP BY bucket`,
      [range.to, range.from, range.to],
    ),
    query(
      `SELECT c.id, c.name, c.email, COUNT(*) AS orders, SUM(o.total_paise) AS value, MAX(o.placed_at) AS last_order
         FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?
        GROUP BY c.id ORDER BY value DESC LIMIT 10`,
      [range.from, range.to],
    ),
    query(
      `SELECT f.cohort, PERIOD_DIFF(DATE_FORMAT(DATE_ADD(o.placed_at, INTERVAL ? MINUTE), '%Y%m'), f.cohort) AS m, COUNT(DISTINCT o.customer_id) AS n
         FROM orders o JOIN (SELECT o2.customer_id, DATE_FORMAT(DATE_ADD(MIN(o2.placed_at), INTERVAL ? MINUTE), '%Y%m') AS cohort
                               FROM orders o2 WHERE ${ctx.counted('o2')} GROUP BY o2.customer_id) f ON f.customer_id = o.customer_id
        WHERE ${ctx.counted()} AND o.placed_at >= UTC_TIMESTAMP() - INTERVAL 7 MONTH
        GROUP BY f.cohort, m HAVING m BETWEEN 0 AND 5 ORDER BY f.cohort`,
      [ctx.offset, ctx.offset],
    ),
    one('SELECT COUNT(*) AS n FROM customers WHERE is_guest = 0 AND created_at >= ? AND created_at < ?', [range.from, range.to]),
  ]);
  const seg = Object.fromEntries(segments.map((s) => [s.seg, { orders: Number(s.orders), value: Number(s.value), customers: Number(s.customers) }]));
  const cohorts = {};
  for (const r of cohortRows) {
    cohorts[r.cohort] ||= { cohort: `${String(r.cohort).slice(0, 4)}-${String(r.cohort).slice(4)}`, size: 0, months: [] };
    if (Number(r.m) === 0) cohorts[r.cohort].size = Number(r.n);
    cohorts[r.cohort].months[Number(r.m)] = Number(r.n);
  }
  const mask = (e) => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '•'.repeat(Math.min(6, b.length)) + c);
  return {
    range: publicRange(range),
    segments: ['new', 'returning'].map((k) => ({ segment: k, ...(seg[k] || { orders: 0, value: 0, customers: 0 }), aov: seg[k]?.orders ? Math.round(seg[k].value / seg[k].orders) : 0 })),
    frequency: [1, 2, 3, 4].map((b) => ({ label: b === 4 ? '4+ orders' : `${b} order${b > 1 ? 's' : ''}`, customers: Number(freq.find((f) => Number(f.bucket) === b)?.customers || 0) })),
    spending: ['< ₹500', '₹500–1,000', '₹1,000–2,500', '₹2,500–5,000', '₹5,000+'].map((label, i) => ({ label, customers: Number(spend.find((s) => Number(s.bucket) === i)?.customers || 0) })),
    topCustomers: top.map((t) => ({ id: t.id, name: t.name, email: mask(t.email), orders: Number(t.orders), value: Number(t.value), lastOrder: t.last_order })),
    cohorts: Object.values(cohorts).map((c) => ({ ...c, months: Array.from({ length: 6 }, (_, i) => c.months[i] || 0) })),
    registrations: Number(registrations.n),
  };
}

/* ─────────────── Inventory ─────────────── */

export async function inventoryAnalytics(params = {}) {
  const ctx = await ctxFrom(params);
  const [variants, movements] = await Promise.all([
    query(
      `SELECT v.id AS variant_id, v.sku, v.name AS variant_name, v.stock, v.low_stock_threshold, v.is_active,
              CASE WHEN v.sale_price_paise IS NOT NULL AND v.sale_price_paise < v.price_paise THEN v.sale_price_paise ELSE v.price_paise END AS price,
              p.id AS product_id, p.name AS product_name, p.status, c.name AS category,
              COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id
                         WHERE oi.variant_id = v.id AND ${ctx.counted()} AND o.placed_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY), 0) AS sold_30d,
              COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id
                         WHERE oi.variant_id = v.id AND ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?), 0) AS sold_range
         FROM product_variants v JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id
        WHERE p.status <> 'archived' AND v.is_active = 1
        ORDER BY p.name, v.sort_order`,
      [ctx.range.from, ctx.range.to],
    ),
    query(
      `SELECT m.reason, SUM(m.change_qty) AS qty, COUNT(*) AS n FROM inventory_movements m WHERE m.created_at >= ? AND m.created_at < ? GROUP BY m.reason`,
      [ctx.range.from, ctx.range.to],
    ),
  ]);
  const rows = variants.map((v) => {
    const sold30 = Number(v.sold_30d);
    return {
      ...v, price: Number(v.price), sold_30d: sold30, sold_range: Number(v.sold_range), value: v.stock * Number(v.price),
      daysOfCover: sold30 > 0 ? Math.floor(v.stock / (sold30 / 30)) : null,
      state: v.stock <= 0 ? 'out' : v.stock <= v.low_stock_threshold ? 'low' : 'ok',
    };
  });
  const moving = rows.filter((r) => r.sold_30d > 0).sort((a, b) => b.sold_30d - a.sold_30d);
  return {
    range: publicRange(ctx.range),
    totals: {
      variants: rows.length,
      units: rows.reduce((s, r) => s + r.stock, 0),
      value: rows.reduce((s, r) => s + r.value, 0),
      low: rows.filter((r) => r.state === 'low').length,
      out: rows.filter((r) => r.state === 'out').length,
    },
    valueDefinition: METRIC_DEFINITIONS.inventory_value,
    variants: rows,
    lowStock: rows.filter((r) => r.state !== 'ok').sort((a, b) => a.stock - b.stock),
    fastMovers: moving.slice(0, 8),
    slowMovers: rows.filter((r) => r.stock > 0).sort((a, b) => a.sold_30d - b.sold_30d || b.stock - a.stock).slice(0, 8),
    movements: movements.map((m) => ({ reason: m.reason, qty: Number(m.qty), entries: Number(m.n) })),
  };
}

/* ─────────────── Geography ─────────────── */

export async function geography(params) {
  const ctx = await ctxFrom(params);
  const [states, cities] = await Promise.all([
    query(
      `SELECT o.ship_state AS state, COUNT(*) AS orders, SUM(o.total_paise) AS revenue, COUNT(DISTINCT o.customer_id) AS customers
         FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY o.ship_state ORDER BY revenue DESC`,
      [ctx.range.from, ctx.range.to],
    ),
    query(
      `SELECT o.ship_city AS city, o.ship_state AS state, COUNT(*) AS orders, SUM(o.total_paise) AS revenue
         FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY o.ship_city, o.ship_state ORDER BY revenue DESC LIMIT 25`,
      [ctx.range.from, ctx.range.to],
    ),
  ]);
  const num = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' ? v : Number(v)]));
  return { range: publicRange(ctx.range), states: states.map(num), cities: cities.map(num) };
}

/* ─────────────── Discounts ─────────────── */

export async function discounts(params) {
  const ctx = await ctxFrom(params);
  const [coupons, overall] = await Promise.all([
    query(
      `SELECT o.coupon_code AS code, COUNT(*) AS orders, SUM(o.discount_paise) AS discount, SUM(o.total_paise) AS revenue, COUNT(DISTINCT o.customer_id) AS customers
         FROM orders o WHERE ${ctx.counted()} AND o.coupon_code IS NOT NULL AND o.placed_at >= ? AND o.placed_at < ?
        GROUP BY o.coupon_code ORDER BY orders DESC`,
      [ctx.range.from, ctx.range.to],
    ),
    one(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(o.discount_paise > 0),0) AS discounted, COALESCE(SUM(o.discount_paise),0) AS discount, COALESCE(SUM(o.subtotal_paise),0) AS gross
         FROM orders o WHERE ${ctx.counted()} AND o.placed_at >= ? AND o.placed_at < ?`,
      [ctx.range.from, ctx.range.to],
    ),
  ]);
  return {
    range: publicRange(ctx.range),
    overall: {
      orders: Number(overall.orders), discountedOrders: Number(overall.discounted), discount: Number(overall.discount),
      discountRate: Number(overall.gross) ? (Number(overall.discount) / Number(overall.gross)) * 100 : 0,
    },
    coupons: coupons.map((c) => ({ code: c.code, orders: Number(c.orders), discount: Number(c.discount), revenue: Number(c.revenue), customers: Number(c.customers), avgDiscount: Math.round(Number(c.discount) / Number(c.orders)) })),
    note: 'Coupon revenue is the value of orders that used the coupon; it does not mean the coupon caused the sale.',
  };
}

/* ─────────────── Funnel ─────────────── */

export async function funnel(params) {
  const ctx = await ctxFrom(params);
  const r = await one(
    `SELECT COUNT(DISTINCT CASE WHEN e.event='product_view' THEN e.visitor_hash END) AS views,
            COUNT(DISTINCT CASE WHEN e.event='add_to_cart' THEN e.visitor_hash END) AS carts,
            COUNT(DISTINCT CASE WHEN e.event='checkout_started' THEN e.visitor_hash END) AS checkouts,
            COUNT(DISTINCT CASE WHEN e.event='order_placed' AND e.visitor_hash <> '-' AND ${ctx.notTest()} THEN e.visitor_hash END) AS orders
       FROM analytics_events e LEFT JOIN orders o ON o.id = e.order_id
      WHERE e.created_at >= ? AND e.created_at < ?`,
    [ctx.range.from, ctx.range.to],
  );
  const paid = await one(
    `SELECT COUNT(DISTINCT op.visitor_hash) AS n FROM analytics_events op
       JOIN analytics_events pc ON pc.order_id = op.order_id AND pc.event = 'payment_completed'
       JOIN orders o ON o.id = op.order_id
      WHERE op.event = 'order_placed' AND op.visitor_hash <> '-' AND ${ctx.notTest()} AND op.created_at >= ? AND op.created_at < ?`,
    [ctx.range.from, ctx.range.to],
  );
  const steps = [
    { key: 'product_view', label: 'Viewed a product', visitors: Number(r.views) },
    { key: 'add_to_cart', label: 'Added to cart', visitors: Number(r.carts) },
    { key: 'checkout_started', label: 'Started checkout', visitors: Number(r.checkouts) },
    { key: 'order_placed', label: 'Placed an order', visitors: Number(r.orders) },
    { key: 'payment_completed', label: 'Paid online', visitors: Number(paid.n) },
  ];
  return { range: publicRange(ctx.range), tracked: steps[0].visitors > 0, steps, note: 'Unique visitors per step, from first-party events recorded by this website. Visitors who block cookies are not counted.' };
}

/* ─────────────── Insights ─────────────── */

export async function insights(params) {
  const ctx = await ctxFrom(params);
  const [cur, prev, perf, cats, inv, disc] = await Promise.all([
    periodSummary(ctx, ctx.range),
    ctx.prev ? periodSummary(ctx, ctx.prev) : null,
    productPerformance(params),
    categoryPerformance(params),
    inventoryAnalytics(params),
    discounts(params),
  ]);
  const items = buildInsights({
    range: ctx.range,
    current: cur,
    previous: prev,
    products: perf.products.map((p) => ({ ...p, units_prev: p.units_prev ?? 0 })),
    categories: cats.categories,
    lowStock: inv.lowStock,
    idleProducts: perf.products.filter((p) => p.status === 'active' && p.units_cur === 0 && p.stock > 0),
    coupons: disc.coupons,
  });
  return {
    range: publicRange(ctx.range),
    items,
    emptyReason: cur.orders === 0
      ? 'Insights appear once orders are confirmed in the selected period. Comparisons need at least 5 orders in both periods.'
      : items.length === 0 ? 'Nothing notable: no metric moved enough to report and no stock alerts are pending.' : null,
  };
}

/* ─────────────── Dashboard extras ─────────────── */

export async function pipeline(params) {
  const ctx = await ctxFrom(params);
  const rows = await query(
    `SELECT o.status, COUNT(*) AS n, COALESCE(SUM(o.total_paise),0) AS value FROM orders o WHERE ${ctx.notTest()} AND o.placed_at >= ? AND o.placed_at < ? GROUP BY o.status`,
    [ctx.range.from, ctx.range.to],
  );
  return ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'].map((s) => {
    const r = rows.find((x) => x.status === s);
    return { status: s, orders: Number(r?.n || 0), value: Number(r?.value || 0) };
  });
}

export async function recentOrders(limit = 8) {
  return query(
    `SELECT o.id, o.order_number, o.customer_name, o.placed_at, o.total_paise, o.status, o.payment_status, o.payment_method,
            (SELECT SUM(quantity) FROM order_items WHERE order_id = o.id) AS items
       FROM orders o ORDER BY o.placed_at DESC LIMIT ?`,
    [limit],
  );
}

export async function activityFeed(limit = 30) {
  const rows = await query(
    `SELECT * FROM (
       (SELECT 'order' AS type, o.created_at AS at, o.order_number AS ref, CONCAT('New order ', o.order_number) AS title, o.total_paise AS amount,
               SUBSTRING_INDEX(o.customer_name, ' ', 1) AS who, o.payment_method AS meta
          FROM orders o ORDER BY o.created_at DESC LIMIT 15)
       UNION ALL
       (SELECT 'status', h.created_at, o.order_number, CONCAT(o.order_number, ': ', h.from_value, ' → ', h.to_value), NULL, COALESCE(a.name, 'System'), h.field
          FROM order_status_history h JOIN orders o ON o.id = h.order_id LEFT JOIN admins a ON a.id = h.admin_id
         WHERE h.from_value IS NOT NULL ORDER BY h.created_at DESC LIMIT 15)
       UNION ALL
       (SELECT 'stock', m.created_at, v.sku, CONCAT(p.name, ' · ', v.name, ': ', IF(m.change_qty > 0, '+', ''), m.change_qty, ' (', m.reason, ')'), NULL, COALESCE(a.name, 'System'), m.reason
          FROM inventory_movements m JOIN product_variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN admins a ON a.id = m.admin_id
         WHERE m.reason NOT IN ('order', 'initial') ORDER BY m.created_at DESC LIMIT 15)
       UNION ALL
       (SELECT 'customer', c.created_at, NULL, 'New customer account', NULL, SUBSTRING_INDEX(c.name, ' ', 1), NULL
          FROM customers c WHERE c.is_guest = 0 ORDER BY c.created_at DESC LIMIT 10)
       UNION ALL
       (SELECT 'refund', r.created_at, o.order_number, CONCAT('Refund on ', o.order_number), r.amount_paise, COALESCE(a.name, 'System'), NULL
          FROM refunds r JOIN orders o ON o.id = r.order_id LEFT JOIN admins a ON a.id = r.admin_id ORDER BY r.created_at DESC LIMIT 10)
       UNION ALL
       (SELECT 'admin', l.created_at, l.entity_id, l.summary, NULL, COALESCE(a.name, 'System'), l.action
          FROM audit_logs l LEFT JOIN admins a ON a.id = l.admin_id
         WHERE l.action NOT LIKE 'order.%' AND l.action NOT LIKE 'auth.%' ORDER BY l.created_at DESC LIMIT 15)
     ) feed ORDER BY at DESC LIMIT ?`,
    [limit],
  );
  return rows.map((r) => ({ ...r, amount: r.amount === null ? null : Number(r.amount) }));
}

/* ─────────────── Store traffic (first-party events) ─────────────── */

async function trafficTotals(range) {
  const r = await one(
    `SELECT COUNT(DISTINCT visitor_hash) AS visitors,
            SUM(event = 'product_view') AS views,
            COUNT(DISTINCT CASE WHEN event = 'product_view' THEN visitor_hash END) AS viewers,
            SUM(event = 'add_to_cart') AS carts,
            SUM(event = 'checkout_started') AS checkouts
       FROM analytics_events WHERE created_at >= ? AND created_at < ? AND visitor_hash <> '-'`,
    [range.from, range.to],
  );
  return { visitors: Number(r.visitors), views: Number(r.views || 0), viewers: Number(r.viewers), carts: Number(r.carts || 0), checkouts: Number(r.checkouts || 0) };
}

export async function traffic(params) {
  const ctx = await ctxFrom(params);
  const g = ctx.range.days <= 120 ? 'day' : 'week';
  const keys = bucketKeys(ctx.range, g, ctx.timeZone);
  const [cur, prev, series, top] = await Promise.all([
    trafficTotals(ctx.range),
    ctx.prev ? trafficTotals(ctx.prev) : null,
    query(
      `SELECT ${bucketSql('e.created_at', g)} AS k, COUNT(DISTINCT e.visitor_hash) AS visitors, SUM(e.event = 'product_view') AS views
         FROM analytics_events e WHERE e.created_at >= ? AND e.created_at < ? AND e.visitor_hash <> '-' GROUP BY k`,
      [...Array(bucketSqlParamCount(g)).fill(ctx.offset), ctx.range.from, ctx.range.to],
    ),
    query(
      `SELECT p.id AS product_id, p.name, p.slug,
              COUNT(DISTINCT CASE WHEN e.event = 'product_view' THEN e.visitor_hash END) AS viewers,
              SUM(e.event = 'product_view') AS views,
              COUNT(DISTINCT CASE WHEN e.event = 'add_to_cart' THEN e.visitor_hash END) AS carters
         FROM analytics_events e JOIN products p ON p.id = e.product_id
        WHERE e.created_at >= ? AND e.created_at < ? AND e.visitor_hash <> '-' AND e.event IN ('product_view','add_to_cart')
        GROUP BY p.id, p.name, p.slug ORDER BY viewers DESC, views DESC LIMIT 8`,
      [ctx.range.from, ctx.range.to],
    ),
  ]);
  const byKey = Object.fromEntries(series.map((r) => [r.k, r]));
  const change = (k) => (prev ? pctChange(cur[k], prev[k]) : null);
  return {
    range: publicRange(ctx.range),
    granularity: g,
    totals: cur,
    previous: prev,
    change: { visitors: change('visitors'), views: change('views'), carts: change('carts'), checkouts: change('checkouts') },
    series: keys.map((k) => ({ key: k, visitors: Number(byKey[k]?.visitors || 0), views: Number(byKey[k]?.views || 0) })),
    topViewed: top.map((r) => ({ productId: r.product_id, name: r.name, slug: r.slug, viewers: Number(r.viewers), views: Number(r.views), carters: Number(r.carters), cartRate: Number(r.viewers) ? (Number(r.carters) / Number(r.viewers)) * 100 : 0 })),
    note: 'Visitors are counted from first-party events (a hashed, anonymous visitor id). Admin pages and bots without cookies are not counted.',
  };
}

/* ─────────────── Launch checklist ─────────────── */

export async function readiness() {
  const settings = await getSettings();
  const [incomplete, realOrders, products, admins] = await Promise.all([
    one(`SELECT COUNT(*) AS n FROM products WHERE status = 'active'
          AND (JSON_SEARCH(specifications, 'one', '') IS NOT NULL OR description LIKE '%[TO CONFIRM]%' OR ingredients LIKE '%[TO CONFIRM]%')`),
    one(`SELECT COUNT(*) AS n FROM orders WHERE payment_method <> 'test' AND status IN (${COUNTED_STATUSES.map((s) => `'${s}'`).join(',')})`),
    one("SELECT COUNT(*) AS n FROM products WHERE status = 'active'"),
    one('SELECT COUNT(*) AS n FROM admins WHERE is_active = 1'),
  ]);
  const policiesReviewed = !!settings['content.policies']?.reviewed;
  const steps = [
    { key: 'prices', label: 'Set your real prices', done: !settings.pricing?.placeholder, href: '/admin/pricing', hint: 'Prices are placeholders until you mark them final in Settings → Pricing.' },
    { key: 'tax', label: 'Confirm GST rates', done: !settings.tax?.placeholder, href: '/admin/settings', hint: 'GST is set to a placeholder 18% inclusive rate.' },
    { key: 'details', label: 'Complete product details', done: Number(incomplete.n) === 0, href: '/admin/products', hint: Number(incomplete.n) ? `${incomplete.n} of ${products.n} products have empty fields (net contents, volume or ingredients).` : 'Every active product is complete.' },
    { key: 'policies', label: 'Review your policies', done: policiesReviewed, href: '/admin/content', hint: policiesReviewed ? 'Policies are marked as reviewed.' : 'Privacy, terms, shipping and returns are drafts — edit them and mark them reviewed in Content.' },
    { key: 'payments', label: 'Turn on online payments', done: config.payments.mode === 'razorpay', href: '/admin/settings', hint: 'Checkout runs in test mode until Razorpay keys are added on the server.' },
    { key: 'team', label: 'Invite your team', done: Number(admins.n) > 1, href: '/admin/security', hint: 'Add staff or managers with their own logins and permissions.', optional: true },
    { key: 'first_order', label: 'Receive your first real order', done: Number(realOrders.n) > 0, href: '/admin/orders', hint: 'Test-mode orders do not count.' },
  ];
  const required = steps.filter((s) => !s.optional);
  return { steps, done: required.filter((s) => s.done).length, total: required.length, complete: required.every((s) => s.done) };
}

export async function dashboard(params) {
  const [k, t, pipe, perf, inv, recent, activity, ins, cats, geo, traf, ready] = await Promise.all([
    kpis(params), trend(params), pipeline(params), productPerformance(params, { limit: 60 }), inventoryAnalytics(params),
    recentOrders(8), activityFeed(25), insights(params), categoryPerformance(params), geography(params), traffic(params), readiness(),
  ]);
  const sold = perf.products.filter((p) => p.units_cur > 0);
  return {
    ...k,
    trend: t,
    pipeline: pipe,
    products: {
      topRevenue: [...sold].sort((a, b) => b.revenue_cur - a.revenue_cur).slice(0, 6),
      topUnits: [...sold].sort((a, b) => b.units_cur - a.units_cur).slice(0, 6),
      declining: perf.comparison ? perf.products.filter((p) => p.units_prev > 0 && p.units_cur < p.units_prev).sort((a, b) => a.change - b.change).slice(0, 5) : [],
      noRecentSales: perf.products.filter((p) => p.status === 'active' && p.units_cur === 0).slice(0, 8),
    },
    inventory: { totals: inv.totals, lowStock: inv.lowStock.slice(0, 8), fastMovers: inv.fastMovers.slice(0, 5), slowMovers: inv.slowMovers.slice(0, 5), movements: inv.movements, valueDefinition: inv.valueDefinition },
    categories: cats.categories,
    geography: { states: geo.states.slice(0, 8), cities: geo.cities.slice(0, 8) },
    recentOrders: recent,
    activity,
    insights: ins,
    traffic: traf,
    readiness: ready,
  };
}

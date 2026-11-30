import { Router } from 'express';
import { requireAdmin } from '../../middleware/auth.js';
import { analyticsQuery } from '../../lib/schemas.js';
import { httpError } from '../../middleware/http.js';
import { toCsv, rupees } from '../../lib/csv.js';
import * as A from '../../services/analytics.js';

const r = Router();
const canRead = requireAdmin('analytics:read');
r.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

r.get('/dashboard', canRead, async (req, res) => res.json(await A.dashboard(analyticsQuery.parse(req.query))));
r.get('/analytics/definitions', canRead, (_req, res) => res.json({ definitions: A.METRIC_DEFINITIONS }));

const SECTIONS = {
  kpis: A.kpis,
  trend: A.trend,
  orders: A.orderAnalytics,
  products: (p) => A.productPerformance(p),
  categories: A.categoryPerformance,
  customers: A.customerAnalytics,
  inventory: A.inventoryAnalytics,
  geography: A.geography,
  discounts: A.discounts,
  funnel: A.funnel,
  traffic: A.traffic,
  insights: A.insights,
  pipeline: async (p) => ({ pipeline: await A.pipeline(p) }),
};

r.get('/analytics/:section', canRead, async (req, res) => {
  const fn = SECTIONS[req.params.section];
  if (!fn) throw httpError(404, 'Unknown analytics section.');
  res.json(await fn(analyticsQuery.parse(req.query)));
});

/** CSV exports honour the same filters (date range, comparison, category/product) as the screen. */
const EXPORTS = {
  trend: async (p) => {
    const t = await A.trend(p);
    return {
      rows: t.current.map((b, i) => ({ ...b, prev: t.previous?.[i] })),
      columns: [
        { key: 'key', label: `Period start (${t.granularity})` }, { key: 'orders', label: 'Orders' }, { label: 'Revenue (INR)', value: (x) => rupees(x.revenue) },
        { label: 'Gross revenue (INR)', value: (x) => rupees(x.grossRevenue) }, { key: 'units', label: 'Units' },
        { label: 'Comparison orders', value: (x) => x.prev?.orders ?? '' }, { label: 'Comparison revenue (INR)', value: (x) => (x.prev ? rupees(x.prev.revenue) : '') },
      ],
    };
  },
  products: async (p) => ({
    rows: (await A.productPerformance(p)).products,
    columns: [
      { key: 'name', label: 'Product' }, { key: 'category', label: 'Category' }, { key: 'units_cur', label: 'Units' }, { label: 'Revenue (INR)', value: (x) => rupees(x.revenue_cur) },
      { key: 'orders_cur', label: 'Orders' }, { key: 'units_prev', label: 'Comparison units' }, { label: 'Comparison revenue (INR)', value: (x) => rupees(x.revenue_prev) },
      { label: 'Revenue change %', value: (x) => (x.change === null ? '' : x.change.toFixed(1)) }, { key: 'stock', label: 'Stock' }, { key: 'viewers', label: 'Viewers' },
    ],
  }),
  categories: async (p) => ({
    rows: (await A.categoryPerformance(p)).categories,
    columns: [
      { key: 'name', label: 'Category' }, { label: 'Revenue (INR)', value: (x) => rupees(x.revenue_cur) }, { key: 'units', label: 'Units' }, { key: 'orders', label: 'Orders' },
      { label: 'Revenue share %', value: (x) => x.share.toFixed(1) }, { label: 'Comparison revenue (INR)', value: (x) => rupees(x.revenue_prev) },
    ],
  }),
  geography: async (p) => ({
    rows: (await A.geography(p)).states,
    columns: [{ key: 'state', label: 'State' }, { key: 'orders', label: 'Orders' }, { key: 'customers', label: 'Customers' }, { label: 'Revenue (INR)', value: (x) => rupees(x.revenue) }],
  }),
  discounts: async (p) => ({
    rows: (await A.discounts(p)).coupons,
    columns: [{ key: 'code', label: 'Coupon' }, { key: 'orders', label: 'Orders' }, { label: 'Discount (INR)', value: (x) => rupees(x.discount) }, { label: 'Order value (INR)', value: (x) => rupees(x.revenue) }],
  }),
  inventory: async (p) => ({
    rows: (await A.inventoryAnalytics(p)).variants,
    columns: [
      { key: 'product_name', label: 'Product' }, { key: 'variant_name', label: 'Variant' }, { key: 'sku', label: 'SKU' }, { key: 'stock', label: 'Stock' },
      { key: 'sold_30d', label: 'Sold (30 days)' }, { key: 'daysOfCover', label: 'Days of cover' }, { label: 'Retail value (INR)', value: (x) => rupees(x.value) },
    ],
  }),
  customers: async (p) => ({
    rows: (await A.customerAnalytics(p)).topCustomers,
    columns: [{ key: 'name', label: 'Customer' }, { key: 'email', label: 'Email (masked)' }, { key: 'orders', label: 'Orders' }, { label: 'Value (INR)', value: (x) => rupees(x.value) }],
  }),
};

r.get('/analytics/export/:file', requireAdmin('export'), async (req, res) => {
  const section = String(req.params.file).replace(/\.csv$/, '');
  const fn = EXPORTS[section];
  if (!fn) throw httpError(404, 'Nothing to export for this section.');
  const q = analyticsQuery.parse(req.query);
  const { rows, columns } = await fn(q);
  res.type('text/csv').attachment(`natureblends-${section}-${q.preset}.csv`).send(toCsv(rows, columns));
});

export default r;

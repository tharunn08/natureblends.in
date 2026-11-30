#!/usr/bin/env node
/**
 * UI FIXTURE SERVER — for interface review and browser smoke tests WITHOUT a database.
 *
 * It serves the built frontend (web/dist) and answers the API with:
 *   - the real seed catalogue (server/db/seed-data/catalog.js) and the real pricing engine (server/src/lib/pricing.js)
 *   - a clearly-labelled, randomly GENERATED demo order history for the admin analytics screens
 *     (every analytics response carries `demo: true`, which the admin UI shows as a "DEMO DATA" banner)
 *
 * It is NOT the production server, stores nothing, and must never be deployed.
 *
 *   node tests/ui-fixture/server.mjs --port 4321 --uploads /path/to/uploads
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { categories as seedCats, products as seedProducts, shippingMethods } from '../../server/db/seed-data/catalog.js';
import { computeQuote } from '../../server/src/lib/pricing.js';
import { DEFAULTS, publicSettings } from '../../server/src/services/settings.js';
import { resolveRange, comparisonRange, autoGranularity, bucketKeys, bucketKey, localYmd, pctChange } from '../../server/src/lib/periods.js';
import { buildInsights } from '../../server/src/lib/insights.js';
import { METRIC_DEFINITIONS } from '../../server/src/services/analytics.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 4321));
const UPLOADS = arg('uploads', path.join(root, 'storage/uploads'));
const DIST = path.join(root, 'web/dist');
const TZ = 'Asia/Kolkata';

/* ── Catalogue from seed ── */
const categories = seedCats.map((c, i) => ({ id: i + 1, ...c }));
let vid = 0;
const products = seedProducts.map((p, i) => {
  const cat = categories.find((c) => c.slug === p.category);
  const variants = p.variants.map((v, j) => ({ id: ++vid, sku: v.sku, name: v.name, attributes: v.attributes, price_paise: v.price, sale_price_paise: null, compare_at_paise: null, stock: v.stock, low_stock_threshold: 10, is_active: v.is_active !== false, is_default: !!v.is_default, sort_order: j, images: v.images || [] }));
  return { id: i + 1, ...p, category_id: cat.id, cat, variants, status: 'active', is_visible: true, created_at: new Date(Date.now() - (seedProducts.length - i) * 1000).toISOString() };
});
products.find((p) => p.slug === 'nandini-sacred-dhoop').variants[0].stock = 6; // show a low-stock state in the UI
products.find((p) => p.slug === 'shuddhi-neem-dhoop-cups').variants[0].stock = 0;
let imgId = 0;
for (const p of products) {
  p.images = [
    ...(p.images || []).map((im, k) => ({ id: ++imgId, variant_id: null, storage_key: im.key, alt_text: im.alt, is_primary: !!im.primary, sort_order: k, original_filename: im.file })),
    ...p.variants.flatMap((v) => v.images.map((im, k) => ({ id: ++imgId, variant_id: v.id, storage_key: im.key, alt_text: im.alt, is_primary: !!im.primary, sort_order: 10 + k, original_filename: im.file }))),
  ];
}
const effective = (v) => (v.sale_price_paise !== null && v.sale_price_paise < v.price_paise ? v.sale_price_paise : v.price_paise);
const cardImage = (p) => {
  const def = p.variants.find((v) => v.is_default) || p.variants[0];
  return p.images.find((i) => i.variant_id === null && i.is_primary) || p.images.find((i) => i.variant_id === def.id && i.is_primary) || p.images[0];
};
function card(p) {
  const act = p.variants.filter((v) => v.is_active);
  const prices = act.map(effective);
  const img = cardImage(p);
  return {
    id: p.id, slug: p.slug, name: p.name, badge: p.badge, shortDescription: p.short_description, category: { slug: p.cat.slug, name: p.cat.name },
    image: img ? { key: img.storage_key, alt: img.alt_text } : null,
    hoverImage: (() => { const def = p.variants.find((v) => v.is_default) || p.variants[0]; const h = p.images.find((i) => i.storage_key !== img?.storage_key && (i.variant_id === null || i.variant_id === def.id)); return h ? { key: h.storage_key } : null; })(),
    priceFrom: Math.min(...prices), regularFrom: Math.min(...act.map((v) => v.price_paise)),
    priceVaries: Math.min(...prices) !== Math.max(...prices), onSale: false, inStock: act.some((v) => v.stock > 0), variantCount: act.length,
    defaultVariantId: (act.find((v) => v.is_default) || act[0]).id, isFeatured: !!p.is_featured, createdAt: p.created_at,
  };
}
function detail(p) {
  const act = p.variants.filter((v) => v.is_active);
  const ids = new Set(act.map((v) => v.id));
  const images = p.images.filter((i) => i.variant_id === null || ids.has(i.variant_id));
  return {
    id: p.id, slug: p.slug, name: p.name, badge: p.badge, category: { slug: p.cat.slug, name: p.cat.name }, shortDescription: p.short_description, description: p.description,
    benefits: p.benefits, ingredients: p.ingredients, usageInstructions: p.usage_instructions, specifications: p.specifications.filter((s) => s.value), seo: { title: `${p.name} | Nature Blends`, description: p.short_description },
    images: images.map((i) => ({ id: i.id, key: i.storage_key, alt: i.alt_text, variantId: i.variant_id, isPrimary: i.is_primary })),
    variants: act.map((v) => ({ id: v.id, sku: v.sku, name: v.name, attributes: v.attributes, price: effective(v), regularPrice: v.price_paise, compareAt: null, stock: v.stock, inStock: v.stock > 0, lowStock: v.stock > 0 && v.stock <= 10, isDefault: v.is_default, imageIds: images.filter((i) => i.variant_id === v.id).map((i) => i.id) })),
    rating: null, reviews: [], status: 'active',
  };
}

/* ── Generated DEMO order history (deterministic RNG) ── */
let seed = 20261130;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const STATES = [['Karnataka', ['Bengaluru', 'Mysuru', 'Mangaluru']], ['Maharashtra', ['Mumbai', 'Pune', 'Nagpur']], ['Tamil Nadu', ['Chennai', 'Coimbatore']], ['Telangana', ['Hyderabad']], ['Delhi', ['New Delhi']], ['Andhra Pradesh', ['Guntur', 'Vijayawada']], ['Gujarat', ['Ahmedabad', 'Surat']], ['Kerala', ['Kochi']]];
const NAMES = ['Asha Rao', 'Vikram Iyer', 'Meera Nair', 'Rahul Shetty', 'Priya Menon', 'Arjun Reddy', 'Kavya Joshi', 'Sanjay Kulkarni', 'Divya Pillai', 'Rohan Mehta', 'Ananya Das', 'Karthik Raman', 'Neha Patil', 'Suresh Babu', 'Lakshmi Krishnan', 'Aditya Rao', 'Pooja Hegde', 'Nikhil Jain', 'Sneha Gowda', 'Varun Bhat'];
const customers = NAMES.map((n, i) => ({ id: i + 1, name: n, email: `${n.split(' ')[0].toLowerCase()}@example.com`, created_at: null }));
const sellable = products.flatMap((p) => p.variants.filter((v) => v.is_active).map((v) => ({ p, v })));
const weights = sellable.map(({ p }) => (p.cat.slug === 'sacred-dhoop' ? 3 : p.cat.slug === 'hanging-car-diffusers' ? 2.4 : p.cat.slug === 'dhoop-cups' ? 1.8 : 1));
const pickVariant = () => { let r = rnd() * weights.reduce((a, b) => a + b, 0); for (let i = 0; i < sellable.length; i++) { r -= weights[i]; if (r <= 0) return sellable[i]; } return sellable[0]; };
const orders = [];
const now = Date.now();
for (let d = 150; d >= 0; d--) {
  const n = Math.floor(rnd() * (1.2 + (150 - d) / 45)) + (rnd() < 0.3 ? 1 : 0);
  for (let k = 0; k < n; k++) {
    const c = customers[Math.floor(rnd() ** 1.6 * customers.length)];
    const [state, cities] = pick(STATES);
    const items = Array.from({ length: 1 + Math.floor(rnd() * 2.2) }, () => { const { p, v } = pickVariant(); return { product_id: p.id, product_name: p.name, category_id: p.category_id, category_name: p.cat.name, variant_id: v.id, variant_name: v.name, sku: v.sku, unit: v.price_paise, qty: 1 + Math.floor(rnd() * 2) }; });
    const subtotal = items.reduce((s, i) => s + i.unit * i.qty, 0);
    const coupon = rnd() < 0.18 ? pick(['WELCOME10', 'DIWALI15']) : null;
    const discount = coupon ? Math.floor(subtotal * (coupon === 'WELCOME10' ? 0.1 : 0.15)) : 0;
    const shipping = subtotal - discount >= 99900 ? 0 : 6000;
    const placed = new Date(now - d * 86400000 - Math.floor(rnd() * 14 + 7) * 3600000);
    const age = d;
    const status = age < 1 ? pick(['pending', 'confirmed']) : age < 3 ? pick(['confirmed', 'processing', 'packed']) : age < 6 ? pick(['shipped', 'packed', 'delivered']) : rnd() < 0.05 ? 'cancelled' : rnd() < 0.03 ? 'returned' : 'delivered';
    orders.push({
      id: orders.length + 1, order_number: `NB-DEMO-${String(orders.length + 1).padStart(4, '0')}`, customer_id: c.id, customer_name: c.name, email: c.email, phone: '98450 00000',
      status, payment_status: status === 'pending' ? 'pending' : 'paid', payment_method: rnd() < 0.85 ? 'razorpay' : 'cod', subtotal, discount, shipping, total: subtotal - discount + shipping,
      tax: Math.round(((subtotal - discount) * 1800) / 11800), coupon, ship_state: state, ship_city: pick(cities), placed_at: placed.toISOString(), items,
    });
  }
}
const refunds = orders.filter((o) => o.status === 'returned').map((o) => ({ order_id: o.id, amount: o.total, created_at: new Date(new Date(o.placed_at).getTime() + 8 * 86400000).toISOString() }));
const COUNTED = new Set(['confirmed', 'processing', 'packed', 'shipped', 'delivered', 'returned']);
const counted = orders.filter((o) => COUNTED.has(o.status));
const firstOrder = new Map();
for (const o of counted) if (!firstOrder.has(o.customer_id) || firstOrder.get(o.customer_id) > o.placed_at) firstOrder.set(o.customer_id, o.placed_at);

/* ── Demo analytics (same response shapes as server/src/services/analytics.js) ── */
const inRange = (iso, r) => { const t = new Date(iso); return t >= r.from && t < r.to; };
function ctxOf(q) {
  const range = resolveRange({ preset: q.preset || 'last_30_days', from: q.from, to: q.to, timeZone: TZ });
  const prev = comparisonRange(range, q.compare || 'previous_period');
  const g = !q.granularity || q.granularity === 'auto' ? autoGranularity(range.days) : q.granularity;
  return { range, prev, g, cat: q.categoryId ? Number(q.categoryId) : null };
}
const pub = (r) => ({ from: r.fromDate, to: r.toDate, days: r.days, preset: r.preset, mode: r.mode });
function summary(r, cat) {
  const os = counted.filter((o) => inRange(o.placed_at, r) && (!cat || o.items.some((i) => i.category_id === cat)));
  const items = os.flatMap((o) => o.items.filter((i) => !cat || i.category_id === cat).map((i) => ({ ...i, o })));
  const gross = items.reduce((s, i) => s + i.unit * i.qty, 0);
  const discounts = cat ? 0 : os.reduce((s, o) => s + o.discount, 0);
  const ref = cat ? 0 : refunds.filter((x) => inRange(x.created_at, r)).reduce((s, x) => s + x.amount, 0);
  const custs = [...new Set(os.map((o) => o.customer_id))];
  const newC = custs.filter((c) => inRange(firstOrder.get(c), r)).length;
  const repeaters = custs.filter((c) => counted.filter((o) => o.customer_id === c && new Date(o.placed_at) < r.to).length >= 2).length;
  const orderValue = os.reduce((s, o) => s + o.total, 0);
  return {
    orders: os.length, grossRevenue: gross, discounts, refunds: ref, refundCount: refunds.filter((x) => inRange(x.created_at, r)).length, netRevenue: gross - discounts - ref, netSales: gross - discounts - ref,
    orderValue, shipping: os.reduce((s, o) => s + o.shipping, 0), tax: os.reduce((s, o) => s + o.tax, 0), units: items.reduce((s, i) => s + i.qty, 0), aov: os.length ? Math.round(orderValue / os.length) : 0,
    customers: custs.length, newCustomers: newC, returningCustomers: custs.length - newC, repeatRate: custs.length ? (repeaters / custs.length) * 100 : 0,
  };
}
function series(r, g, cat) {
  const keys = bucketKeys(r, g);
  const m = new Map(keys.map((k) => [k, { key: k, orders: 0, revenue: 0, grossRevenue: 0, units: 0 }]));
  for (const o of counted) {
    if (!inRange(o.placed_at, r)) continue;
    const its = o.items.filter((i) => !cat || i.category_id === cat);
    if (!its.length) continue;
    const b = m.get(bucketKey(localYmd(new Date(o.placed_at), TZ), g));
    if (!b) continue;
    b.orders++;
    const g2 = its.reduce((s, i) => s + i.unit * i.qty, 0);
    b.grossRevenue += g2; b.revenue += Math.round(g2 * (1 - o.discount / o.subtotal)); b.units += its.reduce((s, i) => s + i.qty, 0);
  }
  return [...m.values()];
}
function trend(q) { const c = ctxOf(q); return { demo: true, range: pub(c.range), comparison: c.prev ? pub(c.prev) : null, granularity: c.g, current: series(c.range, c.g, c.cat), previous: c.prev ? series(c.prev, c.g, c.cat) : null, definition: METRIC_DEFINITIONS.revenue_trend }; }
function kpis(q) {
  const c = ctxOf(q);
  const cur = summary(c.range, c.cat);
  const prev = c.prev ? summary(c.prev, c.cat) : null;
  const sp = series(c.range, c.range.days <= 120 ? 'day' : 'week', c.cat);
  const m = (key, value, pv, o = {}) => ({ key, value, previous: pv ?? null, change: pv === undefined || pv === null ? null : pctChange(value, pv), definition: METRIC_DEFINITIONS[key], ...o });
  return {
    demo: true, range: pub(c.range), comparison: c.prev ? pub(c.prev) : null, includesTestOrders: false, summary: cur,
    metrics: [
      m('gross_revenue', cur.grossRevenue, prev?.grossRevenue, { format: 'money', spark: sp.map((b) => b.grossRevenue) }),
      m('net_revenue', cur.netRevenue, prev?.netRevenue, { format: 'money', spark: sp.map((b) => b.revenue) }),
      m('orders', cur.orders, prev?.orders, { format: 'count', spark: sp.map((b) => b.orders) }),
      m('aov', cur.aov, prev?.aov, { format: 'money', spark: sp.map((b) => (b.orders ? Math.round(b.revenue / b.orders) : 0)) }),
      m('units', cur.units, prev?.units, { format: 'count', spark: sp.map((b) => b.units) }),
      m('new_customers', cur.newCustomers, prev?.newCustomers, { format: 'count' }),
      m('returning_customers', cur.returningCustomers, prev?.returningCustomers, { format: 'count' }),
      m('pending_orders', orders.filter((o) => o.status === 'pending').length, null, { format: 'count', snapshot: true, extra: { toFulfil: orders.filter((o) => ['confirmed', 'processing', 'packed'].includes(o.status)).length } }),
      m('refunds', cur.refunds, prev?.refunds, { format: 'money', invert: true }),
      { key: 'conversion', value: null, unavailable: 'No tracked product views in this demo.', definition: METRIC_DEFINITIONS.conversion, format: 'percent' },
    ],
  };
}
function productPerf(q) {
  const c = ctxOf(q);
  const agg = (r) => { const m = new Map(); for (const o of counted) if (inRange(o.placed_at, r)) for (const i of o.items) { const x = m.get(i.product_id) || { u: 0, r: 0, o: new Set() }; x.u += i.qty; x.r += i.unit * i.qty; x.o.add(o.id); m.set(i.product_id, x); } return m; };
  const cur = agg(c.range); const prv = c.prev ? agg(c.prev) : new Map();
  return {
    demo: true, range: pub(c.range), comparison: c.prev ? pub(c.prev) : null,
    products: products.filter((p) => !c.cat || p.category_id === c.cat).map((p) => {
      const a = cur.get(p.id) || { u: 0, r: 0, o: new Set() }; const b = prv.get(p.id) || { u: 0, r: 0 };
      return { product_id: p.id, name: p.name, slug: p.slug, status: 'active', category_id: p.category_id, category: p.cat.name, units_cur: a.u, revenue_cur: a.r, orders_cur: a.o.size, units_prev: c.prev ? b.u : null, revenue_prev: c.prev ? b.r : null, change: c.prev ? pctChange(a.r, b.r) : null, stock: p.variants.filter((v) => v.is_active).reduce((s, v) => s + v.stock, 0), viewers: 0, carted: 0, conversion: null, last_sold_at: counted.filter((o) => o.items.some((i) => i.product_id === p.id)).map((o) => o.placed_at).sort().pop() || null };
    }).sort((x, y) => y.revenue_cur - x.revenue_cur),
  };
}
function catPerf(q) {
  const c = ctxOf(q);
  const keys = bucketKeys(c.range, c.g);
  const agg = (r) => { const m = new Map(); for (const o of counted) if (inRange(o.placed_at, r)) for (const i of o.items) { const x = m.get(i.category_id) || { r: 0, u: 0, o: new Set(), p: new Set() }; x.r += i.unit * i.qty; x.u += i.qty; x.o.add(o.id); x.p.add(i.product_id); m.set(i.category_id, x); } return m; };
  const cur = agg(c.range); const prv = c.prev ? agg(c.prev) : new Map();
  const total = [...cur.values()].reduce((s, x) => s + x.r, 0);
  const totalOrders = counted.filter((o) => inRange(o.placed_at, c.range)).length;
  const rows = keys.map((k) => ({ key: k }));
  for (const o of counted) if (inRange(o.placed_at, c.range)) { const row = rows[keys.indexOf(bucketKey(localYmd(new Date(o.placed_at), TZ), c.g))]; if (row) for (const i of o.items) row[i.category_id] = (row[i.category_id] || 0) + i.unit * i.qty; }
  return { demo: true, range: pub(c.range), granularity: c.g, series: rows, categories: categories.map((cat) => { const a = cur.get(cat.id) || { r: 0, u: 0, o: new Set(), p: new Set() }; const b = prv.get(cat.id) || { r: 0 }; return { category_id: cat.id, name: cat.name, revenue_cur: a.r, units: a.u, orders: a.o.size, products: a.p.size, revenue_prev: c.prev ? b.r : null, change: c.prev ? pctChange(a.r, b.r) : null, share: total ? (a.r / total) * 100 : 0, orderShare: totalOrders ? (a.o.size / totalOrders) * 100 : 0 }; }) };
}
function inventory(q) {
  const c = ctxOf(q);
  const cutoff = new Date(now - 30 * 86400000);
  const rows = products.flatMap((p) => p.variants.filter((v) => v.is_active).map((v) => {
    const sold30 = counted.filter((o) => new Date(o.placed_at) >= cutoff).flatMap((o) => o.items).filter((i) => i.variant_id === v.id).reduce((s, i) => s + i.qty, 0);
    const soldR = counted.filter((o) => inRange(o.placed_at, c.range)).flatMap((o) => o.items).filter((i) => i.variant_id === v.id).reduce((s, i) => s + i.qty, 0);
    return { variant_id: v.id, sku: v.sku, variant_name: v.name, stock: v.stock, low_stock_threshold: 10, price: effective(v), product_id: p.id, product_name: p.name, category: p.cat.name, sold_30d: sold30, sold_range: soldR, value: v.stock * effective(v), daysOfCover: sold30 ? Math.floor(v.stock / (sold30 / 30)) : null, state: v.stock <= 0 ? 'out' : v.stock <= 10 ? 'low' : 'ok' };
  }));
  return { demo: true, range: pub(c.range), totals: { variants: rows.length, units: rows.reduce((s, r) => s + r.stock, 0), value: rows.reduce((s, r) => s + r.value, 0), low: rows.filter((r) => r.state === 'low').length, out: rows.filter((r) => r.state === 'out').length }, valueDefinition: METRIC_DEFINITIONS.inventory_value, variants: rows, lowStock: rows.filter((r) => r.state !== 'ok'), fastMovers: [...rows].sort((a, b) => b.sold_30d - a.sold_30d).slice(0, 8), slowMovers: rows.filter((r) => r.stock > 0).sort((a, b) => a.sold_30d - b.sold_30d).slice(0, 8), movements: [{ reason: 'order', qty: -rows.reduce((s, r) => s + r.sold_range, 0), entries: 40 }, { reason: 'restock', qty: 120, entries: 4 }] };
}
function geography(q) {
  const c = ctxOf(q); const st = new Map(); const ct = new Map();
  for (const o of counted) if (inRange(o.placed_at, c.range)) { const s = st.get(o.ship_state) || { state: o.ship_state, orders: 0, revenue: 0, cs: new Set() }; s.orders++; s.revenue += o.total; s.cs.add(o.customer_id); st.set(o.ship_state, s); const k = `${o.ship_city}|${o.ship_state}`; const x = ct.get(k) || { city: o.ship_city, state: o.ship_state, orders: 0, revenue: 0 }; x.orders++; x.revenue += o.total; ct.set(k, x); }
  return { demo: true, range: pub(c.range), states: [...st.values()].map(({ cs, ...s }) => ({ ...s, customers: cs.size })).sort((a, b) => b.revenue - a.revenue), cities: [...ct.values()].sort((a, b) => b.revenue - a.revenue) };
}
function discounts(q) {
  const c = ctxOf(q); const os = counted.filter((o) => inRange(o.placed_at, c.range)); const m = new Map();
  for (const o of os) if (o.coupon) { const x = m.get(o.coupon) || { code: o.coupon, orders: 0, discount: 0, revenue: 0, cs: new Set() }; x.orders++; x.discount += o.discount; x.revenue += o.total; x.cs.add(o.customer_id); m.set(o.coupon, x); }
  const gross = os.reduce((s, o) => s + o.subtotal, 0); const disc = os.reduce((s, o) => s + o.discount, 0);
  return { demo: true, range: pub(c.range), overall: { orders: os.length, discountedOrders: os.filter((o) => o.discount).length, discount: disc, discountRate: gross ? (disc / gross) * 100 : 0 }, coupons: [...m.values()].map(({ cs, ...x }) => ({ ...x, customers: cs.size, avgDiscount: Math.round(x.discount / x.orders) })), note: 'Coupon revenue is the value of orders that used the coupon; it does not mean the coupon caused the sale.' };
}
function ordersA(q) {
  const c = ctxOf(q); const os = orders.filter((o) => inRange(o.placed_at, c.range)); const keys = bucketKeys(c.range, c.g); const rows = keys.map((k) => ({ key: k })); const by = new Map(); const heat = new Map();
  for (const o of os) { const r = rows[keys.indexOf(bucketKey(localYmd(new Date(o.placed_at), TZ), c.g))]; if (r) r[o.status] = (r[o.status] || 0) + 1; const b = by.get(o.status) || { status: o.status, orders: 0, value: 0 }; b.orders++; b.value += o.total; by.set(o.status, b); if (COUNTED.has(o.status)) { const t = new Date(new Date(o.placed_at).getTime() + 330 * 60000); const k = `${t.getUTCDay() + 1}|${t.getUTCHours()}`; heat.set(k, (heat.get(k) || 0) + 1); } }
  return { demo: true, range: pub(c.range), granularity: c.g, byStatus: [...by.values()], statusSeries: rows, heatmap: [...heat].map(([k, n]) => ({ dow: Number(k.split('|')[0]), hour: Number(k.split('|')[1]), orders: n })), payments: [{ method: 'razorpay', status: 'paid', orders: os.filter((o) => o.payment_method === 'razorpay').length, value: 0 }, { method: 'cod', status: 'paid', orders: os.filter((o) => o.payment_method === 'cod').length, value: 0 }] };
}
function customersA(q) {
  const c = ctxOf(q); const os = counted.filter((o) => inRange(o.placed_at, c.range)); const cs = [...new Set(os.map((o) => o.customer_id))];
  const life = (id) => counted.filter((o) => o.customer_id === id && new Date(o.placed_at) < c.range.to);
  const segs = { new: { orders: 0, value: 0, customers: new Set() }, returning: { orders: 0, value: 0, customers: new Set() } };
  for (const o of os) { const s = inRange(firstOrder.get(o.customer_id), c.range) ? segs.new : segs.returning; s.orders++; s.value += o.total; s.customers.add(o.customer_id); }
  const freq = [1, 2, 3, 4].map((b) => ({ label: b === 4 ? '4+ orders' : `${b} order${b > 1 ? 's' : ''}`, customers: cs.filter((id) => Math.min(4, life(id).length) === b).length }));
  const bands = [50000, 100000, 250000, 500000, Infinity];
  const spend = ['< ₹500', '₹500–1,000', '₹1,000–2,500', '₹2,500–5,000', '₹5,000+'].map((label, i) => ({ label, customers: cs.filter((id) => { const v = life(id).reduce((s, o) => s + o.total, 0); return v < bands[i] && v >= (bands[i - 1] || 0); }).length }));
  const top = cs.map((id) => { const mine = os.filter((o) => o.customer_id === id); const cu = customers[id - 1]; return { id, name: cu.name, email: cu.email.replace(/^(.)(.*)(@.*)$/, (_, a, b, d) => a + '•'.repeat(Math.min(6, b.length)) + d), orders: mine.length, value: mine.reduce((s, o) => s + o.total, 0) }; }).sort((a, b) => b.value - a.value).slice(0, 10);
  const cohorts = {};
  for (const o of counted) { const f = firstOrder.get(o.customer_id); const fy = localYmd(new Date(f), TZ); const oy = localYmd(new Date(o.placed_at), TZ); const key = `${fy.y}-${String(fy.m).padStart(2, '0')}`; const mo = (oy.y - fy.y) * 12 + (oy.m - fy.m); if (now - new Date(f).getTime() > 200 * 86400000 || mo > 5) continue; cohorts[key] ||= { cohort: key, sets: Array.from({ length: 6 }, () => new Set()) }; cohorts[key].sets[mo].add(o.customer_id); }
  return { demo: true, range: pub(c.range), segments: ['new', 'returning'].map((k) => ({ segment: k, orders: segs[k].orders, value: segs[k].value, customers: segs[k].customers.size, aov: segs[k].orders ? Math.round(segs[k].value / segs[k].orders) : 0 })), frequency: freq, spending: spend, topCustomers: top, cohorts: Object.values(cohorts).sort((a, b) => (a.cohort < b.cohort ? -1 : 1)).map((x) => ({ cohort: x.cohort, size: x.sets[0].size, months: x.sets.map((s) => s.size) })), registrations: 4 };
}
function insightsA(q) {
  const c = ctxOf(q); const perf = productPerf(q); const inv = inventory(q);
  return { demo: true, range: pub(c.range), items: buildInsights({ range: c.range, current: summary(c.range), previous: c.prev ? summary(c.prev) : null, products: perf.products.map((p) => ({ ...p, units_prev: p.units_prev ?? 0 })), categories: catPerf(q).categories, lowStock: inv.lowStock, idleProducts: perf.products.filter((p) => p.units_cur === 0 && p.stock > 0), coupons: discounts(q).coupons }), emptyReason: null };
}
const pipeline = (q) => { const c = ctxOf(q); return ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'].map((s) => { const os = orders.filter((o) => o.status === s && inRange(o.placed_at, c.range)); return { status: s, orders: os.length, value: os.reduce((a, o) => a + o.total, 0) }; }); };
const recent = () => [...orders].reverse().slice(0, 8).map((o) => ({ id: o.id, order_number: o.order_number, customer_name: o.customer_name, placed_at: o.placed_at, total_paise: o.total, status: o.status, payment_status: o.payment_status, payment_method: o.payment_method, items: o.items.reduce((s, i) => s + i.qty, 0) }));
const activity = () => [...orders].reverse().slice(0, 12).map((o, i) => ({ type: i % 4 === 1 ? 'status' : 'order', at: o.placed_at, ref: o.order_number, title: i % 4 === 1 ? `${o.order_number}: packed → shipped` : `New order ${o.order_number}`, amount: i % 4 === 1 ? null : o.total, who: i % 4 === 1 ? 'Demo Admin' : o.customer_name.split(' ')[0], meta: o.payment_method }));
function trafficA(q) {
  const t = trend(q);
  const ser = t.current.map((b, i) => ({ key: b.key, visitors: 38 + ((i * 37) % 55) + b.orders * 6, views: 85 + ((i * 53) % 80) + b.orders * 11 }));
  const sum = (k) => ser.reduce((s, b) => s + b[k], 0);
  const totals = { visitors: sum('visitors'), views: sum('views'), viewers: Math.round(sum('visitors') * 0.82), carts: Math.round(sum('visitors') * 0.11), checkouts: Math.round(sum('visitors') * 0.05) };
  const previous = { visitors: Math.round(totals.visitors * 0.92), views: Math.round(totals.views * 0.89), viewers: 0, carts: Math.round(totals.carts * 1.03), checkouts: Math.round(totals.checkouts * 0.95) };
  return {
    demo: true, range: t.range, granularity: t.granularity, totals, previous,
    change: { visitors: pctChange(totals.visitors, previous.visitors), views: pctChange(totals.views, previous.views), carts: pctChange(totals.carts, previous.carts), checkouts: pctChange(totals.checkouts, previous.checkouts) },
    series: ser,
    topViewed: products.slice(0, 8).map((p, i) => ({ productId: p.id, name: p.name, slug: p.slug, viewers: 320 - i * 31, views: 410 - i * 37, carters: 40 - i * 4, cartRate: ((40 - i * 4) / (320 - i * 31)) * 100 })),
    note: 'Demo traffic for interface review.',
  };
}
const readinessA = () => ({ done: 2, total: 6, complete: false, steps: [
  { key: 'prices', label: 'Set your real prices', done: false, href: '/admin/pricing', hint: 'Prices are placeholders until you mark them final in Settings → Pricing.' },
  { key: 'tax', label: 'Confirm GST rates', done: true, href: '/admin/settings', hint: 'GST rates confirmed.' },
  { key: 'details', label: 'Complete product details', done: false, href: '/admin/products', hint: '9 of 15 products have empty fields (net contents, volume or ingredients).' },
  { key: 'policies', label: 'Review your policies', done: true, href: '/admin/content', hint: 'Policies are marked as reviewed.' },
  { key: 'payments', label: 'Turn on online payments', done: false, href: '/admin/settings', hint: 'Checkout runs in test mode until Razorpay keys are added on the server.' },
  { key: 'team', label: 'Invite your team', done: false, href: '/admin/security', hint: 'Add staff or managers with their own logins and permissions.', optional: true },
  { key: 'first_order', label: 'Receive your first real order', done: false, href: '/admin/orders', hint: 'Test-mode orders do not count.' },
] });
function dashboard(q) {
  const perf = productPerf(q); const sold = perf.products.filter((p) => p.units_cur > 0); const inv = inventory(q); const geo = geography(q);
  return { ...kpis(q), trend: trend(q), pipeline: pipeline(q), products: { topRevenue: sold.slice(0, 6), topUnits: [...sold].sort((a, b) => b.units_cur - a.units_cur).slice(0, 6), declining: perf.products.filter((p) => p.units_prev > p.units_cur).slice(0, 5), noRecentSales: perf.products.filter((p) => p.units_cur === 0).slice(0, 8) }, inventory: { totals: inv.totals, lowStock: inv.lowStock, fastMovers: inv.fastMovers, slowMovers: inv.slowMovers, movements: inv.movements, valueDefinition: inv.valueDefinition }, categories: catPerf(q).categories, geography: { states: geo.states.slice(0, 8), cities: geo.cities.slice(0, 8) }, recentOrders: recent(), activity: activity(), insights: insightsA(q), traffic: trafficA(q), readiness: readinessA(), testOrdersInRange: 3 };
}

/* ── Storefront cart (in-memory, single shopper) ── */
const cart = new Map();
const fixtureOrders = [];
function quote(shippingCode) {
  const items = [...cart].map(([variantId, quantity]) => { const p = products.find((x) => x.variants.some((v) => v.id === variantId)); const v = p.variants.find((x) => x.id === variantId); const img = p.images.find((i) => i.variant_id === v.id) || cardImage(p); return { quantity, variant: { ...v, image_key: img?.storage_key }, product: { id: p.id, name: p.name, slug: p.slug, category_id: p.category_id, status: 'active', is_visible: true, tax_rate_bps: null, image_key: img?.storage_key } }; });
  const methods = shippingMethods.map((m) => ({ ...m, rate_paise: m.rate, free_above_paise: m.free_above }));
  const method = methods.find((m) => m.code === shippingCode) || methods[0];
  const q = computeQuote({ items, shippingMethod: method, defaultTaxRateBps: 1800 });
  return { items: q.lines.map((l) => ({ variantId: l.variantId, productId: l.productId, slug: l.productSlug, name: l.productName, variantName: l.variantName, sku: l.sku, image: l.imageKey, quantity: l.quantity, unitPrice: l.unitPrice, compareAt: null, lineSubtotal: l.lineSubtotal, discount: l.discount, lineTotal: l.lineTotal, stock: l.stock, available: l.available })), itemCount: q.itemCount, subtotal: q.subtotal, discount: q.discount, shipping: q.shipping, tax: q.tax, total: q.total, coupon: null, shippingMethod: q.shippingMethod, shippingMethods: methods.map((m) => ({ code: m.code, name: m.name, description: m.description, rate: m.rate_paise, freeAbove: m.free_above_paise, eta: m.eta_text })), issues: q.issues, canCheckout: q.canCheckout };
}

/* ── HTTP ── */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const send = (res, status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type, 'set-cookie': 'nb_csrf=fixture-csrf-token-xxxxxxxx; Path=/' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
const adminProduct = (p) => ({ ...p, category_name: p.cat.name, variants: p.variants.map((v) => ({ ...v, is_active: v.is_active ? 1 : 0, is_default: v.is_default ? 1 : 0 })), images: p.images, seo_title: `${p.name} | Nature Blends`, seo_description: p.short_description, tax_rate_bps: null });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const q = Object.fromEntries(url.searchParams);
  try {
    if (p.startsWith('/uploads/')) { const f = path.join(UPLOADS, p.slice(9)); return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f), 'image/webp') : send(res, 404, {}); }
    if (!p.startsWith('/api/')) {
      const f = path.join(DIST, p);
      if (p !== '/' && fs.existsSync(f) && fs.statSync(f).isFile()) return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
      return send(res, 200, fs.readFileSync(path.join(DIST, 'index.html'), 'utf8').replace('<!--app-head-->', '<meta name="robots" content="noindex">'), 'text/html');
    }
    // storefront
    if (p === '/api/settings/public') return send(res, 200, publicSettings(DEFAULTS, 'test'));
    if (p === '/api/categories') return send(res, 200, { categories: categories.map((c) => { const ps = products.filter((x) => x.category_id === c.id); return { id: c.id, slug: c.slug, name: c.name, description: c.description, productCount: ps.length, image: { key: cardImage(ps.find((x) => x.is_featured) || ps[0]).storage_key, alt: c.name } }; }) });
    if (p === '/api/products') {
      let list = products.map(card);
      if (q.category) list = list.filter((x) => x.category.slug === q.category);
      if (q.featured) list = list.filter((x) => x.isFeatured);
      if (q.ids) { const ids = q.ids.split(',').map(Number); list = list.filter((x) => ids.includes(x.id)); }
      if (q.q) list = list.filter((x) => `${x.name} ${x.shortDescription} ${x.category.name}`.toLowerCase().includes(q.q.toLowerCase()));
      if (q.inStock) list = list.filter((x) => x.inStock);
      if (q.sort === 'price_asc') list.sort((a, b) => a.priceFrom - b.priceFrom); if (q.sort === 'price_desc') list.sort((a, b) => b.priceFrom - a.priceFrom); if (q.sort === 'newest') list.reverse();
      if (!q.sort || q.sort === 'featured') list.sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured));
      const size = Number(q.pageSize || 24);
      return send(res, 200, { items: list.slice(0, size), total: list.length, page: 1, pageSize: size });
    }
    if (p.startsWith('/api/products/')) { const pr = products.find((x) => x.slug === p.split('/')[3]); if (!pr) return send(res, 404, { error: 'Product not found' }); return send(res, 200, { product: detail(pr), related: products.filter((x) => x.category_id === pr.category_id && x.id !== pr.id).concat(products.filter((x) => x.is_featured && x.id !== pr.id)).slice(0, 4).map(card) }); }
    if (p === '/api/home') return send(res, 200, { featured: products.filter((x) => x.is_featured).map(card), bestSellers: [], newest: [], categories: (await (async () => categories.map((c) => { const ps = products.filter((x) => x.category_id === c.id); return { id: c.id, slug: c.slug, name: c.name, productCount: ps.length, image: { key: cardImage(ps.find((x) => x.is_featured) || ps[0]).storage_key } }; }))()), reviews: [] });
    if (p === '/api/cart' && req.method === 'GET') return send(res, 200, { cart: quote(q.shipping) });
    if (p === '/api/cart/items' && req.method === 'POST') { const b = await readBody(req); cart.set(b.variantId, Math.min(20, (cart.get(b.variantId) || 0) + (b.quantity || 1))); return send(res, 200, { cart: quote() }); }
    if (p.startsWith('/api/cart/items/')) { const id = Number(p.split('/')[4]); const b = req.method === 'PATCH' ? await readBody(req) : { quantity: 0 }; if (b.quantity > 0) cart.set(id, b.quantity); else cart.delete(id); return send(res, 200, { cart: quote() }); }
    if (p === '/api/cart/coupon') return send(res, 422, { error: 'Coupons are not available in the UI fixture.' });
    if (p === '/api/auth/me') return send(res, 200, { customer: null });
    if (p === '/api/checkout/options') return send(res, 200, { paymentMethods: [{ code: 'test', label: 'Test order — no payment collected', testMode: true }], paymentMode: 'test', shippingMethods: quote().shippingMethods, customer: null, addresses: [] });
    if (p === '/api/checkout/start') return send(res, 200, { ok: true });
    if (p === '/api/checkout' && req.method === 'POST') { const b = await readBody(req); const qq = quote(b.shippingMethod); const num = `NB-FIXTURE-${fixtureOrders.length + 1}`; fixtureOrders.push({ orderNumber: num, status: 'pending', paymentStatus: 'pending', paymentMethod: 'test', placedAt: new Date().toISOString(), email: b.email, customerName: b.name, totals: { subtotal: qq.subtotal, discount: 0, shipping: qq.shipping, tax: qq.tax, total: qq.total, refunded: 0 }, shippingMethod: qq.shippingMethod?.name, shippingAddress: { ...b.shipping, postalCode: b.shipping.postal_code }, items: qq.items.map((i) => ({ name: i.name, variant: i.variantName, sku: i.sku, image: i.image, unitPrice: i.unitPrice, quantity: i.quantity, total: i.lineSubtotal, slug: i.slug })), timeline: [] }); cart.clear(); return send(res, 201, { orderNumber: num, accessToken: 'fixture', payment: null }); }
    if (p.startsWith('/api/orders/')) { const o = fixtureOrders.find((x) => x.orderNumber === p.split('/')[3]); return o ? send(res, 200, { order: o }) : send(res, 404, { error: 'Order not found' }); }
    if (p === '/api/newsletter' || p === '/api/contact') return send(res, 201, { ok: true, message: 'Thank you! (fixture)' });
    // admin
    const owner = { id: 1, name: 'Demo Owner', email: 'owner@example.com', role: 'owner', mustChangePassword: false, permissions: ['*'] };
    if (p === '/api/admin/auth/me' || p === '/api/admin/auth/login') return send(res, 200, { admin: owner });
    if (p === '/api/admin/dashboard') return send(res, 200, dashboard(q));
    const sections = { kpis, trend, orders: ordersA, products: productPerf, categories: catPerf, customers: customersA, inventory, geography, discounts, insights: insightsA, traffic: trafficA, funnel: () => ({ demo: true, tracked: false, steps: [], note: 'Funnel needs real tracked events.' }) };
    if (p === '/api/admin/analytics/definitions') return send(res, 200, { definitions: METRIC_DEFINITIONS });
    if (p.startsWith('/api/admin/analytics/')) return send(res, 200, sections[p.split('/')[4]](q));
    if (p === '/api/admin/products') return send(res, 200, { products: products.map((x) => { const act = x.variants.filter((v) => v.is_active); return { id: x.id, name: x.name, slug: x.slug, status: 'active', is_visible: 1, is_featured: x.is_featured ? 1 : 0, badge: x.badge, updated_at: x.created_at, category: x.cat.name, category_id: x.category_id, variants: x.variants.length, active_variants: act.length, stock: act.reduce((s, v) => s + v.stock, 0), price_min: Math.min(...act.map(effective)), price_max: Math.max(...act.map(effective)), low_variants: act.filter((v) => v.stock <= 10).length, image_key: cardImage(x)?.storage_key, images: x.images.length }; }) });
    if (p.startsWith('/api/admin/products/')) return send(res, 200, { product: adminProduct(products.find((x) => x.id === Number(p.split('/')[4]))) });
    if (p === '/api/admin/categories') return send(res, 200, { categories: categories.map((c) => ({ ...c, is_active: 1, products: products.filter((x) => x.category_id === c.id).length })) });
    if (p === '/api/admin/pricing') return send(res, 200, { variants: products.flatMap((x) => x.variants.map((v) => ({ id: v.id, sku: v.sku, name: v.name, price_paise: v.price_paise, sale_price_paise: null, compare_at_paise: null, is_active: v.is_active ? 1 : 0, product_id: x.id, product_name: x.name, status: 'active', category: x.cat.name }))) });
    if (p === '/api/admin/inventory') return send(res, 200, { variants: products.flatMap((x) => x.variants.map((v) => ({ id: v.id, sku: v.sku, variant: v.name, stock: v.stock, low_stock_threshold: 10, is_active: v.is_active ? 1 : 0, product_id: x.id, product: x.name, category: x.cat.name, last_movement: x.created_at }))).filter((v) => (q.filter === 'low' ? v.stock > 0 && v.stock <= 10 : q.filter === 'out' ? v.stock <= 0 : true)) });
    if (p === '/api/admin/inventory/movements') return send(res, 200, { movements: products.slice(0, 10).map((x, i) => ({ id: i, product: x.name, variant: x.variants[0].name, change_qty: x.variants[0].stock, stock_after: x.variants[0].stock, reason: 'initial', created_at: x.created_at })) });
    if (p === '/api/admin/orders') { let list = [...orders].reverse(); if (q.status && q.status !== 'all') list = list.filter((o) => (q.status === 'open' ? ['pending', 'confirmed', 'processing', 'packed'].includes(o.status) : o.status === q.status)); return send(res, 200, { orders: list.slice(0, 25).map((o) => ({ id: o.id, order_number: o.order_number, customer_name: o.customer_name, email: o.email, placed_at: o.placed_at, status: o.status, payment_status: o.payment_status, payment_method: o.payment_method, total_paise: o.total, ship_city: o.ship_city, ship_state: o.ship_state, items: o.items.reduce((s, i) => s + i.qty, 0) })), total: list.length, value: list.reduce((s, o) => s + o.total, 0), page: 1, pageSize: 25 }); }
    if (p.startsWith('/api/admin/orders/')) { const o = orders.find((x) => x.id === Number(p.split('/')[4])); return send(res, 200, { order: { ...o, subtotal_paise: o.subtotal, discount_paise: o.discount, shipping_paise: o.shipping, tax_paise: o.tax, total_paise: o.total, refunded_paise: 0, coupon_code: o.coupon, shipping_method_name: 'Standard delivery', ship_name: o.customer_name, ship_phone: o.phone, ship_line1: '12 Demo Street', ship_postal_code: '560001', bill_same_as_ship: 1 }, items: o.items.map((i, k) => ({ id: k, product_name: i.product_name, variant_name: i.variant_name, category_name: i.category_name, sku: i.sku, unit_price_paise: i.unit, quantity: i.qty, discount_paise: 0, line_total_paise: i.unit * i.qty, tax_rate_bps: 1800, tax_paise: Math.round((i.unit * i.qty * 1800) / 11800), image_key: (products.find((x) => x.id === i.product_id).images.find((im) => im.variant_id === i.variant_id) || cardImage(products.find((x) => x.id === i.product_id))).storage_key })), history: [{ id: 1, field: 'status', from_value: null, to_value: 'confirmed', note: 'Payment verified', created_at: o.placed_at }], notes: [], payments: [], refunds: [], customer: { id: o.customer_id, orders: 3, value: 250000 }, nextStatuses: ['processing', 'packed', 'shipped', 'cancelled'], store: DEFAULTS.store }); }
    if (p === '/api/admin/settings') return send(res, 200, { settings: Object.fromEntries(['store', 'tax', 'payments', 'inventory', 'analytics', 'pricing'].map((k) => [k, DEFAULTS[k]])), environment: { paymentMode: 'test', razorpayConfigured: false, razorpayWebhookConfigured: false, razorpayKeyMode: null, publicUrl: 'http://localhost', nodeEnv: 'fixture' }, shippingMethods: shippingMethods.map((m, i) => ({ id: i + 1, ...m, rate_paise: m.rate, free_above_paise: m.free_above, is_active: 1 })) });
    if (p === '/api/admin/content') return send(res, 200, { content: Object.fromEntries(Object.entries(DEFAULTS).filter(([k]) => k.startsWith('content.'))) });
    if (p === '/api/admin/coupons') return send(res, 200, { coupons: [{ id: 1, code: 'WELCOME10', description: 'Demo coupon', type: 'percent', value: 1000, min_order_paise: 49900, max_discount_paise: 20000, starts_at: null, ends_at: null, usage_limit: null, per_customer_limit: 1, applies_to: 'all', product_ids: [], category_ids: [], is_active: 1, used: 12, discount_given: 54000 }] });
    if (p === '/api/admin/customers') return send(res, 200, { customers: customers.map((c) => { const mine = counted.filter((o) => o.customer_id === c.id); return { ...c, phone: null, is_guest: c.id % 3 === 0 ? 1 : 0, marketing_opt_in: c.id % 2, created_at: firstOrder.get(c.id) || new Date().toISOString(), orders: mine.length, value: mine.reduce((s, o) => s + o.total, 0), last_order: mine.map((o) => o.placed_at).sort().pop() }; }), total: customers.length, page: 1, pageSize: 50 });
    if (p === '/api/admin/audit-logs') return send(res, 200, { logs: [{ id: 1, action: 'auth.login', summary: 'Demo Owner signed in', ip: '127.0.0.1', created_at: new Date().toISOString(), admin: 'Demo Owner' }], page: 1 });
    if (p === '/api/admin/sessions') return send(res, 200, { sessions: [{ id: 1, current: 1, ip: '127.0.0.1', user_agent: 'Fixture browser', created_at: new Date().toISOString(), last_seen_at: new Date().toISOString() }] });
    if (p === '/api/admin/admins') return send(res, 200, { admins: [{ id: 1, name: 'Demo Owner', email: 'owner@example.com', role: 'owner', is_active: 1, last_login_at: new Date().toISOString() }] });
    if (p === '/api/admin/reviews') return send(res, 200, { reviews: [] });
    if (p === '/api/admin/messages') return send(res, 200, { messages: [] });
    return send(res, 404, { error: `fixture: no route ${p}` });
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: err.message });
  }
});
server.listen(PORT, () => console.log(`UI fixture server on http://localhost:${PORT} (DEMO DATA — not production)`));

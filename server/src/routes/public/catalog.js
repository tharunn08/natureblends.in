import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db.js';
import { listProducts, listCategories, getCategory, getProductBySlug, relatedProducts } from '../../services/catalog.js';
import { getSettings, publicSettings } from '../../services/settings.js';
import { paymentMode } from '../../services/payments.js';
import { track } from '../../services/events.js';
import { validate } from '../../middleware/http.js';
import { rateLimit } from '../../middleware/rateLimit.js';

const r = Router();
// Public catalogue data carries prices and admin-editable content, which must show up immediately after an
// edit. Shared caches (Hostinger's CDN included) may store it but must revalidate with the origin every time;
// Express's ETags keep those revalidations cheap (304). The seconds argument is kept for call-site readability.
const short = (res, _seconds) => res.set('Cache-Control', 'public, no-cache');

r.get('/settings/public', async (_req, res) => {
  short(res, 60);
  res.json(publicSettings(await getSettings(), paymentMode()));
});

r.get('/categories', async (_req, res) => {
  short(res, 60);
  res.json({ categories: await listCategories() });
});

r.get('/categories/:slug', async (req, res) => {
  short(res, 60);
  res.json({ category: await getCategory(req.params.slug) });
});

const listQuery = z.object({
  category: z.string().max(140).optional(),
  q: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  inStock: z.enum(['1', 'true']).optional(),
  featured: z.enum(['1', 'true']).optional(),
  sort: z.enum(['featured', 'newest', 'price_asc', 'price_desc', 'name', 'best_selling']).default('featured'),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
  ids: z.string().regex(/^\d+(,\d+){0,11}$/).optional().transform((v) => (v ? v.split(',').map(Number) : undefined)),
});

r.get('/products', validate(listQuery, 'query'), async (req, res) => {
  const q = req.valid.query;
  short(res, 30);
  res.json(await listProducts({ ...q, inStock: !!q.inStock, featured: !!q.featured }));
});

r.get('/products/:slug', async (req, res) => {
  const product = await getProductBySlug(req.params.slug);
  const related = await relatedProducts(product);
  track(req, res, 'product_view', { productId: product.id });
  res.set('Cache-Control', 'private, no-cache');
  res.json({ product, related });
});

r.get('/home', async (_req, res) => {
  const [featured, best, newest, categories, reviews] = await Promise.all([
    listProducts({ featured: true, pageSize: 8 }),
    listProducts({ sort: 'best_selling', pageSize: 8 }),
    listProducts({ sort: 'newest', pageSize: 4 }),
    listCategories(),
    query(
      `SELECT r.author_name, r.rating, r.title, r.body, r.created_at, p.name AS product_name, p.slug
         FROM reviews r JOIN products p ON p.id = r.product_id WHERE r.status = 'approved' ORDER BY r.created_at DESC LIMIT 6`,
    ),
  ]);
  // "Best sellers" only claims best-selling when real sales exist.
  const hasSales = (await query("SELECT 1 FROM orders WHERE status NOT IN ('pending','cancelled') AND payment_method <> 'test' LIMIT 1")).length > 0;
  short(res, 60);
  res.json({ featured: featured.items, bestSellers: hasSales ? best.items : [], newest: newest.items, categories, reviews });
});

const reviewInput = z.object({
  author_name: z.string().trim().min(2).max(80),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional().nullable(),
  body: z.string().trim().min(10).max(2000),
});

r.post('/products/:slug/reviews', rateLimit({ name: 'review', windowMs: 3600_000, max: 5 }), validate(reviewInput), async (req, res) => {
  const p = await getProductBySlug(req.params.slug);
  const v = req.valid.body;
  await query('INSERT INTO reviews (product_id, customer_id, author_name, rating, title, body) VALUES (?, ?, ?, ?, ?, ?)', [p.id, req.customer?.id || null, v.author_name, v.rating, v.title || null, v.body]);
  res.status(201).json({ ok: true, message: 'Thank you! Your review will appear once it has been approved.' });
});

const emailOnly = z.object({ email: z.string().trim().toLowerCase().email().max(190) });
r.post('/newsletter', rateLimit({ name: 'newsletter', windowMs: 3600_000, max: 10 }), validate(emailOnly), async (req, res) => {
  await query('INSERT INTO newsletter_subscribers (email, source) VALUES (?, ?) ON DUPLICATE KEY UPDATE unsubscribed_at = NULL', [req.valid.body.email, 'website']);
  res.status(201).json({ ok: true, message: 'You are subscribed. Thank you!' });
});

const contactInput = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(190),
  phone: z.string().trim().max(20).optional().nullable(),
  message: z.string().trim().min(10).max(4000),
  website: z.string().max(0).optional(), // honeypot — must stay empty
});
r.post('/contact', rateLimit({ name: 'contact', windowMs: 3600_000, max: 6 }), validate(contactInput), async (req, res) => {
  const v = req.valid.body;
  await query('INSERT INTO contact_messages (name, email, phone, message) VALUES (?, ?, ?, ?)', [v.name, v.email, v.phone || null, v.message]);
  res.status(201).json({ ok: true, message: 'Thanks for writing to us — we will reply soon.' });
});

export default r;

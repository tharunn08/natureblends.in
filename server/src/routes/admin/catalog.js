import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { query, one, transaction, json, parseJson } from '../../db.js';
import { config } from '../../config.js';
import { validate, httpError } from '../../middleware/http.js';
import { requireAdmin, can } from '../../middleware/auth.js';
import { productInput, variantInput, priceUpdate, bulkPrice, categoryInput, id } from '../../lib/schemas.js';
import { slugify } from '../../lib/security.js';
import { processImage, deleteRenditions, ALLOWED_UPLOAD_MIME, MAX_UPLOAD_BYTES } from '../../lib/images.js';
import { audit } from '../../services/audit.js';
import { EFFECTIVE_PRICE } from '../../services/catalog.js';
import { toCsv, rupees } from '../../lib/csv.js';
import { applyBulk } from '../../lib/bulkPricing.js';

const r = Router();
const read = requireAdmin('catalog:read');
const write = requireAdmin('catalog:write');
const pricing = requireAdmin('pricing:write');

/* ───────── Products ───────── */

r.get('/products', read, async (req, res) => {
  const q = z.object({
    q: z.string().trim().max(80).optional(),
    category: id.optional(),
    status: z.enum(['draft', 'active', 'archived', 'all']).default('all'),
    stock: z.enum(['low', 'out', 'all']).default('all'),
  }).parse(req.query);
  const where = ['1=1'];
  const params = [];
  if (q.q) { where.push('(p.name LIKE ? OR EXISTS (SELECT 1 FROM product_variants s WHERE s.product_id = p.id AND s.sku LIKE ?))'); params.push(`%${q.q}%`, `%${q.q}%`); }
  if (q.category) { where.push('p.category_id = ?'); params.push(q.category); }
  if (q.status !== 'all') { where.push('p.status = ?'); params.push(q.status); }
  const rows = await query(
    `SELECT p.id, p.name, p.slug, p.status, p.is_visible, p.is_featured, p.badge, p.updated_at, c.name AS category, c.id AS category_id,
            COUNT(v.id) AS variants, SUM(v.is_active) AS active_variants, COALESCE(SUM(CASE WHEN v.is_active = 1 THEN v.stock END),0) AS stock,
            MIN(CASE WHEN v.is_active = 1 THEN ${EFFECTIVE_PRICE} END) AS price_min, MAX(CASE WHEN v.is_active = 1 THEN ${EFFECTIVE_PRICE} END) AS price_max,
            SUM(v.is_active = 1 AND v.stock <= v.low_stock_threshold) AS low_variants,
            (SELECT storage_key FROM product_images pi WHERE pi.product_id = p.id ORDER BY (pi.variant_id IS NULL AND pi.is_primary = 1) DESC, pi.is_primary DESC, pi.sort_order LIMIT 1) AS image_key,
            (SELECT COUNT(*) FROM product_images pi WHERE pi.product_id = p.id) AS images
       FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN product_variants v ON v.product_id = p.id
      WHERE ${where.join(' AND ')} GROUP BY p.id
      ${q.stock === 'low' ? 'HAVING low_variants > 0' : q.stock === 'out' ? 'HAVING stock = 0' : ''}
      ORDER BY c.sort_order, p.name`,
    params,
  );
  res.json({ products: rows });
});

async function loadAdminProduct(productId) {
  const p = await one('SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?', [productId]);
  if (!p) throw httpError(404, 'Product not found.');
  const [variants, images] = await Promise.all([
    query('SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order, id', [productId]),
    query('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id', [productId]),
  ]);
  return {
    ...p,
    benefits: parseJson(p.benefits, []),
    specifications: parseJson(p.specifications, []),
    variants: variants.map((v) => ({ ...v, attributes: parseJson(v.attributes, {}) })),
    images,
  };
}

r.get('/products/:id', read, async (req, res) => res.json({ product: await loadAdminProduct(id.parse(req.params.id)) }));

function productParams(v) {
  return [v.category_id, v.name, v.slug, v.badge, v.short_description, v.description, json(v.benefits), v.ingredients, v.usage_instructions, json(v.specifications),
    v.status, v.is_visible ? 1 : 0, v.is_featured ? 1 : 0, v.tax_rate_bps ?? null, v.hsn_code, v.weight_grams ?? null, v.length_mm ?? null, v.width_mm ?? null, v.height_mm ?? null,
    v.seo_title, v.seo_description];
}
const PRODUCT_COLS = 'category_id, name, slug, badge, short_description, description, benefits, ingredients, usage_instructions, specifications, status, is_visible, is_featured, tax_rate_bps, hsn_code, weight_grams, length_mm, width_mm, height_mm, seo_title, seo_description';

const createProduct = productInput.extend({ variant: variantInput.optional() });
r.post('/products', write, validate(createProduct), async (req, res) => {
  const v = { ...req.valid.body, slug: req.valid.body.slug || slugify(req.valid.body.name) };
  const productId = await transaction(async (conn) => {
    const pr = await query(`INSERT INTO products (${PRODUCT_COLS}) VALUES (${PRODUCT_COLS.split(',').map(() => '?').join(', ')})`, productParams(v), conn);
    const variant = v.variant || { sku: `NB-${v.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 50)}`, name: 'Default', attributes: {}, price_paise: 0, is_default: true, is_active: true, low_stock_threshold: 10, sort_order: 0 };
    const vr = await query(
      'INSERT INTO product_variants (product_id, sku, name, attributes, price_paise, sale_price_paise, compare_at_paise, stock, low_stock_threshold, weight_grams, is_active, is_default, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, 0)',
      [pr.insertId, variant.sku, variant.name, json(variant.attributes), variant.price_paise, variant.sale_price_paise ?? null, variant.compare_at_paise ?? null, variant.low_stock_threshold ?? 10, variant.weight_grams ?? null, variant.is_active === false ? 0 : 1],
      conn,
    );
    await query("INSERT INTO price_history (variant_id, old_price_paise, new_price_paise, new_sale_price_paise, admin_id, source) VALUES (?, NULL, ?, ?, ?, 'admin')", [vr.insertId, variant.price_paise, variant.sale_price_paise ?? null, req.admin.id], conn);
    await audit(req, 'product.create', { entityType: 'product', entityId: pr.insertId, summary: `Created product ${v.name}` }, conn);
    return pr.insertId;
  });
  res.status(201).json({ product: await loadAdminProduct(productId) });
});

r.put('/products/:id', write, validate(productInput), async (req, res) => {
  const productId = id.parse(req.params.id);
  const before = await one('SELECT name, status FROM products WHERE id = ?', [productId]);
  if (!before) throw httpError(404, 'Product not found.');
  const v = { ...req.valid.body, slug: req.valid.body.slug || slugify(req.valid.body.name) };
  await query(`UPDATE products SET ${PRODUCT_COLS.split(', ').map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...productParams(v), productId]);
  await audit(req, 'product.update', { entityType: 'product', entityId: productId, summary: `Updated product ${v.name}${before.status !== v.status ? ` (${before.status} → ${v.status})` : ''}` });
  res.json({ product: await loadAdminProduct(productId) });
});

/** Products with orders are archived, never hard-deleted, so order history and analytics stay intact. */
r.delete('/products/:id', write, async (req, res) => {
  const productId = id.parse(req.params.id);
  const p = await one('SELECT name FROM products WHERE id = ?', [productId]);
  if (!p) throw httpError(404, 'Product not found.');
  await query("UPDATE products SET status = 'archived', is_visible = 0 WHERE id = ?", [productId]);
  await audit(req, 'product.archive', { entityType: 'product', entityId: productId, summary: `Archived product ${p.name}` });
  res.json({ ok: true, archived: true });
});

/* ───────── Variants & pricing ───────── */

async function logPrice(conn, variant, next, adminId, source) {
  if (variant.price_paise === next.price_paise && (variant.sale_price_paise ?? null) === (next.sale_price_paise ?? null)) return false;
  await query(
    'INSERT INTO price_history (variant_id, old_price_paise, new_price_paise, old_sale_price_paise, new_sale_price_paise, admin_id, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [variant.id, variant.price_paise, next.price_paise, variant.sale_price_paise ?? null, next.sale_price_paise ?? null, adminId, source],
    conn,
  );
  return true;
}

r.post('/products/:id/variants', write, validate(variantInput), async (req, res) => {
  const productId = id.parse(req.params.id);
  const v = req.valid.body;
  await transaction(async (conn) => {
    if (v.is_default) await query('UPDATE product_variants SET is_default = 0 WHERE product_id = ?', [productId], conn);
    const r2 = await query(
      'INSERT INTO product_variants (product_id, sku, name, attributes, price_paise, sale_price_paise, compare_at_paise, stock, low_stock_threshold, weight_grams, is_active, is_default, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)',
      [productId, v.sku, v.name, json(v.attributes), v.price_paise, v.sale_price_paise ?? null, v.compare_at_paise ?? null, v.low_stock_threshold, v.weight_grams ?? null, v.is_active ? 1 : 0, v.is_default ? 1 : 0, v.sort_order],
      conn,
    );
    await query("INSERT INTO price_history (variant_id, new_price_paise, new_sale_price_paise, admin_id, source) VALUES (?, ?, ?, ?, 'admin')", [r2.insertId, v.price_paise, v.sale_price_paise ?? null, req.admin.id], conn);
    await audit(req, 'variant.create', { entityType: 'variant', entityId: r2.insertId, summary: `Added variant ${v.name} (${v.sku})` }, conn);
  });
  res.status(201).json({ product: await loadAdminProduct(productId) });
});

r.put('/variants/:id', write, validate(variantInput), async (req, res) => {
  const variantId = id.parse(req.params.id);
  const v = req.valid.body;
  const productId = await transaction(async (conn) => {
    const cur = await one('SELECT * FROM product_variants WHERE id = ? FOR UPDATE', [variantId], conn);
    if (!cur) throw httpError(404, 'Variant not found.');
    const priceChanged = cur.price_paise !== v.price_paise || (cur.sale_price_paise ?? null) !== (v.sale_price_paise ?? null);
    if (priceChanged && !can(req.admin, 'pricing:write')) throw httpError(403, 'Your role cannot change prices.');
    if (v.is_default) await query('UPDATE product_variants SET is_default = 0 WHERE product_id = ?', [cur.product_id], conn);
    await query(
      'UPDATE product_variants SET sku=?, name=?, attributes=?, price_paise=?, sale_price_paise=?, compare_at_paise=?, low_stock_threshold=?, weight_grams=?, is_active=?, is_default=?, sort_order=? WHERE id = ?',
      [v.sku, v.name, json(v.attributes), v.price_paise, v.sale_price_paise ?? null, v.compare_at_paise ?? null, v.low_stock_threshold, v.weight_grams ?? null, v.is_active ? 1 : 0, v.is_default ? 1 : 0, v.sort_order, variantId],
      conn,
    );
    await logPrice(conn, cur, v, req.admin.id, 'admin');
    await audit(req, 'variant.update', { entityType: 'variant', entityId: variantId, summary: `Updated variant ${v.sku}${priceChanged ? ` — price ₹${rupees(cur.price_paise)} → ₹${rupees(v.price_paise)}` : ''}` }, conn);
    return cur.product_id;
  });
  res.json({ product: await loadAdminProduct(productId) });
});

r.patch('/variants/:id/price', pricing, validate(priceUpdate), async (req, res) => {
  const variantId = id.parse(req.params.id);
  const v = req.valid.body;
  await transaction(async (conn) => {
    const cur = await one('SELECT * FROM product_variants WHERE id = ? FOR UPDATE', [variantId], conn);
    if (!cur) throw httpError(404, 'Variant not found.');
    await query('UPDATE product_variants SET price_paise = ?, sale_price_paise = ?, compare_at_paise = ? WHERE id = ?', [v.price_paise, v.sale_price_paise ?? null, v.compare_at_paise ?? null, variantId], conn);
    if (await logPrice(conn, cur, v, req.admin.id, 'admin')) {
      await audit(req, 'price.update', { entityType: 'variant', entityId: variantId, summary: `${cur.sku}: ₹${rupees(cur.price_paise)} → ₹${rupees(v.price_paise)}${v.sale_price_paise ? ` (sale ₹${rupees(v.sale_price_paise)})` : ''}` }, conn);
    }
  });
  res.json({ ok: true });
});

/** Pricing grid for bulk editing: every variant with its current prices. */
r.get('/pricing', read, async (_req, res) => {
  res.json({
    variants: await query(
      `SELECT v.id, v.sku, v.name, v.price_paise, v.sale_price_paise, v.compare_at_paise, v.is_active, p.id AS product_id, p.name AS product_name, p.status, c.name AS category
         FROM product_variants v JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id
        WHERE p.status <> 'archived' ORDER BY c.sort_order, p.name, v.sort_order`,
    ),
  });
});

r.post('/pricing/bulk', pricing, validate(bulkPrice), async (req, res) => {
  const { variantIds, mode, value, roundTo } = req.valid.body;
  const changed = await transaction(async (conn) => {
    const rows = await query('SELECT * FROM product_variants WHERE id IN (?) FOR UPDATE', [variantIds], conn);
    let n = 0;
    for (const v of rows) {
      const next = applyBulk(v, mode, ['set', 'increase_amount', 'decrease_amount'].includes(mode) ? Math.round(value) : value, roundTo);
      await query('UPDATE product_variants SET price_paise = ?, sale_price_paise = ? WHERE id = ?', [next.price_paise, next.sale_price_paise, v.id], conn);
      if (await logPrice(conn, v, next, req.admin.id, 'bulk')) n++;
    }
    await audit(req, 'price.bulk', { summary: `Bulk price change (${mode} ${value}) on ${n} variant(s)`, meta: { variantIds, mode, value, roundTo } }, conn);
    return n;
  });
  res.json({ ok: true, changed });
});

r.get('/variants/:id/price-history', read, async (req, res) => {
  res.json({
    history: await query(
      'SELECT h.*, a.name AS admin_name FROM price_history h LEFT JOIN admins a ON a.id = h.admin_id WHERE h.variant_id = ? ORDER BY h.created_at DESC, h.id DESC LIMIT 100',
      [id.parse(req.params.id)],
    ),
  });
});

/* ───────── Images ───────── */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 10 },
  fileFilter: (_req, file, cb) => (ALLOWED_UPLOAD_MIME.has(file.mimetype) ? cb(null, true) : cb(Object.assign(new Error('Only JPEG, PNG, WebP or AVIF images are allowed.'), { status: 400, expose: true }))),
});

r.post('/products/:id/images', write, upload.array('images', 10), async (req, res) => {
  const productId = id.parse(req.params.id);
  const product = await one('SELECT id, slug, name FROM products WHERE id = ?', [productId]);
  if (!product) throw httpError(404, 'Product not found.');
  const variantId = req.body.variantId ? id.parse(req.body.variantId) : null;
  if (variantId && !(await one('SELECT 1 FROM product_variants WHERE id = ? AND product_id = ?', [variantId, productId]))) throw httpError(400, 'Variant does not belong to this product.');
  if (!req.files?.length) throw httpError(400, 'Choose at least one image.');
  const maxSort = await one('SELECT COALESCE(MAX(sort_order), -1) AS m, SUM(is_primary) AS prim FROM product_images WHERE product_id = ? AND variant_id <=> ?', [productId, variantId]);
  let sort = Number(maxSort.m) + 1;
  let hasPrimary = Number(maxSort.prim) > 0;
  for (const f of req.files) {
    const key = `products/${product.slug}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const dims = await processImage(f.buffer, config.uploadDir, key);
    await query(
      'INSERT INTO product_images (product_id, variant_id, storage_key, original_filename, alt_text, width, height, sort_order, is_primary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [productId, variantId, key, f.originalname.slice(0, 200), product.name, dims.width, dims.height, sort++, hasPrimary ? 0 : 1],
    );
    hasPrimary = true;
  }
  await audit(req, 'image.upload', { entityType: 'product', entityId: productId, summary: `Uploaded ${req.files.length} image(s) to ${product.name}` });
  res.status(201).json({ product: await loadAdminProduct(productId) });
});

const imagePatch = z.object({
  alt_text: z.string().trim().max(255).optional(),
  variant_id: id.nullable().optional(),
  is_primary: z.boolean().optional(),
});
r.patch('/images/:id', write, validate(imagePatch), async (req, res) => {
  const imageId = id.parse(req.params.id);
  const img = await one('SELECT * FROM product_images WHERE id = ?', [imageId]);
  if (!img) throw httpError(404, 'Image not found.');
  const v = req.valid.body;
  await transaction(async (conn) => {
    const variantId = v.variant_id === undefined ? img.variant_id : v.variant_id;
    if (variantId && !(await one('SELECT 1 FROM product_variants WHERE id = ? AND product_id = ?', [variantId, img.product_id], conn))) throw httpError(400, 'Variant does not belong to this product.');
    if (v.is_primary) await query('UPDATE product_images SET is_primary = 0 WHERE product_id = ? AND variant_id <=> ?', [img.product_id, variantId], conn);
    await query('UPDATE product_images SET alt_text = COALESCE(?, alt_text), variant_id = ?, is_primary = COALESCE(?, is_primary) WHERE id = ?', [v.alt_text ?? null, variantId, v.is_primary === undefined ? null : v.is_primary ? 1 : 0, imageId], conn);
    await audit(req, 'image.update', { entityType: 'image', entityId: imageId, summary: `Updated image ${img.storage_key}` }, conn);
  });
  res.json({ product: await loadAdminProduct(img.product_id) });
});

r.post('/products/:id/images/reorder', write, validate(z.object({ order: z.array(id).min(1).max(200) })), async (req, res) => {
  const productId = id.parse(req.params.id);
  await transaction(async (conn) => {
    for (const [i, imageId] of req.valid.body.order.entries()) {
      await query('UPDATE product_images SET sort_order = ? WHERE id = ? AND product_id = ?', [i, imageId, productId], conn);
    }
  });
  res.json({ product: await loadAdminProduct(productId) });
});

r.delete('/images/:id', write, async (req, res) => {
  const imageId = id.parse(req.params.id);
  const img = await one('SELECT * FROM product_images WHERE id = ?', [imageId]);
  if (!img) throw httpError(404, 'Image not found.');
  await query('DELETE FROM product_images WHERE id = ?', [imageId]);
  const stillUsed = await one('SELECT COUNT(*) AS n FROM product_images WHERE storage_key = ?', [img.storage_key]);
  const inOrders = await one('SELECT COUNT(*) AS n FROM order_items WHERE image_key = ?', [img.storage_key]);
  if (!Number(stillUsed.n) && !Number(inOrders.n)) await deleteRenditions(config.uploadDir, img.storage_key); // keep files referenced by past orders
  if (img.is_primary) {
    await query('UPDATE product_images SET is_primary = 1 WHERE product_id = ? AND variant_id <=> ? ORDER BY sort_order, id LIMIT 1', [img.product_id, img.variant_id]);
  }
  await audit(req, 'image.delete', { entityType: 'image', entityId: imageId, summary: `Deleted image ${img.original_filename || img.storage_key}` });
  res.json({ product: await loadAdminProduct(img.product_id) });
});

/* ───────── Categories ───────── */

r.get('/categories', read, async (_req, res) => {
  res.json({ categories: await query('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status <> \'archived\') AS products FROM categories c ORDER BY c.sort_order, c.name') });
});

r.post('/categories', write, validate(categoryInput), async (req, res) => {
  const v = { ...req.valid.body, slug: req.valid.body.slug || slugify(req.valid.body.name) };
  const r2 = await query('INSERT INTO categories (name, slug, description, sort_order, is_active, seo_title, seo_description) VALUES (?, ?, ?, ?, ?, ?, ?)', [v.name, v.slug, v.description, v.sort_order, v.is_active ? 1 : 0, v.seo_title, v.seo_description]);
  await audit(req, 'category.create', { entityType: 'category', entityId: r2.insertId, summary: `Created category ${v.name}` });
  res.status(201).json({ id: r2.insertId });
});

r.put('/categories/:id', write, validate(categoryInput), async (req, res) => {
  const v = { ...req.valid.body, slug: req.valid.body.slug || slugify(req.valid.body.name) };
  const categoryId = id.parse(req.params.id);
  await query('UPDATE categories SET name=?, slug=?, description=?, sort_order=?, is_active=?, seo_title=?, seo_description=? WHERE id = ?', [v.name, v.slug, v.description, v.sort_order, v.is_active ? 1 : 0, v.seo_title, v.seo_description, categoryId]);
  await audit(req, 'category.update', { entityType: 'category', entityId: categoryId, summary: `Updated category ${v.name}` });
  res.json({ ok: true });
});

r.delete('/categories/:id', write, async (req, res) => {
  const categoryId = id.parse(req.params.id);
  const n = await one('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', [categoryId]);
  if (Number(n.n)) throw httpError(409, 'Move or archive the products in this category first.');
  await query('DELETE FROM categories WHERE id = ?', [categoryId]);
  await audit(req, 'category.delete', { entityType: 'category', entityId: categoryId, summary: 'Deleted an empty category' });
  res.json({ ok: true });
});

/* ───────── Exports ───────── */

r.get('/products-export.csv', requireAdmin('export'), async (_req, res) => {
  const rows = await query(
    `SELECT p.name, p.slug, p.status, c.name AS category, v.sku, v.name AS variant, v.price_paise, v.sale_price_paise, v.stock, v.is_active
       FROM product_variants v JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id ORDER BY c.sort_order, p.name, v.sort_order`,
  );
  res.type('text/csv').attachment('natureblends-products.csv').send(toCsv(rows, [
    { key: 'name', label: 'Product' }, { key: 'slug', label: 'Slug' }, { key: 'status', label: 'Status' }, { key: 'category', label: 'Category' },
    { key: 'sku', label: 'SKU' }, { key: 'variant', label: 'Variant' }, { label: 'Price (INR)', value: (r2) => rupees(r2.price_paise) },
    { label: 'Sale price (INR)', value: (r2) => rupees(r2.sale_price_paise) }, { key: 'stock', label: 'Stock' }, { label: 'Active', value: (r2) => (r2.is_active ? 'yes' : 'no') },
  ]));
});

export default r;

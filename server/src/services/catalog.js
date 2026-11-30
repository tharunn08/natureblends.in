import { query, one, parseJson } from '../db.js';
import { httpError } from '../middleware/http.js';

/** Effective price of a variant row alias `v` (sale price only when lower than regular price). */
export const EFFECTIVE_PRICE = 'CASE WHEN v.sale_price_paise IS NOT NULL AND v.sale_price_paise < v.price_paise THEN v.sale_price_paise ELSE v.price_paise END';

/** Card image: product-level primary first, then the default variant's primary, then anything. */
const CARD_IMAGE = `(SELECT pi.storage_key FROM product_images pi
   LEFT JOIN product_variants dv ON dv.id = pi.variant_id
   WHERE pi.product_id = p.id
   ORDER BY (pi.variant_id IS NULL AND pi.is_primary = 1) DESC, (dv.is_default = 1 AND pi.is_primary = 1) DESC, pi.is_primary DESC, pi.sort_order, pi.id
   LIMIT 1)`;
const CARD_IMAGE_ALT = CARD_IMAGE.replace('pi.storage_key', 'pi.alt_text');
/** Second card image (shown on hover): next image of the same product/default variant that differs from the card image. */
const HOVER_IMAGE = `(SELECT hi.storage_key FROM product_images hi
   LEFT JOIN product_variants hv ON hv.id = hi.variant_id
   WHERE hi.product_id = p.id AND (hi.variant_id IS NULL OR hv.is_default = 1) AND hi.storage_key <> COALESCE(${CARD_IMAGE}, '')
   ORDER BY hi.sort_order, hi.id
   LIMIT 1)`;

const VISIBLE = "p.status = 'active' AND p.is_visible = 1 AND c.is_active = 1";

const like = (s) => `%${s.replace(/[\\%_]/g, (m) => '\\' + m)}%`;

const SORTS = {
  featured: 'p.is_featured DESC, c.sort_order, p.id',
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'price_from ASC, p.id',
  price_desc: 'price_from DESC, p.id',
  name: 'p.name ASC',
  best_selling: 'units_90d DESC, p.is_featured DESC, p.id',
};

function cardFromRow(r) {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    badge: r.badge,
    shortDescription: r.short_description,
    category: { slug: r.category_slug, name: r.category_name },
    image: r.image_key ? { key: r.image_key, alt: r.image_alt || r.name } : null,
    hoverImage: r.hover_key ? { key: r.hover_key } : null,
    priceFrom: Number(r.price_from),
    regularFrom: Number(r.regular_from),
    priceVaries: Number(r.price_min) !== Number(r.price_max),
    onSale: Number(r.price_from) < Number(r.regular_from),
    inStock: Number(r.in_stock_variants) > 0,
    variantCount: Number(r.variant_count),
    defaultVariantId: r.default_variant_id,
    isFeatured: !!r.is_featured,
    createdAt: r.created_at,
  };
}

const CARD_SELECT = `
  SELECT p.id, p.slug, p.name, p.badge, p.short_description, p.is_featured, p.created_at,
         c.slug AS category_slug, c.name AS category_name,
         MIN(${EFFECTIVE_PRICE}) AS price_from, MIN(v.price_paise) AS regular_from,
         MIN(${EFFECTIVE_PRICE}) AS price_min, MAX(${EFFECTIVE_PRICE}) AS price_max,
         SUM(v.stock > 0) AS in_stock_variants, COUNT(v.id) AS variant_count,
         COALESCE(MAX(CASE WHEN v.is_default = 1 THEN v.id END), MIN(v.id)) AS default_variant_id,
         ${CARD_IMAGE} AS image_key, ${CARD_IMAGE_ALT} AS image_alt, ${HOVER_IMAGE} AS hover_key,
         COALESCE(MAX(s.units), 0) AS units_90d
    FROM products p
    JOIN categories c ON c.id = p.category_id
    JOIN product_variants v ON v.product_id = p.id AND v.is_active = 1
    LEFT JOIN (
      SELECT oi.product_id, SUM(oi.quantity) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status NOT IN ('pending','cancelled') AND o.payment_method <> 'test' AND o.placed_at >= UTC_TIMESTAMP() - INTERVAL 90 DAY
       GROUP BY oi.product_id
    ) s ON s.product_id = p.id`;

export async function listProducts({ category, q, minPrice, maxPrice, inStock, featured, sort = 'featured', page = 1, pageSize = 24, ids } = {}) {
  const where = [VISIBLE];
  const params = [];
  if (category) { where.push('c.slug = ?'); params.push(category); }
  if (featured) where.push('p.is_featured = 1');
  if (ids?.length) { where.push('p.id IN (?)'); params.push(ids); }
  if (q) {
    for (const term of q.trim().split(/\s+/).slice(0, 6)) {
      where.push('(p.name LIKE ? OR p.short_description LIKE ? OR c.name LIKE ? OR EXISTS (SELECT 1 FROM product_variants sv WHERE sv.product_id = p.id AND sv.is_active = 1 AND (sv.name LIKE ? OR sv.sku LIKE ?)))');
      const t = like(term);
      params.push(t, t, t, t, t);
    }
  }
  const having = [];
  const havingParams = [];
  if (minPrice !== undefined) { having.push('price_from >= ?'); havingParams.push(minPrice); }
  if (maxPrice !== undefined) { having.push('price_from <= ?'); havingParams.push(maxPrice); }
  if (inStock) having.push('in_stock_variants > 0');

  const base = `${CARD_SELECT} WHERE ${where.join(' AND ')} GROUP BY p.id${having.length ? ' HAVING ' + having.join(' AND ') : ''}`;
  const size = Math.min(Math.max(1, pageSize), 48);
  const offset = (Math.max(1, page) - 1) * size;
  const [rows, countRows] = await Promise.all([
    query(`${base} ORDER BY ${SORTS[sort] || SORTS.featured} LIMIT ? OFFSET ?`, [...params, ...havingParams, size, offset]),
    query(`SELECT COUNT(*) AS n FROM (${base}) t`, [...params, ...havingParams]),
  ]);
  return { items: rows.map(cardFromRow), total: Number(countRows[0].n), page: Math.max(1, page), pageSize: size };
}

export async function listCategories() {
  const rows = await query(
    `SELECT c.id, c.slug, c.name, c.description, c.image_key, c.seo_title, c.seo_description,
            COUNT(DISTINCT p.id) AS product_count,
            (SELECT pi.storage_key FROM products p2 JOIN product_images pi ON pi.product_id = p2.id
              WHERE p2.category_id = c.id AND p2.status = 'active' AND p2.is_visible = 1
              ORDER BY p2.is_featured DESC, pi.is_primary DESC, pi.sort_order, pi.id LIMIT 1) AS fallback_image
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id AND p.status = 'active' AND p.is_visible = 1
      WHERE c.is_active = 1
      GROUP BY c.id ORDER BY c.sort_order, c.name`,
  );
  return rows.map((r) => ({
    id: r.id, slug: r.slug, name: r.name, description: r.description, productCount: Number(r.product_count),
    image: r.image_key || r.fallback_image ? { key: r.image_key || r.fallback_image, alt: r.name } : null,
    seoTitle: r.seo_title, seoDescription: r.seo_description,
  }));
}

export async function getCategory(slug) {
  const c = (await listCategories()).find((x) => x.slug === slug);
  if (!c) throw httpError(404, 'Category not found');
  return c;
}

function variantDto(v, images) {
  const sale = v.sale_price_paise !== null && v.sale_price_paise < v.price_paise ? v.sale_price_paise : null;
  return {
    id: v.id,
    sku: v.sku,
    name: v.name,
    attributes: parseJson(v.attributes, {}),
    price: sale ?? v.price_paise,
    regularPrice: v.price_paise,
    compareAt: sale ? v.price_paise : v.compare_at_paise,
    stock: v.stock,
    inStock: v.stock > 0,
    lowStock: v.stock > 0 && v.stock <= v.low_stock_threshold,
    isDefault: !!v.is_default,
    imageIds: images.filter((i) => i.variant_id === v.id).map((i) => i.id),
  };
}

/** Full product for the product page. `includeInactive` is used by admin previews only. */
export async function getProductBySlug(slug, { includeInactive = false } = {}) {
  const p = await one(
    `SELECT p.*, c.slug AS category_slug, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.slug = ? ${includeInactive ? '' : `AND ${VISIBLE}`}`,
    [slug],
  );
  if (!p) throw httpError(404, 'Product not found');
  const [variants, images, reviewStats, reviews] = await Promise.all([
    query(`SELECT * FROM product_variants v WHERE v.product_id = ? ${includeInactive ? '' : 'AND v.is_active = 1'} ORDER BY v.sort_order, v.id`, [p.id]),
    query('SELECT id, variant_id, storage_key, alt_text, width, height, is_primary, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order, id', [p.id]),
    one("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE product_id = ? AND status = 'approved'", [p.id]),
    query("SELECT id, author_name, rating, title, body, created_at FROM reviews WHERE product_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 20", [p.id]),
  ]);
  if (!variants.length) throw httpError(404, 'Product not found');
  const activeVariantIds = new Set(variants.map((v) => v.id));
  const usableImages = images.filter((i) => i.variant_id === null || activeVariantIds.has(i.variant_id));
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    badge: p.badge,
    category: { slug: p.category_slug, name: p.category_name },
    shortDescription: p.short_description,
    description: p.description,
    benefits: parseJson(p.benefits, []),
    ingredients: p.ingredients,
    usageInstructions: p.usage_instructions,
    specifications: parseJson(p.specifications, []).filter((s) => s.value),
    dimensions: p.length_mm ? { length: p.length_mm, width: p.width_mm, height: p.height_mm } : null,
    weightGrams: p.weight_grams,
    seo: { title: p.seo_title || `${p.name} | Nature Blends`, description: p.seo_description || p.short_description || '' },
    images: usableImages.map((i) => ({ id: i.id, key: i.storage_key, alt: i.alt_text || p.name, variantId: i.variant_id, isPrimary: !!i.is_primary, width: i.width, height: i.height })),
    variants: variants.map((v) => variantDto(v, usableImages)),
    rating: reviewStats.n ? { count: Number(reviewStats.n), average: Number(Number(reviewStats.avg).toFixed(1)) } : null,
    reviews,
    status: p.status,
    updatedAt: p.updated_at,
  };
}

export async function relatedProducts(product, limit = 4) {
  const { items } = await listProducts({ category: product.category.slug, pageSize: limit + 1 });
  const same = items.filter((i) => i.id !== product.id);
  if (same.length >= limit) return same.slice(0, limit);
  const more = (await listProducts({ featured: true, pageSize: limit + 4 })).items.filter((i) => i.id !== product.id && !same.some((s) => s.id === i.id));
  return [...same, ...more].slice(0, limit);
}

export async function sitemapEntries() {
  const [products, categories] = await Promise.all([
    query(`SELECT p.slug, p.updated_at FROM products p JOIN categories c ON c.id = p.category_id WHERE ${VISIBLE}`),
    query('SELECT slug, updated_at FROM categories WHERE is_active = 1'),
  ]);
  return { products, categories };
}

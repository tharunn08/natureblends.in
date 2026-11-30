import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query, one, transaction, json } from '../../src/db.js';
import { config } from '../../src/config.js';
import { categories, products, shippingMethods } from '../../db/seed-data/catalog.js';
import { DEFAULTS } from '../../src/services/settings.js';
import { processImage, renditionsExist, renditionPaths } from '../../src/lib/images.js';

const SEED_ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../seed-assets');

/**
 * Idempotent catalogue seed.
 *   - Inserts categories, products, variants, images, shipping methods and settings ONLY when missing
 *     (matched by slug / SKU / code / key). Existing rows are never updated, so admin edits to prices,
 *     stock, descriptions and images always survive re-seeding and redeploys.
 *   - Generates image renditions into UPLOAD_DIR only when they are not already there.
 *   - Never creates admin accounts and never creates orders or customers.
 */
const CATALOG_MARKER = 'system.catalog_seeded_at';

/** Generate missing renditions for every seed image (safe to run in the background after the server is up). */
export async function ensureSeedRenditions({ log = console } = {}) {
  const stats = { renditions: 0 };
  await ensureRenditions(stats, log);
  return stats;
}

export async function seed({ log = console, renditions = true } = {}) {
  const stats = { categories: 0, products: 0, variants: 0, images: 0, renditions: 0, settings: 0, shipping: 0 };

  // New settings keys from later releases are always added (insert-if-missing, never overwritten).
  for (const [key, value] of Object.entries(DEFAULTS)) {
    const r = await query('INSERT IGNORE INTO settings (`key`, value) VALUES (?, ?)', [key, json(value)]);
    stats.settings += r.affectedRows;
  }

  // The starter catalogue is inserted once per database. After that the admin owns it: anything they archive,
  // rename or remove is never re-created by a later boot or redeploy.
  const alreadySeeded = await one('SELECT 1 AS ok FROM settings WHERE `key` = ?', [CATALOG_MARKER]);
  if (!alreadySeeded) await seedCatalog(stats);
  await addGalleryImagesOnce(stats);

  if (renditions) await ensureRenditions(stats, log);
  log.info('seed_complete', { ...stats, catalog: alreadySeeded ? 'kept (already seeded)' : 'inserted' });
  return stats;
}

async function seedCatalog(stats) {
  for (const c of categories) {
    const r = await query('INSERT IGNORE INTO categories (name, slug, description, sort_order) VALUES (?, ?, ?, ?)', [c.name, c.slug, c.description, c.sort_order]);
    stats.categories += r.affectedRows;
  }

  for (const s of shippingMethods) {
    const r = await query(
      'INSERT IGNORE INTO shipping_methods (code, name, description, rate_paise, free_above_paise, eta_text, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [s.code, s.name, s.description, s.rate, s.free_above, s.eta_text, s.sort_order],
    );
    stats.shipping += r.affectedRows;
  }

  for (const [pi, p] of products.entries()) {
    const category = await one('SELECT id FROM categories WHERE slug = ?', [p.category]);
    if (!category) throw new Error(`Seed category ${p.category} missing`);
    await transaction(async (conn) => {
      let product = await one('SELECT id FROM products WHERE slug = ?', [p.slug], conn);
      if (!product) {
        const r = await query(
          `INSERT INTO products (category_id, name, slug, badge, short_description, description, benefits, ingredients, usage_instructions, specifications,
             status, is_visible, is_featured, length_mm, width_mm, height_mm, seo_title, seo_description, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3) - INTERVAL ? SECOND)`,
          [category.id, p.name, p.slug, p.badge, p.short_description, p.description, json(p.benefits), p.ingredients, p.usage_instructions, json(p.specifications),
            p.is_featured ? 1 : 0, p.length_mm || null, p.width_mm || null, p.height_mm || null, `${p.name} | Nature Blends`, p.short_description, products.length - pi],
          conn,
        );
        product = { id: r.insertId };
        stats.products++;
        for (const [i, img] of (p.images || []).entries()) await addImage(conn, product.id, null, img, i, stats);
      }
      for (const [vi, v] of p.variants.entries()) {
        if (await one('SELECT id FROM product_variants WHERE sku = ?', [v.sku], conn)) continue;
        const r = await query(
          `INSERT INTO product_variants (product_id, sku, name, attributes, price_paise, stock, low_stock_threshold, is_active, is_default, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, 10, ?, ?, ?)`,
          [product.id, v.sku, v.name, json(v.attributes), v.price, v.stock, v.is_active === false ? 0 : 1, v.is_default ? 1 : 0, vi],
          conn,
        );
        stats.variants++;
        await query("INSERT INTO price_history (variant_id, old_price_paise, new_price_paise, source) VALUES (?, NULL, ?, 'seed')", [r.insertId, v.price], conn);
        if (v.stock > 0) {
          await query("INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, note) VALUES (?, ?, ?, 'initial', 'Initial seed stock (placeholder)')", [r.insertId, v.stock, v.stock], conn);
        }
        for (const [i, img] of (v.images || []).entries()) await addImage(conn, product.id, r.insertId, img, i, stats);
      }
    });
  }

  await query('INSERT IGNORE INTO settings (`key`, value) VALUES (?, ?)', [CATALOG_MARKER, json(new Date().toISOString())]);
}

const GALLERY_MARKER = 'system.catalog_gallery_packshots_at';

/**
 * Release 2 added a second "packshot" image per product/scent (`gallery: true` in the seed data). Databases seeded
 * before that get those images appended exactly once — after any existing images, never as the primary, and only
 * for products/variants that still exist. Nothing else is touched, and a packshot the admin deletes stays deleted.
 */
async function addGalleryImagesOnce(stats) {
  if (await one('SELECT 1 AS ok FROM settings WHERE `key` = ?', [GALLERY_MARKER])) return;
  stats.galleryImages = 0;
  for (const p of products) {
    const product = await one('SELECT id FROM products WHERE slug = ?', [p.slug]);
    if (!product) continue;
    const targets = [
      ...(p.images || []).filter((i) => i.gallery).map((img) => ({ img, variantId: null })),
      ...p.variants.flatMap((v) => (v.images || []).filter((i) => i.gallery).map((img) => ({ img, sku: v.sku }))),
    ];
    for (const t of targets) {
      let variantId = t.variantId;
      if (t.sku) {
        const v = await one('SELECT id FROM product_variants WHERE sku = ? AND product_id = ?', [t.sku, product.id]);
        if (!v) continue;
        variantId = v.id;
      }
      const exists = await one(
        'SELECT id FROM product_images WHERE product_id = ? AND storage_key = ? AND variant_id <=> ?',
        [product.id, t.img.key, variantId],
      );
      if (exists) continue;
      const { next } = await one('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM product_images WHERE product_id = ? AND variant_id <=> ?', [product.id, variantId]);
      await addImage(null, product.id, variantId, { ...t.img, primary: false }, next, stats);
      stats.galleryImages++;
    }
  }
  await query('INSERT IGNORE INTO settings (`key`, value) VALUES (?, ?)', [GALLERY_MARKER, json(new Date().toISOString())]);
}

/** Renditions for every seed image key (also repairs a wiped/new UPLOAD_DIR without touching the DB). */
async function ensureRenditions(stats, log) {
  const keys = new Set(products.flatMap((p) => [...(p.images || []), ...p.variants.flatMap((v) => v.images || [])].map((i) => i.key)));
  await fs.mkdir(config.uploadDir, { recursive: true });
  let imageEngine = true;
  for (const key of keys) {
    if (await renditionsExist(config.uploadDir, key)) continue;
    const master = path.join(SEED_ASSETS, `${key}.webp`);
    if (imageEngine) {
      try {
        await processImage(await fs.readFile(master), config.uploadDir, key);
        stats.renditions++;
        continue;
      } catch (err) {
        // The native image library may be unavailable on some hosts (e.g. an old glibc). The seed masters are
        // already web-ready WebP, so fall back to serving the master for every size rather than failing to boot.
        if (!isImageEngineUnavailable(err)) throw err;
        imageEngine = false;
        log.warn?.('seed_image_engine_unavailable', { err: err.message });
      }
    }
    await fs.mkdir(path.dirname(path.join(config.uploadDir, key)), { recursive: true });
    for (const target of renditionPaths(config.uploadDir, key)) await fs.copyFile(master, target);
    stats.renditionsCopied = (stats.renditionsCopied || 0) + 1;
  }
}

async function addImage(conn, productId, variantId, img, sortOrder, stats) {
  await query(
    'INSERT INTO product_images (product_id, variant_id, storage_key, original_filename, alt_text, sort_order, is_primary) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [productId, variantId, img.key, img.file.slice(0, 200), img.alt, sortOrder, img.primary ? 1 : 0],
    conn,
  );
  stats.images++;
}

function isImageEngineUnavailable(err) {
  const text = `${err?.code || ''} ${err?.message || ''}`;
  return /ERR_MODULE_NOT_FOUND|ERR_DLOPEN_FAILED|Could not load the "sharp" module|GLIBC|sharp/i.test(text) && !/Unsupported or corrupt image/.test(text);
}

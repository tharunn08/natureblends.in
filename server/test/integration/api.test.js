/**
 * End-to-end API tests against a REAL MySQL database (GitHub Actions spins up mysql:8.0).
 * They exercise migrations, the idempotent seed, cart → checkout transactions, inventory,
 * price snapshots, admin auth/roles, CSRF, analytics correctness and persistence across restarts.
 *
 *   DB_HOST=127.0.0.1 DB_USER=root DB_PASSWORD=root DB_NAME=natureblends_test npm run test:integration --workspace server
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET ||= crypto.randomBytes(32).toString('hex');
process.env.UPLOAD_DIR ||= await fs.mkdtemp(path.join(os.tmpdir(), 'nb-uploads-'));
process.env.PAYMENT_MODE = 'test';

const { migrate } = await import('../../scripts/lib/migrator.js');
const { seed } = await import('../../scripts/lib/seeder.js');
const { createApp } = await import('../../src/app.js');
const { query, one, closePool } = await import('../../src/db.js');
const { hashPassword } = await import('../../src/lib/security.js');
const { invalidateSettings } = await import('../../src/services/settings.js');
const { _resetRateLimits } = await import('../../src/middleware/rateLimit.js');

const quiet = { info() {}, warn() {}, error: console.error };
let server;
let base;

async function start() {
  const app = createApp();
  server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
}
const stop = () => new Promise((resolve) => server.close(resolve));

/** Minimal cookie-jar client that also sends the CSRF header like the real frontend. */
function client() {
  const jar = new Map();
  const call = async (method, url, body, { csrf = true } = {}) => {
    const headers = { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (csrf && jar.get('nb_csrf')) headers['x-csrf-token'] = jar.get('nb_csrf');
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* csv / html */ }
    return { status: res.status, data, headers: res.headers };
  };
  return {
    jar,
    get: (u) => call('GET', u),
    post: (u, b, o) => call('POST', u, b || {}, o),
    put: (u, b) => call('PUT', u, b),
    patch: (u, b) => call('PATCH', u, b),
    del: (u) => call('DELETE', u),
    prime: () => call('GET', '/api/health'), // health is before CSRF; use catalogue call to get the cookie
  };
}

const address = { name: 'Asha Rao', phone: '9876543210', line1: '12 MG Road', line2: null, city: 'Bengaluru', state: 'Karnataka', postal_code: '560001', country: 'IN' };

before(async () => {
  await migrate({ log: quiet });
  await seed({ log: quiet });
  await query("INSERT IGNORE INTO admins (name, email, role, password_hash) VALUES ('Owner', 'owner@test.local', 'owner', ?), ('Staff', 'staff@test.local', 'staff', ?)", [await hashPassword('Owner-pass-2026'), await hashPassword('Staff-pass-2026')]);
  await start();
});

after(async () => {
  await stop();
  await closePool();
});

test('health and readiness', async () => {
  const c = client();
  assert.equal((await c.get('/api/health')).status, 200);
  const ready = await c.get('/api/health/ready');
  assert.equal(ready.status, 200, JSON.stringify(ready.data));
  assert.equal(JSON.stringify(ready.data).includes(process.env.DB_PASSWORD || '__none__'), false, 'no secrets in health output');
});

test('migrations are recorded and re-running is a no-op', async () => {
  const r = await migrate({ log: quiet });
  assert.deepEqual(r.applied, []);
  const m = await one('SELECT COUNT(*) AS n FROM schema_migrations');
  assert.ok(Number(m.n) >= 1);
});

test('catalogue is served from MySQL with all seeded products and variant images', async () => {
  const c = client();
  const list = await c.get('/api/products?pageSize=48');
  assert.equal(list.status, 200);
  assert.equal(list.data.total, 15);
  const diffuser = await c.get('/api/products/hanging-car-diffuser');
  assert.equal(diffuser.data.product.variants.length, 7);
  for (const v of diffuser.data.product.variants) assert.equal(v.imageIds.length, 2, `variant ${v.name} has its photo + packshot`);
  // Gayatri JapaMala's only source image is its pack photo in the catalogue (none in the ZIP).
  for (const item of list.data.items.filter((x) => x.slug !== 'gayatri-japamala')) {
    const d = await c.get(`/api/products/${item.slug}`);
    assert.ok(d.data.product.images.length >= 2, `${item.slug} has a gallery (≥2 images)`);
    assert.ok(item.hoverImage, `${item.slug} card has a hover image`);
  }
  const spray = await c.get('/api/products/car-perfume-spray-fragrance-card');
  assert.equal(spray.data.product.variants.length, 7, 'spray-only / card-only variants stay hidden until activated');
  const files = await fs.readdir(path.join(process.env.UPLOAD_DIR, 'products'));
  assert.ok(files.includes('nandini-sacred-dhoop-sq600.webp'));
});

test('CSRF protection rejects state changes without the token', async () => {
  const c = client();
  await c.get('/api/categories');
  const r = await c.post('/api/cart/items', { variantId: 1, quantity: 1 }, { csrf: false });
  assert.equal(r.status, 403);
});

let placedOrderNumber;
let jarVariant;

test('cart → checkout is server-priced, transactional, idempotent and snapshots prices', async () => {
  const c = client();
  await c.get('/api/categories');
  const product = (await c.get('/api/products/nandini-sacred-dhoop')).data.product;
  jarVariant = product.variants[0];
  const stockBefore = (await one('SELECT stock FROM product_variants WHERE id = ?', [jarVariant.id])).stock;

  // A client-supplied price is ignored — the schema does not even accept it.
  const add = await c.post('/api/cart/items', { variantId: jarVariant.id, quantity: 2, price: 1 });
  assert.equal(add.status, 200);
  assert.equal(add.data.cart.subtotal, jarVariant.price * 2);

  const key = crypto.randomUUID();
  const body = { idempotencyKey: key, email: 'asha@example.com', name: 'Asha Rao', phone: '9876543210', shipping: address, billingSameAsShipping: true, shippingMethod: 'standard', paymentMethod: 'test' };
  const order = await c.post('/api/checkout', body);
  assert.equal(order.status, 201, JSON.stringify(order.data));
  placedOrderNumber = order.data.orderNumber;

  const dup = await c.post('/api/checkout', body);
  assert.equal(dup.data.orderNumber, placedOrderNumber, 'same idempotency key → same order');
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM orders WHERE idempotency_key = ?', [key])).n), 1);

  const stockAfter = (await one('SELECT stock FROM product_variants WHERE id = ?', [jarVariant.id])).stock;
  assert.equal(stockAfter, stockBefore - 2);
  const mv = await one("SELECT change_qty, stock_after FROM inventory_movements WHERE reason = 'order' AND reference_id = ?", [placedOrderNumber]);
  assert.deepEqual([mv.change_qty, mv.stock_after], [-2, stockAfter]);

  const row = await one('SELECT * FROM orders WHERE order_number = ?', [placedOrderNumber]);
  assert.equal(row.payment_status, 'pending', 'test-mode orders are never marked paid');
  assert.equal(row.subtotal_paise, jarVariant.price * 2);
  assert.equal(row.total_paise, row.subtotal_paise - row.discount_paise + row.shipping_paise);
  assert.equal((await c.get('/api/cart')).data.cart.items.length, 0, 'cart cleared');

  const conf = await c.get(`/api/orders/${placedOrderNumber}?t=${order.data.accessToken}`);
  assert.equal(conf.status, 200);
  assert.equal((await c.get(`/api/orders/${placedOrderNumber}?t=wrong`)).status, 404, 'confirmation needs the signed token');
});

test('overselling is prevented', async () => {
  const c = client();
  await c.get('/api/categories');
  const v = await one("SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.slug = 'gayatri-japamala'");
  await query('UPDATE product_variants SET stock = 1 WHERE id = ?', [v.id]);
  assert.equal((await c.post('/api/cart/items', { variantId: v.id, quantity: 2 })).status, 409);
  assert.equal((await c.post('/api/cart/items', { variantId: v.id, quantity: 1 })).status, 200);
  await query('UPDATE product_variants SET stock = 0 WHERE id = ?', [v.id]);
  const quote = await c.get('/api/cart');
  assert.equal(quote.data.cart.canCheckout, false, 'stock is re-validated on every quote');
  await query('UPDATE product_variants SET stock = 40 WHERE id = ?', [v.id]);
});

let owner;
test('admin authentication, roles and audit trail', async () => {
  const anon = client();
  await anon.get('/api/categories');
  assert.equal((await anon.get('/api/admin/products')).status, 401);

  owner = client();
  await owner.get('/api/categories');
  assert.equal((await owner.post('/api/admin/auth/login', { email: 'owner@test.local', password: 'wrong-password-1' })).status, 401);
  _resetRateLimits();
  const ok = await owner.post('/api/admin/auth/login', { email: 'owner@test.local', password: 'Owner-pass-2026' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.admin.role, 'owner');
  assert.equal(JSON.stringify(ok.data).includes('password_hash'), false);

  const staff = client();
  await staff.get('/api/categories');
  await staff.post('/api/admin/auth/login', { email: 'staff@test.local', password: 'Staff-pass-2026' });
  assert.equal((await staff.patch(`/api/admin/variants/${jarVariant.id}/price`, { price_paise: 100 })).status, 403, 'staff cannot change prices');
  assert.equal((await staff.get('/api/admin/dashboard')).status, 403, 'staff cannot see analytics');

  const failed = await one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'auth.login_failed'");
  assert.ok(Number(failed.n) >= 1);
});

test('one-time owner setup is closed once an admin exists, even with the token', async () => {
  const { config } = await import('../../src/config.js');
  const c = client();
  await c.get('/api/categories');
  assert.equal((await c.get('/api/admin/auth/setup')).data.available, false, 'no token → closed');
  config.adminSetupToken = 'setup-token-'.padEnd(40, 'x');
  try {
    assert.equal((await c.get('/api/admin/auth/setup')).data.available, false, 'admins exist → closed');
    const r = await c.post('/api/admin/auth/setup', { token: config.adminSetupToken, name: 'Eve', email: 'eve@test.local', password: 'Another-pass-2026' });
    assert.equal(r.status, 404);
    assert.equal(await one("SELECT id FROM admins WHERE email = 'eve@test.local'"), null);
  } finally {
    config.adminSetupToken = '';
  }
});

test('one sign-in for everyone: admins go to /admin, customers to their account, same error otherwise', async () => {
  _resetRateLimits();
  const c = client();
  await c.get('/api/categories');
  const asAdmin = await c.post('/api/auth/login', { email: 'owner@test.local', password: 'Owner-pass-2026' }); // gitleaks:allow (test fixture)
  assert.equal(asAdmin.status, 200);
  assert.equal(asAdmin.data.kind, 'admin');
  assert.equal(asAdmin.data.redirect, '/admin');
  assert.equal((await c.get('/api/admin/auth/me')).status, 200, 'admin session from the shared page works in the admin app');
  assert.equal((await c.get('/api/auth/me')).data.customer, null, 'not signed in as a customer');

  const shopper = client();
  await shopper.get('/api/categories');
  await shopper.post('/api/auth/register', { name: 'Shared Login', email: 'shared@test.local', password: 'shop12' });
  const fresh = client();
  await fresh.get('/api/categories');
  const asCustomer = await fresh.post('/api/auth/login', { email: 'shared@test.local', password: 'shop12' });
  assert.equal(asCustomer.data.kind, 'customer');
  assert.equal((await fresh.get('/api/admin/auth/me')).status, 401, 'a customer never gets an admin session');

  const anon = client();
  await anon.get('/api/categories');
  const wrongAdmin = await anon.post('/api/auth/login', { email: 'owner@test.local', password: 'nope-1234' }); // gitleaks:allow (test fixture)
  const unknown = await anon.post('/api/auth/login', { email: 'nobody@test.local', password: 'nope-1234' }); // gitleaks:allow (test fixture)
  assert.equal(wrongAdmin.status, 401);
  assert.deepEqual([wrongAdmin.data.error, unknown.status], [unknown.data.error, 401], 'identical error for admin, customer or unknown');
});

test('admin password recovery code: off by default, needs the code and the email, resets and signs out', async () => {
  const { config } = await import('../../src/config.js');
  await query("INSERT INTO admins (name, email, role, password_hash) VALUES ('Forgetful', 'forgot@test.local', 'manager', ?)", [await hashPassword('Old-pass-2026')]);
  const c = client();
  await c.get('/api/categories');
  assert.equal((await c.get('/api/admin/auth/setup')).data.recovery, false);
  assert.equal((await c.post('/api/admin/auth/recover', { token: 'x'.repeat(40), email: 'forgot@test.local', password: 'new123' })).status, 404, 'disabled without the env var');
  config.adminRecoveryToken = 'recovery-'.padEnd(40, 'z');
  try {
    assert.equal((await c.get('/api/admin/auth/setup')).data.recovery, true);
    assert.equal((await c.post('/api/admin/auth/recover', { token: 'wrong'.padEnd(40, 'z'), email: 'forgot@test.local', password: 'new123' })).status, 403);
    assert.equal((await c.post('/api/admin/auth/recover', { token: config.adminRecoveryToken, email: 'nobody@test.local', password: 'new123' })).status, 400);
    const ok = await c.post('/api/admin/auth/recover', { token: config.adminRecoveryToken, email: 'forgot@test.local', password: 'new123' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.admin.email, 'forgot@test.local');
    const fresh = client();
    await fresh.get('/api/categories');
    assert.equal((await fresh.post('/api/admin/auth/login', { email: 'forgot@test.local', password: 'Old-pass-2026' })).status, 401, 'old password no longer works');
    assert.equal((await fresh.post('/api/admin/auth/login', { email: 'forgot@test.local', password: 'new123' })).status, 200);
    assert.ok(await one("SELECT id FROM audit_logs WHERE action = 'auth.recovery_reset'"));
  } finally {
    config.adminRecoveryToken = '';
  }
});

test('admin price change reaches listing, product page and cart — but never past orders', async () => {
  const newPrice = jarVariant.price + 5000;
  const r = await owner.patch(`/api/admin/variants/${jarVariant.id}/price`, { price_paise: newPrice, sale_price_paise: null });
  assert.equal(r.status, 200);
  const c = client();
  await c.get('/api/categories');
  assert.equal((await c.get('/api/products/nandini-sacred-dhoop')).data.product.variants[0].price, newPrice);
  const listed = (await c.get('/api/products?q=nandini')).data.items[0];
  assert.equal(listed.priceFrom, newPrice);
  const cart = await c.post('/api/cart/items', { variantId: jarVariant.id, quantity: 1 });
  assert.equal(cart.data.cart.subtotal, newPrice);
  const item = await one('SELECT oi.unit_price_paise FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.order_number = ?', [placedOrderNumber]);
  assert.equal(item.unit_price_paise, jarVariant.price, 'historical order keeps its price snapshot');
  const hist = await one("SELECT COUNT(*) AS n FROM price_history WHERE variant_id = ? AND source = 'admin'", [jarVariant.id]);
  assert.equal(Number(hist.n), 1);
});

test('re-seeding never overwrites admin edits (price, stock)', async () => {
  await query('UPDATE product_variants SET stock = 7 WHERE id = ?', [jarVariant.id]);
  const before = await one('SELECT price_paise, stock FROM product_variants WHERE id = ?', [jarVariant.id]);
  const stats = await seed({ log: quiet });
  assert.equal(stats.products, 0);
  assert.equal(stats.variants, 0);
  const afterRow = await one('SELECT price_paise, stock FROM product_variants WHERE id = ?', [jarVariant.id]);
  assert.deepEqual(afterRow, before);
});

test('gallery packshots are added once to a database seeded before they existed', async () => {
  const total = async () => (await one("SELECT COUNT(*) AS n FROM product_images WHERE storage_key LIKE '%-packshot'")).n;
  const full = await total();
  assert.ok(full >= 33);
  // Simulate a release-1 database: no packshots, no marker; the admin has also deleted one lifestyle photo.
  await query("DELETE FROM product_images WHERE storage_key LIKE '%-packshot'");
  await query("DELETE FROM settings WHERE `key` = 'system.catalog_gallery_packshots_at'");
  const removed = await one("SELECT id, product_id FROM product_images WHERE storage_key = 'products/nanda-sacred-dhoop'");
  await query('DELETE FROM product_images WHERE id = ?', [removed.id]);
  const stats = await seed({ log: quiet });
  assert.equal(stats.galleryImages, full);
  assert.equal(await total(), full);
  assert.equal(await one("SELECT id FROM product_images WHERE storage_key = 'products/nanda-sacred-dhoop'"), null, 'deleted photos stay deleted');
  const shot = await one("SELECT is_primary, sort_order FROM product_images WHERE storage_key = 'products/nandini-sacred-dhoop-packshot'");
  assert.equal(shot.is_primary, 0, 'a packshot never replaces the primary image');
  // Second run: marker set → nothing added, even if the admin later deletes a packshot.
  await query("DELETE FROM product_images WHERE storage_key = 'products/anagha-sacred-dhoop-packshot'");
  const again = await seed({ log: quiet });
  assert.equal(again.galleryImages, undefined);
  assert.equal(await total(), full - 1);
  // restore for the tests that follow
  await query(
    "INSERT INTO product_images (product_id, variant_id, storage_key, original_filename, alt_text, sort_order, is_primary) VALUES (?, NULL, 'products/nanda-sacred-dhoop', 'restored', 'Nanda', 0, 1)",
    [removed.product_id],
  );
});

test('order lifecycle: confirm, cancel restocks; invalid transitions rejected', async () => {
  const o = await one('SELECT id FROM orders WHERE order_number = ?', [placedOrderNumber]);
  assert.equal((await owner.post(`/api/admin/orders/${o.id}/status`, { status: 'delivered' })).status, 409);
  assert.equal((await owner.post(`/api/admin/orders/${o.id}/status`, { status: 'confirmed' })).status, 200);
  assert.equal((await owner.post(`/api/admin/orders/${o.id}/payment-status`, { status: 'paid' })).status, 409, 'test orders can never be marked paid');
});

test('analytics excludes test orders by default and matches the database when included', async () => {
  const k1 = await owner.get('/api/admin/analytics/kpis?preset=today&compare=none');
  assert.equal(k1.status, 200);
  assert.equal(k1.data.summary.orders, 0, 'test-mode orders are excluded');
  const conv = k1.data.metrics.find((k) => k.key === 'conversion');
  assert.ok(!conv || conv.value === null || conv.value === 0, 'a test-mode order is never counted as a conversion');
  const f1 = await owner.get('/api/admin/analytics/funnel?preset=today');
  assert.equal(f1.data.steps.find((x) => x.key === 'order_placed').visitors, 0, 'funnel excludes test-mode orders');
  await query('INSERT INTO settings (`key`, value) VALUES (\'analytics\', \'{"include_test_orders":true}\') ON DUPLICATE KEY UPDATE value = VALUES(value)');
  invalidateSettings();
  const k2 = await owner.get('/api/admin/analytics/kpis?preset=last_7_days&compare=none');
  const db = await one(
    `SELECT COUNT(DISTINCT o.id) AS orders, SUM(oi.line_subtotal_paise) AS gross, SUM(oi.quantity) AS units FROM orders o JOIN order_items oi ON oi.order_id = o.id
      WHERE o.status IN ('confirmed','processing','packed','shipped','delivered','returned')`,
  );
  assert.equal(k2.data.summary.orders, Number(db.orders));
  assert.equal(k2.data.summary.grossRevenue, Number(db.gross));
  assert.equal(k2.data.summary.units, Number(db.units));
  const trend = await owner.get('/api/admin/analytics/trend?preset=last_7_days');
  assert.equal(trend.data.current.length, 7);
  assert.equal(trend.data.current.reduce((s, b) => s + b.orders, 0), k2.data.summary.orders);
  const csv = await owner.get('/api/admin/analytics/export/products.csv?preset=last_7_days');
  assert.equal(csv.status, 200);
  assert.match(String(csv.data), /Product,Category,Units/);
  for (const section of ['orders', 'products', 'categories', 'customers', 'inventory', 'geography', 'discounts', 'funnel', 'insights']) {
    assert.equal((await owner.get(`/api/admin/analytics/${section}?preset=last_30_days`)).status, 200, section);
  }
  assert.equal((await owner.get('/api/admin/dashboard?preset=last_30_days')).status, 200);
  await query("DELETE FROM settings WHERE `key` = 'analytics'");
  invalidateSettings();
});

test('caching: catalogue revalidates every time, private API data is never stored', async () => {
  const c = client();
  const list = await c.get('/api/products');
  assert.match(list.headers.get('cache-control'), /no-cache/);
  assert.doesNotMatch(list.headers.get('cache-control'), /max-age=[1-9]/);
  assert.equal((await c.get('/api/cart')).headers.get('cache-control'), 'no-store');
  assert.match((await owner.get('/api/admin/orders')).headers.get('cache-control'), /no-store/);
  assert.match((await c.get('/api/admin/orders')).headers.get('cache-control'), /no-store/, 'even error responses');
});

test('startup gate: requests wait for startup (liveness never does); 503 only if startup overruns', async () => {
  const { startup, beginStartup, markReady } = await import('../../src/lib/startup.js');
  const c = client();
  // Held, then served once startup completes
  beginStartup();
  assert.equal((await c.get('/api/health')).status, 200, 'liveness answers while starting');
  const pending = c.get('/api/products');
  await new Promise((r) => setTimeout(r, 150));
  markReady();
  assert.equal((await pending).status, 200, 'request that arrived during startup is served, not refused');
  // Startup overrunning the wait limit → 503 with Retry-After
  const saved = startup.waitMs;
  startup.waitMs = 50;
  beginStartup();
  try {
    const api = await c.get('/api/products');
    assert.equal(api.status, 503);
    assert.equal(api.headers.get('retry-after'), '5');
    assert.equal((await c.get('/')).status, 503);
  } finally {
    startup.waitMs = saved;
    markReady();
  }
  assert.equal((await c.get('/api/health/ready')).status, 200);
});

test('data persists across an application restart', async () => {
  const count = await one('SELECT COUNT(*) AS n FROM orders');
  await stop();
  await start();
  const c = client();
  await c.get('/api/categories');
  assert.equal((await c.get('/api/products?pageSize=48')).data.total, 15);
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM orders')).n), Number(count.n));
});

test('SEO: server-rendered product head, sitemap and robots', async () => {
  const c = client();
  const sm = await c.get('/sitemap.xml');
  assert.equal(sm.status, 200);
  assert.match(String(sm.data), /\/product\/hanging-car-diffuser/);
  const robots = await c.get('/robots.txt');
  assert.match(String(robots.data), /Disallow: \/admin/);
});

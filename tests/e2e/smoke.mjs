#!/usr/bin/env node
/* global document */
/**
 * Browser smoke test (Playwright library, Chromium) — desktop and mobile viewports.
 * Walks the critical shopper journey and the admin entry point:
 *   home → shop → category filter → product → variant switch → add to cart → cart drawer → checkout (test mode)
 *   → order confirmation → track order page → shared sign-in as admin → dashboard → analytics → product editor
 *
 *   BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… node tests/e2e/smoke.mjs
 * Screenshots are written to tests/e2e/artifacts/ (uploaded by CI).
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'artifacts');
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = async (name, fn) => {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); } catch (err) { results.push({ name, ok: false, error: err.message.split('\n')[0] }); }
};
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

const browser = await chromium.launch();
for (const device of [{ name: 'desktop', viewport: { width: 1440, height: 900 } }, { name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
  const ctx = await browser.newContext({ viewport: device.viewport, isMobile: device.isMobile, hasTouch: device.hasTouch });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: path.join(out, `${device.name}-${n}.png`) });
  const d = (n) => `[${device.name}] ${n}`;

  await check(d('homepage renders hero, categories and products'), async () => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    expect((await page.locator('.cat-tile').count()) === 6, 'expected 6 category tiles');
    expect((await page.locator('.card .info').count()) >= 4, 'expected product cards');
    await shot('home');
  });
  await check(d('mobile menu / navigation to shop'), async () => {
    if (device.isMobile) {
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Shop all' }).click();
    } else {
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Shop all' }).click();
    }
    await page.waitForURL(/\/shop/);
    await page.waitForFunction(() => document.querySelectorAll('.listing .card .info').length >= 15, null, { timeout: 15000 });
    const n = await page.locator('.listing .card .info').count();
    expect(n === 15, `expected 15 products, got ${n}`);
  });
  await check(d('category filter and search'), async () => {
    await page.goto(`${BASE}/category/sacred-dhoop`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
    expect((await page.locator('.listing .card .info').count()) === 6, 'expected 6 Sacred Dhoop products');
    await page.goto(`${BASE}/search?q=neem`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
    expect((await page.locator('.listing .card .info').count()) >= 2, 'search "neem" should find Shuddhi Neem products');
  });
  await check(d('product page: gallery, variant switch updates image, price and SKU'), async () => {
    await page.goto(`${BASE}/product/hanging-car-diffuser`, { waitUntil: 'networkidle' });
    const sku1 = await page.getByText(/^SKU /).textContent();
    const img1 = await page.locator('.gallery .main img').getAttribute('src');
    await page.getByRole('button', { name: 'Night Queen' }).click();
    const sku2 = await page.getByText(/^SKU /).textContent();
    const img2 = await page.locator('.gallery .main img').getAttribute('src');
    expect(sku1 !== sku2, 'SKU should change with variant');
    expect(img1 !== img2 && img2.includes('night-queen'), 'image should switch to the Night Queen image');
    await shot('product');
  });
  await check(d('add to cart opens drawer with server-priced line'), async () => {
    await page.locator('.pdp-info').getByRole('button', { name: /Add to cart/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Your cart' });
    await drawer.waitFor();
    await drawer.getByText('Hanging Car Diffuser').waitFor();
    await shot('cart');
    await drawer.getByRole('button', { name: /Checkout/ }).click();
    await page.waitForURL(/\/checkout/);
  });
  await check(d('checkout in test mode → confirmation'), async () => {
    await page.getByLabel('Email', { exact: true }).fill(`e2e-${device.name}@example.com`);
    await page.locator('section').nth(0).getByLabel('Full name').fill('E2E Shopper');
    await page.getByLabel('Mobile number').fill('9876543210');
    const addr = page.locator('section').nth(1);
    await addr.getByLabel('Full name').fill('E2E Shopper');
    await addr.getByLabel('Phone').fill('9876543210');
    await addr.getByLabel('Address line 1').fill('12 MG Road');
    await addr.getByLabel('City').fill('Bengaluru');
    await addr.getByLabel('PIN code').fill('560001');
    await addr.getByLabel('State').selectOption('Karnataka');
    await page.locator('.alert.test').waitFor();
    await shot('checkout');
    await page.getByRole('button', { name: /Place test order/ }).click();
    await page.waitForURL(/\/order\//, { timeout: 15000 });
    await page.getByText(/Order NB-/).first().waitFor();
    await page.getByText(/No payment was collected/).waitFor();
    await shot('confirmation');
  });
  await check(d('track order page renders'), async () => {
    await page.goto(`${BASE}/track-order`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Track your order' }).waitFor();
  });
  await check(d('no uncaught page errors'), async () => expect(errors.length === 0, errors.join(' | ')));
  await ctx.close();
}

if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await check('[admin] login, dashboard, analytics, product editor', async () => {
    // One shared sign-in page: /admin sends signed-out visitors to /login, which routes admins back to /admin.
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await page.waitForURL(/\/login\?next=%2Fadmin/, { timeout: 15000 });
    await page.locator('.auth-card').getByLabel('Email', { exact: true }).fill(process.env.ADMIN_EMAIL);
    await page.locator('.auth-card').getByLabel('Password', { exact: true }).fill(process.env.ADMIN_PASSWORD);
    await page.locator('.auth-card').getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/admin$/, { timeout: 15000 });
    await page.getByText('Order pipeline').waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(out, 'admin-dashboard.png'), fullPage: true });
    await page.goto(`${BASE}/admin/analytics?section=products`, { waitUntil: 'networkidle' });
    await page.getByText('Product ranking').waitFor();
    await page.goto(`${BASE}/admin/products`, { waitUntil: 'networkidle' });
    await page.locator('.a-table tbody tr').first().click();
    await page.getByRole('tab', { name: /Variants & pricing/ }).click();
    await page.getByText('Orders keep a price snapshot').waitFor();
  });
  await ctx.close();
}

await browser.close();
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? ` (${r.ms} ms)` : ` — ${r.error}`}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);

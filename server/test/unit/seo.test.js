import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHead, injectHead, jsonLd, productLd, escapeHtml } from '../../src/lib/seo.js';
import { sqlValue } from '../../scripts/backup.js';
import { applyBulkForTest } from './helpers/bulk.js';

test('head tags are escaped and JSON-LD cannot break out of its script tag', () => {
  const head = buildHead({ title: 'A "quoted" <title>', description: 'x', canonical: 'https://natureblends.in/', jsonLdBlocks: [{ name: '</script><script>alert(1)</script>' }] });
  assert.ok(head.includes('<title>A &quot;quoted&quot; &lt;title&gt;</title>'));
  assert.ok(!head.includes('</script><script>'));
  assert.equal(jsonLd({ a: '<' }), '{"a":"\\u003c"}');
  assert.equal(escapeHtml(`<a href='x'>`), '&lt;a href=&#39;x&#39;&gt;');
  const html = injectHead('<head><title>x</title><!--app-head--></head>', '<title>y</title>');
  assert.equal(html, '<head><title>y</title></head>');
});

test('product structured data reflects real variants only and omits ratings without reviews', () => {
  const ld = productLd('https://natureblends.in', {
    name: 'Hanging Car Diffuser', slug: 'hanging-car-diffuser', shortDescription: 'd', category: { name: 'Hanging Car Diffusers' },
    images: [{ key: 'products/x' }], rating: null,
    variants: [{ sku: 'A', price: 39900, inStock: true }, { sku: 'B', price: 29900, inStock: false }],
  });
  assert.equal(ld.offers['@type'], 'AggregateOffer');
  assert.equal(ld.offers.lowPrice, '299.00');
  assert.equal(ld.aggregateRating, undefined);
});

test('backup value serialisation handles dates, JSON, buffers and NULL', () => {
  const esc = (s) => `'${String(s).replace(/'/g, "\\'")}'`;
  assert.equal(sqlValue(null, esc), 'NULL');
  assert.equal(sqlValue(42, esc), '42');
  assert.equal(sqlValue(new Date('2026-11-30T10:00:00.123Z'), esc), "'2026-11-30 10:00:00.123'");
  assert.equal(sqlValue({ scent: 'Zen' }, esc), `'{"scent":"Zen"}'`);
  assert.equal(sqlValue(Buffer.from([1, 255]), esc), "X'01ff'");
  // JSON columns: scalars parsed by the driver must be re-encoded as JSON text
  assert.equal(sqlValue('2026-11-30T10:00:00.000Z', esc, { json: true }), `'"2026-11-30T10:00:00.000Z"'`);
  assert.equal(sqlValue(true, esc, { json: true }), "'true'");
  assert.equal(sqlValue(null, esc, { json: true }), 'NULL');
});

test('bulk price rules', () => {
  const v = { sku: 'X', price_paise: 34900, sale_price_paise: null };
  assert.deepEqual(applyBulkForTest(v, 'increase_percent', 10, 0), { price_paise: 38390, sale_price_paise: null });
  assert.deepEqual(applyBulkForTest(v, 'increase_percent', 10, 100), { price_paise: 38400, sale_price_paise: null });
  assert.deepEqual(applyBulkForTest(v, 'set_sale_percent_off', 20, 100), { price_paise: 34900, sale_price_paise: 27900 });
  assert.throws(() => applyBulkForTest(v, 'decrease_amount', 50000, 0));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInsights } from '../../src/lib/insights.js';

const period = (o) => ({ orders: 0, netSales: 0, aov: 0, customers: 0, repeatRate: 0, ...o });

test('no orders → no insights (UI shows an explanatory empty state)', () => {
  assert.deepEqual(buildInsights({ current: period({}), previous: period({}) }), []);
});

test('small samples never produce comparison claims', () => {
  const out = buildInsights({ current: period({ orders: 2, netSales: 90000, aov: 45000 }), previous: period({ orders: 1, netSales: 10000, aov: 10000 }) });
  assert.equal(out.find((i) => i.id === 'revenue-change'), undefined);
});

test('revenue change, rising product, replenishment and category lead are derived from the numbers given', () => {
  const out = buildInsights({
    range: { days: 30 },
    current: period({ orders: 20, netSales: 800000, aov: 40000, customers: 18, repeatRate: 30 }),
    previous: period({ orders: 10, netSales: 400000, aov: 40000, customers: 10, repeatRate: 20 }),
    products: [{ product_id: 7, name: 'Hanging Car Diffuser', units_cur: 12, units_prev: 4 }],
    categories: [{ name: 'Sacred Dhoop', revenue_cur: 600000 }, { name: 'Dhoop Cups', revenue_cur: 200000 }],
    lowStock: [{ variant_id: 3, product_name: 'Nandini Sacred Dhoop', variant_name: 'Glass jar', stock: 4, sold_30d: 30 }],
  });
  const ids = out.map((i) => i.id);
  assert.ok(ids.includes('revenue-change'));
  assert.ok(ids.includes('rising-7'));
  assert.ok(ids.includes('replenish-3'));
  assert.ok(ids.includes('category-lead'));
  assert.ok(ids.includes('repeat-rate'));
  assert.match(out.find((i) => i.id === 'revenue-change').title, /up \+100%/);
  assert.match(out.find((i) => i.id === 'replenish-3').detail, /about 4 days/);
});

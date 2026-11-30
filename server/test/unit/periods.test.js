import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRange, comparisonRange, bucketKeys, bucketKey, tzOffsetMinutes, pctChange, autoGranularity } from '../../src/lib/periods.js';

const TZ = 'Asia/Kolkata';
// 2026-11-30 01:00 IST == 2026-11-29 19:30 UTC — a classic off-by-one-day trap
const now = new Date('2026-11-29T19:30:00Z');

test('IST offset is +330 minutes', () => {
  assert.equal(tzOffsetMinutes(TZ, now), 330);
});

test('"today" uses the store timezone, not UTC', () => {
  const r = resolveRange({ preset: 'today', timeZone: TZ, now });
  assert.equal(r.fromDate, '2026-11-30');
  assert.equal(r.from.toISOString(), '2026-11-29T18:30:00.000Z');
  assert.equal(r.to.toISOString(), '2026-11-30T18:30:00.000Z');
  assert.equal(r.days, 1);
});

test('presets resolve to correct inclusive local dates', () => {
  assert.deepEqual(pick(resolveRange({ preset: 'yesterday', timeZone: TZ, now })), ['2026-11-29', '2026-11-29', 1]);
  assert.deepEqual(pick(resolveRange({ preset: 'last_7_days', timeZone: TZ, now })), ['2026-11-24', '2026-11-30', 7]);
  assert.deepEqual(pick(resolveRange({ preset: 'last_30_days', timeZone: TZ, now })), ['2026-11-01', '2026-11-30', 30]);
  assert.deepEqual(pick(resolveRange({ preset: 'this_month', timeZone: TZ, now })), ['2026-11-01', '2026-11-30', 30]);
  assert.deepEqual(pick(resolveRange({ preset: 'previous_month', timeZone: TZ, now })), ['2026-10-01', '2026-10-31', 31]);
  assert.deepEqual(pick(resolveRange({ preset: 'this_year', timeZone: TZ, now })), ['2026-01-01', '2026-11-30', 334]);
  assert.deepEqual(pick(resolveRange({ preset: 'previous_month', timeZone: TZ, now: new Date('2026-01-15T06:00:00Z') })), ['2025-12-01', '2025-12-31', 31]);
});

test('custom ranges are validated', () => {
  assert.deepEqual(pick(resolveRange({ preset: 'custom', from: '2026-02-01', to: '2026-02-28', timeZone: TZ })), ['2026-02-01', '2026-02-28', 28]);
  assert.throws(() => resolveRange({ preset: 'custom', from: '2026-02-30', to: '2026-03-01', timeZone: TZ }));
  assert.throws(() => resolveRange({ preset: 'custom', from: '2026-03-02', to: '2026-03-01', timeZone: TZ }));
});

test('comparison periods', () => {
  const r = resolveRange({ preset: 'last_7_days', timeZone: TZ, now });
  assert.deepEqual(pick(comparisonRange(r, 'previous_period')), ['2026-11-17', '2026-11-23', 7]);
  const m = resolveRange({ preset: 'this_month', timeZone: TZ, now });
  assert.deepEqual(pick(comparisonRange(m, 'previous_month')), ['2026-10-01', '2026-10-30', 30]);
  assert.deepEqual(pick(comparisonRange(m, 'previous_year')), ['2025-11-01', '2025-11-30', 30]);
  const mar = resolveRange({ preset: 'custom', from: '2026-03-31', to: '2026-03-31', timeZone: TZ });
  assert.deepEqual(pick(comparisonRange(mar, 'previous_month')), ['2026-02-28', '2026-02-28', 1], 'clamps to month end');
  assert.equal(comparisonRange(r, 'none'), null);
});

test('bucket keys cover every day/week/month in range', () => {
  const r = resolveRange({ preset: 'custom', from: '2026-11-01', to: '2026-11-30', timeZone: TZ });
  assert.equal(bucketKeys(r, 'day').length, 30);
  assert.deepEqual(bucketKeys(r, 'week').slice(0, 2), ['2026-10-26', '2026-11-02'], 'weeks start on Monday');
  assert.deepEqual(bucketKeys(r, 'month'), ['2026-11-01']);
  assert.equal(bucketKey({ y: 2026, m: 8, d: 15 }, 'quarter'), '2026-07-01');
  assert.equal(bucketKey({ y: 2026, m: 8, d: 15 }, 'year'), '2026-01-01');
});

test('pctChange handles zero baselines honestly', () => {
  assert.equal(pctChange(150, 100), 50);
  assert.equal(pctChange(0, 0), 0);
  assert.equal(pctChange(10, 0), null);
  assert.equal(pctChange(10, null), null);
  assert.equal(autoGranularity(30), 'day');
  assert.equal(autoGranularity(90), 'week');
  assert.equal(autoGranularity(365), 'month');
});

function pick(r) {
  return [r.fromDate, r.toDate, r.days];
}

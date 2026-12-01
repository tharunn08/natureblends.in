import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  hashPassword, verifyPassword, passwordProblems, verifyRazorpayPaymentSignature, verifyRazorpayWebhookSignature, makeOrderNumber, slugify,
} from '../../src/lib/security.js';
import { csvCell, toCsv } from '../../src/lib/csv.js';
import { canTransition, restockOnTransition, paymentStatusAfterRefund, canSetPaymentStatusManually } from '../../src/lib/orderRules.js';
import { assertSafeKey } from '../../src/lib/images.js';

test('scrypt password hashing round-trips and rejects wrong passwords', async () => {
  const h = await hashPassword('Correct-horse-42');
  assert.match(h, /^scrypt\$/);
  assert.equal(await verifyPassword('Correct-horse-42', h), true);
  assert.equal(await verifyPassword('wrong-horse-42', h), false);
  assert.notEqual(await hashPassword('Correct-horse-42'), h, 'salted');
  assert.equal(await verifyPassword('x', 'plaintext'), false);
});

test('password policy', () => {
  assert.deepEqual(passwordProblems('ab12'), ['at least 6 characters']);
  assert.deepEqual(passwordProblems('short1'), [], '6 characters with a letter and a number is accepted');
  assert.ok(passwordProblems('123456').includes('a letter'));
  assert.ok(passwordProblems('onlyletterspassword').includes('a number'));
  assert.deepEqual(passwordProblems('NatureBlends2026'), []);
});

test('Razorpay payment signature verification', () => {
  const secret = 'test_secret';
  const signature = crypto.createHmac('sha256', secret).update('order_ABC|pay_XYZ').digest('hex');
  assert.equal(verifyRazorpayPaymentSignature({ orderId: 'order_ABC', paymentId: 'pay_XYZ', signature, secret }), true);
  assert.equal(verifyRazorpayPaymentSignature({ orderId: 'order_ABC', paymentId: 'pay_OTHER', signature, secret }), false);
  assert.equal(verifyRazorpayPaymentSignature({ orderId: 'order_ABC', paymentId: 'pay_XYZ', signature, secret: '' }), false);
  const body = '{"event":"payment.captured"}';
  const ws = crypto.createHmac('sha256', 'wh').update(body).digest('hex');
  assert.equal(verifyRazorpayWebhookSignature({ rawBody: Buffer.from(body), signature: ws, secret: 'wh' }), true);
  assert.equal(verifyRazorpayWebhookSignature({ rawBody: Buffer.from(body + ' '), signature: ws, secret: 'wh' }), false);
});

test('order numbers use the store date and an unambiguous alphabet', () => {
  const n = makeOrderNumber(new Date('2026-11-29T19:30:00Z'));
  assert.match(n, /^NB-261130-[A-HJ-NP-Z2-9]{5}$/);
});

test('slugify', () => {
  assert.equal(slugify('Divya Oud — Premium & Calm'), 'divya-oud-premium-and-calm');
});

test('CSV cells neutralise spreadsheet formulas and escape quotes', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('-12.50'), '-12.50');
  assert.equal(csvCell('@cmd'), "'@cmd");
  const csv = toCsv([{ a: 'x,y', b: 2 }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
  assert.equal(csv, '﻿A,B\r\n"x,y",2\r\n');
});

test('order transitions and inventory policy', () => {
  assert.equal(canTransition('pending', 'confirmed'), true);
  assert.equal(canTransition('delivered', 'pending'), false);
  assert.equal(canTransition('cancelled', 'confirmed'), false);
  assert.equal(restockOnTransition('packed', 'cancelled'), true);
  assert.equal(restockOnTransition('shipped', 'returned'), false, 'returns never restock automatically');
  assert.equal(restockOnTransition('shipped', 'returned', { restockReturned: true }), true);
});

test('refund maths and manual payment status rules', () => {
  assert.equal(paymentStatusAfterRefund(10000, 0, 4000), 'partially_refunded');
  assert.equal(paymentStatusAfterRefund(10000, 4000, 6000), 'refunded');
  assert.throws(() => paymentStatusAfterRefund(10000, 4000, 7000));
  assert.equal(canSetPaymentStatusManually({ payment_method: 'razorpay' }, 'paid'), false);
  assert.equal(canSetPaymentStatusManually({ payment_method: 'test' }, 'paid'), false, 'test-mode orders can never be marked paid');
  assert.equal(canSetPaymentStatusManually({ payment_method: 'cod' }, 'paid'), true);
});

test('image storage keys reject path traversal', () => {
  assert.equal(assertSafeKey('products/nandini-sacred-dhoop'), 'products/nandini-sacred-dhoop');
  assert.throws(() => assertSafeKey('../etc/passwd'));
  assert.throws(() => assertSafeKey('products/../../x'));
  assert.throws(() => assertSafeKey('/abs/path'));
});

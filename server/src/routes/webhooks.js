import express, { Router } from 'express';
import { config } from '../config.js';
import { log } from '../logger.js';
import { verifyRazorpayWebhookSignature } from '../lib/security.js';
import { capturePayment, markPaymentFailed } from '../services/orders.js';
import { one } from '../db.js';

/**
 * Razorpay webhooks. Authenticated by HMAC over the RAW body (so this router is mounted before the
 * JSON parser). Handlers are idempotent — Razorpay retries deliveries.
 */
const r = Router();

r.post('/razorpay', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
  const signature = req.get('x-razorpay-signature');
  if (!verifyRazorpayWebhookSignature({ rawBody: req.body, signature, secret: config.payments.razorpayWebhookSecret })) {
    log.warn('razorpay_webhook_bad_signature', { reqId: req.id });
    return res.status(400).json({ error: 'invalid signature' });
  }
  let event;
  try { event = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).json({ error: 'bad json' }); }
  const payment = event?.payload?.payment?.entity;
  try {
    if ((event.event === 'payment.captured' || event.event === 'order.paid') && payment?.order_id) {
      await capturePayment({ razorpayOrderId: payment.order_id, razorpayPaymentId: payment.id, raw: { event: event.event, method: payment.method }, source: 'webhook' });
    } else if (event.event === 'payment.failed' && payment?.order_id) {
      await markPaymentFailed(payment.order_id, payment.error_description);
    } else if (event.event === 'refund.processed') {
      const refund = event.payload?.refund?.entity;
      if (refund?.id) {
        const known = await one('SELECT id FROM refunds WHERE provider_refund_id = ?', [refund.id]);
        if (!known) log.warn('razorpay_refund_not_initiated_here', { refund: refund.id, payment: refund.payment_id });
      }
    }
    res.json({ ok: true });
  } catch (err) {
    if (err.status === 404) return res.json({ ok: true, ignored: true }); // not one of ours
    log.error('razorpay_webhook_failed', { event: event?.event, err });
    res.status(500).json({ error: 'processing failed' }); // Razorpay will retry
  }
});

export default r;

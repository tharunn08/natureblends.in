import { config } from '../config.js';
import { log } from '../logger.js';
import { httpError } from '../middleware/http.js';

/**
 * Razorpay REST client (no SDK needed). Only used when PAYMENT_MODE=razorpay and keys are set.
 * Payment success is NEVER trusted from the browser: the server verifies the HMAC signature
 * (and the webhook re-confirms) before an order is marked paid.
 */
const API = 'https://api.razorpay.com/v1';

export const paymentMode = () => config.payments.mode;
export const razorpayEnabled = () => config.payments.mode === 'razorpay' && !!config.payments.razorpayKeyId && !!config.payments.razorpayKeySecret;

async function rp(method, path, body) {
  const auth = Buffer.from(`${config.payments.razorpayKeyId}:${config.payments.razorpayKeySecret}`).toString('base64');
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    log.error('razorpay_api_error', { path, status: res.status, error: data?.error?.description });
    throw httpError(502, 'The payment provider could not process this request. Please try again.');
  }
  return data;
}

export function createRazorpayOrder({ amount, receipt, notes }) {
  return rp('POST', '/orders', { amount, currency: 'INR', receipt, notes });
}

export function refundRazorpayPayment(paymentId, amount, notes) {
  return rp('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount, notes });
}

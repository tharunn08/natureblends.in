import { query } from '../db.js';
import { randomToken, sha256 } from '../lib/security.js';
import { config } from '../config.js';

/**
 * First-party funnel tracking. The visitor cookie is random (no fingerprinting); only its hash is
 * stored, with no IP or user agent. Bots identified by user agent are skipped.
 */
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse/i;

export function visitorHash(req, res) {
  let vid = req.cookies?.nb_vid;
  if (!vid || vid.length < 16 || vid.length > 64) {
    vid = randomToken(18);
    res.cookie('nb_vid', vid, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/', maxAge: 365 * 86400_000 });
  }
  return sha256(vid);
}

export function track(req, res, event, { productId = null, orderId = null, customerId = null } = {}, conn = null) {
  if (BOT.test(req.get?.('user-agent') || '')) return Promise.resolve();
  const vh = visitorHash(req, res);
  return query(
    'INSERT INTO analytics_events (event, visitor_hash, customer_id, product_id, order_id) VALUES (?, ?, ?, ?, ?)',
    [event, vh, customerId ?? req.customer?.id ?? null, productId, orderId],
    conn,
  ).catch(() => {});
}

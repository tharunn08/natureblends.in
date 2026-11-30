import { randomToken, safeEqual } from '../lib/security.js';
import { config } from '../config.js';

/**
 * Double-submit CSRF protection for the JSON API.
 * A random token is set in a readable cookie (nb_csrf); every state-changing /api request must echo it
 * in the X-CSRF-Token header. Combined with SameSite cookies, cross-site form/fetch submissions fail.
 * Payment-provider webhooks are exempt (they are authenticated by HMAC signature instead).
 */
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT = [/^\/api\/webhooks\//];

export function csrf(req, res, next) {
  let token = req.cookies?.nb_csrf;
  if (!token || token.length < 20) {
    token = randomToken(24);
    res.cookie('nb_csrf', token, { httpOnly: false, sameSite: 'lax', secure: config.cookieSecure, path: '/' });
  }
  if (SAFE.has(req.method) || EXEMPT.some((r) => r.test(req.path))) return next();
  const header = req.get('x-csrf-token');
  if (!header || !req.cookies?.nb_csrf || !safeEqual(header, req.cookies.nb_csrf)) {
    return res.status(403).json({ error: 'Your session token expired. Please refresh the page and try again.' });
  }
  next();
}

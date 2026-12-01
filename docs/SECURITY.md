# Security

| Control | Implementation |
|---|---|
| Password storage | Node `crypto.scrypt` (N=32768, r=8, p=1, 64-byte key, 16-byte random salt); constant-time compare; dummy hash on unknown accounts to equalise timing |
| Password policy | Admins and customers: at least 6 characters, including a letter and a number (owner's choice, 1 Dec 2026). Login is rate limited per IP (20 / 15 min) and per admin account (8 / 15 min); hashes use scrypt |
| Forgotten admin password | No email provider yet, so recovery is break-glass: set `ADMIN_RECOVERY_TOKEN` (32+ chars) in hPanel, and /admin shows *Forgot password? Use a recovery code*. It needs that code plus the admin's email, signs out all of that admin's sessions, writes an audit entry, and is rate limited. Remove the variable afterwards. |
| Sign-in | One page for everyone (`/login`, also `/account/login`). An admin email and password opens the admin panel (strict-SameSite admin cookie); anything else is treated as a customer sign-in. The error message is the same for admin, customer and unknown accounts. Rate limits: 10 per IP and 8 per email every 15 min. Failed admin attempts are written to the audit log. `/admin` sends signed-out visitors to `/login`. |
| Sessions | Random 256-bit tokens in `HttpOnly` cookies (`Secure` in production; `SameSite=Strict` for admin, `Lax` for customers). Only SHA-256 hashes are stored; sessions are revocable, expire (admin 12 h, customer 30 d) and are revoked on password change/reset and admin deactivation |
| Authorization | Server-side on every admin route; roles `owner` / `manager` / `staff` with explicit permissions (`server/src/middleware/auth.js`). Staff cannot see analytics or change prices; only owners manage admins and settings |
| CSRF | Double-submit token (`nb_csrf` cookie + `X-CSRF-Token` header) on all state-changing API calls, plus SameSite cookies. Webhooks are exempt and authenticated by HMAC instead |
| Input validation | zod schemas for every body/query; unknown fields ignored; prices/totals from the client are never accepted |
| SQL injection | Only parameterised queries (`?` placeholders); no string-built SQL from user input |
| XSS | React escapes output; server-rendered SEO tags are HTML-escaped and JSON-LD escapes `<`; strict CSP (`script-src 'self' checkout.razorpay.com`, `frame-ancestors 'none'`) |
| Rate limiting | 300 req/min/IP on the API; tighter limits on login (per IP and per account), registration, password reset, checkout, coupon, contact, reviews, order tracking. In-memory (single process); move to MySQL/Redis if scaled horizontally |
| Security headers | Helmet: CSP, HSTS (production), `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, no `X-Powered-By` |
| File uploads | Images only (JPEG/PNG/WebP/AVIF), 8 MB, ≤ 10 per request, decoded and re-encoded by sharp (polyglot/malformed files fail), EXIF stripped, server-generated keys validated against path traversal, served from a static dir with `dotfiles: deny` |
| Payments | Razorpay payment signature (`HMAC_SHA256(order_id|payment_id)`) and webhook signature verified server-side with timing-safe compare; amounts come from the DB; capture is idempotent; test-mode orders can never be marked paid |
| Secrets | Environment variables only (`.env` git-ignored, `.env.example` has placeholders); production boot refuses weak `SESSION_SECRET`, non-secure cookies, missing DB password, or uploads inside the deploy dir; CI runs gitleaks |
| Logging & privacy | Sensitive keys redacted; analytics events store a hashed random visitor id (no IP/UA); analytics UI masks customer emails and shows only aggregated geography |
| Audit | Append-only `audit_logs`: sign-ins (incl. failures), price/stock/product/image/coupon/content/settings changes, order status/payment/refund actions, admin user changes |
| Admin provisioning | No default credentials anywhere. First owner via interactive `npm run create-admin` (hidden input). Further admins get a one-time temporary password and must change it |
| Dependencies | Minimal dependency set; `npm audit --omit=dev` in CI; Dependabot weekly |

## Known limitations / next steps

- No 2FA for admin accounts yet (recommended: TOTP for owners).
- Rate limits are per-process memory (fine for Hostinger's single process).
- Email delivery is not configured, so password-reset links cannot be delivered in production until a provider is added.

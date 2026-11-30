# Architecture

## Overview

One Node.js process serves everything on Hostinger:

| Path | Served by | Caching |
|---|---|---|
| `/api/*` | Express routers (JSON) | `no-store` for cart/checkout/account/admin; short public cache for catalogue |
| `/uploads/*` | `express.static(UPLOAD_DIR)` — persistent storage outside the deploy directory | `immutable, max-age=1y` (keys are unique) |
| `/assets/*` | Vite build output (content-hashed) | `immutable, max-age=1y` |
| everything else | SPA `index.html` with a **server-rendered `<head>`** (title, description, canonical, Open Graph, JSON-LD) | `no-cache` |

Why one process: Hostinger's Node.js hosting runs a single app per website; serving the API and frontend from the same
origin removes CORS entirely, lets cookies be `SameSite` + `HttpOnly`, and keeps deploys atomic.

## Backend (`server/`)

```
request → requestContext (request id, access log)
        → helmet (CSP, HSTS, frame-ancestors none, referrer policy) → compression
        → /api/health, /api/webhooks (raw body, HMAC-authenticated; before cookies/CSRF)
        → cookieParser → express.json(200kb) → rate limit (300/min/IP) → CSRF (double-submit) → loadSessions
        → routers → apiNotFound → errorHandler (zod → 400 field errors; no stack traces to clients)
```

Layers:

- **`src/lib/`** — pure, dependency-free business logic, unit-tested: pricing & tax, coupon rules, order state machine &
  inventory policy, timezone-correct date ranges & comparison periods, rule-based insights, password hashing & HMAC
  verification, SEO tag/JSON-LD builders, CSV export, image renditions, bulk price maths.
- **`src/services/`** — database-facing logic: catalogue queries, server-side cart & quotes, transactional order placement,
  payments, analytics aggregation, settings/content, audit trail, first-party event tracking.
- **`src/routes/`** — thin HTTP adapters with zod validation and role checks.

### Order placement (the critical transaction)

1. Idempotency key (UUID per checkout page load) → a retried/double-clicked submit returns the same order.
2. `BEGIN` → load cart lines with `SELECT … FOR UPDATE` on the variant rows (and the coupon row).
3. Re-price everything server-side (`computeQuote`): unit price from DB, coupon eligibility/limits, shipping, inclusive GST.
4. Insert order + **price-snapshot** order items (name, SKU, category, unit price, tax rate, image key copied).
5. `UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?` (guarded — cannot oversell) + inventory movement.
6. Coupon usage, status history, funnel event, clear cart → `COMMIT`.
7. For Razorpay, create the Razorpay order *after* commit; payment is confirmed only by server-side HMAC verification
   (browser callback) or a signed webhook — both idempotent. Unpaid online orders release stock after 60 minutes.

## Frontend (`web/`)

- React 19, no router/chart/state libraries: a 60-line history router, a store context, and custom SVG charts keep the
  shopper bundle small (React + app ≈ 190 KB min, ≈ 60 KB gzip). Every page — and the entire admin — is a lazy chunk.
- **The browser never computes prices.** The cart view is the latest server quote; the only browser storage is a
  non-authoritative "recently viewed" list of product ids and the admin sidebar preference.
- Storefront and admin have separate design systems (`styles/store.css`, `admin/admin.css`) built from the brand guide:
  Cormorant Garamond + Jost; beige `#EFE0CD`, natural green `#65883B`, deep green `#064734`, earth brown `#683313`,
  gold `#BD8E3A`, text `#1D1007`.
- Admin charts follow a validated categorical palette (checked with a CVD/contrast validator: all checks pass on white),
  one y-axis only, thin marks, dashed neutral comparison series, crosshair tooltips, legends for ≥ 2 series.

## Images

Uploads are decoded by sharp (not trusted by extension/MIME), auto-rotated, metadata-stripped and written as four WebP
renditions (`-1400`, `-800`, `-sq600`, `-sq300`) under `UPLOAD_DIR`. Storage keys are server-generated and validated
against path traversal. The seed regenerates renditions from `server/seed-assets` if the directory is ever empty.

## Analytics

All aggregation runs in MySQL (indexed `placed_at`, `(status, placed_at)`, `(customer_id, placed_at)`, geography and event
indexes). Date ranges are resolved in the store timezone and bucketed with the zone offset in SQL; empty buckets are
filled in JS so charts never skip days. See [ANALYTICS_METRICS.md](ANALYTICS_METRICS.md).

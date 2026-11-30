# Testing

## Test layers

| Layer | Location | Runs where | What it proves |
|---|---|---|---|
| Lint | `eslint.config.js` | local + CI | No undefined/unused symbols, no `var`, strict equality, no eval (server, web JSX, tests) |
| Unit (31 tests) | `server/test/unit/` | local + CI | Pricing & inclusive GST, discount allocation, coupon rules (expiry, minimum, usage limits, per-customer, product/category restrictions, caps), timezone-correct ranges & comparisons & buckets, % change on zero baselines, scrypt hashing, password policy, Razorpay payment + webhook HMAC, order numbers, slugs, CSV formula-injection protection, order state machine & restock policy, refund maths, manual payment rules (test orders never paid), image key path-traversal guard, SEO escaping & JSON-LD, backup serialisation, bulk price rules, insights thresholds |
| Integration (13 tests) | `server/test/integration/api.test.js` | **CI (MySQL 8 service)** | Migrations apply + are idempotent; seed creates 15 products / variant images; CSRF; cart → checkout is server-priced, idempotent, decrements stock with a movement and snapshots prices; overselling blocked and re-validated; admin auth, failed-login audit, staff cannot change prices or see analytics; admin price change reaches listing/product/cart but not past orders; re-seeding never overwrites edits; order state machine; test orders cannot be marked paid; analytics KPIs equal raw SQL sums and exclude test orders; trend buckets; CSV export; every analytics section responds; persistence across restart; sitemap/robots |
| Migration safety | `server/scripts/check-migrations.js` | local + CI | No destructive SQL without a reviewed marker; applied migrations never edited |
| Backup/restore | CI job step | CI | Backup → restore into a fresh DB → order counts match |
| Browser smoke (16 checks) | `tests/e2e/smoke.mjs` | CI against the real app + MySQL; locally against any `BASE_URL` | Desktop + mobile: homepage, mobile menu, shop (15 products), category filter, search, product gallery, **variant switch changes image + SKU**, add to cart, cart drawer, checkout in test mode, confirmation, track order, no uncaught errors; admin login → dashboard → analytics → product variants & pricing |

## Running

```bash
npm run lint
npm test                                   # unit
docker compose up -d db                    # or any MySQL 8
DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=root-dev-only DB_NAME=nb_test npm run test:integration
npm run build && npm start &               # then:
BASE_URL=http://localhost:3000 ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run test:e2e
```

## UI fixture server (design review without a database)

`node tests/ui-fixture/server.mjs --port 4321 --uploads <dir>` serves `web/dist` with the real seed catalogue and pricing
engine, plus a generated order history so the admin analytics screens can be reviewed. Every analytics payload is
`demo: true` and the admin shows a striped **DEMO DATA** banner. Never deploy it.

## Results (30 Nov 2026)

### GitHub Actions CI — run `46423431215` on `eec9651` (the first production release): all jobs green

| Job | What ran | Result |
|---|---|---|
| Lint · unit · build · migration safety | ESLint, 31 unit tests, `vite build`, destructive-migration check | ✅ |
| API + database integration (MySQL 8) | 15 integration tests (migrations, seed, server-priced idempotent checkout, overselling, roles, audit, owner-setup lock-out, price propagation, re-seed safety, order lifecycle, analytics vs raw SQL, caching headers, restart persistence, SEO); migrations from an empty DB twice; backup → restore round trip with row-count check | ✅ |
| Browser smoke test | Playwright desktop + mobile against the real Express + MySQL app, including admin sign-in | ✅ |
| Dependency audit & secret scan | `npm audit --omit=dev --audit-level=high`, gitleaks | ✅ |

The first CI runs surfaced five real problems, all fixed before release: a high-severity zod advisory (upgraded to
4.6.7), root npm scripts not forwarding arguments (`backup -- --verify`), the e2e job lacking dev dependencies, a
production cookie check that blocked loopback CI, and backups writing JSON-scalar columns unquoted (restore failed).

### Hostinger staging (`joyous-white-cod-36.hostingersite.com`)

Verified in a real browser: readiness (database, migrations, storage) · 15 products / 6 categories from MySQL · product
page SSR title + JSON-LD · WebP renditions from persistent storage · sitemap (30 URLs) · CSRF rejection (403) · cart
ignores a client-sent price · inclusive GST and free-shipping threshold · **test order NB-261130-CZM22 placed through the
checkout UI**, shown as *Test / Pending*, stock decremented 45 → 43, excluded from revenue · app restart (env change):
order, stock and data intact, seed did not overwrite anything · one-time owner setup rejects a wrong token, creates the
owner with the right one, then closes · admin dashboard, inline price change → product page + price history + audit
trail · image upload processed by sharp on the server into 4 renditions, then deleted.

Issues found on staging and fixed in `eec9651`: unstyled admin sign-in screen, CDN caching catalogue JSON (prices lagged
edits by minutes), conversion/funnel counting test orders, missing admin page titles.

### Production (`https://natureblends.in`)

Verified after the first deploy: readiness ok on `eec9651` · valid TLS (browser) · HSTS · `http://` → `https://` ·
`www` served (now 301 → apex) · homepage, shop, category, product, about, contact, FAQ, 4 policies, track-order, account,
cart, checkout, admin all 200; unknown product 404 · 15 products, 6 categories · product JSON-LD with ₹399.00 · images
from `/home/u935782097/natureblends-data/production/uploads` · sitemap with `https://natureblends.in/...` URLs · robots
· admin API 401 anonymously · cart quote server-priced (client price ignored) · only the *test* payment method offered.
No test order was placed on production, to keep its order history clean. Email DNS (MX/SPF/DKIM/DMARC) confirmed
intact after the switch.

### Earlier, in the build sandbox (no registry access)

ESLint, unit tests, migration check, esbuild bundle, sharp image pipeline (136 renditions), 16/16 smoke checks against
the UI fixture and ~45 screenshots reviewed.

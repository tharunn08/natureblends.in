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

## Results from the build session (30 Nov 2026)

The build sandbox had **no package-registry access**, so Express, mysql2, Vite and a MySQL server could not be installed
there. What was and was not executed:

| Check | Result |
|---|---|
| ESLint (all workspaces) | ✅ pass, 0 problems |
| Unit tests | ✅ 31/31 pass |
| Migration safety check | ✅ pass |
| Syntax check of every server file (`node --check`) | ✅ pass |
| Frontend production bundle | ✅ built with esbuild (the engine Vite uses) — 515 KB total JS+CSS before gzip, admin fully code-split. `vite build` itself not run |
| Image pipeline (real sharp) | ✅ 34 masters → 136 WebP renditions, all 33 ZIP images mapped, 0 unmapped |
| Browser smoke test (Playwright, Chromium, desktop + mobile) | ✅ 16/16 — **against the UI fixture server**, not the real Express/MySQL backend |
| Visual review | ✅ ~45 screenshots of storefront (desktop + mobile) and every admin screen reviewed; layout bugs found were fixed |
| Integration tests against MySQL | ⏳ **not run** — written for CI; first CI run will execute them |
| E2E against the real backend | ⏳ **not run** — CI `e2e` job |
| Backup/restore round trip | ⏳ **not run** — CI job |
| Production deployment tests | ⏳ **not run** — not deployed (see DEPLOYMENT.md) |

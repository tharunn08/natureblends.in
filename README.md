# Nature Blends — natureblends.in

*Rooted in nature, blended with care.*

Production-oriented e-commerce platform for **Nature Blends**: a premium storefront, a full admin application with a
business-intelligence analytics workspace, a secure Express + MySQL API, and a DevOps setup (Docker, GitHub Actions CI,
gated CD to Hostinger, backups, rollback).

**Live:** https://natureblends.in (branch `production`) · **Staging:** https://joyous-white-cod-36.hostingersite.com
(branch `staging`) · payments in test mode until Razorpay keys are configured · status and next steps:
[`docs/COMPLETION_REPORT.md`](docs/COMPLETION_REPORT.md), operations: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

| | |
|---|---|
| **Storefront** | React 19 SPA (Vite), server-rendered SEO `<head>` + JSON-LD, 22 pages, mobile-first |
| **Admin** | `/admin` — dashboard command centre, analytics workspace, products, pricing, inventory, orders, customers, coupons, content, reports, settings, security, audit log |
| **API** | Node.js 22 + Express 5, REST, zod validation, scrypt passwords, server-side sessions, CSRF, rate limiting, Helmet CSP |
| **Database** | MySQL 8 (or MariaDB 10.6+), 30 tables, forward-only checksummed migrations, idempotent seed |
| **Payments** | Razorpay (server-verified HMAC + webhooks); clearly-labelled test mode that never marks orders paid |
| **DevOps** | Dockerfile + Compose, CI (lint, unit, MySQL integration, migration safety, browser E2E, audit, secret scan), approval-gated promotion to Hostinger, off-site backups |

```mermaid
flowchart LR
  B[Browser<br/>React SPA] -- HTTPS / JSON + CSRF --> E[Express 5 API<br/>server/src]
  E -- parameterised SQL / transactions --> M[(MySQL 8<br/>orders · catalogue · analytics)]
  E -- WebP renditions --> U[/Persistent UPLOAD_DIR<br/>outside deploy dir/]
  E -- create order / verify HMAC --> R[Razorpay]
  R -- signed webhooks --> E
  GH[GitHub Actions] -- promote verified commit --> H[Hostinger Node.js app<br/>branch: production]
```

## Quick start (local)

```bash
cp .env.example .env            # set SESSION_SECRET (32+ chars)
docker compose up --build       # MySQL 8 + app on http://localhost:3000 (migrates + seeds on boot)
docker compose exec app npm run create-admin --workspace server   # create the first owner (interactive)
```

Without Docker (needs a local MySQL):

```bash
npm install
npm run migrate && npm run seed
npm run create-admin
npm run dev:api        # http://localhost:3000  (API + uploads)
npm run dev:web        # http://localhost:5173  (Vite, proxies /api)
```

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | Stamp version, build the frontend to `web/dist` |
| `npm start` | Start the server (serves API, `/uploads`, built frontend with SEO head) |
| `npm run lint` · `npm test` | ESLint · server unit tests (pricing, coupons, periods, security, insights, SEO, CSV, backup) |
| `npm run test:integration` | API + MySQL integration tests (needs a database — CI provides MySQL 8) |
| `npm run test:e2e` | Playwright smoke test (desktop + mobile shopper journey, admin) against `BASE_URL` |
| `npm run migrate` · `migrate:status` · `migrate:check` | Apply / list / safety-check migrations |
| `npm run seed` | Idempotent catalogue seed (never overwrites prices, stock or edits) |
| `npm run create-admin` | One-time owner provisioning (no default credentials exist) |
| `npm run backup` · `npm run restore` | Logical DB backup with checksum + retention · guarded restore |
| `npm run verify:deploy -- https://natureblends.in` | Post-deployment checks (health, TLS, HSTS, SEO, images, admin lockdown) |

## Repository layout

```
server/                Express API, services, migrations, seed, scripts, tests
  src/{config,db,app,index}.js
  src/lib/             pure logic: pricing, coupons, periods, insights, security, seo, csv, images
  src/services/        catalog, cart, orders/payments, analytics, settings, audit, events
  src/routes/          public/ (catalog, cart, checkout, account), admin/, webhooks, health
  db/migrations/       NNN_*.sql (forward-only, checksummed)
  db/seed-data/        catalogue + image mapping from the uploaded assets
  seed-assets/         optimised master WebP product images (34)
  scripts/             migrate, seed, create-admin, backup, restore, check-migrations
  test/unit · test/integration
web/                   React app (storefront + lazily-loaded admin)
  src/pages · src/components · src/admin · src/styles · public/brand
tests/e2e/             Playwright smoke test        tests/ui-fixture/  DB-less UI review server (demo data, labelled)
deploy/scripts/        verify-deployment.sh
docs/                  architecture, database, deployment, operations, security, analytics, API, testing, troubleshooting
.github/workflows/     ci.yml · deploy.yml (gated promotion) · backup.yml (off-site)
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Database & persistence](docs/DATABASE.md) · [API](docs/API.md)
- [Deployment to Hostinger](docs/DEPLOYMENT.md) · [Operations: monitoring, backups, restore, rollback](docs/OPERATIONS.md)
- [Security](docs/SECURITY.md) · [Analytics metric definitions](docs/ANALYTICS_METRICS.md) · [Testing](docs/TESTING.md)
- [Product image mapping report](docs/IMAGE_MAPPING.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Completion report](docs/COMPLETION_REPORT.md)

## Important business notes

- **Prices are development placeholders** (pricing is not finalised) — except Gayatri JapaMala at ₹180, the MRP printed on
  its pack. Change them in **Admin → Pricing**; seeding never overwrites them.
- **GST rate default (18%, inclusive) is a placeholder** — confirm rates/HSN codes with your accountant (Admin → Settings).
- **Policies are drafts** and must be reviewed before launch (Admin → Content → Policies).
- Catalogue fields marked `[TO CONFIRM]` in the catalogue (scents, net contents, volume, some ingredients) are left blank.

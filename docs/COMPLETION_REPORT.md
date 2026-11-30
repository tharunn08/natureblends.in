# Completion report — build session of 30 November 2026

This report is deliberately candid: it separates what was **built and verified**, what was **built but can only be
verified in CI or on the server**, and what was **not done** because access was unavailable.

## Access used

| Integration | Status |
|---|---|
| GitHub `tharunn08/natureblends.in` | Push access; `main`, `staging`, `production` branches. CI runs on every push. Release tags could not be pushed from the build session (proxy policy) — the *Promote release* workflow creates them on future releases |
| Hostinger (account `u935782097`) | Connected: websites, databases, env vars, Git deploys, DNS checked/restored |
| GitHub → Hostinger app | `natureblends.in` added to the Hostinger GitHub app's repository access (with the owner's GitHub Mobile confirmation) |

## Website

- **Production: https://natureblends.in — live** (currently `bf9f4fd`; `www` and `http://` 301-redirect to `https://natureblends.in`).
- Known platform issue: right after a deploy Hostinger sometimes leaves the app answering 503 until a restart (2 of 4
  deploys). See `docs/TROUBLESHOOTING.md`.
- **Staging: https://joyous-white-cod-36.hostingersite.com** — branch `staging`, own DB, noindex.
- SSL: valid certificate, HSTS, HTTP→HTTPS redirect verified.
- The previous Website Builder placeholder ("NexaPulse" template) was deleted with the owner's approval. Business email
  on the domain was not affected; SPF/DMARC records removed by the switch were restored at once.
- Payments: **test mode** (no money collected, orders never marked paid) until Razorpay keys are added.

## Repository

- `https://github.com/tharunn08/natureblends.in` — `main` (development), `staging`, `production` (what Hostinger serves).

## Architecture

- **Frontend:** React 19 + Vite, own router/charts, 22 storefront routes, lazily-loaded admin app; server-rendered SEO head.
- **Backend:** Node 22, Express 5, zod, mysql2, sharp, helmet; layered `lib` (pure) / `services` (DB) / `routes`.
- **Database:** MySQL 8 / MariaDB 10.6+, 30 tables, checksummed forward-only migrations, idempotent seed.
- **Admin:** `/admin` with role-based access (owner/manager/staff).
- **Analytics:** SQL aggregation in store timezone, comparison periods, insights engine, CSV exports.
- **Deployment:** Hostinger Node.js app from GitHub branch `production` (and `staging`), promoted only by an approval-gated workflow after CI passes; persistent uploads/backups outside the app directory.

## Products

| | |
|---|---|
| Products | **15** across **6** categories (Sacred Dhoop 6, Gomaya Dhoop Batti 2, Dhoop Cups 4, Japa Mala 1, Hanging Car Diffusers 1, Car Perfume Spray & Fragrance Cards 1) |
| Variants | **41** (27 active): 7 diffuser scents; 7 spray+card *sets* active, 7 *spray-only* + 7 *card-only* inactive pending business confirmation |
| Images | **33/33** ZIP images mapped and visually verified + 1 JapaMala image extracted from the catalogue PDF; **0 unresolved**. Report: `docs/IMAGE_MAPPING.md` |
| Notable findings | `*_car_perfume_*` files are hanging diffusers; `*_box_scene2` files are dhoop **cups**; the "nine scents" = union of both car formats; JapaMala pack shows MRP ₹180 (used as its price) |
| Prices | Development placeholders (except JapaMala ₹180), editable in Admin → Pricing |

## Admin

Implemented and visually reviewed: authentication (no default credentials, one-time `create-admin`), dashboard, analytics,
products (details, variants, pricing, images: upload/replace/delete/primary/reorder/variant assignment/alt text/preview,
SEO), bulk pricing with price history, categories, inventory (adjust/set/movements/export), orders (filters, search,
pagination, status workflow with restock policy, COD payment, Razorpay refunds, internal notes, printable invoice, CSV),
customers (segments, detail, export), coupons, website content (announcement, homepage, promises, about, FAQ, contact,
social, footer, policies), reviews & messages moderation, reports, settings (store, GST, COD, analytics, shipping
methods), security (password change, sessions, admin users/roles), audit log.

## Analytics

Dashboard: 10 KPI tiles with comparison, % change, sparkline and definition tooltip; sales trend (revenue/orders/units,
day–year, comparison series, crosshair tooltip); insights; clickable order pipeline; top products; category mix; needs
attention (declining / no sales); inventory intelligence; customers new vs returning and repeat rate; top states;
activity feed; recent orders. Workspace `/admin/analytics`: Revenue (bridge gross → net), Orders (status over time,
weekday × hour heatmap, payment methods), Products (sortable ranking with change, viewers, conversion, stock), Categories,
Customers (segments, frequency, spending, best customers, cohorts), Inventory, Geography, Discounts, Funnel, Insights; date
presets + custom range, comparison selector, granularity, category filter, CSV export per section.
**Metric calculation verification:** unit-tested maths; integration test compares KPIs to raw SQL sums (runs in CI).

## Database

30 tables (see `docs/DATABASE.md`), migration `001_initial_schema.sql`; persistence guarantees are covered by integration
tests that run in CI against MySQL 8, and the schema is live on Hostinger MySQL (`u935782097_nbprod`, `u935782097_nbstaging`).

## DevOps

Dockerfile (multi-stage, non-root, healthcheck) · Compose (MySQL 8 + app, named volumes) · CI: lint, unit, migration
safety, build, MySQL integration, migrations-from-empty, backup→restore round trip, Playwright E2E desktop+mobile,
`npm audit`, gitleaks · CD: approval-gated promotion of CI-green commits to `staging`/`production` branches with release
tags and post-deploy verification · rollback by re-promoting the previous tag · JSON logging with redaction and request
ids · liveness/readiness endpoints · backups: in-app logical backups with checksum/retention, hPanel cron, encrypted
off-site GitHub artifact workflow · Dependabot.

## Testing

See `docs/TESTING.md` → *Results*. CI on the released commit: lint ✅ · 31 unit ✅ · 15 MySQL integration ✅ · migrations
from empty ✅ · backup→restore round trip ✅ · Playwright desktop+mobile against the real backend ✅ · npm audit ✅ ·
gitleaks ✅. Staging: full checkout with a test order, restart persistence, owner setup, pricing, image upload ✅.
Production: health/readiness, TLS/HSTS/redirect, all pages, catalogue, images, SEO, admin lock-down ✅.

## Security

scrypt hashing; hashed, revocable server-side sessions; role permissions; CSRF double-submit; zod validation; parameterised
SQL; CSP/HSTS via helmet; rate limits; upload re-encoding; HMAC-verified payments and webhooks; secrets only in env with
production boot checks; audit log; masked analytics. Details: `docs/SECURITY.md`.

## Remaining work

**Needs your access or decisions**
1. ~~Create the owner account~~ — done 30 Nov 2026; the setup token has been removed from production.
   Add staff from Admin → Security.
2. GitHub → Settings → Environments → `production`: add yourself as a required reviewer so releases need approval.
3. Razorpay: live keys + webhook secret (KYC). Until then checkout runs in clearly-labelled test mode.
4. Final prices; GST rates & HSN codes; GSTIN for invoices; shipping rates; COD yes/no.
5. Product info marked `[TO CONFIRM]`: Sacred Dhoop scents & net contents, diffuser volume, Datta Panchgavya & JayaGuru ingredients, whether sprays/cards sell separately.
6. Brand story (founding year, mission), social handles, policy texts reviewed by a professional.
7. Email provider for order confirmations and password resets (the domain already has Hostinger mailboxes; SMTP can be wired to care@).
8. Optional: hPanel cron for nightly backups (`docs/DEPLOYMENT.md` §10) once SSH paths are confirmed.

**Not implemented / known limits**
- Transactional email delivery (architecture only); admin 2FA; shipping-carrier integration (tracking numbers are entered manually); stock turnover metric (needs cost + history); multi-process rate limiting.
- Customer reviews start empty by design (no fabricated testimonials); homepage review and best-seller sections stay hidden until real data exists.

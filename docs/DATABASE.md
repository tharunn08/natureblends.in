# Database & persistence

Engine: **MySQL 8.0+** (CI tests against `mysql:8.0`). The schema avoids MySQL-only collations/functions so it also runs
on **MariaDB 10.6+**, which some Hostinger shared/business plans provide — confirm the server version in hPanel → Databases.

## Tables (30)

| Area | Tables |
|---|---|
| Identity | `admins`, `customers`, `customer_addresses`, `sessions` (admin + customer, token **hashes** only), `password_resets` |
| Catalogue | `categories`, `products`, `product_variants`, `product_images`, `price_history` |
| Inventory | `inventory_movements` (every stock change: who, why, reference, stock after) |
| Commerce | `carts`, `cart_items`, `orders`, `order_items` (price snapshots), `order_status_history`, `order_notes`, `payments`, `refunds`, `coupons`, `coupon_usage`, `shipping_methods`, `wishlists` |
| Content | `settings` (JSON key/values: store config + editable website content), `reviews`, `newsletter_subscribers`, `contact_messages` |
| Analytics & audit | `analytics_events` (funnel; hashed visitor id, no IP), `audit_logs`, `schema_migrations` |

Conventions: money is `INT` paise; timestamps are `DATETIME(3)` in UTC (connection `time_zone = '+00:00'`); `CHECK`
constraints guard prices, stock, quantities and ratings; foreign keys use `RESTRICT` for business history (orders →
customers, products → categories) and `SET NULL` where a snapshot already preserves history (order items → product).

## Migrations

- Files: `server/db/migrations/NNN_snake_case.sql`. Runner: `server/scripts/lib/migrator.js`.
- Each applied file's **SHA-256** is stored in `schema_migrations`; if an applied file is edited, the runner refuses to start.
- A MySQL **named lock** (`GET_LOCK('natureblends_migrate')`) prevents two processes migrating at once.
- `npm run migrate:check` (CI) rejects destructive statements (`DROP`, `TRUNCATE`, `DELETE FROM`, `RENAME`, `MODIFY/CHANGE COLUMN`)
  unless the file carries `-- migration:allow-destructive <reason>`, and (on PRs) rejects edits to existing migrations.
- MySQL DDL auto-commits, so a failed migration can leave a partial change: **take a backup before deploying a release that
  contains new migrations** (`npm run backup`) — the deployment runbook includes this step.

Adding a change: create `002_add_something.sql` with additive statements (new tables/columns with defaults/indexes), run
`npm run migrate` locally, commit. Never modify `001_initial_schema.sql`.

## Seeding

`npm run seed` (or `SEED_ON_START=true`) inserts categories, 15 products, 41 variants (27 active), image associations,
shipping methods and default settings **only when missing** (matched by slug / SKU / code / key). It never updates an
existing row, so prices, stock, descriptions, images and content edited in the admin always survive re-seeding and
redeploys. It never creates admin accounts, customers or orders.

## Persistence guarantees (and how they are tested)

| Guarantee | Mechanism | Test |
|---|---|---|
| Restart/redeploy keeps data | All business data in MySQL; nothing in memory/JSON/localStorage | integration: *data persists across an application restart* |
| Re-seed keeps admin edits | Insert-if-missing seed | integration: *re-seeding never overwrites admin edits* |
| Price changes never alter orders | `order_items` snapshot columns | integration: *admin price change … never past orders* |
| No overselling | `FOR UPDATE` + guarded decrement inside the order transaction | integration: *cart → checkout…*, *overselling is prevented* |
| No duplicate orders | `orders.idempotency_key` UNIQUE | integration: same key returns same order |
| No duplicate payment capture | `UNIQUE(provider, provider_payment_id)` + `FOR UPDATE` on the order | `capturePayment` idempotency |
| Images survive redeploys | `UPLOAD_DIR` outside the app directory (production config check refuses otherwise) | `config_problem` at boot |
| Backups restore | logical dump + checksum; CI round-trip restore compares row counts | CI job *Backup → restore round-trip* |

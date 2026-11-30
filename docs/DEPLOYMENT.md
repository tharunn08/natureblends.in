# Deployment — Hostinger (natureblends.in)

> **Status at hand-off:** the application has **not** been deployed by Claude. The Hostinger connection was not signed in
> during the build session, so the hosting plan, existing website, domain/DNS, SSL and MySQL could not be inspected.
> Follow this runbook (≈ 45 minutes the first time), or reconnect Hostinger and ask Claude to perform it.

## 0. What Hostinger provides (and what we rely on)

Hostinger's **Node.js Web App** hosting (Business Web Hosting and Cloud plans) deploys from a GitHub branch, runs the npm
`build` script, starts the app from an **entry file relative to the repository root** for Express apps, supports Node
18/20/22/24, lets you set **environment variables** in hPanel, and keeps the previous version live if a build fails.
It does **not** run Docker — the Dockerfile is for local parity and other hosts.

Not documented by Hostinger: whether files written at runtime inside the app directory survive a redeploy. We therefore
store uploads and backups **outside** the app directory (`UPLOAD_DIR`, `BACKUP_DIR`) and the app refuses to boot in
production if `UPLOAD_DIR` is inside the deployment.

## 1. Before touching production (inspection & backup)

1. hPanel → **Websites**: confirm which site serves `natureblends.in` today (and `natureblends.com`, if added). If an existing
   site is live, **download a full backup** (hPanel → Files → Backups) and note its document root. Do not delete it until the
   new app is verified.
2. hPanel → **Hosting plan**: must be Business or Cloud for Node.js apps.
3. hPanel → **Databases → MySQL Databases**: note the server version (MySQL 8 or MariaDB 10.6+ required). If a database
   already exists with data, export it (phpMyAdmin → Export) before continuing.
4. hPanel → **Domains → DNS**: confirm `natureblends.in` A/AAAA records point to this Hostinger plan; SSL is issued
   automatically once DNS resolves (hPanel → Security → SSL).

## 2. Create the database

hPanel → Databases → **Create database** `u123_natureblends` with user `u123_nbapp` and a generated 24+ character password.
Keep host/port/name/user/password for step 4. (Remote access is not needed — the app connects from the same server.)

## 3. Create the persistent storage folders

Using hPanel → **File Manager** (or SSH), create folders **outside** `public_html` and outside the Node app's build
directory, for example:

```
/home/u123/natureblends-data/uploads
/home/u123/natureblends-data/backups
```

## 4. Create the Node.js app from GitHub

hPanel → Websites → **Add website → Node.js Web App → Import Git repository** → authorise GitHub → choose
`tharunn08/natureblends.in`.

| Setting | Value |
|---|---|
| Branch | `production` (created by the *Promote release* workflow; use `main` only for the very first test) |
| Framework preset | Express (or *Other*) |
| Node version | 22 |
| Root directory | `/` |
| Build command | `npm run build` |
| Entry file | `server/src/index.js` |
| Output directory | (empty — Express deploys the whole root) |

**Environment variables** (Import from `.env.example`, then fill in):

```
NODE_ENV=production
PUBLIC_URL=https://natureblends.in
TRUST_PROXY=1
COOKIE_SECURE=true
DB_HOST=localhost            # value shown in hPanel
DB_PORT=3306
DB_NAME=u123_natureblends
DB_USER=u123_nbapp
DB_PASSWORD=…
SESSION_SECRET=…             # node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
UPLOAD_DIR=/home/u123/natureblends-data/uploads
BACKUP_DIR=/home/u123/natureblends-data/backups
MIGRATE_ON_START=true
SEED_ON_START=true
PAYMENT_MODE=test            # switch to razorpay in step 8
```

Do **not** set `NODE_ENV=production` as a *build-time* variable if Hostinger exposes that distinction — the build needs
Vite (listed under dependencies for this reason). Attach the domain `natureblends.in` (and `www`) to the app. Deploy.

On first boot the app creates all tables, seeds the catalogue and generates all product image renditions into `UPLOAD_DIR`.

## 5. Create the owner account (one time, no default credentials)

hPanel → **Advanced → SSH access** (enable, add your key), then:

```bash
cd ~/domains/natureblends.in/nodejs        # Hostinger's Node app directory; confirm with `ls`
npm run create-admin                       # prompts for name, email, password (hidden input)
```

Sign in at `https://natureblends.in/admin`, then add other staff in **Admin → Security** (temporary passwords are shown once
and must be changed at first sign-in).

## 6. Verify

```bash
npm run verify:deploy -- https://natureblends.in
```

Checks liveness, readiness (DB, migrations, writable storage), TLS expiry, HSTS, HTTP→HTTPS redirect, homepage, catalogue API,
product JSON-LD, images from persistent storage, sitemap, robots and that the admin API rejects anonymous requests. Then in a
browser: place a **test-mode** order, confirm it appears in Admin → Orders with *Test* payment, change a price in Admin →
Pricing and confirm listing/product/cart update, upload an image, restart the app from hPanel and confirm everything persisted.

## 7. Staging and controlled releases

1. Create a second Node.js app for `staging.natureblends.in` on branch `staging`, with its **own database** and storage
   folders, `PAYMENT_MODE=test` (or Razorpay *test* keys).
2. GitHub → Settings → **Environments**: create `staging` and `production`; on `production` add **required reviewers**
   (you) and restrict deployments to the `main` branch.
3. Release flow: merge to `main` → CI must pass → Actions → **Promote release** → `staging` → verify → **Promote release**
   → `production` (waits for approval) → Hostinger builds the `production` branch → the workflow runs `verify-deployment.sh`.
4. Before promoting a release that adds a migration: `ssh … && npm run backup -- --verify`.

## 8. Going live with Razorpay

1. Razorpay Dashboard → API Keys → generate **live** keys (complete KYC first). Settings → Webhooks → add
   `https://natureblends.in/api/webhooks/razorpay` with events `payment.captured`, `payment.failed`, `order.paid`,
   `refund.processed`, and a strong secret.
2. Set `PAYMENT_MODE=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` in hPanel and redeploy.
3. Place a real ₹1-value order (temporarily set a test product price), confirm it becomes *Paid/Confirmed*, refund it from
   Admin → Orders → Refund, confirm the refund in Razorpay. Admin → Settings shows which key mode is active.

## 9. natureblends.com (optional)

If you own it: add it in hPanel → Domains and set it to **301-redirect** to `https://natureblends.in` (one canonical
domain is better for SEO; the app already emits canonical URLs from `PUBLIC_URL`).

## 10. Scheduled jobs (hPanel → Advanced → Cron Jobs)

```
30 20 * * *  cd ~/domains/natureblends.in/nodejs && /usr/bin/env npm run backup -- --verify >> ~/natureblends-data/backup.log 2>&1
```
(02:00 IST daily; keeps `BACKUP_RETENTION_DAYS`.) Adjust the Node/npm path to what `which npm` shows over SSH.

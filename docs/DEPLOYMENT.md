# Deployment — Hostinger (natureblends.in)

> **Status (30 Nov 2026, 18:30 IST): live.** `https://natureblends.in` serves this application from Hostinger, built from
> branch `production` (first release `eec9651`, now `72854ef`). A staging copy runs on Hostinger's preview host
> `https://joyous-white-cod-36.hostingersite.com` from branch `staging`, with its own database and storage, and is hidden
> from search engines. Payments are in **test mode** until Razorpay keys are added (section 8).

### What is configured (as deployed)

| | Production | Staging |
|---|---|---|
| Hostinger account / order | `u935782097` / Business (54477466) | same |
| Website | `natureblends.in` (+ `www` → 301 to apex) | `joyous-white-cod-36.hostingersite.com` |
| Git auto-deploy | `tharunn08/natureblends.in` → branch `production` | branch `staging` |
| Build | Node 22 · Express preset · `npm run build` · entry `server/src/index.js` | same |
| Database | `u935782097_nbprod` (MySQL on 127.0.0.1:3306) | `u935782097_nbstaging` |
| Persistent files | `/home/u935782097/natureblends-data/production/{uploads,backups}` | `/home/u935782097/natureblends-data/staging/{uploads,backups}` |
| Env vars (hPanel → Node.js → Environment) | `NODE_ENV PUBLIC_URL TRUST_PROXY COOKIE_SECURE SESSION_SECRET DB_* UPLOAD_DIR BACKUP_DIR MIGRATE_ON_START SEED_ON_START PAYMENT_MODE=test LOG_LEVEL` | same + `SITE_NOINDEX=true` |
| Payments | test mode (orders recorded, never marked paid) | test mode |

Secrets (DB passwords, session secrets, setup tokens) live only in hPanel's environment variables. To change one with
the API you must send the **full** variable set (it is a full replace); in hPanel you can edit a single variable.

**Email is untouched.** `natureblends.in` has Hostinger business email (care@, info@ and others). Replacing the old
Website Builder placeholder removed the SPF and DMARC TXT records; they were restored immediately and the zone now
matches its pre-switch state plus an `ftp` A record: MX `mx1/mx2.hostinger.com`, SPF `v=spf1 include:_spf.mail.hostinger.com ~all`,
DMARC `v=DMARC1; p=none`, DKIM `hostingermail-{a,b,c}._domainkey`, `autodiscover`/`autoconfig`.

**CDN.** Hostinger's CDN (`server: hcdn`) sits in front of both sites. API responses are `no-store` by default and
public catalogue JSON is `public, no-cache` (revalidated with ETags), so price and content edits show immediately.
Product images are immutable and cached; a deleted image may stay reachable at its old URL until the CDN entry expires,
but nothing links to it any more.

**Robots on the preview host.** Hostinger's CDN answers `/robots.txt` on `*.hostingersite.com` itself; the app adds
`X-Robots-Tag: noindex` on staging so it is never indexed either way.

### Releasing a change

1. Merge to `main`; CI must be green (lint, unit, build, MySQL integration, backup→restore, browser E2E, audit, gitleaks).
2. Actions → **Promote release** → `staging` → check the staging site → **Promote release** → `production`.
   (Hostinger rebuilds on every push to those branches, in ~30 s. Its webhook occasionally lags by several minutes;
   if `/api/health` still shows the old version after ~3 minutes, start the build from hPanel → Git/Deployments or with
   `hosting_deploy`.) Before a release that adds a migration, take a backup.
3. Rollback: run **Promote release** with `ref` = the previous production commit.
4. If the site answers 503 right after a deploy, restart the Node.js app in hPanel (see `docs/TROUBLESHOOTING.md`).
   The cause seen on launch day (startup work before `listen()` exceeding Hostinger's 3-second limit) is fixed.

### Creating the owner account (one time)

No admin exists on production and there are no default credentials. Open `https://natureblends.in/admin`: while the
admin table is empty and `ADMIN_SETUP_TOKEN` is set, it shows **Create the owner account**. Enter the setup token
(handed over privately), your name, email and a password of your choice. The form closes permanently once the owner
exists; then delete `ADMIN_SETUP_TOKEN` in hPanel → Node.js → Environment variables (and restart).
**Done for production on 30 Nov 2026:** the owner account was created and the token removed. Add staff in
Admin → Security. (SSH alternative: `npm run create-admin`.)

---

The sections below are the original from-scratch runbook, kept for rebuilding the setup elsewhere.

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

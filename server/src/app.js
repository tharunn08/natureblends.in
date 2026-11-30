import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { startupGate } from './lib/startup.js';
import { requestContext, errorHandler, apiNotFound } from './middleware/http.js';
import { csrf } from './middleware/csrf.js';
import { loadSessions } from './middleware/auth.js';
import { rateLimit } from './middleware/rateLimit.js';
import health from './routes/health.js';
import webhooks from './routes/webhooks.js';
import catalogRoutes from './routes/public/catalog.js';
import cartRoutes from './routes/public/cart.js';
import checkoutRoutes from './routes/public/checkout.js';
import accountRoutes from './routes/public/account.js';
import adminAuth from './routes/admin/auth.js';
import adminCatalog from './routes/admin/catalog.js';
import adminOps from './routes/admin/operations.js';
import adminSite from './routes/admin/site.js';
import adminAnalytics from './routes/admin/analytics.js';
import { getProductBySlug, getCategory, sitemapEntries } from './services/catalog.js';
import { getSettings } from './services/settings.js';
import { buildHead, injectHead, organizationLd, breadcrumbLd, productLd } from './lib/seo.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(requestContext);
  app.use(startupGate);
  // One canonical host: www.<domain> → <domain> (301), so cookies, carts and SEO signals never split.
  const canonical = (() => { try { return new URL(config.publicUrl); } catch { return null; } })();
  if (config.isProd && canonical && !canonical.hostname.startsWith('www.')) {
    app.use((req, res, next) => (req.hostname === `www.${canonical.hostname}` ? res.redirect(301, `${canonical.origin}${req.originalUrl}`) : next()));
  }
  if (config.siteNoindex) {
    app.use((_req, res, next) => {
      res.set('X-Robots-Tag', 'noindex, nofollow');
      next();
    });
  }
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", 'https://checkout.razorpay.com'],
          'style-src': ["'self'", 'https://fonts.googleapis.com', "'unsafe-inline'"],
          'font-src': ["'self'", 'https://fonts.gstatic.com'],
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
          'frame-src': ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
          'form-action': ["'self'"],
          'frame-ancestors': ["'none'"],
          'upgrade-insecure-requests': config.isProd ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      strictTransportSecurity: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use(compression());

  // Health checks and webhooks first: no cookies/CSRF needed, webhooks need the raw body.
  app.use('/api', health);
  app.use('/api/webhooks', webhooks);

  // Default for every API response: never stored by browsers or CDNs. Routes opt in to shared caching explicitly.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(cookieParser());
  app.use(express.json({ limit: '200kb' }));
  app.use('/api', rateLimit({ name: 'api', windowMs: 60_000, max: 300 }));
  app.use('/api', csrf);
  app.use(loadSessions);

  app.use('/api', catalogRoutes);
  app.use('/api', cartRoutes);
  app.use('/api', checkoutRoutes);
  app.use('/api', accountRoutes);
  app.use('/api/admin/auth', adminAuth);
  app.use('/api/admin', adminAnalytics);
  app.use('/api/admin', adminCatalog);
  app.use('/api/admin', adminOps);
  app.use('/api/admin', adminSite);
  app.use('/api', apiNotFound);

  // Product images live in persistent storage OUTSIDE the deploy directory (UPLOAD_DIR).
  app.use('/uploads', express.static(config.uploadDir, { immutable: true, maxAge: '365d', fallthrough: false, index: false, dotfiles: 'deny' }));

  // Built frontend: hashed assets are immutable; everything else short-lived.
  app.use('/assets', express.static(path.join(config.webDist, 'assets'), { immutable: true, maxAge: '365d', fallthrough: false }));
  app.use(express.static(config.webDist, { index: false, maxAge: '1h' }));

  app.get('/robots.txt', (_req, res) => {
    if (config.siteNoindex) return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /cart\nDisallow: /checkout\nDisallow: /account\n\nSitemap: ${config.publicUrl}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', async (_req, res) => {
    const { products, categories } = await sitemapEntries();
    const base = config.publicUrl;
    const url = (loc, lastmod, priority) => `  <url><loc>${loc}</loc>${lastmod ? `<lastmod>${new Date(lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}<priority>${priority}</priority></url>`;
    const statics = ['', '/shop', '/about', '/contact', '/faq', '/policies/privacy', '/policies/terms', '/policies/shipping', '/policies/returns'];
    res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
        ...statics.map((s) => url(base + s, null, s === '' ? '1.0' : '0.5')),
        ...categories.map((c) => url(`${base}/category/${c.slug}`, c.updated_at, '0.8')),
        ...products.map((p) => url(`${base}/product/${p.slug}`, p.updated_at, '0.9')),
      ].join('\n')}\n</urlset>\n`,
    );
  });

  // SPA fallback with server-rendered <head> for SEO.
  const indexPath = path.join(config.webDist, 'index.html');
  let indexHtml = null;
  const loadIndex = () => {
    if (!indexHtml || !config.isProd) indexHtml = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : null;
    return indexHtml;
  };

  app.get(/^(?!\/api\/|\/uploads\/|\/assets\/).*/, async (req, res, next) => {
    const html = loadIndex();
    if (!html) return res.status(503).type('text/plain').send('Frontend not built. Run `npm run build`.');
    try {
      const settings = await getSettings();
      const store = settings.store;
      const base = config.publicUrl;
      const canonical = base + (req.path === '/' ? '' : req.path.replace(/\/$/, ''));
      let head = {
        title: `${store.name} — ${store.tagline}`,
        description: settings['content.home'].hero_subtitle,
        canonical,
        image: `${base}/brand/og-default.jpg`,
        jsonLdBlocks: [organizationLd(base, store)],
      };
      let status = 200;
      const m = req.path.match(/^\/(product|category)\/([a-z0-9-]+)\/?$/);
      if (m && m[1] === 'product') {
        try {
          const p = await getProductBySlug(m[2]);
          head = {
            title: p.seo.title,
            description: p.seo.description,
            canonical: `${base}/product/${p.slug}`,
            image: p.images[0] ? `${base}/uploads/${p.images[0].key}-1400.webp` : head.image,
            type: 'product',
            jsonLdBlocks: [
              productLd(base, p),
              breadcrumbLd(base, [{ name: 'Home', path: '/' }, { name: p.category.name, path: `/category/${p.category.slug}` }, { name: p.name, path: `/product/${p.slug}` }]),
            ],
          };
        } catch { status = 404; head.title = 'Product not found — Nature Blends'; head.noindex = true; }
      } else if (m && m[1] === 'category') {
        try {
          const c = await getCategory(m[2]);
          head = {
            ...head,
            title: c.seoTitle || `${c.name} | Nature Blends`,
            description: c.seoDescription || c.description || head.description,
            canonical: `${base}/category/${c.slug}`,
            jsonLdBlocks: [breadcrumbLd(base, [{ name: 'Home', path: '/' }, { name: c.name, path: `/category/${c.slug}` }])],
          };
        } catch { status = 404; head.noindex = true; }
      } else if (/^\/(admin|account|cart|checkout|order)/.test(req.path)) {
        head.noindex = true;
        head.title = req.path.startsWith('/admin') ? 'Admin — Nature Blends' : head.title;
      }
      res.status(status).set('Cache-Control', 'no-cache').type('html').send(injectHead(html, buildHead(head)));
    } catch (err) {
      next(err);
    }
  });

  app.use(errorHandler);
  return app;
}

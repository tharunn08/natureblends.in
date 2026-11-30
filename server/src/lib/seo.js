/**
 * Server-side SEO for the single-page app: every HTML response gets correct <title>, description,
 * canonical URL, Open Graph tags and JSON-LD before the browser runs any JavaScript, so crawlers
 * and link previews see real product data. Pure string functions (unit tested).
 */
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** JSON for <script type="application/ld+json"> — escapes "<" so the payload can never close the tag. */
export const jsonLd = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function buildHead({ title, description, canonical, image, type = 'website', jsonLdBlocks = [], noindex = false }) {
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    `<meta property="og:type" content="${escapeHtml(type)}">`,
    `<meta property="og:site_name" content="Nature Blends">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(canonical)}">`,
    image ? `<meta property="og:image" content="${escapeHtml(image)}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`,
    noindex ? '<meta name="robots" content="noindex, nofollow">' : '',
    ...jsonLdBlocks.map((b) => `<script type="application/ld+json">${jsonLd(b)}</script>`),
  ];
  return tags.filter(Boolean).join('\n    ');
}

export function injectHead(html, head) {
  return html.replace(/<title>[\s\S]*?<\/title>/, '').replace('<!--app-head-->', head);
}

export function organizationLd(base, store) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: store.name,
    legalName: store.legal_name,
    url: base,
    logo: `${base}/brand/logo-full.png`,
    email: store.email,
    telephone: store.phone,
    slogan: store.tagline,
  };
}

export function breadcrumbLd(base, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: base + it.path })),
  };
}

/** Product schema with only real data: no invented ratings, GTINs or brand claims. */
export function productLd(base, product) {
  const offers = product.variants.map((v) => ({
    '@type': 'Offer',
    sku: v.sku,
    price: (v.price / 100).toFixed(2),
    priceCurrency: 'INR',
    availability: v.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    url: `${base}/product/${product.slug}`,
    itemCondition: 'https://schema.org/NewCondition',
  }));
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.shortDescription || product.description || '',
    image: product.images.slice(0, 4).map((i) => `${base}/uploads/${i.key}-1400.webp`),
    brand: { '@type': 'Brand', name: 'Nature Blends' },
    category: product.category.name,
    sku: product.variants[0]?.sku,
    offers: offers.length === 1 ? offers[0] : {
      '@type': 'AggregateOffer',
      priceCurrency: 'INR',
      lowPrice: (Math.min(...product.variants.map((v) => v.price)) / 100).toFixed(2),
      highPrice: (Math.max(...product.variants.map((v) => v.price)) / 100).toFixed(2),
      offerCount: offers.length,
      offers,
    },
  };
  if (product.rating && product.rating.count > 0) {
    ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: product.rating.average, reviewCount: product.rating.count };
  }
  return ld;
}

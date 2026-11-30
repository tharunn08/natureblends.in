import { query, json, parseJson } from '../db.js';

/**
 * Store configuration + editable website content, stored as JSON rows in `settings`.
 * DEFAULTS are used only when a key has never been saved; the seed writes them once.
 * Policy texts are DRAFTS — the admin panel shows a banner until they are reviewed.
 */
export const DEFAULTS = {
  store: {
    name: 'Nature Blends',
    tagline: 'Rooted in nature, blended with care.',
    legal_name: 'Nature Blends LLP',
    email: 'care@natureblends.in',
    phone: '+91 91803 89178',
    whatsapp: '919180389178',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    address: '103, Sai Sumukha, Telecom Clusters, Government Electric Factory, Bangalore 560026',
    gstin: '',
  },
  tax: { mode: 'inclusive', default_rate_bps: 1800, placeholder: true },
  payments: { cod_enabled: false },
  inventory: { low_stock_default: 10 },
  analytics: { include_test_orders: false },
  pricing: { placeholder: true },
  'content.announcement': { enabled: true, text: 'Free shipping on orders above ₹999', link: '/shop' },
  'content.home': {
    hero_eyebrow: 'Sacred Dhoop · Dhoop Cups · Car Fragrance',
    hero_title: 'Rooted in nature, blended with care.',
    hero_subtitle: 'Traditional Indian ingredients — gomaya from Desi cows, sambrani and neem — made into dhoop, cups and fragrances for your home and your car.',
    hero_cta_label: 'Shop the collection',
    hero_cta_link: '/shop',
    hero_image_key: 'products/divya-oud-sacred-dhoop',
    story_title: 'Everyday rituals, made pure again.',
    story_body: 'Nature Blends brings traditional Indian ingredients, gomaya from Desi cows, sambrani and neem, into dhoop, cups and fragrances for the home and the car.',
  },
  'content.promises': [
    'Pure Ingredients', 'Contains Natural Oils', 'No Harmful Chemicals', 'Alcohol Free', 'Free from Animal Testing',
    'Recyclable Materials', 'No Child Labour Used', 'Strong Long Lasting Fragrance', '100% Natural', 'Eco Friendly',
  ],
  'content.about': {
    title: 'Everyday rituals, made pure again.',
    body: 'Nature Blends brings traditional Indian ingredients — gomaya from Desi cows, sambrani and neem — into dhoop, cups and fragrances for the home and the car.\n\nOur Gomaya range is made with gomaya, held in deep reverence in Indian tradition, Ayurveda and ritual. Our Gayatri JapaMala is handcrafted from 108 beads of pure Desi cow dung.\n\n[Add your brand story: founding year and mission.]',
    marketed_by: 'Nature Blends LLP, 103, Sai Sumukha, Telecom Clusters, Government Electric Factory, Bangalore 560026',
    manufacturers: [
      { range: 'Gomaya range', name: 'Javvaji Products, 2/11 Yadava Bazar, Old Guntur, Guntur 522001' },
      { range: 'JapaMala', name: 'Cowveda Wellness, 2, Basement, Khanderao Smurti Bldg, Dattapada Road, Near BMC School, Borivali East, Mumbai 400066' },
    ],
  },
  'content.faq': [
    { q: 'What is gomaya?', a: 'Gomaya is cow dung from Desi cows, held in deep reverence in Indian tradition, Ayurveda and ritual. Our Gomaya Dhoop Batti and Dhoop Cups are made with it.' },
    { q: 'How do I use dhoop cups?', a: 'Place the cup on a heat-resistant plate or holder, light the top edge of the cup, then let it smoulder and enjoy the natural fragrance.' },
    { q: 'Are prices inclusive of taxes?', a: 'Yes. All prices shown are inclusive of GST. Shipping, if any, is shown at checkout.' },
    { q: 'How can I track my order?', a: 'Use the Track Order page with your order number and the email you used at checkout, or sign in to your account to see your order history.' },
    { q: 'How do I contact you?', a: 'Call or WhatsApp +91 91803 89178, or email care@natureblends.in.' },
  ],
  'content.contact': { phone: '+91 91803 89178', email: 'care@natureblends.in', whatsapp: '919180389178', hours: '', address: '103, Sai Sumukha, Telecom Clusters, Government Electric Factory, Bangalore 560026' },
  'content.social': { instagram: '', facebook: '', youtube: '' },
  'content.footer': { blurb: 'Traditional Indian ingredients made into dhoop, cups and fragrances for the home and the car.' },
  'content.policies': {
    reviewed: false,
    privacy: 'This draft privacy policy must be reviewed before launch.\n\nWe collect the details you give us at checkout or registration (name, email, phone, delivery address) to fulfil your orders, provide support and — only if you opt in — send you updates. Payments are processed by our payment partner; we never see or store your card details. We use a first-party cookie to keep your cart and to measure which products are viewed; it contains no personal information. We do not sell your data. To access or delete your data, write to care@natureblends.in.',
    terms: 'These draft terms must be reviewed before launch.\n\nBy placing an order you agree to provide accurate information. Prices are in Indian Rupees and inclusive of GST. We may cancel an order if a product is unavailable or a price was displayed in error, in which case any payment is refunded in full. Products are for the uses described on their packaging.',
    shipping: 'This draft shipping policy must be reviewed before launch.\n\nWe ship across India. Delivery charges and estimated delivery times are shown at checkout for each shipping method. You will receive tracking details once your order ships.',
    returns: 'This draft return and refund policy must be reviewed before launch.\n\nIf an item arrives damaged or incorrect, contact care@natureblends.in within [X] days of delivery with your order number and photos. Approved refunds are issued to the original payment method. For hygiene reasons, opened dhoop, cups and fragrances may not be returnable unless faulty.',
  },
};

let cache = null;
let cacheAt = 0;

export async function getSettings({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < 30_000) return cache;
  const rows = await query('SELECT `key`, value FROM settings');
  const out = structuredClone(DEFAULTS);
  for (const r of rows) {
    const v = parseJson(r.value);
    out[r.key] = v && typeof v === 'object' && !Array.isArray(v) && DEFAULTS[r.key] && !Array.isArray(DEFAULTS[r.key]) ? { ...DEFAULTS[r.key], ...v } : v;
  }
  cache = out;
  cacheAt = Date.now();
  return out;
}

export async function setSetting(key, value, adminId = null, conn = null) {
  await query(
    'INSERT INTO settings (`key`, value, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)',
    [key, json(value), adminId],
    conn,
  );
  cache = null;
}

export const invalidateSettings = () => { cache = null; };

/** Public subset safe to send to the storefront. */
export function publicSettings(s, paymentMode) {
  return {
    store: { name: s.store.name, tagline: s.store.tagline, email: s.store.email, phone: s.store.phone, whatsapp: s.store.whatsapp, currency: s.store.currency },
    tax: { mode: s.tax.mode },
    payments: { mode: paymentMode, cod: !!s.payments.cod_enabled },
    announcement: s['content.announcement'],
    home: s['content.home'],
    promises: s['content.promises'],
    about: s['content.about'],
    faq: s['content.faq'],
    contact: s['content.contact'],
    social: s['content.social'],
    footer: s['content.footer'],
    policies: s['content.policies'],
  };
}

export const CONTENT_KEYS = Object.keys(DEFAULTS).filter((k) => k.startsWith('content.'));
export const CONFIG_KEYS = ['store', 'tax', 'payments', 'inventory', 'analytics', 'pricing'];

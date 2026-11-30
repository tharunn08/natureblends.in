/**
 * Nature Blends initial catalogue (seed data).
 *
 * Source of truth for this file:
 *   - "Nature Blends Product Catalogue 2026" PDF (5 pages)
 *   - Product image ZIP (33 images) — every file is mapped below
 *   - Gayatri JapaMala packaging image embedded on catalogue page 3 (not in the ZIP)
 *
 * Rules followed:
 *   - No ingredients, certifications or claims beyond what the catalogue / packaging shows.
 *     Fields marked [TO CONFIRM] in the catalogue are left empty (null) so the admin can fill them.
 *   - Prices are DEVELOPMENT PLACEHOLDERS (pricing is not finalised). They are seeded once and are
 *     never overwritten by later seed runs; the admin panel is the source of truth after first seed.
 *     Exception: Gayatri JapaMala uses ₹180, the MRP printed on its packaging.
 *   - Money is stored in paise (integer) everywhere.
 */

const SACRED_DHOOP_USAGE =
  'Light the tip of the dhoop batti, let the flame catch for a few seconds, then gently blow it out and place it upright in a heat-resistant holder. Never leave burning dhoop unattended.';
const DHOOP_CUP_USAGE =
  '1. Place the cup on a heat-resistant plate or holder.\n2. Light the top edge of the cup.\n3. Let it smoulder and enjoy the natural fragrance.';
const GOMAYA_STORY =
  'Gomaya is cow dung from Desi cows, held in deep reverence in Indian tradition, Ayurveda and ritual.';

export const categories = [
  {
    slug: 'sacred-dhoop',
    name: 'Sacred Dhoop',
    description: 'Slow-burning dhoop for daily pooja, meditation and a calm home.',
    sort_order: 1,
  },
  {
    slug: 'gomaya-dhoop-batti',
    name: 'Gomaya Dhoop Batti',
    description: GOMAYA_STORY,
    sort_order: 2,
  },
  {
    slug: 'dhoop-cups',
    name: 'Dhoop Cups',
    description: 'Ready-to-light dhoop cups in boxes of 12.',
    sort_order: 3,
  },
  {
    slug: 'japa-mala',
    name: 'Japa Mala',
    description: 'A 108-bead Gomaya japa mala, handcrafted with devotion.',
    sort_order: 4,
  },
  {
    slug: 'hanging-car-diffusers',
    name: 'Hanging Car Diffusers',
    description: 'Glass bottle diffusers with a wooden cap, made to hang in your car.',
    sort_order: 5,
  },
  {
    slug: 'car-perfume-spray-cards',
    name: 'Car Perfume Spray & Fragrance Cards',
    description: 'Same scent, two ways: spray the cabin, hang the card.',
    sort_order: 6,
  },
];

const jar = (name, { premium = false, file }) => {
  const slug = `${name.toLowerCase().replace(/\s+/g, '-')}-sacred-dhoop`;
  return {
    slug,
    category: 'sacred-dhoop',
    name: `${name} Sacred Dhoop`,
    badge: premium ? 'Premium' : null,
    short_description: `${premium ? 'Premium dhoop batti' : 'Dhoop batti'} in a reusable glass jar — slow-burning dhoop for daily pooja, meditation and a calm home.`,
    description:
      `${name} is one of six Sacred Dhoop blends from Nature Blends, presented in a reusable glass jar with a gold-tone lid. ` +
      'Slow-burning dhoop for daily pooja, meditation and a calm home.',
    benefits: ['Slow-burning', 'Reusable glass jar'],
    ingredients: null, // catalogue: [SCENT] / [NET CONTENTS] to confirm
    usage_instructions: SACRED_DHOOP_USAGE,
    specifications: [
      { label: 'Format', value: 'Dhoop batti' },
      { label: 'Pack', value: 'Reusable glass jar' },
      { label: 'Net contents', value: '' },
      { label: 'Scent notes', value: '' },
    ],
    is_featured: premium,
    variants: [
      {
        sku: `NB-SD-${name.replace(/\s+/g, '').toUpperCase()}`,
        name: 'Glass jar',
        attributes: { pack: 'Glass jar' },
        price: premium ? 44900 : 34900,
        stock: 50,
        is_default: true,
      },
    ],
    images: [
      { file, key: `products/${slug}`, alt: `${name} Sacred Dhoop — dhoop batti in a reusable glass jar`, primary: true },
      packshot(slug, `${name} Sacred Dhoop glass jar — product shot`),
    ],
  };
};

const SCENT_NOTES = {
  // Taglines printed on the hanging-diffuser product images
  Chandan: 'Woody. Calm. Sacred.',
  'Citrus Rush': 'Zesty. Bright. Energising.',
  'Golden Leaf': 'Warm. Mellow. Golden.',
  Hues: 'Calm. Floral. Soothing.',
  Mystic: 'Warm. Resinous. Deep.',
  'Night Queen': 'Bold. Mysterious. Elegant.',
  Petals: 'Soft. Floral. Fresh.',
  Royale: null,
  Zen: null,
};

const fileSlug = (s) => s.replace(/\s+/g, '_');
const keySlug = (s) => s.toLowerCase().replace(/\s+/g, '-');
const skuPart = (s) => s.replace(/\s+/g, '').toUpperCase();

/**
 * Clean packshot cut out of the brand catalogue PDF (transparent product photo placed on a warm white canvas),
 * used as the second gallery image. `gallery: true` lets the seeder add these once to databases seeded earlier.
 * Sources are listed in CATALOGUE_PACKSHOTS (server/scripts/build-packshots.mjs) and docs/IMAGE_MAPPING.md.
 */
const packshot = (key, alt) => ({ file: `catalogue-packshot:${key}`, key: `products/${key}-packshot`, alt, gallery: true });

const DIFFUSER_SCENTS = ['Chandan', 'Night Queen', 'Petals', 'Mystic', 'Citrus Rush', 'Golden Leaf', 'Hues'];
const SPRAY_SCENTS = ['Golden Leaf', 'Citrus Rush', 'Petals', 'Royale', 'Zen', 'Night Queen', 'Hues'];

export const products = [
  // ── A · Sacred Dhoop ──────────────────────────────────────────────
  jar('Nandini', { file: 'NatureBlends_Nandini_mockup.jpg' }),
  jar('Divya Oud', { premium: true, file: 'NatureBlends_Divya_Oud_mockup.jpg' }),
  jar('Anagha', { file: 'NatureBlends_Anagha_mockup.jpg' }),
  jar('Shubha', { premium: true, file: 'NatureBlends_Shubha_mockup.jpg' }),
  jar('Nanda', { file: 'NatureBlends_Nanda_mockup.jpg' }),
  jar('Surabhi', { file: 'NatureBlends_Surabhi_mockup.jpg' }),

  // ── B · Gomaya Dhoop Batti ────────────────────────────────────────
  ...[
    ['Gomaya Sambrani', 'Gomaya powder and sambrani powder', 'NatureBlends_Gomaya_Sambrani_DhoopBatti_tall_mockup.jpg'],
    ['Shuddhi Neem', 'Gomaya powder and neem powder', 'NatureBlends_Shuddhi_Neem_DhoopBatti_tall_mockup.jpg'],
  ].map(([name, ingredients, file]) => {
    const slug = `${keySlug(name)}-dhoop-batti`;
    return {
      slug,
      category: 'gomaya-dhoop-batti',
      name: `${name} Dhoop Batti`,
      badge: null,
      short_description: `Gomaya dhoop batti made with ${ingredients.toLowerCase()}. Box of 12.`,
      description: `${GOMAYA_STORY} ${name} Dhoop Batti is made with ${ingredients.toLowerCase()} and comes in a box of 12.`,
      benefits: [],
      ingredients,
      usage_instructions: SACRED_DHOOP_USAGE,
      specifications: [
        { label: 'Pack', value: 'Box of 12' },
        { label: 'Box dimensions', value: '70 × 100 × 33 mm' },
        { label: 'Manufactured by', value: 'Javvaji Products, 2/11 Yadava Bazar, Old Guntur, Guntur 522001' },
      ],
      length_mm: 100,
      width_mm: 70,
      height_mm: 33,
      is_featured: name === 'Gomaya Sambrani',
      variants: [
        { sku: `NB-GDB-${skuPart(name)}-12`, name: 'Box of 12', attributes: { pack: 'Box of 12' }, price: 14900, stock: 80, is_default: true },
      ],
      images: [
        { file, key: `products/${slug}`, alt: `${name} Gomaya Dhoop Batti box`, primary: true },
        packshot(slug, `${name} Gomaya Dhoop Batti box — product shot`),
      ],
    };
  }),

  // ── C · Dhoop Cups ────────────────────────────────────────────────
  ...[
    ['Datta Panchgavya', 'Dhoop Cups', null, 'NatureBlends_Datta_Panchgavya_box_mockup.jpg'],
    ['JayaGuru', 'Gomaya Dhoop Cups', null, 'NatureBlends_JayaGuru_box_mockup.jpg'],
    ['Gomaya Sambrani', 'Dhoops Cup', 'Gomaya powder and sambrani powder', 'NatureBlends_Gomaya_Sambrani_box_scene2.jpg'],
    ['Shuddhi Neem', 'Dhoops Cup', 'Gomaya powder and neem powder', 'NatureBlends_Shuddhi_Neem_box_scene2.jpg'],
  ].map(([name, label, ingredients, file]) => {
    const slug = `${keySlug(name)}-dhoop-cups`;
    return {
      slug,
      category: 'dhoop-cups',
      name: `${name} Dhoop Cups`,
      badge: null,
      short_description: `Ready-to-light ${label.toLowerCase()} · 12 cups.`,
      description: `Ready-to-light ${name} ${label.toLowerCase()} in a box of 12.${ingredients ? ` Made with ${ingredients.toLowerCase()}.` : ''}`,
      benefits: ['Ready to light'],
      ingredients, // Datta Panchgavya & JayaGuru: [TO CONFIRM] in catalogue
      usage_instructions: DHOOP_CUP_USAGE,
      specifications: [
        { label: 'Pack', value: 'Box of 12 cups' },
        { label: 'Pack label', value: label },
      ],
      is_featured: name === 'Datta Panchgavya',
      variants: [
        { sku: `NB-DC-${skuPart(name)}-12`, name: 'Box of 12 cups', attributes: { pack: '12 cups' }, price: 19900, stock: 60, is_default: true },
      ],
      images: [
        { file, key: `products/${slug}`, alt: `${name} ${label} — box of 12`, primary: true },
        packshot(slug, `${name} ${label} box — product shot`),
      ],
    };
  }),

  // ── D · Japa Mala ─────────────────────────────────────────────────
  {
    slug: 'gayatri-japamala',
    category: 'japa-mala',
    name: 'Gayatri JapaMala',
    badge: 'Pooja essential',
    short_description: 'Handcrafted with devotion from 108 beads of pure Desi cow dung (Gomay).',
    description:
      'Handcrafted with devotion from 108 beads of pure Desi cow dung (Gomay). Use it for daily jaap, hang it at your entrance for Vastu, or keep it in your prayer room.',
    benefits: ['108 beads', 'Biodegradable', 'Chemical-free'],
    ingredients: '100% pure Desi cow dung (Gomay)',
    usage_instructions: 'Use it for daily jaap, hang it at your entrance for Vastu, or keep it in your prayer room.',
    specifications: [
      { label: 'Material', value: '100% pure Desi cow dung (Gomay)' },
      { label: 'Beads', value: '108 · natural matte, earthy finish' },
      { label: 'Pack', value: '1 unit · biodegradable, chemical-free' },
      { label: 'Manufactured by', value: 'Cowveda Wellness, 2, Basement, Khanderao Smurti Bldg, Dattapada Road, Near BMC School, Borivali East, Mumbai 400066' },
    ],
    is_featured: true,
    variants: [
      // ₹180 = MRP printed on the Gayatri JapaMala packaging (catalogue page 3)
      { sku: 'NB-JM-GAYATRI-108', name: '1 unit', attributes: { pack: '1 unit' }, price: 18000, stock: 40, is_default: true },
    ],
    images: [
      {
        file: 'catalogue-page-3:gayatri-japamala-pack',
        key: 'products/gayatri-japamala',
        alt: 'Gayatri JapaMala pack with 108 Gomay beads',
        primary: true,
      },
    ],
  },

  // ── E · Hanging Car Diffuser (one product, scent variants) ────────
  {
    slug: 'hanging-car-diffuser',
    category: 'hanging-car-diffusers',
    name: 'Hanging Car Diffuser',
    badge: null,
    short_description: 'Glass bottle with a wooden cap, made to hang in your car. Seven scents.',
    description:
      'A hanging car diffuser in a glass bottle with a wooden cap and braided cord. Choose from seven Nature Blends scents — from the woody calm of Chandan to the soft florals of Petals.',
    benefits: ['Refreshing aroma', 'Long lasting fragrance', 'Naturally inspired'],
    ingredients: null,
    usage_instructions: 'Hang the diffuser from your rear-view mirror using the cord.',
    specifications: [
      { label: 'Bottle', value: 'Glass bottle, wooden cap' },
      { label: 'Volume', value: '' }, // catalogue: [VOLUME] ml
    ],
    is_featured: true,
    variants: DIFFUSER_SCENTS.map((scent, i) => ({
      sku: `NB-HCD-${skuPart(scent)}`,
      name: scent,
      attributes: { scent, notes: SCENT_NOTES[scent] },
      price: 39900,
      stock: 45,
      is_default: i === 0,
      images: [
        {
          file: `NatureBlends_${fileSlug(scent)}_car_perfume_mockup.jpg`,
          key: `products/hanging-car-diffuser-${keySlug(scent)}`,
          alt: `${scent} hanging car diffuser — glass bottle with wooden cap`,
          primary: true,
        },
        packshot(`hanging-car-diffuser-${keySlug(scent)}`, `${scent} hanging car diffuser — product shot`),
      ],
    })),
    images: [],
  },

  // ── F · Car Perfume Spray + Fragrance Card ───────────────────────
  // Catalogue: "Sold as a set or separately: [TO CONFIRM]".
  // Seeded as: Set (active) + Spray only + Card only (inactive until the business confirms).
  {
    slug: 'car-perfume-spray-fragrance-card',
    category: 'car-perfume-spray-cards',
    name: 'Car Perfume Spray + Fragrance Card',
    badge: 'Matching pair',
    short_description: 'Same scent, two ways: a 10ml car perfume spray with its matching shield-shaped hanging card.',
    description:
      'Same scent, two ways: spray the cabin, hang the card. Each scent pairs a 10ml glass car perfume spray with a matching shield-shaped hanging fragrance card.',
    benefits: ['Spray the cabin', 'Hang the card'],
    ingredients: null,
    usage_instructions: 'Spray lightly into the cabin air. Hang the fragrance card from your rear-view mirror.',
    specifications: [
      { label: 'Car Perfume Spray', value: '10ml glass tube' },
      { label: 'Fragrance Card', value: 'Shield-shaped, hanging' },
    ],
    is_featured: false,
    variants: SPRAY_SCENTS.flatMap((scent, i) => {
      const spray = {
        file: `NatureBlends_${fileSlug(scent)}_10ml_mockup.jpg`,
        key: `products/car-perfume-spray-${keySlug(scent)}`,
        alt: `${scent} 10ml car perfume spray`,
      };
      const card = {
        file: `NatureBlends_${fileSlug(scent)}_fragrance_card_mockup.jpg`,
        key: `products/fragrance-card-${keySlug(scent)}`,
        alt: `${scent} shield-shaped hanging fragrance card`,
      };
      const sprayShot = packshot(`car-perfume-spray-${keySlug(scent)}`, `${scent} 10ml car perfume spray — product shot`);
      const cardShot = packshot(`fragrance-card-${keySlug(scent)}`, `${scent} fragrance card — product shot`);
      return [
        {
          sku: `NB-CPS-${skuPart(scent)}-SET`,
          name: `${scent} · Set`,
          attributes: { scent, format: 'Spray + Card set', notes: SCENT_NOTES[scent] },
          price: 34900,
          stock: 40,
          is_default: i === 0,
          images: [{ ...card, primary: true }, { ...spray }, cardShot, sprayShot],
        },
        {
          sku: `NB-CPS-${skuPart(scent)}-SPRAY`,
          name: `${scent} · Spray only`,
          attributes: { scent, format: 'Spray only', notes: SCENT_NOTES[scent] },
          price: 29900,
          stock: 0,
          is_active: false,
          images: [{ ...spray, primary: true }, sprayShot],
        },
        {
          sku: `NB-CPS-${skuPart(scent)}-CARD`,
          name: `${scent} · Card only`,
          attributes: { scent, format: 'Card only', notes: SCENT_NOTES[scent] },
          price: 9900,
          stock: 0,
          is_active: false,
          images: [{ ...card, primary: true }, cardShot],
        },
      ];
    }),
    images: [],
  },
];

/** Every source image and where it went — used by the image pipeline and the mapping report. */
export function imageManifest() {
  const rows = new Map();
  const add = (product, variant, img) => {
    const prev = rows.get(img.file);
    const entry = prev || {
      file: img.file,
      key: img.key,
      product: product.name,
      category: categories.find((c) => c.slug === product.category).name,
      uses: [],
    };
    entry.uses.push({ variant: variant ? variant.name : null, primary: !!img.primary });
    rows.set(img.file, entry);
  };
  for (const p of products) {
    for (const img of p.images || []) add(p, null, img);
    for (const v of p.variants) for (const img of v.images || []) add(p, v, img);
  }
  return [...rows.values()];
}

export const shippingMethods = [
  // DEVELOPMENT PLACEHOLDERS — confirm rates with your courier partner.
  { code: 'standard', name: 'Standard delivery', description: 'Pan-India delivery', rate: 6000, free_above: 99900, eta_text: '4–7 business days', sort_order: 1 },
  { code: 'express', name: 'Express delivery', description: 'Faster dispatch and delivery', rate: 12000, free_above: null, eta_text: '2–3 business days', sort_order: 2 },
];

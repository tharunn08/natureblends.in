import { z } from 'zod';

/** Shared request validation schemas (zod). Server never trusts client-sent prices or totals. */

const trimmed = (max) => z.string().trim().min(1).max(max);
const optionalTrimmed = (max) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
export const email = z.string().trim().toLowerCase().email().max(190);
export const phone = z.string().trim().regex(/^\+?[0-9][0-9\s-]{7,16}$/, 'Enter a valid phone number').transform((v) => v.replace(/[\s-]/g, ''));
export const pincode = z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Enter a valid 6-digit PIN code');
export const id = z.coerce.number().int().positive();
export const paise = z.coerce.number().int().min(0).max(100_000_000);

export const address = z.object({
  name: trimmed(120),
  phone,
  line1: trimmed(190),
  line2: optionalTrimmed(190),
  city: trimmed(80),
  state: trimmed(80),
  postal_code: pincode,
  country: z.literal('IN').default('IN'),
});

export const cartAdd = z.object({ variantId: id, quantity: z.coerce.number().int().min(1).max(20).default(1) });
export const cartUpdate = z.object({ quantity: z.coerce.number().int().min(0).max(20) });
export const couponApply = z.object({ code: z.string().trim().toUpperCase().min(2).max(40) });

export const checkout = z.object({
  idempotencyKey: z.string().uuid(),
  email,
  name: trimmed(120),
  phone,
  shipping: address,
  billingSameAsShipping: z.boolean().default(true),
  billing: address.partial({ phone: true }).optional().nullable(),
  shippingMethod: z.string().trim().max(30),
  paymentMethod: z.enum(['razorpay', 'cod', 'test']),
  notes: optionalTrimmed(500),
  marketingOptIn: z.boolean().optional().default(false),
});

export const register = z.object({ name: trimmed(120), email, phone: phone.optional().nullable(), password: z.string().min(10).max(200) });
export const login = z.object({ email, password: z.string().min(1).max(200) });

export const productInput = z.object({
  name: trimmed(160),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens').max(180).optional(),
  category_id: id,
  badge: optionalTrimmed(40),
  short_description: optionalTrimmed(400),
  description: optionalTrimmed(20000),
  benefits: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
  ingredients: optionalTrimmed(4000),
  usage_instructions: optionalTrimmed(4000),
  specifications: z.array(z.object({ label: trimmed(60), value: z.string().trim().max(300) })).max(30).default([]),
  status: z.enum(['draft', 'active', 'archived']).default('draft'),
  is_visible: z.boolean().default(true),
  is_featured: z.boolean().default(false),
  tax_rate_bps: z.coerce.number().int().min(0).max(5000).nullable().optional(),
  hsn_code: optionalTrimmed(12),
  weight_grams: z.coerce.number().int().min(0).max(100000).nullable().optional(),
  length_mm: z.coerce.number().int().min(0).max(5000).nullable().optional(),
  width_mm: z.coerce.number().int().min(0).max(5000).nullable().optional(),
  height_mm: z.coerce.number().int().min(0).max(5000).nullable().optional(),
  seo_title: optionalTrimmed(160),
  seo_description: optionalTrimmed(320),
});

const priceRefine = (v, ctx) => {
  if (v.sale_price_paise !== null && v.sale_price_paise !== undefined && v.sale_price_paise > v.price_paise) {
    ctx.addIssue({ code: 'custom', path: ['sale_price_paise'], message: 'Sale price must not exceed the regular price' });
  }
  if (v.compare_at_paise && v.compare_at_paise < v.price_paise) {
    ctx.addIssue({ code: 'custom', path: ['compare_at_paise'], message: 'Compare-at price should be higher than the price' });
  }
};

export const variantInput = z
  .object({
    sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,64}$/, 'SKU: 3–64 letters, digits or hyphens'),
    name: trimmed(120),
    attributes: z.record(z.string().max(40), z.string().max(120).nullable()).default({}),
    price_paise: paise,
    sale_price_paise: paise.nullable().optional(),
    compare_at_paise: paise.nullable().optional(),
    low_stock_threshold: z.coerce.number().int().min(0).max(10000).default(10),
    weight_grams: z.coerce.number().int().min(0).max(100000).nullable().optional(),
    is_active: z.boolean().default(true),
    is_default: z.boolean().default(false),
    sort_order: z.coerce.number().int().min(0).max(1000).default(0),
  })
  .superRefine(priceRefine);

export const priceUpdate = z
  .object({ price_paise: paise, sale_price_paise: paise.nullable().optional(), compare_at_paise: paise.nullable().optional() })
  .superRefine(priceRefine);

export const bulkPrice = z.object({
  variantIds: z.array(id).min(1).max(500),
  mode: z.enum(['set', 'increase_percent', 'decrease_percent', 'increase_amount', 'decrease_amount', 'set_sale_percent_off', 'clear_sale']),
  value: z.coerce.number().min(0).max(10_000_000).default(0),
  roundTo: z.coerce.number().int().refine((v) => [0, 100, 500, 1000].includes(v)).default(0),
});

export const stockAdjust = z.object({
  mode: z.enum(['add', 'remove', 'set']),
  quantity: z.coerce.number().int().min(0).max(100000),
  reason: z.enum(['restock', 'adjustment', 'correction', 'return']),
  note: optionalTrimmed(255),
});

export const couponInput = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/, 'Code: letters, digits, - or _'),
    description: optionalTrimmed(255),
    type: z.enum(['percent', 'fixed']),
    value: z.coerce.number().int().positive(),
    min_order_paise: paise.default(0),
    max_discount_paise: paise.nullable().optional(),
    starts_at: z.coerce.date().nullable().optional(),
    ends_at: z.coerce.date().nullable().optional(),
    usage_limit: z.coerce.number().int().positive().nullable().optional(),
    per_customer_limit: z.coerce.number().int().positive().nullable().optional(),
    applies_to: z.enum(['all', 'products', 'categories']).default('all'),
    product_ids: z.array(id).default([]),
    category_ids: z.array(id).default([]),
    is_active: z.boolean().default(true),
  })
  .superRefine((c, ctx) => {
    if (c.type === 'percent' && c.value > 10000) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Percentage cannot exceed 100%' });
    if (c.starts_at && c.ends_at && c.ends_at <= c.starts_at) ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'End must be after start' });
    if (c.applies_to === 'products' && !c.product_ids.length) ctx.addIssue({ code: 'custom', path: ['product_ids'], message: 'Pick at least one product' });
    if (c.applies_to === 'categories' && !c.category_ids.length) ctx.addIssue({ code: 'custom', path: ['category_ids'], message: 'Pick at least one category' });
  });

export const categoryInput = z.object({
  name: trimmed(120),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(140).optional(),
  description: optionalTrimmed(2000),
  sort_order: z.coerce.number().int().min(0).max(1000).default(0),
  is_active: z.boolean().default(true),
  seo_title: optionalTrimmed(160),
  seo_description: optionalTrimmed(320),
});

export const analyticsQuery = z.object({
  preset: z.string().default('last_30_days'),
  from: z.string().optional(),
  to: z.string().optional(),
  compare: z.enum(['previous_period', 'previous_month', 'previous_year', 'none']).default('previous_period'),
  granularity: z.enum(['auto', 'day', 'week', 'month', 'quarter', 'year']).default('auto'),
  categoryId: id.optional(),
  productId: id.optional(),
  // Per-view override of Settings → Analytics → include test orders ('1' include, '0' exclude).
  test: z.enum(['0', '1']).optional(),
});

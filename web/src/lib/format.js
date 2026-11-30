const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('en-IN');

/** Paise → "₹349". Shows paise only when present. */
export const money = (paise) => (paise === null || paise === undefined ? '—' : (paise % 100 === 0 ? inr : inr2).format(paise / 100));
export const moneyExact = (paise) => inr2.format((paise || 0) / 100);
/** Compact for charts: ₹1.2L, ₹3.4K. */
export function moneyShort(paise) {
  const r = (paise || 0) / 100;
  if (Math.abs(r) >= 1e7) return `₹${(r / 1e7).toFixed(1)}Cr`;
  if (Math.abs(r) >= 1e5) return `₹${(r / 1e5).toFixed(1)}L`;
  if (Math.abs(r) >= 1e3) return `₹${(r / 1e3).toFixed(1)}K`;
  return `₹${Math.round(r)}`;
}
export const count = (n) => num.format(n || 0);
export const pct = (v, digits = 1) => (v === null || v === undefined || Number.isNaN(v) ? '—' : `${v.toFixed(digits)}%`);

const tz = 'Asia/Kolkata';
export const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const dateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
export function relative(d) {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return date(d);
}

/** Product image URL for a storage key + rendition. */
export const imageUrl = (key, size = 'sq600') => (key ? `/uploads/${key}-${size}.webp` : '/brand/monogram.webp');
export const srcSet = (key) => (key ? `/uploads/${key}-sq300.webp 300w, /uploads/${key}-sq600.webp 600w` : undefined);

export const statusLabel = (s) => ({
  pending: 'Pending', confirmed: 'Confirmed', processing: 'Processing', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned',
  paid: 'Paid', failed: 'Failed', refunded: 'Refunded', partially_refunded: 'Partly refunded', razorpay: 'Razorpay', cod: 'Cash on delivery', test: 'Test mode',
}[s] || s);

export const rupeesToPaise = (v) => Math.round(Number(String(v).replace(/[^0-9.]/g, '')) * 100);
export const paiseToRupees = (p) => (p === null || p === undefined ? '' : (p / 100).toFixed(p % 100 ? 2 : 0));

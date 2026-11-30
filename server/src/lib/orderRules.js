/** Order lifecycle rules — pure, unit tested. */

export const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'];

const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'packed', 'shipped', 'cancelled'],
  processing: ['packed', 'shipped', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
};

export const allowedNextStatuses = (status) => TRANSITIONS[status] || [];
export const canTransition = (from, to) => allowedNextStatuses(from).includes(to);

/**
 * Inventory policy when an order changes state:
 *  - cancelled before shipping → goods never left: always restock
 *  - returned → restock ONLY if the admin explicitly confirms the goods are resaleable
 *    (opened dhoop / fragrances usually are not) — never automatic
 */
export function restockOnTransition(from, to, { restockReturned = false } = {}) {
  if (to === 'cancelled') return ['pending', 'confirmed', 'processing', 'packed'].includes(from);
  if (to === 'returned') return !!restockReturned;
  return false;
}

/** Orders that count as sales in analytics (see docs/ANALYTICS_METRICS.md). */
export const COUNTED_STATUSES = ['confirmed', 'processing', 'packed', 'shipped', 'delivered', 'returned'];

/** Payment status after a refund of `amount` on an order with `total` and `alreadyRefunded`. */
export function paymentStatusAfterRefund(total, alreadyRefunded, amount) {
  const refunded = alreadyRefunded + amount;
  if (refunded > total) throw Object.assign(new Error('Refund exceeds the amount paid'), { status: 400, expose: true });
  return refunded === total ? 'refunded' : 'partially_refunded';
}

/** Admins may set payment status manually only for offline methods (COD) — never for gateway orders. */
export function canSetPaymentStatusManually(order, to) {
  if (order.payment_method === 'razorpay') return false;
  if (order.payment_method === 'test') return to !== 'paid';
  return ['pending', 'paid', 'failed'].includes(to);
}

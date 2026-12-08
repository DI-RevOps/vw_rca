/**
 * Coupon orders (2026-12): orders placed with a coupon (`rfm_orders.coupon_orders`, BigQuery `is_coupon_used = 1`), shown on the rep
 * view's clinic card and product family cards. About 1-2% of all orders, so most clinics have none in a week.
 *
 * `coupon` is undefined / null when the snapshot has no coupon data (an engine built before the Cube had the measure): callers show
 * nothing then, never "none".
 */
export type CouponRead = { text: string; share: number | null };

export function couponRead(coupon: number | null | undefined, orders: number): CouponRead | null {
  if (coupon === undefined || coupon === null || !Number.isFinite(coupon)) return null;
  if (!orders || orders <= 0) return null;
  const n = Math.round(coupon);
  const o = Math.round(orders);
  if (n <= 0) return { text: "None", share: 0 };
  const share = Math.min(1, n / o);
  return { text: `${n} of ${o} (${pct(share)})`, share };
}

/** Whole percent, but "<1%" rather than "0%" for a small non-zero share. */
export function pct(share: number): string {
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}

/**
 * Order mix of one product family in the period selected on the page (2026-12): how many orders were bundle orders and how many were
 * not, and (when known) how many used a coupon. Bundle and coupon counts come from the same family rows as the orders, so the
 * parts add up: bundle + not bundle = orders. A missing count (older snapshot) is left out, never shown as zero.
 */
export type FamilyMix = {
  orders: number;
  bundle: { n: number; share: number } | null;
  notBundle: { n: number; share: number } | null;
  coupon: { n: number; share: number } | null;
};

export function familyMix(orders: number, bundle: number | null | undefined, coupon: number | null | undefined): FamilyMix | null {
  if (!Number.isFinite(orders) || orders <= 0) return null;
  const part = (n: number | null | undefined) => (n === undefined || n === null || !Number.isFinite(n) ? null : { n: Math.round(Math.min(n, orders)), share: Math.min(1, Math.max(0, n / orders)) });
  const b = part(bundle);
  return { orders: Math.round(orders), bundle: b, notBundle: b ? { n: Math.round(orders) - b.n, share: 1 - b.share } : null, coupon: part(coupon) };
}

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

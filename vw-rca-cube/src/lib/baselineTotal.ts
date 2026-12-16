/**
 * "Total Baseline Orders" (2026-12-15): the Product Growth dial and cell, when no product family is picked, read all the Baseline tests
 * together (Foundation, Nutrient, Gut, Hormone, Cardio Baseline) instead of one Zoomer. Pure, so it tests without the page.
 *
 * Goal: only a Baseline with a fair baseline contributes one. A Baseline that is new (analytics/familyLaunch.ts), or that did not exist
 * in the baseline window, has no history to set a goal from, so it counts toward "so far" but adds nothing to the goal (the dial says so).
 */
export const BASELINE_TOTAL = "Total Baseline Orders";
export const isBaselineFamily = (f: string) => /baseline/i.test(f);

export type FamLike = {
  family: string;
  revenue: number;
  orders: number;
  expected: number;
  expectedOrders: number;
  baseline?: number;
  baselineOrders?: number;
  delta: number;
  orderDelta: number;
  couponOrders?: number;
};

export type BaselineTotal = {
  row: FamLike;
  /** Baselines with orders or a goal in the period. */
  families: string[];
  /** Baselines that add to the goal (a fair baseline exists). */
  goalFamilies: string[];
  /** Baselines counted in "so far" only (new, or no baseline window orders). */
  noGoalFamilies: string[];
  /** Orders of the Baselines with no goal. Where some Baselines have a goal and some do not, the dial adds these to the goal so the new ones count as on target (neither ahead nor behind). */
  neutralOrders: number;
};

export function baselineTotal(rows: readonly FamLike[], isNew: (family: string) => boolean): BaselineTotal | null {
  const bl = rows.filter(r => isBaselineFamily(r.family));
  if (!bl.length) return null;
  const goalFamilies: string[] = [];
  const noGoalFamilies: string[] = [];
  let neutralOrders = 0;
  let goalOrders = 0;
  const row: FamLike = { family: BASELINE_TOTAL, revenue: 0, orders: 0, expected: 0, expectedOrders: 0, baseline: 0, baselineOrders: 0, delta: 0, orderDelta: 0 };
  let coupon: number | undefined;
  for (const r of bl) {
    row.revenue += r.revenue;
    row.orders += r.orders;
    if (r.couponOrders !== undefined) coupon = (coupon ?? 0) + r.couponOrders;
    const fair = !isNew(r.family) && (r.baselineOrders ?? 0) > 0;
    if (fair) {
      goalFamilies.push(r.family);
      goalOrders += r.orders;
      row.expected += r.expected;
      row.expectedOrders += r.expectedOrders;
      row.baseline! += r.baseline ?? 0;
      row.baselineOrders! += r.baselineOrders ?? 0;
    } else {
      noGoalFamilies.push(r.family);
      neutralOrders += r.orders;
    }
  }
  if (coupon !== undefined) row.couponOrders = coupon;
  // The gap is read only over the Baselines that have a goal, so a new one with no goal cannot make the total look ahead.
  row.orderDelta = goalFamilies.length ? goalOrders - row.expectedOrders : 0;
  row.delta = goalFamilies.length ? bl.filter(r => goalFamilies.includes(r.family)).reduce((t, r) => t + r.revenue, 0) - row.expected : 0;
  return { row, families: bl.map(r => r.family), goalFamilies, noGoalFamilies, neutralOrders };
}

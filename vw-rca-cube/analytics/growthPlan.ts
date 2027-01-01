/**
 * Inputs for the Growth plan page (src/pages/GrowthPlanView.tsx), measured from the same Cube orders the dashboard uses.
 *
 * The page's maths is the Growth Plan 2027 planner's own (src/lib/growthPlannerCore.ts). This module only supplies what that
 * planner asks the user to type in: revenue so far this year and its weekday share, the planner's per-weekday order counts per
 * product family, bundle orders, order counts per combination, the new-clinic funnel and its median order values. Anything it
 * cannot measure is listed in `missing`, and the page keeps the planner's own default for it.
 *
 * `buildPlanData` is pure (rows in, inputs out) and is what scripts/growth-plan-data.test.ts covers; `inputs` pulls the rows.
 */
import { internal } from "./_generated/api";
import { internalQuery } from "./_generated/server";
import { loadCfg } from "./config";
import { ordersRows } from "./cube";
import { diffDays, eachDay, isWeekday } from "./dateUtils";
import { gatedAction } from "./gated";
import { HOLIDAYS } from "./goalCurve";
import { num, splitFamilies } from "./powerbi";

/** The planner's 15 product families, in the planner's own keys. First matching rule wins, so the longer names come first. */
const FAMILY_RULES: Array<[RegExp, string]> = [
  // Baseline tests first: "Gut Baseline" must not land on Gut Zoomer
  [/gut.*baseline|baseline.*gut/i, "gutbase"],
  [/hormone.*baseline|baseline.*hormone/i, "hzbase"],
  [/foundation.*baseline|baseline.*foundation/i, "fzbase"],
  [/nutrient.*baseline|baseline.*nutrient/i, "nutbase"],
  [/cardio.*baseline|baseline.*cardio/i, "cardiobase"],
  [/food\s*bundle.*dbs|dbs.*food\s*bundle/i, "foodbundledbs"],
  [/food\s*bundle/i, "foodbundle"],
  [/food.*dbs|dbs.*food/i, "fooddbs"],
  [/food/i, "food"],
  [/neural.*dbs|dbs.*neural/i, "neuraldbs"],
  [/neural/i, "neural"],
  [/total\s*tox|\bttox\b/i, "ttox"],
  [/toxin/i, "toxin"],
  [/gut/i, "gut"],
  [/nutrient/i, "nutrient"],
  [/hormone/i, "hz"],
  [/foundation/i, "fz"],
  [/cardio/i, "cardio"],
  [/immune/i, "immune"],
  [/cellular/i, "cellular"],
];
export const familyKeyOf = (name: string): string | null => FAMILY_RULES.find(([re]) => re.test(name))?.[1] ?? null;
/** Lines with no planner family. They get a card only for orders that have nothing else, so an add-on never turns a Zoomer order into a bundle. */
const OTHER_RULES: Array<[RegExp, string]> = [[/tick/i, "tickborne"], [/non[\s-]*zoomer/i, "nonzoomer"]];
/** The plan is FY2027 on a 2026 base; both stay put when the calendar rolls over. */
const BASE_YEAR = 2026;
/** The same date a year earlier; 29 February becomes the 28th. */
const yearBefore = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace("-02-29", "-02-28");
export function planWindow(today: string, currentEnd: string): { start: string; end: string; planYear: number } {
  const start = `${BASE_YEAR}-01-01`;
  const end = [currentEnd, `${BASE_YEAR}-12-31`, today].filter(d => d >= start).sort()[0];
  return { start, end, planYear: BASE_YEAR + 1 };
}
const SELF_BUNDLE = new Set(["ttox", "foodbundle", "foodbundledbs"]);
/** The planner's combination cards, as family sets (same order and keys as COMBOS in src/lib/growthPlannerCore.ts). */
const COMBO_SETS: Array<[string, string[]]> = [
  ["c1", ["gut", "ttox"]], ["c2", ["gut", "hz"]], ["c3", ["gut", "toxin"]], ["c4", ["gut", "neuraldbs"]],
  ["c5", ["nutrient", "ttox"]], ["c6", ["gut", "nutrient"]], ["c7", ["gut", "hz", "toxin"]], ["c8", ["fz", "gut"]],
];

export type DayRev = { d: string; rev: number };
/** One row per distinct product-family string, over the window (the Cube order family is a comma-joined set). */
export type FamRow = { fam: string; n: number; rev: number; bord: number; brev: number };
export type FunnelRaw = { signups: number; o1: number; o2: number; o3: number; days: number; r1: number[]; r2: number[]; r3: number[] };

export type PlanData = {
  asOf: string;
  window: { start: string; end: string; days: number; weekdays: number };
  revenue: { achieved: number; wdShare: number };
  slowDays: number | null;
  bundle: { orders: number; days: number; aov: number } | null;
  families: Array<{ key: string; base: number; value: number | null; share: number }>;
  combos: Array<{ key: string; wd: number }>;
  unmappedFamilies: string[];
  /** Orders per weekday and bundled share by product over the same window a year earlier: what was actually achieved since. */
  lastFamilies?: Array<{ key: string; base: number; share: number }>;
  funnel: { signups: number; o1: number; o2: number; o3: number; days: number; m1: number | null; m2: number | null; m3: number | null } | null;
  missing: string[];
};

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Weekdays (Mon–Fri) the dashboard's holiday table marks as closed in a calendar year (the planner's "slow days"); null when the table has none for that year. */
export function planSlowDays(year: number): number | null {
  let n = 0, any = false;
  for (const [d] of HOLIDAYS) if (d.startsWith(`${year}-`)) { any = true; if (isWeekday(d) && HOLIDAYS.get(d)!.cls === "closed") n++; }
  return any ? n : null;
}

export function buildPlanData(args: { start: string; end: string; planYear: number; days: DayRev[]; fams: FamRow[]; funnel: FunnelRaw | null; last?: { start: string; end: string; fams: FamRow[] } }): PlanData {
  const { start, end } = args;
  const cal = eachDay(start, end);
  const weekdays = cal.filter(isWeekday).length;
  const missing: string[] = [];
  const achieved = args.days.reduce((t, x) => t + x.rev, 0);
  const wdRev = args.days.filter(x => isWeekday(x.d)).reduce((t, x) => t + x.rev, 0);
  const wdShare = achieved > 0 ? (wdRev / achieved) * 100 : 0;

  const unmapped = new Set<string>();
  const perKey = new Map<string, { n: number; bundled: number; singleN: number; singleRev: number }>();
  const comboN = new Map<string, number>();
  let bundleOrders = 0, bundleRev = 0;
  for (const r of args.fams) {
    bundleOrders += r.bord;
    bundleRev += r.brev;
    const keys = new Set<string>(), other = new Set<string>();
    for (const name of splitFamilies(r.fam)) {
      const k = familyKeyOf(name);
      if (k) { keys.add(k); continue; }
      const o = OTHER_RULES.find(([re]) => re.test(name))?.[1];
      if (o) other.add(o); else if (name !== "Unmapped") unmapped.add(name);
    }
    if (!keys.size) { const o = OTHER_RULES.find(([, k]) => other.has(k)); if (o) keys.add(o[1]); }
    const multi = keys.size >= 2;
    for (const k of keys) {
      const p = perKey.get(k) ?? perKey.set(k, { n: 0, bundled: 0, singleN: 0, singleRev: 0 }).get(k)!;
      p.n += r.n;
      if (multi || SELF_BUNDLE.has(k)) p.bundled += r.n;
      else { p.singleN += r.n; p.singleRev += r.rev; }
    }
    if (multi) {
      const sig = [...keys].sort().join("+");
      comboN.set(sig, (comboN.get(sig) ?? 0) + r.n);
    }
  }
  const families = [...perKey.entries()].map(([key, p]) => ({
    key,
    base: weekdays > 0 ? p.n / weekdays : 0,
    value: p.singleN > 0 ? p.singleRev / p.singleN : null,
    share: p.n > 0 ? (p.bundled / p.n) * 100 : 0,
  }));
  const combos = COMBO_SETS.map(([key, fams]) => ({ key, wd: weekdays > 0 ? (comboN.get([...fams].sort().join("+")) ?? 0) / weekdays : 0 }));
  if (!families.length) missing.push("Product family orders");
  if (bundleOrders <= 0) missing.push("Bundle orders");
  const slowDays = planSlowDays(args.planYear);
  if (slowDays == null) missing.push("Holidays for the plan year");

  let funnel: PlanData["funnel"] = null;
  if (args.funnel && args.funnel.signups > 0 && args.funnel.days > 0) {
    const f = args.funnel;
    funnel = { signups: f.signups, o1: f.o1, o2: f.o2, o3: f.o3, days: f.days, m1: median(f.r1), m2: median(f.r2), m3: median(f.r3) };
  } else missing.push("New-clinic funnel");

  return {
    asOf: end,
    window: { start, end, days: cal.length, weekdays },
    revenue: { achieved, wdShare },
    slowDays,
    bundle: bundleOrders > 0 ? { orders: bundleOrders, days: cal.length, aov: bundleRev / bundleOrders } : null,
    families,
    combos,
    unmappedFamilies: [...unmapped].sort(),
    funnel,
    missing,
    ...(args.last ? { lastFamilies: buildPlanData({ ...args.last, planYear: args.planYear, days: [], funnel: null }).families.map(({ key, base, share }) => ({ key, base, share })) } : {}),
  };
}

/** Funnel counts for the dashboard's current window, from the new-clinic tables the New Clinics funnel reads (all reps). */
export const funnelRaw = internalQuery({
  args: {},
  handler: async (ctx): Promise<FunnelRaw | null> => {
    const cfg = await loadCfg(ctx, "main");
    if (!cfg) return null;
    const gen = cfg.gen ?? 0;
    const start = cfg.currentStart, end = cfg.currentEnd;
    const seq = await ctx.db.query("newClinicOrderSeq").withIndex("by_gen", q => q.eq("gen", gen)).collect();
    const cohort = seq.filter(r => r.firstOrder >= start && r.firstOrder <= end);
    const daily = await ctx.db.query("signupDaily").withIndex("by_gen", q => q.eq("gen", gen)).collect();
    const signups = daily.filter(r => r.date >= start && r.date <= end).reduce((t, r) => t + r.count, 0);
    const at = (n: number) => cohort.filter(r => r.orderDates.length >= n);
    return {
      signups, o1: at(1).length, o2: at(2).length, o3: at(3).length, days: diffDays(start, end) + 1,
      r1: at(1).map(r => r.orderRevenue[0]), r2: at(2).map(r => r.orderRevenue[1]), r3: at(3).map(r => r.orderRevenue[2]),
    };
  },
});

export async function planDataFor(ctx: any, today = new Date().toISOString().slice(0, 10)): Promise<PlanData> {
  const key = `gplan3|${today}`;
  const hit: string | null = await ctx.runQuery(internal.ingest.getCache, { key });
  if (hit) return JSON.parse(hit);
  const cfg: { currentEnd: string } = await ctx.runQuery(internal.config.getInternal, {});
  const { start, end, planYear } = planWindow(today, cfg.currentEnd);
  const last = { start: yearBefore(start), end: yearBefore(end) };
  const famRows = async (from: string, to: string): Promise<FamRow[]> => (await ordersRows({ family: true, start: from, end: to, m: { n: "orders", rev: "revenue", bord: "bundle_orders", brev: "bundle_revenue" } }))
    .map(r => ({ fam: String(r["fact_order_tests_enriched[product_family]"] ?? ""), n: num(r, "n"), rev: num(r, "rev"), bord: num(r, "bord"), brev: num(r, "brev") }));
  const [days, fams, lastFams, funnel] = await Promise.all([
    ordersRows({ day: true, start, end, m: { rev: "revenue" } }),
    famRows(start, end),
    famRows(last.start, last.end),
    ctx.runQuery(internal.growthPlan.funnelRaw, {}),
  ]);
  const out = buildPlanData({
    start, end, planYear,
    days: days.map(r => ({ d: String(r["customer_rfm_segmented_orders[order_date]"] ?? "").slice(0, 10), rev: num(r, "rev") })).filter(x => x.d),
    fams,
    funnel,
    last: { ...last, fams: lastFams },
  });
  await ctx.runMutation(internal.ingest.putCache, { key, payload: JSON.stringify(out) });
  return out;
}

/** Team logins only (the page is hidden from rep logins in the rail; the guard is the same company-wide gate the Growth page uses). */
export const inputs = gatedAction({
  args: {},
  handler: async (ctx): Promise<PlanData> => planDataFor(ctx),
});

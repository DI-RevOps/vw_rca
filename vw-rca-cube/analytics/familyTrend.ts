import { v } from "convex/values";
import { internal } from "./_generated/api";
import { viewerCfgKey } from "./config";
import { eq, O, orderDays, ordersRows, rows as cubeRows } from "./cube";
import { scopedAction } from "./gated";
import { dateOf, num, splitFamilies } from "./powerbi";
import { isCompanyLead, isTeamScope, teamOf } from "./scope";

/**
 * Weekly and monthly trend of every product family, from the first day of the current year to today. It is independent of the
 * analysis window and of the baseline: it reads the orders straight from Cube, so the Overview family cards can draw a trend
 * whatever period they are showing. An order that carries several families counts once under each, its revenue split evenly
 * (the same rule as the family lists).
 */
export type TrendBucket = { k: string; start: string; end: string; partial: boolean };
export type FamilyTrend = {
  start: string;
  end: string;
  weeks: TrendBucket[];
  months: TrendBucket[];
  /** Every day from `start` to `end`, so the page can draw any selected period (week, month, quarter) from the same data. */
  days: string[];
  /** per family: orders and revenue for each week / month, in the order of `weeks` / `months`; `dOrd` = orders per day, in the order of `days` */
  series: Record<string, { wOrd: number[]; wRev: number[]; mOrd: number[]; mRev: number[]; dOrd: number[] }>;
  /**
   * per family: the two other Zoomer families most often on the same order, most orders first. `orders` = orders holding both;
   * `share` = that over the family's own orders; `wOrd` / `mOrd` = orders holding both, per week / month.
   */
  withTop: Record<string, OrderedWith[]>;
  /** every order in the scope once, whatever its families: the overall volume the families add up to (an order holding two families sits in both family series but once here) */
  total: { wOrd: number[]; wRev: number[]; mOrd: number[]; mRev: number[] };
  /** orders holding BOTH families of a pair (key "A|B", names in sorted order), per week / month: lets two families be added without counting those orders twice */
  both: Record<string, { wOrd: number[]; mOrd: number[] }>;
  /** per family: its most-used bundles this year (name, most orders first, at most 6), orders per day in the order of `days`. Absent when Cube lacks the bundle rollup. */
  bundles?: Record<string, Array<{ name: string; total: number; dOrd: number[] }>>;
};
export type OrderedWith = { family: string; orders: number; share: number; wOrd: number[]; mOrd: number[]; dOrd: number[] };

/** A Zoomer family that can be "ordered with" another: any family named Zoomer except the catch-alls. */
export const isZoomer = (f: string) => /zoomer/i.test(f) && !/^(non zoomer|unmapped)$/i.test(f);

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** The Monday of the week a day falls in. */
const monday = (d: string) => day(ms(d) - ((new Date(ms(d)).getUTCDay() + 6) % 7) * 86_400_000);
const addDays = (d: string, n: number) => day(ms(d) + n * 86_400_000);
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const monthEnd = (d: string) => day(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0));

/** Buckets covering start..end: each with its first and last day, flagged partial when it is cut by the range at either edge. */
export function buckets(start: string, end: string, grain: "week" | "month"): TrendBucket[] {
  const out: TrendBucket[] = [];
  let s = grain === "week" ? monday(start) : monthStart(start);
  while (s <= end) {
    const e = grain === "week" ? addDays(s, 6) : monthEnd(s);
    out.push({ k: s, start: s < start ? start : s, end: e > end ? end : e, partial: s < start || e > end });
    s = addDays(e, 1);
  }
  return out;
}

export function buildTrend(
  data: Array<{ d: string; family: string; ord: number; rev: number }>,
  start: string,
  end: string,
): FamilyTrend {
  const weeks = buckets(start, end, "week");
  const months = buckets(start, end, "month");
  const days: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  const dAt = new Map(days.map((d, i) => [d, i]));
  const wAt = new Map(weeks.map((b, i) => [b.k, i]));
  const mAt = new Map(months.map((b, i) => [b.k, i]));
  const series: FamilyTrend["series"] = {};
  const total: FamilyTrend["total"] = { wOrd: weeks.map(() => 0), wRev: weeks.map(() => 0), mOrd: months.map(() => 0), mRev: months.map(() => 0) };
  const both: FamilyTrend["both"] = {};
  // pairs.get(family).get(other zoomer) = orders holding both, per week and per month
  const pairs = new Map<string, Map<string, { orders: number; wOrd: number[]; mOrd: number[]; dOrd: number[] }>>();
  for (const r of data) {
    if (r.d < start || r.d > end) continue;
    const fams = splitFamilies(r.family);
    const wi = wAt.get(monday(r.d));
    const mi = mAt.get(monthStart(r.d));
    if (wi !== undefined) { total.wOrd[wi] += r.ord; total.wRev[wi] += r.rev; }
    if (mi !== undefined) { total.mOrd[mi] += r.ord; total.mRev[mi] += r.rev; }
    for (let a = 0; a < fams.length; a++) {
      for (let b = a + 1; b < fams.length; b++) {
        const k = [fams[a], fams[b]].sort().join("|");
        const t = (both[k] ??= { wOrd: weeks.map(() => 0), mOrd: months.map(() => 0) });
        if (wi !== undefined) t.wOrd[wi] += r.ord;
        if (mi !== undefined) t.mOrd[mi] += r.ord;
      }
    }
    const di = dAt.get(r.d);
    for (const f of fams) {
      for (const g of fams) {
        if (g === f || !isZoomer(g)) continue;
        const byOther = pairs.get(f) ?? pairs.set(f, new Map()).get(f)!;
        const p = byOther.get(g) ?? byOther.set(g, { orders: 0, wOrd: weeks.map(() => 0), mOrd: months.map(() => 0), dOrd: days.map(() => 0) }).get(g)!;
        p.orders += r.ord;
        if (wi !== undefined) p.wOrd[wi] += r.ord;
        if (mi !== undefined) p.mOrd[mi] += r.ord;
        if (di !== undefined) p.dOrd[di] += r.ord;
      }
      const s = (series[f] ??= {
        wOrd: weeks.map(() => 0),
        wRev: weeks.map(() => 0),
        mOrd: months.map(() => 0),
        mRev: months.map(() => 0),
        dOrd: days.map(() => 0),
      });
      if (di !== undefined) s.dOrd[di] += r.ord;
      if (wi !== undefined) {
        s.wOrd[wi] += r.ord;
        s.wRev[wi] += r.rev / fams.length;
      }
      if (mi !== undefined) {
        s.mOrd[mi] += r.ord;
        s.mRev[mi] += r.rev / fams.length;
      }
    }
  }
  const withTop: FamilyTrend["withTop"] = {};
  for (const [f, byOther] of pairs) {
    const own = series[f]?.wOrd.reduce((t, n) => t + n, 0) ?? 0;
    if (!own) continue;
    withTop[f] = [...byOther]
      .sort((a, b) => b[1].orders - a[1].orders || (a[0] < b[0] ? -1 : 1))
      .slice(0, 2)
      .map(([family, p]) => ({ family, orders: p.orders, share: p.orders / own, wOrd: p.wOrd, mOrd: p.mOrd, dOrd: p.dOrd }));
  }
  return { start, end, weeks, months, days, series, withTop, total, both };
}

/** The six most-ordered named bundles of each family, with their orders per day. "Non Bundle" and blanks are not bundles. */
export function topBundles(
  data: Array<{ d: string; family: string; bundle: string; ord: number }>,
  days: string[],
): NonNullable<FamilyTrend["bundles"]> {
  const at = new Map(days.map((d, i) => [d, i]));
  const by = new Map<string, Map<string, { total: number; dOrd: number[] }>>();
  for (const r of data) {
    const i = at.get(r.d);
    if (i === undefined || !r.family || !r.bundle || /^non bundle$/i.test(r.bundle)) continue;
    const m = by.get(r.family) ?? by.set(r.family, new Map()).get(r.family)!;
    const b = m.get(r.bundle) ?? m.set(r.bundle, { total: 0, dOrd: days.map(() => 0) }).get(r.bundle)!;
    b.total += r.ord;
    b.dOrd[i] += r.ord;
  }
  const out: NonNullable<FamilyTrend["bundles"]> = {};
  for (const [f, m] of by)
    out[f] = [...m].sort((a, b) => b[1].total - a[1].total || (a[0] < b[0] ? -1 : 1)).slice(0, 6).map(([name, b]) => ({ name, total: b.total, dOrd: b.dOrd }));
  return out;
}

/**
 * The trend for one team lead ("" = company) or, with `sales`, one rep's book (a name, or "team:<lead>" for a whole team), read
 * from the drill cache or built from Cube. Also called by the engine's pre-warm.
 */
export async function trendFor(ctx: any, teamLead?: string, sales?: string): Promise<FamilyTrend> {
    const end = day(Date.now());
    const start = `${end.slice(0, 4)}-01-01`;
    // A team scope in `sales` is the same as a team lead; a plain name is one rep's clinics.
    const scopeLead = sales && isTeamScope(sales) ? teamOf(sales) : teamLead;
    const rep = sales && !isTeamScope(sales) ? sales : "";
    const lead = scopeLead && !isCompanyLead(scopeLead) ? scopeLead : "";
    const key = (viewerCfgKey(ctx) ?? "") + `ftrend5|${end}|${lead}${rep ? `|rep:${rep}` : ""}`;
    const hit: string | null = await ctx.runQuery(internal.ingest.getCache, { key });
    if (hit) return JSON.parse(hit);
    const filters: any[] = lead ? [eq(`${O}.team_lead`, lead)] : [];
    if (rep) {
      const { clinics } = await ctx.runQuery(internal.families.context, { cfgKey: viewerCfgKey(ctx), periodId: "all" });
      const ids = (clinics as Array<{ clinic: string; sales: string }>).filter(c => c.sales === rep && /^\d+$/.test(c.clinic)).map(c => c.clinic);
      if (!ids.length) return buildTrend([], start, end);
      filters.push(eq(`${O}.clinic_id`, ...ids));
    }
    const rows = await ordersRows({
      family: true,
      day: true,
      m: { ord: "orders", rev: "revenue" },
      start,
      end,
      filters,
    });
    const data = rows.map(r => ({
      d: dateOf(r, "order_date"),
      family: String(r["fact_order_tests_enriched[product_family]"] ?? "").trim() || "Unmapped",
      ord: num(r, "ord"),
      rev: num(r, "rev"),
    }));
    const result = buildTrend(data, start, end);
    // Top bundles per family. Own query: an engine ahead of the Cube model (no bundle rollup yet) must still return the trend.
    try {
      const O2 = "order_tests";
      const brows = await cubeRows(
        {
          measures: [`${O2}.orders`],
          dimensions: [`${O2}.product_family`, `${O2}.bundle_name`],
          timeDimensions: orderDays(start, end, "day"),
          filters,
        },
        { [`${O2}.orders`]: "ord", [`${O2}.product_family`]: "family", [`${O2}.bundle_name`]: "bundle", [`${O}.order_date`]: "d" },
      );
      result.bundles = topBundles(
        brows.map(r => ({ d: String(r.d ?? ""), family: String(r.family ?? "").trim(), bundle: String(r.bundle ?? "").trim(), ord: Number(r.ord) || 0 })),
        result.days,
      );
    } catch (e) {
      console.warn("family trend: bundle names unavailable:", (e as Error).message);
    }
    await ctx.runMutation(internal.ingest.putCache, { key, payload: JSON.stringify(result) });
    return result;
}

/** Team and manager logins pass any scope; a rep login is pinned to its own name (gated.ts), so a rep only ever sees its own book. */
export const familyTrend = scopedAction({
  args: { teamLead: v.optional(v.string()), sales: v.optional(v.string()) },
  handler: async (ctx, args): Promise<FamilyTrend> => trendFor(ctx, args.teamLead, args.sales),
});

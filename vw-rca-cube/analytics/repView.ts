/**
 * Sales Rep View (Shyam, 2026-09-28) — Today / This week / Scorecard for one
 * rep's book, modelled on "Sales Rep View 1b – Thermometer rail" and the
 * "Sales perf KPIs v2" scorecard. Every number is derived from the same
 * drill() rows the main dashboard uses, so a rep's view reconciles to the
 * rep-filtered tree. KPIs that need data RCA doesn't hold (CRM pipeline,
 * quotas, per-order panel mix, discounts) are returned as `null` with a
 * reason instead of being estimated.
 */
import { isAtRiskInWindow, type WholeWindow } from "./atRisk";
import { AT_RISK_TAG, inCallFirstWindow, onCallFirstTag, topCohortAtRisk } from "./callFirst";
import { isCompanyLead, isTeamScope, teamOf } from "./scope";
import { goalRowFor, mainSettings, newGoalFor, newGoalOf, newShareOver, sliceOf, targetScale } from "./baseline";
import { v } from "convex/values";
import { drill, matchesFocus, type ClinicRow } from "./clinics";
import { loadCfg } from "./config";
import { newClinicPace } from "./newPace";
import { ACTIVE_COHORTS, calibrate } from "./lifecycle";
import { addDays, diffDays, dow, eachDay, periodDefs, weekStart } from "./dateUtils";
import { scopedQuery } from "./gated";
import { FLAG } from "./flags";

const TENURE_DATA_START = "2025-01-01";
const LOW_AOV = 400;

const sum = (rows: ClinicRow[], f: (r: ClinicRow) => number) =>
  rows.reduce((s, r) => s + f(r), 0);
/** A clinic is churned once it has gone this many days without an order (status as of the latest data, same on every tab). */
export const CHURN_DAYS = 45;
const since = (cutoff: string, d?: string) =>
  d ? Math.max(0, diffDays(d, cutoff)) : null;

/** Rep-level P75 baseline (same source as geo.scopeTotals): P75 of the rep's
 * own aggregated revenue, not a sum of per-clinic P75s (Shyam, 2026-10-12). */
export async function repBaseline(ctx: any, periodId: string, sales: string, gen: number) {
  // A team scope uses the team lead's own baseline row (the lead's rollup covers the lead and every rep under them).
  // The company is the sum of every lead's rollup (baseline is additive across leads).
  if (isTeamScope(sales) && isCompanyLead(teamOf(sales))) {
    const rows = await ctx.db
      .query("leadPeriodBaseline")
      .withIndex("by_gen_period", (q: any) => q.eq("gen", gen).eq("periodId", periodId))
      .collect();
    if (!rows.length) return null;
    const k = await targetScale(ctx, { gen }, periodId);
    return {
      rev: rows.reduce((s: number, r: any) => s + (r.expectedRevenue as number), 0) * k,
      ord: rows.reduce((s: number, r: any) => s + (r.expectedOrders as number), 0) * k,
    };
  }
  const row = isTeamScope(sales)
    ? await ctx.db
        .query("leadPeriodBaseline")
        .withIndex("by_gen_period", (q: any) => q.eq("gen", gen).eq("periodId", periodId))
        .filter((q: any) => q.eq(q.field("lead"), teamOf(sales)))
        .unique()
    : await ctx.db
        .query("salesPeriodBaseline")
        .withIndex("by_gen_period", (q: any) => q.eq("gen", gen).eq("periodId", periodId))
        .filter((q: any) => q.eq(q.field("sales"), sales))
        .unique();
  if (!row) return null;
  const k = await targetScale(ctx, { gen }, periodId);
  return { rev: (row.expectedRevenue as number) * k, ord: (row.expectedOrders as number) * k };
}

/** Volume effect of a set of clinic rows as the sum over their reps, each rep's order gap priced at that rep's own baseline
 * order value. Additive across reps (team = sum of reps); a rep with no baseline row uses their clinics' own goals. */
export async function repsVolume(ctx: any, gen: number, periodId: string, rows: ClinicRow[]): Promise<number> {
  const reps = [...new Set(rows.map(r => r.sales))];
  let v = 0;
  for (const rep of reps) {
    const mine = rows.filter(r => r.sales === rep);
    // A rep with no baseline row falls back to their own clinics' goals, so one missing row does not change how the rest are priced.
    const b = (await repBaseline(ctx, periodId, rep, gen)) ?? { rev: sum(mine, r => r.expected), ord: sum(mine, r => r.expectedOrders) };
    v += (sum(mine, r => r.orders) - b.ord) * (b.ord ? b.rev / b.ord : 0);
  }
  return v;
}

export const book = scopedQuery({
  args: {
    periodId: v.string(),
    sales: v.optional(v.string()),
    /** Call-first health-note filter (2026-09-28 update): narrows the
     * overdue-call list to one health tag; "" / undefined = all tags. */
    health: v.optional(v.string()),
    /** Call-first Portfolio-status filter (2026-09-28 round 3): same idea
     * as `health`, but against ClinicRow.pstatus. "" / undefined = all. */
    pstatus: v.optional(v.string()),
    /** New-clinic "about to fall off" window in days-since-last-order
     * (2026-09-28 round 3): default widened from 10–14 to 14–21, and now
     * rep-adjustable via chips on the page. */
    stuckMin: v.optional(v.number()),
    stuckMax: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (!args.sales) return { ready: false as const, reason: "pick-rep" };
    const cfg = await loadCfg(ctx);
    const res = await drill(ctx, {
      periodId: args.periodId,
      lens: "total",
      unlimited: true,
      sales: args.sales,
      keepBaselined: true,
      // Bug fix (Shyam, 2026-09-28): without this, windowOrders defaulted to
      // this-period's order count instead of the clinic's lifetime order
      // count, so the f1..f4 new-clinic funnel (and "stuck" drop-off list)
      // undercounted badly outside the rare period containing every one of
      // a new clinic's orders.
      wantWindowOrders: true,
    });
    if (!cfg || !res.ready) return { ready: false as const, reason: "loading" };
    const cutoff = cfg.currentEnd;
    const rows = res.rows;
    const days = res.days;

    // Fraction of a normal week this window covers, by the book's own weekday shape (a Monday-Friday stretch is about
    // 0.9 of a week, not 5/7), so a weekly run-rate does not assume weekends sell like weekdays (2026-10-18).
    const shape = [0, 0, 0, 0, 0, 0, 0];
    for (const r of rows) (r.rateDow ?? []).forEach((x, w) => (shape[w] += x));
    const shapeWeek = shape.reduce((t, x) => t + x, 0);
    const winDays = periodDefs(cfg.currentStart, cfg.currentEnd).find(d => d.id === args.periodId)?.days ?? [];
    const weekFraction = shapeWeek > 0 && winDays.length ? winDays.reduce((t, d) => t + shape[dow(d)], 0) / shapeWeek : days ? days / 7 : 0;

    const actual = sum(rows, r => r.actual);
    const rb = await repBaseline(ctx, args.periodId, args.sales, cfg.gen ?? 0);
    // Existing-business goal (the rep's slice) plus the rep's share of the new-business goal (a slice of the target, split
    // by baseline share); the headline goal is both, the lenses below split the existing part.
    const exGoal = rb ? rb.rev : sum(rows, r => r.expected);
    const newGoal = await newGoalFor(ctx, cfg, args.periodId, sum(rows, r => r.baseline));
    const expected = exGoal + newGoal;
    const orders = sum(rows, r => r.orders);
    const expOrders = rb ? rb.ord : sum(rows, r => r.expectedOrders);
    const active = rows.filter(r => r.orders > 0);

    // Cohorts
    // New = a first-ever order this calendar year (analytics/lifecycleRules.ts), counted in a tab only once its first order
    // is on or before the tab's last day (2026-10-18). The new-clinic funnel below keeps its own membership (newGroups).
    const tabEnd = winDays.length ? winDays[winDays.length - 1] : cutoff;
    const isNew = (r: ClinicRow) => !!r.isNew && (r.firstOrder ?? "") <= tabEnd;
    const newRows = rows.filter(isNew);
    // Retention, NRR, expansion and churn compare with what these clinics actually did before (the BASELINE, a mean
    // run rate), not with the goal (baseline plus the P75 stretch): retention is "did they keep what they had".
    // Goal-based shortfall stays on the tree; real change vs ambition is explicit there (2026-10-16).
    // Existing = not new and has a baseline (baseline-period revenue, or its own 12-month history for a slow buyer).
    // New clinics carry no baseline at all (2026-10-18).
    const existing = rows.filter(r => !r.isNew && (r.baselineWeekly ?? r.baseline) > 0);
    const exAct = sum(existing, r => r.actual);
    const exExp = sum(existing, r => r.baseline);
    const exOrd = sum(existing, r => r.orders);
    const exExpOrd = sum(existing, r => r.expectedOrders);
    const newRev = sum(newRows, r => r.actual);
    const newOrd = sum(newRows, r => r.orders);

    // Retention
    // Returning clinics: not new, no baseline (silent through the baseline period with an unusual gap, or no history to
    // build a baseline from). They are reactivated while ordering and churned once silent past their threshold.
    const reactivated = rows.filter(
      r => !r.isNew && (r.baselineWeekly ?? r.baseline) <= 0 && (r.cohort === "reactivated" || r.cohort === "churned"),
    );
    // Churn is by last order date and the clinic's own gap threshold (analytics/lifecycleRules.ts): 45 days for new
    // clinics, max(45, 3 x its typical gap) for established ones. On the current tabs it is the latest status; on a past
    // tab (an earlier month or quarter) it is the clinic's label then, the same as its Cohort column and Churned badge
    // (2026-11-20). At-risk and the Call-first list stay on today's status: they are calls to make now.
    const lifeOf = (r: ClinicRow) => r.lifeAt ?? r.life;
    const isChurned = (r: ClinicRow) => {
      if (lifeOf(r)) return lifeOf(r) === "churned";
      const s = since(cutoff, r.lastOrderAllTime);
      return s === null || s >= CHURN_DAYS;
    };
    // Everyone who brought revenue is in the churn base: existing clinics, new clinics and reactivated ones. A new or
    // reactivated clinic silent 45+ days counts as churned too; its revenue stays in the New Revenue dial.
    const reactivatedSet = new Set(reactivated.map(r => r.clinic));
    const existingSet = new Set(existing.map(r => r.clinic));
    const churnBase = rows.filter(r => existingSet.has(r.clinic) || isNew(r) || reactivatedSet.has(r.clinic));
    const churned = churnBase.filter(isChurned);
    const churnBaseSet = new Set(churnBase.map(r => r.clinic));
    const retainedCap = sum(existing, r => Math.min(r.actual, r.baseline));
    const contraction = sum(
      existing.filter(r => r.orders > 0 && r.realChange < 0),
      r => -r.realChange,
    );
    // Revenue gone: what these clinics used to bring (baseline) minus what they still brought in this window.
    const revenueChurn = sum(churned, r => Math.max(0, r.baseline - r.actual));
    const repeat = active.filter(r => r.orders >= 2);
    const gapDays = repeat.length
      ? repeat.reduce((s, r) => s + days / r.orders, 0) / repeat.length
      : null;
    // Health flags are judged against the tab's own actual vs goal, so they swing with the tab length; at-risk uses the
    // flags from the whole analysis window instead, so the same clinics are at risk on every tab (2026-10-18).
    // Flags, baseline and shortfall over the whole window, the same on every tab.
    const healthAll = new Map<string, string[]>();
    const wholeOf = new Map<string, WholeWindow>();
    const keepWhole = (r: { clinic: string; health: string[]; baseline: number; realChange: number }) => {
      healthAll.set(r.clinic, r.health);
      wholeOf.set(r.clinic, { health: r.health, baseline: r.baseline, realChange: r.realChange });
    };
    if (args.periodId === "all") for (const r of rows) keepWhole(r);
    else {
      const wholeWin = await drill(ctx, { periodId: "all", lens: "total", unlimited: true, sales: args.sales });
      if (wholeWin.ready) for (const r of wholeWin.rows) keepWhole(r);
    }
    // At risk (cadence-aware, 2026-11-17; analytics/atRisk.ts): late against the clinic's own order rhythm, at least 10% below baseline
    // over the whole analysis window (so the same clinics are at risk on every tab), and flagged slipping / overdue / bleeding (Ghosted VIP no longer counts). Before 2026-11-17 this was "last order
    // 5-44 days ago plus any of those flags or Ghosted VIP", which counted healthy clinics on a long cadence or with no recent call.
    const atRiskRows = existing.filter(r =>
      isAtRiskInWindow(
        {
          life: r.life,
          daysSinceLast: since(cutoff, r.lastOrderAllTime),
          medianGapBd: r.medianGapBd,
          p90GapBd: r.p90GapBd,
          bdSinceLastOrder: r.bdSinceLastOrder,
          baseline: r.baseline,
          realChange: r.realChange,
          health: r.health,
        },
        wholeOf.get(r.clinic),
      ),
    );
    const dormant = rows.filter(r => {
      const s = since(cutoff, r.lastOrderAllTime);
      return s !== null && s >= 270;
    });

    // Expansion
    const growing = existing.filter(r => r.realChange > 0);
    const expansionRev = sum(growing, r => r.realChange);
    const bundleUp = existing.filter(
      r => r.orders > 0 && r.bundleShare > r.baseBundleShare + 0.001,
    );

    // AOV
    const bundleOrders = sum(rows, r => r.bundleOrders);
    const lowAov = active.filter(r => r.aov < LOW_AOV);
    const aovGap = active.filter(r => r.baseAov > 0 && r.aov < r.baseAov);
    const aovOpp = sum(aovGap, r => (r.baseAov - r.aov) * r.orders);
    const baseAov = expOrders ? exGoal / expOrders : 0;
    // AOV reads against bundle penetration (Shyam, 2026-11-02). Baseline: the book's baseline revenue over baseline orders, which is
    // the baseline bundle share times the baseline bundle order value plus the rest at the baseline non-bundle order value.
    // Goal: the same two order values with the bundle share raised by the Settings points. `baseAov` above is goal revenue over goal
    // orders and stays for the volume / price split.
    const baseOrdTot = sum(rows, r => r.baselineOrders);
    const baseRevTot = sum(rows, r => r.baseline);
    const baseBO = sum(rows, r => r.baseBundleOrders);
    const baseBR = sum(rows, r => r.baseBundleRevenue);
    const baselineAov = baseOrdTot ? baseRevTot / baseOrdTot : null;
    const baseBundlePen = baseOrdTot ? baseBO / baseOrdTot : null;
    const bundleAovBase = baseBO ? baseBR / baseBO : null;
    const nonBundleAovBase = baseOrdTot - baseBO > 0 ? (baseRevTot - baseBR) / (baseOrdTot - baseBO) : null;
    const bundlePenPoints = (await mainSettings(ctx)).bundlePenPoints ?? null;
    const goalBundlePen = baseBundlePen !== null && bundlePenPoints !== null ? Math.min(1, Math.max(0, baseBundlePen + bundlePenPoints / 100)) : null;
    const goalAov = goalBundlePen !== null && bundleAovBase !== null && nonBundleAovBase !== null ? goalBundlePen * bundleAovBase + (1 - goalBundlePen) * nonBundleAovBase : null;

    // Combined
    // Rep-level bridge recomputed from the rep's own baseline (mirrors geo.scopeTotals).
    // A team's volume is the sum of its reps' volumes (see repsVolume): pricing the team's order gap at the blended team
    // AOV would shift dollars between volume and AOV effect and the team card would not tie to its reps.
    let volume = (orders - expOrders) * baseAov;
    if (isTeamScope(args.sales)) volume = await repsVolume(ctx, cfg.gen ?? 0, args.periodId, rows);
    const aovEffect = actual - exGoal - volume;
    const atRiskRev = sum(atRiskRows, r => Math.max(0, -r.realChange));

    // Reactivated (lifecycle, 2026-10-16): first order before the window, nothing in the baseline, ordering again now.
    // No baseline, so their revenue counts as gain, like new business; the scorecard's New Revenue combines the two.
    // Membership is the cohort (ordered in the analysis window after a quiet baseline), the same on every tab; the count
    // that ordered in this tab is reported separately, like the new clinics.
    const reactivatedRev = sum(reactivated, r => r.actual);
    // New clinics by status (decided 2026-10-18): the New Revenue cell's headline is all new revenue in the tab, shown
    // as active + reactivated + churned; churned new clinics are also counted in the Churned cell. "returning" is the older
    // no-baseline clinics, so New + Existing still adds up to Combined.
    const splitOf = (rs: ClinicRow[]) => ({ n: rs.length, ordering: rs.filter(r => r.orders > 0).length, rev: sum(rs, r => r.actual) });
    const newSplit = {
      active: splitOf(newRows.filter(r => !isChurned(r) && lifeOf(r) !== "reactivated")),
      reactivated: splitOf(newRows.filter(r => !isChurned(r) && lifeOf(r) === "reactivated")),
      churned: splitOf(newRows.filter(isChurned)),
      returning: splitOf(reactivated),
    };
    const roll90 = newRows.filter(r => (r.firstOrder ?? "") >= addDays(cutoff, -89));

    // Tenure cut (by first-order year) of the retention / expansion numbers: all, before the data starts
    // (2025), the years in between, and this year's signups. Same formulas as the whole-book KPIs, on a subset.
    const curYear = cutoff.slice(0, 4);
    const tenureOf = (r: ClinicRow): "pre" | "mid" | "cur" => {
      const fo = r.firstOrder ?? "";
      if (!fo || fo < TENURE_DATA_START) return "pre";
      return fo.slice(0, 4) === curYear ? "cur" : "mid";
    };
    const ids = (rs: ClinicRow[]) => rs.map(r => r.clinic);
    const tenureKpis = (pick: (r: ClinicRow) => boolean) => {
      const ex = existing.filter(pick);
      const act = active.filter(pick);
      const exA = sum(ex, r => r.actual);
      const exE = sum(ex, r => r.baseline);
      const cb = churnBase.filter(pick);
      const ch = cb.filter(isChurned);
      const gr = ex.filter(r => r.realChange > 0);
      const rp = act.filter(r => r.orders >= 2);
      const risk = atRiskRows.filter(pick);
      return {
        existingCount: ex.length, existingIds: ids(ex), existingRevenue: exA, existingBaseline: exE, existingGoal: sum(ex, r => r.expected),
        revenueRetention: exE ? sum(ex, r => Math.min(r.actual, r.baseline)) / exE : null,
        nrr: exE ? exA / exE : null,
        expansionRev: sum(gr, r => r.realChange), growing: gr.length, growingIds: ids(gr),
        churned: ch.length, churnedIds: ids(ch), churnBase: cb.length, churnBaseIds: ids(cb), churnRate: cb.length ? ch.length / cb.length : null,
        repeatRate: act.length ? rp.length / act.length : null, repeatCount: rp.length, activeCount: act.length, repeatIds: ids(rp), activeIds: ids(act),
        atRisk: risk.length, atRiskRev: sum(risk, r => Math.max(0, -r.realChange)), atRiskIds: ids(risk),
      };
    };
    const tenure = {
      all: tenureKpis(() => true),
      pre: tenureKpis(r => tenureOf(r) === "pre"),
      mid: tenureKpis(r => tenureOf(r) === "mid"),
      cur: tenureKpis(r => tenureOf(r) === "cur"),
      year: curYear,
    };

    // Early-life retention: of this year's signups that already had their first order before this window started,
    // how many ordered in it. Counted from clinicMeta (rows drop clinics with no orders and no baseline, which are
    // exactly the ones that were lost).
    const defsForWindow = cfg ? periodDefs(cfg.currentStart, cfg.currentEnd) : [];
    const windowStart = defsForWindow.find(d => d.id === args.periodId)?.days[0] ?? cfg?.currentStart ?? "";
    const metaForRep = cfg
      ? isTeamScope(args.sales) && isCompanyLead(teamOf(args.sales))
        ? await ctx.db.query("clinicMeta").withIndex("by_gen", q => q.eq("gen", cfg.gen ?? 0)).collect()
        : isTeamScope(args.sales)
        ? await ctx.db.query("clinicMeta").withIndex("by_gen_lead", q => q.eq("gen", cfg.gen ?? 0).eq("teamLead", teamOf(args.sales!))).collect()
        : await ctx.db.query("clinicMeta").withIndex("by_gen_sales", q => q.eq("gen", cfg.gen ?? 0).eq("sales", args.sales!)).collect()
      : [];
    const earlyBase = metaForRep.filter(m => m.firstOrder && m.firstOrder >= `${curYear}-01-01` && m.firstOrder < windowStart);
    const orderedNow = new Set(rows.filter(r => r.orders > 0).map(r => r.clinic));
    const earlyKept = earlyBase.filter(m => orderedNow.has(m.clinic));
    const earlyLife = {
      year: curYear,
      base: earlyBase.length,
      kept: earlyKept.length,
      rate: earlyBase.length ? earlyKept.length / earlyBase.length : null,
      baseIds: earlyBase.map(m => m.clinic),
      keptIds: earlyKept.map(m => m.clinic),
      // The ones that stopped, with the little we hold about them (they are not in the clinic table).
      lost: earlyBase
        .filter(m => !orderedNow.has(m.clinic))
        .sort((a, b) => (b.lastOrderAllTime ?? "").localeCompare(a.lastOrderAllTime ?? ""))
        .slice(0, 200)
        .map(m => ({ clinic: m.clinic, name: m.name, state: m.state, firstOrder: m.firstOrder ?? null, lastOrder: m.lastOrderAllTime ?? null })),
    };

    // New clinic funnel (same membership rules as the dashboard's New Clinics card)
    const stage = (k: string) => rows.filter(r => matchesFocus(r, `newgrp:${k}`));
    const f = { f1: stage("f1"), f2: stage("f2"), f3: stage("f3"), f4: stage("f4") };
    // Getting-to-order-4 progression window (Shyam, 2026-09-28): ideal pace
    // between orders is 10–14 days, so the "about to fall off" list is
    // clinics whose gap since their last order sits in that window — not
    // clinics already long overdue (those surface in Call first instead).
    // Precedence order 4 → order 1: a clinic one order away from order 4
    // outranks one only just past order 1, regardless of $.
    const dropStage = (k: string, reached: number) =>
      stage(k).map(r => ({ r, reached }));
    const stuckMin = args.stuckMin ?? 14;
    const stuckMax = args.stuckMax ?? 21;
    const stuckAll = [
      ...dropStage("f4drop", 3),
      ...dropStage("f3drop", 2),
      ...dropStage("f2drop", 1),
    ]
      .map(({ r, reached }) => ({
        clinic: r.clinic,
        name: r.name,
        state: r.state,
        orders: r.windowOrders,
        reached,
        daysSinceFirst: since(cutoff, r.firstOrder),
        daysSinceLast: since(cutoff, r.lastOrderAllTime),
        daysSinceTouch: since(cutoff, r.lastTouchDate),
      }))
      .filter(s => s.daysSinceLast !== null && s.daysSinceLast >= stuckMin && s.daysSinceLast <= stuckMax);
    const stuck = stuckAll
      .sort((a, b) => b.reached - a.reached || (b.daysSinceLast ?? 0) - (a.daysSinceLast ?? 0))
      .slice(0, 12);

    // Call-first: clinics whose gap since their last order sits between 5
    // and 45 days (2026-09-28: fixed window, not a cadence multiple — beyond
    // 45 days a clinic is treated as lost and drops off this list). Ranked
    // by dollars at stake first, days overdue second. Optional health-note
    // filter narrows to one tag for a targeted call list.
    // The At risk chip comes first: the clinics on the At-risk card that are in the scorecard's Active top 20% group (company-wide, the tag
    // shown on each clinic). Slow, small buyers stay on the card but not on this call list.
    const atRiskSet = topCohortAtRisk(existing.map(r => ({ clinic: r.clinic, cohort: r.cohortNow ?? r.cohort, onList: r.onListNow })), new Set(atRiskRows.map(r => r.clinic)));
    const healthTags = [AT_RISK_TAG, ...new Set(existing.flatMap(r => r.health))].sort((a, b) => (a === AT_RISK_TAG ? -1 : b === AT_RISK_TAG ? 1 : a.localeCompare(b)));
    const pstatusTags = [...new Set(existing.flatMap(r => r.pstatus))].sort();
    const callFirstPool = existing
      .map(r => {
        const every = r.baseOrdersPerDay ? Math.max(1, 1 / r.baseOrdersPerDay) : null;
        const last = since(cutoff, r.lastOrderAllTime);
        return { r, every, last };
      })
      // Overdue = at least 5 days since the last order and not yet churned by the clinic's OWN threshold (45 days, or 3 x its
      // usual gap for a slow buyer), so a slow-rhythm clinic stays on the list past day 45 (2026-10-19).
      .filter(x => inCallFirstWindow(x.last, isChurned(x.r)))
      .filter(x => !args.health || onCallFirstTag(args.health, x.r.clinic, x.r.health, atRiskSet))
      .filter(x => !args.pstatus || x.r.pstatus.includes(args.pstatus));
    // Chip counts (Shyam 2026-09-30): clinics on the Call-first list per tag, cross-filtered by the other active chip row. They use the
    // same window as the list (the 5-44 day window here was left behind by the 2026-10-19 change, so a chip could say 12 and open 15).
    const inWin = existing.filter(r => inCallFirstWindow(since(cutoff, r.lastOrderAllTime), isChurned(r)));
    const healthCounts: Record<string, number> = {};
    for (const r of inWin)
      if (!args.pstatus || r.pstatus.includes(args.pstatus)) {
        for (const h of new Set(r.health)) healthCounts[h] = (healthCounts[h] ?? 0) + 1;
        if (atRiskSet.has(r.clinic)) healthCounts[AT_RISK_TAG] = (healthCounts[AT_RISK_TAG] ?? 0) + 1;
      }
    const pstatusCounts: Record<string, number> = {};
    for (const r of inWin)
      if (!args.health || onCallFirstTag(args.health, r.clinic, r.health, atRiskSet))
        for (const p of new Set(r.pstatus)) pstatusCounts[p] = (pstatusCounts[p] ?? 0) + 1;
    const callFirst = callFirstPool
      .sort((a, b) => b.r.expected - a.r.expected || (b.last ?? 0) - (a.last ?? 0))
      .slice(0, 12)
      .map(x => ({
        clinic: x.r.clinic,
        name: x.r.name,
        state: x.r.state,
        every: x.every ? Math.round(x.every) : null,
        daysSinceLast: x.last,
        daysSinceTouch: since(cutoff, x.r.lastTouchDate),
        delta: x.r.delta,
        expected: x.r.expected,
        tag:
          x.r.health.find(h => !/high ticket/i.test(h)) ??
          ((x.last ?? 0) >= 21 ? "Gone quiet" : "Buying overdue"),
      }));
    // "Buying clinics overdue" is the Buying Overdue flag (analytics/flags.ts isBuyingOverdue: business days since the last order is at least 3x
    // the clinic's usual gap), on existing clinics that have not churned, so the Overview tile, the rep view's headline and the flag on the
    // clinic list all count the same clinics. The Call-first list is a wider pool (5+ days since the last order) and keeps its own count.
    const overdueRows = existing
      .filter(r => !isChurned(r) && r.health.includes(FLAG.BUYING_OVERDUE))
      .sort((a, b) => b.expected - a.expected || (since(cutoff, b.lastOrderAllTime) ?? 0) - (since(cutoff, a.lastOrderAllTime) ?? 0));
    const overdueCount = overdueRows.length;
    const overdueFirst = overdueRows[0] ? { clinic: overdueRows[0].clinic, name: overdueRows[0].name } : null;

    // Effort: touched in the last 14 days vs reordered after that touch.
    const t14 = addDays(cutoff, -13);
    // Same pool as the churn base: existing, new and returning clinics (2026-10-19).
    const withOrders = existing.concat(newRows, reactivated);
    const touched = withOrders.filter(r => r.lastTouchDate && r.lastTouchDate >= t14);
    const touchedRe = touched.filter(
      r => r.lastOrderAllTime && r.lastOrderAllTime >= (r.lastTouchDate as string),
    );
    const untouched = withOrders.filter(r => !r.lastTouchDate || r.lastTouchDate < t14);
    const untouchedRe = untouched.filter(r => r.lastOrderAllTime && r.lastOrderAllTime >= t14);

    // Touch-effort KPIs per calendar window (Shyam, 2026-09-30, Today KPI
    // strip): touched = last call/meeting on/after window start; touched
    // reorder = ordered on/after that touch; untouched = no call/meeting in
    // window; untouched reorder = ordered in window anyway; idle = untouched
    // and no order in window; lift = touched rate − untouched rate.
    const effortOf = (pool: ClinicRow[], start: string) => {
      const t = pool.filter(r => r.lastTouchDate && r.lastTouchDate >= start);
      const tRe = t.filter(r => r.lastOrderAllTime && r.lastOrderAllTime >= (r.lastTouchDate as string));
      const u = pool.filter(r => !r.lastTouchDate || r.lastTouchDate < start);
      const uRe = u.filter(r => r.lastOrderAllTime && r.lastOrderAllTime >= start);
      const idle = u.filter(r => !r.lastOrderAllTime || r.lastOrderAllTime < start);
      return {
        start, touched: t.length, touchedRe: tRe.length, untouched: u.length, untouchedRe: uRe.length,
        idle: idle.length,
        touchedIds: t.map(r => r.clinic), touchedReIds: tRe.map(r => r.clinic),
        untouchedIds: u.map(r => r.clinic), idleIds: idle.map(r => r.clinic),
        // days from last touch to the order after it (null = no order since touch)
        touchGaps: t.map(r => (r.lastOrderAllTime && r.lastOrderAllTime >= (r.lastTouchDate as string))
          ? Math.round((Date.parse(r.lastOrderAllTime) - Date.parse(r.lastTouchDate as string)) / 864e5) : null),
      };
    };
    // The same figures for existing clinics and for new business (this year's new clinics plus returning ones), 2026-10-20.
    const newPool = newRows.concat(reactivated);
    const effortFor = (start: string) => ({ ...effortOf(withOrders, start), ex: effortOf(existing, start), nw: effortOf(newPool, start) });
    const mStart = `${cutoff.slice(0, 8)}01`;
    const qm = Math.floor((Number(cutoff.slice(5, 7)) - 1) / 3) * 3 + 1;
    const effortWin = {
      week: effortFor(weekStart(cutoff)),
      month: effortFor(mStart),
      quarter: effortFor(`${cutoff.slice(0, 4)}-${String(qm).padStart(2, "0")}-01`),
    };

    // Lens cuts for "This week"
    const byCohort = new Map<
      string,
      { n: number; d: number; a: number; e: number; b: number; posSum: number; posCount: number; posIds: string[]; negSum: number; negCount: number; negIds: string[] }
    >();
    const byState = new Map<string, number>();
    for (const r of rows) {
      const c = byCohort.get(r.cohort) ?? {
        n: 0,
        d: 0,
        a: 0,
        e: 0,
        b: 0,
        posSum: 0,
        posCount: 0,
        posIds: [] as string[],
        negSum: 0,
        negCount: 0,
        negIds: [] as string[],
      };
      c.n++;
      c.d += r.delta;
      c.a += r.actual;
      c.e += r.expected;
      c.b += r.baseline;
      if (r.delta >= 0) {
        c.posSum += r.delta;
        c.posCount++;
        c.posIds.push(r.clinic);
      } else {
        c.negSum += -r.delta;
        c.negCount++;
        c.negIds.push(r.clinic);
      }
      byCohort.set(r.cohort, c);
      byState.set(r.state || "—", (byState.get(r.state || "—") ?? 0) + r.delta);
    }
    // "New" cohort re-split (Shyam, 2026-09-29): a brand-new clinic has no
    // order history to compute a baseline from, so the generic beating/
    // missing-baseline delta split above is meaningless for it (expected is
    // ~0, so it always reads as "beating"). Re-split "new" using the
    // cohort's own order cadence instead: median days between a new
    // clinic's own orders this window is the pace threshold; a clinic whose
    // days-since-its-last-order is within that pace is contributing
    // positively (on pace), one that has drifted past it is missing its
    // order window (negatively). $ shown is actual revenue delivered, not
    // a delta against a baseline that doesn't exist yet.
    const newCohort = byCohort.get("new");
    if (newCohort) {
      // Only the new clinics still in the New cohort (the silent ones moved to Churned), so the split adds up to the row.
      const newInCohort = newRows.filter(r => r.cohort === "new");
      const { onPace } = newClinicPace(newInCohort, cutoff);
      const reset = {
        n: newCohort.n,
        d: newCohort.d,
        a: newCohort.a,
        e: newCohort.e,
        b: newCohort.b,
        posSum: 0,
        posCount: 0,
        posIds: [] as string[],
        negSum: 0,
        negCount: 0,
        negIds: [] as string[],
      };
      for (const r of newInCohort) {
        if (onPace.has(r.clinic)) {
          reset.posSum += r.actual;
          reset.posCount++;
          reset.posIds.push(r.clinic);
        } else {
          reset.negSum += r.actual;
          reset.negCount++;
          reset.negIds.push(r.clinic);
        }
      }
      byCohort.set("new", reset);
    }
    const cohortRows = [...byCohort];
    const cohortCal = calibrate(cohortRows.map(([k, c]) => ({ cohort: k, actual: c.a, expected: c.e, clinics: c.n })), exGoal);
    const states = [...byState].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));

    // Top clinics by baseline for the weekly-target editor
    const targetClinics = [...rows]
      .sort((a, b) => b.expected - a.expected)
      .slice(0, 10)
      .map(r => ({
        clinic: r.clinic,
        name: r.name,
        baseWeek: sum([r], x => (x.rateDow ?? []).reduce((a, b) => a + b, 0)),
        baseOrdWeek: (r.baseOrdersPerDay ?? 0) * 7,
      }));

    // Opportunity agenda (Shyam, 2026-10-05): the scorecard's Opportunity
    // column turned into today's work — count, $ upside and a few names.
    const top = (rs: ClinicRow[], f: (r: ClinicRow) => number) =>
      [...rs].sort((a, b) => f(b) - f(a)).slice(0, 4).map(r => ({ clinic: r.clinic, name: r.name, v: f(r) }));
    const lowUp = (r: ClinicRow) => Math.max(0, LOW_AOV - r.aov) * r.orders;
    const cfUp = (r: ClinicRow) => Math.max(0, r.expected - r.actual);
    const newAovV = newOrd ? newRev / newOrd : actual && orders ? actual / orders : 0;
    // Action pools for My week plan (2026-10-19), all on the lifecycle rules: existing = not new with a baseline, new = first
    // order this calendar year, churn by each clinic's own threshold. `up` is weekly dollars at stake; win-backs count half.
    const wkBase = (r: ClinicRow) => r.baselineWeekly ?? 0;
    const pool = (rs: ClinicRow[], up: number) => ({ n: rs.length, up, ids: rs.map(r => r.clinic) });
    const churnedWin = existing
      .filter(r => isChurned(r) && (since(cutoff, r.lastOrderAllTime) ?? 9999) <= 180)
      .sort((a, b) => wkBase(b) - wkBase(a))
      .slice(0, 25);
    const newLive = newRows.filter(r => !isChurned(r));
    const sinceLast = (r: ClinicRow) => since(cutoff, r.lastOrderAllTime) ?? 0;
    const nearChurn = newLive.filter(r => sinceLast(r) >= 30);
    const nearSet = new Set(nearChurn.map(r => r.clinic));
    const secondOrder = newLive.filter(r => (r.ytdOrders ?? 0) === 1 && !nearSet.has(r.clinic) && sinceLast(r) >= 7);
    const secondSet = new Set(secondOrder.map(r => r.clinic));
    const nurtureNew = newLive.filter(r => (r.ytdOrders ?? 0) >= 2 && (r.ytdOrders ?? 0) < 4 && !nearSet.has(r.clinic) && !secondSet.has(r.clinic) && sinceLast(r) >= 14);
    const returningNow = reactivated.filter(r => r.life === "reactivated").sort((a, b) => b.actual - a.actual).slice(0, 15);
    const wkE = effortWin.week;
    const rowOf = new Map(rows.map(r => [r.clinic, r]));
    const followUpRows = wkE.touchedIds.filter((id: string) => !wkE.touchedReIds.includes(id)).map((id: string) => rowOf.get(id)).filter(Boolean) as ClinicRow[];
    const idleRows = (wkE.idleIds as string[]).map(id => rowOf.get(id)).filter((r): r is ClinicRow => !!r && !isChurned(r)).sort((a, b) => wkBase(b) - wkBase(a)).slice(0, 15);
    const behindRows = existing.filter(r => r.delta < 0).sort((a, b) => a.delta - b.delta);
    const behindTotal = sum(behindRows, r => -r.delta);
    const gapRows: ClinicRow[] = [];
    for (const r of behindRows) { if (gapRows.length >= 12 || sum(gapRows, x => -x.delta) >= 0.6 * behindTotal) break; gapRows.push(r); }
    const opp = {
      churned: pool(churnedWin, 0.5 * sum(churnedWin, wkBase)),
      nearChurn: pool(nearChurn, nearChurn.length * newAovV),
      secondOrder: pool(secondOrder, secondOrder.length * newAovV),
      nurtureNew: pool(nurtureNew, nurtureNew.length * newAovV),
      // Already ordering again: what is at stake is keeping that revenue, so a quarter of what they brought this tab.
      returning: pool(returningNow, 0.25 * sum(returningNow, r => r.actual)),
      // The plan works the biggest few of each long pool (a rep cannot call 285 clinics in a week): capped at 25 by dollars.
      callFirstPlan: (() => { const t = [...callFirstPool].sort((a, b) => cfUp(b.r) - cfUp(a.r)).slice(0, 25); return pool(t.map(x => x.r), sum(t.map(x => x.r), cfUp)); })(),
      atRiskPlan: (() => { const t = [...atRiskRows].sort((a, b) => -a.realChange - -b.realChange).sort((a, b) => a.realChange - b.realChange).slice(0, 25); return pool(t, sum(t, r => Math.max(0, -r.realChange))); })(),
      lowAovPlan: (() => { const t = [...lowAov].sort((a, b) => lowUp(b) - lowUp(a)).slice(0, 25); return pool(t, sum(t, lowUp)); })(),
      followUp: pool(followUpRows, sum(followUpRows, wkBase)),
      idle: pool(idleRows, sum(idleRows, wkBase)),
      gap: pool(gapRows, sum(gapRows, r => -r.delta)),
      atRisk: { n: atRiskRows.length, up: atRiskRev, names: top(atRiskRows, r => Math.max(0, -r.realChange)), ids: atRiskRows.map(r => r.clinic) },
      lowAov: { n: lowAov.length, up: sum(lowAov, lowUp), names: top(lowAov, lowUp), ids: lowAov.map(r => r.clinic) },
      callFirst: { n: callFirstPool.length, up: callFirstPool.reduce((s, x) => s + cfUp(x.r), 0), ids: callFirstPool.map(x => x.r.clinic) },
      nurture: { n: stuckAll.length, up: stuckAll.length * newAovV, ids: stuckAll.map(x => x.clinic) },
      growing: { n: growing.length, up: expansionRev, ids: growing.map(r => r.clinic) },
    };

    return {
      ready: true as const,
      cutoff,
      opp,
      newIds: newRows.map(r => r.clinic),
      days,
      clinics: rows.length,
      totals: {
        actual,
        expected,
        newGoal,
        delta: actual - expected,
        // Baseline = the book's mean run rate; real change = actual - baseline; ambition = goal (expected) - baseline.
        baseline: sum(rows, r => r.baseline),
        realChange: actual - sum(rows, r => r.baseline),
        ambition: expected - sum(rows, r => r.baseline),
        orders,
        expOrders,
      },
      funnel: {
        o1: f.f1.length,
        o2: f.f2.length,
        o3: f.f3.length,
        o4: f.f4.length,
        ids: [f.f1, f.f2, f.f3, f.f4].map(x => x.map(r => r.clinic)),
      },
      activeIds: active.map(r => r.clinic),
      reactivatedIds: reactivated.map(r => r.clinic),
      tenure,
      earlyLife,
      existingIds: existing.map(r => r.clinic),
      // Lapsing clinics in this tab (analytics/clinicLabels.ts): the week plan's "Lapsing clinics" outcome row (2026-11-20).
      lapsingIds: existing.filter(r => r.cohort === "lapsing").map(r => r.clinic),
      // Everyone in the book: clinics ordering or holding a goal in this tab, plus every new / reactivated / returning clinic,
      // so the New and Existing dials' clinic counts add up to this one (2026-10-18).
      allIds: rows.filter(r => r.orders > 0 || r.expected > 0 || churnBaseSet.has(r.clinic)).map(r => r.clinic),
      oppIds: [...new Set([...atRiskRows, ...aovGap].map(r => r.clinic))],
      stuck,
      stuckMin,
      stuckMax,
      callFirst,
      overdueCount,
      overdueFirst,
      healthTags,
      pstatusTags,
      healthCounts: Object.entries(healthCounts),
      pstatusCounts: Object.entries(pstatusCounts),
      effortWin,
      effort: {
        // "Touched in the last N days, reordered since the touch", for the day counts the Touch effort selector offers.
        byDays: Object.fromEntries([7, 14, 21, 30, 45, 60].map(n => {
          const from = addDays(cutoff, -(n - 1));
          const t = withOrders.filter(r => r.lastTouchDate && r.lastTouchDate >= from);
          return [n, { touched: t.length, touchedRe: t.filter(r => r.lastOrderAllTime && r.lastOrderAllTime >= (r.lastTouchDate as string)).length }];
        })),
        touched: touched.length,
        touchedRe: touchedRe.length,
        untouched: untouched.length,
        untouchedRe: untouchedRe.length,
      },
      lenses: {
        volume,
        aovEffect,
        bundle: sum(rows, r => r.bundleDelta),
        nonBundle: sum(rows, r => r.nonBundleDelta),
        cohorts: cohortRows.map(([k, c]) => ({
          key: k,
          clinics: c.n,
          // calibrated to the rep's headline baseline so the rows add up to the book delta (analytics/lifecycle.ts)
          delta: c.a - c.e * cohortCal.factor,
          // real change (actual - baseline) and ambition (goal - baseline) behind that delta
          real: c.a - c.b,
          ambition: c.e * cohortCal.factor - c.b,
          posSum: c.posSum,
          posCount: c.posCount,
          posIds: c.posIds,
          negSum: c.negSum,
          negCount: c.negCount,
          negIds: c.negIds,
        })),
        cohortCalibration: cohortCal.factor,
        states: states.slice(0, 4).map(([k, d]) => ({ key: k, delta: d })),
      },
      targetClinics,
      kpi: {
        newRevenue: newRev,
        reactivatedRevenue: reactivatedRev,
        reactivatedCount: reactivated.filter(r => r.orders > 0).length,
        reactivatedTotal: reactivated.length,
        // New clinics that ordered in this tab; `newTotal` is every new clinic in the analysis window (the list behind the cell).
        newSplit: newSplit,
        newCustomers: newRows.filter(r => r.orders > 0).length,
        newTotal: newRows.length,
        newOrders: newOrd,
        newAov: newOrd ? newRev / newOrd : null,
        newRevShare: actual ? newRev / actual : null,
        // Order 1 to 2 conversion on a rolling 90 days: new clinics (this year) whose first order is in the last 90 days.
        o1to2: roll90.length ? roll90.filter(r => (r.ytdOrders ?? r.windowOrders) >= 2).length / roll90.length : null,
        aov: orders ? actual / orders : null,
        baseAov,
        baselineAov,
        baseBundlePen,
        goalBundlePen,
        goalAov,
        bundlePenPoints,
        existingAov: exOrd ? exAct / exOrd : null,
        existingBaseAov: exExpOrd ? exExp / exExpOrd : null,
        bundlePen: orders ? bundleOrders / orders : null,
        lowAov: lowAov.length,
        aovOpp,
        ordersPerCustomer: active.length ? orders / active.length : null,
        revenueRetention: exExp ? retainedCap / exExp : null,
        customerRetention: churnBase.length ? (churnBase.length - churned.length) / churnBase.length : null,
        churnRate: churnBase.length ? churned.length / churnBase.length : null,
        churnBase: churnBase.length,
        churned: churned.length,
        churnedIds: churned.map(r => r.clinic),
        churnBaseIds: churnBase.map(r => r.clinic),
        existingCount: existing.length,
        revenueChurn,
        contraction,
        repeatRate: active.length ? repeat.length / active.length : null,
        repeatCount: repeat.length,
        repeatIds: repeat.map(r => r.clinic),
        activeCount: active.length,
        daysBetweenOrders: gapDays,
        atRisk: atRiskRows.length,
        atRiskRev,
        dormant: dormant.length,
        expansionRev,
        growing: growing.length,
        expansionRate: existing.length ? growing.length / existing.length : null,
        bundleUp: bundleUp.length,
        existingRevenue: exAct,
        existingBaseline: exExp,
        nrr: exExp ? exAct / exExp : null,
        existingGrowth: exExp ? exAct / exExp - 1 : null,
        existingGoal: sum(existing, r => r.expected),
        newGoal,
        netGrowth: expected ? actual / expected - 1 : null,
        runRate: weekFraction ? actual / weekFraction : null,
        runRatePlan: weekFraction ? expected / weekFraction : null,
        opportunity: atRiskRev + aovOpp,
        volume,
        aovEffect,
      },
    };
  },
});

/** Full calendar span of a periodId, INCLUDING days that haven't happened
 * yet (unlike clinics.ts's own `periodDays`, which clips to currentEnd) —
 * needed so week/month can tell "elapsed so far" from "days left" instead of
 * a window pinned to whatever's already happened. */
function fullPeriodSpan(periodId: string): string[] | null {
  const [kind, key] = periodId.split(":");
  if (kind === "d") return [key];
  if (kind === "w") return eachDay(key, addDays(key, 6));
  if (kind === "m") {
    const [y, m] = key.split("-").map(Number);
    const first = `${key}-01`;
    const lastDayNum = new Date(y, m, 0).getDate();
    const last = `${key}-${String(lastDayNum).padStart(2, "0")}`;
    return eachDay(first, last);
  }
  if (kind === "q") {
    const [qy, qq] = key.split("-Q");
    const startMonth = (Number(qq) - 1) * 3 + 1;
    const first = `${qy}-${String(startMonth).padStart(2, "0")}-01`;
    const lastMonth = startMonth + 2;
    const lastDayNum = new Date(Number(qy), lastMonth, 0).getDate();
    const last = `${qy}-${String(lastMonth).padStart(2, "0")}-${String(lastDayNum).padStart(2, "0")}`;
    return eachDay(first, last);
  }
  return null; // "all" / whatever the outer page's custom window resolves to
}

/** Pace for the dials, for whatever window the rep has open: so far / heading-to / goal. The "plan" is the goal for the
 * whole window (Shyam, 2026-10-18): the Settings target spread by baseline weekday weights, projected over the days
 * still to come with the book's own weekday shape. Weekly clinic targets no longer override it, so the dial, the
 * matrix and the trees all speak of one goal. (Field names keep `plan` for the goal over the full window.) */
export const pace = scopedQuery({
  args: { periodId: v.string(), sales: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!args.sales) return { ready: false as const };
    const cfg = await loadCfg(ctx);
    const res = await drill(ctx, {
      periodId: args.periodId,
      lens: "total",
      unlimited: true,
      sales: args.sales,
      keepBaselined: true,
    });
    if (!cfg || !res.ready) return { ready: false as const };
    const span = fullPeriodSpan(args.periodId) ?? eachDay(cfg.currentStart, cfg.currentEnd);
    const elapsed = span.filter(d => d >= cfg.currentStart && d <= cfg.currentEnd);
    const remaining = span.filter(d => d > cfg.currentEnd);
    let soFar = 0;
    let expSoFar = 0;
    let expRest = 0;
    let plan = 0;
    for (const r of res.rows) {
      soFar += r.actual;
      expSoFar += r.expected;
      const rate = r.rateDow ?? [0, 0, 0, 0, 0, 0, 0];
      // Rescale the static weekday shape to this clinic's allocated rolling
      // P75 (r.expected) so the gauge plan matches the overall P75 plan.
      const elapsedRate = elapsed.reduce((s, d) => s + rate[dow(d)], 0);
      const k = elapsedRate > 0 ? r.expected / elapsedRate : 1;
      const rest = k * remaining.reduce((s, d) => s + rate[dow(d)], 0);
      expRest += rest;
      const full = k * span.reduce((s, d) => s + rate[dow(d)], 0);
      plan += full;
    }
    // Heading-to: this window's pace vs baseline so far, applied to the days left.
    // Clamped to soFar (Shyam, 2026-09-28): a negative expRest/paceRatio edge
    // case — refunds pulling soFar or expSoFar below zero — could otherwise
    // project a heading total below what's already booked, which the
    // thermometer can't render sensibly (booked can't un-book itself).
    // Rescale per-clinic sums to the rep-level P75 (2026-10-12).
    const rb = args.sales ? await repBaseline(ctx, args.periodId, args.sales, cfg.gen ?? 0) : null;
    if (rb && expSoFar > 0) {
      const sc = rb.rev / expSoFar;
      expRest *= sc;
      plan *= sc; // the goal for the whole window, rescaled with the rep-level goal like the days so far
      expSoFar = rb.rev;
    }
    // Full-period goal over goal-so-far, by weekday shape, for the existing-business goal.
    const ratio = expSoFar > 0 ? (expSoFar + expRest) / expSoFar : 1;
    // The new-business goal (the rep's baseline share of a slice of the target) is phased by last year's monthly shape of
    // new-clinic revenue, so it projects with its own factor (full period over so far), not the weekday one.
    const scopeBase = sum(res.rows, r => r.baseline);
    const goalRow = await goalRowFor(ctx, cfg, args.periodId);
    const settings = await mainSettings(ctx);
    const newSoFar = newGoalOf(goalRow, settings, scopeBase);
    const fullShare = newShareOver(goalRow?.newPhasing, span, Number(cfg.currentEnd.slice(0, 4)));
    const newPlan =
      goalRow && fullShare !== undefined && goalRow.baseRevenue
        ? (sliceOf(goalRow, settings) * fullShare * scopeBase) / goalRow.baseRevenue
        : newSoFar * ratio;
    const newRatio = newSoFar > 0 ? newPlan / newSoFar : ratio;
    // Revenue from clinics without a baseline (new, plus returning ones) vs the rest, each projected with its own factor.
    const isNoBaseline = (r: ClinicRow) => !!r.isNew || ((r.baselineWeekly ?? r.baseline) <= 0 && (r.cohort === "reactivated" || r.cohort === "churned"));
    const newRevSoFar = sum(res.rows.filter(isNoBaseline), r => r.actual);
    const existingRevSoFar = soFar - newRevSoFar;
    const existingHeading = existingRevSoFar * ratio;
    const newHeading = newRevSoFar * newRatio;
    const heading = Math.max(soFar, existingHeading + newHeading);
    const existingPlan = plan;
    plan += newPlan;
    return {
      ready: true as const,
      periodId: args.periodId,
      elapsedDays: elapsed.length,
      remainingDays: remaining.length,
      firstDay: elapsed[0] ?? null,
      lastDay: elapsed[elapsed.length - 1] ?? null,
      soFar,
      expSoFar,
      heading,
      ratio,
      newRatio,
      plan,
      existingPlan,
      newPlan,
      existingHeading,
      newHeading,
      newGoal: newSoFar,
      needPerDay: remaining.length ? Math.max(0, plan - soFar) / remaining.length : 0,
    };
  },
});

/** Full metrics for one clinic in one rep's book (2026-09-28) — backs the
 * clinic-card click-through so a rep can see everything the clinic list
 * knows about a name they clicked from Call first / the new-clinic funnel. */
export const clinicDetail = scopedQuery({
  args: { periodId: v.string(), sales: v.optional(v.string()), clinic: v.string() },
  handler: async (ctx, args) => {
    if (!args.sales) return { ready: false as const };
    const cfg = await loadCfg(ctx);
    const res = await drill(ctx, {
      periodId: args.periodId,
      lens: "total",
      unlimited: true,
      sales: args.sales,
      keepBaselined: true,
    });
    if (!cfg || !res.ready) return { ready: false as const };
    const r = res.rows.find(row => row.clinic === args.clinic);
    if (!r) return { ready: false as const, reason: "not-in-book" };
    const cutoff = cfg.currentEnd;
    // New clinics often have no orders inside a short window (e.g. today),
    // leaving orders/AOV/portfolio blank. Fall back to the full dashboard
    // window so the card still shows what the clinic has ordered (Shyam 2026-09-30).
    let fallback: null | { periodId: string; start: string; end: string; orders: number; actual: number; aov: number | null; bundleShare: number | null } = null;
    if (!r.windowOrders && args.periodId !== "all") {
      const all = await drill(ctx, { periodId: "all", lens: "total", unlimited: true, sales: args.sales });
      const a = all.ready ? all.rows.find(row => row.clinic === args.clinic) : undefined;
      if (a && a.windowOrders)
        fallback = { periodId: "all", start: cfg.currentStart, end: cfg.currentEnd, orders: a.windowOrders, actual: a.actual, aov: a.aov ?? null, bundleShare: a.bundleShare ?? null };
    }
    // Onboarding form of the clinic's provider (2026-12-09, analytics/survey.ts), for clinics that signed up in the last 120 days:
    // what they said they want to test and how they work, for the first calls. The earliest signup with a form on this clinic.
    const forms = (await ctx.db.query("signupLead").withIndex("by_gen", q => q.eq("gen", cfg.gen ?? 0)).collect())
      .filter(l => l.clinic === r.clinic && (l.ready || l.interests || l.source || l.kit))
      .sort((x, y) => x.date.localeCompare(y.date));
    const f0 = forms[0];
    const signupForm = f0 && (since(cutoff, f0.date) ?? 999) <= 120
      ? { date: f0.date, name: f0.name, ready: f0.ready ?? null, source: f0.source ?? null, ppw: f0.ppw ?? null, interests: f0.interests ?? [],
          competitors: f0.competitors ?? [], kit: f0.kit ?? null, billing: f0.billing ?? null, phleb: f0.phleb ?? null }
      : null;
    return {
      ready: true as const,
      fallback,
      clinic: r.clinic,
      name: r.name,
      state: r.state,
      country: r.country,
      cohort: r.cohort,
      // Standing (analytics/clinicLabels.ts): the move since the window before, this month's Top 20% list, the label history.
      prevCohort: r.prevCohort ?? null,
      move: r.move ?? null,
      t12Revenue: r.t12Revenue ?? null,
      tierRank: r.tierRank ?? null,
      tierCount: r.tierCount ?? null,
      tierLine: r.tierLine ?? null,
      typicalGap: r.typicalGap ?? null,
      lifetimeRevenue: r.lifetimeRevenue ?? null,
      labelHistory: r.labelHistory ?? [],
      isNew: r.isNew ?? false,
      sales: r.sales,
      teamLead: r.teamLead,
      cutoff,
      health: r.health,
      pstatus: r.pstatus,
      actual: r.actual,
      expected: r.expected,
      baseline: r.baseline,
      realChange: r.realChange,
      ambition: r.ambition,
      delta: r.delta,
      orders: r.orders,
      expectedOrders: r.expectedOrders,
      windowOrders: r.windowOrders,
      aov: r.aov,
      baseAov: r.baseAov,
      bundleShare: r.bundleShare,
      baseBundleShare: r.baseBundleShare,
      bundleOrders: r.bundleOrders,
      // Coupon orders in the window (2026-12): null when the snapshot has no coupon data.
      couponOrders: r.couponOrders ?? null,
      signupForm,
      volume: r.volume,
      aovEffect: r.aovEffect,
      newGroups: r.newGroups,
      firstOrder: r.firstOrder ?? null,
      lastOrderAllTime: r.lastOrderAllTime ?? null,
      lastTouchDate: r.lastTouchDate ?? null,
      daysSinceLast: since(cutoff, r.lastOrderAllTime),
      daysSinceTouch: since(cutoff, r.lastTouchDate),
      daysSinceFirst: since(cutoff, r.firstOrder),
    };
  },
});

/** Clinic rows behind one branch of the "This week" shortfall tree
 * (2026-09-28) — cohort:/state: on top of matchesFocus's built-ins, plus
 * the four lens signs, so every tree branch a rep clicks opens the same
 * clinic list the number was built from. */
export const rowsByFocus = scopedQuery({
  args: { periodId: v.string(), sales: v.optional(v.string()), focus: v.string() },
  handler: async (ctx, args) => {
    if (!args.sales) return { ready: false as const, rows: [] };
    const cfg = await loadCfg(ctx);
    const res = await drill(ctx, {
      periodId: args.periodId,
      lens: "total",
      unlimited: true,
      sales: args.sales,
      keepBaselined: true,
      // The Gut Zoomer lapsed list also carries clinics with no row in this window, which drill() adds; it is cut there.
      ...(args.focus === "gzlapsed" ? { focus: "gzlapsed" } : {}),
    });
    if (!cfg || !res.ready) return { ready: false as const, rows: [] };
    const focus = args.focus;
    let rows = res.rows;
    if (focus === "gzlapsed") {
      /* already narrowed to the lapsed clinics by drill() */
    } else if (focus.startsWith("cohort:")) {
      const k = focus.slice(7);
      rows = rows.filter(r => (k === "active" ? (ACTIVE_COHORTS as readonly string[]).includes(r.cohort) : r.cohort === k));
    } else if (focus.startsWith("state:")) {
      const k = focus.slice(6);
      rows = rows.filter(r => (r.state || "—") === k);
    } else if (focus === "volpos") rows = rows.filter(r => r.volume > 0);
    else if (focus === "volneg") rows = rows.filter(r => r.volume < 0);
    else if (focus === "aovpos") rows = rows.filter(r => r.aovEffect > 0);
    else if (focus === "aovneg") rows = rows.filter(r => r.aovEffect < 0);
    else if (focus === "bundlepos") rows = rows.filter(r => r.bundleDelta > 0);
    else if (focus === "bundleneg") rows = rows.filter(r => r.bundleDelta < 0);
    else if (focus === "nonbundlepos") rows = rows.filter(r => r.nonBundleDelta > 0);
    else if (focus === "nonbundleneg") rows = rows.filter(r => r.nonBundleDelta < 0);
    else if (focus) rows = rows.filter(r => matchesFocus(r, focus));
    const sorted = [...rows].sort(focus === "gzlapsed" ? (a, b) => ((b as any).lapsedRevenue ?? 0) - ((a as any).lapsedRevenue ?? 0) : (a, b) => a.delta - b.delta);
    const cutoff = cfg.currentEnd;
    return {
      ready: true as const,
      rows: sorted.map((r, i) => ({
        rank: i + 1,
        clinic: r.clinic,
        name: r.name,
        state: r.state,
        country: r.country,
        sales: r.sales,
        cohort: r.cohort,
        prevCohort: r.prevCohort ?? null,
        move: r.move ?? null,
        isNew: r.isNew ?? false,
        life: r.life ?? null,
        health: r.health,
        pstatus: r.pstatus,
        actual: r.actual,
        expected: r.expected,
        baseline: r.baseline,
        realChange: r.realChange,
        ambition: r.ambition,
        delta: r.delta,
        orders: r.orders,
        expectedOrders: r.expectedOrders,
        orderDelta: r.orders - r.expectedOrders,
        aov: r.aov,
        baseAov: r.baseAov,
        aovDelta: r.aov - r.baseAov,
        bundleShare: r.bundleShare,
        baseBundleShare: r.baseBundleShare,
        bundleDelta: r.bundleShare - r.baseBundleShare,
        windowOrders: r.windowOrders,
        volume: r.volume,
        aovEffect: r.aovEffect,
        firstOrder: r.firstOrder ?? null,
        lastOrderAllTime: r.lastOrderAllTime ?? null,
        lastTouchDate: r.lastTouchDate ?? null,
        signupDate: r.signupDate ?? null,
        daysSinceLast: since(cutoff, r.lastOrderAllTime),
        daysSinceTouch: since(cutoff, r.lastTouchDate),
        ...(focus === "gzlapsed"
          ? { lapsedOrders: (r as any).stopPrior ?? 0, lapsedLast: (r as any).stopLastOrder ?? "", lapsedOther: (r as any).lapsedOther ?? 0, lapsedRevenue: (r as any).lapsedRevenue ?? 0, lapsedRevenueThis: (r as any).lapsedRevenueThis ?? 0 }
          : {}),
      })),
    };
  },
});


/**
 * Team average for the Today touch-KPI strip (Shyam, 2026-09-30): same
 * effort math as `book.effortWin`, computed per rep across every rep under
 * the selected rep's team lead, then averaged rep-by-rep (each rep weighted
 * equally). `within` = optional "ordered within X days of touch" filter.
 */
export const teamEffort = scopedQuery({
  args: { periodId: v.string(), sales: v.optional(v.string()), start: v.string(), within: v.optional(v.number()), pool: v.optional(v.union(v.literal("existing"), v.literal("new"))) },
  handler: async (ctx, args) => {
    if (!args.sales) return { ready: false as const };
    const mine = await drill(ctx, { periodId: args.periodId, lens: "total", unlimited: true, sales: args.sales, keepBaselined: true });
    if (!mine.ready) return { ready: false as const };
    const lead = mine.rows.find(r => r.teamLead && r.teamLead !== "—")?.teamLead;
    if (!lead) return { ready: true as const, lead: null, reps: 0 };
    const res = await drill(ctx, { periodId: args.periodId, lens: "total", unlimited: true, teamLead: lead, keepBaselined: true });
    if (!res.ready) return { ready: false as const };
    const byRep = new Map<string, ClinicRow[]>();
    for (const r of res.rows) {
      const n = (r.sales ?? "").trim();
      if (!n || n === "—") continue;
      (byRep.get(n) ?? byRep.set(n, []).get(n)!).push(r);
    }
    const s = args.start, W = args.within ?? 0;
    const per = [...byRep.values()].map(rows => {
      const isEx = (r: ClinicRow) => !r.isNew && (r.baselineWeekly ?? r.baseline) > 0;
      const isNw = (r: ClinicRow) => r.isNew || (!isEx(r) && (r.cohort === "reactivated" || r.cohort === "churned"));
      const wo = rows.filter(r => (args.pool === "existing" ? isEx(r) : args.pool === "new" ? isNw(r) : isEx(r) || isNw(r)));
      const t = wo.filter(r => r.lastTouchDate && r.lastTouchDate >= s);
      const tRe = t.filter(r => {
        if (!r.lastOrderAllTime || r.lastOrderAllTime < (r.lastTouchDate as string)) return false;
        return !W || diffDays(r.lastTouchDate as string, r.lastOrderAllTime) <= W;
      });
      const u = wo.filter(r => !r.lastTouchDate || r.lastTouchDate < s);
      const uRe = u.filter(r => r.lastOrderAllTime && r.lastOrderAllTime >= s);
      const idle = u.length - uRe.length;
      const tr = t.length ? tRe.length / t.length : 0, ur = u.length ? uRe.length / u.length : 0;
      return { touched: t.length, tr, untouched: u.length, ur, lift: (tr - ur) * 100, idle };
    }).filter(p => p.touched + p.untouched > 0);
    const n = per.length || 1;
    const avg = (f: (p: (typeof per)[number]) => number) => per.reduce((a, p) => a + f(p), 0) / n;
    return {
      ready: true as const, lead, reps: per.length,
      touched: avg(p => p.touched), tr: avg(p => p.tr), untouched: avg(p => p.untouched),
      ur: avg(p => p.ur), lift: avg(p => p.lift), idle: avg(p => p.idle),
    };
  },
});

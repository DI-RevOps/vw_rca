/**
 * Turns the engine's measured inputs (analytics/growthPlan.ts) into planner inputs, and records for every input whether it is
 * measured ("data") or still the planner's own judgement/default ("default"). Pure; covered by scripts/growth-plan-merge.test.ts.
 */
import type { PlanData } from "../../analytics/growthPlan";
import { DEFAULTS, PRODUCTS, type PlanInputs } from "./growthPlanner";

export type Source = "data" | "default";
export type Merged = { inp: PlanInputs; source: Record<string, Source>; missing: string[]; unmapped: string[]; asOf: string | null };

/** The page's starting plan: plan year 2027 on a 2026 base, annualised from the year so far, 20% growth (the planner's own target). */
/** State targets: US share of the target (%), weight on potential against current size (%), and whether New York's other tests stay in the plan. */
export const GEO_DEFAULTS = { geo_us: 94, geo_mix: 50, geo_ny: true } as const;
export const FY_PLAN = { baseYear: 2026, planYear: 2027, annualise: true, growth: 20 } as const;

const r2 = (n: number) => Math.round(n * 100) / 100;

export function mergePlanData(data: PlanData | null | undefined): Merged {
  const inp: PlanInputs = { ...DEFAULTS, ...FY_PLAN, ...GEO_DEFAULTS };
  const source: Record<string, Source> = {};
  for (const k of Object.keys(inp)) source[k] = "default";
  const set = (k: string, v: number | string, from: Source = "data") => { inp[k] = v; source[k] = from; };
  if (!data) return { inp, source, missing: ["All inputs (engine unavailable)"], unmapped: [], asOf: null };

  const year = Number(data.asOf.slice(0, 4));
  inp.baseYear = year; inp.planYear = year + 1;
  inp.baseThrough = `${year}-12-31`;
  set("asOf", data.asOf);
  set("achieved", Math.round(data.revenue.achieved));
  set("wdShare", r2(data.revenue.wdShare));
  if (data.slowDays != null) set("slowDays", data.slowDays);
  if (data.bundle) { set("bundleOrders", data.bundle.orders); set("bundleDays", data.bundle.days); set("aov", r2(data.bundle.aov)); }
  const known = new Set(PRODUCTS.map(p => p.key));
  for (const f of data.families) {
    if (!known.has(f.key) || !(f.base > 0)) continue;
    set(`fb_${f.key}`, r2(f.base));
    set(`fs_${f.key}`, r2(f.share));
    if (f.value != null && f.value > 0) set(`fv_${f.key}`, r2(f.value));
  }
  for (const c of data.combos) if (c.wd > 0) set(`cw_${c.key}`, r2(c.wd));
  if (data.funnel) {
    const f = data.funnel;
    set("signups", f.signups); set("o1", f.o1); set("o2", f.o2); set("o3", f.o3); set("funnelDays", f.days);
    if (f.m1 != null) set("m1", r2(f.m1));
    if (f.m2 != null) set("m2", r2(f.m2));
    if (f.m3 != null) set("m3", r2(f.m3));
  }
  return { inp, source, missing: data.missing, unmapped: data.unmappedFamilies, asOf: data.asOf };
}

/** What a save stores: the inputs changed by hand (and always the growth target), so everything else follows the data. */
export function editedInputs(inp: Record<string, any>, data: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(inp).filter(([k, v]) => k === "growth" || v !== data[k]));
}

/** A saved plan's inputs to lay over today's data. Plans saved without `edits` stored every input, so their measured ones are dropped. */
export function scenarioInputs(sc: { inp: Record<string, any>; edits?: boolean }, source: Record<string, Source>): Record<string, any> {
  return sc.edits ? sc.inp : Object.fromEntries(Object.entries(sc.inp).filter(([k]) => source[k] !== "data"));
}

/** Where an input came from. */
export function sourceOf(source: Record<string, Source>, key: string): Source { return source[key] ?? "default"; }

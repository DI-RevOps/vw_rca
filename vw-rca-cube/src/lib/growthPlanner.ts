/**
 * Typed API over the planner maths in ./growthPlannerCore.ts (a verbatim port of the Growth Plan 2027 planner, pinned by
 * scripts/growth-planner.test.ts). State transitions are pure: each returns the next PlannerState.
 */
import * as core from "./growthPlannerCore";

export type PlanInputs = Record<string, any> & {
  baseYear: number; planYear: number; baseRev: number; growth: number; achieved: number; asOf: string; annualise: boolean;
  aov: number; m1: number; m2: number; m3: number;
};
export type Levers = Record<string, number>;
export type PlannerState = {
  inp: PlanInputs; period: string; qsel: string[]; baseline: "runrate" | "comp";
  u: { bundle: number; products: number }; f: { o1: number; o2: number; o3: number };
  su: Levers; bu: Levers; pon: Record<string, boolean>;
  aov: number; med: { o1: number; o2: number; o3: number };
  on: { bundle: boolean; products: boolean; funnel: boolean };
};

export const DEFAULTS = core.DEFAULTS as PlanInputs;
export const PRODUCTS = core.PRODUCTS as { key: string; name: string; base: number; value: number }[];
export const COMBOS = core.COMBOS as { key: string; name: string; fams: string[]; wd: number; aov: number }[];
export const SPLITS = core.SPLITS as Record<string, { t1: number; t2: number; t3: number; ot: number; single: number }>;
export const SOLVE_SHARES = { bundle: 0.45, products: 0.47, funnel: 0.07 };
export const QS = core.QS as string[];

export const frame = core.frame as (inp: PlanInputs) => any;
export const planOf = core.planOf as (inp: PlanInputs, fr: any, baseline: string, st: any) => any;
export const activePeriod = core.activePeriod as (fr: any, st: any) => any;
export const qnaFor = core.qnaFor as (inp: PlanInputs) => Record<string, any>;
export const compute = core.compute as (state: PlannerState, inp: PlanInputs, eff: { days: number; weekdays: number }, perDay: boolean, ov?: any) => any;
export const solveTo = core.solveTo as (state: PlannerState, pct: number) => PlannerState;

/** Fill any key the saved or data-fed inputs lack with the planner's default. */
export const cleanInputs = (inp: Partial<PlanInputs> | null | undefined): PlanInputs => ({ ...DEFAULTS, ...(inp || {}) });

const fill = (v: number): Levers => PRODUCTS.reduce((a, x) => { a[x.key] = v; return a; }, {} as Levers);

function resets(inp: PlanInputs, baseline: string, st: any) {
  const d = planOf(inp, frame(inp), baseline, st).ratio * 100;
  return { u: { bundle: d, products: d }, f: { o1: d, o2: d, o3: d }, su: fill(d), bu: fill(d) };
}

export function initialState(inp0?: Partial<PlanInputs>): PlannerState {
  const inp = cleanInputs(inp0);
  const base = { period: "both", qsel: QS.slice(), baseline: "runrate" as const };
  return {
    inp, ...base, ...resets(inp, "runrate", base),
    pon: PRODUCTS.reduce((a, x) => { a[x.key] = true; return a; }, {} as Record<string, boolean>),
    aov: inp.aov, med: { o1: inp.m1, o2: inp.m2, o3: inp.m3 },
    on: { bundle: true, products: true, funnel: true },
  };
}

export function applyInputs(s: PlannerState, inp0: Partial<PlanInputs>): PlannerState {
  const inp = cleanInputs(inp0);
  return { ...s, inp, ...resets(inp, s.baseline, s), aov: inp.aov, med: { o1: inp.m1, o2: inp.m2, o3: inp.m3 } };
}

export function syncPlan(s: PlannerState, next: Partial<PlannerState>): PlannerState {
  const m = { ...s, ...next };
  return { ...m, ...resets(m.inp, m.baseline, m) };
}

const PLAN_KEYS = ["growth", "baseYear", "planYear", "baseRev", "asOf", "baseThrough", "annualise", "achieved", "wdShare", "slowDays", "slowFactor", "compQ", "compRest"];
const iso = (y: number, d: Date) => `${y}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function setInput(s: PlannerState, k: string, v: any): PlannerState {
  const inp: any = { ...s.inp, [k]: v };
  const med = { ...s.med };
  if (k === "m1") med.o1 = v; if (k === "m2") med.o2 = v; if (k === "m3") med.o3 = v;
  const side: any = { med };
  if (k === "aov") side.aov = v;
  if (!PLAN_KEYS.includes(k)) return { ...s, inp, ...side };
  const anchor = (o: any) => (o.annualise ? o.baseYear : o.planYear);
  const prev: any = s.inp;
  if (k === "annualise") inp.asOf = iso(anchor(inp), core.parseISO(prev.asOf));
  if (k === "planYear") { if (prev.baseYear === prev.planYear - 1) inp.baseYear = v - 1; inp.asOf = iso(anchor(inp), core.parseISO(prev.asOf)); }
  if (k === "baseYear") {
    if (prev.planYear === prev.baseYear + 1) inp.planYear = v + 1;
    inp.asOf = iso(anchor(inp), core.parseISO(prev.asOf));
    inp.baseThrough = iso(v, core.parseISO(prev.baseThrough));
  }
  if (k === "asOf") {
    const y = core.parseISO(v).getFullYear();
    if (inp.annualise) { inp.baseYear = y; if (prev.planYear === prev.baseYear + 1) inp.planYear = y + 1; } else inp.planYear = y;
  }
  const period = core.resolveKey(frame(inp), s.period);
  return { ...s, inp, period, ...side, ...resets(inp, s.baseline, { ...s, period }) };
}

/** Numbers behind the page for the active period: target, base, gap and the three engines at the current levers. */
export function evaluate(s: PlannerState) {
  const fr = frame(s.inp);
  const p = activePeriod(fr, s);
  const pl = planOf(s.inp, fr, s.baseline, s);
  const eff = { days: p.days, weekdays: Math.max(0, p.weekdays - p.slow) };
  return { fr, p, pl, eff, out: compute(s, s.inp, eff, false, undefined), gap: Math.max(0, pl.pTarget - pl.base) };
}

export const availKeys = core.availKeys as (fr: any) => string[];
export const money = core.money as (v: number) => string;
export const num = core.num as (v: number, d?: number) => string;
export const famShare = core.famShare as (inp: PlanInputs, x: { key: string }) => number;

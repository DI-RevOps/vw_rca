/**
 * Typed entry to the planner (./growthPlannerCore.ts is generated from the design file by scripts/build-planner-core.mjs).
 * `PlannerModel` is the planner's own component: state in `.state`, actions as methods (setInput, solveTo, syncPlan, ...),
 * `renderVals()` is the view model the page's markup reads, and `compute` / `qnaFor` give the numbers.
 */
import * as core from "./growthPlannerCore";

export type PlanInputs = Record<string, any> & {
  baseYear: number; planYear: number; baseRev: number; growth: number; achieved: number; asOf: string; annualise: boolean;
  aov: number; m1: number; m2: number; m3: number;
};
export type PlannerState = {
  inp: PlanInputs; period: string; qsel: string[]; baseline: "runrate" | "comp";
  u: { bundle: number; products: number }; f: { o1: number; o2: number; o3: number };
  su: Record<string, number>; bu: Record<string, number>; pon: Record<string, boolean>;
  aov: number; med: { o1: number; o2: number; o3: number };
  on: { bundle: boolean; products: boolean; funnel: boolean };
  [k: string]: any;
};
export type Product = { key: string; name: string; base: number; value: number };

export interface PlannerModel {
  state: PlannerState;
  onChange: (() => void) | null;
  _panel: any;
  setState(s: Partial<PlannerState> | ((s: PlannerState) => Partial<PlannerState>)): void;
  applyInputs(inp: PlanInputs): void;
  syncPlan(next: Partial<PlannerState>): void;
  setInput(k: string, v: any): void;
  solveTo(pct: number): void;
  compute(inp: PlanInputs, eff: { days: number; weekdays: number }, perDay: boolean, ov?: any): any;
  renderVals(): Record<string, any>;
}
export class PlannerModel extends (core.Component as new (props: any) => any) {
  /** Picking quarters or a comparison keeps a solved plan: the planner alone would put every slider on one flat rate. */
  syncPlan(next: Partial<PlannerState>) {
    super.syncPlan(next);
    this.solveTo(0.99);
  }
}

export const DEFAULTS = core.DEFAULTS as PlanInputs;
export const PRODUCTS = core.PRODUCTS as Product[];
export const LAUNCH = core.LAUNCH as (key: string) => boolean;
export const QS = core.QS as string[];
export const frame = core.frame as (inp: PlanInputs) => any;
export const planOf = core.planOf as (inp: PlanInputs, fr: any, baseline: string, st: any) => any;
export const activePeriod = core.activePeriod as (fr: any, st: any) => any;
export const qnaFor = core.qnaFor as (inp: PlanInputs) => Record<string, any>;
export const money = core.money as (v: number) => string;

/** Fill any key the saved or data-fed inputs lack with the planner's default. */
export const cleanInputs = (inp: Partial<PlanInputs> | null | undefined): PlanInputs => ({ ...DEFAULTS, ...(inp || {}) });

/** The planner's active period, plan and the three engines at the model's current levers. */
export function evaluate(m: PlannerModel) {
  const s = m.state, fr = frame(s.inp), p = activePeriod(fr, s), pl = planOf(s.inp, fr, s.baseline, s);
  const eff = { days: p.days, weekdays: Math.max(0, p.weekdays - p.slow) };
  return { fr, p, pl, eff, out: m.compute(s.inp, eff, false, null), gap: Math.max(0, pl.pTarget - pl.base) };
}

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
type Sliders = Pick<PlannerState, "su" | "bu" | "f" | "u">;
export type SavedLevers = Partial<Sliders> & { med?: PlannerState["med"]; on?: Partial<PlannerState["on"]>; pon?: Record<string, boolean> };
/** Inputs that change the target or the calendar; after them the planner resets every slider. */
const PLAN_KEYS = ["growth", "baseYear", "planYear", "baseRev", "asOf", "baseThrough", "annualise", "achieved", "wdShare", "slowDays", "slowFactor", "compQ", "compRest"];

export interface PlannerModel {
  state: PlannerState;
  onChange: (() => void) | null;
  _panel: any;
  setState(s: Partial<PlannerState> | ((s: PlannerState) => Partial<PlannerState>)): void;
  applyInputs(inp: PlanInputs): void;
  syncPlan(next: Partial<PlannerState>): void;
  setInput(k: string, v: any): void;
  solveTo(pct: number): void;
  toggle(k: "bundle" | "products" | "funnel"): void;
  compute(inp: PlanInputs, eff: { days: number; weekdays: number }, perDay: boolean, ov?: any): any;
  renderVals(): Record<string, any>;
}
export class PlannerModel extends (core.Component as new (props: any) => any) {
  /** The sliders as the solver last left them; a slider that differs was set by hand. */
  declare solved?: string;

  private sliders(): Sliders {
    const { su, bu, f, u } = this.state;
    return { su, bu, f, u };
  }
  private handSet(): Sliders | null {
    return this.solved && this.solved !== JSON.stringify(this.sliders()) ? this.sliders() : null;
  }
  /** The planner alone puts every slider on one flat rate after a change of quarters or target: keep hand-set ones, else solve again. */
  private keep(mine: Sliders | null) {
    if (mine) this.setState(mine);
    else this.solveTo(0.99);
  }

  /** The order values in force while solving. */
  private solveMed?: PlannerState["med"];
  compute(inp: PlanInputs, eff: { days: number; weekdays: number }, perDay: boolean, ov?: any): any {
    return super.compute(inp, eff, perDay, ov && this.solveMed ? { ...ov, med: this.solveMed } : ov);
  }
  solveTo(pct: number) {
    // the generated solver carries its own order values ($550 / $800 / $800): solve on the plan's measured or typed ones
    const med = this.state.med;
    this.solveMed = med;
    try { super.solveTo(pct); } finally { this.solveMed = undefined; }
    this.setState({ med });
    this.solved = JSON.stringify(this.sliders());
  }
  syncPlan(next: Partial<PlannerState>) {
    const mine = this.handSet();
    super.syncPlan(next);
    this.keep(mine);
  }
  setInput(k: string, v: any) {
    if (!PLAN_KEYS.includes(k)) return super.setInput(k, v);
    const mine = this.handSet();
    super.setInput(k, v);
    this.keep(mine);
  }

  /** What a saved scenario keeps of the levers: what is switched off, and the sliders only if set by hand, so an untouched plan follows the data. */
  savedLevers(): SavedLevers {
    const { med, inp } = this.state, typed = med.o1 !== inp.m1 || med.o2 !== inp.m2 || med.o3 !== inp.m3;
    return { ...this.handSet(), ...(typed ? { med } : {}), on: this.state.on, pon: this.state.pon };
  }
  restoreLevers(saved: SavedLevers) {
    this.setState(s => Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, { ...s[k], ...v }])));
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

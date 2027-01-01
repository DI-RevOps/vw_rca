/**
 * Splits the company growth plan across states with one rule: a state's extra on a lever is the company's dollars for that lever
 * times the state's 2026 share of that lever (bundled orders and standalone orders per product; sign-ups, 1st, 2nd and 3rd orders).
 *
 * It does this by giving the planner the state's own volumes with the company's rates and prices. The planner's formulas are
 * linear in volume, so the places add up to the company, and the tree of a state is the same tree with smaller numbers.
 *
 * A state can be set by hand (`stateUp`: full-year increase on its 2026 pace). The other US states take the difference in
 * proportion to their own extra; New York, "US, no state" and international stay, so the company and US totals do not change.
 * No state can be asked for less than it made in the same period last year: the planner never sets a lower target.
 *
 * New York may only sell Gut Zoomer New York: it grows on Gut standalone and new business, and the other places take its share of
 * the remaining products (their rates are a little higher for it).
 */
import type { PlaceMix } from "../../analytics/growthStates";
import { STATES } from "../../analytics/geoKey";
import { DEFAULTS, LAUNCH, PRODUCTS, PlannerModel, QS, activePeriod, frame, planOf, type PlannerState } from "./growthPlanner";

export type Places = Record<string, PlaceMix>;
export type SplitRow = {
  /** What the place makes at this year's pace, what it has to make, and the difference, for the quarters picked. */
  start: number; target: number; extra: number;
  /** Dollars from each lever, and what is still to find (negative: the levers give more than needed). */
  bundle: number; products: number; funnel: number; open: number;
  /** Extra added or taken because states were set by hand: extra = bundle + products + funnel + open + moved. */
  moved: number;
  /** The full-year increase the levers alone would ask, in percent of the 2026 pace. */
  formulaUp: number;
  /** Set only when a hand-set increase could not be met: the closest possible, in percent. */
  limit?: number;
};
type Side = "alone" | "bundled";
const COMBO_KEYS = Object.keys(DEFAULTS).filter(k => k.startsWith("cw_")).map(k => k.slice(3));
const SCALED = ["achieved", "baseRev", "compQ", "compRest"];

/** Launch products have no history: they follow the products they come from. */
const historyOf = (key: string) => (!LAUNCH(key) ? [key] : key.startsWith("gut") ? ["gut"] : ["toxin", "ttox"]);
const nyMayGrow = (key: string, side: Side) => key === "gut" && side === "alone";

type Shares = { rev: number; bundleOrders: number; signups: number; o1: number; o2: number; o3: number; combos: Record<string, number>; fam: Record<string, Record<Side, number>> };
const known = new WeakMap<Places, Record<string, Shares>>();
/** Each place's share of every volume. Where nothing was sold anywhere, its share of revenue, so a plan typed by hand still adds up. */
function sharesOf(places: Places): Record<string, Shares> {
  const hit = known.get(places);
  if (hit) return hit;
  const all = Object.values(places), total = (get: (p: PlaceMix) => number) => all.reduce((t, p) => t + get(p), 0);
  const revenue = total(p => p.rev);
  const part = (get: (p: PlaceMix) => number) => {
    const t = total(get);
    return (p: PlaceMix) => (t > 0 ? get(p) / t : revenue > 0 ? p.rev / revenue : 0);
  };
  const of = { rev: part(p => p.rev), bundleOrders: part(p => p.bundleOrders), signups: part(p => p.signups), o1: part(p => p.o1), o2: part(p => p.o2), o3: part(p => p.o3) };
  const combos = COMBO_KEYS.map(k => [k, part(p => p.combos[k] ?? 0)] as const);
  const fam = PRODUCTS.map(({ key }) => {
    const both = (p: PlaceMix) => historyOf(key).reduce((t, k) => t + (p.fam[k]?.alone ?? 0) + (p.fam[k]?.bundled ?? 0), 0);
    const side = (s: Side) => part(LAUNCH(key) ? both : p => p.fam[key]?.[s] ?? 0);
    return [key, side("alone"), side("bundled")] as const;
  });
  const out = Object.fromEntries(Object.entries(places).map(([name, p]): [string, Shares] => [name, {
    rev: of.rev(p), bundleOrders: of.bundleOrders(p), signups: of.signups(p), o1: of.o1(p), o2: of.o2(p), o3: of.o3(p),
    combos: Object.fromEntries(combos.map(([k, f]) => [k, f(p)])), fam: Object.fromEntries(fam.map(([k, a, b]) => [k, { alone: a(p), bundled: b(p) }])),
  }]));
  known.set(places, out);
  return out;
}

/** The planner's state for one place: its volumes, the company's rates. The growth target is set by the caller. */
function stateOf(company: PlannerState, places: Places, place: string): PlannerState {
  const all = sharesOf(places), s = all[place], inp = { ...company.inp };
  for (const k of SCALED) inp[k] *= s.rev;
  inp.bundleOrders *= s.bundleOrders;
  for (const k of ["signups", "o1", "o2", "o3"] as const) inp[k] *= s[k];
  // some of this year's first orders come from earlier sign-ups; in a small state they can outnumber this year's sign-ups
  inp.signups = Math.max(inp.signups, inp.o1);
  for (const k of COMBO_KEYS) inp[`cw_${k}`] *= s.combos[k];
  const su = { ...company.su }, bu = { ...company.bu };
  for (const { key } of PRODUCTS) {
    const base = inp[`fb_${key}`], bundled = inp[`fs_${key}`] / 100;
    const alone = base * (1 - bundled) * s.fam[key].alone, inBundle = base * bundled * s.fam[key].bundled;
    inp[`fb_${key}`] = alone + inBundle;
    if (alone + inBundle > 0) inp[`fs_${key}`] = (inBundle / (alone + inBundle)) * 100;
    const rate = (now: number, side: Side) => {
      if (nyMayGrow(key, side) || !all.NY) return now;
      const ny = all.NY.fam[key][side];
      return place === "NY" || ny >= 1 ? 0 : now / (1 - ny);
    };
    su[key] = rate(su[key] ?? 0, "alone"); bu[key] = rate(bu[key] ?? 0, "bundled");
  }
  return { ...company, inp, su, bu, f: { ...company.f }, med: { ...company.med }, pon: { ...company.pon }, on: { ...company.on } };
}

const leversOf = (m: PlannerModel, s: PlannerState, eff: { days: number; weekdays: number }) => {
  const c = m.compute(s.inp, eff, false, s);
  const of = (k: "bundle" | "products" | "funnel"): number => (s.on[k] ? c[k].rev : 0);
  return { bundle: of("bundle"), products: of("products"), funnel: of("funnel") };
};
const sum = (l: { bundle: number; products: number; funnel: number }) => l.bundle + l.products + l.funnel;

/**
 * A small state that already converts nearly everyone cannot convert more, so the planner caps it and its part would be lost.
 * The other places take it: one common factor on every place's rates, found by secant steps, brings the sum back to the company.
 */
function shareNewBusiness(m: PlannerModel, states: PlannerState[], eff: { days: number; weekdays: number }) {
  if (!m.state.on.funnel) return;
  const want: number = m.compute(m.state.inp, eff, false, m.state).funnel.rev, { o1, o2, o3 } = m.state.f;
  const at = (x: number) => {
    for (const s of states) s.f = { o1: o1 * x, o2: o2 * x, o3: o3 * x };
    return states.reduce((t, s) => t + m.compute(s.inp, eff, false, s).funnel.rev, 0) - want;
  };
  let x0 = 1, y0 = at(1), x1 = 1.05;
  for (let i = 0; i < 6 && Math.abs(y0) > 0.01; i++) {
    const y1 = at(x1);
    if (y1 === y0) break; // everyone is at the limit: the rest shows as still to find
    [x0, y0, x1] = [x1, y1, x1 - (y1 * (x1 - x0)) / (y1 - y0)];
  }
}

const IS_STATE = new Set<string>(STATES);

/** Each place's extra once the states set by hand are applied, and the limit of any that could not be met. */
function applyEdits(names: string[], formula: number[], base: number[], floor: number[], edits: Record<string, number>) {
  const extra = [...formula], limit: Record<string, number> = {};
  const givers = [...names.keys()].filter(i => IS_STATE.has(names[i]) && names[i] !== "NY" && !(names[i] in edits) && formula[i] > floor[i]);
  const pool = givers.reduce((t, i) => t + formula[i], 0);
  let room = givers.reduce((t, i) => t + formula[i] - floor[i], 0);
  const wanted = Object.entries(edits).flatMap(([code, up]) => {
    const i = names.indexOf(code);
    return IS_STATE.has(code) && i >= 0 && base[i] > 0 && givers.length ? [{ i, code, up, want: (up / 100) * base[i] }] : [];
  });
  let moved = 0;
  // states lowered first: what they free is there for the states raised
  for (const w of wanted.sort((a, b) => a.want - formula[a.i] - (b.want - formula[b.i]))) {
    const got = Math.min(Math.max(w.want, floor[w.i]), formula[w.i] + room);
    if (Math.abs(got - w.want) > 0.5) limit[w.code] = (got / base[w.i]) * 100;
    extra[w.i] = got;
    room -= got - formula[w.i];
    moved += got - formula[w.i];
  }
  // one common cut (or lift) on the givers' extra; a giver that reaches its floor stays there and the rest take more
  let free = givers, left = pool - moved;
  while (free.length) {
    const k = left / free.reduce((t, i) => t + formula[i], 0), low = free.filter(i => formula[i] * k < floor[i]);
    for (const i of free) extra[i] = Math.max(floor[i], formula[i] * k);
    if (!low.length) break;
    left -= low.reduce((t, i) => t + floor[i], 0);
    free = free.filter(i => !low.includes(i));
  }
  return { extra, limit };
}

type Place = PlannerState & { formulaGrowth: number; formulaUp: number; limit?: number };

/** Every place's planner state, with the growth target that asks it for its part of the company's extra. */
const done = new WeakMap<PlannerState, { places: Places; states: Record<string, Place> }>();
function allStates(m: PlannerModel, places: Places): Record<string, Place> {
  const hit = done.get(m.state);
  if (hit?.places === places) return hit.states;
  const year = { ...m.state, qsel: QS, period: "both" };
  const fr = frame(year.inp), p = activePeriod(fr, year), eff = { days: p.days, weekdays: Math.max(0, p.weekdays - p.slow) };
  const pl = planOf(year.inp, fr, year.baseline, year), gap = Math.max(0, pl.pTarget - pl.base);
  const states = Object.keys(places).map(place => [place, stateOf(m.state, places, place) as Place] as const);
  shareNewBusiness(m, states.map(([, s]) => s), eff);
  const levers = states.map(([, s]) => sum(leversOf(m, s, eff))), covered = levers.reduce((a, b) => a + b, 0);
  const own = states.map(([, s]) => planOf(s.inp, frame(s.inp), s.baseline, { ...s, qsel: QS, period: "both" }));
  // no lever switched on: fall back to the share of revenue
  const formula = states.map(([place], i) => gap * (covered > 0 ? levers[i] / covered : sharesOf(places)[place].rev));
  // the least each place can be asked for: what it made in the same period last year, and never less than this year's pace
  const floor = states.map(([, s], i) => Math.max(0, planOf({ ...s.inp, growth: -100 }, frame(s.inp), s.baseline, { ...s, qsel: QS, period: "both" }).pTarget - own[i].base));
  const { extra, limit } = applyEdits(states.map(([place]) => place), formula, own.map(o => o.base), floor, m.state.stateUp ?? {});
  states.forEach(([place, s], i) => {
    const { base, baseFull } = own[i], growth = (x: number) => (gap > 0 && baseFull > 0 ? ((base + x) / baseFull - 1) * 100 : s.inp.growth);
    s.formulaGrowth = growth(formula[i]);
    s.formulaUp = base > 0 ? (formula[i] / base) * 100 : 0;
    s.limit = limit[place];
    s.inp.growth = growth(extra[i]);
  });
  const out = Object.fromEntries(states);
  done.set(m.state, { places, states: out });
  return out;
}

/** Every place's start, target, extra and levers for the quarters picked in the company plan. */
export function splitPlan(m: PlannerModel, places: Places): Record<string, SplitRow> {
  return Object.fromEntries(Object.entries(allStates(m, places)).map(([place, s]) => {
    const fr = frame(s.inp), p = activePeriod(fr, s), pl = planOf(s.inp, fr, s.baseline, s);
    const unmoved = { ...s.inp, growth: s.formulaGrowth }, moved = pl.pTarget - planOf(unmoved, frame(unmoved), s.baseline, s).pTarget;
    const levers = leversOf(m, s, { days: p.days, weekdays: Math.max(0, p.weekdays - p.slow) }), extra = pl.pTarget - pl.base;
    return [place, { start: pl.base, target: pl.pTarget, extra, ...levers, open: extra - sum(levers) - moved, moved, formulaUp: s.formulaUp, limit: s.limit }];
  }));
}

/** The planner for one place, for the page's tree. Changing it does not change the company plan. */
export function stateModel(m: PlannerModel, places: Places, place: string): PlannerModel {
  const s = new PlannerModel({});
  s.setState(structuredClone(allStates(m, places)[place]));
  return s;
}

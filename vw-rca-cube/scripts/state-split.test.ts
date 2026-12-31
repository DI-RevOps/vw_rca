// The split of the company plan across states (src/lib/stateSplit.ts): everything adds up, and a state's tree gives its row.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STATES } from "../analytics/geoKey.ts";
import type { PlaceMix } from "../analytics/growthStates.ts";
import { mergePlanData } from "../src/lib/growthPlanData.ts";
import { PlannerModel, PRODUCTS, evaluate } from "../src/lib/growthPlanner.ts";
import { splitPlan, stateModel } from "../src/lib/stateSplit.ts";

const names = [...STATES, "other", "intl"];
// volumes that differ by place and by product, so no lever has the same shares as another
const places: Record<string, PlaceMix> = Object.fromEntries(names.map((p, i) => [p, {
  rev: 1e6 + i * 5e4, bundleOrders: 10 + i, signups: 1000 + (i % 7) * 100, o1: 300 + (i % 5) * 10, o2: 90 + (i % 4), o3: 30 + (i % 3),
  fam: Object.fromEntries(PRODUCTS.map((x, k) => [x.key, { alone: ((i * 7 + k) % 11) + 1, bundled: ((i * 3 + k) % 5) + 1 }])),
  combos: { c1: 1 + (i % 3) },
}]));
const company = () => { const m = new PlannerModel({}); m.applyInputs(mergePlanData(null).inp); m.solveTo(0.99); return m; };
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-9), `${what}: ${a} != ${b}`);
const total = (rows: Record<string, any>, k: string) => Object.values(rows).reduce((t, r) => t + r[k], 0);

const cases: Array<[string, (m: PlannerModel) => void]> = [
  ["full year", () => {}],
  ["one quarter", m => { m.syncPlan({ qsel: ["q4"] }); m.solveTo(0.99); }],
  ["after sliders, a family off and a lever off", m => {
    m.setState(s => ({ su: { ...s.su, gut: 55, hz: 3 }, bu: { ...s.bu, ttox: 40 }, f: { o1: 5, o2: 12, o3: 1 }, pon: { ...s.pon, neural: false }, on: { ...s.on, bundle: false } }));
  }],
];
for (const [name, change] of cases) {
  test(`${name}: the places add up to the company on every figure`, () => {
    const m = company(); change(m);
    const e = evaluate(m), on = m.state.on, rows = splitPlan(m, places);
    assert.equal(Object.keys(rows).length, 53);
    near(total(rows, "start"), e.pl.base, "start");
    near(total(rows, "target"), e.pl.pTarget, "target");
    near(total(rows, "extra"), e.gap, "extra");
    for (const k of ["bundle", "products", "funnel"] as const) near(total(rows, k), on[k] ? e.out[k].rev : 0, k);
  });

  test(`${name}: a state's own tree shows the figures of its row, and its products add up`, () => {
    const m = company(); change(m);
    const rows = splitPlan(m, places), before = JSON.stringify(m.state), byFam: Record<string, number> = {};
    for (const p of names) {
      const s = stateModel(m, places, p), e = evaluate(s);
      near(e.pl.base, rows[p].start, `${p} start`); near(e.gap, rows[p].extra, `${p} extra`);
      for (const k of ["bundle", "products", "funnel"] as const) near(s.state.on[k] ? e.out[k].rev : 0, rows[p][k], `${p} ${k}`);
      for (const x of e.out.products.fam) byFam[x.key] = (byFam[x.key] ?? 0) + x.sExtra + x.bExtra;
    }
    for (const x of evaluate(m).out.products.fam) near(byFam[x.key], x.sExtra + x.bExtra, x.key);
    assert.equal(JSON.stringify(m.state), before, "the company plan must not change");
  });
}

test("the rule: a state gets its share of each lever's dollars", () => {
  const m = company(), e = evaluate(m), rows = splitPlan(m, places);
  const o1 = names.reduce((t, p) => t + places[p].o1, 0);
  m.setState({ f: { o1: 10, o2: 0, o3: 0 }, med: { o1: 500, o2: 0, o3: 0 } });
  const only = splitPlan(m, places), all = evaluate(m).out.funnel.rev;
  near(only.TX.funnel, (all * places.TX.o1) / o1, "TX new business");
  assert.ok(e.gap > 0 && rows.TX.extra > 0);
});

test("New York grows only on Gut standalone and new business; the other states take the rest", () => {
  const m = company(), ny = evaluate(stateModel(m, places, "NY"));
  const grown = ny.out.products.fam.filter((x: any) => x.sExtra + x.bExtra > 0).map((x: any) => x.key);
  assert.deepEqual(grown, ["gut"]);
  assert.equal(ny.out.bundle.rev, 0); assert.ok(ny.out.funnel.rev > 0);
});

test("trying sliders in a state leaves the company alone", () => {
  const m = company(), before = JSON.stringify(m.state), s = stateModel(m, places, "CA");
  s.setAllSU(80); s.setF("o1", 90); s.togglePon("gut"); s.toggle("bundle");
  assert.equal(JSON.stringify(m.state), before);
});

test("a state with no volume at all gives zeros, not errors", () => {
  const empty: PlaceMix = { rev: 0, bundleOrders: 0, signups: 0, o1: 0, o2: 0, o3: 0, fam: {}, combos: {} };
  const r = splitPlan(company(), { ...places, WY: empty }).WY;
  for (const v of Object.values(r)) assert.equal(Math.abs((v as number | undefined) ?? 0), 0);
});

test("a state already converting everyone cannot convert more: the others take its part, so nothing is lost", () => {
  const m = company(), at = { ...places, WY: { ...places.WY, signups: 2, o1: 10, o2: 0, o3: 0 } }, e = evaluate(m), rows = splitPlan(m, at);
  assert.ok(Math.abs(rows.WY.funnel) < 1);
  near(total(rows, "funnel"), e.out.funnel.rev, "new business");
  near(total(rows, "extra"), e.gap, "extra");
});

const US = STATES as string[];
const usExtra = (rows: Record<string, any>) => US.reduce((t, c) => t + rows[c].extra, 0);
const upOf = (r: any) => (r.extra / r.start) * 100;
const set = (m: PlannerModel, stateUp: Record<string, number>) => m.setState({ stateUp });

test("a state raised by hand gets exactly that increase, and the other states give it up", () => {
  const m = company(), was = splitPlan(m, places);
  set(m, { CA: was.CA.formulaUp + 10 });
  const now = splitPlan(m, places);
  near(upOf(now.CA), was.CA.formulaUp + 10, "CA increase");
  near(now.CA.moved, was.CA.start * 0.1, "CA moved");
  near(total(now, "extra"), total(was, "extra"), "company extra");
  near(usExtra(now), usExtra(was), "US extra");
  for (const p of ["NY", "other", "intl"]) near(now[p].extra, was[p].extra, `${p} unmoved`);
  near(total(now, "moved"), 0, "moves cancel");
  // the others give in proportion to their own extra
  near(now.TX.extra / was.TX.extra, now.FL.extra / was.FL.extra, "same cut");
  assert.ok(now.TX.moved < 0);
  // lever dollars are not touched: the move shows on its own line
  for (const k of ["bundle", "products", "funnel"] as const) near(now.TX[k], was.TX[k], `TX ${k}`);
  for (const p of names) near(now[p].bundle + now[p].products + now[p].funnel + now[p].open + now[p].moved, now[p].extra, `${p} parts`);
});

test("a state lowered by hand is picked up by the others, and New York can be set by hand", () => {
  const m = company(), was = splitPlan(m, places);
  set(m, { TX: 0, NY: was.NY.formulaUp + 5 });
  const now = splitPlan(m, places);
  // the lowest a state can go is what it made in the same period last year, and the page is told
  near(upOf(now.TX), now.TX.limit!, "TX at its floor");
  assert.ok(now.TX.limit! > 0 && now.TX.extra < was.TX.extra * 0.2);
  near(upOf(now.NY), was.NY.formulaUp + 5, "NY increase");
  near(usExtra(now), usExtra(was), "US extra");
});

test("with a state set by hand: every quarter still adds up and each tree shows its row", () => {
  const m = company(); set(m, { CA: 40, TX: 5 });
  for (const qsel of [["q"], ["q4"], ["q", "q2", "q3", "q4"]]) {
    m.syncPlan({ qsel });
    const e = evaluate(m), rows = splitPlan(m, places);
    near(total(rows, "target"), e.pl.pTarget, `${qsel} target`);
    near(total(rows, "moved"), 0, `${qsel} moved`);
    for (const p of ["CA", "TX", "FL", "NY"]) near(evaluate(stateModel(m, places, p)).gap, rows[p].extra, `${qsel} ${p} tree`);
  }
});

test("a hand-set state does not move when a company lever moves; the others do", () => {
  const m = company(); set(m, { CA: 30 });
  const was = splitPlan(m, places);
  m.setState(s => ({ su: { ...s.su, gut: s.su.gut + 40 } }));
  const now = splitPlan(m, places);
  near(now.CA.extra, was.CA.extra, "CA holds");
  assert.ok(Math.abs(now.TX.extra - was.TX.extra) > 1);
  near(total(now, "extra"), total(was, "extra"), "company extra");
});

test("asking more than the others can give is cut to the highest possible, and said", () => {
  const m = company(), was = splitPlan(m, places);
  set(m, { CA: 100000 });
  const now = splitPlan(m, places);
  assert.ok(now.CA.limit! < 100000);
  near(upOf(now.CA), now.CA.limit!, "CA at the limit");
  set(m, { TX: 0 });
  near(now.TX.extra, splitPlan(m, places).TX.extra, "others give down to their floor");
  near(usExtra(now), usExtra(was), "US extra");
  assert.equal(was.CA.limit, undefined);
});

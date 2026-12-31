import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULTS, LAUNCH, PRODUCTS, PlannerModel, activePeriod, cleanInputs, evaluate, frame, planOf, qnaFor } from "../src/lib/growthPlanner";

const ref = JSON.parse(readFileSync(new URL("./fixtures/growth-planner-ref.json", import.meta.url), "utf8"));
const near = (a: number, b: number, m: string) => assert.ok(Math.abs(a - b) <= 0.01, `${m}: ${a} vs ${b}`);

/** Same set-up as scripts/build-planner-core.mjs: inputs, levers all at the plan rate, then optionally Solve. */
function model(patch: Record<string, any>, qsel = ["q", "q2", "q3", "q4"], baseline: "runrate" | "comp" = "runrate", solved = false) {
  const m = new PlannerModel({});
  const inp = { ...DEFAULTS, ...patch };
  m.applyInputs(inp);
  m.state = { ...m.state, inp, period: "both", qsel, baseline };
  const d = planOf(inp, frame(inp), baseline, m.state).ratio * 100;
  const su: Record<string, number> = {}, bu: Record<string, number> = {};
  for (const k of Object.keys(m.state.su)) { su[k] = d; bu[k] = d; }
  m.state = { ...m.state, u: { bundle: d, products: d }, f: { o1: d, o2: d, o3: d }, su, bu };
  // the design file solves on its own order values; the page solves on the plan's (growth-quarters.test.ts)
  if (solved) { m.setState({ med: { o1: 550, o2: 800, o3: 800 } }); m.solveTo(0.99); }
  return m;
}

for (const c of ref.cases) {
  test(`parity: ${c.name}`, () => {
    const m = model(c.inp, c.qsel, c.baseline, c.solved);
    const e = evaluate(m);
    near(e.pl.pTarget, c.out.target, "target");
    near(e.pl.base, c.out.base, "base");
    near(e.gap, c.out.gap, "gap");
    near(e.out.bundle.rev, c.out.bundleRev, "bundle");
    near(e.out.products.rev, c.out.productsRev, "products");
    near(e.out.funnel.rev, c.out.funnelRev, "funnel");
    for (const f of e.out.products.fam) if (c.out.famContrib[f.key] != null) near(f.contribRev, c.out.famContrib[f.key], "fam " + f.key);
    const q = qnaFor(m.state.inp);
    for (const [k, v] of Object.entries(c.out.qna)) near(q[k] as number, v as number, "qna " + k);
  });
}

test("cleanInputs fills missing keys", () => {
  const x = cleanInputs({ growth: 5 });
  assert.equal(x.growth, 5);
  assert.equal(x.price1, DEFAULTS.price1);
});

test("Non Zoomer and Tick Borne are standalone-only cards, empty until data fills them, and stay out of the bundle-mix questions", () => {
  assert.equal(DEFAULTS.fb_nonzoomer, 0);
  assert.equal(DEFAULTS.fb_tickborne, 0);
  const ann = { planYear: 2027, baseYear: 2026, annualise: true, asOf: "2026-12-20", achieved: 108e6, growth: 20 };
  const filled = { ...ann, fb_nonzoomer: 300, fv_nonzoomer: 350, fb_tickborne: 20, fv_tickborne: 1000 };
  const without = model(ann, undefined, "runrate", true), with_ = model(filled, undefined, "runrate", true);
  const nz = evaluate(with_).out.products.fam.find((f: any) => f.key === "nonzoomer");
  assert.ok(nz.contribRev > 0 && !nz.hasBundled);
  assert.ok(with_.state.su.gut < without.state.su.gut, "the other families carry less");
  const a = qnaFor(without.state.inp), b = qnaFor(with_.state.inp);
  for (const k of ["avgStand", "pointValue", "ordersStand"]) near(b[k] as number, a[k] as number, k);
});

test("the plan carries 15 families, 5 baselines, 2 other lines and 2 January 2027 launches", () => {
  assert.equal(PRODUCTS.length, 24);
  assert.deepEqual(PRODUCTS.filter(p => LAUNCH(p.key)).map(p => p.key), ["gutorig", "toxorig"]);
  assert.equal(PRODUCTS.filter(p => /base$/.test(p.key)).length, 5);
});

test("Solve delivers the launches in full first, so the other families carry less", () => {
  const ann = { planYear: 2027, baseYear: 2026, annualise: true, asOf: "2026-12-20", achieved: 108e6, growth: 20 };
  const m = model(ann, undefined, "runrate", true);
  assert.equal(m.state.su.gutorig, 100);
  assert.equal(m.state.su.toxorig, 100);
  const e = evaluate(m);
  const launch = e.out.products.fam.filter((f: any) => LAUNCH(f.key)).reduce((t: number, f: any) => t + f.contribRev, 0);
  assert.ok(launch > 0);
  const covered = e.out.bundle.rev + e.out.products.rev + e.out.funnel.rev;
  assert.ok(Math.abs(covered / e.gap - 0.99) < 0.005, `covered ${covered / e.gap}`);
  // standalone engine still lands on its 47% of the gap, launches included
  assert.ok(Math.abs(e.out.products.rev / e.gap - 0.47) < 0.005);
});

test("setInput keeps the plan finite across a zero target and year changes; a zero-weekday period is not NaN", () => {
  const m = model({ planYear: 2027, baseYear: 2026, annualise: true, asOf: "2026-12-20", achieved: 108e6 });
  m.setInput("growth", 0);
  assert.ok(Number.isFinite(evaluate(m).gap));
  m.setInput("planYear", 2028);
  assert.equal(m.state.inp.baseYear, 2027);
  assert.ok(Number.isFinite(evaluate(m).pl.pTarget));
  assert.ok(Number.isFinite(activePeriod(frame(m.state.inp), m.state).days));
});

test("the view model renders for a solved plan without NaN", () => {
  const m = model({ planYear: 2027, baseYear: 2026, annualise: true, asOf: "2026-12-20", achieved: 108e6 }, undefined, "runrate", true);
  const v = m.renderVals();
  assert.equal(v.families.length, 24);
  assert.ok(v.families.filter((f: any) => f.groupStart).length === 4);
  assert.ok(!/NaN/.test(JSON.stringify(v, (_, x) => (typeof x === "function" ? undefined : x))));
});

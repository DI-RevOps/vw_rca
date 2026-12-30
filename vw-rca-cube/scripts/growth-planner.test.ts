import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULTS, cleanInputs, evaluate, initialState, applyInputs, solveTo, qnaFor, frame, setInput, syncPlan } from "../src/lib/growthPlanner";

const ref = JSON.parse(readFileSync(new URL("./fixtures/growth-planner-ref.json", import.meta.url), "utf8"));
const near = (a: number, b: number, m: string) => assert.ok(Math.abs(a - b) <= 0.01, `${m}: ${a} vs ${b}`);

for (const c of ref.cases) {
  test(`parity: ${c.name}`, () => {
    let s = initialState();
    s = applyInputs(s, { ...DEFAULTS, ...c.inp });
    s = syncPlan(s, { period: c.period, qsel: c.qsel, baseline: c.baseline });
    if (c.solved) s = solveTo(s, 0.99);
    const e = evaluate(s);
    near(e.pl.pTarget, c.out.target, "target");
    near(e.pl.base, c.out.base, "base");
    near(e.gap, c.out.gap, "gap");
    near(e.out.bundle.rev, c.out.bundleRev, "bundle");
    near(e.out.products.rev, c.out.productsRev, "products");
    near(e.out.funnel.rev, c.out.funnelRev, "funnel");
    for (const f of e.out.products.fam) if (c.out.famContrib[f.key] != null) near(f.contribRev, c.out.famContrib[f.key], "fam " + f.key);
    const q = qnaFor(s.inp);
    for (const [k, v] of Object.entries(c.out.qna)) near(q[k] as number, v as number, "qna " + k);
  });
}

test("cleanInputs fills missing keys", () => {
  const x = cleanInputs({ growth: 5 });
  assert.equal(x.growth, 5);
  assert.equal(x.price1, DEFAULTS.price1);
});

test("setInput keeps the plan finite across year changes and a zero-weekday period", () => {
  let s = applyInputs(initialState(), { ...DEFAULTS, planYear: 2027, baseYear: 2026, annualise: true, asOf: "2026-12-20", achieved: 108e6 });
  s = setInput(s, "growth", 0);
  const e = evaluate(s);
  assert.ok(Number.isFinite(e.gap) && Number.isFinite(e.out.products.rev));
  s = setInput(s, "planYear", 2028);
  assert.equal(s.inp.baseYear, 2027);
  assert.ok(Number.isFinite(evaluate(s).pl.pTarget));
  assert.ok(Number.isFinite(frame(s.inp).periods.both.days));
});

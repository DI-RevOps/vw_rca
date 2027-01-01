// What the plan asks of each lever, beside what was actually achieved.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mergePlanData } from "../src/lib/growthPlanData.ts";
import { PRODUCTS, LAUNCH, PlannerModel, evaluate } from "../src/lib/growthPlanner.ts";
import { requiredRates } from "../src/lib/requiredRates.ts";
import { RequiredRates } from "../src/pages/growthplan/RequiredRates.tsx";

// tsx compiles page components to React.createElement, which expects React in scope.
Object.assign(globalThis, { React });

const solved = () => { const m = new PlannerModel({}); m.applyInputs(mergePlanData(null).inp); m.solveTo(0.99); return m; };
const near = (a: number | null, b: number, what: string) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${what}: ${a} != ${b}`);
/** Last year at four fifths of this year's volume in every product: each grew 25%. */
const lastOf = (m: PlannerModel) => PRODUCTS.filter(p => !LAUNCH(p.key) && m.state.inp[`fb_${p.key}`] > 0)
  .map(p => ({ key: p.key, base: m.state.inp[`fb_${p.key}`] * 0.8, share: m.state.inp[`fs_${p.key}`] }));

test("bundled and standalone growth: actual from last year, needed from the levers", () => {
  const m = solved(), r = requiredRates(m, lastOf(m)), [bundles, standalone] = r.growth;
  near(bundles.actual, 0.25, "bundled actual");
  near(standalone.actual, 0.25, "standalone actual");
  near(bundles.needed, evaluate(m).out.bundle.derivedUp / 100, "bundled needed");
  assert.ok(standalone.needed > 0);
});

test("conversion: today's rate and the rate the plan needs, as the tree shows them", () => {
  const m = solved(), shown = evaluate(m).out.funnel.rows.slice(1).map((x: { sub: string }) => x.sub);
  const got = requiredRates(m, undefined).conversion.map(c => `${(c.actual! * 100).toFixed(1)}% → ${(c.needed * 100).toFixed(1)}%`);
  assert.deepEqual(got, shown);
});

test("each product: its own growth, a launch has none, and no history at all says so", () => {
  const m = solved(), r = requiredRates(m, lastOf(m));
  near(r.products.find(p => p.key === "gut")!.actual, 0.25, "gut");
  assert.equal(r.products.find(p => p.key === "gutorig")!.actual, null);
  assert.equal(requiredRates(m, undefined).growth[0].actual, null);
});

test("a lever switched off needs nothing", () => {
  const m = solved(); m.toggle("bundle");
  assert.equal(requiredRates(m, lastOf(m)).growth[0].needed, 0);
});

test("the page says when the plan asks for more than was achieved, or when last year is missing", () => {
  const m = solved(), html = (r: ReturnType<typeof requiredRates>) => renderToStaticMarkup(React.createElement(RequiredRates, { rates: r })).replace(/<[^>]+>/g, "|");
  const flat = PRODUCTS.filter(p => !LAUNCH(p.key)).map(p => ({ key: p.key, base: m.state.inp[`fb_${p.key}`], share: m.state.inp[`fs_${p.key}`] }));
  assert.match(html(requiredRates(m, flat)), /No growth this year/);
  assert.match(html(requiredRates(m, lastOf(m).map(f => ({ ...f, base: f.base * 1.2 })))), /× this year/);
  assert.match(html(requiredRates(m, undefined)), /last year’s orders are not available/i);
});

test("a product that barely existed a year ago is shown as ramping, not as a huge growth figure", () => {
  const m = solved(), last = lastOf(m).map(f => (f.key === "gut" ? { ...f, base: f.base / 100 } : f));
  const gut = requiredRates(m, last).products.find(p => p.key === "gut")!;
  assert.equal(gut.ramping, true);
  assert.equal(gut.actual, null);
  const h = renderToStaticMarkup(React.createElement(RequiredRates, { rates: requiredRates(m, last) })).replace(/<[^>]+>/g, "|");
  assert.match(h, /New or still ramping/);
});

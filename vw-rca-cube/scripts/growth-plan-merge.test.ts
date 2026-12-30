import assert from "node:assert/strict";
import { test } from "node:test";
import { editedInputs, mergePlanData, scenarioInputs } from "../src/lib/growthPlanData.ts";
import { DEFAULTS, PlannerModel, evaluate } from "../src/lib/growthPlanner.ts";

const modelOf = (inp: any) => { const m = new PlannerModel({}); m.applyInputs(inp); return m; };
import type { PlanData } from "../analytics/growthPlan.ts";

const data: PlanData = {
  asOf: "2026-12-28", window: { start: "2026-01-01", end: "2026-12-28", days: 362, weekdays: 258 },
  revenue: { achieved: 118e6, wdShare: 95.5 }, slowDays: 5, bundle: { orders: 30000, days: 362, aov: 820.456 },
  families: [{ key: "gut", base: 190.123, value: 540, share: 41.2 }, { key: "gutbase", base: 1.1, value: 500, share: 60 }, { key: "nope", base: 5, value: 1, share: 1 }, { key: "hz", base: 0, value: null, share: 0 }],
  combos: [{ key: "c1", wd: 17.5 }, { key: "c2", wd: 0 }], unmappedFamilies: [], missing: ["x"],
  funnel: { signups: 3000, o1: 900, o2: 280, o3: 150, days: 100, m1: 530.5, m2: null, m3: 560 },
};

test("measured inputs replace defaults and are marked as data; the rest stay default", () => {
  const m = mergePlanData(data);
  assert.equal(m.inp.planYear, 2027); assert.equal(m.inp.baseYear, 2026); assert.equal(m.inp.annualise, true); assert.equal(m.inp.growth, 20);
  assert.equal(m.inp.achieved, 118e6); assert.equal(m.source.achieved, "data");
  assert.equal(m.inp.fb_gut, 190.12); assert.equal(m.inp.fs_gut, 41.2); assert.equal(m.inp.fv_gut, 540);
  assert.equal(m.inp.fb_gutbase, 1.1); assert.equal(m.source.fb_gutbase, "data");
  assert.equal(m.inp.fb_gutorig, DEFAULTS.fb_gutorig); assert.equal(m.source.fb_gutorig, "default");
  assert.equal(m.inp.fb_hz, DEFAULTS.fb_hz); assert.equal(m.source.fb_hz, "default");
  assert.equal(m.inp.cw_c1, 17.5); assert.equal(m.source.cw_c2, "default");
  assert.equal(m.inp.m2, DEFAULTS.m2); assert.equal(m.source.m2, "default"); assert.equal(m.inp.m3, 560);
  assert.equal(m.source.price1, "default"); assert.equal(m.source.tier1, "default");
  assert.equal(m.inp.aov, 820.46);
});

test("no data keeps the planner's defaults and the plan still evaluates to finite numbers", () => {
  const m = mergePlanData(null);
  assert.equal(m.inp.growth, 20);
  const e = evaluate(modelOf(m.inp));
  assert.ok(Number.isFinite(e.gap) && e.gap >= 0);
  const e2 = evaluate(modelOf(mergePlanData(data).inp));
  assert.ok(Number.isFinite(e2.pl.pTarget) && e2.pl.pTarget > 118e6);
});

test("a saved plan keeps only hand edits (and the target), so measured figures follow the data", () => {
  const then = mergePlanData(data).inp;
  const saved = { inp: editedInputs({ ...then, price1: 900, fb_gutorig: 12 }, then), edits: true };
  assert.deepEqual(saved.inp, { growth: 20, price1: 900, fb_gutorig: 12 });
  const now = mergePlanData({ ...data, asOf: "2026-12-31", revenue: { achieved: 121e6, wdShare: 95 } });
  const inp = { ...now.inp, ...scenarioInputs(saved, now.source) };
  assert.equal(inp.achieved, 121e6); assert.equal(inp.asOf, "2026-12-31"); assert.equal(inp.price1, 900); assert.equal(inp.fb_gutorig, 12);
});

test("a plan saved before this fix (every input stored) does not override measured figures", () => {
  const now = mergePlanData(data);
  const old = { inp: { ...now.inp, achieved: 1, asOf: "2026-01-02", price1: 900 } };
  const inp = { ...now.inp, ...scenarioInputs(old, now.source) };
  assert.equal(inp.achieved, 118e6); assert.equal(inp.asOf, "2026-12-28"); assert.equal(inp.price1, 900);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanName, cleanScenario } from "../convex/growthPlan.ts";

test("cleanScenario keeps numbers, booleans and short strings, drops everything else", () => {
  const s = cleanScenario({ inp: { growth: 20, annualise: true, asOf: "2026-12-20", bad: { x: 1 }, nan: NaN, "bad key!": 1, big: "x".repeat(100) }, solved: true, period: "q", qsel: ["q", "zz", "q3"], baseline: "runrate", extra: 1 });
  assert.deepEqual(Object.keys(s.inp).sort(), ["annualise", "asOf", "big", "growth"]);
  assert.equal((s.inp.big as string).length, 20);
  assert.deepEqual(s.qsel, ["q", "q3"]);
  assert.equal(s.baseline, "runrate");
  assert.equal("extra" in s, false);
});

test("cleanScenario survives junk and cleanName trims", () => {
  assert.deepEqual(cleanScenario(null), { inp: {} });
  assert.deepEqual(cleanScenario("x"), { inp: {} });
  assert.equal(cleanName("  FY2027   plan  "), "FY2027 plan");
  assert.equal(cleanName("   "), "");
});

test("cleanScenario keeps the hand-edits marker", () => {
  assert.equal(cleanScenario({ inp: {}, edits: true }).edits, true);
  assert.equal(cleanScenario({ inp: {}, edits: "yes" }).edits, undefined);
});

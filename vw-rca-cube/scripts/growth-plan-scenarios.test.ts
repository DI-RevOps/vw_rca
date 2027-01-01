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

test("cleanScenario keeps lever settings and hand-set states, and nothing else in them", () => {
  const levers = { su: { gut: 55.5 }, bu: { ttox: 40 }, f: { o1: 5, o2: 6, o3: 7 }, u: { bundle: 1, products: 2 }, med: { o1: 550, o2: 800, o3: 800 }, on: { funnel: false }, pon: { neural: false } };
  const s = cleanScenario({ inp: {}, levers, states: { CA: 25, TX: 0 } });
  assert.deepEqual(s.levers, levers);
  assert.deepEqual(s.states, { CA: 25, TX: 0 });
  const junk = cleanScenario({ inp: {}, levers: { su: { gut: "a", "bad key!": 1, ok: 2 }, on: { funnel: 1 }, other: { x: 1 }, f: 3 }, states: { California: 5, CA: -1, TX: 900, FL: NaN, WA: 12 } });
  assert.deepEqual(junk.levers, { su: { ok: 2 } });
  assert.deepEqual(junk.states, { WA: 12 });
  assert.equal(cleanScenario({ inp: {}, levers: {}, states: {} }).states, undefined);
});

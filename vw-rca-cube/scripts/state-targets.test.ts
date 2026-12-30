import assert from "node:assert/strict";
import { test } from "node:test";
import { allocate, leversOf, stateTargets, type StateIn } from "../src/lib/stateTargets.ts";
import type { MarketCell } from "../analytics/marketUniverse.ts";

const st = (code: string, o: Partial<StateIn> = {}): StateIn => ({
  code, r25: 10e6, r26: 10e6, kept: 9.5e6, active: 200, active3: 120, dormant: { NP: 100 }, ...o,
});
const market: Record<string, Record<string, MarketCell>> = {
  CA: { NP: [20000, 10000, 100, 20], DC: [5000, 4000, 80, 40] }, TX: { NP: [20000, 10000, 200, 80], DC: [5000, 4000, 200, 120] },
  WA: { NP: [4000, 2000, 10, 2], DC: [1000, 800, 5, 1] }, NY: { NP: [30000, 20000, 40, 10], DC: [4000, 3600, 20, 8] }, WY: { NP: [300, 150, 2, 1] },
};
const states = [st("CA", { r25: 15e6, r26: 13e6, kept: 12e6 }), st("TX"), st("WA", { r25: 2.5e6, r26: 2.2e6, kept: 2e6, active: 240, active3: 110 }),
  st("NY", { r25: 3.1e6, r26: 3.3e6, kept: 3.1e6 }), st("WY", { r25: 0, r26: 0, kept: 0, active: 0, active3: 0, dormant: {} })];
const base = { states, market, year1: { NP: 4000, DC: 4000 }, deepenValue: 5000, usOther: 0.1e6, intl: 2e6, ny: { gutOnly: 80e3, gutShare: 0.28 } };
const run = (o: Record<string, any> = {}) => stateTargets({ ...base, baseFull: 31e6, target: 37.2e6, usPct: 94, mix: 50, nyRest: true, ...o } as any);
const sum = (r: ReturnType<typeof run>) => r.rows.reduce((t, x) => t + x.goal, 0) + r.usOther.goal + r.intl.goal;
const near = (a: number, b: number, m = "") => assert.ok(Math.abs(a - b) < 1, `${m} ${a} vs ${b}`);

test("goals add up to the target for any growth, US share, mix and New York setting", () => {
  for (const target of [31e6, 28e6, 33e6, 37.2e6, 50e6]) for (const usPct of [85, 94, 100]) for (const mix of [0, 50, 100]) for (const nyRest of [true, false])
    near(sum(run({ target, usPct, mix, nyRest })), target, `${target}/${usPct}/${mix}/${nyRest}`);
});

test("the US gets its share and the rest is international", () => {
  const r = run();
  near(r.usGoal, 37.2e6 * 0.94); near(r.intl.goal, 37.2e6 * 0.06);
});

test("every state's growth stays between the limits, except New York", () => {
  const r = run();
  for (const x of r.rows) if (x.code !== "NY" && x.base > 0) assert.ok(x.growth >= 0.08 - 1e-9 && x.growth <= 0.35 + 1e-9, `${x.code} ${x.growth}`);
});

test("more weight on potential moves growth toward states with more potential per dollar", () => {
  const g = (mix: number, c: string) => run({ mix }).rows.find(x => x.code === c)!.growth;
  assert.ok(g(100, "WA") >= g(0, "WA")); assert.ok(g(100, "TX") < g(0, "TX"));
});

test("New York grows on Gut Zoomer New York only; the other tests are carried flat, or removed and handed to other states", () => {
  const on = run(), off = run({ nyRest: false });
  const a = on.rows.find(x => x.code === "NY")!, b = off.rows.find(x => x.code === "NY")!;
  assert.equal(a.levers.keep, 0); assert.equal(a.levers.deepen, 0);
  near(a.goal - a.base, a.potential); assert.ok(a.growth < 0.08);
  near(a.goal - b.goal, a.atRisk); assert.ok(a.atRisk > 3e6);
  near(sum(on), sum(off));
});

test("levers: a state below the kept-spend benchmark has Keep dollars, credentials are ranked by Expand dollars, no-revenue states are safe", () => {
  const l = leversOf({ ...base, scale: 1 });
  assert.ok(l.CA.keep > 0); assert.equal(l.TX.keep, 0);
  assert.equal(l.TX.activate, 100 * 0.1 * 4000);
  assert.ok(l.WA.credentials.length > 0 && l.WA.credentials[0].dollars >= (l.WA.credentials[1]?.dollars ?? 0));
  assert.equal(l.WY.keep, 0); assert.ok(Number.isFinite(l.WY.expand));
  assert.equal(run().rows.find(x => x.code === "WY")!.goal, 0);
});

test("allocate: hits the total exactly with limits binding", () => {
  const u = allocate([{ base: 10, weight: 0 }, { base: 10, weight: 100 }, { base: 1, weight: 1 }], 4, 0.5);
  assert.ok(Math.abs(u.reduce((a, b) => a + b, 0) - 4) < 1e-6);
  assert.ok(u[1] <= 3.5 + 1e-9 && u[0] >= 0.76);
});

import test from "node:test";
import assert from "node:assert/strict";
import { baselineTotal, BASELINE_TOTAL } from "../src/lib/baselineTotal.ts";

const fam = (family: string, orders: number, expectedOrders = 0, baselineOrders = 0) =>
  ({ family, revenue: orders * 400, orders, expected: expectedOrders * 400, expectedOrders, baseline: baselineOrders * 400, baselineOrders, delta: 0, orderDelta: 0 });

test("total baseline: only Baseline families, orders add up, the Zoomers are left out", () => {
  const t = baselineTotal([fam("Gut Zoomer", 900, 800, 700), fam("Gut Baseline", 40), fam("Foundation Baseline", 60)], () => false)!;
  assert.equal(t.row.family, BASELINE_TOTAL);
  assert.equal(t.row.orders, 100);
  assert.deepEqual(t.families, ["Gut Baseline", "Foundation Baseline"]);
});

test("goal: new Baselines and Baselines with no baseline orders add to 'so far' but not to the goal", () => {
  const t = baselineTotal(
    [fam("Nutrient Baseline", 50, 40, 30), fam("Hormone Baseline", 30, 0, 0), fam("Cardio Baseline", 10, 5, 4)],
    f => f === "Cardio Baseline",
  )!;
  assert.equal(t.row.orders, 90);
  assert.equal(t.row.expectedOrders, 40);
  assert.deepEqual(t.goalFamilies, ["Nutrient Baseline"]);
  assert.deepEqual(t.noGoalFamilies, ["Hormone Baseline", "Cardio Baseline"]);
  assert.equal(t.row.orderDelta, 10);
});

test("no goal at all: orders only, no delta; none present: null", () => {
  const t = baselineTotal([fam("Gut Baseline", 12)], () => true)!;
  assert.equal(t.row.expectedOrders, 0);
  assert.equal(t.row.orderDelta, 0);
  assert.equal(baselineTotal([fam("Gut Zoomer", 5)], () => false), null);
});

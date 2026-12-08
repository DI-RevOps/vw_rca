import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTrend } from "../analytics/familyTrend.ts";

test("the overall series counts every order once; a pair of families counts the orders holding both", () => {
  const t = buildTrend(
    [
      { d: "2026-03-02", family: "Gut Zoomer", ord: 5, rev: 500 },
      { d: "2026-03-03", family: "Gut Zoomer, Nutrient Zoomer", ord: 2, rev: 400 },
      { d: "2026-03-04", family: "Baseline", ord: 10, rev: 1000 },
      { d: "2026-03-10", family: "Baseline", ord: 4, rev: 400 },
    ],
    "2026-03-02", "2026-03-15",
  );
  assert.deepEqual(t.total.wOrd, [17, 4]);
  // the two-family order is in both family series but once in the total
  assert.deepEqual(t.series["Gut Zoomer"].wOrd, [7, 0]);
  assert.deepEqual(t.series["Nutrient Zoomer"].wOrd, [2, 0]);
  assert.deepEqual(t.both["Gut Zoomer|Nutrient Zoomer"].wOrd, [2, 0]);
  // either family = 7 + 2 - 2
  const either = t.series["Gut Zoomer"].wOrd.map((v, i) => v + t.series["Nutrient Zoomer"].wOrd[i] - t.both["Gut Zoomer|Nutrient Zoomer"].wOrd[i]);
  assert.deepEqual(either, [7, 0]);
  assert.equal(t.total.mOrd[0], 21);
});

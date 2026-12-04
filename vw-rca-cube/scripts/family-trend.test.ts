import assert from "node:assert/strict";
import { test } from "node:test";
import { buckets, buildTrend } from "../analytics/familyTrend.ts";

test("weeks start on Monday; the first and the current week are partial", () => {
  const w = buckets("2026-01-01", "2026-01-20", "week");
  assert.deepEqual(w.map(b => b.k), ["2025-12-29", "2026-01-05", "2026-01-12", "2026-01-19"]);
  assert.equal(w[0].start, "2026-01-01");
  assert.equal(w[0].partial, true);
  assert.equal(w[1].partial, false);
  assert.equal(w[3].end, "2026-01-20");
  assert.equal(w[3].partial, true);
});

test("months cover the year so far, the current one partial", () => {
  const m = buckets("2026-01-01", "2026-03-10", "month");
  assert.deepEqual(m.map(b => b.k), ["2026-01-01", "2026-02-01", "2026-03-01"]);
  assert.deepEqual(m.map(b => b.partial), [false, false, true]);
});

test("an order with two families counts under each, revenue split evenly", () => {
  const t = buildTrend(
    [
      { d: "2026-01-06", family: "Gut Zoomer, Hormone Zoomer", ord: 2, rev: 200 },
      { d: "2026-01-07", family: "Gut Zoomer", ord: 1, rev: 50 },
      { d: "2025-12-31", family: "Gut Zoomer", ord: 9, rev: 9 },
    ],
    "2026-01-01",
    "2026-01-20",
  );
  assert.deepEqual(t.series["Gut Zoomer"].wOrd, [0, 3, 0, 0]);
  assert.equal(t.series["Gut Zoomer"].wRev[1], 150);
  assert.equal(t.series["Hormone Zoomer"].mOrd[0], 2);
  assert.equal(t.series["Hormone Zoomer"].mRev[0], 100);
});

test("ordered with: the top 2 other Zoomers on the same orders, counted once per order, non-Zoomers left out", () => {
  const t = buildTrend(
    [
      { d: "2026-01-06", family: "Gut Zoomer, Hormone Zoomer, Nutrient Baseline", ord: 4, rev: 0 },
      { d: "2026-01-13", family: "Gut Zoomer, Wheat Zoomer", ord: 3, rev: 0 },
      { d: "2026-01-14", family: "Gut Zoomer, Food Zoomer", ord: 1, rev: 0 },
      { d: "2026-01-15", family: "Gut Zoomer, Non Zoomer, Unmapped", ord: 5, rev: 0 },
      { d: "2026-01-15", family: "Gut Zoomer", ord: 7, rev: 0 },
    ],
    "2026-01-01",
    "2026-01-20",
  );
  const gz = t.withTop["Gut Zoomer"];
  assert.deepEqual(gz.map(x => x.family), ["Hormone Zoomer", "Wheat Zoomer"]);
  assert.equal(gz[0].orders, 4);
  assert.equal(gz[0].share, 4 / 20);
  assert.deepEqual(gz[0].wOrd, [0, 4, 0, 0]);
  assert.deepEqual(gz[1].wOrd, [0, 0, 3, 0]);
  assert.equal(gz[1].mOrd[0], 3);
  // A Baseline is not a Zoomer, so it is never an "ordered with" entry, but it gets its own list.
  assert.deepEqual(t.withTop["Nutrient Baseline"].map(x => x.family), ["Gut Zoomer", "Hormone Zoomer"]);
  assert.ok(!t.withTop["Hormone Zoomer"].some(x => x.family === "Nutrient Baseline"));
  // Each pair's weekly series adds up to its total.
  for (const f of Object.values(t.withTop).flat()) assert.equal(f.wOrd.reduce((a, b) => a + b, 0), f.orders);
});

test("a per-day series rides along, so the page can draw any selected period", () => {
  const t = buildTrend(
    [
      { d: "2026-01-06", family: "Gut Zoomer, Hormone Zoomer", ord: 2, rev: 0 },
      { d: "2026-01-07", family: "Gut Zoomer", ord: 1, rev: 0 },
    ],
    "2026-01-01",
    "2026-01-20",
  );
  assert.equal(t.days.length, 20);
  assert.equal(t.days[0], "2026-01-01");
  assert.equal(t.days[19], "2026-01-20");
  assert.equal(t.series["Gut Zoomer"].dOrd[5], 2);
  assert.equal(t.series["Gut Zoomer"].dOrd[6], 1);
  assert.equal(t.series["Gut Zoomer"].dOrd.reduce((a, b) => a + b, 0), t.series["Gut Zoomer"].wOrd.reduce((a, b) => a + b, 0));
  assert.equal(t.withTop["Gut Zoomer"][0].dOrd[5], 2);
});

// Offline checks for the family dialog's period handling (src/lib/trendPeriod.ts). No Cube, no Convex.
//   node --experimental-strip-types --test scripts/trend-period.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { bucketsOf, clipRange, grainsFor, periodRange, sumInto } from "../src/lib/trendPeriod.ts";

test("page period ids become date ranges", () => {
  assert.deepEqual(periodRange("w:2026-11-30"), { start: "2026-11-30", end: "2026-12-06" });
  assert.deepEqual(periodRange("m:2026-02"), { start: "2026-02-01", end: "2026-02-28" });
  assert.deepEqual(periodRange("q:2026-Q3"), { start: "2026-07-01", end: "2026-09-30" });
  assert.deepEqual(periodRange("q:2026-Q4"), { start: "2026-10-01", end: "2026-12-31" });
  assert.deepEqual(periodRange("d:2026-12-01"), { start: "2026-12-01", end: "2026-12-01" });
  assert.equal(periodRange("all"), null);
  assert.equal(periodRange(undefined), null);
  assert.equal(periodRange("m:oops"), null);
});

test("a period is cut to the data it can have (today is the data's last day)", () => {
  assert.deepEqual(clipRange({ start: "2026-12-01", end: "2026-12-31" }, "2026-01-01", "2026-12-04"), { start: "2026-12-01", end: "2026-12-04" });
  assert.deepEqual(clipRange({ start: "2025-12-01", end: "2026-01-05" }, "2026-01-01", "2026-12-04"), { start: "2026-01-01", end: "2026-01-05" });
  assert.equal(clipRange({ start: "2026-12-10", end: "2026-12-31" }, "2026-01-01", "2026-12-04"), null);
});

test("daily buckets: only the data's last day is open", () => {
  const b = bucketsOf("2026-12-01", "2026-12-04", "day", "2026-12-04");
  assert.deepEqual(b.map(x => x.k), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  assert.deepEqual(b.map(x => x.partial), [false, false, false, true]);
});

test("weekly buckets of a month are partial at the edges, monthly buckets of a quarter are whole", () => {
  const w = bucketsOf("2026-11-01", "2026-11-30", "week");
  assert.equal(w[0].k, "2026-10-26");
  assert.equal(w[0].start, "2026-11-01");
  assert.equal(w[0].partial, true);
  assert.equal(w[1].partial, false);
  const m = bucketsOf("2026-07-01", "2026-09-30", "month");
  assert.deepEqual(m.map(x => [x.k, x.partial]), [["2026-07-01", false], ["2026-08-01", false], ["2026-09-01", false]]);
});

test("a per-day series sums into the buckets of the period and ignores days outside it", () => {
  const days = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-08"];
  const vals = [100, 1, 2, 3, 100];
  const b = bucketsOf("2026-11-30", "2026-12-06", "week");
  assert.deepEqual(sumInto(days, vals, b), [6]);
  const d = bucketsOf("2026-11-30", "2026-12-02", "day");
  assert.deepEqual(sumInto(days, vals, d), [1, 2, 3]);
});

test("short periods read daily, long ones weekly", () => {
  assert.deepEqual(grainsFor(7), { options: ["day", "week"], first: "day" });
  assert.deepEqual(grainsFor(30), { options: ["day", "week"], first: "day" });
  assert.deepEqual(grainsFor(92), { options: ["week", "month"], first: "week" });
});

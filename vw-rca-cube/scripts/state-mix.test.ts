import { test } from "node:test";
import assert from "node:assert/strict";
import { foldMix, isBaselineFamily, isMixFamily } from "../analytics/stateMix";

const split = (raw: string) => raw.split(",").map(s => s.trim()).filter(Boolean);
const clinics = new Map([
  ["1", { state: "TX", cohort: "retained_top20" }],
  ["2", { state: "TX", cohort: "retained_rest" }],
  ["3", { state: "CA", cohort: "retained_top20" }],
]);

test("an order counts once under every Zoomer or Baseline family on it, by state and cohort", () => {
  const out = foldMix(
    [
      { clinic: "1", family: "Gut Zoomer, Nutrient Baseline", orders: 3 },
      { clinic: "2", family: "Gut Zoomer", orders: 2 },
      { clinic: "3", family: "Foundation Baseline", orders: 1 },
    ],
    clinics,
    split,
  );
  assert.equal(out.TX["Gut Zoomer"].retained_top20, 3);
  assert.equal(out.TX["Gut Zoomer"].retained_rest, 2);
  assert.equal(out.TX["Nutrient Baseline"].retained_top20, 3);
  assert.equal(out.CA["Foundation Baseline"].retained_top20, 1);
});

test("other families, unknown clinics and empty rows are left out", () => {
  const out = foldMix(
    [
      { clinic: "1", family: "Food Sensitivity Panel", orders: 4 },
      { clinic: "99", family: "Gut Zoomer", orders: 4 },
      { clinic: "1", family: "Gut Zoomer", orders: 0 },
    ],
    clinics,
    split,
  );
  assert.deepEqual(out, {});
});

test("family classes", () => {
  assert.equal(isMixFamily("Toxin Zoomer"), true);
  assert.equal(isMixFamily("Hormone Baseline"), true);
  assert.equal(isMixFamily("Unmapped"), false);
  assert.equal(isMixFamily("Non Zoomer"), false);
  assert.equal(isBaselineFamily("Cardio Baseline"), true);
  assert.equal(isBaselineFamily("Gut Zoomer"), false);
});

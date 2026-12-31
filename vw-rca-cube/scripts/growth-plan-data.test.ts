import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlanData, familyKeyOf, planSlowDays, planWindow, type FamRow } from "../analytics/growthPlan";

test("familyKeyOf maps Cube family names to the planner's 15 keys", () => {
  const cases: Array<[string, string | null]> = [
    ["Gut Zoomer", "gut"], ["Total Tox", "ttox"], ["Toxin Zoomer", "toxin"], ["Nutrient Zoomer", "nutrient"], ["Hormone Zoomer", "hz"],
    ["Foundation Zoomer", "fz"], ["Neural Zoomer", "neural"], ["Neural Zoomer (DBS)", "neuraldbs"], ["Food Zoomer", "food"],
    ["Food Zoomer DBS", "fooddbs"], ["Food Bundle", "foodbundle"], ["Food Bundle DBS", "foodbundledbs"], ["Cardio Zoomer", "cardio"],
    ["Immune Zoomer", "immune"], ["Gut Baseline", "gutbase"], ["Hormone Baseline", "hzbase"], ["Foundation Baseline", "fzbase"], ["Nutrient Baseline", "nutbase"], ["Cardio Baseline", "cardiobase"], ["Gut Zoomer NY", "gut"], ["Cellular Zoomer", "cellular"], ["Wellness Panel", null],
  ];
  for (const [name, key] of cases) assert.equal(familyKeyOf(name), key, name);
});

const days = [
  { d: "2026-03-02", rev: 1000 }, { d: "2026-03-03", rev: 1000 }, { d: "2026-03-07", rev: 500 }, // Mon, Tue, Sat
];
const fams: FamRow[] = [
  { fam: "Gut Zoomer", n: 60, rev: 30000, bord: 0, brev: 0 },
  { fam: "Gut Zoomer, Total Tox", n: 20, rev: 19000, bord: 20, brev: 19000 },
  { fam: "Total Tox", n: 10, rev: 5500, bord: 10, brev: 5500 },
  { fam: "Mystery Panel", n: 4, rev: 400, bord: 0, brev: 0 },
];

test("buildPlanData: revenue, weekday share, per-weekday orders, bundled share, own-bundle products, combos", () => {
  const p = buildPlanData({ start: "2026-03-02", end: "2026-03-08", planYear: 2027, days, fams, funnel: null });
  assert.equal(p.window.days, 7);
  assert.equal(p.window.weekdays, 5);
  assert.equal(p.revenue.achieved, 2500);
  assert.equal(p.revenue.wdShare, 80);
  const gut = p.families.find(f => f.key === "gut")!;
  assert.equal(gut.base, 80 / 5);
  assert.equal(gut.share, 25); // 20 of 80 orders sit in a multi-family order
  assert.equal(gut.value, 500); // single-family orders only
  const ttox = p.families.find(f => f.key === "ttox")!;
  assert.equal(ttox.share, 100); // own-bundle product
  assert.equal(p.combos.find(c => c.key === "c1")!.wd, 20 / 5);
  assert.equal(p.bundle!.orders, 30);
  assert.equal(p.bundle!.days, 7);
  assert.deepEqual(p.unmappedFamilies, ["Mystery Panel"]);
  assert.ok(!p.missing.some(m => m.includes("Mystery Panel"))); // listed on the page, not a missing input
  assert.ok(p.missing.includes("New-clinic funnel"));
});

test("buildPlanData: funnel medians, and empty inputs never produce NaN", () => {
  const f = buildPlanData({ start: "2026-03-02", end: "2026-03-08", planYear: 2027, days, fams: [], funnel: { signups: 10, o1: 4, o2: 2, o3: 1, days: 7, r1: [500, 600, 700], r2: [800, 900], r3: [] } });
  assert.deepEqual([f.funnel!.m1, f.funnel!.m2, f.funnel!.m3], [600, 850, null]);
  const e = buildPlanData({ start: "2026-01-01", end: "2026-01-01", planYear: 2027, days: [], fams: [], funnel: null });
  assert.equal(e.revenue.wdShare, 0);
  assert.equal(e.bundle, null);
  assert.ok(Number.isFinite(e.window.weekdays));
  assert.ok(e.missing.includes("Product family orders") && e.missing.includes("Bundle orders"));
});

test("planSlowDays counts weekday holidays, or null when the table does not cover the year", () => {
  assert.equal(planSlowDays(1999), null);
  assert.equal(planSlowDays(2027), 6); // closed weekdays only: not MLK-type days that run normally, not part-days

});

test("planWindow stays on the 2026 base year after the calendar rolls over", () => {
  assert.deepEqual(planWindow("2026-12-30", "2026-12-29"), { start: "2026-01-01", end: "2026-12-29", planYear: 2027 });
  assert.deepEqual(planWindow("2027-01-01", "2026-12-31"), { start: "2026-01-01", end: "2026-12-31", planYear: 2027 });
  assert.deepEqual(planWindow("2027-03-15", "2027-03-14"), { start: "2026-01-01", end: "2026-12-31", planYear: 2027 });
});

test("orders with no planner family get a Non Zoomer or Tick Borne card; add-ons on a zoomer order change nothing", () => {
  const p = buildPlanData({ start: "2026-03-02", end: "2026-03-08", planYear: 2027, days, funnel: null, fams: [
    { fam: "Non Zoomer", n: 50, rev: 17500, bord: 0, brev: 0 },
    { fam: "Tick Borne", n: 5, rev: 5000, bord: 0, brev: 0 },
    { fam: "Non Zoomer, Tick Borne", n: 5, rev: 6000, bord: 0, brev: 0 },
    { fam: "Gut Zoomer, Non Zoomer", n: 10, rev: 7000, bord: 0, brev: 0 },
  ] });
  const of = (k: string) => p.families.find(f => f.key === k)!;
  assert.deepEqual(of("nonzoomer"), { key: "nonzoomer", base: 10, value: 350, share: 0 });
  assert.deepEqual(of("tickborne"), { key: "tickborne", base: 2, value: 1100, share: 0 });
  assert.deepEqual(of("gut"), { key: "gut", base: 2, value: 700, share: 0 });
  assert.deepEqual(p.unmappedFamilies, []);
});

test("last year's orders per weekday by product, from the same window a year earlier", () => {
  const last = { start: "2025-03-02", end: "2025-03-08", fams }; // Sun to Sat: 5 weekdays
  const p = buildPlanData({ start: "2026-03-02", end: "2026-03-08", planYear: 2027, days, fams, funnel: null, last });
  assert.deepEqual(p.lastFamilies, p.families.map(({ key, base, share }) => ({ key, base, share })));
  assert.equal(buildPlanData({ start: "2026-03-02", end: "2026-03-08", planYear: 2027, days, fams, funnel: null }).lastFamilies, undefined);
});

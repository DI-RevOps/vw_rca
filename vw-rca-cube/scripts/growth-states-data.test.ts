import assert from "node:assert/strict";
import { test } from "node:test";
import { buildStateData, type CustRow } from "../analytics/growthStates.ts";

const c = (id: string, state: string, n: number, rev: number, country = "US"): CustRow => ({ id, state, country, n, rev });
const args = {
  asOf: "2026-12-29",
  last: [c("1", "CA", 5, 1000), c("2", "CA", 1, 100), c("9", "CAN", 2, 400, "CA")],
  now: [c("1", "CA", 4, 800), c("3", "CA", 1, 200), c("4", "NY", 2, 300), c("5", "US_OTHER", 1, 50), c("9", "CAN", 2, 500, "CA"), c("6", "PR", 1, 10)],
  q4Last: [{ state: "CA", country: "US", rev: 400 }], q4Now: [{ state: "CA", country: "US", rev: 300 }],
  nyFams: [{ fam: "Gut Zoomer NY", n: 1, rev: 60 }, { fam: "Gut Zoomer, Total Tox", n: 1, rev: 100 }, { fam: "Non Zoomer", n: 2, rev: 140 }],
};

test("buildStateData: revenue lands once in a state, US without a state, or international", () => {
  const d = buildStateData(args);
  const ca = d.states.find(s => s.code === "CA")!;
  assert.equal(d.states.length, 51);
  assert.deepEqual([ca.r25, ca.r26, ca.kept, ca.active, ca.active3, ca.q4Last, ca.q4Now], [1100, 1000, 800, 2, 1, 400, 300]);
  assert.equal(ca.top5, 1);
  assert.equal(d.usOther, 60); assert.equal(d.intl.r26, 500); assert.equal(d.intl.r25, 400);
  assert.equal(d.states.reduce((t, s) => t + s.r26, 0) + d.usOther + d.intl.r26, args.now.reduce((t, r) => t + r.rev, 0));
});

test("buildStateData: a deeper provider's extra value, and New York's Gut share", () => {
  const d = buildStateData(args);
  assert.equal(d.deepenValue, 800 - (200 + 300 + 50 + 10) / 4); // US providers with 3-5 orders, less those with 1-2
  assert.deepEqual(d.ny, { gutOnly: 60, gutShare: 0.5 });
  const e = buildStateData({ ...args, last: [], now: [], q4Last: [], q4Now: [], nyFams: [] });
  assert.equal(e.deepenValue, 0); assert.equal(e.ny.gutShare, 0); assert.equal(e.states[0].top5, 0);
});

test("funnel counts outside the 50 states and DC are kept together as OTHER, so the totals lose nobody", async () => {
  const { funnelByState } = await import("../analytics/growthStates.ts");
  const row = (state: string, credential: string, reached: number) => ({ "state_funnel.state": state, "state_funnel.credential": credential, "state_funnel.reached": reached });
  const out = funnelByState([row("CA", "NP", 5), row("PR", "NP", 2), row("", "NP", 1), row("", "Unknown", 4)]);
  assert.equal(out.CA.NP.reached, 5);
  assert.equal(out.OTHER.NP.reached, 3);
  assert.equal(out.OTHER.Unknown.reached, 4);
});

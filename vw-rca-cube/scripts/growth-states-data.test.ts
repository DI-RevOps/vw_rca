import assert from "node:assert/strict";
import { test } from "node:test";
import { buildStateData, type CustRow } from "../analytics/growthStates.ts";

const c = (id: string, state: string, n: number, rev: number, country = "US"): CustRow => ({ id, state, country, n, rev });
const f = (state: string, fam: string, n: number, rev: number, bord = 0, country = "US") => ({ state, country, fam, n, rev, bord, brev: 0 });
const args = {
  asOf: "2026-12-29",
  last: [c("1", "CA", 5, 1000), c("2", "CA", 1, 100), c("9", "CAN", 2, 400, "CA")],
  now: [c("1", "CA", 4, 800), c("3", "CA", 1, 200), c("4", "NY", 2, 300), c("5", "US_OTHER", 1, 50), c("9", "CAN", 2, 500, "CA"), c("6", "PR", 1, 10)],
  q4Last: [{ state: "CA", country: "US", rev: 400 }], q4Now: [{ state: "CA", country: "US", rev: 300 }],
  fams: [f("CA", "Gut Zoomer", 3, 600), f("CA", "Gut Zoomer, Hormone Zoomer", 2, 400, 2), f("NY", "Gut Zoomer NY", 1, 60), f("NY", "Total Tox", 1, 240, 1), f("CAN", "Gut Zoomer", 2, 500, 0, "CA")],
  signups: [{ state: "CA", country: "US", n: 4 }, { state: "Texas", country: "US", n: 1 }, { state: "fl", country: "USA", n: 1 }, { state: "WA", country: "AU", n: 2 }, { state: "", country: "US", n: 1 }],
  newBiz: { CA: { o1: 2, o2: 1, o3: 0 }, other: { o1: 1, o2: 0, o3: 0 } },
};

test("every row lands in one place: a state, US without a state, or international", () => {
  const d = buildStateData(args), ca = d.states.find(s => s.code === "CA")!;
  assert.equal(d.states.length, 51); assert.equal(Object.keys(d.places).length, 53);
  assert.deepEqual([ca.r25, ca.r26, ca.kept, ca.n25, ca.n26, ca.active, ca.active3, ca.q4Last, ca.q4Now], [1100, 1000, 800, 6, 5, 2, 1, 400, 300]);
  assert.equal(d.places.other.rev, 60); assert.equal(d.places.intl.rev, 500);
  assert.equal(Object.values(d.places).reduce((t, p) => t + p.rev, 0), args.now.reduce((t, r) => t + r.rev, 0));
  assert.equal(d.nyGutOnly, 60);
});

test("sign-ups typed as names or in another country's 'WA' go to the right place, and none is lost", () => {
  const { places } = buildStateData(args);
  assert.deepEqual([places.CA.signups, places.TX.signups, places.FL.signups, places.WA.signups, places.intl.signups, places.other.signups], [4, 1, 1, 0, 2, 1]);
  assert.deepEqual([places.CA.o1, places.CA.o2, places.other.o1, places.TX.o1], [2, 1, 1, 0]);
});

test("a place's product orders are split into sold alone and in a bundle", () => {
  const { places } = buildStateData(args), g = places.CA.fam.gut;
  assert.ok(Math.abs(g.alone / g.bundled - 1.5) < 1e-9);
  assert.equal(places.CA.bundleOrders, 2); assert.ok(places.CA.combos.c2 > 0);
  assert.equal(places.NY.fam.ttox.alone, 0);
});

test("funnel counts outside the 50 states and DC are kept together as OTHER, so the totals lose nobody", async () => {
  const { funnelByState } = await import("../analytics/growthStates.ts");
  const row = (state: string, credential: string, reached: number) => ({ "state_funnel.state": state, "state_funnel.credential": credential, "state_funnel.reached": reached });
  const out = funnelByState([row("CA", "NP", 5), row("PR", "NP", 2), row("", "NP", 1), row("", "Unknown", 4)]);
  assert.equal(out.CA.NP.reached, 5);
  assert.equal(out.OTHER.NP.reached, 3);
  assert.equal(out.OTHER.Unknown.reached, 4);
});

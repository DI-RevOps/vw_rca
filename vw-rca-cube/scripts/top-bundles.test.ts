import test from "node:test";
import assert from "node:assert/strict";
import { topBundles } from "../analytics/familyTrend";

test("topBundles: ranks named bundles, drops Non Bundle and blanks, keeps per-day orders", () => {
  const days = ["2026-12-01", "2026-12-02"];
  const out = topBundles(
    [
      { d: "2026-12-01", family: "Total Tox", bundle: "Tox Duo", ord: 3 },
      { d: "2026-12-02", family: "Total Tox", bundle: "Tox Duo", ord: 2 },
      { d: "2026-12-02", family: "Total Tox", bundle: "Tox Solo", ord: 4 },
      { d: "2026-12-02", family: "Total Tox", bundle: "Non Bundle", ord: 99 },
      { d: "2026-12-02", family: "Total Tox", bundle: "", ord: 99 },
      { d: "2026-11-30", family: "Total Tox", bundle: "Old", ord: 99 },
    ],
    days,
  );
  assert.deepEqual(out["Total Tox"].map(b => b.name), ["Tox Duo", "Tox Solo"]);
  assert.deepEqual(out["Total Tox"][0].dOrd, [3, 2]);
});

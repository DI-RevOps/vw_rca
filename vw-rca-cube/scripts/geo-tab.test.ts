import assert from "node:assert/strict";
import { test } from "node:test";
import { inTab } from "../analytics/geo.ts";

test("a new clinic counts in a tab only once its first order is on or before the tab's last day", () => {
  assert.equal(inTab({ isNew: true, firstOrder: "2026-11-30" }, "2026-11-30"), true);
  assert.equal(inTab({ isNew: true, firstOrder: "2026-12-02" }, "2026-11-30"), false);
});

test("a clinic that is not new is never left out by the tab", () => {
  assert.equal(inTab({ isNew: false, firstOrder: "2026-12-02" }, "2026-11-30"), true);
  assert.equal(inTab({}, "2026-11-30"), true);
});

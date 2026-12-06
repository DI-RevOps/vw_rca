import assert from "node:assert/strict";
import { test } from "node:test";
import { foldTouches } from "../analytics/repTouches.ts";

const clinicOf = new Map([["h1", "10"], ["h2", "11"], ["h3", "12"], ["h9", "99"]]);
const repOf = new Map([["10", "Ann"], ["11", "Ann"], ["12", "Bo"]]);

test("calls and meetings count for the rep who owns the clinic, window and the baseline period apart", () => {
  const out = foldTouches(
    [
      { contact: "h1", type: "Call", n: 3, base: false },
      { contact: "h2", type: "Call", n: 2, base: false },
      { contact: "h2", type: "Meeting", n: 1, base: false },
      { contact: "h1", type: "Call", n: 5, base: true },
      { contact: "h3", type: "Meeting", n: 4, base: true },
    ],
    clinicOf,
    repOf,
  );
  assert.deepEqual(out.Ann, { calls: 5, meetings: 1, baseCalls: 5, baseMeetings: 0 });
  assert.deepEqual(out.Bo, { calls: 0, meetings: 0, baseCalls: 0, baseMeetings: 4 });
});

test("touches that reach no rep of the scope, other touch types and empty rows are left out", () => {
  const out = foldTouches(
    [
      { contact: "h9", type: "Call", n: 7, base: false }, // clinic outside the scope
      { contact: "nobody", type: "Call", n: 7, base: false }, // contact with no clinic
      { contact: "h1", type: "Note", n: 7, base: false },
      { contact: "h1", type: "Call", n: 0, base: false },
    ],
    clinicOf,
    repOf,
  );
  assert.deepEqual(out, {});
});

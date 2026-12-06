import assert from "node:assert/strict";
import { test } from "node:test";
import { foldTouches, precedingWindow } from "../analytics/repTouches.ts";

const clinicOf = new Map([["h1", "10"], ["h2", "11"], ["h3", "12"], ["h9", "99"]]);
const repOf = new Map([["10", "Ann"], ["11", "Ann"], ["12", "Bo"]]);

test("calls and meetings count for the rep who owns the clinic, window and the stretch before it apart", () => {
  const out = foldTouches(
    [
      { contact: "h1", type: "Call", n: 3, prev: false },
      { contact: "h2", type: "Call", n: 2, prev: false },
      { contact: "h2", type: "Meeting", n: 1, prev: false },
      { contact: "h1", type: "Call", n: 5, prev: true },
      { contact: "h3", type: "Meeting", n: 4, prev: true },
    ],
    clinicOf,
    repOf,
  );
  assert.deepEqual(out.Ann, { calls: 5, meetings: 1, prevCalls: 5, prevMeetings: 0 });
  assert.deepEqual(out.Bo, { calls: 0, meetings: 0, prevCalls: 0, prevMeetings: 4 });
});

test("touches that reach no rep of the scope, other touch types and empty rows are left out", () => {
  const out = foldTouches(
    [
      { contact: "h9", type: "Call", n: 7, prev: false }, // clinic outside the scope
      { contact: "nobody", type: "Call", n: 7, prev: false }, // contact with no clinic
      { contact: "h1", type: "Note", n: 7, prev: false },
      { contact: "h1", type: "Call", n: 0, prev: false },
    ],
    clinicOf,
    repOf,
  );
  assert.deepEqual(out, {});
});

test("the stretch before a window has the same number of business days and ends the day before it starts", () => {
  // Q3 2026: Jul 1 (Wed) to Sep 30 (Wed) = 66 weekdays.
  const w = precedingWindow("2026-07-01", "2026-09-30");
  assert.equal(w.bdays, 66);
  assert.equal(w.end, "2026-06-30");
  const weekdays = (a: string, b: string) => { let n = 0; for (let t = Date.parse(a); t <= Date.parse(b); t += 864e5) { const d = new Date(t).getUTCDay(); if (d >= 1 && d <= 5) n++; } return n; };
  assert.equal(weekdays(w.start, w.end), 66);
});

test("a window that starts on a Monday is preceded by a stretch that ends on the weekend and still holds the same weekdays", () => {
  const w = precedingWindow("2026-11-02", "2026-11-06"); // Mon-Fri, 5 weekdays
  assert.equal(w.bdays, 5);
  assert.equal(w.end, "2026-11-01");
  assert.equal(w.start, "2026-10-26"); // the Monday before
});

test("a single weekday is preceded by one weekday", () => {
  const w = precedingWindow("2026-11-04", "2026-11-04");
  assert.deepEqual(w, { start: "2026-11-03", end: "2026-11-03", bdays: 1 });
});

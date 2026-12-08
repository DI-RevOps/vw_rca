import assert from "node:assert/strict";
import { test } from "node:test";
import { foldActivity, heldKey } from "../analytics/repActivity.ts";

const clinicOf = new Map([["h1", "10"], ["h2", "11"], ["h9", "99"]]);
const repOf = new Map([["10", "Ann"], ["11", "Ann"]]);
const r = (o: Partial<Parameters<typeof foldActivity>[0][number]>) => ({ contact: "h1", type: "Meeting", category: "Sales Activity", activity: "", outcome: "", n: 1, ...o });

test("meetings split by outcome, sales apart from clinical, and fall-throughs are not counted as held", () => {
  const out = foldActivity(
    [
      r({ outcome: "COMPLETED", activity: "Meeting – Zoom", n: 3 }),
      r({ outcome: "SCHEDULED", activity: "Meeting – In Person (Scheduled)", n: 2 }),
      r({ outcome: "NO_SHOW", activity: "Meeting – Zoom", n: 4 }),
      r({ outcome: "CANCELED", n: 1 }),
      r({ category: "Clinical Activity", outcome: "COMPLETED", activity: "Meeting – Clinical consults", n: 5, contact: "h2" }),
    ],
    clinicOf, repOf,
  );
  assert.deepEqual(out.Ann.meetings.sales, { completed: 3, scheduled: 2, noShow: 4, rescheduled: 0, canceled: 1, other: 0 });
  assert.equal(out.Ann.meetings.clinical.completed, 5);
  assert.deepEqual(out.Ann.held, { zoom: 3, inPerson: 2, phone: 0, clinical: 5, unsaid: 0 });
});

test("calls split sales/clinical, campaign emails counted, touches without a rep or other types left out", () => {
  const out = foldActivity(
    [
      r({ type: "Call", n: 6 }),
      r({ type: "Call", category: "Clinical Activity", n: 2 }),
      r({ type: "EMAIL_CAMPAIGN", category: "Email Marketing", n: 7 }),
      r({ type: "Note", n: 9 }),
      r({ type: "Call", contact: "h9", n: 5 }),
      r({ type: "Call", contact: "nobody", n: 5 }),
    ],
    clinicOf, repOf,
  );
  assert.deepEqual(out.Ann.calls, { sales: 6, clinical: 2 });
  assert.equal(out.Ann.emails, 7);
  assert.deepEqual(Object.keys(out), ["Ann"]);
});

test("how a meeting was held comes from its activity type", () => {
  assert.equal(heldKey("Meeting – Zoom", "Sales Activity"), "zoom");
  assert.equal(heldKey("Meeting – In Person (Drop-In)", "Sales Activity"), "inPerson");
  assert.equal(heldKey("Meeting – Phone Call", "Sales Activity"), "phone");
  assert.equal(heldKey("Meeting - Clinical trainings", "Sales Activity"), "clinical");
  assert.equal(heldKey("", "Clinical Activity"), "clinical");
  assert.equal(heldKey("", "Sales Activity"), "unsaid");
});

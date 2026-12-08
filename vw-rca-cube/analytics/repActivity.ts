import { v } from "convex/values";
import { internal } from "./_generated/api";
import { viewerCfgKey } from "./config";
import { eq, O, ordersRows, rows as cubeRows } from "./cube";
import { periodRange } from "./families";
import { scopedAction } from "./gated";
import { TABLE } from "./powerbi";
import { isCompanyLead } from "./scope";

/**
 * What the reps' touches were, for the Teams tab (Shyam, 2026-12-08): the Cube's journey table says a meeting's outcome
 * (completed / scheduled / no-show / rescheduled / canceled), the kind of call or meeting, whether it was sales or clinical-team
 * work, and carries the marketing campaign emails. Calls have no outcome field. Like the Overview's calls and meetings, a touch
 * counts for the rep who owns the clinic (the table holds the clinic's HubSpot contact, not who made the call), over the window.
 */
export type Outcomes = { completed: number; scheduled: number; noShow: number; rescheduled: number; canceled: number; other: number };
export type RepActivity = {
  /** Sales-activity calls, and calls the clinical team logged */
  calls: { sales: number; clinical: number };
  /** Meetings by outcome, sales and clinical-team work apart */
  meetings: { sales: Outcomes; clinical: Outcomes };
  /** How the meetings that took place or are booked were held, sales and clinical together: Zoom, in person, phone, clinical sessions, not said */
  held: { zoom: number; inPerson: number; phone: number; clinical: number; unsaid: number };
  /** Marketing campaign emails to the rep's clinics' contacts */
  emails: number;
};
export type ActivityRow = { contact: string; type: string; category: string; activity: string; outcome: string; n: number };
export type RepActivities = { ready: boolean; start?: string; end?: string; reps: Record<string, RepActivity> };

const noOutcomes = (): Outcomes => ({ completed: 0, scheduled: 0, noShow: 0, rescheduled: 0, canceled: 0, other: 0 });
const blank = (): RepActivity => ({ calls: { sales: 0, clinical: 0 }, meetings: { sales: noOutcomes(), clinical: noOutcomes() }, held: { zoom: 0, inPerson: 0, phone: 0, clinical: 0, unsaid: 0 }, emails: 0 });

const outcomeKey = (o: string): keyof Outcomes => {
  switch (o.toUpperCase()) {
    case "COMPLETED": return "completed";
    case "SCHEDULED": return "scheduled";
    case "NO_SHOW": return "noShow";
    case "RESCHEDULED": return "rescheduled";
    case "CANCELED": return "canceled";
    default: return "other"; // blank or DISSATISFIED
  }
};

/** How a meeting was held, from its activity type ("Meeting – Zoom", "Meeting - Clinical consults", "Meeting – In Person (Drop-In)", …). */
export const heldKey = (activity: string, category: string): keyof RepActivity["held"] => {
  const a = activity.toLowerCase();
  if (category === "Clinical Activity" || a.includes("clinical")) return "clinical";
  if (a.includes("zoom")) return "zoom";
  if (a.includes("in person")) return "inPerson";
  if (a.includes("phone") || a.startsWith("call")) return "phone";
  return "unsaid";
};

/** Activity rows folded to reps: contact → clinic (the order table's HubSpot id) → the clinic's rep. Touches that reach no clinic of the scope are left out. */
export function foldActivity(rows: ReadonlyArray<ActivityRow>, clinicOfContact: ReadonlyMap<string, string>, repOfClinic: ReadonlyMap<string, string>): Record<string, RepActivity> {
  const out: Record<string, RepActivity> = {};
  for (const r of rows) {
    const clinic = clinicOfContact.get(r.contact);
    const rep = clinic ? repOfClinic.get(clinic) : undefined;
    if (!rep || !(r.n > 0)) continue;
    const o = (out[rep] ??= blank());
    const clinical = r.category === "Clinical Activity";
    if (r.type === "Call") o.calls[clinical ? "clinical" : "sales"] += r.n;
    else if (r.type === "Meeting") {
      o.meetings[clinical ? "clinical" : "sales"][outcomeKey(r.outcome)] += r.n;
      // Booked or held, not the ones that fell through.
      const k = outcomeKey(r.outcome);
      if (k === "completed" || k === "scheduled" || k === "other") o.held[heldKey(r.activity, r.category)] += r.n;
    } else if (r.type === "EMAIL_CAMPAIGN") o.emails += r.n;
  }
  return out;
}

export async function activityFor(ctx: any, args: { periodId: string; teamLead?: string }): Promise<RepActivities> {
  const cfgKey = viewerCfgKey(ctx);
  const lead = args.teamLead && !isCompanyLead(args.teamLead) ? args.teamLead : "";
  const key = (cfgKey ?? "") + `ract1|${args.periodId}|${lead}`;
  const hit: string | null = await ctx.runQuery(internal.ingest.getCache, { key });
  if (hit) return JSON.parse(hit);
  const { cfg, clinics } = await ctx.runQuery(internal.families.context, { cfgKey, periodId: args.periodId });
  if (!cfg) return { ready: false, reps: {} };
  const { start, end } = periodRange(args.periodId, cfg.currentStart, cfg.currentEnd);
  const repOfClinic = new Map<string, string>();
  for (const c of clinics as Array<{ clinic: string; sales?: string; teamLead?: string }>) {
    if (!c.sales || !/^\d+$/.test(c.clinic)) continue;
    if (lead && c.teamLead !== lead) continue;
    repOfClinic.set(c.clinic, c.sales);
  }
  const [rs, map] = await Promise.all([
    cubeRows({
      measures: ["journey.touchpoints"],
      dimensions: ["journey.contact_id", "journey.touchpoint_type", "journey.touchpoint_category", "journey.activity_type", "journey.meeting_outcome"],
      timeDimensions: [{ dimension: "journey.touchpoint_date", dateRange: [start, end] }],
      filters: [eq("journey.touchpoint_type", "Call", "Meeting", "EMAIL_CAMPAIGN")],
    }, {
      "journey.contact_id": "customer_journey_final[contact_id]",
      "journey.touchpoint_type": "customer_journey_final[touchpoint_type]",
      "journey.touchpoint_category": "customer_journey_final[touchpoint_category]",
      "journey.activity_type": "customer_journey_final[activityType]",
      "journey.meeting_outcome": "customer_journey_final[meeting_outcome]",
      "journey.touchpoints": "[n]",
    }),
    ordersRows({ by: ["hubspot_id", "clinic_id"], m: { ord: "orders" }, filters: [{ member: `${O}.hubspot_id`, operator: "set" }] }),
  ]);
  const clinicOfContact = new Map<string, string>();
  for (const r of map) {
    const h = String(r[`${TABLE}[hubspot_id]`] ?? "");
    const c = String(r[`${TABLE}[clinic_id]`] ?? "");
    if (h && c) clinicOfContact.set(h, c);
  }
  const s = (r: Record<string, unknown>, k: string) => String(r[`customer_journey_final[${k}]`] ?? "");
  const out: RepActivities = {
    ready: true,
    start,
    end,
    reps: foldActivity(rs.map(r => ({ contact: s(r, "contact_id"), type: s(r, "touchpoint_type"), category: s(r, "touchpoint_category"), activity: s(r, "activityType"), outcome: s(r, "meeting_outcome"), n: Number(r["[n]"] ?? 0) })), clinicOfContact, repOfClinic),
  };
  await ctx.runMutation(internal.ingest.putCache, { key, payload: JSON.stringify(out) });
  return out;
}

export const repActivity = scopedAction({
  args: { periodId: v.string(), teamLead: v.optional(v.string()) },
  handler: async (ctx, args): Promise<RepActivities> => activityFor(ctx, args),
});

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { viewerCfgKey } from "./config";
import { eq, O, ordersRows, rows as cubeRows } from "./cube";
import { addDays, isWeekday, networkDays } from "./dateUtils";
import { periodRange } from "./families";
import { scopedAction } from "./gated";
import { TABLE } from "./powerbi";
import { isCompanyLead } from "./scope";

/**
 * Calls and meetings per rep for the Overview's Team performance rows (Shyam, 2026-12-05): the Call / Meeting touchpoints logged
 * on each rep's clinics in the selected window, and in the stretch of the same length (in business days) right before it, so the
 * page can say whether the pace is up or down: a quarter of 65 business days is set against the 65 business days before it. This
 * rolls with the window; it is not the dashboard's baseline period. The touchpoint table records the clinic's HubSpot contact, not
 * who made the call, so a touch counts for the rep who owns the clinic. Same Call / Meeting scope as the rest of the dashboard
 * (Sales Activity rows only, never system-logged order events).
 */
export type RepTouch = { calls: number; meetings: number; prevCalls: number; prevMeetings: number };
export type RepTouches = {
  ready: boolean;
  start?: string;
  end?: string;
  /** business days in the window; the stretch before it has the same number */
  days?: number;
  prevStart?: string;
  prevEnd?: string;
  reps: Record<string, RepTouch>;
};
export type TouchRow = { contact: string; type: string; n: number; prev: boolean };

/** Touch rows folded to reps: contact → clinic (the order table's HubSpot id) → the clinic's rep. Touches that reach no clinic of the scope are left out. */
export function foldTouches(rows: ReadonlyArray<TouchRow>, clinicOfContact: ReadonlyMap<string, string>, repOfClinic: ReadonlyMap<string, string>): Record<string, RepTouch> {
  const out: Record<string, RepTouch> = {};
  for (const r of rows) {
    const clinic = clinicOfContact.get(r.contact);
    const rep = clinic ? repOfClinic.get(clinic) : undefined;
    if (!rep || !(r.n > 0)) continue;
    const kind = r.type === "Call" ? "calls" : r.type === "Meeting" ? "meetings" : null;
    if (!kind) continue;
    const o = (out[rep] ??= { calls: 0, meetings: 0, prevCalls: 0, prevMeetings: 0 });
    if (r.prev) o[kind === "calls" ? "prevCalls" : "prevMeetings"] += r.n;
    else o[kind] += r.n;
  }
  return out;
}

/**
 * The stretch right before a window with the same number of business days (Mon-Fri, no holiday calendar, like the rest of the
 * dashboard's business-day counts). It ends the day before the window starts and reaches back until it holds that many weekdays.
 */
export function precedingWindow(start: string, end: string): { start: string; end: string; bdays: number } {
  const bdays = Math.max(1, networkDays(start, end));
  const prevEnd = addDays(start, -1);
  let prevStart = prevEnd;
  for (let left = isWeekday(prevStart) ? bdays - 1 : bdays; left > 0; ) {
    prevStart = addDays(prevStart, -1);
    if (isWeekday(prevStart)) left -= 1;
  }
  return { start: prevStart, end: prevEnd, bdays };
}

export async function touchesFor(ctx: any, args: { periodId: string; teamLead?: string }): Promise<RepTouches> {
  const cfgKey = viewerCfgKey(ctx);
  const lead = args.teamLead && !isCompanyLead(args.teamLead) ? args.teamLead : "";
  const key = (cfgKey ?? "") + `rtouch3|${args.periodId}|${lead}`;
  const hit: string | null = await ctx.runQuery(internal.ingest.getCache, { key });
  if (hit) return JSON.parse(hit);
  const { cfg, clinics } = await ctx.runQuery(internal.families.context, { cfgKey, periodId: args.periodId });
  if (!cfg) return { ready: false, reps: {} };
  const { start, end } = periodRange(args.periodId, cfg.currentStart, cfg.currentEnd);
  const prev = precedingWindow(start, end);
  const repOfClinic = new Map<string, string>();
  for (const c of clinics as Array<{ clinic: string; sales?: string; teamLead?: string }>) {
    if (!c.sales || !/^\d+$/.test(c.clinic)) continue;
    if (lead && c.teamLead !== lead) continue;
    repOfClinic.set(c.clinic, c.sales);
  }
  const touches = (s: string, e: string) => cubeRows({
    measures: ["journey.touchpoints"],
    dimensions: ["journey.contact_id", "journey.touchpoint_type"],
    timeDimensions: [{ dimension: "journey.touchpoint_date", dateRange: [s, e] }],
    filters: [eq("journey.touchpoint_type", "Call", "Meeting")],
  }, {
    "journey.contact_id": "customer_journey_final[contact_id]",
    "journey.touchpoint_type": "customer_journey_final[touchpoint_type]",
    "journey.touchpoints": "[n]",
  });
  const [now, before, map] = await Promise.all([
    touches(start, end),
    touches(prev.start, prev.end),
    ordersRows({ by: ["hubspot_id", "clinic_id"], m: { ord: "orders" }, filters: [{ member: `${O}.hubspot_id`, operator: "set" }] }),
  ]);
  const clinicOfContact = new Map<string, string>();
  for (const r of map) {
    const h = String(r[`${TABLE}[hubspot_id]`] ?? "");
    const c = String(r[`${TABLE}[clinic_id]`] ?? "");
    if (h && c) clinicOfContact.set(h, c);
  }
  const toRows = (rs: Array<Record<string, unknown>>, prev: boolean): TouchRow[] =>
    rs.map(r => ({ contact: String(r["customer_journey_final[contact_id]"] ?? ""), type: String(r["customer_journey_final[touchpoint_type]"] ?? ""), n: Number(r["[n]"] ?? 0), prev }));
  const out: RepTouches = {
    ready: true,
    start,
    end,
    days: prev.bdays,
    prevStart: prev.start,
    prevEnd: prev.end,
    reps: foldTouches([...toRows(now, false), ...toRows(before, true)], clinicOfContact, repOfClinic),
  };
  await ctx.runMutation(internal.ingest.putCache, { key, payload: JSON.stringify(out) });
  return out;
}

export const repTouches = scopedAction({
  args: { periodId: v.string(), teamLead: v.optional(v.string()) },
  handler: async (ctx, args): Promise<RepTouches> => touchesFor(ctx, args),
});

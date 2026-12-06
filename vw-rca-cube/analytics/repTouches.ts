import { v } from "convex/values";
import { internal } from "./_generated/api";
import { viewerCfgKey } from "./config";
import { eq, O, ordersRows, rows as cubeRows } from "./cube";
import { eachDay } from "./dateUtils";
import { periodRange } from "./families";
import { scopedAction } from "./gated";
import { TABLE } from "./powerbi";
import { isCompanyLead } from "./scope";

/**
 * Calls and meetings per rep for the Overview's Team performance rows (Shyam, 2026-12-05): the Call / Meeting touchpoints logged
 * on each rep's clinics in the selected window, and over the dashboard's baseline period (its own dates and length), so the page can
 * say whether the daily pace is up or down against the baseline.
 * The touchpoint table records the clinic's HubSpot contact, not who made the call, so a touch counts for the rep who owns the
 * clinic. Same Call / Meeting scope as the rest of the dashboard (Sales Activity rows only, never system-logged order events).
 */
export type RepTouch = { calls: number; meetings: number; baseCalls: number; baseMeetings: number };
export type RepTouches = {
  ready: boolean;
  start?: string;
  end?: string;
  /** days in the window and in the baseline period, for a per-day pace, and the baseline's dates for the hover text */
  days?: number;
  baseDays?: number;
  baseStart?: string;
  baseEnd?: string;
  reps: Record<string, RepTouch>;
};
export type TouchRow = { contact: string; type: string; n: number; base: boolean };

/** Touch rows folded to reps: contact → clinic (the order table's HubSpot id) → the clinic's rep. Touches that reach no clinic of the scope are left out. */
export function foldTouches(rows: ReadonlyArray<TouchRow>, clinicOfContact: ReadonlyMap<string, string>, repOfClinic: ReadonlyMap<string, string>): Record<string, RepTouch> {
  const out: Record<string, RepTouch> = {};
  for (const r of rows) {
    const clinic = clinicOfContact.get(r.contact);
    const rep = clinic ? repOfClinic.get(clinic) : undefined;
    if (!rep || !(r.n > 0)) continue;
    const kind = r.type === "Call" ? "calls" : r.type === "Meeting" ? "meetings" : null;
    if (!kind) continue;
    const o = (out[rep] ??= { calls: 0, meetings: 0, baseCalls: 0, baseMeetings: 0 });
    if (r.base) o[kind === "calls" ? "baseCalls" : "baseMeetings"] += r.n;
    else o[kind] += r.n;
  }
  return out;
}

export async function touchesFor(ctx: any, args: { periodId: string; teamLead?: string }): Promise<RepTouches> {
  const cfgKey = viewerCfgKey(ctx);
  const lead = args.teamLead && !isCompanyLead(args.teamLead) ? args.teamLead : "";
  const key = (cfgKey ?? "") + `rtouch2|${args.periodId}|${lead}`;
  const hit: string | null = await ctx.runQuery(internal.ingest.getCache, { key });
  if (hit) return JSON.parse(hit);
  const { cfg, clinics } = await ctx.runQuery(internal.families.context, { cfgKey, periodId: args.periodId });
  if (!cfg) return { ready: false, reps: {} };
  const { start, end } = periodRange(args.periodId, cfg.currentStart, cfg.currentEnd);
  const baseStart: string = cfg.baselineStart;
  const baseEnd: string = cfg.baselineEnd;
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
  const [now, baseline, map] = await Promise.all([
    touches(start, end),
    touches(baseStart, baseEnd),
    ordersRows({ by: ["hubspot_id", "clinic_id"], m: { ord: "orders" }, filters: [{ member: `${O}.hubspot_id`, operator: "set" }] }),
  ]);
  const clinicOfContact = new Map<string, string>();
  for (const r of map) {
    const h = String(r[`${TABLE}[hubspot_id]`] ?? "");
    const c = String(r[`${TABLE}[clinic_id]`] ?? "");
    if (h && c) clinicOfContact.set(h, c);
  }
  const toRows = (rs: Array<Record<string, unknown>>, base: boolean): TouchRow[] =>
    rs.map(r => ({ contact: String(r["customer_journey_final[contact_id]"] ?? ""), type: String(r["customer_journey_final[touchpoint_type]"] ?? ""), n: Number(r["[n]"] ?? 0), base }));
  const out: RepTouches = {
    ready: true,
    start,
    end,
    days: eachDay(start, end).length,
    baseDays: eachDay(baseStart, baseEnd).length,
    baseStart,
    baseEnd,
    reps: foldTouches([...toRows(now, false), ...toRows(baseline, true)], clinicOfContact, repOfClinic),
  };
  await ctx.runMutation(internal.ingest.putCache, { key, payload: JSON.stringify(out) });
  return out;
}

export const repTouches = scopedAction({
  args: { periodId: v.string(), teamLead: v.optional(v.string()) },
  handler: async (ctx, args): Promise<RepTouches> => touchesFor(ctx, args),
});

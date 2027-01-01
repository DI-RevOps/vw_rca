/**
 * State figures for the Growth plan page: what each state did in 2026 on every lever of the planner's tree. The split of the
 * target is src/lib/stateSplit.ts, which shares each lever's dollars by these figures.
 *
 * Every row lands in one place: a state, "other" (US without a state, territories) or "intl", so the places add up to the
 * company. A state is the provider's, not the patient's. Revenue: rfm_orders.revenue (MET-GROSS_REVENUE_USD).
 * Provider counts: the state_funnel cube. When that cube is unavailable they are null and the page says so.
 */
import { internal } from "./_generated/api";
import { internalQuery } from "./_generated/server";
import { loadCfg } from "./config";
import { load, ordersRows } from "./cube";
import { gatedAction } from "./gated";
import { STATES, stateName } from "./geoKey";
import { buildPlanData, planWindow, type FamRow } from "./growthPlan";
import { num } from "./powerbi";

type At = { state: string; country: string };
export type CustRow = At & { id: string; n: number; rev: number };
type GeoRev = At & { rev: number };
/** New business in 2026: sign-ups, and new clinics that reached a 1st, 2nd and 3rd order. */
export type NewBiz = { signups: number; o1: number; o2: number; o3: number };
/** One place's 2026 volumes on every lever of the tree. `fam` is orders per weekday: sold alone and in a bundle. */
export type PlaceMix = NewBiz & { rev: number; bundleOrders: number; fam: Record<string, { alone: number; bundled: number }>; combos: Record<string, number> };
export type StateRow = {
  code: string; r25: number; r26: number;
  /** This year's revenue from providers who also ordered in the same dates last year. */
  kept: number;
  n25: number; n26: number; active: number; active3: number; q4Last: number; q4Now: number;
};
export const FUNNEL_KEYS = ["known", "reached", "new_accounts", "signed_ordered", "signed_ordered3", "ordering", "ordering3", "dormant"] as const;
export type Funnel = Record<(typeof FUNNEL_KEYS)[number], number>;
export type StateData = { asOf: string; states: StateRow[]; places: Record<string, PlaceMix>; nyGutOnly: number };
/** state -> credential -> counts */
export type FunnelData = Record<string, Record<string, Funnel>>;

const IS_STATE = new Set(STATES);
const BY_NAME = new Map(STATES.map(c => [stateName(c).toUpperCase(), c]));
const isUs = (country: string) => ["US", "USA", "", "—"].includes(country.trim().toUpperCase());
/** Order rows carry clean state codes; sign-up rows are typed by hand ("Texas", "fl"), so names are read too. */
export const placeOf = (r: At): string => {
  if (!isUs(r.country)) return "intl";
  const s = r.state.trim().toUpperCase();
  return IS_STATE.has(s) ? s : BY_NAME.get(s) ?? "other";
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const NONE: NewBiz = { signups: 0, o1: 0, o2: 0, o3: 0 };

export function buildStateData(a: {
  asOf: string; last: CustRow[]; now: CustRow[]; q4Last: GeoRev[]; q4Now: GeoRev[]; fams: Array<At & FamRow>;
  signups: Array<At & { n: number }>; newBiz: Record<string, Omit<NewBiz, "signups">>;
}): StateData {
  const group = <R extends At>(rows: R[]) => {
    const out = new Map<string, R[]>();
    for (const r of rows) { const p = placeOf(r); (out.get(p) ?? out.set(p, []).get(p)!).push(r); }
    return (place: string) => out.get(place) ?? [];
  };
  const rev = (rows: Array<{ rev: number }>) => sum(rows.map(r => r.rev)), orders = (rows: Array<{ n: number }>) => sum(rows.map(r => r.n));
  const last = group(a.last), now = group(a.now), q4Last = group(a.q4Last), q4Now = group(a.q4Now), fams = group(a.fams), signups = group(a.signups);
  const hadLast = new Set(a.last.filter(r => r.rev > 0).map(r => r.id));
  const mixOf = (place: string): PlaceMix => {
    // the same reading of product families as the company tree
    const d = buildPlanData({ start: `${a.asOf.slice(0, 4)}-01-01`, end: a.asOf, planYear: Number(a.asOf.slice(0, 4)) + 1, days: [], fams: fams(place), funnel: null });
    return {
      ...NONE, ...a.newBiz[place], signups: orders(signups(place)), rev: rev(now(place)), bundleOrders: d.bundle?.orders ?? 0,
      fam: Object.fromEntries(d.families.map(f => [f.key, { alone: f.base * (1 - f.share / 100), bundled: f.base * (f.share / 100) }])),
      combos: Object.fromEntries(d.combos.map(c => [c.key, c.wd])),
    };
  };
  return {
    asOf: a.asOf,
    places: Object.fromEntries([...STATES, "other", "intl"].map(p => [p, mixOf(p)])),
    states: STATES.map((code): StateRow => ({
      code, r25: rev(last(code)), r26: rev(now(code)), kept: rev(now(code).filter(r => hadLast.has(r.id))),
      n25: orders(last(code)), n26: orders(now(code)), active: now(code).length, active3: now(code).filter(r => r.n >= 3).length,
      q4Last: rev(q4Last(code)), q4Now: rev(q4Now(code)),
    })),
    nyGutOnly: rev(fams("NY").filter(f => f.fam.trim() === "Gut Zoomer NY")),
  };
}

/** New clinics by place, over the same window and rows as the company tree's funnel (growthPlan.funnelRaw). */
export const newBizRaw = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ start: string; end: string; places: Record<string, Omit<NewBiz, "signups">> } | null> => {
    const cfg = await loadCfg(ctx, "main");
    if (!cfg) return null;
    const gen = cfg.gen ?? 0, start = cfg.currentStart, end = cfg.currentEnd;
    const seq = await ctx.db.query("newClinicOrderSeq").withIndex("by_gen", q => q.eq("gen", gen)).collect();
    const meta = await ctx.db.query("clinicMeta").withIndex("by_gen", q => q.eq("gen", gen)).collect();
    const at = new Map(meta.map(m => [m.clinic, placeOf({ state: m.state, country: m.country ?? "" })]));
    const places: Record<string, Omit<NewBiz, "signups">> = {};
    for (const r of seq) {
      if (r.firstOrder < start || r.firstOrder > end) continue;
      const p = (places[at.get(r.clinic) ?? "other"] ??= { o1: 0, o2: 0, o3: 0 }), n = r.orderDates.length;
      if (n >= 1) p.o1++;
      if (n >= 2) p.o2++;
      if (n >= 3) p.o3++;
    }
    return { start, end, places };
  },
});

const T = "customer_rfm_segmented_orders";
const str = (r: Record<string, unknown>, col: string) => String(r[`${T}[${col}]`] ?? "");

async function stateDataFor(ctx: any, end: string): Promise<StateData> {
  const y = Number(end.slice(0, 4)), start = `${y}-01-01`, lastEnd = `${y - 1}${end.slice(4)}`;
  const byCustomer = async (from: string, stop: string): Promise<CustRow[]> =>
    (await ordersRows({ by: ["customer_id", "state", "country_name"], start: from, end: stop, m: { rev: "revenue", n: "orders" } }))
      .map(r => ({ id: str(r, "customer_id"), state: str(r, "state"), country: str(r, "country_name"), n: num(r, "n"), rev: num(r, "rev") }));
  const byState = async (from: string, stop: string): Promise<GeoRev[]> =>
    stop < from ? [] : (await ordersRows({ by: ["state", "country_name"], start: from, end: stop, m: { rev: "revenue" } }))
      .map(r => ({ state: str(r, "state"), country: str(r, "country_name"), rev: num(r, "rev") }));
  const biz: { start: string; end: string; places: Record<string, Omit<NewBiz, "signups">> } | null = await ctx.runQuery(internal.growthStates.newBizRaw, {});
  const signupsOf = async () => (await load({ measures: ["customers.count"], dimensions: ["customers.state", "customers.country"],
    timeDimensions: [{ dimension: "customers.signup_time", dateRange: [biz?.start ?? start, biz?.end ?? end] }] }))
    .map(r => ({ state: String(r["customers.state"] ?? ""), country: String(r["customers.country"] ?? ""), n: Number(r["customers.count"] ?? 0) }));
  const [last, now, q4Last, q4Now, fams, signups] = await Promise.all([
    byCustomer(`${y - 1}-01-01`, lastEnd), byCustomer(start, end), byState(`${y - 1}-10-01`, lastEnd), byState(`${y}-10-01`, end),
    ordersRows({ by: ["state", "country_name"], family: true, start, end, m: { n: "orders", rev: "revenue", bord: "bundle_orders", brev: "bundle_revenue" } }),
    signupsOf(),
  ]);
  return buildStateData({ asOf: end, last, now, q4Last, q4Now, signups, newBiz: biz?.places ?? {},
    fams: fams.map(r => ({ state: str(r, "state"), country: str(r, "country_name"), fam: String(r["fact_order_tests_enriched[product_family]"] ?? ""),
      n: num(r, "n"), rev: num(r, "rev"), bord: num(r, "bord"), brev: num(r, "brev") })) });
}

/** Cube rows by state and credential. Territories and blank states are added up under OTHER, so the page's totals lose nobody. */
export function funnelByState(rows: Array<Record<string, unknown>>): FunnelData {
  const out: FunnelData = {};
  for (const r of rows) {
    const code = String(r["state_funnel.state"] ?? ""), st = IS_STATE.has(code) ? code : "OTHER", cred = String(r["state_funnel.credential"]);
    const sum = (out[st] ??= {})[cred];
    out[st][cred] = Object.fromEntries(FUNNEL_KEYS.map(k => [k, (sum?.[k] ?? 0) + Number(r[`state_funnel.${k}`] ?? 0)])) as Funnel;
  }
  return out;
}

const funnelRows = async (): Promise<FunnelData> =>
  funnelByState(await load({ measures: FUNNEL_KEYS.map(k => `state_funnel.${k}`), dimensions: ["state_funnel.state", "state_funnel.credential"] }));

async function cached<V>(ctx: any, key: string, make: () => Promise<V>): Promise<V> {
  const hit: string | null = await ctx.runQuery(internal.ingest.getCache, { key });
  if (hit) return JSON.parse(hit);
  const out = await make();
  await ctx.runMutation(internal.ingest.putCache, { key, payload: JSON.stringify(out) });
  return out;
}

export async function statesFor(ctx: any, today = new Date().toISOString().slice(0, 10)): Promise<StateData & { funnel: FunnelData | null }> {
  const cfg: { currentEnd: string } = await ctx.runQuery(internal.config.getInternal, {});
  const { end } = planWindow(today, cfg.currentEnd);
  const [data, funnel] = await Promise.all([
    cached(ctx, `gstates2|${end}|${today}`, () => stateDataFor(ctx, end)),
    // not cached when it fails, so the page picks the cube up as soon as it is live
    cached(ctx, `gstatefunnel3|${today}`, funnelRows).catch(e => { console.error("state_funnel not available:", e?.message ?? e); return null; }),
  ]);
  return { ...data, funnel };
}

/** Company-wide, team logins only (same gate as the rest of the Growth plan page). */
export const inputs = gatedAction({
  args: {},
  handler: async (ctx): Promise<StateData & { funnel: FunnelData | null }> => statesFor(ctx),
});

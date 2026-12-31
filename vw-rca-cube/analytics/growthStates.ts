/**
 * State figures for the Growth plan page's map and state targets (src/pages/growthplan/StateTargets.tsx). The split itself is
 * src/lib/stateTargets.ts; the market (TAM / SAM) is analytics/marketUniverse.ts. This module supplies revenue and the 2026 funnel.
 *
 * Revenue: rfm_orders.revenue by provider (MET-GROSS_REVENUE_USD), this year to date against the same dates last year, so the
 * states, "US without a state" and international add up to the page's own revenue. A state is the provider's, not the patient's.
 * Funnel: the state_funnel cube. Until that cube is live the funnel is null and the page says so.
 */
import { MARKET } from "./marketUniverse";
import { internal } from "./_generated/api";
import { eq, load, ordersRows } from "./cube";
import { gatedAction } from "./gated";
import { planWindow } from "./growthPlan";
import { num } from "./powerbi";

export type CustRow = { id: string; state: string; country: string; n: number; rev: number };
type GeoRev = { state: string; country: string; rev: number };
export type StateRow = {
  code: string; r25: number; r26: number; kept: number; active: number; active3: number;
  /** Share of this year's revenue held by the five largest providers. */
  top5: number;
  q4Last: number; q4Now: number;
};
export const FUNNEL_KEYS = ["known", "reached", "new_accounts", "signed_ordered", "signed_ordered3", "ordering", "ordering3", "dormant"] as const;
export type Funnel = Record<(typeof FUNNEL_KEYS)[number], number>;
export type StateData = {
  asOf: string; states: StateRow[]; usOther: number; intl: { r25: number; r26: number };
  deepenValue: number; ny: { gutOnly: number; gutShare: number };
};
/** state -> credential -> counts */
export type FunnelData = Record<string, Record<string, Funnel>>;

const CODES = Object.keys(MARKET);
const isUs = (country: string) => ["US", "", "—"].includes(country.toUpperCase());
const placeOf = (r: { state: string; country: string }) => (!isUs(r.country) ? "intl" : MARKET[r.state] ? r.state : "other");
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

export function buildStateData(a: {
  asOf: string; last: CustRow[]; now: CustRow[]; q4Last: GeoRev[]; q4Now: GeoRev[]; nyFams: Array<{ fam: string; n: number; rev: number }>;
}): StateData {
  const at = <T extends { state: string; country: string }>(rows: T[], place: string) => rows.filter(r => placeOf(r) === place);
  const rev = (rows: Array<{ rev: number }>) => sum(rows.map(r => r.rev));
  const hadLast = new Set(a.last.filter(r => r.rev > 0).map(r => r.id));
  const states = CODES.map((code): StateRow => {
    const now = at(a.now, code), r26 = rev(now);
    const top = now.map(r => r.rev).sort((x, y) => y - x).slice(0, 5);
    return {
      code, r25: rev(at(a.last, code)), r26, kept: rev(now.filter(r => hadLast.has(r.id))),
      active: now.length, active3: now.filter(r => r.n >= 3).length, top5: r26 > 0 ? sum(top) / r26 : 0,
      q4Last: rev(at(a.q4Last, code)), q4Now: rev(at(a.q4Now, code)),
    };
  });
  const us = a.now.filter(r => isUs(r.country));
  const light = us.filter(r => r.n <= 2).map(r => r.rev), mid = us.filter(r => r.n >= 3 && r.n <= 5).map(r => r.rev);
  const nyOrders = sum(a.nyFams.map(f => f.n));
  return {
    asOf: a.asOf, states, usOther: rev(at(a.now, "other")), intl: { r25: rev(at(a.last, "intl")), r26: rev(at(a.now, "intl")) },
    deepenValue: mid.length ? Math.max(0, mean(mid) - mean(light)) : 0,
    ny: {
      gutOnly: rev(a.nyFams.filter(f => f.fam.trim() === "Gut Zoomer NY")),
      gutShare: nyOrders > 0 ? sum(a.nyFams.filter(f => /gut zoomer/i.test(f.fam)).map(f => f.n)) / nyOrders : 0,
    },
  };
}

const T = "customer_rfm_segmented_orders";
const str = (r: Record<string, unknown>, col: string) => String(r[`${T}[${col}]`] ?? "");

async function revenueFor(end: string): Promise<StateData> {
  const y = Number(end.slice(0, 4)), lastEnd = `${y - 1}${end.slice(4)}`;
  const byCustomer = async (start: string, stop: string): Promise<CustRow[]> =>
    (await ordersRows({ by: ["customer_id", "state", "country_name"], start, end: stop, m: { rev: "revenue", n: "orders" } }))
      .map(r => ({ id: str(r, "customer_id"), state: str(r, "state"), country: str(r, "country_name"), n: num(r, "n"), rev: num(r, "rev") }));
  const byState = async (start: string, stop: string): Promise<GeoRev[]> =>
    stop < start ? [] : (await ordersRows({ by: ["state", "country_name"], start, end: stop, m: { rev: "revenue" } }))
      .map(r => ({ state: str(r, "state"), country: str(r, "country_name"), rev: num(r, "rev") }));
  const [last, now, q4Last, q4Now, fams] = await Promise.all([
    byCustomer(`${y - 1}-01-01`, lastEnd), byCustomer(`${y}-01-01`, end),
    byState(`${y - 1}-10-01`, lastEnd), byState(`${y}-10-01`, end),
    ordersRows({ family: true, start: `${y}-01-01`, end, m: { n: "orders", rev: "revenue" }, filters: [eq("rfm_orders.state", "NY")] }),
  ]);
  return buildStateData({ asOf: end, last, now, q4Last, q4Now,
    nyFams: fams.map(r => ({ fam: String(r["fact_order_tests_enriched[product_family]"] ?? ""), n: num(r, "n"), rev: num(r, "rev") })) });
}

/** Cube rows by state and credential. Territories and blank states are added up under OTHER, so the page's totals lose nobody. */
export function funnelByState(rows: Array<Record<string, unknown>>): FunnelData {
  const out: FunnelData = {};
  for (const r of rows) {
    const code = String(r["state_funnel.state"] ?? ""), st = MARKET[code] ? code : "OTHER", cred = String(r["state_funnel.credential"]);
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

/** Company-wide, team logins only (same gate as the rest of the Growth plan page). */
export const inputs = gatedAction({
  args: {},
  handler: async (ctx): Promise<StateData & { funnel: FunnelData | null }> => {
    const today = new Date().toISOString().slice(0, 10);
    const cfg: { currentEnd: string } = await ctx.runQuery(internal.config.getInternal, {});
    const { end } = planWindow(today, cfg.currentEnd);
    const [data, funnel] = await Promise.all([
      cached(ctx, `gstates1|${end}|${today}`, () => revenueFor(end)),
      // not cached when it fails, so the page picks the cube up as soon as it is live
      cached(ctx, `gstatefunnel3|${today}`, funnelRows).catch(e => { console.error("state_funnel not available:", e?.message ?? e); return null; }),
    ]);
    return { ...data, funnel };
  },
});

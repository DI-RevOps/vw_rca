/**
 * Splits the 2027 target across US states and international. Pure; covered by scripts/state-targets.test.ts.
 *
 * A state's potential is counted in dollars, from four levers (docs/superpowers/specs/2026-12-30-state-targets-design.md):
 *   keep      its spend kept from last year's customers rises to the level of our stronger states
 *   deepen    more of its 1-2 order providers reach 3+ orders
 *   activate  a tenth of those who signed up since 2025 and never ordered start
 *   expand    each credential's penetration rises to that of the top-quarter states (half a year of revenue)
 * Its goal is this year's revenue plus a share of the US growth, set by a mix of current size and potential, within limits.
 */
import type { MarketCell } from "../../analytics/marketUniverse";

export type StateIn = {
  code: string;
  /** Revenue: same dates last year, this year to date, and this year from customers who also ordered last year. */
  r25: number; r26: number; kept: number;
  /** Providers who ordered this year, and those with 3+ orders. */
  active: number; active3: number;
  /** Signed up since 2025 and never ordered, by credential. Empty until the state_funnel cube is live. */
  dormant: Record<string, number>;
};
export type Levers = { keep: number; deepen: number; activate: number; expand: number };
export type CredentialGap = { credential: string; providers: number; dollars: number };
export type StateGoal = {
  code: string; base: number; goal: number; growth: number;
  levers: Levers; potential: number; credentials: CredentialGap[];
  /** New York only: revenue from tests other than Gut Zoomer New York. */
  atRisk: number;
};
type LeverArgs = {
  states: StateIn[];
  market: Record<string, Record<string, MarketCell>>;
  year1: Record<string, number>;
  /** What a 1-2 order provider adds on reaching 3-5 orders. */
  deepenValue: number;
  /** Year-to-date to full-year factor. */
  scale: number;
};

export const MIN_GROWTH = 0.08, MAX_GROWTH = 0.35;
const ACTIVATE_SHARE = 0.1, EXPAND_YEAR = 0.5;
/** Small states are pulled toward the US rate by this much weight, so a handful of accounts cannot swing them. */
const SHRINK_REVENUE = 2e6, SHRINK_PROVIDERS = 50, SHRINK_MARKET = 500, MIN_MARKET = 200;

const total = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);
/** The top-quarter value: weighted when weights are given, else linear between ranks (as pandas does). */
function topQuarter(xs: Array<{ v: number; w?: number }>): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a.v - b.v);
  if (s[0].w != null) {
    const all = total(s, x => x.w!);
    let seen = 0;
    for (const x of s) { seen += x.w!; if (seen >= all * 0.75) return x.v; }
  }
  const i = (s.length - 1) * 0.75, lo = Math.floor(i);
  return s[lo].v + (s[Math.min(lo + 1, s.length - 1)].v - s[lo].v) * (i - lo);
}

export function leversOf({ states, market, year1, deepenValue, scale }: LeverArgs): Record<string, Levers & { credentials: CredentialGap[] }> {
  const usKept = total(states, s => s.kept) / Math.max(1, total(states, s => s.r25));
  const usDeep = total(states, s => s.active3) / Math.max(1, total(states, s => s.active));
  const kept = (s: StateIn) => (s.kept + SHRINK_REVENUE * usKept) / (s.r25 + SHRINK_REVENUE);
  const deep = (s: StateIn) => (s.active3 + SHRINK_PROVIDERS * usDeep) / (s.active + SHRINK_PROVIDERS);
  const keptGoal = topQuarter(states.filter(s => s.r25 > 0).map(s => ({ v: kept(s), w: s.r25 })));
  const deepGoal = topQuarter(states.filter(s => s.active > 0).map(s => ({ v: deep(s) })));

  const credentials = [...new Set(Object.values(market).flatMap(Object.keys))];
  const pen = Object.fromEntries(credentials.map(c => {
    const cells = Object.values(market).map(m => m[c]).filter(Boolean);
    return [c, {
      us: total(cells, x => x[3]) / Math.max(1, total(cells, x => x[1])),
      goal: topQuarter(cells.filter(x => x[1] >= MIN_MARKET).map(x => ({ v: x[3] / x[1] }))),
    }];
  }));

  return Object.fromEntries(states.map(s => {
    const gaps = Object.entries(market[s.code] ?? {}).map(([credential, [, sam, , last12]]) => {
      const now = (last12 + SHRINK_MARKET * pen[credential].us) / (sam + SHRINK_MARKET);
      const providers = Math.max(0, pen[credential].goal - now) * sam;
      return { credential, providers, dollars: providers * (year1[credential] ?? year1.Others ?? 0) * EXPAND_YEAR };
    }).filter(g => g.dollars > 0).sort((a, b) => b.dollars - a.dollars);
    return [s.code, {
      keep: Math.max(0, keptGoal - kept(s)) * s.r26 * scale,
      deepen: Math.max(0, deepGoal - deep(s)) * s.active * deepenValue,
      activate: total(Object.entries(s.dormant), ([c, n]) => n * (year1[c] ?? year1.Others ?? 0)) * ACTIVATE_SHARE,
      expand: total(gaps, g => g.dollars),
      credentials: gaps,
    }];
  }));
}

/** Shares `amount` out by a mix of size and weight (0 = size only, 1 = weight only), keeping each share of its base within the limits. */
export function allocate(items: Array<{ base: number; weight: number }>, amount: number, mix: number): number[] {
  const size = total(items, x => x.base), weight = total(items.filter(x => x.base > 0), x => x.weight);
  if (!(size > 0)) return items.map(() => 0);
  const average = amount / size;
  if (average <= 0) return items.map(x => x.base * average);
  // the limits widen only when the target itself is outside what they allow
  const lo = Math.min(MIN_GROWTH, average / 2), hi = Math.max(MAX_GROWTH, average * 1.2);
  const m = weight > 0 ? mix : 0;
  const want = items.map(x => (x.base > 0 ? (1 - m) * average + (m * (x.weight / (weight || 1)) * amount) / x.base : 0));
  const at = (k: number) => items.map((x, i) => x.base * Math.min(hi, Math.max(lo, want[i] * k)));
  // the total rises with k; a state with no weight needs a very large k before it moves, hence the wide range in log steps
  let a = -30, b = 30;
  for (let n = 0; n < 200; n++) { const k = (a + b) / 2; if (total(at(Math.exp(k)), x => x) < amount) a = k; else b = k; }
  const out = at(Math.exp(b));
  // zero-weight states sit at the lower limit for any k: whatever is still missing goes to those with room
  const missing = amount - total(out, x => x), room = items.map((x, i) => x.base * hi - out[i]), all = total(room, x => x);
  return missing > 1e-6 && all > 0 ? out.map((x, i) => x + (missing * room[i]) / all) : out;
}

export function stateTargets(a: Omit<LeverArgs, "scale"> & {
  /** This year's full-year revenue and next year's target, both company-wide. */
  baseFull: number; target: number;
  usPct: number; mix: number;
  /** Year-to-date revenue: US with no state, international, and New York's Gut Zoomer New York orders with Gut's share of its orders. */
  usOther: number; intl: number; ny: { gutOnly: number; gutShare: number };
  /** Keep New York's other tests in the plan at this year's level (true), or take them out and move the amount to other states. */
  nyRest: boolean;
}) {
  const toDate = total(a.states, s => s.r26) + a.usOther + a.intl;
  const scale = toDate > 0 ? a.baseFull / toDate : 0;
  const levers = leversOf({ ...a, scale });
  const usGoal = (a.target * a.usPct) / 100, usOther = a.usOther * scale;

  const rows: StateGoal[] = a.states.map(s => {
    const { credentials, ...l } = levers[s.code];
    const base = s.r26 * scale;
    if (s.code !== "NY") return { code: s.code, base, goal: base, growth: 0, levers: l, potential: l.keep + l.deepen + l.activate + l.expand, credentials, atRisk: 0 };
    // Permit covers Gut Zoomer New York only: no growth is asked of anything else.
    const g = a.ny.gutShare;
    const ny = { keep: 0, deepen: 0, activate: l.activate * g, expand: l.expand * g };
    const potential = ny.activate + ny.expand, atRisk = Math.max(0, base - a.ny.gutOnly * scale);
    return { code: "NY", base, goal: base - (a.nyRest ? 0 : atRisk) + potential, growth: 0, levers: ny, potential, atRisk,
      credentials: credentials.map(c => ({ ...c, providers: c.providers * g, dollars: c.dollars * g })) };
  });
  const open = rows.filter(r => r.code !== "NY"), nyGoal = total(rows.filter(r => r.code === "NY"), r => r.goal);
  const growth = usGoal - usOther - nyGoal - total(open, r => r.base);
  const up = allocate(open.map(r => ({ base: r.base, weight: r.potential })), growth, a.mix / 100);
  open.forEach((r, i) => { r.goal = r.base + up[i]; });
  for (const r of rows) r.growth = r.base > 0 ? r.goal / r.base - 1 : 0;

  const usBase = total(rows, r => r.base) + usOther, potential = total(rows, r => r.potential);
  return {
    rows, usGoal, usBase, potential,
    /** US growth no lever accounts for. */
    stretch: Math.max(0, usGoal - usBase - potential),
    usOther: { base: usOther, goal: usOther },
    intl: { base: a.intl * scale, goal: a.target - usGoal },
  };
}

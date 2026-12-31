/**
 * Saved scenarios for the Growth plan page (2026-12): a name, the planner's inputs and the Solve choice, with who saved it and when.
 * Stored as `appMeta` rows ("growth-plan:<name>"), like the Growth page's saved decisions, so there is no schema change.
 * Any team login can read and save; a rep login is refused by the gate. "FY2027 plan" is the scenario the page opens with.
 */
import { v } from "convex/values";
import { gatedMutation, gatedQuery } from "./gated";

const PREFIX = "growth-plan:";
export const MAX_SCENARIOS = 40;
const MAX_NAME = 60;

export type Scenario = {
  inp: Record<string, number | string | boolean>; edits?: boolean; solved?: boolean; period?: string; qsel?: string[]; baseline?: string;
  /** Lever sliders set by hand, and what is switched off. */
  levers?: Record<string, Record<string, number | boolean>>;
  /** States set by hand: full-year increase in percent. */
  states?: Record<string, number>;
};

const NUMBER_LEVERS = ["su", "bu", "f", "u", "med"], SWITCH_LEVERS = ["on", "pon"];
const entries = (x: unknown): Array<[string, unknown]> => (x && typeof x === "object" ? Object.entries(x) : []);
const KEY = /^[A-Za-z0-9_]{1,40}$/;

/** Keep only plain numbers, short strings and booleans from the inputs, and the page's own period / baseline names. */
export function cleanScenario(raw: unknown): Scenario {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const inp: Scenario["inp"] = {};
  const src = (r.inp && typeof r.inp === "object" ? r.inp : {}) as Record<string, unknown>;
  for (const [k, x] of Object.entries(src)) {
    if (!KEY.test(k)) continue;
    if (typeof x === "number" && Number.isFinite(x)) inp[k] = x;
    else if (typeof x === "boolean") inp[k] = x;
    else if (typeof x === "string") inp[k] = x.slice(0, 20);
  }
  const out: Scenario = { inp };
  if (r.edits === true) out.edits = true;
  if (typeof r.solved === "boolean") out.solved = r.solved;
  if (typeof r.period === "string" && /^[a-z0-9]{1,8}$/.test(r.period)) out.period = r.period;
  if (Array.isArray(r.qsel)) out.qsel = r.qsel.filter((q): q is string => ["q", "q2", "q3", "q4"].includes(q as string));
  if (r.baseline === "runrate" || r.baseline === "comp") out.baseline = r.baseline;
  const levers: NonNullable<Scenario["levers"]> = {};
  for (const [group, values] of entries(r.levers)) {
    const want = NUMBER_LEVERS.includes(group) ? "number" : SWITCH_LEVERS.includes(group) ? "boolean" : null;
    const kept = entries(values).filter(([k, x]) => KEY.test(k) && typeof x === want && (want !== "number" || Number.isFinite(x)));
    if (kept.length) levers[group] = Object.fromEntries(kept) as Record<string, number | boolean>;
  }
  if (Object.keys(levers).length) out.levers = levers;
  const states = entries(r.states).filter(([k, x]) => /^[A-Z]{2}$/.test(k) && typeof x === "number" && x >= 0 && x <= 200);
  if (states.length) out.states = Object.fromEntries(states) as Record<string, number>;
  return out;
}

export const cleanName = (n: string): string => n.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);

export const list = gatedQuery({
  args: {},
  handler: async ctx => {
    const rows = await ctx.db.query("appMeta").collect();
    const out: Array<{ name: string; savedBy: string | null; savedAt: number; scenario: Scenario }> = [];
    for (const r of rows) {
      if (!r.key.startsWith(PREFIX)) continue;
      try {
        const j = JSON.parse(r.value) as { scenario: Scenario; by?: string; at?: number };
        out.push({ name: r.key.slice(PREFIX.length), savedBy: j.by ?? null, savedAt: j.at ?? r.updatedAt ?? 0, scenario: cleanScenario(j.scenario) });
      } catch {
        /* a row that does not parse is ignored */
      }
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  },
});

export const save = gatedMutation({
  args: { name: v.string(), scenario: v.any() },
  handler: async (ctx, { name, scenario }) => {
    const n = cleanName(name);
    if (!n) throw new Error("Give the scenario a name.");
    const key = PREFIX + n;
    const row = await ctx.db.query("appMeta").withIndex("by_key", q => q.eq("key", key)).unique();
    if (!row) {
      const all = (await ctx.db.query("appMeta").collect()).filter(r => r.key.startsWith(PREFIX));
      if (all.length >= MAX_SCENARIOS) throw new Error(`At most ${MAX_SCENARIOS} saved scenarios; delete one first.`);
    }
    const by = ctx.viewer.kind === "team" ? (ctx.viewer.email ?? null) : null;
    const value = JSON.stringify({ scenario: cleanScenario(scenario), by, at: Date.now() });
    if (row) await ctx.db.patch(row._id, { value, updatedAt: Date.now() });
    else await ctx.db.insert("appMeta", { key, value, updatedAt: Date.now() });
    return { name: n };
  },
});

export const remove = gatedMutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const row = await ctx.db.query("appMeta").withIndex("by_key", q => q.eq("key", PREFIX + cleanName(name))).unique();
    if (row) await ctx.db.delete(row._id);
    return { ok: true };
  },
});

/**
 * Warm the engine's drill cache with what the Overview asks for, so the first person after a restart or a daily rebuild
 * does not wait on Cube (each of these is a live Cube pull of 40-60 s when cold).
 *
 * It runs the same cores the pages call (`trendFor`, `growthFor`, `repeatFor`) as the shared team viewer, so the cache keys match
 * the shared-password login. A named team login or a rep keeps its own keys and warms on first use (single-flight keeps that
 * to one Cube query per shape). The cache is also saved to disk (`saveDrillCache`) so a plain restart keeps it.
 *
 * Best-effort: a failure is logged and skipped, never thrown into the server.
 */
import fs from "node:fs";
import path from "node:path";
import { trendFor } from "../analytics/familyTrend";
import { repeatFor } from "../analytics/newClinicFunnel";
import { growthFor } from "../analytics/productGrowth";
import { COMPANY_SCOPE } from "../analytics/scope";
import { monthKey, quarterKey, addDays } from "../analytics/dateUtils";
import type { Host } from "./host";

export type WarmState = { running: boolean; startedAt?: number; doneAt?: number; steps: Array<{ name: string; ms: number; ok: boolean }> };

/** The periods the Overview opens on: year to date, this and last quarter, this month. */
export function warmPeriods(today: string): string[] {
  const q = quarterKey(today);
  const startOfQuarter = (d: string) => {
    const m = Number(d.slice(5, 7));
    return `${d.slice(0, 4)}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
  };
  const lastQ = quarterKey(addDays(startOfQuarter(today), -1));
  return ["all", `q:${q}`, `q:${lastQ}`, `m:${monthKey(today)}`];
}

export async function prewarm(host: Host, state: WarmState, today = new Date().toISOString().slice(0, 10)): Promise<void> {
  if (state.running) return;
  state.running = true;
  state.startedAt = Date.now();
  state.doneAt = undefined;
  state.steps = [];
  const ctx = host.ctx();
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t0 = Date.now();
    try {
      await fn();
      state.steps.push({ name, ms: Date.now() - t0, ok: true });
    } catch (e) {
      state.steps.push({ name, ms: Date.now() - t0, ok: false });
      console.error(`prewarm ${name} failed:`, String(e).slice(0, 200));
    }
  };
  try {
    await step("familyTrend", () => trendFor(ctx, ""));
    for (const periodId of warmPeriods(today)) {
      // Two reads per period, run together; periods go one after another so the warm-up never takes every Cube slot.
      await Promise.all([
        step(`productGrowth ${periodId}`, () => growthFor(ctx, { periodId, sales: COMPANY_SCOPE })),
        step(`repeatPatients ${periodId}`, () => repeatFor(ctx, periodId)),
      ]);
    }
  } finally {
    state.running = false;
    state.doneAt = Date.now();
    const bad = state.steps.filter(s => !s.ok).length;
    console.log(`prewarm done in ${Math.round((state.doneAt - state.startedAt!) / 1000)}s · ${state.steps.length - bad} ok, ${bad} failed`);
  }
}

// ---- keep the drill cache across a plain restart ------------------------------------------------------------------------
type Doc = Record<string, unknown> & { _id: string };

/** Writes the drill cache next to the snapshot, tagged with the snapshot's build time (a different build never reads it). */
export function saveDrillCache(host: Host, builtAt: number, file: string): number {
  const docs = (host.db.dump().drillCache ?? []) as Doc[];
  if (!docs.length) return 0;
  const tmp = file + ".tmp";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ builtAt, savedAt: Date.now(), docs }));
  fs.renameSync(tmp, file);
  return docs.length;
}

/** Loads a saved drill cache if it belongs to this snapshot and is under `maxAgeMs` old. Returns how many entries came back. */
export function restoreDrillCache(host: Host, builtAt: number, file: string, maxAgeMs = 24 * 3600_000): number {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8")) as { builtAt: number; savedAt: number; docs: Doc[] };
    if (j.builtAt !== builtAt || Date.now() - j.savedAt > maxAgeMs || !Array.isArray(j.docs)) return 0;
    if ((host.db.dump().drillCache ?? []).length) return 0;
    host.db.load("drillCache", j.docs as never);
    return j.docs.length;
  } catch {
    return 0;
  }
}

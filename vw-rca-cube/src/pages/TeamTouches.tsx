import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";

/** Calls and meetings per rep for the Overview's Team performance rows (analytics/repTouches.ts). */
export type RepTouch = { calls: number; meetings: number; baseCalls: number; baseMeetings: number };
export type RepTouches = { days: number; baseDays: number; baseStart: string; baseEnd: string; reps: Record<string, RepTouch> };

/** The touches of every rep in the scope for a period; null while loading or when the data service cannot answer (the cells then show a dash). */
export function useRepTouches(periodId: string, teamLead?: string): RepTouches | null {
  const run = useRcaAction(api.repTouches.repTouches);
  const [data, setData] = useState<RepTouches | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    run({ password: pw(), periodId, ...(teamLead ? { teamLead } : {}) })
      .then(r => { const x = r as { ready: boolean; days?: number; baseDays?: number; baseStart?: string; baseEnd?: string; reps: Record<string, RepTouch> }; if (live && x.ready) setData({ days: x.days ?? 1, baseDays: x.baseDays ?? 91, baseStart: x.baseStart ?? "", baseEnd: x.baseEnd ?? "", reps: x.reps }); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [run, periodId, teamLead]);
  return data;
}

export type Pace = { dir: "up" | "down" | "flat" | "na"; change: number | null; rate: number; baseRate: number };
/** Within this much of the baseline pace counts as steady. */
export const STEADY = 0.1;
/** Fewer touches than this over the baseline period is too little to call a direction. */
export const MIN_BASE = 10;

/** The daily pace in the window against the daily pace over the baseline period (its own length, whatever it is). */
export function paceOf(cur: number, base: number, days: number, baseDays: number): Pace {
  const rate = cur / Math.max(1, days);
  const baseRate = base / Math.max(1, baseDays);
  if (base < MIN_BASE) return { dir: "na", change: null, rate, baseRate };
  const change = rate / baseRate - 1;
  return { dir: change > STEADY ? "up" : change < -STEADY ? "down" : "flat", change, rate, baseRate };
}

const per = (r: number) => `${r >= 10 ? Math.round(r) : r.toFixed(1)}/day`;
const GLYPH1 = { up: "▲", down: "▼", flat: "▬", na: "–" } as const;
const sign = (c: number) => `${c >= 0 ? "+" : "-"}${Math.abs(c * 100).toFixed(0)}%`;
const md = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const baseText = (t: RepTouches) => `the baseline period (${md(t.baseStart)} – ${md(t.baseEnd)}, ${t.baseDays} days)`;

/** What a hover says: the count, the daily pace, the pace over the baseline period and the change. */
function why(label: string, cur: number, base: number, t: RepTouches, p: Pace): string {
  return p.dir === "na"
    ? `${label}: ${cur} in ${t.days} days. Fewer than ${MIN_BASE} in ${baseText(t)}, too few to call a direction.`
    : `${label}: ${cur} in ${t.days} days (${per(p.rate)}) against ${base} in ${baseText(t)} (${per(p.baseRate)}): ${sign(p.change!)} on the daily pace.`;
}

/** A count with an arrow for its direction against the baseline period; the percentage is in the hover. */
export function TouchCell({ label, cur, base, t }: { label: string; cur: number; base: number; t: RepTouches | null }) {
  if (!t) return <div className="tc"><span className="ev-tch ev-tch-na">…</span></div>;
  const p = paceOf(cur, base, t.days, t.baseDays);
  return (
    <div className="tc" title={why(label, cur, base, t, p)}>
      <b>{cur.toLocaleString("en-US")}</b>
      <i className={`ev-tch ev-tch-${p.dir}`}>{GLYPH1[p.dir]}</i>
    </div>
  );
}

/** The arrow beside a rep's name: calls and meetings together against the baseline period. Nothing while loading. */
export function BothMark({ x, t }: { x: RepTouch | undefined; t: RepTouches | null }) {
  if (!t) return null;
  const r = x ?? { calls: 0, meetings: 0, baseCalls: 0, baseMeetings: 0 };
  const cur = r.calls + r.meetings;
  const base = r.baseCalls + r.baseMeetings;
  const p = paceOf(cur, base, t.days, t.baseDays);
  if (p.dir === "na") return null;
  return <i className={`ev-tch ev-tch-${p.dir} ev-tboth`} title={why("Calls and meetings together", cur, base, t, p)}>{GLYPH1[p.dir]}</i>;
}

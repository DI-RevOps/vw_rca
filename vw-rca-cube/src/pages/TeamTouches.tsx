import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";

/** Calls and meetings per rep for the Overview's Team performance rows (analytics/repTouches.ts). */
export type RepTouch = { calls: number; meetings: number; priorCalls: number; priorMeetings: number };
export type RepTouches = { days: number; priorDays: number; reps: Record<string, RepTouch> };

/** The touches of every rep in the scope for a period; null while loading or when the data service cannot answer (the cells then show a dash). */
export function useRepTouches(periodId: string, teamLead?: string): RepTouches | null {
  const run = useRcaAction(api.repTouches.repTouches);
  const [data, setData] = useState<RepTouches | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    run({ password: pw(), periodId, ...(teamLead ? { teamLead } : {}) })
      .then(r => { const x = r as { ready: boolean; days?: number; priorDays?: number; reps: Record<string, RepTouch> }; if (live && x.ready) setData({ days: x.days ?? 1, priorDays: x.priorDays ?? 90, reps: x.reps }); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [run, periodId, teamLead]);
  return data;
}

export type Pace = { dir: "up" | "down" | "flat" | "na"; change: number | null; rate: number; priorRate: number };
/** Within this much of the 90-day pace counts as steady. */
export const STEADY = 0.1;
/** Fewer touches than this in the 90 days before the window is too little to call a direction. */
export const MIN_PRIOR = 10;

/** The daily pace in the window against the daily pace over the 90 days before it. */
export function paceOf(cur: number, prior: number, days: number, priorDays: number): Pace {
  const rate = cur / Math.max(1, days);
  const priorRate = prior / Math.max(1, priorDays);
  if (prior < MIN_PRIOR) return { dir: "na", change: null, rate, priorRate };
  const change = rate / priorRate - 1;
  return { dir: change > STEADY ? "up" : change < -STEADY ? "down" : "flat", change, rate, priorRate };
}

const per = (r: number) => `${r >= 10 ? Math.round(r) : r.toFixed(1)}/day`;

const GLYPH1 = { up: "▲", down: "▼", flat: "▬", na: "–" } as const;
const sign = (c: number) => `${c >= 0 ? "+" : "-"}${Math.abs(c * 100).toFixed(0)}%`;

/** What a hover says: the count, the daily pace, the pace over the 90 days before and the change. */
function why(label: string, cur: number, prior: number, t: RepTouches, p: Pace): string {
  return p.dir === "na"
    ? `${label}: ${cur} in ${t.days} days. Fewer than ${MIN_PRIOR} in the 90 days before, too few to call a direction.`
    : `${label}: ${cur} in ${t.days} days (${per(p.rate)}) against ${prior} in the 90 days before (${per(p.priorRate)}): ${sign(p.change!)} on the daily pace.`;
}

/** A count with an arrow for its direction against the 90 days before the window; the percentage is in the hover. */
export function TouchCell({ label, cur, prior, t }: { label: string; cur: number; prior: number; t: RepTouches | null }) {
  if (!t) return <div className="tc"><span className="ev-tch ev-tch-na">…</span></div>;
  const p = paceOf(cur, prior, t.days, t.priorDays);
  return (
    <div className="tc" title={why(label, cur, prior, t, p)}>
      <b>{cur.toLocaleString("en-US")}</b>
      <i className={`ev-tch ev-tch-${p.dir}`}>{GLYPH1[p.dir]}</i>
    </div>
  );
}

/** The arrow beside a rep's name: calls and meetings together against the 90 days before the window. Nothing while loading. */
export function BothMark({ x, t }: { x: RepTouch | undefined; t: RepTouches | null }) {
  if (!t) return null;
  const r = x ?? { calls: 0, meetings: 0, priorCalls: 0, priorMeetings: 0 };
  const cur = r.calls + r.meetings;
  const prior = r.priorCalls + r.priorMeetings;
  const p = paceOf(cur, prior, t.days, t.priorDays);
  if (p.dir === "na") return null;
  return <i className={`ev-tch ev-tch-${p.dir} ev-tboth`} title={`${why("Calls and meetings together", cur, prior, t, p)}`}>{GLYPH1[p.dir]}</i>;
}

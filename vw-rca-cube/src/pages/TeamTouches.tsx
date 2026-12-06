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

const GLYPH = { up: "▲", down: "▼", flat: "▬", na: "n/a" } as const;
const per = (r: number) => `${r >= 10 ? Math.round(r) : r.toFixed(1)}/day`;

/** One figure with its direction against the 90 days before the window; `count` off gives the arrow alone. */
function Figure({ label, cur, prior, t }: { label: string; cur: number; prior: number; t: RepTouches }) {
  const p = paceOf(cur, prior, t.days, t.priorDays);
  const title = p.dir === "na"
    ? `${label}: ${cur} in ${t.days} days. Under ${MIN_PRIOR} in the 90 days before, too few to call a direction.`
    : `${label}: ${cur} in ${t.days} days (${per(p.rate)}) against ${prior} in the 90 days before (${per(p.priorRate)}): ${p.change! >= 0 ? "+" : "-"}${Math.abs(p.change! * 100).toFixed(0)}%.`;
  return <span className="ev-tfig" title={title}>{label}{label !== "Both" ? <b>{cur.toLocaleString("en-US")}</b> : null}<i className={`ev-tch ev-tch-${p.dir}`}>{GLYPH[p.dir]}{p.change !== null && p.dir !== "flat" ? ` ${Math.abs(p.change * 100).toFixed(0)}%` : ""}</i></span>;
}

/** The second line of a Team performance row: calls, meetings and both together, each against the 90 days before the window. */
export function TouchLine({ x, t }: { x: RepTouch | undefined; t: RepTouches | null }) {
  if (!t) return <div className="ev-tline"><span className="ev-tfig">Calls and meetings: loading…</span></div>;
  const r = x ?? { calls: 0, meetings: 0, priorCalls: 0, priorMeetings: 0 };
  return (
    <div className="ev-tline">
      <Figure label="Calls" cur={r.calls} prior={r.priorCalls} t={t} />
      <Figure label="Meetings" cur={r.meetings} prior={r.priorMeetings} t={t} />
      <Figure label="Both" cur={r.calls + r.meetings} prior={r.priorCalls + r.priorMeetings} t={t} />
    </div>
  );
}

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";

/** Calls and meetings per rep for the Overview's Team performance rows (analytics/repTouches.ts). */
export type RepTouch = { calls: number; meetings: number; prevCalls: number; prevMeetings: number };
export type RepTouches = { days: number; start: string; end: string; prevStart: string; prevEnd: string; reps: Record<string, RepTouch> };

/** The touches of every rep in the scope for a period; null while loading or when the data service cannot answer (the cells then show a dash). */
export function useRepTouches(periodId: string, teamLead?: string): RepTouches | null {
  const run = useRcaAction(api.repTouches.repTouches);
  const [data, setData] = useState<RepTouches | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    run({ password: pw(), periodId, ...(teamLead ? { teamLead } : {}) })
      .then(r => { const x = r as { ready: boolean; days?: number; start?: string; end?: string; prevStart?: string; prevEnd?: string; reps: Record<string, RepTouch> }; // An engine older than this page answers in another shape (no prevStart): show nothing rather than wrong numbers.
      if (live && x.ready && x.prevStart) setData({ days: x.days ?? 1, start: x.start ?? "", end: x.end ?? "", prevStart: x.prevStart ?? "", prevEnd: x.prevEnd ?? "", reps: x.reps }); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [run, periodId, teamLead]);
  return data;
}

export type Pace = { dir: "up" | "down" | "flat" | "na"; change: number | null; rate: number; prevRate: number };
/** Within this much of the previous stretch's pace counts as steady. */
export const STEADY = 0.1;
/** Fewer touches than this in the previous stretch is too little to call a direction. */
export const MIN_PREV = 10;

/** The pace per business day in the window against the stretch of the same length right before it (so the lengths are equal). */
export function paceOf(cur: number, prev: number, days: number): Pace {
  const rate = cur / Math.max(1, days);
  const prevRate = prev / Math.max(1, days);
  if (prev < MIN_PREV) return { dir: "na", change: null, rate, prevRate };
  const change = cur / prev - 1;
  return { dir: change > STEADY ? "up" : change < -STEADY ? "down" : "flat", change, rate, prevRate };
}

const per = (r: number) => `${r >= 10 ? Math.round(r) : r.toFixed(1)}/business day`;
const GLYPH1 = { up: "▲", down: "▼", flat: "▬", na: "–" } as const;
const sign = (c: number) => `${c >= 0 ? "+" : "-"}${Math.abs(c * 100).toFixed(0)}%`;
const md = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const prevText = (t: RepTouches) => `the ${t.days} business days before it (${md(t.prevStart)} – ${md(t.prevEnd)})`;

/** What a hover says: the count, the pace, the previous stretch's count and pace and the change. */
function why(label: string, cur: number, prev: number, t: RepTouches, p: Pace): string {
  return p.dir === "na"
    ? `${label}: ${cur} in ${t.days} business days. Fewer than ${MIN_PREV} in ${prevText(t)}, too few to call a direction.`
    : `${label}: ${cur} in ${t.days} business days (${per(p.rate)}) against ${prev} in ${prevText(t)} (${per(p.prevRate)}): ${sign(p.change!)}.`;
}

/** A count with an arrow for its direction against the stretch before the window; the percentage is in the hover. */
export function TouchCell({ label, cur, prev, t }: { label: string; cur: number; prev: number; t: RepTouches | null }) {
  if (!t) return <div className="tc"><span className="ev-tch ev-tch-na">…</span></div>;
  const p = paceOf(cur, prev, t.days);
  return (
    <div className="tc" title={why(label, cur, prev, t, p)}>
      <b>{cur.toLocaleString("en-US")}</b>
      <i className={`ev-tch ev-tch-${p.dir}`}>{GLYPH1[p.dir]}</i>
    </div>
  );
}

/** The arrow beside a rep's name: calls and meetings together against the stretch before the window. Nothing while loading. */
export function BothMark({ x, t }: { x: RepTouch | undefined; t: RepTouches | null }) {
  if (!t) return null;
  const r = x ?? { calls: 0, meetings: 0, prevCalls: 0, prevMeetings: 0 };
  const cur = r.calls + r.meetings;
  const prev = r.prevCalls + r.prevMeetings;
  const p = paceOf(cur, prev, t.days);
  if (p.dir === "na") return null;
  return <i className={`ev-tch ev-tch-${p.dir} ev-tboth`} title={why("Calls and meetings together", cur, prev, t, p)}>{GLYPH1[p.dir]}</i>;
}

const n1 = (n: number) => n.toLocaleString("en-US");

/**
 * The hover text of the arrows as a small table, shown under the rep that is clicked in Team performance: for calls, meetings and
 * both, the window against the same number of business days right before it, with the pace per business day and the change.
 */
export function TouchDetail({ name, x, t }: { name: string; x: RepTouch | undefined; t: RepTouches | null }) {
  if (!t) return null;
  const r = x ?? { calls: 0, meetings: 0, prevCalls: 0, prevMeetings: 0 };
  const cols = [
    { label: "Calls", cur: r.calls, prev: r.prevCalls },
    { label: "Meetings", cur: r.meetings, prev: r.prevMeetings },
    { label: "Both", cur: r.calls + r.meetings, prev: r.prevCalls + r.prevMeetings },
  ].map(c => ({ ...c, p: paceOf(c.cur, c.prev, t.days) }));
  return (
    <div className="ev-tdetail" role="region" aria-label={`${name}: calls and meetings against the business days before`}>
      <div className="ev-tdetail-h">{name}: calls and meetings, {t.days} business days against the {t.days} before them</div>
      <table>
        <thead><tr><th /><th>Calls</th><th>Meetings</th><th>Both</th></tr></thead>
        <tbody>
          <tr><th>{t.start ? `${md(t.start)} – ${md(t.end)}` : "This window"}</th>{cols.map(c => <td key={c.label}>{n1(c.cur)}<small>{per(c.p.rate).replace("/business day", "/day")}</small></td>)}</tr>
          <tr><th>{t.prevStart ? `${md(t.prevStart)} – ${md(t.prevEnd)}` : "Before it"}</th>{cols.map(c => <td key={c.label}>{n1(c.prev)}<small>{per(c.p.prevRate).replace("/business day", "/day")}</small></td>)}</tr>
          <tr className="chg"><th>Change</th>{cols.map(c => (
            <td key={c.label} className={`ev-tch-${c.p.dir}`}>{c.p.change === null ? "too few to call" : <>{GLYPH1[c.p.dir]} {sign(c.p.change)}</>}</td>
          ))}</tr>
        </tbody>
      </table>
      <div className="ev-tdetail-f">Small figures are per business day. Steady means within {Math.round(STEADY * 100)}%. A direction needs at least {MIN_PREV} in the earlier stretch. Touches count for the rep who owns the clinic.</div>
    </div>
  );
}

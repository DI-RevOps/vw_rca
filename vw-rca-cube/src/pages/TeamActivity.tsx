import { Fragment, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";

/** What the reps' touches were (analytics/repActivity.ts): meeting outcomes, how meetings were held, sales vs clinical-team work, marketing emails. */
export type Outcomes = { completed: number; scheduled: number; noShow: number; rescheduled: number; canceled: number; other: number };
export type RepActivity = {
  calls: { sales: number; clinical: number };
  meetings: { sales: Outcomes; clinical: Outcomes };
  held: { zoom: number; inPerson: number; phone: number; clinical: number; unsaid: number };
  emails: number;
};
type Loaded = { start: string; end: string; reps: Record<string, RepActivity> };

const noO = (): Outcomes => ({ completed: 0, scheduled: 0, noShow: 0, rescheduled: 0, canceled: 0, other: 0 });
const none = (): RepActivity => ({ calls: { sales: 0, clinical: 0 }, meetings: { sales: noO(), clinical: noO() }, held: { zoom: 0, inPerson: 0, phone: 0, clinical: 0, unsaid: 0 }, emails: 0 });
const addO = (a: Outcomes, b: Outcomes): Outcomes => ({ completed: a.completed + b.completed, scheduled: a.scheduled + b.scheduled, noShow: a.noShow + b.noShow, rescheduled: a.rescheduled + b.rescheduled, canceled: a.canceled + b.canceled, other: a.other + b.other });
const add = (a: RepActivity, b: RepActivity): RepActivity => ({
  calls: { sales: a.calls.sales + b.calls.sales, clinical: a.calls.clinical + b.calls.clinical },
  meetings: { sales: addO(a.meetings.sales, b.meetings.sales), clinical: addO(a.meetings.clinical, b.meetings.clinical) },
  held: { zoom: a.held.zoom + b.held.zoom, inPerson: a.held.inPerson + b.held.inPerson, phone: a.held.phone + b.held.phone, clinical: a.held.clinical + b.held.clinical, unsaid: a.held.unsaid + b.held.unsaid },
  emails: a.emails + b.emails,
});
const fell = (o: Outcomes) => o.noShow + o.rescheduled + o.canceled;
const n = (x: number) => x.toLocaleString("en-US");
const md = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Activity per rep for a period; null while loading or when the data service cannot answer (an engine older than this page). */
function useRepActivity(periodId: string): Loaded | null {
  const run = useRcaAction(api.repActivity.repActivity);
  const [data, setData] = useState<Loaded | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    run({ password: pw(), periodId })
      .then(r => { const x = r as { ready: boolean; start?: string; end?: string; reps: Record<string, RepActivity> }; if (live && x.ready) setData({ start: x.start ?? "", end: x.end ?? "", reps: x.reps }); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [run, periodId]);
  return data;
}

const COLS: Array<{ k: string; head: string; tip: string; of: (a: RepActivity) => number }> = [
  { k: "calls", head: "Calls", tip: "Calls logged as sales activity on the rep's clinics. The Cube has no call outcome, so every call counts.", of: a => a.calls.sales },
  { k: "held", head: "Meetings held", tip: "Sales meetings marked completed.", of: a => a.meetings.sales.completed },
  { k: "booked", head: "Booked", tip: "Sales meetings still scheduled: booked, not yet marked completed.", of: a => a.meetings.sales.scheduled },
  { k: "fell", head: "Fell through", tip: "Sales meetings that were a no-show, rescheduled or canceled.", of: a => fell(a.meetings.sales) },
  { k: "clin", head: "Clinical sessions", tip: "Meetings the clinical team held (consults, trainings, problem solving), marked completed.", of: a => a.meetings.clinical.completed },
  { k: "mail", head: "Campaign emails", tip: "Marketing campaign emails sent to the contacts of the rep's clinics. The Cube holds no open, click or one-to-one email data, and its campaign emails stop in March 2026, so this reads 0 for later windows.", of: a => a.emails },
];

function Detail({ name, a }: { name: string; a: RepActivity }) {
  const o = a.meetings.sales, c = a.meetings.clinical;
  const rate = o.completed + fell(o) > 0 ? Math.round((o.completed / (o.completed + fell(o))) * 100) : null;
  return (
    <div className="ev-tdetail ev-act-detail" role="region" aria-label={`${name}: meeting outcomes and types`}>
      <div className="ev-tdetail-h">{name}: how meetings went and how they were held</div>
      <table>
        <thead><tr><th /><th>Completed</th><th>Booked</th><th>No-show</th><th>Rescheduled</th><th>Canceled</th><th>Not stated</th></tr></thead>
        <tbody>
          <tr><th>Sales</th>{[o.completed, o.scheduled, o.noShow, o.rescheduled, o.canceled, o.other].map((x, i) => <td key={i}>{n(x)}</td>)}</tr>
          <tr><th>Clinical team</th>{[c.completed, c.scheduled, c.noShow, c.rescheduled, c.canceled, c.other].map((x, i) => <td key={i}>{n(x)}</td>)}</tr>
        </tbody>
      </table>
      <table style={{ marginTop: 8 }}>
        <thead><tr><th>Held (completed, booked or not stated)</th><th>Zoom</th><th>In person</th><th>Phone</th><th>Clinical sessions</th><th>Not stated</th></tr></thead>
        <tbody><tr><th /> {[a.held.zoom, a.held.inPerson, a.held.phone, a.held.clinical, a.held.unsaid].map((x, i) => <td key={i}>{n(x)}</td>)}</tr></tbody>
      </table>
      <div className="ev-tdetail-f">
        {rate === null ? "No sales meeting has a final outcome yet." : `${rate}% of the sales meetings that reached an outcome were held (${n(o.completed)} of ${n(o.completed + fell(o))}).`} Calls: {n(a.calls.sales)} sales{a.calls.clinical ? `, ${n(a.calls.clinical)} by the clinical team` : ""}. Touches count for the rep who owns the clinic.
      </div>
    </div>
  );
}

/** The Teams tab's activity card: one row per rep in the order given, then the company. Click a row for outcomes and meeting types. */
export function TeamActivity({ periodId, names }: { periodId: string; names: string[] }) {
  const data = useRepActivity(periodId);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setOpen(null); }, [periodId]);
  const reps = data?.reps ?? {};
  const all = Object.values(reps).reduce(add, none());
  const row = (name: string, a: RepActivity | undefined, bold?: boolean) => {
    const x = a ?? none();
    const on = open === name;
    return (
      <Fragment key={name}>
        <div className={`ev-act-row clickable${on ? " on" : ""}${bold ? " bold" : ""}`} role="button" tabIndex={0} aria-pressed={on}
          title={on ? "Click to close the detail" : "Click for meeting outcomes and types"}
          onClick={() => setOpen(c => (c === name ? null : name))}
          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(c => (c === name ? null : name)); } }}>
          <div className="nm">{name}</div>
          {COLS.map(c => <div key={c.k} className="r">{data ? n(c.of(x)) : "…"}</div>)}
        </div>
        {on && data ? <Detail name={name} a={x} /> : null}
      </Fragment>
    );
  };
  return (
    <div className="ev-card ev-act" data-tour="teams-activity">
      <div className="ev-sectitle">Activity</div>
      <div className="ev-note" style={{ marginTop: 4, maxWidth: 700 }}>
        What each rep's calls, meetings and emails were{data ? `, ${md(data.start)} – ${md(data.end)}` : ""}. Meetings are split by outcome, with the clinical team's sessions apart from sales. Calls carry no outcome in the data, and emails are marketing campaigns only (the Cube has none after March 2026). A touch counts for the rep who owns the clinic, not necessarily who made it. Click a rep for the outcomes and how meetings were held.
      </div>
      <div className="ev-team-scroll">
        <div className="ev-act-row hd"><div className="nm">Rep</div>{COLS.map(c => <div key={c.k} className="r" title={c.tip}>{c.head}</div>)}</div>
        {names.map(nm => row(nm, reps[nm]))}
        {row("Company", data ? all : undefined, true)}
      </div>
    </div>
  );
}

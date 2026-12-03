import { useEffect, useMemo, useState } from "react";
import { LineChart as LineChartIcon } from "lucide-react";
import { api } from "@/lib/api";
import { useRcaAction, useRcaQuery } from "@/lib/rca";
import { pw } from "./gatePw";
import { isFzFamily } from "@/lib/fzAgenda";
import { cellDelta, ExecClinicList, type ExecSel, MiniMeter, ProviderRetentionFunnel, useExecScorecard, usePillarStatus } from "./RepView";
import { overviewTourAvailable, startOverviewTour } from "@/lib/usertour";
import { MomentumTile } from "./MomentumTile";
import { familyMarkers, KeyFacts, weeklyFacts, StatusPill, statusSentence, tileMark, useVersions, VersionPanel, versionBadge, type VersionBase } from "./FamilyVersions";
import "./exec.css";

/** The slice of a bridge period this view reads. */
export type ExecPeriod = {
  id: string;
  kind: "all" | "quarter" | "month" | "week" | "day";
  label: string;
  start: string;
  end: string;
  days: number;
  actual: number;
  expected: number;
  delta: number;
  baseline?: number;
  realChange?: number;
  ambition?: number;
  newGoal?: number;
  orders: number;
  expectedOrders: number;
  baselineOrders?: number;
  aov: number;
  baseAov: number;
  patients: number;
  expectedPatients: number;
  lensA: Array<{ label: string; value: number }>;
  lensB: Array<{ label: string; value: number }>;
  lensC: Array<{ label: string; value: number; key: string; real?: number }>;
  topStates: Array<{ state: string; value: number }>;
};

const COMPANY = "team:*";
const COHORTS: Record<string, string> = {
  churned: "Churned clinics",
  new: "New clinics (active)",
  retained_top20: "Active — top 20%",
  retained_rest: "Active — remaining 80%",
  lapsing: "Active — lapsing",
  reactivated: "Reactivated clinics",
};

type Slice = { clinics: number; actual: number; expected: number; baseline: number };
type GeoRowX = {
  code: string;
  kind: string;
  actual: number;
  expected: number;
  baseline: number;
  delta: number;
  clinics: number;
  cohorts?: Record<string, Slice>;
  rsms?: Array<{ name: string; actual: number; clinics: number; cohorts?: Record<string, Slice> }>;
};
/** state -> family -> cohort -> orders (the Zoomers and the Baseline tests). */
type StateMixT = Record<string, Record<string, Record<string, number>>>;

/** A short ranked list with a bar behind each name: the tooltip's building block. */
function TipList({ title, rows, unit }: { title: string; rows: Array<{ name: string; value: number; note?: string }>; unit: string }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <div className="ev-tip-sec">
      <div className="ev-tip-h">{title}</div>
      {rows.length ? rows.map(r => (
        <div className="ev-tip-row" key={r.name}>
          <i style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
          <span className="nm">{r.name}</span>
          <span className="v">{unit === "$" ? plain(r.value) : int(r.value)}{r.note ? <em> {r.note}</em> : null}</span>
        </div>
      )) : <div className="ev-tip-none">None in this period</div>}
    </div>
  );
}

/** What a state is made of, shown while the pointer is on its tile: cohort mix, RSM revenue, Zoomers and Baseline tests. */
function StateTip({ code, row, sel, mix, x, y, hideReps }: { code: string; row: GeoRowX; sel: string; mix: StateMixT | null | "error"; x: number; y: number; hideReps: boolean }) {
  const cohortsOf = row.cohorts ?? {};
  const stateRev = Object.values(cohortsOf).reduce((t, c) => t + c.actual, 0);
  const selRev = sel === "all" ? stateRev : cohortsOf[sel]?.actual ?? 0;
  const selClinics = sel === "all" ? Object.values(cohortsOf).reduce((t, c) => t + c.clinics, 0) : cohortsOf[sel]?.clinics ?? 0;
  const take = (by: Record<string, number> | undefined) => (by ? (sel === "all" ? Object.values(by).reduce((t, n) => t + n, 0) : by[sel] ?? 0) : 0);
  const fams = mix && mix !== "error" ? Object.entries(mix[code] ?? {}).map(([name, by]) => ({ name, value: take(by) })).filter(f => f.value > 0) : [];
  const zoomers = fams.filter(f => /zoomer/i.test(f.name) && !/baseline/i.test(f.name) && !/^non\b/i.test(f.name)).sort((a, b) => b.value - a.value).slice(0, 7);
  const baselines = fams.filter(f => /baseline/i.test(f.name)).sort((a, b) => b.value - a.value);
  const rsms = (row.rsms ?? [])
    .map(r => ({ name: r.name, value: sel === "all" ? r.actual : r.cohorts?.[sel]?.actual ?? 0 }))
    .filter(r => r.value > 0)
    .sort((a, b) => b.value - a.value);
  const W = 360;
  const left = typeof window !== "undefined" && x + 18 + W > window.innerWidth ? Math.max(8, x - 18 - W) : x + 18;
  const top = Math.max(8, Math.min(y - 24, (typeof window !== "undefined" ? window.innerHeight : 900) - 520));
  const loading = mix === null;
  return (
    <div className="ev-tip" style={{ left, top, width: W }} role="tooltip">
      <div className="ev-tip-title">
        <b>{code}</b>
        <span>{sel === "all" ? "All clinics" : COHORTS[sel]} · {int(selClinics)} clinics · {plain(selRev)} revenue</span>
      </div>
      <TipList
        title="Revenue by cohort"
        unit="$"
        rows={Object.entries(COHORTS).map(([k, l]) => ({ name: l, value: cohortsOf[k]?.actual ?? 0, note: stateRev > 0 && cohortsOf[k] ? `${Math.round((cohortsOf[k].actual / stateRev) * 100)}%` : undefined })).filter(r => r.value > 0)}
      />
      {hideReps ? null : <TipList title={`Revenue by RSM${rsms.length > 6 ? ` (top 6 of ${rsms.length})` : ""}`} unit="$" rows={rsms.slice(0, 6).map(r => ({ ...r, note: selRev > 0 ? `${Math.round((r.value / selRev) * 100)}%` : undefined }))} />}
      {loading ? <div className="ev-tip-none">Loading the Zoomer and Baseline mix…</div> : mix === "error" ? <div className="ev-tip-none">Zoomer and Baseline mix not available right now.</div> : (
        <>
          <TipList title="Zoomer orders" unit="n" rows={zoomers} />
          <TipList title="Baseline test orders" unit="n" rows={baselines} />
        </>
      )}
    </div>
  );
}

/** The company period re-expressed through one team lead's clinics (the same scopeTotals the root cause tree uses).
 * Until the lead's numbers arrive `ready` is false, so the page never shows company figures under a lead's name. */
function useScopedPeriod(base: ExecPeriod | null | undefined, lead?: string): { p: ExecPeriod | null | undefined; ready: boolean } {
  const st = useRcaQuery(api.geo.scopeTotals, lead && base ? { password: pw(), periodId: base.id, teamLead: lead } : "skip");
  return useMemo(() => {
    if (!lead || !base) return { p: base, ready: true };
    if (!st || !st.ready) return { p: base, ready: false };
    return {
      ready: true,
      p: {
        ...base,
        actual: st.actual, expected: st.expected, delta: st.delta,
        baseline: st.baseline, realChange: st.realChange, ambition: st.ambition, newGoal: st.newGoal,
        orders: st.orders, expectedOrders: st.expectedOrders, baselineOrders: st.baselineOrders,
        aov: st.aov, baseAov: st.baseAov, patients: st.patients, expectedPatients: st.expectedPatients,
        lensA: [
          { label: "Order volume", value: st.volume },
          { label: "Average order value", value: st.aovEffect },
          { label: "Patient traffic", value: st.patients - st.expectedPatients },
        ],
        lensC: (st.cohorts ?? []).map(c => ({ label: COHORTS[c.cohort] ?? c.cohort, value: c.delta, key: c.cohort, real: c.real })),
        topStates: [],
      },
    };
  }, [st, base, lead]);
}
const GOOD = "var(--vw-success)";
const BAD = "var(--vw-error)";
const WARN = "var(--vw-warning)";

const money = (n: number) => {
  const a = Math.abs(n);
  const s = n < 0 ? "-" : "+";
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${s}$${Math.round(a / 1e3)}K`;
  return `${s}$${Math.round(a)}`;
};
const plain = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (n: number, d = 0) => `${n < 0 ? "-" : ""}${Math.abs(n).toFixed(d)}%`;
const shortDate = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const tone = (n: number) => (n >= 0 ? GOOD : BAD);

/** US tile map: [column, row] on an 11 x 8 grid. */
export const TILES: Record<string, [number, number]> = {
  AK: [0, 0], ME: [10, 0], VT: [9, 1], NH: [10, 1], WA: [0, 2], ID: [1, 2], MT: [2, 2], ND: [3, 2], MN: [4, 2], IL: [5, 2], WI: [6, 2], MI: [7, 2], NY: [8, 2], RI: [9, 2], MA: [10, 2],
  OR: [0, 3], NV: [1, 3], WY: [2, 3], SD: [3, 3], IA: [4, 3], IN: [5, 3], OH: [6, 3], PA: [7, 3], NJ: [8, 3], CT: [9, 3], CA: [0, 4], UT: [1, 4], CO: [2, 4], NE: [3, 4], MO: [4, 4], KY: [5, 4], WV: [6, 4], VA: [7, 4], MD: [8, 4], DE: [9, 4],
  AZ: [1, 5], NM: [2, 5], KS: [3, 5], AR: [4, 5], TN: [5, 5], NC: [6, 5], SC: [7, 5], DC: [8, 5], OK: [3, 6], LA: [4, 6], MS: [5, 6], AL: [6, 6], GA: [7, 6], HI: [0, 7], TX: [3, 7], FL: [8, 7],
};


const TONE_DOT: Record<string, string> = { good: GOOD, watch: WARN, bad: BAD, act: "var(--vw-gray-30)", na: "var(--vw-gray-10)" };

type MeterData = ReturnType<typeof useExecScorecard>["meters"][number];
type Trend = { tag: string; txt: string; good: boolean | null; perDay?: boolean };
type ViewMeter = MeterData & { elapsed: boolean; refText: string; vs: string; trend?: Trend | null };
type ViewOpts = {
  mode: "goal" | "baseline";
  elapsed: boolean;
  scale: number;
};

/** The change against the same measure a period earlier ("QoQ ▲4.1% /day"), where it can be told. */
const Delta = ({ t }: { t?: Trend | null }) =>
  t ? <div className={`ev-delta ${t.good === null ? "" : t.good ? "up" : "dn"}`}>{t.tag} {t.txt}{t.perDay ? " /day" : ""}</div> : null;

/** A dial against the goal or the baseline, for the days elapsed (so far against it) or for the whole period (heading against it).
 * The whole-period baseline is the baseline so far scaled by the goal's weekday shape. AOV is a rate, so it is never stretched. */
function viewOf(m: MeterData, o: ViewOpts, trend?: Trend | null): ViewMeter {
  const rate = m.pillar === "Bundle growth";
  let plan = o.elapsed ? m.planTo : m.plan;
  let lbl = o.elapsed && m.planTo && m.planTo !== m.plan ? `${m.planLbl} to date` : m.planLbl;
  let vs = "goal";
  let refText = o.elapsed ? "goal to date" : "the period goal";
  if (o.mode === "baseline") {
    plan = m.baseTo ? (rate || o.elapsed ? m.baseTo : m.baseTo * o.scale) : 0;
    lbl = plan ? (rate ? "baseline AOV" : o.elapsed ? "baseline to date" : "baseline for the period") : "no baseline";
    vs = "baseline";
    refText = o.elapsed ? "baseline to date" : "the period baseline";
  }
  const heading = o.elapsed ? m.soFar : m.heading;
  return { ...m, heading, headingT: m.fmt(heading), plan, planT: plan ? m.fmt(plan) : "—", planLbl: lbl, elapsed: o.elapsed, refText, vs, trend };
}

/** One outcome dial, the same as the rep view: so far, heading and what it is compared to, and the clinics it is measured over. */
function Meter({ m, hero, on, onPick }: { m: ViewMeter; hero?: boolean; on?: boolean; onPick: () => void }) {
  const tone = m.plan ? (m.heading >= m.plan ? "good" : m.heading >= m.plan * 0.95 ? "watch" : "bad") : "na";
  return (
    <button type="button" className={`rv-outm${hero ? " rv-outm-hero" : ""}${on ? " is-sel" : ""} ev-t-${tone}`} onClick={onPick} title="Click for the clinics behind this dial">
      <div className="rv-eyebrow">{m.pillar}{m.tag ? <em className="rv-allp"> · {m.tag}</em> : null}</div>
      <b>{m.label}</b>
      <MiniMeter soFar={m.soFar} heading={m.heading} plan={m.plan} style="dial" big={hero} />
      <div className="rv-outm-nums">
        <span><i className="sw sofar" />So far <b>{m.soFarT}</b></span>
        {m.elapsed ? null : <span><i className="sw heading" />Projected <b>{m.headingT}</b></span>}
        <span><i className="sw plan" />{m.planLbl} <b>{m.planT}</b></span>
      </div>
      <Delta t={m.trend} />
      <ClinicsLine m={m} />
    </button>
  );
}

function ClinicsLine({ m }: { m: MeterData }) {
  return (
    <div className="rv-outm-clin" title={`Clinics this dial is measured over: ${m.clinics.why}`}>
      <b>{m.clinics.ordered !== undefined ? `${m.clinics.ordered} of ${m.clinics.n}` : (m.clinics.n ?? "…")}</b> {m.clinics.ordered !== undefined ? "clinics ordered" : "clinics"}
      <span>{m.clinics.why} · of {m.bookClinics} in the book</span>
    </div>
  );
}

/** The same dial as a card: the number so far, how far it is to what it is compared to, and the clinics behind it. */
function MeterCard({ m, hero, on, onPick }: { m: ViewMeter; hero?: boolean; on?: boolean; onPick: () => void }) {
  const tone = m.plan ? (m.heading >= m.plan ? "good" : m.heading >= m.plan * 0.95 ? "watch" : "bad") : "na";
  const color = tone === "good" ? GOOD : tone === "bad" ? BAD : tone === "watch" ? "#795b35" : "var(--text-primary)";
  const attain = m.plan ? (m.soFar / m.plan) * 100 : null;
  const off = m.plan ? (m.heading / m.plan - 1) * 100 : null;
  const signed = (n: number) => `${n >= 0 ? "+" : "-"}${Math.abs(n).toFixed(0)}%`;
  const key = (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } };
  return (
    <div className={`ev-card ev-outlook ev-click ev-t-${tone}${hero ? " ev-outlook-hero" : ""}${on ? " is-on" : ""}`} onClick={onPick} onKeyDown={key} role="button" tabIndex={0} title="Click for the clinics behind this card">
      <div className="ev-eyebrow">{m.pillar}{m.tag ? ` · ${m.tag}` : ""}</div>
      <div className="ev-note" style={{ marginTop: -6 }}>{m.label}</div>
      <div className="ev-big"><b style={{ color }}>{m.soFarT}</b><span>{m.plan ? `of ${m.planT} ${m.planLbl}` : m.planLbl}</span></div>
      <div className="ev-track">
        <i style={{ width: `${attain === null ? 0 : Math.min(100, attain)}%`, background: tone === "good" ? GOOD : tone === "bad" ? BAD : WARN }} />
      </div>
      <div className="ev-row">
        <span>{attain === null ? `No ${m.vs} to compare` : `${Math.round(attain)}% of ${m.refText}`}</span>
        {off !== null ? <span className="mono" style={{ color }}>{m.elapsed ? "" : "projected "}{signed(off)} vs {m.vs}</span> : null}
      </div>
      <div className="ev-trio">
        <div><div className="k">So far</div><div className="v">{m.soFarT}</div></div>
        {m.elapsed ? null : <div><div className="k">Projected</div><div className="v">{m.headingT}</div></div>}
        <div><div className="k">{m.planLbl}</div><div className="v">{m.planT}</div></div>
      </div>
      <Delta t={m.trend} />
      <ClinicsLine m={m} />
    </div>
  );
}

/** This week / month / quarter / full window, taken from the bridge periods. Each of the three has a This · Last switch, as in the rep view
 * (2026-11-10): Last is the finished period before this one, and is greyed out when the analysis window holds no earlier one. The choice is
 * remembered per viewer in this browser. */
export type LastKind = "week" | "month" | "quarter";
export function usePeriodTabs(periods: ExecPeriod[], storeKey = "ov-last-window") {
  const [lastOn, setLastOn] = useState<Record<LastKind, boolean>>(() => {
    try { return { week: false, month: false, quarter: false, ...JSON.parse(localStorage.getItem(storeKey) || "{}") }; } catch { return { week: false, month: false, quarter: false }; }
  });
  const setLast = (k: LastKind, v: boolean) => {
    const n = { ...lastOn, [k]: v };
    setLastOn(n);
    try { localStorage.setItem(storeKey, JSON.stringify(n)); } catch { /* a per-viewer convenience only */ }
  };
  const tabs = useMemo(() => {
    const of = (k: LastKind) => {
      const list = periods.filter(x => x.kind === k);
      const last = lastOn[k] && list.length > 1;
      return { key: k as string, label: `${last ? "Last" : "This"} ${k}`, p: list[list.length - (last ? 2 : 1)], last, canLast: list.length > 1 };
    };
    return [
      of("week"),
      of("month"),
      of("quarter"),
      { key: "all", label: "Full window", p: periods.find(x => x.id === "all"), last: false, canLast: false },
    ].filter((t): t is { key: string; label: string; p: ExecPeriod; last: boolean; canLast: boolean } => !!t.p);
  }, [periods, lastOn]);
  const [sel, setSel] = useState("all");
  const tab = tabs.find(t => t.key === sel) ?? tabs[tabs.length - 1];
  return { tabs, tab, setSel, setLast };
}

/** The This · Last switch beside the window buttons; not shown for the full window. */
export function LastSwitch({ tab, setLast }: { tab: { key: string; last: boolean; canLast: boolean }; setLast: (k: LastKind, v: boolean) => void }) {
  if (tab.key === "all") return null;
  const k = tab.key as LastKind;
  return (
    <div className="ev-seg" data-tour="ov-last-toggle" role="group" aria-label={`This or last ${k}`}>
      <button type="button" className={!tab.last ? "is-on" : ""} onClick={() => setLast(k, false)}>This</button>
      <button type="button" className={tab.last ? "is-on" : ""} disabled={!tab.canLast} title={tab.canLast ? undefined : `No earlier ${k} in the analysis window`} onClick={() => setLast(k, true)}>Last</button>
    </div>
  );
}

const PILLARS: Array<[string, string]> = [["New Business", "New Biz"], ["Bundle growth", "AOV"], ["Product Growth", "Product"], ["Retention", "Retention"], ["Expansion", "Expansion"], ["Combined", "Combined"]];
const STATUS_CHIP = {
  good: { bg: "var(--vw-success-bg)", color: "var(--vw-success)", label: "On track" },
  watch: { bg: "var(--vw-warning-bg)", color: "#795b35", label: "Watch" },
  behind: { bg: "var(--vw-error-bg)", color: "var(--vw-error)", label: "Behind" },
};

function HeatRow({ name, scope, periodId, bold }: { name: string; scope: string; periodId: string; bold?: boolean }) {
  const st = usePillarStatus(scope, periodId);
  const behind = st ? PILLARS.filter(([k]) => st[k] === "behind").length : null;
  return (
    <div className="ev-heat-row" style={bold ? { background: "var(--vw-gray-02)" } : undefined}>
      <div style={{ textAlign: "left", fontSize: 14, fontWeight: bold ? 600 : 500 }}>{name}</div>
      {PILLARS.map(([k]) => {
        const c = st?.[k] ? STATUS_CHIP[st[k]] : null;
        return (
          <div key={k}>
            {c ? <span className="ev-chip" style={{ background: c.bg, color: c.color }}>{c.label}</span> : <span className="ev-chip" style={{ color: "var(--text-disabled)" }}>…</span>}
          </div>
        );
      })}
      <div style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontSize: 13, color: behind !== null && behind >= 3 ? BAD : "var(--text-secondary)" }}>{behind === null ? "" : `${behind} of 6`}</div>
    </div>
  );
}

/** Status per pillar for every rep, each from that rep's own scorecard, with the two teams and the company underneath. */
export function TeamsView({ periods, windowLabel }: { periods: ExecPeriod[]; windowLabel: string }) {
  const { tabs, tab, setSel, setLast } = usePeriodTabs(periods);
  const p = tab.p;
  const reps = useRcaQuery(api.geo.salesReps, { password: pw(), periodId: p.id });
  const leads = useRcaQuery(api.geo.teamLeads, { password: pw() });
  const names = ((reps ?? []) as Array<{ name: string; expected: number; delta: number }>)
    .filter(r => r.expected > 0)
    .sort((a, b) => a.delta / a.expected - b.delta / b.expected)
    .map(r => r.name);
  return (
    <div className="ev">
      <div>
        <div className="ev-eyebrow">Teams · {windowLabel}</div>
        <h2 className="ev-headline">Where each rep and team stands on every pillar.</h2>
      </div>
      <div className="ev-periodbar">
        <div className="ev-caption">{shortDate(p.start)} – {shortDate(p.end)} · reps listed from furthest behind goal to furthest ahead</div>
        <div className="ev-seg">
          {tabs.map(t => (
            <button key={t.key} type="button" className={t.key === tab.key ? "is-on" : ""} onClick={() => setSel(t.key)}>{t.label}</button>
          ))}
        </div>
        <LastSwitch tab={tab} setLast={setLast} />
      </div>
      <div className="ev-banner"><b>Work in progress.</b> This tab is still being built: it judges each pillar by the rep scorecard's own rules and does not follow the goal / baseline or To date / To period end switches yet.</div>
      <div className="ev-card ev-heat">
        <div className="ev-heat-row hd">
          <div style={{ textAlign: "left" }}>Rep</div>
          {PILLARS.map(([k, short]) => <div key={k}>{short}</div>)}
          <div style={{ textAlign: "right" }}>Behind</div>
        </div>
        {names.map(n => <HeatRow key={`${p.id}|${n}`} name={n} scope={n} periodId={p.id} />)}
        {((leads ?? []) as string[]).map(l => <HeatRow key={`${p.id}|team|${l}`} name={`${l}'s team`} scope={`team:${l}`} periodId={p.id} bold />)}
        <HeatRow key={`${p.id}|all`} name="Company" scope={COMPANY} periodId={p.id} bold />
      </div>
      <div className="ev-secsub">Status per pillar from each rep's own scorecard: any red metric makes the pillar Behind, any amber makes it Watch. Team rows treat the whole book as one.</div>
    </div>
  );
}


type Feed = { id: string; tag: string; tone: "alert" | "watch" | "good" | "info"; q: string; a: string };

/** Same fills as the rep view: green on track, amber watch, red behind, blue where to act, dashed white for new releases. */
const dotTone = (dot: string) => (dot === GOOD ? "good" : dot === WARN ? "watch" : dot === BAD ? "bad" : dot === "var(--vw-gray-30)" ? "act" : "na");

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function Kpi({ name, value, sub, color, dot, fill, onClick, on, trend, rule, tour, onChart, badge, mark }: { mark?: "blink" | "behind" | null; badge?: string | null; onChart?: () => void; tour?: string; name: string; value: string; sub: string; color?: string; dot: string; fill?: string; onClick?: () => void; on?: boolean; trend?: Trend | null; rule?: boolean }) {
  return (
    <div data-tour={tour} className={`ev-card ev-kpi ev-t-${fill ?? dotTone(dot)}${onClick ? " ev-click" : ""}${on ? " is-on" : ""}`} onClick={onClick} role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } : undefined}>
      <div className="top"><span>{mark === "blink" ? <i className="fv-blink" title="New or relaunched in the last 60 days" /> : null}{name}{mark === "behind" ? <em className="fv-behind" title="Its last 2 full weeks are below its own range over the 13 weeks before (season taken out)">behind trend</em> : null}{rule ? <em className="ev-rule">own rule</em> : null}</span><span className="ev-kpi-end">{onChart ? <button type="button" className="ev-chartbtn" title={`Trend of ${name} over the year`} aria-label={`Show the trend of ${name}`} data-tour="ov-trend-btn" onClick={e => { e.stopPropagation(); onChart(); }} onKeyDown={e => e.stopPropagation()}><LineChartIcon size={14} /></button> : null}<i className="dot" style={{ background: dot }} /></span></div>
      <div className="val" style={{ color: color ?? "var(--text-primary)" }}>{value}</div>
      <div className="sub">{sub}</div>
      {badge ? <span className="fv-badge" title="What changed inside this family: a new version, a relaunch or a new test (from the raw test names)">{badge}</span> : null}
      <Delta t={trend} />
    </div>
  );
}

type Bucket = { k: string; start: string; end: string; partial: boolean };
type OrderedWith = { family: string; orders: number; share: number; wOrd: number[]; mOrd: number[] };
type TrendData = { start: string; end: string; weeks: Bucket[]; months: Bucket[]; series: Record<string, { wOrd: number[]; wRev: number[]; mOrd: number[]; mRev: number[] }>; withTop?: Record<string, OrderedWith[]> };

/** The family's own line, then the "ordered with" lines in chip order: colour, dash and legend together, so colour is never the only cue. */
const WITH_STYLE = [
  { color: "var(--fv-with-1)", dash: "6 4" },
  { color: "var(--fv-with-2)", dash: "2 3" },
];

/**
 * One product family since the first of the year, for leadership: a bold headline (orders, last full week or month), the status
 * pill with one sentence, the two Zoomers most often on the same orders (each chip adds its "ordered together" line to the chart),
 * and one weekly / monthly chart with the launch and relaunch dates marked. The by-version bars and the method sit in Details.
 * It does not follow the period tabs.
 */
function TrendDialog({ family, teamLead, onClose, ver }: { family: string; teamLead?: string; onClose: () => void; ver: ReturnType<typeof useVersions> }) {
  const versions: VersionBase | undefined = ver.byFamily.get(family);
  const run = useRcaAction(api.familyTrend.familyTrend);
  const [data, setData] = useState<TrendData | null>(null);
  const [err, setErr] = useState("");
  const [grain, setGrain] = useState<"week" | "month">("week");
  const [shown, setShown] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    setData(null);
    setErr("");
    run({ password: pw(), ...(teamLead ? { teamLead } : {}) })
      .then(d => live && setData(d as TrendData))
      .catch(e => live && setErr(String(e).slice(0, 160)));
    return () => { live = false; };
  }, [run, teamLead]);
  useEffect(() => setShown([]), [family]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const s = data?.series[family];
  const bkAll = data ? (grain === "week" ? data.weeks : data.months) : [];
  const ysAll = s ? (grain === "week" ? s.wOrd : s.mOrd) : [];
  // The chart starts where the family started: its official launch date for a new product, else its first week or month with orders.
  const launch = ver.byFamily.get(family)?.events.find(e => e.kind === "new")?.start ?? (() => { const l = ver.launches.get(family); return l && !l.relaunch ? l.launch : null; })();
  const firstOrd = ysAll.findIndex(v => v > 0);
  const firstLaunch = launch ? bkAll.reduce((k, b, j) => (b.k <= launch ? j : k), -1) : -1;
  const i0 = Math.max(0, firstOrd, firstLaunch);
  const bk = bkAll.slice(i0);
  const ys = ysAll.slice(i0);
  const withTop = data?.withTop?.[family] ?? [];
  const overlays = withTop.map((w, n) => ({ ...w, ...WITH_STYLE[n], ys: (grain === "week" ? w.wOrd : w.mOrd).slice(i0) })).filter(w => shown.includes(w.family));
  const total = s ? s.wOrd.reduce((t, n) => t + n, 0) : 0;
  const lastFull = [...ys.keys()].reverse().find(i => !bk[i]?.partial);
  const sentence = statusSentence(family, ver);
  const marks = familyMarkers(family, ver);

  const fmt = (n: number) => int(n);
  const W = 560, H = 232 + 13 * Math.max(0, marks.length - 1), L = 44, R = 12, T = 8 + 13 * Math.max(1, marks.length), B = 28;
  const max = Math.max(1, ...ys);
  const x = (i: number) => L + (ys.length > 1 ? (i / (ys.length - 1)) * (W - L - R) : (W - L - R) / 2);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  // Only complete buckets join a line; a partial one (the first or the current) is drawn as a hollow dot on the end of it.
  const pathOf = (vs: number[]) => vs.map((v, i) => ({ v, i })).filter(({ i }) => !bk[i]?.partial).map(({ v, i }, n) => `${n ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const label = (b: { k: string }) => (grain === "week" ? shortDate(b.k) : new Date(`${b.k}T00:00:00Z`).toLocaleString("en-US", { month: "short", timeZone: "UTC" }));
  const every = Math.max(1, Math.ceil(bk.length / 10));
  const when = (i: number) => `${grain === "week" ? "Week of " : ""}${shortDate(bk[i].start)}${bk[i].end !== bk[i].start ? ` – ${shortDate(bk[i].end)}` : ""}`;
  /** Where a date falls on the x axis: between the points of its bucket and the next, by how far into the bucket it is. */
  const xOfDate = (d: string): number | null => {
    const i = bk.reduce((k, b, j) => (b.k <= d ? j : k), -1);
    if (i < 0 || d > bk[bk.length - 1].end) return null;
    const len = (Date.parse(bk[i + 1]?.k ?? bk[i].end) - Date.parse(bk[i].k)) / 864e5 || 1;
    const f = Math.min(1, (Date.parse(d) - Date.parse(bk[i].k)) / 864e5 / len);
    return i + 1 < bk.length ? x(i) + f * (x(i + 1) - x(i)) : x(i);
  };
  const toggle = (f: string) => setShown(cur => (cur.includes(f) ? cur.filter(g => g !== f) : [...cur, f]));
  return (
    <div className="ev-modal" role="dialog" aria-modal="true" aria-label={`${family} trend`} onClick={onClose}>
      <div className="ev-modal-card" onClick={e => e.stopPropagation()} data-tour="ov-trend">
        <div className="ev-modal-head">
          <div>
            <div className="ev-sectitle">{family}</div>
            <div className="ev-secsub" style={{ marginTop: 2 }}>{data ? `${shortDate(launch ?? bk[0]?.start ?? data.start)} – ${shortDate(data.end)}${i0 > 0 ? ", from when it started selling" : ""}` : "Loading"}</div>
          </div>
          <button type="button" className="ev-modal-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="fv-headline">
          <b>{data && s ? `${fmt(total)} orders ${i0 > 0 ? "since it started" : "this year"}${lastFull !== undefined ? ` · ${fmt(ys[lastFull])} last full ${grain}` : ""}` : " "}</b>
          <StatusPill family={family} v={ver} />
        </div>
        {sentence ? <div className="fv-sentence">{sentence}</div> : null}
        {withTop.length ? (
          <div className="fv-with" role="group" aria-label="Zoomers most often on the same orders">
            <span className="fv-with-k">Ordered with</span>
            {withTop.map((w, n) => {
              const on = shown.includes(w.family);
              return (
                <button key={w.family} type="button" className={`fv-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => toggle(w.family)}
                  title={`${fmt(w.orders)} of ${family}'s ${fmt(total)} orders this year also held ${w.family}. Click to ${on ? "hide" : "show"} them on the chart.`}>
                  <i style={{ borderTopColor: WITH_STYLE[n].color, borderTopStyle: n ? "dotted" : "dashed" }} />#{n + 1} {w.family} · {Math.round(w.share * 100)}%
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="ev-modal-tools">
          <div className="ev-seg">
            <button type="button" className={grain === "week" ? "is-on" : ""} onClick={() => setGrain("week")}>Weekly</button>
            <button type="button" className={grain === "month" ? "is-on" : ""} onClick={() => setGrain("month")}>Monthly</button>
          </div>
          {overlays.length ? (
            <div className="fv-legend" style={{ alignSelf: "center" }}>
              <span><i style={{ background: "var(--vw-blue-hover)", height: 3 }} />All {family} orders</span>
              {overlays.map(o => <span key={o.family}><i style={{ background: o.color, height: 3 }} />With {o.family}</span>)}
            </div>
          ) : null}
        </div>
        {err ? <div className="ev-note" style={{ color: BAD }}>Could not load the trend: {err}</div> : !data ? <div className="ev-note">Loading the trend…</div> : !s ? <div className="ev-note">No orders for {family} this year.</div> : (
          <svg viewBox={`0 0 ${W} ${H}`} className="ev-trend" role="img" aria-label={`${family} orders per ${grain}`}>
            {[0, 0.5, 1].map(f => (
              <g key={f}>
                <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke="var(--vw-gray-10)" strokeWidth={1} />
                <text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize={10} fill="var(--text-tertiary)">{fmt(max * f)}</text>
              </g>
            ))}
            {marks.map((m, k) => {
              const mx = xOfDate(m.date);
              if (mx === null) return null;
              const right = mx > W - 150;
              return (
                <g key={m.label}>
                  <line x1={mx} x2={mx} y1={4 + 13 * k} y2={H - B} stroke="var(--text-primary)" strokeWidth={1} strokeDasharray="3 3" />
                  <text x={right ? mx - 4 : mx + 4} y={13 + 13 * k} fontSize={10} fill="var(--text-primary)" textAnchor={right ? "end" : "start"}>{m.label}</text>
                </g>
              );
            })}
            {overlays.map(o => (
              <g key={o.family}>
                <path d={pathOf(o.ys)} fill="none" stroke={o.color} strokeWidth={2} strokeDasharray={o.dash} />
                {o.ys.map((v, i) => (
                  <circle key={bk[i].k} cx={x(i)} cy={y(v)} r={3} fill={bk[i].partial ? "var(--vw-white)" : o.color} stroke={o.color} strokeWidth={bk[i].partial ? 1.5 : 0}>
                    <title>{`${when(i)}: ${fmt(v)} orders with ${o.family} (of ${fmt(ys[i])})${bk[i].partial ? " (partial period)" : ""}`}</title>
                  </circle>
                ))}
              </g>
            ))}
            <path d={pathOf(ys)} fill="none" stroke="var(--vw-blue-hover)" strokeWidth={2} />
            {ys.map((v, i) => (
              <g key={bk[i].k}>
                <circle cx={x(i)} cy={y(v)} r={bk[i].partial ? 4 : 3} fill={bk[i].partial ? "var(--vw-white)" : "var(--vw-blue-hover)"} stroke="var(--vw-blue-hover)" strokeWidth={bk[i].partial ? 1.5 : 0} strokeDasharray={bk[i].partial ? "2 2" : undefined}>
                  <title>{`${when(i)}: ${fmt(v)}${bk[i].partial ? " (partial period)" : ""}`}</title>
                </circle>
                {i % every === 0 ? <text x={x(i)} y={H - 8} textAnchor="middle" fontSize={10} fill="var(--text-tertiary)">{label(bk[i])}</text> : null}
              </g>
            ))}
          </svg>
        )}
        <details className="fv-more">
          <summary title="Weekly orders, full weeks only, middle week of each side. Hollow dots are partial periods. An order with several families counts under each. Recent weeks can still rise as late orders post.">Performance{versions ? " by version" : ""}</summary>
          <KeyFacts items={data && s ? weeklyFacts(family, ver, data.weeks, s.wOrd) : []} />
          {versions ? <VersionPanel b={versions} lean /> : null}
        </details>
      </div>
    </div>
  );
}

export function ExecutiveView({
  periods,
  windowLabel,
  onOpenFeed,
  onOpenTree,
  teamLead,
  missingSettings = [],
}: {
  periods: ExecPeriod[];
  windowLabel: string;
  /** The top bar's team lead filter: the whole page is then that lead's team (the lead and every rep under them). */
  teamLead?: string;
  onOpenFeed: () => void;
  onOpenTree: (periodId: string) => void;
  /** Settings the goals need that nobody has saved yet ("annual target", "bundle penetration goal"); shown as a banner, not a silent blank. */
  missingSettings?: string[];
}) {
  const { tabs, tab, setSel, setLast } = usePeriodTabs(periods);
  const scope = teamLead ? `team:${teamLead}` : COMPANY;
  const scopeName = teamLead ? `${teamLead}'s team` : "the whole company";
  const sp = useScopedPeriod(tab.p, teamLead);
  const p = sp.p!;
  const [cmp, setCmp] = useState<"goal" | "baseline">("goal");
  // The family whose trend dialog is open (the trend ignores the period tabs).
  const [trendFam, setTrendFam] = useState<string | null>(null);
  // New versions, relaunches and new tests inside each family (analytics/productVersions.ts): a badge on the tile, a chart in the trend.
  const ver = useVersions();
  // How the pillar KPIs are drawn, and which goal they are measured against.
  const [design, setDesign] = useState<"dials" | "cards">("dials");
  const [basis, setBasis] = useState<"window" | "elapsed">("elapsed");
  // The period before this one of the same kind (last week for this week, and so on); none for the full window.
  const sameKind = periods.filter(x => x.kind === p.kind);
  const at = sameKind.findIndex(x => x.id === p.id);
  const prevP0 = tab.key !== "all" && at > 0 ? sameKind[at - 1] : null;
  const prevScoped = useScopedPeriod(prevP0, teamLead);
  const prevP = prevScoped.ready ? prevScoped.p ?? null : null;
  const PREV = ({ week: ["WoW", "last week"], month: ["MoM", "last month"], quarter: ["QoQ", "last quarter"] } as Record<string, [string, string]>)[tab.key];
  const baseOn = cmp === "baseline" && p.baseline !== undefined && p.baseline > 0;
  const runRepeat = useRcaAction(api.newClinicFunnel.repeatPatients);
  const [rp, setRp] = useState<{ ready: boolean; window?: number; repeat?: number } | null>(null);
  useEffect(() => {
    let live = true;
    setRp(null);
    if (teamLead) { setRp({ ready: false }); return () => { live = false; }; }
    runRepeat({ password: pw(), periodId: p.id }).then(r => live && setRp(r)).catch(() => live && setRp({ ready: false }));
    return () => { live = false; };
  }, [p.id, runRepeat, teamLead]);
  const fun = useRcaQuery(api.newClinicFunnel.orderRetentionFunnel, { password: pw(), periodId: p.id, sales: scope });
  const order3 = fun?.ready ? fun.stages.find(x => x.n === 3) : undefined;
  // Order 3 is judged like for like: of the new clinics old enough to have had `days` since order 1, the share that got
  // there in that time, against the same share for the baseline period's new clinics. Heading-vs-goal colours (95% = watch).
  const o3 = (() => {
    const g = fun?.ready ? fun.order3 : undefined;
    if (!order3 || !fun?.ready || !g) return { sub: "loading", dot: "var(--vw-gray-10)" };
    const rate = (x: { n: number; of: number }) => (x.of ? x.n / x.of : null);
    const cur = rate(g.cur);
    const base = g.base ? rate(g.base) : null;
    const lead = `${int(fun.clinics)} new clinics, ${int(order3.clinics)} reached order 3`;
    if (g.cur.of < 10) return { sub: `${lead}. Too early to judge: only ${g.cur.of} are ${g.days}+ days past order 1`, dot: "var(--vw-gray-30)" };
    const mine = `${g.cur.n} of ${g.cur.of} clinics ${g.days}+ days in got there within ${g.days} days (${Math.round((cur ?? 0) * 100)}%)`;
    if (base === null || !g.base || g.base.of < 10) return { sub: `${mine}. No baseline rate to compare`, dot: "var(--vw-gray-30)" };
    const ratio = (cur ?? 0) / (base || 1);
    return { sub: `${mine} vs ${Math.round(base * 100)}% in the baseline`, dot: ratio >= 1 ? GOOD : ratio >= 0.95 ? WARN : BAD };
  })();

  const proj = useRcaQuery(api.projection.summary, { password: pw(), teamLead: teamLead || undefined });
  const reps = useRcaQuery(api.geo.salesReps, { password: pw(), periodId: p.id, teamLead: teamLead || undefined });
  const feed = useRcaQuery(api.feed.feed, { password: pw(), teamLead: teamLead || undefined });
  const geo = useRcaQuery(api.geo.geoSummary, { password: pw(), periodId: p.id, teamLead: teamLead || undefined });
  // "Revenue gap by state" has its own cohort filter and a gap / share switch; nothing else on the page reads them.
  const [mapCohort, setMapCohort] = useState<string>("all");
  const [mapMode, setMapMode] = useState<"gap" | "share">("gap");
  // A rep picked in "Team performance" narrows the map to that rep's clinics (the states they sell into).
  const [selRep, setSelRep] = useState<string | null>(null);
  useEffect(() => { setSelRep(null); }, [teamLead, p.id]);
  const [tip, setTip] = useState<{ code: string; x: number; y: number } | null>(null);
  // The Zoomer / Baseline mix comes from Cube, so it is only fetched once someone hovers the map (then kept for the period).
  const runMix = useRcaAction(api.geo.stateMixAction);
  const [wantMix, setWantMix] = useState(false);
  const [mix, setMix] = useState<StateMixT | null | "error">(null);
  useEffect(() => {
    if (!wantMix) return;
    let live = true;
    setMix(null);
    runMix({ password: pw(), periodId: p.id, teamLead: teamLead || undefined, sales: selRep || undefined })
      .then(r => live && setMix(r.ready ? (r.mix as StateMixT) : "error"))
      .catch(() => live && setMix("error"));
    return () => { live = false; };
  }, [wantMix, p.id, teamLead, selRep, runMix]);
  const [fam, setFam] = useState("");
  const mode: "goal" | "baseline" = baseOn ? "baseline" : "goal";
  const refName = baseOn ? "baseline" : "goal";
  const sc = useExecScorecard(scope, p.id, fam, { mode, elapsed: basis === "elapsed" });
  // The same scorecard a period earlier, for the WoW / MoM / QoQ chips (the same switches, so a chip compares like with like).
  const prevSc = useExecScorecard(scope, prevP?.id, fam, { mode, elapsed: basis === "elapsed" });
  // One basis for the whole page: the days elapsed so far, or the whole period.
  const canBasis = !!sc.total && sc.windowDays > sc.elapsedDays;
  const el = basis === "elapsed" || !canBasis;
  const T = sc.total;
  const daysLeft = Math.max(0, sc.windowDays - sc.elapsedDays);
  // The goal for the whole period is the goal itself; the baseline for it is the baseline so far scaled by the goal's weekday shape.
  const wScale = el || !T ? 1 : sc.scale;
  const goalPlan = el || !T ? p.expected : T.plan;
  const basePlan = (p.baseline ?? 0) * wScale;
  const planNow = baseOn ? basePlan : goalPlan;
  // Colour and sign always come from the days elapsed (are we on pace); the period-end view only restates the target.
  const goalDelta = p.actual - p.expected;
  const baseDelta = p.actual - (p.baseline ?? 0);
  const ordRef = baseOn && p.baselineOrders ? p.baselineOrders : p.expectedOrders;
  const behindNow = (baseOn ? baseDelta : goalDelta) < 0;
  const attain = planNow ? (p.actual / planNow) * 100 : 0;
  // The clinic list behind a dial or a scorecard cell, shown under whichever was clicked.
  const [open, setOpen] = useState<{ from: "dial" | "cell"; sel: ExecSel } | null>(null);
  useEffect(() => setOpen(null), [p.id, fam]);
  const openList = (from: "dial" | "cell", cell: string) => {
    const sel = sc.pick(cell);
    setOpen(o => (!sel || (o && o.sel.key === sel.key && o.from === from) ? null : { from, sel }));
  };

  // Per day, this window against the one before it (windows differ in length, so totals are not comparable).
  const perDay = (v: number, x: ExecPeriod) => v / Math.max(1, x.days);
  const tag = PREV?.[0];
  const trendOf = (cur: number | null | undefined, prv: number | null | undefined, perDayChip = false): Trend | null => {
    if (!tag || !prevP || !cur || !prv) return null;
    const d = cur / prv - 1;
    return { tag, txt: `${d >= 0 ? "▲" : "▼"}${Math.abs(d * 100).toFixed(1)}%`, good: d >= 0, perDay: perDayChip };
  };

  // Headline: the gap, then the two biggest drags across the volume/price and cohort lenses.
  const drags = [...p.lensA, ...p.lensC]
    .filter(r => r.value < 0)
    .sort((a, b) => a.value - b.value)
    .slice(0, 2);
  const lead = tab.label === "Full window" ? "Over the full window" : tab.label;
  const headline = !el
    ? `${lead}, revenue has reached ${pct(attain)} of the ${plain(planNow)} ${refName} for the whole period, with ${daysLeft} day${daysLeft === 1 ? "" : "s"} left.`
    : baseOn
    ? `${lead}, revenue is ${plain(Math.abs(baseDelta))} ${baseDelta >= 0 ? "above" : "below"} its baseline run rate` + (p.ambition ? `; the goal asks for ${plain(p.ambition)} more than baseline.` : ".")
    : `${lead}, revenue is ${plain(Math.abs(goalDelta))} ${goalDelta < 0 ? "below" : "above"} goal` +
      (drags.length ? `, led by ${drags.map(d => `${d.label.toLowerCase()} (${money(d.value)})`).join(" and ")}.` : ".");
  const caption = el
    ? `${plain(p.actual)} actual against ${plain(planNow)} ${refName} to date`
    : `${plain(p.actual)} booked against ${plain(planNow)} ${refName} for the whole period${baseOn ? " (scaled by the weekday shape)" : ""}`;

  // Every state's gap, from the geography query; the six worst from the bridge are the fallback while it loads.
  // Against the goal or the baseline (whichever the switch says), to date: the gap sets the colour. In the period-end view the tile
  // shows the share of the whole period's reference reached instead, since a gap to a target that is still ahead is not a gap yet.
  const refOf = (r: { expected: number; baseline: number }) => (baseOn ? r.baseline : r.expected);
  const geoAll = ((geo?.rows ?? []) as GeoRowX[]).filter(r => r.kind === "state");
  // One rep: the states they have clinics in, with only their clinics' numbers (clinic-level sums, like a cohort).
  const geoScoped: GeoRowX[] = selRep
    ? geoAll.flatMap(r => {
        const m = r.rsms?.find(x => x.name === selRep);
        if (!m || !m.cohorts) return [];
        const parts = Object.values(m.cohorts);
        return [{ ...r, actual: m.actual, expected: parts.reduce((t, c) => t + c.expected, 0), baseline: parts.reduce((t, c) => t + c.baseline, 0), clinics: m.clinics, cohorts: m.cohorts, rsms: [m] }];
      })
    : geoAll;
  // One cohort: each state's clinic-level sums (the clinics' own goals and baselines), not the top-down state allocation.
  const geoRows = mapCohort === "all"
    ? geoScoped
    : geoScoped.flatMap(r => {
        const c = r.cohorts?.[mapCohort];
        return c && c.clinics > 0 ? [{ ...r, actual: c.actual, expected: c.expected, baseline: c.baseline, clinics: c.clinics }] : [];
      });
  const states = new Map<string, number>(
    geoRows.length ? geoRows.map(r => [r.code, r.actual - refOf(r)]) : mapCohort !== "all" || selRep || baseOn ? [] : p.topStates.map(s => [s.state, s.value]),
  );
  const reached = new Map<string, number>(geoRows.filter(r => refOf(r) > 0).map(r => [r.code, (r.actual / (refOf(r) * wScale)) * 100]));
  // The share view: each state's part of the chosen cohort's revenue (of all clinics' revenue when no cohort is chosen).
  const mapTotal = geoRows.reduce((t, r) => t + r.actual, 0);
  const shares = new Map<string, number>(geoRows.map(r => [r.code, mapTotal > 0 ? (r.actual / mapTotal) * 100 : 0]));
  const maxShare = Math.max(0.0001, ...shares.values());
  const worst = [...states.values()].reduce((m, v) => Math.min(m, v), 0);
  const best = [...states.values()].reduce((m, v) => Math.max(m, v), 0);
  // Shade by size of the gap: deeper red for bigger shortfalls, deeper green for bigger leads.
  const tileColor = (v: number) => {
    const share = v < 0 ? v / (worst || -1) : v / (best || 1);
    const a = 0.25 + 0.75 * Math.min(1, Math.sqrt(share));
    return { background: `color-mix(in srgb, ${v < 0 ? BAD : GOOD} ${Math.round(a * 100)}%, var(--vw-white))`, color: a > 0.55 ? "var(--vw-white)" : "var(--text-primary)" };
  };

  const shareColor = (v: number) => {
    const a = 0.15 + 0.85 * Math.sqrt(v / maxShare);
    return { background: `color-mix(in srgb, var(--vw-blue) ${Math.round(a * 100)}%, var(--vw-white))`, color: a > 0.55 ? "var(--vw-white)" : "var(--text-primary)" };
  };

  const repRows = ((reps ?? []) as Array<{ name: string; actual: number; expected: number; baseline: number; delta: number; clinics: number }>)
    .filter(r => refOf(r) > 0)
    .map(r => ({ ...r, pc: ((r.actual - refOf(r)) / refOf(r)) * 100, reached: (r.actual / (refOf(r) * wScale)) * 100 }))
    .sort((a, b) => b.pc - a.pc);

  const signals = ((feed?.items ?? []) as Feed[])
    .filter(i => i.tone === "alert" || i.tone === "good")
    .slice(0, 3);

  const projReady = proj && proj.ready ? proj : null;

  return (
    <div className="ev" style={sp.ready ? undefined : { opacity: 0.45 }} aria-busy={!sp.ready}>
      {missingSettings.length ? (
        <div className="ev-banner">
          <b>Targets not set in Settings:</b> {missingSettings.join(", ")}. Until they are saved, {missingSettings.includes("annual target") ? "the goal uses the default target and has no new-business part, and New Revenue shows no goal" : "the goals that need them show no value"}{missingSettings.includes("bundle penetration goal") ? "; AOV has no goal" : ""}.
        </div>
      ) : null}
      {teamLead ? <div className="ev-banner" style={{ borderStyle: "solid" }}>Showing <b>{teamLead}</b>'s team (the lead and every rep under them){sp.ready ? "" : ": loading, the figures below are still the company's"}. Repeat patients is company-wide only for now.</div> : null}
      <div>
        <div className="ev-eyebrow">Overview · {windowLabel}</div>
        <h2 className="ev-headline" data-tour="ov-headline">{headline}</h2>
      </div>

      <div className="ev-periodbar">
        <div className="ev-caption">
          {shortDate(p.start)} – {shortDate(p.end)} · {caption}
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          {overviewTourAvailable ? <button type="button" className="ev-link" data-tour="ov-take-tour" onClick={startOverviewTour}>Take a tour</button> : null}
          <button type="button" className="ev-link" onClick={() => onOpenTree(p.id)}>Open root cause for this window</button>
          <div className="ev-seg" data-tour="ov-compare">
            <button type="button" className={!baseOn ? "is-on" : ""} onClick={() => setCmp("goal")}>vs goal</button>
            {p.baseline !== undefined ? <button type="button" className={baseOn ? "is-on" : ""} onClick={() => setCmp("baseline")}>vs baseline</button> : null}
          </div>
          {canBasis ? (
            <div className="ev-seg" data-tour="ov-basis" title="Measure the whole page over the days elapsed, or over the whole period">
              <button type="button" className={el ? "is-on" : ""} onClick={() => setBasis("elapsed")}>To date</button>
              <button type="button" className={!el ? "is-on" : ""} onClick={() => setBasis("window")}>To period end</button>
            </div>
          ) : null}
          <div className="ev-seg" data-tour="ov-period">
            {tabs.map(t => (
              <button key={t.key} type="button" className={t.key === tab.key ? "is-on" : ""} onClick={() => setSel(t.key)}>{t.label}</button>
            ))}
          </div>
          <LastSwitch tab={tab} setLast={setLast} />
        </div>
      </div>

      {projReady ? (
        <section>
          <div className="ev-sechead">
            <div className="ev-sectitle">Outlook</div>
            <div className="ev-secsub">{teamLead ? `${teamLead}'s team` : "Company-wide"}, through {shortDate(projReady.ytd.end)}.</div>
          </div>
          <div className="ev-card ev-outlook ev-outlook-wide" data-tour="ov-outlook">
            <div className="ev-outlook">
              <div className="ev-eyebrow">Year-end outlook</div>
              <div className="ev-big"><b style={{ color: projReady.gap > 0 ? BAD : GOOD }}>{plain(projReady.projected.close)}</b><span>projected close</span></div>
              <div className="ev-track"><i style={{ width: `${Math.min(100, (projReady.projected.close / projReady.target) * 100)}%`, background: "var(--vw-blue)" }} /></div>
              <div className="ev-row">
                <span>{Math.round((projReady.projected.close / projReady.target) * 100)}% of the {plain(projReady.target)} target</span>
                <span className="mono" style={{ color: projReady.gap > 0 ? BAD : GOOD }}>{projReady.gap > 0 ? `-${plain(projReady.gap)} short` : `+${plain(-projReady.gap)} ahead`}</span>
              </div>
            </div>
            <div className="ev-outlook">
              <div className="ev-trio" style={{ borderTop: 0, paddingTop: 0 }}>
                <div><div className="k">Booked so far</div><div className="v">{plain(projReady.ytd.revenue)}</div></div>
                <div><div className="k">Still needed</div><div className="v" style={{ color: BAD }}>{plain(projReady.neededRemaining)}</div></div>
                <div><div className="k">Per weekday</div><div className="v">{plain(projReady.pace.workdayNeeded)}</div></div>
              </div>
              <div className="ev-note">{int(projReady.pace.remainingDays)} days left. At the current run rate a trading weekday brings {plain(projReady.pace.workdayProjected)} against the {plain(projReady.pace.workdayNeeded)} needed.</div>
            </div>
          </div>
        </section>
      ) : null}

      <MomentumTile teamLead={teamLead || undefined} />

      {sc.ready ? (
        <section data-tour="ov-pillars">
          <div className="ev-sechead">
            <div className="ev-sectitle">Pillar health</div>
            <div className="ev-secsub">
              {tab.label}, {shortDate(p.start)} – {shortDate(p.end)}.{" "}
              {el
                ? `Booked so far against the ${refName} for the days elapsed, through ${shortDate(p.end)}.`
                : `Projected is where the period is on course to finish (the dial's own projection), against the ${refName} for the whole period.${baseOn ? " The baseline for the whole period is the baseline so far, scaled by the goal's weekday shape." : ""}${design === "dials" ? " Solid needle is booked so far, dotted is projected, and the marker is the " + refName + "." : ""}`}
              {tag ? ` ${tag} is the change against the previous ${PREV?.[1].replace("last ", "")}, per day for amounts.` : ""}
            </div>
          </div>
          <div className="ev-ctrls">
            <div className="ev-seg" data-tour="ov-design">
              <button type="button" className={design === "dials" ? "is-on" : ""} onClick={() => setDesign("dials")}>Dials</button>
              <button type="button" className={design === "cards" ? "is-on" : ""} onClick={() => setDesign("cards")}>Cards</button>
            </div>
          </div>
          {sc.scoped ? (
            <div className="rv-scope" style={{ marginBottom: 12 }}>
              <span>Dials and scorecard are scoped to <b>{sc.family}</b>. Retention and expansion are not family-specific yet, so they stay on all products.</span>
              <button type="button" onClick={() => setFam("")}>Back to all products</button>
            </div>
          ) : null}
          {(() => {
            const Item = design === "dials" ? Meter : MeterCard;
            const one = (m: MeterData, hero?: boolean) => {
              const rate = m.pillar === "Bundle growth";
              const pm = prevSc.meters.find(x => x.pillar === m.pillar);
              const trend = trendOf(rate ? m.soFar : m.soFar / Math.max(1, sc.elapsedDays), pm ? (rate ? pm.soFar : pm.soFar / Math.max(1, prevSc.elapsedDays)) : null, !rate);
              return (
                <Item
                  key={m.pillar}
                  m={viewOf(!sc.scoped && m.pillar === "Combined" ? { ...m, baseTo: p.baseline ?? 0 } : m, { mode, elapsed: el, scale: sc.scale }, trend)}
                  hero={hero}
                  on={open?.from === "dial" && open.sel.key === m.cell}
                  onPick={() => openList("dial", m.cell)}
                />
              );
            };
            const hero = sc.meters.filter(m => m.pillar === "Combined");
            return (
              <>
                {hero.length ? <div className={design === "dials" ? "rv-outhero" : "ev-hero"}>{hero.map(m => one(m, true))}</div> : null}
                <div className={design === "dials" ? "rv-outmeters" : "ev-grid4"}>{sc.meters.filter(m => m.pillar !== "Combined").map(m => one(m))}</div>
              </>
            );
          })()}
          {open?.from === "dial" ? <div className="ev-list"><ExecClinicList sel={open.sel} sales={scope} periodId={p.id} onClose={() => setOpen(null)} /></div> : null}
        </section>
      ) : null}

      <section data-tour="ov-kpis">
        <div className="ev-sechead">
          <div className="ev-sectitle">Overall KPIs</div>
          <div className="ev-secsub">{tab.label}, {shortDate(p.start)} – {shortDate(p.end)}. Counts of clinics are as of the latest data. Tagged "own rule" use their own benchmark, whatever the switches say.</div>
        </div>
        <div className="ev-grid3">
          <Kpi
            name={el ? `Revenue vs ${refName}` : `Revenue, share of the ${refName} for the period`}
            value={el ? money(baseOn ? baseDelta : goalDelta) : pct(attain)}
            sub={el ? `${pct(attain)} of ${plain(planNow)}${baseOn ? " baseline" : ""}` : `${plain(p.actual)} of ${plain(planNow)} · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}
            color={behindNow ? BAD : GOOD}
            dot={behindNow ? BAD : GOOD}
            trend={prevP ? trendOf(perDay(p.actual, p), perDay(prevP.actual, prevP), true) : null}
          />
          <Kpi
            name="Orders"
            value={int(p.orders)}
            sub={`${int(ordRef * wScale)} ${refName}${el ? "" : " for the period"}`}
            color={p.orders < ordRef ? BAD : undefined}
            dot={p.orders < ordRef ? BAD : GOOD}
            trend={prevP ? trendOf(perDay(p.orders, p), perDay(prevP.orders, prevP), true) : null}
          />
          {(() => {
            const ref = baseOn ? sc.aov.base : sc.aov.goal;
            const bp = baseOn ? sc.bundle.base : sc.bundle.goal;
            return (
              <Kpi
                name="Avg order value"
                value={`$${int(p.aov)}`}
                sub={ref ? `${refName} AOV $${int(ref)}${sc.bundle.cur !== null && bp !== null ? ` · bundles ${pct(sc.bundle.cur * 100, 1)} vs ${pct(bp * 100, 1)}` : ""}` : baseOn ? "no baseline AOV" : "no goal set: add the bundle penetration goal in Settings"}
                dot={ref ? (p.aov >= ref ? GOOD : WARN) : "var(--vw-gray-10)"}
                trend={prevP ? trendOf(p.aov, prevP.aov) : null}
              />
            );
          })()}
          <Kpi
            rule
            name="Repeat patients"
            value={rp?.ready && rp.repeat !== undefined ? int(rp.repeat) : "—"}
            sub={teamLead ? "company-wide only for now" : rp?.ready && rp.window ? `of ${int(rp.window)} patients had ordered before ${shortDate(p.start)} · ${Math.round(((rp.repeat ?? 0) / rp.window) * 100)}%` : rp === null ? "loading" : "not available"}
            dot={rp?.ready && rp.window ? ((rp.repeat ?? 0) / rp.window >= 0.5 ? GOOD : WARN) : "var(--vw-gray-10)"}
          />
          <Kpi
            rule
            name="Buying clinics overdue"
            value={sc.overdue !== null ? int(sc.overdue) : "—"}
            sub="past their usual reorder, not yet churned"
            color={sc.overdue ? BAD : undefined}
            dot={sc.overdue ? BAD : GOOD}
          />
          <Kpi
            rule
            name="New clinics reaching order 3"
            value={order3 ? int(order3.clinics) : "—"}
            sub={o3.sub}
            dot={o3.dot}
          />
        </div>
      </section>

      <div className="ev-split">
        <div className="ev-card" style={{ padding: "18px 20px" }} data-tour="ov-map">
          <div className="ev-maphead">
            <div style={{ minWidth: 0 }}>
              <div className="ev-sectitle">Revenue gap by state</div>
              <div className="ev-secsub" style={{ marginTop: 3 }}>
                {mapMode === "share"
                  ? `Each state's share of ${selRep ? selRep + "'s " : ""}${mapCohort === "all" ? (selRep ? "" : "all clinics' ") : (COHORTS[mapCohort] ?? "").toLowerCase() + " "}revenue, ${tab.label.toLowerCase()}. Darker means a bigger share.`
                  : `${tab.label}, ${selRep ? selRep + "'s clinics, " : ""}${mapCohort === "all" ? "" : (COHORTS[mapCohort] ?? "").toLowerCase() + ", "}against ${refName}${mapCohort === "all" && !selRep ? "" : " (each clinic's own)"}${el ? " to date" : ": share of the whole period's " + refName + " reached, coloured by the gap to date"}. Darker means a bigger gap.`}
              </div>
            </div>
            <div className="ev-mapctl">
              {selRep ? <button type="button" className="ev-repchip" onClick={() => setSelRep(null)} title="Show every rep again">{selRep} ✕</button> : null}
              <select value={mapCohort} onChange={e => setMapCohort(e.target.value)} aria-label="Clinic cohort shown on the map">
                <option value="all">All clinics</option>
                {Object.entries(COHORTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <div className="ev-mapseg" role="group" aria-label="Map shows">
                <button type="button" className={mapMode === "gap" ? "on" : ""} onClick={() => setMapMode("gap")}>Gap</button>
                <button type="button" className={mapMode === "share" ? "on" : ""} onClick={() => setMapMode("share")}>Share</button>
              </div>
            </div>
          </div>
          <div className="ev-map" onMouseLeave={() => setTip(null)}>
            {Object.entries(TILES).map(([code, [c, r]]) => {
              const v = states.get(code);
              const known = geoScoped.some(g => g.code === code);
              const share = shares.get(code);
              const style = mapMode === "share" ? (share !== undefined ? shareColor(share) : {}) : v !== undefined ? tileColor(v) : {};
              const text = mapMode === "share" ? (share === undefined ? "" : `${share.toFixed(share < 10 ? 1 : 0)}%`) : v === undefined ? "" : el || !reached.has(code) ? money(v) : pct(reached.get(code)!);
              return (
                <div
                  key={code}
                  className={`ev-tile${known ? " hov" : ""}`}
                  style={{ gridColumn: c + 1, gridRow: r + 1, ...style }}
                  onMouseEnter={known ? e => { setWantMix(true); setTip({ code, x: e.clientX, y: e.clientY }); } : undefined}
                  onMouseMove={known ? e => setTip({ code, x: e.clientX, y: e.clientY }) : undefined}
                >
                  <span className="c">{code}</span>
                  <span className="n">{text}</span>
                </div>
              );
            })}
          </div>
          {tip && geoScoped.find(g => g.code === tip.code) ? <StateTip code={tip.code} row={geoScoped.find(g => g.code === tip.code)!} sel={mapCohort} mix={mix} x={tip.x} y={tip.y} hideReps={false} /* marketing logins do not exist on this branch; hide the RSM list for them once they do */ /> : null}
          <div className="ev-legend">
            {mapMode === "share" ? (
              <span><i style={{ background: "var(--vw-blue)" }} />Bigger share of revenue</span>
            ) : (
              <>
                <span><i style={{ background: BAD }} />Behind {refName}</span>
                <span><i style={{ background: GOOD }} />Ahead of {refName}</span>
              </>
            )}
            <span><i style={{ background: "var(--vw-gray-05)", border: "1px solid var(--vw-gray-10)" }} />{mapCohort === "all" && !selRep ? "No orders" : selRep ? "No clinics of this rep" : "None in this cohort"}</span>
          </div>
        </div>
        {repRows.length ? (
          <div className="ev-card ev-team" data-tour="ov-team">
            <div className="ev-sectitle">Team performance</div>
            <div className="ev-note" style={{ marginTop: 4, maxWidth: 640 }}>Revenue against each rep's own {refName}, {tab.label.toLowerCase()} ({shortDate(p.start)} – {shortDate(p.end)}). Bars run to ±50% of the {refName} to date{el ? "" : "; the figure is the share of the whole period's " + refName + " reached"}. Click a rep to show only their states on the map.</div>
            <div className="ev-team-head"><div>Rep</div><div style={{ textAlign: "right" }}>Clinics</div><div>Against {refName}</div><div style={{ textAlign: "right" }}>{el ? `vs ${refName}` : "of period"}</div></div>
            {repRows.map(r => {
              const w = (Math.min(Math.abs(r.pc), 50) / 50) * 50;
              const pos = r.pc >= 0;
              return (
                <div
                  className={`ev-team-row clickable${selRep === r.name ? " on" : ""}`}
                  key={r.name}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selRep === r.name}
                  title={selRep === r.name ? "Click to show every rep on the map" : `Show ${r.name}'s states on the map`}
                  onClick={() => setSelRep(cur => (cur === r.name ? null : r.name))}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelRep(cur => (cur === r.name ? null : r.name)); } }}
                >
                  <div className="nm">{r.name}</div>
                  <div className="cl">{int(r.clinics)}</div>
                  <div className="ev-bar"><div className="mid" /><div className="fill" style={{ left: `${pos ? 50 : 50 - w}%`, width: `${w}%`, background: tone(r.pc) }} /></div>
                  <div className="pc" style={{ color: tone(r.pc) }}>{el ? `${pos ? "+" : "-"}${Math.abs(r.pc).toFixed(1)}%` : pct(r.reached)}</div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {sc.families.length ? (
        <section data-tour="ov-families">
          <>
            <div className="ev-sechead">
              <div style={{ fontSize: 15, fontWeight: 500 }}>Product families</div>
              <div className="ev-secsub">Orders against the {refName}, by family. Grouped by what needs attention. Click one for its trend and whether it is ahead or behind. A blinking dot is a new or relaunched product; "behind trend" is a family below its own range.</div>
            </div>
            {(() => {
              // Arranged by what needs attention: behind first (largest order gap first), then watch, then on or above goal.
              const rows = sc.families.filter(x => !x.isNew).map(x => {
                const toDate = baseOn ? x.baselineOrders : x.expectedOrders;
                const shown = el ? toDate : toDate * sc.scale;
                const g = toDate ? x.orders / toDate - 1 : null;
                const mark = tileMark(x.family, ver);
                const cls = g === null ? "none" : g < -0.05 || mark === "behind" ? "bad" : g < 0 ? "watch" : "good";
                return { x, toDate, shown, g, cls, gap: toDate ? x.orders - (el ? toDate : shown) : 0 };
              });
              const groups = [
                { k: "bad", title: "Needs attention", sub: "below the " + refName + " or behind its own trend, biggest gap first", cmp: (a: (typeof rows)[number], c: (typeof rows)[number]) => a.gap - c.gap },
                { k: "watch", title: "Watch", sub: "slightly under the " + refName, cmp: (a: (typeof rows)[number], c: (typeof rows)[number]) => a.gap - c.gap },
                { k: "good", title: "On track or ahead", sub: "at or above the " + refName + ", best first", cmp: (a: (typeof rows)[number], c: (typeof rows)[number]) => c.gap - a.gap },
                { k: "none", title: "No " + refName + " to compare with", sub: "", cmp: (a: (typeof rows)[number], c: (typeof rows)[number]) => c.x.orders - a.x.orders },
              ];
              return groups.map(gr => {
                const list = rows.filter(r => r.cls === gr.k).sort(gr.cmp);
                if (!list.length) return null;
                return (
                  <div key={gr.k} style={{ marginBottom: 14 }}>
                    <div className="ev-secsub" style={{ margin: "4px 0 8px" }}><b style={{ color: "var(--text-primary)", fontSize: 14 }}>{gr.title} ({list.length})</b>{gr.sub ? ` · ${gr.sub}` : ""}</div>
                    <div className="ev-fams">
                      {list.map(({ x, toDate, shown, g }) => {
                        const pf = prevSc.families.find(y => y.family === x.family);
                        return (
                          <Kpi
                            key={x.family}
                            tour={`ov-fam-${slug(x.family)}`}
                            onClick={() => setFam(f => (f === x.family ? "" : x.family))}
                            on={sc.scoped && sc.family === x.family}
                            name={x.family}
                            onChart={() => setTrendFam(x.family)}
                            mark={tileMark(x.family, ver)}
                            badge={versionBadge(ver.byFamily.get(x.family), ver.asOf)}
                            value={`${int(x.orders)} orders`}
                            sub={!toDate ? `no ${refName}` : el ? `${int(shown)} ${refName} · ${g === null ? "—" : `${g >= 0 ? "+" : "-"}${Math.abs(g * 100).toFixed(1)}%`} vs ${refName}` : `${int(shown)} ${refName} for the period · ${pct((x.orders / (shown || 1)) * 100)} reached`}
                            color={g !== null && g < -0.05 ? BAD : undefined}
                            dot={g === null ? "var(--vw-gray-10)" : g >= 0 ? GOOD : g > -0.05 ? WARN : BAD}
                            trend={trendOf(x.orders / Math.max(1, sc.days), pf ? pf.orders / Math.max(1, prevSc.days) : null, true)}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              });
            })()}
            {trendFam ? <TrendDialog family={trendFam} teamLead={teamLead} ver={ver} onClose={() => setTrendFam(null)} /> : null}
            {sc.families.some(x => x.isNew) ? (
              <>
                <div className="ev-secsub" style={{ margin: "14px 0 8px" }}>New &amp; relaunched: launched or relaunched in the last 60 days (official dates), so no fair baseline yet, no goal or colour. Open the chart for the trend by version.</div>
                <div className="ev-fams">
                  {sc.families.filter(x => x.isNew).map(x => (
                    <Kpi key={x.family} tour={`ov-fam-${slug(x.family)}`} onClick={() => setFam(f => (f === x.family ? "" : x.family))} on={sc.scoped && sc.family === x.family} name={x.family} onChart={() => setTrendFam(x.family)} mark={tileMark(x.family, ver)} badge={versionBadge(ver.byFamily.get(x.family), ver.asOf)} value={`${int(x.orders)} orders`} sub={x.daysLive !== undefined ? `${x.relaunch ? "relaunched" : "launched"}${x.start ? ` ${shortDate(x.start)}` : ""} · ${x.daysLive} days live` : "new release"} dot="var(--vw-gray-30)" fill="new" />
                  ))}
                </div>
              </>
            ) : null}
          </>
        </section>
      ) : null}

      {sc.ready ? (
        <div className="ev-card" style={{ overflow: "hidden" }} data-tour="ov-scorecard">
          <div className="ev-sc-head">
            <div>
              <div className="ev-sectitle">Scorecard</div>
              <div className="ev-secsub" style={{ marginTop: 3 }}>Every pillar and metric for {scopeName}, {tab.label.toLowerCase()}. Cells that are a goal or baseline comparison follow the switches above; the ones tagged fixed keep their own rule.</div>
            </div>
            <div className="ev-legend" style={{ margin: 0 }}>
              <span><i style={{ background: GOOD, borderRadius: "50%" }} />On track</span>
              <span><i style={{ background: WARN, borderRadius: "50%" }} />Watch</span>
              <span><i style={{ background: BAD, borderRadius: "50%" }} />Behind</span>
              <span><i style={{ background: "var(--vw-gray-30)", borderRadius: "50%" }} />Where to act</span>
            </div>
          </div>
          {sc.scoped ? (
            <div className="ev-scope">
              <span>Scorecard scoped to <b>{sc.family}</b>. <i className="ev-famkey" /> Blue bar = follows {sc.family}; "all products" = not family-specific yet (retention and expansion).</span>
              <button type="button" className="ev-link" onClick={() => setFam("")}>Back to all products</button>
            </div>
          ) : null}
          {sc.rows.map(r => (
            <div className="ev-sc-row" key={r.pillar}>
              <div className="ev-sc-pillar">{r.pillar}</div>
              {r.cells.map(c => (
                <div className={`ev-sc-cell ev-t-${c.tone}${c.famScoped ? " is-fam" : ""}${c.ids?.length ? " ev-click" : ""}${open?.from === "cell" && open.sel.key === c.label ? " is-on" : ""}`} key={c.label} data-tour={`sc-${slug(c.label)}`} data-fz={sc.scoped && isFzFamily(sc.family) && c.label === "Cross-sell candidates" && c.ids?.length ? "ready" : undefined} onClick={c.ids?.length ? () => openList("cell", c.label) : undefined} title={c.ids?.length ? "Click for the clinics behind this number" : undefined}>
                  <div className="top"><span>{c.label}{sc.scoped && c.allProducts ? <em className="ev-rule">all products</em> : null}</span><i className="dot" style={{ background: TONE_DOT[c.tone] }} /></div>
                  <div className="val">{c.value}</div>
                  <div className="sub" style={{ color: c.tone === "bad" ? BAD : undefined }} title={c.sub}>{c.sub}</div>
                  {c.ref ? <div className={`ev-ref${c.ref.startsWith("fixed") ? " fixed" : ""}`}>{c.ref}</div> : null}
                  <Delta t={(() => {
                    const d = tag && prevSc.ready ? cellDelta(c, prevSc.rows.flatMap(r => r.cells).find(x => x.label === c.label), sc.days, prevSc.days) : null;
                    return d && tag ? { tag, txt: d.txt, good: d.good, perDay: c.flow } : null;
                  })()} />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {open?.from === "cell" ? <div className="ev-list" data-tour="ov-cell-list"><ExecClinicList sel={open.sel} sales={scope} periodId={p.id} onClose={() => setOpen(null)} /></div> : null}

      <section data-tour="ov-funnel">
        <div className="ev-sechead">
          <div className="ev-sectitle">New business funnel</div>
          <div className="ev-secsub">New clinics this window, signup to order 5, with the touches between each step.</div>
        </div>
        <div className="ev-funnel"><ProviderRetentionFunnel periodId={p.id} sales={scope} /></div>
      </section>

      {signals.length ? (
        <section data-tour="ov-signals">
          <div className="ev-sechead">
            <div style={{ display: "flex", gap: 12, alignItems: "baseline" }}>
              <div className="ev-sectitle">Growth signals</div>
              <div className="ev-secsub">From the Business Feed</div>
            </div>
            <button type="button" className="ev-link" onClick={onOpenFeed}>Open the Business Feed</button>
          </div>
          <div className="ev-grid3">
            {signals.map(s => (
              <div className="ev-sig" key={s.id}>
                <div className="hd" style={{ background: s.tone === "alert" ? "#fbf1f0" : "#eff7f1" }}>
                  <div className="tag">{s.tag}</div>
                  <div className="q">{s.q}</div>
                </div>
                <div className="a">{s.a}</div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

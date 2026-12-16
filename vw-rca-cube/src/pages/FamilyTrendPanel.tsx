import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";
import { familyMarkers, KeyFacts, weeklyFacts, StatusPill, statusSentence, useVersions, VersionPanel } from "./FamilyVersions";
import { pct as shareText, type FamilyMix } from "@/lib/coupon";
import "./exec.css";

const BAD = "var(--vw-error)";
/** The overall order volume: neutral and thick, behind the families' lines. */
const ALL_COLOR = "var(--vw-gray-60, #4b5563)";
const isBaseline = (f: string) => /baseline/i.test(f);
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const shortDate = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

type Bucket = { k: string; start: string; end: string; partial: boolean };
type OrderedWith = { family: string; orders: number; share: number; wOrd: number[]; mOrd: number[] };
type TrendData = { start: string; end: string; weeks: Bucket[]; months: Bucket[]; series: Record<string, { wOrd: number[]; wRev: number[]; mOrd: number[]; mRev: number[] }>; withTop?: Record<string, OrderedWith[]>; total?: { wOrd: number[]; wRev: number[]; mOrd: number[]; mRev: number[] }; both?: Record<string, { wOrd: number[]; mOrd: number[] }>; days?: string[]; bundles?: Record<string, Array<{ name: string; total: number; dOrd: number[] }>> };

/** What tells the families apart on the chart: colour, dash and a legend swatch, so colour is never the only cue. */
const LINE = [
  { color: "var(--vw-blue-hover)", dash: undefined as string | undefined },
  { color: "var(--fv-with-1)", dash: "7 4" },
  { color: "var(--fv-with-2)", dash: "2 3" },
  { color: "rgb(147, 51, 234)", dash: "10 3 2 3" },
];
/** The most families the trend compares at once (the cards' chart icons; a fifth pick replaces the oldest). */
export const MAX_TREND_FAMILIES = LINE.length;
/** The "ordered with" lines of a single family, in chip order. */
const WITH_STYLE = [
  { color: "var(--fv-with-2)", dash: "2 3" },
  { color: "var(--vw-gray-40, #6b7280)", dash: "6 4" },
];

/**
 * The product family trend, inline between the family cards and the scorecard (Shyam, 2026-12-04). One or two families since the
 * first of the year, on one chart, weekly or monthly, with each family's launch and relaunch dates marked. The cards' chart icons
 * add a family to it (a third replaces the oldest); a family on its own also gets the "ordered with" overlays. It does not
 * follow the period tabs. Used by the Overview (`teamLead`) and the Rep View (`sales`).
 */
export function TrendPanel({ families, onToggle, onClose, teamLead, sales, ver, mix, mixLabel, mixRange }: {
  families: string[];
  /** Each family's orders in the period selected on the page: bundle / not bundle and coupon (src/lib/coupon.ts familyMix). */
  mix?: Record<string, FamilyMix | null>;
  /** The selected period's name, e.g. "This month · Dec 1 – Dec 7". */
  mixLabel?: string;
  /** First and last day of the selected period; omitted or null = the whole year. Picks the top bundle of the period. */
  mixRange?: { start: string; end: string } | null;
  onToggle: (family: string) => void;
  onClose: () => void;
  teamLead?: string;
  /** One rep's book (a name) or "team:<lead>"; the Rep View passes its scope here. */
  sales?: string;
  ver: ReturnType<typeof useVersions>;
}) {
  const run = useRcaAction(api.familyTrend.familyTrend);
  const [data, setData] = useState<TrendData | null>(null);
  const [err, setErr] = useState("");
  const [grain, setGrain] = useState<"week" | "month">("week");
  const [scale, setScale] = useState<"orders" | "peak">("orders");
  const [cum, setCum] = useState(true);
  const [axis, setAxis] = useState<"launch" | "calendar">("launch");
  const [shown, setShown] = useState<string[]>([]);
  // The overall order volume of the scope on top of the families (right-hand axis), and, for two families, the orders holding either.
  const [overall, setOverall] = useState(true);
  const [combo, setCombo] = useState(false);
  // The point the pointer is over (an x position on the chart), for the readout of every line at that week or month.
  const [hov, setHov] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    setErr("");
    run({ password: pw(), ...(teamLead ? { teamLead } : {}), ...(sales ? { sales } : {}) })
      .then(d => live && setData(d as TrendData))
      .catch(e => live && setErr(String(e).slice(0, 160)));
    return () => { live = false; };
  }, [run, teamLead, sales]);
  const key = families.join("|");
  useEffect(() => setShown([]), [key]);

  // Two Baselines line up by weeks since launch (week 0 = the launch week, the relaunch week for a relaunched test), so their first
  // weeks compare directly; the switch brings the calendar back. Weekly only: a month has no week 0.
  const canAlign = families.length > 1 && families.every(isBaseline);
  const aligned = canAlign && axis === "launch";
  const g = aligned ? "week" : grain;
  const bkAll = data ? (g === "week" ? data.weeks : data.months) : [];
  const bucketOf = (d: string) => bkAll.reduce((k, b, j) => (b.k <= d ? j : k), -1);
  // Each family's own line starts where it started: its official launch date for a new product, else its first week or month with orders.
  const per = families.map((family, n) => {
    const sr = data?.series[family];
    const all = sr ? (g === "week" ? sr.wOrd : sr.mOrd) : [];
    const launch = ver.byFamily.get(family)?.events.find(e => e.kind === "new")?.start ?? (() => { const l = ver.launches.get(family); return l && !l.relaunch ? l.launch : null; })();
    const firstOrd = all.findIndex(v => v > 0);
    const firstLaunch = launch ? bucketOf(launch) : -1;
    const from = Math.max(0, firstOrd, firstLaunch);
    const leadDate = ver.launches.get(family)?.launch ?? launch;
    const lead = leadDate ? Math.max(0, bucketOf(leadDate)) : from;
    return { family, sr, all, from, lead, style: LINE[n] ?? LINE[LINE.length - 1], total: sr ? sr.wOrd.reduce((t, v) => t + v, 0) : 0 };
  });
  const origin = per.length ? Math.min(...per.map(p => p.from)) : 0;
  const bk = bkAll.slice(origin);
  /** Points of one line: x position, the bucket they come from, the raw orders and the value drawn (running total when cumulative). */
  const pointsOf = (all: number[], start: number, base: number) => {
    let run = 0;
    return all.slice(start).map((v, k) => { run += v; return { pos: start + k - base, ia: start + k, raw: v, v: cum ? run : v }; });
  };
  const lines = per.map(p => ({ ...p, pts: pointsOf(p.all, aligned ? p.lead : p.from, aligned ? p.lead : origin) }));
  const two = lines.length > 1;
  /** Three or four families: the facts become a 2 x 2 grid of small tiles (one figure per line) instead of one long line each. */
  const many = lines.length > 2;
  const peak = scale === "peak" && two;
  const peakOf = (pts: Array<{ v: number }>) => Math.max(1, ...pts.map(q => q.v));
  const norm = (p: (typeof lines)[number], v: number) => (peak ? (v / peakOf(p.pts)) * 100 : v);
  const n = Math.max(1, ...lines.map(p => (p.pts.length ? p.pts[p.pts.length - 1].pos + 1 : 0)));
  const withTop = !two && lines[0] ? data?.withTop?.[lines[0].family] ?? [] : [];
  const overlays = lines[0] ? withTop.map((w, k) => {
    const all = g === "week" ? w.wOrd : w.mOrd;
    return { ...w, ...WITH_STYLE[k], pts: pointsOf(all, lines[0].from, origin) };
  }).filter(w => shown.includes(w.family)) : [];
  const marks = aligned ? [] : lines.flatMap(p => familyMarkers(p.family, ver).map(m => ({ ...m, color: p.style.color, who: two ? p.family : "" })));

  // Overall volume: every order once, on the same buckets. It cannot sit on a weeks-since-launch axis (each family has its own week 0).
  const hasTotal = !!data?.total;
  const showAll = overall && hasTotal && !aligned && lines.some(p => p.sr);
  const totalAll = data?.total ? (g === "week" ? data.total.wOrd : data.total.mOrd) : [];
  const totalPts = showAll ? pointsOf(totalAll, origin, origin) : [];
  // Orders holding either of two families = A + B - the orders holding both, so none is counted twice.
  const bothArr = (data?.both && lines.length === 2 ? data.both[[lines[0].family, lines[1].family].sort().join("|")] : undefined);
  const bothAll = bothArr ? (g === "week" ? bothArr.wOrd : bothArr.mOrd) : lines.length === 2 && data ? totalAll.map(() => 0) : [];
  const eitherAll = lines.length === 2 ? lines[0].all.map((v, i) => v + (lines[1].all[i] ?? 0) - (bothAll[i] ?? 0)) : [];
  const comboOn = combo && two && !aligned && !!data?.both;
  const comboPts = comboOn ? pointsOf(eitherAll, origin, origin) : [];
  const fmt = (v: number) => (peak ? `${Math.round(v)}%` : int(v));
  const W = 960, H = 250 + 13 * Math.max(0, marks.length - 1), L = 48, R = showAll && !peak ? 58 : 28, T = 10 + 13 * Math.max(1, marks.length), B = 28;
  const maxFam = peak ? 100 : Math.max(1, ...lines.flatMap(p => p.pts.map(q => q.v)), ...overlays.flatMap(o => o.pts.map(q => q.v)), ...comboPts.map(q => q.v));
  const maxT = Math.max(1, ...totalPts.map(q => q.v));
  // Two axes would both stretch their line to the top and the lines would lie on each other. So the families get the lower part of the
  // chart and all orders the upper part: the left axis runs higher than the families' peak, by enough that their peak sits below the
  // lowest complete point of all orders (cumulative lines both start at zero, so a fixed factor there). Each axis still starts at 0.
  const sepOn = showAll && !peak;
  const floorT = Math.min(0.9, Math.min(...totalPts.filter(q => !bkAll[q.ia]?.partial).map(q => q.v / maxT), 1));
  const bandK = !sepOn ? 1 : cum ? 2.2 : Math.min(4, Math.max(1.6, 1 / (Math.max(0.2, floorT) * 0.85)));
  const max = maxFam * bandK;
  const yT = (v: number) => T + (1 - v / maxT) * (H - T - B);
  const x = (pos: number) => L + (n > 1 ? (pos / (n - 1)) * (W - L - R) : (W - L - R) / 2);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const partialAt = (ia: number) => !!bkAll[ia]?.partial;
  // Only complete buckets join a line; a partial one (the first or the current) is a hollow dot on the end of it. A running total
  // is real up to today, so it runs on to the partial point.
  const pathOf = (pts: Array<{ pos: number; ia: number; v: number }>, f: (v: number) => number = v => v) =>
    pts.filter(q => cum || !partialAt(q.ia)).map((q, k) => `${k ? "L" : "M"}${x(q.pos).toFixed(1)},${y(f(q.v)).toFixed(1)}`).join(" ");
  const label = (pos: number) => (aligned ? `Wk ${pos}` : g === "week" ? shortDate(bk[pos]?.k ?? "") : new Date(`${bk[pos]?.k}T00:00:00Z`).toLocaleString("en-US", { month: "short", timeZone: "UTC" }));
  const every = Math.max(1, Math.ceil(n / 14));
  const whenIa = (ia: number) => { const b = bkAll[ia]; return `${g === "week" ? "Week of " : ""}${shortDate(b.start)}${b.end !== b.start ? ` – ${shortDate(b.end)}` : ""}`; };
  /** Where a date falls on the x axis (calendar view): between the points of its bucket and the next, by how far into the bucket it is. */
  const xOfDate = (d: string): number | null => {
    const i = bk.reduce((k, b, j) => (b.k <= d ? j : k), -1);
    if (i < 0 || d > bk[bk.length - 1].end) return null;
    const len = (Date.parse(bk[i + 1]?.k ?? bk[i].end) - Date.parse(bk[i].k)) / 864e5 || 1;
    const f = Math.min(1, (Date.parse(d) - Date.parse(bk[i].k)) / 864e5 / len);
    return i + 1 < bk.length ? x(i) + f * (x(i + 1) - x(i)) : x(i);
  };
  const hoverRows = hov === null ? [] : [
    ...lines.map(p => ({ name: p.family, color: p.style.color, q: p.pts.find(q => q.pos === hov), peakV: peak ? peakOf(p.pts) : 0 })),
    ...(comboOn ? [{ name: "Both combined", color: "var(--text-primary)", q: comboPts.find(q => q.pos === hov), peakV: peak ? peakOf(comboPts) : 0 }] : []),
    ...overlays.map(o => ({ name: `with ${o.family}`, color: o.color, q: o.pts.find(q => q.pos === hov), peakV: 0 })),
    ...(showAll ? [{ name: "All orders", color: ALL_COLOR, q: totalPts.find(q => q.pos === hov), peakV: peak ? maxT : 0 }] : []),
  ].filter((r): r is typeof r & { q: NonNullable<typeof r.q> } => !!r.q);
  const hovIa = hoverRows[0]?.q.ia;
  const hovHead = hovIa === undefined ? "" : aligned ? `Week ${hov} · ${whenIa(hovIa)}` : whenIa(hovIa);
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * W;
    setHov(Math.max(0, Math.min(n - 1, Math.round(((sx - L) / (W - L - R)) * (n - 1)))));
  };
  const toggleWith = (f: string) => setShown(cur => (cur.includes(f) ? cur.filter(h => h !== f) : [...cur, f]));
  /** Most-ordered named bundle of a family in the selected period (from the year's top six). */
  const topBundleOf = (family: string) => {
    let name = "", best = 0;
    if (data?.days && data.bundles?.[family]) {
      for (const b of data.bundles[family]) {
        let n = 0;
        data.days.forEach((d, i) => { if (!mixRange || (d >= mixRange.start && d <= mixRange.end)) n += b.dOrd[i] ?? 0; });
        if (n > best) { best = n; name = b.name; }
      }
    }
    return name;
  };
  const first = lines[0];
  const sub = data && first ? (aligned ? "Weeks since launch (week 0 = launch week)" : `${shortDate(bk[0]?.start ?? data.start)} – ${shortDate(data.end)}${origin > 0 ? ", from when the earliest started selling" : ""}`) : "Loading";
  const kind = cum ? "Cumulative orders" : `Orders per ${g}`;

  return (
    <section className="ev-card ev-trendpanel" aria-label="Product family trend" data-tour="ov-trend">
      <div className="ev-trhead">
        <div>
          <div className="ev-sectitle">Trend{two ? `: comparing ${["", "", "two", "three", "four"][lines.length] ?? lines.length} families` : ""}</div>
          <div className="ev-secsub" style={{ marginTop: 2 }}>{kind} · {sub}</div>
        </div>
        <div className="ev-trtools">
          <div className="ev-seg" role="group" aria-label="Period size">
            <button type="button" className={g === "week" ? "is-on" : ""} onClick={() => setGrain("week")}>Weekly</button>
            <button type="button" className={g === "month" ? "is-on" : ""} disabled={aligned} title={aligned ? "Weeks since launch is weekly. Switch the axis to Calendar for months." : undefined} onClick={() => setGrain("month")}>Monthly</button>
          </div>
          <div className="ev-seg" role="group" aria-label="Running total" title="Per period: orders in each week or month. Cumulative: the running total since the family started.">
            <button type="button" className={!cum ? "is-on" : ""} onClick={() => setCum(false)}>Per {g}</button>
            <button type="button" className={cum ? "is-on" : ""} onClick={() => setCum(true)}>Cumulative</button>
          </div>
          {canAlign ? (
            <div className="ev-seg" role="group" aria-label="X axis" title="Weeks since launch: week 0 is each Baseline's launch week (the relaunch week for a relaunched one), so the same week of life compares directly.">
              <button type="button" className={aligned ? "is-on" : ""} onClick={() => setAxis("launch")}>Weeks since launch</button>
              <button type="button" className={!aligned ? "is-on" : ""} onClick={() => setAxis("calendar")}>Calendar</button>
            </div>
          ) : null}
          {two ? (
            <div className="ev-seg" role="group" aria-label="Scale" title={`Orders: one shared axis. ${cum ? "% of total" : "% of peak"}: each family against its own ${cum ? "total" : "best week"}, to compare shapes when one is much bigger.`}>
              <button type="button" className={scale === "orders" ? "is-on" : ""} onClick={() => setScale("orders")}>Orders</button>
              <button type="button" className={scale === "peak" ? "is-on" : ""} onClick={() => setScale("peak")}>{cum ? "% of total" : "% of peak"}</button>
            </div>
          ) : null}
          <button type="button" className="ev-modal-x" onClick={onClose} aria-label="Close the trend">×</button>
        </div>
      </div>
      <div className="ev-trchips" role="group" aria-label="Families on the chart">
        {lines.map(p => (
          <span key={p.family} className="ev-trchip" style={{ borderColor: p.style.color }}>
            <svg width="26" height="8" aria-hidden="true"><line x1="1" x2="25" y1="4" y2="4" stroke={p.style.color} strokeWidth="3" strokeDasharray={p.style.dash} /></svg>
            {p.family}{sepOn ? <small className="ev-trax">left axis</small> : null}
            <button type="button" onClick={() => onToggle(p.family)} aria-label={`Remove ${p.family} from the chart`}>×</button>
          </span>
        ))}
        {hasTotal ? (
          <button type="button" className={`ev-trchip ev-trtoggle${showAll ? " is-on" : ""}`} aria-pressed={overall} disabled={aligned} style={{ borderColor: ALL_COLOR }}
            title={aligned ? "All orders are by calendar week, so they cannot sit on a weeks-since-launch axis. Switch the axis to Calendar." : "Every order of the scope once, whatever it holds, on the right-hand axis. Compare its shape with the families to see what drives it."}
            onClick={() => setOverall(o => !o)}>
            <svg width="26" height="8" aria-hidden="true"><line x1="1" x2="25" y1="4" y2="4" stroke={ALL_COLOR} strokeWidth="4" strokeOpacity="0.55" /></svg>
            All orders{sepOn ? <small className="ev-trax">right axis</small> : null}
          </button>
        ) : null}
        {lines.length === 2 && data?.both ? (
          <button type="button" className={`ev-trchip ev-trtoggle${comboOn ? " is-on" : ""}`} aria-pressed={combo} disabled={aligned} style={{ borderColor: "var(--text-primary)" }}
            title="Orders holding either family, each counted once (an order with both is not counted twice)."
            onClick={() => setCombo(o => !o)}>
            <svg width="26" height="8" aria-hidden="true"><line x1="1" x2="25" y1="4" y2="4" stroke="var(--text-primary)" strokeWidth="2" strokeDasharray="1 3" /></svg>
            Both combined{sepOn ? <small className="ev-trax">left axis</small> : null}
          </button>
        ) : null}
        {!two ? <span className="ev-trhint">Click the chart icon on more cards to compare up to {MAX_TREND_FAMILIES} families here.</span> : <span className="ev-trhint">{lines.length < MAX_TREND_FAMILIES ? `Up to ${MAX_TREND_FAMILIES} families. ` : `A ${["", "", "third", "fourth", "fifth"][MAX_TREND_FAMILIES] ?? "next"} pick replaces the oldest.`}</span>}
      </div>

      {many && mixLabel && lines.some(p => mix?.[p.family]) ? <div className="ev-trcap">Bundle and coupon orders are for {mixLabel}.</div> : null}
      <div className={`ev-trfacts${two ? " two" : ""}${many ? " many" : ""}`}>
        {lines.map(p => {
          // The last complete week or month, from the raw orders (not the running total).
          const lastFull = [...p.pts].reverse().find(q => !partialAt(q.ia));
          const sentence = statusSentence(p.family, ver);
          return (
            many ? (
              <div key={p.family} className="ev-trfact many" style={{ borderLeftColor: p.style.color }}>
                <div className="fv-headline"><b>{p.family}</b><StatusPill family={p.family} v={ver} /></div>
                {data && p.sr ? (
                  <>
                    <div className="ev-trstat"><b>{int(p.total)}</b> orders {p.from > 0 ? "since it started" : "this year"}{lastFull ? <> · <b>{int(lastFull.raw)}</b> last full {g}</> : null}</div>
                    {(() => {
                      const m = mix?.[p.family];
                      const top = topBundleOf(p.family);
                      return m ? (
                        <>
                          {m.bundle ? <div className="ev-trstat"><b>{int(m.bundle.n)}</b> bundle orders ({shareText(m.bundle.share)}){top ? <small> top: {top}</small> : null}</div> : null}
                          {m.coupon ? <div className="ev-trstat"><b>{int(m.coupon.n)}</b> coupon orders ({shareText(m.coupon.share)})</div> : null}
                        </>
                      ) : null;
                    })()}
                  </>
                ) : null}
                {sentence ? <div className="fv-sentence">{sentence}</div> : null}
              </div>
            ) : (
            <div key={p.family} className="ev-trfact">
              <div className="fv-headline">
                <b>{data && p.sr ? `${two ? `${p.family}: ` : ""}${int(p.total)} orders ${p.from > 0 ? "since it started" : "this year"}${lastFull ? ` · ${int(lastFull.raw)} last full ${g}` : ""}` : " "}</b>
                <StatusPill family={p.family} v={ver} />
              </div>
              {(() => {
                const m = mix?.[p.family];
                if (!m || !mixLabel) return null;
                const topBundle = topBundleOf(p.family);
                const parts = [
                  m.bundle ? `${int(m.bundle.n)} bundle orders (${shareText(m.bundle.share)}${topBundle ? ` – top: ${topBundle}` : ""})` : "",
                  m.coupon ? `${int(m.coupon.n)} coupon orders (${shareText(m.coupon.share)})` : "",
                ].filter(Boolean);
                if (!parts.length) return null;
                return <div className="fv-headline fv-headline-mix" title={`Of ${int(m.orders)} orders in ${mixLabel}`}><b>{parts.join(" · ")}<span> in {mixLabel}</span></b></div>;
              })()}
              {sentence ? <div className="fv-sentence">{sentence}</div> : null}
            </div>
            )
          );
        })}
      </div>

      {withTop.length && first ? (
        <div className="fv-with" role="group" aria-label="Zoomers most often on the same orders">
          <span className="fv-with-k">Ordered with</span>
          {withTop.map((w, k) => {
            const on = shown.includes(w.family);
            return (
              <button key={w.family} type="button" className={`fv-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => toggleWith(w.family)}
                title={`${int(w.orders)} of ${first.family}'s ${int(first.total)} orders this year also held ${w.family}. Click to ${on ? "hide" : "show"} them on the chart.`}>
                <i style={{ borderTopColor: WITH_STYLE[k].color, borderTopStyle: k ? "dotted" : "dashed" }} />#{k + 1} {w.family} · {Math.round(w.share * 100)}%
              </button>
            );
          })}
        </div>
      ) : null}

      {err ? <div className="ev-note" style={{ color: BAD }}>Could not load the trend: {err}</div> : !data ? <div className="ev-note">Loading the trend…</div> : !lines.some(p => p.sr) ? <div className="ev-note">No orders for {families.join(" or ")} this year.</div> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="ev-trend" role="img" onMouseMove={onMove} onMouseLeave={() => setHov(null)} aria-label={`${families.join(" and ")}: ${kind.toLowerCase()}`}>
          {[0, 0.5, 1].map(f => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(maxFam * f)} y2={y(maxFam * f)} stroke="var(--vw-gray-10)" strokeWidth={1} />
              <text x={L - 6} y={y(maxFam * f) + 4} textAnchor="end" fontSize={10} fill="var(--text-tertiary)">{fmt(maxFam * f)}</text>
            </g>
          ))}
          {sepOn ? (
            <g fontSize={9} fontWeight={600}>
              <text x={L} y={T - 8} textAnchor="end" fill="var(--text-tertiary)">LEFT AXIS</text>
              <text x={W - R + 6} y={T - 8} fill={ALL_COLOR}>RIGHT AXIS</text>
            </g>
          ) : null}
          {showAll && !peak ? [0, 0.5, 1].map(f => (
            <text key={f} x={W - R + 6} y={yT(maxT * f) + 4} fontSize={10} fill={ALL_COLOR}>{int(maxT * f)}</text>
          )) : null}
          {aligned ? (
            <g>
              <line x1={x(0)} x2={x(0)} y1={T - 4} y2={H - B} stroke="var(--text-primary)" strokeWidth={1} strokeDasharray="3 3" />
              <text x={x(0) + 4} y={T + 6} fontSize={10} fill="var(--text-primary)">Launch (week 0)</text>
            </g>
          ) : null}
          {marks.map((m, k) => {
            const mx = xOfDate(m.date);
            if (mx === null) return null;
            const right = mx > W - 190;
            return (
              <g key={`${m.who}${m.label}${m.date}`}>
                <line x1={mx} x2={mx} y1={4 + 13 * k} y2={H - B} stroke={m.color} strokeWidth={1} strokeDasharray="3 3" />
                <text x={right ? mx - 4 : mx + 4} y={13 + 13 * k} fontSize={10} fill="var(--text-primary)" textAnchor={right ? "end" : "start"}>{m.who ? `${m.who}: ` : ""}{m.label}</text>
              </g>
            );
          })}
          {showAll ? (
            <g>
              <path d={totalPts.filter(q => cum || !partialAt(q.ia)).map((q, k) => `${k ? "L" : "M"}${x(q.pos).toFixed(1)},${yT(q.v).toFixed(1)}`).join(" ")} fill="none" stroke={ALL_COLOR} strokeOpacity={0.55} strokeWidth={4} strokeLinejoin="round" />
              {totalPts.map(q => (
                <circle key={q.ia} cx={x(q.pos)} cy={yT(q.v)} r={partialAt(q.ia) ? 3.5 : 2.5} fill={partialAt(q.ia) ? "var(--vw-white)" : ALL_COLOR} stroke={ALL_COLOR} strokeWidth={partialAt(q.ia) ? 1.5 : 0} opacity={0.75}>
                  <title>{`All orders, ${whenIa(q.ia)}: ${int(q.v)} ${cum ? `orders so far (${int(q.raw)} in the ${g})` : "orders"}${partialAt(q.ia) ? " (partial period)" : ""}`}</title>
                </circle>
              ))}
            </g>
          ) : null}
          {comboOn ? (
            <g>
              <path d={pathOf(comboPts, v => (peak ? (v / peakOf(comboPts)) * 100 : v))} fill="none" stroke="var(--text-primary)" strokeWidth={2} strokeDasharray="1 4" strokeLinecap="round" />
            </g>
          ) : null}
          {overlays.map(o => (
            <g key={o.family}>
              <path d={pathOf(o.pts)} fill="none" stroke={o.color} strokeWidth={2} strokeDasharray={o.dash} />
              {o.pts.map(q => (
                <circle key={q.ia} cx={x(q.pos)} cy={y(q.v)} r={3} fill={partialAt(q.ia) ? "var(--vw-white)" : o.color} stroke={o.color} strokeWidth={partialAt(q.ia) ? 1.5 : 0}>
                  <title>{`${whenIa(q.ia)}: ${int(q.v)} ${cum ? "orders so far" : "orders"} with ${o.family}${partialAt(q.ia) ? " (partial period)" : ""}`}</title>
                </circle>
              ))}
            </g>
          ))}
          {lines.map(p => (
            <g key={p.family}>
              <path d={pathOf(p.pts, v => norm(p, v))} fill="none" stroke={p.style.color} strokeWidth={2.25} strokeDasharray={p.style.dash} />
              {p.pts.map(q => (
                <circle key={q.ia} cx={x(q.pos)} cy={y(norm(p, q.v))} r={partialAt(q.ia) ? 4 : 3} fill={partialAt(q.ia) ? "var(--vw-white)" : p.style.color} stroke={p.style.color} strokeWidth={partialAt(q.ia) ? 1.5 : 0}>
                  <title>{`${p.family}, ${aligned ? `week ${q.pos} (${whenIa(q.ia)})` : whenIa(q.ia)}: ${int(q.v)} ${cum ? `orders so far (${int(q.raw)} in the ${g})` : "orders"}${peak ? ` · ${Math.round(norm(p, q.v))}% of its ${cum ? "total" : "peak"}` : ""}${partialAt(q.ia) ? " (partial period)" : ""}`}</title>
                </circle>
              ))}
            </g>
          ))}
          {hov !== null && hoverRows.length ? (() => {
            const hx = x(hov);
            const w = 280, lh = 16, h = 26 + hoverRows.length * lh;
            const bx = hx > W / 2 ? hx - 12 - w : hx + 12;
            return (
              <g pointerEvents="none">
                <line x1={hx} x2={hx} y1={T - 4} y2={H - B} stroke="var(--text-tertiary)" strokeWidth={1} strokeDasharray="2 3" />
                {hoverRows.map(r => <circle key={r.name} cx={hx} cy={r.name === "All orders" ? yT(r.q.v) : y(peak && r.peakV ? (r.q.v / r.peakV) * 100 : r.q.v)} r={4.5} fill="none" stroke={r.color} strokeWidth={2} />)}
                <rect x={bx} y={T} width={w} height={h} rx={6} fill="var(--vw-white)" stroke="var(--vw-gray-20, #d1d5db)" />
                <text x={bx + 10} y={T + 17} fontSize={11} fontWeight={600} fill="var(--text-primary)">{hovHead}{hoverRows.some(r => r.q.ia >= 0 && partialAt(r.q.ia)) ? " (partial)" : ""}</text>
                {hoverRows.map((r, k) => (
                  <g key={r.name} transform={`translate(${bx + 10},${T + 17 + (k + 1) * lh})`}>
                    <rect x={0} y={-8} width={10} height={4} rx={2} fill={r.color} />
                    <text x={16} y={0} fontSize={11} fill="var(--text-secondary)">{r.name.length > 24 ? `${r.name.slice(0, 23)}…` : r.name}</text>
                    <text x={w - 20} y={0} fontSize={11} textAnchor="end" fill="var(--text-primary)" fontWeight={600}>
                      {int(r.q.v)}{cum ? ` (${int(r.q.raw)} in ${g})` : ""}{peak && r.peakV ? ` · ${Math.round((r.q.v / r.peakV) * 100)}%` : ""}
                    </text>
                  </g>
                ))}
              </g>
            );
          })() : null}
          {Array.from({ length: n }, (_, pos) => (pos % every === 0 ? <text key={pos} x={x(pos)} y={H - 8} textAnchor="middle" fontSize={10} fill="var(--text-tertiary)">{label(pos)}</text> : null))}
        </svg>
      )}
      {data && hasTotal && overall && !aligned && lines.some(p => p.sr) ? <Contribution data={data} lines={lines.map(p => p.family)} g={g} bk={bkAll} bothAll={bothAll} /> : null}
      {aligned && data ? <div className="ev-trhint" style={{ marginTop: 4 }}>Week 0 is each Baseline's launch week (the relaunch week for a relaunched test), so a later launch has a shorter line. Hollow dots are the current, unfinished week.</div> : null}

      <details className="fv-more">
        <summary title="Weekly orders, full weeks only, middle week of each side. Hollow dots are partial periods. An order with several families counts under each. Recent weeks can still rise as late orders post.">Performance and versions</summary>
        {lines.map(p => {
          const v = ver.byFamily.get(p.family);
          return (
            <div key={p.family} className="ev-trdetail">
              {two ? <div className="ev-secsub"><b style={{ color: "var(--text-primary)" }}>{p.family}</b></div> : null}
              <KeyFacts items={data && p.sr ? weeklyFacts(p.family, ver, data.weeks, p.sr.wOrd) : []} />
              {v ? <VersionPanel b={v} lean /> : null}
            </div>
          );
        })}
      </details>
    </section>
  );
}

/**
 * Is a rise or fall in the overall volume coming from the picked families? The last few complete weeks (months) against the same
 * number before them: the change in all orders, and how much of it each family, both together, and everything else account for.
 */
function Contribution({ data, lines, g, bk, bothAll }: { data: TrendData; lines: string[]; g: "week" | "month"; bk: Bucket[]; bothAll: number[] }) {
  const tot = data.total;
  if (!tot) return null;
  const arrOf = (f: string) => { const sr = data.series[f]; return sr ? (g === "week" ? sr.wOrd : sr.mOrd) : bk.map(() => 0); };
  const all = g === "week" ? tot.wOrd : tot.mOrd;
  const full = bk.map((b, i) => (b.partial ? -1 : i)).filter(i => i >= 0);
  const K = Math.min(g === "week" ? 4 : 2, Math.floor(full.length / 2));
  if (K < 1) return null;
  const recent = full.slice(-K), prior = full.slice(-2 * K, -K);
  const sum = (a: number[], ix: number[]) => ix.reduce((t, i) => t + (a[i] ?? 0), 0);
  const items: Array<{ name: string; arr: number[]; strong?: boolean }> = [{ name: "All orders", arr: all, strong: true }, ...lines.map(f => ({ name: f, arr: arrOf(f) }))];
  if (lines.length === 2) items.push({ name: "Both together", arr: arrOf(lines[0]).map((v, i) => v + arrOf(lines[1])[i] - (bothAll[i] ?? 0)) });
  const sel = items[items.length - 1];
  const rest = all.map((v, i) => v - (lines.length === 2 ? sel.arr[i] : arrOf(lines[0])[i]));
  const rows = [...items, { name: "Everything else", arr: rest }].map(it => ({ ...it, now: sum(it.arr, recent), before: sum(it.arr, prior) }));
  const dAll = rows[0].now - rows[0].before;
  const pct = (a: number, b: number) => (b > 0 ? `${a >= b ? "+" : "-"}${Math.abs(Math.round((a / b - 1) * 100))}%` : "n/a");
  const signed = (n: number) => `${n >= 0 ? "+" : "-"}${int(Math.abs(n))}`;
  const unit = g === "week" ? "weeks" : "months";
  const share = (d: number) => (Math.abs(dAll) < 1 ? "" : d * dAll < 0 ? "went the other way" : `${Math.round((d / dAll) * 100)}%`);
  const picked = rows[rows.length - 2];
  const rest_ = rows[rows.length - 1];
  const dPicked = picked.now - picked.before;
  const flat = rows[0].before > 0 && Math.abs(rows[0].now / rows[0].before - 1) < 0.02;
  const verdict = flat
    ? `All orders are about flat (${pct(rows[0].now, rows[0].before)}), so there is no trend to explain.`
    : `All orders are ${dAll >= 0 ? "up" : "down"} ${pct(rows[0].now, rows[0].before).slice(1)} (${signed(dAll)} orders). ${picked.name === "Both together" ? "The two picked families together" : picked.name} ${dPicked * dAll < 0 ? "moved the other way" : `${Math.abs(dPicked) >= Math.abs(dAll) ? "account" + (picked.name === "Both together" ? "" : "s") + " for all of it" : `account${picked.name === "Both together" ? "" : "s"} for ${share(dPicked)} of it`}`}; everything else ${rest_.now - rest_.before === 0 ? "did not change" : (rest_.now - rest_.before) * dAll < 0 ? "went the other way" : `accounts for ${share(rest_.now - rest_.before)}`}.`;
  return (
    <div className="ev-trcontrib" role="region" aria-label="What is driving the overall order volume">
      <div className="ev-trcontrib-h">{verdict}</div>
      <table>
        <thead><tr><th>Last {K} full {unit} against the {K} before</th><th>Orders</th><th>Before</th><th>Change</th><th>Share of the overall change</th></tr></thead>
        <tbody>
          {rows.map((r, i) => {
            const d = r.now - r.before;
            return (
              <tr key={r.name} className={i === 0 ? "all" : undefined}>
                <th>{r.name}</th><td>{int(r.now)}</td><td>{int(r.before)}</td><td>{signed(d)} ({pct(r.now, r.before)})</td><td>{i === 0 ? "" : share(d)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="ev-trhint">An order holding two families counts under each, so single families can add up to more than all orders; "Both together" counts such an order once. Recent weeks can still rise as late orders post.</div>
    </div>
  );
}

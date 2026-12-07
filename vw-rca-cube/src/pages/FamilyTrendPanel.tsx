import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";
import { familyMarkers, KeyFacts, weeklyFacts, StatusPill, statusSentence, useVersions, VersionPanel } from "./FamilyVersions";
import { pct as shareText, type FamilyMix } from "@/lib/coupon";
import "./exec.css";

const BAD = "var(--vw-error)";
const isBaseline = (f: string) => /baseline/i.test(f);
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const shortDate = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

type Bucket = { k: string; start: string; end: string; partial: boolean };
type OrderedWith = { family: string; orders: number; share: number; wOrd: number[]; mOrd: number[] };
type TrendData = { start: string; end: string; weeks: Bucket[]; months: Bucket[]; series: Record<string, { wOrd: number[]; wRev: number[]; mOrd: number[]; mRev: number[] }>; withTop?: Record<string, OrderedWith[]>; days?: string[]; bundles?: Record<string, Array<{ name: string; total: number; dOrd: number[] }>> };

/** What tells the families apart on the chart: colour, dash and a legend swatch, so colour is never the only cue. */
const LINE = [
  { color: "var(--vw-blue-hover)", dash: undefined as string | undefined },
  { color: "var(--fv-with-1)", dash: "7 4" },
];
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
  const [cum, setCum] = useState(false);
  const [axis, setAxis] = useState<"launch" | "calendar">("launch");
  const [shown, setShown] = useState<string[]>([]);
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
    return { family, sr, all, from, lead, style: LINE[n] ?? LINE[1], total: sr ? sr.wOrd.reduce((t, v) => t + v, 0) : 0 };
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

  const fmt = (v: number) => (peak ? `${Math.round(v)}%` : int(v));
  const W = 960, H = 250 + 13 * Math.max(0, marks.length - 1), L = 48, R = 28, T = 10 + 13 * Math.max(1, marks.length), B = 28;
  const max = peak ? 100 : Math.max(1, ...lines.flatMap(p => p.pts.map(q => q.v)), ...overlays.flatMap(o => o.pts.map(q => q.v)));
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
  const toggleWith = (f: string) => setShown(cur => (cur.includes(f) ? cur.filter(h => h !== f) : [...cur, f]));
  const first = lines[0];
  const sub = data && first ? (aligned ? "Weeks since launch (week 0 = launch week)" : `${shortDate(bk[0]?.start ?? data.start)} – ${shortDate(data.end)}${origin > 0 ? ", from when the earliest started selling" : ""}`) : "Loading";
  const kind = cum ? "Cumulative orders" : `Orders per ${g}`;

  return (
    <section className="ev-card ev-trendpanel" aria-label="Product family trend" data-tour="ov-trend">
      <div className="ev-trhead">
        <div>
          <div className="ev-sectitle">Trend{two ? ": comparing two families" : ""}</div>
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
            {p.family}
            <button type="button" onClick={() => onToggle(p.family)} aria-label={`Remove ${p.family} from the chart`}>×</button>
          </span>
        ))}
        {!two ? <span className="ev-trhint">Click the chart icon on a second card to compare it here.</span> : <span className="ev-trhint">A third pick replaces the oldest.</span>}
      </div>

      <div className={`ev-trfacts${two ? " two" : ""}`}>
        {lines.map(p => {
          // The last complete week or month, from the raw orders (not the running total).
          const lastFull = [...p.pts].reverse().find(q => !partialAt(q.ia));
          const sentence = statusSentence(p.family, ver);
          return (
            <div key={p.family} className="ev-trfact">
              <div className="fv-headline">
                <b>{data && p.sr ? `${two ? `${p.family}: ` : ""}${int(p.total)} orders ${p.from > 0 ? "since it started" : "this year"}${lastFull ? ` · ${int(lastFull.raw)} last full ${g}` : ""}` : " "}</b>
                <StatusPill family={p.family} v={ver} />
              </div>
              {(() => {
                const m = mix?.[p.family];
                if (!m || !mixLabel) return null;
                // Most-ordered named bundle of this family in the selected period (from the year's top six).
                let topBundle = "";
                if (data?.days && data.bundles?.[p.family]) {
                  let best = 0;
                  for (const b of data.bundles[p.family]) {
                    let n = 0;
                    data.days.forEach((d, i) => { if (!mixRange || (d >= mixRange.start && d <= mixRange.end)) n += b.dOrd[i] ?? 0; });
                    if (n > best) { best = n; topBundle = b.name; }
                  }
                }
                const parts = [
                  m.bundle ? `${int(m.bundle.n)} bundle orders (${shareText(m.bundle.share)}${topBundle ? ` – top: ${topBundle}` : ""})` : "",
                  m.coupon ? `${int(m.coupon.n)} coupon orders (${shareText(m.coupon.share)})` : "",
                ].filter(Boolean);
                if (!parts.length) return null;
                return <div className="fv-headline fv-headline-mix" title={`Of ${int(m.orders)} orders in ${mixLabel}`}><b>{parts.join(" · ")}<span> in {mixLabel}</span></b></div>;
              })()}
              {sentence ? <div className="fv-sentence">{sentence}</div> : null}
            </div>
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
        <svg viewBox={`0 0 ${W} ${H}`} className="ev-trend" role="img" aria-label={`${families.join(" and ")}: ${kind.toLowerCase()}`}>
          {[0, 0.5, 1].map(f => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke="var(--vw-gray-10)" strokeWidth={1} />
              <text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize={10} fill="var(--text-tertiary)">{fmt(max * f)}</text>
            </g>
          ))}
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
          {Array.from({ length: n }, (_, pos) => (pos % every === 0 ? <text key={pos} x={x(pos)} y={H - 8} textAnchor="middle" fontSize={10} fill="var(--text-tertiary)">{label(pos)}</text> : null))}
        </svg>
      )}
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

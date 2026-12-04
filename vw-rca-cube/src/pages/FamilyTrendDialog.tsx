import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";
import { familyMarkers, KeyFacts, weeklyFacts, StatusPill, statusSentence, useVersions, VersionPanel, type VersionBase } from "./FamilyVersions";
import "./exec.css";

const BAD = "var(--vw-error)";
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const shortDate = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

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
export function TrendDialog({ family, teamLead, sales, onClose, ver, coupon }: { family: string; teamLead?: string; sales?: string; onClose: () => void; ver: ReturnType<typeof useVersions>;
  /** Coupon orders of this family in the period selected on the page (src/lib/coupon.ts); the chart itself does not follow the period tabs. */
  coupon?: { text: string; label: string } | null }) {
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
    run({ password: pw(), ...(teamLead ? { teamLead } : {}), ...(sales ? { sales } : {}) })
      .then(d => live && setData(d as TrendData))
      .catch(e => live && setErr(String(e).slice(0, 160)));
    return () => { live = false; };
  }, [run, teamLead, sales]);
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
        {coupon ? <div className="fv-coupon" title="Orders of this family placed with a coupon in the period selected on the page">Coupon orders · {coupon.label}: <b>{coupon.text}</b></div> : null}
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

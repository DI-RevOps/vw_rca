import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { pw } from "./gatePw";
import { familyMarkers, KeyFacts, weeklyFacts, StatusPill, statusSentence, useVersions, VersionPanel } from "./FamilyVersions";
import "./exec.css";

const BAD = "var(--vw-error)";
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const shortDate = (s: string) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

type Bucket = { k: string; start: string; end: string; partial: boolean };
type OrderedWith = { family: string; orders: number; share: number; wOrd: number[]; mOrd: number[] };
type TrendData = { start: string; end: string; weeks: Bucket[]; months: Bucket[]; series: Record<string, { wOrd: number[]; wRev: number[]; mOrd: number[]; mRev: number[] }>; withTop?: Record<string, OrderedWith[]> };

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
export function TrendPanel({ families, onToggle, onClose, teamLead, sales, ver }: {
  families: string[];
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

  const bkAll = data ? (grain === "week" ? data.weeks : data.months) : [];
  // Each family's own line starts where it started: its official launch date for a new product, else its first week or month with orders.
  const per = families.map((family, n) => {
    const s = data?.series[family];
    const all = s ? (grain === "week" ? s.wOrd : s.mOrd) : [];
    const launch = ver.byFamily.get(family)?.events.find(e => e.kind === "new")?.start ?? (() => { const l = ver.launches.get(family); return l && !l.relaunch ? l.launch : null; })();
    const firstOrd = all.findIndex(v => v > 0);
    const firstLaunch = launch ? bkAll.reduce((k, b, j) => (b.k <= launch ? j : k), -1) : -1;
    return { family, s, all, launch, from: Math.max(0, firstOrd, firstLaunch), style: LINE[n] ?? LINE[1], total: s ? s.wOrd.reduce((t, v) => t + v, 0) : 0 };
  });
  const i0 = per.length ? Math.min(...per.map(p => p.from)) : 0;
  const bk = bkAll.slice(i0);
  const lines = per.map(p => ({ ...p, ys: p.all.slice(i0), at: p.from - i0 }));
  const two = lines.length > 1;
  const peak = scale === "peak" && two;
  const norm = (p: (typeof lines)[number], v: number) => (peak ? (v / Math.max(1, ...p.ys.slice(p.at))) * 100 : v);
  const withTop = !two && lines[0] ? data?.withTop?.[lines[0].family] ?? [] : [];
  const overlays = lines[0] ? withTop.map((w, n) => ({ ...w, ...WITH_STYLE[n], ys: (grain === "week" ? w.wOrd : w.mOrd).slice(i0) })).filter(w => shown.includes(w.family)) : [];
  const marks = lines.flatMap(p => familyMarkers(p.family, ver).map(m => ({ ...m, color: p.style.color, who: two ? p.family : "" })));

  const fmt = (n: number) => (peak ? `${Math.round(n)}%` : int(n));
  const W = 960, H = 250 + 13 * Math.max(0, marks.length - 1), L = 48, R = 28, T = 10 + 13 * Math.max(1, marks.length), B = 28;
  const max = peak ? 100 : Math.max(1, ...lines.flatMap(p => p.ys.slice(p.at)), ...overlays.flatMap(o => o.ys));
  const n = bk.length;
  const x = (i: number) => L + (n > 1 ? (i / (n - 1)) * (W - L - R) : (W - L - R) / 2);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  // Only complete buckets join a line; a partial one (the first or the current) is a hollow dot on the end of it.
  const pathOf = (vs: number[], from = 0) => vs.map((v, i) => ({ v, i })).filter(({ i }) => i >= from && !bk[i]?.partial).map(({ v, i }, k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const label = (b: { k: string }) => (grain === "week" ? shortDate(b.k) : new Date(`${b.k}T00:00:00Z`).toLocaleString("en-US", { month: "short", timeZone: "UTC" }));
  const every = Math.max(1, Math.ceil(n / 14));
  const when = (i: number) => `${grain === "week" ? "Week of " : ""}${shortDate(bk[i].start)}${bk[i].end !== bk[i].start ? ` – ${shortDate(bk[i].end)}` : ""}`;
  /** Where a date falls on the x axis: between the points of its bucket and the next, by how far into the bucket it is. */
  const xOfDate = (d: string): number | null => {
    const i = bk.reduce((k, b, j) => (b.k <= d ? j : k), -1);
    if (i < 0 || d > bk[n - 1].end) return null;
    const len = (Date.parse(bk[i + 1]?.k ?? bk[i].end) - Date.parse(bk[i].k)) / 864e5 || 1;
    const f = Math.min(1, (Date.parse(d) - Date.parse(bk[i].k)) / 864e5 / len);
    return i + 1 < n ? x(i) + f * (x(i + 1) - x(i)) : x(i);
  };
  const toggleWith = (f: string) => setShown(cur => (cur.includes(f) ? cur.filter(g => g !== f) : [...cur, f]));
  const first = lines[0];
  const sub = data && first ? `${shortDate(bk[0]?.start ?? data.start)} – ${shortDate(data.end)}${i0 > 0 ? ", from when the earliest started selling" : ""}` : "Loading";

  return (
    <section className="ev-card ev-trendpanel" aria-label="Product family trend" data-tour="ov-trend">
      <div className="ev-trhead">
        <div>
          <div className="ev-sectitle">Trend{two ? ": comparing two families" : ""}</div>
          <div className="ev-secsub" style={{ marginTop: 2 }}>{sub}</div>
        </div>
        <div className="ev-trtools">
          <div className="ev-seg" role="group" aria-label="Period size">
            <button type="button" className={grain === "week" ? "is-on" : ""} onClick={() => setGrain("week")}>Weekly</button>
            <button type="button" className={grain === "month" ? "is-on" : ""} onClick={() => setGrain("month")}>Monthly</button>
          </div>
          {two ? (
            <div className="ev-seg" role="group" aria-label="Scale" title="Orders: one shared axis. % of own peak: each family against its own best week, to compare shapes when one is much bigger.">
              <button type="button" className={scale === "orders" ? "is-on" : ""} onClick={() => setScale("orders")}>Orders</button>
              <button type="button" className={scale === "peak" ? "is-on" : ""} onClick={() => setScale("peak")}>% of peak</button>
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
          const lastFull = [...p.ys.keys()].reverse().find(i => !bk[i]?.partial && i >= p.at);
          const sentence = statusSentence(p.family, ver);
          return (
            <div key={p.family} className="ev-trfact">
              <div className="fv-headline">
                <b>{data && p.s ? `${two ? `${p.family}: ` : ""}${int(p.total)} orders ${p.from > 0 ? "since it started" : "this year"}${lastFull !== undefined ? ` · ${int(p.ys[lastFull])} last full ${grain}` : ""}` : " "}</b>
                <StatusPill family={p.family} v={ver} />
              </div>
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

      {err ? <div className="ev-note" style={{ color: BAD }}>Could not load the trend: {err}</div> : !data ? <div className="ev-note">Loading the trend…</div> : !lines.some(p => p.s) ? <div className="ev-note">No orders for {families.join(" or ")} this year.</div> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="ev-trend" role="img" aria-label={`${families.join(" and ")} orders per ${grain}`}>
          {[0, 0.5, 1].map(f => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke="var(--vw-gray-10)" strokeWidth={1} />
              <text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize={10} fill="var(--text-tertiary)">{fmt(max * f)}</text>
            </g>
          ))}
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
              <path d={pathOf(o.ys)} fill="none" stroke={o.color} strokeWidth={2} strokeDasharray={o.dash} />
              {o.ys.map((v, i) => (
                <circle key={bk[i].k} cx={x(i)} cy={y(v)} r={3} fill={bk[i].partial ? "var(--vw-white)" : o.color} stroke={o.color} strokeWidth={bk[i].partial ? 1.5 : 0}>
                  <title>{`${when(i)}: ${int(v)} orders with ${o.family}${first ? ` (of ${int(first.ys[i])})` : ""}${bk[i].partial ? " (partial period)" : ""}`}</title>
                </circle>
              ))}
            </g>
          ))}
          {lines.map(p => (
            <g key={p.family}>
              <path d={pathOf(p.ys.map(v => norm(p, v)), p.at)} fill="none" stroke={p.style.color} strokeWidth={2.25} strokeDasharray={p.style.dash} />
              {p.ys.map((v, i) => (i < p.at ? null : (
                <circle key={bk[i].k} cx={x(i)} cy={y(norm(p, v))} r={bk[i].partial ? 4 : 3} fill={bk[i].partial ? "var(--vw-white)" : p.style.color} stroke={p.style.color} strokeWidth={bk[i].partial ? 1.5 : 0}>
                  <title>{`${p.family}, ${when(i)}: ${int(v)} orders${peak ? ` (${Math.round(norm(p, v))}% of its peak)` : ""}${bk[i].partial ? " (partial period)" : ""}`}</title>
                </circle>
              )))}
            </g>
          ))}
          {bk.map((b, i) => (i % every === 0 ? <text key={b.k} x={x(i)} y={H - 8} textAnchor="middle" fontSize={10} fill="var(--text-tertiary)">{label(b)}</text> : null))}
        </svg>
      )}

      <details className="fv-more">
        <summary title="Weekly orders, full weeks only, middle week of each side. Hollow dots are partial periods. An order with several families counts under each. Recent weeks can still rise as late orders post.">Performance and versions</summary>
        {lines.map(p => {
          const v = ver.byFamily.get(p.family);
          return (
            <div key={p.family} className="ev-trdetail">
              {two ? <div className="ev-secsub"><b style={{ color: "var(--text-primary)" }}>{p.family}</b></div> : null}
              <KeyFacts items={data && p.s ? weeklyFacts(p.family, ver, data.weeks, p.s.wOrd) : []} />
              {v ? <VersionPanel b={v} lean /> : null}
            </div>
          );
        })}
      </details>
    </section>
  );
}

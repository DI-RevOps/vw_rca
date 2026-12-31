import { geoAlbersUsa, geoPath } from "d3-geo";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { feature } from "topojson-client";
import usTopo from "us-atlas/states-10m.json";
import { stateTargets, type StateGoal } from "@/lib/stateTargets";
import { geoKeyOf } from "../../../analytics/geoKey";
import type { Funnel, FunnelData, StateData } from "../../../analytics/growthStates";
import { MARKET, YEAR1_REVENUE } from "../../../analytics/marketUniverse";

/** Where the 2027 growth comes from: a US map, one state's market and funnel, and a goal for every state (src/lib/stateTargets.ts). */
export type StateInputs = StateData & { funnel: FunnelData | null };

const BLUE = "#0142E2", INK = "#161616", GREY = "#6B6B6B", PALE = "#EEF3FE", LINE = "#EDEDED";
const RAMP = ["#DCE5FC", "#A9BEF7", "#6F92F0", "#3565E8", "#0135B5"];
const mono: CSSProperties = { fontFamily: '"GT Pressura Mono","Roboto Mono",monospace' };
const label: CSSProperties = { ...mono, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: GREY };
const box: CSSProperties = { background: "#FFFFFF", border: "1px solid #E4E4E4", padding: 18 };

const usd = (v: number) => { const a = Math.abs(v), s = v < 0 && a >= 0.5 ? "−$" : "$"; return a >= 1e6 ? `${s}${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${s}${Math.round(a / 1e3)}K` : `${s}${Math.round(a)}`; };
/** Money with its sign, for amounts that are extra on top of something. */
const plus = (v: number) => (v >= 0.5 ? "+" : "") + usd(v);
const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`.replace("-", "−");
const signed = (v: number) => (v > 0 ? "+" : "") + pct(v);
const int = (v: number) => Math.round(v).toLocaleString("en-US");
const total = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);
const nameOf = (code: string) => geoKeyOf({ state: code, country: "US" }).label;
const credName = (c: string) => (c === "Unknown" ? "No credential" : c);

type Feat = { id?: string | number; properties: { name?: string } };
// biome-ignore lint/suspicious/noExplicitAny: topojson types are structural
const features = (feature(usTopo as any, (usTopo as any).objects.states) as any).features as Feat[];
const path = geoPath(geoAlbersUsa().fitSize([860, 500], { type: "FeatureCollection", features } as never));
const CODE = Object.fromEntries(Object.keys(MARKET).map(c => [nameOf(c), c]));
const shapes = features.map(f => ({ code: CODE[f.properties.name ?? ""], d: path(f as never) ?? "" })).filter(s => s.code && s.d);

const NO_FUNNEL: Funnel = { known: 0, reached: 0, new_accounts: 0, signed_ordered: 0, signed_ordered3: 0, ordering: 0, ordering3: 0, dormant: 0 };
const addUp = (xs: Funnel[]) => xs.reduce((t, x) => Object.fromEntries(Object.keys(t).map(k => [k, t[k as keyof Funnel] + x[k as keyof Funnel]])) as Funnel, NO_FUNNEL);
/** Share of this year's new sign-ups who have ordered; -1 when nobody signed up. */
const conversion = (f: Funnel) => (f.new_accounts > 0 ? f.signed_ordered / f.new_accounts : -1);
const share = (v: number) => (v < 0 ? "—" : pct(v, 0));

/** A state's figures for the quarters picked: where it starts, what it has to make, the extra and what the levers cover of it. */
type Row = StateGoal & {
  start: number; sum: number; extra: number; up: number; found: number; covered: number; open: number;
  r25: number; r26: number; kept: number; top5: number; q4: number | null;
  tam: number; sam: number; joined: number; last12: number; left: number; pen: number; funnel: Funnel;
};
const LEVERS = [["keep", "Keep more of last year's spend"], ["deepen", "Move 1–2 order providers to 3+"], ["activate", "Start sign-ups who never ordered"], ["expand", "Win new practices"]] as const;
type Column = { k: string; head: string; group: string; get: (r: Row) => number; fmt: (v: number) => string; funnel?: (f: Funnel) => number };

/** A titled group of small figures: name, number, one short line. Takes its share of any spare height. */
const tiles = (title: string, items: Array<[string, string, string]>, columns = "repeat(2,minmax(0,1fr))") => (
  <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
    <div style={{ ...label, margin: "0 0 6px" }}>{title}</div>
    <div style={{ display: "grid", gridTemplateColumns: columns, gridAutoRows: "1fr", gap: 8, flex: 1 }}>
      {items.map(([name, value, note]) => (
        <div key={name} style={{ ...box, padding: "12px 14px" }}>
          <div style={{ fontSize: 12, color: GREY }}>{name}</div>
          <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em", margin: "4px 0 2px" }}>{value}</div>
          <div style={{ fontSize: 11, color: "#767676", lineHeight: 1.35 }}>{note}</div>
        </div>
      ))}
    </div>
  </div>
);

/** A credential table cell: the figure, a thin bar for its size against the column's largest, and a second figure under it. */
const cred = (value: ReactNode, note = "", of?: number) => (
  <td style={{ padding: "8px 8px", textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap", borderBottom: `1px solid ${LINE}` }}>
    <div style={{ fontWeight: 600 }}>{value}</div>
    {of == null ? null : <div style={{ height: 4, background: PALE, margin: "3px 0" }}><div style={{ height: 4, width: `${Math.min(1, Math.max(0, of)) * 100}%`, background: BLUE, marginLeft: "auto" }} /></div>}
    {note ? <div style={{ fontSize: 10.5, color: GREY }}>{note}</div> : null}
  </td>
);

export function StateTargets({ data, err, baseFull, target, part, basePart, period, us, mix, ny, set }: {
  data?: StateInputs; err?: string;
  /** The planner's full-year starting point and target. */
  baseFull: number; target: number;
  /** The picked quarters' share of each. */
  part: number; basePart: number; period: string;
  us: number; mix: number; ny: boolean; set: (key: string, v: number | boolean) => void;
}) {
  const [by, setBy] = useState("sum");
  const [picked, setPicked] = useState("CA");
  const [hover, setHover] = useState<string | null>(null);
  const [sort, setSort] = useState<{ k: string; up: boolean }>({ k: "sum", up: false });

  const full = useMemo(() => {
    if (!data) return null;
    return stateTargets({
      states: data.states.map(s => ({ ...s, dormant: Object.fromEntries(Object.entries(data.funnel?.[s.code] ?? {}).map(([c, f]) => [c, f.dormant])) })),
      market: MARKET, year1: YEAR1_REVENUE, deepenValue: data.deepenValue, baseFull, target, usPct: us, mix,
      usOther: data.usOther, intl: data.intl.r26, ny: data.ny, nyRest: ny,
    });
  }, [data, baseFull, target, us, mix, ny]);

  const isFull = Math.abs(part - 1) < 1e-3;
  const when = isFull ? "2027" : period;
  const shell = (body: ReactNode) => (
    <section style={{ marginTop: 28 }} aria-label="Where the growth comes from">
      <div style={{ ...label, color: BLUE }}>Where the growth comes from — {period}</div>
      <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", margin: "8px 0 14px" }}>Goals by state</div>
      {body}
    </section>
  );
  if (err) return shell(<div style={box}>The state figures could not be loaded: {err}</div>);
  if (!full || !data) return shell(<div style={box}>Loading the state figures…</div>);

  const rows: Row[] = full.rows.map((r, i) => {
    const s = data.states[i], m = Object.values(MARKET[r.code]);
    const [tam, sam, joined, last12] = [0, 1, 2, 3].map(k => total(m, x => x[k]));
    const start = r.base * basePart, sum = r.goal * part, extra = sum - start, found = r.potential * part;
    return {
      ...r, start, sum, extra, up: start > 0 ? extra / start : 0, found,
      covered: Math.min(Math.max(extra, 0), found), open: Math.max(0, extra - found),
      r25: s.r25, r26: s.r26, kept: s.kept, top5: s.top5, q4: s.q4Last > 0 ? s.q4Now / s.q4Last - 1 : null,
      tam, sam, joined, last12, left: sam - joined, pen: sam > 0 ? last12 / sam : 0, funnel: addUp(Object.values(data.funnel?.[r.code] ?? {})),
    };
  });
  const outside = { start: full.usOther.base * basePart, sum: full.usOther.goal * part };
  const intl = { start: full.intl.base * basePart, sum: full.intl.goal * part };
  const usStart = total(rows, r => r.start) + outside.start, usSum = full.usGoal * part;
  const covered = total(rows, r => r.covered), found = total(rows, r => r.found);
  const otherFunnel = addUp(Object.values(data.funnel?.OTHER ?? {}));

  const COLOURS: Array<[string, string, (r: Row) => number, (v: number) => string]> = [
    ["sum", `${when} total`, r => r.sum, usd], ["extra", "Extra", r => r.extra, plus], ["up", "Extra %", r => r.up, signed],
    ["found", "Potential", r => r.found, usd], ["pen", "Penetration", r => r.pen, v => pct(v, 2)], ["left", "Left out", r => r.left, int],
  ];
  const [, colourName, valueOf, show] = COLOURS.find(c => c[0] === by)!;
  const ranked = rows.map(valueOf).sort((a, b) => a - b);
  // five equal-count steps: a few very large states would otherwise wash the rest out
  const cuts = [1, 2, 3, 4].map(i => ranked[Math.floor((ranked.length * i) / 5)]);
  const fill = (v: number) => RAMP[cuts.filter(c => v >= c).length];
  const sel = rows.find(r => r.code === picked)!, tip = rows.find(r => r.code === hover);

  const funnelCol = (k: string, head: string, get: (f: Funnel) => number, fmt = int): Column => ({ k, head, group: "2026 funnel", get: r => get(r.funnel), fmt, funnel: get });
  const columns: Column[] = [
    { k: "start", head: "Start", group: `${when} goal`, get: r => r.start, fmt: usd },
    { k: "sum", head: `${when} total`, group: `${when} goal`, get: r => r.sum, fmt: usd },
    { k: "extra", head: "Extra", group: `${when} goal`, get: r => r.extra, fmt: plus },
    { k: "up", head: "Extra %", group: `${when} goal`, get: r => r.up, fmt: signed },
    { k: "yoy", head: "vs 2025", group: "Health", get: r => (r.r25 > 0 ? r.r26 / r.r25 - 1 : 0), fmt: signed },
    { k: "found", head: "Potential", group: "Health", get: r => r.found, fmt: usd },
    { k: "tam", head: "TAM", group: "Market", get: r => r.tam, fmt: int },
    { k: "sam", head: "SAM", group: "Market", get: r => r.sam, fmt: int },
    { k: "left", head: "Left out", group: "Market", get: r => r.left, fmt: int },
    { k: "pen", head: "Pen.", group: "Market", get: r => r.pen, fmt: v => pct(v, 2) },
    ...(data.funnel ? [funnelCol("signed", "Sign-ups", f => f.new_accounts), funnelCol("conv", "Conv.", conversion, share),
      funnelCol("ordering", "Ordering", f => f.ordering), funnelCol("ordering3", "3+", f => f.ordering3), funnelCol("reached", "Reached", f => f.reached)] : []),
  ];
  const groups = columns.reduce<Array<[string, number]>>((g, c) => (g.at(-1)?.[0] === c.group ? [...g.slice(0, -1), [c.group, g.at(-1)![1] + 1]] : [...g, [c.group, 1]]), []);
  const sorter = columns.find(c => c.k === sort.k);
  const sorted = [...rows].sort((a, b) => (sort.up ? 1 : -1) * (sorter ? sorter.get(a) - sorter.get(b) : nameOf(b.code).localeCompare(nameOf(a.code))));

  // The rows under the states, so the table adds up to the company: figures that do not exist for a row are left blank.
  const usAll: Row = {
    ...rows[0], code: "", r25: total(rows, r => r.r25), r26: total(rows, r => r.r26), found,
    tam: total(rows, r => r.tam), sam: total(rows, r => r.sam), left: total(rows, r => r.left), pen: total(rows, r => r.last12) / Math.max(1, total(rows, r => r.sam)),
    funnel: addUp([...rows.map(r => r.funnel), otherFunnel]),
  };
  const footer = ([["US, no state or territory", outside], ["International", intl], ["Total", { start: baseFull * basePart, sum: target * part }]] as const).map(([name, x]) => ({
    name,
    cells: columns.map((c): number | null => {
      if (c.k === "start") return x.start;
      if (c.k === "sum") return x.sum;
      if (c.k === "extra") return x.sum - x.start;
      if (c.k === "up") return x.start > 0 ? x.sum / x.start - 1 : null;
      if (name === "Total") return ["found", "tam", "sam", "left", "pen"].includes(c.k) || c.funnel ? c.get(usAll) : null;
      return name.startsWith("US") && c.funnel ? c.funnel(otherFunnel) : null;
    }),
  }));

  const download = () => {
    const raw = (c: Column, v: number | null) => (v == null || (c.k === "conv" && v < 0) ? "" : String(Math.round(v * 1e4) / 1e4));
    const lines = [["State", ...columns.map(c => c.head), "Credentials to target"],
      ...sorted.map(r => [nameOf(r.code), ...columns.map(c => raw(c, c.get(r))), r.credentials.slice(0, 3).map(c => c.credential).join(" / ")]),
      ...footer.map(x => [x.name, ...columns.map((c, i) => raw(c, x.cells[i]))])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.map(l => l.map(x => `"${x}"`).join(",")).join("\n")], { type: "text/csv" }));
    a.download = "state-targets-2027.csv"; a.click(); URL.revokeObjectURL(a.href);
  };
  const slider = (name: string, value: string, v: number, min: number, max: number, k: string) => (
    <label style={{ display: "block" }}>
      <span style={{ ...label, display: "flex", justifyContent: "space-between" }}><span>{name}</span><b style={{ color: BLUE }}>{value}</b></span>
      <input type="range" min={min} max={max} step={1} value={v} onChange={e => set(k, Number(e.target.value))} style={{ width: "100%", marginTop: 8, accentColor: BLUE }} />
    </label>
  );
  const tab = (key: string, name: string, on: boolean, click: () => void) => (
    <button key={key} type="button" aria-pressed={on} onClick={click}
      style={{ ...mono, fontSize: 10, padding: "7px 11px", border: `1px solid ${INK}`, marginRight: -1, background: on ? INK : "#FFFFFF", color: on ? "#FFFFFF" : INK, cursor: "pointer" }}>{name}</button>
  );
  const stat = (name: string, value: string, note: string) => (
    <div>
      <div style={label}>{name}</div>
      <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em", margin: "6px 0 2px" }}>{value}</div>
      <div style={{ fontSize: 11.5, color: GREY, lineHeight: 1.35 }}>{note}</div>
    </div>
  );
  const against = (sum: number, start: number) => `${plus(sum - start)} extra${start > 0 ? ` (${signed(sum / start - 1)})` : ""} on ${usd(start)}`;

  // Credentials with a funnel but no registry market (mainly prospects with none recorded) get a row too, so the rows add up.
  const f = sel.funnel, market = MARKET[sel.code];
  const creds = [...new Set([...Object.keys(market), ...Object.keys(data.funnel?.[sel.code] ?? {})])].map(c => {
    const m = market[c], gap = sel.credentials.find(g => g.credential === c);
    return {
      c, m, f: data.funnel?.[sel.code]?.[c] ?? NO_FUNNEL, add: gap ? Math.round(gap.providers) : 0, worth: gap ? gap.dollars * part : 0,
      left: m ? m[1] - m[2] : 0, pen: m && m[1] > 0 ? m[3] / m[1] : 0,
    };
  }).sort((a, b) => b.worth - a.worth);
  const most = (get: (x: (typeof creds)[number]) => number) => Math.max(1e-9, ...creds.map(get));
  const top = { worth: most(x => x.worth), reached: most(x => x.f.reached), left: most(x => x.left), pen: most(x => x.pen), signed: most(x => x.f.new_accounts), ordering: most(x => x.f.ordering) };
  const biggest = Math.max(1, ...LEVERS.map(([k]) => sel.levers[k] * part));
  const rest = sel.extra - sel.found;

  const td: CSSProperties = { padding: "8px 8px", textAlign: "right", whiteSpace: "nowrap", borderBottom: `1px solid ${LINE}` };
  const th: CSSProperties = { ...td, ...label, letterSpacing: 0, verticalAlign: "bottom", whiteSpace: "normal" };
  const groupHead: CSSProperties = { ...th, textAlign: "center", color: BLUE, borderBottom: `2px solid ${PALE}` };
  const small: CSSProperties = { padding: "6px 5px", textAlign: "right", whiteSpace: "nowrap", borderBottom: `1px solid ${LINE}` };
  const pinned: CSSProperties = { position: "sticky", left: 0, background: "inherit", textAlign: "left" };

  return shell(
    <>
      <div style={{ ...box, border: `1px solid ${INK}` }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 20 }}>
          {stat("US goal", usd(usSum), against(usSum, usStart))}
          {stat("International goal", usd(intl.sum), against(intl.sum, intl.start))}
          {stat("US potential found", usd(found), `${usd(covered)} of it counts towards the extra`)}
          {stat("Stretch", usd(usSum - usStart - covered), "US extra no lever explains")}
          <div style={{ display: "grid", gap: 12 }}>
            {slider("US share of target", `${us}%`, us, 80, 100, "geo_us")}
            {slider("Split by size / potential", `${100 - mix} / ${mix}`, mix, 0, 100, "geo_mix")}
          </div>
        </div>
        <div style={{ fontSize: 12, color: GREY, borderTop: `1px solid ${LINE}`, marginTop: 14, paddingTop: 10 }}>
          {`All company, ${when}: ${usd(target * part)} to make, ${plus(target * part - baseFull * basePart)} extra (${signed((target * part) / (baseFull * basePart) - 1)}) on ${usd(baseFull * basePart)}. The extra equals the planner’s “Growth required”.`}
        </div>
      </div>

      {/* map and the picked state: both columns stretch to the same height */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 16, alignItems: "stretch" }}>
        <div style={{ flex: "3 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...box, flex: 1, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", flexWrap: "wrap" }} role="group" aria-label="Colour the map by">
              {COLOURS.map(([k, n]) => tab(k, n, by === k, () => setBy(k)))}
            </div>
            <div style={{ flex: 1, position: "relative", minHeight: 380, margin: "10px 0" }}>
              <svg viewBox="0 0 860 500" role="img" aria-label={`US map coloured by ${colourName}. The table below holds the same figures.`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
                {/* the picked state is drawn last so its outline is not covered */}
                {[...shapes].sort((a, b) => Number(a.code === picked) - Number(b.code === picked)).map(s => {
                  const r = rows.find(x => x.code === s.code)!;
                  return <path key={s.code} d={s.d} fill={fill(valueOf(r))} stroke={s.code === picked ? INK : "#FFFFFF"} strokeWidth={s.code === picked ? 2.4 : 1} style={{ cursor: "pointer" }}
                    onMouseEnter={() => setHover(s.code)} onMouseLeave={() => setHover(null)} onClick={() => setPicked(s.code)} />;
                })}
              </svg>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 11, color: GREY }}>
              {RAMP.map((c, i) => <span key={c} style={{ display: "flex", alignItems: "center", gap: 5 }}><i style={{ width: 14, height: 10, background: c }} />{i === 0 ? `under ${show(cuts[0])}` : `${show(cuts[i - 1])}+`}</span>)}
            </div>
            <div style={{ minHeight: 34, marginTop: 10, fontSize: 12, color: INK }} aria-live="polite">
              {tip ? <><b>{nameOf(tip.code)}</b> · total {usd(tip.sum)} · extra {plus(tip.extra)} ({signed(tip.up)}) · potential {usd(tip.found)} · penetration {pct(tip.pen, 2)} · {int(tip.left)} left out</> : <span style={{ color: GREY }}>Hover for a summary, click a state for its detail.</span>}
            </div>
          </div>
          <div style={box}>
            <div style={label}>{nameOf(sel.code)} by credential, largest opportunity first</div>
            <div style={{ overflowX: "auto", marginTop: 8 }}>
              <table aria-label="Credentials" style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr>
                    <th style={{ ...th, textAlign: "left" }} rowSpan={2}>Credential</th>
                    <th style={groupHead}>Where to go</th>
                    {data.funnel ? <th style={groupHead} colSpan={3}>2026 funnel</th> : null}
                    <th style={groupHead} colSpan={2}>Market</th>
                  </tr>
                  <tr>{["Providers to add", ...(data.funnel ? ["Sign-ups", "Ordering", "Reached"] : []), "Left out", "SAM"].map(h => <th key={h} style={th}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {creds.map(x => (
                    <tr key={x.c} style={{ background: x.add ? "#F7F9FF" : undefined }}>
                      <td style={{ ...td, textAlign: "left", whiteSpace: "normal", borderLeft: `3px solid ${x.add ? BLUE : "transparent"}` }}><b style={{ fontSize: 13 }}>{credName(x.c)}</b></td>
                      {cred(x.add ? <span style={{ color: BLUE }}>+{int(x.add)}</span> : "—", x.add ? usd(x.worth) : "", x.add ? x.worth / top.worth : 0)}
                      {data.funnel ? <>
                        {cred(int(x.f.new_accounts), x.f.new_accounts > 0 ? `${share(conversion(x.f))} ordered` : "", x.f.new_accounts / top.signed)}
                        {cred(int(x.f.ordering), x.f.ordering > 0 ? `${int(x.f.ordering3)} with 3+` : "", x.f.ordering / top.ordering)}
                        {cred(int(x.f.reached), "", x.f.reached / top.reached)}
                      </> : null}
                      {cred(x.m ? int(x.left) : "—", x.m ? `${pct(x.pen, 2)} penetration` : "", x.left / top.left)}
                      {cred(x.m ? int(x.m[1]) : "—", x.m ? `of ${int(x.m[0])} TAM` : "")}
                    </tr>
                  ))}
                  <tr style={{ background: PALE }}>
                    <td style={{ ...td, textAlign: "left", whiteSpace: "normal", borderLeft: "3px solid transparent" }}><b>All of {nameOf(sel.code)}</b></td>
                    {cred(`+${int(total(creds, x => x.add))}`, usd(sel.levers.expand * part))}
                    {data.funnel ? <>
                      {cred(int(f.new_accounts), f.new_accounts > 0 ? `${share(conversion(f))} ordered` : "")}
                      {cred(int(f.ordering), `${int(f.ordering3)} with 3+`)}
                      {cred(int(f.reached))}
                    </> : null}
                    {cred(int(sel.left), `${pct(sel.pen, 2)} penetration`)}
                    {cred(int(sel.sam), `of ${int(sel.tam)} TAM`)}
                  </tr>
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: 11, color: GREY, marginTop: 6 }}>Highlighted rows are where to go: the providers needed to match the penetration of the stronger states, and their 2027 revenue as they join through the year.</div>
          </div>
        </div>

        <aside aria-label={`${nameOf(sel.code)} detail`} style={{ flex: "2 1 360px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...box, border: `1px solid ${INK}` }}>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{nameOf(sel.code)}</div>
            <div style={{ fontSize: 12, color: GREY, marginTop: 10 }}>Total to make in {when}</div>
            <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em", color: BLUE }}>{usd(sel.sum)}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8, marginTop: 10, borderTop: `1px solid ${LINE}`, paddingTop: 10 }}>
              {[["Starting point", usd(sel.start)], ["Extra", plus(sel.extra)], ["Increase", signed(sel.up)]].map(([name, value]) => (
                <div key={name}><div style={{ fontSize: 11, color: GREY }}>{name}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{value}</div></div>
              ))}
            </div>
            {isFull ? null : <div style={{ fontSize: 12, color: GREY, marginTop: 8 }}>Full year: {usd(sel.goal)} total, {plus(sel.goal - sel.base)} extra.</div>}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 10, fontSize: 12, color: GREY }}>
              Target first
              {sel.credentials.length ? sel.credentials.slice(0, 2).map(c => <b key={c.credential} style={{ color: BLUE, background: PALE, padding: "3px 9px", borderRadius: 2 }}>{c.credential}</b>) : <span>no credential below the stronger states</span>}
            </div>
          </div>
          {sel.code === "NY" ? (
            <div style={{ background: "#FEF9E9", border: "1px solid #F1B669", padding: "10px 12px", fontSize: 12, lineHeight: 1.45 }}>
              <b>Permit covers Gut Zoomer New York only.</b> Growth is asked of that test alone ({usd(data.ny.gutOnly)} so far in 2026). {usd(sel.atRisk)} a year comes from other tests and is at risk until compliance confirms it.
              <label style={{ display: "flex", gap: 8, marginTop: 8 }}><input type="checkbox" checked={ny} onChange={e => set("geo_ny", e.target.checked)} />Keep the other tests in the plan at 2026’s level (off moves them to other states)</label>
            </div>
          ) : null}
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ ...label, margin: "0 0 6px" }}>{nameOf(sel.code)} potential, {when}</div>
            <div style={{ ...box, padding: "12px 14px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10, flex: 1 }}>
              {LEVERS.map(([k, n]) => (
                <div key={k}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12 }}><span>{n}</span><b style={mono}>{usd(sel.levers[k] * part)}</b></div>
                  <div style={{ height: 6, background: PALE, marginTop: 4 }}><div style={{ height: 6, width: `${((sel.levers[k] * part) / biggest) * 100}%`, background: BLUE, borderRadius: "0 3px 3px 0" }} /></div>
                </div>
              ))}
              <div style={{ fontSize: 11.5, color: GREY, borderTop: `1px solid ${LINE}`, paddingTop: 8, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <span>Extra needed <b style={{ color: INK }}>{usd(sel.extra)}</b></span>
                <span>{rest > 0 ? "Still unexplained" : "Room to spare"} <b style={{ color: INK }}>{usd(Math.abs(rest))}</b></span>
              </div>
            </div>
          </div>
          {data.funnel ? tiles("2026 funnel", [
            ["New sign-ups", int(f.new_accounts), "accounts opened in 2026"],
            ["Conversion", share(conversion(f)), `${int(f.signed_ordered)} ordered; ${int(f.signed_ordered3)} with 3+ orders`],
            ["Ordering", int(f.ordering), `existing too; ${int(f.ordering3)} with 3+ orders`],
            ["Reached", int(f.reached), "had a call or meeting"],
          ]) : <div style={{ ...box, flex: 1, fontSize: 12, color: GREY }}>The 2026 funnel is not available yet: its data is not live in Cube. Until it is, the “never ordered” lever counts as zero.</div>}
          {tiles(`${nameOf(sel.code)} market`, [
            ["Left out", int(sel.left), "never signed up, of the SAM"],
            ["Penetration", pct(sel.pen, 2), "of the SAM ordered in 12 months"],
            ["SAM", int(sel.sam), "not billing Medicare"],
            ["TAM", int(sel.tam), "providers in professions we sell to"],
          ])}
          {tiles(`${nameOf(sel.code)} health`, [
            ["Against 2025", sel.r25 > 0 ? signed(sel.r26 / sel.r25 - 1) : "—", "revenue, same dates"],
            ["Fourth quarter", sel.q4 == null ? "—" : signed(sel.q4), "2026 against 2025"],
            ["Kept", sel.r25 > 0 ? pct(sel.kept / sel.r25) : "—", "2025 customers’ spend this year"],
            ["Top five", pct(sel.top5), "share held by the largest providers"],
          ])}
        </aside>
      </div>

      <div style={{ ...box, marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div style={label}>All states, {when}</div>
          <button type="button" onClick={download} style={{ ...mono, fontSize: 10, padding: "7px 11px", border: `1px solid ${INK}`, background: "#FFFFFF", cursor: "pointer" }}>Download CSV</button>
        </div>
        <div style={{ overflow: "auto", maxHeight: 560, marginTop: 8 }}>
          <table aria-label="All states" style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
            <thead style={{ position: "sticky", top: 0, background: "#FFFFFF", zIndex: 1 }}>
              <tr>
                <th style={{ ...small, borderBottom: "none" }} />
                {groups.map(([name, n]) => <th key={name} colSpan={n} style={{ ...groupHead, padding: "4px 5px" }}>{name}</th>)}
                <th style={{ ...small, borderBottom: "none" }} />
              </tr>
              <tr>
                {[{ k: "name", head: "State" }, ...columns].map(c => (
                  <th key={c.k} aria-sort={sort.k === c.k ? (sort.up ? "ascending" : "descending") : undefined} style={{ ...small, textAlign: c.k === "name" ? "left" : "right" }}>
                    <button type="button" onClick={() => setSort(s => ({ k: c.k, up: s.k === c.k ? !s.up : false }))} style={{ ...label, letterSpacing: 0, border: "none", background: "none", padding: 0, cursor: "pointer", color: sort.k === c.k ? BLUE : GREY }}>{c.head}{sort.k === c.k ? (sort.up ? " ↑" : " ↓") : ""}</button>
                  </th>
                ))}
                <th style={{ ...small, ...label, letterSpacing: 0 }}>Target first</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(r => (
                <tr key={r.code} style={{ background: r.code === picked ? PALE : "#FFFFFF" }}>
                  <td style={{ ...small, ...pinned }}><button type="button" onClick={() => setPicked(r.code)} style={{ border: "none", background: "none", padding: 0, font: "inherit", fontWeight: 600, cursor: "pointer" }}>{nameOf(r.code)}</button></td>
                  {columns.map(c => <td key={c.k} style={small}>{c.fmt(c.get(r))}</td>)}
                  <td style={small}>{r.credentials.slice(0, 2).map(c => c.credential).join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot style={{ position: "sticky", bottom: 0, background: "#FFFFFF" }}>
              {footer.map(x => (
                <tr key={x.name} style={{ fontWeight: x.name === "Total" ? 700 : 400, background: "#FFFFFF" }}>
                  <td style={{ ...small, ...pinned }}>{x.name}</td>
                  {columns.map((c, i) => <td key={c.k} style={small}>{x.cells[i] == null ? "" : c.fmt(x.cells[i]!)}</td>)}
                  <td style={small} />
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
        <div style={{ ...label, margin: "14px 0 4px" }}>How to read this</div>
        <ul style={{ fontSize: 11.5, color: GREY, lineHeight: 1.6, margin: 0, padding: "0 0 0 16px", listStyle: "disc", maxWidth: 900 }}>
          <li>Start is the planner’s own starting point for the quarters picked: this year’s pace, with holidays counted. Extra equals the planner’s “Growth required”.</li>
          <li>Potential shows where there is room, not where growth will happen: tested on 2025 data, it did not predict which states grew in 2026 (rank correlation −0.13).</li>
          <li>Each state’s full-year increase is held between 8% and 35%, except New York. The limits widen when the US increase averages under 16% or over 29%.</li>
          <li>New sign-ups are accounts opened in 2026; conversion is the share of them that ordered; ordering counts every account with a 2026 order; reached means a call or meeting in 2026.</li>
          <li>TAM and SAM leave out dentists, pharmacists, physical therapists and nurses below NP, who almost never order, and cover the 50 states and DC only.</li>
          <li>Penetration is a minimum: only about 65% of our ordering providers can be matched to the national registry.</li>
          <li>A state is the provider’s, not the patient’s.</li>
        </ul>
      </div>
    </>,
  );
}

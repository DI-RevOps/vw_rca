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

const BLUE = "#0142E2", INK = "#161616", GREY = "#6B6B6B";
const RAMP = ["#DCE5FC", "#A9BEF7", "#6F92F0", "#3565E8", "#0135B5"];
const mono: CSSProperties = { fontFamily: '"GT Pressura Mono","Roboto Mono",monospace' };
const label: CSSProperties = { ...mono, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: GREY };
const box: CSSProperties = { background: "#FFFFFF", border: "1px solid #E4E4E4", padding: 18 };
const cell: CSSProperties = { padding: "6px 8px", textAlign: "right", whiteSpace: "nowrap", borderBottom: "1px solid #EDEDED" };

/** Share of this year's new sign-ups who have ordered; -1 when nobody signed up. */
const conversion = (f: Funnel) => (f.new_accounts > 0 ? f.signed_ordered / f.new_accounts : -1);
const share = (v: number) => (v < 0 ? "—" : pct(v, 0));

/** A titled group of small figures, two to a row: name, number, one short line. */
const tiles = (title: string, items: Array<[string, string, string]>, columns = "repeat(2,minmax(0,1fr))") => (
  <div>
    <div style={{ ...label, margin: "0 0 6px" }}>{title}</div>
    <div style={{ display: "grid", gridTemplateColumns: columns, gap: 8 }}>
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

const usd = (v: number) => { const a = Math.abs(v), s = v < 0 ? "−$" : "$"; return a >= 1e6 ? `${s}${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${s}${Math.round(a / 1e3)}K` : `${s}${Math.round(a)}`; };
const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`.replace("-", "−");
const signed = (v: number) => (v > 0 ? "+" : "") + pct(v);
/** Money with its sign, for amounts that are extra on top of something. */
const plus = (v: number) => (v > 0 ? "+" : "") + usd(v);
const int = (v: number) => Math.round(v).toLocaleString("en-US");
const nameOf = (code: string) => geoKeyOf({ state: code, country: "US" }).label;

type Feat = { id?: string | number; properties: { name?: string } };
// biome-ignore lint/suspicious/noExplicitAny: topojson types are structural
const features = (feature(usTopo as any, (usTopo as any).objects.states) as any).features as Feat[];
const path = geoPath(geoAlbersUsa().fitSize([860, 500], { type: "FeatureCollection", features } as never));
const CODE = Object.fromEntries(Object.keys(MARKET).map(c => [nameOf(c), c]));
const shapes = features.map(f => ({ code: CODE[f.properties.name ?? ""], d: path(f as never) ?? "" })).filter(s => s.code && s.d);

const NO_FUNNEL: Funnel = { known: 0, reached: 0, new_accounts: 0, signed_ordered: 0, signed_ordered3: 0, ordering: 0, ordering3: 0, dormant: 0 };
const addUp = (xs: Funnel[]) => xs.reduce((t, x) => Object.fromEntries(Object.keys(t).map(k => [k, t[k as keyof Funnel] + x[k as keyof Funnel]])) as Funnel, NO_FUNNEL);

type Row = StateGoal & { r25: number; r26: number; kept: number; top5: number; q4: number | null; tam: number; sam: number; left: number; pen: number; funnel: Funnel };
const COLOURS: Array<[string, string, (r: Row) => number, (v: number) => string]> = [
  ["goal", "2027 total", r => r.goal, usd], ["extra", "Extra", r => r.goal - r.base, plus], ["growth", "Extra %", r => r.growth, v => signed(v)],
  ["potential", "Potential", r => r.potential, usd], ["pen", "Penetration", r => r.pen, v => pct(v, 2)], ["left", "Left out", r => r.left, int],
];
/** The all-states table shows one group of columns at a time; the CSV has all of them. */
const VIEWS = [["goal", "Goal"], ["funnel", "Funnel"], ["market", "Market"], ["health", "Health"]] as const;
const LEVERS = [["keep", "Keep more of last year's spend"], ["deepen", "Move 1–2 order providers to 3+"], ["activate", "Start sign-ups who never ordered"], ["expand", "Win new practices"]] as const;

export function StateTargets({ data, err, baseFull, target, part, period, us, mix, ny, set }: {
  data?: StateInputs; err?: string; baseFull: number; target: number;
  /** The chosen quarters' share of the full year. */
  part: number; period: string;
  us: number; mix: number; ny: boolean; set: (key: string, v: number | boolean) => void;
}) {
  const [by, setBy] = useState("goal");
  const [view, setView] = useState<string>("goal");
  const [picked, setPicked] = useState("CA");
  const [hover, setHover] = useState<string | null>(null);
  const [sort, setSort] = useState<{ k: string; up: boolean }>({ k: "goal", up: false });

  const plan = useMemo(() => {
    if (!data) return null;
    const p = stateTargets({
      states: data.states.map(s => ({ ...s, dormant: Object.fromEntries(Object.entries(data.funnel?.[s.code] ?? {}).map(([c, f]) => [c, f.dormant])) })),
      market: MARKET, year1: YEAR1_REVENUE, deepenValue: data.deepenValue, baseFull, target, usPct: us, mix,
      usOther: data.usOther, intl: data.intl.r26, ny: data.ny, nyRest: ny,
    });
    const rows = p.rows.map((r, i): Row => {
      const s = data.states[i], m = Object.values(MARKET[r.code]);
      const [tam, sam, joined, last12] = [0, 1, 2, 3].map(k => m.reduce((t, x) => t + x[k], 0));
      return { ...r, r25: s.r25, r26: s.r26, kept: s.kept, top5: s.top5, q4: s.q4Last > 0 ? s.q4Now / s.q4Last - 1 : null,
        tam, sam, left: sam - joined, pen: sam > 0 ? last12 / sam : 0, funnel: addUp(Object.values(data.funnel?.[r.code] ?? {})) };
    });
    return { ...p, rows };
  }, [data, baseFull, target, us, mix, ny]);

  const shell = (body: ReactNode) => (
    <section style={{ marginTop: 28 }} aria-label="Where the growth comes from">
      <div style={{ ...label, color: BLUE }}>Where the growth comes from — {period}</div>
      <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", margin: "8px 0 14px" }}>Goals by state</div>
      {body}
    </section>
  );
  if (err) return shell(<div style={box}>The state figures could not be loaded: {err}</div>);
  if (!plan || !data) return shell(<div style={box}>Loading the state figures…</div>);

  const [, colourName, valueOf, show] = COLOURS.find(c => c[0] === by)!;
  const scaled = by === "goal" || by === "extra" ? part : 1;
  const ranked = plan.rows.map(valueOf).sort((a, b) => a - b);
  // five equal-count steps: a few very large states would otherwise wash the rest out
  const cuts = [1, 2, 3, 4].map(i => ranked[Math.floor((ranked.length * i) / 5)]);
  const fill = (v: number) => RAMP[cuts.filter(c => v >= c).length];
  const sel = plan.rows.find(r => r.code === picked)!, tip = plan.rows.find(r => r.code === hover);

  type Column = [string, string, (r: Row) => number, (v: number) => string, string];
  const columns: Column[] = [
    ["base", "2026 pace", r => r.base * part, usd, "goal"], ["goal", "2027 total", r => r.goal * part, usd, "goal"],
    ["extra", "Extra", r => (r.goal - r.base) * part, plus, "goal"], ["growth", "Extra %", r => r.growth, signed, "goal"],
    ["yoy", "2026 vs 2025", r => (r.r25 > 0 ? r.r26 / r.r25 - 1 : 0), signed, "health"], ["potential", "Potential", r => r.potential, usd, "health"],
    ["tam", "TAM", r => r.tam, int, "market"], ["sam", "SAM", r => r.sam, int, "market"], ["left", "Left out", r => r.left, int, "market"], ["pen", "Penetration", r => r.pen, v => pct(v, 2), "market"],
    ...(data.funnel ? ([["signed", "Sign-ups", r => r.funnel.new_accounts, int, "funnel"], ["conv", "Conversion", r => conversion(r.funnel), share, "funnel"],
      ["ordering", "Ordering", r => r.funnel.ordering, int, "funnel"], ["ordering3", "3+ orders", r => r.funnel.ordering3, int, "funnel"],
      ["reached", "Reached", r => r.funnel.reached, int, "funnel"]] as Column[]) : []),
  ];
  const shown = columns.filter(c => c[4] === view);
  const sorter = columns.find(c => c[0] === sort.k);
  const table = [...plan.rows].sort((a, b) => (sort.up ? 1 : -1) * (sorter ? sorter[2](a) - sorter[2](b) : nameOf(b.code).localeCompare(nameOf(a.code))));
  const extra = [["US, state unknown", plan.usOther], ["International", plan.intl], ["Total", { base: baseFull, goal: target }]] as const;

  const download = () => {
    const lines = [["State", ...columns.map(c => c[1]), "Credentials to target"], ...table.map(r => [nameOf(r.code), ...columns.map(c => (c[0] === "conv" && c[2](r) < 0 ? "" : String(Math.round(c[2](r) * 1e4) / 1e4))), r.credentials.slice(0, 3).map(c => c.credential).join(" / ")]),
      ...extra.map(([n, x]) => [n, String(Math.round(x.base * part)), String(Math.round(x.goal * part)), String(Math.round((x.goal - x.base) * part)), x.base > 0 ? String(Math.round((x.goal / x.base - 1) * 1e4) / 1e4) : ""])];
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

  // Credentials with a funnel but no registry market (mainly prospects with none recorded) get a row too, so the rows add up.
  const f = sel.funnel, market = MARKET[sel.code];
  const creds = [...new Set([...Object.keys(market), ...Object.keys(data.funnel?.[sel.code] ?? {})])]
    .map(c => ({ c, m: market[c], f: data.funnel?.[sel.code]?.[c] ?? NO_FUNNEL, gap: sel.credentials.find(g => g.credential === c) }))
    .sort((a, b) => (b.gap?.dollars ?? 0) - (a.gap?.dollars ?? 0));
  const biggest = Math.max(1, ...LEVERS.map(([k]) => sel.levers[k]));
  const tab = (key: string, name: string, on: boolean, click: () => void) => (
    <button key={key} type="button" aria-pressed={on} onClick={click}
      style={{ ...mono, fontSize: 10, padding: "7px 11px", border: `1px solid ${INK}`, marginRight: -1, background: on ? INK : "#FFFFFF", color: on ? "#FFFFFF" : INK, cursor: "pointer" }}>{name}</button>
  );
  const when = part === 1 ? "2027" : period;
  const toMake = (name: string, goal: number, base: number): [string, string, string] =>
    [name, usd(goal * part), `${plus((goal - base) * part)} extra${base > 0 ? ` (${signed(goal / base - 1)})` : ""} on ${usd(base * part)}`];

  return shell(
    <>
      {tiles(`Total to make, ${when}`, [
        toMake("All company", target, baseFull), toMake("United States", plan.usGoal, plan.usBase), toMake("International", plan.intl.goal, plan.intl.base),
      ], "repeat(auto-fit,minmax(230px,1fr))")}
      <div style={{ marginTop: 14 }}>
        {tiles("Where the US extra can come from, full year", [
          ["Potential found", usd(plan.potential), "from the four levers shown for each state"],
          ["Not explained yet", usd(plan.stretch), "extra that no lever accounts for"],
        ], "repeat(auto-fit,minmax(230px,1fr))")}
      </div>
      <div style={{ ...box, marginTop: 8, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 24 }}>
        {slider("US share of target", `${us}%`, us, 80, 100, "geo_us")}
        {slider("Split by size / potential", `${100 - mix} / ${mix}`, mix, 0, 100, "geo_mix")}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 16, alignItems: "flex-start" }}>
        <div style={{ ...box, flex: "3 1 520px", minWidth: 0, position: "relative" }}>
          <div style={{ display: "flex", flexWrap: "wrap" }} role="group" aria-label="Colour the map by">
            {COLOURS.map(([k, n]) => tab(k, n, by === k, () => setBy(k)))}
          </div>
          <svg viewBox="0 0 860 500" role="img" aria-label={`US map coloured by ${colourName}. The table below holds the same figures.`} style={{ width: "100%", display: "block", marginTop: 10 }}>
            {/* the picked state is drawn last so its outline is not covered */}
            {[...shapes].sort((a, b) => Number(a.code === picked) - Number(b.code === picked)).map(s => {
              const r = plan.rows.find(x => x.code === s.code)!;
              return <path key={s.code} d={s.d} fill={fill(valueOf(r))} stroke={s.code === picked ? INK : "#FFFFFF"} strokeWidth={s.code === picked ? 2.4 : 1} style={{ cursor: "pointer" }}
                onMouseEnter={() => setHover(s.code)} onMouseLeave={() => setHover(null)} onClick={() => setPicked(s.code)} />;
            })}
          </svg>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 11, color: GREY }}>
            {RAMP.map((c, i) => <span key={c} style={{ display: "flex", alignItems: "center", gap: 5 }}><i style={{ width: 14, height: 10, background: c }} />{i === 0 ? `under ${show(cuts[0] * scaled)}` : `${show(cuts[i - 1] * scaled)}+`}</span>)}
          </div>
          <div style={{ minHeight: 34, marginTop: 10, fontSize: 12, color: INK }} aria-live="polite">
            {tip ? <><b>{nameOf(tip.code)}</b> · total {usd(tip.goal * part)} · extra {plus((tip.goal - tip.base) * part)} ({signed(tip.growth)}) · potential {usd(tip.potential)} · penetration {pct(tip.pen, 2)} · {int(tip.left)} left out</> : <span style={{ color: GREY }}>Hover for a summary, click a state for its detail.</span>}
          </div>
          <div style={{ marginTop: 18 }}>
            <div style={{ ...label, margin: "0 0 8px" }}>{nameOf(sel.code)} by credential, largest opportunity first</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 8 }}>
              {creds.map(({ c, m, f: x, gap }) => (
                <div key={c} data-cred={c} style={{ border: `1px solid ${gap ? "#A9BEF7" : "#E4E4E4"}`, padding: "12px 14px" }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{c === "Unknown" ? "No credential" : c}</div>
                  <div style={{ fontSize: 11.5, color: gap ? BLUE : "#767676", margin: "2px 0 10px" }}>{gap ? `Add ${int(gap.providers)} providers, worth ${usd(gap.dollars)}` : "No extra providers asked"}</div>
                  {data.funnel ? (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: "8px 10px", marginBottom: 10 }}>
                      {[["Sign-ups", int(x.new_accounts)], ["Conversion", share(conversion(x))], ["Ordering", int(x.ordering)], ["Reached", int(x.reached)]].map(([name, value]) => (
                        <div key={name}><div style={{ fontSize: 10.5, color: GREY }}>{name}</div><div style={{ fontSize: 17, fontWeight: 600 }}>{value}</div></div>
                      ))}
                    </div>
                  ) : null}
                  {[...(data.funnel ? [["3+ orders", int(x.ordering3)]] : []),
                    ...(m ? [["Penetration", pct(m[1] > 0 ? m[3] / m[1] : 0, 2)], ["Left out", int(m[1] - m[2])], ["SAM / TAM", `${int(m[1])} / ${int(m[0])}`]] : [])].map(([name, value]) => (
                    <div key={name} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11.5, padding: "3px 0", borderTop: "1px solid #EDEDED" }}><span style={{ color: GREY }}>{name}</span><span>{value}</span></div>
                  ))}
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: GREY, marginTop: 6 }}>Add: providers needed to match the penetration of the stronger states. Worth: their 2027 revenue, joining through the year.</div>
          </div>
        </div>

        <aside aria-label={`${nameOf(sel.code)} detail`} style={{ flex: "2 1 360px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...box, border: `1px solid ${INK}` }}>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{nameOf(sel.code)}</div>
            <div style={{ fontSize: 12, color: GREY, marginTop: 10 }}>Total to make in {when}</div>
            <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em", color: BLUE }}>{usd(sel.goal * part)}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8, marginTop: 10, borderTop: "1px solid #EDEDED", paddingTop: 10 }}>
              {[["2026 pace", usd(sel.base * part)], ["Extra", plus((sel.goal - sel.base) * part)], ["Increase", signed(sel.growth)]].map(([name, value]) => (
                <div key={name}><div style={{ fontSize: 11, color: GREY }}>{name}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{value}</div></div>
              ))}
            </div>
            {part === 1 ? null : <div style={{ fontSize: 12, color: GREY, marginTop: 8 }}>Full year: {usd(sel.goal)} total, {plus(sel.goal - sel.base)} extra.</div>}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 10, fontSize: 12, color: GREY }}>
              Target first
              {sel.credentials.length ? sel.credentials.slice(0, 2).map(c => <b key={c.credential} style={{ color: BLUE, background: "#EEF3FE", padding: "3px 9px", borderRadius: 2 }}>{c.credential}</b>) : <span>no credential below the stronger states</span>}
            </div>
          </div>
          {sel.code === "NY" ? (
            <div style={{ background: "#FEF9E9", border: "1px solid #F1B669", padding: "10px 12px", fontSize: 12, lineHeight: 1.45 }}>
              <b>Permit covers Gut Zoomer New York only.</b> Growth is asked of that test alone ({usd(data.ny.gutOnly)} so far in 2026). {usd(sel.atRisk)} a year comes from other tests and is at risk until compliance confirms it.
              <label style={{ display: "flex", gap: 8, marginTop: 8 }}><input type="checkbox" checked={ny} onChange={e => set("geo_ny", e.target.checked)} />Keep the other tests in the plan at 2026’s level (off moves them to other states)</label>
            </div>
          ) : null}
          {data.funnel ? tiles("2026 funnel", [
            ["New sign-ups", int(f.new_accounts), "accounts opened in 2026"],
            ["Conversion", share(conversion(f)), `${int(f.signed_ordered)} ordered; ${int(f.signed_ordered3)} with 3+ orders`],
            ["Ordering", int(f.ordering), `existing too; ${int(f.ordering3)} with 3+ orders`],
            ["Reached", int(f.reached), "had a call or meeting"],
          ]) : <div style={{ ...box, fontSize: 12, color: GREY }}>The 2026 funnel is not available yet: its data is not live in Cube. Until it is, the “never ordered” lever counts as zero.</div>}
          {tiles("Market", [
            ["Left out", int(sel.left), "never signed up, of the SAM"],
            ["Penetration", pct(sel.pen, 2), "of the SAM ordered in 12 months"],
            ["SAM", int(sel.sam), "not billing Medicare"],
            ["TAM", int(sel.tam), "providers in professions we sell to"],
          ])}
          <div>
            <div style={{ ...label, margin: "0 0 6px" }}>Potential, full year</div>
            <div style={{ ...box, padding: "12px 14px", display: "grid", gap: 10 }}>
              {LEVERS.map(([k, n]) => (
                <div key={k}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12 }}><span>{n}</span><b style={mono}>{usd(sel.levers[k])}</b></div>
                  <div style={{ height: 6, background: "#EEF3FE", marginTop: 4 }}><div style={{ height: 6, width: `${(sel.levers[k] / biggest) * 100}%`, background: BLUE, borderRadius: "0 3px 3px 0" }} /></div>
                </div>
              ))}
              <div style={{ fontSize: 11.5, color: GREY, borderTop: "1px solid #EDEDED", paddingTop: 8 }}>Not explained by these: <b style={{ color: INK }}>{usd(Math.max(0, sel.goal - sel.base - sel.potential))}</b></div>
            </div>
          </div>
          {tiles("Health", [
            ["Against 2025", sel.r25 > 0 ? signed(sel.r26 / sel.r25 - 1) : "—", "revenue, same dates"],
            ["Fourth quarter", sel.q4 == null ? "—" : signed(sel.q4), "against last year"],
            ["Kept", sel.r25 > 0 ? pct(sel.kept / sel.r25) : "—", "2025 customers’ spend this year"],
            ["Top five", pct(sel.top5), "share held by the largest providers"],
          ])}
        </aside>
      </div>

      <div style={{ ...box, marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div style={label}>All states, {when}</div>
          <div style={{ display: "flex", marginLeft: "auto" }} role="group" aria-label="Table columns">
            {VIEWS.filter(([k]) => k !== "funnel" || data.funnel).map(([k, n]) => tab(k, n, view === k, () => setView(k)))}
          </div>
          <button type="button" onClick={download} style={{ ...mono, fontSize: 10, padding: "7px 11px", border: `1px solid ${INK}`, background: "#FFFFFF", cursor: "pointer" }}>Download CSV</button>
        </div>
        <div style={{ overflow: "auto", maxHeight: 520, marginTop: 8 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr>{[["name", "State"], ...shown].map(([k, h]) => (
              <th key={k as string} aria-sort={sort.k === k ? (sort.up ? "ascending" : "descending") : undefined} style={{ ...cell, position: "sticky", top: 0, background: "#FFFFFF", textAlign: k === "name" ? "left" : "right" }}>
                <button type="button" onClick={() => setSort(s => ({ k: k as string, up: s.k === k ? !s.up : false }))} style={{ ...label, border: "none", background: "none", padding: 0, cursor: "pointer", color: sort.k === k ? BLUE : GREY }}>{h as string}{sort.k === k ? (sort.up ? " ↑" : " ↓") : ""}</button>
              </th>))}{view === "goal" ? <th style={{ ...cell, ...label, position: "sticky", top: 0, background: "#FFFFFF" }}>Target first</th> : null}</tr></thead>
            <tbody>
              {table.map(r => (
                <tr key={r.code} style={{ background: r.code === picked ? "#EEF3FE" : undefined }}>
                  <td style={{ ...cell, textAlign: "left" }}><button type="button" onClick={() => setPicked(r.code)} style={{ border: "none", background: "none", padding: 0, font: "inherit", fontWeight: 600, cursor: "pointer" }}>{nameOf(r.code)}</button></td>
                  {shown.map(([k, , get, fmt]) => <td key={k} style={cell}>{fmt(get(r))}</td>)}
                  {view === "goal" ? <td style={cell}>{r.credentials.slice(0, 2).map(c => c.credential).join(", ") || "—"}</td> : null}
                </tr>
              ))}
            </tbody>
            {view === "goal" ? (
              <tfoot style={{ position: "sticky", bottom: 0, background: "#FFFFFF" }}>
                {extra.map(([n, x]) => <tr key={n} style={{ fontWeight: n === "Total" ? 700 : 400 }}><td style={{ ...cell, textAlign: "left" }}>{n}</td><td style={cell}>{usd(x.base * part)}</td><td style={cell}>{usd(x.goal * part)}</td><td style={cell}>{plus((x.goal - x.base) * part)}</td><td style={cell}>{x.base > 0 ? signed(x.goal / x.base - 1) : "—"}</td><td style={cell} /></tr>)}
              </tfoot>
            ) : null}
          </table>
        </div>
        <div style={{ ...label, margin: "14px 0 4px" }}>How to read this</div>
        <ul style={{ fontSize: 11.5, color: GREY, lineHeight: 1.6, margin: 0, padding: "0 0 0 16px", listStyle: "disc", maxWidth: 900 }}>
          <li>Total is what the state has to bring in. Extra is the total less the 2026 pace.</li>
          <li>Potential shows where there is room, not where growth will happen: tested on 2025 data, it did not predict which states grew in 2026 (rank correlation −0.13).</li>
          <li>Each state’s increase is held between 8% and 35%, except New York. The limits widen when the US increase averages under 16% or over 29%.</li>
          <li>New sign-ups are accounts opened in 2026; conversion is the share of them that ordered; ordering counts every account with a 2026 order; reached means a call or meeting in 2026.</li>
          <li>TAM and SAM leave out dentists, pharmacists, physical therapists and nurses below NP, who almost never order.</li>
          <li>Penetration is a minimum: only about 65% of our ordering providers can be matched to the national registry.</li>
          <li>A state is the provider’s, not the patient’s.</li>
        </ul>
      </div>
    </>,
  );
}

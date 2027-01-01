import { geoAlbersUsa, geoPath } from "d3-geo";
import { type CSSProperties, type ReactNode, useState } from "react";
import { feature } from "topojson-client";
import usTopo from "us-atlas/states-10m.json";
import type { SplitRow } from "@/lib/stateSplit";
import { STATES, stateName } from "../../../analytics/geoKey";
import type { Funnel, FunnelData, StateData, StateRow } from "../../../analytics/growthStates";

/**
 * Goals by state on the Growth plan page, above the planner's tree, which shows the picked state: the map beside the picked state's
 * figures, then every state (`StateTable`) and the picked state's credentials. The split itself is src/lib/stateSplit.ts.
 */
export type StateInputs = StateData & { funnel: FunnelData | null };
export type StateView = {
  data: StateInputs;
  /** The plan split over the states, "other" and "intl", and the company row they add up to. */
  rows: Record<string, SplitRow>; company: SplitRow;
  /** "2027", or the quarters picked. */
  when: string; picked: string | null; pick: (code: string | null) => void;
  /** States set by hand: full-year increase on the 2026 pace, in percent. The other states take the difference. */
  edits: Record<string, number>; setEdit: (code: string, up: number | null) => void; clearEdits: () => void;
};

export const BLUE = "#0142E2", INK = "#161616", GREY = "#6B6B6B", PALE = "#EEF3FE", LINE = "#EDEDED";
const RAMP = ["#DCE5FC", "#A9BEF7", "#6F92F0", "#3565E8", "#0135B5"];
const mono: CSSProperties = { fontFamily: '"GT Pressura Mono","Roboto Mono",monospace' };
export const label: CSSProperties = { ...mono, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: GREY };
export const box: CSSProperties = { background: "#FFFFFF", border: "1px solid #E4E4E4", padding: 18 };


const usd = (v: number) => { const a = Math.abs(v), s = v < 0 && a >= 0.5 ? "−$" : "$"; return a >= 1e6 ? `${s}${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${s}${Math.round(a / 1e3)}K` : `${s}${Math.round(a)}`; };
/** Money with its sign, for amounts that are extra on top of something. */
const plus = (v: number) => (v >= 0.5 ? "+" : "") + usd(v);
const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`.replace("-", "−");
const signed = (v: number) => (v > 0 ? "+" : "") + pct(v);
const int = (v: number) => Math.round(v).toLocaleString("en-US");
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
/** A ratio that may not exist (nothing to divide by) shows as a dash. */
const maybe = (v: number | null, f: (v: number) => string) => (v == null ? "—" : f(v));
const share = (v: number | null) => maybe(v, x => pct(x, 0));
const change = (now: number, before: number) => { const r = ratio(now, before); return r == null ? null : r - 1; };
const credName = (c: string) => (c === "Unknown" ? "No credential" : c);

type Feat = { id?: string | number; properties: { name?: string } };
// biome-ignore lint/suspicious/noExplicitAny: topojson types are structural
const features = (feature(usTopo as any, (usTopo as any).objects.states) as any).features as Feat[];
const path = geoPath(geoAlbersUsa().fitSize([860, 500], { type: "FeatureCollection", features } as never));
const CODE = Object.fromEntries(STATES.map(c => [stateName(c), c]));
const shapes = features.map(f => ({ code: CODE[f.properties.name ?? ""], d: path(f as never) ?? "" })).filter(s => s.code && s.d);

const NO_FUNNEL: Funnel = { known: 0, reached: 0, new_accounts: 0, signed_ordered: 0, signed_ordered3: 0, ordering: 0, ordering3: 0, dormant: 0 };
const addUp = <T extends Record<string, number>>(xs: T[], zero: T): T =>
  xs.reduce((t, x) => Object.fromEntries(Object.keys(t).map(k => [k, t[k] + x[k]])) as T, zero);
const NO_HISTORY: Omit<StateRow, "code"> = { r25: 0, r26: 0, kept: 0, n25: 0, n26: 0, active: 0, active3: 0, q4Last: 0, q4Now: 0 };
const NO_SPLIT: SplitRow = { start: 0, target: 0, extra: 0, bundle: 0, products: 0, funnel: 0, open: 0, moved: 0, formulaUp: 0 };

/** One state, or all of the US: its part of the plan, its history and its providers. */
type Row = { code: string; plan: SplitRow; past: Omit<StateRow, "code">; f: Funnel; creds: Record<string, Funnel> };
const conversion = (f: Funnel) => ratio(f.signed_ordered, f.new_accounts);
/** Where the most sign-ups are still waiting to order: the credentials to call first. */
const callFirst = (r: Row) => Object.entries(r.creds).filter(([c, f]) => c !== "Unknown" && f.dormant > 0).sort((a, b) => b[1].dormant - a[1].dormant).map(([c]) => c);

function rowsOf({ data, rows }: StateView): { states: Row[]; other: Row; us: Row } {
  const row = (code: string, past: Omit<StateRow, "code">, creds: Record<string, Funnel>): Row => ({ code, plan: rows[code], past, creds, f: addUp(Object.values(creds), NO_FUNNEL) });
  const states = data.states.map(({ code, ...past }) => row(code, past, data.funnel?.[code] ?? {}));
  const other = row("other", NO_HISTORY, data.funnel?.OTHER ?? {});
  const all = [...states, other], creds: Record<string, Funnel> = {};
  for (const r of all) for (const [c, f] of Object.entries(r.creds)) creds[c] = addUp([creds[c] ?? NO_FUNNEL, f], NO_FUNNEL);
  return { states, other, us: { code: "", plan: addUp(all.map(r => r.plan), NO_SPLIT), past: addUp(states.map(r => r.past), NO_HISTORY), f: addUp(all.map(r => r.f), NO_FUNNEL), creds } };
}

/** A titled group of small figures: name, number, one short line. Takes its share of any spare height. */
const tiles = (title: string, items: Array<[string, string, string]>, columns = 2) => (
  <div style={{ display: "flex", flexDirection: "column", flex: "1 0 auto", minWidth: 0 }}>
    <div style={{ ...label, margin: "0 0 6px" }}>{title}</div>
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`, gridAutoRows: "1fr", gap: 8, flex: 1 }}>
      {items.map(([name, value, note]) => (
        <div key={name} style={{ ...box, padding: "10px 12px" }}>
          <div style={{ fontSize: 12, color: GREY }}>{name}</div>
          <div style={{ fontSize: 21, fontWeight: 600, letterSpacing: "-0.02em", margin: "3px 0 1px" }}>{value}</div>
          <div style={{ fontSize: 11, color: "#767676", lineHeight: 1.35 }}>{note}</div>
        </div>
      ))}
    </div>
  </div>
);

const track = (of: number) => (
  <div style={{ height: 5, background: PALE, margin: "4px 0" }}><div style={{ height: 5, width: `${Math.min(1, Math.max(0, of)) * 100}%`, background: BLUE }} /></div>
);

/** A credential table cell: the figure, a thin bar for its size against the column's largest, and a second figure under it. */
const cred = (value: ReactNode, note = "", of?: number) => (
  <td style={{ padding: "8px 8px", textAlign: "right", verticalAlign: "top", whiteSpace: "nowrap", borderBottom: `1px solid ${LINE}` }}>
    <div style={{ fontWeight: 600 }}>{value}</div>
    {of == null ? null : track(of)}
    {note ? <div style={{ fontSize: 10.5, color: GREY }}>{note}</div> : null}
  </td>
);
export const td: CSSProperties = { padding: "8px 8px", textAlign: "right", whiteSpace: "nowrap", borderBottom: `1px solid ${LINE}` };
export const th: CSSProperties = { ...td, ...label, letterSpacing: 0, verticalAlign: "bottom", whiteSpace: "normal" };
const button = (on = false): CSSProperties => ({ ...mono, fontSize: 10, padding: "7px 11px", border: `1px solid ${INK}`, background: on ? INK : "#FFFFFF", color: on ? "#FFFFFF" : INK, cursor: "pointer" });

/** The picked state's increase: drag the slider or type it. A drag counts on release, so the states are not split again at every step. */
function IncreaseInput({ value, onSet }: { value: string; onSet: (up: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [from, setFrom] = useState(value);
  // a new figure from outside replaces what was being typed; no remount, so the keyboard focus stays
  if (from !== value) { setFrom(value); setDraft(null); }
  const shown = draft ?? value;
  const release = (e: { currentTarget: HTMLInputElement }) => { if (e.currentTarget.value !== value) onSet(Number(e.currentTarget.value)); };
  return (
    <>
      <input type="range" aria-label="Full-year increase, slider" min="0" max={Math.max(60, Math.ceil(Number(value)))} step="0.1" value={shown} onChange={e => setDraft(e.target.value)} onPointerUp={release} onKeyUp={release} style={{ flex: "1 1 160px", minWidth: 0 }} />
      <label style={{ display: "flex", alignItems: "center", gap: 6 }}>Full-year increase %
        <input name="up" type="number" min="0" step="0.1" required value={shown} onChange={e => setDraft(e.target.value)} style={{ width: 80, padding: "5px 8px", fontSize: 14, border: `1px solid ${INK}` }} />
      </label>
    </>
  );
}

const COLOURS: Array<[string, (when: string) => string, (r: Row) => number, (v: number) => string]> = [
  ["target", w => `${w} target`, r => r.plan.target, usd], ["extra", () => "Extra", r => r.plan.extra, plus],
  ["up", () => "Extra %", r => ratio(r.plan.extra, r.plan.start) ?? 0, signed],
  ["yoy", () => "2026 vs 2025", r => change(r.past.r26, r.past.r25) ?? 0, signed],
];

export function StateGoals({ view, err }: { view: StateView | null; err?: string }) {
  const [by, setBy] = useState("target");
  const [hover, setHover] = useState<string | null>(null);
  const shell = (body: ReactNode) => (
    <section style={{ marginBottom: 28 }} aria-label="Goals by state">
      <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", margin: "0 0 12px" }}>Goals by state{view ? `, ${view.when}` : ""}</div>
      {body}
    </section>
  );
  if (err) return shell(<div style={box}>The state figures could not be loaded: {err}. The company plan below still works.</div>);
  if (!view) return shell(<div style={box}>Loading the state figures…</div>);

  const { data, rows, company, when, picked, pick, edits, setEdit, clearEdits } = view, { states, us } = rowsOf(view);
  const hand = Object.keys(edits).length, byHand = picked != null && picked in edits;
  const sel = states.find(r => r.code === picked) ?? us, name = picked ? stateName(picked) : "United States", tip = states.find(r => r.code === hover);
  const { plan, past, f } = sel;
  const [, colourName, valueOf, show] = COLOURS.find(c => c[0] === by)!;
  const ranked = states.map(valueOf).sort((a, b) => a - b);
  // five equal-count steps: a few very large states would otherwise wash the rest out
  const cuts = [1, 2, 3, 4].map(i => ranked[Math.floor((ranked.length * i) / 5)]);
  const fill = (v: number) => RAMP[cuts.filter(c => v >= c).length];
  const rank = 1 + states.filter(r => r.plan.extra > plan.extra).length;
  const against = (r: SplitRow) => `${plus(r.extra)} extra${r.start > 0 ? ` (${signed(r.extra / r.start)})` : ""} on ${usd(r.start)}`;
  const stat = (title: string, value: string, note: string) => (
    <div>
      <div style={label}>{title}</div>
      <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em", margin: "6px 0 2px" }}>{value}</div>
      <div style={{ fontSize: 11.5, color: GREY, lineHeight: 1.35 }}>{note}</div>
    </div>
  );
  const part = (v: number, of: number) => (picked && of > 0 ? `${pct(v / of)} of the company’s` : "");
  const lost = past.r25 > 0 ? 1 - past.kept / past.r25 : null;
  const levers: Array<[string, number, string, string]> = [
    ["Bundles", plan.bundle, part(plan.bundle, company.bundle), ""],
    ["Standalone products", plan.products, part(plan.products, company.products), lost == null ? "" : `2025’s providers spend ${pct(Math.abs(lost), 0)} ${lost >= 0 ? "less" : "more"} this year`],
    ["New business", plan.funnel, part(plan.funnel, company.funnel), data.funnel ? `${int(f.dormant)} sign-ups never ordered; ${int(f.ordering - f.ordering3)} providers have 1–2 orders` : ""],
    [plan.open < -0.5 ? "Covered beyond the extra" : "Still to find", plan.open, "", ""],
  ];
  if (Math.abs(plan.moved) >= 0.5) levers.push(["Set by hand", plan.moved, "", byHand ? "added to or taken from this state" : "taken by or given to the states set by hand"]);
  const up = (plan.limit ?? (picked ? edits[picked] : undefined) ?? plan.formulaUp).toFixed(1);
  const creds = Object.entries(sel.creds).filter(([, x]) => x.dormant + x.new_accounts + x.ordering > 0).sort((a, b) => Number(a[0] === "Unknown") - Number(b[0] === "Unknown") || b[1].dormant - a[1].dormant || b[1].ordering - a[1].ordering);
  const most = (k: keyof Funnel) => Math.max(1, ...creds.map(([, x]) => x[k]));
  const first = callFirst(sel).slice(0, 2);

  return shell(
    <>
      <div style={{ ...box, border: `1px solid ${INK}`, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 20 }}>
        {stat("Company target", usd(company.target), against(company))}
        {stat("US target", usd(us.plan.target), against(us.plan))}
        {stat("International target", usd(rows.intl.target), against(rows.intl))}
        <div>
          <label>
            <span style={label}>Show the plan for</span>
            <select value={picked ?? ""} onChange={e => pick(e.target.value || null)} style={{ display: "block", width: "100%", marginTop: 8, padding: "8px 10px", fontSize: 14, border: `1px solid ${INK}`, background: "#FFFFFF" }}>
              <option value="">All states</option>
              {[...STATES].sort((a, b) => stateName(a).localeCompare(stateName(b))).map(c => <option key={c} value={c}>{stateName(c)}</option>)}
            </select>
            <span style={{ display: "block", fontSize: 11.5, color: GREY, marginTop: 5 }}>The tree below follows this choice.</span>
          </label>
          {hand ? <span style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, fontSize: 12 }}><b>{hand} {hand === 1 ? "state" : "states"} set by hand</b><button type="button" onClick={clearEdits} style={button()}>Clear all</button></span> : null}
        </div>
      </div>

      {/* both columns stretch to the same height; the map takes the spare room */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 16, alignItems: "stretch" }}>
        <div style={{ flex: "1 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...box, flex: 1, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", flexWrap: "wrap" }} role="group" aria-label="Colour the map by">
              {COLOURS.map(([k, n]) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} style={{ ...button(by === k), marginRight: -1 }}>{n(when)}</button>)}
            </div>
            <div style={{ flex: 1, position: "relative", minHeight: 360, margin: "10px 0" }}>
              <svg viewBox="0 0 860 500" role="img" aria-label={`US map coloured by ${colourName(when)}. The table of all states holds the same figures.`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
                {/* the picked state is drawn last so its outline is not covered */}
                {[...shapes].sort((a, b) => Number(a.code === picked) - Number(b.code === picked)).map(s => {
                  const r = states.find(x => x.code === s.code)!;
                  return <path key={s.code} d={s.d} data-state={s.code} fill={fill(valueOf(r))} stroke={s.code === picked ? INK : "#FFFFFF"} strokeWidth={s.code === picked ? 2.4 : 1} style={{ cursor: "pointer" }}
                    onMouseEnter={() => setHover(s.code)} onMouseLeave={() => setHover(null)} onClick={() => pick(s.code === picked ? null : s.code)} />;
                })}
              </svg>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 11, color: GREY }}>
              {RAMP.map((c, i) => <span key={c} style={{ display: "flex", alignItems: "center", gap: 5 }}><i style={{ width: 14, height: 10, background: c }} />{i === 0 ? `under ${show(cuts[0])}` : `${show(cuts[i - 1])}+`}</span>)}
            </div>
            <div style={{ minHeight: 18, marginTop: 10, fontSize: 12, color: INK }} aria-live="polite">
              {tip ? <><b>{stateName(tip.code)}</b> · target {usd(tip.plan.target)} · extra {plus(tip.plan.extra)} ({share(ratio(tip.plan.extra, tip.plan.start))}) · 2026 vs 2025 {maybe(change(tip.past.r26, tip.past.r25), signed)}</> : <span style={{ color: GREY }}>Hover for a summary. Click a state to see its plan; click it again for all states.</span>}
            </div>
          </div>
        </div>

        <aside aria-label={`${name} detail`} style={{ flex: "1 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...box, border: `1px solid ${INK}` }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 16 }}>
              <div>
                <div style={{ fontSize: 22, fontWeight: 600 }}>{name}</div>
                <div style={{ fontSize: 12, color: GREY, marginTop: 6 }}>Target for {when}</div>
                <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em", color: BLUE }}>{usd(plan.target)}</div>
              </div>
              <div style={{ display: "flex", gap: 22, paddingBottom: 6 }}>
                {[["2026 pace", usd(plan.start)], ["Extra", plus(plan.extra)], ["Increase", maybe(ratio(plan.extra, plan.start), signed)]].map(([n, v]) => (
                  <div key={n}><div style={{ fontSize: 11, color: GREY }}>{n}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{v}</div></div>
                ))}
              </div>
            </div>
            {picked ? (
              // keyed by state, so what was typed for one never carries to another
              <form key={picked} onSubmit={e => { e.preventDefault(); const v = Number(new FormData(e.currentTarget).get("up")); if (Number.isFinite(v) && v >= 0) setEdit(picked, v); }}
                style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, borderTop: `1px solid ${LINE}`, paddingTop: 10, marginTop: 8, fontSize: 12 }}>
                <IncreaseInput value={up} onSet={v => setEdit(picked, v)} />
                <button type="submit" style={button(true)}>Set</button>
                {byHand ? <><button type="button" onClick={() => setEdit(picked, null)} style={button()}>Use formula</button><span style={{ color: GREY }}>formula {signed(plan.formulaUp / 100)}</span></> : null}
                {plan.limit != null ? <span role="alert" style={{ color: "#8A5A00", width: "100%" }}>Closest possible: {signed(plan.limit / 100)}. A state cannot go below the same period last year, or above what the other states can give up.</span> : null}
              </form>
            ) : null}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, borderTop: `1px solid ${LINE}`, paddingTop: 10, marginTop: 8, fontSize: 12, color: GREY }}>
              <span>{pct(ratio(plan.extra, company.extra) ?? 0)} of the company’s extra{picked ? `, number ${rank} of ${states.length} states` : ""}.</span>
              {first.length ? <span style={{ display: "flex", alignItems: "center", gap: 6 }}>Call first {first.map(c => <b key={c} style={{ color: BLUE, background: PALE, padding: "3px 9px", borderRadius: 2 }}>{c}</b>)}</span> : null}
            </div>
          </div>
          {picked === "NY" ? (
            <div style={{ background: "#FEF9E9", border: "1px solid #F1B669", padding: "10px 12px", fontSize: 12, lineHeight: 1.45 }}>
              <b>The permit covers Gut Zoomer New York only.</b> Growth is asked of standalone Gut and new business; the other states take the rest. Gut Zoomer New York alone made {usd(data.nyGutOnly)} of New York’s {usd(past.r26)} so far in 2026: the other tests are at risk until compliance confirms them.
            </div>
          ) : null}
          {tiles(`Where the extra ${plus(plan.extra)} comes from`, levers.map(([n, v, of, note]): [string, string, string] => [n, usd(v), note || of]), levers.length)}
          {tiles("2026 at a glance", [
            ["Sign-ups", data.funnel ? int(f.new_accounts) : "—", data.funnel ? "accounts opened" : "funnel not available"],
            ["Conversion", data.funnel ? share(conversion(f)) : "—", data.funnel ? `${int(f.signed_ordered)} of them ordered` : ""],
            ["Ordering", data.funnel ? int(f.ordering) : "—", data.funnel ? `${int(f.ordering3)} with 3+ orders` : ""],
            ["Revenue vs 2025", maybe(change(past.r26, past.r25), signed), `fourth quarter ${maybe(change(past.q4Now, past.q4Last), signed)}`],
            ["Patient traffic", maybe(change(past.n26, past.n25), signed), `${int(past.n26)} orders`],
            ["Existing providers", maybe(change(past.kept, past.r25), signed), "spend of 2025’s providers"],
          ], 3)}
          {data.funnel ? null : <div style={{ ...box, fontSize: 12, color: GREY }}>The provider funnel is not available: its data could not be read from Cube.</div>}
        </aside>
      </div>

      <StateTable view={view} />

      {data.funnel ? (
        <details style={{ ...box, marginTop: 16 }}>
          <summary style={{ fontSize: 18, fontWeight: 600, cursor: "pointer" }}>{name} by credential, most sign-ups to activate first</summary>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table aria-label="Credentials" style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead><tr><th style={{ ...th, textAlign: "left" }}>Credential</th>{["Never ordered", "2026 sign-ups", "Ordering"].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {creds.map(([c, x]) => (
                  <tr key={c} style={{ background: first.includes(c) ? "#F7F9FF" : undefined }}>
                    <td style={{ ...td, textAlign: "left", whiteSpace: "normal", borderLeft: `3px solid ${first.includes(c) ? BLUE : "transparent"}` }}><b>{credName(c)}</b></td>
                    {cred(<span style={{ color: first.includes(c) ? BLUE : undefined }}>{int(x.dormant)}</span>, "", x.dormant / most("dormant"))}
                    {cred(int(x.new_accounts), x.new_accounts ? `${share(conversion(x))} ordered` : "", x.new_accounts / most("new_accounts"))}
                    {cred(int(x.ordering), x.ordering ? `${int(x.ordering3)} with 3+` : "", x.ordering / most("ordering"))}
                  </tr>
                ))}
                <tr style={{ background: PALE }}>
                  <td style={{ ...td, textAlign: "left", whiteSpace: "normal", borderLeft: "3px solid transparent" }}><b>All of {picked ? name : "the US"}</b></td>
                  {cred(int(f.dormant))}{cred(int(f.new_accounts), f.new_accounts ? `${share(conversion(f))} ordered` : "")}{cred(int(f.ordering), `${int(f.ordering3)} with 3+`)}
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      ) : null}

      <div style={{ ...box, marginTop: 16, padding: "12px 18px", background: picked ? PALE : "#FFFFFF", display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }} aria-live="polite">
        <div style={{ fontSize: 14 }}>
          <b>The tree below shows {picked ? name : "the whole company, with international"}.</b>{" "}
          <span style={{ color: GREY, fontSize: 12.5 }}>{picked ? `${Math.abs(plan.moved) >= 0.5 ? `Its target includes ${plus(plan.moved)} set by hand, which the levers do not cover. ` : ""}Moving its sliders is a try-out: it is not saved and does not change the company plan.` : "Pick a state to see its own plan."}</span>
        </div>
        {picked ? <button type="button" onClick={() => pick(null)} style={button(true)}>Back to all states</button> : null}
      </div>
    </>,
  );
}

type Column = { k: string; head: string; group: string; get: (r: Row) => number | null; fmt: (v: number) => string };

export function StateTable({ view }: { view: StateView | null }) {
  const [sort, setSort] = useState<{ k: string; up: boolean }>({ k: "target", up: false });
  if (!view) return null;
  const { data, rows, company, when, picked, pick, edits } = view, { states, other, us } = rowsOf(view);
  const goal = `${when} goal`, col = (group: string, k: string, head: string, get: Column["get"], fmt: Column["fmt"]): Column => ({ k, head, group, get, fmt });
  const columns: Column[] = [
    col(goal, "target", "Target", r => r.plan.target, usd), col(goal, "start", "2026 pace", r => r.plan.start, usd), col(goal, "extra", "Extra", r => r.plan.extra, plus), col(goal, "up", "Extra %", r => ratio(r.plan.extra, r.plan.start), signed),
    col("Extra by lever", "bundle", "Bundles", r => r.plan.bundle, usd), col("Extra by lever", "products", "Products", r => r.plan.products, usd), col("Extra by lever", "new", "New", r => r.plan.funnel, usd), col("Extra by lever", "open", "To find", r => r.plan.open, usd),
    ...(Object.keys(edits).length ? [col("Extra by lever", "moved", "Moved", r => r.plan.moved, plus)] : []),
    col("2026 vs 2025", "yoy", "Revenue", r => change(r.past.r26, r.past.r25), signed), col("2026 vs 2025", "traffic", "Orders", r => change(r.past.n26, r.past.n25), signed),
    ...(data.funnel ? [
      col("2026 providers", "signed", "Sign-ups", r => r.f.new_accounts, int), col("2026 providers", "conv", "Conv.", r => conversion(r.f), v => pct(v, 0)), col("2026 providers", "ordering", "Ordering", r => r.f.ordering, int),
      col("2026 providers", "ordering3", "3+", r => r.f.ordering3, int),
    ] : []),
  ];
  const groups = columns.reduce<Array<[string, number]>>((g, c) => (g.at(-1)?.[0] === c.group ? [...g.slice(0, -1), [c.group, g.at(-1)![1] + 1]] : [...g, [c.group, 1]]), []);
  const sorter = columns.find(c => c.k === sort.k);
  const sorted = [...states].sort((a, b) => (sort.up ? 1 : -1) * (sorter ? (sorter.get(a) ?? -1e12) - (sorter.get(b) ?? -1e12) : stateName(b.code).localeCompare(stateName(a.code))));
  // The rows under the states make the table add up to the company. Figures we do not have for a row stay blank.
  const none = { past: NO_HISTORY, f: NO_FUNNEL, creds: {} };
  const footer = ([["US, no state or territory", other, ["2026 vs 2025"]], ["International", { code: "intl", plan: rows.intl, ...none }, ["2026 vs 2025", "2026 providers"]], ["Total", { ...us, plan: company }, ["2026 vs 2025"]]] as Array<[string, Row, string[]]>)
    .map(([name, r, blank]) => ({ name, cells: columns.map(c => (blank.includes(c.group) ? null : c.get(r))) }));

  const download = () => {
    const raw = (v: number | null) => (v == null ? "" : String(Math.round(v * 1e4) / 1e4));
    const lines = [["State", ...columns.map(c => `${c.group}: ${c.head}`), "Call first"],
      ...sorted.map(r => [stateName(r.code), ...columns.map(c => raw(c.get(r))), callFirst(r).slice(0, 3).join(" / ")]),
      ...footer.map(x => [x.name, ...x.cells.map(raw)])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.map(l => l.map(x => `"${x}"`).join(",")).join("\n")], { type: "text/csv" }));
    a.download = "state-goals-2027.csv"; a.click(); URL.revokeObjectURL(a.href);
  };
  const small: CSSProperties = { padding: "6px 5px", textAlign: "right", whiteSpace: "nowrap", borderBottom: `1px solid ${LINE}` };
  const pinned: CSSProperties = { position: "sticky", left: 0, background: "inherit", textAlign: "left" };
  return (
    <section style={{ ...box, marginTop: 16 }} aria-label="All states">
      <details>
      <summary style={{ fontSize: 18, fontWeight: 600, cursor: "pointer" }}>All states, {when}</summary>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
        <button type="button" onClick={download} style={button()}>Download CSV</button>
      </div>
      <div style={{ overflow: "auto", maxHeight: 420, marginTop: 8 }}>
        <table aria-label="All states" style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 11.5 }}>
          <thead style={{ position: "sticky", top: 0, background: "#FFFFFF", zIndex: 1 }}>
            <tr>
              <th style={{ ...small, borderBottom: "none" }} />
              {groups.map(([name, n]) => <th key={name} colSpan={n} style={{ ...small, ...label, letterSpacing: 0, textAlign: "center", color: BLUE, borderBottom: `2px solid ${PALE}` }}>{name}</th>)}
              <th style={{ ...small, borderBottom: "none" }} />
            </tr>
            <tr>
              {[{ k: "name", head: "State" }, ...columns].map(c => (
                <th key={c.k} aria-sort={sort.k === c.k ? (sort.up ? "ascending" : "descending") : undefined} style={{ ...small, textAlign: c.k === "name" ? "left" : "right" }}>
                  <button type="button" onClick={() => setSort(s => ({ k: c.k, up: s.k === c.k ? !s.up : false }))} style={{ ...label, letterSpacing: 0, border: "none", background: "none", padding: 0, cursor: "pointer", color: sort.k === c.k ? BLUE : GREY }}>{c.head}{sort.k === c.k ? (sort.up ? " ↑" : " ↓") : ""}</button>
                </th>
              ))}
              <th style={{ ...small, ...label, letterSpacing: 0 }}>Call first</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(r => (
              <tr key={r.code} style={{ background: r.code === picked ? PALE : "#FFFFFF" }}>
                <td style={{ ...small, ...pinned }}><button type="button" onClick={() => pick(r.code)} style={{ border: "none", background: "none", padding: 0, font: "inherit", fontWeight: 600, cursor: "pointer" }}>{stateName(r.code)}{r.code in edits ? " •" : ""}</button></td>
                {columns.map(c => <td key={c.k} style={small}>{maybe(c.get(r), c.fmt)}</td>)}
                <td style={small}>{callFirst(r).slice(0, 2).join(", ") || "—"}</td>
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
      <details style={{ marginTop: 10 }}>
      <summary style={{ ...label, cursor: "pointer" }}>How to read this</summary>
      <ul style={{ fontSize: 11.5, color: GREY, lineHeight: 1.6, margin: 0, padding: "6px 0 0 16px", listStyle: "disc", maxWidth: 900 }}>
        <li>A state’s extra is the company’s dollars for each lever times the state’s 2026 share of that lever: its bundled orders, its standalone orders by product, and its sign-ups and first three orders.</li>
        <li>Target is the state’s 2026 pace plus its extra. The states, the no-state row and international add up to the company plan above.</li>
        <li>States are asked for similar growth because past growth does not tell which states grow next; compare each with its 2026 against 2025.</li>
        <li>A minus under “To find” means the levers, as set, cover more than the extra.</li>
        <li>For a meeting: set the growth target, shape the company levers, then set individual states and Save. A state set by hand (•) keeps its percentage when levers move.</li>
        <li>The other states take the difference in proportion to their own extra, shown under “Moved”. New York and international do not move, so the company total stays.</li>
        <li>Prices are the company’s average per product, in every state. New York is asked for standalone Gut and new business only.</li>
        <li>A state is the provider’s, not the patient’s. Sign-ups are accounts opened in 2026.</li>
        <li>The tree’s new-business figures cover the dashboard’s current period (the days shown on that card), so its sign-ups and conversion differ from the full-2026 figures here.</li>
      </ul>
      </details>
      </details>
    </section>
  );
}

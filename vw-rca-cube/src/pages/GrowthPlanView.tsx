import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { mergePlanData, type Merged } from "@/lib/growthPlanData";
import {
  COMBOS, DEFAULTS, SOLVE_SHARES, applyInputs, availKeys, evaluate, initialState, money, num, setInput, solveTo, syncPlan, type PlannerState,
} from "@/lib/growthPlanner";
import { pw } from "./gatePw";
import { fiveQuestions } from "./growthplan/qna";
import "./growthplan.css";

const PLAN_NAME = "FY2027 plan";
const QUARTERS = ["q", "q2", "q3", "q4"];
const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;

type Field = { key: string; label: string; unit?: string; step?: number; scale?: number; note?: string };
const GROUPS: Array<{ title: string; fields: Field[] }> = [
  { title: "Revenue so far", fields: [
    { key: "achieved", label: "Revenue, 1 Jan to as-of date", unit: "$", step: 1000, note: "All clinics and products, as on Overview" },
    { key: "wdShare", label: "Share earned on weekdays", unit: "%", step: 0.1 },
    { key: "slowDays", label: "Slow weekdays in the plan year (holidays)", step: 1 },
    { key: "slowFactor", label: "A slow weekday earns", unit: "% of a normal one", step: 1 },
  ] },
  { title: "Bundles", fields: [
    { key: "bundleOrders", label: "Bundle orders in the window", step: 1 },
    { key: "bundleDays", label: "Calendar days in the window", step: 1 },
    { key: "aov", label: "Average bundle order value", unit: "$", step: 1 },
    { key: "tier1", label: "Bundles with 1 zoomer", unit: "%", step: 1, note: "Planner's judgement" },
    { key: "tier2", label: "Bundles with 2 zoomers", unit: "%", step: 1 },
    { key: "tier3", label: "Bundles with 3 zoomers", unit: "%", step: 1 },
    { key: "price1", label: "Price, 1-zoomer bundle", unit: "$", step: 10 },
    { key: "price2", label: "Price, 2-zoomer bundle", unit: "$", step: 10 },
    { key: "price3", label: "Price, 3-zoomer bundle", unit: "$", step: 10 },
  ] },
  { title: "New business funnel", fields: [
    { key: "signups", label: "Signups in the window", step: 1 },
    { key: "o1", label: "Reached a 1st order", step: 1 },
    { key: "o2", label: "Reached a 2nd order", step: 1 },
    { key: "o3", label: "Reached a 3rd order", step: 1 },
    { key: "funnelDays", label: "Days in the funnel window", step: 1 },
    { key: "m1", label: "Median 1st order value", unit: "$", step: 1 },
    { key: "m2", label: "Median 2nd order value", unit: "$", step: 1 },
    { key: "m3", label: "Median 3rd order value", unit: "$", step: 1 },
  ] },
];

export function GrowthPlanView() {
  const run = useRcaAction(api.growthPlan.inputs);
  const [merged, setMerged] = useState<Merged | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlannerState | null>(null);
  const [loadedName, setLoadedName] = useState<string | null>(null);
  const autoLoaded = useRef(false);
  const saved = useQuery(api.growthPlan.list, { password: pw() });
  const saveM = useMutation(api.growthPlan.save);
  const removeM = useMutation(api.growthPlan.remove);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    run({ password: pw() })
      .then(d => {
        if (!live) return;
        const m = mergePlanData(d);
        setMerged(m);
        setPlan(solveTo(initialState(m.inp), 0.99));
      })
      .catch(e => live && setErr(String(e?.message ?? e)));
    return () => { live = false; };
  }, [run]);

  // The saved "FY2027 plan" opens by default, once, unless the person has already started changing things.
  useEffect(() => {
    if (autoLoaded.current || !saved || !merged) return;
    autoLoaded.current = true;
    const s = saved.find(x => x.name === PLAN_NAME);
    if (s) load(s.name, s.scenario);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, merged]);

  const view = useMemo(() => (plan ? evaluate(plan) : null), [plan]);
  const qa = useMemo(() => (plan ? fiveQuestions(plan.inp) : null), [plan]);

  if (err) return <div className="gp"><div className="gp-card amber">The plan inputs could not be loaded: {err}</div></div>;
  if (!plan || !merged || !view) return <div className="gp"><div className="gp-card">Loading the plan inputs from the dashboard data…</div></div>;

  const upd = (f: (s: PlannerState) => PlannerState) => setPlan(s => (s ? f(s) : s));
  const { fr, p, pl, out, gap } = view;
  const on = plan.on;
  const covered = (["bundle", "products", "funnel"] as const).reduce((t, k) => t + (on[k] ? out[k].rev : 0), 0);
  const src = (k: string) => merged.source[k] ?? "default";
  const baseOf = (k: string) => merged.inp[k] as number;

  function load(n: string, sc: { inp: Record<string, any>; solved?: boolean; period?: string; qsel?: string[]; baseline?: string }) {
    setPlan(() => {
      let s = applyInputs(initialState(merged!.inp), sc.inp);
      s = syncPlan(s, { period: sc.period ?? s.period, qsel: sc.qsel?.length ? sc.qsel : s.qsel, baseline: (sc.baseline as any) ?? s.baseline });
      return solveTo(s, 0.99);
    });
    setLoadedName(n);
    setName(n);
  }
  async function save() {
    const n = name.trim();
    if (!n) return;
    try {
      await saveM({ password: pw(), name: n, scenario: { inp: plan!.inp, solved: true, period: plan!.period, qsel: plan!.qsel, baseline: plan!.baseline } });
      setLoadedName(n);
      setMsg(`Saved “${n}”.`);
    } catch (e: any) { setMsg(String(e?.message ?? e)); }
  }
  async function del(n: string) {
    try { await removeM({ password: pw(), name: n }); if (loadedName === n) setLoadedName(null); setMsg(`Deleted “${n}”.`); } catch (e: any) { setMsg(String(e?.message ?? e)); }
  }

  const periodKeys = availKeys(fr);
  const engines: Array<{ k: "bundle" | "products" | "funnel"; title: string; sub: string; target: number }> = [
    { k: "bundle", title: "01 · Bundles", sub: "Orders that carry two or more products, or an own bundle", target: SOLVE_SHARES.bundle },
    { k: "products", title: "02 · Product families, standalone", sub: "Orders of one family on its own", target: SOLVE_SHARES.products },
    { k: "funnel", title: "03 · New business funnel", sub: "Signup to 1st, 2nd and 3rd order", target: SOLVE_SHARES.funnel },
  ];

  return (
    <div className="gp">
      <header className="gp-between">
        <div>
          <div className="gp-eye">Growth plan · {plan.inp.planYear}</div>
          <h1 className="gp-title">How we get to +{plan.inp.growth}% in {plan.inp.planYear}</h1>
          <p className="gp-sub">
            {plan.inp.baseYear} so far is {money(plan.inp.achieved)} through {plan.inp.asOf}, annualised to {money(pl.baseFull)}. The plan grows that by the target below
            and splits the extra revenue across three engines. The maths is the Growth Plan 2027 planner’s; {plan.inp.baseYear} numbers come from the dashboard data.
          </p>
        </div>
        <div className="gp-btns">
          <button type="button" className="gp-btn" onClick={() => upd(s => solveTo(s, 0.99))}>Solve to 99% of the gap</button>
          <button type="button" className="gp-btn ghost" onClick={() => { setPlan(solveTo(initialState(merged.inp), 0.99)); setLoadedName(null); }}>Reset to data</button>
        </div>
      </header>

      {merged.missing.length ? (
        <div className="gp-card amber gp-note">
          <b>Using the planner’s own defaults for:</b> {merged.missing.join(" · ")}. They are marked “default” in the inputs below.
        </div>
      ) : null}

      <section className="gp-card">
        <div className="gp-controls">
          <label className="gp-field">
            <span className="gp-eye">Growth target</span>
            <div className="gp-row">
              <input type="range" min={0} max={60} step={0.5} value={plan.inp.growth} onChange={e => upd(s => setInput(s, "growth", Number(e.target.value)))} aria-label="Growth target" />
              <input className="gp-in sm" type="number" value={plan.inp.growth} step={0.5} onChange={e => upd(s => setInput(s, "growth", Number(e.target.value) || 0))} /> %
            </div>
          </label>
          <div className="gp-field">
            <span className="gp-eye">Period</span>
            <div className="gp-seg">
              {fr.ahead ? (
                <>
                  {QUARTERS.map(k => (
                    <button key={k} type="button" className={plan.qsel.includes(k) ? "on" : ""}
                      onClick={() => upd(s => syncPlan(s, { qsel: s.qsel.includes(k) ? s.qsel.filter(x => x !== k) : QUARTERS.filter(x => s.qsel.includes(x) || x === k) }))}>{fr.periods[k].label}</button>
                  ))}
                  <button type="button" className={plan.qsel.length === 4 ? "on" : ""} onClick={() => upd(s => syncPlan(s, { qsel: QUARTERS.slice() }))}>Full year</button>
                </>
              ) : periodKeys.map(k => (
                <button key={k} type="button" className={plan.period === k ? "on" : ""} onClick={() => upd(s => syncPlan(s, { period: k }))}>{fr.periods[k].label}</button>
              ))}
            </div>
          </div>
          <div className="gp-field">
            <span className="gp-eye">Compared with</span>
            <div className="gp-seg">
              <button type="button" className={plan.baseline === "runrate" ? "on" : ""} onClick={() => upd(s => syncPlan(s, { baseline: "runrate" }))}>Current pace</button>
              <button type="button" className={plan.baseline === "comp" ? "on" : ""} onClick={() => upd(s => syncPlan(s, { baseline: "comp" }))}>Same period, {plan.inp.baseYear}</button>
            </div>
          </div>
        </div>
        <div className="gp-tiles">
          <div className="gp-tile"><div className="gp-eye">Target · {p.label}</div><div className="gp-n">{money(pl.pTarget)}</div><div className="gp-note">full year {money(pl.baseFull * (1 + plan.inp.growth / 100))}</div></div>
          <div className="gp-tile"><div className="gp-eye">At current pace</div><div className="gp-n">{money(pl.base)}</div><div className="gp-note">{p.weekdays - p.slow} productive weekdays</div></div>
          <div className="gp-tile"><div className="gp-eye">Gap to find</div><div className="gp-n">{money(gap)}</div><div className="gp-note">{money(p.weekdays - p.slow > 0 ? gap / (p.weekdays - p.slow) : 0)} per weekday</div></div>
          <div className="gp-tile"><div className="gp-eye">Plan covers</div><div className="gp-n">{gap > 0 ? pct((covered / gap) * 100) : "—"}</div><div className="gp-note">{money(covered)} from the engines on</div></div>
        </div>
      </section>

      <section className="gp-engines">
        {engines.map(e => {
          const c = out[e.k];
          const share = gap > 0 ? ((on[e.k] ? c.rev : 0) / gap) * 100 : 0;
          return (
            <div key={e.k} className={`gp-card${on[e.k] ? "" : " off"}`}>
              <div className="gp-between">
                <div><div className="gp-h">{e.title}</div><div className="gp-note">{e.sub}</div></div>
                <label className="gp-switch"><input type="checkbox" checked={on[e.k]} onChange={() => upd(s => ({ ...s, on: { ...s.on, [e.k]: !s.on[e.k] } }))} /> on</label>
              </div>
              <div className="gp-n">{money(on[e.k] ? c.rev : 0)}</div>
              <span className="gp-bar"><span style={{ width: `${Math.min(100, Math.max(0, share))}%` }} /></span>
              <div className="gp-note">{pct(share)} of the gap · Solve aims for {pct(e.target * 100, 0)}</div>
              <dl className="gp-rows">
                {c.rows.map((r: any) => (
                  <div key={r.label}><dt>{r.label}{r.sub ? <small>{r.sub}</small> : null}</dt><dd>{r.value}</dd></div>
                ))}
              </dl>
            </div>
          );
        })}
      </section>

      <section className="gp-card">
        <div className="gp-h">Funnel conversion upside</div>
        <div className="gp-note">How much each step of signup → 3rd order improves, relative to today’s rate ({num(plan.inp.signups)} signups, {num(plan.inp.o1)} / {num(plan.inp.o2)} / {num(plan.inp.o3)} orders over {plan.inp.funnelDays} days).</div>
        <div className="gp-stagegrid">
          {out.funnel.stages.map((st: any) => (
            <label key={st.key} className="gp-field">
              <span>{st.label} <b>+{st.value.toFixed(1)}%</b></span>
              <input type="range" min={0} max={100} step={0.5} value={st.value} onChange={e => upd(s => ({ ...s, f: { ...s.f, [st.key]: Number(e.target.value) } }))} />
            </label>
          ))}
        </div>
      </section>

      <section className="gp-card flush">
        <div className="gp-pad"><div className="gp-h">Product families</div><div className="gp-note">Orders per weekday today, the share that ships inside a bundle, and the increase each family is asked for. Figures are for {p.label}.</div></div>
        <div className="gp-scroll">
          <table className="gp-table">
            <thead><tr><th>Family</th><th className="r">Orders / weekday</th><th className="r">In a bundle</th><th className="r">Standalone $/order</th><th className="r">Standalone +%</th><th className="r">Bundled +%</th><th className="r">Extra orders</th><th className="r">Revenue</th><th>On</th></tr></thead>
            <tbody>
              {out.products.fam.map((f: any) => {
                const k = f.key as string;
                const cell = (key: string, step: number) => (
                  <input className={`gp-in sm${src(key) === "data" ? " data" : ""}`} type="number" step={step} value={plan.inp[key]} title={src(key) === "data" ? "Measured from the dashboard data" : "The planner’s default"} onChange={e => upd(s => setInput(s, key, Number(e.target.value) || 0))} />
                );
                return (
                  <tr key={k} className={f.active ? "" : "off"}>
                    <td>{f.name}</td>
                    <td className="r">{cell(`fb_${k}`, 0.1)}</td>
                    <td className="r">{cell(`fs_${k}`, 0.5)}%</td>
                    <td className="r">{f.share0 >= 1 ? "—" : <>$ {cell(`fv_${k}`, 5)}</>}</td>
                    <td className="r">{f.hasStandalone ? <input className="gp-in sm" type="number" step={0.5} value={Math.round((plan.su[k] ?? 0) * 100) / 100} onChange={e => upd(s => ({ ...s, su: { ...s.su, [k]: Number(e.target.value) || 0 } }))} /> : "—"}</td>
                    <td className="r">{f.hasBundled ? <input className="gp-in sm" type="number" step={0.5} value={Math.round((plan.bu[k] ?? 0) * 100) / 100} onChange={e => upd(s => ({ ...s, bu: { ...s.bu, [k]: Number(e.target.value) || 0 } }))} /> : "—"}</td>
                    <td className="r mono">{num(f.totalExtra)}</td>
                    <td className="r mono">{money(f.contribRev)}</td>
                    <td><input type="checkbox" checked={f.active} onChange={() => upd(s => ({ ...s, pon: { ...s.pon, [k]: !(s.pon[k] !== false) } }))} aria-label={`Include ${f.name}`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="gp-pad gp-note">{merged.unmapped.length ? <>Products the planner has no family for ({merged.unmapped.join(", ")}) are counted in revenue so far but have no card. </> : null}Revenue for a family shows its standalone increase (or, for a family that only sells as a bundle, its bundled increase). Bundle revenue is priced by bundle size in the Bundles card. Combinations that feed it: {COMBOS.map(c => `${c.name} ${num(Number(plan.inp[`cw_${c.key}`] ?? c.wd), 1)}/wd`).join(" · ")}.</div>
      </section>

      {qa ? (
        <section className="gp-card">
          <div className="gp-eye">Five questions · FY{plan.inp.planYear}</div>
          <div className="gp-note">{qa.head}</div>
          <div className="gp-qa">
            {qa.qa.map(x => (
              <div key={x.q} className="gp-qa-item">
                <div className="gp-h">{x.q}</div>
                <p className="gp-note">{x.a}</p>
                <div className="gp-fig"><b>{x.fig}</b><span>{x.label}</span></div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="gp-card">
        <button type="button" className="gp-link" onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? "Hide" : "Show"} model inputs</button>
        {open ? (
          <div className="gp-inputs">
            <p className="gp-note">Blue “data” inputs are measured from the dashboard’s data; “default” ones are the planner’s own figures. Change any of them; the arrow puts the original back.</p>
            {GROUPS.map(g => (
              <div key={g.title}>
                <div className="gp-h">{g.title}</div>
                <div className="gp-inputgrid">
                  {g.fields.map(f => (
                    <label key={f.key} className="gp-field">
                      <span>{f.label} <em className={`gp-tag ${src(f.key)}`}>{src(f.key)}</em></span>
                      <span className="gp-row">
                        <input className="gp-in" type="number" step={f.step} value={Number(plan.inp[f.key])} onChange={e => upd(s => setInput(s, f.key, Number(e.target.value) || 0))} />
                        {f.unit ? <span className="gp-note">{f.unit}</span> : null}
                        {plan.inp[f.key] !== baseOf(f.key) ? <button type="button" className="gp-x" title="Put the original back" onClick={() => upd(s => setInput(s, f.key, baseOf(f.key)))}>↺</button> : null}
                      </span>
                      {f.note ? <small className="gp-note">{f.note}</small> : null}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <div className="gp-btns"><button type="button" className="gp-btn ghost" onClick={() => upd(s => applyInputs(s, { ...merged.inp, growth: s.inp.growth }))}>Reset all inputs to data</button></div>
          </div>
        ) : null}
      </section>

      <section className="gp-card">
        <div className="gp-h">Saved scenarios</div>
        <div className="gp-note">Saves the inputs, target and period for everyone on a team login. “{PLAN_NAME}” opens by default. Solve runs again when a scenario loads.</div>
        <div className="gp-row gp-save">
          <input className="gp-in" placeholder="Scenario name" value={name} onChange={e => setName(e.target.value)} maxLength={60} />
          <button type="button" className="gp-btn" disabled={!name.trim()} onClick={save}>Save</button>
          {!saved?.some(s => s.name === PLAN_NAME) ? <button type="button" className="gp-btn ghost" onClick={() => { setName(PLAN_NAME); }}>Name it “{PLAN_NAME}”</button> : null}
        </div>
        {msg ? <div className="gp-note" role="status">{msg}</div> : null}
        <ul className="gp-saved">
          {(saved ?? []).map(s => (
            <li key={s.name} className={loadedName === s.name ? "on" : ""}>
              <button type="button" className="gp-link" onClick={() => load(s.name, s.scenario as any)}>{s.name}</button>
              <span className="gp-note">{s.savedBy ?? "team"} · {new Date(s.savedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · +{String((s.scenario.inp as any).growth ?? DEFAULTS.growth)}%</span>
              <button type="button" className="gp-x" onClick={() => del(s.name)} title="Delete">✕</button>
            </li>
          ))}
          {saved && saved.length === 0 ? <li className="gp-note">Nothing saved yet.</li> : null}
        </ul>
      </section>
    </div>
  );
}

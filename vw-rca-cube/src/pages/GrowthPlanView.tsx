import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/lib/api";
import { useRcaAction } from "@/lib/rca";
import { editedInputs, mergePlanData, scenarioInputs, type Merged } from "@/lib/growthPlanData";
import { PlannerModel, evaluate, type SavedLevers } from "@/lib/growthPlanner";
import { splitPlan, stateModel } from "@/lib/stateSplit";
import { requiredRates } from "@/lib/requiredRates";
import { stateName } from "../../analytics/geoKey";
import { pw } from "./gatePw";
import { Template } from "./growthplan/Template";
import { RequiredRates } from "./growthplan/RequiredRates";
import { StateGoals, type StateInputs, type StateView } from "./growthplan/StateTargets";
import rawTemplate from "./growthplan/template.html?raw";

/** Required against actual, then goals by state, go above the tree; the generated markup stays untouched. */
const TREE = '  <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:28px;">';
/** The growth target's figure becomes a box to type it in, beside the planner's slider. */
const GROWTH = /(<span [^>]*>)\{\{ growthLabel \}\}<\/span>/;
const BOX = '<input type="number" aria-label="Growth target %" min="0" max="50" step="0.5" value="{{ growth }}" sc-camel-on-change="{{ onTyped }}" style="width:74px;font:inherit;color:inherit;text-align:right;padding:2px 4px;border:1px solid #161616;">%</span>';
const template = rawTemplate.replace(TREE, m => `<div data-slot="rates"></div><div data-slot="stateGoals"></div>${m}`).replace(GROWTH, (_, span) => `${span}${BOX}`);
/** Page parts above the map: always the company's, also while the tree shows a state. */
const COMPANY_PART = ["planYearLabel", "targetLabel", "headlineNote", "growth", "growthLabel", "onGrowth", "onTyped", "planLabel", "periods", "inputsSummary", "savedLabel", "storeActions",
  "inputsOpen", "onToggleInputs", "inputsToggleLabel", "inputsToggleStyle", "inputGroups", "annualiseLabel", "annualiseNote", "annualiseStyle", "onToggleAnnualise"];

const PLAN_NAME = "FY2027 plan";
const MONO = '"GT Pressura Mono","Roboto Mono",monospace';
const btnStyle = (primary: boolean, off: boolean) =>
  `font-family:${MONO};font-size:9.5px;letter-spacing:0.1em;text-transform:uppercase;padding:7px 12px;border:1px solid ${primary ? "#161616" : off ? "#E4E4E4" : "#C4C4C4"};background:${primary ? "#161616" : "transparent"};color:${primary ? "#FFFFFF" : off ? "#C4C4C4" : "#161616"};cursor:${off ? "default" : "pointer"};border-radius:2px;`;

type Scenario = { inp: Record<string, any>; edits?: boolean; period?: string; qsel?: string[]; baseline?: string; levers?: SavedLevers; states?: Record<string, number> };

/**
 * The Growth Plan 2027 planner (design file, run as-is: src/lib/growthPlannerCore.ts and growthplan/template.html are generated from it)
 * fed with 2026 figures from the dashboard's data, with the saved scenarios kept for the whole team.
 */
export function GrowthPlanView() {
  const run = useRcaAction(api.growthPlan.inputs);
  const runStates = useRcaAction(api.growthStates.inputs);
  const [geo, setGeo] = useState<{ data?: StateInputs; err?: string }>({});
  const saved = useQuery(api.growthPlan.list, { password: pw() });
  const saveM = useMutation(api.growthPlan.save);
  const removeM = useMutation(api.growthPlan.remove);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [merged, setMerged] = useState<Merged | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const model = useRef<PlannerModel | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const autoLoaded = useRef(false);
  const [picked, setPicked] = useState<string | null>(null);
  /** Bumped to throw away what was tried on a state's sliders. */
  const [fresh, setFresh] = useState(0);
  /** The model the tree shows: the company's, or the picked state's. */
  const shown = useRef<PlannerModel | null>(null);
  /** The model's inputs as the data alone gives them; anything that differs was changed by hand. */
  const dataInp = useRef<Record<string, any>>({});

  const apply = useCallback((m: PlannerModel, sc: Scenario) => {
    m.applyInputs({ ...merged!.inp, ...scenarioInputs(sc, merged!.source) } as any);
    m.syncPlan({ period: sc.period ?? m.state.period, qsel: sc.qsel?.length ? sc.qsel : m.state.qsel, baseline: (sc.baseline as any) ?? m.state.baseline });
    // solve for the saved frame first, then lay what was set by hand on top
    m.solveTo(0.99);
    const { on, pon } = new PlannerModel({}).state;
    m.restoreLevers({ on, pon });
    if (sc.levers) m.restoreLevers(sc.levers);
    m.setState({ stateUp: sc.states ?? {} });
  }, [merged]);

  useEffect(() => {
    let live = true;
    run({ password: pw() })
      .then(d => {
        if (!live) return;
        const mg = mergePlanData(d);
        const m = new PlannerModel({});
        m.applyInputs(mg.inp);
        m.solveTo(0.99);
        m._panel = { current: null };
        const base: Record<string, any> = { ...m.state.inp };
        dataInp.current = base;
        // inputs measured from the dashboard's data carry a dot in Model inputs
        const fields = (m as any).fields.bind(m);
        (m as any).fields = (defs: any[]) => fields(defs.map(d => (mg.source[d.key] === "data" && m.state.inp[d.key] === base[d.key] ? { ...d, label: `${d.label} ●` } : d)));
        m.onChange = bump;
        model.current = m;
        setMerged(mg);
      })
      .catch(e => live && setErr(String(e?.message ?? e)));
    return () => { live = false; };
  }, [run]);

  // Loaded on its own, so the planner still opens if the state figures are slow or missing.
  useEffect(() => {
    let live = true;
    runStates({ password: pw() }).then(data => live && setGeo({ data }), e => live && setGeo({ err: String(e?.message ?? e) }));
    return () => { live = false; };
  }, [runStates]);

  // "FY2027 plan" opens by default, once.
  useEffect(() => {
    if (autoLoaded.current || !saved || !merged || !model.current) return;
    autoLoaded.current = true;
    const s = saved.find(x => x.name === PLAN_NAME);
    if (s) { apply(model.current, s.scenario as Scenario); setLoaded(s.name); bump(); }
  }, [saved, merged, apply]);

  // The planner pins a summary bar once its dark panel scrolls out of view; the bar sits inside the dashboard, to the right of the rail.
  useEffect(() => {
    const m = model.current;
    if (!m) return;
    const onScroll = () => {
      const tree = shown.current ?? m, el = tree._panel?.current as HTMLElement | null;
      const pinned = el ? el.getBoundingClientRect().bottom < 8 : false;
      if (pinned !== !!tree.state.pinned) tree.setState({ pinned });
      if (root.current) root.current.style.setProperty("--gp-left", `${root.current.getBoundingClientRect().left}px`);
    };
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("resize", onScroll);
    onScroll();
    return () => { window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", onScroll); };
  }, [merged]);

  const vals = useMemo(() => {
    const m = model.current;
    if (!m || !merged) return null;
    const v = m.renderVals();
    // an empty or half-typed box changes nothing; outside the slider's range takes the nearest end
    v.onTyped = (e: { target: { value: string } }) => { const g = parseFloat(e.target.value); if (Number.isFinite(g)) m.setInput("growth", Math.min(50, Math.max(0, g))); };
    const named = (saved ?? []).map(s => s.name);
    const act = (label: string, onClick: () => void, o: { primary?: boolean; off?: boolean } = {}) => ({ label, onClick: o.off ? () => {} : onClick, style: btnStyle(!!o.primary, !!o.off) });
    const save = async (n: string) => {
      const name = n.trim();
      if (!name) return;
      try {
        await saveM({ password: pw(), name, scenario: { inp: editedInputs(m.state.inp, dataInp.current), edits: true, solved: true, period: m.state.period, qsel: m.state.qsel, baseline: m.state.baseline, levers: m.savedLevers(), states: m.state.stateUp ?? {} } });
        setLoaded(name); setNote(`Saved “${name}”.`);
      } catch (e: any) { setNote(String(e?.message ?? e)); }
    };
    const edited = Object.keys(m.state.inp).filter(k => m.state.inp[k] !== dataInp.current[k]);
    const measured = Object.entries(merged.source).filter(([k, s]) => s === "data" && !edited.includes(k)).length;
    v.storeActions = [
      act(loaded ? `Save “${loaded}”` : `Save as ${PLAN_NAME}`, () => save(loaded ?? PLAN_NAME), { primary: true }),
      act("Save as…", () => { const n = window.prompt("Name this scenario"); if (n) void save(n); }),
      ...named.map(n => act(n === loaded ? `● ${n}` : n, () => { const s = saved!.find(x => x.name === n)!; apply(m, s.scenario as Scenario); setLoaded(n); setNote(null); })),
      act("Reset to data", () => { const { on, pon } = new PlannerModel({}).state; m.applyInputs(merged.inp); m.restoreLevers({ on, pon }); m.solveTo(0.99); m.setState({ stateUp: {} }); setLoaded(null); setNote(null); }),
      ...(loaded && named.includes(loaded) ? [act("Delete", () => { if (window.confirm(`Delete “${loaded}” for everyone?`)) { void removeM({ password: pw(), name: loaded }); setLoaded(null); setNote(`Deleted “${loaded}”.`); } })] : []),
    ];
    const when = loaded ? saved?.find(x => x.name === loaded) : null;
    v.savedLabel = `${when ? `${loaded} · saved ${when.savedBy ?? "by the team"} ${new Date(when.savedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Dashboard data"} · ${measured} inputs measured from the data (● in Model inputs)${edited.length ? `, ${edited.length} changed by hand` : ""}, the rest are the planner’s own${note ? ` · ${note}` : ""}`;
    return v;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merged, saved, loaded, note, model.current?.state, apply]);

  const plan = model.current?.state, places = geo.data?.places;
  // A copy of the plan for the picked state. Its sliders are a try-out; the quarters stay the company's.
  const state = useMemo(() => {
    const m = model.current;
    if (!m || !places || !picked) return null;
    const s = stateModel(m, places, picked);
    s._panel = { current: null };
    s.syncPlan = next => m.syncPlan(next);
    s.onChange = bump;
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, places, picked, fresh]);
  shown.current = state ?? model.current;

  // Splitting the plan takes about 0.2 s, so it follows a dragged slider instead of holding it up.
  const settled = useDeferredValue(plan);
  const view = useMemo((): StateView | null => {
    if (!geo.data || !settled) return null;
    const m = new PlannerModel({});
    m.state = settled;
    const e = evaluate(m), on = m.state.on, of = (k: "bundle" | "products" | "funnel"): number => (on[k] ? e.out[k].rev : 0);
    const levers = { bundle: of("bundle"), products: of("products"), funnel: of("funnel") }, extra = e.pl.pTarget - e.pl.base;
    return {
      data: geo.data, rows: splitPlan(m, geo.data.places), when: e.p.label === "Full year" ? String(m.state.inp.planYear) : e.p.label, picked, pick: setPicked,
      edits: m.state.stateUp ?? {},
      // written to the live model: the copy above only does the sums
      setEdit: (code, up) => {
        const { [code]: _, ...rest } = model.current!.state.stateUp ?? {};
        model.current!.setState({ stateUp: up == null ? rest : { ...rest, [code]: up } });
      },
      clearEdits: () => model.current!.setState({ stateUp: {} }),
      company: { start: e.pl.base, target: e.pl.pTarget, extra, ...levers, open: extra - levers.bundle - levers.products - levers.funnel, moved: 0, formulaUp: 0 },
    };
  }, [geo.data, settled, picked]);

  // the company's plan, also while the tree shows a state
  const rates = useMemo(() => (model.current && merged && settled ? requiredRates(model.current, merged.lastFamilies) : null), [merged, settled]);

  const treeVals = (() => {
    if (!vals || !state || !picked) return vals;
    const v = state.renderVals(), name = stateName(picked);
    for (const k of COMPANY_PART) v[k] = vals[k];
    v.solveLabel = "Undo the try-out"; v.solveNote = `Puts back ${name}’s share of the company plan.`; v.onSolve = () => setFresh(n => n + 1);
    const funnel = v.levers.find((l: any) => l.key === "funnel");
    if (funnel) { funnel.name = "New-provider funnel"; funnel.note = `${funnel.note.replace("US + Europe + UK + Canada.", `${name}.`)} The funnel cards above count all of 2026.`; }
    return v;
  })();

  if (err) return <div style={{ padding: 24 }}>The plan inputs could not be loaded: {err}</div>;
  if (!merged || !vals) return <div style={{ padding: 24 }}>Loading the plan inputs from the dashboard data…</div>;
  return (
    <div ref={root}>
      {merged.missing.length ? (
        <div style={{ background: "#FEF9E9", border: "1px solid #F1B669", padding: "10px 16px", fontSize: 12, color: "#4A4A4A" }}>
          Using the planner’s own figures for: {merged.missing.join(" · ")}. The two 2027 launch cards (Gut Origins, Tox Origins) are placeholder volumes and prices until the launch plan is entered in Model inputs.
        </div>
      ) : (
        <div style={{ background: "#FEF9E9", border: "1px solid #F1B669", padding: "10px 16px", fontSize: 12, color: "#4A4A4A" }}>
          The two 2027 launch cards (Gut Origins, Tox Origins) use placeholder volumes and prices until the launch plan is entered in Model inputs.
        </div>
      )}
      <Template html={template} vals={{ ...treeVals, rates: rates ? <RequiredRates rates={rates} /> : null, stateGoals: <StateGoals view={view} err={geo.err} /> }} />
    </div>
  );
}

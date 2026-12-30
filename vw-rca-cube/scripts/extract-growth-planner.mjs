/**
 * Decodes the bundled Growth Plan planner (a single HTML file made by the design tool), runs its own script headless, and writes
 * reference outputs for the port's parity test (scripts/growth-planner.test.ts).
 *
 *   node scripts/extract-growth-planner.mjs "<planner.html>" scripts/fixtures/growth-planner-ref.json [planner-script.js]
 *
 * The planner's own script is the source of truth for the maths; src/lib/growthPlanner.ts is a port of it.
 */
import fs from "node:fs";
import vm from "node:vm";

const [html, outJson, outScript] = process.argv.slice(2);
if (!html || !outJson) throw new Error("usage: extract-growth-planner.mjs <planner.html> <out.json> [out-script.js]");

const raw = fs.readFileSync(html, "utf8");
const tpl = JSON.parse(raw.match(/<script type="__bundler\/template">\s*([\s\S]*?)\s*<\/script>/)[1]);
const script = tpl.match(/<script type="text\/x-dc" data-dc-script[^>]*>([\s\S]*?)<\/script>/)[1];
if (outScript) fs.writeFileSync(outScript, script);

const ctx = {
  console,
  window: { localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {}, setTimeout },
  React: { createRef: () => ({ current: null }) },
  DCLogic: class {
    constructor(props) { this.props = props; }
    setState(s) { this.state = { ...this.state, ...(typeof s === "function" ? s(this.state) : s) }; }
  },
};
vm.createContext(ctx);
vm.runInContext(script + "\n;this.__Component = Component; this.__planOf = planOf; this.__frame = frame; this.__activePeriod = activePeriod; this.__qnaFor = qnaFor; this.__DEFAULTS = DEFAULTS;", ctx);
const { __Component: Component, __planOf: planOf, __frame: frame, __activePeriod: activePeriod, __qnaFor: qnaFor, __DEFAULTS: DEFAULTS } = ctx;

const QS = ["q", "q2", "q3", "q4"];
function run(name, patch, { period = "both", qsel = QS, baseline = "runrate", solved = false } = {}) {
  const c = new Component({});
  const inp = { ...DEFAULTS, ...patch };
  c.applyInputs ? c.applyInputs(inp) : (c.state.inp = inp);
  c.state = { ...c.state, inp, period, qsel, baseline };
  const fr = frame(inp);
  const d = planOf(inp, fr, baseline, c.state).ratio * 100;
  const su = {}, bu = {};
  for (const k of Object.keys(c.state.su)) { su[k] = d; bu[k] = d; }
  c.state = { ...c.state, u: { bundle: d, products: d }, f: { o1: d, o2: d, o3: d }, su, bu };
  if (solved) c.solveTo(0.99);
  const st = c.state;
  const fr2 = frame(st.inp);
  const p = activePeriod(fr2, st);
  const pl = planOf(st.inp, fr2, baseline, st);
  const eff = { days: p.days, weekdays: Math.max(0, p.weekdays - p.slow) };
  const out = c.compute(st.inp, eff, false, null);
  const fam = {};
  for (const f of out.products.fam) fam[f.key] = f.contribRev;
  const q = qnaFor(st.inp);
  const qna = {};
  for (const [k, v] of Object.entries(q)) if (typeof v === "number" && Number.isFinite(v)) qna[k] = v;
  return {
    name, inp: patch, period, qsel, baseline, solved,
    out: { target: pl.pTarget, base: pl.base, gap: Math.max(0, pl.pTarget - pl.base), bundleRev: out.bundle.rev, productsRev: out.products.rev, funnelRev: out.funnel.rev, famContrib: fam, qna },
  };
}

const ann = { planYear: 2027, baseYear: 2026, annualise: true, asOf: "2026-12-20", achieved: 108e6, growth: 20 };
const cases = [
  run("defaults, both, run rate", {}),
  run("defaults, solved", {}, { solved: true }),
  run("annualised 2027, full year", ann, { qsel: QS }),
  run("annualised 2027, full year, solved", ann, { qsel: QS, solved: true }),
  run("annualised 2027, Q1 only", ann, { qsel: ["q"] }),
  run("growth 0", { ...ann, growth: 0 }, { qsel: QS }),
];
const text = JSON.stringify({ cases }, null, 1);
if (/NaN|Infinity/.test(text)) throw new Error("reference outputs contain NaN or Infinity");
fs.writeFileSync(outJson, text);
console.log(`wrote ${cases.length} cases to ${outJson}`);

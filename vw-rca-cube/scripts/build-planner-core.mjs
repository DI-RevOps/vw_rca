/**
 * Builds the Growth plan page's planner from the design file (the bundled Growth Plan 2027 planner), so the page runs the planner's
 * own script and its own markup rather than a rewrite of either.
 *
 *   node scripts/build-planner-core.mjs "<planner.html>"
 *
 * Writes (all committed, regenerate when the design file changes):
 *   src/lib/growthPlannerCore.ts               the planner's script, exported, plus the extensions below
 *   src/pages/growthplan/template.html         the planner's markup (bindings like {{ gapLabel }}), plus the extensions below
 *   scripts/fixtures/growth-planner-ref.json   the script's own outputs for six cases, which scripts/growth-planner.test.ts pins
 *
 * Extensions to the design (agreed 2026-12-30), applied as exact-text patches that fail loudly if the design file moved:
 *   - five baseline-test families (Gut, Hormone, Foundation, Nutrient, Cardio) and two products launching in January 2027
 *     (Gut Origins, Tox Origins), as extra cards in their own groups;
 *   - Non Zoomer and Tick Borne cards (standalone only, 0 until the data fills them), left out of the bundle-mix questions;
 *   - a launch product is delivered at 100% by default and Solve counts it first, so its revenue reduces what Solve finds elsewhere;
 *   - the five questions sit at the bottom of the page.
 */
import fs from "node:fs";
import vm from "node:vm";

const [html] = process.argv.slice(2);
if (!html) throw new Error('usage: build-planner-core.mjs "<planner.html>"');
const raw = fs.readFileSync(html, "utf8");
const tpl = JSON.parse(raw.match(/<script type="__bundler\/template">\s*([\s\S]*?)\s*<\/script>/)[1]);
let script = tpl.match(/<script type="text\/x-dc" data-dc-script[^>]*>([\s\S]*?)<\/script>/)[1];
let markup = tpl;

const patch = (src, a, b, what) => {
  if (!src.includes(a)) throw new Error(`design file changed, patch target not found: ${what}`);
  return src.replace(a, () => b);
};

/* ── script: extra products ── */
const BASELINES = [
  ["gutbase", "Gut Baseline", 1.08, 511, 64.6], ["hzbase", "Hormone Baseline", 0.56, 523, 87.6], ["fzbase", "Foundation Baseline", 2.1, 446, 67.3],
  ["nutbase", "Nutrient Baseline", 4.75, 538, 70.7], ["cardiobase", "Cardio Baseline", 0.2, 370, 68.6],
];
const LAUNCHES = [["gutorig", "Gut Origins · 2027 launch", 5, 650], ["toxorig", "Tox Origins · 2027 launch", 3, 650]];
const OTHERS = [["nonzoomer", "Non Zoomer (blood panels)"], ["tickborne", "Tick Borne"]];
const products = [...BASELINES.map(([key, name, base, value]) => ({ key, name, base, value })), ...OTHERS.map(([key, name]) => ({ key, name, base: 0, value: 0 })), ...LAUNCHES.map(([key, name, base, value]) => ({ key, name, base, value }))];
const defaults = {};
for (const [k, , b, v, s] of BASELINES) { defaults["fb_" + k] = b; defaults["fv_" + k] = v; defaults["fs_" + k] = s; }
for (const [k] of OTHERS) { defaults["fb_" + k] = 0; defaults["fv_" + k] = 0; defaults["fs_" + k] = 0; }
for (const [k, , b, v] of LAUNCHES) { defaults["fb_" + k] = b; defaults["fv_" + k] = v; defaults["fs_" + k] = 0; }
const hook = "DEFAULTS.priceOther = 1000; DEFAULTS.zoomersOther = 2.4;";
script = patch(script, hook, `${hook}
// ── extensions (scripts/build-planner-core.mjs) ──
const LAUNCH = (k) => /orig$/.test(k);
const OTHER = (k) => k === 'nonzoomer' || k === 'tickborne';
const GROUP_OF = (k) => /base$/.test(k) ? 'Baseline tests' : (OTHER(k) ? 'Everything else — orders with no Zoomer or baseline test' : (LAUNCH(k) ? 'Launching January 2027 — assumptions, no history yet' : 'Zoomers and bundles'));
PRODUCTS.push(...(${JSON.stringify(products)}));
${BASELINES.map(([k, , , , s]) => `SPLITS.${k} = { t1: 0, t2: ${s}, t3: 0, ot: 0, single: ${Math.round((100 - s) * 10) / 10} };`).join("\n")}
Object.assign(DEFAULTS, ${JSON.stringify(defaults)});`, "defaults hook");
script = patch(script, "const sh = famShare(inp, x), b = famBase(inp, x);\n    totalWd += b;", "if (OTHER(x.key)) return;\n    const sh = famShare(inp, x), b = famBase(inp, x);\n    totalWd += b;", "questions skip other lines");
script = patch(script, "su[x.key] = sv * leadOf(x.key);", "su[x.key] = LAUNCH(x.key) ? 100 : sv * leadOf(x.key);", "solve su 1");
script = patch(script, "su[x.key] = x.key === 'toxin' ? tv : v * leadOf(x.key);", "su[x.key] = LAUNCH(x.key) ? 100 : (x.key === 'toxin' ? tv : v * leadOf(x.key));", "solve su 2");
script = patch(script, "a2[x.key] = leadRates && x.key === 'toxin' ? leadRates.toxin : rS * leadOf(x.key);", "a2[x.key] = LAUNCH(x.key) ? 100 : (leadRates && x.key === 'toxin' ? leadRates.toxin : rS * leadOf(x.key));", "solve final");
script = patch(script, "      })),\n      famStems:", `      })).map((o, i, all) => {
        const x = c.products.fam[i], prev = c.products.fam[i - 1];
        o.groupTitle = GROUP_OF(x.key); o.groupStart = i === 0 || GROUP_OF(prev.key) !== o.groupTitle;
        o.sLabel = 'Standalone increase'; o.paceHeading = 'Pace / weekday'; o.targetHeading = 'Target / weekday';
        if (LAUNCH(x.key)) {
          o.sLabel = 'Share of launch plan delivered'; o.paceHeading = 'Full-ramp orders / weekday'; o.targetHeading = 'Delivered / weekday';
          o.valueLabel = '$' + num(x.value) + ' (placeholder price)'; o.max = 100; o.targetLabel = num(x.paceBase * x.sUp, 2);
        }
        return o;
      }),
      famStems:`, "families map");
// the sticky bar and the drawer sit inside the dashboard, not the whole window
script = patch(script, "position:fixed;top:0;left:0;right:0;z-index:60;background:#161616;", "position:fixed;top:0;left:var(--gp-left,0px);right:0;z-index:60;background:#161616;", "sticky bar");

/* ── markup ── */
markup = markup.replace(/<script[\s\S]*?<\/script>/g, "");
markup = markup.slice(markup.indexOf("</helmet>") + "</helmet>".length, markup.indexOf("</x-dc>")).trim();
markup = patch(markup, "min-height:100vh;background:#F3F3F3;padding:40px 32px 64px;", "background:#F3F3F3;padding:28px 24px 56px;", "page wrapper");
markup = patch(markup, "<span>Standalone increase</span>", "<span>{{ fam.sLabel }}</span>", "label 1");
markup = patch(markup, '<span style="color:#6B6B6B;">Pace / weekday</span>', '<span style="color:#6B6B6B;">{{ fam.paceHeading }}</span>', "label 2");
markup = patch(markup, '<span style="color:#6B6B6B;">Target / weekday</span>', '<span style="color:#6B6B6B;">{{ fam.targetHeading }}</span>', "label 3");
markup = patch(markup, '<sc-for list="{{ families }}" as="fam" hint-placeholder-count="15">\n      <div style="{{ fam.cardStyle }}">',
  `<sc-for list="{{ families }}" as="fam" hint-placeholder-count="15">
      <div style="display:contents;">
      <sc-if value="{{ fam.groupStart }}" hint-placeholder-val="{{ false }}"><div style="grid-column:1 / -1;font-family:'GT Pressura Mono','Roboto Mono',monospace;font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:#161616;padding:10px 0 2px;border-bottom:1px solid #161616;margin-top:8px;">{{ fam.groupTitle }}</div></sc-if>
      <div style="{{ fam.cardStyle }}">`, "group header");
const famEnd = "      </div>\n    </sc-for>\n  </div>\n  <div style=\"font-family:'GT Pressura Mono','Roboto Mono',monospace;font-size:10px;letter-spacing:0.1em;text-transform:uppercase;color:#8A8A8A;line-height:1.6;margin-top:12px;\">{{ familiesNote }}";
markup = patch(markup, famEnd, famEnd.replace("      </div>\n    </sc-for>", "      </div>\n      </div>\n    </sc-for>"), "group wrapper close");
const qStart = markup.indexOf('  <div style="border:1px solid #161616;background:#FFFFFF;margin-bottom:28px;">\n    <div style="display:flex;justify-content:space-between;align-items:center;gap:16px;padding:16px 20px;border-bottom:1px solid #E4E4E4;">');
const qEnd = markup.indexOf('  <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:28px;">');
if (qStart < 0 || qEnd < qStart) throw new Error("design file changed: five questions block not found");
const q = markup.slice(qStart, qEnd).replace("margin-bottom:28px;", "margin-top:28px;");
markup = markup.slice(0, qStart) + markup.slice(qEnd);
const tail = "\n</div>\n</div>";
if (!markup.endsWith(tail)) throw new Error("design file changed: page end not found");
markup = markup.slice(0, -tail.length) + "\n" + q + tail;

/* ── core module ── */
const exported = script.replace(/^(const|let|function|class) /gm, "export $1 ");
const header = `// @ts-nocheck
/**
 * GENERATED by scripts/build-planner-core.mjs from the Growth Plan 2027 planner: its own script (constants, calendar and base-year maths,
 * the three engines, Solve, the view model) with the extensions listed in that script. Do not edit by hand; regenerate. The class below is
 * the planner's own component, with its state held by the page (see GrowthPlanView) instead of the design tool's runtime.
 * scripts/growth-planner.test.ts pins its outputs to scripts/fixtures/growth-planner-ref.json.
 */
export class DCLogic {
  constructor(props) { this.props = props; this.onChange = null; }
  setState(s) {
    const n = typeof s === 'function' ? s(this.state) : s;
    this.state = Object.assign({}, this.state, n);
    if (this.onChange) this.onChange();
  }
}
`;
fs.writeFileSync("src/lib/growthPlannerCore.ts", header + exported.replace(/^export class DCLogic[\s\S]*?\n}\n/m, "") + "\n");
fs.writeFileSync("src/pages/growthplan/template.html", markup + "\n");

/* ── reference outputs: run the patched script itself ── */
const ctx = {
  console,
  window: { localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {}, setTimeout },
  React: { createRef: () => ({ current: null }) },
  DCLogic: class { constructor(props) { this.props = props; } setState(s) { this.state = { ...this.state, ...(typeof s === "function" ? s(this.state) : s) }; } },
};
vm.createContext(ctx);
vm.runInContext(script + "\n;this.__C = Component; this.__planOf = planOf; this.__frame = frame; this.__activePeriod = activePeriod; this.__qnaFor = qnaFor; this.__DEFAULTS = DEFAULTS;", ctx);
const { __C: Component, __planOf: planOf, __frame: frame, __activePeriod: activePeriod, __qnaFor: qnaFor, __DEFAULTS: DEFAULTS } = ctx;
const QS = ["q", "q2", "q3", "q4"];
function run(name, patchInp, { qsel = QS, baseline = "runrate", solved = false } = {}) {
  const c = new Component({});
  const inp = { ...DEFAULTS, ...patchInp };
  c.applyInputs(inp);
  c.state = { ...c.state, inp, period: "both", qsel, baseline };
  const d = planOf(inp, frame(inp), baseline, c.state).ratio * 100;
  const su = {}, bu = {};
  for (const k of Object.keys(c.state.su)) { su[k] = d; bu[k] = d; }
  c.state = { ...c.state, u: { bundle: d, products: d }, f: { o1: d, o2: d, o3: d }, su, bu };
  if (solved) c.solveTo(0.99);
  const st = c.state, fr = frame(st.inp), p = activePeriod(fr, st), pl = planOf(st.inp, fr, baseline, st);
  const out = c.compute(st.inp, { days: p.days, weekdays: Math.max(0, p.weekdays - p.slow) }, false, null);
  const fam = {};
  for (const f of out.products.fam) fam[f.key] = f.contribRev;
  const qna = {};
  for (const [k, v] of Object.entries(qnaFor(st.inp))) if (typeof v === "number" && Number.isFinite(v)) qna[k] = v;
  return { name, inp: patchInp, qsel, baseline, solved, out: { target: pl.pTarget, base: pl.base, gap: Math.max(0, pl.pTarget - pl.base), bundleRev: out.bundle.rev, productsRev: out.products.rev, funnelRev: out.funnel.rev, famContrib: fam, qna } };
}
const ann = { planYear: 2027, baseYear: 2026, annualise: true, asOf: "2026-12-20", achieved: 108e6, growth: 20 };
const cases = [
  run("defaults, both, run rate", {}), run("defaults, solved", {}, { solved: true }),
  run("annualised 2027, full year", ann), run("annualised 2027, full year, solved", ann, { solved: true }),
  run("annualised 2027, Q1 only", ann, { qsel: ["q"] }), run("growth 0", { ...ann, growth: 0 }),
];
const text = JSON.stringify({ cases }, null, 1);
if (/NaN|Infinity/.test(text)) throw new Error("reference outputs contain NaN or Infinity");
fs.writeFileSync("scripts/fixtures/growth-planner-ref.json", text);
console.log(`wrote core, template and ${cases.length} reference cases`);

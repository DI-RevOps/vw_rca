// State targets on live data: state revenue against the Overview total, goals against the target, and a backtest of the method.
//
//   cd vw-rca-cube && node --env-file=.env.engine.local --import tsx scripts/state-targets-reconcile.ts [YYYY-MM-DD]
//
// Backtest: would last year's Keep, Deepen and Expand dollars have pointed at the states that grew this year? Rank correlation of
// each state's potential (as a share of its revenue) with its actual growth. Expand uses today's market file, so it leans in favour.
import { load, ordersRows } from "../analytics/cube";
import { buildStateData, type CustRow } from "../analytics/growthStates";
import { MARKET, YEAR1_REVENUE } from "../analytics/marketUniverse";
import { num } from "../analytics/powerbi";
import { leversOf, stateTargets, type StateIn } from "../src/lib/stateTargets";

const end = process.argv[2] ?? new Date(Date.now() - 864e5).toISOString().slice(0, 10), y = Number(end.slice(0, 4));
const T = "customer_rfm_segmented_orders";
const pull = async (yr: number): Promise<CustRow[]> => (await ordersRows({ by: ["customer_id", "state", "country_name"], start: `${yr}-01-01`, end: `${yr}${end.slice(4)}`, m: { rev: "revenue", n: "orders" } }))
  .map(r => ({ id: String(r[`${T}[customer_id]`]), state: String(r[`${T}[state]`] ?? ""), country: String(r[`${T}[country_name]`] ?? ""), n: num(r, "n"), rev: num(r, "rev") }));
const fams = (await ordersRows({ family: true, start: `${y}-01-01`, end, m: { n: "orders", rev: "revenue" }, filters: [{ member: "rfm_orders.state", operator: "equals", values: ["NY"] }] }))
  .map(r => ({ fam: String(r["fact_order_tests_enriched[product_family]"] ?? ""), n: num(r, "n"), rev: num(r, "rev") }));
const [y2, y1, y0] = await Promise.all([pull(y - 2), pull(y - 1), pull(y)]);
const d = buildStateData({ asOf: end, last: y1, now: y0, q4Last: [], q4Now: [], nyFams: fams });
const overview = Number((await load({ measures: ["rfm_orders.revenue"], timeDimensions: [{ dimension: "rfm_orders.order_date", dateRange: [`${y}-01-01`, end] }] }))[0]["rfm_orders.revenue"]);
const placed = d.states.reduce((t, s) => t + s.r26, 0) + d.usOther + d.intl.r26;
console.log(`Overview $${overview.toFixed(2)}   states + no state + international $${placed.toFixed(2)}   difference $${(placed - overview).toFixed(2)}`);

const asIn = (x: typeof d): StateIn[] => x.states.map(s => ({ ...s, dormant: {} }));
const common = { market: MARKET, year1: YEAR1_REVENUE };
const r = stateTargets({ ...common, states: asIn(d), deepenValue: d.deepenValue, baseFull: 117.117e6, target: 140.541e6, usPct: 94, mix: 50, usOther: d.usOther, intl: d.intl.r26, ny: d.ny, nyRest: true });
const goals = r.rows.reduce((t, x) => t + x.goal, 0) + r.usOther.goal + r.intl.goal;
const m = (v: number) => (v / 1e6).toFixed(2).padStart(7);
console.log(`Goals $${m(goals)}M against target $140.54M   US ${m(r.usGoal)}M   potential without Activate ${m(r.potential)}M   deepen value $${d.deepenValue.toFixed(0)}   NY Gut-only $${d.ny.gutOnly.toFixed(0)}, Gut share ${(d.ny.gutShare * 100).toFixed(1)}%`);
for (const x of [...r.rows].sort((a, b) => b.goal - a.goal)) console.log(`${x.code} ${m(x.base)} ${m(x.goal)} ${(x.growth * 100).toFixed(1).padStart(6)}%  keep ${m(x.levers.keep)} deepen ${m(x.levers.deepen)} expand ${m(x.levers.expand)}  ${x.credentials.slice(0, 2).map(c => c.credential).join("/")}`);

const past = buildStateData({ asOf: "", last: y2, now: y1, q4Last: [], q4Now: [], nyFams: [] });
const l = leversOf({ ...common, states: asIn(past), deepenValue: past.deepenValue, scale: 1 });
const rank = (xs: number[]) => xs.map(v => xs.filter(w => w < v).length + (xs.filter(w => w === v).length - 1) / 2);
const corr = (a: number[], b: number[]) => { const ma = a.reduce((x, z) => x + z, 0) / a.length, mb = b.reduce((x, z) => x + z, 0) / b.length; let n = 0, p = 0, q = 0; a.forEach((v, i) => { n += (v - ma) * (b[i] - mb); p += (v - ma) ** 2; q += (b[i] - mb) ** 2; }); return n / Math.sqrt(p * q); };
const use = past.states.filter(s => s.r26 > 5e5), grew = use.map(s => d.states.find(x => x.code === s.code)!.r26 / s.r26);
console.log(`\nBacktest, ${use.length} states over $0.5M: rank correlation with ${y} growth`);
for (const k of ["keep", "deepen", "expand"] as const) console.log(`  ${k.padEnd(7)} ${corr(rank(use.map(s => l[s.code][k] / s.r26)), rank(grew)).toFixed(2)}`);
console.log(`  all     ${corr(rank(use.map(s => (l[s.code].keep + l[s.code].deepen + l[s.code].expand) / s.r26)), rank(grew)).toFixed(2)}`);
// Overview reads the daily rollup, the provider rows read BigQuery live, so late order changes leave a small gap (0.01% on 2026-12-30).
process.exit(Math.abs(placed - overview) > overview * 0.001 || Math.abs(goals - 140.541e6) > 1 ? 1 : 0);

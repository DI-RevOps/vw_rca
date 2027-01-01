// State goals on live data: every lever's volumes and dollars, summed over the places, against the company tree.
//
//   cd vw-rca-cube && node --env-file=.env.engine.local --import tsx scripts/state-split-reconcile.ts [file to write the page's inputs to]
//
// Reads the engine's own snapshot (DATA_DIR) and Cube; writes nothing back. Totals only. Exit 1 when something does not add up.
import { writeFileSync } from "node:fs";
import { planDataFor } from "../analytics/growthPlan";
import { statesFor } from "../analytics/growthStates";
import { Host, loadExport } from "../engine/host";
import { mergePlanData } from "../src/lib/growthPlanData";
import { PlannerModel, evaluate } from "../src/lib/growthPlanner";
import { splitPlan } from "../src/lib/stateSplit";

const host = new Host(loadExport(`${process.env.DATA_DIR}/snapshot`));
await host.ready;
const [plan, states] = await Promise.all([planDataFor(host.ctx()), statesFor(host.ctx())]);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ plan, states }));

let bad = 0;
const check = (what: string, got: number, want: number, tolerance: number) => {
  const ok = Math.abs(got - want) <= tolerance;
  if (!ok) bad++;
  console.log(`${ok ? "ok " : "BAD"} ${what.padEnd(34)} places ${got.toFixed(2).padStart(15)}   company ${want.toFixed(2).padStart(15)}`);
};
const all = Object.values(states.places), sum = (f: (p: (typeof all)[number]) => number) => all.reduce((t, p) => t + f(p), 0);
// Cube's daily rollup and its live provider rows can differ a little when orders change late (0.01% on 2026-12-30)
check("revenue 2026", sum(p => p.rev), plan.revenue.achieved, plan.revenue.achieved * 0.001);
check("bundle orders", sum(p => p.bundleOrders), plan.bundle?.orders ?? 0, 30);
for (const f of plan.families) check(`${f.key} per weekday`, sum(p => (p.fam[f.key]?.alone ?? 0) + (p.fam[f.key]?.bundled ?? 0)), f.base, Math.max(0.02, f.base * 0.001));
if (plan.funnel) for (const k of ["signups", "o1", "o2", "o3"] as const) check(`new business ${k}`, sum(p => p[k]), plan.funnel[k], k === "signups" ? 30 : 0);

const m = new PlannerModel({});
m.applyInputs(mergePlanData(plan).inp);
for (const qsel of [["q", "q2", "q3", "q4"], ["q"], ["q2"], ["q3"], ["q4"]]) {
  m.syncPlan({ qsel }); m.solveTo(0.99);
  const e = evaluate(m), t0 = Date.now(), rows = splitPlan(m, states.places), ms = Date.now() - t0;
  const add = (k: keyof (typeof rows)[string]) => Object.values(rows).reduce((t, r) => t + r[k], 0);
  console.log(`\n${e.p.label} (${ms} ms)`);
  check("start", add("start"), e.pl.base, 1); check("target", add("target"), e.pl.pTarget, 1); check("extra", add("extra"), e.gap, 1);
  check("bundles", add("bundle"), e.out.bundle.rev, 1); check("standalone products", add("products"), e.out.products.rev, 1);
  check("new business", add("funnel"), e.out.funnel.rev, 1);
  if (qsel.length === 4) {
    const M = (v: number) => (v / 1e6).toFixed(2).padStart(7), line = (n: string, r: (typeof rows)[string]) =>
      console.log(`${n.padEnd(6)} start ${M(r.start)}  target ${M(r.target)}  extra ${M(r.extra)}  ${((r.extra / r.start) * 100).toFixed(1).padStart(5)}%  bundles ${M(r.bundle)}  products ${M(r.products)}  new ${M(r.funnel)}  open ${M(r.open)}`);
    const list = Object.entries(rows).sort((a, b) => b[1].target - a[1].target);
    for (const [n, r] of list.filter(([n]) => n !== "intl" && n !== "other").slice(0, 14)) line(n, r);
    line("other", rows.other); line("intl", rows.intl);
    const growth = list.map(([n, r]) => [n, r.extra / r.start] as const).sort((a, b) => a[1] - b[1]);
    console.log("lowest", growth.slice(0, 4).map(([n, g]) => `${n} ${(g * 100).toFixed(1)}%`).join(", "), " highest", growth.slice(-4).map(([n, g]) => `${n} ${(g * 100).toFixed(1)}%`).join(", "));
    console.log("largest still to find", list.sort((a, b) => b[1].open / b[1].extra - a[1].open / a[1].extra).slice(0, 4).map(([n, r]) => `${n} ${((r.open / r.extra) * 100).toFixed(0)}% of its extra`).join(", "));
  }
}
process.exit(bad ? 1 : 0);

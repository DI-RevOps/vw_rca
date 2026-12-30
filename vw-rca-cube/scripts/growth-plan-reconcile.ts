// Growth plan reconciliation: the plan's "revenue so far" against the total the Overview shows for the same dates.
//
//   cd vw-rca-cube && node --env-file=.env.engine.local --import tsx scripts/growth-plan-reconcile.ts [YYYY-MM-DD as-of date, default yesterday]
//
// The Growth plan page sums revenue by day, 1 Jan to the as-of date (analytics/growthPlan.ts). Overview reads one total for the window.
// Both come from rfm_orders.revenue, so they must agree to the dollar; also prints the planner inputs measured over the same window
// for a read-through (aggregates only). Exit 1 when revenue differs by more than $1. Unmapped families (e.g. Non Zoomer) are listed, not an error.
import { load, ordersRows } from "../analytics/cube";
import { buildPlanData } from "../analytics/growthPlan";
import { num } from "../analytics/powerbi";

const end = process.argv[2] ?? new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const start = `${end.slice(0, 4)}-01-01`;

const total = Number((await load({ measures: ["rfm_orders.revenue"], timeDimensions: [{ dimension: "rfm_orders.order_date", dateRange: [start, end] }] }))[0]?.["rfm_orders.revenue"] ?? 0);
const days = (await ordersRows({ day: true, start, end, m: { rev: "revenue" } })).map(r => ({ d: String(r["customer_rfm_segmented_orders[order_date]"] ?? "").slice(0, 10), rev: num(r, "rev") })).filter(x => x.d);
const fams = (await ordersRows({ family: true, start, end, m: { n: "orders", rev: "revenue", bord: "bundle_orders", brev: "bundle_revenue" } })).map(r => ({ fam: String(r["fact_order_tests_enriched[product_family]"] ?? ""), n: num(r, "n"), rev: num(r, "rev"), bord: num(r, "bord"), brev: num(r, "brev") }));
const p = buildPlanData({ start, end, planYear: Number(end.slice(0, 4)) + 1, days, fams, funnel: null });
const famRev = fams.reduce((t, f) => t + f.rev, 0);

const diff = p.revenue.achieved - total;
console.log(`window ${start} to ${end}`);
console.log(`Overview total        $${total.toFixed(2)}`);
console.log(`Plan, sum of days     $${p.revenue.achieved.toFixed(2)}   difference $${diff.toFixed(2)}`);
console.log(`Sum of family rows    $${famRev.toFixed(2)}   difference to total $${(famRev - total).toFixed(2)}`);
console.log(`Weekday share ${p.revenue.wdShare.toFixed(1)}%   bundle orders ${p.bundle?.orders ?? 0}   unmapped families: ${p.unmappedFamilies.join(", ") || "none"}`);
for (const f of p.families.sort((a, b) => b.base - a.base)) console.log(`  ${f.key.padEnd(14)} ${f.base.toFixed(1).padStart(7)} orders/weekday   in a bundle ${f.share.toFixed(1).padStart(5)}%   standalone $${f.value?.toFixed(0) ?? "—"}`);
process.exit(Math.abs(diff) > 1 ? 1 : 0);

import { qnaFor, type PlanInputs } from "@/lib/growthPlanner";

const money = (v: number) => !isFinite(v) ? "—" : v <= 0 ? "$0" : v >= 1e6 ? `$${(v / 1e6).toFixed(3)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${Math.round(v).toLocaleString("en-US")}`;
const num = (v: number) => Math.round(v).toLocaleString("en-US");
export type Qa = { q: string; a: string; fig: string; label: string };

/** The planner's five questions, worded as in the planner (same maths: qnaFor). Early in the year they read as a year-ahead plan. */
export function fiveQuestions(inp: PlanInputs): { head: string; qa: Qa[] } {
  const q = qnaFor(inp) as Record<string, number | boolean>;
  const n = (k: string) => q[k] as number;
  const early = q.ahead || n("weekdays") > 200;
  const x = (a: number, b: number) => (b > 0 ? (a / b).toFixed(1) : "—");
  const head = `${money(n("target"))} target · ${money(n("gap"))} to find across ${n("weekdays")} productive weekdays`;
  const qa: Qa[] = early ? [
    { q: "Why does a strong start matter so much?", a: `The plan needs ${money(n("perWd"))} per weekday above pace from the first week. Bank 60% of the gap in the opening half and those ${n("halfDays")} days carry ${money(n("frontHalf"))} each, leaving the back half at ${money(n("backHalf"))} — about four fifths of the even ask, not zero. Start flat and the same money has to be found later, with fewer days to find it in.`, fig: money(n("perWd")), label: "required per weekday, all year" },
    { q: "What does a slow first quarter cost us?", a: `Deferring the growth to the final stretch concentrates the whole ${money(n("gap"))} into ${n("backEndDays")} weekdays at ${money(n("backEnd"))} each — ${x(n("backEnd"), n("perWd"))}× the even rate. That is capacity we would have to add rather than use.`, fig: `${x(n("backEnd"), n("perWd"))}×`, label: "the even rate if back-loaded" },
    { q: "What is the year-one ask in plain terms?", a: `Every remaining weekday has to run ${n("perDayLift").toFixed(1)}% above today’s daily revenue — not on average across the year, but as the standing rate. Pace alone delivers ${money(n("paceRev"))} against a ${money(n("paceRev") + n("gap"))} requirement.`, fig: `+${n("perDayLift").toFixed(1)}%`, label: "above today’s daily revenue" },
    { q: "Where should the first moves go?", a: `Toward mix, because it lands faster than volume. To find $1M we need either ${num(n("ordersStand"))} standalone orders or ${num(n("ordersBundle"))} bundles — the same dollars for ${num(n("ordersStand") - n("ordersBundle"))} fewer orders to acquire and run.`, fig: num(n("ordersStand") - n("ordersBundle")), label: "fewer orders per $1M" },
    { q: "Can mix carry the year on its own?", a: `No. Moving every family one point toward bundles is worth about ${money(n("pointValue"))}, so mix buys time and headroom while the volume increases carry the plan. Set the mix early and the volume ask stays reachable.`, fig: money(n("pointValue")), label: "per point of mix shift" },
  ] : [
    { q: "What does losing momentum cost us?", a: `The gap is ${money(n("perWd"))} per weekday. Lose one day and the remaining ${n("weekdays") - 1} each carry ${money(n("lose1"))}. Lose a week and ${n("weekdays") - 5} days each carry ${money(n("lose5"))} — a ${n("lose5Pct").toFixed(1)}% harder daily ask for every day that follows. The burden is already live.`, fig: money(n("perWd")), label: "required per weekday" },
    { q: "What happens if the growth arrives late?", a: `Deferring it to the final stretch concentrates the whole ${money(n("gap"))} into ${n("backEndDays")} weekdays at ${money(n("backEnd"))} each — ${x(n("backEnd"), n("perWd"))}× the even rate. With ${n("weekdays")} weekdays left there is no room to recover a late start.`, fig: money(n("backEnd")), label: "per weekday if back-loaded" },
    { q: "If nothing changes, where do we land?", a: `Current pace delivers ${money(n("paceRev"))} for the period against a ${money(n("paceRev") + n("gap"))} requirement, leaving ${money(n("gap"))} short. Closing it means running ${n("perDayLift").toFixed(1)}% above today’s daily revenue every remaining weekday, not on average.`, fig: `+${n("perDayLift").toFixed(1)}%`, label: "above today’s daily revenue" },
    { q: "How much volume does the bundle premium save us?", a: `To find $1M we need either ${num(n("ordersStand"))} standalone orders or ${num(n("ordersBundle"))} bundles. Across the full ${money(n("gap"))} that is about ${num(n("savedOnGap"))} fewer orders — an illustration of the premium at the extreme, not a plan to bundle everything. It is why mix is worth moving alongside volume.`, fig: num(n("savedOnGap")), label: "fewer orders for the same dollars" },
    { q: "Can mix alone close the gap?", a: `No. Moving every family one point toward bundles is worth about ${money(n("pointValue"))}. With ${n("weekdays")} weekdays left, mix buys headroom but the volume increases still carry most of the plan.`, fig: money(n("pointValue")), label: "per point of mix shift" },
  ];
  return { head, qa };
}

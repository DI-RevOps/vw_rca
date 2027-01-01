// The quarter buttons keep the solved plan: picking quarters and coming back does not flatten the sliders.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mergePlanData } from "../src/lib/growthPlanData.ts";
import { PlannerModel, evaluate } from "../src/lib/growthPlanner.ts";

const solved = () => { const m = new PlannerModel({}); m.applyInputs(mergePlanData(null).inp); m.solveTo(0.99); return m; };
const press = (m: PlannerModel, label: string) => (m.renderVals().periods as Array<{ label: string; onClick: () => void }>).find(p => p.label === label)!.onClick();
const levers = (m: PlannerModel) => { const e = evaluate(m); return [e.gap, e.out.bundle.rev, e.out.products.rev, e.out.funnel.rev].map(Math.round); };
const covers = (m: PlannerModel, what: string) => {
  const [gap, ...parts] = levers(m), share = parts.reduce((a, b) => a + b, 0) / gap;
  assert.ok(Math.abs(share - 0.99) < 0.002, `${what}: levers cover ${share}`);
};

test("dropping a quarter still leaves the levers covering 99% of the gap", () => {
  const m = solved();
  press(m, "Q1"); covers(m, "without Q1");
  press(m, "Q4"); covers(m, "without Q1 and Q4");
});

test("Full year after other quarters is the plan the page opened with", () => {
  const m = solved(), opened = levers(m);
  press(m, "Q1"); press(m, "Q4"); press(m, "Full year");
  assert.deepEqual(levers(m), opened);
});

const sliders = (m: PlannerModel) => JSON.stringify([m.state.su, m.state.bu, m.state.f, m.state.med]);
const move = (m: PlannerModel) => m.setState(s => ({ su: { ...s.su, gut: 55 }, bu: { ...s.bu, ttox: 40 } }));

test("changing the growth target solves an untouched plan again", () => {
  const m = solved();
  m.setInput("growth", 25); covers(m, "at 25%");
});

test("levers set by hand stay through quarter and growth changes", () => {
  const m = solved(); move(m);
  const mine = sliders(m);
  press(m, "Q1"); assert.equal(sliders(m), mine, "without Q1");
  press(m, "Full year"); m.setInput("growth", 25);
  assert.equal(sliders(m), mine, "at 25%");
});

test("solving again gives the levers back to the solver", () => {
  const m = solved(); move(m); m.solveTo(0.99);
  press(m, "Q1"); covers(m, "without Q1");
});

test("saved levers hold only what was set by hand, and restore onto a fresh plan", () => {
  const untouched = solved().savedLevers();
  assert.deepEqual(Object.keys(untouched).sort(), ["on", "pon"]);
  const m = solved(); move(m); m.toggle("funnel");
  const n = solved(); n.restoreLevers(JSON.parse(JSON.stringify(m.savedLevers())));
  assert.equal(sliders(n), sliders(m));
  assert.equal(n.state.on.funnel, false);
  press(n, "Q1"); assert.equal(sliders(n), sliders(m), "restored levers count as set by hand");
});

// The generated solver has its own order values ($550 / $800 / $800); the plan's are the measured ones.
const priced = () => {
  const m = new PlannerModel({}), mg = mergePlanData(null);
  m.applyInputs({ ...mg.inp, m1: 550, m2: 553, m3: 600 }); m.solveTo(0.99);
  return m;
};

test("Solve prices new providers' orders at the measured values, and new business still takes its 7%", () => {
  const m = priced();
  assert.deepEqual(m.state.med, { o1: 550, o2: 553, o3: 600 });
  const e = evaluate(m);
  assert.ok(Math.abs(e.out.funnel.rev / e.gap - 0.07) < 0.002, `new business covers ${e.out.funnel.rev / e.gap}`);
  covers(m, "measured order values");
});

test("an order value typed by hand survives Solve", () => {
  const m = priced();
  m.setState({ med: { ...m.state.med, o2: 700 } });
  m.solveTo(0.99);
  assert.equal(m.state.med.o2, 700);
  covers(m, "typed order value");
});

test("a save keeps an order value only if it was typed, so untouched ones follow the data", () => {
  const m = priced();
  m.setState({ su: { ...m.state.su, gut: m.state.su.gut + 5 } });
  assert.ok(m.savedLevers().su, "the moved lever is kept");
  assert.equal(m.savedLevers().med, undefined);
  m.setState({ med: { ...m.state.med, o2: 700 } });
  assert.equal(m.savedLevers().med?.o2, 700);
});

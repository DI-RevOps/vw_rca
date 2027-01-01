// The Goals by state section, rendered to HTML: what each part says, and that the parts add up to each other.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { STATES } from "../analytics/geoKey.ts";
import type { SplitRow } from "../src/lib/stateSplit.ts";
import { StateGoals, StateTable, type StateView } from "../src/pages/growthplan/StateTargets.tsx";

// tsx compiles page components to React.createElement, which expects React in scope.
Object.assign(globalThis, { React });

const none = { known: 0, reached: 0, new_accounts: 0, signed_ordered: 0, signed_ordered3: 0, ordering: 0, ordering3: 0, dormant: 0 };
const split = (i: number): SplitRow => {
  const [bundle, products, funnel, open, start] = [1e5 + i * 1e3, 9e4 + i * 2e3, 2e4, 1e3, 1e6 + i * 1e4], extra = bundle + products + funnel + open;
  return { bundle, products, funnel, open, start, extra, target: start + extra, moved: 0, formulaUp: (extra / start) * 100 };
};
const rows = Object.fromEntries([...STATES, "other", "intl"].map((c, i) => [c, split(i)]));
const sum = (k: keyof SplitRow) => Object.values(rows).reduce((t, r) => t + r[k], 0);
const company = Object.fromEntries((["start", "target", "extra", "bundle", "products", "funnel", "open", "moved", "formulaUp"] as const).map(k => [k, sum(k)])) as SplitRow;
const view = (picked: string | null, change: Partial<StateView> = {}): StateView => ({
  rows, company, when: "2027", picked, pick: () => {}, edits: {}, setEdit: () => {}, clearEdits: () => {},
  data: {
    asOf: "2026-12-29", places: {}, nyGutOnly: 9e4,
    states: STATES.map(code => ({ code, r25: 1e6, r26: 1.1e6, kept: 9e5, n25: 200, n26: 190, active: 40, active3: 10, q4Last: 100, q4Now: 90 })),
    funnel: {
      CA: { NP: { ...none, known: 20, reached: 5, new_accounts: 3, signed_ordered: 2, ordering: 4, ordering3: 1, dormant: 6 }, Unknown: { ...none, known: 5, reached: 7 } },
      TX: { MD: { ...none, known: 9, reached: 10, new_accounts: 4, signed_ordered: 1, ordering: 2 } },
      OTHER: { Unknown: { ...none, reached: 3, new_accounts: 1 } },
    },
  },
  ...change,
});
const goals = (v: StateView | null, err?: string) => renderToStaticMarkup(React.createElement(StateGoals, { view: v, err }));
const text = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const panel = (v: StateView) => text(goals(v).split(' detail"')[1] ?? "");
const cells = (h: string, label: string) => {
  const table = h.split(`<table aria-label="${label}"`)[1]?.split("</table>")[0] ?? "";
  return [...table.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => text(c[1]).split("|").filter(Boolean))).filter(r => r.length);
};
const money = (s: string) => {
  const m = s.match(/([+−]?)\$([\d.]+)([MK]?)/);
  assert.ok(m, `not money: ${s}`);
  return (m[1] === "−" ? -1 : 1) * Number(m[2]) * (m[3] === "M" ? 1e6 : m[3] === "K" ? 1e3 : 1);
};
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} != ${b}`);
const total = (xs: number[]) => xs.reduce((t, x) => t + x, 0);

test("map left, the state's cards right, then the state list, credentials and the line that introduces the tree", () => {
  const h = goals(view("CA"));
  const at = ["Company target", "Colour the map by", 'aria-label="California detail"', '<table aria-label="All states"', '<table aria-label="Credentials"', "The tree below shows California"].map(n => h.indexOf(n));
  assert.ok(at.every((v, i) => v > (at[i - 1] ?? -1)), String(at));
});

test("the right side holds the main figures as cards", () => {
  const t = panel(view("CA")).split('<table aria-label="All states"')[0];
  for (const n of ["Bundles", "Standalone products", "New business", "Sign-ups", "Conversion", "Ordering", "Revenue vs 2025", "Patient traffic", "Existing providers"]) assert.ok(t.includes(`|${n}|`), n);
});

test("US and international targets add up to the company's", () => {
  const t = text(goals(view(null)));
  const of = (n: string) => money(t.split(`|${n}|`)[1]);
  near(of("US target") + of("International target"), of("Company target"), 2e4, "targets");
});

test("a state's four parts add up to its extra, and pace plus extra is its target", () => {
  const t = panel(view("CA")), row = rows.CA;
  near(money(t.split("Target for 2027|")[1]), row.target, 1e4, "target");
  near(money(t.split("|Extra|")[1]), row.extra, 1e3, "extra");
  const levers = t.split("comes from|")[1].split("2026 at a glance")[0];
  near(total([...levers.matchAll(/\|(−?\$[\d.]+[MK]?)\|/g)].map(m => money(m[1]))), row.extra, 3e3, "levers");
});

test("levers that cover more than the extra are not called still to find", () => {
  const over = { ...rows, CA: { ...rows.CA, open: -5e4 } };
  assert.match(panel(view("CA", { rows: over })), /Covered beyond the extra\|−\$50K/);
  assert.doesNotMatch(panel(view("CA", { rows: over })), /Still to find/);
});

test("credential rows add up to the state's figures", () => {
  const all = cells(goals(view("CA")), "Credentials"), end = all.at(-1)!, each = all.slice(0, -1);
  assert.equal(end[0][0], "All of California");
  for (const i of [1, 2, 3]) assert.equal(total(each.map(r => Number(r[i][0]))), Number(end[i][0]), `column ${i}`);
  assert.deepEqual([end.length, end[2], end[3]], [4, ["3", "67% ordered"], ["4", "1 with 3+"]]);
  // a credential with no sign-ups and no orders has nothing to show
  assert.ok(!each.some(r => r[0][0] === "No credential"));
});

test("the table's rows add up to the company on every goal and lever column", () => {
  const all = cells(renderToStaticMarkup(React.createElement(StateTable, { view: view(null) })), "All states"), end = all.at(-1)!, each = all.slice(0, -1);
  assert.equal(each.length, STATES.length + 2);
  // target, pace, extra, (percentage), bundles, products, new, to find
  for (const i of [1, 2, 3, 5, 6, 7, 8]) near(total(each.map(r => money(r[i][0]))), money(end[i][0]), 3e5, `column ${i}`);
  // sign-ups count the people with no state too
  assert.deepEqual([end[11][0]], ["8"]);
});

test("New York carries the permit warning; other states do not", () => {
  assert.match(panel(view("NY")), /permit covers Gut Zoomer New York only/);
  assert.doesNotMatch(panel(view("CA")), /permit covers/);
});

test("no market-size claims, and a missing funnel or a failed load is said plainly", () => {
  assert.doesNotMatch(goals(view("CA")), /TAM|SAM|Medicare/);
  assert.match(goals(view("CA", { data: { ...view("CA").data, funnel: null } })), /provider funnel is not available/);
  assert.match(goals(null, "timed out"), /could not be loaded: timed out/);
});

test("both tables start collapsed, and neither coverage nor reached is shown", () => {
  const h = goals(view("CA"));
  const folds = [...h.matchAll(/<details([^>]*)>\s*<summary[^>]*>(.*?)<\/summary>/g)].map(m => ({ open: /\bopen\b/.test(m[1]), title: text(m[2]) }));
  for (const t of ["All states, 2027", "California by credential"]) assert.equal(folds.find(f => f.title.includes(t))?.open, false, t);
  assert.doesNotMatch(h, /coverage|reached|In HubSpot/i);
});

// California set by hand 5 points above its formula; Texas gives it up
const bump = rows.CA.start * 0.05;
const edited = () => view("CA", { edits: { CA: rows.CA.formulaUp + 5 }, rows: { ...rows,
  CA: { ...rows.CA, moved: bump, extra: rows.CA.extra + bump, target: rows.CA.target + bump },
  TX: { ...rows.TX, moved: -bump, extra: rows.TX.extra - bump, target: rows.TX.target - bump } } });

test("a picked state has a full-year increase to set; all states has none", () => {
  const h = goals(view("CA"));
  assert.match(h, /Full-year increase %/);
  assert.match(h, new RegExp(`value="${rows.CA.formulaUp.toFixed(1)}"`));
  assert.doesNotMatch(h, /Use formula|Set by hand/);
  // a slider beside the typed box, showing the same figure
  assert.match(h, new RegExp(`<input[^>]*type="range"[^>]*value="${rows.CA.formulaUp.toFixed(1)}"`));
  assert.doesNotMatch(goals(view(null)), /Full-year increase %|type="range"/);
});

test("a state set by hand says so, shows the move as its own card, and the parts still add up", () => {
  const v = edited(), h = goals(v), t = panel(v);
  assert.match(t, /Use formula/);
  assert.match(t, new RegExp(`formula \\+${rows.CA.formulaUp.toFixed(1)}%`));
  assert.ok(t.includes("|Set by hand|"));
  near(money(t.split("|Set by hand|")[1]), bump, 1e3, "moved");
  near(money(t.split("|Extra|")[1]), v.rows.CA.extra, 1e4, "extra");
  assert.match(text(h), /1 state set by hand/);
  assert.match(text(h), /Clear all/);
  // a button inside the picker's label would take its clicks and be read out as part of it
  for (const [l] of h.matchAll(/<label[\s\S]*?<\/label>/g)) assert.doesNotMatch(l, /<button/);
});

test("the table gets a Moved column only while a state is set by hand", () => {
  assert.doesNotMatch(goals(view("CA")), />Moved</);
  assert.match(goals(edited()), />Moved</);
});

test("an increase that could not be met says what is possible", () => {
  const v = edited();
  v.rows.CA = { ...v.rows.CA, limit: 31.4 };
  assert.match(panel(v), /Closest possible: \+31\.4%/);
});

// The Goals by state section, rendered to HTML: what each part says, and that the parts add up to each other.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MARKET } from "../analytics/marketUniverse.ts";
import { StateTargets, type StateInputs } from "../src/pages/growthplan/StateTargets.tsx";

// tsx compiles page components to React.createElement, which expects React in scope.
Object.assign(globalThis, { React });

const none = { known: 0, reached: 0, new_accounts: 0, signed_ordered: 0, signed_ordered3: 0, ordering: 0, ordering3: 0, dormant: 0 };
const data: StateInputs = {
  asOf: "2026-12-29", usOther: 5e5, intl: { r25: 3e6, r26: 3.3e6 }, deepenValue: 1500, ny: { gutOnly: 1e4, gutShare: 0.3 },
  states: Object.keys(MARKET).map((code, i) => ({ code, r25: 1e6, r26: 1.1e6 + i * 2e4, kept: 9e5 - i * 3e3, active: 40, active3: 10 + (i % 9), top5: 0.5, q4Last: 100, q4Now: 90 })),
  funnel: {
    CA: { NP: { ...none, reached: 5, new_accounts: 3, signed_ordered: 2, signed_ordered3: 1, ordering: 4, ordering3: 1, dormant: 6 }, Unknown: { ...none, reached: 7 } },
    TX: { MD: { ...none, reached: 10, new_accounts: 4, signed_ordered: 1, ordering: 2 } },
    OTHER: { Unknown: { ...none, reached: 3, new_accounts: 1 } },
  },
};

// The planner's figures for the full year, and one quarter's share of them (its start and target shares differ).
const START = 59e6, TARGET = 70e6, Q = { part: 0.25, basePart: 0.24, period: "Q4" };
const html = (p: { part: number; basePart: number; period: string } = { part: 1, basePart: 1, period: "Full year" }) =>
  renderToStaticMarkup(React.createElement(StateTargets, { data, baseFull: START, target: TARGET, ...p, us: 94, mix: 50, ny: true, set: () => {} }));
const text = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const panel = (p?: typeof Q) => text(html(p).split('aria-label="California detail"')[1] ?? "");
const rows = (h: string, label: string) => {
  const table = h.split(`<table aria-label="${label}"`)[1]?.split("</table>")[0] ?? "";
  return [...table.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => c[1].replace(/<[^>]+>/g, ""))).filter(r => r.length);
};
const money = (s: string) => {
  const m = s.match(/([+−-]?)\$([\d.]+)([MK]?)/);
  assert.ok(m, `not money: ${s}`);
  return (m[1] === "−" ? -1 : 1) * Number(m[2]) * (m[3] === "M" ? 1e6 : m[3] === "K" ? 1e3 : 1);
};
const count = (s: string) => Number(s.replace(/,/g, "")) || 0;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} != ${b}`);
const total = (xs: number[]) => xs.reduce((t, x) => t + x, 0);

test("the company extra is the planner's target less its starting point, for the year and for one quarter", () => {
  assert.match(text(html()), /\|All company\|\$70\.00M\|\+\$11\.00M extra/);
  // Q4: 70 * 0.25 = 17.50, less 59 * 0.24 = 14.16
  assert.match(text(html(Q)), /\|All company\|\$17\.50M\|\+\$3\.34M extra/);
  const last = rows(html(Q), "All states").at(-1)!;
  assert.deepEqual(last.slice(0, 4), ["Total", "$14.16M", "$17.50M", "+$3.34M"]);
});

test("the states, the no-state row and international add up to the total", () => {
  for (const p of [undefined, Q]) {
    const all = rows(html(p), "All states"), sum = all.slice(0, -1), end = all.at(-1)!;
    assert.equal(sum.length, Object.keys(MARKET).length + 2);
    for (const i of [1, 2, 3]) near(total(sum.map(r => money(r[i]))), money(end[i]), 6e4, `column ${i}`);
  }
});

test("US extra is what the levers cover plus what is not explained", () => {
  for (const p of [undefined, Q]) {
    const t = text(html(p));
    const us = money(t.match(/\|United States\|[^|]+\|([^|]+) extra/)![1]);
    const covered = money(t.match(/\|Covered by the levers\|([^|]+)\|/)![1]), open = money(t.match(/\|Not explained yet\|([^|]+)\|/)![1]);
    near(covered + open, us, 2e4, "US extra");
  }
});

test("a state's extra is its levers plus what they do not explain, less any room to spare", () => {
  const t = panel();
  const extra = money(t.match(/\|Extra needed \|([^|]+)\|/)![1]);
  const card = t.split(" potential, ")[1].split("Extra needed ")[0];
  const levers = total([...card.matchAll(/\|([+−-]?\$[\d.]+[MK]?)\|/g)].map(m => money(m[1])));
  const open = t.match(/\|Still unexplained \|([^|]+)\|/), spare = t.match(/\|Room to spare \|([^|]+)\|/);
  near(levers + (open ? money(open[1]) : 0) - (spare ? money(spare[1]) : 0), extra, 2e4, "CA");
});

test("credential rows add up to the state's figures, including those with no credential", () => {
  const all = rows(html(), "Credentials"), end = all.at(-1)!, each = all.slice(0, -1);
  assert.equal(end[0], "All of California");
  // columns: credential, add, worth, sign-ups, conversion, ordering, 3+, reached, left out, penetration, SAM, TAM
  for (const i of [1, 3, 5, 6, 7, 8, 10, 11]) assert.equal(total(each.map(r => count(r[i]))), count(end[i]), `column ${i}`);
  assert.deepEqual([end[3], end[4], end[5], end[7]], ["3", "67%", "4", "12"]);
  assert.equal(each.find(r => r[0] === "No credential")?.[7], "7");
});

test("the funnel totals include people outside the states, so nobody drops out", () => {
  const all = rows(html(), "All states");
  // columns: …, sign-ups (11), conversion, ordering, 3+, reached (15)
  assert.deepEqual([all.find(r => r[0] === "US, no state or territory")![11], all.find(r => r[0] === "US, no state or territory")![15]], ["1", "3"]);
  assert.deepEqual([all.at(-1)![11], all.at(-1)![15]], ["8", "25"]);
});

test("the state panel leads with sign-ups, conversion, ordering, then reached", () => {
  const found = [...panel().matchAll(/\|(New sign-ups|Conversion|Ordering|Reached)\|([^|]+)\|/g)].slice(0, 4).map(m => [m[1], m[2]]);
  assert.deepEqual(found, [["New sign-ups", "3"], ["Conversion", "67%"], ["Ordering", "4"], ["Reached", "12"]]);
});

test("the state header says the total to make, the extra and the percentage", () => {
  const m = panel().match(/\|Total to make in 2027\|([^|]+)\|Starting point\|([^|]+)\|Extra\|\+([^|]+)\|Increase\|\+([\d.]+)%\|/);
  assert.ok(m, panel().slice(0, 300));
  const [sum, base, extra] = [money(m[1]), money(m[2]), money(m[3])];
  near(sum - base, extra, 2e4, "extra");
  near(extra / base, Number(m[4]) / 100, 0.01, "percentage");
});

test("with one quarter picked, the header says so and still gives the full year", () => {
  assert.match(panel(Q), /\|Total to make in Q4\|/);
  assert.match(panel(Q), /Full year: \$[\d.]+M/);
  assert.doesNotMatch(panel(), /Full year: \$/);
});

test("the all-states table shows everything at once", () => {
  const table = html().split('<table aria-label="All states"')[1].split("</thead>")[0];
  const heads = [...table.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(m => m[1].replace(/<[^>]+>/g, "").replace(/ [↑↓]$/, ""));
  assert.deepEqual(heads, ["State", "Start", "2027 total", "Extra", "Extra %", "vs 2025", "Potential", "TAM", "SAM", "Left out", "Pen.", "Sign-ups", "Conv.", "Ordering", "3+", "Reached"]);
});

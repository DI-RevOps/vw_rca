// The Goals by state section, rendered to HTML: what each card says.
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
  asOf: "2026-12-29", usOther: 0, intl: { r25: 3e6, r26: 3.3e6 }, deepenValue: 1500, ny: { gutOnly: 1, gutShare: 0.3 },
  states: Object.keys(MARKET).map(code => ({ code, r25: 1e6, r26: 1.1e6, kept: 9e5, active: 10, active3: 5, top5: 0.5, q4Last: 100, q4Now: 90 })),
  funnel: { CA: { NP: { ...none, reached: 5, new_accounts: 3, signed_ordered: 2 }, Unknown: { ...none, reached: 7 } } },
};

const html = (part = 1) => renderToStaticMarkup(React.createElement(StateTargets, { data, baseFull: 59e6, target: 70e6, part, period: part === 1 ? "Full year" : "Q1", us: 94, mix: 50, ny: true, set: () => {} }));
const text = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const panel = (part = 1) => text(html(part).split('aria-label="California detail"')[1] ?? "");

test("one card per credential, including those with none recorded", () => {
  const cards = Object.fromEntries(html().split('data-cred="').slice(1).map(c => [c.slice(0, c.indexOf('"')), text(c)]));
  assert.match(cards.NP ?? "", /\|Sign-ups\|3\|Conversion\|67%\|.*Reached\|5\|/);
  assert.match(cards.Unknown ?? "", /No credential.*\|Reached\|7\|/);
});

test("the state panel leads with sign-ups, conversion, ordering, then reached", () => {
  const found = [...panel().matchAll(/\|(New sign-ups|Conversion|Ordering|Reached)\|([^|]+)\|/g)].slice(0, 4).map(m => [m[1], m[2]]);
  assert.deepEqual(found, [["New sign-ups", "3"], ["Conversion", "67%"], ["Ordering", "0"], ["Reached", "12"]]);
});

test("the state header says the total to make, the extra and the percentage", () => {
  const m = panel().match(/\|Total to make in 2027\|\$([\d.]+)M\|2026 pace\|\$([\d.]+)M\|Extra\|\+\$([\d.]+)(M|K)\|Increase\|\+([\d.]+)%\|/);
  assert.ok(m, panel().slice(0, 300));
  const [total, base] = [Number(m[1]), Number(m[2])], extra = Number(m[3]) / (m[4] === "K" ? 1000 : 1), pctUp = Number(m[5]);
  assert.ok(Math.abs(total - base - extra) < 0.02, `${total} - ${base} != ${extra}`);
  assert.ok(Math.abs(extra / base - pctUp / 100) < 0.01);
});

test("with one quarter picked, the header says so and still gives the full year", () => {
  assert.match(panel(0.25), /\|Total to make in Q1\|/);
  assert.match(panel(0.25), /Full year: \$[\d.]+M/);
  assert.doesNotMatch(panel(), /Full year: \$/);
});

test("the all-states table opens on total, extra and percentage", () => {
  const heads = [...html().matchAll(/<th[^>]*>(.*?)<\/th>/g)].map(m => m[1].replace(/<[^>]+>/g, "").replace(/ [↑↓]$/, ""));
  assert.deepEqual(heads, ["State", "2026 pace", "2027 total", "Extra", "Extra %", "Target first"]);
});

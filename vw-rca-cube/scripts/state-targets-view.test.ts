// The Goals by state section, rendered to HTML: the credential rows must account for everyone in the state's funnel.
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
  asOf: "2026-12-29", usOther: 0, intl: { r25: 90, r26: 100 }, deepenValue: 1500, ny: { gutOnly: 1, gutShare: 0.3 },
  states: Object.keys(MARKET).map(code => ({ code, r25: 1000, r26: 1100, kept: 900, active: 10, active3: 5, top5: 0.5, q4Last: 100, q4Now: 90 })),
  funnel: { CA: { NP: { ...none, reached: 5, new_accounts: 3, signed_ordered: 2 }, Unknown: { ...none, reached: 7 } } },
};

const html = () => renderToStaticMarkup(React.createElement(StateTargets, { data, baseFull: 56_000, target: 67_000, part: 1, period: "Full year", us: 94, mix: 50, ny: true, set: () => {} }));
const text = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

test("providers with no credential get their own row, so the rows add up to the state's figure", () => {
  const rows = [...html().matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map(c => c[1]));
  const at = (name: string) => rows.find(r => r[0] === name);
  // columns: credential, TAM, SAM, left out, penetration, sign-ups, conversion, ordering, 3+, reached, ...
  assert.deepEqual(at("No credential")?.slice(1, 10), ["—", "—", "—", "—", "0", "—", "0", "0", "7"]);
  assert.deepEqual([at("NP")?.[5], at("NP")?.[9]], ["3", "5"]);
});

test("the state panel leads with sign-ups, conversion, ordering, then reached", () => {
  const panel = text(html().split('aria-label="California detail"')[1] ?? "");
  const found = [...panel.matchAll(/\|(New sign-ups|Conversion|Ordering|Reached)\|([^|]+)\|/g)].slice(0, 4).map(m => [m[1], m[2]]);
  // 3 sign-ups, 2 of them ordered
  assert.deepEqual(found, [["New sign-ups", "3"], ["Conversion", "67%"], ["Ordering", "0"], ["Reached", "12"]]);
});

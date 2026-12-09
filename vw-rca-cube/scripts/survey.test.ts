import test from "node:test";
import assert from "node:assert/strict";
import { leadPriority, NO_FORM, readinessOf, signupMix, surveyFieldsOf } from "../analytics/survey.ts";

test("readiness: the four form answers map to short labels; blank is undefined", () => {
  assert.equal(readinessOf("I am familiar with functional labs and Vibrants offerings and am ready to order"), "Ready to order");
  assert.equal(readinessOf("I am familiar with functional labs and would like to learn more about what vibrant has to offer before I order"), "Wants to learn first");
  assert.equal(readinessOf("I am new to functional testing and would like to learn more before I order"), "New to functional");
  assert.equal(readinessOf("I do not use functional labs but I have patients requesting your tests"), "Patient-driven");
  assert.equal(readinessOf(""), undefined);
  assert.equal(readinessOf(null), undefined);
});

test("survey fields: lists split on ';', blanks dropped", () => {
  const f = surveyFieldsOf({ ready: "", source: "Google Search", ppw: "21+", interests: "Gut Health;Toxins;", competitors: "", kit: "null" });
  assert.deepEqual(f, { source: "Google Search", ppw: "21+", interests: ["Gut Health", "Toxins"] });
});

test("signup mix: only signups 30+ days old count toward the 30-day rate; no-form last", () => {
  const mix = signupMix(
    [
      { date: "2026-10-01", ready: "Ready to order", firstOrder: "2026-10-11" }, // ordered in 10 days
      { date: "2026-10-01", ready: "Ready to order", firstOrder: "2026-11-20" }, // ordered after 50 days
      { date: "2026-11-25", ready: "Ready to order" }, // too young to judge
      { date: "2026-10-02" }, // no form
    ],
    "2026-12-07",
  );
  assert.deepEqual(mix.ready[0], { value: "Ready to order", signups: 3, eligible: 2, ordered: 1, medianDays: 30 });
  assert.equal(mix.ready[1].value, NO_FORM);
});

test("lead priority: patient-driven / ready and bigger practices first", () => {
  assert.ok(leadPriority({ ready: "Patient-driven" }) > leadPriority({ ready: "Ready to order", ppw: "21+" }));
  assert.ok(leadPriority({ ready: "Ready to order", ppw: "21+" }) > leadPriority({ ready: "Ready to order", ppw: "1-3" }));
  assert.ok(leadPriority({}) < leadPriority({ ready: "New to functional" }));
});

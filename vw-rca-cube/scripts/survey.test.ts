import test from "node:test";
import assert from "node:assert/strict";
import { leadPriority, NO_FORM, rateWindow, readinessOf, rev30Of, signupMix, surveyFieldsOf } from "../analytics/survey.ts";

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

test("signup mix: counts from the window, rates and revenue from the matured group; no-form last", () => {
  const rateLeads = [
    { date: "2026-10-01", ready: "Ready to order", firstOrder: "2026-10-11", rev30: 500 }, // ordered in 10 days
    { date: "2026-10-01", ready: "Ready to order", firstOrder: "2026-11-20" }, // ordered after 50 days
    { date: "2026-10-02" }, // no form
  ];
  const windowLeads = [{ date: "2026-12-05", ready: "Ready to order" }, { date: "2026-12-06", ready: "Ready to order" }];
  const mix = signupMix(windowLeads, rateLeads, "2026-12-07");
  assert.deepEqual(mix.ready[0], { value: "Ready to order", signups: 2, eligible: 2, ordered: 1, medianDays: 30, rev30: 500 });
  assert.equal(mix.ready[1].value, NO_FORM);
});

test("rate window: four months ending 30 days back, never before the form", () => {
  assert.deepEqual(rateWindow("2026-12-08"), { from: "2026-09-09", to: "2026-11-08" });
  assert.deepEqual(rateWindow("2027-03-01"), { from: "2026-11-01", to: "2027-01-30" });
});

test("revenue in the first 30 days counts only orders from signup to day 30", () => {
  assert.equal(rev30Of("2026-10-01", [{ d: "2026-09-30", rev: 900 }, { d: "2026-10-02", rev: 100 }, { d: "2026-10-31", rev: 50 }, { d: "2026-11-01", rev: 700 }]), 150);
});

test("lead priority: patient-driven / ready and bigger practices first", () => {
  assert.ok(leadPriority({ ready: "Patient-driven" }) > leadPriority({ ready: "Ready to order", ppw: "21+" }));
  assert.ok(leadPriority({ ready: "Ready to order", ppw: "21+" }) > leadPriority({ ready: "Ready to order", ppw: "1-3" }));
  assert.ok(leadPriority({}) < leadPriority({ ready: "New to functional" }));
});

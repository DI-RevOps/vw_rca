import assert from "node:assert/strict";
import { test } from "node:test";
import { singleFlight, singleFlightShared } from "../analytics/singleflight.ts";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

test("10 concurrent calls with one key run the work once and share the result", async () => {
  let runs = 0;
  const work = async () => {
    runs += 1;
    await sleep(20);
    return { n: 42 };
  };
  const before = singleFlightShared();
  const out = await Promise.all(Array.from({ length: 10 }, () => singleFlight("k1", work)));
  assert.equal(runs, 1);
  assert.ok(out.every(o => o.n === 42));
  assert.equal(singleFlightShared() - before, 9);
});

test("different keys run separately, and a finished key runs again", async () => {
  let runs = 0;
  const work = async () => { runs += 1; await sleep(5); return runs; };
  await Promise.all([singleFlight("a", work), singleFlight("b", work)]);
  assert.equal(runs, 2);
  await singleFlight("a", work);
  assert.equal(runs, 3);
});

test("a failure is shared by the waiters and does not stick", async () => {
  let runs = 0;
  const bad = async () => { runs += 1; await sleep(5); throw new Error("boom"); };
  const r = await Promise.allSettled([singleFlight("f", bad), singleFlight("f", bad), singleFlight("f", bad)]);
  assert.equal(runs, 1);
  assert.ok(r.every(x => x.status === "rejected"));
  assert.equal(await singleFlight("f", async () => "ok"), "ok");
});

// Offline checks for the coupon line on the rep view's clinic card and family cards (src/lib/coupon.ts). No Cube, no Convex.
//   node --experimental-strip-types --test scripts/coupon.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { couponRead, pct } from "../src/lib/coupon.ts";

test("no coupon data shows nothing, never 'None'", () => {
  assert.equal(couponRead(undefined, 10), null);
  assert.equal(couponRead(null, 10), null);
  assert.equal(couponRead(Number.NaN, 10), null);
});

test("no orders in the window shows nothing", () => {
  assert.equal(couponRead(0, 0), null);
  assert.equal(couponRead(2, 0), null);
});

test("orders but no coupons reads None", () => {
  assert.deepEqual(couponRead(0, 41), { text: "None", share: 0 });
});

test("count, orders and share", () => {
  assert.deepEqual(couponRead(3, 41), { text: "3 of 41 (7%)", share: 3 / 41 });
  assert.deepEqual(couponRead(5, 5), { text: "5 of 5 (100%)", share: 1 });
});

test("small shares read <1%, and the share never passes 100%", () => {
  assert.equal(pct(1 / 300), "<1%");
  assert.equal(pct(0), "0%");
  assert.equal(couponRead(9, 4)?.share, 1);
});

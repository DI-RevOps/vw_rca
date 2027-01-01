/**
 * What the plan asks of each lever, beside what was actually achieved.
 * Growth (bundled, standalone, each product): needed = the lever's increase on this year's pace; actual = this year against the same
 * period a year earlier, in orders per weekday. Conversion: today's rate against the rate the levers need (no earlier year is kept).
 */
import { LAUNCH, PRODUCTS, evaluate, type PlannerModel } from "./growthPlanner";

export type LastFamily = { key: string; base: number; share: number };
export type Rate = { key: string; name: string; actual: number | null; needed: number; ramping?: boolean };
/** Over four times last year's volume means it was launching then: the percentage would say nothing. */
const RAMPING = 3;
export type Rates = { hasLast: boolean; growth: Rate[]; conversion: Rate[]; products: Rate[] };

export function requiredRates(m: PlannerModel, last: LastFamily[] | undefined): Rates {
  const { out } = evaluate(m), { inp, on, f, pon } = m.state;
  const then = new Map((last ?? []).map(x => [x.key, x]));
  const now = PRODUCTS.map(p => ({ key: p.key, name: p.name, base: Number(inp[`fb_${p.key}`] ?? p.base), share: Number(inp[`fs_${p.key}`] ?? 0) / 100, value: Number(inp[`fv_${p.key}`] ?? p.value) }))
    .filter(p => p.base > 0 && pon[p.key] !== false);
  const fam = new Map((out.products.fam as Array<Record<string, any>>).map(x => [x.key, x]));
  // launches have no earlier year, so they stay out of both sides
  const old = now.filter(p => !LAUNCH(p.key));
  const change = (a: number, b: number) => (b > 0 ? a / b - 1 : null);
  const total = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
  const before = (key: string) => { const t = then.get(key); return t ? { all: t.base, bundled: (t.base * t.share) / 100, alone: t.base * (1 - t.share / 100) } : { all: 0, bundled: 0, alone: 0 }; };

  const bundled = change(total(old.map(p => p.base * p.share)), total(old.map(p => before(p.key).bundled)));
  // at today's prices, as the tree weighs standalone orders
  const alone = change(total(old.map(p => p.base * (1 - p.share) * p.value)), total(old.map(p => before(p.key).alone * p.value)));
  const sold = old.map(p => ({ x: fam.get(p.key)!, v: p.value }));
  const aloneBase = total(sold.map(s => s.x.sBase * s.v));
  const aloneNeeded = on.products && aloneBase > 0 ? total(sold.map(s => s.x.sExtra * s.v)) / aloneBase : 0;

  const stage = (key: "o1" | "o2" | "o3", name: string, got: number, from: number): Rate => {
    const actual = from > 0 ? got / from : 0;
    return { key, name, actual, needed: on.funnel ? Math.min(1, actual * (1 + f[key] / 100)) : actual };
  };
  return {
    hasLast: then.size > 0,
    growth: [
      { key: "bundle", name: "Bundled orders", actual: bundled, needed: on.bundle ? out.bundle.derivedUp / 100 : 0 },
      { key: "products", name: "Standalone orders", actual: alone, needed: aloneNeeded },
    ],
    conversion: [
      stage("o1", "Sign-up → 1st order", inp.o1, inp.signups),
      stage("o2", "1st → 2nd order", inp.o2, inp.o1),
      stage("o3", "2nd → 3rd order", inp.o3, inp.o2),
    ],
    products: now.map(p => {
      const actual = LAUNCH(p.key) ? null : change(p.base, before(p.key).all), ramping = actual != null && actual > RAMPING;
      return { key: p.key, name: p.name, actual: ramping ? null : actual, needed: fam.get(p.key)?.up ?? 0, ...(ramping ? { ramping } : {}) };
    })
      .sort((a, b) => b.needed - a.needed),
  };
}

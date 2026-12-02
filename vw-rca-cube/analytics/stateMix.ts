/**
 * State mix for the Overview "Revenue gap by state" visual (Shyam, 2026-12-02).
 *
 * Orders by state, cohort and product family for the Zoomers and the Baseline tests, so the map's hover can show what a
 * state buys. Pure: the action in geo.ts feeds it the Cube rows and the clinic map and sends the result to the page.
 *
 * An order's product family is the comma list of the families on it ("Gut Zoomer, Nutrient Baseline"), so an order counts
 * once under every family it contains, the same way the product-family cards count it.
 */

export type MixClinic = { state: string; cohort: string };
/** state → family → cohort → orders */
export type StateMix = Record<string, Record<string, Record<string, number>>>;

/** The families the hover shows: every Zoomer, and every Baseline test (Gut, Foundation, Hormone, Cardio, Nutrient ...). */
export const isMixFamily = (family: string): boolean => (/zoomer/i.test(family) && !/^non\b/i.test(family.trim())) || /baseline/i.test(family);
export const isBaselineFamily = (family: string): boolean => /baseline/i.test(family);

export function foldMix(
  rows: ReadonlyArray<{ clinic: string; family: string; orders: number }>,
  clinics: ReadonlyMap<string, MixClinic>,
  split: (raw: string) => string[],
): StateMix {
  const out: StateMix = {};
  for (const r of rows) {
    const c = clinics.get(r.clinic);
    if (!c || !c.state || !(r.orders > 0)) continue;
    for (const fam of split(r.family)) {
      if (!isMixFamily(fam)) continue;
      const byFam = (out[c.state] ??= {});
      const byCohort = (byFam[fam] ??= {});
      byCohort[c.cohort] = (byCohort[c.cohort] ?? 0) + r.orders;
    }
  }
  return out;
}

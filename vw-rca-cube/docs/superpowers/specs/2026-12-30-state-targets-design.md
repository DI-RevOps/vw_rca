# State goals on the Growth plan page

Splits the company plan across the US states and lets the planner's own tree show any one state. Rewritten 2026-12-31: the first version split by TAM and SAM, and SAM relied on Medicare billing, which is the wrong test for a cash-pay market.

## The rule
**A state's extra = the company's dollars for a lever × the state's 2026 share of that lever.**

| Lever | Shared by |
|---|---|
| Bundles | The state's share of bundled orders, per product |
| Standalone products | The state's share of standalone orders, per product |
| New business | The state's share of sign-ups and of first, second and third orders |

- State target = the state's 2026 pace + its extra. The 50 states, DC, "US, no state or territory" and International add up to the company on every lever, for the year and for the picked quarters.
- **Shares, not growth rates:** state size carries over from year to year (correlation 0.99) and so does new-provider revenue (0.88). A state's growth rate does not (0.05).
- **New York:** the permit covers Gut Zoomer New York only, so it grows on standalone Gut and new business. The other places take its share of the rest.
- **Launch products** have no history: they follow the state's share of Gut, or of the two Tox products.
- **Conversion** cannot pass 100%. Where a small state reaches that, the other places take the difference.
- Prices are the company's average per product.

## On the page
- Order: map beside the picked state's cards, then every state, then its credentials, then the tree.
- The quarter buttons re-solve the plan (`PlannerModel.syncPlan`), so the split keeps its lever mix.
- The company plan drives every state. A state's sliders are a try-out: never saved, and they do not change the company plan.
- The part above the map (target, quarters, Model inputs, saving) is always the company's.
- **Coverage** is providers ordering in 2026 ÷ providers and prospects in HubSpot. It is not penetration. With Apollo: market = HubSpot providers + Apollo providers not in HubSpot.

## Where things are
| Part | File |
|---|---|
| Split and the state's planner | `src/lib/stateSplit.ts` |
| Map, cards and table | `src/pages/growthplan/StateTargets.tsx`, placed above the tree through a `data-slot` element by `GrowthPlanView.tsx` |
| Volumes, history and funnel by state | `analytics/growthStates.ts` |
| Funnel cube | `cube/model-vibrant/cubes/state_funnel.yml` (its 2026 dates are fixed) |
| Checks | `scripts/state-split.test.ts`, `scripts/growth-states-data.test.ts`, `scripts/state-targets-view.test.ts`, `scripts/state-split-reconcile.ts` (live) |

## Known limits
- States are asked for similar growth percentages, also where 2026 fell. The page shows 2026 against 2025 beside each target.
- The tree's new-business figures cover the dashboard's current period; the funnel cards cover all of 2026.
- A quarter button re-solves the plan, so sliders and tier mix set by hand go back to the solved values.
- **Signed up** counts new accounts only (`provider_type = 'provider'`). Prospects count as reached, and show as "No credential".
- A state is the provider's, not the patient's or the collection site's.
- State rows read live data while Overview reads a daily rollup, so the two can differ slightly ($1K of $116.2M on 2026-12-31).

## Release order
Engine, then page. An old engine makes only this section show an error; without `state_funnel` the funnel shows as not available.

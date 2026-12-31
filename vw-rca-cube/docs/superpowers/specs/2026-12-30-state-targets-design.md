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

## Setting one state by hand
The user sets a state's full-year increase on its 2026 pace (`stateUp` in the plan), by slider or by typing it. A slider drag counts on release. The growth target above can be typed too (0 to 50%).

- The other US states take the difference in proportion to their formula extra, so the US and company totals stay put. New York, "US, no state or territory" and International do not move.
- A state cannot go below what it made in the same period last year, or above what the other states can give up. The page shows the closest possible figure.
- The move shows as its own "Set by hand" line and "Moved" column. Lever dollars do not change, so every row still adds up.

## What moves what
| You change | Company target | State targets |
|---|---|---|
| Growth target | Moves | All move; hand-set states keep their increase % |
| Company lever sliders | Fixed | Reshuffled; hand-set states keep their increase % |
| One state's increase % | Fixed | That state moves; other US states absorb it |
| Quarter buttons | Shows the picked quarters | Same plan, cut to those quarters |
| State view sliders | Fixed | Nothing moves; coverage only |

## Saving
- Save keeps the company lever sliders set by hand, the on/off switches and the state increases. Levers not touched keep following the data.
- "Reset to data" clears them. Plans saved earlier open as before.

## On the page
- Order: map beside the picked state's cards, then every state, then its credentials, then the tree.
- Quarter buttons and the growth target re-solve the plan (`PlannerModel.syncPlan`, `setInput`) unless a lever was set by hand.
- The company plan drives every state. A state's sliders are a try-out: never saved, and they do not change the company plan.
- The part above the map (target, quarters, Model inputs, saving) is always the company's.
- Both tables start collapsed. No coverage or penetration figure is shown until Apollo is available: market = HubSpot providers + Apollo providers not in HubSpot.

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
- A lever set by hand stays put when the target or quarters change, so coverage can end above or below 100%. "Solve" puts the solved values back.
- **Signed up** counts new accounts only (`provider_type = 'provider'`). Credentials with no sign-ups and no orders are left out of the table.
- A state is the provider's, not the patient's or the collection site's.
- State rows read live data while Overview reads a daily rollup, so the two can differ slightly ($1K of $116.2M on 2026-12-31).

## Release order
Engine, then page. An old engine makes only this section show an error; without `state_funnel` the funnel shows as not available.

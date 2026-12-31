# State targets on the Growth plan page

Splits the 2027 target across the US states and shows, for each state, which credential to go after, the size of the market and how far we have got.

## Decisions (2026-12-30)
- **US share 94%.** The US was 97.1% of revenue in 2024, 95.7% in 2025 and 94.4% in 2026. The slider changes it.
- **Growth is split half by current revenue, half by potential**, each state held between +8% and +35%. The limits widen when the US goal averages under 16% or over 29%.
- **New York:** the permit covers Gut Zoomer New York only, so growth is asked of that test alone. Other tests stay at their 2026 level, or move to other states with the switch.

## Potential, in dollars
| Lever | Question |
|---|---|
| Keep | What if spend kept from last year's customers matched the stronger states? |
| Deepen | What if more 1–2 order providers reached 3+ orders? |
| Activate | What if 10% of recent sign-ups who never ordered started? Needs `state_funnel`; zero until then. |
| Expand | What if each credential's penetration matched the top-quarter states? Half a year of revenue. |

Small states are pulled toward the US average. **Stretch** is US growth that no lever explains.

## Where things are
| Part | File |
|---|---|
| Method | `src/lib/stateTargets.ts` |
| Page section | `src/pages/growthplan/StateTargets.tsx`, placed through a `data-slot` element by `GrowthPlanView.tsx` |
| Revenue and funnel by state | `analytics/growthStates.ts` |
| Funnel cube | `cube/model-vibrant/cubes/state_funnel.yml` (its 2026 dates are fixed) |
| TAM and SAM | `analytics/marketUniverse.ts`, written by `scripts/build-market-universe.py` from the registry file; totals only |
| Checks | `scripts/state-targets.test.ts`, `scripts/growth-states-data.test.ts`, `scripts/state-targets-reconcile.ts` |

`geo_us`, `geo_mix` and `geo_ny` are planner inputs, so saved scenarios keep them.

**Signed up** is new accounts only (`provider_type = 'provider'`): some HubSpot-only prospects carry a sign-up date too. Prospects still count as reached, and show on the page as "No credential".

**Starting point and extra** come from the planner itself (`planOf`, picked quarters), so a state's extra adds up to the planner's "Growth required". The split is made on full-year figures and then scaled to the quarters. Funnel counts outside the 50 states and DC are kept under `OTHER` and shown as "US, no state or territory".

## Known limits
- **Potential did not predict growth.** Built from 2025 data, its rank correlation with 2026 growth across 35 states was −0.13. It shows where there is room.
- TAM and SAM cover 16 professions; dentists, pharmacists, physical therapists and nurses below NP are left out. SAM is a cash-pay proxy (does not bill Medicare) and probably too large.
- About 65% of ordering providers match the registry, so penetration is a minimum.
- A state is the provider's, not the patient's or the collection site's.
- State rows read BigQuery live while Overview reads a daily rollup, so the two can differ slightly (0.01% on 2026-12-30). The page scales to the planner's own base.

## Release order
Cube, then engine, then page. An old engine makes only this section show an error; without the cube the funnel shows as not available.

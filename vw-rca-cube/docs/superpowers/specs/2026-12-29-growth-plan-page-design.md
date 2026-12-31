# Growth plan page (FY2027 planner in the dashboard)

Approved in conversation, 29 Dec 2026 ("approach 1, make the changes in the growth-page branch itself, use the file's defaults and a 20% target").

## Intent
Leadership has a standalone Growth Plan 2027 planner (design-previews/Growth Plan 2027 (1).html, a bundled React page). It answers "what does it take to reach a revenue target": the growth dollars required, and how bundles, standalone product orders and new-business signups could cover them. Today its 2026 numbers are typed in. The dashboard already holds the same facts (orders, bundles, families, signup funnel, holidays) from Cube through the engine. The goal is one place where the plan and the 2026 data it stands on are the same numbers the rest of the dashboard shows, with no second copy to keep in step.

## Goals
- A new left-rail page "Growth plan" in the dashboard, next to Growth, for team logins only (it is company-wide, like the Growth page's company lists).
- The planner's behaviour is preserved: target slider, period switch (Q1-Q4, full year), three engines (01 bundles, 02 product families, 03 new-business funnel), the Solve button (engine shares 45 / 47 / 7), the plan-in-five-questions block, the model inputs panel, the sticky "growth required / covered / still to find" bar.
- Every 2026 input is filled from the engine, with its source shown beside it. Inputs stay editable; each has a "reset to data" and the page has one reset-all.
- Plan year 2027, base year 2026, annualised for the days of 2026 not yet in. Growth target defaults to 20%.
- Judgement inputs that are not in the data keep the file's defaults: bundle size tiers and prices ($800 / $1,000 / $1,200, mix 50 / 25 / 25), slow-day factor (50%), the Solve shares (45 / 47 / 7), the bundle shape (40 / 30 / 15 / 15), the Gut and Toxin lead factors.
- Saved scenarios (a named set of inputs and lever settings) are shared across the team and kept in Convex, not browser storage.
- Page follows the Vibrant look already used by the Growth page.

## Non-goals
- No rep or marketing login access.
- Not wired into reps' week plans, e-mails or the Growth page's opportunity list (they stay separate; no overlap carve-out).
- The planner file in design-previews is not changed or deleted.
- No new Cube cube or measure unless an input cannot be built from `rfm_orders`, `customers` and the existing cubes.
- No Q1 2027 forecast integration (the forecast page is a separate artifact).

## Anti-goals
- A planner that silently shows stale or made-up 2026 figures. If an input cannot be built, the page says so and leaves the file default marked "default", never a quiet fallback.
- Two sources of truth for revenue: base revenue must reconcile to the dashboard's own revenue for the same dates.

## Constraints
- Code lives in `vw-rca-cube` on branch `growth-page` (no new branch). Engine modules in `analytics/`, Convex for app state in `convex/`, client in `src/`.
- Data reads go through the engine's snapshot (`ordersRows`, existing funnel and goal-curve code); the browser never calls Cube. Team-login gate and the page password follow `GrowthView` (`pw()`).
- The planner's math must be ported, not re-derived: for the file's default inputs the port reproduces the planner's outputs (gap, engine revenue, family and bundle figures) to the dollar.
- Bun test scripts under `scripts/` are the test home (see `growth-opps.test.ts`).

## Approaches
1. Port the planner as a native page (chosen): the math becomes a pure TypeScript module, the screen is rebuilt in React, one new engine endpoint returns the data inputs. Matches the app's look, auth and tests; most work.
2. Embed the HTML in a frame and post data in: quick, but outside the app's styling and login rules, hard to test, brittle to the bundled runtime. Rejected.
3. Rebuild only the headline (target vs pace) and skip the engines: much less work, but loses what makes the planner useful. Rejected.

## Design
**Page and routing.** New view `growthplan` in `RcaDashboardPage` (rail item, label "Growth plan"), component `GrowthPlanView`, hidden for rep and marketing logins.

**Math module** `src/lib/growthPlanner.ts`, pure and framework-free: `frame`, `baseFrame`, `planOf`, `compute` (engines, families, combos, funnel), `solve`, and the Q&A figures, ported from the planner's script with its constants (`DEFAULTS`, tier shape, lead factors). A parity test pins it to the planner's numbers for the default inputs.

**Data endpoint** `analytics/growthPlan.ts` (one team-only action, cached with the daily snapshot like the other company-wide inputs). It returns, for the base year 2026 through the latest data date:
- Revenue: 2026 revenue through the as-of date, weekday share of it, and the previous-period comparison windows the planner calls compQ / compRest (the same quarter / rest-of-year windows of the base year).
- Calendar: weekday holidays in 2027 from the goal-curve holiday table, as the planner's slow days.
- Bundles: orders with two or more product families (plus the own-bundle products Total Tox, Food Bundle, Food Bundle DBS) over a trailing 181-day window, and the window length.
- Families: for each of the 15 families, orders per weekday over that window, revenue per standalone order, the share of its orders that are bundled, and the bundled split into 1, 2, 3 zoomer and other. The eight most frequent family combinations: orders per weekday and average order value.
- Funnel: signups in the window, how many placed a first, second and third order, and the median value of each order.
Definitions follow `METRIC_DEFINITIONS.md` and the Growth page's own definitions where they exist; the endpoint returns the window and as-of date so the page can show them.

**Persistence.** A Convex table `growthPlanScenario` (name, inputs, lever settings, saved by, saved at) with a team-only list / save / delete, in `convex/growthPlan.ts`. One "FY2027 plan" scenario is auto-loaded if saved; otherwise the data defaults.

**Defaults when data is missing.** If the endpoint fails or a field is empty, the planner opens on the file defaults with a banner naming what is missing; sources for filled inputs read "from the engine, as of <date>".

## Calls made after the builder check
These were settled without a further question; change any of them and the plan follows.
- **Base revenue.** Revenue is the dashboard's own revenue measure (`rfm_orders` revenue, all clinics, all products), 1 Jan 2026 to the latest data date, and the reconciliation check is against the Overview's company revenue for those dates. "Annualised" is the planner's own `baseFrame` rule (weekday and weekend days weighted by the observed weekend-to-weekday rate), not the goal-curve seasonality. compQ and compRest are the same quarter and rest-of-year windows of the base year.
- **Quarter targets.** As in the planner: the target is a percentage on the full base year; the uplift needed on the remainder is applied to each period's own base-year window, so Q1 needs the same percentage uplift on Q1 2026 as the rest of the plan.
- **Parity test.** The expected numbers come from running the planner's own script, with its typed-in defaults, headless (stubbed DOM) and pinning the port to those outputs. The test feeds the math module explicit inputs; it does not use the engine.
- **Data wins over defaults where the data exists.** The median order values for first, second and third orders come from the engine (the file's $535.41 / $550 / $550 are the fallback only). Judgement defaults are only the tier sizes and prices, slow-day factor, Solve shares, bundle shape and lead factors.
- **Families.** The planner's 15 families are matched to the engine's family names by a mapping table in the endpoint. A family with no match is listed on the page as unmapped, not dropped.
- **Auth.** Convex functions use the same team-login helper as `convex/growth.ts`; no new helper.
- **Scenarios.** Any team login can save and delete; each scenario shows who saved it and when. The page auto-loads the scenario named "FY2027 plan" if one exists, else the data defaults.

## What is left to the builder
Exact bundle and own-bundle definitions at the order-line level (what makes a "2 zoomer bundle"), how the funnel window lines up with the planner's 181 days, caching, the left-rail icon, copy, and the layout of the inputs panel (follows the file).

## Open question
None blocking. Placeholders: 20% target and the file's judgement defaults, to be replaced with the saved FY2027 inputs if they are exported later.

## Calls made while building

- Saved scenarios are `appMeta` rows (`growth-plan:<name>`), like the Growth page's decisions, not a new table. Any team login can save; rep logins are refused by the gate.
- A scenario stores the inputs, target, period and baseline; Solve runs again when it loads (manual per-family lever edits are not saved).
- The funnel (signups, 1st/2nd/3rd orders, median order values) is read from the dashboard's current window in the new-clinic tables, so its length is whatever that window is (shown as "days in the funnel window"). The planner's own numbers cover 181 days.
- Per-family tier splits (SPLITS) are not measured: the planner uses one company-wide tier mix and prices, so only each family's bundled share, orders per weekday and standalone value are measured.
- "Slow weekdays" for the plan year = weekdays the holiday table marks closed (6 for 2027, the planner's own default).
- Products with no planner family (Non Zoomer, Tick Borne) count in revenue so far but have no card; the page lists them.
- Bundle orders use Cube's `bundle_orders` (67K for 2026 so far, ~185 a day), which is broader than the planner's file figure (~149 a day); revenue and weekday share reconcile to the dollar with Overview (scripts/growth-plan-reconcile.ts).

## Revised 2026-12-30 (mock-up v2, approved)

- The page runs the design file's own script and markup (generated by `scripts/build-planner-core.mjs` into `src/lib/growthPlannerCore.ts` and `src/pages/growthplan/template.html`), so the look and every slider are the planner's. Parity is pinned to the script's own outputs.
- Added to the design: five baseline-test family cards (Gut, Hormone, Foundation, Nutrient, Cardio, measured from Cube) and two cards for products launching January 2027 (Gut Origins, Tox Origins). Launch cards are delivered at 100% and Solve counts them first, so their revenue reduces what Solve finds elsewhere. Their volumes (5 and 3 orders per weekday) and price ($650) are placeholders to be replaced in Model inputs.
- The five questions sit at the bottom of the page.
- Engine mapping fix: baseline products no longer fold into their zoomer family.

## Revised 2026-12-30 (fixes)

- Base year is pinned to 2026 and plan year to 2027 (`planWindow`), so the page does not move on to 2028 on 1 January.
- A saved scenario stores only the inputs changed by hand (and the growth target). Measured figures are read fresh each time.
- Non Zoomer (a la carte blood panels) and Tick Borne have cards, counting only orders with no Zoomer or baseline test.
  They are left out of the bundle-mix questions. The funnel still follows the dashboard's current window, not 2026.

## Added 2026-12-31: order values and required against actual
- Solve prices new providers' 1st, 2nd and 3rd orders at the measured medians (or what was typed). The generated solver's own $550 / $800 / $800 are no longer used (`PlannerModel.solveTo`, `src/lib/growthPlanner.ts`). New business still takes 7% of the gap, so the conversion it needs is higher.
- A table above Goals by state compares what each lever needs with what was achieved (`src/lib/requiredRates.ts`, `RequiredRates.tsx`).
  - Bundled and standalone orders, and each product: orders per weekday against the same period a year earlier (`lastFamilies` from `analytics/growthPlan.ts`, so it needs the matching engine).
  - Conversion: today's rates only; no earlier year is kept.
  - A product over four times its year-earlier volume reads "New or still ramping".

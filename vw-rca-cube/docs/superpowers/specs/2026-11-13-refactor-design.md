# Refactor design: safety net, structure, and speed (plans A + B)

Date: 2026-11-13. Status: draft for approval. App: `vw-rca-cube` (React/Vite frontend, `analytics/` builder, `engine/` server, Convex backend, Cube).

## Intent and why

Follow good software-engineering practice (small units, tests around the numbers, no dead weight) and make the app faster where it is slow. The owner has no fixed deadline or incident driving this. It is general hygiene plus speed. The numbers on the scorecard (baselines, goals, lifecycle, dials) must not change as a result.

## What we found (2026-11-13, unmeasured where noted)

- `analytics/refresh.ts`: one handler `refreshData` from line 168 to 4428 (~4,260 lines, 138 awaits, 13 `Promise.all`). Holds the baseline, lifecycle, scorecard and goal logic.
- `src/pages/RcaDashboardPage.tsx` (~5,900 lines, 41 `useState`, ~42 components) and `src/pages/RepView.tsx` (~4,800 lines, ~67 components; most-edited file, 83 touches in 60 days). No `React.memo`; ~90 inline `style={{}}` objects.
- Tests cover auth, PHI redaction and flags (about a dozen files in `scripts/`). Nothing covers scorecard, baseline or lifecycle numbers.
- `tsc -b` fails only because `usertour.js` is in package.json but not installed locally; `npm install` should fix it (to verify).
- Biome: 71 warnings, 31 infos. Worth fixing: 15 `useExhaustiveDependencies`, 13 `noExplicitAny`. The rest (optional chain, template strings) is cosmetic.
- Frontend: dashboard chunk 713 KB, index 331 KB; only top-level auth routes are lazy.
- Engine `/rpc` (`engine/server.ts`): no gzip, no cache headers, no per-snapshot response cache. Data changes only on the nightly rebuild (~50 s, ~40 Cube queries; whether the time is Cube wait or local compute is unknown).

## Goals

1. Scorecard, baseline, lifecycle and goal outputs are byte-for-byte unchanged by the refactor, proven by tests written first.
2. `refreshData` becomes a thin orchestrator over small, pure, individually tested stage functions.
3. `RepView.tsx` and `RcaDashboardPage.tsx` are split into per-feature modules with shared UI pieces; each file is small enough to read in one sitting.
4. Measurable speed wins: smaller first load for each role, faster and cached engine responses, and a profiled rebuild.
5. Build, typecheck and lint pass cleanly in CI-style order.

## Non-goals and anti-goals

- Not the Cube-first re-architecture (`PROPOSAL_CUBE_FIRST_REFACTOR.md`); it stays a separate later project.
- Not changing any product rule: churn at 45 days, tenure targets, matrix cells, baselines and goals stay as they are. The open items (480 uncovered clinics, 693 vs 694 mismatch, family-scope step 2) are not settled by accident.
- Not a visual redesign. Anti-goal: any step that ships a number or layout change nobody asked for, even if the code is cleaner.
- Not fixing cosmetic lint (template strings, optional chain) as its own project; fix opportunistically in touched code.

## Constraints

- Branch work in small, reversible steps; each leaves the app working and tests green. No mixing refactor and feature changes in one commit.
- Rollout hardening backlog items (tunnel, secret rotation, etc.) are out of scope.
- Convex and engine deploy separately; engine changes need a deploy step the owner controls.

## Approaches considered

- **A. Safety net first, then split by layer.** Reversible and verified; first speed result comes later.
- **B. Performance first.** Fast visible wins, but splitting giant files without tests is risky.
- **C. Cube-first re-architecture.** Biggest payoff and cost; a different project.

**Chosen (owner): A and B together.** Order: cheap, low-risk speed wins that do not touch logic (B-lite), then the safety net, then the structural splits (A), then deeper performance work (B-deep) on the cleaner code, guided by measurements. Reason: the cheap wins give early, visible results without touching the risky files; the heavy performance and memoization work is easier and safer after the splits.

## Plan shape (phases)

0. **Baseline.** `npm install`; confirm `tsc -b`, `biome lint`, and existing tests pass or record what fails. Record before-numbers: bundle sizes, `/rpc` response sizes and latency for the heaviest calls, rebuild duration with a per-stage timing log.
1. **Quick speed wins, no logic change (B-lite).** Engine: gzip responses, per-snapshot response cache keyed by (function, args, scope) cleared on rebuild, ETag/Cache-Control where safe (scoping and rep/team gating must be respected in the cache key). Frontend: lazy-load Rep, Executive and the guide as separate chunks; check the vite chunk split.
2. **Safety net.** Characterization tests: a fixed fixture of clinics and reps in, the current dial, baseline, goal and lifecycle outputs recorded as expected values (golden files). Cover the known gaps as they behave today.
3. **Split `refresh.ts` (A).** Extract stage functions one at a time (baseline, lifecycle, goals, scorecard, writes), each behind the golden tests; `refreshData` stays the entry point.
4. **Split the two page files (A).** Extract by feature (cards, dials, feed, tour hooks, settings), shared formatters into one module, `data-tour` hooks into named constants, inline styles into CSS classes where hot. Fix the `useExhaustiveDependencies` warnings in each piece as it moves, with a check that behavior did not change.
5. **Deeper performance (B-deep).** Profile the rebuild and parallelize or batch what profiling shows; `React.memo`/`useMemo` and state colocation on the components that re-render most (measured with React Profiler); trim the dashboard chunk further.
6. **Wrap-up.** Remove dead code, replace `any` where cheap, re-measure against phase 0, write the results into the README.

## Decided by the owner

- Do both plans A and B, in the order above.

## Left to the builder

- Exact fixture contents and how golden files are generated and stored.
- Module names and boundaries inside the splits.
- Which cache layer and TTL/invalidation mechanics for the engine, within the scoping rule above.
- Which rebuild stages to parallelize, decided from profiling.

## Calls made by the author (not yet agreed with the owner)

- Golden tests freeze today's behavior literally, known bugs included (693 vs 694, uncovered clinics). Any refactor step that changes a golden value fails; real fixes are separate commits that update the golden file on purpose.
- Phase 2 first adds a minimal I/O seam (inject the Cube and Convex clients) so `refreshData` can run on recorded Cube responses; this is the smallest, most mechanical change to the risky file and is itself covered by a before/after golden run.
- Phase 1 response cache: the key includes function, args and the credential-derived scope (team vs rep id); it is cleared on rebuild and on any settings/goal write; no caching for a function until its scoping and PHI handling have been read and confirmed.
- Speed targets: set after Phase 0 measurements; default is "no regression, and the biggest measured costs cut meaningfully"; Phase 5 stops when the next item no longer moves a measured number.
- `data-tour` strings stay byte-identical when moved into constants.
- Do the quick speed wins before the tests; they do not touch the numbers.
- Skip cosmetic lint as a project.
- Keep the specs under `docs/superpowers/specs/` in `vw-rca-cube`.

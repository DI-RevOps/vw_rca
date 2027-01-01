# CLAUDE.md

Shared guidance for everyone working in this repo, and for Claude Code. Personal setup (your own branch, dev copy,
working style, handoff notes) goes in a git-ignored `CLAUDE.local.md` next to this file. Keep this file under 200 lines:
put detail in the linked docs and link to it.

## What this is
The Vibrant revenue dashboard: why revenue is up or down (RCA), who to call (rep view), and how to reach the target
(Growth plan). GitHub: `DI-RevOps/vw_rca` (it moved from `shyamvib/vw_rca`; old links redirect).

`vw-rca-cube/` is the only active project. Run every npm, convex and engine command from there. The HTML files, `_ds/` and
`support.js` in the repo root are early prototypes, not the live app.

```
BigQuery → Cube (10.6.2.34:4002) → engine (Node, in-memory snapshot, rebuilt daily) → page (Vite + React, Vercel)
                                                     Convex cloud: logins, saved plans, settings, engine address
```

| Folder in `vw-rca-cube/` | Holds |
|---|---|
| `src/` | The page. `src/pages/` views, `src/lib/` pure logic, `src/components/` shared UI |
| `analytics/` | Functions the engine serves (`useRcaAction(api.x.y)`); Cube access is in `cube.ts` |
| `engine/` | The server that runs `analytics/`. A new analytics file must be registered in `host.ts` |
| `convex/` | App state only. Convex is cloud-hosted in production, never on 10.6.2.34 |
| `cube/model-vibrant/` | The production Cube model |
| `scripts/` | Tests (`*.test.ts`), reconcile checks, deploy scripts |
| `docs/superpowers/` | Design specs and plans, one per feature |

## Hard rules
**Secrets.** Never ask for secrets in chat and never write real values into committed files. Use hidden prompts (`read -s`)
or the relevant dashboard (Vercel, Convex, server `.env`).

**Production safety**
- Never put a production `CUBE_API_SECRET`, `CONVEX_URL`, or Convex admin/deploy key in a dev `.env`.
- Never set `TUNNEL=1` with the **production** `CONVEX_URL`: the engine publishes its address there, and every user's
  dashboard would start calling your machine.
- Never commit `.env*` files or the `/data` snapshot folder (clinic-level data). Both are git-ignored; keep it that way.
- Deploying a Cube model restarts the shared production Cube. Ask first.

**Data**
- Counts and totals only in anything committed: no provider names, emails, NPIs or patient data.
- Every new number must reconcile to an existing one (usually Overview revenue). Leave a test or a `scripts/*-reconcile.ts`.
- An order's state is the provider's state, not the patient's.

## Commands
| Need | Command (from `vw-rca-cube/`) |
|---|---|
| Type-check and build, as Vercel does | `npm run build` |
| One test | `npx tsx scripts/<name>.test.ts` |
| Lint the files you changed | `npx biome lint <files>` |
| A script that reads live Cube | `node --env-file=.env.engine.local --import tsx scripts/<name>.ts` |
| Page dev server | `npm run dev` |

- `npm run build` is the check that counts: it is stricter than the editor and fails on unused variables.
- The `npm test*` and `check:phi*` scripts need `bun`.
- Do not run `npm run format` on the whole repo: it would rewrite files you did not touch. Match the style around you.

## How we change code
1. Read the code that calls what you are changing.
2. Write the failing test, then the smallest change that passes it.
3. Run the related tests and `npm run build`. For page changes, also look at the page in a browser.
4. Small commits that say what changed for the user and why.

**Generated files, never edited by hand**
- `src/lib/growthPlannerCore.ts` and `src/pages/growthplan/template.html`: made by `scripts/build-planner-core.mjs` from a
  design file. Extend them from `src/lib/growthPlanner.ts` and `src/pages/GrowthPlanView.tsx`.
- `convex/_generated/` and `analytics/_generated/`: committed on purpose.

## Branches and deploys
- `main` is production: Vercel + Convex cloud + the `rca-engine` container on 10.6.2.34.
- Merging into `main` publishes the page within minutes, but the production engine is deployed by hand
  (`DEPLOY_VERCEL_CONVEX.md`). Release order: **Cube, then engine, then merge.** A new page on an old engine shows an error.
- Preview builds of other branches can fail because the Convex deploy key is for production only. Read the Vercel log
  before treating a red check as a code problem.

**Your own dev copy:** read `LOCAL_DEV.md` first. It is the source of truth for env vars and the Convex, engine and Vercel
setup. If this file disagrees with it, `LOCAL_DEV.md` wins and this file should be fixed. `HOSTING_THIRU_DEV.md` is a worked
example of a hosted dev copy.

## Cube
- Deploy with `scripts/deploy-cube-model.sh`: it compiles inside the container, refuses a restart that would drop a live
  cube, backs up, and rolls back. Check revenue afterwards with `scripts/revenue-reconcile.ts`.
- Rollups rebuild **all history once a day** (12:00 UTC, an hour before the engine's 13:00 UTC rebuild). BigQuery removes and
  re-prices old orders, so partitions that are never rebuilt drift (2026-11-06: 2026 YTD was $574K too high).
- `thiru_normalized_v2_*` is a second, independent model in development, on another Cube instance and schema. It is **not** a
  drop-in replacement: `analytics/cube.ts` and about 8 handlers query the old names. Do not point a shared or production
  engine at it before a cube-by-cube check against the current Cube. Compatibility views in Cube are the preferred route.

## Growth plan page
- Company tree: three levers (bundles, standalone products, new business) and their product cards, from the planner core.
- Inputs come from `analytics/growthPlan.ts`; saved plans keep only the inputs changed by hand.
- State goals: see `docs/superpowers/specs/2026-12-30-state-targets-design.md`.
- New York: the permit covers Gut Zoomer New York only. Never plan growth there on other tests.

## Claude Code setup
| Item | Where | Notes |
|---|---|---|
| Skill `growth-review` | `.claude/skills/growth-review/` | Goals, targets, growth plans and gap analysis from our data |
| Skill `security-audit` | `.claude/skills/security-audit/` | Not committed yet: only on machines that installed it |
| Agents | none | No project agents are defined |
| Lint | `vw-rca-cube/biome.json` | Biome, recommended rules |
| Shared settings | `.claude/settings.json` | Not committed yet; nothing in the project depends on it |
| Personal settings and hooks | `.claude/settings.local.json` | Git-ignored |

## Where things are documented
Check these before working something out again. All are in `vw-rca-cube/`.

| Topic | Doc |
|---|---|
| Architecture | `README.md` |
| Production deploy | `DEPLOY_VERCEL_CONVEX.md` |
| Local and hosted dev copies | `LOCAL_DEV.md`, `HOSTING_THIRU_DEV.md` |
| Metric definitions (awaiting sign-off) | `METRIC_DEFINITIONS.md` |
| Cube model and rollups | `CUBE_MIGRATION.md`, `CUBE_ROLLUPS.md`, `cube/README.md` |
| Clinic lifecycle and flags | `CLINIC_LIFECYCLE.md` |
| Account manager logins (rep view only, limited to their reps; `engine/camGuard.ts` allows calls by name) | `CAM_LOGINS.md` |
| FZ scores: cross-sell target rules, deploy, validation | `cube/FZ_SCORES.md` |
| In-app tours | `USERTOUR.md` |
| Proposed, not built | `PROPOSAL_CUBE_FIRST_REFACTOR.md`, `PROPOSAL_DIGITALOCEAN_HOSTING.md` |

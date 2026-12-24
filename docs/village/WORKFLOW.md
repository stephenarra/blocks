# Village workflow

Village lives on `/village` as one local 24×24 village settlement rendered by [VillageHud.tsx](../../apps/web/src/village-engine/VillageHud.tsx) and the Three.js controller in [scene.ts](../../apps/web/src/village-engine/scene.ts).

Before editing:

1. Read [SINGLE_SIMULATION.md](SINGLE_SIMULATION.md) for the one-simulation architecture and current module homes.
2. Read [SIMULATOR.md](SIMULATOR.md) for the six layers (Place, Layout, Simulation, Runtime, Observation, Presentation).
3. Read [CONTRACT.md](CONTRACT.md) for the live sandbox, query flags, village v2 save, CLI/MCP commands, Studio IDs and retired routes.
4. Read [VILLAGE.md](../VILLAGE.md) for the current controls, simulation readouts and persistence.
5. Read [HERO_CRAFT.md](HERO_CRAFT.md) and [VISUAL_READ_CONTRACT.md](VISUAL_READ_CONTRACT.md) before touching buildings, props, critters, visual layers or `/village?studio=<id>`.
6. For in-flight work, read the relevant active plan: [PLAN_PROCEDURAL_CRAFT.md](PLAN_PROCEDURAL_CRAFT.md), [PLAN_BUILDING_EVOLUTION.md](PLAN_BUILDING_EVOLUTION.md), [PLAN_DECISION_LEGIBILITY.md](PLAN_DECISION_LEGIBILITY.md). Shipped delegate briefs live in [archive/plans/](archive/plans/).
7. Check [NEXT.md](NEXT.md) for current status and known debt. Agent notes live in [apps/web/src/village-engine/AGENTS.md](../../apps/web/src/village-engine/AGENTS.md) and [packages/core/src/village/AGENTS.md](../../packages/core/src/village/AGENTS.md).
8. For quality bar and periodic reviews: [ANTI_GOALS.md](ANTI_GOALS.md), [VERIFICATION_TIERS.md](VERIFICATION_TIERS.md), [DISCOVERY.md](DISCOVERY.md). Blocked or drift: [requests/](requests/README.md).

## Boundaries

- `/village` is one local 24×24 settlement. Shared rooms and public village visits are not implemented; `/village/<roomId>` redirects to `/village`. The Cloudflare worker's `inspect_village` / `apply_village_commands` are retired for the archived 20×20 shared-room `VillageCommand` surface and only return guidance; use the local CLI/MCP instead.
- Layer ownership (see [SIMULATOR.md](SIMULATOR.md)):
  - **Place**: `world.ts`, `layouts.ts` (single area registry), `starterPlacements.ts`, `villageEnvironment.ts`, `cliffsidePreset.ts`, `harborBendPreset.ts`, `placements.ts`, `save.ts`.
  - **Layout**: `environment.ts`, `place.ts`, `resolve.ts`, `placeLayout.ts`, `workSiteLayout.ts`, `nav.ts`, `cliffStairs.ts`, `cameraFocus.ts`.
  - **Simulation**: `packages/core/src/village/sim/` (exported through `live.ts` / `index.ts`).
  - **Runtime**: `runtime.ts` — the only command path from edits into core.
  - **Observation**: `observeVillageSim` in core, `view.ts`, `session.ts`, CLI/MCP inspect.
  - **Presentation**: `scene.ts`, `scenePlan.ts`, `VillageHud.tsx`, watercolor/critter layers and optional Studio.
- `apps/web/src/village-engine/` owns place/layout/runtime/observation plumbing and presentation; `packages/core/src/village/sim/` owns deterministic simulation outcomes. Core receives no map id, coordinates or DOM/Three.js imports.
- Presentation reads observation and layout; it must not step core, apply simulation commands, advance production, credit cargo, decide eligibility or invent recovery. Runtime is the only path from place edits into core: compile the edited place, send explicit environment deltas, step on the fixed 0.02 s clock, drain and acknowledge typed completions idempotently, and persist the edit timeline for replay.
- The retired Play/Sandbox storybook modules are removed; docs are archived under [archive/legacy-storybook](archive/legacy-storybook/). Retired classic simulation design notes are archived under [archive/worldsim](archive/worldsim/). Do not recreate `apps/web/src/components/village/`.
- Never ship per-frame allocations in render/update loops; every scene subsystem must expose and call `dispose()`. `scene.ts` exposes on-demand `inspect()` and dev-only `window.__villageInspect()`.
- Persistence uses `localStorage` through [save.ts](../../apps/web/src/village-engine/save.ts) with one canonical v2 key per layout (`blocks.village.v2`, plus layout suffix for Harbor Bend); legacy layer sibling keys migrate on load. The CLI/MCP use the same v2 JSON as files. Do not bump the save version without updating storage, tests and CONTRACT.md. Do not write retired classic saves.

## Agent workflow

For environmental factors, technologies, rules or social dynamics, follow [simulation authoring](SIMULATION_AUTHORING.md). Run `npm run village:sim-author -- <environment|technology|rule|social> <id>`. Implement the cause, resident response, consequence and recovery in village core (`packages/core/src/village/sim/`) and, when place/completion semantics change, the village runtime (`runtime.ts`). Verify with inspect, paired trace/ecosystem/community runs and a HUD-hidden live check.

For areas and starter places, follow [`MAP_AUTHORING.md`](MAP_AUTHORING.md): author a complete starter place payload, register one area in `layouts.ts` (`VILLAGE_AREAS`) with starter materializer, save slot and backdrop/dressing, materialize it once (new game or legacy load completion), then compile only the edited place. Layout/presentation read the place's placements and stored backdrop; core receives no area/layout id. High water remains visual unless a later explicit factor is added.

For building and style requests, follow the [authoring workflow](AUTHORING.md) and village-craft skill. Start with `npm run village:author -- building church` or `npm run village:author -- style winter`, substituting the requested id. Implement the result in `buildingRegistry.ts`, `buildings.ts` and the live village presentation, then verify it in the live village.

Headless proof without opening a browser:

```bash
npm run village -- inspect --seed 42 --json
npm run village -- step --seconds 10 --seed 42 --json
npm run village:trace -- --seed 42 --from 0 --to 200
npm run village:ecosystem -- --seed 42 --seconds 180
npm run village:community -- --seed 42 --layout all --json
npm run village -- studio-list
npm run village -- playtest --json
```

Community playtests are headless inspect goals, not live PNG milestones. Each goal has an id, spectator sentence, window description, pass predicate on existing inspect fields, and evidence keys. A run writes replay JSON under `.village-proof/playtests/` (inline v2 save plus tick window and evidence) so `npm run village -- inspect --file <replay.saveJson reserialized or save sidecar> --json` can resume the checked moment. Baseline goals: `settlement-fed`, `homes-occupied`, `community-active`, `crossings-open`, `ecosystem-projects` (`--goal all`).

Local stdio MCP (`node scripts/village-mcp.mjs`, registered as `blocks-village` in `.cursor/mcp.json`) exposes `village_inspect`, `village_apply`, `village_step`, `village_reset`, `village_playtest`, `village_screenshot`, `studio_list`. Hero Studio capture links accept `?studio=<id>&dusk=1&state=...&anim=...&prop=...&accessory=...`.

## Verification

See [VERIFICATION_TIERS.md](VERIFICATION_TIERS.md) for gate vs full commands. Default loop:

```bash
npm run check:village          # every change
npm run check:village:full     # release / after discovery or agent swarm
npm run check                  # whole repo
```

`npm run check:village` builds `@blocks/core`, runs core village tests, typechecks the web app, and runs the `village-engine` tests plus village asset budget/authoring tests, the simulation-author script test, `village:screenshot:test` (CLI/MCP parsing and MCP image assembly; no browser golden PNGs), and `village:playtest:test`. `check:village:full` adds baseline + legibility playtests and `village:community` / `village:ecosystem` headless runs. `npm run village:loop` adds `village inspect --json` and optional studio capture (`node scripts/village-capture.mjs`, skips when dev server/Playwright is unavailable). For visual or live-village changes, run [CRAFT_REVIEW.md](CRAFT_REVIEW.md): `npm run village -- screenshot` (HUD-hidden `gameplay` + `overview`; fail if dev server/Playwright is down), **open** those PNGs, and repeat at phone size (390×844) and desktop when craft changed. Pass `--file save.json` to resume a village v2 save; MCP `village_screenshot` captures the current session. Studio captures via `scripts/village-capture.mjs` or `/village?studio=<id>` are optional close-ups; do not add golden PNG comparisons to hermetic unit tests. Player-visible claims: [PLAYER_PROMISES.md](PLAYER_PROMISES.md).

### Performance, visual regression and stepping checks

`npm run village:perf -- --channel chrome --gpu --frames 150 --out .village-proof/perf-latest.json` drives the live scene matrix against the saved baseline and enforces configurable performance budgets. The harness is strict by default:

- Missing server, Playwright or Sharp, missing/empty captures, missing/empty baseline images, page errors and budget violations all fail with a non-zero exit. `--allow-skip` is the only explicit way to skip unavailable prerequisites.
- Default mode never writes the visual baseline in `.village-proof/perf-visual/baseline/`. Use `--create-visual-baseline` only to create a new baseline when none exists, or `--update-visual-baseline` to refresh an existing baseline intentionally. Never refresh references to make a regression pass.
- Budgets live in `scripts/village-perf.budgets.json` and can be changed with `--budget-file <path>` or `VILLAGE_PERF_BUDGET_FILE`. Required scenarios and per-scenario overrides are validated before the run; missing scenarios or metrics fail. `--no-visual` skips only the image comparison and still enforces budgets and page-error checks.
- The live scene and headless session share [`runtime.ts`](../../apps/web/src/village-engine/runtime.ts) on the one 0.02 s fixed step (`VILLAGE_FIXED_STEP_SECONDS`); the live frame timing comes from `scene.ts` / `perf.ts` and is exposed on demand as `window.__villageInspect().perf`. `session.test.ts`, `runtime.test.ts` and `perfBudget.test.ts` / `perfHarness.test.ts` cover deterministic replay, stepping parity, budget and strict-regression decisions hermetically.
- The perf matrix drives the live village HUD scenarios: default Cliffside Harbor gameplay overview, orbit, Overview focus, 4× and Pause. Visual captures compare `gameplay` and `overview`; renderer peaks evaluate per scenario across sampled frames and scene/post/update phase timings come from the recorder.
- `npm run village:visual-proof` (`scripts/village-visual-proof.mjs`) is the village live evidence proof: fresh default seed 42 cliffside-harbor place with village saves cleared, HUD-hidden screenshots, camera visibility/occlusion evidence and village-observable milestones (moving residents, a delivery, an open crossing), reading seed/layout/preset, residents, deliveries, bridgeOpen, renderer and visibility from village inspect. Missing inspect fields fail immediately instead of waiting for retired classic fields.

For live speed work, see the flag list in the `scripts/village-perf.mjs` header comment and read `scenario.perf` / `scenario.summary` in the output JSON. Use `npm run village:trace -- --seed 42 --from 0 --to 200` or `npm run village:ecosystem -- --seed 42 --seconds 180` for headless causal trials; they drive the same runtime and 0.02 s clock as the live scene. `--allow-skip` is only for explicitly opting out of an unavailable environment, never for accepting missing images, page errors or budget failures introduced by a change.

### Reproduce a building and style example

Use a direct village action array with the CLI. For example, paint a hill and place a cottage, or place a chapel through the village action vocabulary:

```bash
npm run village -- apply --seed 42 --file /tmp/church-actions.json --json
npm run village -- step --seed 42 --seconds 49 --json
```

Committed starter place snapshots (`fixtures/village/cliffside-harbor-seed-42.json`, `fixtures/village/harbor-bend-seed-42.json`) are used by the village tests; unit assertions for the intended layout and silhouettes live in `authoringMatrix.test.ts` and the village layout tests. Check the live mesh transitions and review the actual scene.

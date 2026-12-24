# One village simulation

`/village` is one local watercolor settlement. Residents carry goods, choose work, stake projects, and change the place. The village simulation is that village. The previous classic simulation, territory factions, harbor/garden work sites, the classic sandbox HUD and the Play/Sandbox storybook are retired; their docs are archived under [archive/legacy-storybook](archive/legacy-storybook/) and [archive/worldsim](archive/worldsim/).

Hero Studio remains optional at `/village?studio=<id>`. It inspects close-up assets. It does not run a second simulation.

## Product

Open `/village`. The living village runs one profile: settlement growth, landscape
memory (irrigation, trails, fallow beds) and emergent resident life (utility AI,
skills, micro-reactions). See [LIVING_VILLAGE.md](LIVING_VILLAGE.md).

| Flag | Meaning |
| --- | --- |
| `seed=<int>` | Deterministic seed. Default 42. |
| `layout=cliffside-harbor\|harbor-bend` | Starter place. Default `cliffside-harbor`. |
| `hud=0` / `hideHud=1` | Hide the HUD for watching. |
| `studio=<id>` | Hero Studio close-up harness. |

Legacy `ecosystem`, `landscape` and `emergent` query parameters are ignored.
Headless harnesses use `simProfile: 'logistics-only'` instead of `ecosystem=0`.

Plain `/village` opens this simulation.

Persistence uses the village v2 save (`blocks.village.v2`, plus layout suffix for Harbor Bend) through `save.ts`. `storage.ts` keeps the `SerializedVillage` v1 place snapshot helpers used inside that save, including explicit placements, copied backdrop/dressing and optional shortage metadata. The retired classic `blocks.village.v1` save is unused by the live page. High water remains visual only unless a later live factor is added.

## Six layers

The ownership split is enforced by the live modules; the file homes are current:

| Layer | Owns | Home |
| --- | --- | --- |
| Place | Editable 24×24 island, single area registry, starter materialization, stored backdrop, village v2 save | `world.ts`, `layouts.ts`, `starterPlacements.ts`, `villageEnvironment.ts`, `cliffsidePreset.ts`, `harborBendPreset.ts`, `placements.ts`, `save.ts` |
| Layout | Footprints, approaches, routes, bridge geometry, placement previews, compiled environment | `environment.ts`, `place.ts`, `placements.ts`, `layouts.ts`, `nav.ts`, `resolve.ts`, `placeLayout.ts`, `workSiteLayout.ts`, `cliffStairs.ts`, `cameraFocus.ts` |
| Simulation | Needs, decisions, claims, cargo, work, projects, census, trades, environment factors, land history, emergence | `packages/core/src/village/sim/` |
| Runtime | Fixed 0.02 s clock, commands, completions, replay | `runtime.ts` |
| Observation | Read-only snapshots and traces | `observeVillageSim`, `view.ts`, `session.ts`, CLI/MCP inspect |
| Presentation | Camera, watercolor layers, critter rigs, HUD | `scene.ts`, `scenePlan.ts`, `VillageHud.tsx`, `VillageSandbox.tsx` routing, shared craft modules |

Presentation never steps the simulation, credits cargo, or decides eligibility. Runtime is the only command path from edits into core. `VillageSandbox.tsx` only chooses between Studio (`?studio=`) and the village scene; plain `/village` never loads Studio modules.

## What stays

Shared watercolor craft and place tools:

- `kit.ts`, `textures.ts`, `sketchGeometry.ts`, `batch.ts`, `parts.ts`, `stateParts.ts`, `paint.ts`, `paintMarks.ts`, `postprocess.ts`, `atmosphere.ts`, `fabric.ts`, `fabricRenderer.ts`, `coastBackdrop.ts`, `cliffsideFeatures.ts`, `sea.ts`, `mood.ts`, `shadowProxy.ts`, `seasonVisuals.ts`, `lanternLights.ts`, `adaptiveQuality.ts`, `cameraFocus.ts`, `liveEvidence.ts`, `perf.ts`
- `buildings.ts`, `buildingRegistry.ts`, `halfTimberHouse.ts`, `resolve.ts`, `world.ts`, `layouts.ts`, `starterPlacements.ts`, `cliffsidePreset.ts`, `harborBendPreset.ts`, `villageEnvironment.ts`, `placeLayout.ts`, `workSiteLayout.ts`, `cliffStairs.ts`, `nav.ts`
- Critter rigs: `critterContract.ts`, `critters.ts`, `figurineCritter.ts`, `glbCritter.ts`, `critterMicro.ts`, `critterWorkshop.ts`, `heroCritter.ts` (Studio only)
- Hero Studio modules and `studioQuery.ts`: `studio.ts`, `studioAssets.ts`, `studioParams.ts`, `StudioShell.tsx`, `StudioWorkshopPanel.tsx`, `studioCrateExercise.ts`, `studioCrateProp.ts`, `studioCritterStage.ts`
- Village engine and core modules, including ecosystem, landscape, and emergence layers
- `visualContract.ts` and the live visual read contract while live signals remain registered

`buildingRegistry.ts` keeps building identity, placement/upgrade rules, lifecycle/season composition and attachments for watercolor meshes; live construction uses `liveBuilder` + `composeBuilding()`.

## What was retired

The previous classic simulation and sandbox have been removed from live code and core exports:

- **Core:** the old tile simulation, harbor/garden/social work-site and construction modules, territory, personalities, inspection/watch runners and benchmarks, notice-board repair fixture and equipment/affordance modules, plus their tests. `packages/core/src/village/live.ts` / `index.ts` now export only `./sim`.
- **Engine:** the classic Three.js controller, old `VillageSandbox` HUD controls (New game/cohort picker, What-If shocks, territory/notice-board readouts), classic session/runtime/stepper, sim-building realization/state mapping, critter life, audio, harbor/garden/repair/dock/stair construction layers, territory overlay and watch reports.
- **Scripts:** the old watch, report and benchmark commands plus classic proof scripts. Village trace/ecosystem/community/proof scripts are the live evidence tools; `npm run village` drives the village runtime.

The archived storybook modules and retired simulation design docs are not current guidance and must not be recreated. Retired design notes are kept for history under [archive/worldsim](archive/worldsim/).

## Agent surfaces

```bash
npm run village -- inspect --seed 42 --json
npm run village -- step --seconds 10 --seed 42 --json
npm run village:trace -- --seed 42 --from 0 --to 200
npm run village:ecosystem -- --seed 42 --seconds 180
npm run village:community -- --seed 42 --layout all --json
npm run check:village
```

CLI, MCP (`scripts/village-mcp.mjs`), `window.__villageInspect()`, and the live scene share one village runtime. Inspect returns seed, layout, layer flags, time/tick, census, walking residents, homes, sites, placements, stores/cargo ledger, deliveries, pending opportunities/projects and graph summary.

## Remaining work

The cleanup has landed; there is no remaining rename debt.

## Out of scope

- Rewriting watercolor craft or Hero Studio.
- Shared village rooms and public village visits.
- Adding back the retired classic rules or sandbox controls.

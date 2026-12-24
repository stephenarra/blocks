# Village simulator

`/village` is a deterministic village settlement with a watercolor presentation. Presentation, craft and tools sit on top of the simulation; they do not own outcomes. One self-contained simulation steps on one fixed clock, and the runtime is the only path from edits into core.

The retired Play/Sandbox storybook modules are gone, and the previous classic simulation has been removed from core. Hero Studio remains optional at `/village?studio=<id>`: it is a close-up inspection harness, not a layer or a second engine.

`/village` runs one `living` simulation profile with every capability enabled. Headless harnesses may select `simProfile: 'logistics-only'` (CLI `--ecosystem 0`) as a regression control arm; it is not exposed on the live page.

## Purpose

A spectator should be able to watch a deterministic settlement, understand cause and response with the HUD hidden, and change the place so the story changes. The simulator owns that story. The renderer makes it visible.

## Six layers

| Layer | Owns | Must not own | Home |
| --- | --- | --- | --- |
| **1. Place** | The editable island: 24×24 terrain, elevation/block heights, trees, stairs, explicit structure/crossing placements, stored backdrop/dressing, placement status and revision; one village v2 save. | Simulation outcomes, derived eligibility, hidden starter lookups, or renderer state. | `apps/web/src/village-engine/world.ts`, `layouts.ts` (single area registry), `starterPlacements.ts`, `villageEnvironment.ts`, `cliffsidePreset.ts`, `harborBendPreset.ts`, `placements.ts`, `save.ts` |
| **2. Layout** | Spatial facts derived from the edited place for runtime, observation, realization and presentation: canonical graph, bridge geometry and endpoints, work sites, garden plots, routes, cliffs/stairs, approaches, anchors and eligibility. | Outcome state, authored truth that ignores edits, or a hidden copy of the starter preset. Layout observes the place; it does not drive simulation state. | `apps/web/src/village-engine/environment.ts`, `place.ts`, `placements.ts`, `layouts.ts`, `resolve.ts`, `placeLayout.ts`, `workSiteLayout.ts`, `nav.ts`, `cliffStairs.ts`, `cameraFocus.ts` |
| **3. Simulation** | Deterministic outcomes on one fixed 0.02 s clock: needs, decisions, task claims, travel, cargo, stores, work, projects, completion effects, settlement/census, trades, environment factors, land history and emergence. | Coordinates, preset/map ids, rendering, DOM/Three.js, or place mutation. | `packages/core/src/village/sim/` (exported via `packages/core/src/village/live.ts` / `index.ts`) |
| **4. Runtime** | Fixed clock, environment snapshot/delta dispatch, command ordering, completion acknowledgement, save/replay and projection of accepted changes back to the editable place. It is the only command path from edits into core. | Deciding eligibility, work results or consumer/server policy. | `apps/web/src/village-engine/runtime.ts` |
| **5. Observation** | JSON-serializable read-only views of place + layout + simulation: `observeVillageSim`, session inspection, causal events and trace windows. | Mutation of outcomes. The renderer and CLI read the same snapshot. | `packages/core/src/village/sim/simulation.ts` (`observeVillageSim`), `apps/web/src/village-engine/view.ts`, `session.ts`, CLI/MCP inspect, `scripts/village-trace.ts` |
| **6. Presentation** | Three.js layers, HUD, camera, input and close-up Studio: reads observation and layout, then draws. May interpolate poses between simulation states. | Stepping simulation, applying commands, inventing production, deliveries, eligibility, tides or recovery. | `apps/web/src/village-engine/scene.ts`, `scenePlan.ts`, `VillageHud.tsx`, `VillageSandbox.tsx` routing, watercolor/critter layers and optional Studio modules |

Presentation never steps the simulation, credits cargo or decides eligibility. Runtime is the only command path from edits into core.

### 1. Place

The editable island. **Cliffside Harbor** (default seed 42) and **Harbor Bend** are complete starter places registered in `layouts.ts` (`VILLAGE_AREAS`), not separate engines: each materializes terrain, elevation, water, stairs, trees, explicit placements (bridges, cottages `home:x,z`, gardens `garden:x,z`, store `store:x,z`, docks `fishing:x,z`) with stored approach/facing, and a copied backdrop/dressing (`waterPresentation`, `gulls`, `shoreSpray`, `cliffProfile`, `cliffFaces`, `waterfalls`, `surfZones`) into the same mutable place. A starter place is used only when creating a new place or completing a legacy load once; after that, compilation, editing, rendering and save/reload read the edited place and never re-consult starter tables. `mapRegistry.ts` is retired; the generated classic island is a non-playable test fixture only.

Place state is persisted as a village v2 save (`VillageSaveV2`): the authoritative place snapshot plus the fixed-clock edit timeline and compatibility profile fields. There is one save slot per layout. See [CONTRACT.md](CONTRACT.md).

### 2. Layout

Layout derives every spatial fact from the edited place, not from a hidden copy of the starter: structures and upgrades via `buildingRegistry.ts` and `resolve.ts`, bridges and explicit access from `placements.ts` (rope versus stone from the placement variant), docks/gardens/homes/store sites from explicit placements, cliffs/stairs from `world.ts`/`cliffStairs.ts`/`nav.ts`, work sites from terrain, heights, water adjacency, placements and the resolved plan (`workSiteLayout.ts`), and presentation dressing from the backdrop stored on the place (`villageEnvironment.ts`).

**Layout reads the edited place for runtime, observation and presentation.** Removing a crossing, structure or access cell changes compiled graph routes, anchors and visual layout immediately. Layout owns coordinates; core simulation stays coordinate-free. The runtime compiles the edited place into one explicit environment snapshot/delta and sends it to core through `apply_environment`; the compiled layout is authoritative.

### 3. Simulation

Deterministic outcomes over one fixed clock in `packages/core/src/village/sim/`:

- residents: needs, perception of reachable sites, decisions, claims, carried cargo, travel, work, rest and causal events
- stores and cargo: one `Cargo` model with commitments, ledger conservation and deliveries
- work and produce: shared typed rules (`produce`, `store`, `project`, `repair_edge`) with no map/site-kind branches in the stepper
- projects and recovery: projects require observed demand, reserve real materials, use resident labor and enqueue typed pending completions; completion changes the place only when the runtime acknowledges it in a later environment delta
- capability-gated settlement, land history and resident life under the single
  `living` profile (settlement growth; fields/irrigation, worn trails and
  fallow beds; smart objects and utility-AI emergence). There are no
  player-facing layer toggles; `logistics-only` is a harness/CLI control arm.

Simulation owns staffing, work-site state and travel timing without reading place maps or asset ids. Site progression never banks missed time: a suspended/unstaffed capability freezes and resumes from its saved phase. There are no scripted stalls, synchronous repairs or clock-driven outcomes.

Inside the simulation module, three names separate concerns when reading idle behavior or traces:

| Name | Question it answers | Examples |
| --- | --- | --- |
| **Kernel** | Cargo, claims, travel, work progress, graph validity | Task FSM, route cost, deliveries, `apply_environment` ack |
| **Opportunity** | What the world offers residents right now | Rules → advertisements, project demand, logistics duty bonuses, utility arena proposals |
| **Policy** | Settlement-wide gates and macros | Census, trades, population caps, civic tiers — not per-resident “AI” |

Emergent micro (utility AI, worn trails, reactions) lives under **opportunity** and **kernel**; town-scale growth stays **policy**. Decision traces and legibility playtests document opportunity winners; see [PLAN_DECISION_LEGIBILITY.md](PLAN_DECISION_LEGIBILITY.md).

### 4. Runtime

`runtime.ts` is the one authoritative command path:

1. load or edit the place (starter place or a player action such as place/demolish/paint/undo/redo);
2. compile the edited place into the canonical village environment snapshot/delta;
3. dispatch explicit `apply_environment` deltas to core;
4. step core on the fixed 0.02 s clock (`VILLAGE_FIXED_STEP_SECONDS`);
5. drain typed pending completions at step boundaries and apply accepted changes to the place idempotently, then acknowledge them with the next environment delta;
6. observe (`getObservation` / `observeVillageSim`) and persist the place + edit timeline for replay.

The runtime never polls passability, guesses bridge endpoints, elects a hidden primary crossing or mutates core behind core's command boundary. Headless sessions use the exact same runtime as the live scene; only input, camera, frame pacing and drawing differ.

### 5. Observation

JSON-serializable views of place, layout and simulation: live observation (`observeVillageSim`), session inspection (`VillageSession.inspect()`), short causal trace windows (`--from`/`--to` ticks) and paired experiment reports (`src/village/sim/harness.ts`, slice helpers).

Observation never mutates outcomes. The renderer and CLI read the same observation shape. Event IDs are deterministic and causal (`evt:<tick>:<withinTickSeq>`), and short windows can follow `causeId` chains. Core keeps a bounded retained event window; the harness and trace collector opt in to a full collection.

### 6. Presentation

Three.js layers, HUD, camera, input and optional Hero Studio. A presentation layer reads observation and layout, then draws; it may interpolate resident positions between simulation states and animate carried props, but it cannot invent production, deliveries, eligibility or recovery.

`scene.ts` is the live controller and disposal owner. `scenePlan.ts` resolves visual placement/bridge/trail/channel/fallow/layout plans from the compiled place and observation. `view.ts` projects core observation into the renderer's resident/site/graph view without mutating core. `VillageHud.tsx` is the React HUD shell; `VillageSandbox.tsx` only routes Studio versus the live scene.

Hero Studio at `/village?studio=<id>` is an optional presentation harness: it reuses authored assets and animation input but is not loaded on plain `/village` and owns no simulation outcome.

## Runtime loop

```text
load or edit place (starter place or player edit)
  -> derive layout and compile one environment snapshot/delta
  -> dispatch explicit apply_environment deltas into core
  -> step core on the single 0.02 s fixed clock
  -> drain typed completions and acknowledge them in the next place delta
  -> observe
  -> present
```

Headless session and live scene run this loop through the same `runtime.ts`. The scene adds input, camera, frame pacing and drawing; the session adds synchronous action batches and file serialization. The live page batches fixed steps in a Web Worker by default (village Menu → Settings → Background simulation; `NEXT_PUBLIC_VILLAGE_SIM_WORKER=0` forces main thread). Completion drain and place edits remain on the main thread.

## Design contracts

- **One simulation.** Every village state runs the same deterministic rules (needs, cargo, work, projects, settlement growth, environment, land history, emergence). There is no map-selected engine mode and no second simulation pass in the scene. Live `/village` always runs the `living` profile.
- **One time model.** Durations, cooldowns, growth and work use simulated seconds or `dt`; fixed ticks are identifiers/ordering only. Work does not bank missed time.
- **One 0.02 s clock.** Scene, session, CLI, MCP, trace and ecosystem runs all step `VILLAGE_FIXED_STEP_SECONDS`.
- **Runtime is the command path.** Place edits reach core only as explicit `apply_environment` deltas through `runtime.ts`, with completion acknowledgement and deterministic replay.
- **One place authority.** Structures/crossings exist because explicit placement records exist, validated by the shared environment resolver. There is no hidden preset styling or endpoint guessing.
- **Presentation reads observation.** `scene.ts`, `view.ts` and the HUD never mutate simulation state or decide outcomes.
- **Capabilities are profile-scoped and saved.** `/village` runs the `living` profile with settlement, landscape, community and resident life enabled; there are no player layer toggles. Headless harnesses may use `simProfile: 'logistics-only'` as a regression control arm; CLI `--ecosystem 0` selects the same profile. One village v2 save slot per layout replays unchanged.

## Known limits and optional follow-ups

- Watercolor craft and Hero Studio are intentionally preserved. New live behavior belongs in the village core/runtime/presentation path, not on Studio-only paths. High water remains a visual season treatment only unless a later explicit live factor is introduced; no high-water simulation is added by area/layout identity.
- Headless reports certify geometry, state and event timing; viewer comprehension, physical phone frame pacing and visual legibility still need live review.

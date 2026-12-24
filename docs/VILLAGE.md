# Village · The living island

Open [/village](http://localhost:3000/village). It is one local 24×24 watercolor settlement rendered in Three.js by [village-engine](../apps/web/src/village-engine/). There are no shared rooms or public village visits; retired `/village/<roomId>` links redirect to `/village`. The retired storybook Play implementation and the previous classic sandbox are archived under [village/archive](village/archive/) and are not part of the live page.

The default place is **Cliffside Harbor** (seed 42) on the single **living village** profile (settlement growth, landscape memory and emergent resident life are always on). A second authored layout, **Harbor Bend**, moves the crossing, work sites and detours on the same coast. Both are editable starter places compiled into one simulation; a layout name never selects a different engine. See [village/LIVING_VILLAGE.md](village/LIVING_VILLAGE.md).

## The settlement simulation

The village simulation in `packages/core/src/village/sim/` owns outcomes. The runtime in `runtime.ts` is the only path from your edits into core, and the scene reads its observation to draw residents, buildings, cargo, trails and projects.

- **Residents and census.** A small founding cohort lives on the island. Each resident has a home, needs, a carried load, a current task and a visible position. The HUD reports the census population, walking residents and how many are carrying goods. Homes show capacity and occupants; newcomers settle when housing and sustained accessible food allow it, and can depart after a prolonged shortage.
- **Work, goods and deliveries.** Residents choose reachable work, carry food or materials between stores and work sites, eat from stores, rest at home and trade tasks with neighbors when a handoff is genuinely faster. Deliveries and the cargo ledger are tracked by the simulation, not by animation.
- **Trades and growth.** When a shortage or recurring burden appears, the settlement can organize a project: a workshop, bakery, boathouse, mill, smokehouse or kiln, a new home or shared-housing upgrade, a garden, or a repaired crossing. Trades unlock through those completed buildings and change what residents can produce. Later civic tiers add milling, curing and kilning once the earlier trades and population support them.
- **Projects and crossings.** Proposed projects appear as stakes, cloth markers and material trips before they are built. Residents reserve and carry real materials, work in stages and complete the structure once. A damaged crossing closes its route immediately; residents wait, reroute through an available detour, or organize a repair. Finishing the repair reopens the crossing without retroactive production or duplicate credits.
- **A landscape changed by life.** Repeated journeys wear visible trails. Tended gardens can go fallow when work shifts elsewhere, and later watering, channels and irrigation can revive or replace them. These reads follow real resident activity and layout.

URL flags for the live page:

| Flag | Meaning |
| --- | --- |
| `seed=<int>` | Deterministic seed (default `42`). |
| `layout=cliffside-harbor\|harbor-bend` | Starter place (default `cliffside-harbor`). |
| `hud=0` or `hideHud=1` | Hide the HUD for watching; a tap/pointer reveals a Show HUD chip, and `H` restores it. |
| `studio=<id>` | Optional Hero Studio harness instead of the island scene. |

Legacy `ecosystem`, `landscape` and `emergent` query parameters are **ignored** on `/village`. Headless CLI/MCP may pass `--ecosystem 0` to run the `logistics-only` regression profile instead.

## Controls

`/village` uses a field-journal watercolor HUD: **Almanac** and menu on the top-left, **Time** and **View** on the top-right, and a two-tier bottom dock (category tray + tabs). A short hint sits above the dock. Touch can do everything a mouse can.

- **Almanac (top-left):** layout name, villagers, hauling, deliveries and the current project; opens the **Village ledger** (popover on desktop, drawer on phone) with census, walking count, trades, seed and layout. **Menu (☰):** **New game** clears the layout save slot and reloads; **Switch map** picks **Cliffside Harbor** or **Harbor Bend**; **Settings** toggles optional **simulation worker** batching; **Focus camera: Overview** frames the whole island; **Hide HUD** (or **H**) hides the chrome. While hidden, a tap reveals **Show HUD** (`?hud=0` stays clean until real input).
- **Time (top-right):** clock (`m:ss`), **Pause**, **1×**, **2×**, **4×** (**Space** toggles pause). **Undo** and **Redo** sit with the clock.
- **View (top-right):** **Overview** focus and **Hide HUD** (same restore behavior as the menu).
- **Dock (bottom):** category tabs **Look · Homes · Paths · Land · Clear**; the active category’s tray sits above the tabs. Each category remembers its last tool. Tap the active tool again to return to **Look** with nothing armed.
  - **Homes:** **Cottage**, **Garden**, **Store**, **Dock**, plus trade buildings (**Workshop**, **Bakery**, **Boathouse**, **Mill**, **Smokehouse**, **Kiln**) as placement rules unlock.
  - **Paths:** **Road**, **Wall**, **Crossing**.
  - **Land:** **Meadow**, **Hill**, **Water**.
  - **Clear:** demolish structures, damage/clear crossings or lower raised blocks; right-click shortcuts still apply when **Clear** is armed.
  - **Look** is the default: drag to orbit, pinch/scroll to zoom, two-finger drag to pan.
- **Camera:** one-finger drag (or mouse left-drag) orbits, pinch or scroll zooms, and two-finger drag, middle-drag, right-drag or Shift-drag pans.

Progress saves automatically to `localStorage`: one canonical key per layout (`blocks.village.v2`, Harbor Bend uses `blocks.village.v2.harbor-bend`). Older layer-specific sibling keys are read once for migration, then writes use the canonical slot. v3 saves persist the place, full simulation state (`sim`), simulation clock and edit replay log; reload restores residents, census, cargo and projects from `sim` when the environment fingerprint still matches. Older v2 saves without `sim` only restore place and clock. Starter materialization runs once on new game/legacy load completion; after that explicit placements are authoritative. High water stays a visual season treatment only unless a later live factor is added. The retired `blocks.village.v1` classic save is not read or written by the live page.

## World and simulation layers

The live architecture uses six layers documented in [village/SIMULATOR.md](village/SIMULATOR.md):

1. **Place** — editable 24×24 terrain, elevation, trees, stored backdrop and explicit placements in `world.ts`, one area registry in `layouts.ts`, starter materialization in `starterPlacements.ts`, authored data in `cliffsidePreset.ts`/`harborBendPreset.ts` and the village v2 save in `save.ts`.
2. **Layout** — compiled routes, bridge geometry, work sites, approaches, anchors and eligibility in `environment.ts`, `place.ts`, `placements.ts`, `layouts.ts`, `resolve.ts`, `placeLayout.ts`, `workSiteLayout.ts` and `nav.ts`.
3. **Simulation** — deterministic needs, claims, cargo, work, projects, census, trades, environment factors, land history and emergence in `packages/core/src/village/sim/`.
4. **Runtime** — `runtime.ts` owns the fixed 0.02 s clock, place edits, environment deltas, completion acknowledgement and replay. It is the only command path from edits into core.
5. **Observation** — read-only snapshots and traces through `observeVillageSim`, `view.ts`, `session.ts`, the CLI and MCP inspect output.
6. **Presentation** — `scene.ts`, `VillageHud.tsx`, `VillageSandbox.tsx` routing, watercolor layers and critter rigs. Presentation reads observation and layout; it never steps the simulation, credits cargo or decides eligibility.

Supporting engine modules in `apps/web/src/village-engine/`:

- `runtime.ts`, `scene.ts`, `VillageHud.tsx`, `session.ts` — runtime, controller, HUD and headless session
- `place.ts`, `environment.ts`, `placements.ts`, `layouts.ts`, `view.ts`, `scenePlan.ts`, `movement.ts`, `save.ts` — village place, layout, observation projection and persistence
- `world.ts`, `layouts.ts`, `starterPlacements.ts`, `villageEnvironment.ts`, `resolve.ts`, `placeLayout.ts`, `workSiteLayout.ts`, `nav.ts` — editable place, single area registry, starter materialization and shared layout
- `buildings.ts`, `buildingRegistry.ts`, `halfTimberHouse.ts`, `parts.ts`, `stateParts.ts`, `kit.ts`, `textures.ts`, `sketchGeometry.ts`, `batch.ts` — watercolor architecture and batching
- `critterContract.ts`, `critters.ts`, `figurineCritter.ts`, `glbCritter.ts`, `critterMicro.ts`, `critterWorkshop.ts`, `lanternLights.ts`, `heroCritter.ts` (Studio) — woodland residents
- `fabric.ts`, `fabricRenderer.ts`, `coastBackdrop.ts`, `cliffsideFeatures.ts`, `sea.ts`, `seasonVisuals.ts`, `atmosphere.ts`, `postprocess.ts`, `paint.ts`, `paintMarks.ts`, `mood.ts`, `shadowProxy.ts` — ground, coast, seasonal and watercolor rendering
- `studio.ts`, `studioAssets.ts`, `studioParams.ts`, `studioQuery.ts`, `StudioShell.tsx`, `StudioWorkshopPanel.tsx`, `studioCrateExercise.ts`, `studioCrateProp.ts`, `studioCritterStage.ts` — optional Hero Studio harness

## Hero Studio

Hero Studio is optional close-up inspection at `/village?studio=<id>`, separate from the live island. Plain `/village` remains Studio-free.

Try the [crate exercise](http://localhost:3000/village?studio=rabbit&exercise=crate). Open **Animation workshop** to replay the sequence or drag the timeline. Pause at the bent grip, follow the turn and watch the resident step away from the grounded crate. Switch to the badger while paused to compare the same pose across species.

Open the [rabbit](http://localhost:3000/village?studio=rabbit) or [badger](http://localhost:3000/village?studio=badger) and expand **Animation workshop**. Choose a load, adjust weight and lift, then pause a walking pose to compare gaze, gesture and foot contact.

Open `/village?studio=<id>` to inspect one authored asset up close with orbit/zoom and Day/Dusk. Assets are registered in [studio.ts](../apps/web/src/village-engine/studio.ts): `cottage`, `rabbit`, `badger`, `fox`, `mouse`, `otter`. Buildings expose Complete, Building, Ruined and Burning states; critters expose animation, prop and accessory controls. Capture-friendly query params: `dusk=1`, `state=complete|building|ruined|burning`, `anim=idle|walk|carry|chat|celebrate|harvest`, `prop=basket|lantern|timber|none`, `accessory=sunhat|spectacles|satchel|none` (invalid values fall back to defaults). GLB ids and byte sizes are listed in [`apps/web/public/models/village/hero/manifest.json`](../apps/web/public/models/village/hero/manifest.json), regenerated with `node scripts/village-asset-manifest.mjs`.

## Agent surfaces

- `npm run village -- inspect [--seed N] [--layout cliffside-harbor|harbor-bend] [--ecosystem 0|1] [--file save.json] [--json]` — headless village inspection (default **living** profile; `--ecosystem 0` selects `logistics-only`). Census, residents, homes, sites, stores, cargo ledger, deliveries, placements, pending opportunities/projects and graph summary. Also `apply`, `step`, `reset`, `studio-list`, `playtest`, `screenshot`.
- `npm run village -- playtest [--goal ID|all] [--seconds N] [--seed N] [--file save.json] [--out dir] [--json]` — headless community playtest over inspect (default 90 s window on seed 42); writes per-goal replay JSON under `.village-proof/playtests/` with embedded v2 save and evidence. `--replay <file>` reloads that save and re-checks the recorded goal.
- `npm run village -- screenshot [--views gameplay,overview] [--seed N] [--layout ...] [--file save.json] [--width N] [--height N] [--json]` — strict HUD-hidden live `/village` PNGs under `.village-proof/live-screenshots/` (requires dev server + Playwright). `--file` resumes a village v2 save.
- `npm run village -- apply --file actions.json [--seed N] [--out save.json] [--json]` — apply village actions (`place_structure`, `place_bridge`, `demolish`, `damage_bridge`, `paint_terrain`, `undo`, `redo`, `step`). Saves are village v2 JSON.
- `node scripts/village-mcp.mjs` — local stdio MCP server (`village_inspect`, `village_apply`, `village_step`, `village_reset`, `village_playtest`, `village_screenshot`, `studio_list`), registered in `.cursor/mcp.json`. `village_playtest` runs community goals on the current session; `village_screenshot` captures the current MCP session and returns inline PNG `image` content for agents.
- `npm run village:trace -- --seed 42 --from 0 --to 200` — short causal event window from the same runtime.
- `npm run village:ecosystem -- --seed 42 --seconds 180` — paired ecosystem report; add `--layout harbor-bend`, `--place store --cell x,z --at seconds` or `--landscape`.
- `npm run village:community -- --seed 42 --layout all --json` — matched community-store comparison.
- `npm run village:sim-author -- <environment|technology|rule|social> <id>` — deterministic simulation authoring brief.
- Development builds expose `window.__villageInspect()` on `/village`.
- `npm run village:perf` — strict browser performance budgets, frame/timing report for the live village scenarios (gameplay, orbit, overview, 4×, pause) and visual regression (`gameplay`, `overview`) against `.village-proof/perf-visual/baseline` (explicit `--create-visual-baseline` / `--update-visual-baseline`; budgets in `scripts/village-perf.budgets.json`). Missing dependencies and page errors fail unless `--allow-skip` is explicit.
- `npm run village:visual-proof` — live village visual evidence proof (default views `gameplay` and `overview`; moving-resident, delivery and open-crossing milestones) with HUD-hidden screenshots, camera visibility/occlusion and village inspect fields (seed, layout, preset, residents, deliveries, bridgeOpen, renderer, visibility).
- `node scripts/village-capture.mjs` — optional Studio screenshots to `.village-proof/`; exits 0 if the dev server or Playwright is unavailable.
- See [CONTRACT.md](village/CONTRACT.md) for schemas, query flags, persistence and CLI/MCP details.

## Visual direction

The visual language is a hand-painted watercolor storybook: warm paper, sepia ink edges, sunlit plaster/timber/terracotta, soft ground washes and critters with carried props. [HERO_CRAFT.md](village/HERO_CRAFT.md) documents the shared material kit, modular building parts, batching, lifecycle states and hero craft iteration loop. [docs/art-direction/README.md](art-direction/README.md) holds the reference painting, pigment atlas and concept sheets; authored village GLBs live under `apps/web/public/models/village/hero/`.

## Verification

```bash
npm run check:village       # gate on every village change
npm run check:village:full    # gate + playtests + community + ecosystem (release)
npm run check                 # typecheck + lint + unit tests across all workspaces
npm run village -- inspect --seed 42 --json
npm run village -- playtest --json
npm run village -- step --seconds 10 --seed 42 --json
npm run village:trace -- --seed 42 --from 0 --to 200
npm run village:ecosystem -- --seed 42 --seconds 180
npm run village:loop          # check:village + inspect + optional capture
```

Quality bar, discovery rounds and player-promise tests: [village/VERIFICATION_TIERS.md](village/VERIFICATION_TIERS.md), [village/DISCOVERY.md](village/DISCOVERY.md), [village/PLAYER_PROMISES.md](village/PLAYER_PROMISES.md).

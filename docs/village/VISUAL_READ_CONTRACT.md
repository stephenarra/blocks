# Village Sim → Visual Read Contract

The live `/village` renderer communicates village simulation state through a
small set of shared visual layers instead of per-feature props or meshes. This
contract is grounded in the live modules — [`scene.ts`](../../apps/web/src/village-engine/scene.ts),
[`scenePlan.ts`](../../apps/web/src/village-engine/scenePlan.ts),
[`view.ts`](../../apps/web/src/village-engine/view.ts),
[`buildings.ts`](../../apps/web/src/village-engine/buildings.ts),
[`stateParts.ts`](../../apps/web/src/village-engine/stateParts.ts),
[`seasonVisuals.ts`](../../apps/web/src/village-engine/seasonVisuals.ts),
[`atmosphere.ts`](../../apps/web/src/village-engine/atmosphere.ts),
[`paint.ts`](../../apps/web/src/village-engine/paint.ts) and
[`critters.ts`](../../apps/web/src/village-engine/critters.ts) — and is typed in
[`visualContract.ts`](../../apps/web/src/village-engine/visualContract.ts).
Every new simulation signal, GLB or rebuild path must plug in here first.
Simulation outcomes come from the village core (`packages/core/src/village/sim/`);
the scene reads observation and layout only.

## 1. The 4-Layer Architecture

1. **Lean Authored Hero Kit** (`hero-kit`)
   - Neutral, budget-checked hero silhouettes (buildings, critters) built from
     the shared `VillageMaterialKit` and sketch-geometry parts.
   - No baked wear, season, settlement or shortage identity in the asset itself;
     those live in sockets, shaders or overlays so one kit serves every state.
   - Authored GLBs (`apps/web/public/models/village/hero/`) stay LOD/lightweight
     in the live village and are size/triangle checked by
     `src/test/villageAssetBudget.test.ts` + `manifest.json`.

2. **Modular Sockets** (`modular-socket`)
   - Discrete, state-keyed swaps composed from reusable parts: lifecycle states
     (`blueprint`, `building`, `complete`, `burning`, `ruined`), scaffolding,
     rubble, fire overlays, placed settlement/trade structures, project stakes
     and staged material stones, and crossing deck/post markers.
   - Always batched or instanced: `mergeStaticGroup` / `mergeOwned` collapse
     static sockets into one draw per shared material; animated subtrees are
     marked `userData.dynamic = true`. Rebuilds happen only on discrete state
     transitions, never every frame and never for continuous sim numbers.

3. **Shader-Driven "Living Paint"** (`living-paint`)
   - Continuous 0..1 simulation numbers feed shader uniforms or vertex colors
     through shared materials: `computeLivingPaintParams(input, out?)` turns
     `wear`, internal paint-warmth/ink-pressure scalars (`prosperity`, `tension`),
     `moisture` and `cold` into `saturation`, `contrast`, `mossAmount`,
     `frostAmount`, `windowWarmth`, `eavesDarken` and `inkWeight`, and
     `resolveLivingPaintEffects()` maps them to neutral reference deltas. The two
     internal scalars are implementation details of the shared shader; they are
     not contracted village reads.
   - Hard budget: **0 extra draw calls, 0 geometry rebuilds**, no new textures
     per building, and no per-frame object allocations (pass a reusable `out`
     object in hot loops). Deterministic, clamped, smooth mappings only.

4. **Macro Read** (`ground-overlay`, `dynamic-motion`, `critter-prop`)
   - Ground overlays: observed land-history desire trails, fallow beds,
     irrigation channels/works, high-water/seasonal dressing and river/sea wash
     tint.
   - Dynamic motion: wind, water flow, seasonal sway, resident walking/working/
     waiting/resting and shore water motion driven by existing uniform/transform
     updates.
   - Critter props and resident reads: carried cargo loads, water pails,
     work/offer/accept/plant gestures and grounded rest plus HUD status for
     census, trades, deliveries and seed-derived shortage.

## 2. Sim → Visual Read Table

| Signal | Primary Read | Secondary Flourish | Layer | Status | Cost Budget |
| --- | --- | --- | --- | --- | --- |
| `settlementTrade` | Placed settlement and trade structures (cottages and longhouse upgrades, workshops, bakeries, boathouses, mills, smokehouses and kilns) draw from the compiled village place; HUD trade labels derive from the same placements. | Workshop benches, bakery ovens, boathouse racks, mill masts/sails, smokehouse chimneys and kiln mouths distinguish each trade silhouette once placed. | `modular-socket` | `live` | One shared `VillageMaterialKit` and merged static geometry per placed structure inside `village-settlement`; rebuilds only when place placements change; 0 per-frame allocations. |
| `residentCargo` | Observed residents render carried cargo as rig loads (bread/basket, timber, lantern) or a water pail, with offer/accept/plant/tug/water gestures while working, waiting, watering or delivering. Produce-site work (gardens, groves, berry groves and fishing) plays the embedded Mixamo harvest digging/planting clip for every species rig. | Carried cargo label/amount stay visible in inspection; watering trips stoop to pour at the water source and return with a full pail. | `critter-prop` | `live` | Reuse one resident rig per observed resident with shared pail geometry/material; update load/gesture/pail visibility in place; 0 per-frame allocations and no fixed cast. |
| `projectWork` | Observed non-crossing projects render proposal stakes, supporter stones, a claim stone and a cloth ribbon, then swap to staged material stones as building progress advances. | Cancelled or completed opportunities remove their marker geometry; crossing proposals reuse the crossing deck/post marker path instead. | `modular-socket` | `live` | Pooled shared marker geometry/materials in `village-opportunities`; per-site marker groups rebuild only on stage/type transitions with 0 per-frame allocations in update(). |
| `crossingState` | Compiled crossings render as rope or stone bridge placements with their yaw and span; crossing opportunity markers stage their deck and end posts with observed project progress, and open versus damaged crossings drive passability status and hover reads. | Damaged crossings remain inspectable in the scene and are repaired only by an observed project; deliberately demolished crossings disappear from the compiled plan. | `modular-socket` | `live` | One compiled building per crossing via the shared bridge builder plus pooled crossing opportunity deck/posts; status changes rebuild only on environment revision; 0 per-frame allocations. |
| `homesCensus` | Observed resident rigs appear only for actual core residents, walk, work, wait and rest with occupancy purpose and home flag, and the HUD reports census population, resident count and deliveries. | Residents rest at home nodes and fill work/service slots from observed tasks; there is no placeholder cast. | `dynamic-motion` | `live` | One rig per observed resident from the shared critter factory; HUD status updates at 250 ms cadence; 0 per-frame allocations and no fixed cast. |
| `fallow` | Observed fallow garden beds render as dark soil patches with sparse weed tufts in the landscape layer, and clear when land history drops the fallow entry. | Fallow patches reuse pooled instanced disc/tuft geometry and deterministic hash placement; no field appears without a resolved fallow entry. | `ground-overlay` | `live` | 1 instanced patch mesh + 1 instanced tuft mesh (shared geometry/materials) updated in place; 0 per-frame allocations. |
| `irrigation` | Tracked and placed channels render excavated earth strips and wet water strips while irrigation works show active channel work; watering residents carry pails and pour at the water source. | Dry or blocked channels omit water strips; channel work sites appear only while a real project is active and clear on cancellation or completion. | `ground-overlay` | `live` | Pooled ribbon strip meshes (earth/water) and 1 shared pail per resident; transforms/colors update in place with 0 per-frame allocations. |
| `wear` | Weathered building overlays (chipped edges/rubble, creeping moss/ivy, wildflower tufts) and living-paint saturation/eaves follow deterministic cell wear, scorch and overgrowth. | Post-fire soot patches and overgrowth follow scorch/overgrowth; clean buildings carry no soot meshes. | `living-paint` | `live` | 0 extra draws; shared living-paint uniforms/ink/window factors update in place; wear dressing stays ≤ 1 batched group per building and only rebuilds when wear deltas exceed 0.04. |
| `season` | Seasonal retint of terrain, water and foliage plus seasonal dressing (bloom wildflowers, high-water bank sheen/reeds and winter frost drifts/bare twigs) across bloom, high water and winter. | Water flow speed, sway and wind scale ease with season weights; transitions keep bloom neutral and weights normalized. | `living-paint` | `live` | 0 extra draws; existing terrain/water materials and ≤ 3 merged seasonal dressing groups per material update in place; 0 per-frame allocations. |
| `highWater` | High-water season deepens water tint and opacity, adds wet sheen streaks on bank lips and extra reed tufts while walls, rises and doorsteps stay dry. | High-water sheen and reeds ease in from season weights and disappear at bloom or winter; water flow speeds up and seasonal reeds thicken. | `ground-overlay` | `live` | One merged seasonal high-water batch per shared material inside `season-high-water-dressing`; shared materials, 0 extra textures, 0 per-frame allocations. |
| `trade/traffic` | Observed land-history desire trails render as ribbons progressing from trampled earth to footpath to lane as edge wear rises; trails over roads, water and bridges are dropped. | Trail ribbon fade and width follow observed wear; residents carrying goods walk and rest along the same places. | `ground-overlay` | `live` | 1 pooled ribbon mesh and shared material with fixed-capacity attributes updated in place; ≤ 1 draw; 0 per-frame allocations. |
| `shortage` | Seed-derived Cliffside Harbor shortages surface as a short HUD status label; stores and cargo totals stay in observation and inspect. | The shortage label updates on the 250 ms HUD cadence beside census, trades and deliveries. | `ground-overlay` | `partial` | 0 draws; reuses the existing HUD status row with no per-frame work beyond status cadence. |
| `decisionTrace` | Observed `lastDecisionTrace.chosenReasonCode` drives a short HUD “Now” activity headline beside settlement work labels. | CLI inspect, session legibility snapshots and playtest goals read the same core fields. | `ground-overlay` | `live` | 0 draws; 250 ms HUD status cadence only. |
| `lifecycle` | Discrete silhouette swaps: blueprint stakes → scaffolding → complete structure → burning flames → ruined rubble and overgrowth with the standing body hidden. | Fire glow and smoke puffs, construction progress, and sketchy strength threshold at 0.45. | `modular-socket` | `live` | 1 batched static group per building (≤ 12 draws after mergeStaticGroup/mergeOwned); dynamic fire overlays marked userData.dynamic; rebuilds only on discrete state changes. |
| `housingTier` | Resolved cottage housingTier from placement upgrade drives the shared half-timber house silhouette: cottage stays single storey, lodge adds the hero jettied upper timber storey with dormer, laundry and chimney smoke, and longhouse widens the body and adds a second chimney. | Tier changes rebuild only that building's composed base through composeBuilding and re-bake its shared material bucket; overlays and living paint stay intact. | `modular-socket` | `live` | 0 extra draws; housing tiers reuse the shared halfTimberHouse materials and the existing static bucket merge, rebuilding only on discrete tier/kind/lifecycle changes with 0 textures and 0 per-frame allocations. |
| `structureKind` | Civic trade placements resolve to explicit structureKind and presentation BuildingKind entries (workshop, bakery, boathouse, mill, smokehouse, kiln) that build through registry live builders in meshLayer instead of settlement sketch boxes. | Open workshop bay with tool board and lumber rack, boat slip with oars and net rack, squat mill tower with turning waterwheel, long low smokehouse with vent smoke and round kiln with stoked mouth distinguish each trade silhouette. | `modular-socket` | `live` | One shared VillageMaterialKit and merged static geometry per placed structure inside village-buildings; dynamic smoke/wheel subtrees marked userData.dynamic; 0 new textures and 0 per-frame allocations. |
| `tradeTier` | Resolved tradeTier from a trade placement drives the bakery ladder silhouette: tier 1 bread stand (open timber counter, cloth awning, loaves), tier 2 brick-and-mortar bakery (masonry shell, roof, oven chimney, smoke), tier 3 chimney-and-shopfront food shop (taller chimney, glazed display window, awning, menu board and outdoor bench). | Community evidence and completed use unlock each next tier as an upgrade project on the same placement id; mesh rebuilds only when the tier changes, keeping smoke, laundry and living paint continuous. | `modular-socket` | `live` | 0 extra draws beyond tier sockets in the existing liveBakery builder; tier attachments reuse shared kit materials and static bucket merging, rebuilding only on discrete tier changes with 0 new textures and 0 per-frame allocations. |

Layer vocabulary and statuses are typed as `VisualLayer` and `VisualStatus`
in [`visualContract.ts`](../../apps/web/src/village-engine/visualContract.ts);
`SIM_VISUAL_SIGNALS` holds the same rows for code and tests, and
`VISUAL_SIGNAL_BINDINGS` maps each contracted signal to its renderer modules,
scene-graph runtime node families and test files.

## 2.1 Live resolution, rendering and coverage validation

[`visualContract.ts`](../../apps/web/src/village-engine/visualContract.ts) is not just metadata:

- **Bindings.** `VISUAL_SIGNAL_BINDINGS` maps every contracted signal to its owning layer, renderer modules, runtime node families and test files. `validateVisualContractCoverage()` fails on missing/duplicate signals, layer mismatches or incomplete bindings; `validateVisualContractDocumentation()` keeps this document's table in lockstep with the typed contract.
- **Observation read.** `scene.ts` reads the runtime observation (projected through `view.ts` / `scenePlan.ts`) and layout, then maps lifecycle, season, wear, trails, channels, fallow, project/crossing markers, resident cargo, settlement structures and shortage label into the existing visual layers. It never steps core or decides outcomes.
- **Living Paint resolution.** `computeLivingPaintParams()` and `resolveLivingPaintEffects()` resolve deterministic, clamped Living Paint parameters and renderer-ready delta effects around the neutral authored look. The neutral fresh bloom daylight baseline resolves to identity effects, so authored watercolor art is unchanged until simulation state moves.
- **Budget.** 0 extra draw calls, 0 new textures/materials, 0 geometry rebuilds for continuous values and 0 per-frame allocations. Discrete lifecycle/wear/project transitions still rebuild only their owned overlay groups.

## 2.2 Partial signal gaps

The typed contract stores the same gaps in `SimVisualSignalSpec.missingRead`;
`validateVisualContractCoverage()` fails if a `partial` signal omits one.

- `shortage` — **Live:** the seed-derived Cliffside Harbor shortage label
  appears in HUD status. **Missing:** per-store food stock readouts, world
  resource-deposit markers and depleted-ground visuals.

All other contracted signals are `live` for the village: the scene
projects actual present residents, observed cargo, saved place placements,
project/crossing opportunity markers, compiled bridges, land-history trails,
fallow beds, irrigation channels/works and settlement structures from the
village observation and layout. They stay inert when the corresponding
resident, placement, project or landscape layer is absent.

## 3. Plugging In Future Assets & Sim Features

Before adding a new GLB, shader, overlay or rebuild path:

1. **Register the signal first.** Add or update a `SIM_VISUAL_SIGNALS` entry (`id`, `primaryRead`, `secondaryFlourish`, `layer`, `status`, `costBudget`), its `VISUAL_SIGNAL_BINDINGS` renderer/node/test mapping and the matching table row in this document. New simulation outcomes belong in `packages/core/src/village/sim/`; the runtime supplies them and the renderer only interprets observation. Run `validateVisualContractCoverage()` and `validateVisualContractDocumentation()` in `visualContract.test.ts`.
2. **Prefer Living Paint for continuous numbers.** If a sim value changes smoothly (0..1 or a bounded scalar), drive an existing uniform or vertex color — extend `LivingPaintInput`/`LivingPaintParams` and `computeLivingPaintParams` with a clamped, smooth, deterministic mapping, and add monotonicity/clamping tests in `apps/web/src/village-engine/__tests__/visualContract.test.ts`. Never trigger a geometry rebuild for a continuous value.
3. **Use Modular Sockets only for discrete state.** New lifecycle/state swaps compose from existing `parts.ts` / `stateParts.ts` / `kit.ts` parts, batch through `mergeStaticGroup` or `mergeOwned`, mark animated subtrees `userData.dynamic = true`, reuse shared materials, and expose an idempotent `dispose()`. Fire/spawn/despawn happens only on state transitions.
4. **Keep Macro Read pooled and preallocated.** Ground overlays reuse a fixed mesh/geometry pool and update transforms/uniforms/texture data in place with zero per-frame allocations; seasonal/weather changes retint existing pools instead of rebuilding geometry.
5. **Budget-check any new GLB.** Assets must pass `src/test/villageAssetBudget.test.ts`, be registered in the hero manifest (`node scripts/village-asset-manifest.mjs`) and Studio metadata if Studio-reviewable, keep neutral silhouettes with no baked wear/season/settlement identity, provide a live-village lightweight usage path, and be reviewed in `/village?studio=<id>` (Day/Dusk, lifecycle states) before wiring into `buildings.ts`, `critters.ts` or `scene.ts`.
6. **Measure and verify.** Run `npm run check:village` and track frame cost with `npm run village:perf` (`window.__villageInspect().perf`). If a change needs a new draw call, texture or per-frame allocation, update the signal's cost budget and justify it in this contract before merging. Renderer tests in `visualContract.test.ts` and [`winterAuthoring.test.ts`](../../apps/web/src/village-engine/__tests__/winterAuthoring.test.ts) assert actual live uniforms, winter frost rendering, building composition and zero new resources during updates.

## Authoring matrix

Compose the following layers on one neutral asset. Keep the cause legible at village zoom, then reward closer inspection. Use the same seed and camera for comparisons.

| Layer | What the player should see | What must survive |
| --- | --- | --- |
| Identity | A recognizable roofline, span or landmark | Different palette seeds and neighboring buildings |
| Lifecycle | Scaffolding during construction, a clear finished form, moving flames during fire, then rubble with the standing structure hidden | On recovery, remove the prior overlay and restore the intended silhouette. Blueprint is a Studio preview. |
| Wear | Age, scorch and overgrowth that follow the cell | Scorch can outlast flames. Age alone must never imply an active fire. |
| Weather and ground | Frost on exposed surfaces, damp low banks and readable worn trails | High water must respect dry rises. Winter must preserve settlement structures and desire-trail cues. |
| Visibility | Distance fog softens contrast. Map brightness controls information. | Never use atmospheric distance to infer hidden simulation state or expose state the scene is not rendering. |
| Lighting and motion | Check daylight and dusk, movement and rest | A warm lit window must remain distinguishable from a fire. Stop effects when their cause ends. |

[authoringMatrix.test.ts](../../apps/web/src/village-engine/__tests__/authoringMatrix.test.ts) mounts every building kind in the live mesh layer and checks lifecycle transitions across seasons and lighting. Add a silhouette entry for each new kind. Every season must participate in the blend and settle correctly from every other season. These synthetic tests check layer composition. Add a separate reachable shore/layout fixture and review rendered images for placement, fog, material quality and silhouette.

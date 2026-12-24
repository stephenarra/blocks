# Author a village area (starter place)

A village area is a complete starter place for the local 24×24 `/village` settlement, not a second engine. The **one live registry** is [`layouts.ts`](../../apps/web/src/village-engine/layouts.ts) (`VILLAGE_AREAS`). Playable identity is the area/layout id (`cliffside-harbor`, `harbor-bend`). The generated classic island is a non-playable test fixture only: it is not an area and is never accepted by `layout=`.

The recipe is: **author a complete starter place → register one area → materialize it once → compile only the edited place.**

## Steps

1. **Author a complete starter place.** Put pure authored data in a module such as [`cliffsidePreset.ts`](../../apps/web/src/village-engine/cliffsidePreset.ts) or [`harborBendPreset.ts`](../../apps/web/src/village-engine/harborBendPreset.ts), and build the starter payload in [`starterPlacements.ts`](../../apps/web/src/village-engine/starterPlacements.ts):
   - terrain baseline, editable block heights, trees and completed stairs;
   - explicit starter structure specs for bridges, cottages, gardens, store and docks;
   - seed-aware variation (for Cliffside Harbor, `shoreSeed.ts` runs here and nowhere else) and its stored shortage archetype/label;
   - scenic height-stack landmarks that are not simulation sites (windmill, lighthouse, chapel, mill house) may remain height-classified presentation buildings.
   Bridges carry explicit endpoints and variant. Cottages (`home:x,z`), gardens (`garden:x,z`), stores (`store:x,z`) and docks (`fishing:x,z`) get explicit approach/facing computed by the shared approach/work-position helpers at materialization, not at compile time.

2. **Register one area.** Add one entry to `VILLAGE_AREAS` in [`layouts.ts`](../../apps/web/src/village-engine/layouts.ts):
   - `id`, `label`, `description`, isolated `storageKey` (`null` for the default `blocks.village.v2` slot);
   - `starter.create(seed)`: returns the complete starter payload (`terrain`, `heights`, `trees`, `stairs`, `structures`, `bridges`, shortage metadata);
   - `backdrop`: presentation dressing copied onto a new place — `waterPresentation`, `gulls`, `shoreSpray`, `cliffProfile`, `cliffFaces`, `waterfalls`, `surfZones`.

   There is no second live map registry and no `mapPreset`/`mapPresetForLayout` mapping. `save.ts`, `query.ts`, `runtime.ts` and the HUD read the area/layout registry.

3. **Materialize once.** `world.reset` / new-game creation and legacy-save load completion (`starterPlacements.ts`, `storage.ts`) copy the starter into the editable place exactly once:
   - terrain, heights, trees, stairs, explicit placements and the backdrop are stored on the place;
   - a loaded save with no structure placements is completed once from the current edited terrain/heights plus the area starter gardens/docks/homes/store whose cells are still valid;
   - once placements exist, they are authoritative. Save/reload replays the edit timeline, then restores the saved place snapshot so placements and backdrop survive. Persist validates that snapshot by shape and diffs terrain against a cached starter baseline; it does not rematerialize the starter on every save. The save remains village v2 (no version bump).

4. **Compile only the edited place.** [`environment.ts`](../../apps/web/src/village-engine/environment.ts), [`place.ts`](../../apps/web/src/village-engine/place.ts), [`resolve.ts`](../../apps/web/src/village-engine/resolve.ts), [`placeLayout.ts`](../../apps/web/src/village-engine/placeLayout.ts) and [`workSiteLayout.ts`](../../apps/web/src/village-engine/workSiteLayout.ts) compile terrain, heights, explicit placements and stored backdrop only:
   - compiled sites come from placements — bridge placements compile bridge edges/repair sites, dock placements compile `fishing:x,z`, garden placements compile gardens/work plots, cottage/store placements compile homes/stores;
   - `resolve.ts` does not read authored garden cells, rope-bridge cells, shore seed data or work anchors; rope versus stone comes from the bridge placement variant;
   - `environment.ts` does not call `resolveVillageEnvironment(world)` from a map registry or `resolveCliffsideShore*`;
   - presentation (`scene.ts`, `buildings.ts`, `atmosphere.ts`, `coastBackdrop.ts`, `cliffsideFeatures.ts`, `placeLayout.ts`) reads `state.backdrop` and the edited place; it never consults a live preset lookup. Cache keys use place revision/backdrop identity.
   - Dock placements validate bank terrain, adjacent water, a walkable approach and an unoccupied footprint; players share the same validator through the HUD **Dock** tool.

5. **Keep saves village v2.** `SerializedVillage` v1 remains the place snapshot codec inside `VillageSaveV2.place`; it carries optional placements/backdrop/shortage metadata without bumping the save version. Do not write retired classic saves.

6. **Keep core coordinate- and area-free.** `@blocks/core` receives no area/layout id, coordinates or environment facts. `packages/core/src/village/sim/` always runs the same deterministic rules; `runtime.ts` compiles the edited place into one explicit environment snapshot/delta and dispatches `apply_environment`. High water remains visual only unless a later explicit live factor is added; do not add a high-water simulation by map id.

7. **Shell/UI follow the registry.** `VillageHud.tsx`, `query.ts`, `save.ts` and `layouts.ts` validate/route area ids from the one registry. Adding an area adds a complete starter place, backdrop and URL/storage identity without a second engine.

8. **Layout honesty.** Each area `description` in `layouts.ts` is a player promise: shore, bend, cliffs, default crossings, and starter shortages must match what materialization and compile actually deliver. If a trope cannot exist on an area (e.g. long river spine on a cliff harbour), do not imply it in the label — see [ANTI_GOALS.md](ANTI_GOALS.md) and Little City’s “why not here” pattern in [reference/LITTLECITY.md](reference/LITTLECITY.md). Future HUD grey-out for unsupported future area+trope pairs can reuse the same sentences.

## Verify

Add/extend tests in [`apps/web/src/village-engine/__tests__/`](../../apps/web/src/village-engine/__tests__/) proving starter materialization writes cottage/garden/store/dock/bridge placements, compile does not need the deleted map registry, dock placements create fishing sites, painting water can still disconnect Harbor Bend, both layouts inspect with stable site ids, and save/reload keeps placements/backdrop. Then run:

```bash
npm run check:village
npm run check
npm run village -- inspect --seed 42 --layout cliffside-harbor --json
npm run village -- inspect --seed 42 --layout harbor-bend --json
npm run village:trace -- --seed 42 --from 0 --to 5
```

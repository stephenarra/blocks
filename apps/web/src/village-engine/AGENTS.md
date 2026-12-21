# village-engine agent notes

Read [`docs/village/CONTRACT.md`](../../../../docs/village/CONTRACT.md), [`docs/village/WORKFLOW.md`](../../../../docs/village/WORKFLOW.md), [`docs/VILLAGE.md`](../../../../docs/VILLAGE.md), and [`.agents/skills/village-craft/SKILL.md`](../../../../.agents/skills/village-craft/SKILL.md) before editing.

## Live map

- `world.ts` — pure 24×24 terrain/height/tree world + undo/redo + deterministic starter hamlet (seed 1337 default). `resolve.ts` — pure buildings/gardens/paths planner.
- `storage.ts` — `blocks.village.v1` SerializedVillage v1 JSON + postcard helpers.
- `session.ts` — DOM/Three-free headless session used by the CLI, local MCP, tests, and `scene.ts` inspection. Keep it browser-safe (no `node:*` imports) so the client bundle can import `inspectVillageSnapshot`.
- `scene.ts` — Three.js controller, `VillageSceneApi` (including `inspect()` and dev-only `window.__villageInspect`), sim loop, input, disposal. `VillageSandbox.tsx` — React HUD/shell and query-param studio mounting.
- `studio.ts` + `studioAssets.ts` + `studioParams.ts` — Hero Studio assets, pure asset ids/meta, and capture query parsing.
- Visual layers (`buildings.ts`, `parts.ts`, `kit.ts`, `textures.ts`, `sketchGeometry.ts`, `batch.ts`, `heroCottage.ts`, `fabric.ts`, `fabricRenderer.ts`, `ambientDetails.ts`, `territoryOverlay.ts`, `roadWear.ts`, `highWaterBleed.ts`, `sluiceMachinery.ts`, `springSecondary.ts`, `atmosphere.ts`, `postprocess.ts`, `paint.ts`, `critters.ts`, `figurineCritter.ts`, `heroCritter.ts`, `glbCritter.ts`, `life.ts`).

## Rules

- `/village` is local only; never add shared-room assumptions or recreate archived `apps/web/src/components/village/` storybook routes.
- Keep sim outcomes in `@blocks/core`; keep rendering/input/audio/disposal here. Every scene layer has idempotent `dispose()` called from `scene.ts`.
- No per-frame allocations in update/render loops. `inspect()` is on-demand (reads `renderer.info`, no per-frame work); only the sim/HUD cadence stays at 250 ms.
- Persist terrain overrides/heights/trees through `storage.ts`; authored GLB manifest lives at `apps/web/public/models/village/hero/manifest.json`.
- Studio capture URL params (`dusk`, `state`, `anim`, `prop`, `accessory`) parse through `studioParams.ts` and apply on mount.
- Tests: add pure logic coverage in `apps/web/src/village-engine/__tests__/` and manifest checks in `src/test/villageAssetBudget.test.ts`.

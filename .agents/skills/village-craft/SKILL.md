---
name: village-craft
description: Architecture, watercolor craft, controls, simulation boundaries and verification for the `/village` sandbox rendered by `apps/web/src/village-engine/`. Read before editing village scene code, buildings, critters, textures or Hero Studio.
---

# Village Craft

Read [`docs/village/CONTRACT.md`](../../../docs/village/CONTRACT.md), [`docs/village/WORKFLOW.md`](../../../docs/village/WORKFLOW.md) and [`docs/VILLAGE.md`](../../../docs/VILLAGE.md) first. The current game is the single local 24×24 sandbox on `/village`; the retired storybook Play implementation and docs live under [`docs/village/archive/legacy-storybook/`](../../../docs/village/archive/legacy-storybook/) and must not be recreated. Shared village rooms are unavailable; the Cloudflare 20×20 `inspect_village`/`apply_village_commands` tools are retired and only point to the local CLI/MCP.

## 1. Where things live

- **Scene controller**: `apps/web/src/village-engine/scene.ts` — plain Three.js renderer, orbit/pan/zoom camera, raycasted pointer input, tool actions, frame loop, simulation stepping, status emission and disposal.
- **React shell**: `apps/web/src/village-engine/VillageSandbox.tsx` — HUD, tools, New game presets, speed, season/details readouts, Day/Dusk, mute, Postcard, and Hero Studio shell.
- **World**: `world.ts` (24×24 grid, terrain kinds water/bank/meadow/hill, heights, trees, undo/redo), `resolve.ts` (derives buildings, gardens and paths), and `session.ts` (headless DOM-free session used by CLI/MCP/inspect).
- **Agent surfaces**: `npm run village -- inspect|apply|step|reset|studio-list` (`scripts/village-cli.ts`, fixtures in `fixtures/village/`), local stdio MCP `scripts/village-mcp.mjs` (`.cursor/mcp.json`), `scene.ts` `inspect()` + dev-only `window.__villageInspect()`, and optional `scripts/village-capture.mjs` screenshots into `.village-proof/`.
- **Visual layers**: `buildings.ts`, `parts.ts`, `kit.ts`, `textures.ts`, `sketchGeometry.ts`, `batch.ts`, `heroCottage.ts`, `fabric.ts`, `fabricRenderer.ts`, `ambientDetails.ts`, `territoryOverlay.ts`, `roadWear.ts`, `highWaterBleed.ts`, `sluiceMachinery.ts`, `springSecondary.ts`, `atmosphere.ts`, `postprocess.ts`, `paint.ts`.
- **Critters/life**: `critters.ts`, `figurineCritter.ts`, `heroCritter.ts`, `glbCritter.ts`, `life.ts`, `studio.ts`.
- **Persistence/audio**: `storage.ts` (`localStorage` key `blocks.village.v1`), `audio.ts`.
- **Simulation rules**: prefer `packages/core/src/village/` (`worldSim.ts`, `personalities.ts`, etc.) over duplicating rules in the renderer.

## 2. Watercolor craft

- Use the shared `VillageMaterialKit` (`kit.ts`) and `createVillageTextures` (`textures.ts`) once per scene; never allocate new textures/materials per building or per frame.
- Build geometry through `sketchGeometry.ts` (`createSketchBox`, `createSketchRoof`, `createSketchCylinder`, `createSketchPlank`, `wobbleGeometry`, `createInkEdges`) so silhouettes have hand-drawn irregularity and ink accents.
- Keep sunlit watercolor faces luminous (warm multiply tints) and use bright warm hemisphere fill plus cool rim light; avoid multiply-dark traps.
- Batch static geometry with `mergeStaticGroup` (`batch.ts`) and leave dynamic FX (`userData.dynamic = true`) unbatched.
- Reference drawings and palette: `docs/art-direction/master-island-key-art.jpg`, `material-palette-bible.jpg` and `docs/art-direction/sheets/`. Authored GLBs live in `apps/web/public/models/village/hero/` with ids/sizes in `manifest.json` (`node scripts/village-asset-manifest.mjs`); do not add flat 2.5D standees or billboards.
- `docs/village/HERO_CRAFT.md` is the detailed building/critter craft contract (lifecycle states `blueprint | building | complete | burning | ruined`, composite parts, batching, draw-call and disposal rules).

## 3. Hero Studio

`/village?studio=<id>` mounts the close-up workbench in `studio.ts`. Registered assets: `cottage`, `rabbit`, `badger`, `fox`, `mouse`, `otter`. Buildings expose Complete/Building/Ruined/Burning; critters expose animation (`idle`, `walk`, `carry`, `chat`, `celebrate`), prop (`basket`, `lantern`, `timber`, `none`) and accessory (`sunhat`, `spectacles`, `satchel`, `none`) toggles plus Day/Dusk. Capture links also honor `dusk=1`, `state=...`, `anim=...`, `prop=...`, `accessory=...` (parsed in `studioParams.ts`, invalid values fall back to defaults). Add or adjust assets in `STUDIO_ASSETS` (`studioAssets.ts` holds pure ids/metadata) and inspect them there before wiring into `buildings.ts`/`critters.ts`.

## 4. Runtime rules

- No per-frame allocations in `tick`/`update` loops; reuse vectors/colors and mutate transforms/uniforms.
- Sync React HUD status at HUD cadence (250 ms in `scene.ts`) and emit immediately on user actions; never call React `setState` every frame.
- Every subsystem has an idempotent `dispose()` and `scene.ts` calls all of them on unmount (geometry, materials, textures, post stack, audio, overlays).
- Persist only terrain/height/tree diffs via `storage.ts`; `New game`/reset also resets WorldSim territory state.
- Shared rooms and public village visits are not implemented; `/village/<roomId>` redirects to `/village`.
- Keep `tsgo` strict and tests green. Do not add new `any` or untyped JS.

## 5. Proof and verification

```bash
npm run village -- inspect --seed 42 --json   # headless world + WorldSim proof (no canvas)
npm run check:village  # @blocks/core build + core village tests + web typecheck + village-engine/asset tests
npm run check          # full hermetic typecheck + lint + unit tests
npm run village:loop   # check:village + village inspect --json + optional studio capture
node scripts/village-capture.mjs  # optional /village?studio=cottage screenshots → .village-proof/ (skips if offline)
```

For visual changes, inspect `/village` at phone size (390×844) and desktop; use `/village?studio=<id>` for isolated hero-asset comparisons and include a studio capture in proof when craft changed (no golden PNG comparisons in hermetic tests). Add or update tests in `apps/web/src/village-engine/__tests__/` for pure logic and `apps/web/playwright/` for browser smoke coverage. Local stdio MCP: `node scripts/village-mcp.mjs` (`village_inspect`, `village_apply`, `village_step`, `village_reset`, `studio_list`).

# Village · The editable island

Open [/village](http://localhost:3000/village). It is a single local sandbox rendered in Three.js by [village-engine](../apps/web/src/village-engine/). There is no separate Play route, shared room or public village visit yet; old `/village/<roomId>`, breakfast, bakery and glade links redirect to `/village`.

## Controls

- **Tools**: Build places block stacks; Land paints meadow (right-click paints hill); Water paints water; Trees plants or clears trees.
- **Camera**: drag to orbit, right-drag/shift-drag to pan, wheel or pinch to zoom.
- **History**: Undo and Redo in the top-left; **New game** picks a cohort preset (`Balanced Storybook`, `Ambitious Merchants`, `Quiet Hermits`, `Night Owls vs Early Risers`, `Generous Commons`).
- **Simulation speed**: Pause, 1×, 2× or 4× territorial pace.
- **Readouts**: season (`Bloom`, `High Water`, `Winter`), population, buildings/ruins, territory balance between the west and east species, trades, raids and tension in the expandable details card.
- **Atmosphere**: Day/Dusk toggle, sound mute, and Postcard capture.

Progress saves automatically to `localStorage` under `blocks.village.v1` and restores on reload.

## World and simulation

The scene combines a 24×24 terrain/world grid ([world.ts](../apps/web/src/village-engine/world.ts)) with the deterministic `WorldSim` from `@blocks/core` ([worldSim.ts](../packages/core/src/village/worldSim.ts)). Two species settle the island and expand territories, trade, raid, wear paths, gossip, react to seasons and pressure one another. `resolveWorld` derives buildings, gardens and paths from placed heights and terrain; `VillageSandbox` projects the simulation into the HUD.

Supporting engine modules in `apps/web/src/village-engine/`:

- `scene.ts`, `VillageSandbox.tsx` — controller, API and React shell
- `buildings.ts`, `parts.ts`, `kit.ts`, `textures.ts`, `sketchGeometry.ts`, `batch.ts`, `heroCottage.ts` — watercolor architecture and batching
- `critters.ts`, `figurineCritter.ts`, `heroCritter.ts`, `glbCritter.ts`, `studio.ts` — woodland residents and Hero Studio
- `fabric.ts`, `fabricRenderer.ts`, `terrain.ts` (in `world.ts`), `atmosphere.ts`, `postprocess.ts`, `paint.ts` — ground fabric, watercolor post stack and lighting
- `ambientDetails.ts`, `territoryOverlay.ts`, `roadWear.ts`, `highWaterBleed.ts`, `sluiceMachinery.ts`, `springSecondary.ts` — environmental detail and overlays
- `life.ts` — agents, personalities and simulation-driven critter life
- `audio.ts`, `storage.ts` — sound and persistence

## Hero Studio

Open `/village?studio=<id>` to inspect one authored asset up close with orbit/zoom and Day/Dusk. Assets are registered in [studio.ts](../apps/web/src/village-engine/studio.ts): `cottage`, `rabbit`, `badger`, `fox`, `mouse`, `otter`. Buildings expose Complete, Building, Ruined and Burning states; critters expose animation, prop and accessory controls. Capture-friendly query params: `dusk=1`, `state=complete|building|ruined|burning`, `anim=idle|walk|carry|chat|celebrate`, `prop=basket|lantern|timber|none`, `accessory=sunhat|spectacles|satchel|none` (invalid values fall back to defaults). GLB ids and byte sizes are listed in [`apps/web/public/models/village/hero/manifest.json`](../apps/web/public/models/village/hero/manifest.json), regenerated with `node scripts/village-asset-manifest.mjs`.

## Agent surfaces

- `npm run village -- inspect [--seed N] [--file state.json] [--json]` — headless world + WorldSim inspection (same SerializedVillage v1 JSON as `blocks.village.v1`); also `apply`, `step`, `reset`, `studio-list`.
- `node scripts/village-mcp.mjs` — local stdio MCP server (`village_inspect`, `village_apply`, `village_step`, `village_reset`, `studio_list`), registered in `.cursor/mcp.json`.
- Development builds expose `window.__villageInspect()` on `/village` (session/sim JSON + renderer stats).
- `node scripts/village-capture.mjs` — optional studio screenshots to `.village-proof/`; exits 0 if the dev server or Playwright is unavailable.
- See [village/CONTRACT.md](village/CONTRACT.md) for schemas and retired shared-room notes.

## Visual direction

The visual language is a hand-painted watercolor storybook: warm paper, sepia ink edges, sunlit plaster/timber/terracotta, soft ground washes and critters with carried props. [HERO_CRAFT.md](village/HERO_CRAFT.md) documents the shared material kit, modular building parts, batching, lifecycle states and hero craft iteration loop. [docs/art-direction/README.md](art-direction/README.md) holds the reference painting, pigment atlas and concept sheets; authored village GLBs live under `apps/web/public/models/village/hero/`.

## Verification

```bash
npm run check:village  # @blocks/core build + village core tests + web typecheck + village-engine/asset tests
npm run check          # typecheck + lint + unit tests across all workspaces
npm run village -- inspect --seed 42 --json
npm run village:loop   # check:village + inspect + optional capture
```

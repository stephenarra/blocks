# Village next checkpoint

Village is the local watercolor sandbox on `/village`. Its renderer and UI live in `apps/web/src/village-engine/`; deterministic territory and personality rules live in `packages/core/src/village/` (`worldSim.ts`, `personalities.ts`, etc.).

Read [WORKFLOW.md](WORKFLOW.md), [VILLAGE.md](../VILLAGE.md) and [HERO_CRAFT.md](HERO_CRAFT.md) before changing it.

## Current status

- **Shipped:** single-scene `/village` sandbox with Build/Land/Water/Trees tools, orbit/pan/zoom camera, undo/redo, cohort-preset New game, 1×/2×/4× territory speed, seasons, population/territory/tension readout, Day/Dusk, sound mute, Postcard capture and `localStorage` persistence (`blocks.village.v1`).
- **Shipped:** `WorldSim` integration (`westSpecies`/`eastSpecies`, agents, buildings, ruins, resources, trade, raids, gossip, worn roads, tension, complementarity, seasons).
- **Shipped:** Hero Studio at `/village?studio=<id>` for `cottage`, `rabbit`, `badger`, `fox`, `mouse` and `otter` with lifecycle/animation/prop/accessory controls and Day/Dusk.
- **Shipped:** watercolor post stack, batched hero cottage, critter figurines and GLB loading, terrain/fabric/road-wear/high-water/ambient/sluice/spring layers, storage and audio.
- **Shipped:** agent workflow surfaces — `inspectWorldSim` in core, headless `session.ts` + `npm run village` CLI (`inspect/apply/step/reset/studio-list`), fixtures under `fixtures/village/`, `VillageSceneApi.inspect()` + dev-only `window.__villageInspect()`, Studio capture URL params, `scripts/village-capture.mjs` (skips when offline), hero GLB `manifest.json` + generator/test, local stdio MCP `scripts/village-mcp.mjs` (`.cursor/mcp.json`), local `/village` doctor check, `npm run village:loop`, and contract/agent docs.
- **Retired for shared rooms:** Cloudflare `inspect_village` / `apply_village_commands` now return guidance to the local `/village` CLI/MCP instead of mutating archived 20×20 rooms.
- **Removed for now:** shared village rooms and public village visits. `/village/<roomId>` redirects to `/village`; public postcard sharing is back to the pre-sharing surface.
- **Archived:** the retired storybook Play/Sandbox docs are in [archive/legacy-storybook](archive/legacy-storybook/).

## Known debt

- Add Playwright smoke coverage for the current `VillageSandbox` controls at phone size (and optionally verify Studio capture params in CI without golden PNGs).
- Measure hero GLB mobile budgets and real-phone frame/load times.
- The image-to-3d review/motion renderer scripts were removed with the legacy renderer; the generation and Blender packing scripts remain.
- `docs/art-direction/turnarounds/PROMPTS.md` and remaining art references still need an occasional pass as new hero meshes are admitted.
- SerializedVillage v1 still stores world diffs only; CLI/MCP resume WorldSim through a `${file}.sim.json` sidecar that replays elapsed seconds.

## Next change checklist

1. Name the visible sandbox behavior being improved.
2. Keep simulation rules in `@blocks/core` and presentation/input in `apps/web/src/village-engine/`.
3. Prove headless behavior with `npm run village -- inspect --seed 42 --json` (and `scripts/village-capture.mjs` when visual craft changes).
4. Run `npm run check:village` and `npm run check`.
5. Update this file and [CONTRACT.md](CONTRACT.md) if status or debt changes.

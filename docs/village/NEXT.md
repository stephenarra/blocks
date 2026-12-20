# Village next checkpoint

Village is the local watercolor sandbox on `/village`. Its renderer and UI live in `apps/web/src/village-engine/`; deterministic territory and personality rules live in `packages/core/src/village/` (`worldSim.ts`, `personalities.ts`, etc.).

Read [WORKFLOW.md](WORKFLOW.md), [VILLAGE.md](../VILLAGE.md) and [HERO_CRAFT.md](HERO_CRAFT.md) before changing it.

## Current status

- **Shipped:** single-scene `/village` sandbox with Build/Land/Water/Trees tools, orbit/pan/zoom camera, undo/redo, cohort-preset New game, 1×/2×/4× territory speed, seasons, population/territory/tension readout, Day/Dusk, sound mute, Postcard capture and `localStorage` persistence (`blocks.village.v1`).
- **Shipped:** `WorldSim` integration (`westSpecies`/`eastSpecies`, agents, buildings, ruins, resources, trade, raids, gossip, worn roads, tension, complementarity, seasons).
- **Shipped:** Hero Studio at `/village?studio=<id>` for `cottage`, `rabbit`, `badger`, `fox`, `mouse` and `otter` with lifecycle/animation/prop/accessory controls and Day/Dusk.
- **Shipped:** watercolor post stack, batched hero cottage, critter figurines and GLB loading, terrain/fabric/road-wear/high-water/ambient/sluice/spring layers, storage and audio.
- **Removed for now:** shared village rooms and public village visits. `/village/<roomId>` redirects to `/village`; public postcard sharing is back to the pre-sharing surface.
- **Archived:** the retired storybook Play/Sandbox docs are in [archive/legacy-storybook](archive/legacy-storybook/).

## Known debt

- Add Playwright smoke coverage for the current `VillageSandbox` controls at phone size.
- Measure hero GLB mobile budgets and real-phone frame/load times.
- The image-to-3d review/motion renderer scripts were removed with the legacy renderer; the generation and Blender packing scripts remain.
- `docs/art-direction/turnarounds/PROMPTS.md` and remaining art references still need an occasional pass as new hero meshes are admitted.

## Next change checklist

1. Name the visible sandbox behavior being improved.
2. Keep simulation rules in `@blocks/core` and presentation/input in `apps/web/src/village-engine/`.
3. Run `npm run check:village` and `npm run check`.
4. Update this file if status or debt changes.

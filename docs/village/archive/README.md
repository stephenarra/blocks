# Archived village docs

These files document retired village systems, the storybook Play/Sandbox implementation replaced by `apps/web/src/village-engine/` and `/village`, and the retired WorldSim simulation. They are kept for history only.

- `legacy-storybook/` records the retired Play/Sandbox storybook routes, art pipeline, story pages and shared-room plans.
- `worldsim/` records the retired WorldSim simulation design notes and plans that preceded the single shoreline village simulation.
- `plans/` holds shipped one-off delegate briefs (world polish, hero critter craft) superseded by live code and [HERO_CRAFT.md](../HERO_CRAFT.md).

Retired paths and modules no longer exist in live code:

- Paths such as `apps/web/src/components/village/...` and modules such as `VillageExperience`, `PaintedVillage`, `LivingNature3D`, `worldSim.ts`, `scene.ts`, `session.ts`, `life.ts` and `simBuildingState.ts` no longer exist.
- Shared village rooms, public village visits and the Cloudflare `VillageCommand` surface are not current behavior.
- For the current game, read [VILLAGE.md](../../VILLAGE.md), [SINGLE_SIMULATION.md](../SINGLE_SIMULATION.md), [WORKFLOW.md](../WORKFLOW.md), [CONTRACT.md](../CONTRACT.md), [SIMULATOR.md](../SIMULATOR.md) and [HERO_CRAFT.md](../HERO_CRAFT.md).

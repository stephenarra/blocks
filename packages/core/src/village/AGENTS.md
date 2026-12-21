# core village agent notes

`packages/core` must stay **zero-UI and runtime-agnostic** (no React, Three.js, DOM, Next.js, or Prisma imports).

## Live `/village` simulation stack

- `worldSim.ts` — live deterministic WorldSim: 12×8 territory tiles, agents with bounded beliefs/rumors/trust and `trace: AgentDecisionTrace`, buildings/ruins/burning/scorch, seasons, worn roads, gossip, trade, raids, institutions. Exports `createWorldSim`, `stepWorldSim`, `WorldSimState`, `WorldSimAgent`, etc.
- `personalities.ts` — species, temperaments, cohort presets (`COHORT_PRESETS`), `VILLAGER_SPECIES`, `generateVillagerCohort`, `simulatePersonalityCity` (also used by the live critter/life layer).
- `territory.ts` — territory resources, phases/winners, complementarity, player influence kinds.
- `inspectWorldSim.ts` — compact JSON-serializable inspection view (`inspectWorldSim(state)`) used by CLI, local MCP, tests, and `window.__villageInspect`.
- `simBench.ts` — canonical headless scenario metrics/table (`npm run sim:bench`).
- Supporting rule helpers still used by the live renderer: `highWater.ts`, `machinery.ts` (tide/sluice helpers).

## Leftover storybook-era modules (not the live game)

`simulation.ts`, `yjs.ts`, `rules.ts`, `schema.ts`, `ai.ts`, `cards.ts`, `catalog.ts`, `fishing.ts`, `pathfinding.ts`, `places.ts`, `visits.ts`, `gardens.ts`, `ecosystem.ts`, `landmarks.ts`, `cast.ts`, `discoveries.ts`, `day.ts`, `timber.ts`, `storyBeats.ts`, `proceduralIdentity.ts`, `paintedCanvas.ts`, `foraging.ts`, `livingFabric.ts`, `errandBoard.ts`, `lifeScenes.ts`, `storybookJournal.ts`, and similar modules belong to the retired Play/Sandbox storybook implementation (archived docs under `docs/village/archive/legacy-storybook/`). They remain exported/unit-tested for compatibility, but do not build new live `/village` features on them or re-exported `VillageCommand` MCP flows. The live `/village` uses `worldSim.ts` + `apps/web/src/village-engine/`.

When changing exports in this folder, run `npm --workspace=@blocks/core run build` (or `npm run check:village`) before web typecheck/tests.

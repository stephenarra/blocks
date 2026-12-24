# core village agent notes

`packages/core` must stay **zero-UI and runtime-agnostic** (no React, Three.js, DOM, Next.js, or Prisma imports).

## Live `/village` simulation stack

The village simulation in [`sim/`](sim/) is the one live `/village` core surface. Import live features from [`live.ts`](live.ts), the `villageLive` namespace exported by `@blocks/core`, or the [`index.ts`](index.ts) barrel. Those three entry points export only `export * from "./village"`; the retired classic simulation, harbor/garden/social, construction, territory, high-water and storybook modules have been removed from core.

- [`live.ts`](live.ts) — named live export surface: `export * from "./village"`.
- [`index.ts`](index.ts) — barrel that re-exports `live.ts` and adds the `villageLive` namespace.
- [`sim/`](sim/) — deterministic needs, claims, cargo, work, projects, settlement/census, environment factors, landscape history and emergence. Capability registry: [`sim/capabilities.ts`](sim/capabilities.ts) (`living` vs `logistics-only` profiles). Idle task arena: [`sim/idleTasks.ts`](sim/idleTasks.ts) (`assignIdleResidentTask`, `runUnifiedIdleArena` + `VillageIdleTaskKernel`). Work/store candidate search: [`sim/workCandidates.ts`](sim/workCandidates.ts). Store availability after commitments: [`sim/storeQueries.ts`](sim/storeQueries.ts). Shared opportunity/project site helpers: [`sim/opportunitySite.ts`](sim/opportunitySite.ts). Travel routing helpers: [`sim/residentTravel.ts`](sim/residentTravel.ts). Proposal scoring: [`sim/decisions.ts`](sim/decisions.ts). Fixed-step orchestration: [`sim/stepKernel.ts`](sim/stepKernel.ts). Test mocks live in [`sim/__tests__/villageTestKit.ts`](sim/__tests__/villageTestKit.ts). Keep layout/coordinates, area/layout ids, starter/backdrop lookups and high-water presentation in the web adapters; core remains coordinate-free and area-agnostic.
- [`sim/README.md`](sim/README.md) — village API contract, capabilities/profiles and harness/benchmark notes.

Hero Studio remains optional in the web app at `/village?studio=<id>`; core must not import Studio or presentation modules.

For environmental factors, technologies, rules or social dynamics, follow [simulation authoring](../../../../docs/village/SIMULATION_AUTHORING.md). Run `npm run village:sim-author -- <environment|technology|rule|social> <id>`. Implement the cause, resident response, consequence and recovery, then verify with `npm run village -- inspect --seed 42 --json` and the village trace/ecosystem scripts.

When changing exports in this folder, run `npm --workspace=@blocks/core run build` (or `npm run check:village`) before web typecheck/tests.

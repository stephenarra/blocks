# Village next checkpoint

Village is the local watercolor settlement on `/village`. The live runtime and UI live in `apps/web/src/village-engine/`; deterministic needs, claims, cargo, work, projects, settlement growth, land history and emergence live in `packages/core/src/village/sim/` and are exported through `packages/core/src/village/live.ts` / `index.ts`.

Read [SINGLE_SIMULATION.md](SINGLE_SIMULATION.md), [WORKFLOW.md](WORKFLOW.md), [CONTRACT.md](CONTRACT.md), [VILLAGE.md](../VILLAGE.md) and [HERO_CRAFT.md](HERO_CRAFT.md) before changing it.

## Current status

- **Shipped:** `/village` opens the single living-village profile (growth + landscape + emergent life) by default: seed 42, layout `cliffside-harbor`. `layout=harbor-bend`, `hud=0` and `seed=` remain working URL flags. See [LIVING_VILLAGE.md](LIVING_VILLAGE.md).
- **Shipped:** one deterministic village core surface (`packages/core/src/village/sim/`): needs, decisions, task claims, cargo ledger, stores, produce/project/repair rules, typed pending completions, census/homes, trades and civic tiers, environment fields/land history/irrigation and emergence layers. Topology reconciliation relocates residents sealed in by new structures while closed crossings stay route-loss waiting.
- **Shipped:** one village runtime (`runtime.ts`) as the only command path from edits into core, with fixed 0.02 s stepping, explicit environment deltas, idempotent completion acknowledgement and deterministic edit-timeline replay. The live scene (`scene.ts`) and headless session (`session.ts`) share it.
- **Shipped:** live field-journal HUD (`VillageHud.tsx`) with a top-left Almanac and Village ledger (popover/drawer), top-right time clock plus Pause/1×/2×/4× (`Village sim speed`), Overview and Hide HUD (touch Show HUD chip; `H` restores), and a bottom two-tier dock: category tabs Look/Homes/Paths/Land/Clear with category trays (Look default, Cottage/Garden/Store, Road/Wall/Crossing, Meadow/Hill/Water, Clear) plus Undo/Redo. Each category remembers its last tool; problems show only when true. `VillageSandbox.tsx` only routes Hero Studio versus the village scene.
- **Shipped:** village v2 persistence (one canonical key per layout; legacy layer sibling keys migrate on load), CLI/MCP/shared session inspection and a shared runtime `inspect()`, dev-only `window.__villageInspect()`.
- **Shipped:** village trace, ecosystem, environment-proof, community experiment and community proof scripts; strict browser perf/visual harness (`village:perf`); local stdio MCP `scripts/village-mcp.mjs` (including `village_playtest` and `village_screenshot`); `npm run village -- playtest` for headless community inspect goals with replay files under `.village-proof/playtests/`; `npm run village -- screenshot` for HUD-hidden live `/village` agent proof; `npm run village:loop`; authoring planner `village:author` and simulation-author briefs `village:sim-author`.
- **Shipped:** Hero Studio at `/village?studio=<id>` for `cottage`, `rabbit`, `badger`, `fox`, `mouse`, `otter` with lifecycle/animation/prop/accessory controls and Day/Dusk; watercolor post stack, batched live buildings, critter rigs, terrain/fabric/coast/atmosphere layers and hero GLB manifest/budget checks.
- **Shipped:** building evolution M1 + bakery trade ladder — unified mesh path for sim/player structures, `housingTier` lodge/longhouse silhouettes on the shared `liveCottage`/`halfTimberHouse` hero house, civic trade live builders (workshop, bakery, boathouse, mill, smokehouse, kiln), settlement sketch overlay removed for those kinds. Bakery evolves on one placement: bread stand → brick-and-mortar bakery → chimney-and-shopfront food shop, gated by census and delivered food (community `trade-upgrade` projects). Storybook presentation-only adjacency was removed from explicit placements. Spec and backlog: [PLAN_BUILDING_EVOLUTION.md](PLAN_BUILDING_EVOLUTION.md).
- **Shipped:** decision legibility M1–M4 — universal idle/hunger/cargo `lastDecisionTrace`, continuous logistics arena scores, opt-in `legibility-*` playtest goals, HUD settlement “Now” / `activityHeadline` from task + trace. Spec and M5 spectator backlog: [PLAN_DECISION_LEGIBILITY.md](PLAN_DECISION_LEGIBILITY.md).
- **Shipped:** Little City–inspired quality kit — [ANTI_GOALS.md](ANTI_GOALS.md), [VERIFICATION_TIERS.md](VERIFICATION_TIERS.md) + `npm run check:village:full`, [DISCOVERY.md](DISCOVERY.md), [CRAFT_REVIEW.md](CRAFT_REVIEW.md), [PLAYER_PROMISES.md](PLAYER_PROMISES.md), [RECOGNITION_BACKLOG.md](RECOGNITION_BACKLOG.md), [requests/](requests/README.md). Index: [reference/LITTLECITY.md](reference/LITTLECITY.md).
- **Retired for shared rooms:** Cloudflare `inspect_village` / `apply_village_commands` return guidance to the local `/village` CLI/MCP instead of mutating archived 20×20 rooms. Shared room routes redirect to `/village`.
- **Archived:** the retired storybook Play/Sandbox docs are in [archive/legacy-storybook](archive/legacy-storybook/); the retired classic simulation design notes are in [archive/worldsim](archive/worldsim/).

## Known debt

- Physical phone frame pacing and long-session memory/perf on real devices remain unverified; the perf harness reports desktop/Chrome-style runs.
- Viewer-comprehension proof for the current village HUD/lifecycle cues still needs real HUD-hidden phone/desktop reviews using the foundation clip protocol; automated visibility/event checks do not certify readability. Run a [discovery round](DISCOVERY.md) when craft/sim changes should be judged as a place, not only as tests.
- Recognition and role-budget ideas live in [RECOGNITION_BACKLOG.md](RECOGNITION_BACKLOG.md) until a round promotes them.
- Keep village fixtures (`cliffside-harbor-seed-42.json`, `harbor-bend-seed-42.json`, `actions-seed-42.json`) as the headless proof inputs.
- `docs/art-direction/turnarounds/PROMPTS.md` and remaining art references still need an occasional pass as new hero meshes are admitted.
- Hero GLB mobile budgets and image-to-3d review scripts remain as documented in `HERO_CRAFT.md` and the art-direction notes.

## In flight

- **Procedural craft** — Kasbah-style massing → watercolor detail, recipe authoring and ink→wash presentation. Spec: [PLAN_PROCEDURAL_CRAFT.md](PLAN_PROCEDURAL_CRAFT.md). M0–M2 landed (cottage + civic trades via recipes); next: `village:author` recipe scaffold (M3) and ink→wash reveal (M4).
- **Building identity** — silhouette-first harbor craft aligned to the inspiration sheet. Spec: [PLAN_BUILDING_IDENTITY.md](PLAN_BUILDING_IDENTITY.md). BI-1 in progress (roof craft, trade landmarks, silhouette tests); BI-2–BI-3 roof library + inn/chapel/landmark skyline.
- **Decision legibility M5** (optional) — **M5a–b shipped:** presentation fidelity audit (`presentationFidelity.ts`), four opt-in legibility playtests (`npm run village -- playtest --goal legibility`), including `legibility-bridge-route`. Remaining: friction/pacing tuning and HUD-hidden comprehension review. Backlog: [PLAN_DECISION_LEGIBILITY.md#m5--backlog-spectator--presentation](PLAN_DECISION_LEGIBILITY.md#m5--backlog-spectator--presentation).

## Next change checklist

1. Name the visible settlement behavior being improved.
2. Keep simulation rules in `@blocks/core` (`packages/core/src/village/sim/`), place/layout/runtime plumbing in `runtime.ts` / village layout modules, and presentation/input/disposal in `apps/web/src/village-engine/`. Presentation reads observation; runtime is the command path.
3. Prove headless behavior with `npm run village -- inspect --seed 42 --json` plus the matching trace/ecosystem/community report (and `node scripts/village-capture.mjs` when visual craft changes).
4. Run `npm run check:village` and `npm run check`.
5. Update this file and [CONTRACT.md](CONTRACT.md) if status or debt changes.

# Village authoring workflow

Use `npm run village:author` before implementing a `/village` building, style, critter, prop or visual layer request. The command inspects the current checkout, detects existing equivalents and returns a deterministic, actionable implementation plan: actual integration files, artistic decisions, lifecycle/state and visual-layer coverage, exclusions, validation commands and optional safe scaffold output.

The planner **does not edit game content**. It only writes files when you pass `--scaffold <dir>`, and it never overwrites an existing destination.

Read [`VISUAL_READ_CONTRACT.md`](VISUAL_READ_CONTRACT.md), [`CONTRACT.md`](CONTRACT.md), [`WORKFLOW.md`](WORKFLOW.md), [`HERO_CRAFT.md`](HERO_CRAFT.md), [`CRAFT_REVIEW.md`](CRAFT_REVIEW.md), [`VILLAGE.md`](../VILLAGE.md) and the [village-craft skill](../../.agents/skills/village-craft/SKILL.md) before implementing the plan. A plan or scaffold alone is unfinished work: implement the live integration, score the [craft rubric](CRAFT_REVIEW.md), verify it and report visual proof, measured cost and any skipped checks.

If the request changes resident decisions, resources, inventions or social rules, also follow [simulation authoring](SIMULATION_AUTHORING.md). For example, pair a waterwheel building plan with `npm run village:sim-author -- technology waterwheel` when the wheel changes production. Use one shared trigger for the mechanical effect and the visible motion.

## Usage

Run from the repository root:

```bash
npm run village:author -- building church
npm run village:author -- style winter
npm run village:author -- building church --json
npm run --silent village:author -- style winter --json > plan.json
npm run village:author -- building church --scaffold .village-author/church
npm run village:author -- style gothic --scaffold .village-author/gothic
```

Supported request shapes:

- `building <id> [style <styleId>]` — e.g. `building church`, `building chapel`, `building spire style winter`
- `style <id>` — e.g. `style winter`, `style gothic`
- `critter <id> [style <styleId>]`
- `prop <id> [style <styleId>]`
- `layer <id> [style <styleId>]`

Options:

| Flag | Meaning |
| --- | --- |
| `--json` | Emit the complete deterministic plan as JSON. Use `npm run --silent` (or call `tsx` directly) when piping stdout into a JSON parser, because npm prints its script banner to stdout otherwise. |
| `--scaffold <dir>` | Preflight and write exclusive-create starter files under `<dir>` mirroring repo-relative paths. Existing files are never overwritten. |
| `--seed <integer>` | Deterministic seed recorded in the plan and scaffold defaults (default `1337`). |
| `--style <styleId>` | Style modifier equivalent to inline `style <styleId>` for non-style requests. |
| `--root <dir>` | Inspect a different checkout (advanced/tests). |
| `-h`, `--help` | Print usage and exit 0. |

Request/subject ids must be lowercase identifiers using letters, digits and single hyphens (`[a-z0-9]+(?:-[a-z0-9]+)*`). Errors print `village-author: ...` to stderr and exit 1; failed scaffold writes happen before any file output and leave no partial files behind.

## Typed building registry and composition

**Start every building change in**
[`buildingRegistry.ts`](../../apps/web/src/village-engine/buildingRegistry.ts).
It is the pure, typed single source of truth (no Three.js/DOM imports) consumed
directly by layout resolution, the live scene and authoring:

- `BUILDING_KINDS`, `BUILDING_DEFINITIONS`, `BUILDING_LIFECYCLE_STATES`,
  `BUILDING_ENVIRONMENT_STYLES`, `BUILDING_LIVE_BUILDER_IDS` and
  `BUILDING_PLACEMENT_RULES` / `BUILDING_UPGRADE_RULES` are the single source
  for live building ids, titles, silhouettes, placement/upgrade rules, live
  builder selection, seasonal style tokens and attachment sockets. **Change one
  definition:** edit `BUILDING_DEFINITIONS.<kind>` (add `placement` rules for
  base terrain/height classification and/or `upgrade` rules for
  neighbor-triggered evolution, plus its attachments). `resolve.ts`
  classifies and upgrades through `classifyBuildingPlacement` /
  `resolveBuildingUpgrade`; keep no private building switch tables there.
  `buildings.ts` derives live builder dispatch from the registry too.
- Each live definition declares exactly one explicit **`liveBuilder`**
  (`BuildingLiveBuilderId`). `buildings.ts` owns the exhaustive
  `Record<BuildingLiveBuilderId, LiveBuildingBuilder>` table and dispatches
  through `definition.liveBuilder`; adding a kind with a new live builder id
  fails typecheck until its builder is implemented. Live kinds must not require
  a Studio builder; do not point `liveBuilder` at a Studio hero builder or claim
  a live mesh uses `createHeroCottage` when it does not.
- **Live product, Studio optional preview:** live buildings are composed in
  `buildings.ts` (for example `liveCottage`, `liveChapel`, `liveInn`), while
  Hero Studio's optional `?studio=<id>` previews are registered in
  `studioAssets.ts` / `studio.ts`. Studio metadata (asset ids, labels, camera
  framing and full-detail `studioBuilder` selection) never lives on
  `BUILDING_DEFINITIONS`; `STUDIO_BUILDING_DEFINITIONS` and `STUDIO_ASSETS`
  carry it, and `STUDIO_ASSETS` currently exposes `cottage` plus the critters.
  The live `inn` and live `cottage` tiers share the live-safe
  `halfTimberHouse.ts` builder composed from the shared kit, `sketchGeometry.ts`
  and live-scope registry attachments (`heroCottage.ts` is only the Studio
  wrapper and is never imported by live modules). Do not add new live features
  on Studio-only paths.
- Each definition composes **lifecycle** (`blueprint | building | complete |
  burning | ruined` with shared blueprint/scaffolding/fire/rubble/wear sockets
  and tier visibility), **styles/environment** (`bloom | high_water | winter`
  roots, dressing nodes, tokens derived from `seasonVisuals.ts` and preserved
  reads such as settlement structures, land-history desire trails, warm windows
  vs fire, fog legibility and high-water separation) and **attachments** (identity/dressing sockets with
  state/season filters, dynamic flags, object names, `scope: "studio"` for
  Studio-only sockets and draw budgets). Attachments describe the real mounted
  nodes; keep their `objectNames` in lockstep with the handcrafted geometry.
- `composeBuilding(definition, { state, wear, season, dusk, scope })` returns
  the pure composition consumed by `buildings.ts` and Studio previews. It
  defaults to live `scope: "live"` and filters out `scope: "studio"` sockets
  such as `courtyard-base` unless the caller explicitly requests
  `scope: "studio"`. Live builders mount identity/dressing sockets through
  `compositionHasAttachment(composition, id)` while keeping their handcrafted
  watercolor geometry. Live base meshes compose the actual lifecycle/season and
  rebuild only on discrete lifecycle changes; continuous wear stays on
  overlays and living paint. `BUILDING_DEFINITIONS.cottage` proves live
  composition while `STUDIO_ASSETS.cottage` in `studio.ts` proves the optional
  Studio preview and `BUILDING_ENVIRONMENT_STYLES.winter` proves the existing
  winter style.
- `npm run village:author` imports the typed registry/contract modules directly
  for this checkout, replacing fragile source parsing of building kinds,
  lifecycle states, Studio metadata, seasons and visual signals. Plans include a
  `registry-composition` decision listing attachments, lifecycle and environment
  roots; `--root` alternate checkouts retain the source-scan fallback.
- Runtime validation lives in
  [`buildingRegistry.test.ts`](../../apps/web/src/village-engine/__tests__/buildingRegistry.test.ts)
  (registry completeness, placement/upgrade table coverage for every
  `BuildingKind`, live builder coverage of every `BuildingKind`,
  attachment-driven socket mounting),
  [`studioIsolation.test.ts`](../../apps/web/src/village-engine/__tests__/studioIsolation.test.ts)
  (live modules import no Studio modules, live scope omits Studio sockets,
  lifecycle rebuilds, Studio cottage preview), and
  [`winterAuthoring.test.ts`](../../apps/web/src/village-engine/__tests__/winterAuthoring.test.ts),
  plus `authoringMatrix.test.ts`, `liveBuildingStates.test.ts` and
  `apps/web/src/test/villageAuthor.test.ts`.

## Live scene wiring

A new building kind or style must land on the live village path:

- **Layout:** `resolve.ts` classifies and upgrades buildings from registry rules over the edited place; `environment.ts` / `place.ts` compile explicit placements; `scenePlan.ts` derives placed buildings, roads, walls, bridges and village props.
- **Live scene and visual layers:** `buildings.ts` builds live meshes and dispatches by `liveBuilder`; `stateParts.ts` supplies shared lifecycle/wear parts; `seasonVisuals.ts` + `buildingRegistry.ts` drive seasonal dressing; `paint.ts` / `kit.ts` provide shared watercolor materials; `fabricRenderer.ts`, `paintMarks.ts`, `atmosphere.ts` and `postprocess.ts` own ground, atmospheric and wash layers. `scene.ts` mounts layers, reads observation/layout and calls `dispose()` on everything. Live building visuals are mounted through `VillageMeshLayer`/`buildings.ts`, not by a separate simulation pass.
- **Simulation coupling:** if the building changes resident decisions, jobs, production or project rules, change village core (`packages/core/src/village/sim/`) and the runtime (`runtime.ts`) through the existing typed rules and `apply_environment` path, not through scene code. `packages/core` receives no Three.js/DOM or presentation state.
- **Visual contract:** continuous values go through `visualContract.ts` (`SIM_VISUAL_SIGNALS`, `computeLivingPaintParams`) and `docs/village/VISUAL_READ_CONTRACT.md` before adding draws or GLBs. Register a new signal or cost budget there first.

## What the plan contains

JSON output (`version: 1`) includes:

- `request` — normalized kind, subject, display name, style modifier and seed.
- `classification` and `target` — whether the request maps to existing content (`existing-building`, `existing-building-equivalent`, `existing-style`, ...) or needs new content (`new-building`, `new-style`, ...), with the target id, exact/equivalent status and integration strategy.
- `summary` — short actionable framing, including whether an existing style/kind is being extended.
- `artisticDecisions` — identity (distant landmark + close simulation detail), proportions/height tier, luminous watercolor palette and ink, craft/parts/batching, existing-content decision, runtime/disposal budget and, for registered kinds, a `registry-composition` decision listing lifecycle states, environment roots/winter dressing nodes/preserved reads and attachment ids.
- `existingContent` — exact/alias matches with file evidence and line samples, closest equivalents, style status and the current inventory (`buildingKinds`, seasons, Studio assets, lifecycle states, terrain kinds, visual signals, hero manifest ids). Reference guidance files (`AGENTS.md`, `WORKFLOW.md`, `AUTHORING.md`) and the author tool itself are excluded from evidence so the planner cannot cite its own instructions as existing content.
- `integration` — ordered real repository files with `create` / `edit` / `verify`, whether each exists, symbols and specific changes; `integrationFiles` is the flat path list.
- `stateCoverage` and `layerCoverage` — lifecycle (`blueprint`, `building`, `complete`, `burning`, `ruined`, `recovery`), wear (age, scorch, overgrowth), seasons (`bloom`, `high_water`, `winter`), visibility/fog and Dusk/lighting states, plus the authoring-matrix layers (identity, lifecycle, wear, weather/ground, visibility, lighting/motion, runtime budget, Studio/live integration, persistence).
- `exclusions` — explicit non-goals (for example blueprint is a Studio-only preview, persistence remains village v2 save, no shared-room/archived storybook routes, no duplicate season id).
- `validation` — shell commands, Studio/live URLs and manual live-village checks (`validationCommands` mirrors the shell command list). Hermetic tests do not use golden PNG comparisons.
- `scaffold` — whether scaffold output was requested, strategy `exclusive-create-no-overwrite`, file paths/sizes and written paths.
- `nextSteps` — ordered implementation and proof reminders.

Text output prints the same plan in readable sections.

## Existing content and examples

### `building church`

The planner scans `resolve.ts`, `buildings.ts`, `buildingRegistry.ts`, `studioAssets.ts`, the hero manifest, docs, fixtures and tests. It finds no `BuildingKind "church"` and no exact `church` evidence, but recognizes the semantic equivalent `chapel`:

- classification: `existing-building-equivalent`, target `chapel` (`integrationStrategy: "extend-existing"`)
- evidence: `resolve.ts`, `buildings.ts`, `buildingRegistry.ts`, `docs/village/HERO_CRAFT.md`, village fixtures/tests, ...
- rationale: a church is already the shared civic equivalent of the hilltop `chapel` upgrade, so extend that kind and preserve its shared civic role rather than adding a duplicate `BuildingKind`.
- integration: extend `BUILDING_DEFINITIONS.chapel` attachments/lifecycle/identity in `buildingRegistry.ts` and `liveChapel` in `buildings.ts`, verify `resolve.ts` placement/upgrade, wire any optional Studio preview in `studioAssets.ts`/`studio.ts` (only if a full-detail Studio asset is useful), keep the reachable fixture/assertions in `authoringMatrix.test.ts` / `liveBuildingStates.test.ts`, update `docs/village/HERO_CRAFT.md` and `visualContract.ts` if a new visual signal or cost is added.
- artistic decisions: bell gable legible above neighboring roofs (distant identity), recessed leaded window catching warm dusk light (close detail), 1.95–2.25 height tier, shared `VillageMaterialKit` materials and luminous palette (`#fbf4e4`, `#efe6d3`, `#c2ccd1`, ...), real 3D sketch/parts relief, `mergeStaticGroup`, dynamic fire overlay, lifecycle/wear/season composition.
- validation includes `npm run check:village`, `npm run check`, `npm run village -- inspect --seed 42 --json`, the matching village action proof, Studio URLs (`?studio=cottage`, critters) and live `/village` checks at phone 390×844 and desktop.

If a request names a genuinely new building (for example `building spire`), classification is `new-building`: add one `BUILDING_DEFINITIONS.<kind>` record in `buildingRegistry.ts` with its `BuildingKind`, `liveBuilder`, `placement`/`upgrade` rules and attachments; add the live builder to `buildings.ts`'s `Record<BuildingLiveBuilderId, LiveBuildingBuilder>` table; add any kind-specific wiring where live layers still switch on kind (for example `scene.ts` titles/props, `seasonVisuals.ts` if seasonal, `visualContract.ts` if a new signal), a reachable village action proof, an `authoringMatrix.test.ts` silhouette entry and tests. `resolve.ts` consumes the registry tables, so do not add private switches there unless a new placement/neighborhood signal is required. Studio is optional close-up inspection: if a full-detail preview is useful, add Studio metadata/builder wiring in `studioAssets.ts`/`studio.ts`, but land and verify the live path first and never make it depend on Studio-only modules.

### `style winter` vs a new style

`style winter` is detected as **existing**, not a new style:

- classification: `existing-style`, target `winter`, exact existing; `existingContent.style` reports `existing: true`, `matchedId: "winter"`, existing style ids `bloom`, `high_water`, `winter`.
- evidence includes `seasonVisuals.ts`, `buildings.ts` (`season-winter-dressing` / frost drifts / bare twigs), `buildingRegistry.ts`, `atmosphere.ts`, `scene.ts` (`WINTER_*` lighting/fog constants), `visualContract.ts`, `scenePlan.ts` / `view.ts` and tests.
- summary explicitly says this is **distinctly NOT a new style**: extend existing winter entries/layers in place; do not add a duplicate `VillageSeason` value or change the simulation calendar.
- decisions give concrete existing constants to tune conservatively (terrain `#dfeae7`, water `#8aadc0` flow ×`0.78`, sway ×`0.62`, wind ×`1.2`, blossom density `0`, reed density `0.4`, frost density `1`, overgrowth bias `0.03`, season winter bg/sun/hemi `#eef3f8`/`#dfeaf8`/`#e3ecf7`, fog `30/74`, wetness `0.9`).
- artistic requirement: frost on exposed edges and sparse stems while preserving land-history desire trails, settlement structures, warm windows, fog legibility and lifecycle exclusivity; high water stays separate.
- integration: edit `seasonVisuals.ts`, `buildings.ts`, `atmosphere.ts`, targeted tests, keep winter authoring checks in `winterAuthoring.test.ts`; verify `scene.ts`, `visualContract.ts`, `VISUAL_READ_CONTRACT.md`, `VillageHud.tsx`, and preserve the simulation calendar (`seed 42` reaches winter through village season rules).
- exclusions explicitly preserve the simulation calendar, keep high water/lifecycle separate, keep blueprint Studio-only and keep the village v2 save.

`style gothic` (or any id absent from `VillageSeason`/aliases) classifies as `new-style`:

- `existingContent.style.existing` is `false`.
- The plan adds a pure style contract (`apps/web/src/village-engine/gothicStyle.ts`), registers the read/cost in `visualContract.ts` + `docs/village/VISUAL_READ_CONTRACT.md` first, derives palette tokens in `palette.ts`, extends shared `kit.ts`/`paint.ts`/`buildings.ts`/`scene.ts`, and verifies `seasonVisuals.ts` and the simulation calendar remain unchanged unless explicitly seasonal.
- It still preserves bloom/high_water/winter, settlement/trail/fog reads, warm-window vs fire distinction, lifecycle layers and village v2 persistence.

## Safe scaffold output

`--scaffold <dir>` writes repo-mirrored starter files under `<dir>`:

- **building** — `apps/web/src/village-engine/hero<Name>.ts` (when that module is not already present) and `apps/web/src/village-engine/__tests__/hero<Name>.test.ts`. The module is a usable deterministic builder contract (`createHero<Name>(seed, options)` with `includeBase`, shared `kit`, lifecycle `state`, `wear`, `season`, `roofVariant`, `group`/`update`/`dispose`), composes `sketchGeometry`, lifecycle `stateParts`, static `mergeStaticGroup` batching, dynamic fire overlay and disposal. For `building church`, files are `heroChapel.ts` and `__tests__/heroChapel.test.ts`. Wire the live builder into `buildings.ts` / `buildingRegistry.ts` before treating it as playable; Studio preview stays optional.
- **existing style** — a targeted test scaffold only (for winter: `apps/web/src/village-engine/__tests__/winterAuthoring.test.ts`) that proves existing-season preservation, palette/read distinctions and normalized transitions. It does **not** create a duplicate style module for existing winter.
- **new style** — a pure `<slug>Style.ts` contract (id, read metadata, cost budget, preserved reads, palette tokens) plus its test.
- **critter / prop / layer** — a starter module (`hero<Name>Critter.ts`, `<slug>Prop.ts`, `<slug>Layer.ts`) plus test with deterministic bounds/budget/disposal contracts.

Scaffold safety rules:

1. Every destination is preflighted before any directory or file is created.
2. If any destination exists, the command exits 1 with `refusing to overwrite existing scaffold destination: ...`, writes nothing and leaves existing content untouched.
3. Writes use Node's exclusive create flag (`flag: "wx"`); a failure cleans up only files created during that invocation.
4. A destination path that is an existing file (not directory) is rejected.
5. The repository root is never mutated unless you explicitly point `--scaffold` at it. No scaffold file changes game behavior by itself.

## Implementing and verifying a plan

Follow the returned integration order; do not treat a Studio-only preview as live integration.

1. **Check existing content first.** Reuse/extend existing kinds/seasons and shared roles (`church -> chapel`, existing winter, existing visual layers) unless a distinct role is explicitly requested.
2. **Implement craft and integration.** Use the shared `VillageMaterialKit`/textures once per scene, `sketchGeometry.ts`/`parts.ts`/`stateParts.ts`, static batching (`mergeStaticGroup`/`mergeOwned`), `userData.dynamic = true` for animated FX, zero per-frame allocations and idempotent `dispose()` for every subsystem. Keep simulation outcomes in `packages/core/src/village/sim/` and rendering/input/disposal in `apps/web/src/village-engine/`.
3. **Cover the authoring matrix.** Prove construction, completion, fire, ruins and recovery across bloom/high_water/winter and Day/Dusk; keep blueprint Studio-only; check fog and high water separately from lifecycle; preserve warm windows vs fire, settlement structures and land-history desire trails; record exclusions.
4. **Prove reachability headlessly.** Use the village CLI with a committed action array (or a test fixture for layout resolution) to prove the structure is reachable through player actions on the edited place:
   ```bash
   npm run village -- apply --seed 42 --file /tmp/actions.json --json
   npm run village -- step --seconds 49 --seed 42 --json
   npm run village -- inspect --seed 42 --json
   ```
   Add a silhouette entry in `authoringMatrix.test.ts` for each new building kind and keep reachable layout/state assertions in the village tests.
5. **Run validation.** At minimum:
   ```bash
   npm run check:village
   npm run check
   npm run village -- inspect --seed 42 --json
   npm run village:loop      # targeted check + inspect + optional studio capture
   npm run village:perf      # measure frame cost / draw calls after scene changes
   ```
   Inspect `/village` at phone size (`390×844`) and desktop in the live scene, and `/village?studio=<id>` for close-up asset review across `complete`/`building`/`ruined`/`burning` and `dusk=1`. Do not add golden PNG comparisons to hermetic tests.
6. **Report** the implementation, visual proof, measured cost and any skipped checks.

## Related files

- Planner: `scripts/village-author.ts` (`npm run village:author`)
- Registry and composition: `apps/web/src/village-engine/buildingRegistry.ts`
- Live scene and layers: `apps/web/src/village-engine/buildings.ts`, `scene.ts`, `scenePlan.ts`, `visualContract.ts`
- Tests: `apps/web/src/test/villageAuthor.test.ts`, `apps/web/src/village-engine/__tests__/buildingRegistry.test.ts`, `winterAuthoring.test.ts`, `visualContract.test.ts`, `authoringMatrix.test.ts`
- Contract and matrix: [`VISUAL_READ_CONTRACT.md`](VISUAL_READ_CONTRACT.md)
- Craft reference: [`HERO_CRAFT.md`](HERO_CRAFT.md)
- Workflow and CLI/MCP contract: [`WORKFLOW.md`](WORKFLOW.md), [`CONTRACT.md`](CONTRACT.md)

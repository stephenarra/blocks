# Village Hero Craft — Scaling Architecture & Playbook

This document defines how we scale the **pen-and-ink + watercolor storybook** craft bar proven on the Hero Half-Timbered Cottage ([heroCottage.ts](../../apps/web/src/village-engine/heroCottage.ts)) across all village buildings, props, and woodland critters — while keeping frame times fast and authoring modular. The live `/village` is the product: live construction comes from `liveBuilder` + `composeBuilding()`, and Hero Studio is an optional close-up inspection harness, not a second building system. Do not add new live features on Studio-only paths.

---

## 1. The Visual Craft Bar (What Makes It Work)

1. **Real 3D Architectural Relief (No Flat Boxes)**
   - Every structural seam that gets a dip-pen line in the reference illustration must be real 3D geometry: proud corner quoins, recessed arched doors with stone voussoirs, jettied upper floors on timber corbels, proud half-timber beams & diagonal braces, exposed rafter tails, ridge cap tiles, and recessed multi-pane shuttered windows.
   - All major geometry is built through [sketchGeometry.ts](../../apps/web/src/village-engine/sketchGeometry.ts) (`createSketchBox`, `createSketchRoof`, `createSketchCylinder`, `createSketchPlank`, `wobbleGeometry`, `createInkEdges`) so no ruler-straight edges exist.

2. **Luminous Sunlit Watercolor Key (Avoid Multiply-Dark Traps)**
   - Procedural Canvas textures in [textures.ts](../../apps/web/src/village-engine/textures.ts) (`stone`, `plaster`, `shingle`, `timber`, `thatch`) already carry mid-tone pigment. Always pair them with **bright, warm multiply tints** so sunlit faces glow instead of turning muddy or charcoal:
     - Sunlit cream plaster: `#fbf4e4`
     - Light limestone / quoins: `#e6decb` / `#efe7d5`
     - Weathered oak / dark timber: `#d4ad82` / `#b58c64`
     - Terracotta roof tiles: `#de825e` (with tiled slope UVs on `createSketchRoof`)
   - Keep shadow sides luminous using a generous warm hemisphere fill + subtle cool slate-blue rim light (`#b2c8e0`).

3. **Crisp Dip-Pen Linework**
   - Combine 3D architectural `createInkEdges` (`#2a1f18`, opacity `0.72`, threshold `22°`) with the screen-space Sobel + wet-edge watercolor paper pass in [postprocess.ts](../../apps/web/src/village-engine/postprocess.ts).

---

## 2. Core Infrastructure (`apps/web/src/village-engine/`)

| Module | Responsibility |
| --- | --- |
| [kit.ts](../../apps/web/src/village-engine/kit.ts) | **Shared `VillageMaterialKit`**: Allocates `createVillageTextures()` and all canonical wash/ink/glass materials **once per scene** (never per building). Exposes `dispose()`. |
| [parts.ts](../../apps/web/src/village-engine/parts.ts) | **Modular Architectural Parts**: Composable, seed-driven 3D parts (`addCornerQuoins`, `addArchedDoor`, `addLeadedWindow`, `addHalfTimberFrame`, `addChimneyStack`, `addLeanToPorch`, `addDryStoneWall`) that consume a `VillageMaterialKit`. |
| [buildingRegistry.ts](../../apps/web/src/village-engine/buildingRegistry.ts) | **Live Typed Building Registry & Composition**: pure `BUILDING_KINDS`/`BUILDING_DEFINITIONS`, `liveBuilder` selection, shared lifecycle/wear sockets, seasonal environment styles (`BUILDING_ENVIRONMENT_STYLES`) and `composeBuilding()` consumed by `buildings.ts` and `village:author`. Definitions carry no Studio camera fields or `studioBuilder`; `composeBuilding()` defaults to live scope and filters `scope: "studio"` sockets unless asked for Studio scope. Live bases compose actual lifecycle/season and rebuild only on discrete lifecycle changes while wear stays on overlays/living paint. Live `cottage` and live `inn` both use the shared live-safe `halfTimberHouse.ts` builder (housing tiers + inn clock/bell landmark) composed from live-scope registry attachments; `heroCottage.ts` is the Studio-only wrapper. |
| [studioAssets.ts](../../apps/web/src/village-engine/studioAssets.ts) + [studio.ts](../../apps/web/src/village-engine/studio.ts) | **Optional Hero Studio preview**: pure Studio asset ids/metadata/camera framing and the close-up workbench. Studio `?studio=cottage` renders the full-detail `createHeroCottage` wrapper around the shared `halfTimberHouse.ts`; live modules (`scene.ts`, `buildings.ts`, `session.ts`, `VillageHud.tsx`, `buildingRegistry.ts`, `halfTimberHouse.ts`, core) must not import Studio modules. |
| [batch.ts](../../apps/web/src/village-engine/batch.ts) | **Bake-on-Build Static Batching**: `mergeStaticGroup(group)` merges all static `THREE.Mesh` children by shared material and all static `THREE.LineSegments` into a single ink-edge draw call, leaving `userData.dynamic === true` nodes (smoke, sails, glow) untouched. |
| [studio.ts](../../apps/web/src/village-engine/studio.ts) | **Multi-Asset Hero Studio**: Inspect any registered asset up close at `/village?studio=<id>` (e.g. `?studio=cottage`) with orbit/zoom, Day/Dusk toggle, and `WatercolorComposer`. |

---

## 3. Building States & Environmental Wear (Gold-Standard Contract)

[halfTimberHouse.ts](../../apps/web/src/village-engine/halfTimberHouse.ts) (with the Studio wrapper [heroCottage.ts](../../apps/web/src/village-engine/heroCottage.ts)) is the **canonical reference implementation** that every new building should follow.

Every hero building accepts `(seed, options)` with:
```ts
export type BuildingLifecycleState =
  | "blueprint"
  | "building"
  | "complete"
  | "burning"
  | "ruined";

export interface BuildingWear {
  age?: number;        // 0..1 (fresh -> weathered/crooked/mossy)
  scorch?: number;     // 0..1 (clean -> soot-stained)
  overgrowth?: number; // 0..1 (tended -> moss/ivy/wildflowers)
}
```

How states compose with **zero model duplication**:
- **Structural tiers (`parts.ts`)**: Compose buildings in 4 tiers (`foundation`, `groundShell`, `upperTimber`, `roof`).
  - `blueprint`: `foundation` + staked corner pegs + lumber pile.
  - `building`: `foundation` + `groundShell` + `upperTimber` + reusable `addScaffolding(group, kit, bounds, seed)` (crooked timber poles, plank walkways, ladder, optional timber hoist).
  - `ruined`: `foundation` + `groundShell` (omitting upper timber & roof) + reusable `addRubbleAndOvergrowth(group, kit, bounds, seed)` (jagged broken capstones, fallen rubble, moss/shrub tufts).
- **Dynamic FX overlays (`userData.dynamic = true`)**:
  - `burning`: mounts reusable `createFireOverlay(bounds, seed)` (animated layered watercolor flames + rising dark charcoal smoke puffs) on top of the batched building without re-merging static geometry.
- **Studio State Switcher (optional preview)**: Every registered asset in `/village?studio=<id>` can be inspected across `Complete | Building | Ruined | Burning` and `Day | Dusk`. This is close-up inspection only; live behavior is verified in `/village`.

## 4. Procedural Variation Rules

Every hero building accepts `(seed: number, kit: VillageMaterialKit, options?)` and varies deterministically without allocating new GPU materials:
- **Roof palette**: Pick from shared kit variants (`terracotta`, `thatch`, `slate`).
- **Silhouette asymmetry**: Vary lean-to porch side (`left` / `right` / `none`), chimney placement, shutter open angles, and settle tilt (`±0.022 rad`).
- **Props & dressing**: Seed-gated crates, barrels, terracotta herb pots, and flowerboxes.
- **Context awareness**: Buildings receive `includeBase: false` inside the live village (where sculpted terrain + `fabricRenderer.ts` provide cobbles, stairs, and fences) and `includeBase: true` inside the Hero Studio vignette.

---

## 4. Performance Budget & Contracts

- **Draw calls per hero building**: After `mergeStaticGroup(group)`, a full hero building targets **≤ 16 draw calls** (measured hero cottage with courtyard vignette: 15 shared-material meshes + 1 merged ink mesh; live village reuses the scene kit), down from ~180 unbatched draw calls. Keep the registry `costBudget.staticDrawBudget` in sync with measured counts.
- **Zero per-building textures**: All buildings share one `VillageMaterialKit` owned by `VillageMeshLayer` (or `studio.ts`).
- **Zero per-frame allocations**: `update(elapsed, duskFactor)` only mutates existing transforms and uniform/emissive scalars.
- **Strict disposal**: Every building's `dispose()` disposes only its own merged/dynamic geometries (never the shared `VillageMaterialKit`).

---

## 5. The Hero Craft Iteration Loop

When upgrading a building or critter to the Hero Craft bar:
1. **Build the live path first**: register the live `BuildingKind`/`liveBuilder` + attachments in `buildingRegistry.ts`, implement the live builder in `buildings.ts` (or critter path) using the shared `VillageMaterialKit`, `parts.ts`, and `sketchGeometry.ts`, then run `mergeStaticGroup`/`mergeOwned` for static batching.
2. **Compose the shared craft language**: reuse shared kit materials and modular parts; keep watercolor look and lifecycle/wear overlays from `composeBuilding()` (live scope filters Studio-only sockets).
3. **Optional Studio preview**: if close-up inspection helps, add Studio metadata/asset wiring in `studioAssets.ts`/`studio.ts` (`STUDIO_ASSETS`, camera framing) and inspect at `/village?studio=<id>`. Never treat a Studio-only preview as live integration or add live features only there.
4. **Iterate in the live village**: verify `/village` at phone 390×844 and desktop across construction, completion, burning, ruins, recovery, seasons, dusk and high water, then run `village:perf` when visuals/geometry change.
5. **Verify**: `npm run check:village` / `oxlint` / `vitest` / `typecheck` must be green. Do not refresh visual baselines or weaken perf budgets to hide regressions.

---

## 6. Asset Rollout Checklist

- [x] **Inn / Hero Half-Timbered Cottage** (`?studio=cottage` optional Studio preview via the `createHeroCottage` wrapper; live `cottage` tiers and live `inn` share `halfTimberHouse.ts`)
- [x] **Stone-and-Thatch Cottage** (live `cottage` uses the shared hero-grade builder; `?studio=cottage` previews the same geometry with the Studio vignette)
- [ ] **Bakery** (`bakery` — tall brick oven chimney, striped awning, bread sign)
- [ ] **Harbor / Dockside Cottage & Crane** (`dock`)
- [ ] **Stone Watchtower with Scaffolding & Timber Hoist** (`tower`)
- [ ] **Windmill** (`windmill` — battered stone drum, timber-framed sails)
- [ ] **Coastal Lighthouse** (`lighthouse` — banded stone tower, gallery, rotating lantern)
- [ ] **Hilltop Chapel** (`chapel` — buttresses, bell gable, rose window)
## 7. Related plans

- **In flight:** [PLAN_PROCEDURAL_CRAFT.md](PLAN_PROCEDURAL_CRAFT.md) (recipe-driven massing and ink→wash reveal), [PLAN_BUILDING_EVOLUTION.md](PLAN_BUILDING_EVOLUTION.md) (M3 compounds and sim-triggered transforms).
- **Shipped delegate briefs (historical):** [archive/plans/PLAN_WORLD_POLISH.md](archive/plans/PLAN_WORLD_POLISH.md) (dressing stability, shoreline flow, height hierarchy, critter pathing), [archive/plans/PLAN_HERO_CHARACTER.md](archive/plans/PLAN_HERO_CHARACTER.md) (Hero Studio critter craft loop; live species are in `studio.ts`).


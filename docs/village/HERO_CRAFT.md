# Village Hero Craft — Scaling Architecture & Playbook

This document defines how we scale the **pen-and-ink + watercolor storybook** craft bar proven on the Hero Half-Timbered Cottage ([heroCottage.ts](../../apps/web/src/village-engine/heroCottage.ts)) across all village buildings, props, and woodland critters — while keeping frame times fast and authoring modular.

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
| [batch.ts](../../apps/web/src/village-engine/batch.ts) | **Bake-on-Build Static Batching**: `mergeStaticGroup(group)` merges all static `THREE.Mesh` children by shared material and all static `THREE.LineSegments` into a single ink-edge draw call, leaving `userData.dynamic === true` nodes (smoke, sails, glow) untouched. |
| [studio.ts](../../apps/web/src/village-engine/studio.ts) | **Multi-Asset Hero Studio**: Inspect any registered asset up close at `/village?studio=<id>` (e.g. `?studio=cottage`) with orbit/zoom, Day/Dusk toggle, and `WatercolorComposer`. |

---

## 3. Building States & Environmental Wear (Gold-Standard Contract)

[heroCottage.ts](../../apps/web/src/village-engine/heroCottage.ts) is the **canonical reference implementation** that every new building should follow.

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
- **Studio State Switcher**: Every registered asset in `/village?studio=<id>` can be inspected across `Complete | Building | Ruined | Burning` and `Day | Dusk`.

## 4. Procedural Variation Rules

Every hero building accepts `(seed: number, kit: VillageMaterialKit, options?)` and varies deterministically without allocating new GPU materials:
- **Roof palette**: Pick from shared kit variants (`terracotta`, `thatch`, `slate`).
- **Silhouette asymmetry**: Vary lean-to porch side (`left` / `right` / `none`), chimney placement, shutter open angles, and settle tilt (`±0.022 rad`).
- **Props & dressing**: Seed-gated crates, barrels, terracotta herb pots, and flowerboxes.
- **Context awareness**: Buildings receive `includeBase: false` inside the live village (where sculpted terrain + `fabricRenderer.ts` provide cobbles, stairs, and fences) and `includeBase: true` inside the Hero Studio vignette.

---

## 4. Performance Budget & Contracts

- **Draw calls per hero building**: After `mergeStaticGroup(group)`, a full hero building targets **≤ 12 draw calls** (1 per shared material + 1 merged ink-edge `LineSegments` + animated parts), down from ~180 unbatched draw calls.
- **Zero per-building textures**: All buildings share one `VillageMaterialKit` owned by `VillageMeshLayer` (or `studio.ts`).
- **Zero per-frame allocations**: `update(elapsed, duskFactor)` only mutates existing transforms and uniform/emissive scalars.
- **Strict disposal**: Every building's `dispose()` disposes only its own merged/dynamic geometries (never the shared `VillageMaterialKit`).

---

## 5. The Hero Craft Iteration Loop

When upgrading a building or critter to the Hero Craft bar:
1. **Register in Studio**: Add the asset entry to `STUDIO_ASSETS` in [studio.ts](../../apps/web/src/village-engine/studio.ts).
2. **Compose from `parts.ts` + `kit.ts`**: Build the asset using shared kit materials and modular parts, then run `mergeStaticGroup(group)` for static batching.
3. **Inspect at `/village?studio=<id>`**: Capture a 3/4 daylight render (and dusk render for lit buildings) and critique silhouette, UVs, value key, and ink weight against the master reference.
4. **Iterate until it sings**: Fix proportions, UVs, or palette tints in tight passes.
5. **Wire into `buildings.ts` (or `critters.ts`)**: Pass the scene's shared `VillageMaterialKit` and verify `oxlint`, `vitest`, and `typecheck` are 100% green.

---

## 6. Asset Rollout Checklist

- [x] **Inn / Hero Half-Timbered Cottage** (`?studio=cottage`, wired to `inn`)
- [ ] **Stone-and-Thatch Cottage** (`cottage`)
- [ ] **Bakery** (`bakery` — tall brick oven chimney, striped awning, bread sign)
- [ ] **Harbor / Dockside Cottage & Crane** (`dock`)
- [ ] **Stone Watchtower with Scaffolding & Timber Hoist** (`tower`)
- [ ] **Windmill** (`windmill` — battered stone drum, timber-framed sails)
- [ ] **Coastal Lighthouse** (`lighthouse` — banded stone tower, gallery, rotating lantern)
- [ ] **Hilltop Chapel** (`chapel` — buttresses, bell gable, rose window)
## 7. Active Execution Plans & Runner Protocol

- **Orchestrator vs. Runner**: The orchestrating agent owns architecture, art direction, visual critique, and verification. Implementation tasks are delegated via `delegate_task` to `target: { providerInstanceId: "opencode", model: "opencode-go/deepseek-v4.1-flash" }` (`mode: "async"`, never polled). Always supply exact file paths, type contracts, color/proportion targets, and verification commands.
- **Track 1 — World Polish**: [PLAN_WORLD_POLISH.md](../../docs/village/PLAN_WORLD_POLISH.md) (stable per-cell environment dressing, crisp shoreline + flowing brook current, building height hierarchy, smooth non-spinning critter pathing).
- **Track 2 — Hero Character Craft Loop**: [PLAN_HERO_CHARACTER.md](../../docs/village/PLAN_HERO_CHARACTER.md) (sculpted Beatrix Potter Rabbit villager, articulated rig, held basket/lantern/timber props, `Idle | Walk | Carry | Chat` studio loop, and species rollout).


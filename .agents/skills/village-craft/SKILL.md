---
name: village-craft
description: Conventions, geometry kit architecture, Paint watercolor shaders, and animation patterns for the Beatrix Potter / Redwall 3D watercolor village in Blocks. Read before creating or editing 3D buildings, props, terrain, critters, or kits in apps/web/src/components/village/.
---

# Village Craft & 3D Kit Skill

## 1. Art Direction (Non-Negotiable)
- **Style**: Hand-painted **Beatrix Potter × Redwall** English Lake District storybook watercolor.
- **True 360° 3D only**: Every building, tree, bridge, prop, and villager must be a real 3D mesh that reads cleanly from any orbit angle. **Never use 2.5D rotating standees, billboards, or flat wallpapered boxes.**
- **Surface craft**: Build meshes with `Paint` (`apps/web/src/components/village/crossing/paint.ts`) using vertex colors + the shared watercolor/ink materials in `apps/web/src/components/village/watercolor3D.ts` (warm sepia `#50372f` inverted-hull ink outlines).
- **Characters**: Villagers are **clothed woodland critters** (Rabbit, Badger, Hedgehog, Otter) in `apps/web/src/components/village/critters/`. Wild meadow wildlife in `LivingNature3D.tsx` stays unclothed and smaller for scale contrast.

## 2. Architecture & File Map
- **Core simulation (zero-UI)**: `packages/core/src/village/`
  - `schema.ts`, `catalog.ts`, `rules.ts`, `economy.ts`, `visits.ts`, `combat.ts`, `cards.ts`, `synergies.ts`, `pathfinding.ts`, `gardens.ts`
  - Keep all gameplay state, HP, species/trait seeds, and activity derivation in `@blocks/core`.
- **3D Geometry Kits (build once per scene)**: `apps/web/src/components/village/`
  - `crossing/paint.ts` — `Paint` builder (`box`, `oval`, `rod`, `add`, `raw`, `build()`, `sheet`, `seeded`, `ink`).
  - `buildingParts.ts` — Shared watercolor palette constants (`PLASTER`, `STONE_A`, `OAK`, `THATCH_PALETTE`, etc.) and reusable architectural helpers (`addStonePlinth`, `addWindow`, `addArchedDoor`, `addFlowerPot`).
  - `storybook3DKit.ts` — Aggregates and disposes all building/foliage/wall kits (`buildStorybook3DKit()`).
  - Individual kit modules: `treeKit.ts`, `towerKit.ts`, `millKit.ts`, `marketKit.ts`, `wallKit.ts`, `gardenKit.ts`, `riverBridge.ts`, `townHallKit.ts`, `bankPlants.ts`, `storybookRock.ts`.
  - `critters/` — `types.ts`, `critterTraits.ts`, `critterProps.ts`, `critterKit.ts`, `critterRig.ts`, `critterAnimator.ts`.
- **Scene integration**: `PaintedVillage.tsx` owns the per-scene kit lifecycle (`useMemo` + `useEffect(() => () => kit.dispose(), [kit])`).

## 3. Geometry & Performance Rules
1. **Zero per-instance geometry allocation**: Always construct `Paint` geometries inside a cached kit builder once per scene and share the resulting `BufferGeometry` across instances. Never call `new Paint()` per villager, per building instance, or inside `useFrame`.
2. **Always dispose**: Every kit must expose a `dispose()` method that disposes every `BufferGeometry` it creates.
3. **Deterministic randomness**: Always use `seeded(n)` from `crossing/paint.ts` (never `Math.random()`) so meshes are reproducible across renders and tests.
4. **Vertex attributes**: `Paint.add()` converts indexed geometry to non-indexed, strips `uv`, computes normals if missing, and bakes vertex `color`. When merging custom geometries via `Paint.raw()`, ensure `position`, `normal`, and `color` attributes exist and are non-indexed.
5. **Polygon budgets**:
   - Individual critter part/outfit kits: keep compact (~1k–3k tris per assembled critter).
   - Hero buildings / trees / stone bridges: ~3k–9k tris per cached kit.
   - Verify no `NaN` vertices, finite bounding boxes, and zero stack overflows in unit tests.

## 4. Critter Rig & Animation Rules
- **Stable identity**: `species`, `traitSeed`, and `personality` live on `VillageAgent` in `packages/core/src/village/economy.ts` so critters never morph when transitioning between Day and Dusk.
- **Procedural variety**: Resolve per-critter variation deterministically via `resolveCritterTraits(species, traitSeed, personality, role)` (outfit swatch `0..2`, height/width micro-scale `0.94–1.08`, ear asymmetry, accessory toggles, cadence/phase quirks).
- **3-layer pose solver (`applyCritterPose`)**:
  1. Species locomotion gait (Rabbit hop-stride, Hedgehog waddle, Badger warden stride, Otter lope + tail rudder).
  2. Upper-body activity (`carry`, `handoff`, `chat`, `ward`, `repair`, `garden`, `fish`, `watchtower`).
  3. Personality & seeded micro-quirks (ear twitches, glances, warm flickering Dusk lantern).

## 5. Verification Workflow
- Fast village loop (rebuilds `@blocks/core`, runs village core tests, `web` typecheck, and village web unit tests):
  ```bash
  npm run check:village
  ```
- Full monorepo verification before finishing:
  ```bash
  npm run check
  ```
- When adding a new 3D kit, add it to `apps/web/src/test/villageKits.test.ts` so geometry non-emptiness, finite bounds, and clean `dispose()` are automatically verified.

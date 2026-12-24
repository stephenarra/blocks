# Procedural craft — Kasbah-grade beauty, village speed

Status: **approved direction** (Dec 2025). Complements [PLAN_BUILDING_EVOLUTION.md](PLAN_BUILDING_EVOLUTION.md) (how buildings combine and upgrade) with **how geometry is authored and animated**.

Read first: [HERO_CRAFT.md](HERO_CRAFT.md), [AUTHORING.md](AUTHORING.md), [VISUAL_READ_CONTRACT.md](VISUAL_READ_CONTRACT.md).

## What we are stealing from Kasbah

[Kasbah](https://kasbah.chirostudio.xyz/) nails four things we want in the live village:

1. **Massing first** — a few axis-aligned volumes define footprint and height; ornament is derived.
2. **Ink vs paint** — schematic/readable massing can diverge from the finished watercolor read (split compare, construction reveal).
3. **Style tables** — the same massing reads different with palette + part rules, not new hand-built meshes.
4. **Density without asset bloat** — reservations (door/window/lantern slots), instancing/batching, zero GLB dependency for structure.

Our differentiators stay: **24×24 settlement sim**, **lifecycle** (`blueprint → building → complete → burning → ruined`), **season/high-water/wear**, **registry-backed `composeBuilding()`**, and the existing **sketchGeometry + parts.ts + postprocess** watercolor stack.

## External patterns we adopt (and do not import)

We do **not** drop an off-the-shelf town generator into `/village`. External projects inform **pipeline shape** only; sim, evolution, ink-and-wash craft and registry composition stay Blocks-owned. See also [PLAN_BUILDING_EVOLUTION.md](PLAN_BUILDING_EVOLUTION.md) (combining kinds) and [PLAN_BUILDING_IDENTITY.md](PLAN_BUILDING_IDENTITY.md) (landmarks and silhouettes).

**Reference products (study, not dependencies):**

| Source | URL / repo | What to borrow |
| --- | --- | --- |
| Kasbah | [kasbah.chirostudio.xyz](https://kasbah.chirostudio.xyz/) | Massing-first authoring, ink vs wash presentation, style tables |
| ProceduralBuildingsThreeJS | [achrefelouafi/ProceduralBuildingsThreeJS](https://github.com/achrefelouafi/ProceduralBuildingsThreeJS) (MIT) | Blender-verified TS port, procedural city massing, modifier inputs as data |
| BasicProceduralBuilding | [achrefelouafi/BasicProceduralBuilding](https://github.com/achrefelouafi/BasicProceduralBuilding) (MIT) | Facade grid + seeded placement, diorama pedestal pattern |
| BuildingGeneratorThreeJS | [achrefelouafi/BuildingGeneratorThreeJS](https://github.com/achrefelouafi/BuildingGeneratorThreeJS) (MIT) | `kit.glb` + `kit_manifest.json`, one `InstancedMesh` per part/material |

**Concept mapping (Chiro-style → Blocks):**

| External concept | Chiro/Kasbah source | Blocks module | Adoption status |
| --- | --- | --- | --- |
| Modifier / recipe inputs as pure data | Node-graph inputs, GUI | `proceduralRecipe.ts` (`BuildingRecipe`, `MassingBox`, `PartSocket`, `tierDeltas`) | **Shipped** (M0–M2) |
| Placement graph from data | `generator.ts` | `proceduralCivicCompose.ts` (`buildCivicFromRecipe`) + shared `halfTimberHouse.ts` house builder | **Shipped** |
| Architectural part kit | Exported `kit.glb` instances | `parts.ts` + `sketchGeometry.ts` (procedural meshes, not GLB structure) | **Shipped** |
| Socket → part dispatch | Facade cell rules | `proceduralSocketDispatch.ts` (`dispatchRecipeSockets`) | **Shipped** |
| Blender hash RNG | `rng.ts` (`BLI_hash_int_2d`) | Deterministic `seed` + `nextDerivedSeed` in socket dispatch | **Partial** (align when porting Blender spikes) |
| Instanced landmark kit | `kit.ts` + `kit.glb` + `kit_manifest.json` | `parts.ts` + `batch.ts` (`mergeStaticGroup`); hero GLBs under `public/models/village/hero/` (critters/props); **trade landmarks still procedural** | **Future** — optional `harbor-trade-kit.glb` for wheel, rack, vent, awning instances, registered in `public/models/village/hero/manifest.json` (`node scripts/village-asset-manifest.mjs`, budgeted by `villageAssetBudget.test.ts`) |
| Static batching by material | Per-material merge | `batch.ts` (`mergeStaticGroup`) | **Shipped** |
| Ink ↔ paint compare | Dev UX | Lifecycle reveal (M4), optional `?craft=1` | **Planned** (M4) |
| Horizontal compounds | Adjacent building merge | future tier/merge rules | **Partial** (bakery trade tier ladder shipped; compound merge rules future) |

**Do not import wholesale:**

- Full Chiro generators or PBR facade studios (wrong art direction, no `composeBuilding` / lifecycle).
- CityEngine, WFC village packs, or Kenney-style asset kits as live settlement meshes.
- GLB-first **structure** for every civic kind (contradicts perf + evolution goals in [HERO_CRAFT.md](HERO_CRAFT.md); GLB stays for admitted hero characters and optional landmark instances).

**Authoring habit:** spike a trade silhouette in Blender when needed (see `scripts/blender/`), measure boxes, transcribe into `HARBOR_*_RECIPE` and registry attachments — same workflow as archived porch/market captures, without replacing the live recipe path.

## Problem today

| Pain | Cause |
| --- | --- |
| New civic mesh = weeks | Each `BuildingLiveBuilderId` is a large handcrafted function in `buildings.ts` (~5k+ lines per family). |
| Upgrades/merges re-implement bodies | Housing tiers and adjacency change dimensions in builder code instead of shared recipes. |
| Beauty is uneven | Hero Studio cottage depth ≠ live LOD; trades vary in relief and ink discipline. |
| No fast authoring loop | No box-drawing or recipe file → mesh path for agents or designers. |

Infrastructure we **already** have: `sketchGeometry.ts`, `parts.ts`, `stateParts.ts`, `kit.ts`, `batch.ts`, `composeBuilding()`, `buildingRegistry.ts`. The missing layer is **data-driven massing + part placement** between registry definitions and Three.js builders.

## North star (player + author)

**Player:** Placing or completing a structure plays a short **ink → wash** reveal; at village zoom silhouettes read clearly; neighbors **merge** into compounds without z-fighting or duplicate chimneys.

**Author:** `npm run village:author -- building granary` scaffolds a **recipe** (massing boxes + style + sockets + registry row), not a 400-line builder. Tuning is editing boxes and socket lists, then running `check:village` + live screenshot.

## Architecture

```text
buildingRegistry.ts (kind, placement, upgrade, attachments, liveBuilder)
  → BuildingRecipe (pure data: massing, style, sockets, tier deltas)
  → proceduralCompose.ts (massing grid + part dispatch via parts.ts / sketchGeometry)
  → mergeStaticGroup + lifecycle overlays (stateParts.ts)
  → scene meshLayer (existing)
```

```mermaid
flowchart TB
  subgraph data [Pure data]
    R[BuildingRecipe]
    G[MassingGrid reserve/free]
  end
  subgraph compose [Compose]
    P[parts.ts sockets]
    S[sketchGeometry masses]
  end
  subgraph live [Live scene]
    L[composeBuilding attachments]
    M[mergeStaticGroup]
  end
  R --> G --> P
  R --> S
  L --> P
  P --> M
  S --> M
```

### 1. `BuildingRecipe` (new, pure TS)

Lives in `apps/web/src/village-engine/proceduralRecipe.ts` (no Three.js):

- **`MassingBox`** — building-local meters `[x0,y0,z0,x1,y1,z1]` (same spirit as Kasbah `Nt`).
- **`BuildingStyleId`** — watercolor palette + part density (`harbor-cottage`, `civic-timber`, `harbor-shed`, …).
- **`PartSocket`** — typed anchor on a face (`door`, `window-row`, `chimney`, `porch`, `sign`, …) mapped to `parts.ts` functions.
- **`tierDeltas`** — lodge/longhouse widen boxes or enable socket sets (pairs with `housingTier` in registry).
- **`mergeRules`** — optional hints when `applyExplicitAdjacencyUpgrades` merges neighbors (shared wall suppression, offset chimneys).

Recipes are deterministic for `(recipeId, seed, tier, facing)`.

### 2. `MassingGrid`

Occupancy + `reserve` / `free` tags for sockets (doors, windows, lanterns). Prevents overlapping detail and supports future **compound buildings** (two cottages → one market corner) without manual builder branches.

### 3. `proceduralCivicCompose.ts` + `halfTimberHouse.ts` (Three.js)

Civic trade live builders use `buildCivicFromRecipe(recipe, deps, building, composition)`;
the hero-grade housing family (`cottage` tiers + `inn`) uses the shared
`createHalfTimberHouse({ kit, seed, composition, … })` builder instead of a
second harbor-cottage recipe.

Responsibilities:

- Emit massing shells (`createSketchBox` / roof primitives) with shared materials from `VillageMaterialKit`.
- Mount sockets through existing `parts.ts` APIs (quoins, doors, windows, timber, chimney, porch).
- Honor `composition.tiers` and `compositionHasAttachment` for dressing (smoke, laundry, props).
- Mark `userData.dynamic` on animated subtrees only.

### 4. Registry integration

**Phase A (foundation — started):** recipes + grid + tests; civic trade recipes drive procedural composition, while the hero-grade cottage/inn geometry is shared through `halfTimberHouse.ts` (the former harbor-cottage recipe has been merged into it).

**Phase B (authoring speed):** `village:author --scaffold` writes `recipes/<id>.recipe.ts`; civic `liveBuilder` entries shrink to `buildCivicFromRecipe(recipe, …)`, while housing recipes map onto the shared `halfTimberHouse.ts` massing.

**Phase C (combining):** adjacency upgrades swap `recipeId` or apply `mergeRules` from [PLAN_BUILDING_EVOLUTION.md](PLAN_BUILDING_EVOLUTION.md) instead of alternate hand builders.

**Phase D (Kasbah-like UX — presentation only):**

| Effect | Implementation sketch |
| --- | --- |
| Ink ↔ paint compare | Optional HUD/dev toggle: postprocess skip wash on left half (clip rect), or lightweight ink-only overlay mesh — **no sim impact**. |
| Construction reveal | On lifecycle `building → complete`, animate wash uniform / clip plane over ink massing (reuse blueprint scaffolding from `stateParts.ts`). |
| Place-tool sketch | While dragging a structure placement, show massing boxes only (ghost); confirm → full recipe build. |

Simulation and layout stay unchanged; only presentation reads lifecycle.

## Combining buildings (procedural compounds)

Horizontal evolution, when added, should grow one placement through tiers; the legacy registry `upgrade` rules apply only to the height-grid resolver. Procedural addition:

1. **Merged massing** — union of neighbor recipes with interior boxes tagged `party-wall` (no windows).
2. **Shared style** — dominant neighbor sets `BuildingStyleId`; derived building gets new `recipeId` (`market-corner`, `twin-cottage`) in data.
3. **One compose pass** — single recipe compose call per final `ResolvedBuilding`, not two meshes offset.

## Authoring workflow (target)

```bash
npm run village:author -- building granary
# → suggests registry row + recipes/granary.ts massing + sockets

npm run check:village
npm run village -- screenshot --json   # gameplay + overview proof
```

Recipe files are **reviewable diffs** (boxes + sockets), not thousand-line meshes.

## Quality bar (non-negotiable)

- Same craft contract as [HERO_CRAFT.md](HERO_CRAFT.md): wobble once at build, luminous tints, ink edges, batch static geometry.
- Lifecycle and wear still from `stateParts.ts` / living paint — recipes do not fork fire/ruin paths.
- Draw-call budgets unchanged (`village:perf` peaks).
- Plain `/village` stays Studio-free; optional ink compare can ship behind `?craft=1` or dev inspect only.

## Milestones

| Milestone | Deliverable | Proof |
| --- | --- | --- |
| **M0** | `proceduralRecipe.ts` + tests | `proceduralRecipe.test.ts` green |
| **M1** | `proceduralCompose.ts` + shared house builder | **Shipped:** `liveCottage` and `liveInn` share `halfTimberHouse.ts` with `?studio=cottage`; civic recipes keep procedural composition |
| **M2** | Civic trades (workshop, mill, smokehouse, kiln, boathouse) as recipes | **Shipped:** `proceduralCivicCompose.ts` + registry recipes; live builders delegate to `buildCivicFromRecipe` |
| **M3** | Procedural **charm** — per-building variation, ambient age, weathering dressing | `proceduralCharm*.ts`, wear blend in `applyBuildingVisual`, `check:village` |
| **M4** | Micro-**motion** (sway, hanging props) + construction ink reveal | `proceduralSway.ts` tick in `buildings.ts`; optional ink compare |
| *(later)* | `village:author` recipe scaffold | agent-fast new families — not required for harbor polish |

## Files (expected)

| File | Role |
| --- | --- |
| `proceduralRecipe.ts` | Pure recipes, massing grid, validation |
| `proceduralCompose.ts` | Shared sketch-tool and layout types for recipe composition |
| `halfTimberHouse.ts` | Hero-grade half-timber cottage tiers + inn (live and Studio) |
| `recipes/*.ts` | One module per building family (optional split) |
| `buildingRegistry.ts` | Optional `recipeId` on definitions |
| `buildings.ts` | Thin `live*` dispatch to recipe / shared builders |
| `PLAN_BUILDING_EVOLUTION.md` | Horizontal merges consume recipe merge rules |

## Out of scope

- WebGPU renderer (stay WebGL2 + existing post stack for device reach).
- Replacing sim-driven placement with freehand Kasbah-style global drawing (placement remains grid + dock tools).
- GLB-first buildings for live village LOD.
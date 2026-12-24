# Building evolution system (holistic plan)

Status: **M1 + trade tier ladder (bakery) shipped; storybook adjacency removed from explicit placements**. Registry neighbor rules remain only on the legacy height-grid resolver (`resolveWorld`). The bakery trade now evolves on one placement identity: **bread stand (tier 1) → brick-and-mortar bakery (tier 2) → chimney-and-shopfront food shop (tier 3)**, gated by census and sustained food throughput delivered into stores. Remaining backlog: other trade ladders, multi-cell compounds and dedicated store mesh. Product goal: a growing village where **buildings visibly go up and out** through one registry-backed pipeline spectators can read at village zoom.

Read first: [SIMULATOR.md](SIMULATOR.md), [AUTHORING.md](AUTHORING.md), [ECOSYSTEM.md](ECOSYSTEM.md), [VISUAL_READ_CONTRACT.md](VISUAL_READ_CONTRACT.md).

## Problem (resolved in M1)

Before M1, three disconnected paths produced buildings:

| Path | Source | Visual |
| --- | --- | --- |
| Height grid | `resolveWorld` + `BUILDING_UPGRADE_RULES` | `meshLayer` / `liveCottage`, `liveInn` (shared `halfTimberHouse.ts`), neighbor merges |
| Explicit placements (player + sim) | `buildExplicitPlan` in `environment.ts` | Cottages → `liveCottage` only; **no** `upgrade` on `ResolvedBuilding` |
| Settlement overlay | `syncSettlementLayer` in `scene.ts` | Sketch boxes for trades + lodge/longhouse add-on |

Sim-driven **workshop / bakery / trades** use `buildingKind: null` in `placements.ts`, so they never use `composeBuilding`. Housing **lodge / longhouse** updates placement records but not the watercolor mesh.

Retired classic modules (`adjacencyEvolution.ts`, `settlementEvolution.ts`) are not revived. Storybook neighbor rules in `buildingRegistry.ts` (`cottage` beside `windmill`/`market` → `bakery`, `tower` → `inn`/`chapel`) were designed for the height grid; the initial explicit-placement adjacency pass replayed them purely in presentation, which produced fake bakeries/chapels and is removed. Explicit placements never auto-change kind from neighbors; any future evolution should be a sim-owned project on the same placement (like housing `cottage → lodge → longhouse`).

## North star (spectator)

With HUD hidden, a viewer should name:

1. **Cause** — census pressure, sustained use of a stall, new trade, or a player edit.
2. **Change** — roof line rose, chimney appeared, a stand became brick and mortar, or two sheds read as one market corner.
3. **Consequence** — more residents at door, smoke, worn path, different deliveries.

Determinism preserved: same seed, same edits, same evolution sequence.

## Architecture: one evolution pipeline

```text
Placement record (authoritative place)
  → layout compile (`environment.ts` / `buildExplicitPlan`)
  → ResolvedBuilding[] + evolution fields (structureKind, housingTier)
  → scene plan (`scenePlan.ts`)
  → meshLayer `composeBuilding` + live builders (`buildings.ts`)
```

**Presentation never invents evolution.** Core/runtime only mutate placements through existing completion paths (`placeStructure`, `upgradeStructure` in `world.ts`). Storybook explicit adjacency is gone; a future trade tier ladder should reuse the same completion path on one placement identity.

## Data model

### 1. `StructurePlacement` (unchanged keys, extended use)

Existing fields in `placements.ts`:

- `kind`: `cottage` | `workshop` | `bakery` | …
- `upgrade?: "lodge" | "longhouse"` (sim housing tiers)
- `tradeTier?: 1 | 2 | 3` (trade ladder tier; omitted means 2, brick-and-mortar)

No save-breaking required; legacy placements without `tradeTier` render as tier 2.

### 2. `ResolvedBuilding` (`resolve.ts`)

Add optional evolution metadata (pure layout, JSON-stable):

```ts
export type VillageHousingTier = "cottage" | "lodge" | "longhouse";

export interface ResolvedBuilding {
  // ... existing fields ...
  /** Explicit placement id when this mesh is tied to a structure placement. */
  placementId?: string;
  /** Structure placement kind before presentation kind mapping. */
  structureKind?: StructurePlacementKind;
  /** Housing density tier from sim upgradeStructure. */
  housingTier?: VillageHousingTier;
  /** Trade ladder tier (1 stand, 2 brick-and-mortar, 3 shop); defaults to 2. */
  tradeTier?: VillageTradeTier;
}
```

`housingTier` derives from placement `upgrade`: undefined → `"cottage"`, `"lodge"`, `"longhouse"`.

### 3. `StructureDefinition.buildingKind` (`placements.ts`)

Extend `buildingKind` union to cover civic trades that have (or will have) live builders:

| structure kind | presentation `BuildingKind` | live builder |
| --- | --- | --- |
| cottage | cottage | liveCottage (shared `halfTimberHouse.ts`) |
| store | tower | liveTower (or dedicated store mesh later) |
| dock | dock | liveDock |
| workshop | **workshop** (new) | liveWorkshop (new) |
| bakery | bakery | liveBakery |
| boathouse | **boathouse** (new) | liveBoathouse (new) |
| mill | **mill** (new) | liveMill (new) |
| smokehouse | **smokehouse** (new) | liveSmokehouse (new) |
| kiln | **kiln** (new) | liveKiln (new) |

Add new entries to `BUILDING_KINDS` / `BUILDING_LIVE_BUILDER_IDS` / `BUILDING_DEFINITIONS` in `buildingRegistry.ts` (upgrade-only or minimal placement rules; civics are placement-first).

### 4. Composition: vertical housing (`buildingRegistry.ts`)

Extend `BuildingCompositionInput`:

```ts
export interface BuildingCompositionInput {
  // ... existing ...
  housingTier?: VillageHousingTier;
}
```

`composeBuilding` maps tier → attachment ids and tier visibility:

| Tier | Visual intent (liveCottage) |
| --- | --- |
| cottage | baseline single storey |
| lodge | enable upper timber + dormer + laundry + chimney smoke attachments |
| longhouse | lodge + wider body scale factor in builder + optional second chimney |

**Do not** use construction `tiers.roof` for housing; housing tier is separate from lifecycle `building` → `complete`.

Mesh rebuild trigger: `meshLayer` building key must include `housingTier`, `kind`, and lifecycle.

## Horizontal evolution (retired) and the trade tier ladder

The storybook neighbor pass on explicit placements (`applyExplicitAdjacencyUpgrades`) was removed: it changed presentation kind without a sim cause and produced fake bakeries/chapels. A cottage→bakery kind-swap project experiment was also removed — a home becoming a workplace deletes housing and reads unnaturally.

Shipped instead: **one trade site growing through tiers** on the same placement/site identity.

### Bakery ladder (first recipe)

| Tier | Placement `tradeTier` | Label | Visual | Work/outputs on the trade site |
| --- | --- | --- | --- | --- |
| 1 | `1` | Bread stand | open timber counter, striped cloth awning, loaves | 40 s → `materials: 1` |
| 2 | `2` (default) | Bakery | brick-and-mortar shell, roof, oven chimney, smoke | 30 s → `materials: 1` |
| 3 | `3` | Food shop | taller chimney, glazed display window, awning, menu board, bench | 24 s → `materials: 1, food: 1` |

Flow:

1. `buildTradeOpportunities` creates the initial bakery trade project as a tier-1 bread stand (`plan.placement.tradeTier = 1`).
2. Once a bakery placement exists, `buildTradeUpgradeOpportunities` offers the next tier as a `purpose: "trade-upgrade"` project on the same placement id (`plan.tradeTier = 2` or `3`, `targetPlacementId = placementId`).
3. The project uses community need `{ kind: "trade-upgrade", siteId, tier }` in core. `villageTradeUpgradeEligibility` gates evidence on: an existing built trade site, trade unlocked, census ≥ 24 (tier 2) / 30 (tier 3), and cumulative delivered food ≥ census × 2 (tier 2) / census × 2.25 (tier 3). Evidence, proposer, supporter, selection and work follow the existing community project flow.
4. Completion revalidates the placement is still at an earlier tier and applies `upgradeStructure` once in `world.ts`, replacing the placement with the same id and the target `tradeTier`. Presentation rebuilds only when `tradeTier` changes (`composeBuilding` + `tradeTiers` attachment gating + `liveBakery` tier geometry).
5. Tier 3 becomes a broader **food shop**: the trade site itself produces food, and the silhouette reads as chimney + shopfront.

Player experiments: removing gardens, blocking routes or thinning the village lowers delivered food and delays/cancels upgrades; demolishing the stand before an upgrade removes it; a stale plan is consumed without applying.

Future direction: apply the same `tradeTier` ladder to workshop, boathouse, mill, smokehouse and kiln; adjacency may influence where a stand is first tried, never silently swap building kinds.

## Deprecate settlement sketch layer

`syncSettlementLayer` in `scene.ts`:

- **M1:** Stop drawing kinds that now appear in `plan.buildings` (all civics + upgraded cottages).
- **M2:** Remove settlement overlay entirely or keep only kinds without meshes (none after M1).
- Delete duplicate sketch geometry for workshop/bakery/cottage upgrades.

## Scene / mesh integration

### Building identity key

When syncing buildings in `buildings.ts`, treat as **new entry** when any of change:

- `kind`, `housingTier`, `facing`, lifecycle from `SimBuildingVisual`

Update `applyBuildingVisual` / existing entry loop to compare `resolvedBuilding` evolution fields and call `rebuildBuildingBase` on change (not only position).

### `composeBuilding` call site

Pass `housingTier: building.housingTier ?? "cottage"` for cottage kind.

### New live builders

Implement kit-based meshes consistent with existing sketch aesthetic (similar depth to settlement sketches but merged via `mergeOwned`). Minimum silhouette per trade:

- **workshop**: open bay + timber rack
- **boathouse**: slip + rack (reuse dock palette)
- **mill**: squat tower + wheel (simplified `liveWindmill`)
- **smokehouse**: long low shed + vent smoke (dynamic wisps)
- **kiln**: round kiln + stack

Register in `BUILDING_DEFINITIONS` with `placement: null`, `upgrade: null`.

## Simulation boundary (no core changes)

- Housing upgrades already emit `upgradeStructure`; runtime already applies placements.
- Trade completions already `placeStructure` with civic kinds.
- **Verify:** seed 42 baseline reaches `bakery:11,12` tier 1 at ~68 s, tier 2 at ~142 s and tier 3 at ~217 s; inspect after 300 s shows lodge/longhouse on homes and tier 3 shop on the bakery; mesh must match.

## Visual contract

Signals in `visualContract.ts` + `VISUAL_READ_CONTRACT.md`:

| Signal | Cue |
| --- | --- |
| `housingTier` | second storey / long roof |
| `structureKind` | trade silhouette |
| `tradeTier` | bread stand → brick-and-mortar bakery → chimney-and-shopfront food shop |

## Tests (required)

| File | Coverage |
| --- | --- |
| `__tests__/buildExplicitPlan.evolution.test.ts` | civic → ResolvedBuilding; housingTier from upgrade; no presentation-only kind swaps |
| `buildingRegistry.test.ts` | new kinds + builders exhaustive table |
| `ecosystemRuntime.test.ts` | trade offers and housing upgrade offers on the explicit plan |
| `__tests__/bakeryLadder.test.ts` | tier-1 stand offer, tier-2/3 upgrade plans on same id, revalidation, world apply, tier attachment composition and mesh rebuild, placement tradeTier persistence |

Run before handback:

```bash
npm run check:village
npm run check
```

## Milestones

### M1 — Unified mesh path

Status: **shipped** — explicit placements route through `buildExplicitPlan` → `meshLayer` + `composeBuilding`; civic live builders; lodge/longhouse on `liveCottage`; settlement sketch overlay removed for structures; mesh rebuild on tier/kind change; tests and visual contract rows in place. Verified with `npm run check:village` and `npm run check`.

### M2 — Storybook adjacency removed

Status: **shipped** — removed the presentation-only explicit-adjacency pass (`applyExplicitAdjacencyUpgrades` / `adjacencyDerived`) and the `resolve.ts` metadata. Legacy `BUILDING_UPGRADE_RULES` remain only for the height-grid `resolveWorld` path. Explicit placements evolve only through sim-owned `placeStructure` / `upgradeStructure` completions.
An experimental cottage→bakery conversion project was implemented and then removed; no kind-swap transform ships.

### M3 — Trade ladder (bakery) + future

Status: **bakery ladder shipped** — `tradeTier` on `StructurePlacement`/`ResolvedBuilding`, `tradeTiers` attachment gating in `composeBuilding`, tier geometry in `liveBakery`, `trade-upgrade` community need in core (`villageTradeUpgradeEligibility`), ecosystem upgrade opportunities and `upgradeStructure` revalidation/application, `tradeTier` visual contract row. Covered by `settlement.test.ts` and `bakeryLadder.test.ts`.

Further work:

- Extend the ladder to other trade buildings (workshop, boathouse, mill, smokehouse, kiln).
- Multi-cell compound placements (inn row, merged market).
- Dedicated store mesh vs `liveTower`.

## Integration note

Implementation landed on the primary **`main` checkout** (not the ephemeral `t3/*` delegate worktrees, which forked an older checkpoint). Treat this document as the contract for follow-up M3 work.

## References

- Legacy neighbor rules (height grid only): `BUILDING_UPGRADE_RULES` in `buildingRegistry.ts`
- Housing sim: `settlement.ts`, `upgradeStructure` in `world.ts` / `runtime.ts`
- Prior art (retired): `docs/village/archive/worldsim/DIVERGENT_SETTLEMENTS.md`
/**
 * Pure TypeScript core for the clean village engine.
 *
 * The world is a deterministic 24x24 island with a winding brook, sandy banks,
 * a lush meadow center, and gentle hills near the back edges. Players stack
 * blocks on cells; `resolve.ts` turns those stacks into a village plan.
 */

import { mulberry32 } from "./rng";
import type { CliffFacing } from "./cliffsidePreset";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  getVillageAreaDefinition,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "./layouts";
import {
  cloneVillagePlacement,
  findBridgePlacementById,
  findChannelPlacementAtCell,
  findPlacementAtCell,
  findStructurePlacementAtCell,
  isBridgePlacement,
  isChannelPlacement,
  isStructurePlacement,
  type BridgePlacement,
  type ChannelPlacement,
  type VillagePlacement,
  type StructurePlacement,
} from "./placements";
import {
  completeLoadedPlaceStarter,
  materializeStarterPlace,
} from "./starterPlacements";
import type { CliffsideShoreArchetype } from "./shoreSeed";
import {
  CLASSIC_PLACE_BACKDROP,
  clonePlaceBackdrop,
  type VillagePlaceBackdrop,
} from "./villageEnvironment";

export const GRID_SIZE = 24;
export const MAX_HEIGHT = 4;
export const MAX_WATER_HEIGHT = 1;
export const DEFAULT_SEED = 1337;

export type { VillageLayoutId };

export type TerrainKind = "water" | "bank" | "meadow" | "hill" | "cliff";

export interface TerrainCell {
  kind: TerrainKind;
  /**
   * Terrain elevation: 0 for water/bank/meadow, 1 for gentle hills and cliff
   * shelves. `hill` is a small slope residents can walk up; `cliff` is a steep
   * rock shelf that requires completed cliff stairs to cross.
   */
  elevation: number;
}

/** Gentle hills (walkable) and cliff shelves are the two elevated kinds. */
export function isElevatedTerrainKind(kind: TerrainKind): boolean {
  return kind === "hill" || kind === "cliff";
}

export function isCliffTerrainCell(
  cell: Pick<TerrainCell, "kind"> | undefined
): boolean {
  return cell?.kind === "cliff";
}

/** One-square cliff access structure: blueprint or completed stairs. */
export interface VillageStairCell {
  facing: CliffFacing;
  complete: boolean;
}

export interface VillageWorldState {
  seed: number;
  size: number;
  /** Durable live area/layout identity; absent only on classic test fixtures. */
  preset?: VillageLayoutId;
  /** Backdrop/dressing materialized from the starter area onto this place. */
  backdrop?: VillagePlaceBackdrop;
  /** Stored seed-aware shortage archetype (null/absent when none). */
  shortageArchetype?: CliffsideShoreArchetype | null;
  /** Stored short HUD shortage label matching the archetype. */
  shortageLabel?: string | null;
  /** Terrain grid indexed as terrain[z][x]. */
  terrain: TerrainCell[][];
  /** Block stack heights keyed by "x,z". Missing entries are height 0. */
  heights: Map<string, number>;
  /** Tree markers keyed by "x,z". */
  trees: Set<string>;
  /** One-square cliff stairs keyed by "x,z". Missing entries are none. */
  stairs?: Map<string, VillageStairCell>;
  /** Authoritative explicit village placements (never height-derived). */
  placements?: readonly VillagePlacement[];
  /** Monotonic environment revision bumped on committed edits/completions. */
  revision?: number;
  /** Authoritative completion ids applied to this place (idempotence log). */
  appliedCompletionIds?: readonly string[];
  /**
   * Stable crossing placement ids deliberately demolished by the player.
   * Excluded from autonomous crossing project opportunities so demolition is
   * not silently undone; undo/redo and reload preserve the decision.
   */
  suppressedCrossingIds?: readonly string[];
  /** Structure placements deliberately demolished by the player. */
  suppressedStructureIds?: readonly string[];
  /** Opt-in ecosystem layer marker on the editable place snapshot. */
  ecosystem?: boolean;
  /** Opt-in irrigation/land-history landscape layer marker. */
  landscape?: boolean;
  version: number;
}

export interface VillageWorld {
  getPreset(): VillageLayoutId;
  getTerrain(x: number, z: number): TerrainCell | undefined;
  getHeight(x: number, z: number): number;
  inBounds(x: number, z: number): boolean;
  place(x: number, z: number): boolean;
  /** Place a one-square cliff stair blueprint on a valid empty lowland cell. */
  placeStair(x: number, z: number, facing: CliffFacing): boolean;
  /** Complete an existing stair blueprint without touching undo history. */
  completeStair(x: number, z: number): boolean;
  /** Remove an invalid/cancelled stair blueprint without touching undo history. */
  realizeRemoveStair(x: number, z: number): boolean;
  getStair(x: number, z: number): VillageStairCell | undefined;
  /** Explicit placement records in the authoritative editable place. */
  getPlacements(): readonly VillagePlacement[];
  /** Mark the editable place snapshot as opted into the ecosystem layer. */
  setEcosystem(enabled: boolean): void;
  isEcosystem(): boolean;
  /** Mark the editable place snapshot as opted into the landscape layer. */
  setLandscape(enabled: boolean): void;
  isLandscape(): boolean;
  /** Add an explicitly validated bridge placement (undoable edit). */
  commitBridgePlacement(placement: BridgePlacement): boolean;
  /** Add an explicitly validated cottage, garden or store placement. */
  commitStructurePlacement(placement: StructurePlacement): boolean;
  /** Remove a typed structure placement without touching derived state. */
  demolishStructurePlacement(placementId: string): boolean;
  /** Mark a bridge placement damaged while preserving its repair site. */
  damageBridgePlacement(placementId: string): boolean;
  /** Permanently remove a placement and its repair site. */
  demolishBridgePlacement(placementId: string): boolean;
  /**
   * Apply a simulation-owned crossing completion once. Records the completion
   * id idempotently, opens an existing damaged placement or materializes the
   * validated open fallback placement for a new crossing project, and bumps the
   * revision. One place mutator serves repair and new crossing completion.
   */
  applyBridgeCompletion(
    completionId: string,
    placementId: string,
    fallbackPlacement?: BridgePlacement
  ): boolean;
  /**
   * Apply one validated ecosystem place-change completion once. Records the
   * completion id idempotently, applies the plan through the same placement
   * domain (or acknowledges an already satisfied/invalid plan with no change),
   * and bumps the revision. Explicit player deletion suppression is honored.
   */
  applyPlaceChangeCompletion(
    completionId: string,
    change:
      | {
          readonly kind: "placeStructure";
          readonly placement: StructurePlacement;
        }
      | {
          readonly kind: "demolishStructure";
          readonly placementId: string;
        }
      | {
          readonly kind: "placeChannel";
          readonly placement: ChannelPlacement;
        }
      | {
          readonly kind: "upgradeStructure";
          readonly placement: StructurePlacement;
        }
      | null
  ): boolean;
  /** Current authoritative environment revision. */
  getRevision(): number;
  /** Completion ids already applied to this place. */
  getAppliedCompletionIds(): readonly string[];
  /** Simulator realization writes: mutate the place without touching undo history. */
  realizePlace(x: number, z: number): boolean;
  realizeClearTree(x: number, z: number): boolean;
  erase(x: number, z: number): boolean;
  paintTerrain(
    x: number,
    z: number,
    kind: "meadow" | "water" | "hill" | "cliff"
  ): boolean;
  toggleTree(x: number, z: number): boolean;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  reset(seed?: number, layout?: VillageLayoutId): void;
  /** Replace the editable place from a deserialized snapshot. */
  loadState(state: VillageWorldState): void;
  getState(): VillageWorldState;
}

export function coordKey(x: number, z: number): string {
  return `${x},${z}`;
}

export function createClassicIslandTerrain(seed: number): TerrainCell[][] {
  const size = GRID_SIZE;
  const center = (size - 1) / 2;
  const rand = mulberry32(seed);
  const phase = rand() * Math.PI * 2;
  const brookPhase = rand() * Math.PI * 2;
  const edgePhase = rand() * Math.PI * 2;

  const brookX = new Array<number>(size);
  for (let z = 0; z < size; z += 1) {
    const angle = z * 0.42 + brookPhase;
    brookX[z] =
      center +
      Math.sin(angle) * (size * 0.17) +
      Math.sin(angle * 2.3 + phase) * (size * 0.05);
  }

  // First classify water, banks, and open meadow interior.
  const baseKind: TerrainKind[][] = [];
  for (let z = 0; z < size; z += 1) {
    const row: TerrainKind[] = [];
    for (let x = 0; x < size; x += 1) {
      const dx = (x - center) / (size * 0.5);
      const dz = (z - center) / (size * 0.5);
      const angle = Math.atan2(dz, dx);
      const edgeNoise =
        Math.sin(angle * 3 + edgePhase) * 0.055 +
        Math.sin(angle * 5 - edgePhase * 1.7) * 0.03;
      const dist = Math.hypot(dx, dz * 1.04);
      const isLand = dist + edgeNoise < 0.8;
      const distToBrook = Math.abs(x - brookX[z]!);

      if (!isLand) {
        row.push("water");
        continue;
      }

      // Winding brook, 2-3 cells wide, with a sandy bank on either side.
      if (distToBrook <= 1.05) {
        row.push("water");
        continue;
      }

      const nearCoast = dist + edgeNoise > 0.69;
      if (distToBrook <= 2.15 || nearCoast) {
        row.push("bank");
        continue;
      }

      row.push("meadow");
    }
    baseKind.push(row);
  }

  // Carve clear, scenic hill knolls framing the central glade: a northwest
  // shoulder, an east-southeast rise beside the brook, and a smaller
  // southwest rise. Each knoll slides to the best interior meadow patch near
  // its target so it never spills onto the brook, shore, or central glade.
  const knollSpecs = [
    { offsetX: -5.4, offsetZ: -4.6, radius: 2.7 },
    { offsetX: 5.2, offsetZ: 5.0, radius: 2.8 },
    { offsetX: -5.2, offsetZ: 4.8, radius: 2.2 },
  ];
  const gladeRadius = 4.5;
  const hillCells = new Set<string>();

  for (let knollIndex = 0; knollIndex < knollSpecs.length; knollIndex += 1) {
    const spec = knollSpecs[knollIndex]!;
    let best: {
      x: number;
      z: number;
      count: number;
      score: number;
      offsetX: number;
      offsetZ: number;
    } | null = null;

    for (let dz = -3; dz <= 3; dz += 0.5) {
      for (let dx = -3; dx <= 3; dx += 0.5) {
        const anchorX = center + spec.offsetX + dx;
        const anchorZ = center + spec.offsetZ + dz;
        if (Math.hypot(anchorX - center, anchorZ - center) < 6.0) continue;
        let count = 0;
        for (
          let z = Math.floor(anchorZ - spec.radius);
          z <= Math.ceil(anchorZ + spec.radius);
          z += 1
        ) {
          for (
            let x = Math.floor(anchorX - spec.radius);
            x <= Math.ceil(anchorX + spec.radius);
            x += 1
          ) {
            if (x < 0 || z < 0 || x >= size || z >= size) continue;
            if (Math.hypot(x - anchorX, z - anchorZ) > spec.radius) continue;
            if (Math.hypot(x - center, z - center) <= gladeRadius) continue;
            if (baseKind[z]?.[x] !== "meadow") continue;
            count += 1;
          }
        }
        const score = count - Math.hypot(dx, dz) * 1.15;
        if (
          !best ||
          score > best.score + 1e-9 ||
          (Math.abs(score - best.score) <= 1e-9 &&
            (dz < best.offsetZ ||
              (dz === best.offsetZ && dx < best.offsetX)))
        ) {
          best = {
            x: anchorX,
            z: anchorZ,
            count,
            score,
            offsetX: dx,
            offsetZ: dz,
          };
        }
      }
    }

    if (!best || best.count < 5) continue;
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        if (baseKind[z]?.[x] !== "meadow") continue;
        if (Math.hypot(x - center, z - center) <= gladeRadius) continue;
        const wobble =
          Math.sin(x * 0.62 + z * 0.48 + phase + knollIndex * 2.1) * 0.42 +
          Math.sin(x * 0.27 - z * 0.55 + phase * 1.4 + knollIndex * 0.9) *
            0.28;
        if (Math.hypot(x - best.x, z - best.z) + wobble < spec.radius) {
          hillCells.add(coordKey(x, z));
        }
      }
    }
  }

  // Trim isolated single-cell hill specks so each knoll reads as a clean rise.
  const cleanedHillCells = new Set<string>();
  for (const key of hillCells) {
    const [hxPart, hzPart] = key.split(",");
    const hx = Number(hxPart);
    const hz = Number(hzPart);
    let neighbors = 0;
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dz === 0) continue;
        if (hillCells.has(coordKey(hx + dx, hz + dz))) neighbors += 1;
      }
    }
    if (neighbors >= 2) cleanedHillCells.add(key);
  }
  hillCells.clear();
  for (const key of cleanedHillCells) hillCells.add(key);

  const terrain: TerrainCell[][] = [];
  for (let z = 0; z < size; z += 1) {
    const row: TerrainCell[] = [];
    for (let x = 0; x < size; x += 1) {
      if (hillCells.has(coordKey(x, z))) {
        row.push({ kind: "hill", elevation: 1 });
      } else {
        row.push({ kind: baseKind[z]?.[x] ?? "meadow", elevation: 0 });
      }
    }
    terrain.push(row);
  }

  return terrain;
}

function maxHeightFor(cell: TerrainCell | undefined): number {
  if (!cell) return 0;
  return cell.kind === "water" ? MAX_WATER_HEIGHT : MAX_HEIGHT;
}

interface WorldSnapshot {
  terrain: TerrainCell[][];
  heights: Map<string, number>;
  trees: Set<string>;
  stairs: Map<string, VillageStairCell>;
  placements: VillagePlacement[];
  suppressedCrossingIds: string[];
  suppressedStructureIds: string[];
}

function cloneTerrain(terrain: TerrainCell[][]): TerrainCell[][] {
  return terrain.map((row) => row.map((cell) => ({ ...cell })));
}

function cloneStairs(
  stairs: ReadonlyMap<string, VillageStairCell> | undefined
): Map<string, VillageStairCell> {
  return new Map(
    [...(stairs ?? new Map<string, VillageStairCell>()).entries()].map(
      ([key, stair]) => [key, { ...stair }]
    )
  );
}

function clonePlacements(
  placements: readonly VillagePlacement[] | undefined
): VillagePlacement[] {
  return (placements ?? []).map(cloneVillagePlacement);
}

class VillageWorldController implements VillageWorld {
  private seed: number;
  private preset: VillageLayoutId;
  private classicFixture = false;
  private terrain: TerrainCell[][];
  private heights = new Map<string, number>();
  private trees = new Set<string>();
  private stairs = new Map<string, VillageStairCell>();
  private placements: VillagePlacement[] = [];
  private backdrop: VillagePlaceBackdrop = CLASSIC_PLACE_BACKDROP;
  private shortageArchetype: CliffsideShoreArchetype | null = null;
  private shortageLabel: string | null = null;
  private suppressedCrossingIds: string[] = [];
  private suppressedStructureIds: string[] = [];
  private ecosystem = false;
  private landscape = false;
  private revision = 0;
  private appliedCompletionIds: string[] = [];
  private undoStack: WorldSnapshot[] = [];
  private redoStack: WorldSnapshot[] = [];
  private version = 0;

  constructor(seed: number, layout: VillageLayoutId | null = DEFAULT_VILLAGE_LAYOUT_ID) {
    this.seed = seed;
    this.classicFixture = layout === null;
    this.preset = normalizeVillageLayout(layout);
    this.terrain = [];
    this.reset(seed);
  }

  getPreset(): VillageLayoutId {
    return this.preset;
  }

  getTerrain(x: number, z: number): TerrainCell | undefined {
    if (!this.inBounds(x, z)) return undefined;
    return this.terrain[z]?.[x];
  }

  getHeight(x: number, z: number): number {
    return this.heights.get(coordKey(x, z)) ?? 0;
  }

  inBounds(x: number, z: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(z) &&
      x >= 0 &&
      z >= 0 &&
      x < GRID_SIZE &&
      z < GRID_SIZE
    );
  }

  place(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    if (findStructurePlacementAtCell(this.placements, { x, z })) return false;
    if (findChannelPlacementAtCell(this.placements, { x, z })) return false;
    const key = coordKey(x, z);
    const current = this.heights.get(key) ?? 0;
    const max = maxHeightFor(this.getTerrain(x, z));
    if (current >= max) return false;

    this.pushUndo();
    this.stairs.delete(key);
    this.heights.set(key, current + 1);
    this.revision += 1;
    this.version += 1;
    return true;
  }

  placeStair(x: number, z: number, facing: CliffFacing): boolean {
    if (!this.inBounds(x, z)) return false;
    const cell = this.getTerrain(x, z);
    if (!cell || cell.kind === "water" || cell.kind === "cliff") return false;
    const key = coordKey(x, z);
    if ((this.heights.get(key) ?? 0) !== 0) return false;
    if (this.trees.has(key) || this.stairs.has(key)) return false;
    if (findPlacementAtCell(this.placements, { x, z })) return false;
    this.pushUndo();
    this.stairs.set(key, { facing, complete: false });
    this.version += 1;
    return true;
  }

  completeStair(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const key = coordKey(x, z);
    const stair = this.stairs.get(key);
    if (!stair || stair.complete) return false;
    this.stairs.set(key, { facing: stair.facing, complete: true });
    this.version += 1;
    return true;
  }

  realizeRemoveStair(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const key = coordKey(x, z);
    if (!this.stairs.delete(key)) return false;
    this.version += 1;
    return true;
  }

  getStair(x: number, z: number): VillageStairCell | undefined {
    if (!this.inBounds(x, z)) return undefined;
    const stair = this.stairs.get(coordKey(x, z));
    return stair ? { ...stair } : undefined;
  }

  getPlacements(): readonly VillagePlacement[] {
    return clonePlacements(this.placements);
  }

  setEcosystem(enabled: boolean): void {
    this.ecosystem = enabled === true;
  }

  isEcosystem(): boolean {
    return this.ecosystem;
  }

  setLandscape(enabled: boolean): void {
    this.landscape = enabled === true;
  }

  isLandscape(): boolean {
    return this.landscape;
  }

  commitBridgePlacement(placement: BridgePlacement): boolean {
    if (!placement || !isBridgePlacement(placement)) return false;
    const cell = placement.cells[0];
    if (!cell || this.getTerrain(cell.x, cell.z)?.kind !== "water") {
      return false;
    }
    const duplicate = this.placements.some(
      (existing) =>
        existing.id === placement.id ||
        existing.cells.some(
          (candidate) =>
            candidate.x === cell.x && candidate.z === cell.z
        )
    );
    if (duplicate) return false;
    this.pushUndo();
    this.placements = [
      ...this.placements,
      cloneVillagePlacement(placement),
    ];
    this.sortPlacements();
    if (placement.status === "open") {
      this.heights.set(coordKey(cell.x, cell.z), 1);
    }
    this.revision += 1;
    this.version += 1;
    return true;
  }

  private canCommitStructurePlacement(placement: StructurePlacement): boolean {
    if (!placement || !isStructurePlacement(placement)) return false;
    if (!Array.isArray(placement.cells) || placement.cells.length === 0) {
      return false;
    }
    const cellKeys = new Set<string>();
    for (const cell of placement.cells) {
      if (!cell || !this.inBounds(cell.x, cell.z)) return false;
      const key = coordKey(cell.x, cell.z);
      if (cellKeys.has(key)) return false;
      cellKeys.add(key);
      const terrain = this.getTerrain(cell.x, cell.z);
      if (
        !terrain ||
        terrain.kind === "cliff" ||
        (terrain.kind === "water" && placement.kind !== "dock")
      ) {
        return false;
      }
      if (
        placement.kind === "garden" &&
        terrain.kind !== "meadow" &&
        terrain.kind !== "bank"
      ) {
        return false;
      }
      if (placement.kind === "dock") {
        if (terrain.kind === "bank") {
          const touchesWater = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(
            ([dx, dz]) =>
              this.getTerrain(cell.x + dx, cell.z + dz)?.kind === "water"
          );
          if (!touchesWater) return false;
        } else if (terrain.kind === "water") {
          const touchesLand = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([dx, dz]) => {
            const kind = this.getTerrain(cell.x + dx, cell.z + dz)?.kind;
            return kind === "bank" || kind === "meadow" || kind === "hill";
          });
          if (!touchesLand) return false;
        } else {
          return false;
        }
      }
      const approach = placement.approach;
      const approachMayShareFootprint =
        placement.kind === "road" || placement.kind === "wall";
      if (
        !approach ||
        !this.inBounds(approach.x, approach.z) ||
        (!approachMayShareFootprint &&
          approach.x === cell.x &&
          approach.z === cell.z)
      ) {
        return false;
      }
      const approachTerrain = this.getTerrain(approach.x, approach.z);
      if (
        !approachTerrain ||
        approachTerrain.kind === "water" ||
        approachTerrain.kind === "cliff"
      ) {
        return false;
      }
      if ((this.heights.get(key) ?? 0) > 0) return false;
      if (this.trees.has(key) || this.stairs.has(key)) return false;
    }
    return !this.placements.some(
      (existing) =>
        existing.id === placement.id ||
        existing.cells.some((candidate) =>
          cellKeys.has(coordKey(candidate.x, candidate.z))
        )
    );
  }

  private insertStructurePlacement(placement: StructurePlacement): boolean {
    if (!this.canCommitStructurePlacement(placement)) return false;
    if (this.suppressedStructureIds.includes(placement.id)) return false;
    this.placements = [
      ...this.placements,
      cloneVillagePlacement(placement),
    ];
    this.sortPlacements();
    return true;
  }

  commitStructurePlacement(placement: StructurePlacement): boolean {
    if (!placement || !isStructurePlacement(placement)) return false;
    if (!this.canCommitStructurePlacement(placement)) return false;
    this.pushUndo();
    this.placements = [
      ...this.placements,
      cloneVillagePlacement(placement),
    ];
    this.sortPlacements();
    this.suppressedStructureIds = this.suppressedStructureIds.filter(
      (id) => id !== placement.id
    );
    this.revision += 1;
    this.version += 1;
    return true;
  }

  demolishStructurePlacement(placementId: string): boolean {
    const placement = this.placements.find(
      (candidate) =>
        candidate.id === placementId &&
        (isStructurePlacement(candidate) || isChannelPlacement(candidate))
    );
    if (!placement) return false;
    this.pushUndo();
    this.placements = this.placements.filter(
      (candidate) => candidate.id !== placementId
    );
    for (const cell of placement.cells) {
      this.heights.delete(coordKey(cell.x, cell.z));
    }
    if (!this.suppressedStructureIds.includes(placementId)) {
      this.suppressedStructureIds = [...this.suppressedStructureIds, placementId];
    }
    this.revision += 1;
    this.version += 1;
    return true;
  }

  private canCommitChannelPlacement(placement: ChannelPlacement): boolean {
    if (!placement || !isChannelPlacement(placement)) return false;
    if (typeof placement.id !== "string" || placement.id.length === 0) {
      return false;
    }
    if (typeof placement.targetSiteId !== "string" || placement.targetSiteId.length === 0) {
      return false;
    }
    if (!Array.isArray(placement.cells) || placement.cells.length === 0) {
      return false;
    }
    if (!placement.sourceCell || !this.inBounds(placement.sourceCell.x, placement.sourceCell.z)) {
      return false;
    }
    if (this.getTerrain(placement.sourceCell.x, placement.sourceCell.z)?.kind !== "water") {
      return false;
    }
    const cellKeys = new Set<string>();
    for (const cell of placement.cells) {
      if (!cell || !this.inBounds(cell.x, cell.z)) return false;
      const key = coordKey(cell.x, cell.z);
      if (cellKeys.has(key)) return false;
      cellKeys.add(key);
      const terrain = this.getTerrain(cell.x, cell.z);
      if (!terrain || terrain.kind === "water" || terrain.kind === "cliff") {
        return false;
      }
      if ((this.heights.get(key) ?? 0) > 0) return false;
      if (this.trees.has(key) || this.stairs.has(key)) return false;
    }
    return !this.placements.some(
      (existing) =>
        existing.id === placement.id ||
        existing.cells.some((candidate) =>
          cellKeys.has(coordKey(candidate.x, candidate.z))
        )
    );
  }

  private insertChannelPlacement(placement: ChannelPlacement): boolean {
    if (!this.canCommitChannelPlacement(placement)) return false;
    if (this.suppressedStructureIds.includes(placement.id)) return false;
    this.placements = [
      ...this.placements,
      cloneVillagePlacement(placement),
    ];
    this.sortPlacements();
    return true;
  }

  damageBridgePlacement(placementId: string): boolean {
    const index = this.placements.findIndex(
      (placement) =>
        placement.id === placementId &&
        isBridgePlacement(placement)
    );
    if (index < 0) return false;
    const placement = this.placements[index]!;
    if (!isBridgePlacement(placement) || placement.status === "damaged") {
      return false;
    }
    this.pushUndo();
    this.placements = this.placements.map((candidate, candidateIndex) =>
      candidateIndex === index && isBridgePlacement(candidate)
        ? ({
            ...cloneVillagePlacement(candidate),
            status: "damaged" as const,
          } as BridgePlacement)
        : candidate
    );
    const deckCell = placement.cells[0];
    if (deckCell) this.heights.delete(coordKey(deckCell.x, deckCell.z));
    this.revision += 1;
    this.version += 1;
    return true;
  }

  demolishBridgePlacement(placementId: string): boolean {
    const existing = findBridgePlacementById(this.placements, placementId);
    if (!existing) return false;
    this.pushUndo();
    this.placements = this.placements.filter(
      (placement) => placement.id !== placementId
    );
    if (!this.suppressedCrossingIds.includes(placementId)) {
      this.suppressedCrossingIds = [...this.suppressedCrossingIds, placementId];
    }
    const deckCell = existing?.cells[0];
    if (deckCell) this.heights.delete(coordKey(deckCell.x, deckCell.z));
    this.revision += 1;
    this.version += 1;
    return true;
  }

  applyBridgeCompletion(
    completionId: string,
    placementId: string,
    fallbackPlacement?: BridgePlacement
  ): boolean {
    if (
      typeof completionId !== "string" ||
      completionId.length === 0 ||
      this.appliedCompletionIds.includes(completionId)
    ) {
      return false;
    }
    this.appliedCompletionIds = [...this.appliedCompletionIds, completionId];
    const existing = findBridgePlacementById(this.placements, placementId);
    if (existing) {
      if (existing.status !== "open") {
        this.placements = this.placements.map((placement) => {
          if (placement.id !== placementId || !isBridgePlacement(placement)) {
            return placement;
          }
          const deckCell = placement.cells[0];
          if (deckCell) this.heights.set(coordKey(deckCell.x, deckCell.z), 1);
          return {
            ...cloneVillagePlacement(placement),
            status: "open" as const,
          } as BridgePlacement;
        });
      }
    } else if (
      fallbackPlacement &&
      fallbackPlacement.id === placementId &&
      fallbackPlacement.kind === "bridge"
    ) {
      const cell = fallbackPlacement.cells[0];
      const clearsExisting =
        cell !== undefined &&
        this.getTerrain(cell.x, cell.z)?.kind === "water" &&
        !findPlacementAtCell(this.placements, cell);
      if (clearsExisting) {
        this.placements = [
          ...this.placements,
          {
            ...cloneVillagePlacement(fallbackPlacement),
            status: "open" as const,
          } as BridgePlacement,
        ];
        this.sortPlacements();
        this.heights.set(coordKey(cell.x, cell.z), 1);
      }
    }
    this.revision += 1;
    this.version += 1;
    return true;
  }

  applyPlaceChangeCompletion(
    completionId: string,
    change:
      | {
          readonly kind: "placeStructure";
          readonly placement: StructurePlacement;
        }
      | {
          readonly kind: "demolishStructure";
          readonly placementId: string;
        }
      | {
          readonly kind: "placeChannel";
          readonly placement: ChannelPlacement;
        }
      | {
          readonly kind: "upgradeStructure";
          readonly placement: StructurePlacement;
        }
      | null
  ): boolean {
    if (
      typeof completionId !== "string" ||
      completionId.length === 0 ||
      this.appliedCompletionIds.includes(completionId)
    ) {
      return false;
    }
    this.appliedCompletionIds = [...this.appliedCompletionIds, completionId];
    if (change?.kind === "placeStructure") {
      // Revalidation is owned by the runtime/resolver; insertion uses the same
      // placement checks and honors explicit player deletion suppression.
      this.insertStructurePlacement(change.placement);
    } else if (change?.kind === "placeChannel") {
      this.insertChannelPlacement(change.placement);
    } else if (change?.kind === "upgradeStructure") {
      const exists = this.placements.some(
        (candidate) => candidate.id === change.placement.id
      );
      this.placements = exists
        ? this.placements.map((candidate) =>
            candidate.id === change.placement.id ? change.placement : candidate
          )
        : [...this.placements, change.placement];
      this.sortPlacements();
    } else if (change?.kind === "demolishStructure") {
      const existing = this.placements.find(
        (candidate) =>
          candidate.id === change.placementId &&
          (isStructurePlacement(candidate) || isChannelPlacement(candidate))
      );
      if (existing) {
        this.placements = this.placements.filter(
          (candidate) => candidate.id !== change.placementId
        );
        for (const cell of existing.cells) {
          this.heights.delete(coordKey(cell.x, cell.z));
        }
      }
    }
    this.revision += 1;
    this.version += 1;
    return true;
  }

  getRevision(): number {
    return this.revision;
  }

  getAppliedCompletionIds(): readonly string[] {
    return [...this.appliedCompletionIds];
  }

  private sortPlacements(): void {
    this.placements.sort((left, right) => {
      const leftCell = left.cells[0];
      const rightCell = right.cells[0];
      return (
        (leftCell?.z ?? 0) - (rightCell?.z ?? 0) ||
        (leftCell?.x ?? 0) - (rightCell?.x ?? 0) ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
      );
    });
  }

  realizePlace(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const key = coordKey(x, z);
    const current = this.heights.get(key) ?? 0;
    const max = maxHeightFor(this.getTerrain(x, z));
    if (current >= max) return false;
    this.stairs.delete(key);
    const next = current + 1;
    this.heights.set(key, next);
    this.revision += 1;
    this.version += 1;
    return true;
  }

  realizeClearTree(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const key = coordKey(x, z);
    if (!this.trees.has(key)) return false;
    this.trees.delete(key);
    this.version += 1;
    return true;
  }

  erase(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const key = coordKey(x, z);
    const current = this.heights.get(key) ?? 0;
    if (current <= 0) {
      if (!this.stairs.has(key)) return false;
      this.pushUndo();
      this.stairs.delete(key);
      this.version += 1;
      return true;
    }
    this.pushUndo();
    if (current === 1) {
      this.heights.delete(key);
    } else {
      this.heights.set(key, current - 1);
    }
    this.revision += 1;
    this.version += 1;
    return true;
  }

  paintTerrain(
    x: number,
    z: number,
    kind: "meadow" | "water" | "hill" | "cliff"
  ): boolean {
    if (!this.inBounds(x, z)) return false;
    if (findStructurePlacementAtCell(this.placements, { x, z })) {
      return false;
    }
    if (findChannelPlacementAtCell(this.placements, { x, z })) {
      return false;
    }
    this.pushUndo();
    const key = coordKey(x, z);
    const elevation = isElevatedTerrainKind(kind) ? 1 : 0;
    this.terrain[z]![x] = { kind, elevation };
    this.stairs.delete(key);
    if (kind === "water") {
      this.heights.delete(key);
      this.trees.delete(key);
    }
    this.revision += 1;
    this.version += 1;
    return true;
  }

  toggleTree(x: number, z: number): boolean {
    if (!this.inBounds(x, z)) return false;
    const cell = this.getTerrain(x, z);
    if (!cell || cell.kind === "water") return false;
    if (this.getHeight(x, z) !== 0) return false;
    const key = coordKey(x, z);
    if (this.stairs.has(key)) return false;
    if (findPlacementAtCell(this.placements, { x, z })) return false;
    this.pushUndo();
    if (this.trees.has(key)) {
      this.trees.delete(key);
    } else {
      this.trees.add(key);
    }
    this.revision += 1;
    this.version += 1;
    return true;
  }

  undo(): boolean {
    const snapshot = this.undoStack.pop();
    if (!snapshot) return false;
    this.redoStack.push(this.snapshot());
    this.terrain = cloneTerrain(snapshot.terrain);
    this.heights = new Map(snapshot.heights);
    this.trees = new Set(snapshot.trees);
    this.stairs = cloneStairs(snapshot.stairs);
    this.placements = clonePlacements(snapshot.placements);
    this.suppressedCrossingIds = [...snapshot.suppressedCrossingIds];
    this.suppressedStructureIds = [...snapshot.suppressedStructureIds];
    this.revision += 1;
    this.version += 1;
    return true;
  }

  redo(): boolean {
    const snapshot = this.redoStack.pop();
    if (!snapshot) return false;
    this.undoStack.push(this.snapshot());
    this.terrain = cloneTerrain(snapshot.terrain);
    this.heights = new Map(snapshot.heights);
    this.trees = new Set(snapshot.trees);
    this.stairs = cloneStairs(snapshot.stairs);
    this.placements = clonePlacements(snapshot.placements);
    this.suppressedCrossingIds = [...snapshot.suppressedCrossingIds];
    this.suppressedStructureIds = [...snapshot.suppressedStructureIds];
    this.revision += 1;
    this.version += 1;
    return true;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  reset(seed?: number, layout?: VillageLayoutId): void {
    if (seed !== undefined) this.seed = seed;
    if (layout !== undefined) {
      this.classicFixture = false;
      this.preset = normalizeVillageLayout(layout);
    }
    this.heights = new Map();
    this.trees = new Set();
    this.stairs = new Map();
    this.placements = [];
    this.suppressedCrossingIds = [];
    this.suppressedStructureIds = [];
    this.revision = 0;
    this.appliedCompletionIds = [];
    this.undoStack = [];
    this.redoStack = [];
    if (this.classicFixture) {
      this.terrain = createClassicIslandTerrain(this.seed);
      this.backdrop = clonePlaceBackdrop(CLASSIC_PLACE_BACKDROP);
      this.shortageArchetype = null;
      this.shortageLabel = null;
    } else {
      const area = getVillageAreaDefinition(this.preset);
      const { payload, placements } = materializeStarterPlace(
        this.preset,
        this.seed
      );
      this.terrain = payload.terrain.map((row) =>
        row.map((cell) => ({ ...cell }))
      );
      for (const [key, height] of payload.heights) {
        this.heights.set(key, height);
      }
      for (const key of payload.trees) this.trees.add(key);
      for (const [key, facing] of payload.stairs) {
        this.stairs.set(key, { facing, complete: true });
      }
      this.placements = placements.map(cloneVillagePlacement);
      this.backdrop = clonePlaceBackdrop(area.backdrop);
      this.shortageArchetype = payload.shortageArchetype;
      this.shortageLabel = payload.shortageLabel;
    }
    this.version += 1;
  }

  getState(): VillageWorldState {
    return {
      seed: this.seed,
      size: GRID_SIZE,
      ...(this.classicFixture ? {} : { preset: this.preset }),
      terrain: cloneTerrain(this.terrain),
      backdrop: clonePlaceBackdrop(this.backdrop),
      ...(this.shortageArchetype !== null
        ? { shortageArchetype: this.shortageArchetype }
        : {}),
      ...(this.shortageLabel !== null
        ? { shortageLabel: this.shortageLabel }
        : {}),
      heights: new Map(this.heights),
      trees: new Set(this.trees),
      stairs: cloneStairs(this.stairs),
      placements: clonePlacements(this.placements),
      revision: this.revision,
      appliedCompletionIds: [...this.appliedCompletionIds],
      suppressedCrossingIds: [...this.suppressedCrossingIds],
      ...(this.suppressedStructureIds.length > 0
        ? { suppressedStructureIds: [...this.suppressedStructureIds] }
        : {}),
      ...(this.ecosystem ? { ecosystem: true } : {}),
      ...(this.landscape ? { landscape: true } : {}),
      version: this.version,
    };
  }

  loadState(state: VillageWorldState): void {
    this.classicFixture = state.preset === undefined;
    this.seed = state.seed;
    this.preset = normalizeVillageLayout(state.preset);
    this.terrain = cloneTerrain(state.terrain);
    this.heights = new Map(state.heights);
    this.trees = new Set(state.trees);
    this.stairs = cloneStairs(state.stairs);
    this.placements = clonePlacements(state.placements);
    this.revision =
      typeof state.revision === "number" &&
      Number.isInteger(state.revision) &&
      state.revision >= 0
        ? state.revision
        : 0;
    this.appliedCompletionIds = Array.isArray(state.appliedCompletionIds)
      ? [...state.appliedCompletionIds]
      : [];
    this.suppressedCrossingIds = Array.isArray(state.suppressedCrossingIds)
      ? state.suppressedCrossingIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0
        )
      : [];
    this.suppressedStructureIds = Array.isArray(state.suppressedStructureIds)
      ? state.suppressedStructureIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0
        )
      : [];
    this.ecosystem = state.ecosystem === true;
    this.landscape = state.landscape === true;
    this.undoStack = [];
    this.redoStack = [];
    this.version = state.version;
    if (this.classicFixture) {
      this.backdrop = state.backdrop
        ? clonePlaceBackdrop(state.backdrop)
        : clonePlaceBackdrop(CLASSIC_PLACE_BACKDROP);
      this.shortageArchetype = state.shortageArchetype ?? null;
      this.shortageLabel = state.shortageLabel ?? null;
      return;
    }
    this.backdrop = state.backdrop
      ? clonePlaceBackdrop(state.backdrop)
      : clonePlaceBackdrop(getVillageAreaDefinition(this.preset).backdrop);
    const completed = completeLoadedPlaceStarter(this.getState(), this.preset);
    this.placements = completed.placements.map(cloneVillagePlacement);
    this.shortageArchetype =
      state.shortageArchetype ?? completed.shortageArchetype;
    this.shortageLabel = state.shortageLabel ?? completed.shortageLabel;
  }

  private snapshot(): WorldSnapshot {
    return {
      terrain: cloneTerrain(this.terrain),
      heights: new Map(this.heights),
      trees: new Set(this.trees),
      stairs: cloneStairs(this.stairs),
      placements: clonePlacements(this.placements),
      suppressedCrossingIds: [...this.suppressedCrossingIds],
      suppressedStructureIds: [...this.suppressedStructureIds],
    };
  }

  private pushUndo(): void {
    this.undoStack.push(this.snapshot());
    this.redoStack = [];
  }



}

export function createVillageWorld(
  seed: number = DEFAULT_SEED,
  layout: VillageLayoutId = DEFAULT_VILLAGE_LAYOUT_ID
): VillageWorld {
  return new VillageWorldController(seed, layout);
}

/**
 * Non-playable generated-classic-island test fixture. It is not a live area
 * layout and is never exposed through `layout=` or the area registry.
 */
export function createClassicIslandWorld(
  seed: number = DEFAULT_SEED
): VillageWorld {
  return new VillageWorldController(seed, null);
}

export function createVillageWorldFromState(
  state: VillageWorldState
): VillageWorld {
  const world = new VillageWorldController(
    state.seed,
    state.preset === undefined ? null : normalizeVillageLayout(state.preset)
  );
  world.loadState(state);
  return world;
}

/**
 * Shared village place resolver.
 *
 * One pure resolution from the authoritative editable environment (terrain,
 * walkability, explicit placements and revision) to validated typed
 * placements (cottage/garden/store/bridge), bridge geometry (`endpointCells`,
 * `yaw`, `span`, `visualAssetId`), structure approach/orientation, repair sites
 * and the canonical core `VillageLayout`. Both the simulation graph compiler
 * and presentation consume this one result; there is no second source of
 * orientation, style, occupancy, passability or placement identity.
 *
 * This module never reads map/area presets, shore seed generators, authored
 * rope-cell lists, work anchors or presentation facts. Starter areas
 * materialize explicit placement records into the editable place once, when
 * creating or loading a game. Explicit placements are authoritative; base
 * heights remain presentation-only for scenic landmarks while interactive
 * village edits are explicit typed placements.
 */

import {
  VILLAGE_DEFAULT_EDGE_TRAVEL_SECONDS,
  createHearthSiteDefinition,
  createProjectRule,
  deriveVillageLayout,
  normalizeVillageLayout,
  type Cargo,
  type VillageEnvironmentFactors,
  type VillageLayout,
  type VillagePlaceInput,
  type VillagePlaceStructure,
  type VillageSiteDefinition,
} from "@blocks/core";

import { injectVillageEmergentSites } from "./emergent";

import { resolveWorld, type ResolvedBuilding, type ResolvedGarden, type VillagePlan } from "./resolve";
import { isWalkableCell } from "./nav";
import {
  allocateVillageWorkPositions,
  type VillageWorkPositionClaim,
} from "./workPositions";
import {
  VILLAGE_ROAD_TRAVEL_MULTIPLIER,
  buildEcosystemMarkers,
  computeGardenWaterFacts,
  deriveVillageEcosystem,
  validateChannelPlacement,
  validateRetirePlaceSafety,
  type ResolvedPlaceChangeOpportunity,
  type VillageEcosystemHomeInput,
  type VillageEcosystemStructureInput,
  type VillageGardenWaterFacts,
  type VillagePlaceChangePlan,
  type VillageSiteMarker,
  type VillageWaterContext,
} from "./ecosystem";
import {
  DEFAULT_TRADE_TIER,
  VILLAGE_BRIDGE_DEFINITIONS,
  VILLAGE_CHANNEL_DEFINITION,
  VILLAGE_STRUCTURE_DEFINITIONS,
  bridgePlacementIdForCell,
  candidateBridgeEndpoints,
  cellKey,
  createStructurePlacement,
  isBridgePlacement,
  isBridgeVariant,
  isStructurePlacementKind,
  isVillageTradeTier,
  parseGridCell,
  structurePlacementIdForCell,
  structureFacingToward,
  structureTradeTierLabel,
  type BridgePlacement,
  type BridgeVariant,
  type GridCell,
  type VillagePlacement,
  type StructurePlacement,
  type StructurePlacementDraft,
  type StructureBuildingKind,
  type StructurePlacementKind,
  type VillageHousingUpgrade,
  type VillageTradeTier,
} from "./placements";
import type { VillageWorldState } from "./world";

export type { StructurePlacementKind, StructurePlacementDraft };
export type {
  ResolvedPlaceChangeOpportunity,
  VillagePlaceChangePlan,
  VillageSiteMarker,
} from "./ecosystem";

/** Editable place extended with explicit placements and a committed revision. */
export interface VillagePlaceEnvironment {
  readonly revision?: number;
  readonly placements?: readonly (VillagePlacement | StructurePlacementDraft)[];
  readonly appliedCompletionIds?: readonly string[];
  /** Ecosystem layer flag; the live village enables it by default. */
  readonly ecosystem?: boolean;
  /** Stable structure placement ids deliberately demolished by the player. */
  readonly suppressedStructureIds?: readonly string[];
}

type PlaceWorldState = Omit<VillageWorldState, "placements">;

export type VillagePlace = PlaceWorldState & VillagePlaceEnvironment;

export interface PlacementError {
  /** Stable placement id when known, else null. */
  readonly placementId: string | null;
  /** Placement footprint/deck cell when known. */
  readonly cell: GridCell | null;
  readonly code: string;
  readonly message: string;
}

export interface ResolvedBridgePlacement {
  readonly kind: "bridge";
  readonly placementId: string;
  readonly cells: readonly GridCell[];
  /** Canonical bank endpoint order (sorted by node identity). */
  readonly endpointCells: readonly [GridCell, GridCell];
  readonly endpointNodeIds: readonly [string, string];
  readonly edgeId: string;
  readonly variant: BridgeVariant;
  readonly visualAssetId: string;
  /** Renderer local +Z span yaw in radians, from canonical endpoints. */
  readonly yaw: number;
  readonly span: number;
  readonly status: "open" | "damaged";
  readonly repairSite?: VillageSiteDefinition;
  readonly label: string;
}

export interface ResolvedStructurePlacement {
  readonly kind: StructurePlacementKind;
  readonly placementId: string;
  /** Durable site/home identity used by the layout and compilation. */
  readonly siteId: string;
  readonly cells: readonly GridCell[];
  readonly cell: GridCell;
  /** Validated primary approach cell derived from the shared resolver. */
  readonly approach: GridCell;
  /** Ordered walkable approach candidates, primary first. */
  readonly approachCells: readonly GridCell[];
  /** Cardinal facing angle in radians derived from approach/orientation. */
  readonly facing: number;
  /** Presentation building kind materialized at this footprint, if any. */
  readonly buildingKind: StructureBuildingKind | null;
  readonly label: string;
  /** Stable presentation asset identity resolved from the definition table. */
  readonly visualAssetId: string;
  /** Site identity that owns/anchors this structure placement. */
  readonly ownerSiteId: string;
  /** Number of occupied cells (walls/roads can span short contiguous runs). */
  readonly length: number;
  readonly upgrade?: "lodge" | "inn";
  /** Trade building ladder tier (1 stand, 2 brick-and-mortar, 3 shop). */
  readonly tradeTier?: VillageTradeTier;
  /** Old garden site replaced by a closer water-adjacent garden. */
  readonly replacesSiteId?: string;
}

/**
 * Resolved narrow walkable irrigation channel. Projected shape for the
 * visual runner: ordered `cells` from inlet bank to bed outlet, `sourceCell`
 * and `inletCell` for the adjacent water inlet, and wet/dry status.
 */
export interface ResolvedChannelPlacement {
  readonly kind: "channel";
  readonly placementId: string;
  readonly siteId: string;
  readonly targetSiteId: string;
  readonly cells: readonly GridCell[];
  /** Marker/work anchor: outlet cell adjacent to the target garden bed. */
  readonly cell: GridCell;
  readonly sourceCell: GridCell;
  readonly inletCell: GridCell;
  readonly endpointCells: readonly [GridCell, GridCell];
  readonly visualAssetId: string;
  readonly label: string;
  readonly ownerSiteId: string;
  readonly wet: boolean;
  readonly blocked: boolean;
  readonly status: "wet" | "dry";
  readonly waterState: "wet" | "dry";
}

export type ResolvedPlacement =
  | ResolvedBridgePlacement
  | ResolvedStructurePlacement
  | ResolvedChannelPlacement;

/**
 * A valid, unbuilt crossing site derived from the authoritative editable
 * place with the same geometric validation as a committed bridge placement.
 * It is deliberately not a placement or a rendered bridge: only the shared
 * layout gets a closed future edge and a `project` opportunity site whose
 * completion asks the place to open that crossing once.
 */
export interface ResolvedCrossingOpportunity {
  readonly kind: "crossing";
  /** Stable placement id the completed bridge will materialize with. */
  readonly placementId: string;
  /** Stable core opportunity site id. */
  readonly siteId: string;
  /** Stable graph edge id opened by the typed `open_edge` completion. */
  readonly edgeId: string;
  readonly cell: GridCell;
  readonly cells: readonly GridCell[];
  /** Canonical walkable bank endpoints used as construction access points. */
  readonly endpointCells: readonly [GridCell, GridCell];
  readonly endpointNodeIds: readonly [string, string];
  readonly variant: BridgeVariant;
  readonly visualAssetId: string;
  readonly yaw: number;
  readonly span: number;
  readonly label: string;
  readonly workSeconds: number;
  readonly inputs: Cargo;
}

export interface ResolvedVillageEnvironment {
  readonly revision: number;
  readonly fingerprint: string;
  readonly placements: readonly ResolvedPlacement[];
  readonly structurePlacements: readonly ResolvedStructurePlacement[];
  readonly bridges: readonly ResolvedBridgePlacement[];
  readonly opportunities: readonly ResolvedCrossingOpportunity[];
  /** Validated ecosystem place-change opportunities and their plans. */
  readonly placeChanges: readonly ResolvedPlaceChangeOpportunity[];
  /** Stable marker cell/purpose by site for presentation consumers. */
  readonly markers: readonly VillageSiteMarker[];
  readonly channels: readonly ResolvedChannelPlacement[];
  /** Old gardens whose observed replacement garden makes fallow available. */
  readonly fallowEligibleSiteIds: readonly string[];
  /** Whether the ecosystem layer was compiled for this resolution. */
  readonly ecosystem: boolean;
  /** Whether the optional landscape/irrigation layer was compiled. */
  readonly landscape: boolean;
  /** Whether the optional emergent smart-object layer was compiled. */
  readonly emergent: boolean;
  readonly layout: VillageLayout;
  readonly factors: VillageEnvironmentFactors;
  readonly errors: readonly PlacementError[];
  /** Resolved plan and explicit-structure-aware presentation output. */
  readonly plan: VillagePlan;
  readonly structures: readonly VillagePlaceStructure[];
  readonly blockedCells: readonly GridCell[];
  readonly input: VillagePlaceInput;
}

export interface ResolveVillageEnvironmentOptions {
  /** Precomputed plan from the same editable place (avoids a second resolve). */
  readonly plan?: VillagePlan;
  /** Explicit environment factors; empty until a factor is introduced. */
  readonly factors?: VillageEnvironmentFactors;
  /** Optional shared walkable-cell result; defaults to nav.isWalkableCell. */
  readonly isWalkable?: (cell: GridCell) => boolean;
  /**
   * Stable placement ids (or cell keys) whose crossing was deliberately
   * demolished and must not be re-derived as an autonomous opportunity.
   */
  readonly suppressedCrossingIds?: readonly string[];
  /** Internal preview switch: validation does not need sibling opportunities. */
  readonly includeOpportunities?: boolean;
  /** Explicit ecosystem layer flag (defaults to place.ecosystem === true). */
  readonly ecosystem?: boolean;
  /** Explicit optional landscape/irrigation layer. */
  readonly landscape?: boolean;
  /** Explicit optional emergent smart-object injection. */
  readonly emergent?: boolean;
  /** Additional player-suppressed structure placement ids. */
  readonly suppressedStructureIds?: readonly string[];
  /** Internal preview switch: ecosystem offers are derived once per revision. */
  readonly includeEcosystem?: boolean;
  /** Internal switch to derive only ecosystem sites (homes/groves). */
  readonly includeEcosystemOffers?: boolean;
  /** Village census used for second-tier civic trade offers. */
  readonly census?: number;
  /** Optional explicit environment revision (for census-driven unlocks). */
  readonly revision?: number;
  /**
   * Internal materialization/load switch: structure placements being
   * materialized may sit on their own starter height stack. Normal editor
   * previews and commits never set this.
   */
  readonly allowOwnedStructureHeights?: boolean;
}

const EMPTY_FACTORS: VillageEnvironmentFactors = Object.freeze({});
const VILLAGE_TILE_SIZE = 1;
const BRIDGE_SPAN_OVERHANG = 0.22;
const PALETTE_COUNT = 6;

const APPROACH_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
];

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(",")}}`;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function cellNodeId(cell: GridCell): string {
  return `cell:${cell.x},${cell.z}`;
}

function sameCell(left: GridCell, right: GridCell): boolean {
  return left.x === right.x && left.z === right.z;
}

export function parseVillageCellNodeId(nodeId: string): GridCell | null {
  const match = /^cell:(-?\d+),(-?\d+)$/.exec(nodeId);
  if (!match) return null;
  const x = Number(match[1]);
  const z = Number(match[2]);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x, z };
}

function inBounds(state: PlaceWorldState, cell: GridCell): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.z) &&
    cell.x >= 0 &&
    cell.z >= 0 &&
    cell.x < state.size &&
    cell.z < state.size
  );
}

function isFiniteCell(cell: unknown): cell is GridCell {
  if (!cell || typeof cell !== "object") return false;
  const candidate = cell as { x?: unknown; z?: unknown };
  return Number.isFinite(candidate.x) && Number.isFinite(candidate.z);
}

function resolveGardenStand(
  state: PlaceWorldState,
  gardens: readonly { x: number; z: number }[],
  occupied: ReadonlySet<string>
): GridCell | null {
  if (gardens.length === 0) return null;
  const sorted = [...gardens].sort((a, b) => a.x - b.x || a.z - b.z);
  const center = sorted[Math.floor((sorted.length - 1) / 2)]!;
  const directions: ReadonlyArray<readonly [number, number]> = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  let fallback: GridCell | null = null;
  for (const [dx, dz] of directions) {
    const x = center.x + dx;
    const z = center.z + dz;
    if (!inBounds(state, { x, z })) continue;
    const kind = state.terrain[z]?.[x]?.kind;
    if (!kind || kind === "water" || kind === "cliff") continue;
    const candidate = { x, z };
    if (!fallback) fallback = candidate;
    if (!occupied.has(cellKey(candidate))) return candidate;
  }
  return fallback;
}

interface ApproachCandidateOptions {
  /**
   * Work positions may fall back to reachable cliff-shadowed cells (for
   * example a cliff-backed garden terrace). Homes/cottages keep the original
   * strict open-stand ordering.
   */
  readonly allowCliffShadowed?: boolean;
}

interface ApproachHelpers {
  readonly isCliffShadowed: (cell: GridCell) => boolean;
  readonly compareApproaches: (
    left: GridCell,
    right: GridCell,
    preferred: GridCell | null,
    bonusKeys?: ReadonlySet<string>
  ) => number;
  readonly sortApproaches: (
    cells: GridCell[],
    preferred: GridCell | null,
    bonusKeys?: ReadonlySet<string>
  ) => GridCell[];
  readonly approachCandidates: (
    cell: GridCell,
    preferred: GridCell | null,
    bonusKeys?: ReadonlySet<string>,
    options?: ApproachCandidateOptions
  ) => GridCell[];
}

function createApproachHelpers(
  state: PlaceWorldState,
  occupied: ReadonlySet<string>
): ApproachHelpers {
  const isCliffShadowed = (cell: GridCell): boolean => {
    for (const [dx, dz] of APPROACH_DIRECTIONS) {
      const nx = cell.x + dx;
      const nz = cell.z + dz;
      if (nx < 0 || nz < 0 || nx >= state.size || nz >= state.size) continue;
      if (state.terrain[nz]?.[nx]?.kind === "cliff") return true;
    }
    return false;
  };
  const compareApproaches = (
    left: GridCell,
    right: GridCell,
    preferred: GridCell | null,
    bonusKeys?: ReadonlySet<string>
  ): number => {
    if (preferred) {
      const leftDistance =
        Math.abs(left.x - preferred.x) + Math.abs(left.z - preferred.z);
      const rightDistance =
        Math.abs(right.x - preferred.x) + Math.abs(right.z - preferred.z);
      if (leftDistance !== rightDistance) return leftDistance - rightDistance;
    }
    if (bonusKeys) {
      const leftBonus = bonusKeys.has(cellKey(left)) ? 0 : 1;
      const rightBonus = bonusKeys.has(cellKey(right)) ? 0 : 1;
      if (leftBonus !== rightBonus) return leftBonus - rightBonus;
    }
    return left.z - right.z || left.x - right.x;
  };
  const sortApproaches = (
    cells: GridCell[],
    preferred: GridCell | null,
    bonusKeys?: ReadonlySet<string>
  ): GridCell[] =>
    [...cells].sort((left, right) =>
      compareApproaches(left, right, preferred, bonusKeys)
    );
  const approachCandidates = (
    cell: GridCell,
    preferred: GridCell | null,
    bonusKeys?: ReadonlySet<string>,
    options: ApproachCandidateOptions = {}
  ): GridCell[] => {
    const terrain = state.terrain[cell.z]?.[cell.x];
    const adjacent: GridCell[] = [];
    for (const [dx, dz] of APPROACH_DIRECTIONS) {
      const neighbor = { x: cell.x + dx, z: cell.z + dz };
      if (!inBounds(state, neighbor)) continue;
      if (occupied.has(cellKey(neighbor))) continue;
      const neighborTerrain = state.terrain[neighbor.z]?.[neighbor.x];
      if (!neighborTerrain) continue;
      if (neighborTerrain.kind === "water" || neighborTerrain.kind === "cliff") {
        continue;
      }
      // Cliffs are separate shelves linked by completed stairs; structures
      // anchor only to open lowland/meadow approaches on their own shelf.
      if (terrain?.kind === "cliff") continue;
      adjacent.push(neighbor);
    }
    if (adjacent.length === 0) return [];

    if (options.allowCliffShadowed === true) {
      const adjacentOpen = adjacent.filter(
        (candidate) => !isCliffShadowed(candidate)
      );
      const adjacentShadowed = adjacent.filter((candidate) =>
        isCliffShadowed(candidate)
      );
      // Prefer an open adjacent stand; when no open adjacent stand exists,
      // keep the legacy nearest open approach as the first preference so
      // existing open-anchored docks/cottages do not drift into cliff shadow.
      // Additional work positions then come from adjacent cliff-side cells
      // before more distant alternatives; shared allocation across sites
      // keeps primary positions distinct.
      const orderedAdjacentOpen = sortApproaches(
        adjacentOpen,
        preferred,
        bonusKeys
      );
      const orderedAdjacentShadowed = sortApproaches(
        adjacentShadowed,
        preferred,
        bonusKeys
      );
      const visited = new Set(adjacent.map((entry) => cellKey(entry)));
      const queue: Array<{ cell: GridCell; steps: number }> = adjacent.map(
        (entry) => ({ cell: entry, steps: 0 })
      );
      const distantOpen: Array<{ cell: GridCell; steps: number }> = [];
      const distantShadowed: Array<{ cell: GridCell; steps: number }> = [];
      let head = 0;
      while (head < queue.length) {
        const current = queue[head]!;
        head += 1;
        for (const [dx, dz] of APPROACH_DIRECTIONS) {
          const neighbor = {
            x: current.cell.x + dx,
            z: current.cell.z + dz,
          };
          if (!inBounds(state, neighbor)) continue;
          const key = cellKey(neighbor);
          if (visited.has(key) || occupied.has(key)) continue;
          const neighborTerrain = state.terrain[neighbor.z]?.[neighbor.x];
          if (
            !neighborTerrain ||
            neighborTerrain.kind === "water" ||
            neighborTerrain.kind === "cliff"
          ) {
            continue;
          }
          visited.add(key);
          const steps = current.steps + 1;
          if (isCliffShadowed(neighbor)) {
            distantShadowed.push({ cell: neighbor, steps });
          } else {
            distantOpen.push({ cell: neighbor, steps });
          }
          queue.push({ cell: neighbor, steps });
        }
      }
      const sortDistant = (
        entries: Array<{ cell: GridCell; steps: number }>
      ): GridCell[] =>
        entries
          .sort((left, right) => {
            if (left.steps !== right.steps) return left.steps - right.steps;
            return compareApproaches(
              left.cell,
              right.cell,
              preferred,
              bonusKeys
            );
          })
          .map((entry) => entry.cell);
      const sortedDistantOpen = sortDistant(distantOpen);
      const sortedDistantShadowed = sortDistant(distantShadowed);
      let ordered: GridCell[];
      if (orderedAdjacentOpen.length > 0) {
        ordered = [
          ...orderedAdjacentOpen,
          ...orderedAdjacentShadowed,
          ...sortedDistantOpen,
          ...sortedDistantShadowed,
        ];
      } else if (sortedDistantOpen.length > 0) {
        ordered = [
          sortedDistantOpen[0]!,
          ...orderedAdjacentShadowed,
          ...sortedDistantOpen.slice(1),
          ...sortedDistantShadowed,
        ];
      } else {
        ordered = [...orderedAdjacentShadowed, ...sortedDistantShadowed];
      }
      return ordered.slice(0, 32);
    }

    const openAdjacent = adjacent.filter(
      (candidate) => !isCliffShadowed(candidate)
    );
    if (openAdjacent.length > 0) {
      return sortApproaches(openAdjacent, preferred, bonusKeys);
    }
    // No open adjacent cell: search a bounded local radius for the nearest
    // open walkable approach (for example the garden cluster stand in front
    // of a cliff-backed bed).
    const visited = new Set(adjacent.map((entry) => cellKey(entry)));
    const queue: Array<{ cell: GridCell; steps: number }> = adjacent.map(
      (entry) => ({ cell: entry, steps: 0 })
    );
    const openFound: Array<{ cell: GridCell; steps: number }> = [];
    const maxSteps = 4;
    let head = 0;
    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;
      if (current.steps >= maxSteps) continue;
      for (const [dx, dz] of APPROACH_DIRECTIONS) {
        const neighbor = {
          x: current.cell.x + dx,
          z: current.cell.z + dz,
        };
        if (!inBounds(state, neighbor)) continue;
        if (occupied.has(cellKey(neighbor))) continue;
        const neighborTerrain = state.terrain[neighbor.z]?.[neighbor.x];
        if (
          !neighborTerrain ||
          neighborTerrain.kind === "water" ||
          neighborTerrain.kind === "cliff"
        ) {
          continue;
        }
        const key = cellKey(neighbor);
        if (visited.has(key)) continue;
        visited.add(key);
        const steps = current.steps + 1;
        if (!isCliffShadowed(neighbor)) {
          openFound.push({ cell: neighbor, steps });
        }
        queue.push({ cell: neighbor, steps });
      }
    }
    if (openFound.length > 0) {
      openFound.sort((left, right) => {
        if (left.steps !== right.steps) return left.steps - right.steps;
        return compareApproaches(
          left.cell,
          right.cell,
          preferred,
          bonusKeys
        );
      });
      return openFound.map((entry) => entry.cell);
    }
    return sortApproaches(adjacent, preferred, bonusKeys);
  };
  return {
    isCliffShadowed,
    compareApproaches,
    sortApproaches,
    approachCandidates,
  };
}

function sortedBlockedCells(keys: ReadonlySet<string>): GridCell[] {
  return [...keys]
    .map((key) => {
      const [xPart, zPart] = key.split(",");
      return { x: Number(xPart), z: Number(zPart) };
    })
    .sort((left, right) => left.z - right.z || left.x - right.x);
}

function structureSiteId(
  kind: StructurePlacementKind,
  placementId: string,
  cell: GridCell
): string {
  if (kind === "cottage") return `home:${cellKey(cell)}`;
  if (kind === "dock") return `fishing:${cellKey(cell)}`;
  return placementId;
}

function basePlanOccupiedCells(plan: VillagePlan): Set<string> {
  const occupied = new Set<string>();
  for (const building of plan.buildings) {
    occupied.add(cellKey({ x: building.x, z: building.z }));
  }
  for (const garden of plan.gardens) {
    occupied.add(cellKey({ x: garden.x, z: garden.z }));
  }
  return occupied;
}

function parseGardenCellSiteId(siteId: string): GridCell | null {
  const match = /^garden:(-?\d+),(-?\d+)$/.exec(siteId);
  if (!match) return null;
  return { x: Number(match[1]), z: Number(match[2]) };
}

function gardenBedsForResolution(
  sites: readonly { readonly id: string; readonly kind: string; readonly rule: { readonly type: string } }[],
  structurePlacements: readonly {
    readonly kind: string;
    readonly siteId: string;
    readonly cell: GridCell;
  }[]
): Map<string, GridCell> {
  const beds = new Map<string, GridCell>();
  const placementBySiteId = new Map<string, GridCell>();
  for (const structure of structurePlacements) {
    if (structure.kind !== "garden") continue;
    placementBySiteId.set(structure.siteId, {
      x: structure.cell.x,
      z: structure.cell.z,
    });
  }
  for (const site of sites) {
    if (site.kind !== "garden" || site.rule.type !== "produce") continue;
    const placementCell = placementBySiteId.get(site.id);
    if (placementCell) {
      beds.set(site.id, placementCell);
      continue;
    }
    const parsed = parseGardenCellSiteId(site.id);
    if (parsed) beds.set(site.id, parsed);
  }
  return beds;
}

function placementOwnerByCellFor(
  rawPlacements: readonly unknown[]
): Map<string, string> {
  const owners = new Map<string, string>();
  for (const raw of rawPlacements) {
    const id = rawPlacementId(raw);
    if (!id) continue;
    for (const cell of rawPlacementCells(raw)) {
      const key = cellKey(cell);
      if (!owners.has(key)) owners.set(key, id);
    }
  }
  return owners;
}

function createWaterContextFor(
  place: PlaceWorldState,
  layout: VillageLayout,
  blockedKeys: ReadonlySet<string>,
  rawPlacements: readonly unknown[],
  gardenBeds: ReadonlyMap<string, GridCell>,
  isWalkable?: (cell: GridCell) => boolean
): VillageWaterContext {
  const nodeCells = new Map<string, GridCell>();
  for (const node of layout.graph.nodes) {
    const cell = parseVillageCellNodeId(node.id);
    if (cell) nodeCells.set(node.id, cell);
  }
  return {
    size: place.size,
    terrainKinds: place.terrain.map((row) => row.map((cell) => cell.kind)),
    terrainElevations: place.terrain.map((row) =>
      row.map((cell) =>
        typeof cell.elevation === "number" && Number.isFinite(cell.elevation)
          ? cell.elevation
          : 0
      )
    ),
    heights: place.heights,
    trees: place.trees,
    stairs: new Set(place.stairs ? place.stairs.keys() : []),
    blockedCells: blockedKeys,
    placementOwnerByCell: placementOwnerByCellFor(rawPlacements),
    nodeCells,
    graph: layout.graph,
    edgeTravelSeconds: VILLAGE_DEFAULT_EDGE_TRAVEL_SECONDS,
    gardenBeds,
    ...(isWalkable ? { isWalkable } : {}),
  };
}

function deriveGardenWaterMap(
  layout: VillageLayout,
  waterContext: VillageWaterContext,
  irrigatedSiteIds: ReadonlySet<string>
): Map<string, VillageGardenWaterFacts> {
  const map = new Map<string, VillageGardenWaterFacts>();
  for (const site of layout.sites) {
    if (site.kind !== "garden" || site.rule.type !== "produce") continue;
    const workNodeId = site.nodeIds[0];
    if (!workNodeId) continue;
    const facts = computeGardenWaterFacts(
      waterContext,
      workNodeId,
      irrigatedSiteIds.has(site.id)
    );
    if (facts.sourceNodeIds.length > 0) map.set(site.id, facts);
  }
  return map;
}

function attachGardenWaterToLayout(
  layout: VillageLayout,
  gardenWater: ReadonlyMap<string, VillageGardenWaterFacts>
): VillageLayout {
  if (gardenWater.size === 0) return layout;
  let changed = false;
  const sites = layout.sites.map((site) => {
    if (site.kind !== "garden" || site.rule.type !== "produce") return site;
    const facts = gardenWater.get(site.id);
    if (!facts || facts.sourceNodeIds.length === 0) return site;
    changed = true;
    return {
      ...site,
      rule: {
        ...site.rule,
        water: {
          sourceNodeIds: [...facts.sourceNodeIds],
          irrigated: facts.irrigated,
        },
      },
    };
  });
  return changed
    ? normalizeVillageLayout({ graph: layout.graph, sites })
    : layout;
}

function rawPlacementCells(raw: unknown): GridCell[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const record = raw as Record<string, unknown>;
  if (Array.isArray(record.cells)) {
    return record.cells.filter(isFiniteCell).map((cell) => ({
      x: cell.x,
      z: cell.z,
    }));
  }
  if (isFiniteCell(record.cell)) {
    return [{ x: record.cell.x, z: record.cell.z }];
  }
  return [];
}

function rawPlacementId(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = (raw as Record<string, unknown>).id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function rawPlacementKind(
  raw: unknown
): "bridge" | "channel" | StructurePlacementKind | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const kind = (raw as Record<string, unknown>).kind;
  if (kind === "bridge") return "bridge";
  if (kind === "channel") return "channel";
  if (isStructurePlacementKind(kind)) return kind;
  return null;
}

function rawPlacementRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function validateRawStructureCells(
  raw: Record<string, unknown>,
  kind: StructurePlacementKind,
  cells: readonly GridCell[],
  state: PlaceWorldState,
  basePlan: VillagePlan,
  baseOccupied: ReadonlySet<string>,
  allowOwnedStructureHeights = false
): PlacementError | null {
  const id = rawPlacementId(raw);
  const anchor = cells[0] ?? { x: 0, z: 0 };
  const definition = VILLAGE_STRUCTURE_DEFINITIONS[kind];
  const hasStoredOrientation =
    parseGridCell(raw.approach) !== null &&
    typeof raw.facing === "number" &&
    Number.isFinite(raw.facing);
  const fail = (code: string, message: string): PlacementError => ({
    placementId: id,
    cell: { x: anchor.x, z: anchor.z },
    code,
    message,
  });
  const multiCellAllowed = kind === "road" || kind === "wall";
  if (cells.length === 0) {
    return fail(
      "invalid_cell",
      `${kind} placement ${id ?? "?"} requires a finite footprint cell`
    );
  }
  if (!multiCellAllowed && cells.length !== 1) {
    return fail(
      "unsupported_span",
      `${kind} placement ${id ?? "?"} must cover exactly one footprint cell`
    );
  }
  if (multiCellAllowed && cells.length > 1) {
    const cellKeys = new Set(cells.map(cellKey));
    if (cellKeys.size !== cells.length) {
      return fail(
        "duplicate_cell",
        `${kind} placement ${id ?? "?"} has duplicate footprint cells`
      );
    }
    // Short boundary/surface runs must be orthogonally contiguous.
    const visited = new Set<string>([cellKey(anchor)]);
    const queue: GridCell[] = [anchor];
    let head = 0;
    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;
      for (const candidate of cells) {
        if (visited.has(cellKey(candidate))) continue;
        if (Math.abs(candidate.x - current.x) + Math.abs(candidate.z - current.z) !== 1) {
          continue;
        }
        visited.add(cellKey(candidate));
        queue.push(candidate);
      }
    }
    if (visited.size !== cells.length) {
      return fail(
        "non_contiguous_span",
        `${kind} placement ${id ?? "?"} footprint cells must be contiguous`
      );
    }
  }
  for (const cell of cells) {
    const cellError = (code: string, message: string): PlacementError => ({
      placementId: id,
      cell: { x: cell.x, z: cell.z },
      code,
      message,
    });
    if (!isFiniteCell(cell)) {
      return cellError(
        "invalid_cell",
        `${kind} placement ${id ?? "?"} requires a finite footprint cell`
      );
    }
    if (!inBounds(state, cell)) {
      return cellError(
        "cell_out_of_bounds",
        `${kind} placement ${id ?? "?"} cell ${cell.x},${cell.z} is out of bounds`
      );
    }
    const terrainKind = state.terrain[cell.z]?.[cell.x]?.kind;
    if (!terrainKind) {
      return cellError(
        "invalid_terrain",
        `${kind} placement ${id ?? "?"} is outside editable terrain`
      );
    }
    const key = cellKey(cell);
    const height = state.heights.get(key) ?? 0;
    const ownedHeight =
      height > 0 &&
      height === definition.footprintHeight &&
      definition.buildingKind !== null &&
      (terrainKind !== "water" || kind === "dock") &&
      (allowOwnedStructureHeights || hasStoredOrientation);
    if (kind === "garden") {
      if (terrainKind !== "meadow" && terrainKind !== "bank") {
        return cellError(
          "invalid_terrain",
          `Garden placement ${id ?? "?"} requires meadow or bank soil, not ${terrainKind}`
        );
      }
    } else if (kind === "dock") {
      if (terrainKind === "bank") {
        const touchesWater = APPROACH_DIRECTIONS.some(
          ([dx, dz]) =>
            state.terrain[cell.z + dz]?.[cell.x + dx]?.kind === "water"
        );
        if (!touchesWater) {
          return cellError(
            "not_adjacent_to_water",
            `Dock placement ${id ?? "?"} must sit on bank terrain adjacent to water`
          );
        }
      } else if (terrainKind === "water") {
        const touchesLand = APPROACH_DIRECTIONS.some(([dx, dz]) => {
          const neighbor = state.terrain[cell.z + dz]?.[cell.x + dx]?.kind;
          return (
            neighbor === "bank" ||
            neighbor === "meadow" ||
            neighbor === "hill"
          );
        });
        if (!touchesLand) {
          return cellError(
            "invalid_terrain",
            `Dock placement ${id ?? "?"} on water must be adjacent to land`
          );
        }
      } else {
        return cellError(
          "invalid_terrain",
          `Dock placement ${id ?? "?"} requires bank or coastal water terrain, not ${terrainKind}`
        );
      }
    } else if (
      terrainKind === "water" ||
      (terrainKind === "cliff" && !ownedHeight)
    ) {
      return cellError(
        "invalid_terrain",
        `${VILLAGE_STRUCTURE_DEFINITIONS[kind].label} placement ${id ?? "?"} requires open land, not ${terrainKind}`
      );
    }
    if (state.trees.has(key)) {
      return cellError(
        "cell_has_tree",
        `${VILLAGE_STRUCTURE_DEFINITIONS[kind].label} placement ${id ?? "?"} needs a cleared tree at ${key}`
      );
    }
    if (height > 0 && !ownedHeight) {
      return cellError(
        "cell_occupied",
        `${VILLAGE_STRUCTURE_DEFINITIONS[kind].label} placement ${id ?? "?"} needs cleared ground at ${key}`
      );
    }
    if (state.stairs?.has(key)) {
      return cellError(
        "cell_occupied",
        `${VILLAGE_STRUCTURE_DEFINITIONS[kind].label} placement ${id ?? "?"} overlaps cliff stairs at ${key}`
      );
    }
    if (baseOccupied.has(key) && !ownedHeight) {
      return cellError(
        "cell_occupied",
        `${VILLAGE_STRUCTURE_DEFINITIONS[kind].label} placement ${id ?? "?"} overlaps an existing structure at ${key}`
      );
    }
  }
  return null;
}

interface ProvisionalBridge {
  readonly raw: Record<string, unknown>;
  readonly id: string;
  readonly cell: GridCell;
  readonly endpoints: readonly [GridCell, GridCell];
  readonly variant: BridgeVariant;
  readonly status: "open" | "damaged";
}

interface ProvisionalStructure {
  readonly raw: Record<string, unknown>;
  readonly id: string;
  readonly kind: StructurePlacementKind;
  readonly cells: readonly GridCell[];
  readonly cell: GridCell;
}

interface ProvisionalChannel {
  readonly raw: Record<string, unknown>;
  readonly id: string;
  readonly cells: readonly GridCell[];
  readonly targetSiteId: string;
  readonly sourceCell: GridCell;
}

function normalizedBridgePlacement(
  id: string,
  cell: GridCell,
  endpoints: readonly [GridCell, GridCell],
  variant: BridgeVariant,
  status: "open" | "damaged"
): BridgePlacement {
  return {
    id,
    kind: "bridge",
    cells: [{ x: cell.x, z: cell.z }],
    endpoints: [
      { x: endpoints[0].x, z: endpoints[0].z },
      { x: endpoints[1].x, z: endpoints[1].z },
    ],
    variant,
    status,
  };
}

function isWorkStructureKind(kind: string): boolean {
  return (
    kind === "garden" ||
    kind === "fishing" ||
    kind === "dock" ||
    kind === "storehouse" ||
    kind === "store"
  );
}

function routeExplicitStructures(
  place: VillagePlace,
  basePlan: VillagePlan,
  baseOccupied: ReadonlySet<string>,
  provisionalStructures: readonly ProvisionalStructure[],
  providedIsWalkable: ((cell: GridCell) => boolean) | undefined
): {
  readonly normalizedStructures: readonly StructurePlacement[];
  readonly resolvedStructures: readonly ResolvedStructurePlacement[];
  readonly rawFacingByPlacementId: ReadonlyMap<string, number>;
  readonly errors: readonly PlacementError[];
} {
  const errors: PlacementError[] = [];
  const normalizedStructures: StructurePlacement[] = [];
  const resolvedStructures: ResolvedStructurePlacement[] = [];
  const rawFacingByPlacementId = new Map<string, number>();
  const occupied = new Set(baseOccupied);
  for (const entry of provisionalStructures) {
    if (entry.kind === "road") continue;
    for (const cell of entry.cells) occupied.add(cellKey(cell));
  }
  const helpers = createApproachHelpers(place, occupied);
  const explicitGardens = provisionalStructures
    .filter((entry) => entry.kind === "garden")
    .map((entry) => entry.cell);
  const gardenStand = resolveGardenStand(
    place,
    [...basePlan.gardens, ...explicitGardens],
    occupied
  );
  const pathKeys = new Set(
    basePlan.paths.map((path) => `${path.x},${path.z}`)
  );
  const defaultIsWalkable = (cell: GridCell): boolean =>
    isWalkableCell(place as unknown as VillageWorldState, basePlan, cell.x, cell.z);
  const isWalkable = providedIsWalkable ?? defaultIsWalkable;

  for (const entry of provisionalStructures) {
    const fail = (code: string, message: string): PlacementError => ({
      placementId: entry.id,
      cell: { x: entry.cell.x, z: entry.cell.z },
      code,
      message,
    });
    const definition = VILLAGE_STRUCTURE_DEFINITIONS[entry.kind];
    if (entry.kind === "road") {
      if (!entry.cells.every((cell) => isWalkable(cell))) {
        errors.push(
          fail(
            "invalid_cell",
            `Road placement ${entry.id} must remain a walkable surface`
          )
        );
        continue;
      }
      const normalized = createStructurePlacement({
        id: entry.id,
        kind: "road",
        cell: entry.cell,
        cells: entry.cells,
        approach: entry.cell,
        facing: 0,
      });
      normalizedStructures.push(normalized);
      resolvedStructures.push({
        kind: "road",
        placementId: normalized.id,
        siteId: normalized.id,
        cells: entry.cells.map((cell) => ({ x: cell.x, z: cell.z })),
        cell: { x: entry.cell.x, z: entry.cell.z },
        approach: { x: entry.cell.x, z: entry.cell.z },
        approachCells: entry.cells.map((cell) => ({ x: cell.x, z: cell.z })),
        facing: 0,
        buildingKind: definition.buildingKind,
        label: definition.label,
        visualAssetId: definition.visualAssetId,
        ownerSiteId: normalized.id,
        length: entry.cells.length,
      });
      continue;
    }
    const preferred = entry.kind === "garden" ? gardenStand : null;
    const bonusKeys = entry.kind === "cottage" ? pathKeys : undefined;
    const candidates = helpers.approachCandidates(
      entry.cell,
      preferred,
      bonusKeys,
      isWorkStructureKind(entry.kind)
        ? { allowCliffShadowed: true }
        : undefined
    );
    if (candidates.length === 0) {
      errors.push(
        fail(
          "no_walkable_approach",
          `${VILLAGE_STRUCTURE_DEFINITIONS[entry.kind].label} placement ${entry.id} needs a walkable approach cell`
        )
      );
      continue;
    }
    // Prefer a stored explicit approach when it is still a valid candidate;
    // adjacent edits keep the structure's identity and orientation while the
    // ordered candidate list provides a deterministic fallback approach.
    let storedApproach: GridCell | null = null;
    if (entry.raw.approach !== undefined) {
      storedApproach = parseGridCell(entry.raw.approach);
      if (!storedApproach) {
        errors.push(
          fail(
            "invalid_approach",
            `${VILLAGE_STRUCTURE_DEFINITIONS[entry.kind].label} placement ${entry.id} requires a finite approach cell`
          )
        );
        continue;
      }
    }
    const rawFacing = entry.raw.facing;
    if (
      rawFacing !== undefined &&
      (typeof rawFacing !== "number" || !Number.isFinite(rawFacing))
    ) {
      errors.push(
        fail(
          "invalid_facing",
          `${VILLAGE_STRUCTURE_DEFINITIONS[entry.kind].label} placement ${entry.id} requires a finite facing angle`
        )
      );
      continue;
    }
    const chosenApproach =
      storedApproach &&
      candidates.some((candidate) => sameCell(candidate, storedApproach!))
        ? storedApproach
        : candidates[0]!;
    const orderedCandidates = [
      chosenApproach,
      ...candidates.filter((candidate) => !sameCell(candidate, chosenApproach)),
    ];
    const walkableCandidates = orderedCandidates.filter((candidate) =>
      isWalkable(candidate)
    );
    if (walkableCandidates.length === 0) {
      // Shared walkability override can reject every otherwise open approach.
      errors.push(
        fail(
          "no_walkable_approach",
          `${VILLAGE_STRUCTURE_DEFINITIONS[entry.kind].label} placement ${entry.id} has no walkable approach`
        )
      );
      continue;
    }
    const orderedApproaches =
      walkableCandidates.length === orderedCandidates.length
        ? orderedCandidates
        : walkableCandidates;
    if (typeof rawFacing === "number" && Number.isFinite(rawFacing)) {
      rawFacingByPlacementId.set(entry.id, rawFacing);
    }
    const primaryApproach = orderedApproaches[0]!;
    const upgrade =
      entry.raw.upgrade === "lodge" || entry.raw.upgrade === "inn"
        ? entry.raw.upgrade
        : undefined;
    const tradeTier = isVillageTradeTier(entry.raw.tradeTier)
      ? entry.raw.tradeTier
      : undefined;
    const normalized = createStructurePlacement({
      id: entry.id,
      kind: entry.kind,
      cell: entry.cell,
      ...(entry.cells.length > 1 ? { cells: entry.cells } : {}),
      approach: primaryApproach,
      facing:
        typeof rawFacing === "number" && Number.isFinite(rawFacing)
          ? rawFacing
          : structureFacingToward(entry.cell, primaryApproach),
      ...(upgrade ? { upgrade } : {}),
      ...(tradeTier ? { tradeTier } : {}),
    });
    normalizedStructures.push(normalized);
    const siteId = structureSiteId(entry.kind, normalized.id, entry.cell);
    const replacesSiteId =
      typeof entry.raw.replacesSiteId === "string" &&
      entry.raw.replacesSiteId.length > 0
        ? entry.raw.replacesSiteId
        : undefined;
    resolvedStructures.push({
      kind: entry.kind,
      placementId: normalized.id,
      siteId,
      cells: entry.cells.map((cell) => ({ x: cell.x, z: cell.z })),
      cell: { x: entry.cell.x, z: entry.cell.z },
      approach: { x: primaryApproach.x, z: primaryApproach.z },
      approachCells: orderedApproaches.map((cell) => ({
        x: cell.x,
        z: cell.z,
      })),
      facing: normalized.facing,
      buildingKind: definition.buildingKind,
      label: tradeTier
        ? structureTradeTierLabel(entry.kind, tradeTier)
        : definition.label,
      visualAssetId: definition.visualAssetId,
      ownerSiteId: siteId,
      length: entry.cells.length,
      ...(replacesSiteId ? { replacesSiteId } : {}),
      ...(normalized.upgrade ? { upgrade: normalized.upgrade } : {}),
      ...(normalized.tradeTier ? { tradeTier: normalized.tradeTier } : {}),
    });
  }
  return {
    normalizedStructures,
    resolvedStructures,
    rawFacingByPlacementId,
    errors,
  };
}

interface BridgeResolutionResult {
  readonly normalizedBridges: readonly BridgePlacement[];
  readonly resolvedBridges: readonly ResolvedBridgePlacement[];
  readonly errors: readonly PlacementError[];
}

function routeExplicitBridges(
  place: VillagePlace,
  basePlan: VillagePlan,
  provisionalBridges: readonly ProvisionalBridge[],
  occupied: ReadonlySet<string>,
  providedIsWalkable: ((cell: GridCell) => boolean) | undefined
): BridgeResolutionResult {
  const nodeLayout = deriveVillageLayout({
    terrain: place.terrain.map((row) => row.map((cell) => cell.kind)),
    structures: [],
    blockedCells: sortedBlockedCells(occupied),
  });
  const nodeIds = new Set(nodeLayout.graph.nodes.map((node) => node.id));
  const defaultIsWalkable = (cell: GridCell): boolean =>
    isWalkableCell(place as unknown as VillageWorldState, basePlan, cell.x, cell.z);
  const isWalkable = providedIsWalkable ?? defaultIsWalkable;
  const errors: PlacementError[] = [];
  const normalizedBridges: BridgePlacement[] = [];
  const resolvedBridges: ResolvedBridgePlacement[] = [];

  for (const entry of provisionalBridges) {
    const fail = (code: string, message: string): PlacementError => ({
      placementId: entry.id,
      cell: { x: entry.cell.x, z: entry.cell.z },
      code,
      message,
    });
    let invalidEndpoint: PlacementError | null = null;
    for (const [point, label] of [
      [entry.endpoints[0], "start"],
      [entry.endpoints[1], "end"],
    ] as const) {
      if (!nodeIds.has(cellNodeId(point))) {
        invalidEndpoint = fail(
          "endpoint_not_walkable",
          `bridge placement ${entry.id} ${label} endpoint ${point.x},${point.z} is not walkable`
        );
        break;
      }
      if (!isWalkable(point)) {
        invalidEndpoint = fail(
          "endpoint_not_walkable",
          `bridge placement ${entry.id} ${label} endpoint ${point.x},${point.z} is not walkable`
        );
        break;
      }
    }
    if (invalidEndpoint) {
      errors.push(invalidEndpoint);
      continue;
    }
    const startNodeId = cellNodeId(entry.endpoints[0]);
    const endNodeId = cellNodeId(entry.endpoints[1]);
    const ordered =
      compareText(startNodeId, endNodeId) <= 0
        ? [entry.endpoints[0], entry.endpoints[1]]
        : [entry.endpoints[1], entry.endpoints[0]];
    const endpointNodeIds: readonly [string, string] =
      compareText(startNodeId, endNodeId) <= 0
        ? [startNodeId, endNodeId]
        : [endNodeId, startNodeId];
    const normalized = normalizedBridgePlacement(
      entry.id,
      entry.cell,
      [
        { x: ordered[0]!.x, z: ordered[0]!.z },
        { x: ordered[1]!.x, z: ordered[1]!.z },
      ],
      entry.variant,
      entry.status
    );
    normalizedBridges.push(normalized);
    const definition = VILLAGE_BRIDGE_DEFINITIONS[entry.variant];
    const endpointCells = endpointNodeIds.map(
      (nodeId) => parseVillageCellNodeId(nodeId)!
    ) as unknown as readonly [GridCell, GridCell];
    const dx = endpointCells[1].x - endpointCells[0].x;
    const dz = endpointCells[1].z - endpointCells[0].z;
    const yaw = Math.atan2(dx, dz);
    const edgeId = `edge:${entry.id}`;
    resolvedBridges.push({
      kind: "bridge",
      placementId: entry.id,
      cells: [{ x: entry.cell.x, z: entry.cell.z }],
      endpointCells: [
        { x: endpointCells[0].x, z: endpointCells[0].z },
        { x: endpointCells[1].x, z: endpointCells[1].z },
      ],
      endpointNodeIds,
      edgeId,
      variant: entry.variant,
      visualAssetId: definition.visualAssetId,
      yaw,
      span: VILLAGE_TILE_SIZE + BRIDGE_SPAN_OVERHANG,
      status: entry.status,
      label: definition.label,
    });
  }
  return { normalizedBridges, resolvedBridges, errors };
}

function buildExplicitPlan(
  state: PlaceWorldState,
  basePlan: VillagePlan,
  resolvedStructures: readonly ResolvedStructurePlacement[]
): { plan: VillagePlan; buildingStructures: VillagePlaceStructure[] } {
  const structureCells = new Set<string>();
  for (const structure of resolvedStructures) {
    structureCells.add(cellKey(structure.cell));
  }
  // Base legacy plan entries on final explicit cells are replaced by the
  // explicit placement's authoritative kind and orientation.
  const buildings: ResolvedBuilding[] = basePlan.buildings
    .filter(
      (building) =>
        !structureCells.has(cellKey({ x: building.x, z: building.z }))
    )
    .map((building) => ({ ...building }));
  const gardens: ResolvedGarden[] = basePlan.gardens
    .filter((garden) => !structureCells.has(cellKey(garden)))
    .map((garden) => ({ ...garden }));
  const paths = basePlan.paths.filter(
    (path) => !structureCells.has(cellKey(path))
  );
  const buildingStructures: VillagePlaceStructure[] = [];

  for (const structure of resolvedStructures) {
    const { cell, kind } = structure;
    if (kind === "road" || kind === "wall") {
      buildingStructures.push({
        id: structure.siteId,
        x: cell.x,
        z: cell.z,
        kind,
        label: structure.label,
        approach: structure.approachCells.map((entry) => ({
          x: entry.x,
          z: entry.z,
        })),
      });
      continue;
    }
    if (kind === "garden") {
      const terrain = state.terrain[cell.z]?.[cell.x];
      gardens.push({
        x: cell.x,
        z: cell.z,
        elevation: terrain?.elevation ?? 0,
        seed: hashString(`${state.seed}:garden:${cell.x}:${cell.z}`),
      });
      buildingStructures.push({
        id: structure.siteId,
        x: cell.x,
        z: cell.z,
        kind: "garden",
        label: structure.label,
        approach: structure.approachCells.map((entry) => ({
          x: entry.x,
          z: entry.z,
        })),
      });
      continue;
    }
    if (kind === "dock") {
      const definition = VILLAGE_STRUCTURE_DEFINITIONS[kind];
      const terrain = state.terrain[cell.z]?.[cell.x];
      buildings.push({
        id: `dock-${cell.x}-${cell.z}`,
        x: cell.x,
        z: cell.z,
        height: definition.footprintHeight,
        kind: "dock",
        facing: structure.facing,
        paletteIndex:
          hashString(`${state.seed}:${cell.x}:${cell.z}:dock`) % PALETTE_COUNT,
        baseElevation: terrain?.elevation ?? 0,
        placementId: structure.placementId,
        structureKind: kind,
      });
      buildingStructures.push({
        id: structure.siteId,
        x: cell.x,
        z: cell.z,
        kind: "fishing",
        label: "Fishing dock",
        approach: structure.approachCells.map((entry) => ({
          x: entry.x,
          z: entry.z,
        })),
      });
      continue;
    }
    const definition = VILLAGE_STRUCTURE_DEFINITIONS[kind];
    const buildingKind = definition.buildingKind;
    if (!buildingKind) continue;
    const terrain = state.terrain[cell.z]?.[cell.x];
    const paletteIndex =
      hashString(`${state.seed}:${cell.x}:${cell.z}:${buildingKind}`) %
      PALETTE_COUNT;
    buildings.push({
      id: `${buildingKind}-${cell.x}-${cell.z}`,
      x: cell.x,
      z: cell.z,
      height: definition.footprintHeight,
      kind: buildingKind,
      facing: structure.facing,
      paletteIndex,
      baseElevation: terrain?.elevation ?? 0,
      placementId: structure.placementId,
      structureKind: kind,
      ...(kind === "cottage"
        ? { housingTier: structure.upgrade ?? "cottage" }
        : {}),
      ...(structure.tradeTier !== undefined
        ? { tradeTier: structure.tradeTier }
        : {}),
    });
    if (kind === "cottage") {
      buildingStructures.push({
        id: structure.siteId,
        x: cell.x,
        z: cell.z,
        kind: "home",
        label:
          structure.upgrade === "inn"
            ? "Inn"
            : structure.upgrade === "lodge"
              ? "Lodge"
              : "Cottage",
        approach: structure.approachCells.map((entry) => ({
          x: entry.x,
          z: entry.z,
        })),
      });
    } else if (kind === "store") {
      buildingStructures.push({
        id: structure.siteId,
        x: cell.x,
        z: cell.z,
        kind: "storehouse",
        label: "Storehouse",
        approach: structure.approachCells.map((entry) => ({
          x: entry.x,
          z: entry.z,
        })),
      });
    } else if (
      kind === "workshop" ||
      kind === "bakery" ||
      kind === "boathouse" ||
      kind === "mill" ||
      kind === "smokehouse" ||
      kind === "kiln"
    ) {
      buildingStructures.push({
        id: structure.siteId,
        x: cell.x,
        z: cell.z,
        kind,
        label: structure.label,
        approach: structure.approachCells.map((entry) => ({
          x: entry.x,
          z: entry.z,
        })),
      });
    }
  }
  // Explicit placements never run the retired storybook registry neighbor
  // rules; sim-gated transforms (for example cottage + store -> bakery) are
  // compiled as community project opportunities in the ecosystem pass below.

  // Keep explicit buildings connected to the ordinary path read: empty
  // meadow/bank neighbors around a placed building become paths just like
  // resolved legacy buildings. This is presentation-only and never inferred
  // from height stacks.
  return {
    plan: { buildings, gardens, paths },
    buildingStructures,
  };
}

function materializedPlacements(
  place: VillagePlace
): readonly unknown[] {
  return Array.isArray(place.placements) ? place.placements : [];
}

function planWithoutExplicitBridgeDecks(
  place: VillagePlace,
  explicitBridgeCells: ReadonlySet<string>
): VillagePlan {
  if (explicitBridgeCells.size === 0) {
    return resolveWorld(place as unknown as VillageWorldState);
  }
  const heights = new Map(place.heights);
  let removedHeight = false;
  for (const key of explicitBridgeCells) {
    if (heights.delete(key)) removedHeight = true;
  }
  if (!removedHeight) {
    return resolveWorld(place as unknown as VillageWorldState);
  }
  // Explicit bridge decks may materialize a height for rendering, but that
  // derived height must not make the legacy planner classify the deck as a
  // block-built bridge and invent neighboring gardens/paths that block its
  // own banks. The shared resolver owns bridge geometry independently.
  return resolveWorld({
    ...place,
    heights,
  } as unknown as VillageWorldState);
}

function sanitizePlanWithoutExplicitBridgeDecks(
  plan: VillagePlan,
  explicitBridgeCells: ReadonlySet<string>,
  explicitStructureCells: ReadonlySet<string> = new Set()
): VillagePlan {
  if (
    explicitBridgeCells.size === 0 &&
    explicitStructureCells.size === 0
  ) {
    return plan;
  }
  const removedBuildingCells = new Set<string>();
  const buildings = plan.buildings.filter((building) => {
    const key = cellKey(building);
    if (
      explicitBridgeCells.has(key) ||
      explicitStructureCells.has(key)
    ) {
      removedBuildingCells.add(key);
      return false;
    }
    return true;
  });
  const remainingBuildings = new Set(
    buildings.map((building) => cellKey(building))
  );
  const gardens = plan.gardens
    .filter((garden) => !explicitStructureCells.has(cellKey(garden)))
    .filter((garden) => {
      if (explicitBridgeCells.size === 0) return true;
      let adjacentRemoved = false;
      let adjacentRemaining = 0;
      for (const [dx, dz] of APPROACH_DIRECTIONS) {
        const key = cellKey({ x: garden.x + dx, z: garden.z + dz });
        if (removedBuildingCells.has(key)) adjacentRemoved = true;
        if (remainingBuildings.has(key)) adjacentRemaining += 1;
      }
      if (!adjacentRemoved) return true;
      return adjacentRemaining >= 2;
    });
  return {
    buildings,
    gardens,
    paths: plan.paths.filter((path) => {
      const key = cellKey(path);
      return (
        !explicitBridgeCells.has(key) &&
        !explicitStructureCells.has(key)
      );
    }),
  };
}

/** Stable opportunity site identity for a one-cell crossing at `cell`. */
export function crossingOpportunitySiteId(cell: GridCell): string {
  return `project:${bridgePlacementIdForCell(cell)}`;
}

interface DerivedCrossingOpportunities {
  readonly layout: VillageLayout;
  readonly opportunities: readonly ResolvedCrossingOpportunity[];
}

function deriveCrossingOpportunities(
  place: VillagePlace,
  basePlan: VillagePlan,
  baseLayout: VillageLayout,
  occupiedDeckCells: ReadonlySet<string>,
  isWalkable: (cell: GridCell) => boolean,
  suppressedIds: ReadonlySet<string>
): DerivedCrossingOpportunities {
  const nodeIds = new Set(baseLayout.graph.nodes.map((node) => node.id));
  const definition = VILLAGE_BRIDGE_DEFINITIONS.rope;
  const opportunities: ResolvedCrossingOpportunity[] = [];
  const opportunityEdges: Array<VillageLayout["graph"]["edges"][number]> = [];
  const opportunitySites: VillageSiteDefinition[] = [];
  const bankIsWalkable = (cell: GridCell): boolean =>
    nodeIds.has(cellNodeId(cell)) && isWalkable(cell);

  for (let z = 0; z < place.size; z += 1) {
    for (let x = 0; x < place.size; x += 1) {
      const cell = { x, z };
      const terrainKind = place.terrain[z]?.[x]?.kind;
      if (terrainKind !== "water") continue;
      const placementId = bridgePlacementIdForCell(cell);
      if (
        occupiedDeckCells.has(cellKey(cell)) ||
        suppressedIds.has(placementId) ||
        suppressedIds.has(cellKey(cell))
      ) {
        continue;
      }
      const endpoints = previewBridgeEndpoints(place, cell, {
        plan: basePlan,
        isWalkable: bankIsWalkable,
      });
      if (!endpoints) continue;
      const startNodeId = cellNodeId(endpoints[0]);
      const endNodeId = cellNodeId(endpoints[1]);
      if (startNodeId === endNodeId) continue;
      if (!bankIsWalkable(endpoints[0]) || !bankIsWalkable(endpoints[1])) {
        continue;
      }
      const ordered =
        compareText(startNodeId, endNodeId) <= 0
          ? endpoints
          : ([endpoints[1], endpoints[0]] as const);
      const endpointNodeIds: readonly [string, string] =
        compareText(startNodeId, endNodeId) <= 0
          ? [startNodeId, endNodeId]
          : [endNodeId, startNodeId];
      const endpointCells: readonly [GridCell, GridCell] = [
        { x: ordered[0].x, z: ordered[0].z },
        { x: ordered[1].x, z: ordered[1].z },
      ];
      const dx = endpointCells[1].x - endpointCells[0].x;
      const dz = endpointCells[1].z - endpointCells[0].z;
      const edgeId = `edge:${placementId}`;
      const siteId = crossingOpportunitySiteId(cell);
      const opportunity: ResolvedCrossingOpportunity = {
        kind: "crossing",
        placementId,
        siteId,
        edgeId,
        cell: { x, z },
        cells: [{ x, z }],
        endpointCells,
        endpointNodeIds,
        variant: "rope",
        visualAssetId: definition.visualAssetId,
        yaw: Math.atan2(dx, dz),
        span: VILLAGE_TILE_SIZE + BRIDGE_SPAN_OVERHANG,
        label: `New ${definition.label.toLowerCase()}`,
        workSeconds: definition.defaultWorkSeconds,
        inputs: { ...definition.defaultInputs },
      };
      opportunities.push(opportunity);
      // An opportunity is not a bridge placement yet, so its future edge is a
      // closed non-bridge edge until an acknowledged completion opens it.
      opportunityEdges.push({
        id: edgeId,
        from: endpointNodeIds[0],
        to: endpointNodeIds[1],
        kind: "path",
        passable: false,
      });
      opportunitySites.push({
        id: siteId,
        kind: "crossing",
        nodeIds: [endpointNodeIds[0], endpointNodeIds[1]],
        rule: createProjectRule({
          edgeId,
          workSeconds: definition.defaultWorkSeconds,
          inputs: definition.defaultInputs,
        }),
        label: opportunity.label,
      });
    }
  }
  if (opportunities.length === 0) {
    return { layout: baseLayout, opportunities };
  }
  const layout = normalizeVillageLayout({
    graph: {
      nodes: baseLayout.graph.nodes.map((node) => ({ id: node.id })),
      edges: [...baseLayout.graph.edges, ...opportunityEdges],
    },
    sites: [...baseLayout.sites, ...opportunitySites],
  });
  return { layout, opportunities };
}

/**
 * Pure environment resolution. Invalid placements remain reported in
 * `errors` and never create graph edges, sites or buildings.
 */
function applyRoadTravelMultipliers(
  layout: VillageLayout,
  roadCellKeys: ReadonlySet<string>
): VillageLayout {
  if (roadCellKeys.size === 0) return layout;
  const edges = layout.graph.edges.map((edge) => {
    if (edge.kind !== "path" || !edge.passable) return edge;
    const from = parseVillageCellNodeId(edge.from);
    const to = parseVillageCellNodeId(edge.to);
    if (!from || !to) return edge;
    if (
      !roadCellKeys.has(cellKey(from)) &&
      !roadCellKeys.has(cellKey(to))
    ) {
      return edge;
    }
    return {
      ...edge,
      travelMultiplier: VILLAGE_ROAD_TRAVEL_MULTIPLIER,
    };
  });
  return normalizeVillageLayout({
    graph: { nodes: layout.graph.nodes, edges },
    sites: layout.sites,
  });
}

export function resolveVillageEnvironment(
  place: VillagePlace,
  options: ResolveVillageEnvironmentOptions = {}
): ResolvedVillageEnvironment {
  if (!place || !Array.isArray(place.terrain) || place.terrain.length === 0) {
    throw new Error("village environment requires an editable place");
  }
  const factors = options.factors ?? EMPTY_FACTORS;
  const rawPlacements = materializedPlacements(place);
  const explicitBridgeCells = new Set<string>();
  const rawStructureCells = new Set<string>();
  for (const raw of rawPlacements) {
    const rawKind = rawPlacementKind(raw);
    if (rawKind === "bridge") {
      for (const cell of rawPlacementCells(raw)) {
        explicitBridgeCells.add(cellKey(cell));
      }
    } else if (rawKind && rawKind !== "channel") {
      for (const cell of rawPlacementCells(raw)) {
        rawStructureCells.add(cellKey(cell));
      }
    }
  }
  const basePlan =
    options.plan === undefined
      ? planWithoutExplicitBridgeDecks(place, explicitBridgeCells)
      : sanitizePlanWithoutExplicitBridgeDecks(
          options.plan,
          explicitBridgeCells,
          rawStructureCells
        );
  const baseOccupied = basePlanOccupiedCells(basePlan);

  const errors: PlacementError[] = [];
  const provisionalStructures: ProvisionalStructure[] = [];
  const provisionalBridges: ProvisionalBridge[] = [];
  const provisionalChannels: ProvisionalChannel[] = [];
  const seenIds = new Set<string>();
  const seenCells = new Set<string>();
  const occupiedDeckCells = new Set<string>();
  for (const raw of rawPlacements) {
    for (const cell of rawPlacementCells(raw)) {
      occupiedDeckCells.add(cellKey(cell));
    }
  }

  // Pass A: shape, terrain/tree/occupancy, duplicate id/cell and span checks.
  for (const raw of rawPlacements) {
    const record = rawPlacementRecord(raw);
    const id = rawPlacementId(raw);
    const cells = rawPlacementCells(raw);
    const cell = cells[0] ? { x: cells[0].x, z: cells[0].z } : null;
    const fail = (code: string, message: string): PlacementError => ({
      placementId: id,
      cell,
      code,
      message,
    });
    if (!record) {
      errors.push(fail("invalid_placement", "placement must be an object"));
      continue;
    }
    if (!id) {
      errors.push(
        fail("missing_id", "placement requires a durable placement id")
      );
      continue;
    }
    if (seenIds.has(id)) {
      errors.push(fail("duplicate_id", `duplicate placement id ${id}`));
      continue;
    }
    const kind = rawPlacementKind(raw);
    if (!kind) {
      errors.push(
        fail(
          "invalid_kind",
          `placement ${id} must have kind bridge, channel, cottage, garden, store, road or wall`
        )
      );
      continue;
    }
    if (kind === "bridge" && cells.length !== 1) {
      errors.push(
        fail(
          "unsupported_span",
          `bridge placement ${id} must cover exactly one footprint cell in this slice`
        )
      );
      continue;
    }
    const rawCell = cells[0];
    if (!rawCell || !isFiniteCell(rawCell)) {
      errors.push(
        fail(
          "invalid_cell",
          `${kind} placement ${id} requires a finite footprint cell`
        )
      );
      continue;
    }
    if (!inBounds(place, rawCell)) {
      errors.push(
        fail(
          "cell_out_of_bounds",
          `${kind} placement ${id} cell ${rawCell.x},${rawCell.z} is out of bounds`
        )
      );
      continue;
    }
    const cellKeyValue = cellKey(rawCell);
    if (kind === "channel") {
      const targetSiteId = record.targetSiteId;
      const sourceCell = parseGridCell(record.sourceCell);
      if (
        typeof targetSiteId !== "string" ||
        targetSiteId.length === 0 ||
        !sourceCell
      ) {
        errors.push(
          fail(
            "missing_channel_metadata",
            `channel placement ${id} requires targetSiteId and sourceCell`
          )
        );
        continue;
      }
      const overlap = cells.find((cell) => seenCells.has(cellKey(cell)));
      if (overlap) {
        errors.push(
          fail(
            "duplicate_cell",
            `placement ${id} overlaps another placement at ${cellKey(overlap)}`
          )
        );
        continue;
      }
      seenIds.add(id);
      for (const cell of cells) seenCells.add(cellKey(cell));
      provisionalChannels.push({
        raw: record,
        id,
        cells: cells.map((cell) => ({ x: cell.x, z: cell.z })),
        targetSiteId,
        sourceCell: { x: sourceCell.x, z: sourceCell.z },
      });
      continue;
    }
    if (seenCells.has(cellKeyValue)) {
      errors.push(
        fail(
          "duplicate_cell",
          `placement ${id} overlaps another placement at ${cellKeyValue}`
        )
      );
      continue;
    }

    if (kind === "bridge") {
      const terrainKind = place.terrain[rawCell.z]?.[rawCell.x]?.kind;
      if (terrainKind !== "water") {
        errors.push(
          fail(
            "cell_not_water",
            `bridge placement ${id} deck cell ${rawCell.x},${rawCell.z} must be water`
          )
        );
        continue;
      }
      const variant = record.variant;
      if (!isBridgeVariant(variant)) {
        errors.push(
          fail(
            "unknown_variant",
            `bridge placement ${id} has unknown variant ${String(variant)}`
          )
        );
        continue;
      }
      const status = record.status;
      if (status !== "open" && status !== "damaged") {
        errors.push(
          fail(
            "invalid_status",
            `bridge placement ${id} has invalid status ${String(status)}`
          )
        );
        continue;
      }
      const endpoints = record.endpoints;
      if (!Array.isArray(endpoints) || endpoints.length !== 2) {
        errors.push(
          fail(
            "missing_endpoints",
            `bridge placement ${id} requires two explicit endpoints`
          )
        );
        continue;
      }
      const startRaw = endpoints[0];
      const endRaw = endpoints[1];
      if (!isFiniteCell(startRaw) || !isFiniteCell(endRaw)) {
        errors.push(
          fail(
            "invalid_endpoints",
            `bridge placement ${id} requires finite endpoint cells`
          )
        );
        continue;
      }
      const start: GridCell = { x: startRaw.x, z: startRaw.z };
      const end: GridCell = { x: endRaw.x, z: endRaw.z };
      if (
        !Number.isInteger(start.x) ||
        !Number.isInteger(start.z) ||
        !Number.isInteger(end.x) ||
        !Number.isInteger(end.z)
      ) {
        errors.push(
          fail(
            "invalid_endpoints",
            `bridge placement ${id} endpoint cells must be integers`
          )
        );
        continue;
      }
      if (!inBounds(place, start) || !inBounds(place, end)) {
        errors.push(
          fail(
            "endpoint_out_of_bounds",
            `bridge placement ${id} endpoint is out of bounds`
          )
        );
        continue;
      }
      if (cellKey(start) === cellKey(end)) {
        errors.push(
          fail(
            "duplicate_endpoints",
            `bridge placement ${id} endpoints must differ`
          )
        );
        continue;
      }
      const crossesBridge =
        start.x + end.x === rawCell.x * 2 &&
        start.z + end.z === rawCell.z * 2 &&
        Math.abs(start.x - rawCell.x) + Math.abs(start.z - rawCell.z) === 1 &&
        Math.abs(end.x - rawCell.x) + Math.abs(end.z - rawCell.z) === 1;
      if (!crossesBridge) {
        errors.push(
          fail(
            "endpoints_not_across_span",
            `bridge placement ${id} endpoints must be opposite walkable neighbors of its deck cell`
          )
        );
        continue;
      }
      seenIds.add(id);
      seenCells.add(cellKeyValue);
      provisionalBridges.push({
        raw: record,
        id,
        cell: { x: rawCell.x, z: rawCell.z },
        endpoints: [start, end],
        variant,
        status,
      });
    } else {
      const invalid = validateRawStructureCells(
        record,
        kind,
        cells,
        place,
        basePlan,
        baseOccupied,
        options.allowOwnedStructureHeights === true
      );
      if (invalid) {
        errors.push(invalid);
        continue;
      }
      const overlap = cells.find((entry) => seenCells.has(cellKey(entry)));
      if (overlap) {
        errors.push(
          fail(
            "duplicate_cell",
            `placement ${id} overlaps another placement at ${cellKey(overlap)}`
          )
        );
        continue;
      }
      seenIds.add(id);
      for (const entry of cells) seenCells.add(cellKey(entry));
      provisionalStructures.push({
        raw: record,
        id,
        kind,
        cells: cells.map((entry) => ({ x: entry.x, z: entry.z })),
        cell: { x: rawCell.x, z: rawCell.z },
      });
    }
  }

  // Pass B: derive/validate structure approach/orientation and bridge endpoints.
  const structureResult = routeExplicitStructures(
    place,
    basePlan,
    baseOccupied,
    provisionalStructures,
    options.isWalkable
  );
  errors.push(...structureResult.errors);
  const explicitStructureCells = new Set<string>();
  for (const structure of structureResult.normalizedStructures) {
    if (structure.kind === "road") continue;
    for (const cell of structure.cells) {
      explicitStructureCells.add(cellKey(cell));
    }
  }
  const finalOccupiedKeys = new Set<string>(baseOccupied);
  for (const key of explicitStructureCells) finalOccupiedKeys.add(key);
  const bridgeResult = routeExplicitBridges(
    place,
    basePlan,
    provisionalBridges,
    finalOccupiedKeys,
    options.isWalkable
  );
  errors.push(...bridgeResult.errors);

  // Final combined occupancy, plan and structures. Sites come only from
  // explicit structure placements (never from height stacks or preset tables).
  const resolvedStructures = [...structureResult.resolvedStructures];
  const workPositionClaims: VillageWorkPositionClaim[] = [];
  for (const structure of resolvedStructures) {
    if (
      isWorkStructureKind(structure.kind) &&
      structure.approachCells.length > 0
    ) {
      workPositionClaims.push({
        siteId: structure.placementId,
        candidates: structure.approachCells,
      });
    }
  }
  const workPositionAllocations = new Map(
    allocateVillageWorkPositions(workPositionClaims).map((allocation) => [
      allocation.siteId,
      allocation.cells,
    ])
  );
  for (let index = 0; index < resolvedStructures.length; index += 1) {
    const structure = resolvedStructures[index]!;
    if (!isWorkStructureKind(structure.kind)) continue;
    const allocated = workPositionAllocations.get(structure.placementId);
    const primary = allocated?.[0];
    if (!allocated || !primary) continue;
    const rawFacing = structureResult.rawFacingByPlacementId.get(
      structure.placementId
    );
    resolvedStructures[index] = {
      ...structure,
      approach: { x: primary.x, z: primary.z },
      approachCells: allocated.map((cell) => ({ x: cell.x, z: cell.z })),
      facing:
        rawFacing !== undefined
          ? rawFacing
          : structureFacingToward(structure.cell, primary),
    };
  }
  const explicitPlan = buildExplicitPlan(
    place,
    basePlan,
    resolvedStructures
  );
  const bridgeStructures: VillagePlaceStructure[] =
    bridgeResult.normalizedBridges.map((placement) => {
      const definition = VILLAGE_BRIDGE_DEFINITIONS[placement.variant];
      return {
        id: placement.id,
        x: placement.cells[0]!.x,
        z: placement.cells[0]!.z,
        kind: "bridge",
        endpoints: [
          { x: placement.endpoints[0].x, z: placement.endpoints[0].z },
          { x: placement.endpoints[1].x, z: placement.endpoints[1].z },
        ],
        state: placement.status,
        workSeconds: definition.defaultWorkSeconds,
        inputs: { ...definition.defaultInputs },
        label: definition.label,
      };
    });
  const input: VillagePlaceInput = {
    terrain: place.terrain.map((row) => row.map((cell) => cell.kind)),
    structures: [
      ...explicitPlan.buildingStructures,
      ...bridgeStructures,
    ],
    blockedCells: sortedBlockedCells(finalOccupiedKeys),
  };
  const roadCellKeys = new Set<string>();
  for (const structure of resolvedStructures) {
    if (structure.kind !== "road") continue;
    for (const cell of structure.cells) roadCellKeys.add(cellKey(cell));
  }
  const baseLayout = applyRoadTravelMultipliers(
    deriveVillageLayout(input),
    roadCellKeys
  );
  const defaultIsWalkable = (cell: GridCell): boolean =>
    isWalkableCell(
      place as unknown as VillageWorldState,
      basePlan,
      cell.x,
      cell.z
    );
  const baseIsWalkable = options.isWalkable ?? defaultIsWalkable;
  const ecosystemEnabled = options.ecosystem ?? place.ecosystem === true;
  const landscapeEnabled =
    ecosystemEnabled && (options.landscape ?? place.landscape === true);
  // Validate explicit irrigation channels against the resolved walkable base
  // graph, terrain, trees, footprints, grade and actual inlet/outlet water.
  const gardenBeds = gardenBedsForResolution(
    baseLayout.sites,
    resolvedStructures
  );
  const waterContext = createWaterContextFor(
    place,
    baseLayout,
    finalOccupiedKeys,
    rawPlacements,
    gardenBeds,
    baseIsWalkable
  );
  const resolvedChannels: ResolvedChannelPlacement[] = [];
  for (const provisional of provisionalChannels) {
    const validation = validateChannelPlacement(waterContext, provisional);
    if (!validation.valid) {
      errors.push({
        placementId: provisional.id,
        cell: provisional.cells[0]
          ? { x: provisional.cells[0].x, z: provisional.cells[0].z }
          : null,
        code: validation.code ?? "invalid_channel",
        message:
          validation.message ??
          `channel placement ${provisional.id} is invalid`,
      });
      continue;
    }
    const cells = provisional.cells.map((cell) => ({
      x: cell.x,
      z: cell.z,
    }));
    const outlet = cells[cells.length - 1]!;
    resolvedChannels.push({
      kind: "channel",
      placementId: provisional.id,
      siteId: provisional.targetSiteId,
      targetSiteId: provisional.targetSiteId,
      cells,
      cell: { x: outlet.x, z: outlet.z },
      sourceCell: {
        x: provisional.sourceCell.x,
        z: provisional.sourceCell.z,
      },
      inletCell: {
        x: provisional.sourceCell.x,
        z: provisional.sourceCell.z,
      },
      endpointCells: [
        { x: cells[0]!.x, z: cells[0]!.z },
        { x: outlet.x, z: outlet.z },
      ],
      visualAssetId: VILLAGE_CHANNEL_DEFINITION.visualAssetId,
      label: VILLAGE_CHANNEL_DEFINITION.label,
      ownerSiteId: provisional.targetSiteId,
      wet: true,
      blocked: false,
      status: "wet",
      waterState: "wet",
    });
  }
  resolvedChannels.sort(
    (left, right) =>
      left.cells[0]!.z - right.cells[0]!.z ||
      left.cells[0]!.x - right.cells[0]!.x ||
      compareText(left.placementId, right.placementId)
  );
  const channelTargetSiteIds = new Set(
    resolvedChannels.map((channel) => channel.targetSiteId)
  );
  const gardenWater = landscapeEnabled
    ? deriveGardenWaterMap(baseLayout, waterContext, channelTargetSiteIds)
    : new Map<string, VillageGardenWaterFacts>();
  const wateredBaseLayout = landscapeEnabled
    ? attachGardenWaterToLayout(baseLayout, gardenWater)
    : baseLayout;
  // Damaged repair sites stay pre-selected and compete through the normal
  // resource/benefit selection path; unrelated crossing opportunities remain
  // valid so their demand, selection and work progress survive a damage edit.
  const derivedOpportunities =
    options.includeOpportunities === false
      ? {
          layout: wateredBaseLayout,
          opportunities: [] as ResolvedCrossingOpportunity[],
        }
      : deriveCrossingOpportunities(
          place,
          basePlan,
          wateredBaseLayout,
          new Set<string>([
            ...occupiedDeckCells,
            ...finalOccupiedKeys,
          ]),
          baseIsWalkable,
          new Set([
            ...(place.suppressedCrossingIds ?? []),
            ...(options.suppressedCrossingIds ?? []),
          ])
        );
  const preEcosystemLayout = ecosystemEnabled
    ? {
        ...derivedOpportunities.layout,
        sites: derivedOpportunities.layout.sites.map((site) =>
          site.kind === "fishing" ? { ...site, arrival: true as const } : site
        ),
      }
    : derivedOpportunities.layout;
  const opportunities = derivedOpportunities.opportunities;
  let layout: VillageLayout = preEcosystemLayout;
  let placeChanges: readonly ResolvedPlaceChangeOpportunity[] = [];
  let ecosystemMarkerStructures: VillageEcosystemStructureInput[] = [];
  if (ecosystemEnabled && options.includeEcosystem !== false) {
    const nodeCells = new Map<string, GridCell>();
    for (const node of preEcosystemLayout.graph.nodes) {
      const cell = parseVillageCellNodeId(node.id);
      if (cell) nodeCells.set(node.id, cell);
    }
    const toEcosystemStructure = (
      structure: ResolvedStructurePlacement
    ): VillageEcosystemStructureInput => ({
      placementId: structure.placementId,
      siteId: structure.siteId,
      kind: structure.kind,
      cells: structure.cells.map((cell) => ({ x: cell.x, z: cell.z })),
      cell: { x: structure.cell.x, z: structure.cell.z },
      approach: { x: structure.approach.x, z: structure.approach.z },
      approachCells: structure.approachCells.map((cell) => ({
        x: cell.x,
        z: cell.z,
      })),
      facing: structure.facing,
      label: structure.label,
      visualAssetId: structure.visualAssetId,
      ...(structure.upgrade ? { upgrade: structure.upgrade } : {}),
      ...(structure.tradeTier !== undefined
        ? { tradeTier: structure.tradeTier }
        : {}),
    });
    const rawStructurePlacementIds = new Set<string>();
    const placedStructureKinds = new Set<string>();
    for (const raw of rawPlacements) {
      const rawKind = rawPlacementKind(raw);
      const rawId = rawPlacementId(raw);
      if (
        rawKind &&
        rawKind !== "bridge" &&
        rawKind !== "channel" &&
        rawId
      ) {
        rawStructurePlacementIds.add(rawId);
        placedStructureKinds.add(rawKind);
      }
    }
    const ecosystemStructures = resolvedStructures.map(toEcosystemStructure);
    const explicitStructures = resolvedStructures
      .filter((structure) =>
        rawStructurePlacementIds.has(structure.placementId)
      )
      .map(toEcosystemStructure);
    const homeInputs: VillageEcosystemHomeInput[] = [];
    const seenHomeIds = new Set<string>();
    for (const structure of explicitPlan.buildingStructures) {
      if (structure.kind !== "home") continue;
      const id = structure.id ?? `home:${structure.x},${structure.z}`;
      if (seenHomeIds.has(id)) continue;
      seenHomeIds.add(id);
      const cottage = resolvedStructures.find(
        (entry) =>
          entry.kind === "cottage" &&
          entry.cell.x === structure.x &&
          entry.cell.z === structure.z
      );
      homeInputs.push({
        id,
        cell: { x: structure.x, z: structure.z },
        approaches: (structure.approach ?? []).map((point) => ({
          x: point.x,
          z: point.z,
        })),
        ...(structure.label ? { label: structure.label } : {}),
        ...(cottage?.upgrade ? { upgrade: cottage.upgrade } : {}),
      });
    }
    const placementCellKeys = new Set<string>();
    for (const raw of rawPlacements) {
      for (const cell of rawPlacementCells(raw)) {
        placementCellKeys.add(cellKey(cell));
      }
    }
    const reservedApproachCells = new Set<string>();
    for (const structure of resolvedStructures) {
      if (
        structure.kind !== "workshop" &&
        structure.kind !== "bakery" &&
        structure.kind !== "boathouse" &&
        structure.kind !== "mill" &&
        structure.kind !== "smokehouse" &&
        structure.kind !== "kiln"
      ) {
        continue;
      }
      for (const cell of structure.approachCells) {
        reservedApproachCells.add(cellKey(cell));
      }
    }
    const suppressedStructureIds = new Set<string>([
      ...(place.suppressedStructureIds ?? []),
      ...(options.suppressedStructureIds ?? []),
    ]);
    const validationCache = new Map<
      string,
      ReturnType<typeof previewVillagePlacement>
    >();
    const validateStructure = (candidate: StructurePlacement) => {
      const cacheKey = `${candidate.id}:${candidate.kind}:${candidate.cells
        .map(cellKey)
        .join("|")}:${cellKey(candidate.approach)}:${candidate.facing}`;
      const cached = validationCache.get(cacheKey);
      const preview =
        cached ??
        previewVillagePlacement(place, candidate, {
          plan: basePlan,
          ...(options.isWalkable ? { isWalkable: options.isWalkable } : {}),
        });
      if (!cached) validationCache.set(cacheKey, preview);
      const placement =
        preview.placement &&
        preview.placement.kind !== "bridge" &&
        preview.placement.kind !== "channel"
          ? preview.placement
          : null;
      return {
        placement: placement
          ? {
              placementId: placement.placementId,
              siteId: placement.siteId,
              kind: placement.kind,
              cells: placement.cells.map((cell) => ({
                x: cell.x,
                z: cell.z,
              })),
              cell: { x: placement.cell.x, z: placement.cell.z },
              approach: { x: placement.approach.x, z: placement.approach.z },
              approachCells: placement.approachCells.map((cell) => ({
                x: cell.x,
                z: cell.z,
              })),
              facing: placement.facing,
              label: placement.label,
            }
          : null,
        errors: preview.errors,
      };
    };
    const replacedGardenSiteIds = new Set<string>();
    for (const structure of resolvedStructures) {
      if (structure.kind === "garden" && structure.replacesSiteId) {
        replacedGardenSiteIds.add(structure.replacesSiteId);
      }
    }
    const derivedEcosystem = deriveVillageEcosystem({
      size: place.size,
      terrainKinds: place.terrain.map((row) =>
        row.map((cell) => cell.kind)
      ),
      heights: place.heights,
      trees: place.trees,
      stairs: new Set(place.stairs ? place.stairs.keys() : []),
      blockedCells: finalOccupiedKeys,
      placementCells: placementCellKeys,
      suppressedStructureIds,
      baseLayout: preEcosystemLayout,
      nodeCells,
      homes: homeInputs,
      explicitStructures,
      resolvedStructures: ecosystemStructures,
      edgeTravelSeconds: VILLAGE_DEFAULT_EDGE_TRAVEL_SECONDS,
      landscape: landscapeEnabled,
      waterContext,
      gardenWater,
      replacedGardenSiteIds,
      shortageArchetype: place.shortageArchetype ?? null,
      ...(options.census !== undefined ? { census: options.census } : {}),
      placedStructureKinds: [...placedStructureKinds],
      reservedApproachCells,
      ...(options.includeEcosystemOffers === false
        ? { includeOffers: false }
        : {}),
      validateStructure,
    });
    layout = normalizeVillageLayout(derivedEcosystem.layout);
    placeChanges = derivedEcosystem.placeChanges;
    ecosystemMarkerStructures = ecosystemStructures;
  } else {
    ecosystemMarkerStructures = resolvedStructures.map((structure) => ({
      placementId: structure.placementId,
      siteId: structure.siteId,
      kind: structure.kind,
      cells: structure.cells.map((cell) => ({ x: cell.x, z: cell.z })),
      cell: { x: structure.cell.x, z: structure.cell.z },
      approach: { x: structure.approach.x, z: structure.approach.z },
      approachCells: structure.approachCells.map((cell) => ({
        x: cell.x,
        z: cell.z,
      })),
      facing: structure.facing,
      label: structure.label,
      visualAssetId: structure.visualAssetId,
    }));
  }
  // Explicit placement site markers (homes/gardens/stores/docks/roads/walls)
  // and bridges share the same stable marker-cell contract.

  const repairSiteFor = (placementId: string) =>
    layout.sites.find((site) => site.id === placementId);
  const resolvedBridges: ResolvedBridgePlacement[] =
    bridgeResult.resolvedBridges.map((bridge) => {
      const repairSite = repairSiteFor(bridge.placementId);
      return {
        ...bridge,
        ...(repairSite ? { repairSite } : {}),
      };
    });
  const fallowEligibleSiteIds = [
    ...new Set(
      resolvedStructures
        .filter((structure) => structure.kind === "garden")
        .map((structure) => structure.replacesSiteId)
        .filter(
          (siteId): siteId is string =>
            typeof siteId === "string" &&
            layout.sites.some(
              (site) =>
                site.id === siteId &&
                site.kind === "garden" &&
                site.rule.type === "produce"
            )
        )
    ),
  ].sort(compareText);
  const placements: ResolvedPlacement[] = [
    ...resolvedBridges,
    ...resolvedStructures,
    ...resolvedChannels,
  ];
  placements.sort((left, right) => {
    const leftCell = left.cells[0] ?? { x: 0, z: 0 };
    const rightCell = right.cells[0] ?? { x: 0, z: 0 };
    return (
      leftCell.z - rightCell.z ||
      leftCell.x - rightCell.x ||
      compareText(left.placementId, right.placementId)
    );
  });

  const placeRevision =
    typeof place.revision === "number" &&
    Number.isInteger(place.revision) &&
    place.revision >= 0
      ? place.revision
      : 0;
  const revision =
    options.revision !== undefined &&
    Number.isInteger(options.revision) &&
    options.revision >= 0
      ? Math.max(placeRevision, options.revision)
      : placeRevision;
  const markerNodeCells = new Map<string, GridCell>();
  for (const node of layout.graph.nodes) {
    const cell = parseVillageCellNodeId(node.id);
    if (cell) markerNodeCells.set(node.id, cell);
  }
function attachInnHearthSites(
  layout: VillageLayout,
  structures: readonly ResolvedStructurePlacement[]
): VillageLayout {
  const graphNodeIds = new Set(layout.graph.nodes.map((node) => node.id));
  const siteIds = new Set(layout.sites.map((site) => site.id));
  const added: VillageSiteDefinition[] = [];
  for (const structure of structures) {
    if (structure.kind !== "cottage" || structure.upgrade !== "inn") continue;
    const hearthId = `hearth:${cellKey(structure.cell)}`;
    if (siteIds.has(hearthId)) continue;
    const candidateNodeIds = structure.approachCells
      .map(cellNodeId)
      .filter((id) => graphNodeIds.has(id));
    const fallbackNodeId = cellNodeId(structure.approach);
    const nodeIds =
      candidateNodeIds.length > 0
        ? [...new Set(candidateNodeIds)]
        : graphNodeIds.has(fallbackNodeId)
          ? [fallbackNodeId]
          : [];
    if (nodeIds.length === 0) continue;
    siteIds.add(hearthId);
    added.push(
      createHearthSiteDefinition({
        id: hearthId,
        nodeIds,
        label: `${structure.label || "Inn"} Hearth`,
        tier: 3,
      })
    );
  }
  if (added.length === 0) return layout;
  return normalizeVillageLayout({
    graph: layout.graph,
    sites: [...layout.sites, ...added],
  });
}

  layout = attachInnHearthSites(layout, resolvedStructures);
  const emergentEnabled = options.emergent === true;
  if (emergentEnabled) {
    layout = injectVillageEmergentSites({
      layout,
      nodeCells: markerNodeCells,
      terrainKinds: place.terrain.map((row) => row.map((cell) => cell.kind)),
    });
  }
  const siteCellOverrides = new Map<string, GridCell>();
  for (const opportunity of opportunities) {
    if (opportunity.kind !== "crossing") continue;
    siteCellOverrides.set(opportunity.siteId, {
      x: opportunity.cell.x,
      z: opportunity.cell.z,
    });
  }
  const bridgeMarkerStructures: VillageEcosystemStructureInput[] =
    resolvedBridges.map((bridge) => {
      const cell = bridge.cells[0] ?? { x: 0, z: 0 };
      return {
        placementId: bridge.placementId,
        siteId: bridge.placementId,
        kind: "bridge",
        cells: bridge.cells.map((entry) => ({ x: entry.x, z: entry.z })),
        cell: { x: cell.x, z: cell.z },
        approach: { x: cell.x, z: cell.z },
        approachCells: bridge.endpointCells.map((entry) => ({
          x: entry.x,
          z: entry.z,
        })),
        facing: bridge.yaw,
        label: bridge.label,
        visualAssetId: bridge.visualAssetId,
      };
    });
  const markers = buildEcosystemMarkers(
    layout,
    markerNodeCells,
    {
      resolvedStructures: [
        ...ecosystemMarkerStructures,
        ...bridgeMarkerStructures,
      ],
      placeChanges,
      channels: resolvedChannels,
      fallowEligibleSiteIds,
      siteCellOverrides,
    }
  );
  const fingerprint = canonicalJson(
    ecosystemEnabled
      ? {
          layout,
          factors,
          ecosystem: true,
          ...(landscapeEnabled ? { landscape: true } : {}),
          ...(emergentEnabled ? { emergent: true } : {}),
        }
      : {
          layout,
          factors,
          ...(emergentEnabled ? { emergent: true } : {}),
        }
  );
  return {
    revision,
    fingerprint,
    placements,
    structurePlacements: resolvedStructures,
    bridges: resolvedBridges,
    opportunities,
    placeChanges,
    markers,
    channels: resolvedChannels,
    fallowEligibleSiteIds,
    ecosystem: ecosystemEnabled,
    landscape: landscapeEnabled,
    emergent: emergentEnabled,
    layout,
    factors,
    errors,
    plan: explicitPlan.plan,
    structures: input.structures ?? [],
    blockedCells: input.blockedCells ?? [],
    input,
  };
}

/** Structure placement materialized by an area starter or loaded-save completion. */
export interface StarterStructureRequest {
  readonly id: string;
  readonly kind: StructurePlacementKind;
  readonly cell: GridCell;
  readonly upgrade?: VillageHousingUpgrade;
}

/**
 * Materializes typed structure placements with explicit approach/orientation
 * computed by the same shared helpers and work-position allocator the
 * compiler uses. Starter/load only; callers persist the returned records.
 */
export function materializeStarterStructurePlacements(
  place: VillagePlace,
  requests: readonly StarterStructureRequest[]
): {
  readonly placements: readonly StructurePlacement[];
  readonly errors: readonly PlacementError[];
} {
  const existingIds = new Set<string>();
  for (const raw of materializedPlacements(place)) {
    const id = rawPlacementId(raw);
    if (id) existingIds.add(id);
  }
  const pending = requests.filter((request) => !existingIds.has(request.id));
  if (pending.length === 0) {
    return { placements: [], errors: [] };
  }
  const tempPlace: VillagePlace = {
    ...place,
    placements: [
      ...((place.placements ?? []) as readonly VillagePlacement[]),
      ...pending.map((request) => ({
        id: request.id,
        kind: request.kind,
        cells: [{ x: request.cell.x, z: request.cell.z }],
        ...(request.upgrade ? { upgrade: request.upgrade } : {}),
      })),
    ],
  };
  const resolved = resolveVillageEnvironment(tempPlace, {
    allowOwnedStructureHeights: true,
    ecosystem: false,
    landscape: false,
    includeOpportunities: false,
    includeEcosystem: false,
  });
  const pendingIds = new Set(pending.map((request) => request.id));
  const placements = resolved.structurePlacements
    .filter((structure) => pendingIds.has(structure.placementId))
    .map((structure) =>
      createStructurePlacement({
        id: structure.placementId,
        kind: structure.kind,
        cell: structure.cell,
        cells: structure.cells,
        approach: structure.approach,
        facing: structure.facing,
        ...(structure.replacesSiteId
          ? { replacesSiteId: structure.replacesSiteId }
          : {}),
        ...(structure.upgrade ? { upgrade: structure.upgrade } : {}),
      })
    );
  return { placements, errors: resolved.errors };
}

/**
 * Candidate endpoints for a new one-cell bridge over the given deck cell,
 * using the shared walkability result. Returns null when no opposite pair of
 * walkable banks exists.
 */
export function previewBridgeEndpoints(
  place: VillagePlace,
  cell: GridCell,
  options: Pick<ResolveVillageEnvironmentOptions, "plan" | "isWalkable"> = {}
): readonly [GridCell, GridCell] | null {
  if (!inBounds(place, cell)) return null;
  const terrainKind = place.terrain[cell.z]?.[cell.x]?.kind;
  if (terrainKind !== "water") return null;
  const plan = options.plan ?? resolveWorld(place as unknown as VillageWorldState);
  const isWalkable =
    options.isWalkable ??
    ((candidate: GridCell) =>
      isWalkableCell(place as unknown as VillageWorldState, plan, candidate.x, candidate.z));
  const occupied = basePlanOccupiedCells(plan);
  for (const raw of materializedPlacements(place)) {
    const rawKind = rawPlacementKind(raw);
    if (
      !rawKind ||
      rawKind === "bridge" ||
      rawKind === "road" ||
      rawKind === "channel"
    ) {
      continue;
    }
    const record = rawPlacementRecord(raw);
    if (!record) continue;
    const cells = rawPlacementCells(raw);
    if (cells.length === 0) continue;
    // Blocking structure/wall placements block bank occupancy for candidate endpoints.
    if (
      validateRawStructureCells(record, rawKind, cells, place, plan, new Set()) ===
      null
    ) {
      for (const entry of cells) occupied.add(cellKey(entry));
    }
  }
  return candidateBridgeEndpoints(cell, (candidate) => {
    if (!inBounds(place, candidate)) return false;
    const terrain = place.terrain[candidate.z]?.[candidate.x];
    if (!terrain || terrain.kind === "water" || terrain.kind === "cliff") {
      return false;
    }
    if (occupied.has(cellKey(candidate))) return false;
    return isWalkable(candidate);
  });
}

/**
 * Preview resolver for the editor: validates a candidate placement using the
 * exact same rules as a committed placement and returns either the resolved
 * typed placement or placement errors.
 */
export function previewVillagePlacement(
  place: VillagePlace,
  candidate: VillagePlacement | StructurePlacementDraft,
  options: Pick<ResolveVillageEnvironmentOptions, "plan" | "isWalkable"> = {}
): {
  readonly placement: ResolvedPlacement | null;
  readonly errors: readonly PlacementError[];
} {
  const plan = options.plan ?? resolveWorld(place as unknown as VillageWorldState);
  let candidateId: string | null =
    typeof candidate.id === "string" && candidate.id.length > 0
      ? candidate.id
      : null;
  if (
    !candidateId &&
    candidate.kind !== "bridge" &&
    candidate.kind !== "channel"
  ) {
    const draft = candidate as StructurePlacementDraft;
    const cells = draft.cells ?? (draft.cell ? [draft.cell] : []);
    if (cells[0] && isFiniteCell(cells[0])) {
      candidateId = structurePlacementIdForCell(draft.kind, cells[0]);
    }
  }
  const normalizedCandidate = candidateId
    ? { ...candidate, id: candidateId }
    : candidate;
  const withoutCandidate = (place.placements ?? []).filter((placement) => {
    if (candidateId && rawPlacementId(placement) === candidateId) return false;
    return true;
  });
  const previewPlacements: (VillagePlacement | StructurePlacementDraft)[] = [
    ...withoutCandidate,
    normalizedCandidate,
  ];
  const previewPlace: VillagePlace = {
    ...place,
    placements: previewPlacements,
  };
  const resolved = resolveVillageEnvironment(previewPlace, {
    plan,
    ...(options.isWalkable ? { isWalkable: options.isWalkable } : {}),
    includeOpportunities: false,
    // Preview validation uses the shared placement rules only; never recurse
    // into ecosystem opportunity derivation from a candidate check.
    ecosystem: false,
    includeEcosystem: false,
  });
  const placement = candidateId
    ? resolved.placements.find(
        (entry) => entry.placementId === candidateId
      ) ?? null
    : null;
  const neighborApproachErrors = resolved.errors.filter(
    (error) =>
      error.code === "no_walkable_approach" && error.placementId !== candidateId
  );
  let newNeighborApproachErrors: PlacementError[] = [];
  if (neighborApproachErrors.length > 0) {
    const baseline = resolveVillageEnvironment(
      { ...place, placements: withoutCandidate },
      {
        plan,
        ...(options.isWalkable ? { isWalkable: options.isWalkable } : {}),
        includeOpportunities: false,
        ecosystem: false,
        includeEcosystem: false,
      }
    );
    const baselineMessages = new Set(
      baseline.errors
        .filter((error) => error.code === "no_walkable_approach")
        .map((error) => error.message)
    );
    newNeighborApproachErrors = neighborApproachErrors.filter(
      (error) => !baselineMessages.has(error.message)
    );
  }
  const errors = [
    ...resolved.errors.filter(
      (error) =>
        error.placementId === candidateId ||
        (error.placementId === null &&
          placement === null &&
          resolved.placements.every(
            (entry) => entry.placementId !== candidateId
          ))
    ),
    ...newNeighborApproachErrors,
  ];
  return { placement, errors };
}

/**
 * Preview a typed structure placement (Cottage, Garden, Store) at a cell via
 * the shared validation path, including approach and facing orientation.
 */
export function previewStructurePlacement(
  place: VillagePlace,
  kind: StructurePlacementKind,
  cell: GridCell,
  options: Pick<ResolveVillageEnvironmentOptions, "plan" | "isWalkable"> = {}
): {
  readonly placement: ResolvedStructurePlacement | null;
  readonly errors: readonly PlacementError[];
} {
  const candidateCell = { x: cell.x, z: cell.z };
  const candidate: StructurePlacementDraft = {
    id: structurePlacementIdForCell(kind, candidateCell),
    kind,
    cells: [candidateCell],
  };
  const preview = previewVillagePlacement(place, candidate, options);
  return {
    placement:
      preview.placement &&
      preview.placement.kind !== "bridge" &&
      preview.placement.kind !== "channel"
        ? preview.placement
        : null,
    errors: preview.errors,
  };
}

/** Preview resolver for the editor bridge path (same validation as commit). */
export function previewBridgePlacement(
  place: VillagePlace,
  candidate: BridgePlacement,
  options: Pick<ResolveVillageEnvironmentOptions, "plan" | "isWalkable"> = {}
): {
  readonly placement: ResolvedBridgePlacement | null;
  readonly errors: readonly PlacementError[];
} {
  const preview = previewVillagePlacement(place, candidate, options);
  return {
    placement:
      preview.placement && isBridgePlacement(preview.placement)
        ? preview.placement
        : null,
    errors: preview.errors,
  };
}
export interface PlaceChangeRevalidationResult {
  readonly valid: boolean;
  readonly alreadySatisfied: boolean;
  readonly errors: readonly PlacementError[];
}

function resolveBaseEnvironmentForRevalidation(
  place: VillagePlace,
  options: Pick<ResolveVillageEnvironmentOptions, "plan" | "isWalkable">
): ResolvedVillageEnvironment {
  return resolveVillageEnvironment(place, {
    ...(options.plan ? { plan: options.plan } : {}),
    ...(options.isWalkable ? { isWalkable: options.isWalkable } : {}),
    includeOpportunities: false,
    ecosystem: false,
    includeEcosystem: false,
    landscape: false,
  });
}

function waterContextForBaseEnvironment(
  place: VillagePlace,
  base: ResolvedVillageEnvironment,
  isWalkable?: (cell: GridCell) => boolean
): VillageWaterContext {
  const gardenBeds = gardenBedsForResolution(
    base.layout.sites,
    base.structurePlacements
  );
  return createWaterContextFor(
    place,
    base.layout,
    new Set(base.blockedCells.map((cell) => cellKey(cell))),
    materializedPlacements(place),
    gardenBeds,
    isWalkable
  );
}

/**
 * Revalidate a compiled opaque place-change plan against the currently
 * authoritative place before a runtime completion applies it. Placement plans
 * re-enter the exact shared preview validation; demolition plans require the
 * explicit store/garden to still exist and remaining home/store/food access to
 * hold. Invalid plans are acknowledged without applying.
 */
export function revalidateVillagePlaceChange(
  place: VillagePlace,
  plan: VillagePlaceChangePlan,
  options: Pick<
    ResolveVillageEnvironmentOptions,
    "plan" | "isWalkable"
  > = {}
): PlaceChangeRevalidationResult {
  if (plan.tradeTier !== undefined && plan.targetPlacementId) {
    const existing = materializedPlacements(place).find(
      (entry) => rawPlacementId(entry) === plan.targetPlacementId
    );
    if (!existing) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "trade_upgrade_target_missing",
            message: `${plan.placement?.kind ?? "trade"} ${plan.targetPlacementId} is no longer available to upgrade`,
          },
        ],
      };
    }
    if (rawPlacementKind(existing) !== plan.placement?.kind) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "trade_upgrade_target_changed",
            message: `${plan.targetPlacementId} is no longer a ${plan.placement?.kind ?? "trade"} placement`,
          },
        ],
      };
    }
    const record = rawPlacementRecord(existing);
    const currentTier =
      record && isVillageTradeTier(record.tradeTier)
        ? record.tradeTier
        : DEFAULT_TRADE_TIER;
    if (currentTier === plan.tradeTier) {
      return { valid: true, alreadySatisfied: true, errors: [] };
    }
    if (currentTier > plan.tradeTier) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "trade_upgrade_stale_tier",
            message: `${plan.targetPlacementId} is already at tier ${currentTier}`,
          },
        ],
      };
    }
  }
  if (plan.upgrade && plan.targetPlacementId) {
    const existing = materializedPlacements(place).find(
      (entry) => rawPlacementId(entry) === plan.targetPlacementId
    );
    if (existing && rawPlacementKind(existing) !== "cottage") {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "upgrade_target_missing",
            message: `cottage ${plan.targetPlacementId} is no longer available to upgrade`,
          },
        ],
      };
    }
    const currentUpgrade =
      existing && typeof existing === "object" && "upgrade" in existing
        ? (existing as { upgrade?: unknown }).upgrade
        : undefined;
    if (currentUpgrade === plan.upgrade) {
      return { valid: true, alreadySatisfied: true, errors: [] };
    }
    return { valid: true, alreadySatisfied: false, errors: [] };
  }
  if (plan.channel) {
    if (place.suppressedStructureIds?.includes(plan.placementId)) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "placement_suppressed",
            message: `channel placement ${plan.placementId} was explicitly deleted by the player`,
          },
        ],
      };
    }
    const existing = materializedPlacements(place).find(
      (entry) =>
        rawPlacementId(entry) === plan.placementId &&
        rawPlacementKind(entry) === "channel"
    );
    if (existing) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "channel_exists",
            message: `channel placement ${plan.placementId} already exists`,
          },
        ],
      };
    }
    let base: ResolvedVillageEnvironment;
    try {
      base = resolveBaseEnvironmentForRevalidation(place, options);
    } catch (error) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "environment_invalid",
            message:
              error instanceof Error
                ? error.message
                : "village environment validation failed",
          },
        ],
      };
    }
    const targetSiteId = plan.channel.targetSiteId;
    const targetSite = base.layout.sites.find(
      (site) =>
        site.id === targetSiteId &&
        site.kind === "garden" &&
        site.rule.type === "produce"
    );
    if (!targetSite) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "target_removed",
            message: `channel target garden ${targetSiteId} no longer exists`,
          },
        ],
      };
    }
    const existingIrrigation = base.channels.find(
      (channel) =>
        channel.targetSiteId === targetSiteId &&
        channel.placementId !== plan.placementId
    );
    if (existingIrrigation) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "already_irrigated",
            message: `garden ${targetSiteId} is already irrigated by ${existingIrrigation.placementId}`,
          },
        ],
      };
    }
    const validation = validateChannelPlacement(
      waterContextForBaseEnvironment(place, base, options.isWalkable),
      plan.channel
    );
    if (!validation.valid) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: validation.code ?? "channel_invalid",
            message:
              validation.message ??
              `channel placement ${plan.placementId} is no longer valid`,
          },
        ],
      };
    }
    return { valid: true, alreadySatisfied: false, errors: [] };
  }
  if (plan.replacesSiteId) {
    const existing = materializedPlacements(place).find(
      (entry) => rawPlacementId(entry) === plan.placementId
    );
    if (existing) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "placement_exists",
            message: `replacement garden ${plan.placementId} already exists`,
          },
        ],
      };
    }
    let base: ResolvedVillageEnvironment;
    try {
      base = resolveBaseEnvironmentForRevalidation(place, options);
    } catch (error) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "environment_invalid",
            message:
              error instanceof Error
                ? error.message
                : "village environment validation failed",
          },
        ],
      };
    }
    const replacedExists = base.layout.sites.some(
      (site) =>
        site.id === plan.replacesSiteId &&
        site.kind === "garden" &&
        site.rule.type === "produce"
    );
    if (!replacedExists) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: plan.placementId,
            cell: plan.cell,
            code: "target_removed",
            message: `replaced garden ${plan.replacesSiteId} no longer exists`,
          },
        ],
      };
    }
  }
  if (plan.demolitionPlacementId || plan.purpose === "retire") {
    const targetId = plan.demolitionPlacementId ?? plan.targetPlacementId;
    if (!targetId) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: null,
            cell: plan.cell,
            code: "missing_target",
            message: "retire plan requires an explicit target placement",
          },
        ],
      };
    }
    const raw = materializedPlacements(place).find(
      (entry) => rawPlacementId(entry) === targetId
    );
    const kind = raw ? rawPlacementKind(raw) : null;
    if (!raw || (kind !== "store" && kind !== "garden")) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: targetId,
            cell: plan.cell,
            code: "target_removed",
            message: `retire target ${targetId} is no longer an explicit store or garden`,
          },
        ],
      };
    }
    let layout: VillageLayout;
    try {
      layout = resolveVillageEnvironment(
        { ...place, ecosystem: true },
        {
          ...(options.plan ? { plan: options.plan } : {}),
          ...(options.isWalkable ? { isWalkable: options.isWalkable } : {}),
          includeOpportunities: false,
          includeEcosystemOffers: false,
        }
      ).layout;
    } catch (error) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: targetId,
            cell: plan.cell,
            code: "environment_invalid",
            message:
              error instanceof Error
                ? error.message
                : "village environment validation failed",
          },
        ],
      };
    }
    const resolvedTarget = layout.sites.find((site) => site.id === targetId);
    if (!resolvedTarget) {
      return {
        valid: false,
        alreadySatisfied: true,
        errors: [
          {
            placementId: targetId,
            cell: plan.cell,
            code: "target_site_missing",
            message: `retire target ${targetId} has no current site`,
          },
        ],
      };
    }
    if (!validateRetirePlaceSafety(layout, targetId, kind)) {
      return {
        valid: false,
        alreadySatisfied: false,
        errors: [
          {
            placementId: targetId,
            cell: plan.cell,
            code: "food_or_service_access_lost",
            message: `retiring ${targetId} would remove remaining food or store access`,
          },
        ],
      };
    }
    return { valid: true, alreadySatisfied: false, errors: [] };
  }
  if (!plan.placement) {
    return {
      valid: false,
      alreadySatisfied: false,
      errors: [
        {
          placementId: plan.placementId,
          cell: plan.cell,
          code: "missing_plan_placement",
          message: "place change plan has no placement",
        },
      ],
    };
  }
  if (place.suppressedStructureIds?.includes(plan.placementId)) {
    return {
      valid: false,
      alreadySatisfied: false,
      errors: [
        {
          placementId: plan.placementId,
          cell: plan.cell,
          code: "placement_suppressed",
          message: `placement ${plan.placementId} was explicitly deleted by the player`,
        },
      ],
    };
  }
  const preview = previewVillagePlacement(place, plan.placement, options);
  if (
    !preview.placement ||
    preview.placement.kind === "bridge" ||
    preview.placement.kind === "channel" ||
    preview.errors.length > 0
  ) {
    return {
      valid: false,
      alreadySatisfied: false,
      errors:
        preview.errors.length > 0
          ? preview.errors
          : [
              {
                placementId: plan.placementId,
                cell: plan.cell,
                code: "placement_invalid",
                message: `placement ${plan.placementId} is no longer valid`,
              },
            ],
    };
  }
  if (
    preview.placement.kind !== plan.placement.kind ||
    preview.placement.placementId !== plan.placementId
  ) {
    return {
      valid: false,
      alreadySatisfied: false,
      errors: [
        {
          placementId: plan.placementId,
          cell: plan.cell,
          code: "placement_identity_changed",
          message: `placement ${plan.placementId} resolved to a different identity`,
        },
      ],
    };
  }
  return { valid: true, alreadySatisfied: false, errors: [] };
}

export type { GridCell, VillagePlacement, StructurePlacement };

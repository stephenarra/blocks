/**
 * Opt-in village ecosystem generation.
 *
 * Pure, deterministic derivation of the bounded ecosystem layer from the
 * authoritative editable place and its shared-resolved base layout:
 * - home sites with explicit capacity,
 * - renewable grove produce sites anchored to actual reachable trees,
 * - bounded place-change project opportunities (local store, cottage, garden
 *   expansion, short road segments and redundant explicit store/garden
 *   retirement).
 *
 * The module never mutates the place, never applies a plan, and never invents
 * cargo. Core simulation consumes the resulting typed rules through the single
 * layout boundary; completion plans are revalidated and applied by the web
 * runtime through the ordinary edit domain.
 */

import {
  createHomeRule,
  createProjectRule,
  createProduceRule,
  findVillageEdge,
  findVillageRoute,
  normalizeCargo,
  villageReachableNodes,
  villageRouteCost,
  applyVillageTradeToBuildSeconds,
  applyVillageTradeToProduce,
  villageUnlockedTrades,
  VILLAGE_SECOND_TRADE_CENSUS,
  VILLAGE_TRADE_BY_BUILDING,
  type Cargo,
  type VillageGraphEdge,
  type VillageLayout,
  type VillageSiteDefinition,
} from "@blocks/core";

import {
  DEFAULT_TRADE_TIER,
  VILLAGE_CHANNEL_DEFINITION,
  VILLAGE_STRUCTURE_DEFINITIONS,
  cellKey,
  channelPlacementIdFor,
  createChannelPlacement,
  createStructurePlacement,
  structurePlacementIdForCell,
  structureFacingToward,
  structureTradeTierLabel,
  structureTradeUpgradeLabel,
  type ChannelPlacement,
  type GridCell,
  type StructurePlacement,
  type StructurePlacementKind,
  type VillageTradeTier,
} from "./placements";
import type { CliffsideShoreArchetype } from "./shoreSeed";

// ---------------------------------------------------------------------------
// Constants (content defaults; core validation still owns rule semantics)
// ---------------------------------------------------------------------------

export const VILLAGE_HOME_CAPACITY = 2;
export const VILLAGE_ROAD_TRAVEL_MULTIPLIER = 0.72;
export const VILLAGE_GROVE_WORK_SECONDS = 5;
export const VILLAGE_GROVE_OUTPUTS: Cargo = Object.freeze({ materials: 1 });

export const VILLAGE_ECOSYSTEM_MAX_GROVES = 12;
export const VILLAGE_ECOSYSTEM_MAX_STORES = 4;
export const VILLAGE_ECOSYSTEM_MAX_COTTAGES = 3;
export const VILLAGE_ECOSYSTEM_MAX_GARDENS = 4;
export const VILLAGE_ECOSYSTEM_MAX_CHANNELS = 2;
export const VILLAGE_ECOSYSTEM_MAX_ROADS = 8;
export const VILLAGE_ECOSYSTEM_MAX_TRADES = 6;
export const VILLAGE_ECOSYSTEM_MAX_UPGRADES = 4;
export const VILLAGE_ECOSYSTEM_MAX_TRADE_UPGRADES = 6;
export const VILLAGE_ECOSYSTEM_MAX_RETIREMENTS = 4;
export const VILLAGE_ECOSYSTEM_ROAD_MAX_CELLS = 3;
export const VILLAGE_ECOSYSTEM_ROAD_MIN_FOOTFALL_PASSAGES = 2;
export const VILLAGE_ECOSYSTEM_CHANNEL_MAX_CELLS =
  VILLAGE_CHANNEL_DEFINITION.maxCells;
export const VILLAGE_ECOSYSTEM_WATER_MIN_SAVED_SECONDS = 0.5;

export const VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS = 6;
export const VILLAGE_ECOSYSTEM_RETIRE_WORK_SECONDS = 8;
export const VILLAGE_ECOSYSTEM_STORE_MIN_SAVED_SECONDS = 1;
export const VILLAGE_ECOSYSTEM_ROAD_MIN_SAVED_SECONDS = 0.25;
export const VILLAGE_ECOSYSTEM_COMMUNITY_THRESHOLD = 2;

export type VillageEcosystemBuildPurpose =
  | "store"
  | "cottage"
  | "garden"
  | "channel"
  | "road"
  | "retire"
  | "upgrade"
  | "trade-upgrade"
  | "workshop"
  | "bakery"
  | "boathouse"
  | "mill"
  | "smokehouse"
  | "kiln";

export type VillageEcosystemCommunity =
  | {
      readonly kind: "haul";
      readonly siteId: string;
      readonly minimumSecondsSaved: number;
    }
  | {
      readonly kind: "water";
      readonly siteId: string;
      readonly minimumSecondsSaved: number;
    }
  | { readonly kind: "housing"; readonly scope?: "upgrade" }
  | { readonly kind: "food" }
  | {
      readonly kind: "protection";
      readonly siteId: string;
      readonly minimumDisruptions: number;
    }
  | { readonly kind: "retire"; readonly siteId: string }
  | {
      readonly kind: "trade";
      readonly tradeId:
        | "carpentry"
        | "baking"
        | "nets"
        | "milling"
        | "curing"
        | "kilning";
    }
  | {
      readonly kind: "trade-upgrade";
      readonly siteId: string;
      readonly tier: 2 | 3;
    };

export interface VillageEcosystemHomeInput {
  readonly id: string;
  readonly cell: GridCell;
  readonly approaches: readonly GridCell[];
  readonly label?: string;
  readonly upgrade?: "lodge" | "inn";
}

export interface VillageEcosystemStructureInput {
  readonly placementId: string;
  readonly siteId: string;
  readonly kind: string;
  readonly cells: readonly GridCell[];
  readonly cell: GridCell;
  readonly approach: GridCell;
  readonly approachCells: readonly GridCell[];
  readonly facing: number;
  readonly label: string;
  readonly visualAssetId: string;
  readonly upgrade?: "lodge" | "inn";
  readonly tradeTier?: VillageTradeTier;
}

export interface VillageEcosystemValidationResult {
  readonly placement: {
    readonly placementId: string;
    readonly siteId: string;
    readonly kind: StructurePlacementKind;
    readonly cells: readonly GridCell[];
    readonly cell: GridCell;
    readonly approach: GridCell;
    readonly approachCells: readonly GridCell[];
    readonly facing: number;
    readonly label: string;
  } | null;
  readonly errors: readonly { readonly code: string; readonly message: string }[];
}

export interface VillageEcosystemContext {
  readonly size: number;
  readonly terrainKinds: readonly (readonly string[])[];
  readonly heights: ReadonlyMap<string, number>;
  readonly trees: ReadonlySet<string>;
  readonly stairs: ReadonlySet<string>;
  /** Occupied cells from base plan/buildings/explicit blocking structures. */
  readonly blockedCells: ReadonlySet<string>;
  /** Any cells already covered by explicit placements (including roads). */
  readonly placementCells: ReadonlySet<string>;
  /** Explicit placement ids deliberately demolished by the player. */
  readonly suppressedStructureIds: ReadonlySet<string>;
  readonly baseLayout: VillageLayout;
  readonly nodeCells: ReadonlyMap<string, GridCell>;
  readonly homes: readonly VillageEcosystemHomeInput[];
  readonly explicitStructures: readonly VillageEcosystemStructureInput[];
  readonly resolvedStructures: readonly VillageEcosystemStructureInput[];
  readonly edgeTravelSeconds: number;
  /** False builds only physical ecosystem sites (homes/groves), no offers. */
  readonly includeOffers?: boolean;
  /** Opt-in landscape/irrigation layer. */
  readonly landscape?: boolean;
  /** Shared resolved water geometry context for channels and watering. */
  readonly waterContext?: VillageWaterContext;
  /** Per-existing-garden watering facts keyed by garden site id. */
  readonly gardenWater?: ReadonlyMap<string, VillageGardenWaterFacts>;
  /** Existing replacement gardens keyed by old garden site id. */
  readonly replacedGardenSiteIds?: ReadonlySet<string>;
  /**
   * Seed-derived Cliffside Harbor shortage, if the caller resolved one.
   * Trades that answer it are offered first/when missing; null keeps the
   * authored all-three offer behavior.
   */
  readonly shortageArchetype?: CliffsideShoreArchetype | null;
  /** Village census used for second-tier civic trade unlocks. */
  readonly census?: number;
  /** All raw explicit structure placement kinds (including temporarily invalid ones). */
  readonly placedStructureKinds?: readonly string[];
  /** Existing doorway/approach cells new footprints should not consume. */
  readonly reservedApproachCells?: ReadonlySet<string>;
  /**
   * Optional per-cell desire-path wear level (0..4) derived from live
   * `landHistory.trails`. When present, cottage, garden, and civic/trade
   * opportunities prefer lots facing worn resident foot-traffic corridors.
   */
  readonly trailWearByCell?: ReadonlyMap<string, number>;
  readonly validateStructure: (
    candidate: StructurePlacement
  ) => VillageEcosystemValidationResult;
}

export interface VillageGardenWaterFacts {
  readonly sourceNodeIds: readonly string[];
  readonly irrigated: boolean;
  readonly nearestSourceNodeId: string | null;
  readonly savedSeconds: number;
}

export interface VillageWaterContext {
  readonly size: number;
  readonly terrainKinds: readonly (readonly string[])[];
  readonly terrainElevations: readonly (readonly number[])[];
  readonly heights: ReadonlyMap<string, number>;
  readonly trees: ReadonlySet<string>;
  readonly stairs: ReadonlySet<string>;
  /** Blocking structure/garden footprints (not walkable roads/channels). */
  readonly blockedCells: ReadonlySet<string>;
  /** All other explicit placement cells keyed by placement id. */
  readonly placementOwnerByCell: ReadonlyMap<string, string>;
  readonly nodeCells: ReadonlyMap<string, GridCell>;
  readonly graph: VillageLayout["graph"];
  readonly edgeTravelSeconds: number;
  readonly gardenBeds: ReadonlyMap<string, GridCell>;
  readonly isWalkable?: (cell: GridCell) => boolean;
}

export interface VillageChannelValidation {
  readonly valid: boolean;
  readonly code: string | null;
  readonly message: string | null;
  readonly targetBedCell: GridCell | null;
}

export interface VillageChannelAlternative {
  readonly cells: readonly GridCell[];
  readonly sourceCell: GridCell;
  readonly targetSiteId: string;
  readonly targetBedCell: GridCell;
  readonly placementId: string;
  readonly savedSeconds: number;
}

export interface VillagePlaceChangePlan {
  readonly changeId: string;
  readonly siteId: string;
  readonly purpose: VillageEcosystemBuildPurpose;
  readonly cell: GridCell;
  readonly cells: readonly GridCell[];
  readonly placementId: string;
  readonly targetPlacementId?: string;
  /** Stable target garden site (water channel or closer-garden problem). */
  readonly targetSiteId?: string;
  /** Old garden site replaced by this plan; never demolished in the same edit. */
  readonly replacesSiteId?: string;
  readonly placement: StructurePlacement | null;
  /** Ordered narrow channel strip for `purpose: "channel"` plans. */
  readonly channel?: ChannelPlacement;
  readonly demolitionPlacementId?: string;
  readonly upgrade?: "lodge" | "inn";
  /** Target ladder tier for a `trade-upgrade` plan. */
  readonly tradeTier?: 2 | 3;
  readonly visualAssetId: string;
  readonly ownerSiteId: string;
}

export interface ResolvedPlaceChangeOpportunity {
  readonly kind: VillageEcosystemBuildPurpose;
  readonly purpose: VillageEcosystemBuildPurpose;
  readonly siteId: string;
  readonly changeId: string;
  readonly placementId: string;
  readonly targetPlacementId?: string;
  readonly targetSiteId?: string;
  readonly replacesSiteId?: string;
  readonly cell: GridCell;
  readonly markerCell: GridCell;
  readonly markerKind: VillageEcosystemBuildPurpose;
  readonly cells: readonly GridCell[];
  readonly sourceCell?: GridCell;
  readonly endpointCells?: readonly [GridCell, GridCell];
  readonly yaw?: number;
  readonly span?: number;
  readonly variant?: "rope" | "stone";
  readonly visualAssetId: string;
  readonly ownerSiteId: string;
  readonly label: string;
  readonly workSeconds: number;
  readonly inputs: Cargo;
  readonly minimumFootfall?: {
    readonly edgeIds: readonly string[];
    readonly passages: number;
  };
  readonly community: VillageEcosystemCommunity;
  readonly completion: {
    readonly kind: "place_change";
    readonly changeId: string;
  };
  readonly nodeIds: readonly string[];
  readonly plan: VillagePlaceChangePlan;
}

export interface VillageSiteMarker {
  readonly siteId: string;
  readonly placementId: string | null;
  readonly purpose: string;
  readonly kind: string;
  readonly cell: GridCell;
  readonly cells: readonly GridCell[];
  readonly visualAssetId: string | null;
  readonly ownerSiteId: string;
  readonly label: string;
  readonly changeId?: string;
  readonly targetPlacementId?: string;
  /** True when observed replacement production makes this old garden fallow-eligible. */
  readonly fallowEligible?: boolean;
}

interface EcosystemSiteRuleExtras {
  readonly type: string;
  readonly capacity?: number;
  readonly workSeconds?: number;
  readonly inputs?: Cargo;
  readonly outputs?: Cargo;
  readonly completion?: unknown;
  readonly community?: VillageEcosystemCommunity;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function compareCell(left: GridCell, right: GridCell): number {
  return left.z - right.z || left.x - right.x;
}

function cloneCell(cell: GridCell): GridCell {
  return { x: cell.x, z: cell.z };
}

function parseCellNodeId(nodeId: string): GridCell | null {
  const match = /^cell:(-?\d+),(-?\d+)$/.exec(nodeId);
  if (!match) return null;
  const x = Number(match[1]);
  const z = Number(match[2]);
  if (!Number.isInteger(x) || !Number.isInteger(z)) return null;
  return { x, z };
}

function nodeIdFor(cell: GridCell): string {
  return `cell:${cell.x},${cell.z}`;
}

function manhattan(left: GridCell, right: GridCell): number {
  return Math.abs(left.x - right.x) + Math.abs(left.z - right.z);
}

function terrainAt(context: VillageEcosystemContext, cell: GridCell): string | null {
  if (
    !Number.isInteger(cell.x) ||
    !Number.isInteger(cell.z) ||
    cell.x < 0 ||
    cell.z < 0 ||
    cell.x >= context.size ||
    cell.z >= context.size
  ) {
    return null;
  }
  return context.terrainKinds[cell.z]?.[cell.x] ?? null;
}

function isOpenCandidateCell(
  context: VillageEcosystemContext,
  cell: GridCell,
  kind:
    | "store"
    | "cottage"
    | "garden"
    | "road"
    | "workshop"
    | "bakery"
    | "boathouse"
    | "mill"
    | "smokehouse"
    | "kiln"
): boolean {
  const terrain = terrainAt(context, cell);
  if (!terrain) return false;
  if (kind === "garden") {
    if (terrain !== "meadow" && terrain !== "bank") return false;
  } else if (terrain !== "meadow" && terrain !== "bank" && terrain !== "hill") {
    return false;
  }
  const key = cellKey(cell);
  if (context.heights.has(key) && (context.heights.get(key) ?? 0) > 0) {
    return false;
  }
  if (context.trees.has(key)) return false;
  if (context.stairs.has(key)) return false;
  if (context.blockedCells.has(key)) return false;
  if (context.placementCells.has(key)) return false;
  if (
    kind !== "road" &&
    context.reservedApproachCells !== undefined &&
    context.reservedApproachCells.has(key)
  ) {
    return false;
  }
  return true;
}

function edgeTravelMultiplier(edge: VillageGraphEdge | undefined): number {
  if (!edge || !edge.passable) return Number.POSITIVE_INFINITY;
  return typeof edge.travelMultiplier === "number" && edge.travelMultiplier > 0
    ? edge.travelMultiplier
    : 1;
}

interface RouteCost {
  readonly nodeIds: readonly string[];
  readonly edgeIds: readonly string[];
  readonly cost: number;
}

function routeCost(
  layout: VillageLayout,
  fromNodeId: string,
  toNodeId: string
): RouteCost | null {
  if (fromNodeId === toNodeId) {
    return { nodeIds: [fromNodeId], edgeIds: [], cost: 0 };
  }
  const route = findVillageRoute(layout.graph, fromNodeId, toNodeId);
  if (!route) return null;
  const edgeById = new Map(
    layout.graph.edges.map((edge) => [edge.id, edge] as const)
  );
  let cost = 0;
  for (const edgeId of route.edgeIds) {
    const multiplier = edgeTravelMultiplier(edgeById.get(edgeId));
    if (!Number.isFinite(multiplier)) return null;
    cost += multiplier;
  }
  return {
    nodeIds: [fromNodeId, ...route.nodeIds],
    edgeIds: route.edgeIds,
    cost,
  };
}

const WATER_SOURCE_CACHE = new WeakMap<
  VillageWaterContext,
  readonly string[]
>();
const WATER_DISTANCE_CACHE = new WeakMap<
  VillageWaterContext,
  ReadonlyMap<string, { readonly cost: number; readonly sourceNodeId: string }>
>();

const WATER_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
];

function roundSeconds(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function nodeIdForCell(cell: GridCell): string {
  return `cell:${cell.x},${cell.z}`;
}

function cellInBounds(ctx: VillageWaterContext, cell: GridCell): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.z) &&
    cell.x >= 0 &&
    cell.z >= 0 &&
    cell.x < ctx.size &&
    cell.z < ctx.size
  );
}

function waterTerrainKind(
  ctx: VillageWaterContext,
  cell: GridCell
): string | null {
  if (!cellInBounds(ctx, cell)) return null;
  return ctx.terrainKinds[cell.z]?.[cell.x] ?? null;
}

function waterTerrainElevation(
  ctx: VillageWaterContext,
  cell: GridCell
): number | null {
  if (!cellInBounds(ctx, cell)) return null;
  const elevation = ctx.terrainElevations[cell.z]?.[cell.x];
  return typeof elevation === "number" && Number.isFinite(elevation)
    ? elevation
    : 0;
}

export function isVillageFlowingWaterCell(
  ctx: VillageWaterContext,
  cell: GridCell
): boolean {
  // A source is an actual water terrain cell; gravity flow/grade is checked
  // against its elevation along the channel strip by validateChannelPlacement.
  return waterTerrainKind(ctx, cell) === "water";
}

function waterSourceNodeIdsFor(ctx: VillageWaterContext): readonly string[] {
  const cached = WATER_SOURCE_CACHE.get(ctx);
  if (cached) return cached;
  const sourceNodeIds: string[] = [];
  for (const [nodeId, cell] of ctx.nodeCells) {
    if (ctx.isWalkable && !ctx.isWalkable(cell)) continue;
    const adjacentWater = WATER_DIRECTIONS.some(([dx, dz]) =>
      isVillageFlowingWaterCell(ctx, { x: cell.x + dx, z: cell.z + dz })
    );
    if (adjacentWater) sourceNodeIds.push(nodeId);
  }
  sourceNodeIds.sort(compareText);
  WATER_SOURCE_CACHE.set(ctx, sourceNodeIds);
  return sourceNodeIds;
}

function edgeMultiplier(
  edge: VillageGraphEdge | undefined
): number {
  if (!edge || !edge.passable) return Number.POSITIVE_INFINITY;
  return typeof edge.travelMultiplier === "number" && edge.travelMultiplier > 0
    ? edge.travelMultiplier
    : 1;
}

interface WaterDistanceEntry {
  readonly cost: number;
  readonly sourceNodeId: string;
}

function waterDistanceMapFor(
  ctx: VillageWaterContext
): ReadonlyMap<string, WaterDistanceEntry> {
  const cached = WATER_DISTANCE_CACHE.get(ctx);
  if (cached) return cached;
  const sourceNodeIds = waterSourceNodeIdsFor(ctx);
  const adjacency = new Map<
    string,
    Array<{ to: string; cost: number }>
  >();
  for (const node of ctx.graph.nodes) adjacency.set(node.id, []);
  for (const edge of ctx.graph.edges) {
    const cost = edgeMultiplier(edge);
    if (!Number.isFinite(cost)) continue;
    if (!adjacency.has(edge.from) || !adjacency.has(edge.to)) continue;
    adjacency.get(edge.from)!.push({ to: edge.to, cost });
    adjacency.get(edge.to)!.push({ to: edge.from, cost });
  }
  for (const entries of adjacency.values()) {
    entries.sort(
      (left, right) =>
        left.to < right.to ? -1 : left.to > right.to ? 1 : 0
    );
  }
  const best = new Map<string, WaterDistanceEntry>();
  const frontier: Array<{
    nodeId: string;
    cost: number;
    sourceNodeId: string;
  }> = [];
  for (const sourceNodeId of sourceNodeIds) {
    if (!adjacency.has(sourceNodeId)) continue;
    const existing = best.get(sourceNodeId);
    if (
      !existing ||
      existing.cost > 0 ||
      (existing.cost === 0 &&
        compareText(sourceNodeId, existing.sourceNodeId) < 0)
    ) {
      const entry = { cost: 0, sourceNodeId };
      best.set(sourceNodeId, entry);
      frontier.push({ nodeId: sourceNodeId, cost: 0, sourceNodeId });
    }
  }
  while (frontier.length > 0) {
    let bestIndex = 0;
    for (let index = 1; index < frontier.length; index += 1) {
      const left = frontier[index]!;
      const right = frontier[bestIndex]!;
      if (
        left.cost < right.cost ||
        (left.cost === right.cost &&
          (compareText(left.nodeId, right.nodeId) < 0 ||
            (left.nodeId === right.nodeId &&
              compareText(left.sourceNodeId, right.sourceNodeId) < 0)))
      ) {
        bestIndex = index;
      }
    }
    const current = frontier.splice(bestIndex, 1)[0]!;
    const recorded = best.get(current.nodeId);
    if (
      recorded &&
      (current.cost > recorded.cost ||
        (current.cost === recorded.cost &&
          compareText(current.sourceNodeId, recorded.sourceNodeId) > 0))
    ) {
      continue;
    }
    for (const edge of adjacency.get(current.nodeId) ?? []) {
      const nextCost = current.cost + edge.cost;
      const existing = best.get(edge.to);
      const improves =
        !existing ||
        nextCost < existing.cost - 1e-9 ||
        (Math.abs(nextCost - existing.cost) <= 1e-9 &&
          compareText(current.sourceNodeId, existing.sourceNodeId) < 0);
      if (!improves) continue;
      best.set(edge.to, {
        cost: nextCost,
        sourceNodeId: current.sourceNodeId,
      });
      frontier.push({
        nodeId: edge.to,
        cost: nextCost,
        sourceNodeId: current.sourceNodeId,
      });
    }
  }
  WATER_DISTANCE_CACHE.set(ctx, best);
  return best;
}

/**
 * Compiles per-garden watering facts from actual water adjacency, walkable
 * source access and the current graph route cost. `savedSeconds` matches the
 * core's round-trip watering trip formula (2 * route cost * edge seconds).
 */
export function computeGardenWaterFacts(
  ctx: VillageWaterContext,
  workNodeId: string,
  irrigated: boolean
): VillageGardenWaterFacts {
  if (!ctx.graph.nodes.some((node) => node.id === workNodeId)) {
    return {
      sourceNodeIds: [],
      irrigated,
      nearestSourceNodeId: null,
      savedSeconds: 0,
    };
  }
  const reachable = new Set(villageReachableNodes(ctx.graph, workNodeId));
  const sourceNodeIds = waterSourceNodeIdsFor(ctx).filter((nodeId) =>
    reachable.has(nodeId)
  );
  if (sourceNodeIds.length === 0) {
    return {
      sourceNodeIds: [],
      irrigated,
      nearestSourceNodeId: null,
      savedSeconds: 0,
    };
  }
  const distances = waterDistanceMapFor(ctx);
  const nearest = distances.get(workNodeId) ?? null;
  const savedSeconds = nearest
    ? roundSeconds(nearest.cost * 2 * ctx.edgeTravelSeconds)
    : 0;
  return {
    sourceNodeIds,
    irrigated,
    nearestSourceNodeId: nearest?.sourceNodeId ?? null,
    savedSeconds,
  };
}

function isChannelStripCell(
  ctx: VillageWaterContext,
  cell: GridCell,
  placementId: string
):
  | { readonly ok: true; readonly elevation: number }
  | { readonly ok: false; readonly code: string; readonly message: string } {
  if (!Number.isInteger(cell.x) || !Number.isInteger(cell.z)) {
    return {
      ok: false,
      code: "invalid_cell",
      message: `channel cell ${cell.x},${cell.z} must have integer coordinates`,
    };
  }
  if (!cellInBounds(ctx, cell)) {
    return {
      ok: false,
      code: "cell_out_of_bounds",
      message: `channel cell ${cell.x},${cell.z} is out of bounds`,
    };
  }
  const key = cellKey(cell);
  const terrain = waterTerrainKind(ctx, cell);
  if (!terrain || terrain === "water" || terrain === "cliff") {
    return {
      ok: false,
      code: "invalid_terrain",
      message: `channel cell ${key} requires traversable land, not ${terrain ?? "missing terrain"}`,
    };
  }
  if (ctx.trees.has(key)) {
    return {
      ok: false,
      code: "cell_has_tree",
      message: `channel cell ${key} needs a cleared tree`,
    };
  }
  if ((ctx.heights.get(key) ?? 0) > 0) {
    return {
      ok: false,
      code: "cell_occupied",
      message: `channel cell ${key} needs cleared ground`,
    };
  }
  if (ctx.stairs.has(key)) {
    return {
      ok: false,
      code: "cell_occupied",
      message: `channel cell ${key} overlaps cliff stairs`,
    };
  }
  if (ctx.blockedCells.has(key)) {
    return {
      ok: false,
      code: "cell_occupied",
      message: `channel cell ${key} overlaps an existing structure`,
    };
  }
  const owner = ctx.placementOwnerByCell.get(key);
  if (owner !== undefined && owner !== placementId) {
    return {
      ok: false,
      code: "cell_occupied",
      message: `channel cell ${key} overlaps placement ${owner}`,
    };
  }
  const nodeId = nodeIdForCell(cell);
  if (!ctx.nodeCells.has(nodeId)) {
    return {
      ok: false,
      code: "not_walkable",
      message: `channel cell ${key} is not a walkable node`,
    };
  }
  if (ctx.isWalkable && !ctx.isWalkable(cell)) {
    return {
      ok: false,
      code: "not_walkable",
      message: `channel cell ${key} is not walkable`,
    };
  }
  const elevation = waterTerrainElevation(ctx, cell);
  if (elevation === null) {
    return {
      ok: false,
      code: "invalid_terrain",
      message: `channel cell ${key} has no terrain elevation`,
    };
  }
  return { ok: true, elevation };
}

function adjacentOrthogonally(left: GridCell, right: GridCell): boolean {
  return Math.abs(left.x - right.x) + Math.abs(left.z - right.z) === 1;
}

/**
 * Validates a tracked channel strip against terrain, trees, footprint
 * occupancy, walkable nodes, gravity grade and actual water inlet/garden bed
 * outlet. The same result gates preview, completion application and existing
 * placed-channel resolution; a dry inlet or blocked strip never partially
 * irrigates.
 */
export function validateChannelPlacement(
  ctx: VillageWaterContext,
  candidate: {
    readonly id?: string;
    readonly cells: readonly GridCell[];
    readonly targetSiteId: string;
    readonly sourceCell: GridCell;
  }
): VillageChannelValidation {
  const placementId = candidate.id ?? "";
  const bedCell = ctx.gardenBeds.get(candidate.targetSiteId) ?? null;
  const fail = (
    code: string,
    message: string
  ): VillageChannelValidation => ({
    valid: false,
    code,
    message,
    targetBedCell: bedCell ? { x: bedCell.x, z: bedCell.z } : null,
  });
  if (!bedCell) {
    return fail(
      "channel_target_missing",
      `channel target garden ${candidate.targetSiteId || "?"} does not exist`
    );
  }
  if (!Array.isArray(candidate.cells) || candidate.cells.length === 0) {
    return fail(
      "channel_empty",
      "channel requires at least one walkable strip cell"
    );
  }
  if (candidate.cells.length > VILLAGE_ECOSYSTEM_CHANNEL_MAX_CELLS) {
    return fail(
      "channel_too_long",
      `channel length ${candidate.cells.length} exceeds the bounded short limit ${VILLAGE_ECOSYSTEM_CHANNEL_MAX_CELLS}`
    );
  }
  if (
    !candidate.sourceCell ||
    !Number.isInteger(candidate.sourceCell.x) ||
    !Number.isInteger(candidate.sourceCell.z) ||
    !cellInBounds(ctx, candidate.sourceCell)
  ) {
    return fail("channel_inlet_invalid", "channel inlet source cell is out of bounds");
  }
  if (waterTerrainKind(ctx, candidate.sourceCell) !== "water") {
    return fail(
      "channel_inlet_dry",
      `channel inlet ${cellKey(candidate.sourceCell)} is no longer water`
    );
  }
  if (!isVillageFlowingWaterCell(ctx, candidate.sourceCell)) {
    return fail(
      "channel_inlet_not_flowing",
      `channel inlet ${cellKey(candidate.sourceCell)} is not connected flowing water`
    );
  }
  const sourceElevation = waterTerrainElevation(ctx, candidate.sourceCell);
  if (sourceElevation === null) {
    return fail("channel_inlet_invalid", "channel inlet has no elevation");
  }
  const seen = new Set<string>();
  let previousElevation = sourceElevation;
  let first: GridCell | null = null;
  let previous: GridCell | null = null;
  for (const rawCell of candidate.cells) {
    const cell = { x: rawCell.x, z: rawCell.z };
    const key = cellKey(cell);
    if (seen.has(key)) {
      return fail("channel_duplicate_cell", `channel repeats cell ${key}`);
    }
    seen.add(key);
    const strip = isChannelStripCell(ctx, cell, placementId);
    if (!strip.ok) return fail(strip.code, strip.message);
    if (previous && !adjacentOrthogonally(previous, cell)) {
      return fail(
        "channel_non_contiguous",
        `channel cells ${cellKey(previous)} and ${key} must be orthogonally contiguous`
      );
    }
    if (strip.elevation > previousElevation + 1e-9) {
      return fail(
        "channel_uphill",
        `channel cell ${key} elevation ${strip.elevation} rises above upstream grade ${previousElevation}`
      );
    }
    if (!first) first = cell;
    previousElevation = strip.elevation;
    previous = cell;
  }
  if (!first || !adjacentOrthogonally(candidate.sourceCell, first)) {
    return fail(
      "channel_inlet_not_adjacent",
      `channel inlet ${cellKey(candidate.sourceCell)} must touch its first strip cell`
    );
  }
  if (!previous || !adjacentOrthogonally(previous, bedCell)) {
    return fail(
      "channel_outlet_not_at_bed",
      `channel outlet must touch target garden bed ${cellKey(bedCell)}`
    );
  }
  return {
    valid: true,
    code: null,
    message: null,
    targetBedCell: { x: bedCell.x, z: bedCell.z },
  };
}

function comparePathCells(
  left: readonly GridCell[],
  right: readonly GridCell[]
): number {
  if (left.length !== right.length) return left.length - right.length;
  for (let index = 0; index < left.length; index += 1) {
    const byCell = compareCell(left[index]!, right[index]!);
    if (byCell !== 0) return byCell;
  }
  return 0;
}

/**
 * Finds the shortest bounded gravity channel alternative for one existing
 * garden. Paths run over traversable walkable land cells from a source-water
 * inlet bank to a bed-adjacent outlet; the grade never rises downstream.
 */
export function deriveChannelAlternative(
  ctx: VillageWaterContext,
  garden: {
    readonly targetSiteId: string;
    readonly bedCell: GridCell;
    readonly savedSeconds: number;
  }
): VillageChannelAlternative | null {
  const maxCells = VILLAGE_ECOSYSTEM_CHANNEL_MAX_CELLS;
  let best: {
    readonly cells: readonly GridCell[];
    readonly sourceCell: GridCell;
    readonly placementId: string;
  } | null = null;
  const bedCell = { x: garden.bedCell.x, z: garden.bedCell.z };
  const outletCandidates = WATER_DIRECTIONS.map(([dx, dz]) => ({
    x: bedCell.x + dx,
    z: bedCell.z + dz,
  }))
    .filter((cell) => {
      const strip = isChannelStripCell(ctx, cell, "");
      return strip.ok;
    })
    .sort(compareCell);
  const visited = new Set<string>();

  const considerPath = (reversePath: readonly GridCell[]): void => {
    const inlet = reversePath[reversePath.length - 1]!;
    const inletElevation = waterTerrainElevation(ctx, inlet);
    if (inletElevation === null) return;
    const waterCandidates = WATER_DIRECTIONS.map(([dx, dz]) => ({
      x: inlet.x + dx,
      z: inlet.z + dz,
    }))
      .filter((water) => {
        if (!isVillageFlowingWaterCell(ctx, water)) return false;
        const sourceElevation = waterTerrainElevation(ctx, water);
        return (
          sourceElevation !== null &&
          inletElevation <= sourceElevation + 1e-9
        );
      })
      .sort(compareCell);
    const cells = [...reversePath].reverse();
    for (const sourceCell of waterCandidates) {
      const placementId = channelPlacementIdFor(bedCell, sourceCell);
      const validation = validateChannelPlacement(ctx, {
        id: placementId,
        cells,
        targetSiteId: garden.targetSiteId,
        sourceCell,
      });
      if (!validation.valid) continue;
      const candidate = { cells, sourceCell, placementId };
      if (!best) {
        best = candidate;
        continue;
      }
      const byPath = comparePathCells(cells, best.cells);
      if (
        byPath < 0 ||
        (byPath === 0 && compareCell(sourceCell, best.sourceCell) < 0)
      ) {
        best = candidate;
      }
    }
  };

  const expand = (reversePath: GridCell[]): void => {
    const current = reversePath[reversePath.length - 1]!;
    considerPath(reversePath);
    if (reversePath.length >= maxCells) return;
    const currentElevation = waterTerrainElevation(ctx, current);
    if (currentElevation === null) return;
    const neighbors = WATER_DIRECTIONS.map(([dx, dz]) => ({
      x: current.x + dx,
      z: current.z + dz,
    }))
      .filter((cell) => {
        const key = cellKey(cell);
        if (visited.has(key)) return false;
        if (reversePath.some((entry) => cellKey(entry) === key)) return false;
        const strip = isChannelStripCell(ctx, cell, "");
        if (!strip.ok) return false;
        // Reverse expansion walks outward from the bed toward the source, so
        // the outer cell must be at or above the inner cell's elevation.
        return strip.elevation + 1e-9 >= currentElevation;
      })
      .sort(compareCell);
    for (const neighbor of neighbors) {
      visited.add(cellKey(neighbor));
      reversePath.push(neighbor);
      expand(reversePath);
      reversePath.pop();
      visited.delete(cellKey(neighbor));
    }
  };

  for (const outlet of outletCandidates) {
    visited.add(cellKey(outlet));
    expand([outlet]);
    visited.delete(cellKey(outlet));
  }
  if (!best) return null;
  const chosen = best as {
    readonly cells: readonly GridCell[];
    readonly sourceCell: GridCell;
    readonly placementId: string;
  };
  return {
    cells: chosen.cells.map((cell) => ({ x: cell.x, z: cell.z })),
    sourceCell: { x: chosen.sourceCell.x, z: chosen.sourceCell.z },
    targetSiteId: garden.targetSiteId,
    targetBedCell: { x: bedCell.x, z: bedCell.z },
    placementId: chosen.placementId,
    savedSeconds: roundSeconds(garden.savedSeconds),
  };
}

function reachableNodeSet(
  layout: VillageLayout,
  seeds: readonly string[]
): Set<string> {
  const reachable = new Set<string>();
  for (const seed of seeds) {
    if (reachable.has(seed)) continue;
    for (const nodeId of villageReachableNodes(layout.graph, seed)) {
      reachable.add(nodeId);
    }
  }
  return reachable;
}

function siteCell(
  layout: VillageLayout,
  nodeCells: ReadonlyMap<string, GridCell>,
  site: VillageSiteDefinition
): GridCell | null {
  for (const nodeId of site.nodeIds) {
    const cell = nodeCells.get(nodeId) ?? parseCellNodeId(nodeId);
    if (cell) return cloneCell(cell);
  }
  return null;
}

function makePlanPlacement(
  placement: VillageEcosystemValidationResult["placement"],
  kind: StructurePlacementKind,
  cell: GridCell,
  cells?: readonly GridCell[]
): StructurePlacement | null {
  if (!placement) return null;
  return createStructurePlacement({
    id: placement.placementId,
    kind,
    cell,
    ...(cells ? { cells } : {}),
    approach: placement.approach,
    facing: placement.facing,
  });
}

function validateCandidate(
  context: VillageEcosystemContext,
  candidate: StructurePlacement
): { placement: VillageEcosystemValidationResult["placement"]; errors: readonly { code: string; message: string }[] } {
  const result = context.validateStructure(candidate);
  if (!result.placement || result.errors.length > 0) return { placement: null, errors: result.errors };
  if (result.placement.kind !== candidate.kind) {
    return { placement: null, errors: [{ code: "kind_mismatch", message: "validated kind mismatch" }] };
  }
  if (result.placement.placementId !== candidate.id) {
    return { placement: null, errors: [{ code: "id_mismatch", message: "validated id mismatch" }] };
  }
  return { placement: result.placement, errors: [] };
}

function buildOpportunity(
  context: VillageEcosystemContext,
  options: {
    readonly purpose: VillageEcosystemBuildPurpose;
    readonly siteId?: string;
    readonly placementId: string;
    readonly cell: GridCell;
    readonly cells: readonly GridCell[];
    readonly placement: StructurePlacement | null;
    readonly channel?: ChannelPlacement;
    readonly demolitionPlacementId?: string;
    readonly tradeTier?: 2 | 3;
    readonly visualAssetId: string;
    readonly ownerSiteId: string;
    readonly targetPlacementId?: string;
    readonly targetSiteId?: string;
    readonly replacesSiteId?: string;
    readonly minimumFootfall?: {
      readonly edgeIds: readonly string[];
      readonly passages: number;
    };
    readonly sourceCell?: GridCell;
    readonly label: string;
    readonly workSeconds: number;
    readonly inputs: Cargo;
    readonly community: VillageEcosystemCommunity;
    readonly nodeIds: readonly string[];
  }
): ResolvedPlaceChangeOpportunity | null {
  const nodeIds = [...new Set(options.nodeIds)].filter((nodeId) =>
    context.nodeCells.has(nodeId) || context.baseLayout.graph.nodes.some((node) => node.id === nodeId)
  );
  if (nodeIds.length === 0) return null;
  const siteId =
    options.siteId ??
    `project:${options.purpose}:${cellKey(options.cell)}${options.purpose === "retire" && options.targetPlacementId ? `:${options.targetPlacementId}` : ""}`;
  const changeId = `change:${siteId}`;
  const plan: VillagePlaceChangePlan = {
    changeId,
    siteId,
    purpose: options.purpose,
    cell: cloneCell(options.cell),
    cells: options.cells.map(cloneCell),
    placementId: options.placementId,
    ...(options.targetPlacementId
      ? { targetPlacementId: options.targetPlacementId }
      : {}),
    ...(options.targetSiteId ? { targetSiteId: options.targetSiteId } : {}),
    ...(options.replacesSiteId
      ? { replacesSiteId: options.replacesSiteId }
      : {}),
    placement: options.placement,
    ...(options.channel
      ? {
          channel: {
            ...options.channel,
            cells: options.channel.cells.map(cloneCell),
            sourceCell: cloneCell(options.channel.sourceCell),
          },
        }
      : {}),
    ...(options.demolitionPlacementId
      ? { demolitionPlacementId: options.demolitionPlacementId }
      : {}),
    ...(options.tradeTier !== undefined
      ? { tradeTier: options.tradeTier }
      : {}),
    visualAssetId: options.visualAssetId,
    ownerSiteId: options.ownerSiteId,
  };
  return {
    kind: options.purpose,
    purpose: options.purpose,
    siteId,
    changeId,
    placementId: options.placementId,
    ...(options.targetPlacementId
      ? { targetPlacementId: options.targetPlacementId }
      : {}),
    ...(options.targetSiteId ? { targetSiteId: options.targetSiteId } : {}),
    ...(options.replacesSiteId
      ? { replacesSiteId: options.replacesSiteId }
      : {}),
    ...(options.minimumFootfall
      ? {
          minimumFootfall: {
            edgeIds: [...options.minimumFootfall.edgeIds],
            passages: options.minimumFootfall.passages,
          },
        }
      : {}),
    cell: cloneCell(options.cell),
    markerCell: cloneCell(options.cell),
    markerKind: options.purpose,
    cells: options.cells.map(cloneCell),
    ...(options.sourceCell
      ? { sourceCell: cloneCell(options.sourceCell) }
      : {}),
    visualAssetId: options.visualAssetId,
    ownerSiteId: options.ownerSiteId,
    label: options.label,
    workSeconds: options.workSeconds,
    inputs: normalizeCargo(options.inputs),
    community: options.community,
    completion: { kind: "place_change", changeId },
    nodeIds,
    plan,
  };
}

function homeSitesFromContext(
  context: VillageEcosystemContext
): VillageSiteDefinition[] {
  const sites: VillageSiteDefinition[] = [];
  const seen = new Set<string>();
  const sorted = [...context.homes].sort(
    (left, right) =>
      compareCell(left.cell, right.cell) || compareText(left.id, right.id)
  );
  for (const home of sorted) {
    if (seen.has(home.id)) continue;
    const approach =
      home.approaches.find((cell) => context.nodeCells.has(nodeIdFor(cell))) ??
      null;
    if (!approach) continue;
    seen.add(home.id);
    sites.push({
      id: home.id,
      kind: "home",
      nodeIds: [nodeIdFor(approach)],
      rule: createHomeRule(
        home.upgrade === "inn" ? 6 : home.upgrade === "lodge" ? 4 : VILLAGE_HOME_CAPACITY
      ),
      ...(home.label ? { label: home.label } : { label: "Cottage" }),
    });
  }
  return sites;
}

function groveSitesFromContext(
  context: VillageEcosystemContext,
  baseSites: readonly VillageSiteDefinition[]
): VillageSiteDefinition[] {
  const existingIds = new Set(baseSites.map((site) => site.id));
  const treeCells = [...context.trees]
    .map((key) => {
      const [xPart, zPart] = key.split(",");
      const x = Number(xPart);
      const z = Number(zPart);
      if (!Number.isInteger(x) || !Number.isInteger(z)) return null;
      const cell = { x, z };
      return context.nodeCells.has(nodeIdFor(cell)) ? cell : null;
    })
    .filter((cell): cell is GridCell => cell !== null)
    .sort(compareCell);
  if (treeCells.length === 0) return [];

  const storeNodes = baseSites
    .filter((site) => site.rule.type === "store")
    .flatMap((site) => site.nodeIds);
  const homeNodes = context.homes
    .map(
      (home) =>
        home.approaches.find((cell) => context.nodeCells.has(nodeIdFor(cell))) ??
        null
    )
    .filter((cell): cell is GridCell => cell !== null)
    .map(nodeIdFor);
  const produceNodes = baseSites
    .filter((site) => site.rule.type === "produce")
    .flatMap((site) => site.nodeIds);
  const seeds =
    storeNodes.length > 0
      ? [...storeNodes, ...homeNodes]
      : homeNodes.length > 0
        ? homeNodes
        : produceNodes.length > 0
          ? produceNodes
          : [];
  const reachable =
    seeds.length > 0
      ? reachableNodeSet(context.baseLayout, seeds)
      : new Set(context.nodeCells.keys());
  const treeKeys = new Set(treeCells.map(cellKey));
  const visited = new Set<string>();
  const components: GridCell[][] = [];
  for (const start of treeCells) {
    const startKey = cellKey(start);
    if (visited.has(startKey)) continue;
    const component: GridCell[] = [];
    const queue: GridCell[] = [start];
    visited.add(startKey);
    let head = 0;
    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;
      component.push(current);
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const neighbor = { x: current.x + dx, z: current.z + dz };
        const key = cellKey(neighbor);
        if (!treeKeys.has(key) || visited.has(key)) continue;
        visited.add(key);
        queue.push(neighbor);
      }
    }
    component.sort(compareCell);
    components.push(component);
  }
  components.sort((left, right) =>
    compareCell(left[0] ?? { x: 0, z: 0 }, right[0] ?? { x: 0, z: 0 })
  );

  const sites: VillageSiteDefinition[] = [];
  for (const component of components) {
    if (sites.length >= VILLAGE_ECOSYSTEM_MAX_GROVES) break;
    const anchor = component.find((cell) => {
      const nodeId = nodeIdFor(cell);
      return context.nodeCells.has(nodeId) && reachable.has(nodeId);
    });
    if (!anchor) continue;
    const id = `grove:${cellKey(anchor)}`;
    if (existingIds.has(id)) continue;
    existingIds.add(id);
    sites.push({
      id,
      kind: "grove",
      nodeIds: [nodeIdFor(anchor)],
      rule: createProduceRule({
        workSeconds: VILLAGE_GROVE_WORK_SECONDS,
        inputs: {},
        outputs: VILLAGE_GROVE_OUTPUTS,
      }),
      label: "Grove",
    });
  }
  return sites;
}

function candidateCellsNear(
  context: VillageEcosystemContext,
  anchor: GridCell,
  maxDistance: number
): GridCell[] {
  const cells: GridCell[] = [];
  for (let z = anchor.z - maxDistance; z <= anchor.z + maxDistance; z += 1) {
    for (let x = anchor.x - maxDistance; x <= anchor.x + maxDistance; x += 1) {
      const cell = { x, z };
      const dist = manhattan(anchor, cell);
      if (dist < 1 || dist > maxDistance) continue;
      cells.push(cell);
    }
  }
  cells.sort(
    (left, right) =>
      manhattan(anchor, left) - manhattan(anchor, right) ||
      compareCell(left, right)
  );
  return cells;
}

function buildStructureOpportunity(
  context: VillageEcosystemContext,
  kind:
    | "store"
    | "cottage"
    | "garden"
    | "workshop"
    | "bakery"
    | "boathouse"
    | "mill"
    | "smokehouse"
    | "kiln",
  cell: GridCell,
  options: {
    readonly ownerSiteId: string;
    readonly community: VillageEcosystemCommunity;
    readonly label: string;
    readonly replacesSiteId?: string;
    readonly targetSiteId?: string;
    readonly tradeTier?: VillageTradeTier;
  }
): ResolvedPlaceChangeOpportunity | null {
  const placementId = structurePlacementIdForCell(kind, cell);
  if (context.suppressedStructureIds.has(placementId)) return null;
  if (context.placementCells.has(cellKey(cell))) return null;
  const definition = VILLAGE_STRUCTURE_DEFINITIONS[kind];
  const candidate = createStructurePlacement({
    id: placementId,
    kind,
    cell,
    approach: cell,
    facing: 0,
  });
  const validated = validateCandidate(context, candidate);
  if (!validated.placement) return null;
  const placement = makePlanPlacement(validated.placement, kind, cell);
  if (!placement) return null;
  const finalPlacement =
    options.replacesSiteId || options.tradeTier !== undefined
      ? createStructurePlacement({
          id: placement.id,
          kind: placement.kind,
          cell: {
            x: validated.placement.cell.x,
            z: validated.placement.cell.z,
          },
          cells: placement.cells,
          approach: placement.approach,
          facing: placement.facing,
          ...(options.replacesSiteId
            ? { replacesSiteId: options.replacesSiteId }
            : {}),
          ...(options.tradeTier !== undefined
            ? { tradeTier: options.tradeTier }
            : {}),
        })
      : placement;
  const approachNode = nodeIdFor(validated.placement.approach);
  return buildOpportunity(context, {
    purpose: kind,
    placementId,
    cell: validated.placement.cell,
    cells: validated.placement.cells,
    placement: finalPlacement,
    visualAssetId: definition.visualAssetId,
    ownerSiteId: options.ownerSiteId,
    ...(options.replacesSiteId
      ? { replacesSiteId: options.replacesSiteId }
      : {}),
    ...(options.targetSiteId ? { targetSiteId: options.targetSiteId } : {}),
    label: options.label,
    workSeconds: VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS,
    inputs: { materials: 1 },
    community: options.community,
    nodeIds: [approachNode],
  });
}

function buildStoreOpportunities(
  context: VillageEcosystemContext,
  layout: VillageLayout
): ResolvedPlaceChangeOpportunity[] {
  const storeSites = layout.sites
    .filter((site) => site.rule.type === "store")
    .sort((left, right) => compareText(left.id, right.id));
  const storeNodes = storeSites.flatMap((site) => site.nodeIds);
  const sources = layout.sites
    .filter((site) => site.rule.type === "produce")
    .map((site) => ({
      site,
      cell: siteCell(layout, context.nodeCells, site),
      nodeId: site.nodeIds[0],
    }))
    .filter(
      (entry): entry is { site: VillageSiteDefinition; cell: GridCell; nodeId: string } =>
        entry.cell !== null && typeof entry.nodeId === "string"
    )
    .sort(
      (left, right) =>
        compareCell(left.cell, right.cell) || compareText(left.site.id, right.site.id)
    );

  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const usedCells = new Set<string>();
  for (const source of sources) {
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_STORES) break;
    if (storeSites.some((store) => store.id === source.site.id)) continue;
    const existingCosts = storeNodes
      .map((storeNode) => routeCost(layout, source.nodeId, storeNode))
      .filter((route): route is RouteCost => route !== null);
    const nearestExisting = existingCosts.length > 0
      ? Math.min(...existingCosts.map((route) => route.cost))
      : null;
    const candidates = candidateCellsNear(context, source.cell, 3);
    let chosen: {
      cell: GridCell;
      placement: VillageEcosystemValidationResult["placement"];
      savings: number;
    } | null = null;
    for (const cell of candidates) {
      if (usedCells.has(cellKey(cell))) continue;
      if (!isOpenCandidateCell(context, cell, "store")) continue;
      const placementId = structurePlacementIdForCell("store", cell);
      if (context.suppressedStructureIds.has(placementId)) continue;
      const candidate = createStructurePlacement({
        id: placementId,
        kind: "store",
        cell,
        approach: cell,
        facing: 0,
      });
      const validated = validateCandidate(context, candidate);
      if (!validated.placement) continue;
      const approachNode = nodeIdFor(validated.placement.approach);
      const newRoute = routeCost(layout, source.nodeId, approachNode);
      if (!newRoute) continue;
      const baseline =
        nearestExisting ??
        Math.max(
          1,
          newRoute.cost + VILLAGE_ECOSYSTEM_STORE_MIN_SAVED_SECONDS / Math.max(0.001, context.edgeTravelSeconds)
        );
      const savings = (baseline - newRoute.cost) * context.edgeTravelSeconds;
      if (savings < VILLAGE_ECOSYSTEM_STORE_MIN_SAVED_SECONDS) continue;
      if (!chosen || savings > chosen.savings || (savings === chosen.savings && compareCell(cell, chosen.cell) < 0)) {
        chosen = { cell, placement: validated.placement, savings };
      }
    }
    if (!chosen || !chosen.placement) continue;
    const definition = VILLAGE_STRUCTURE_DEFINITIONS.store;
    const placement = makePlanPlacement(chosen.placement, "store", chosen.cell);
    if (!placement) continue;
    const opportunity = buildOpportunity(context, {
      purpose: "store",
      placementId: placement.id,
      cell: chosen.placement.cell,
      cells: chosen.placement.cells,
      placement,
      visualAssetId: definition.visualAssetId,
      ownerSiteId: source.site.id,
      label: "Local storehouse",
      workSeconds: VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS,
      inputs: { materials: 1 },
      community: {
        kind: "haul",
        siteId: source.site.id,
        minimumSecondsSaved: VILLAGE_ECOSYSTEM_STORE_MIN_SAVED_SECONDS,
      },
      nodeIds: [nodeIdFor(chosen.placement.approach)],
    });
    if (!opportunity) continue;
    opportunities.push(opportunity);
    usedCells.add(cellKey(chosen.cell));
  }
  return opportunities;
}

function trailWearScore(
  context: VillageEcosystemContext,
  cell: GridCell
): number {
  const wearMap = context.trailWearByCell;
  if (!wearMap || wearMap.size === 0) return 0;
  let maxWear = wearMap.get(cellKey(cell)) ?? 0;
  const neighbors = [
    { x: cell.x + 1, z: cell.z },
    { x: cell.x - 1, z: cell.z },
    { x: cell.x, z: cell.z + 1 },
    { x: cell.x, z: cell.z - 1 },
  ];
  for (const n of neighbors) {
    const w = wearMap.get(cellKey(n)) ?? 0;
    if (w > maxWear) maxWear = w;
  }
  return Math.min(4, Math.max(0, maxWear));
}

function buildCottageOpportunities(
  context: VillageEcosystemContext,
  layout: VillageLayout
): ResolvedPlaceChangeOpportunity[] {
  const homeSites = layout.sites
    .filter((site) => (site.rule as EcosystemSiteRuleExtras).type === "home")
    .sort((left, right) => compareText(left.id, right.id));
  const civicAndWorkSites = layout.sites
    .filter(
      (site) =>
        site.rule.type === "store" ||
        site.kind === "garden" ||
        site.kind === "fishing" ||
        site.kind === "dock"
    )
    .sort((left, right) => compareText(left.id, right.id));

  // Gather road/bridge cells for path-access scoring so new homes line routes
  // instead of piling up off-road.
  const routeCells: GridCell[] = [];
  for (const structure of context.resolvedStructures) {
    if (structure.kind === "road" || structure.kind === "bridge") {
      for (const c of structure.cells) routeCells.push(c);
    }
  }

  const existingHomeCells: GridCell[] = homeSites
    .map((site) => siteCell(layout, context.nodeCells, site))
    .filter((c): c is GridCell => c !== null);

  const workCells: GridCell[] = civicAndWorkSites
    .map((site) => siteCell(layout, context.nodeCells, site))
    .filter((c): c is GridCell => c !== null);

  // Anchor around both workplaces/stores and existing homes so housing
  // organically spreads toward gardens, docks, and stores rather than
  // snowballing on one side of the island.
  const anchorSites = [...civicAndWorkSites, ...homeSites];
  const anchors = anchorSites
    .map((site) => ({
      site,
      cell: siteCell(layout, context.nodeCells, site),
    }))
    .filter(
      (entry): entry is { site: VillageSiteDefinition; cell: GridCell } =>
        entry.cell !== null
    );

  // Collect and deduplicate open candidate cells within radius 3 of any anchor.
  const candidateMap = new Map<
    string,
    { cell: GridCell; ownerSiteId: string }
  >();
  for (const anchor of anchors) {
    for (const cell of candidateCellsNear(context, anchor.cell, 3)) {
      const key = cellKey(cell);
      if (candidateMap.has(key)) continue;
      if (!isOpenCandidateCell(context, cell, "cottage")) continue;
      candidateMap.set(key, { cell, ownerSiteId: anchor.site.id });
    }
  }

  // Fallback scan if no open cells exist near anchors.
  if (candidateMap.size === 0) {
    for (let z = 0; z < context.size; z += 1) {
      for (let x = 0; x < context.size; x += 1) {
        const cell = { x, z };
        const key = cellKey(cell);
        if (candidateMap.has(key)) continue;
        if (!isOpenCandidateCell(context, cell, "cottage")) continue;
        candidateMap.set(key, { cell, ownerSiteId: "settlement" });
      }
    }
  }

  const scoreCell = (
    cell: GridCell,
    pickedCells: readonly GridCell[]
  ): number => {
    let score = 0;

    // 1. Road / bridge accessibility: strongly prefer lots facing routes.
    let minRouteDist = Number.POSITIVE_INFINITY;
    for (const route of routeCells) {
      const d = manhattan(cell, route);
      if (d < minRouteDist) minRouteDist = d;
    }
    if (minRouteDist === 1) score += 6;
    else if (minRouteDist === 2) score += 3;
    else if (minRouteDist === 3) score += 1;

    // 1b. Desire-path wear: draw cottages toward trails residents actually carve.
    score += trailWearScore(context, cell);

    // 2. Workplace & civic proximity: draw homes toward gardens, docks, stores.
    let minWorkDist = Number.POSITIVE_INFINITY;
    for (const work of workCells) {
      const d = manhattan(cell, work);
      if (d < minWorkDist) minWorkDist = d;
    }
    if (minWorkDist <= 4) score += 5 - minWorkDist;

    // 3. Anti-grid spacing & organic clustering against existing homes.
    let nearbyHomes = 0;
    for (const home of existingHomeCells) {
      const d = manhattan(cell, home);
      if (d === 1) score -= 5;
      else if (d === 2 || d === 3) score += 1.25;
      if (d <= 3) nearbyHomes += 1;
    }
    // Soft crowd penalty so dense districts naturally spill over elsewhere.
    score -= nearbyHomes * 0.8;

    // 4. Spread out cottages proposed in the same batch.
    for (const picked of pickedCells) {
      const d = manhattan(cell, picked);
      if (d <= 1) score -= 8;
      else if (d === 2) score -= 3;
    }

    return score;
  };

  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const pickedCells: GridCell[] = [];
  const usedKeys = new Set<string>();
  const candidates = Array.from(candidateMap.values());

  while (opportunities.length < VILLAGE_ECOSYSTEM_MAX_COTTAGES) {
    let best: { cell: GridCell; ownerSiteId: string; score: number } | null =
      null;
    for (const candidate of candidates) {
      const key = cellKey(candidate.cell);
      if (usedKeys.has(key)) continue;
      const score = scoreCell(candidate.cell, pickedCells);
      if (
        !best ||
        score > best.score ||
        (score === best.score && compareCell(candidate.cell, best.cell) < 0)
      ) {
        best = { ...candidate, score };
      }
    }
    if (!best) break;
    usedKeys.add(cellKey(best.cell));
    const opportunity = buildStructureOpportunity(
      context,
      "cottage",
      best.cell,
      {
        ownerSiteId: best.ownerSiteId,
        community: { kind: "housing" },
        label: "New cottage",
      }
    );
    if (!opportunity) continue;
    opportunities.push(opportunity);
    pickedCells.push(best.cell);
  }

  return opportunities;
}

interface ChannelOpportunityResult {
  readonly opportunities: readonly ResolvedPlaceChangeOpportunity[];
  readonly channelGardenIds: ReadonlySet<string>;
  readonly feasibleGardenIds: ReadonlySet<string>;
  readonly reservedCells: ReadonlySet<string>;
}

function buildChannelOpportunities(
  context: VillageEcosystemContext,
  layout: VillageLayout
): ChannelOpportunityResult {
  const empty = {
    opportunities: [] as ResolvedPlaceChangeOpportunity[],
    channelGardenIds: new Set<string>(),
    feasibleGardenIds: new Set<string>(),
    reservedCells: new Set<string>(),
  };
  if (
    context.landscape !== true ||
    !context.waterContext ||
    !context.gardenWater
  ) {
    return empty;
  }
  const waterContext = context.waterContext;
  const replaced = context.replacedGardenSiteIds ?? new Set<string>();
  const candidates = layout.sites
    .filter(
      (site) =>
        site.rule.type === "produce" &&
        site.kind === "garden" &&
        !replaced.has(site.id)
    )
    .map((site) => ({
      site,
      facts: context.gardenWater!.get(site.id) ?? null,
    }))
    .filter(
      (
        entry
      ): entry is {
        site: VillageSiteDefinition;
        facts: VillageGardenWaterFacts;
      } =>
        entry.facts !== null &&
        !entry.facts.irrigated &&
        entry.facts.sourceNodeIds.length > 0 &&
        entry.facts.savedSeconds + 1e-9 >=
          VILLAGE_ECOSYSTEM_WATER_MIN_SAVED_SECONDS
    )
    .sort(
      (left, right) =>
        right.facts.savedSeconds - left.facts.savedSeconds ||
        compareText(left.site.id, right.site.id)
    );
  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const channelGardenIds = new Set<string>();
  const feasibleGardenIds = new Set<string>();
  const reservedCells = new Set<string>();
  for (const { site, facts } of candidates) {
    const bedCell = waterContext.gardenBeds.get(site.id) ?? null;
    if (!bedCell) continue;
    const alternative = deriveChannelAlternative(waterContext, {
      targetSiteId: site.id,
      bedCell,
      savedSeconds: facts.savedSeconds,
    });
    if (!alternative) continue;
    feasibleGardenIds.add(site.id);
    if (context.suppressedStructureIds.has(alternative.placementId)) {
      continue;
    }
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_CHANNELS) continue;
    const channel = createChannelPlacement({
      id: alternative.placementId,
      cells: alternative.cells,
      targetSiteId: site.id,
      sourceCell: alternative.sourceCell,
      targetGardenCell: bedCell,
    });
    const outlet = alternative.cells[alternative.cells.length - 1]!;
    const siteId = `project:channel:${cellKey(bedCell)}:${cellKey(alternative.sourceCell)}`;
    const opportunity = buildOpportunity(context, {
      purpose: "channel",
      siteId,
      placementId: channel.id,
      cell: outlet,
      cells: alternative.cells,
      placement: null,
      channel,
      sourceCell: alternative.sourceCell,
      targetSiteId: site.id,
      visualAssetId: VILLAGE_CHANNEL_DEFINITION.visualAssetId,
      ownerSiteId: site.id,
      label: VILLAGE_CHANNEL_DEFINITION.label,
      workSeconds: VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS,
      inputs: { materials: 1 },
      community: {
        kind: "water",
        siteId: site.id,
        minimumSecondsSaved: facts.savedSeconds,
      },
      nodeIds: [
        ...alternative.cells.map(nodeIdForCell),
        ...site.nodeIds,
      ],
    });
    if (!opportunity) continue;
    opportunities.push(opportunity);
    channelGardenIds.add(site.id);
    for (const cell of alternative.cells) reservedCells.add(cellKey(cell));
  }
  return {
    opportunities,
    channelGardenIds,
    feasibleGardenIds,
    reservedCells,
  };
}

function findCloserGardenOpportunity(
  context: VillageEcosystemContext,
  layout: VillageLayout,
  garden: VillageSiteDefinition,
  bedCell: GridCell,
  oldFacts: VillageGardenWaterFacts,
  reservedCells: ReadonlySet<string>,
  usedCells: ReadonlySet<string>
): ResolvedPlaceChangeOpportunity | null {
  const waterContext = context.waterContext;
  if (!waterContext || oldFacts.irrigated) return null;
  const oldWorkNode = garden.nodeIds[0];
  if (!oldWorkNode) return null;
  const reachableFromOld = new Set(
    villageReachableNodes(layout.graph, oldWorkNode)
  );
  let chosen: {
    readonly cell: GridCell;
    readonly savedSeconds: number;
    readonly benefit: number;
    readonly distance: number;
  } | null = null;
  for (let z = 0; z < context.size; z += 1) {
    for (let x = 0; x < context.size; x += 1) {
      const cell = { x, z };
      const key = cellKey(cell);
      if (key === cellKey(bedCell)) continue;
      if (reservedCells.has(key) || usedCells.has(key)) continue;
      if (!isOpenCandidateCell(context, cell, "garden")) continue;
      const placementId = structurePlacementIdForCell("garden", cell);
      if (context.suppressedStructureIds.has(placementId)) continue;
      const candidate = createStructurePlacement({
        id: placementId,
        kind: "garden",
        cell,
        approach: cell,
        facing: 0,
      });
      const validated = validateCandidate(context, candidate);
      if (!validated.placement) continue;
      const approachNode = nodeIdFor(validated.placement.approach);
      if (!context.nodeCells.has(approachNode)) continue;
      if (!reachableFromOld.has(approachNode)) continue;
      const newFacts = computeGardenWaterFacts(
        waterContext,
        approachNode,
        false
      );
      if (newFacts.sourceNodeIds.length === 0) continue;
      const benefit = roundSeconds(oldFacts.savedSeconds - newFacts.savedSeconds);
      if (
        benefit + 1e-9 < VILLAGE_ECOSYSTEM_WATER_MIN_SAVED_SECONDS ||
        newFacts.savedSeconds >= oldFacts.savedSeconds - 1e-9
      ) {
        continue;
      }
      const distance = manhattan(bedCell, cell);
      if (
        !chosen ||
        benefit > chosen.benefit ||
        (benefit === chosen.benefit &&
          (distance < chosen.distance ||
            (distance === chosen.distance &&
              compareCell(cell, chosen.cell) < 0)))
      ) {
        chosen = {
          cell: { x, z },
          savedSeconds: newFacts.savedSeconds,
          benefit,
          distance,
        };
      }
    }
  }
  if (!chosen) return null;
  return buildStructureOpportunity(context, "garden", chosen.cell, {
    ownerSiteId: garden.id,
    community: {
      kind: "water",
      siteId: garden.id,
      minimumSecondsSaved: chosen.benefit,
    },
    label: "Closer garden",
    replacesSiteId: garden.id,
    targetSiteId: garden.id,
  });
}

function buildGardenOpportunities(
  context: VillageEcosystemContext,
  layout: VillageLayout,
  options: {
    readonly channelGardenIds?: ReadonlySet<string>;
    readonly feasibleChannelGardenIds?: ReadonlySet<string>;
    readonly reservedCells?: ReadonlySet<string>;
  } = {}
): ResolvedPlaceChangeOpportunity[] {
  const gardenSites = layout.sites
    .filter((site) => site.rule.type === "produce" && site.kind === "garden")
    .sort((left, right) => compareText(left.id, right.id));
  if (gardenSites.length === 0) return [];
  const homeSites = layout.sites
    .filter((site) => (site.rule as EcosystemSiteRuleExtras).type === "home")
    .sort((left, right) => compareText(left.id, right.id));
  const routeCells: GridCell[] = [];
  const existingGardenCells: GridCell[] = [];
  const homeCells: GridCell[] = [];
  for (const structure of context.resolvedStructures) {
    if (structure.kind === "road" || structure.kind === "bridge") {
      for (const c of structure.cells) routeCells.push(c);
    }
  }
  for (const site of gardenSites) {
    const c = siteCell(layout, context.nodeCells, site);
    if (c) existingGardenCells.push(c);
  }
  for (const site of homeSites) {
    const c = siteCell(layout, context.nodeCells, site);
    if (c) homeCells.push(c);
  }

  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const usedCells = new Set<string>();
  const pickedCells: GridCell[] = [];
  const channelGardenIds = options.channelGardenIds ?? new Set<string>();
  const feasibleChannelGardenIds =
    options.feasibleChannelGardenIds ?? channelGardenIds;
  const reservedCells = options.reservedCells ?? new Set<string>();
  const replaced = context.replacedGardenSiteIds ?? new Set<string>();
  const landscape = context.landscape === true && !!context.waterContext;

  // First pass: relocate any unirrigated garden that can't get a gravity channel.
  for (const garden of gardenSites) {
    const anchorCell = siteCell(layout, context.nodeCells, garden);
    if (!anchorCell) continue;
    if (landscape && replaced.has(garden.id)) continue;
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_GARDENS) break;
    const facts = landscape ? context.gardenWater?.get(garden.id) ?? null : null;
    if (
      landscape &&
      facts &&
      !facts.irrigated &&
      facts.sourceNodeIds.length > 0 &&
      facts.savedSeconds + 1e-9 >=
        VILLAGE_ECOSYSTEM_WATER_MIN_SAVED_SECONDS
    ) {
      if (feasibleChannelGardenIds.has(garden.id)) continue;
      const bedCell =
        context.waterContext?.gardenBeds.get(garden.id) ?? anchorCell;
      const closer = findCloserGardenOpportunity(
        context,
        layout,
        garden,
        bedCell,
        facts,
        reservedCells,
        usedCells
      );
      if (closer) {
        opportunities.push(closer);
        usedCells.add(cellKey(closer.cell));
        pickedCells.push(closer.cell);
      }
    }
  }

  // Second pass: organic expansion plots anchored to both growing homes
  // and existing gardens so food production spreads where residents live.
  if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_GARDENS) {
    return opportunities;
  }
  const expansionAnchors: Array<{ cell: GridCell; ownerSiteId: string }> = [];
  for (const site of homeSites) {
    const c = siteCell(layout, context.nodeCells, site);
    if (c) expansionAnchors.push({ cell: c, ownerSiteId: site.id });
  }
  for (const site of gardenSites) {
    const c = siteCell(layout, context.nodeCells, site);
    if (c) expansionAnchors.push({ cell: c, ownerSiteId: site.id });
  }

  const candidateMap = new Map<
    string,
    { cell: GridCell; ownerSiteId: string }
  >();
  for (const anchor of expansionAnchors) {
    for (const cell of candidateCellsNear(context, anchor.cell, 3)) {
      const key = cellKey(cell);
      if (
        candidateMap.has(key) ||
        usedCells.has(key) ||
        reservedCells.has(key)
      ) {
        continue;
      }
      if (!isOpenCandidateCell(context, cell, "garden")) continue;
      candidateMap.set(key, { cell, ownerSiteId: anchor.ownerSiteId });
    }
  }

  const scoreGardenCell = (cell: GridCell): number => {
    let score = 0;

    // Prefer plots reachable from roads/bridges.
    let minRouteDist = Number.POSITIVE_INFINITY;
    for (const route of routeCells) {
      const d = manhattan(cell, route);
      if (d < minRouteDist) minRouteDist = d;
    }
    if (minRouteDist === 1) score += 4;
    else if (minRouteDist === 2) score += 2;

    // Desire-path wear: place gardens along lived-in foot paths.
    score += trailWearScore(context, cell) * 0.75;

    // Draw new gardens toward growing homes instead of locking to one corner.
    let minHomeDist = Number.POSITIVE_INFINITY;
    for (const home of homeCells) {
      const d = manhattan(cell, home);
      if (d < minHomeDist) minHomeDist = d;
    }
    if (minHomeDist >= 2 && minHomeDist <= 4) score += 4 - (minHomeDist - 2);
    else if (minHomeDist === 1) score += 1;

    // Avoid tight wall-to-wall garden grids.
    let nearbyGardens = 0;
    for (const garden of existingGardenCells) {
      const d = manhattan(cell, garden);
      if (d === 1) score -= 4;
      else if (d === 2 || d === 3) score += 0.75;
      if (d <= 3) nearbyGardens += 1;
    }
    score -= nearbyGardens * 0.6;

    // Spread out garden opportunities proposed in the same batch.
    for (const picked of pickedCells) {
      const d = manhattan(cell, picked);
      if (d <= 1) score -= 8;
      else if (d === 2) score -= 3;
    }

    return score;
  };

  const candidates = Array.from(candidateMap.values());
  while (opportunities.length < VILLAGE_ECOSYSTEM_MAX_GARDENS) {
    let best: { cell: GridCell; ownerSiteId: string; score: number } | null =
      null;
    for (const candidate of candidates) {
      const key = cellKey(candidate.cell);
      if (usedCells.has(key)) continue;
      const score = scoreGardenCell(candidate.cell);
      if (
        !best ||
        score > best.score ||
        (score === best.score && compareCell(candidate.cell, best.cell) < 0)
      ) {
        best = { ...candidate, score };
      }
    }
    if (!best) break;
    usedCells.add(cellKey(best.cell));
    const opportunity = buildStructureOpportunity(context, "garden", best.cell, {
      ownerSiteId: best.ownerSiteId,
      community: { kind: "food" },
      label: "Garden expansion",
    });
    if (!opportunity) continue;
    opportunities.push(opportunity);
    pickedCells.push(best.cell);
  }
  return opportunities;
}

function buildRoadOpportunities(
  context: VillageEcosystemContext,
  layout: VillageLayout
): ResolvedPlaceChangeOpportunity[] {
  const stores = layout.sites
    .filter((site) => site.rule.type === "store")
    .sort((left, right) => compareText(left.id, right.id));
  if (stores.length === 0) return [];
  const sources = layout.sites
    .filter((site) => site.rule.type === "produce" && site.nodeIds.length > 0)
    .sort(
      (left, right) =>
        compareText(left.kind, right.kind) ||
        compareText(left.id, right.id)
    )
    .slice(0, 8);
  interface RoadProposal {
    readonly cells: readonly GridCell[];
    readonly edgeIds: readonly string[];
    readonly savings: number;
    readonly storeSiteId: string;
    readonly sourceSiteId: string;
    readonly ownerSiteId: string;
  }
  const proposals: RoadProposal[] = [];
  const seenCellSets = new Set<string>();
  for (const source of sources) {
    const sourceNode = source.nodeIds[0];
    if (!sourceNode) continue;
    for (const store of stores.slice(0, 2)) {
      const storeNode = store.nodeIds[0];
      if (!storeNode) continue;
      const route = routeCost(layout, sourceNode, storeNode);
      if (!route || route.edgeIds.length === 0) continue;
      const edgeById = new Map(
        layout.graph.edges.map((edge) => [edge.id, edge] as const)
      );
      const nodeCells = route.nodeIds.map((nodeId) => context.nodeCells.get(nodeId) ?? parseCellNodeId(nodeId));
      if (nodeCells.some((cell) => cell === null)) continue;
      const cells = nodeCells as GridCell[];
      // Find contiguous runs of eligible open road cells along ordinary path
      // edges (never bridge spans or already built surfaces).
      let run: GridCell[] = [];
      const flushRun = (): void => {
        if (run.length >= 2) {
          const segment = run.slice(0, VILLAGE_ECOSYSTEM_ROAD_MAX_CELLS);
          const sortedCells = [...segment].sort(compareCell);
          const key = sortedCells.map(cellKey).join("|");
          if (!seenCellSets.has(key)) {
            const roadKeys = new Set(sortedCells.map(cellKey));
            let savedEdges = 0;
            const pathCells = sortedCells;
            const footfallEdgeIds = new Set<string>();
            for (const edgeId of route.edgeIds) {
              const edge = edgeById.get(edgeId);
              if (!edge || edge.kind !== "path" || !edge.passable) continue;
              const fromCell = context.nodeCells.get(edge.from) ?? parseCellNodeId(edge.from);
              const toCell = context.nodeCells.get(edge.to) ?? parseCellNodeId(edge.to);
              if (!fromCell || !toCell) continue;
              if (
                roadKeys.has(cellKey(fromCell)) ||
                roadKeys.has(cellKey(toCell))
              ) {
                footfallEdgeIds.add(edgeId);
              }
              if (
                (roadKeys.has(cellKey(fromCell)) || roadKeys.has(cellKey(toCell))) &&
                pathCells.some(
                  (cell) =>
                    (cell.x === fromCell.x && cell.z === fromCell.z) ||
                    (cell.x === toCell.x && cell.z === toCell.z)
                )
              ) {
                savedEdges += 1;
              }
            }
            const savings =
              savedEdges *
              context.edgeTravelSeconds *
              (1 - VILLAGE_ROAD_TRAVEL_MULTIPLIER);
            if (savings >= VILLAGE_ECOSYSTEM_ROAD_MIN_SAVED_SECONDS) {
              seenCellSets.add(key);
              proposals.push({
                cells: sortedCells,
                edgeIds: [...footfallEdgeIds].sort(compareText),
                savings,
                storeSiteId: store.id,
                sourceSiteId: source.id,
                ownerSiteId: store.id,
              });
            }
          }
        }
        run = [];
      };
      for (let index = 0; index < cells.length; index += 1) {
        const cell = cells[index]!;
        const previousEdge =
          index > 0 ? edgeById.get(route.edgeIds[index - 1] ?? "") : undefined;
        const eligible =
          isOpenCandidateCell(context, cell, "road") &&
          (index === 0 ||
            (previousEdge?.kind === "path" && previousEdge.passable === true));
        if (!eligible) {
          flushRun();
          continue;
        }
        run.push(cell);
      }
      flushRun();
    }
  }
  proposals.sort(
    (left, right) =>
      right.savings - left.savings ||
      compareCell(left.cells[0] ?? { x: 0, z: 0 }, right.cells[0] ?? { x: 0, z: 0 }) ||
      compareText(left.storeSiteId, right.storeSiteId) ||
      compareText(left.sourceSiteId, right.sourceSiteId)
  );
  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const usedCells = new Set<string>();
  for (const proposal of proposals) {
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_ROADS) break;
    if (proposal.cells.some((cell) => usedCells.has(cellKey(cell)))) continue;
    const cells = proposal.cells.map(cloneCell);
    const anchor = cells[0]!;
    const placementId = structurePlacementIdForCell("road", anchor);
    if (context.suppressedStructureIds.has(placementId)) continue;
    const definition = VILLAGE_STRUCTURE_DEFINITIONS.road;
    const candidate = createStructurePlacement({
      id: placementId,
      kind: "road",
      cell: anchor,
      cells,
      approach: anchor,
      facing: 0,
    });
    const validated = validateCandidate(context, candidate);
    if (!validated.placement) continue;
    const placement = makePlanPlacement(validated.placement, "road", anchor, cells);
    if (!placement) continue;
    const nodeId = nodeIdFor(validated.placement.approach);
    if (!context.nodeCells.has(nodeId)) continue;
    const opportunity = buildOpportunity(context, {
      purpose: "road",
      placementId,
      cell: anchor,
      cells,
      placement,
      visualAssetId: definition.visualAssetId,
      ownerSiteId: proposal.ownerSiteId,
      label: "Road segment",
      workSeconds: VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS,
      inputs: { materials: 1 },
      community: {
        kind: "haul",
        siteId: proposal.sourceSiteId,
        minimumSecondsSaved: VILLAGE_ECOSYSTEM_ROAD_MIN_SAVED_SECONDS,
      },
      ...(context.landscape === true && proposal.edgeIds.length > 0
        ? {
            minimumFootfall: {
              edgeIds: proposal.edgeIds,
              passages: VILLAGE_ECOSYSTEM_ROAD_MIN_FOOTFALL_PASSAGES,
            },
          }
        : {}),
      nodeIds: [nodeId],
    });
    if (!opportunity) continue;
    opportunities.push(opportunity);
    for (const cell of cells) usedCells.add(cellKey(cell));
  }
  return opportunities;
}

function retirePlaceSafety(
  layout: VillageLayout,
  targetSiteId: string,
  targetKind: "store" | "garden"
): boolean {
  const remainingStores = layout.sites.filter(
    (site) => site.rule.type === "store" && site.id !== targetSiteId
  );
  const remainingFood = layout.sites.filter((site) => {
    const rule = site.rule as EcosystemSiteRuleExtras;
    return (
      site.id !== targetSiteId &&
      rule.type === "produce" &&
      typeof rule.outputs === "object" &&
      (rule.outputs?.food ?? 0) > 0
    );
  });
  if (remainingStores.length === 0 || remainingFood.length === 0) return false;
  const storeNodes = remainingStores.flatMap((site) => site.nodeIds);
  const foodNodes = remainingFood.flatMap((site) => site.nodeIds);
  const foodSet = new Set(foodNodes);
  for (const storeNode of storeNodes) {
    const reachable = reachableNodeSet(layout, [storeNode]);
    if (![...reachable].some((nodeId) => foodSet.has(nodeId))) return false;
  }
  const homeSites = layout.sites.filter(
    (site) => (site.rule as EcosystemSiteRuleExtras).type === "home"
  );
  if (homeSites.length > 0) {
    const storeSet = new Set(storeNodes);
    for (const home of homeSites) {
      const homeNode = home.nodeIds[0];
      if (!homeNode) continue;
      const reachable = reachableNodeSet(layout, [homeNode]);
      if (![...reachable].some((nodeId) => storeSet.has(nodeId))) return false;
    }
  }
  // Keep the target kind explicit in the signature/contract: retirement only
  // offers stores and gardens in this first pass.
  return targetKind === "store" || targetKind === "garden";
}

export function validateRetirePlaceSafety(
  layout: VillageLayout,
  targetSiteId: string,
  targetKind: "store" | "garden"
): boolean {
  return retirePlaceSafety(layout, targetSiteId, targetKind);
}

function buildRetireOpportunities(
  context: VillageEcosystemContext,
  layout: VillageLayout
): ResolvedPlaceChangeOpportunity[] {
  const resolvedByPlacement = new Map(
    context.resolvedStructures.map((entry) => [entry.placementId, entry] as const)
  );
  const explicitStores = context.explicitStructures.filter(
    (entry) => entry.kind === "store"
  );
  const explicitGardens = context.explicitStructures.filter(
    (entry) => entry.kind === "garden"
  );
  const targets = [...explicitStores, ...explicitGardens].sort(
    (left, right) =>
      compareCell(left.cell, right.cell) ||
      compareText(left.placementId, right.placementId)
  );
  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  for (const target of targets) {
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_RETIREMENTS) break;
    if (context.suppressedStructureIds.has(target.placementId)) continue;
    if (target.kind !== "store" && target.kind !== "garden") continue;
    const resolved = resolvedByPlacement.get(target.placementId) ?? target;
    const explicitKind: "store" | "garden" = target.kind;
    if (!retirePlaceSafety(layout, target.siteId, explicitKind)) continue;
    const nodeIds = resolved.approachCells
      .map(nodeIdFor)
      .filter((nodeId) => context.nodeCells.has(nodeId));
    if (nodeIds.length === 0) continue;
    const placementId = target.placementId;
    const siteId = `project:retire:${cellKey(resolved.cell)}`;
    const changeId = `change:${siteId}:${placementId}`;
    const definition = VILLAGE_STRUCTURE_DEFINITIONS[explicitKind];
    const plan: VillagePlaceChangePlan = {
      changeId,
      siteId,
      purpose: "retire",
      cell: cloneCell(resolved.cell),
      cells: resolved.cells.map(cloneCell),
      placementId,
      targetPlacementId: placementId,
      placement: null,
      demolitionPlacementId: placementId,
      visualAssetId: definition.visualAssetId,
      ownerSiteId: resolved.siteId,
    };
    opportunities.push({
      kind: "retire",
      purpose: "retire",
      siteId,
      changeId,
      placementId,
      targetPlacementId: placementId,
      cell: cloneCell(resolved.cell),
      markerCell: cloneCell(resolved.cell),
      markerKind: "retire",
      cells: resolved.cells.map(cloneCell),
      visualAssetId: definition.visualAssetId,
      ownerSiteId: resolved.siteId,
      label: `Retire ${definition.label.toLowerCase()}`,
      workSeconds: VILLAGE_ECOSYSTEM_RETIRE_WORK_SECONDS,
      inputs: normalizeCargo({}),
      community: { kind: "retire", siteId: resolved.siteId },
      completion: { kind: "place_change", changeId },
      nodeIds,
      plan,
    });
  }
  return opportunities;
}

function buildUpgradeOpportunities(
  context: VillageEcosystemContext
): ResolvedPlaceChangeOpportunity[] {
  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const cottages = context.resolvedStructures
    .filter((structure) => structure.kind === "cottage")
    .map((structure) => ({
      placementId: structure.placementId,
      siteId: structure.siteId,
      cell: structure.cell,
      cells: structure.cells,
      approach: structure.approach,
      facing: structure.facing,
      upgrade: structure.upgrade,
    }));
  for (const home of context.homes) {
    if (cottages.some((cottage) => cottage.siteId === home.id)) continue;
    const approach = home.approaches[0];
    if (!approach) continue;
    cottages.push({
      placementId: `cottage:${home.cell.x},${home.cell.z}`,
      siteId: home.id,
      cell: home.cell,
      cells: [home.cell],
      approach,
      facing: 0,
      upgrade: home.upgrade,
    });
  }
  cottages.sort((left, right) => compareText(left.placementId, right.placementId));
  for (const cottage of cottages) {
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_UPGRADES) break;
    const nextUpgrade =
      cottage.upgrade === "inn"
        ? null
        : cottage.upgrade === "lodge"
          ? "inn"
          : "lodge";
    if (!nextUpgrade) continue;
    const approachNode = nodeIdFor(cottage.approach);
    if (!context.nodeCells.has(approachNode)) continue;
    const changeId = `change:upgrade:${cottage.placementId}:${nextUpgrade}`;
    const siteId = `project:upgrade:${cottage.placementId}:${nextUpgrade}`;
    opportunities.push({
      kind: "upgrade",
      purpose: "upgrade",
      siteId,
      changeId,
      placementId: cottage.placementId,
      targetPlacementId: cottage.placementId,
      cell: cloneCell(cottage.cell),
      markerCell: cloneCell(cottage.cell),
      markerKind: "upgrade",
      cells: cottage.cells.map(cloneCell),
      visualAssetId: "structure-cottage",
      ownerSiteId: cottage.siteId,
      label: nextUpgrade === "lodge" ? "Shared lodge" : "Inn",
      workSeconds: VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS,
      inputs: normalizeCargo({ materials: 1 }),
      community: { kind: "housing", scope: "upgrade" },
      completion: { kind: "place_change", changeId },
      nodeIds: [approachNode],
      plan: {
        changeId,
        siteId,
        purpose: "upgrade",
        cell: cloneCell(cottage.cell),
        cells: cottage.cells.map(cloneCell),
        placementId: cottage.placementId,
        targetPlacementId: cottage.placementId,
        placement: createStructurePlacement({
          id: cottage.placementId,
          kind: "cottage",
          cell: cottage.cell,
          cells: cottage.cells,
          approach: cottage.approach,
          facing: cottage.facing,
          upgrade: nextUpgrade,
        }),
        upgrade: nextUpgrade,
        visualAssetId: "structure-cottage",
        ownerSiteId: cottage.siteId,
      },
    });
  }
  return opportunities;
}

const SHORTAGE_TRADE_ID_BY_ARCHETYPE: Partial<
  Record<CliffsideShoreArchetype, "carpentry" | "baking" | "nets">
> = {
  "far-dock": "nets",
  "dry-beds": "baking",
  "far-grove": "carpentry",
};

function buildTradeUpgradeOpportunities(
  context: VillageEcosystemContext
): ResolvedPlaceChangeOpportunity[] {
  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const tradeStructures = [...context.resolvedStructures]
    .filter(
      (structure) =>
        structure.kind in VILLAGE_TRADE_BY_BUILDING &&
        (structure.tradeTier ?? DEFAULT_TRADE_TIER) < 3
    )
    .sort(
      (left, right) =>
        compareCell(left.cell, right.cell) ||
        compareText(left.placementId, right.placementId)
    );
  for (const structure of tradeStructures) {
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_TRADE_UPGRADES) break;
    if (context.suppressedStructureIds.has(structure.placementId)) continue;
    const kind = structure.kind as StructurePlacementKind;
    const currentTier = structure.tradeTier ?? DEFAULT_TRADE_TIER;
    const targetTier: 2 | 3 = currentTier === 1 ? 2 : 3;
    const approachNode = nodeIdFor(structure.approach);
    if (!context.nodeCells.has(approachNode)) continue;
    const placement = createStructurePlacement({
      id: structure.placementId,
      kind,
      cell: structure.cell,
      cells: structure.cells,
      approach: structure.approach,
      facing: structure.facing,
      tradeTier: targetTier,
    });
    const siteId = `project:trade-upgrade:${structure.placementId}:tier${targetTier}`;
    const opportunity = buildOpportunity(context, {
      purpose: "trade-upgrade",
      siteId,
      placementId: structure.placementId,
      targetPlacementId: structure.placementId,
      tradeTier: targetTier,
      cell: structure.cell,
      cells: structure.cells,
      placement,
      visualAssetId: VILLAGE_STRUCTURE_DEFINITIONS[kind].visualAssetId,
      ownerSiteId: structure.siteId,
      label: structureTradeUpgradeLabel(kind, targetTier),
      workSeconds:
        VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS +
        (targetTier === 3 ? 6 : 2),
      inputs: { materials: 1 },
      community: {
        kind: "trade-upgrade",
        siteId: structure.siteId,
        tier: targetTier,
      },
      nodeIds: [approachNode],
    });
    if (opportunity) opportunities.push(opportunity);
  }
  return opportunities;
}

function buildTradeOpportunities(
  context: VillageEcosystemContext,
  layout: VillageLayout
): ResolvedPlaceChangeOpportunity[] {
  const existing = new Set([
    ...context.resolvedStructures.map((structure) => structure.kind),
    ...context.explicitStructures.map((structure) => structure.kind),
    ...(context.placedStructureKinds ?? []),
  ]);
  const firstTrades: Array<{
    kind: "workshop" | "bakery" | "boathouse";
    tradeId: "carpentry" | "baking" | "nets";
    label: string;
  }> = [
    { kind: "workshop", tradeId: "carpentry", label: "Workshop" },
    { kind: "bakery", tradeId: "baking", label: "Bakery" },
    { kind: "boathouse", tradeId: "nets", label: "Boathouse" },
  ];
  const secondTrades: Array<{
    kind: "mill" | "smokehouse" | "kiln";
    tradeId: "milling" | "curing" | "kilning";
    label: string;
  }> = [
    { kind: "mill", tradeId: "milling", label: "Mill" },
    { kind: "smokehouse", tradeId: "curing", label: "Smokehouse" },
    { kind: "kiln", tradeId: "kilning", label: "Kiln" },
  ];
  const shortageTradeId = context.shortageArchetype
    ? SHORTAGE_TRADE_ID_BY_ARCHETYPE[context.shortageArchetype]
    : undefined;
  const shortageTrade = shortageTradeId
    ? firstTrades.find((trade) => trade.tradeId === shortageTradeId)
    : undefined;
  // A mapped shortage offers only the matching first trade until it exists;
  // once built, the remaining first trades and unlocked second-tier trades
  // may appear as on the authored baseline.
  let trades: Array<{
    kind:
      | "workshop"
      | "bakery"
      | "boathouse"
      | "mill"
      | "smokehouse"
      | "kiln";
    tradeId:
      | "carpentry"
      | "baking"
      | "nets"
      | "milling"
      | "curing"
      | "kilning";
    label: string;
  }>;
  if (shortageTrade && !existing.has(shortageTrade.kind)) {
    trades = [shortageTrade];
  } else {
    trades = [...firstTrades];
    const census = context.census ?? 0;
    const firstTierComplete = firstTrades.every((trade) =>
      existing.has(trade.kind)
    );
    if (census >= VILLAGE_SECOND_TRADE_CENSUS && firstTierComplete) {
      trades.push(...secondTrades);
    }
  }
  const anchors = layout.sites
    .filter(
      (site) =>
        site.rule.type === "home" ||
        site.rule.type === "store" ||
        site.kind === "garden" ||
        site.kind === "fishing"
    )
    .sort((left, right) => compareText(left.id, right.id));
  const routeCells: GridCell[] = [];
  const existingTradeCells: GridCell[] = [];
  const civicCells: GridCell[] = [];
  for (const structure of context.resolvedStructures) {
    if (structure.kind === "road" || structure.kind === "bridge") {
      for (const c of structure.cells) routeCells.push(c);
    } else if (
      structure.kind === "workshop" ||
      structure.kind === "bakery" ||
      structure.kind === "boathouse" ||
      structure.kind === "mill" ||
      structure.kind === "smokehouse" ||
      structure.kind === "kiln"
    ) {
      for (const c of structure.cells) existingTradeCells.push(c);
    }
  }
  for (const site of anchors) {
    const c = siteCell(layout, context.nodeCells, site);
    if (c && (site.rule.type === "store" || site.rule.type === "home")) {
      civicCells.push(c);
    }
  }

  const opportunities: ResolvedPlaceChangeOpportunity[] = [];
  const pickedCells: GridCell[] = [];
  const usedKeys = new Set<string>();

  for (const trade of trades) {
    if (existing.has(trade.kind)) continue;
    if (opportunities.length >= VILLAGE_ECOSYSTEM_MAX_TRADES) break;

    let best: { cell: GridCell; ownerSiteId: string; score: number } | null =
      null;
    const seen = new Set<string>();
    for (const anchor of anchors) {
      const anchorCell = siteCell(layout, context.nodeCells, anchor);
      if (!anchorCell) continue;
      for (const cell of candidateCellsNear(context, anchorCell, 3)) {
        const key = cellKey(cell);
        if (seen.has(key) || usedKeys.has(key)) continue;
        if (!isOpenCandidateCell(context, cell, trade.kind)) continue;
        seen.add(key);

        let score = 0;
        // Prefer road/bridge frontage so civic/trade buildings form lively squares.
        let minRouteDist = Number.POSITIVE_INFINITY;
        for (const route of routeCells) {
          const d = manhattan(cell, route);
          if (d < minRouteDist) minRouteDist = d;
        }
        if (minRouteDist === 1) score += 6;
        else if (minRouteDist === 2) score += 3;

        // Desire-path wear: civic & trade buildings emerge along busy corridors.
        score += trailWearScore(context, cell);

        // Draw near stores and homes without hugging d=1 walls.
        let minCivicDist = Number.POSITIVE_INFINITY;
        for (const civic of civicCells) {
          const d = manhattan(cell, civic);
          if (d < minCivicDist) minCivicDist = d;
        }
        if (minCivicDist === 2) score += 3;
        else if (minCivicDist === 3) score += 1.5;
        else if (minCivicDist === 1) score -= 2;

        // Spread out trade/civic buildings so they don't pile on one block.
        for (const existingTrade of existingTradeCells) {
          const d = manhattan(cell, existingTrade);
          if (d <= 1) score -= 6;
          else if (d === 2) score -= 2;
        }
        for (const picked of pickedCells) {
          const d = manhattan(cell, picked);
          if (d <= 1) score -= 8;
          else if (d === 2) score -= 3;
        }

        if (
          !best ||
          score > best.score ||
          (score === best.score && compareCell(cell, best.cell) < 0)
        ) {
          best = { cell, ownerSiteId: anchor.id, score };
        }
      }
    }

    if (!best) continue;
    usedKeys.add(cellKey(best.cell));
    const opportunity = buildStructureOpportunity(
      context,
      trade.kind,
      best.cell,
      {
        ownerSiteId: best.ownerSiteId,
        community: { kind: "trade", tradeId: trade.tradeId },
        label:
          trade.kind === "bakery"
            ? structureTradeTierLabel("bakery", 1)
            : trade.label,
        ...(trade.kind === "bakery" ? { tradeTier: 1 } : {}),
      }
    );
    if (!opportunity) continue;
    opportunities.push(opportunity);
    pickedCells.push(best.cell);
  }
  return opportunities;
}

export interface VillageTrailWearInput {
  readonly from: string;
  readonly to: string;
  readonly wear: number;
}

/**
 * Project live `landHistory.trails` wear onto grid cell keys using the
 * caller's `nodeId -> GridCell` map. Retains the maximum wear level per cell.
 */
export function computeTrailWearByCell(
  trails: readonly VillageTrailWearInput[],
  nodeCells: ReadonlyMap<string, GridCell>
): Map<string, number> {
  const byCell = new Map<string, number>();
  for (const trail of trails) {
    if (!Number.isFinite(trail.wear) || trail.wear <= 0) continue;
    for (const nodeId of [trail.from, trail.to]) {
      const cell = nodeCells.get(nodeId);
      if (!cell) continue;
      const key = cellKey(cell);
      const prev = byCell.get(key) ?? 0;
      if (trail.wear > prev) byCell.set(key, trail.wear);
    }
  }
  return byCell;
}

export interface VillageEcosystemDerivation {
  readonly layout: VillageLayout;
  readonly placeChanges: readonly ResolvedPlaceChangeOpportunity[];
}

/**
 * Derive the bounded ecosystem additions from a shared-resolved base layout.
 * Invalid candidates are skipped (never silently turned into placements) by
 * the supplied shared validation callback.
 */
export function deriveVillageEcosystem(
  context: VillageEcosystemContext
): VillageEcosystemDerivation {
  const baseLayout = context.baseLayout;
  const baseSites = [...baseLayout.sites];
  const ecosystemSites: VillageSiteDefinition[] = [];
  const homeSites = homeSitesFromContext(context);
  for (const site of homeSites) {
    if (!baseSites.some((existing) => existing.id === site.id)) {
      ecosystemSites.push(site);
      baseSites.push(site);
    }
  }
  const groveSites = groveSitesFromContext(context, baseSites);
  for (const site of groveSites) {
    ecosystemSites.push(site);
    baseSites.push(site);
  }
  for (const structure of context.resolvedStructures) {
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
    if (baseSites.some((site) => site.id === structure.siteId)) continue;
    const tier = structure.tradeTier ?? DEFAULT_TRADE_TIER;
    const rule =
      structure.kind === "bakery" && tier === 3
        ? createProduceRule({
            workSeconds: 24,
            outputs: { materials: 1, food: 1 },
          })
        : createProduceRule({
            workSeconds:
              structure.kind === "bakery" && tier === 1 ? 40 : 30,
            outputs: { materials: 1 },
          });
    const tradeSite: VillageSiteDefinition = {
      id: structure.siteId,
      kind: structure.kind,
      nodeIds: [nodeIdFor(structure.approach)],
      rule,
      advertisements: [
        {
          id: `${structure.siteId}:work`,
          siteId: structure.siteId,
          nodeIds: [nodeIdFor(structure.approach)],
          actionKind: "work",
          driveEffects: { curiosity: -0.2 },
          durationSeconds: 1,
          maxConcurrentUsers: 2,
        },
      ],
      label:
        structure.kind === "bakery"
          ? structureTradeTierLabel("bakery", tier)
          : structure.label,
    };
    ecosystemSites.push(tradeSite);
    baseSites.push(tradeSite);
  }
  // Preliminary layout with home/grove sites is needed for reachability and
  // route computations, but project sites are added after all derivations.
  const provisionalLayout: VillageLayout = {
    graph: baseLayout.graph,
    sites: [...baseLayout.sites, ...ecosystemSites],
  } as VillageLayout;

  let placeChanges: ResolvedPlaceChangeOpportunity[] = [];
  if (context.includeOffers !== false) {
    const channelResult = buildChannelOpportunities(context, provisionalLayout);
    placeChanges = [
      ...buildStoreOpportunities(context, provisionalLayout),
      ...buildCottageOpportunities(context, provisionalLayout),
      ...buildUpgradeOpportunities(context),
      ...buildTradeUpgradeOpportunities(context),
      ...buildTradeOpportunities(context, provisionalLayout),
      ...channelResult.opportunities,
      ...buildGardenOpportunities(context, provisionalLayout, {
        channelGardenIds: channelResult.channelGardenIds,
        feasibleChannelGardenIds: channelResult.feasibleGardenIds,
        reservedCells: channelResult.reservedCells,
      }),
      ...buildRoadOpportunities(context, provisionalLayout),
      ...buildRetireOpportunities(context, provisionalLayout),
    ];
  }
  const trades = villageUnlockedTrades([...baseLayout.sites, ...ecosystemSites]);
  const tradedSites = [...baseLayout.sites, ...ecosystemSites].map((site) => {
    if (site.rule.type !== "produce") return site;
    const traded = applyVillageTradeToProduce(
      site.kind,
      site.rule.workSeconds,
      site.rule.outputs,
      trades
    );
    return {
      ...site,
      rule: {
        ...site.rule,
        workSeconds: traded.workSeconds,
        outputs: traded.outputs,
      },
    };
  });
  const projectSites: VillageSiteDefinition[] = placeChanges.map((opportunity) => ({
    id: opportunity.siteId,
    kind: opportunity.kind,
    nodeIds: [...opportunity.nodeIds],
    rule: createProjectRule({
      workSeconds: applyVillageTradeToBuildSeconds(
        opportunity.workSeconds,
        trades
      ),
      inputs: opportunity.inputs,
      completion: opportunity.completion,
      community: opportunity.community,
      ...(opportunity.minimumFootfall
        ? { minimumFootfall: opportunity.minimumFootfall }
        : {}),
    }),
    label: opportunity.label,
  }));

  return {
    layout: {
      graph: baseLayout.graph,
      sites: [...tradedSites, ...projectSites],
    } as VillageLayout,
    placeChanges,
  };
}

export function buildEcosystemMarkers(
  layout: VillageLayout,
  nodeCells: ReadonlyMap<string, GridCell>,
  options: {
    readonly resolvedStructures: readonly VillageEcosystemStructureInput[];
    readonly placeChanges: readonly ResolvedPlaceChangeOpportunity[];
    readonly channels?: readonly {
      readonly placementId: string;
      readonly targetSiteId?: string;
      readonly cells: readonly GridCell[];
      readonly cell?: GridCell;
      readonly visualAssetId?: string;
      readonly label?: string;
      readonly ownerSiteId?: string;
    }[];
    readonly fallowEligibleSiteIds?: readonly string[];
    readonly siteCellOverrides?: ReadonlyMap<string, GridCell>;
  }
): VillageSiteMarker[] {
  const markers: VillageSiteMarker[] = [];
  const fallowEligible = new Set(options.fallowEligibleSiteIds ?? []);
  const changeBySiteId = new Map(
    options.placeChanges.map((opportunity) => [opportunity.siteId, opportunity] as const)
  );
  const structureBySiteId = new Map<string, VillageEcosystemStructureInput>();
  for (const structure of options.resolvedStructures) {
    structureBySiteId.set(structure.siteId, structure);
    structureBySiteId.set(structure.placementId, structure);
  }
  for (const site of layout.sites) {
    const change = changeBySiteId.get(site.id);
    if (change) {
      markers.push({
        siteId: site.id,
        placementId: change.placementId,
        purpose: `project:${change.purpose}`,
        kind: change.kind,
        cell: cloneCell(change.markerCell),
        cells: change.cells.map(cloneCell),
        visualAssetId: change.visualAssetId,
        ownerSiteId: change.ownerSiteId,
        label: change.label,
        changeId: change.changeId,
        ...(change.targetPlacementId
          ? { targetPlacementId: change.targetPlacementId }
          : {}),
      });
      continue;
    }
    const structure = structureBySiteId.get(site.id);
    const overrideCell = options.siteCellOverrides?.get(site.id);
    const cell = overrideCell ?? siteCell(layout, nodeCells, site);
    if (!cell) continue;
    const rule = site.rule as EcosystemSiteRuleExtras;
    let purpose: string;
    let visualAssetId: string | null = null;
    if (rule.type === "home") {
      purpose = "home";
      visualAssetId =
        structure?.visualAssetId ??
        VILLAGE_STRUCTURE_DEFINITIONS.cottage.visualAssetId;
    } else if (rule.type === "store") {
      purpose = "store";
      visualAssetId =
        structure?.visualAssetId ??
        VILLAGE_STRUCTURE_DEFINITIONS.store.visualAssetId;
    } else if (site.kind === "garden") {
      purpose = "garden";
      visualAssetId =
        structure?.visualAssetId ??
        VILLAGE_STRUCTURE_DEFINITIONS.garden.visualAssetId;
    } else if (site.kind === "fishing") {
      purpose = "fishing";
      visualAssetId = structure?.visualAssetId ?? "structure-fishing";
    } else if (site.kind === "grove") {
      purpose = "grove";
      visualAssetId = "grove";
    } else if (rule.type === "project") {
      purpose = site.kind === "crossing" ? "project:crossing" : `project:${site.kind}`;
      visualAssetId = null;
    } else if (site.kind === "bridge") {
      purpose = "bridge";
    } else {
      purpose = site.kind;
    }
    markers.push({
      siteId: site.id,
      placementId: structure?.placementId ?? null,
      purpose,
      kind: site.kind,
      cell: structure?.cell ?? cell,
      cells: structure?.cells.map(cloneCell) ?? [cloneCell(cell)],
      visualAssetId,
      ownerSiteId: structure?.siteId ?? site.id,
      label: site.label ?? site.kind,
      ...(fallowEligible.has(site.id) ? { fallowEligible: true } : {}),
    });
  }
  for (const structure of options.resolvedStructures) {
    if (structure.kind !== "road" && structure.kind !== "wall") continue;
    const definition = VILLAGE_STRUCTURE_DEFINITIONS[structure.kind];
    markers.push({
      siteId: structure.siteId,
      placementId: structure.placementId,
      purpose: structure.kind,
      kind: structure.kind,
      cell: cloneCell(structure.cell),
      cells: structure.cells.map(cloneCell),
      visualAssetId: structure.visualAssetId || definition.visualAssetId,
      ownerSiteId: structure.siteId,
      label: structure.label,
    });
  }
  for (const channel of options.channels ?? []) {
    const cells = channel.cells.map(cloneCell);
    const fallback = cells[cells.length - 1] ?? { x: 0, z: 0 };
    markers.push({
      siteId: channel.targetSiteId ?? channel.placementId,
      placementId: channel.placementId,
      purpose: "channel",
      kind: "channel",
      cell: cloneCell(channel.cell ?? fallback),
      cells,
      visualAssetId:
        channel.visualAssetId ?? VILLAGE_CHANNEL_DEFINITION.visualAssetId,
      ownerSiteId: channel.ownerSiteId ?? channel.targetSiteId ?? channel.placementId,
      label: channel.label ?? VILLAGE_CHANNEL_DEFINITION.label,
    });
  }
  markers.sort(
    (left, right) =>
      compareCell(left.cell, right.cell) ||
      compareText(left.purpose, right.purpose) ||
      compareText(left.siteId, right.siteId)
  );
  return markers;
}

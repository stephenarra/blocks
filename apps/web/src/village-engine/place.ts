/**
 * Authoritative editable place -> village graph compilation.
 *
 * Thin adapter over the shared `resolveVillageEnvironment` resolver. The
 * resolver owns placement validation, bridge geometry (endpoints/yaw/span/
 * asset), repair sites and the canonical core layout; this module only adds
 * renderer-facing lookup tables (cells for sites/homes/walkable nodes).
 * There is no primary-crossing election, hidden preset styling or endpoint
 * guessing here.
 */

import type {
  VillageLayout,
  VillagePlaceInput,
  VillageSiteDefinition,
} from "@blocks/core";

import { resolveWorld, type VillagePlan } from "./resolve";
import {
  parseVillageCellNodeId,
  resolveVillageEnvironment,
  type PlacementError,
  type ResolvedBridgePlacement,
  type ResolvedCrossingOpportunity,
  type ResolvedPlaceChangeOpportunity,
  type ResolvedVillageEnvironment,
  type VillagePlace,
  type VillageSiteMarker,
} from "./environment";
import {
  cellKey,
  type BridgeVariant,
  type GridCell,
} from "./placements";
import type { VillageCell } from "./sceneTypes";
import type { VillageWorldState } from "./world";

export { parseVillageCellNodeId };

export interface CompiledVillageBridge {
  /** Site id used by core repair tasks (equal to the placement id). */
  id: string;
  placementId: string;
  /** Bridge footprint cell on the editable grid. */
  cell: VillageCell;
  cells: readonly VillageCell[];
  /** Canonical walkable endpoint cells connected by the compiled bridge edge. */
  from: VillageCell | null;
  to: VillageCell | null;
  endpointCells: readonly [VillageCell, VillageCell];
  endpointNodeIds: readonly [string, string];
  edgeId: string;
  variant: BridgeVariant;
  visualAssetId: string;
  yaw: number;
  span: number;
  status: "open" | "damaged";
  open: boolean;
}

export interface CompiledVillageWorkCell {
  siteId: string;
  kind: string;
  label: string;
  cell: VillageCell;
}

export interface CompiledVillageHome {
  id: string;
  /** Occupied cottage footprint cell. */
  cell: VillageCell;
  /** Explicit walkable approach/doorstep cell. */
  approach: VillageCell;
  nodeId: string;
}

export interface CompiledVillagePlace {
  input: VillagePlaceInput;
  layout: VillageLayout;
  plan: VillagePlan;
  environment: ResolvedVillageEnvironment;
  bridges: CompiledVillageBridge[];
  /** Unbuilt project opportunities (crossing + ecosystem place-change). */
  opportunities: readonly (
    | ResolvedCrossingOpportunity
    | ResolvedPlaceChangeOpportunity
  )[];
  /** Ecosystem place-change opportunities and their validated plans. */
  placeChanges: readonly ResolvedPlaceChangeOpportunity[];
  /** Stable marker cell/purpose by site for presentation consumers. */
  markers: readonly VillageSiteMarker[];
  /** Resolved tracked irrigation channels. */
  channels: ResolvedVillageEnvironment["channels"];
  /** Old gardens observed as fallow-eligible after replacement. */
  fallowEligibleSiteIds: readonly string[];
  /** Whether the ecosystem layer compiled this place. */
  ecosystem: boolean;
  /** Whether the optional landscape/irrigation layer compiled this place. */
  landscape: boolean;
  errors: readonly PlacementError[];
  workCells: CompiledVillageWorkCell[];
  storeSiteId: string | null;
  storeCell: VillageCell | null;
  /** Site id -> actual structure footprint cell for display (not routed). */
  siteCells: Map<string, VillageCell>;
  /** Cottages with explicit reachable approach nodes for resident homes. */
  homes: CompiledVillageHome[];
  nodeCells: Map<string, VillageCell>;
  walkableCells: VillageCell[];
}

export function buildVillagePlaceInput(
  state: VillageWorldState,
  precomputedPlan?: VillagePlan,
  options: CompileVillagePlaceOptions = {}
): VillagePlaceInput {
  return resolveVillageEnvironment(state as VillagePlace, {
    plan: precomputedPlan,
    ...(options.suppressedCrossingIds
      ? { suppressedCrossingIds: options.suppressedCrossingIds }
      : {}),
    ...(options.ecosystem !== undefined
      ? { ecosystem: options.ecosystem }
      : {}),
    ...(options.landscape !== undefined
      ? { landscape: options.landscape }
      : {}),
    ...(options.emergent !== undefined
      ? { emergent: options.emergent }
      : {}),
    ...(options.census !== undefined ? { census: options.census } : {}),
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
  }).input;
}

export interface CompileVillagePlaceOptions {
  /**
   * Crossing placement ids (or cell keys) deliberately demolished by the
   * player; they stay excluded from autonomous project opportunities.
   */
  readonly suppressedCrossingIds?: readonly string[];
  /** Ecosystem layer flag; the live village enables it by default. */
  readonly ecosystem?: boolean;
  /** Optional landscape/irrigation layer. */
  readonly landscape?: boolean;
  /** Optional emergent smart-object injection. */
  readonly emergent?: boolean;
  /** Village census used for second-tier civic trade offers. */
  readonly census?: number;
  /** Optional explicit environment revision (for census-driven unlocks). */
  readonly revision?: number;
}

function toCompiledBridge(
  bridge: ResolvedBridgePlacement
): CompiledVillageBridge {
  const from: VillageCell = {
    x: bridge.endpointCells[0].x,
    z: bridge.endpointCells[0].z,
  };
  const to: VillageCell = {
    x: bridge.endpointCells[1].x,
    z: bridge.endpointCells[1].z,
  };
  const cell = bridge.cells[0] ?? { x: 0, z: 0 };
  return {
    id: bridge.placementId,
    placementId: bridge.placementId,
    cell: { x: cell.x, z: cell.z },
    cells: bridge.cells.map((entry) => ({ x: entry.x, z: entry.z })),
    from,
    to,
    endpointCells: [from, to],
    endpointNodeIds: [
      bridge.endpointNodeIds[0],
      bridge.endpointNodeIds[1],
    ],
    edgeId: bridge.edgeId,
    variant: bridge.variant,
    visualAssetId: bridge.visualAssetId,
    yaw: bridge.yaw,
    span: bridge.span,
    status: bridge.status,
    open: bridge.status === "open",
  };
}

/**
 * Compiles the authoritative editable place into the core village layout via
 * the shared environment resolver. Re-run after every committed edit.
 */
export function compileVillagePlace(
  state: VillageWorldState,
  precomputedPlan?: VillagePlan,
  options: CompileVillagePlaceOptions = {}
): CompiledVillagePlace {
  const plan = precomputedPlan ?? resolveWorld(state);
  const environment = resolveVillageEnvironment(state as VillagePlace, {
    plan,
    ...(options.suppressedCrossingIds
      ? { suppressedCrossingIds: options.suppressedCrossingIds }
      : {}),
    ...(options.ecosystem !== undefined
      ? { ecosystem: options.ecosystem }
      : {}),
    ...(options.landscape !== undefined
      ? { landscape: options.landscape }
      : {}),
    ...(options.emergent !== undefined
      ? { emergent: options.emergent }
      : {}),
    ...(options.census !== undefined ? { census: options.census } : {}),
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
  });
  const { layout, placeChanges, markers, ecosystem, landscape, channels, fallowEligibleSiteIds } =
    environment;
  const opportunities = [
    ...environment.opportunities,
    ...placeChanges,
  ];

  const nodeCells = new Map<string, VillageCell>();
  const walkableCells: VillageCell[] = [];
  for (const node of layout.graph.nodes) {
    const cell = parseVillageCellNodeId(node.id);
    if (!cell) continue;
    nodeCells.set(node.id, cell);
    walkableCells.push(cell);
  }

  const structures = environment.structures;
  const structureCells = new Map<string, VillageCell>();
  for (const structure of structures) {
    if (!structure.id) continue;
    structureCells.set(structure.id, { x: structure.x, z: structure.z });
  }

  const bridges = environment.bridges
    .map(toCompiledBridge)
    .sort((left, right) => left.cell.z - right.cell.z || left.cell.x - right.cell.x);

  const storeStructure = structures.find(
    (structure) => structure.kind === "storehouse"
  );
  const storeCell = storeStructure
    ? { x: storeStructure.x, z: storeStructure.z }
    : null;
  const storeSite = layout.sites.find((site) => site.kind === "store") ?? null;
  const storeNodeCell = storeSite
    ? nodeCells.get(storeSite.nodeIds[0] ?? "") ?? null
    : null;

  const opportunityBySiteId = new Map(
    opportunities.map((opportunity) => [opportunity.siteId, opportunity])
  );
  const siteCells = new Map<string, VillageCell>();
  const workCells: CompiledVillageWorkCell[] = [];
  for (const site of layout.sites) {
    if (site.kind === "bridge") continue;
    const opportunity = opportunityBySiteId.get(site.id);
    const structureCell =
      opportunity?.cell ?? structureCells.get(site.id) ?? null;
    if (structureCell) siteCells.set(site.id, structureCell);
    const nodeId = site.nodeIds[0];
    const fallbackCell = nodeId ? nodeCells.get(nodeId) : undefined;
    const cell = structureCell ?? fallbackCell;
    if (!cell) continue;
    workCells.push({
      siteId: site.id,
      kind: site.kind,
      label: site.label ?? capitalizeSiteKind(site.kind),
      cell,
    });
  }

  const homes: CompiledVillageHome[] = [];
  for (const structure of structures) {
    if (structure.kind !== "home") continue;
    const approachCell = (structure.approach ?? []).find((point) =>
      nodeCells.has(`cell:${point.x},${point.z}`)
    );
    if (!approachCell) continue;
    homes.push({
      id: structure.id ?? `home:${cellKey(structure)}`,
      cell: { x: structure.x, z: structure.z },
      approach: { x: approachCell.x, z: approachCell.z },
      nodeId: `cell:${approachCell.x},${approachCell.z}`,
    });
  }
  homes.sort(
    (left, right) =>
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x ||
      left.id.localeCompare(right.id)
  );

  return {
    input: environment.input,
    layout,
    plan: environment.plan,
    environment,
    bridges,
    opportunities,
    placeChanges,
    markers,
    channels,
    fallowEligibleSiteIds,
    ecosystem,
    landscape,
    errors: environment.errors,
    workCells,
    storeSiteId: storeSite?.id ?? null,
    storeCell: storeCell ?? storeNodeCell,
    siteCells,
    homes,
    nodeCells,
    walkableCells,
  };
}

function capitalizeSiteKind(kind: string): string {
  if (kind.length === 0) return kind;
  return kind[0]!.toUpperCase() + kind.slice(1);
}

/** Finds the site definition that owns the given bridge footprint cell. */
export function villageBridgeSiteForCell(
  layout: VillageLayout,
  cell: GridCell
): VillageSiteDefinition | undefined {
  const siteId = `bridge:${cell.x},${cell.z}`;
  return layout.sites.find((site) => site.id === siteId);
}

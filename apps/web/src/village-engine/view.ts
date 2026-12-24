/**
 * Pure web projection from core village state to the renderer view.
 *
 * This module owns no simulation outcomes and keeps no mutable state. The
 * runtime passes one authoritative core observation plus the current compiled
 * place layout/bridges; every position, activity, claim and reachability value
 * in the returned view is derived here without stepping or mutating core.
 */

import {
  cargoTotal,
  findVillageEdge,
  villageHousingCapacity,
  villageReachableNodes,
  VILLAGE_HOUSING_LOOKAHEAD,
  type Cargo,
  type VillageGraph,
  type VillageLayout,
  type VillageObservation,
  type VillageReactionKind,
  type VillageResidentObservation,
  type VillageResidentTask,
  type VillageSiteObservation,
  type VillageSiteRule,
} from "@blocks/core";

import type { CritterGesture } from "./critters/critterWorkshop";
import type { CritterLoad, CritterSpecies } from "./critters/critters";
import type { CompiledVillageBridge } from "./place";
import type { BridgeVariant } from "./placements";
import type {
  ResolvedCrossingOpportunity,
  ResolvedPlaceChangeOpportunity,
  VillageSiteMarker,
} from "./environment";
import type {
  VillageBridgeView,
  VillageCargoView,
  VillageCell,
  VillageFallowView,
  VillageGraphView,
  VillageLandHistoryView,
  VillageObservationView,
  VillageOpportunityView,
  VillageResidentView,
  VillageTrailTier,
  VillageTrailView,
  VillageWorkSiteView,
} from "./sceneTypes";
import { villageTravelLegDurationSeconds } from "./residentMotion";

const TRAIL_MIN_VISIBLE = 0.08;
const TRAIL_PATH_THRESHOLD = 0.45;
const TRAIL_LANE_THRESHOLD = 0.75;

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function trailSmoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function normalizeTrailWear(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  // Core landHistory reports quantized levels 0..4. Accept already-normalized
  // 0..1 fixture values as well so approximation stays deterministic either way.
  if (Number.isInteger(value) && value >= 1 && value <= 4) return value / 4;
  return value <= 1 ? value : Math.min(1, value / 4);
}

/**
 * Pure wear approximation for a trail edge: tier and fade follow the same
 * earth -> ochre footpath -> pale lane progression as the village wear overlay,
 * without requiring a per-cell grid. Renders interpolate width/opacity from it.
 */
export function classifyVillageTrail(wearInput: number): {
  wear: number;
  wearNormalized: number;
  tier: VillageTrailTier;
  fade: number;
  width: number;
} {
  const wear = Number.isFinite(wearInput)
    ? Math.max(0, Math.min(4, wearInput))
    : 0;
  const normalized = normalizeTrailWear(wear);
  const tier: VillageTrailTier =
    normalized >= TRAIL_LANE_THRESHOLD
      ? "lane"
      : normalized >= TRAIL_PATH_THRESHOLD
        ? "footpath"
        : "trampled";
  const fade = trailSmoothstep(TRAIL_MIN_VISIBLE, 0.62, normalized);
  const width =
    0.52 + 0.48 * trailSmoothstep(0.08, 0.5, normalized);
  return { wear, wearNormalized: normalized, tier, fade, width };
}

function villageCellKey(cell: VillageCell): string {
  return `${cell.x},${cell.z}`;
}

type CellCollection =
  | ReadonlySet<string>
  | readonly VillageCell[]
  | undefined;

function readCellKeySet(value: CellCollection): Set<string> | null {
  if (!value) return null;
  const keys = new Set<string>();
  if (Array.isArray(value)) {
    for (const cell of value) {
      if (
        cell &&
        typeof cell === "object" &&
        Number.isFinite(cell.x) &&
        Number.isFinite(cell.z)
      ) {
        keys.add(villageCellKey(cell));
      }
    }
  } else if (value instanceof Set) {
    for (const key of value) {
      if (typeof key === "string") keys.add(key);
    }
  }
  return keys;
}

function finiteCellFromUnknown(value: unknown): VillageCell | null {
  if (!value || typeof value !== "object") return null;
  const cell = value as { x?: unknown; z?: unknown };
  if (
    typeof cell.x !== "number" ||
    typeof cell.z !== "number" ||
    !Number.isFinite(cell.x) ||
    !Number.isFinite(cell.z)
  ) {
    return null;
  }
  return { x: cell.x, z: cell.z };
}

function edgeIsImprovedRoad(edge: {
  travelMultiplier?: number;
  kind?: string;
} | null): boolean {
  if (!edge) return false;
  if (edge.kind === "bridge") return true;
  return (
    typeof edge.travelMultiplier === "number" &&
    Number.isFinite(edge.travelMultiplier) &&
    edge.travelMultiplier < 0.999
  );
}

export const VILLAGE_RESIDENT_SPECS: ReadonlyArray<{
  id: string;
  name: string;
  species: CritterSpecies;
}> = [
  { id: "resident-elowen", name: "Elowen", species: "rabbit" },
  { id: "resident-bram", name: "Bram", species: "badger" },
  { id: "resident-clover", name: "Clover", species: "rabbit" },
  { id: "resident-dunstan", name: "Dunstan", species: "badger" },
  { id: "resident-fern", name: "Fern", species: "otter" },
  { id: "resident-gale", name: "Gale", species: "badger" },
  { id: "resident-hazel", name: "Hazel", species: "rabbit" },
  { id: "resident-ivo", name: "Ivo", species: "hedgehog" },
];

const SPECIES_BY_RESIDENT = new Map(
  VILLAGE_RESIDENT_SPECS.map((spec) => [spec.id, spec.species])
);

const CRITTER_SPECIES_POOL: readonly CritterSpecies[] = [
  "rabbit",
  "badger",
  "otter",
  "hedgehog",
  "fox",
  "mouse",
];
const KNOWN_CRITTER_SPECIES = new Set<string>(CRITTER_SPECIES_POOL);

/**
 * Stable species assignment for any resident identity. Initial specs keep
 * their authored species; dynamically created residents may carry an explicit
 * species from core, otherwise a deterministic hash of the durable id gives
 * the same species across reloads and replays.
 */
export function villageSpeciesForResident(
  id: string,
  explicitSpecies?: unknown
): CritterSpecies {
  if (
    typeof explicitSpecies === "string" &&
    KNOWN_CRITTER_SPECIES.has(explicitSpecies)
  ) {
    return explicitSpecies as CritterSpecies;
  }
  const direct = SPECIES_BY_RESIDENT.get(id);
  if (direct) return direct;
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return CRITTER_SPECIES_POOL[(hash >>> 0) % CRITTER_SPECIES_POOL.length]!;
}

export type VillageViewBridgeRecord = CompiledVillageBridge;

/**
 * Structural shape of a compiled opportunity consumed by presentation. The
 * shared environment resolver owns the concrete schema; crossing fields are
 * optional so non-crossing ecosystem proposals only need their authoritative
 * site, cell and kind.
 */
export interface VillageCompiledOpportunityInput {
  readonly kind?: string;
  readonly siteId: string;
  readonly placementId?: string | null;
  readonly edgeId?: string | null;
  readonly cell?: VillageCell | null;
  readonly markerCell?: VillageCell | null;
  readonly cells?: readonly VillageCell[] | null;
  readonly endpointCells?: readonly [VillageCell, VillageCell] | null;
  readonly yaw?: number;
  readonly span?: number;
  readonly variant?: BridgeVariant;
  readonly visualAssetId?: string | null;
  readonly label?: string;
  readonly inputs?: Readonly<Record<string, number>>;
  readonly workSeconds?: number;
  readonly markerKind?: string;
  readonly purpose?: string;
  readonly changeId?: string;
}

export interface VillageViewProjectionInput {
  readonly observation: VillageObservation;
  readonly layout: VillageLayout;
  readonly nodeCells: ReadonlyMap<string, VillageCell>;
  /** Optional site id -> structure footprint cell (display only). */
  readonly siteCells?: ReadonlyMap<string, VillageCell>;
  readonly bridges: readonly VillageViewBridgeRecord[];
  /** Derived unbuilt crossing opportunities from the shared environment. */
  readonly opportunities?: readonly (
    | ResolvedCrossingOpportunity
    | VillageCompiledOpportunityInput
  )[];
  /** Opt-in ecosystem place-change opportunities from the shared resolver. */
  readonly placeChanges?: readonly (
    | ResolvedPlaceChangeOpportunity
    | VillageCompiledOpportunityInput
  )[];
  /** Compiled authoritative site markers (site -> marker cell/kind). */
  readonly markers?: readonly VillageSiteMarker[];
  /** Optional improved-road cells; trails over these are not drawn. */
  readonly roadCells?: CellCollection;
  /** Optional alias for resolver-provided improved road cells. */
  readonly improvedRoadCells?: CellCollection;
  /** Optional water cells; trails over these are not drawn. */
  readonly waterCells?: CellCollection;
  /** Optional raw landHistory override (defaults to observation.landHistory). */
  readonly landHistory?: unknown;
  readonly edgeTravelSeconds: number;
}

function cargoLabelFor(cargo: Cargo): string {
  const entries = Object.entries(cargo).sort(([left], [right]) =>
    left.localeCompare(right)
  );
  if (entries.length === 0) return "";
  return entries
    .map(([item, quantity]) =>
      quantity === 1 ? item : `${item} x${Math.round(quantity * 100) / 100}`
    )
    .join(" + ");
}

function cargoKeyCarriesWater(key: string): boolean {
  return /water|bucket|pail|irrigat/i.test(key);
}

function cargoHasWater(cargo: Cargo): boolean {
  for (const [item, quantity] of Object.entries(cargo)) {
    if (quantity > 0 && cargoKeyCarriesWater(item)) return true;
  }
  return false;
}

function cargoRigLoad(cargo: Cargo): CritterLoad {
  const keys = Object.keys(cargo);
  if (keys.length === 0) return "none";
  if (keys.includes("materials")) return "timber";
  if (keys.includes("food")) return "bread";
  // Water-only loads use the dedicated pail prop rather than the bread rig.
  if (keys.every((key) => cargoKeyCarriesWater(key))) return "none";
  return "bread";
}

function ruleProgress(site: VillageSiteObservation): number {
  const rule: VillageSiteRule = site.rule;
  if (
    rule.type === "store" ||
    rule.type === "home" ||
    !("workSeconds" in rule) ||
    !(rule.workSeconds > 0)
  ) {
    return 0;
  }
  return Math.max(0, Math.min(1, site.progressSeconds / rule.workSeconds));
}

const HARVEST_SITE_KINDS: ReadonlySet<string> = new Set([
  "garden",
  "grove",
  "berry_grove",
  "fishing",
  "dock",
]);

export function isVillageHarvestSiteKind(kind: string | null): boolean {
  return kind !== null && HARVEST_SITE_KINDS.has(kind);
}

function gestureForSite(kind: string, active: boolean): CritterGesture {
  if (!active) return "none";
  if (kind === "garden" || kind === "grove" || kind === "berry_grove") {
    return "plant";
  }
  if (kind === "fishing" || kind === "dock") return "tug";
  if (kind === "bridge") return "inspect";
  if (kind === "store" || kind === "storehouse") return "inspect";
  return "inspect";
}

const REACTION_GESTURE: Readonly<
  Record<VillageReactionKind, CritterGesture>
> = {
  notice_edit: "inspect",
  chat_share: "wave",
  shiver: "wary",
  stretch_rest: "rest",
  celebrate: "cheer",
};

/** Maps a core reaction kind onto an existing critter gesture vocabulary. */
export function gestureForReactionKind(
  kind: VillageReactionKind
): CritterGesture {
  return REACTION_GESTURE[kind] ?? "none";
}

function gestureForResidentReaction(
  resident: VillageResidentObservation
): CritterGesture | null {
  const reaction = resident.reaction;
  if (!reaction || !(reaction.remainingSeconds > 0)) return null;
  return gestureForReactionKind(reaction.kind);
}

function gestureForResident(
  resident: VillageResidentObservation,
  siteKind: string | null,
  wateringStance: boolean = false
): CritterGesture {
  if (wateringStance && resident.activity !== "transit") return "water";
  let base: CritterGesture;
  switch (resident.activity) {
    case "working":
      base = gestureForSite(siteKind ?? "", true);
      break;
    case "resting":
      base = "rest";
      break;
    case "waiting":
      if (resident.task.kind === "deliver") base = "offer";
      else if (resident.task.kind === "eat") base = "accept";
      else if (resident.task.kind === "handoff") base = "accept";
      else if (resident.task.kind === "work") {
        if (resident.task.phase === "awaiting_handoff") base = "offer";
        else {
          base =
            resident.task.phase === "to_store_inputs" ? "accept" : "inspect";
        }
      } else base = "inspect";
      break;
    case "transit":
    default:
      base = "none";
      break;
  }
  // Reaction beats are presentation overlays on idle/rest poses; they never
  // replace active work/service gestures or carried cargo.
  if (base === "none" || base === "rest") {
    const reactionGesture = gestureForResidentReaction(resident);
    if (reactionGesture !== null) return reactionGesture;
  }
  return base;
}

function isBridgeEdge(
  layout: VillageLayout,
  edgeId: string | undefined
): boolean {
  if (!edgeId) return false;
  const edge = findVillageEdge(layout.graph, edgeId);
  return edge?.kind === "bridge";
}

/**
 * Builds the lightweight core graph mirrored by an observation so the web
 * projection uses the shared core reachability implementation instead of a
 * second BFS implementation.
 */
function reachabilityGraphFor(observation: VillageObservation): VillageGraph {
  return {
    nodes: observation.graph.nodes.map((id) => ({ id })),
    edges: observation.graph.edges,
  };
}

function finiteCell(value: unknown): VillageCell | null {
  if (!value || typeof value !== "object") return null;
  const cell = value as { x?: unknown; z?: unknown };
  if (
    typeof cell.x !== "number" ||
    typeof cell.z !== "number" ||
    !Number.isFinite(cell.x) ||
    !Number.isFinite(cell.z)
  ) {
    return null;
  }
  return { x: cell.x, z: cell.z };
}

function projectCell(
  opportunity: ResolvedCrossingOpportunity | VillageCompiledOpportunityInput
): VillageCell | null {
  const record = opportunity as VillageCompiledOpportunityInput;
  return (
    finiteCell(record.markerCell) ??
    finiteCell(record.cell) ??
    finiteCell(record.cells?.[0])
  );
}

function validEndpointPair(
  value: unknown
): [VillageCell, VillageCell] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const start = finiteCell(value[0]);
  const end = finiteCell(value[1]);
  return start && end ? [start, end] : null;
}

function projectId(
  value: unknown,
  fallback: string
): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function computeConnected(
  layout: VillageLayout,
  graph: VillageGraph
): boolean {
  const produceNodes = layout.sites
    .filter((site) => site.rule.type === "produce")
    .flatMap((site) => site.nodeIds);
  if (produceNodes.length === 0) return true;
  const storeSite = layout.sites.find((site) => site.rule.type === "store");
  if (!storeSite) return false;
  const start = storeSite.nodeIds[0];
  if (!start) return false;
  const visited = new Set(villageReachableNodes(graph, start));
  return produceNodes.every((nodeId) => visited.has(nodeId));
}

function projectLandHistory(
  observation: VillageObservation,
  input: VillageViewProjectionInput,
  layout: VillageLayout,
  nodeCells: ReadonlyMap<string, VillageCell>
): VillageLandHistoryView {
  const extendedObservation = observation as VillageObservation & {
    readonly landHistory?: unknown;
    readonly landscape?: { readonly landHistory?: unknown } | null;
  };
  const rawHistory =
    input.landHistory ??
    extendedObservation.landHistory ??
    extendedObservation.landscape?.landHistory;
  const historyRecord =
    rawHistory && typeof rawHistory === "object"
      ? (rawHistory as { readonly trails?: unknown; readonly fallowSiteIds?: unknown })
      : {};
  const rawTrails = Array.isArray(historyRecord.trails)
    ? historyRecord.trails
    : [];
  const rawFallow = Array.isArray(historyRecord.fallowSiteIds)
    ? historyRecord.fallowSiteIds
    : [];

  const roadKeys = new Set<string>();
  for (const candidate of [input.roadCells, input.improvedRoadCells]) {
    const keys = readCellKeySet(candidate);
    if (!keys) continue;
    for (const key of keys) roadKeys.add(key);
  }
  const waterKeys = readCellKeySet(input.waterCells) ?? new Set<string>();

  const edgeById = new Map(
    [...layout.graph.edges, ...observation.graph.edges].map(
      (edge) => [edge.id, edge] as const
    )
  );
  const resolveNodeEndpoint = (
    raw: unknown
  ): { nodeId: string; cell: VillageCell } | null => {
    const directCell = finiteCellFromUnknown(raw);
    if (directCell) return { nodeId: "", cell: directCell };
    if (typeof raw !== "string" || raw.length === 0) return null;
    const cell = nodeCells.get(raw);
    if (!cell) return null;
    return { nodeId: raw, cell: { x: cell.x, z: cell.z } };
  };

  const trails: VillageTrailView[] = [];
  for (const raw of rawTrails) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as {
      readonly edgeId?: unknown;
      readonly from?: unknown;
      readonly to?: unknown;
      readonly wear?: unknown;
      readonly passages?: unknown;
    };
    const edgeId =
      typeof entry.edgeId === "string" && entry.edgeId.length > 0
        ? entry.edgeId
        : null;
    if (!edgeId) continue;
    const edge = edgeById.get(edgeId) ?? null;
    if (edge && edge.kind === "bridge") continue;
    if (edgeIsImprovedRoad(edge)) continue;
    const from = resolveNodeEndpoint(entry.from);
    const to = resolveNodeEndpoint(entry.to);
    if (!from || !to) continue;
    if (
      roadKeys.has(villageCellKey(from.cell)) ||
      roadKeys.has(villageCellKey(to.cell)) ||
      waterKeys.has(villageCellKey(from.cell)) ||
      waterKeys.has(villageCellKey(to.cell))
    ) {
      continue;
    }
    const wear =
      typeof entry.wear === "number" && Number.isFinite(entry.wear)
        ? Math.max(0, Math.min(4, entry.wear))
        : 0;
    const passagesInput =
      typeof entry.passages === "number" && Number.isFinite(entry.passages)
        ? Math.max(0, Math.round(entry.passages))
        : 0;
    if (wear <= 0 && passagesInput <= 0) continue;
    const classification = classifyVillageTrail(wear);
    trails.push({
      edgeId,
      fromNodeId: from.nodeId || (edge?.from ?? ""),
      toNodeId: to.nodeId || (edge?.to ?? ""),
      from: from.cell,
      to: to.cell,
      wear: classification.wear,
      wearNormalized: classification.wearNormalized,
      passages: passagesInput,
      tier: classification.tier,
      fade: classification.fade,
      width: classification.width,
    });
  }
  trails.sort(
    (left, right) =>
      left.edgeId.localeCompare(right.edgeId) ||
      left.from.z - right.from.z ||
      left.from.x - right.from.x
  );

  const siteById = new Map(
    observation.sites.map((site) => [site.id, site] as const)
  );
  const fallowSiteIds: string[] = [];
  const seenFallow = new Set<string>();
  for (const candidate of rawFallow) {
    if (typeof candidate !== "string" || candidate.length === 0) continue;
    if (seenFallow.has(candidate)) continue;
    seenFallow.add(candidate);
    fallowSiteIds.push(candidate);
  }
  const fallow: VillageFallowView[] = [];
  for (const siteId of fallowSiteIds) {
    const site = siteById.get(siteId);
    const siteCell = input.siteCells?.get(siteId);
    const nodeCell =
      site && site.nodeIds.length > 0
        ? nodeCells.get(site.nodeIds[0]!)
        : undefined;
    const cell = siteCell ?? nodeCell;
    if (!cell) continue;
    fallow.push({
      siteId,
      cell: { x: cell.x, z: cell.z },
    });
  }
  fallow.sort(
    (left, right) =>
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x ||
      left.siteId.localeCompare(right.siteId)
  );

  return { trails, fallowSiteIds, fallow };
}

function cellListFromUnknown(value: unknown): VillageCell[] | null {
  if (!Array.isArray(value)) return null;
  const cells: VillageCell[] = [];
  for (const candidate of value) {
    const cell = finiteCellFromUnknown(candidate);
    if (cell) cells.push(cell);
  }
  return cells.length > 0 ? cells : null;
}

function rawOpportunityCells(
  record: VillageCompiledOpportunityInput
): VillageCell[] | undefined {
  const direct = cellListFromUnknown(record.cells);
  if (direct) return direct;
  const plan = (record as unknown as { readonly plan?: unknown }).plan;
  if (plan && typeof plan === "object") {
    const planCells = cellListFromUnknown(
      (plan as { readonly cells?: unknown }).cells
    );
    if (planCells) return planCells;
  }
  return undefined;
}

/** Projects a core observation plus compiled place layout into view data. */
export function projectVillageView(
  input: VillageViewProjectionInput
): VillageObservationView {
  const {
    observation,
    layout,
    nodeCells,
    siteCells,
    edgeTravelSeconds: travelSeconds,
  } = input;
  const siteById = new Map(
    observation.sites.map((site) => [site.id, site] as const)
  );
  const projectById = new Map(
    observation.projects.map((project) => [project.siteId, project] as const)
  );
  const edgeById = new Map(
    observation.graph.edges.map((edge) => [edge.id, edge] as const)
  );
  const graph = reachabilityGraphFor(observation);

  const bridges: VillageBridgeView[] = [...input.bridges]
    .sort(
      (left, right) =>
        left.cell.z - right.cell.z || left.cell.x - right.cell.x
    )
    .map((bridge) => {
      const edge = edgeById.get(bridge.edgeId);
      const status = edge?.passable === true ? "open" : bridge.status;
      return {
        id: bridge.id,
        placementId: bridge.placementId,
        cells: bridge.cells.map((cell) => ({ x: cell.x, z: cell.z })),
        endpointCells: [
          { x: bridge.endpointCells[0].x, z: bridge.endpointCells[0].z },
          { x: bridge.endpointCells[1].x, z: bridge.endpointCells[1].z },
        ],
        yaw: bridge.yaw,
        span: bridge.span,
        variant: bridge.variant,
        visualAssetId: bridge.visualAssetId,
        status,
        open: status === "open",
      };
    });
  const bridgeOpen = bridges.every((bridge) => bridge.open);
  const connected = computeConnected(layout, graph);
  const graphView: VillageGraphView = {
    bridgeOpen,
    bridges,
    nodes: observation.graph.nodes.length,
    edges: observation.graph.edges.length,
    connected,
    summary: `${observation.graph.nodes.length} nodes · ${observation.graph.edges.length} edges · ${
      bridges.filter((bridge) => bridge.open).length
    }/${bridges.length} bridges open`,
  };

  const storeSite = layout.sites.find((site) => site.rule.type === "store");
  const storeNode = storeSite?.nodeIds[0];
  const reachableNodes = new Set<string>();
  if (storeNode) {
    for (const nodeId of villageReachableNodes(graph, storeNode)) {
      reachableNodes.add(nodeId);
    }
  }
  const workSites: VillageWorkSiteView[] = observation.sites.map((site) => {
    const cell =
      siteCells?.get(site.id) ??
      nodeCells.get(site.nodeIds[0] ?? "") ?? {
        x: 0,
        z: 0,
      };
    const passable = site.passable;
    const workerIds = site.workerId ? [site.workerId] : [];
    const produceUnreachable =
      site.rule.type === "produce" &&
      storeNode !== undefined &&
      !reachableNodes.has(site.nodeIds[0] ?? "");
    const project =
      site.rule.type === "project" ? projectById.get(site.id) : undefined;
    const waiting = produceUnreachable;
    return {
      id: site.id,
      kind: site.kind,
      label: site.label ?? `${site.kind[0]?.toUpperCase() ?? ""}${site.kind.slice(1)}`,
      cell: { x: cell.x, z: cell.z },
      active: Boolean(site.workerId),
      waiting,
      progress: ruleProgress(site),
      workerIds,
      blockedReason:
        site.rule.type === "project"
          ? null
          : passable === false
            ? "bridge closed"
            : produceUnreachable
              ? "route disconnected"
              : null,
      ...(project
        ? {
            selected: project.selected,
            demand: project.demand,
            demandThreshold: project.demandThreshold,
          }
        : {}),
    };
  });

  const markerBySiteId = new Map(
    (input.markers ?? []).map((marker) => [marker.siteId, marker] as const)
  );
  const compiledOpportunityBySite = new Map<
    string,
    | ResolvedCrossingOpportunity
    | ResolvedPlaceChangeOpportunity
    | VillageCompiledOpportunityInput
  >();
  for (const opportunity of [
    ...(input.opportunities ?? []),
    ...(input.placeChanges ?? []),
  ]) {
    if (compiledOpportunityBySite.has(opportunity.siteId)) continue;
    compiledOpportunityBySite.set(opportunity.siteId, opportunity);
  }
  const compiledOpportunities = [...compiledOpportunityBySite.values()];
  const opportunities: VillageOpportunityView[] = compiledOpportunities.flatMap(
    (opportunity) => {
      const record = opportunity as VillageCompiledOpportunityInput;
      const marker = markerBySiteId.get(opportunity.siteId);
      const project = projectById.get(opportunity.siteId);
      if (!project) return [];
      const crossingOpportunity =
        record.kind === "crossing" || record.kind === undefined;
      const cell = crossingOpportunity
        ? projectCell(opportunity)
        : finiteCell(marker?.cell) ?? projectCell(opportunity);
      if (!cell) return [];
      const progress = Math.max(
        0,
        Math.min(
          1,
          project.workSeconds > 0
            ? project.progressSeconds / project.workSeconds
            : 0
        )
      );
      const workerIds = project.workerId ? [project.workerId] : [];
      const endpoints = validEndpointPair(record.endpointCells);
      const markerKind =
        typeof marker?.kind === "string" && marker.kind.length > 0
          ? marker.kind
          : typeof record.markerKind === "string" &&
              record.markerKind.length > 0
            ? record.markerKind
            : undefined;
      const opportunityCells = rawOpportunityCells(record);
      const view: VillageOpportunityView = {
        kind: projectId(record.kind, project.kind || "project"),
        siteId: opportunity.siteId,
        placementId: projectId(
          record.placementId ?? marker?.placementId ?? undefined,
          opportunity.siteId
        ),
        edgeId:
          typeof record.edgeId === "string" && record.edgeId.length > 0
            ? record.edgeId
            : null,
        cell,
        ...(opportunityCells ? { cells: opportunityCells } : {}),
        ...(marker !== undefined || record.markerCell
          ? { markerCell: { x: cell.x, z: cell.z } }
          : {}),
        ...(markerKind !== undefined ? { markerKind } : {}),
        ...(typeof marker?.purpose === "string" && marker.purpose.length > 0
          ? { purpose: marker.purpose }
          : typeof record.purpose === "string" && record.purpose.length > 0
            ? { purpose: record.purpose }
            : {}),
        ...(typeof record.changeId === "string" && record.changeId.length > 0
          ? { changeId: record.changeId }
          : {}),
        ...(endpoints
          ? {
              endpointCells: [
                { x: endpoints[0].x, z: endpoints[0].z },
                { x: endpoints[1].x, z: endpoints[1].z },
              ],
            }
          : {}),
        ...(typeof record.yaw === "number" && Number.isFinite(record.yaw)
          ? { yaw: record.yaw }
          : {}),
        ...(typeof record.span === "number" && Number.isFinite(record.span)
          ? { span: record.span }
          : {}),
        ...(record.variant === "rope" || record.variant === "stone"
          ? { variant: record.variant }
          : {}),
        ...(typeof record.visualAssetId === "string"
          ? { visualAssetId: record.visualAssetId }
          : {}),
        label:
          typeof record.label === "string" && record.label.length > 0
            ? record.label
            : project.kind || "Project",
        inputs: { ...(record.inputs ?? project.inputs ?? {}) },
        workSeconds: project.workSeconds,
        demand: project.demand,
        demandThreshold: project.demandThreshold,
        selected: project.selected,
        selectedEventId: project.selectedEventId,
        progress,
        active: Boolean(project.workerId),
        workerIds,
        completed: project.completed > 0,
      };
      const extended = project as unknown as {
        readonly completion?: {
          readonly kind?: unknown;
          readonly edgeId?: unknown;
        } | null;
        readonly phase?: unknown;
        readonly proposerId?: unknown;
        readonly supporterIds?: unknown;
        readonly supporters?: unknown;
        readonly proposalEventId?: unknown;
        readonly supportedEventId?: unknown;
        readonly canceledEventId?: unknown;
      };
      if (typeof extended.completion?.kind === "string") {
        view.completionKind = extended.completion.kind;
      }
      if (typeof extended.phase === "string" && extended.phase.length > 0) {
        view.phase = extended.phase;
      }
      if (view.edgeId === null) {
        const completionEdgeId = extended.completion?.edgeId;
        if (
          typeof completionEdgeId === "string" &&
          completionEdgeId.length > 0
        ) {
          view.edgeId = completionEdgeId;
        }
      }
      if (
        typeof extended.proposerId === "string" &&
        extended.proposerId.length > 0
      ) {
        view.proposerId = extended.proposerId;
      } else if (extended.proposerId === null) {
        view.proposerId = null;
      }
      let supporterIds: string[] | null = null;
      if (Array.isArray(extended.supporters)) {
        supporterIds = extended.supporters.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const support = entry as { residentId?: unknown; role?: unknown };
          if (
            typeof support.residentId !== "string" ||
            support.residentId.length === 0
          ) {
            return [];
          }
          // The proposer is already carried by proposerId; support marks count
          // additional resident supporters, with legacy role-less entries kept.
          if (support.role === "proposer") return [];
          return [support.residentId];
        });
      } else if (Array.isArray(extended.supporterIds)) {
        supporterIds = extended.supporterIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0
        );
      }
      if (supporterIds !== null) {
        view.supporterIds = supporterIds;
        view.supporterCount = supporterIds.length;
      }
      for (const field of [
        "proposalEventId",
        "supportedEventId",
        "canceledEventId",
      ] as const) {
        const value = extended[field];
        if (typeof value === "string" && value.length > 0) {
          view[field] = value;
        } else if (value === null) {
          view[field] = null;
        }
      }
      return [view];
    }
  );

  const residents: VillageResidentView[] = observation.residents.map(
    (resident) => {
      const nodeCell = nodeCells.get(resident.nodeId) ?? { x: 0, z: 0 };
      let x = nodeCell.x;
      let z = nodeCell.z;
      let yaw = 0;
      let directionX = 0;
      let directionZ = 0;
      let onBridge = false;
      let travelLegRemainingSeconds: number | null = null;
      let travelLegDurationSeconds: number | null = null;
      let travelOriginX: number | undefined;
      let travelOriginZ: number | undefined;
      let travelTargetX: number | undefined;
      let travelTargetZ: number | undefined;
      if (resident.travel && resident.travel.path.length > 0) {
        const nextNodeId = resident.travel.path[0]!;
        const nextCell = nodeCells.get(nextNodeId);
        if (nextCell) {
          const legSeconds = villageTravelLegDurationSeconds(
            layout.graph,
            resident.travel.edgeIds[0],
            travelSeconds,
            observation
          );
          travelLegRemainingSeconds = resident.travel.legRemainingSeconds;
          travelLegDurationSeconds = legSeconds;
          travelOriginX = nodeCell.x;
          travelOriginZ = nodeCell.z;
          travelTargetX = nextCell.x;
          travelTargetZ = nextCell.z;
          const ratio = Math.max(
            0,
            Math.min(
              1,
              1 - resident.travel.legRemainingSeconds / legSeconds
            )
          );
          x = nodeCell.x + (nextCell.x - nodeCell.x) * ratio;
          z = nodeCell.z + (nextCell.z - nodeCell.z) * ratio;
          const dx = nextCell.x - nodeCell.x;
          const dz = nextCell.z - nodeCell.z;
          const length = Math.hypot(dx, dz);
          if (length > 1e-6) {
            directionX = dx / length;
            directionZ = dz / length;
            yaw = Math.atan2(dx, dz);
          }
          onBridge = isBridgeEdge(layout, resident.travel.edgeIds[0]);
        }
      }

      const task: VillageResidentTask = resident.task;
      const rawTask = task as unknown as {
        readonly kind?: unknown;
        readonly phase?: unknown;
        readonly action?: unknown;
        readonly workAction?: unknown;
        readonly siteId?: unknown;
        readonly storeId?: unknown;
        readonly gardenId?: unknown;
        readonly targetSiteId?: unknown;
        readonly targetId?: unknown;
        readonly channelId?: unknown;
        readonly progress?: unknown;
        readonly watering?: unknown;
        readonly water?: unknown;
        readonly load?: unknown;
        readonly item?: unknown;
        readonly waterLoad?: unknown;
        readonly waterSourceNodeId?: unknown;
      };
      const rawTaskKind =
        typeof rawTask.kind === "string" ? rawTask.kind : undefined;
      const rawTaskPhase =
        typeof rawTask.phase === "string" ? rawTask.phase : undefined;
      const rawTaskAction =
        typeof rawTask.action === "string"
          ? rawTask.action
          : typeof rawTask.workAction === "string"
            ? rawTask.workAction
            : undefined;
      const rawTaskSiteId = [
        rawTask.siteId,
        rawTask.gardenId,
        rawTask.targetSiteId,
        rawTask.targetId,
        rawTask.storeId,
        rawTask.channelId,
      ].find(
        (value): value is string =>
          typeof value === "string" && value.length > 0
      );
      const carriedWater = cargoHasWater(resident.carried);
      const waterLoad =
        typeof rawTask.waterLoad === "number" &&
        Number.isFinite(rawTask.waterLoad) &&
        rawTask.waterLoad > 0
          ? rawTask.waterLoad
          : 0;
      const waterSourceNodeId =
        typeof rawTask.waterSourceNodeId === "string" &&
        rawTask.waterSourceNodeId.length > 0
          ? rawTask.waterSourceNodeId
          : null;
      const explicitWaterTask =
        (rawTaskKind === "work" &&
          (rawTaskPhase === "to_water" ||
            waterLoad > 0 ||
            (rawTaskPhase === "to_site" && waterSourceNodeId !== null))) ||
        rawTask.watering === true ||
        rawTask.water === true ||
        rawTask.load === "water" ||
        rawTask.item === "water";
      const carryingWater = carriedWater || waterLoad > 0;
      const watering = explicitWaterTask || carryingWater;
      const wateringStance =
        explicitWaterTask &&
        resident.activity !== "transit" &&
        (rawTaskPhase === "to_water" ||
          (rawTaskPhase === "to_site" && waterLoad > 0));
      let workSiteId: string | null = null;
      let workAction: string | null = null;
      let workProgress: number | null = null;
      let siteKind: string | null = null;

      if (task.kind === "work") {
        const site = siteById.get(task.siteId);
        siteKind = site?.kind ?? null;
        workSiteId = task.siteId;
        workAction = explicitWaterTask ? "water" : siteKind;
        workProgress =
          task.phase === "awaiting_handoff" || !site
            ? null
            : ruleProgress(site);
      } else if (task.kind === "handoff") {
        workSiteId = task.siteId;
        const site = siteById.get(task.siteId);
        siteKind = site?.kind ?? null;
        workAction = "handoff";
      } else if (task.kind === "deliver") {
        workSiteId = task.storeId;
        const site = siteById.get(task.storeId);
        siteKind = site?.kind ?? "store";
        workAction = "deliver";
      } else if (task.kind === "eat") {
        const site = siteById.get(task.storeId);
        siteKind = site?.kind ?? "store";
      } else if (explicitWaterTask) {
        workSiteId = rawTaskSiteId ?? null;
        const site = workSiteId ? siteById.get(workSiteId) : undefined;
        siteKind = site?.kind ?? null;
        workAction = "water";
        workProgress = site
          ? ruleProgress(site)
          : typeof rawTask.progress === "number" &&
              Number.isFinite(rawTask.progress)
            ? Math.max(0, Math.min(1, rawTask.progress))
            : null;
      }
      if (explicitWaterTask) {
        if (workSiteId === null && rawTaskSiteId) workSiteId = rawTaskSiteId;
        if (workAction === null || workAction === siteKind) {
          workAction = "water";
        }
        if (siteKind === null && workSiteId) {
          siteKind = siteById.get(workSiteId)?.kind ?? null;
        }
        if (workProgress === null && workSiteId) {
          const site = siteById.get(workSiteId);
          if (site) workProgress = ruleProgress(site);
        }
      }
      const wateringSiteId = watering ? workSiteId ?? rawTaskSiteId ?? null : null;
      const pailPose: VillageResidentView["pailPose"] = watering
        ? wateringStance
          ? "pour"
          : carryingWater ||
              resident.activity === "transit" ||
              resident.activity === "waiting"
            ? "carry"
            : null
        : null;
      const waiting = resident.activity === "waiting";
      const harvesting =
        resident.activity === "working" &&
        isVillageHarvestSiteKind(siteKind);
      const socializing =
        resident.emergentAction?.actionKind === "socialize" ||
        resident.emergentAction?.actionKind === "warm";
      const gesture = gestureForResident(
        resident,
        siteKind,
        wateringStance
      );

      const carried = resident.carried;
      const cargoAmount = cargoTotal(carried);
      const activity = resident.activity;
      const reaction = resident.reaction;
      return {
        id: resident.id,
        name: resident.name,
        species: villageSpeciesForResident(
          resident.id,
          (resident as VillageResidentObservation & { species?: unknown })
            .species
        ),
        x,
        z,
        yaw,
        directionX,
        directionZ,
        moving: Boolean(resident.travel),
        activity,
        occupancy: {
          purpose: resident.occupancy.purpose,
          nodeId: resident.occupancy.nodeId,
          present: resident.occupancy.present,
          isHome: resident.occupancy.isHome,
        },
        cargo: cargoRigLoad(carried),
        cargoLabel: cargoLabelFor(carried),
        cargoAmount,
        workSiteId,
        workAction,
        workProgress,
        harvesting,
        socializing,
        gesture,
        onBridge,
        ...(travelLegRemainingSeconds !== null
          ? { travelLegRemainingSeconds, travelLegDurationSeconds }
          : {}),
        ...(travelOriginX !== undefined
          ? {
              travelOriginX,
              travelOriginZ,
              travelTargetX,
              travelTargetZ,
            }
          : {}),
        waiting,
        ...(rawTaskKind !== undefined ? { taskKind: rawTaskKind } : {}),
        ...(rawTaskPhase !== undefined ? { taskPhase: rawTaskPhase } : {}),
        watering,
        wateringSiteId,
        carryingWater,
        waterLoad,
        waterSourceNodeId,
        pailPose,
        ...(resident.drives !== undefined
          ? { drives: resident.drives }
          : {}),
        ...(resident.skills !== undefined
          ? { skills: resident.skills }
          : {}),
        ...(reaction !== undefined ? { reaction } : {}),
        ...(resident.lastDecisionTrace !== undefined
          ? { lastDecisionTrace: resident.lastDecisionTrace }
          : {}),
      };
    }
  );

  const carried = observation.totals.carried;
  const committed = observation.totals.committed;
  const ledger = observation.ledger;
  const cargoView: VillageCargoView = {
    carried: cargoTotal(carried),
    waiting: cargoTotal(committed),
    delivered: cargoTotal(ledger.delivered),
    spoiled: cargoTotal(ledger.lost),
  };
  const production: Record<string, number> = {};
  for (const [item, quantity] of Object.entries(ledger.produced)) {
    production[item] = quantity;
    production[`produced_${item}`] = quantity;
  }
  for (const [item, quantity] of Object.entries(ledger.delivered)) {
    production[`delivered_${item}`] = quantity;
  }
  for (const [item, quantity] of Object.entries(ledger.consumed)) {
    production[`consumed_${item}`] = quantity;
  }
  for (const [item, quantity] of Object.entries(ledger.lost)) {
    production[`lost_${item}`] = quantity;
  }

  const landHistory = projectLandHistory(
    observation,
    input,
    layout,
    nodeCells
  );
  const homeSites = layout.sites.filter((site) => site.rule.type === "home");
  const homeNodeIds = new Set(homeSites.flatMap((site) => site.nodeIds));
  const housingCapacity = villageHousingCapacity(layout.sites);
  const housingCensus = Math.max(
    observation.residents.length,
    observation.population?.census ?? 0
  );
  const unhoused = observation.residents.some(
    (resident) => !homeNodeIds.has(resident.homeNodeId)
  );
  const housing = {
    census: housingCensus,
    capacity: housingCapacity,
    pressure:
      homeSites.length > 0 &&
      observation.residents.length > 0 &&
      (unhoused ||
        housingCensus + VILLAGE_HOUSING_LOOKAHEAD >= housingCapacity),
  };

  return {
    timeSeconds: observation.elapsedSeconds,
    seed: observation.seed,
    graph: graphView,
    residents,
    workSites,
    opportunities,
    cargo: cargoView,
    production,
    deliveries: cargoView.delivered,
    landHistory,
    housing,
    core: {
      ...observation,
      events: observation.events.slice(-80),
    },
  };
}

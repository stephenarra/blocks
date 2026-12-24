/**
 * Renderer-facing, simulation-agnostic view of the live `/village` village
 * settlement.
 *
 * The core village module owns all simulation outcomes (resident movement,
 * work, cargo, production, graph connectivity). The web runtime adapts the
 * authoritative editable island place into the core graph and normalizes core
 * observation into these plain renderer structs. The Three.js scene reads this
 * view and never advances work, credits cargo, or edits production counters.
 */

import type {
  VillageDecisionTrace,
  VillageDrives,
  VillageReactionState,
  VillageResidentActivity,
} from "@blocks/core";

import type { VillageLayoutId } from "./layouts";
import type { CritterGesture } from "./critters/critterWorkshop";
import type { CritterLoad, CritterSpecies } from "./critters/critters";
import type { TerrainCell, VillageWorldState } from "./world";
import type {
  PlacementError,
  ResolvedBridgePlacement,
  ResolvedPlacement,
  ResolvedVillageEnvironment,
  ResolvedStructurePlacement,
} from "./environment";
import type {
  BridgeVariant,
  VillagePlacementKind,
  StructurePlacementKind,
} from "./placements";

export interface VillageCell {
  x: number;
  z: number;
}

export type VillagePlayerStructureTool =
  | "cottage"
  | "garden"
  | "store"
  | "dock"
  | "workshop"
  | "bakery"
  | "boathouse"
  | "mill"
  | "smokehouse"
  | "kiln";

export const VILLAGE_PLAYER_STRUCTURE_TOOLS: readonly VillagePlayerStructureTool[] =
  [
    "cottage",
    "garden",
    "store",
    "dock",
    "workshop",
    "bakery",
    "boathouse",
    "mill",
    "smokehouse",
    "kiln",
  ];

export function isVillagePlayerStructureTool(
  tool: VillageTool
): tool is VillagePlayerStructureTool {
  return (VILLAGE_PLAYER_STRUCTURE_TOOLS as readonly string[]).includes(tool);
}

export type VillageTool =
  | "look"
  | VillagePlayerStructureTool
  | "road"
  | "wall"
  | "crossing"
  | "meadow"
  | "hill"
  | "water"
  | "clear";

export type VillagePaintKind = "meadow" | "hill" | "water";

export type VillageSimSpeed = 0 | 1 | 2 | 4;

export const VILLAGE_SIM_SPEEDS: readonly VillageSimSpeed[] = [0, 1, 2, 4];

export function isVillageSimSpeed(value: unknown): value is VillageSimSpeed {
  return value === 0 || value === 1 || value === 2 || value === 4;
}

export interface VillageBridgeView {
  id: string;
  placementId: string;
  cells: VillageCell[];
  endpointCells: [VillageCell, VillageCell];
  yaw: number;
  span: number;
  variant: BridgeVariant;
  visualAssetId: string;
  status: "open" | "damaged";
  open: boolean;
}

export interface VillageGraphView {
  /** True when every bridge placement in this environment is open. */
  bridgeOpen: boolean;
  bridges: VillageBridgeView[];
  nodes: number;
  edges: number;
  connected: boolean;
  /** Optional stable summary from the compiled graph. */
  summary: string;
}

export interface VillageBridgePreview {
  cell: VillageCell;
  variant: BridgeVariant;
  endpoints: readonly [VillageCell, VillageCell] | null;
  placement: ResolvedBridgePlacement | null;
  errors: readonly PlacementError[];
}

export interface VillageStructurePreview {
  kind: StructurePlacementKind;
  cell: VillageCell;
  placement: ResolvedStructurePlacement | null;
  approach: VillageCell | null;
  facing: number | null;
  errors: readonly PlacementError[];
}

export interface VillagePlacementPreview {
  kind: VillagePlacementKind;
  cell: VillageCell;
  placement: ResolvedPlacement | null;
  errors: readonly PlacementError[];
  variant?: BridgeVariant;
  endpoints?: readonly [VillageCell, VillageCell] | null;
  approach?: VillageCell | null;
  facing?: number | null;
}

export interface VillageResidentOccupancyView {
  /** Why the resident occupies (or is traveling toward) this node. */
  purpose: "work" | "service" | "rest";
  nodeId: string;
  /** True once the resident is grounded at nodeId; false while in transit. */
  present: boolean;
  /** True when nodeId is the resident's existing home node. */
  isHome: boolean;
}

export interface VillageResidentView {
  id: string;
  name: string;
  species: CritterSpecies;
  /** Continuous grid-space position (0..size-1). */
  x: number;
  z: number;
  yaw: number;
  /** Normalized travel direction while moving; zero while stationary. */
  directionX: number;
  directionZ: number;
  moving: boolean;
  /** Authoritative core activity: working, transit, resting or waiting. */
  activity: VillageResidentActivity;
  /** Authoritative core occupancy purpose/node/presence/home flag. */
  occupancy: VillageResidentOccupancyView;
  /** Carried load in rig terms (none/bread/timber/lantern). */
  cargo: CritterLoad;
  /** Raw core cargo label (fish, carrot, crate, ...) for HUD/inspection. */
  cargoLabel: string;
  cargoAmount: number;
  workSiteId: string | null;
  workAction: string | null;
  workProgress: number | null;
  /** True while core activity is working a produce/harvest site. */
  harvesting?: boolean;
  /** True while core emergentAction is socializing or warming at a hearth/inn. */
  socializing?: boolean;
  gesture: CritterGesture;
  onBridge: boolean;
  /** Remaining sim seconds on the current travel leg (for presentation extrapolation). */
  travelLegRemainingSeconds?: number | null;
  /** Total sim seconds for the current leg (matches core edge duration). */
  travelLegDurationSeconds?: number | null;
  /** Grid origin of the active travel leg. */
  travelOriginX?: number;
  travelOriginZ?: number;
  /** Next node along the active travel leg. */
  travelTargetX?: number;
  travelTargetZ?: number;
  /** True when core explicitly marks the resident waiting on a claim/service. */
  waiting: boolean;
  /** Raw core task discriminant when exposed (`work`, `deliver`, `water`, ...). */
  taskKind?: string;
  /** Raw core task phase when exposed. */
  taskPhase?: string;
  /** True for explicit irrigation watering trips/work (not inferred from idle). */
  watering?: boolean;
  /** Garden/site the watering trip is serving when core names one. */
  wateringSiteId?: string | null;
  /** True while carrying water/pail cargo for an explicit watering trip. */
  carryingWater?: boolean;
  /** Task-local water load when core exposes a watering return leg. */
  waterLoad?: number;
  /** Chosen water source node for the current watering trip, when exposed. */
  waterSourceNodeId?: string | null;
  /** Pail prop pose while carrying versus stooping to pour. */
  pailPose?: "carry" | "pour" | null;
  /** Resident utility-AI drives when the emergent layer is enabled. */
  drives?: VillageDrives;
  /** Resident skills when the emergent layer is enabled. */
  skills?: Readonly<Record<string, number>>;
  /** Active presentation-facing reaction beat when emergent is enabled. */
  reaction?: VillageReactionState | null;
  /** Most recent utility-AI decision trace for inspection when emergent. */
  lastDecisionTrace?: VillageDecisionTrace | null;
}

export type VillageTrailTier = "trampled" | "footpath" | "lane";

export interface VillageTrailView {
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  /** Authoritative edge endpoints resolved through compiled node cells. */
  from: VillageCell;
  to: VillageCell;
  /** Clamped observed wear value from core history (levels 0..4). */
  wear: number;
  /** Normalized 0..1 wear used for tier/fade approximation. */
  wearNormalized?: number;
  passages: number;
  tier: VillageTrailTier;
  /** Approximate opacity factor 0..1 derived from wear (no per-cell grid needed). */
  fade: number;
  /** Approximate ribbon width factor 0.5..1 derived from wear. */
  width: number;
}

export interface VillageFallowView {
  siteId: string;
  cell: VillageCell;
}

export interface VillageLandHistoryView {
  trails: VillageTrailView[];
  fallowSiteIds: string[];
  /** Resolved fallow site markers; unresolved IDs stay only in fallowSiteIds. */
  fallow: VillageFallowView[];
}

export type VillageChannelWaterState = "wet" | "dry";

export interface VillageChannelView {
  placementId: string;
  cells: VillageCell[];
  /** Authoritative wet/dry state resolved by the place/irrigation resolver. */
  waterState: VillageChannelWaterState;
  wet: boolean;
  /** True when the resolver reports the channel blocked/dry. */
  blocked: boolean;
  inletCell: VillageCell | null;
}

export interface VillageChannelWorkView {
  siteId: string;
  cells: VillageCell[];
  active: boolean;
  progress: number;
  workerIds: string[];
}

export interface VillageWorkSiteView {
  id: string;
  kind: string;
  label: string;
  cell: VillageCell;
  active: boolean;
  waiting: boolean;
  progress: number;
  workerIds: string[];
  blockedReason: string | null;
  /** Project-only selection/demand state from the core observation. */
  selected?: boolean;
  demand?: number;
  demandThreshold?: number;
}

/**
 * Renderer-facing view of a compiled, unbuilt project opportunity. Crossing
 * opportunities carry bridge geometry; ecosystem road/wall proposals carry
 * their authoritative marker cell/kind plus resident proposal metadata from
 * core. Completed/canceled projects disappear from the compiled set or report
 * `completed`, so presentation never invents a continuing mark.
 */
export interface VillageOpportunityView {
  kind: string;
  siteId: string;
  placementId: string | null;
  edgeId: string | null;
  /** Authoritative work-site / marker cell from the compiled opportunity. */
  cell: VillageCell;
  /** Full planned footprint/channel cells when the compiled plan exposes them. */
  cells?: VillageCell[];
  markerCell?: VillageCell;
  markerKind?: string;
  endpointCells?: [VillageCell, VillageCell];
  yaw?: number;
  span?: number;
  variant?: BridgeVariant;
  visualAssetId?: string | null;
  label: string;
  inputs: Record<string, number>;
  workSeconds: number;
  demand: number;
  demandThreshold: number;
  selected: boolean;
  selectedEventId: string | null;
  progress: number;
  active: boolean;
  workerIds: string[];
  completed: boolean;
  /** Typed core completion kind (`open_edge`, `bridge_open`, `place_change`). */
  completionKind?: string;
  /** Core project phase when exposed (`gathering|proposed|supported|selected|cancelled`). */
  phase?: string;
  /** Compiled marker purpose from the shared resolver (for example `project:road`). */
  purpose?: string;
  /** Stable environment change identifier for `place_change` completions. */
  changeId?: string;
  /** Actual resident proposal/claim metadata when core exposes it. */
  proposerId?: string | null;
  supporterIds?: string[];
  supporterCount?: number;
  proposalEventId?: string | null;
  supportedEventId?: string | null;
  canceledEventId?: string | null;
}

export interface VillageCargoView {
  carried: number;
  waiting: number;
  delivered: number;
  spoiled: number;
}

export interface VillageHousingView {
  census: number;
  capacity: number;
  /** True while census growth or an unhoused resident needs more homes. */
  pressure: boolean;
}

export interface VillageObservationView {
  timeSeconds: number;
  seed: number;
  graph: VillageGraphView;
  residents: VillageResidentView[];
  workSites: VillageWorkSiteView[];
  opportunities: VillageOpportunityView[];
  cargo: VillageCargoView;
  production: Record<string, number>;
  deliveries: number;
  /** Authoritative durable land history (desire trails + fallow beds). */
  landHistory: VillageLandHistoryView;
  /** Projected census/housing pressure from the core observation. */
  housing?: VillageHousingView;
  /** Raw JSON-safe core observation for the live inspect surface. */
  core: unknown;
}

export interface VillageRuntime {
  getLayout(): VillageLayoutId;
  getEcosystemEnabled?(): boolean;
  getLandscapeEnabled?(): boolean;
  getEmergentEnabled?(): boolean;
  getWorld(): {
    inBounds(x: number, z: number): boolean;
    getTerrain(x: number, z: number): TerrainCell | undefined;
    getHeight(x: number, z: number): number;
    getState(): VillageWorldState;
    undo(): boolean;
    redo(): boolean;
    canUndo(): boolean;
    canRedo(): boolean;
  };
  getWorldState(): VillageWorldState;
  /** Latest resolved village environment (shared graph/scene geometry). */
  getEnvironment(): ResolvedVillageEnvironment;
  getObservation(): VillageObservationView;
  /** Monotonic counter bumped whenever core observation changes (sync steps or worker). */
  getSimulationObservationEpoch?(): number;
  /** True while a batched sim-worker step has not finished yet. */
  isSimWorkerStepInFlight?(): boolean;
  /** Elapsed sim seconds including fractional time until the next fixed step. */
  getSimulationDisplaySeconds?(): number;
  /** Advance the core simulation by real elapsed seconds on its fixed clock. */
  advance(dtSeconds: number): void;
  /** Unified headless preview for typed Cottage/Garden/Store/Crossing placement. */
  previewPlacement(
    kind: VillagePlacementKind,
    cell: VillageCell,
    options?: { variant?: BridgeVariant; endpoints?: readonly [VillageCell, VillageCell] }
  ): VillagePlacementPreview;
  /** Preview a candidate explicit bridge placement with shared validation. */
  previewBridge(
    cell: VillageCell,
    options?: { variant?: BridgeVariant; endpoints?: readonly [VillageCell, VillageCell] }
  ): VillageBridgePreview;
  /** Preview a candidate typed structure placement (Cottage/Garden/Store). */
  previewStructure(
    kind: StructurePlacementKind,
    cell: VillageCell
  ): VillageStructurePreview;
  /** Commit any validated explicit placement through the same headless path. */
  placePlacement(
    kind: VillagePlacementKind,
    cell: VillageCell,
    options?: { variant?: BridgeVariant; endpoints?: readonly [VillageCell, VillageCell] }
  ): boolean;
  /** Commit a validated explicit bridge placement (editor commit). */
  placeBridge(
    cell: VillageCell,
    options?: { variant?: BridgeVariant; endpoints?: readonly [VillageCell, VillageCell] }
  ): boolean;
  /** Commit a validated intentional typed structure placement. */
  placeStructure(kind: StructurePlacementKind, cell: VillageCell): boolean;
  /** Generic editable place actions; never create/damage a bridge placement. */
  placeAt(x: number, z: number): boolean;
  eraseAt(x: number, z: number): boolean;
  /** Paint the editable terrain with existing world Land/Water semantics. */
  paintTerrainAt(x: number, z: number, kind: VillagePaintKind): boolean;
  /** Explicit damage keeps the crossing identity + repair site. */
  damageBridgeAt(x: number, z: number): boolean;
  damageBridge(cell: VillageCell): boolean;
  /** Permanently remove a placement and its repair site (distinct from damage). */
  demolishBridgeAt(x: number, z: number): boolean;
  demolishAt(x: number, z: number): boolean;
  demolishBridge(cell: VillageCell): boolean;
  /** Permanently remove an explicit typed structure placement. */
  demolishStructureAt(x: number, z: number): boolean;
  demolishStructure(cell: VillageCell): boolean;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Persist the isolated village place + replay timeline. */
  persist(): void;
  dispose(options?: { persist?: boolean }): void;
}

export interface VillageRenderResident {
  id: string;
  name: string;
  species: CritterSpecies;
  gridX: number;
  gridZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  moving: boolean;
  activity: VillageResidentActivity;
  occupancy: VillageResidentOccupancyView;
  cargo: CritterLoad;
  cargoLabel: string;
  cargoAmount: number;
  gesture: CritterGesture;
  workSiteId: string | null;
  workAction: string | null;
  workProgress: number | null;
  onBridge: boolean;
  waiting: boolean;
  visible: boolean;
}

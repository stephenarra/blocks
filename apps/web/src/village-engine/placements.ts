/**
 * Explicit village placements and authored placement definitions.
 *
 * A structure or crossing exists because an authored placement record exists,
 * never because terrain/height adjacency was auto-classified. Each placement
 * stores its footprint, explicit access/orientation or endpoints, and style
 * variant. The shared environment resolver in `environment.ts`
 * validates these records and produces the single graph/scene geometry both
 * consume.
 *
 * Pure data + pure helpers only: no DOM, Three.js, core or map imports.
 */

export interface GridCell {
  readonly x: number;
  readonly z: number;
}

export type BridgeVariant = "rope" | "stone";

export type BridgePlacementStatus = "open" | "damaged";

export interface BridgePlacement {
  readonly id: string;
  readonly kind: "bridge";
  /** Deck cells covered by the span. One cell in this slice. */
  readonly cells: readonly GridCell[];
  /** Explicit walkable bank cells the span connects. Never inferred later. */
  readonly endpoints: readonly [GridCell, GridCell];
  readonly variant: BridgeVariant;
  readonly status: BridgePlacementStatus;
}

/** Intentional typed structures placed by the player or materialized by data. */
export type StructurePlacementKind =
  | "cottage"
  | "garden"
  | "store"
  | "dock"
  | "road"
  | "wall"
  | "workshop"
  | "bakery"
  | "boathouse"
  | "mill"
  | "smokehouse"
  | "kiln";

export type VillageHousingUpgrade = "lodge" | "inn";

/** Trade building ladder: 1 stand, 2 brick-and-mortar, 3 chimney/shopfront. */
export type VillageTradeTier = 1 | 2 | 3;
export const VILLAGE_TRADE_TIERS: readonly VillageTradeTier[] = [1, 2, 3];
export const DEFAULT_TRADE_TIER: VillageTradeTier = 2;

export type VillagePlacementKind =
  | StructurePlacementKind
  | "bridge"
  | "channel";

export interface StructurePlacement {
  readonly id: string;
  readonly kind: StructurePlacementKind;
  /** Occupied structure footprint cell (one cell in this slice). */
  readonly cells: readonly GridCell[];
  /** Explicit walkable access cell this structure faces and anchors to. */
  readonly approach: GridCell;
  /** Cardinal facing angle in radians (0=+X, PI/2=+Z, PI=-X, -PI/2=-Z). */
  readonly facing: number;
  /**
   * Optional stable replacement metadata: the old garden site replaced by a
   * closer water-adjacent garden. The old site remains producing until
   * observation marks it eligible to fallow.
   */
  readonly replacesSiteId?: string;
  /** Shared-housing upgrade applied to an existing cottage. */
  readonly upgrade?: VillageHousingUpgrade;
  /** Trade building tier; omitted means the complete brick-and-mortar tier (2). */
  readonly tradeTier?: VillageTradeTier;
}

/**
 * Narrow irrigation channel carved as a walkable land strip. The
 * ordered cells run from the inlet bank (orthogonally adjacent to `sourceCell`
 * water) to the outlet bank (orthogonally adjacent to the target garden bed).
 * The channel never blocks the walkable graph; a dry/blocked/deleted inlet
 * simply stops irrigating the target garden.
 */
export interface ChannelPlacement {
  readonly id: string;
  readonly kind: "channel";
  /** Ordered walkable strip cells from inlet bank to target bed outlet. */
  readonly cells: readonly GridCell[];
  /** Stable target garden site identity (for example `garden:7,6`). */
  readonly targetSiteId: string;
  /** Adjacent water inlet cell feeding the first strip cell. */
  readonly sourceCell: GridCell;
}

/** Candidate shape accepted by preview/commit before derived fields exist. */
export interface StructurePlacementDraft {
  readonly id?: string;
  readonly kind: StructurePlacementKind;
  readonly cells?: readonly GridCell[];
  readonly cell?: GridCell;
  readonly approach?: GridCell;
  readonly facing?: number;
  readonly replacesSiteId?: string;
}

export type VillagePlacement =
  | BridgePlacement
  | StructurePlacement
  | ChannelPlacement;

export type VillagePlacementInput =
  | BridgePlacement
  | StructurePlacementDraft
  | ChannelPlacement;

export interface BridgeDefinition {
  readonly variant: BridgeVariant;
  /** Web presentation key selecting the live bridge asset family. */
  readonly visualAssetId: string;
  /** Default typed repair rule fields materialized into the layout. */
  readonly defaultWorkSeconds: number;
  readonly defaultInputs: Readonly<Record<string, number>>;
  readonly label: string;
}

export type StructureBuildingKind =
  | "cottage"
  | "tower"
  | "dock"
  | "workshop"
  | "bakery"
  | "boathouse"
  | "mill"
  | "smokehouse"
  | "kiln";

export interface StructureDefinition {
  readonly kind: StructurePlacementKind;
  readonly label: string;
  /** Presentation building kind materialized from the explicit placement. */
  readonly buildingKind: StructureBuildingKind | null;
  readonly footprintHeight: number;
  /** Stable presentation asset identity resolved by the shared resolver. */
  readonly visualAssetId: string;
}

/**
 * Placement definitions are content data. Core only ever receives the
 * resolved typed repair rule / structure coordinates; it never sees a variant
 * or visual asset key.
 */
export const VILLAGE_BRIDGE_DEFINITIONS: Readonly<
  Record<BridgeVariant, BridgeDefinition>
> = Object.freeze({
  rope: Object.freeze({
    variant: "rope",
    visualAssetId: "bridge-rope",
    defaultWorkSeconds: 6,
    defaultInputs: Object.freeze({ materials: 1 }),
    label: "Rope bridge",
  }),
  stone: Object.freeze({
    variant: "stone",
    visualAssetId: "bridge-stone",
    defaultWorkSeconds: 8,
    defaultInputs: Object.freeze({ materials: 1 }),
    label: "Stone bridge",
  }),
});

export const VILLAGE_STRUCTURE_DEFINITIONS: Readonly<
  Record<StructurePlacementKind, StructureDefinition>
> = Object.freeze({
  cottage: Object.freeze({
    kind: "cottage",
    label: "Cottage",
    buildingKind: "cottage",
    footprintHeight: 1,
    visualAssetId: "structure-cottage",
  }),
  garden: Object.freeze({
    kind: "garden",
    label: "Garden plot",
    buildingKind: null,
    footprintHeight: 0,
    visualAssetId: "structure-garden",
  }),
  store: Object.freeze({
    kind: "store",
    label: "Storehouse",
    buildingKind: "tower",
    footprintHeight: 2,
    visualAssetId: "structure-storehouse",
  }),
  dock: Object.freeze({
    kind: "dock",
    label: "Dock",
    buildingKind: "dock",
    footprintHeight: 1,
    visualAssetId: "structure-fishing",
  }),
  road: Object.freeze({
    kind: "road",
    label: "Road",
    buildingKind: null,
    footprintHeight: 0,
    visualAssetId: "surface-road",
  }),
  wall: Object.freeze({
    kind: "wall",
    label: "Wall",
    buildingKind: null,
    footprintHeight: 1,
    visualAssetId: "boundary-wall",
  }),
  workshop: Object.freeze({
    kind: "workshop",
    label: "Workshop",
    buildingKind: "workshop",
    footprintHeight: 1,
    visualAssetId: "structure-workshop",
  }),
  bakery: Object.freeze({
    kind: "bakery",
    label: "Bakery",
    buildingKind: "bakery",
    footprintHeight: 1,
    visualAssetId: "structure-bakery",
  }),
  boathouse: Object.freeze({
    kind: "boathouse",
    label: "Boathouse",
    buildingKind: "boathouse",
    footprintHeight: 1,
    visualAssetId: "structure-boathouse",
  }),
  mill: Object.freeze({
    kind: "mill",
    label: "Mill",
    buildingKind: "mill",
    footprintHeight: 1,
    visualAssetId: "structure-mill",
  }),
  smokehouse: Object.freeze({
    kind: "smokehouse",
    label: "Smokehouse",
    buildingKind: "smokehouse",
    footprintHeight: 1,
    visualAssetId: "structure-smokehouse",
  }),
  kiln: Object.freeze({
    kind: "kiln",
    label: "Kiln",
    buildingKind: "kiln",
    footprintHeight: 1,
    visualAssetId: "structure-kiln",
  }),
});

/**
 * Placement definition content for the narrow walkable irrigation channel.
 * The visual runner draws resolved channel placements from this shape:
 * ordered `cells` (inlet bank -> garden outlet), `sourceCell`/`inletCell`
 * water inlet, and wet/dry state from the resolver.
 */
export const VILLAGE_CHANNEL_DEFINITION = Object.freeze({
  kind: "channel" as const,
  label: "Irrigation channel",
  visualAssetId: "channel-irrigation",
  maxCells: 4,
});

export const VILLAGE_BRIDGE_VARIANTS: readonly BridgeVariant[] = [
  "rope",
  "stone",
];

export const VILLAGE_STRUCTURE_KINDS: readonly StructurePlacementKind[] = [
  "cottage",
  "garden",
  "store",
  "dock",
  "road",
  "wall",
  "workshop",
  "bakery",
  "boathouse",
  "mill",
  "smokehouse",
  "kiln",
];

export const TRADE_STRUCTURE_KINDS: readonly StructurePlacementKind[] = [
  "workshop",
  "bakery",
  "boathouse",
  "mill",
  "smokehouse",
  "kiln",
];

export function isTradeStructureKind(
  kind: StructurePlacementKind
): boolean {
  return TRADE_STRUCTURE_KINDS.includes(kind);
}

/** Spectator-facing label for a trade building at its ladder tier. */
export function structureTradeTierLabel(
  kind: StructurePlacementKind,
  tier: VillageTradeTier
): string {
  if (kind === "bakery") {
    if (tier === 1) return "Bread stand";
    if (tier === 3) return "Food shop";
  }
  return VILLAGE_STRUCTURE_DEFINITIONS[kind].label;
}

/** Project label for the next trade building tier. */
export function structureTradeUpgradeLabel(
  kind: StructurePlacementKind,
  tier: VillageTradeTier
): string {
  if (kind === "bakery") {
    if (tier === 2) return "Brick-and-mortar bakery";
    if (tier === 3) return "Chimney and shopfront";
  }
  return `${VILLAGE_STRUCTURE_DEFINITIONS[kind].label} upgrade`;
}

export function isBridgeVariant(value: unknown): value is BridgeVariant {
  return value === "rope" || value === "stone";
}

export function isStructurePlacementKind(
  value: unknown
): value is StructurePlacementKind {
  return (
    value === "cottage" ||
    value === "garden" ||
    value === "store" ||
    value === "dock" ||
    value === "road" ||
    value === "wall" ||
    value === "workshop" ||
    value === "bakery" ||
    value === "boathouse" ||
    value === "mill" ||
    value === "smokehouse" ||
    value === "kiln"
  );
}

export function isVillageHousingUpgrade(
  value: unknown
): value is VillageHousingUpgrade {
  return value === "lodge" || value === "inn";
}

export function isVillageTradeTier(value: unknown): value is VillageTradeTier {
  return value === 1 || value === 2 || value === 3;
}

export function isVillagePlacementKind(
  value: unknown
): value is VillagePlacementKind {
  return (
    value === "bridge" ||
    value === "channel" ||
    isStructurePlacementKind(value)
  );
}

export function bridgeDefinitionFor(
  variant: BridgeVariant
): BridgeDefinition {
  return VILLAGE_BRIDGE_DEFINITIONS[variant];
}

export function structureDefinitionFor(
  kind: StructurePlacementKind
): StructureDefinition {
  return VILLAGE_STRUCTURE_DEFINITIONS[kind];
}

export function cellKey(cell: GridCell): string {
  return `${cell.x},${cell.z}`;
}

export function cellsEqual(left: GridCell, right: GridCell): boolean {
  return left.x === right.x && left.z === right.z;
}

export function cloneGridCell(cell: GridCell): GridCell {
  return { x: cell.x, z: cell.z };
}

export function parseGridCell(value: unknown): GridCell | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.x !== "number" ||
    typeof record.z !== "number" ||
    !Number.isInteger(record.x) ||
    !Number.isInteger(record.z)
  ) {
    return null;
  }
  return { x: record.x, z: record.z };
}

export function cloneBridgePlacement(
  placement: BridgePlacement
): BridgePlacement {
  return {
    id: placement.id,
    kind: "bridge",
    cells: placement.cells.map(cloneGridCell),
    endpoints: [
      cloneGridCell(placement.endpoints[0]),
      cloneGridCell(placement.endpoints[1]),
    ],
    variant: placement.variant,
    status: placement.status,
  };
}

export function cloneStructurePlacement(
  placement: StructurePlacement
): StructurePlacement {
  return {
    id: placement.id,
    kind: placement.kind,
    cells: placement.cells.map(cloneGridCell),
    approach: cloneGridCell(placement.approach),
    facing: placement.facing,
    ...(placement.replacesSiteId !== undefined
      ? { replacesSiteId: placement.replacesSiteId }
      : {}),
    ...(placement.upgrade === "lodge" || placement.upgrade === "inn"
      ? { upgrade: placement.upgrade }
      : {}),
    ...(isVillageTradeTier(placement.tradeTier)
      ? { tradeTier: placement.tradeTier }
      : {}),
  };
}

export function cloneChannelPlacement(
  placement: ChannelPlacement
): ChannelPlacement {
  return {
    id: placement.id,
    kind: "channel",
    cells: placement.cells.map(cloneGridCell),
    targetSiteId: placement.targetSiteId,
    sourceCell: cloneGridCell(placement.sourceCell),
  };
}

export function isChannelPlacement(
  placement: { readonly kind?: unknown } | null | undefined
): placement is ChannelPlacement {
  return placement?.kind === "channel";
}

export function cloneVillagePlacement(
  placement: VillagePlacement
): VillagePlacement {
  if (isBridgePlacement(placement)) return cloneBridgePlacement(placement);
  if (isChannelPlacement(placement)) return cloneChannelPlacement(placement);
  return cloneStructurePlacement(placement);
}

/** Stable channel placement identity keyed by target garden and inlet water. */
export function channelPlacementIdFor(
  targetGardenCell: GridCell,
  sourceCell: GridCell
): string {
  return `channel:${targetGardenCell.x},${targetGardenCell.z}:${sourceCell.x},${sourceCell.z}`;
}

/** Stable durable placement identity for a single-cell bridge span. */
export function bridgePlacementIdForCell(cell: GridCell): string {
  return `bridge:${cell.x},${cell.z}`;
}

/** Stable durable placement identity for a typed structure. */
export function structurePlacementIdForCell(
  kind: StructurePlacementKind,
  cell: GridCell
): string {
  return `${kind}:${cell.x},${cell.z}`;
}

export function cardinalFacingForDelta(dx: number, dz: number): number {
  if (Math.abs(dx) >= Math.abs(dz)) {
    return dx >= 0 ? 0 : Math.PI;
  }
  return dz >= 0 ? Math.PI / 2 : -Math.PI / 2;
}

export function structureFacingToward(
  cell: GridCell,
  approach: GridCell
): number {
  return cardinalFacingForDelta(approach.x - cell.x, approach.z - cell.z);
}

export function createBridgePlacement(options: {
  readonly id?: string;
  readonly cell: GridCell;
  readonly endpoints: readonly [GridCell, GridCell];
  readonly variant: BridgeVariant;
  readonly status?: BridgePlacementStatus;
}): BridgePlacement {
  const cell = cloneGridCell(options.cell);
  return {
    id: options.id ?? bridgePlacementIdForCell(cell),
    kind: "bridge",
    cells: [cell],
    endpoints: [
      cloneGridCell(options.endpoints[0]),
      cloneGridCell(options.endpoints[1]),
    ],
    variant: options.variant,
    status: options.status ?? "open",
  };
}

export function createStructurePlacement(options: {
  readonly id?: string;
  readonly kind: StructurePlacementKind;
  readonly cell: GridCell;
  readonly cells?: readonly GridCell[];
  readonly approach: GridCell;
  readonly facing?: number;
  readonly replacesSiteId?: string;
  readonly upgrade?: VillageHousingUpgrade;
  readonly tradeTier?: VillageTradeTier;
}): StructurePlacement {
  const cell = cloneGridCell(options.cell);
  const cells =
    options.cells && options.cells.length > 0
      ? options.cells.map(cloneGridCell)
      : [cell];
  const anchor = cells[0] ?? cell;
  const approach = cloneGridCell(options.approach);
  return {
    id: options.id ?? structurePlacementIdForCell(options.kind, anchor),
    kind: options.kind,
    cells,
    approach,
    facing:
      typeof options.facing === "number" && Number.isFinite(options.facing)
        ? options.facing
        : structureFacingToward(anchor, approach),
    ...(typeof options.replacesSiteId === "string" &&
    options.replacesSiteId.length > 0
      ? { replacesSiteId: options.replacesSiteId }
      : {}),
    ...(options.upgrade === "lodge" || options.upgrade === "inn"
      ? { upgrade: options.upgrade }
      : {}),
    ...(isVillageTradeTier(options.tradeTier)
      ? { tradeTier: options.tradeTier }
      : {}),
  };
}

export function createChannelPlacement(options: {
  readonly id?: string;
  readonly cells: readonly GridCell[];
  readonly targetSiteId: string;
  readonly sourceCell: GridCell;
  readonly targetGardenCell?: GridCell;
}): ChannelPlacement {
  const cells = options.cells.map(cloneGridCell);
  const targetGardenCell =
    options.targetGardenCell ??
    cells[cells.length - 1] ??
    options.sourceCell;
  return {
    id:
      options.id ??
      channelPlacementIdFor(targetGardenCell, options.sourceCell),
    kind: "channel",
    cells,
    targetSiteId: options.targetSiteId,
    sourceCell: cloneGridCell(options.sourceCell),
  };
}

export function isBridgePlacement(
  placement: { readonly kind?: unknown } | null | undefined
): placement is BridgePlacement {
  return placement?.kind === "bridge";
}

export function isStructurePlacement(
  placement: { readonly kind?: unknown } | null | undefined
): placement is StructurePlacement {
  return isStructurePlacementKind(placement?.kind);
}

const CARDINAL_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
];

/**
 * Deterministic opposite walkable endpoint pair for a one-cell span.
 * Returns null when the cell does not have two opposite walkable banks.
 */
export function candidateBridgeEndpoints(
  cell: GridCell,
  isWalkable: (cell: GridCell) => boolean
): readonly [GridCell, GridCell] | null {
  const pairs: Array<readonly [GridCell, GridCell]> = [];
  for (let index = 0; index < CARDINAL_DIRECTIONS.length; index += 2) {
    const first = CARDINAL_DIRECTIONS[index]!;
    const second = CARDINAL_DIRECTIONS[index + 1]!;
    const a = { x: cell.x + first[0], z: cell.z + first[1] };
    const b = { x: cell.x + second[0], z: cell.z + second[1] };
    if (isWalkable(a) && isWalkable(b)) pairs.push([a, b]);
  }
  if (pairs.length === 0) return null;
  pairs.sort((left, right) => {
    const leftKey = [cellKey(left[0]), cellKey(left[1])].sort().join("|");
    const rightKey = [cellKey(right[0]), cellKey(right[1])].sort().join("|");
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return pairs[0]!;
}

/** Operational placement helpers used by editable place / runtime code. */
export function findBridgePlacementAtCell(
  placements: readonly VillagePlacement[],
  cell: GridCell
): BridgePlacement | undefined {
  return placements.find(
    (placement): placement is BridgePlacement =>
      isBridgePlacement(placement) &&
      placement.cells.some((candidate) => cellsEqual(candidate, cell))
  );
}

export function findStructurePlacementAtCell(
  placements: readonly VillagePlacement[],
  cell: GridCell
): StructurePlacement | undefined {
  return placements.find(
    (placement): placement is StructurePlacement =>
      isStructurePlacement(placement) &&
      placement.cells.some((candidate) => cellsEqual(candidate, cell))
  );
}

export function findChannelPlacementAtCell(
  placements: readonly VillagePlacement[],
  cell: GridCell
): ChannelPlacement | undefined {
  return placements.find(
    (placement): placement is ChannelPlacement =>
      isChannelPlacement(placement) &&
      placement.cells.some((candidate) => cellsEqual(candidate, cell))
  );
}

export function findChannelPlacementById(
  placements: readonly VillagePlacement[],
  id: string
): ChannelPlacement | undefined {
  return placements.find(
    (placement): placement is ChannelPlacement =>
      isChannelPlacement(placement) && placement.id === id
  );
}

export function findPlacementAtCell(
  placements: readonly VillagePlacement[],
  cell: GridCell
): VillagePlacement | undefined {
  return placements.find((placement) =>
    placement.cells.some((candidate) => cellsEqual(candidate, cell))
  );
}

export function findBridgePlacementById(
  placements: readonly VillagePlacement[],
  id: string
): BridgePlacement | undefined {
  return placements.find(
    (placement): placement is BridgePlacement =>
      isBridgePlacement(placement) && placement.id === id
  );
}

export function findStructurePlacementById(
  placements: readonly VillagePlacement[],
  id: string
): StructurePlacement | undefined {
  return placements.find(
    (placement): placement is StructurePlacement =>
      isStructurePlacement(placement) && placement.id === id
  );
}

export function findPlacementById(
  placements: readonly VillagePlacement[],
  id: string
): VillagePlacement | undefined {
  return placements.find((placement) => placement.id === id);
}

function comparePlacements(
  left: VillagePlacement,
  right: VillagePlacement
): number {
  const leftCell = left.cells[0];
  const rightCell = right.cells[0];
  return (
    (leftCell?.z ?? 0) - (rightCell?.z ?? 0) ||
    (leftCell?.x ?? 0) - (rightCell?.x ?? 0) ||
    (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
  );
}

export function withBridgePlacement(
  placements: readonly BridgePlacement[],
  placement: BridgePlacement
): BridgePlacement[] {
  return withVillagePlacement(placements, placement).filter(
    isBridgePlacement
  );
}

export function withVillagePlacement(
  placements: readonly VillagePlacement[],
  placement: VillagePlacement
): VillagePlacement[] {
  const next = placements
    .filter((candidate) => candidate.id !== placement.id)
    .map(cloneVillagePlacement);
  next.push(cloneVillagePlacement(placement));
  next.sort(comparePlacements);
  return next;
}

/** Validates a serialized bridge placement record (shape only). */
export function parseBridgePlacement(value: unknown): BridgePlacement | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (record.kind !== "bridge") return null;
  if (!Array.isArray(record.cells) || record.cells.length === 0) return null;
  const cells: GridCell[] = [];
  for (const rawCell of record.cells) {
    const cell = parseGridCell(rawCell);
    if (!cell) return null;
    cells.push(cell);
  }
  if (!Array.isArray(record.endpoints) || record.endpoints.length !== 2) {
    return null;
  }
  const start = parseGridCell(record.endpoints[0]);
  const end = parseGridCell(record.endpoints[1]);
  if (!start || !end) return null;
  if (!isBridgeVariant(record.variant)) return null;
  if (record.status !== "open" && record.status !== "damaged") return null;
  return {
    id: record.id,
    kind: "bridge",
    cells,
    endpoints: [start, end],
    variant: record.variant,
    status: record.status,
  };
}

/** Validates a serialized typed structure placement record (shape only). */
export function parseStructurePlacement(
  value: unknown
): StructurePlacement | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (!isStructurePlacementKind(record.kind)) return null;
  if (!Array.isArray(record.cells) || record.cells.length === 0) return null;
  const cells: GridCell[] = [];
  for (const rawCell of record.cells) {
    const cell = parseGridCell(rawCell);
    if (!cell) return null;
    cells.push(cell);
  }
  const approach = parseGridCell(record.approach);
  if (!approach) return null;
  if (typeof record.facing !== "number" || !Number.isFinite(record.facing)) {
    return null;
  }
  if (
    record.replacesSiteId !== undefined &&
    (typeof record.replacesSiteId !== "string" ||
      record.replacesSiteId.length === 0)
  ) {
    return null;
  }
  return {
    id: record.id,
    kind: record.kind,
    cells,
    approach,
    facing: record.facing,
    ...(typeof record.replacesSiteId === "string"
      ? { replacesSiteId: record.replacesSiteId }
      : {}),
    ...(isVillageHousingUpgrade(record.upgrade)
      ? { upgrade: record.upgrade }
      : {}),
    ...(isVillageTradeTier(record.tradeTier)
      ? { tradeTier: record.tradeTier }
      : {}),
  };
}

/** Validates a serialized irrigation channel placement record (shape only). */
export function parseChannelPlacement(
  value: unknown
): ChannelPlacement | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (record.kind !== "channel") return null;
  if (!Array.isArray(record.cells) || record.cells.length === 0) return null;
  const cells: GridCell[] = [];
  for (const rawCell of record.cells) {
    const cell = parseGridCell(rawCell);
    if (!cell) return null;
    cells.push(cell);
  }
  if (typeof record.targetSiteId !== "string" || record.targetSiteId.length === 0) {
    return null;
  }
  const sourceCell = parseGridCell(record.sourceCell);
  if (!sourceCell) return null;
  return {
    id: record.id,
    kind: "channel",
    cells,
    targetSiteId: record.targetSiteId,
    sourceCell,
  };
}

/** Parses any persisted village placement record. */
export function parseVillagePlacement(
  value: unknown
): VillagePlacement | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const kind = (value as Record<string, unknown>).kind;
  if (kind === "bridge") return parseBridgePlacement(value);
  if (kind === "channel") return parseChannelPlacement(value);
  if (isStructurePlacementKind(kind)) return parseStructurePlacement(value);
  return null;
}

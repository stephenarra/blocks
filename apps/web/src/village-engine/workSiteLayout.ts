/**
 * Place-derived work-site layout.
 *
 * Derives dock, mill, crane, storehouse/delivery, garden and crossing anchors
 * from the edited place, its explicit placements and the resolved plan. No
 * authored map anchors, work anchor tables or authored-work-site capabilities
 * are consulted here.
 *
 * Pure grid logic: no Three.js, DOM or coordinate conversion. Presentation
 * adapters (camera/harbor/garden layers) convert these cells to world space.
 */

import type { CliffsideGridPoint } from "./cliffsidePreset";
import type { BuildingKind } from "./buildingRegistry";
import {
  isBridgePlacement,
  isStructurePlacement,
  type GridCell,
  type StructurePlacement,
} from "./placements";
import type { VillageWorldState } from "./world";

export interface WorkSitePoint {
  x: number;
  z: number;
}

/** Minor structural plan surface needed by layout (satisfied by VillagePlan). */
export interface WorkSitePlan {
  buildings: ReadonlyArray<{
    x: number;
    z: number;
    kind: BuildingKind;
    bridge?: { variant?: string; endpointCells?: readonly GridCell[] };
  }>;
  gardens: ReadonlyArray<{ x: number; z: number }>;
}

export interface PlaceDockSiteLayout {
  cell: WorkSitePoint;
  water: WorkSitePoint;
  cells: WorkSitePoint[];
  doryMid: WorkSitePoint;
  doryFar: WorkSitePoint;
  sailMid: WorkSitePoint;
  sailFar: WorkSitePoint;
}

export interface PlaceCraneSiteLayout {
  cell: WorkSitePoint;
  dock: WorkSitePoint;
}

export interface PlaceScaffoldSiteLayout {
  cell: WorkSitePoint;
  doorstep: WorkSitePoint;
}

export interface PlaceMillSiteLayout {
  cell: WorkSitePoint;
  waterCell: WorkSitePoint;
}

export interface PlaceGardenBridgeLayout {
  id: string;
  cell: WorkSitePoint;
  from: WorkSitePoint;
  to: WorkSitePoint;
  height: number;
  label: string;
}

export interface PlaceGardenSiteLayout {
  /** Expected garden plot cells (explicit placements or resolved plan). */
  plots: WorkSitePoint[];
  stand: WorkSitePoint | null;
  bridge: PlaceGardenBridgeLayout | null;
  delivery: PlaceScaffoldSiteLayout | null;
  /** True when a garden workplace or settled garden layout exists. */
  workSiteActive: boolean;
}

/**
 * One real garden workplace: a connected cluster of actual garden beds and its
 * own access stand. Multiple plots in the cluster are access cells for this one
 * workplace; a disconnected cluster is a separate workplace instance.
 */
export interface PlaceGardenWorkplaceLayout {
  id: string;
  /** Stable representative cell (lexicographically first plot). */
  anchor: WorkSitePoint;
  plots: WorkSitePoint[];
  stand: WorkSitePoint | null;
}

export interface PlaceWorkSiteLayout {
  dock: PlaceDockSiteLayout | null;
  mill: PlaceMillSiteLayout | null;
  crane: PlaceCraneSiteLayout | null;
  scaffold: PlaceScaffoldSiteLayout | null;
  garden: PlaceGardenSiteLayout;
  handoff: {
    startCell: WorkSitePoint;
    endCell: WorkSitePoint;
  } | null;
}

/** Grid offset from the crane's dock cell to the cargo carrier start cell. */
export const HARBOR_CARRIER_START_OFFSET = { x: 0, z: -1 } as const;

const CARDINAL: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Water-side preference used to keep dock boat routes stable. */
const WATER_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

const DOORSTEP_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
];

const MILL_BUILDING_KINDS: ReadonlySet<BuildingKind> = new Set([
  "windmill",
  "cottage",
  "bakery",
  "market",
]);

const DELIVERY_BUILDING_KINDS: ReadonlySet<BuildingKind> = new Set([
  "tower",
  "inn",
]);

const GARDEN_BRIDGE_MARGIN = 2;
const QUAY_PROTECTION_MAX_SPAN = 8;

const copyPoint = (point: { x: number; z: number }): WorkSitePoint => ({
  x: point.x,
  z: point.z,
});

const pointKey = (x: number, z: number): string => `${x},${z}`;

/** Stable, deterministic id for a workplace instance anchored at a place cell. */
export function workplaceInstanceId(
  site: "garden" | "harbor",
  point: { x: number; z: number }
): string {
  return `${site}:${point.x},${point.z}`;
}

function inBounds(world: VillageWorldState, x: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(z) &&
    x >= 0 &&
    z >= 0 &&
    x < world.size &&
    z < world.size
  );
}

function cellAt(world: VillageWorldState, x: number, z: number) {
  if (!inBounds(world, x, z)) return undefined;
  return world.terrain[z]?.[x];
}

function isWater(world: VillageWorldState, x: number, z: number): boolean {
  return cellAt(world, x, z)?.kind === "water";
}

function isLand(world: VillageWorldState, x: number, z: number): boolean {
  const cell = cellAt(world, x, z);
  return !!cell && cell.kind !== "water";
}

function isElevated(cell: { kind: string; elevation?: number } | undefined): boolean {
  if (!cell || cell.kind === "water") return false;
  return (
    cell.kind === "hill" ||
    cell.kind === "cliff" ||
    (cell.elevation ?? 0) > 0
  );
}

function hasElevatedNeighbor(
  world: VillageWorldState,
  x: number,
  z: number
): boolean {
  for (const [dx, dz] of CARDINAL) {
    if (isElevated(cellAt(world, x + dx, z + dz))) return true;
  }
  return false;
}

function adjacentWaterCells(
  world: VillageWorldState,
  x: number,
  z: number
): WorkSitePoint[] {
  const cells: WorkSitePoint[] = [];
  for (const [dx, dz] of WATER_DIRECTIONS) {
    const nx = x + dx;
    const nz = z + dz;
    if (isWater(world, nx, nz)) cells.push({ x: nx, z: nz });
  }
  return cells;
}

function countAdjacentWater(
  world: VillageWorldState,
  x: number,
  z: number
): number {
  let count = 0;
  for (const [dx, dz] of CARDINAL) {
    if (isWater(world, x + dx, z + dz)) count += 1;
  }
  return count;
}

function buildingAt(
  plan: WorkSitePlan,
  x: number,
  z: number
): WorkSitePlan["buildings"][number] | undefined {
  return plan.buildings.find(
    (building) => building.x === x && building.z === z
  );
}

function buildingKeys(plan: WorkSitePlan): Set<string> {
  const keys = new Set<string>();
  for (const building of plan.buildings) {
    keys.add(pointKey(building.x, building.z));
  }
  return keys;
}

function manhattan(
  a: { x: number; z: number },
  b: { x: number; z: number }
): number {
  return Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
}

export function boatRouteCells(
  cell: WorkSitePoint,
  water: WorkSitePoint
): Pick<
  PlaceDockSiteLayout,
  "doryMid" | "doryFar" | "sailMid" | "sailFar"
> {
  const dx = Math.sign(water.x - cell.x);
  const dz = Math.sign(water.z - cell.z);
  const lateral = { x: dz, z: -dx };
  return {
    doryMid: {
      x: water.x + dx + lateral.x,
      z: water.z + dz + lateral.z,
    },
    doryFar: {
      x: water.x + 2 * dx + lateral.x,
      z: water.z + 2 * dz + lateral.z,
    },
    sailMid: {
      x: water.x + 2 * dx + 2 * lateral.x,
      z: water.z + 2 * dz + 2 * lateral.z,
    },
    sailFar: {
      x: water.x + 3 * dx + 2 * lateral.x,
      z: water.z + 3 * dz + 2 * lateral.z,
    },
  };
}

export function fishingRouteCount(
  world: VillageWorldState,
  route: ReturnType<typeof boatRouteCells>
): number {
  const open = (p: WorkSitePoint) => isWater(world, p.x, p.z);
  return Number(open(route.doryMid) && open(route.doryFar)) +
    Number(open(route.sailMid) && open(route.sailFar));
}

export function hasFishingRoute(world: VillageWorldState, cell: WorkSitePoint): boolean {
  return adjacentWaterCells(world, cell.x, cell.z).some(water =>
    fishingRouteCount(world, boatRouteCells(cell, water)) > 0
  );
}

function structurePlacementsOfKind(
  world: VillageWorldState,
  kind: StructurePlacement["kind"]
): StructurePlacement[] {
  return (world.placements ?? []).filter(
    (placement): placement is StructurePlacement =>
      isStructurePlacement(placement) && placement.kind === kind
  );
}

function dockCells(
  world: VillageWorldState,
  plan: WorkSitePlan
): WorkSitePoint[] {
  const explicit = structurePlacementsOfKind(world, "dock").flatMap(
    (placement) => placement.cells
  );
  if (explicit.length > 0 || world.preset !== undefined) {
    return [...explicit]
      .map(copyPoint)
      .sort((a, b) => a.z - b.z || a.x - b.x);
  }
  return plan.buildings
    .filter(
      (building) =>
        building.kind === "dock" &&
        isLand(world, building.x, building.z) &&
        adjacentWaterCells(world, building.x, building.z).length > 0
    )
    .map((building) => ({ x: building.x, z: building.z }))
    .sort((a, b) => a.z - b.z || a.x - b.x);
}

function resolveDockSite(
  world: VillageWorldState,
  plan: WorkSitePlan
): PlaceDockSiteLayout | null {
  const cells = dockCells(world, plan);
  if (cells.length === 0) return null;
  // Prefer a navigable berth over a shallow inlet. Preserve place order for
  // ties, including when every route is blocked.
  let best: PlaceDockSiteLayout | null = null;
  let bestScore = -1;
  for (const cell of cells) {
    for (const water of adjacentWaterCells(world, cell.x, cell.z)) {
      const route = boatRouteCells(cell, water);
      const score = fishingRouteCount(world, route);
      if (score <= bestScore) continue;
      best = { cell, water, cells, ...route };
      if (score === 2) return best;
      bestScore = score;
    }
  }
  return best;
}

function resolveMillSite(
  world: VillageWorldState,
  plan: WorkSitePlan
): PlaceMillSiteLayout | null {
  const candidates = plan.buildings.filter((building) => {
    if (!MILL_BUILDING_KINDS.has(building.kind)) return false;
    if (!isLand(world, building.x, building.z)) return false;
    if (adjacentWaterCells(world, building.x, building.z).length === 0) {
      return false;
    }
    const cell = cellAt(world, building.x, building.z);
    return (
      building.kind === "windmill" ||
      isElevated(cell) ||
      hasElevatedNeighbor(world, building.x, building.z)
    );
  });
  if (candidates.length === 0) return null;
  const ranked = [...candidates].sort((a, b) => {
    const rank = (building: (typeof candidates)[number]): number =>
      building.kind === "windmill" ? 1 : 2;
    return rank(a) - rank(b) || a.z - b.z || a.x - b.x;
  });
  const selected = ranked[0]!;
  const water = adjacentWaterCells(world, selected.x, selected.z)[0];
  if (!water) return null;
  return {
    cell: { x: selected.x, z: selected.z },
    waterCell: water,
  };
}

function resolveDoorstep(
  world: VillageWorldState,
  cell: WorkSitePoint
): WorkSitePoint {
  for (const [dx, dz] of DOORSTEP_DIRECTIONS) {
    const x = cell.x + dx;
    const z = cell.z + dz;
    if (inBounds(world, x, z)) return { x, z };
  }
  return copyPoint(cell);
}

function resolveDeliverySite(
  world: VillageWorldState,
  plan: WorkSitePlan,
  dockCell: WorkSitePoint | null
): PlaceScaffoldSiteLayout | null {
  const candidates = plan.buildings.filter((building) => {
    if (!DELIVERY_BUILDING_KINDS.has(building.kind)) return false;
    return isLand(world, building.x, building.z);
  });
  if (candidates.length === 0) return null;
  const ranked = [...candidates].sort((a, b) => {
    const da = dockCell ? manhattan(a, dockCell) : 0;
    const db = dockCell ? manhattan(b, dockCell) : 0;
    return da - db || a.z - b.z || a.x - b.x;
  });
  const selected = ranked[0]!;
  const cell = { x: selected.x, z: selected.z };
  return { cell, doorstep: resolveDoorstep(world, cell) };
}

function resolveCraneSite(
  world: VillageWorldState,
  plan: WorkSitePlan,
  deliveryCell: WorkSitePoint | null,
  fishing: PlaceDockSiteLayout | null
): PlaceCraneSiteLayout | null {
  // A fishing jetty alone cannot unload freight. The next nearby berth
  // supplies the cargo quay, matching the two berths in the starter cove.
  if (!fishing) return null;
  const docks = fishing.cells.filter((berth) => {
    const distance = manhattan(fishing.cell, berth);
    return distance > 0 && distance <= 4;
  });
  if (docks.length === 0) return null;
  const enriched = docks.map((dock) => ({
    dock,
    waterCount: adjacentWaterCells(world, dock.x, dock.z).length,
  }));
  const maxWater = Math.max(...enriched.map((entry) => entry.waterCount));
  const considered = enriched.filter((entry) => entry.waterCount === maxWater);
  const occupied = buildingKeys(plan);
  const candidates: Array<{
    cell: WorkSitePoint;
    dock: WorkSitePoint;
    waterNeighbors: number;
  }> = [];
  for (const entry of considered) {
    for (const [dx, dz] of CARDINAL) {
      const x = entry.dock.x + dx;
      const z = entry.dock.z + dz;
      if (!inBounds(world, x, z) || !isLand(world, x, z)) continue;
      if (occupied.has(pointKey(x, z))) continue;
      const waterNeighbors = countAdjacentWater(world, x, z);
      const dockOnWater = !isLand(world, entry.dock.x, entry.dock.z);
      if (!dockOnWater && maxWater >= 2 && waterNeighbors > 0) continue;
      candidates.push({
        cell: { x, z },
        dock: { x: entry.dock.x, z: entry.dock.z },
        waterNeighbors,
      });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort(
    (a, b) =>
      a.waterNeighbors - b.waterNeighbors ||
      (deliveryCell ? manhattan(a.cell, deliveryCell) - manhattan(b.cell, deliveryCell) : 0) ||
      a.cell.x - b.cell.x ||
      a.cell.z - b.cell.z
  );
  return {
    cell: candidates[0]!.cell,
    dock: candidates[0]!.dock,
  };
}

function resolveGardenStand(
  world: VillageWorldState,
  plan: WorkSitePlan,
  plots: readonly WorkSitePoint[]
): WorkSitePoint | null {
  if (plots.length === 0) return null;
  const sorted = [...plots].sort((a, b) => a.x - b.x || a.z - b.z);
  const center = sorted[Math.floor((sorted.length - 1) / 2)]!;
  const occupied = buildingKeys(plan);
  const gardens = new Set(plan.gardens.map((garden) => pointKey(garden.x, garden.z)));
  for (const plot of plots) gardens.add(pointKey(plot.x, plot.z));
  const directions: ReadonlyArray<readonly [number, number]> = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  let fallback: WorkSitePoint | null = null;
  for (const [dx, dz] of directions) {
    const x = center.x + dx;
    const z = center.z + dz;
    if (!inBounds(world, x, z) || !isLand(world, x, z)) continue;
    const candidate = { x, z };
    if (!fallback) fallback = candidate;
    const key = pointKey(x, z);
    if (!occupied.has(key) && !gardens.has(key)) return candidate;
  }
  return fallback ?? copyPoint(center);
}

const GARDEN_CLUSTER_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

function gardenPlotsFor(
  world: VillageWorldState,
  plan: WorkSitePlan
): WorkSitePoint[] {
  const explicit = structurePlacementsOfKind(world, "garden")
    .flatMap((placement) => placement.cells)
    .map(copyPoint);
  if (explicit.length > 0 || world.preset !== undefined) {
    return explicit.sort((a, b) => a.x - b.x || a.z - b.z);
  }
  return plan.gardens
    .map((garden) => ({ x: garden.x, z: garden.z }))
    .sort((a, b) => a.x - b.x || a.z - b.z);
}

function resolveEligibleGardenWorkPlots(
  world: VillageWorldState,
  plan: WorkSitePlan,
  layout: PlaceWorkSiteLayout
): WorkSitePoint[] {
  const expected = layout.garden.plots;
  if (expected.length === 0) return [];
  const present = new Set<string>();
  for (const placement of structurePlacementsOfKind(world, "garden")) {
    for (const cell of placement.cells) present.add(cellKey(cell));
  }
  if (present.size === 0) {
    for (const garden of plan.gardens) {
      present.add(pointKey(garden.x, garden.z));
    }
  }
  if (present.size > 0 && !expected.every((plot) => present.has(pointKey(plot.x, plot.z)))) {
    return [];
  }
  const delivery = layout.garden.delivery;
  if (!delivery || !buildingAt(plan, delivery.cell.x, delivery.cell.z)) {
    return [];
  }
  if (!layout.garden.workSiteActive) return [];
  return expected.map(copyPoint);
}

function cellKey(cell: { x: number; z: number }): string {
  return `${cell.x},${cell.z}`;
}

/**
 * Groups actual eligible garden bed cells into connected workplaces. Diagonal
 * beds count as one patch, while beds separated by a gap are independent
 * workplaces rather than extra access cells for one site.
 */
export function resolvePlaceGardenWorkplaces(
  world: VillageWorldState,
  plan: WorkSitePlan,
  placeLayout?: PlaceWorkSiteLayout
): PlaceGardenWorkplaceLayout[] {
  const layout = placeLayout ?? resolvePlaceWorkSiteLayout(world, plan);
  const byKey = new Map<string, WorkSitePoint>();
  for (const garden of resolveEligibleGardenWorkPlots(world, plan, layout)) {
    if (!inBounds(world, garden.x, garden.z)) continue;
    byKey.set(pointKey(garden.x, garden.z), { x: garden.x, z: garden.z });
  }
  if (byKey.size === 0) return [];

  const remaining = new Set(byKey.keys());
  const workplaces: PlaceGardenWorkplaceLayout[] = [];
  const sortedKeys = [...byKey.keys()].sort((a, b) => {
    const [ax, az] = a.split(",").map(Number);
    const [bx, bz] = b.split(",").map(Number);
    return (az ?? 0) - (bz ?? 0) || (ax ?? 0) - (bx ?? 0);
  });
  for (const startKey of sortedKeys) {
    if (!remaining.has(startKey)) continue;
    remaining.delete(startKey);
    const queue: string[] = [startKey];
    const plots: WorkSitePoint[] = [];
    let head = 0;
    while (head < queue.length) {
      const key = queue[head]!;
      head += 1;
      const point = byKey.get(key)!;
      plots.push({ x: point.x, z: point.z });
      for (const [dx, dz] of GARDEN_CLUSTER_OFFSETS) {
        const neighborKey = pointKey(point.x + dx, point.z + dz);
        if (!remaining.has(neighborKey)) continue;
        remaining.delete(neighborKey);
        queue.push(neighborKey);
      }
    }
    plots.sort((a, b) => a.x - b.x || a.z - b.z);
    const anchor = copyPoint(plots[0]!);
    workplaces.push({
      id: workplaceInstanceId("garden", anchor),
      anchor,
      plots,
      stand: resolveGardenStand(world, plan, plots),
    });
  }
  workplaces.sort(
    (a, b) =>
      a.anchor.z - b.anchor.z ||
      a.anchor.x - b.anchor.x ||
      a.id.localeCompare(b.id)
  );
  return workplaces;
}

function resolveGardenBridge(
  world: VillageWorldState,
  plan: WorkSitePlan,
  plots: readonly WorkSitePoint[],
  deliveryCell: WorkSitePoint | null
): PlaceGardenBridgeLayout | null {
  const ropeCells: Array<{
    cell: WorkSitePoint;
    from: WorkSitePoint;
    to: WorkSitePoint;
  }> = [];
  for (const placement of world.placements ?? []) {
    if (!isBridgePlacement(placement)) continue;
    if (placement.variant !== "rope") continue;
    const cell = placement.cells[0];
    if (!cell) continue;
    ropeCells.push({
      cell: { x: cell.x, z: cell.z },
      from: copyPoint(placement.endpoints[0]),
      to: copyPoint(placement.endpoints[1]),
    });
  }
  if (ropeCells.length === 0 && world.preset === undefined) {
    for (const building of plan.buildings) {
      if (building.kind !== "bridge") continue;
      if (building.bridge?.variant !== "rope") continue;
      const endpoints = building.bridge.endpointCells;
      const first = endpoints?.[0];
      const second = endpoints?.[1];
      if (!first || !second) continue;
      ropeCells.push({
        cell: { x: building.x, z: building.z },
        from: { x: first.x, z: first.z },
        to: { x: second.x, z: second.z },
      });
    }
  }
  if (ropeCells.length === 0) return null;
  const points: WorkSitePoint[] = [
    ...plots.map(copyPoint),
    ...(deliveryCell ? [copyPoint(deliveryCell)] : []),
  ];
  if (points.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minZ = Math.min(minZ, point.z);
    maxZ = Math.max(maxZ, point.z);
  }
  minX -= GARDEN_BRIDGE_MARGIN;
  maxX += GARDEN_BRIDGE_MARGIN;
  minZ -= GARDEN_BRIDGE_MARGIN;
  maxZ += GARDEN_BRIDGE_MARGIN;

  const gardenCenter = {
    x:
      plots.length > 0
        ? plots.reduce((sum, plot) => sum + plot.x, 0) / plots.length
        : points[0]!.x,
    z:
      plots.length > 0
        ? plots.reduce((sum, plot) => sum + plot.z, 0) / plots.length
        : points[0]!.z,
  };
  const endpointTarget = deliveryCell ?? gardenCenter;
  const inBoundsRope = ropeCells.filter(
    (rope) =>
      rope.cell.x >= minX &&
      rope.cell.x <= maxX &&
      rope.cell.z >= minZ &&
      rope.cell.z <= maxZ
  );
  const candidates = inBoundsRope.length > 0 ? inBoundsRope : ropeCells;
  let best = candidates[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const rope of candidates) {
    const score =
      Math.abs(rope.cell.x - gardenCenter.x) +
      Math.abs(rope.cell.z - gardenCenter.z) +
      Math.abs(rope.cell.x - endpointTarget.x) +
      Math.abs(rope.cell.z - endpointTarget.z);
    if (score < bestScore) {
      bestScore = score;
      best = rope;
    }
  }
  return {
    id: `garden-bridge-${best.cell.x}-${best.cell.z}`,
    cell: copyPoint(best.cell),
    from: copyPoint(best.from),
    to: copyPoint(best.to),
    height: 1,
    label: `Derived garden crossing at ${best.cell.x},${best.cell.z}`,
  };
}

/**
 * Resolves every derived work-site anchor from the edited place, explicit
 * placements and the resolved plan.
 */
export function resolvePlaceWorkSiteLayout(
  world: VillageWorldState,
  plan: WorkSitePlan
): PlaceWorkSiteLayout {
  const dock = resolveDockSite(world, plan);
  const delivery = resolveDeliverySite(world, plan, dock?.cell ?? null);
  const crane = resolveCraneSite(world, plan, delivery?.cell ?? null, dock);
  const mill = resolveMillSite(world, plan);

  const expectedPlots = gardenPlotsFor(world, plan);
  const planForGardens: WorkSitePlan = {
    ...plan,
    gardens: expectedPlots.map((plot) => ({ x: plot.x, z: plot.z })),
  };
  const stand = resolveGardenStand(world, planForGardens, expectedPlots);
  const bridge = resolveGardenBridge(
    world,
    plan,
    expectedPlots,
    delivery?.cell ?? null
  );
  const deliveryPresent = delivery
    ? !!buildingAt(plan, delivery.cell.x, delivery.cell.z)
    : false;
  const workSiteActive =
    expectedPlots.length > 0 && (deliveryPresent || bridge !== null);

  return {
    dock,
    mill,
    crane,
    scaffold: delivery,
    garden: {
      plots: expectedPlots,
      stand,
      bridge,
      delivery,
      workSiteActive,
    },
    handoff:
      crane && delivery
        ? {
            startCell: {
              x: crane.dock.x + HARBOR_CARRIER_START_OFFSET.x,
              z: crane.dock.z + HARBOR_CARRIER_START_OFFSET.z,
            },
            endCell: copyPoint(delivery.doorstep),
          }
        : null,
  };
}

function addPoint(
  cells: Set<string>,
  world: VillageWorldState,
  point: { x: number; z: number }
): void {
  if (inBounds(world, point.x, point.z)) {
    cells.add(pointKey(point.x, point.z));
  }
}

function addCorridor(
  cells: Set<string>,
  world: VillageWorldState,
  from: { x: number; z: number },
  to: { x: number; z: number },
  padStart: number = 0
): void {
  const stepX = Math.sign(to.x - from.x);
  const stepZ = Math.sign(to.z - from.z);
  if (padStart > 0) {
    if (stepX !== 0) {
      for (let i = 1; i <= padStart; i += 1) {
        addPoint(cells, world, { x: from.x - stepX * i, z: from.z });
      }
    } else if (stepZ !== 0) {
      for (let i = 1; i <= padStart; i += 1) {
        addPoint(cells, world, { x: from.x, z: from.z - stepZ * i });
      }
    }
  }
  let x = from.x;
  let z = from.z;
  addPoint(cells, world, { x, z });
  while (x !== to.x) {
    x += stepX;
    addPoint(cells, world, { x, z });
  }
  while (z !== to.z) {
    z += stepZ;
    addPoint(cells, world, { x, z });
  }
}

/**
 * Protected work cells for automatic infill/realization and settlement yard
 * placement. Derived from the current work-site layout on any place.
 */
export function resolveProtectedWorkCells(
  world: VillageWorldState,
  plan: WorkSitePlan
): ReadonlySet<string> {
  const layout = resolvePlaceWorkSiteLayout(world, plan);
  const cells = new Set<string>();
  const deliveryPresent = layout.scaffold
    ? !!buildingAt(plan, layout.scaffold.cell.x, layout.scaffold.cell.z)
    : false;
  const gardenWorkSitePresent =
    layout.garden.plots.length > 0 &&
    (deliveryPresent || layout.garden.bridge !== null);

  if (layout.dock) {
    addPoint(cells, world, layout.dock.cell);
    for (const cell of layout.dock.cells) addPoint(cells, world, cell);
  }
  if (layout.crane) {
    addPoint(cells, world, layout.crane.cell);
    addPoint(cells, world, layout.crane.dock);
  }
  if (layout.scaffold) {
    addPoint(cells, world, layout.scaffold.cell);
    addPoint(cells, world, layout.scaffold.doorstep);
  }
  if (layout.mill) {
    addPoint(cells, world, layout.mill.cell);
  }
  if (gardenWorkSitePresent) {
    for (const plot of layout.garden.plots) addPoint(cells, world, plot);
    if (layout.garden.stand) addPoint(cells, world, layout.garden.stand);
    if (layout.garden.bridge) {
      addPoint(cells, world, layout.garden.bridge.cell);
      addPoint(cells, world, layout.garden.bridge.from);
      addPoint(cells, world, layout.garden.bridge.to);
    }
    if (layout.garden.stand && layout.scaffold) {
      addCorridor(
        cells,
        world,
        layout.garden.stand,
        layout.scaffold.doorstep,
        1
      );
    }
  }

  // Keep a compact quay work area clear when the harbor sites cluster together.
  if (layout.dock && layout.crane && layout.scaffold) {
    const points = [
      layout.dock.cell,
      ...layout.dock.cells,
      layout.crane.cell,
      layout.crane.dock,
      layout.scaffold.cell,
      layout.scaffold.doorstep,
    ];
    const minX = Math.min(...points.map((point) => point.x));
    const maxX = Math.max(...points.map((point) => point.x));
    const minZ = Math.min(...points.map((point) => point.z));
    const maxZ = Math.max(...points.map((point) => point.z));
    if (
      maxX - minX <= QUAY_PROTECTION_MAX_SPAN &&
      maxZ - minZ <= QUAY_PROTECTION_MAX_SPAN
    ) {
      for (let z = minZ; z <= maxZ; z += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          addPoint(cells, world, { x, z });
        }
      }
    }
  }

  if (layout.crane && layout.scaffold) {
    addCorridor(
      cells,
      world,
      {
        x: layout.crane.dock.x + HARBOR_CARRIER_START_OFFSET.x,
        z: layout.crane.dock.z + HARBOR_CARRIER_START_OFFSET.z,
      },
      layout.scaffold.doorstep
    );
  }

  return cells;
}

export function isProtectedWorkCell(
  world: VillageWorldState,
  plan: WorkSitePlan,
  x: number,
  z: number
): boolean {
  return resolveProtectedWorkCells(world, plan).has(pointKey(x, z));
}

export type { CliffsideGridPoint };

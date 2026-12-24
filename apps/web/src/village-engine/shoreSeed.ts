/**
 * Seeded procedural variation for the authored Cliffside Harbor shoreline.
 *
 * Seed 42 is the canonical authored baseline: every terrain row, building
 * stack, tree, garden bed and dock is returned unchanged. Other seeds choose
 * one deterministic shortage archetype (`far-dock`, `dry-beds`, `far-grove`,
 * `crowded-shelf`) and move the relevant authored pieces to validated cells,
 * falling back to the authored baseline for any piece that has no valid target.
 *
 * Pure data + pure helpers only (no DOM / Three.js / core imports).
 */

import {
  CLIFFSIDE_GARDEN_PLOTS,
  CLIFFSIDE_HARBOR_ANCHORS,
  CLIFFSIDE_HARBOR_BUILDINGS,
  CLIFFSIDE_HARBOR_SIZE,
  CLIFFSIDE_HARBOR_TREES,
  CLIFFSIDE_HILL_HEIGHT,
  CLIFFSIDE_LAND_HEIGHT,
  CLIFFSIDE_ROPE_BRIDGES,
  CLIFFSIDE_STAIRS,
  CLIFFSIDE_TERRAIN_ROWS,
  CLIFFSIDE_WATER_HEIGHT,
  createCliffsideTerrain,
  isCliffsideWorkCell,
  type CliffsideGardenPlotSpec,
  type CliffsideGridPoint,
  type CliffsideHarborAnchors,
} from "./cliffsidePreset";

export const CLIFFSIDE_SHORE_BASELINE_SEED = 42;

export const CLIFFSIDE_SHORE_ARCHETYPES = [
  "far-dock",
  "dry-beds",
  "far-grove",
  "crowded-shelf",
] as const;

export type CliffsideShoreArchetype =
  (typeof CLIFFSIDE_SHORE_ARCHETYPES)[number];

export type CliffsideShoreTradeId =
  | "carpentry"
  | "baking"
  | "nets"
  | "milling"
  | "curing"
  | "kilning";

export interface CliffsideShoreShortage {
  readonly archetype: CliffsideShoreArchetype;
  readonly label: string;
  /** First trade that answers this shortage; null for housing pressure. */
  readonly tradeId: CliffsideShoreTradeId | null;
  readonly buildingKind: "workshop" | "bakery" | "boathouse" | null;
}

const CLIFFSIDE_SHORE_SHORTAGE_META: Readonly<
  Record<
    CliffsideShoreArchetype,
    {
      readonly label: string;
      readonly tradeId: CliffsideShoreTradeId | null;
      readonly buildingKind: "workshop" | "bakery" | "boathouse" | null;
    }
  >
> = {
  "far-dock": {
    label: "Far dock",
    tradeId: "nets",
    buildingKind: "boathouse",
  },
  "dry-beds": {
    label: "Dry beds",
    tradeId: "baking",
    buildingKind: "bakery",
  },
  "far-grove": {
    label: "Far grove",
    tradeId: "carpentry",
    buildingKind: "workshop",
  },
  // Crowded shelves stay a housing/lodge pressure first; no trade is forced.
  "crowded-shelf": {
    label: "Crowded shelf",
    tradeId: null,
    buildingKind: null,
  },
};

export type CliffsideShoreTerrainKind =
  | "water"
  | "bank"
  | "meadow"
  | "hill"
  | "cliff";

export interface CliffsideShoreTerrainCell {
  kind: CliffsideShoreTerrainKind;
  elevation: number;
}

export interface CliffsideShoreMove {
  kind: "dock" | "garden" | "tree" | "cottage";
  id: string;
  from: CliffsideGridPoint;
  to: CliffsideGridPoint;
}

export interface CliffsideShoreDefinition {
  seed: number;
  shortageArchetype: CliffsideShoreArchetype | null;
  terrainRows: readonly string[];
  terrain: CliffsideShoreTerrainCell[][];
  buildings: Array<[number, number, number]>;
  heights: Array<[string, number]>;
  trees: CliffsideGridPoint[];
  gardens: CliffsideGardenPlotSpec[];
  docks: CliffsideGridPoint[];
  movedCells: CliffsideShoreMove[];
}

export interface CliffsideShoreSeedReport {
  seed: number;
  shortageArchetype: CliffsideShoreArchetype | null;
  movedCells: CliffsideShoreMove[];
}

type BuildingEntry = [number, number, number];

interface ShoreBuildState {
  buildings: BuildingEntry[];
  trees: CliffsideGridPoint[];
  gardens: CliffsideGardenPlotSpec[];
  docks: CliffsideGridPoint[];
  moved: CliffsideShoreMove[];
}

interface OccupancyIgnore {
  buildingIndex?: number;
  treeIndex?: number;
  allGardens?: boolean;
}

const ARCHETYPE_SALT = 0x243f6a88;
const DRY_BEDS_SALT = 0x85a308d3;
const FAR_GROVE_SALT = 0x13198a2e;
const CROWDED_SHELF_SALT = 0x03707344;

const BRIDGE_CELL_KEYS: ReadonlySet<string> = new Set(
  CLIFFSIDE_ROPE_BRIDGES.flatMap((bridge) =>
    bridge.cells.map((cell) => pointKey(cell.x, cell.z))
  )
);
const STAIR_CELL_KEYS: ReadonlySet<string> = new Set(
  CLIFFSIDE_STAIRS.map((stair) => pointKey(stair.cell.x, stair.cell.z))
);
const STOREHOUSE_KEY = pointKey(
  CLIFFSIDE_HARBOR_ANCHORS.delivery.x,
  CLIFFSIDE_HARBOR_ANCHORS.delivery.z
);

const CARDINAL_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** Authored cottage clusters grouped by shelf/terrace. */
const COTTAGE_SHELVES: readonly (readonly CliffsideGridPoint[])[] = [
  [
    { x: 8, z: 4 },
    { x: 15, z: 4 },
    { x: 18, z: 4 },
    { x: 13, z: 5 },
    { x: 6, z: 6 },
  ],
  [
    { x: 7, z: 11 },
    { x: 14, z: 11 },
  ],
  [
    { x: 14, z: 16 },
    { x: 12, z: 18 },
    { x: 5, z: 17 },
  ],
];

function pointKey(x: number, z: number): string {
  return `${x},${z}`;
}

function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return CLIFFSIDE_SHORE_BASELINE_SEED;
  return Math.trunc(seed);
}

function mixSeed(seed: number, salt: number): number {
  let hash = (normalizeSeed(seed) >>> 0) ^ (salt >>> 0);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}

function createRng(seed: number, salt: number): () => number {
  let state = (mixSeed(seed, salt) || 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1));
    const swap = result[index]!;
    result[index] = result[swapIndex]!;
    result[swapIndex] = swap;
  }
  return result;
}

function inBounds(x: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(z) &&
    x >= 0 &&
    z >= 0 &&
    x < CLIFFSIDE_HARBOR_SIZE &&
    z < CLIFFSIDE_HARBOR_SIZE
  );
}

function terrainKindAt(x: number, z: number): CliffsideShoreTerrainKind {
  const char = CLIFFSIDE_TERRAIN_ROWS[z]?.[x];
  if (char === "w") return "water";
  if (char === "b") return "bank";
  if (char === "h") return "cliff";
  return "meadow";
}

function terrainElevationForKind(kind: CliffsideShoreTerrainKind): number {
  return kind === "hill" || kind === "cliff" ? 1 : 0;
}

function terrainElevationAt(x: number, z: number): number {
  return terrainElevationForKind(terrainKindAt(x, z));
}

function isLandKind(kind: CliffsideShoreTerrainKind): boolean {
  return kind !== "water";
}

function hasAdjacentWater(x: number, z: number): boolean {
  return CARDINAL_DIRECTIONS.some(
    ([dx, dz]) => terrainKindAt(x + dx, z + dz) === "water"
  );
}

function firstAdjacentWater(x: number, z: number): CliffsideGridPoint | null {
  for (const [dx, dz] of CARDINAL_DIRECTIONS) {
    const nx = x + dx;
    const nz = z + dz;
    if (inBounds(nx, nz) && terrainKindAt(nx, nz) === "water") {
      return { x: nx, z: nz };
    }
  }
  return null;
}

function hasAdjacentLand(x: number, z: number): boolean {
  return CARDINAL_DIRECTIONS.some(([dx, dz]) => {
    const nx = x + dx;
    const nz = z + dz;
    return inBounds(nx, nz) && isLandKind(terrainKindAt(nx, nz));
  });
}

const WATER_DISTANCE: number[][] = (() => {
  const size = CLIFFSIDE_HARBOR_SIZE;
  const distances = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => Number.POSITIVE_INFINITY)
  );
  const queue: CliffsideGridPoint[] = [];
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      if (terrainKindAt(x, z) === "water") {
        distances[z]![x] = 0;
        queue.push({ x, z });
      }
    }
  }
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head]!;
    const current = distances[cell.z]![cell.x]!;
    for (const [dx, dz] of CARDINAL_DIRECTIONS) {
      const nx = cell.x + dx;
      const nz = cell.z + dz;
      if (!inBounds(nx, nz)) continue;
      if (distances[nz]![nx]! > current + 1) {
        distances[nz]![nx] = current + 1;
        queue.push({ x: nx, z: nz });
      }
    }
  }
  return distances;
})();

function waterDistanceAt(x: number, z: number): number {
  if (!inBounds(x, z)) return 0;
  return WATER_DISTANCE[z]![x]!;
}

function storeDistanceAt(x: number, z: number): number {
  return (
    Math.abs(x - CLIFFSIDE_HARBOR_ANCHORS.delivery.x) +
    Math.abs(z - CLIFFSIDE_HARBOR_ANCHORS.delivery.z)
  );
}

function cloneBaseBuildings(): BuildingEntry[] {
  return CLIFFSIDE_HARBOR_BUILDINGS.map(([x, z, height]) => [x, z, height]);
}

function cloneBaseTrees(): CliffsideGridPoint[] {
  return CLIFFSIDE_HARBOR_TREES.map((tree) => ({ x: tree.x, z: tree.z }));
}

function cloneBaseGardens(): CliffsideGardenPlotSpec[] {
  return CLIFFSIDE_GARDEN_PLOTS.map((plot) => ({ ...plot }));
}

function cloneBaseDocks(): CliffsideGridPoint[] {
  return CLIFFSIDE_HARBOR_ANCHORS.dock.cells.map((cell) => ({
    x: cell.x,
    z: cell.z,
  }));
}

function heightsFromBuildings(buildings: readonly BuildingEntry[]): Array<[string, number]> {
  return buildings.map(([x, z, height]) => [pointKey(x, z), height]);
}

function cloneBuildState(state: ShoreBuildState): ShoreBuildState {
  return {
    buildings: state.buildings.map(
      ([x, z, height]) => [x, z, height] as BuildingEntry
    ),
    trees: state.trees.map((tree) => ({ x: tree.x, z: tree.z })),
    gardens: state.gardens.map((plot) => ({ ...plot })),
    docks: state.docks.map((dock) => ({ x: dock.x, z: dock.z })),
    moved: state.moved.map((move) => ({
      ...move,
      from: { ...move.from },
      to: { ...move.to },
    })),
  };
}

function isReservedCell(x: number, z: number): boolean {
  if (!inBounds(x, z)) return true;
  const key = pointKey(x, z);
  if (BRIDGE_CELL_KEYS.has(key)) return true;
  if (STAIR_CELL_KEYS.has(key)) return true;
  if (key === STOREHOUSE_KEY) return true;
  if (isCliffsideWorkCell(x, z)) return true;
  return false;
}

function isOccupied(
  state: ShoreBuildState,
  x: number,
  z: number,
  ignore: OccupancyIgnore = {}
): boolean {
  for (let index = 0; index < state.buildings.length; index += 1) {
    if (ignore.buildingIndex === index) continue;
    const [bx, bz] = state.buildings[index]!;
    if (bx === x && bz === z) return true;
  }
  for (let index = 0; index < state.trees.length; index += 1) {
    if (ignore.treeIndex === index) continue;
    const tree = state.trees[index]!;
    if (tree.x === x && tree.z === z) return true;
  }
  if (!ignore.allGardens) {
    for (const garden of state.gardens) {
      if (garden.x === x && garden.z === z) return true;
    }
  }
  return false;
}

function findBuildingIndex(
  state: ShoreBuildState,
  cell: CliffsideGridPoint
): number {
  return state.buildings.findIndex(
    ([x, z]) => x === cell.x && z === cell.z
  );
}

function countHeightNeighbors(
  state: ShoreBuildState,
  x: number,
  z: number,
  ignoreBuildingIndex: number
): number {
  let count = 0;
  const neighbors = new Set<string>();
  for (let index = 0; index < state.buildings.length; index += 1) {
    if (index === ignoreBuildingIndex) continue;
    const [bx, bz, height] = state.buildings[index]!;
    if (height < 1) continue;
    if (Math.abs(bx - x) + Math.abs(bz - z) === 1) {
      const key = pointKey(bx, bz);
      if (!neighbors.has(key)) {
        neighbors.add(key);
        count += 1;
      }
    }
  }
  return count;
}

function isValidDockTarget(
  state: ShoreBuildState,
  x: number,
  z: number,
  sourceBuildingIndex: number
): boolean {
  if (isReservedCell(x, z)) return false;
  if (terrainKindAt(x, z) !== "bank") return false;
  if (terrainElevationAt(x, z) !== 0) return false;
  if (!hasAdjacentWater(x, z) || !hasAdjacentLand(x, z)) return false;
  return !isOccupied(state, x, z, { buildingIndex: sourceBuildingIndex });
}

function isValidGardenTarget(
  state: ShoreBuildState,
  x: number,
  z: number,
  minWaterDistance: number
): boolean {
  if (isReservedCell(x, z)) return false;
  if (terrainKindAt(x, z) !== "meadow") return false;
  if (terrainElevationAt(x, z) !== 0) return false;
  if (waterDistanceAt(x, z) < minWaterDistance) return false;
  return !isOccupied(state, x, z, { allGardens: true });
}

function isValidTreeTarget(
  state: ShoreBuildState,
  x: number,
  z: number,
  sourceTreeIndex: number
): boolean {
  if (isReservedCell(x, z)) return false;
  if (terrainKindAt(x, z) !== "meadow") return false;
  if (terrainElevationAt(x, z) !== 0) return false;
  return !isOccupied(state, x, z, { treeIndex: sourceTreeIndex });
}

function isValidCottageTarget(
  state: ShoreBuildState,
  x: number,
  z: number,
  sourceBuildingIndex: number
): boolean {
  if (isReservedCell(x, z)) return false;
  if (terrainKindAt(x, z) !== "meadow") return false;
  if (terrainElevationAt(x, z) !== 0) return false;
  if (isOccupied(state, x, z, { buildingIndex: sourceBuildingIndex })) {
    return false;
  }
  // A second height neighbor turns a height-1 cottage into a market; only
  // host adjacency keeps the moved piece a cottage.
  return countHeightNeighbors(state, x, z, sourceBuildingIndex) <= 1;
}

function applyFarDock(
  state: ShoreBuildState,
  seed: number
): void {
  const source = state.docks[0];
  if (!source) return;
  const sourceIndex = findBuildingIndex(state, source);
  if (sourceIndex < 0) return;
  const sourceDistance = storeDistanceAt(source.x, source.z);
  const candidates: Array<{ x: number; z: number; distance: number }> = [];
  for (let z = 0; z < CLIFFSIDE_HARBOR_SIZE; z += 1) {
    for (let x = 0; x < CLIFFSIDE_HARBOR_SIZE; x += 1) {
      const distance = storeDistanceAt(x, z);
      if (distance <= sourceDistance) continue;
      if (!isValidDockTarget(state, x, z, sourceIndex)) continue;
      candidates.push({ x, z, distance });
    }
  }
  if (candidates.length === 0) return;

  // Prefer a nearby-but-clearly-farther harbor berth before reaching across
  // the map, while still varying the choice deterministically by seed.
  const near = candidates.filter(
    (candidate) => candidate.distance <= sourceDistance + 2
  );
  const far = candidates.filter(
    (candidate) => candidate.distance > sourceDistance + 2
  );
  const rng = createRng(seed, FAR_GROVE_SALT ^ 0x5bd1e995);
  const ordered = [
    ...shuffled(near, rng),
    ...shuffled(far, rng),
  ];
  for (const candidate of ordered) {
    if (!isValidDockTarget(state, candidate.x, candidate.z, sourceIndex)) {
      continue;
    }
    const [, , height] = state.buildings[sourceIndex]!;
    state.buildings[sourceIndex] = [candidate.x, candidate.z, height];
    const dockIndex = state.docks.findIndex(
      (dock) => dock.x === source.x && dock.z === source.z
    );
    if (dockIndex >= 0) {
      state.docks[dockIndex] = { x: candidate.x, z: candidate.z };
    }
    state.moved.push({
      kind: "dock",
      id: `dock-${source.x},${source.z}`,
      from: { x: source.x, z: source.z },
      to: { x: candidate.x, z: candidate.z },
    });
    return;
  }
}

function isConnectedGardenTriple(cells: readonly CliffsideGridPoint[]): boolean {
  if (cells.length !== 3) return false;
  const visited = new Set<number>([0]);
  const queue = [0];
  while (queue.length > 0) {
    const currentIndex = queue.pop()!;
    const current = cells[currentIndex]!;
    for (let nextIndex = 0; nextIndex < cells.length; nextIndex += 1) {
      if (visited.has(nextIndex)) continue;
      const next = cells[nextIndex]!;
      if (
        Math.max(Math.abs(current.x - next.x), Math.abs(current.z - next.z)) <=
        1
      ) {
        visited.add(nextIndex);
        queue.push(nextIndex);
      }
    }
  }
  return visited.size === cells.length;
}

function applyDryBeds(state: ShoreBuildState, seed: number): void {
  if (state.gardens.length === 0) return;
  const maxBaselineDistance = Math.max(
    ...state.gardens.map((plot) => waterDistanceAt(plot.x, plot.z))
  );
  const minWaterDistance = maxBaselineDistance + 1;
  const pool: CliffsideGridPoint[] = [];
  for (let z = 0; z < CLIFFSIDE_HARBOR_SIZE; z += 1) {
    for (let x = 0; x < CLIFFSIDE_HARBOR_SIZE; x += 1) {
      if (!isValidGardenTarget(state, x, z, minWaterDistance)) continue;
      pool.push({ x, z });
    }
  }
  if (pool.length < 3) return;

  const triples: CliffsideGridPoint[][] = [];
  for (let a = 0; a < pool.length - 2; a += 1) {
    for (let b = a + 1; b < pool.length - 1; b += 1) {
      for (let c = b + 1; c < pool.length; c += 1) {
        const cells = [pool[a]!, pool[b]!, pool[c]!];
        if (isConnectedGardenTriple(cells)) triples.push(cells);
      }
    }
  }
  if (triples.length === 0) return;

  const rng = createRng(seed, DRY_BEDS_SALT);
  for (const triple of shuffled(triples, rng)) {
    const valid = triple.every((cell) =>
      isValidGardenTarget(state, cell.x, cell.z, minWaterDistance)
    );
    if (!valid) continue;
    const sorted = [...triple].sort(
      (left, right) => left.x - right.x || left.z - right.z
    );
    const previous = state.gardens.map((plot) => ({
      x: plot.x,
      z: plot.z,
    }));
    state.gardens = state.gardens.map((plot, index) => ({
      ...plot,
      x: sorted[index]!.x,
      z: sorted[index]!.z,
    }));
    state.gardens.forEach((plot, index) => {
      const from = previous[index]!;
      if (from.x === plot.x && from.z === plot.z) return;
      state.moved.push({
        kind: "garden",
        id: plot.id,
        from,
        to: { x: plot.x, z: plot.z },
      });
    });
    return;
  }
}

function applyFarGrove(state: ShoreBuildState, seed: number): void {
  const rng = createRng(seed, FAR_GROVE_SALT);
  const treeOrder = shuffled(
    state.trees.map((_tree, index) => index),
    rng
  );
  const targetCount = 3;
  let movedCount = 0;
  for (const treeIndex of treeOrder) {
    if (movedCount >= targetCount) break;
    const source = state.trees[treeIndex];
    if (!source) continue;
    const sourceDistance = storeDistanceAt(source.x, source.z);
    const candidates: CliffsideGridPoint[] = [];
    for (let z = 0; z < CLIFFSIDE_HARBOR_SIZE; z += 1) {
      for (let x = 0; x < CLIFFSIDE_HARBOR_SIZE; x += 1) {
        if (storeDistanceAt(x, z) < sourceDistance + 2) continue;
        if (!isValidTreeTarget(state, x, z, treeIndex)) continue;
        candidates.push({ x, z });
      }
    }
    if (candidates.length === 0) continue;
    for (const candidate of shuffled(candidates, rng)) {
      if (!isValidTreeTarget(state, candidate.x, candidate.z, treeIndex)) {
        continue;
      }
      state.trees[treeIndex] = { x: candidate.x, z: candidate.z };
      state.moved.push({
        kind: "tree",
        id: `tree-${source.x},${source.z}`,
        from: { x: source.x, z: source.z },
        to: { x: candidate.x, z: candidate.z },
      });
      movedCount += 1;
      break;
    }
  }
}

function applyCrowdedShelf(state: ShoreBuildState, seed: number): void {
  const rng = createRng(seed, CROWDED_SHELF_SALT);
  const preferredMovers = rng() < 0.5 ? 1 : 2;
  const shelves = shuffled(COTTAGE_SHELVES, rng);
  for (const shelf of shelves) {
    const hosts = shuffled(shelf, rng);
    for (const host of hosts) {
      const hostIndex = findBuildingIndex(state, host);
      if (hostIndex < 0) continue;
      const others = shuffled(
        shelf.filter(
          (cell) => cell.x !== host.x || cell.z !== host.z
        ),
        rng
      );
      if (others.length === 0) continue;
      const shelfKeys = new Set(
        shelf.map((cell) => pointKey(cell.x, cell.z))
      );
      const trial = cloneBuildState(state);
      const initialMovedCount = trial.moved.length;
      for (const sourceCell of others) {
        if (trial.moved.length - initialMovedCount >= preferredMovers) break;
        const sourceDistance =
          Math.abs(sourceCell.x - host.x) + Math.abs(sourceCell.z - host.z);
        if (sourceDistance <= 1) continue;
        const sourceIndex = findBuildingIndex(trial, sourceCell);
        if (sourceIndex < 0) continue;
        const targets = shuffled(
          CARDINAL_DIRECTIONS.map(([dx, dz]) => ({
            x: host.x + dx,
            z: host.z + dz,
          })).filter((cell) => {
            if (shelfKeys.has(pointKey(cell.x, cell.z))) return false;
            if (isReservedCell(cell.x, cell.z)) return false;
            if (terrainKindAt(cell.x, cell.z) !== "meadow") return false;
            if (terrainElevationAt(cell.x, cell.z) !== 0) return false;
            const targetDistance =
              Math.abs(cell.x - host.x) + Math.abs(cell.z - host.z);
            if (targetDistance >= sourceDistance) return false;
            if (
              isOccupied(trial, cell.x, cell.z, {
                buildingIndex: sourceIndex,
              })
            ) {
              return false;
            }
            return (
              countHeightNeighbors(
                trial,
                cell.x,
                cell.z,
                sourceIndex
              ) <= 1
            );
          }),
          rng
        );
        if (targets.length === 0) continue;
        const target = targets[0]!;
        const [, , height] = trial.buildings[sourceIndex]!;
        trial.buildings[sourceIndex] = [target.x, target.z, height];
        trial.moved.push({
          kind: "cottage",
          id: `cottage-${sourceCell.x},${sourceCell.z}`,
          from: { x: sourceCell.x, z: sourceCell.z },
          to: { x: target.x, z: target.z },
        });
      }
      if (trial.moved.length > initialMovedCount) {
        state.buildings = trial.buildings;
        state.trees = trial.trees;
        state.gardens = trial.gardens;
        state.docks = trial.docks;
        state.moved = trial.moved;
        return;
      }
    }
  }
}

function chooseArchetype(seed: number): CliffsideShoreArchetype {
  const index = mixSeed(seed, ARCHETYPE_SALT) % CLIFFSIDE_SHORE_ARCHETYPES.length;
  return CLIFFSIDE_SHORE_ARCHETYPES[index]!;
}

function baselineDefinition(seed: number): CliffsideShoreDefinition {
  const buildings = cloneBaseBuildings();
  return {
    seed,
    shortageArchetype: null,
    terrainRows: [...CLIFFSIDE_TERRAIN_ROWS],
    terrain: createCliffsideTerrain(),
    buildings,
    heights: heightsFromBuildings(buildings),
    trees: cloneBaseTrees(),
    gardens: cloneBaseGardens(),
    docks: cloneBaseDocks(),
    movedCells: [],
  };
}

/** Derives the deterministic Cliffside Harbor shore for a world seed. */
export function deriveCliffsideShore(
  seed: number = CLIFFSIDE_SHORE_BASELINE_SEED
): CliffsideShoreDefinition {
  const normalizedSeed = normalizeSeed(seed);
  if (normalizedSeed === CLIFFSIDE_SHORE_BASELINE_SEED) {
    return baselineDefinition(normalizedSeed);
  }
  const shortageArchetype = chooseArchetype(normalizedSeed);
  const state: ShoreBuildState = {
    buildings: cloneBaseBuildings(),
    trees: cloneBaseTrees(),
    gardens: cloneBaseGardens(),
    docks: cloneBaseDocks(),
    moved: [],
  };
  switch (shortageArchetype) {
    case "far-dock":
      applyFarDock(state, normalizedSeed);
      break;
    case "dry-beds":
      applyDryBeds(state, normalizedSeed);
      break;
    case "far-grove":
      applyFarGrove(state, normalizedSeed);
      break;
    case "crowded-shelf":
      applyCrowdedShelf(state, normalizedSeed);
      break;
  }
  return {
    seed: normalizedSeed,
    shortageArchetype,
    terrainRows: [...CLIFFSIDE_TERRAIN_ROWS],
    terrain: createCliffsideTerrain(),
    buildings: state.buildings,
    heights: heightsFromBuildings(state.buildings),
    trees: state.trees,
    gardens: state.gardens,
    docks: state.docks,
    movedCells: state.moved,
  };
}

/** Resolves the shortage metadata for a stored archetype without deriving shore. */
export function cliffsideShoreShortageForArchetype(
  archetype: CliffsideShoreArchetype | null | undefined
): CliffsideShoreShortage | null {
  if (!archetype) return null;
  const meta = CLIFFSIDE_SHORE_SHORTAGE_META[archetype];
  if (!meta) return null;
  return {
    archetype,
    label: meta.label,
    tradeId: meta.tradeId,
    buildingKind: meta.buildingKind,
  };
}

/**
 * Reports the seed's visible shortage and the first trade that answers it.
 * Seed 42 and non-finite seeds use the authored baseline and report null.
 */
export function resolveCliffsideShoreShortage(
  seed: number = CLIFFSIDE_SHORE_BASELINE_SEED
): CliffsideShoreShortage | null {
  const normalizedSeed = normalizeSeed(seed);
  if (normalizedSeed === CLIFFSIDE_SHORE_BASELINE_SEED) return null;
  const archetype = chooseArchetype(normalizedSeed);
  const meta = CLIFFSIDE_SHORE_SHORTAGE_META[archetype];
  return {
    archetype,
    label: meta.label,
    tradeId: meta.tradeId,
    buildingKind: meta.buildingKind,
  };
}

/** Short HUD label for the seed's visible shortage, or null for baseline. */
export function cliffsideShoreShortageLabel(
  seed: number = CLIFFSIDE_SHORE_BASELINE_SEED
): string | null {
  return resolveCliffsideShoreShortage(seed)?.label ?? null;
}

/** Reports a seed's shortage archetype and moved cells for HUD/trade reads. */
export function describeCliffsideShoreSeed(
  seed: number = CLIFFSIDE_SHORE_BASELINE_SEED
): CliffsideShoreSeedReport {
  const shore = deriveCliffsideShore(seed);
  return {
    seed: shore.seed,
    shortageArchetype: shore.shortageArchetype,
    movedCells: shore.movedCells.map((move) => ({
      ...move,
      from: { ...move.from },
      to: { ...move.to },
    })),
  };
}

function cloneAnchors(base: CliffsideHarborAnchors): CliffsideHarborAnchors {
  return {
    garden: {
      ...base.garden,
      plots: base.garden.plots.map((plot) => ({ ...plot })),
      stand: { ...base.garden.stand },
    },
    bridge: {
      ...base.bridge,
      cells: base.bridge.cells.map((cell) => ({ ...cell })),
      from: { ...base.bridge.from },
      to: { ...base.bridge.to },
    },
    delivery: {
      ...base.delivery,
      doorstep: { ...base.delivery.doorstep },
    },
    dock: {
      ...base.dock,
      cells: base.dock.cells.map((cell) => ({ ...cell })),
      water: { ...base.dock.water },
    },
    crane: {
      ...base.crane,
      dock: { ...base.crane.dock },
    },
    mill: {
      ...base.mill,
      waterCell: { ...base.mill.waterCell },
    },
  };
}

function worldYAt(x: number, z: number): number {
  const kind = terrainKindAt(x, z);
  if (kind === "water") return CLIFFSIDE_WATER_HEIGHT;
  if (kind === "hill" || kind === "cliff") return CLIFFSIDE_HILL_HEIGHT;
  return CLIFFSIDE_LAND_HEIGHT;
}

function worldCoordAt(cell: CliffsideGridPoint): {
  worldX: number;
  worldY: number;
  worldZ: number;
  elevation: number;
} {
  const halfOffset = (CLIFFSIDE_HARBOR_SIZE - 1) / 2;
  return {
    elevation: terrainElevationAt(cell.x, cell.z),
    worldX: cell.x - halfOffset,
    worldY: worldYAt(cell.x, cell.z),
    worldZ: cell.z - halfOffset,
  };
}

function resolveGardenStandForShore(
  shore: CliffsideShoreDefinition,
  center: CliffsideGridPoint
): CliffsideGridPoint {
  const occupied = new Set<string>();
  for (const [x, z] of shore.buildings) occupied.add(pointKey(x, z));
  for (const plot of shore.gardens) occupied.add(pointKey(plot.x, plot.z));
  for (const tree of shore.trees) occupied.add(pointKey(tree.x, tree.z));
  for (const [dx, dz] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ] as const) {
    const x = center.x + dx;
    const z = center.z + dz;
    if (!inBounds(x, z)) continue;
    if (terrainKindAt(x, z) === "water") continue;
    if (occupied.has(pointKey(x, z))) continue;
    return { x, z };
  }
  return { x: center.x, z: center.z };
}

/**
 * Seed-aware work anchors for Cliffside Harbor. Seed 42 reproduces the
 * authored anchors exactly; other seeds follow their derived dock/garden
 * cells while keeping bridges, stairs, storehouse, crane and mill fixed.
 */
export function resolveCliffsideShoreAnchors(
  seed: number = CLIFFSIDE_SHORE_BASELINE_SEED
): CliffsideHarborAnchors {
  const base = cloneAnchors(CLIFFSIDE_HARBOR_ANCHORS);
  const shore = deriveCliffsideShore(seed);
  const primaryDock = shore.docks[0] ?? base.dock;
  const dockWater =
    firstAdjacentWater(primaryDock.x, primaryDock.z) ?? base.dock.water;
  const dockWorld = worldCoordAt(primaryDock);
  const sortedPlots = [...shore.gardens].sort(
    (left, right) => left.x - right.x || left.z - right.z
  );
  const centerPlot =
    sortedPlots[Math.floor((sortedPlots.length - 1) / 2)] ??
    base.garden;
  const standalone = resolveGardenStandForShore(shore, centerPlot);
  const gardenWorld = worldCoordAt(centerPlot);

  return {
    ...base,
    garden: {
      ...base.garden,
      ...gardenWorld,
      x: centerPlot.x,
      z: centerPlot.z,
      plots: shore.gardens.map((plot) => ({ ...plot })),
      stand: standalone,
    },
    dock: {
      ...base.dock,
      ...dockWorld,
      x: primaryDock.x,
      z: primaryDock.z,
      cells: shore.docks.map((cell) => ({ ...cell })),
      water: dockWater,
    },
  };
}

/**
 * Area starter data and one-time place materialization for `/village`.
 *
 * Starter data is read only when a new game place is created or a legacy save
 * without structure placements is completed on load. After materialization,
 * the resolver, compiler, runtime, renderer and save/reload only read the
 * explicit placements stored on the editable place. Seed-aware Cliffside shore
 * variation runs here and nowhere else.
 */

import {
  CLIFFSIDE_HARBOR_ANCHORS,
  CLIFFSIDE_ROPE_BRIDGES,
  createCliffsideStairEntries,
  type CliffFacing,
} from "./cliffsidePreset";
import { createOpenWaterTerrain } from "./openWaterPreset";
import type { VillageLayoutId } from "./layouts";
import {
  candidateBridgeEndpoints,
  cloneVillagePlacement,
  createBridgePlacement,
  isBridgePlacement,
  isStructurePlacement,
  VILLAGE_STRUCTURE_DEFINITIONS,
  type BridgePlacement,
  type GridCell,
  type VillagePlacement,
} from "./placements";
import { resolveWorld } from "./resolve";
import {
  deriveCliffsideShore,
  cliffsideShoreShortageForArchetype,
  type CliffsideShoreArchetype,
} from "./shoreSeed";
import {
  materializeStarterStructurePlacements,
  type StarterStructureRequest,
} from "./environment";
import type { TerrainCell, TerrainKind, VillageWorldState } from "./world";

export const CLIFFSIDE_SHORE_BASELINE_SEED = 42;

export interface StarterPlacePayload {
  readonly terrain: TerrainCell[][];
  readonly heights: ReadonlyArray<readonly [string, number]>;
  readonly trees: readonly string[];
  readonly stairs: ReadonlyArray<readonly [string, CliffFacing]>;
  readonly structures: readonly StarterStructureRequest[];
  readonly bridges: readonly BridgePlacement[];
  readonly shortageArchetype: CliffsideShoreArchetype | null;
  readonly shortageLabel: string | null;
  /** Scenic height-classified landmark cells that never become sim sites. */
  readonly scenicLandmarkCells: ReadonlySet<string>;
}

function keyOf(cell: { x: number; z: number }): string {
  return `${cell.x},${cell.z}`;
}

function cloneTerrain(
  terrain: ReadonlyArray<ReadonlyArray<{ kind: TerrainKind; elevation: number }>>
): TerrainCell[][] {
  return terrain.map((row) =>
    row.map((cell) => ({ kind: cell.kind, elevation: cell.elevation }))
  );
}

function placementsFromRopeSpecs(
  specs: readonly {
    readonly cells: ReadonlyArray<{ x: number; z: number }>;
    readonly from: { x: number; z: number };
    readonly to: { x: number; z: number };
  }[]
): BridgePlacement[] {
  return specs.flatMap((spec) =>
    spec.cells.map((cell) =>
      createBridgePlacement({
        cell: { x: cell.x, z: cell.z },
        endpoints: [
          { x: spec.from.x, z: spec.from.z },
          { x: spec.to.x, z: spec.to.z },
        ],
        variant: "rope",
        status: "open",
      })
    )
  );
}

function structureRequestsForBuildings(options: {
  readonly terrain: ReadonlyArray<ReadonlyArray<{ kind: TerrainKind }>>;
  readonly buildings: ReadonlyArray<readonly [number, number, number]>;
  readonly docks: ReadonlyArray<{ x: number; z: number }>;
  readonly gardens: ReadonlyArray<{ x: number; z: number }>;
  readonly storeCell: { x: number; z: number };
  readonly millCell: { x: number; z: number };
}): StarterStructureRequest[] {
  const { terrain, buildings, docks, gardens, storeCell, millCell } = options;
  const dockKeys = new Set(docks.map(keyOf));
  const millKey = keyOf(millCell);
  const requests: StarterStructureRequest[] = [];

  for (const garden of [...gardens].sort(
    (left, right) => left.z - right.z || left.x - right.x
  )) {
    requests.push({
      id: `garden:${keyOf(garden)}`,
      kind: "garden",
      cell: { x: garden.x, z: garden.z },
    });
  }

  const sortedBuildings = [...buildings].sort(
    (left, right) => left[1] - right[1] || left[0] - right[0]
  );
  for (const [x, z, height] of sortedBuildings) {
    if (height !== 1) continue;
    const cell = { x, z };
    const key = keyOf(cell);
    if (!dockKeys.has(key)) continue;
    requests.push({
      id: `fishing:${key}`,
      kind: "dock",
      cell,
    });
  }

  requests.push({
    id: `store:${keyOf(storeCell)}`,
    kind: "store",
    cell: { x: storeCell.x, z: storeCell.z },
  });

  for (const [x, z, height] of sortedBuildings) {
    if (height !== 1) continue;
    const cell = { x, z };
    const key = keyOf(cell);
    if (dockKeys.has(key) || key === millKey) continue;
    const terrainKind = terrain[z]?.[x]?.kind;
    // Bridge deck water cells and cliff-shelf scenic cotttages stay
    // height-classified; accessible lowland cottage cells become home sites.
    if (terrainKind !== "meadow" && terrainKind !== "bank" && terrainKind !== "hill") {
      continue;
    }
    requests.push({
      id: `home:${key}`,
      kind: "cottage",
      cell,
    });
  }
  return requests;
}

function createCliffsideStarterPlaceData(
  seed: number
): StarterPlacePayload {
  const shore = deriveCliffsideShore(seed);
  const terrain = cloneTerrain(shore.terrain);
  const millCell = CLIFFSIDE_HARBOR_ANCHORS.mill;
  const storeCell = CLIFFSIDE_HARBOR_ANCHORS.delivery;
  const shortage = cliffsideShoreShortageForArchetype(
    shore.shortageArchetype
  );
  return {
    terrain,
    heights: shore.heights,
    trees: shore.trees.map((tree) => keyOf(tree)),
    stairs: createCliffsideStairEntries(),
    structures: structureRequestsForBuildings({
      terrain,
      buildings: shore.buildings,
      docks: shore.docks,
      gardens: shore.gardens,
      storeCell,
      millCell,
    }),
    bridges: placementsFromRopeSpecs(CLIFFSIDE_ROPE_BRIDGES),
    shortageArchetype: shore.shortageArchetype,
    shortageLabel: shortage?.label ?? null,
    scenicLandmarkCells: new Set([keyOf(millCell)]),
  };
}

function createOpenWaterStarterPlaceData(): StarterPlacePayload {
  return {
    terrain: createOpenWaterTerrain(),
    heights: [],
    trees: [],
    stairs: [],
    structures: [],
    bridges: [],
    shortageArchetype: null,
    shortageLabel: null,
    scenicLandmarkCells: new Set(),
  };
}

const STARTER_PLACE_BUILDERS: Readonly<
  Record<VillageLayoutId, (seed: number) => StarterPlacePayload>
> = {
  "cliffside-harbor": createCliffsideStarterPlaceData,
  "open-water": () => createOpenWaterStarterPlaceData(),
};

/** Builds the complete authored starter payload for one live area/seed. */
export function createStarterPlaceData(
  layout: VillageLayoutId,
  seed = CLIFFSIDE_SHORE_BASELINE_SEED
): StarterPlacePayload {
  const builder = STARTER_PLACE_BUILDERS[layout];
  if (!builder) {
    throw new Error(`unknown village area starter: ${String(layout)}`);
  }
  return builder(seed);
}

/** Deterministic starter terrain baseline used by save serialization. */
export function starterTerrainBaseline(
  layout: VillageLayoutId,
  seed: number
): TerrainCell[][] {
  return cloneTerrain(createStarterPlaceData(layout, seed).terrain);
}

export function sortVillagePlacements(
  placements: readonly VillagePlacement[]
): VillagePlacement[] {
  return [...placements].sort((left, right) => {
    const leftCell = left.cells[0];
    const rightCell = right.cells[0];
    return (
      (leftCell?.z ?? 0) - (rightCell?.z ?? 0) ||
      (leftCell?.x ?? 0) - (rightCell?.x ?? 0) ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
    );
  });
}

/**
 * Materializes a starter place: clones terrain/heights/trees/stairs into the
 * world state and computes explicit structure/bridge placements with stored
 * approach/facing from the shared resolver helpers.
 */
export function materializeStarterPlace(
  layout: VillageLayoutId,
  seed: number
): {
  readonly payload: StarterPlacePayload;
  readonly placements: readonly VillagePlacement[];
} {
  const payload = createStarterPlaceData(layout, seed);
  const heights = new Map<string, number>();
  for (const [key, height] of payload.heights) heights.set(key, height);
  const stairs = new Map<string, { facing: CliffFacing; complete: boolean }>();
  for (const [key, facing] of payload.stairs) {
    stairs.set(key, { facing, complete: true });
  }
  const tempPlace = {
    seed,
    size: payload.terrain.length,
    terrain: payload.terrain,
    heights,
    trees: new Set(payload.trees),
    stairs,
    placements: payload.bridges,
    revision: 0,
    version: 0,
  } as unknown as VillageWorldState;
  const resolved = materializeStarterStructurePlacements(
    tempPlace as never,
    payload.structures
  );
  return {
    payload,
    placements: sortVillagePlacements([
      ...payload.bridges,
      ...resolved.placements,
    ]),
  };
}

function cellInBounds(state: VillageWorldState, cell: GridCell): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.z) &&
    cell.x >= 0 &&
    cell.z >= 0 &&
    cell.x < state.size &&
    cell.z < state.size
  );
}

function adjacentWater(state: VillageWorldState, cell: GridCell): boolean {
  return [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].some(
    ([dx, dz]) =>
      state.terrain[cell.z + dz]?.[cell.x + dx]?.kind === "water"
  );
}

function requestCellStillValid(
  state: VillageWorldState,
  request: StarterStructureRequest,
  occupied: ReadonlySet<string>
): boolean {
  const cell = request.cell;
  if (!cellInBounds(state, cell)) return false;
  const key = keyOf(cell);
  if (occupied.has(key)) return false;
  if (state.trees.has(key) || state.stairs?.has(key)) return false;
  const terrain = state.terrain[cell.z]?.[cell.x];
  if (!terrain) return false;
  if (request.kind === "garden") {
    if (terrain.kind !== "meadow" && terrain.kind !== "bank") return false;
    return (state.heights.get(key) ?? 0) === 0;
  }
  if (request.kind === "dock") {
    if (terrain.kind === "bank") {
      if (!adjacentWater(state, cell)) return false;
    } else if (terrain.kind === "water") {
      const touchesLand = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dz]) => {
        const kind = state.terrain[cell.z + dz]?.[cell.x + dx]?.kind;
        return kind === "bank" || kind === "meadow" || kind === "hill";
      });
      if (!touchesLand) return false;
    } else {
      return false;
    }
  } else if (terrain.kind === "water" || terrain.kind === "cliff") {
    return false;
  }
  const expectedHeight = VILLAGE_STRUCTURE_DEFINITIONS[request.kind].footprintHeight;
  return (state.heights.get(key) ?? 0) === expectedHeight;
}

function hasStructurePlacement(state: VillageWorldState): boolean {
  return (state.placements ?? []).some(
    (placement) => isStructurePlacement(placement)
  );
}

function hasBridgePlacement(state: VillageWorldState): boolean {
  return (state.placements ?? []).some((placement) =>
    isBridgePlacement(placement)
  );
}

function bridgeStillValid(
  state: VillageWorldState,
  placement: BridgePlacement,
  occupied: ReadonlySet<string>
): boolean {
  const cell = placement.cells[0];
  if (!cell || !cellInBounds(state, cell)) return false;
  if (state.terrain[cell.z]?.[cell.x]?.kind !== "water") return false;
  const endpoints = placement.endpoints;
  return endpoints.every((endpoint) => {
    if (!cellInBounds(state, endpoint)) return false;
    const kind = state.terrain[endpoint.z]?.[endpoint.x]?.kind;
    return (
      kind !== undefined &&
      kind !== "water" &&
      kind !== "cliff" &&
      !occupied.has(keyOf(endpoint))
    );
  });
}

export interface CompletedPlaceStarter {
  readonly placements: readonly VillagePlacement[];
  readonly shortageArchetype: CliffsideShoreArchetype | null;
  readonly shortageLabel: string | null;
}

/**
 * Completes a loaded place that predates explicit structure placements. Runs
 * once at world/save load against the current edited terrain/heights and the
 * area starter gardens/docks/homes/store whose cells are still valid. Once
 * placements exist this is a no-op; the compiler never calls it.
 */
export function completeLoadedPlaceStarter(
  state: VillageWorldState,
  layout: VillageLayoutId
): CompletedPlaceStarter {
  if (hasStructurePlacement(state)) {
    return {
      placements: (state.placements ?? []).map(cloneVillagePlacement),
      shortageArchetype: state.shortageArchetype ?? null,
      shortageLabel: state.shortageLabel ?? null,
    };
  }
  // A materialized place can legally have zero remaining structures after the
  // player demolishes them. Suppressed ids prove that deletion; do not treat
  // the empty structure list as a legacy save that still needs starter fill.
  if ((state.suppressedStructureIds ?? []).length > 0) {
    return {
      placements: (state.placements ?? []).map(cloneVillagePlacement),
      shortageArchetype: state.shortageArchetype ?? null,
      shortageLabel: state.shortageLabel ?? null,
    };
  }
  const payload = createStarterPlaceData(layout, state.seed);
  const suppressedStructures = new Set(state.suppressedStructureIds ?? []);

  const existing = (state.placements ?? []).map(cloneVillagePlacement);
  const occupied = new Set<string>();
  for (const placement of existing) {
    for (const cell of placement.cells) occupied.add(keyOf(cell));
  }

  const requests = payload.structures.filter(
    (request) =>
      !suppressedStructures.has(request.id) &&
      requestCellStillValid(state, request, occupied)
  );
  const requestedCells = new Set(requests.map((request) => keyOf(request.cell)));
  const requestedIds = new Set(requests.map((request) => request.id));

  // Preserve simulation structures a legacy player stacked by hand (homes and
  // docks from heights) while never re-deriving the scenic mill landmark.
  const buildings = resolveWorldBuildings(state);
  for (const building of buildings) {
    const cell = { x: building.x, z: building.z };
    const key = keyOf(cell);
    if (payload.scenicLandmarkCells.has(key)) continue;
    if (requestedCells.has(key)) continue;
    if (building.kind !== "cottage" && building.kind !== "dock") continue;
    const kind = building.kind === "dock" ? "dock" : "cottage";
    const id = `${building.kind === "dock" ? "fishing" : "home"}:${key}`;
    if (requestedIds.has(id)) continue;
    const request: StarterStructureRequest = { id, kind, cell };
    if (suppressedStructures.has(id)) continue;
    if (!requestCellStillValid(state, request, occupied)) continue;
    requests.push(request);
    requestedCells.add(key);
    requestedIds.add(id);
  }

  let existingOrBridges = existing;
  const suppressedBridges = new Set(state.suppressedCrossingIds ?? []);
  if (!hasBridgePlacement(state)) {
    const validBridges = payload.bridges.filter(
      (placement) =>
        !suppressedBridges.has(placement.id) &&
        !suppressedBridges.has(keyOf(placement.cells[0]!))
    );
    existingOrBridges = [
      ...existing,
      ...validBridges.filter((placement) =>
        bridgeStillValid(state, placement, occupied)
      ),
    ];
  }

  const tempPlace = {
    ...state,
    placements: existingOrBridges,
  };
  const resolved = materializeStarterStructurePlacements(
    tempPlace as never,
    requests
  );
  const placements = sortVillagePlacements([
    ...existingOrBridges,
    ...resolved.placements,
  ]);
  return {
    placements,
    shortageArchetype: payload.shortageArchetype,
    shortageLabel: payload.shortageLabel,
  };
}

/** Height-classified building lookup used only by legacy save completion. */
function resolveWorldBuildings(
  state: VillageWorldState
): ReadonlyArray<{ x: number; z: number; kind: string }> {
  return resolveWorld(state).buildings;
}

/** Explicit bridges for an authored live layout (kept for tests/helpers). */
export function starterBridgePlacementsForLayout(
  layout: VillageLayoutId = "cliffside-harbor"
): BridgePlacement[] {
  return [...createStarterPlaceData(layout, CLIFFSIDE_SHORE_BASELINE_SEED).bridges];
}

/**
 * Classic generated-island starter bridge: the water cell closest to the
 * island center that has two opposite walkable banks. Test-fixture helper only;
 * the classic island is not a playable area.
 */
export function classicStarterBridgePlacement(
  state: VillageWorldState
): BridgePlacement | null {
  const center = (state.size - 1) / 2;
  const candidates: Array<{ cell: { x: number; z: number }; dist: number }> = [];
  for (let z = 0; z < state.size; z += 1) {
    for (let x = 0; x < state.size; x += 1) {
      if (state.terrain[z]?.[x]?.kind !== "water") continue;
      candidates.push({
        cell: { x, z },
        dist: (x - center) ** 2 + (z - center) ** 2,
      });
    }
  }
  candidates.sort(
    (left, right) =>
      left.dist - right.dist ||
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x
  );
  const terrainIsWalkable = (cell: { x: number; z: number }): boolean => {
    if (
      !Number.isInteger(cell.x) ||
      !Number.isInteger(cell.z) ||
      cell.x < 0 ||
      cell.z < 0 ||
      cell.x >= state.size ||
      cell.z >= state.size
    ) {
      return false;
    }
    const kind = state.terrain[cell.z]?.[cell.x]?.kind;
    return kind !== undefined && kind !== "water" && kind !== "cliff";
  };
  for (const candidate of candidates) {
    const endpoints = candidateBridgeEndpoints(candidate.cell, terrainIsWalkable);
    if (!endpoints) continue;
    return createBridgePlacement({
      cell: candidate.cell,
      endpoints,
      variant: "rope",
      status: "open",
    });
  }
  return null;
}

export { isStructurePlacement };

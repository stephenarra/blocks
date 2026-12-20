import { willowPool } from "./discoveries";
import { evaluateVillageEcosystem, type VillageEcosystem } from "./ecosystem";
import { hasBrookBridgeCrossing } from "./paleFog";
import {
  floodVillageHomeLandComponent,
  hasAdjacentVillageWater,
} from "./exploration";
import {
  buildVillagePathGraph,
  entriesReach,
  type VillagePathGraph,
} from "./pathfinding";
import {
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageTile,
  type VillageWorld,
} from "./schema";

/**
 * Cast watercolor pigment & folk-tale spatial superstitions.
 *
 * The picture carries the signal: each named neighbor holds a signature
 * watercolor pigment whose wetness is read from the real tile and building
 * layout. Crisp pigment sits on dry, connected, sheltered ground; damp pigment
 * bleeds where water, walls or crowding press in; washed pigment pales when the
 * layout leaves the person hungry, homeless or cut off. Everything here is pure
 * and deterministic so the 3D scene, tests and previews share one reading.
 */

export const PIGMENT_CAST_IDS = [
  "rabbit",
  "hedgehog",
  "otter",
  "badger",
] as const;
export type PigmentCastId = (typeof PIGMENT_CAST_IDS)[number];

export const PIGMENT_NAMES = {
  rabbit: "madder",
  hedgehog: "ochre",
  otter: "indigo",
  badger: "umber",
} as const;
export type PigmentName = (typeof PIGMENT_NAMES)[PigmentCastId];

export const PIGMENT_HEX: Record<PigmentCastId, string> = {
  rabbit: "#913d28",
  hedgehog: "#bd8949",
  otter: "#517783",
  badger: "#73513a",
};

export const PIGMENT_STATES = ["crisp", "damp", "washed"] as const;
export type PigmentState = (typeof PIGMENT_STATES)[number];

export const PIGMENT_SATURATION: Record<PigmentState, number> = {
  crisp: 1,
  damp: 0.55,
  washed: 0.25,
};

export const PIGMENT_BLEED_RADIUS: Record<PigmentState, number> = {
  crisp: 0,
  damp: 0.55,
  washed: 0.9,
};

export const PIGMENT_SUPERSTITIONS = {
  rabbit: "dry-table",
  hedgehog: "sheltered-seedling",
  otter: "open-water-sight",
  badger: "dry-stone-plumb",
} as const;
export type PigmentSuperstitionId =
  (typeof PIGMENT_SUPERSTITIONS)[PigmentCastId];

export interface CastPigmentSuperstition {
  /** Machine-readable folk-tale rule ID. */
  id: PigmentSuperstitionId;
  /** Concise spatial reading behind the current pigment state. */
  reason: string;
}

export interface CastPigmentState {
  personId: PigmentCastId;
  pigment: PigmentName;
  pigmentHex: string;
  state: PigmentState;
  /** 0..1 pigment richness: crisp 1, damp 0.55, washed 0.25. */
  saturation: number;
  /** 0..1 wet-bleed reach: 0 while crisp, larger when damp/washed. */
  bleedRadius: number;
  superstition: CastPigmentSuperstition;
}

export type CastPigmentStates = Record<PigmentCastId, CastPigmentState>;

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const SURROUNDING_OFFSETS: readonly { dx: number; dz: number }[] = [
  ...CARDINAL_OFFSETS,
  { dx: 1, dz: -1 },
  { dx: 1, dz: 1 },
  { dx: -1, dz: 1 },
  { dx: -1, dz: -1 },
];

/** A short Oren stone/mill walk is at most six Manhattan tiles from the hall. */
export const BADGER_SHORT_WALK = 6;

const makePigmentState = (
  personId: PigmentCastId,
  state: PigmentState,
  reason: string
): CastPigmentState => ({
  personId,
  pigment: PIGMENT_NAMES[personId],
  pigmentHex: PIGMENT_HEX[personId],
  state,
  saturation: PIGMENT_SATURATION[state],
  bleedRadius: PIGMENT_BLEED_RADIUS[state],
  superstition: { id: PIGMENT_SUPERSTITIONS[personId], reason },
});

const townHall = (world: VillageWorld): VillageBuilding | null => {
  const hall = world.buildings["town_center"];
  return hall?.kind === "town_center" ? hall : null;
};

const buildingsOfKind = (
  world: VillageWorld,
  kinds: readonly VillageBuilding["kind"][]
): VillageBuilding[] =>
  Object.values(world.buildings)
    .filter((building) => kinds.includes(building.kind))
    .sort((a, b) => a.id.localeCompare(b.id));

const entriesOf = (
  graph: VillagePathGraph,
  building: VillageBuilding
): readonly GridCoord[] => graph.buildingEntries[building.id] ?? [];

const reachableBetween = (
  graph: VillagePathGraph,
  a: VillageBuilding,
  b: VillageBuilding
): boolean =>
  entriesReach(graph, entriesOf(graph, a), entriesOf(graph, b));

const pathCells = (world: VillageWorld): GridCoord[] => {
  const cells: GridCoord[] = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (!tile.hasPath) continue;
    const cell = parseTileKey(key);
    if (cell) cells.push(cell);
  }
  return cells;
};

const adjacentTo = (
  world: VillageWorld,
  gx: number,
  gz: number,
  offsets: readonly { dx: number; dz: number }[],
  predicate: (cell: GridCoord, tile: VillageTile) => boolean
): boolean => {
  for (const offset of offsets) {
    const nx = gx + offset.dx;
    const nz = gz + offset.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (predicate({ gx: nx, gz: nz }, getTileAt(world, nx, nz))) {
      return true;
    }
  }
  return false;
};

const neighborHasWater = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean =>
  adjacentTo(
    world,
    gx,
    gz,
    CARDINAL_OFFSETS,
    (_cell, tile) => tile.terrain === "water"
  );

const isSolidWallTile = (tile: VillageTile): boolean =>
  tile.hasWall && !tile.hasPath;

interface WaterSite {
  gx: number;
  gz: number;
  bankGx: number;
  bankGz: number;
}

const sameCoord = (
  a: { gx: number; gz: number },
  b: { gx: number; gz: number }
): boolean => a.gx === b.gx && a.gz === b.gz;

const besideWaterSite = (cell: GridCoord, site: WaterSite): boolean => {
  const beside = (gx: number, gz: number) =>
    Math.max(Math.abs(cell.gx - gx), Math.abs(cell.gz - gz)) <= 1;
  return beside(site.gx, site.gz) || beside(site.bankGx, site.bankGz);
};

/** A path beside the water or its bank that can walk all the way to the hall. */
const siteCrossesToHall = (
  world: VillageWorld,
  graph: VillagePathGraph,
  hall: VillageBuilding,
  site: WaterSite
): boolean => {
  const hallEntries = entriesOf(graph, hall);
  return pathCells(world).some(
    (cell) =>
      besideWaterSite(cell, site) &&
      entriesReach(graph, [cell], hallEntries)
  );
};

/* -------------------------------------------------------------------------- */
/* Finch — Hearth Table (madder)                                              */
/* -------------------------------------------------------------------------- */

const hallBreadReachable = (
  world: VillageWorld,
  graph: VillagePathGraph,
  hall: VillageBuilding
): boolean => {
  const markets = buildingsOfKind(world, ["market"]);
  const mills = buildingsOfKind(world, ["mill"]);
  const hallEntries = entriesOf(graph, hall);
  return markets.some(
    (market) =>
      entriesReach(graph, hallEntries, entriesOf(graph, market)) &&
      mills.some((mill) =>
        entriesReach(graph, entriesOf(graph, market), entriesOf(graph, mill))
      )
  );
};

/** Water or a low, wet bank crowding the hall lane turns the tablecloth damp. */
const hallLaneIsWet = (world: VillageWorld, hall: VillageBuilding): boolean => {
  const hallTile = getTileAt(world, hall.gx, hall.gz);
  if (hallTile.terrain === "water" || hallTile.elevation === 0) return true;
  if (neighborHasWater(world, hall.gx, hall.gz)) return true;
  return pathCells(world)
    .filter(
      (cell) =>
        Math.max(Math.abs(cell.gx - hall.gx), Math.abs(cell.gz - hall.gz)) <= 2
    )
    .some((cell) => {
      const tile = getTileAt(world, cell.gx, cell.gz);
      if (tile.terrain === "water") return true;
      return neighborHasWater(world, cell.gx, cell.gz);
    });
};

const evaluateRabbit = (
  world: VillageWorld,
  graph: VillagePathGraph,
  hall: VillageBuilding | null,
  pool: ReturnType<typeof willowPool>
): CastPigmentState => {
  if (!hall) {
    return makePigmentState(
      "rabbit",
      "washed",
      "Finch's madder pales with no hall table to feed"
    );
  }
  const fishReaches = pool
    ? siteCrossesToHall(world, graph, hall, pool)
    : false;
  if (!hallBreadReachable(world, graph, hall) && !fishReaches) {
    return makePigmentState(
      "rabbit",
      "washed",
      "Finch's madder pales, hungry at an unconnected hall"
    );
  }
  if (hallLaneIsWet(world, hall)) {
    return makePigmentState(
      "rabbit",
      "damp",
      "Finch's madder dampens where water crowds the hall lane"
    );
  }
  return makePigmentState(
    "rabbit",
    "crisp",
    "Finch's madder stays crisp on a fed lane and dry hall doorstep"
  );
};

/* -------------------------------------------------------------------------- */
/* Milo — Sheltered Doorstep (ochre)                                          */
/* -------------------------------------------------------------------------- */

const isAdjacentToHall = (
  world: VillageWorld,
  building: VillageBuilding
): boolean =>
  adjacentTo(
    world,
    building.gx,
    building.gz,
    SURROUNDING_OFFSETS,
    (cell) => getBuildingAt(world, cell.gx, cell.gz)?.kind === "town_center"
  );

const evaluateHedgehog = (
  world: VillageWorld,
  graph: VillagePathGraph,
  hall: VillageBuilding | null,
  ecosystem: VillageEcosystem
): CastPigmentState => {
  const cottages = buildingsOfKind(world, ["cottage"]);
  if (cottages.length === 0) {
    return makePigmentState(
      "hedgehog",
      "washed",
      "Milo's ochre pales with no cottage door"
    );
  }
  if (!hall) {
    return makePigmentState(
      "hedgehog",
      "washed",
      "Milo's ochre pales with no hall lane to the cottage door"
    );
  }
  const hallEntries = entriesOf(graph, hall);
  const reachable = cottages.filter((cottage) =>
    entriesReach(graph, hallEntries, entriesOf(graph, cottage))
  );
  if (reachable.length === 0) {
    return makePigmentState(
      "hedgehog",
      "washed",
      "Milo's ochre pales, cottage door cut off from the hall"
    );
  }
  const homeLand = floodVillageHomeLandComponent(world, hall);
  const home =
    reachable.find((cottage) =>
      homeLand.has(tileKey(cottage.gx, cottage.gz))
    ) ?? reachable[0]!;
  const quality = ecosystem.cottageQualities[home.id];
  const sheltered = Boolean(quality?.sheltered) || isAdjacentToHall(world, home);
  const sunnyBed = Boolean(quality?.blooming);
  if (!sheltered && !sunnyBed) {
    return makePigmentState(
      "hedgehog",
      "damp",
      "Milo's ochre dampens in an exposed yard with no sunny flower bed"
    );
  }
  if (!sheltered) {
    return makePigmentState(
      "hedgehog",
      "damp",
      "Milo's ochre dampens in an exposed open yard"
    );
  }
  if (!sunnyBed) {
    return makePigmentState(
      "hedgehog",
      "damp",
      "Milo's ochre dampens with no sunny flower bed beside the door"
    );
  }
  return makePigmentState(
    "hedgehog",
    "crisp",
    "Milo's ochre stays crisp on a sheltered doorstep beside a sunny flower bed"
  );
};

/* -------------------------------------------------------------------------- */
/* Rook — Reflection-Watcher (indigo)                                         */
/* -------------------------------------------------------------------------- */

/** Deterministic open water bank fallback when no far-bank willow pool exists. */
const findOpenWaterSite = (world: VillageWorld): WaterSite | null => {
  const waterCells: GridCoord[] = [];
  for (const key of Object.keys(world.tiles)) {
    const cell = parseTileKey(key);
    if (!cell) continue;
    if (!isInVillageBounds(cell.gx, cell.gz, world.width, world.height)) {
      continue;
    }
    if (getTileAt(world, cell.gx, cell.gz).terrain !== "water") continue;
    waterCells.push(cell);
  }
  waterCells.sort((a, b) => a.gz - b.gz || a.gx - b.gx);
  for (const water of waterCells) {
    for (const offset of CARDINAL_OFFSETS) {
      const bankGx = water.gx + offset.dx;
      const bankGz = water.gz + offset.dz;
      if (!isInVillageBounds(bankGx, bankGz, world.width, world.height)) {
        continue;
      }
      const bank = getTileAt(world, bankGx, bankGz);
      if (bank.terrain === "water" || getBuildingAt(world, bankGx, bankGz)) {
        continue;
      }
      return {
        gx: water.gx,
        gz: water.gz,
        bankGx,
        bankGz,
      };
    }
  }
  return null;
};

/** Walls or crowded structures pinching the pool edge make Rook's pigment damp. */
const waterEdgeIsBlocked = (
  world: VillageWorld,
  site: WaterSite
): boolean => {
  if (
    isSolidWallTile(getTileAt(world, site.gx, site.gz)) ||
    isSolidWallTile(getTileAt(world, site.bankGx, site.bankGz))
  ) {
    return true;
  }
  const seen = new Set<string>([
    tileKey(site.gx, site.gz),
    tileKey(site.bankGx, site.bankGz),
  ]);
  let adjacentCottages = 0;
  for (const center of [
    { gx: site.gx, gz: site.gz },
    { gx: site.bankGx, gz: site.bankGz },
  ]) {
    for (const offset of CARDINAL_OFFSETS) {
      const nx = center.gx + offset.dx;
      const nz = center.gz + offset.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const key = tileKey(nx, nz);
      if (seen.has(key)) continue;
      seen.add(key);
      const tile = getTileAt(world, nx, nz);
      if (tile.terrain === "water") continue;
      if (isSolidWallTile(tile)) return true;
      const building = getBuildingAt(world, nx, nz);
      if (!building) continue;
      if (building.kind !== "cottage") return true;
      adjacentCottages += 1;
    }
  }
  return adjacentCottages >= 2;
};

const evaluateOtter = (
  world: VillageWorld,
  graph: VillagePathGraph,
  hall: VillageBuilding | null,
  site: WaterSite | null,
  hasWillowPool: boolean
): CastPigmentState => {
  if (!site) {
    return makePigmentState(
      "otter",
      "washed",
      "Rook's indigo pales with no open water in sight"
    );
  }
  if (!hall) {
    return makePigmentState(
      "otter",
      "washed",
      "Rook's indigo pales with no hall lane to the water"
    );
  }
  const crossingReachesHall =
    siteCrossesToHall(world, graph, hall, site) ||
    hasBrookBridgeCrossing(world);
  if (!crossingReachesHall) {
    return makePigmentState(
      "otter",
      "washed",
      hasWillowPool
        ? "Rook's indigo pales, cut off from the hall across an unbridged river"
        : "Rook's indigo pales, cut off from the hall across unbridged water"
    );
  }
  if (waterEdgeIsBlocked(world, site)) {
    return makePigmentState(
      "otter",
      "damp",
      "Rook's indigo dampens where walls or crowding pinch the water's edge"
    );
  }
  return makePigmentState(
    "otter",
    "crisp",
    "Rook's indigo stays crisp on an open pool bank with an unobstructed crossing"
  );
};

/* -------------------------------------------------------------------------- */
/* Oren — Dry-Stone Plumb (umber)                                             */
/* -------------------------------------------------------------------------- */

const evaluateBadger = (
  world: VillageWorld,
  graph: VillagePathGraph,
  hall: VillageBuilding | null
): CastPigmentState => {
  const works = buildingsOfKind(world, ["mill", "tower"]);
  if (works.length === 0) {
    return makePigmentState(
      "badger",
      "washed",
      "Oren's umber pales with no mill or stone work"
    );
  }
  const distanceToHall = (building: VillageBuilding): number =>
    hall
      ? Math.abs(building.gx - hall.gx) + Math.abs(building.gz - hall.gz)
      : 0;
  works.sort(
    (a, b) =>
      distanceToHall(a) - distanceToHall(b) || a.id.localeCompare(b.id)
  );
  const work = works[0]!;
  const workTile = getTileAt(world, work.gx, work.gz);
  if (
    workTile.terrain === "water" ||
    workTile.elevation === 0 ||
    hasAdjacentVillageWater(world, work.gx, work.gz)
  ) {
    return makePigmentState(
      "badger",
      "damp",
      "Oren's umber dampens on a low wet bank under the stone work"
    );
  }
  if (hall) {
    if (!reachableBetween(graph, hall, work)) {
      return makePigmentState(
        "badger",
        "damp",
        "Oren's umber dampens, stone work cut off from the hall walk"
      );
    }
    if (distanceToHall(work) > BADGER_SHORT_WALK) {
      return makePigmentState(
        "badger",
        "damp",
        "Oren's umber dampens with a long walk to the mill"
      );
    }
  } else {
    const hasNearbyLane = pathCells(world).some(
      (cell) =>
        Math.abs(cell.gx - work.gx) + Math.abs(cell.gz - work.gz) <=
        BADGER_SHORT_WALK
    );
    if (!hasNearbyLane) {
      return makePigmentState(
        "badger",
        "damp",
        "Oren's umber dampens with no short mill walk"
      );
    }
  }
  return makePigmentState(
    "badger",
    "crisp",
    work.kind === "mill"
      ? "Oren's umber stays crisp on dry ground with a short mill walk"
      : "Oren's umber stays crisp on dry ground with a short stone walk"
  );
};

/**
 * Reads every cast member's watercolor pigment state from the live layout.
 * Pure and deterministic: same world in, same four readings out.
 */
export function evaluateCastPigmentStates(
  world: VillageWorld
): CastPigmentStates {
  const graph = buildVillagePathGraph(world);
  const hall = townHall(world);
  const ecosystem = evaluateVillageEcosystem(world);
  const pool = willowPool(world);
  const site: WaterSite | null = pool
    ? {
        gx: pool.gx,
        gz: pool.gz,
        bankGx: pool.bankGx,
        bankGz: pool.bankGz,
      }
    : findOpenWaterSite(world);
  return {
    rabbit: evaluateRabbit(world, graph, hall, pool),
    hedgehog: evaluateHedgehog(world, graph, hall, ecosystem),
    otter: evaluateOtter(world, graph, hall, site, Boolean(pool)),
    badger: evaluateBadger(world, graph, hall),
  };
}

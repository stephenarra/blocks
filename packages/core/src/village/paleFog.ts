import { evaluateVillageEcosystem } from "./ecosystem";
import {
  buildVillagePathGraph,
  entriesReach,
  type VillagePathGraph,
} from "./pathfinding";
import {
  getBuildingAt,
  getTileAt,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";

/**
 * The Pale Fog (emotional weather, not combat).
 *
 * Every few seasons the Washing creeps in from the unpainted edge. Isolated or
 * unconnected buildings begin to fade toward blank paper, while connected
 * hearths, bridges and sheltered hubs hold their pigment together. The reading
 * is pure and deterministic: the same island always produces the same weather.
 */

export const PALE_FOG_MAX_FADING_CELLS = 28;
export const PALE_FOG_MAX_LANTERN_SPOTS = 18;

/**
 * The core spatial question of the glade: *Safety vs. Becoming*.
 *
 * Safety spends the day keeping pigment crisp inside walls and sheltered
 * hearths. Becoming spends it on bridges, lanterns, and open lanes that push
 * the painted edge outward into the Pale Fog. A balanced glade holds both.
 */
export const GLADE_STANCES = ["safety", "becoming", "balanced"] as const;
export type GladeStance = (typeof GLADE_STANCES)[number];
export type SafetyBecomingStance = GladeStance;

export interface GladeStanceSignals {
  wallCells: number;
  shelteredCottages: number;
  connectedCottages: number;
  bridgeCells: number;
  lanternSpots: number;
  outerLaneCells: number;
  outerBuildings: number;
}

export interface GladeStanceReading {
  stance: GladeStance;
  /** 0..99+ deterministic score for walls, sheltered hearths and guarded yards. */
  safetyScore: number;
  /** 0..99+ deterministic score for bridges, lanterns, lanes and outer reach. */
  becomingScore: number;
  /** Positive leans toward becoming, negative toward safety. */
  leaning: number;
  signals: GladeStanceSignals;
}

const STANCE_MARGIN = 0.75;
const STANCE_OUTER_DISTANCE = 5;

/** True when a bridge path tile spans two opposite sides of a water cell. */
const bridgeSpansWater = (world: VillageWorld, bridge: GridCoord): boolean => {
  const side = (gx: number, gz: number): boolean => {
    if (gx < 0 || gz < 0 || gx >= world.width || gz >= world.height) {
      return false;
    }
    const tile = getTileAt(world, gx, gz);
    return (
      tile.terrain !== "water" ||
      tile.hasPath ||
      Boolean(getBuildingAt(world, gx, gz))
    );
  };
  const north = side(bridge.gx, bridge.gz - 1);
  const south = side(bridge.gx, bridge.gz + 1);
  const east = side(bridge.gx + 1, bridge.gz);
  const west = side(bridge.gx - 1, bridge.gz);
  return (north && south) || (east && west);
};

/**
 * Fast emotional bridge feedback: true as soon as any bridge tile spans the
 * brook, before the lane reaches the willow pool or a market completes a sale.
 */
export const hasBrookBridgeCrossing = (world: VillageWorld): boolean =>
  bridgeCells(world).some((bridge) => bridgeSpansWater(world, bridge));

/**
 * Reads the glade's current *Safety vs. Becoming* stance from the live
 * layout. Pure and deterministic: walls and sheltered cottage hearths hold
 * pigment close (safety), while bridges, lanterns, lanes and reach beyond the
 * hall's radius push the painted edge outward (becoming).
 */
export function evaluateGladeStance(world: VillageWorld): GladeStanceReading {
  const graph = buildVillagePathGraph(world);
  const ecosystem = evaluateVillageEcosystem(world);
  const fog = evaluatePaleFog(world);
  const anchor = hearthOf(world);
  const anchorEntries = anchor ? entriesOf(graph, anchor) : [];
  const buildings = sortedBuildings(world);
  const cottages = buildings.filter((building) => building.kind === "cottage");
  const connectedCottages = cottages.filter(
    (cottage) =>
      anchor !== null &&
      entriesReach(graph, anchorEntries, entriesOf(graph, cottage))
  );
  const shelteredCottages = connectedCottages.filter(
    (cottage) =>
      Boolean(ecosystem.cottageQualities[cottage.id]?.sheltered) ||
      (anchor !== null &&
        Math.abs(cottage.gx - anchor.gx) + Math.abs(cottage.gz - anchor.gz) <=
          1)
  );

  let wallCells = 0;
  let bridgeCellsCount = 0;
  let outerLaneCells = 0;
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      const tile = getTileAt(world, gx, gz);
      if (tile.hasWall && !tile.hasPath) wallCells += 1;
      if (tile.terrain === "water" && tile.hasPath) bridgeCellsCount += 1;
      if (tile.hasPath && anchor) {
        const distance = Math.abs(gx - anchor.gx) + Math.abs(gz - anchor.gz);
        if (distance >= STANCE_OUTER_DISTANCE) outerLaneCells += 1;
      }
    }
  }

  const outerBuildings = buildings.filter((building) => {
    if (!anchor || building.id === anchor.id) return false;
    return (
      Math.abs(building.gx - anchor.gx) + Math.abs(building.gz - anchor.gz) >=
      STANCE_OUTER_DISTANCE
    );
  }).length;
  const lanternSpots = fog.heldLanternSpots.filter(
    (spot) => spot.kind === "bridge" || spot.kind === "hub"
  ).length;

  // Walls and sheltered hearths pin pigment close to the paper.
  const safetyScore = round3(
    wallCells * 1.0 +
      shelteredCottages.length * 1.2 +
      Math.min(0.4, Math.max(0, connectedCottages.length - shelteredCottages.length) * 0.1) +
      (anchor ? 0.25 : 0)
  );
  // Water crossings, outer lanes, and shelters along them push color outward.
  const becomingScore = round3(
    bridgeCellsCount * 1.35 +
      (fog.reconciledBridge ? 0.5 : 0) +
      Math.min(12, outerLaneCells) * 0.12 +
      Math.min(6, outerBuildings) * 0.25 +
      Math.min(6, lanternSpots) * 0.08
  );
  const leaning = round3(becomingScore - safetyScore);
  const stance: GladeStance =
    safetyScore - becomingScore >= STANCE_MARGIN
      ? "safety"
      : becomingScore - safetyScore >= STANCE_MARGIN
        ? "becoming"
        : "balanced";

  return {
    stance,
    safetyScore,
    becomingScore,
    leaning,
    signals: {
      wallCells,
      shelteredCottages: shelteredCottages.length,
      connectedCottages: connectedCottages.length,
      bridgeCells: bridgeCellsCount,
      lanternSpots,
      outerLaneCells,
      outerBuildings,
    },
  };
}

/** Alias with the story-bible name for the same pure spatial reading. */
export const evaluateSafetyVsBecoming = evaluateGladeStance;
export type SafetyBecomingReading = GladeStanceReading;

export type PaleFogFadingReason = "isolated-building" | "exposed-edge";

export interface PaleFogFadingCell {
  gx: number;
  gz: number;
  /** 0..1 pigment loss toward blank paper. */
  severity: number;
  reason: PaleFogFadingReason;
  buildingId?: string;
}

export type PaleFogLanternKind = "hearth" | "bridge" | "hub";

export interface PaleFogLanternSpot {
  gx: number;
  gz: number;
  kind: PaleFogLanternKind;
  /** 0..1 how strongly the lantern holds color. */
  strength: number;
}

export interface PaleFogReading {
  /** 0..1 washing intensity for the island. */
  intensity: number;
  /** True on a deterministic fog-tide day for this seed. */
  fogTide: boolean;
  /** Isolated buildings and exposed outer cells losing pigment. */
  fadingCells: PaleFogFadingCell[];
  /** Connected hearths, bridges and sheltered hubs holding color. */
  heldLanternSpots: PaleFogLanternSpot[];
  /** True when a bridged crossing connected to the hearth holds fog back. */
  reconciledBridge: boolean;
}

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

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const sortedBuildings = (world: VillageWorld): VillageBuilding[] =>
  Object.values(world.buildings).sort((a, b) => a.id.localeCompare(b.id));

/** The town hall hearth when present, otherwise the oldest home on the island. */
const hearthOf = (world: VillageWorld): VillageBuilding | null => {
  const hall = world.buildings["town_center"];
  if (hall?.kind === "town_center") return hall;
  const buildings = sortedBuildings(world);
  return (
    buildings.find((building) => building.kind === "cottage") ??
    buildings[0] ??
    null
  );
};

const entriesOf = (
  graph: VillagePathGraph,
  building: VillageBuilding
): readonly GridCoord[] => graph.buildingEntries[building.id] ?? [];

/**
 * A deterministic fog-tide day, seeded by the island so the same save keeps
 * the same rhythm. One in five seeds carries a tide.
 */
export const paleFogTideDay = (world: VillageWorld): boolean =>
  Math.abs(Math.trunc(world.seed)) % 5 === 0;

const bridgeCells = (world: VillageWorld): GridCoord[] => {
  const cells: GridCoord[] = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain !== "water" || !tile.hasPath) continue;
    const cell = parseTileKey(key);
    if (cell) cells.push(cell);
  }
  return cells.sort((a, b) => a.gz - b.gz || a.gx - b.gx);
};

const isBridgeReconciled = (
  world: VillageWorld,
  graph: VillagePathGraph,
  anchorEntries: readonly GridCoord[],
  bridge: GridCoord
): boolean => {
  if (anchorEntries.length === 0) return false;
  const key = tileKey(bridge.gx, bridge.gz);
  if (!graph.nodes.has(key)) return false;
  if (!entriesReach(graph, [bridge], anchorEntries)) return false;
  const sideConnected = (gx: number, gz: number): boolean => {
    if (gx < 0 || gz < 0 || gx >= world.width || gz >= world.height) {
      return false;
    }
    return (
      getTileAt(world, gx, gz).hasPath ||
      Boolean(getBuildingAt(world, gx, gz))
    );
  };
  const north = sideConnected(bridge.gx, bridge.gz - 1);
  const south = sideConnected(bridge.gx, bridge.gz + 1);
  const east = sideConnected(bridge.gx + 1, bridge.gz);
  const west = sideConnected(bridge.gx - 1, bridge.gz);
  return (north && south) || (east && west);
};

const exposedOuterCells = (
  world: VillageWorld,
  anchor: VillageBuilding | null
): PaleFogFadingCell[] => {
  const cells: PaleFogFadingCell[] = [];
  const cx = anchor ? anchor.gx : (world.width - 1) / 2;
  const cz = anchor ? anchor.gz : (world.height - 1) / 2;
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      const perimeter =
        gx === 0 ||
        gz === 0 ||
        gx === world.width - 1 ||
        gz === world.height - 1;
      if (!perimeter) continue;
      if (!world.tiles[tileKey(gx, gz)]) continue;
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water") continue;
      if (tile.hasPath || tile.hasWall) continue;
      if (getBuildingAt(world, gx, gz)) continue;
      let sheltered = false;
      for (const offset of SURROUNDING_OFFSETS) {
        const nx = gx + offset.dx;
        const nz = gz + offset.dz;
        if (nx < 0 || nz < 0 || nx >= world.width || nz >= world.height) {
          continue;
        }
        const neighbor = getTileAt(world, nx, nz);
        if (
          neighbor.hasPath ||
          neighbor.hasWall ||
          Boolean(getBuildingAt(world, nx, nz))
        ) {
          sheltered = true;
          break;
        }
      }
      if (sheltered) continue;
      const distance = Math.abs(gx - cx) + Math.abs(gz - cz);
      cells.push({
        gx,
        gz,
        severity: round3(
          clamp(0.28 + Math.min(0.18, distance / 40), 0.28, 0.46)
        ),
        reason: "exposed-edge",
      });
    }
  }
  return cells;
};

const lanternPriority: Record<PaleFogLanternKind, number> = {
  hearth: 0,
  bridge: 1,
  hub: 2,
};

/**
 * Evaluates the Pale Fog over the island. Pure and deterministic: same world
 * in, same reading out.
 */
export function evaluatePaleFog(world: VillageWorld): PaleFogReading {
  const graph = buildVillagePathGraph(world);
  const ecosystem = evaluateVillageEcosystem(world);
  const anchor = hearthOf(world);
  const anchorEntries = anchor ? entriesOf(graph, anchor) : [];
  const buildings = sortedBuildings(world);

  const fadingCells: PaleFogFadingCell[] = [];
  let isolatedBuildings = 0;
  for (const building of buildings) {
    if (anchor && building.id === anchor.id) continue;
    const connected =
      anchor !== null &&
      entriesReach(
        graph,
        anchorEntries,
        entriesOf(graph, building)
      );
    if (connected) continue;
    isolatedBuildings += 1;
    const distance = anchor
      ? Math.abs(building.gx - anchor.gx) + Math.abs(building.gz - anchor.gz)
      : 12;
    fadingCells.push({
      gx: building.gx,
      gz: building.gz,
      severity: round3(clamp(0.45 + Math.min(0.35, distance / 30), 0.45, 0.85)),
      reason: "isolated-building",
      buildingId: building.id,
    });
  }

  const exposed = exposedOuterCells(world, anchor);
  const exposedEdgeCount = exposed.length;
  fadingCells.push(...exposed);
  fadingCells.sort(
    (a, b) =>
      b.severity - a.severity ||
      a.gz - b.gz ||
      a.gx - b.gx ||
      (a.buildingId ?? "").localeCompare(b.buildingId ?? "") ||
      a.reason.localeCompare(b.reason)
  );
  const cappedFading = fadingCells.slice(0, PALE_FOG_MAX_FADING_CELLS);

  const spotByCell = new Map<string, PaleFogLanternSpot>();
  const addSpot = (spot: PaleFogLanternSpot) => {
    const key = tileKey(spot.gx, spot.gz);
    const existing = spotByCell.get(key);
    if (
      !existing ||
      lanternPriority[spot.kind] < lanternPriority[existing.kind] ||
      (lanternPriority[spot.kind] === lanternPriority[existing.kind] &&
        spot.strength > existing.strength)
    ) {
      spotByCell.set(key, {
        ...spot,
        strength: round3(clamp(spot.strength, 0, 1)),
      });
    }
  };

  if (anchor) {
    addSpot({
      gx: anchor.gx,
      gz: anchor.gz,
      kind: "hearth",
      strength: anchor.kind === "town_center" ? 1 : 0.82,
    });
  }

  const bridges = bridgeCells(world);
  let reconciledBridge = false;
  for (const bridge of bridges) {
    const reconciled = isBridgeReconciled(
      world,
      graph,
      anchorEntries,
      bridge
    );
    if (reconciled) reconciledBridge = true;
    addSpot({
      gx: bridge.gx,
      gz: bridge.gz,
      kind: "bridge",
      strength: reconciled ? 0.9 : 0.55,
    });
  }

  for (const building of buildings) {
    if (anchor && building.id === anchor.id) continue;
    const connected =
      anchor !== null &&
      entriesReach(graph, anchorEntries, entriesOf(graph, building));
    if (!connected) continue;
    if (building.kind === "cottage") {
      const sheltered = Boolean(
        ecosystem.cottageQualities[building.id]?.sheltered
      );
      addSpot({
        gx: building.gx,
        gz: building.gz,
        kind: "hub",
        strength: sheltered ? 0.78 : 0.6,
      });
    } else if (building.kind === "market") {
      addSpot({
        gx: building.gx,
        gz: building.gz,
        kind: "hub",
        strength: 0.74,
      });
    } else if (building.kind === "mill") {
      const sheltered = Boolean(
        ecosystem.millShelter[building.id]?.sheltered
      );
      addSpot({
        gx: building.gx,
        gz: building.gz,
        kind: "hub",
        strength: sheltered ? 0.72 : 0.56,
      });
    } else if (building.kind === "tower") {
      addSpot({
        gx: building.gx,
        gz: building.gz,
        kind: "hub",
        strength: 0.66,
      });
    }
  }

  const heldLanternSpots = [...spotByCell.values()]
    .sort(
      (a, b) =>
        lanternPriority[a.kind] - lanternPriority[b.kind] ||
        b.strength - a.strength ||
        a.gz - b.gz ||
        a.gx - b.gx
    )
    .slice(0, PALE_FOG_MAX_LANTERN_SPOTS);

  const fogTide = paleFogTideDay(world);
  const connectedRatio =
    buildings.length === 0
      ? 0
      : (buildings.length - isolatedBuildings) / buildings.length;
  const isolationPressure =
    buildings.length === 0
      ? 0.14
      : (isolatedBuildings / buildings.length) * 0.36;
  const edgePressure = Math.min(0.14, exposedEdgeCount * 0.02);
  const tidePressure =
    (fogTide ? 0.16 : 0) + (world.timeOfDay === "dusk" ? 0.05 : 0);
  const bridgeRelief = reconciledBridge ? 0.12 : 0;
  const lanternRelief = Math.min(0.14, heldLanternSpots.length * 0.022);
  const warmthRelief = connectedRatio * 0.16;
  const hearthRelief = anchor ? 0.04 : 0;
  const intensity = round3(
    clamp(
      0.36 +
        tidePressure +
        isolationPressure +
        edgePressure -
        warmthRelief -
        bridgeRelief -
        lanternRelief -
        hearthRelief,
      0.08,
      0.95
    )
  );

  return {
    intensity,
    fogTide,
    fadingCells: cappedFading,
    heldLanternSpots,
    reconciledBridge,
  };
}

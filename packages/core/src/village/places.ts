import {
  getBuildingAt,
  getTileAt,
  gridToWorldXZ,
  isInVillageBounds,
  type GridCoord,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageWorld,
} from "./schema";

/**
 * Authored facts about each building place: how its art is posed, what it
 * blocks, where its entrance is, and where its door leaf sits. Placement,
 * routing and rendering read these records instead of repeating coordinates.
 */
export type FootprintBox = [number, number, number, number];

export interface PlaceEntrance {
  /** Local u,v of the threshold (matches the exported Threshold locator). */
  threshold: readonly [number, number];
  foot: readonly [number, number];
  finish: readonly [number, number];
  thresholdLift: number;
  footLift: number;
}

export interface DoorPlacement {
  /** Hinge pivot in building-local units. */
  hinge: readonly [number, number, number];
  /** Leaf width and height in building-local units. */
  leaf: readonly [number, number];
  /** Centre of the dark opening revealed when the leaf swings. */
  recess: readonly [number, number, number];
  /** Opening width and height in building-local units. */
  opening: readonly [number, number];
  /** Maximum rendered swing in radians at open = 1. */
  maxSwing: number;
}

export interface BuildingPlaceDefinition {
  baseScale: number;
  /** Extra art yaw added to the quarter turn. */
  yawOffset: number;
  footprint: readonly FootprintBox[];
  entrance?: PlaceEntrance;
  /** Only places with an animated leaf carry door visual placement. */
  door?: DoorPlacement;
}

const cottageFootprint: readonly FootprintBox[] = [
  [-0.91, -0.55, 0.91, 0.55],
  [-0.24, 0.58, 0.11, 0.74],
  [0.107, 0.78, 0.227, 0.904],
  [0.623, 0.78, 0.743, 0.904],
];
const marketFootprint: readonly FootprintBox[] = [
  [-0.74, -0.68, 0.74, 0.77],
  [-1, 0.6, -0.88, 0.72],
  [-0.63, 0.96, -0.37, 1.22],
];
const squareFootprint: readonly FootprintBox[] = [[-0.65, -0.65, 0.65, 0.65]];

const homeEntrance: PlaceEntrance = {
  threshold: [0.425, 0.85],
  foot: [0.425, 1.02],
  finish: [0.425, 1.24],
  thresholdLift: 0.162,
  footLift: 0.09,
};

export const BUILDING_PLACES: Record<
  VillageBuildingKind,
  BuildingPlaceDefinition
> = {
  town_center: {
    baseScale: 0.64,
    yawOffset: 0.1,
    footprint: cottageFootprint,
    entrance: homeEntrance,
  },
  cottage: {
    baseScale: 0.64,
    yawOffset: 0.1,
    footprint: cottageFootprint,
    entrance: homeEntrance,
    door: {
      hinge: [0.265, 0.4525, 0.636],
      leaf: [0.32, 0.565],
      recess: [0.425, 0.4525, 0.618],
      opening: [0.318, 0.566],
      maxSwing: 1.5,
    },
  },
  market: {
    baseScale: 0.64,
    yawOffset: -0.34,
    footprint: marketFootprint,
  },
  mill: {
    baseScale: 0.72,
    yawOffset: -0.24,
    footprint: squareFootprint,
  },
  tower: {
    baseScale: 0.68,
    yawOffset: 0,
    footprint: squareFootprint,
  },
};

export const getBuildingPlace = (
  kind: VillageBuildingKind
): BuildingPlaceDefinition => BUILDING_PLACES[kind];

export function buildingPose(
  b: VillageBuilding,
  width?: number,
  height?: number
) {
  const place = getBuildingPlace(b.kind);
  const yaw = (b.rotation * Math.PI) / 2 + place.yawOffset;
  const scale = place.baseScale * (1 + 0.06 * (b.floors - 1));
  const [x, z] = gridToWorldXZ(b.gx, b.gz, width, height);
  const c = Math.cos(yaw) * scale,
    s = Math.sin(yaw) * scale;
  return {
    x,
    z,
    yaw,
    scale,
    project: (u: number, v: number): [number, number] => [
      x + u * c + v * s,
      z - u * s + v * c,
    ],
  };
}

/** The cardinal lane cell directly in front of a building's local +v face. */
export function buildingFrontage(
  building: Pick<
    VillageBuilding,
    "kind" | "rotation" | "gx" | "gz" | "floors"
  >,
  width?: number,
  height?: number
): GridCoord {
  const { yaw } = buildingPose(building as VillageBuilding, width, height);
  const dx = Math.round(Math.sin(yaw));
  const dz = Math.round(Math.cos(yaw));
  return { gx: building.gx + dx, gz: building.gz + dz };
}

/** World-space threshold of a home, where its front door meets the steps. */
export function homeDoorWorld(
  building: VillageBuilding,
  width?: number,
  height?: number
): { x: number; z: number; lift: number } {
  const entrance = getBuildingPlace(building.kind).entrance;
  const pose = buildingPose(building, width, height);
  const [x, z] = pose.project(...(entrance?.threshold ?? [0, 0]));
  return {
    x,
    z,
    lift: (entrance?.thresholdLift ?? 0) * pose.scale,
  };
}

const candidateBuilding = (
  kind: VillageBuildingKind,
  gx: number,
  gz: number,
  rotation: VillageBuilding["rotation"]
): VillageBuilding => ({
  id: "_candidate",
  gx,
  gz,
  kind,
  color: "terracotta",
  floors: 1,
  roofStyle: "gable",
  rotation,
});

/**
 * Choose the quarter turn whose front faces the nearest lane, preferring a
 * clear frontage cell. Called while constructing placement commands so the
 * chosen rotation is explicit in the command and identical for every peer.
 */
export function bestBuildingRotation(
  world: VillageWorld,
  kind: VillageBuildingKind,
  gx: number,
  gz: number
): VillageBuilding["rotation"] {
  const pathCells: GridCoord[] = [];
  for (let z = 0; z < world.height; z += 1) {
    for (let x = 0; x < world.width; x += 1) {
      if (getTileAt(world, x, z).hasPath) pathCells.push({ gx: x, gz: z });
    }
  }
  const anchors = Object.values(world.buildings)
    .filter(
      (building) =>
        building.kind === "town_center" || building.id === "hearth_cottage"
    )
    .map((building) => ({ gx: building.gx, gz: building.gz }));

  let best: VillageBuilding["rotation"] = 0;
  let bestScore = Infinity;
  for (const rotation of [0, 1, 2, 3] as const) {
    const candidate = candidateBuilding(kind, gx, gz, rotation);
    const front = buildingFrontage(candidate, world.width, world.height);
    let score = 0;
    let frontageClear = true;
    let frontHasPath = false;
    if (!isInVillageBounds(front.gx, front.gz, world.width, world.height)) {
      score += 2000;
      frontageClear = false;
    } else {
      const tile = getTileAt(world, front.gx, front.gz);
      frontHasPath = tile.hasPath;
      if (tile.terrain === "water" && !tile.hasPath) {
        score += 900;
        frontageClear = false;
      } else if (tile.terrain === "water") {
        score += 120;
      }
      if (tile.hasWall && !tile.hasPath) {
        score += 160;
        frontageClear = false;
      }
      const occupant = getBuildingAt(world, front.gx, front.gz);
      if (occupant && !(occupant.gx === gx && occupant.gz === gz)) {
        score += 1200;
        frontageClear = false;
      }
    }
    if (frontHasPath) {
      score -= 8;
    } else {
      let nearest = Infinity;
      for (const cell of pathCells) {
        const distance =
          Math.abs(cell.gx - front.gx) + Math.abs(cell.gz - front.gz);
        if (distance < nearest) nearest = distance;
      }
      for (const anchor of anchors) {
        const distance = Math.max(
          0,
          Math.abs(anchor.gx - front.gx) +
            Math.abs(anchor.gz - front.gz) -
            1
        );
        if (distance < nearest) nearest = distance;
      }
      score += nearest === Infinity ? 240 : nearest;
      if (!frontageClear) score += 24;
    }
    if (kind === "market") {
      // Keep a market's kitchen garden side on open meadow when possible.
      const yaw = (rotation * Math.PI) / 2;
      const dx = Math.round(Math.cos(yaw));
      const dz = -Math.round(Math.sin(yaw));
      for (const step of [1, 2]) {
        const gardenGx = gx + step * dx;
        const gardenGz = gz + step * dz;
        let gardenOpen = false;
        if (
          isInVillageBounds(gardenGx, gardenGz, world.width, world.height)
        ) {
          const gardenTile = getTileAt(world, gardenGx, gardenGz);
          const occupant = getBuildingAt(world, gardenGx, gardenGz);
          gardenOpen =
            gardenTile.terrain === "meadow" &&
            !gardenTile.hasWall &&
            !gardenTile.hasPath &&
            gardenTile.foliage !== "trees" &&
            !(occupant && !(occupant.gx === gx && occupant.gz === gz));
        }
        if (!gardenOpen) score += 240;
      }
    }
    // Slight preference for the south-facing default when choices tie.
    score += rotation * 0.01;
    if (score < bestScore) {
      bestScore = score;
      best = rotation;
    }
  }
  return best;
}

export const hasFlowersOnFrontage = (
  world: VillageWorld,
  home: VillageBuilding
): boolean => {
  const front = buildingFrontage(home, world.width, world.height);
  if (!isInVillageBounds(front.gx, front.gz, world.width, world.height)) {
    return false;
  }
  return getTileAt(world, front.gx, front.gz).foliage === "flowers";
};

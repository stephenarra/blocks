import {
  gridToWorldXZ,
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  type GridCoord,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageWorld,
} from "./schema";

export function buildingPose(
  b: VillageBuilding,
  width?: number,
  height?: number
) {
  const base = b.kind === "mill" ? 0.72 : b.kind === "tower" ? 0.68 : 0.64;
  const offset =
    b.kind === "market"
      ? -0.34
      : b.kind === "mill"
      ? -0.24
      : b.kind === "cottage" || b.kind === "town_center"
      ? 0.1
      : 0;
  const yaw = (b.rotation * Math.PI) / 2 + offset;
  const scale = base * (1 + 0.06 * (b.floors - 1));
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

export type Stop = { x: number; z: number; lift: number };
type BuildingRotation = VillageBuilding["rotation"];

/** Local door and step points shared by routes, placement and door animation. */
export const HOME_ENTRANCE = {
  threshold: [0.425, 0.85] as const,
  foot: [0.425, 1.02] as const,
  finish: [0.425, 1.24] as const,
};

/** The cardinal lane cell directly in front of a building's local +v face. */
export function buildingFrontage(
  building: Pick<VillageBuilding, "kind" | "rotation" | "gx" | "gz" | "floors">,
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
): Stop {
  const pose = buildingPose(building, width, height);
  const [x, z] = pose.project(...HOME_ENTRANCE.threshold);
  return { x, z, lift: 0.162 * pose.scale };
}

const candidateBuilding = (
  kind: VillageBuildingKind,
  gx: number,
  gz: number,
  rotation: BuildingRotation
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
 * clear frontage cell. Existing paths win over an open-ended connection to the
 * founding hall, and blocked or watery frontages are avoided.
 */
export function bestBuildingRotation(
  world: VillageWorld,
  kind: VillageBuildingKind,
  gx: number,
  gz: number
): BuildingRotation {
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

  let best: BuildingRotation = 0;
  let bestScore = Infinity;
  for (const rotation of [0, 1, 2, 3] as const) {
    const candidate = candidateBuilding(kind, gx, gz, rotation);
    const front = buildingFrontage(candidate, world.width, world.height);
    let score = 0;
    let frontageClear = true;
    let frontHasPath = false;
    if (
      !isInVillageBounds(front.gx, front.gz, world.width, world.height)
    ) {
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
      if (
        occupant &&
        !(occupant.gx === gx && occupant.gz === gz)
      ) {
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
    // Slight preference for the south-facing default when choices tie.
    score += rotation * 0.01;
    if (score < bestScore) {
      bestScore = score;
      best = rotation;
    }
  }
  return best;
}

export type Visit = {
  porch: Stop[];
  stall: Stop[];
  stage: "depart" | "lane" | "approach" | "handoff" | "leave" | "home";
  distance: number;
  heading: number;
  signature: string;
};
export const HANDOFF_SECONDS = 1.15;
export const marketVisitor = [0, 1.09] as const;
export const marketVendor = [-0.5, 1.09] as const;
export const visitKey = (a: VillageBuilding, b: VillageBuilding) =>
  [a, b]
    .map((v) => [v.gx, v.gz, v.rotation, v.floors, v.kind].join(","))
    .join("/");

type Box = [number, number, number, number];
const cottage: Box[] = [
  [-0.91, -0.55, 0.91, 0.55],
  [-0.24, 0.58, 0.11, 0.74],
  [0.107, 0.78, 0.227, 0.904],
  [0.623, 0.78, 0.743, 0.904],
];
export const gardenFootprint: Box = [-0.49, -0.46, 0.64, 0.46];
const market: Box[] = [
  [-0.74, -0.68, 0.74, 0.77],
  [-1, 0.6, -0.88, 0.72],
  [-0.63, 0.96, -0.37, 1.22],
];
const other: Box[] = [[-0.65, -0.65, 0.65, 0.65]];
// Clip the whole segment against each expanded rectangle, including turns
// taken in a single long tick. Work in the local frame of each obstacle.
function intersects(
  x: number,
  z: number,
  u: number,
  v: number,
  [l, b, r, t]: Box,
  pad: number
) {
  let start = 0,
    end = 1;
  for (const [a, d, lo, hi] of [
    [x, u - x, l - pad, r + pad],
    [z, v - z, b - pad, t + pad],
  ] as const) {
    if (Math.abs(d) < 1e-8) {
      if (a < lo || a > hi) return false;
      continue;
    }
    const p = (lo - a) / d,
      q = (hi - a) / d;
    start = Math.max(start, Math.min(p, q));
    end = Math.min(end, Math.max(p, q));
    if (start > end) return false;
  }
  return true;
}

export function pedestrianSpace(
  world: VillageWorld,
  beds: readonly { x: number; z: number; yaw: number }[] = []
) {
  // Lane-only legacy maps have no ground on which to walk around a building.
  const laneOnly = !Object.values(world.tiles).some(
    (tile) => !tile.hasPath && tile.terrain !== "water"
  );
  const obstacles = Object.values(world.buildings)
    .filter((b) => !laneOnly || !getTileAt(world, b.gx, b.gz).hasPath)
    .map((b) => {
      const { x, z, yaw, scale } = buildingPose(b, world.width, world.height);
      const c = Math.cos(yaw) / scale,
        s = Math.sin(yaw) / scale;
      const boxes =
        b.kind === "cottage" || b.kind === "town_center"
          ? cottage
          : b.kind === "market"
            ? market
            : other;
      return { x, z, scale, c, s, boxes };
    });
  for (const { x, z, yaw } of beds) {
    obstacles.push({
      x,
      z,
      scale: 1,
      c: Math.cos(yaw),
      s: Math.sin(yaw),
      boxes: [gardenFootprint],
    });
  }
  return (a: Stop, b: Stop, checkGround = true) => {
    for (const o of obstacles) {
      if (
        o.x < Math.min(a.x, b.x) - 1.2 ||
        o.x > Math.max(a.x, b.x) + 1.2 ||
        o.z < Math.min(a.z, b.z) - 1.2 ||
        o.z > Math.max(a.z, b.z) + 1.2
      )
        continue;
      const x = a.x - o.x,
        z = a.z - o.z,
        u = b.x - o.x,
        v = b.z - o.z;
      for (const box of o.boxes) {
        if (
          intersects(
            x * o.c - z * o.s,
            x * o.s + z * o.c,
            u * o.c - v * o.s,
            u * o.s + v * o.c,
            box,
            0.101 / o.scale
          )
        )
          return false;
      }
    }
    if (!checkGround) return true;
    const ox = (world.width - 1) / 2,
      oz = (world.height - 1) / 2;
    for (
      let gx = Math.ceil(Math.min(a.x, b.x) + ox - 0.61);
      gx <= Math.max(a.x, b.x) + ox + 0.61;
      gx++
    ) {
      for (
        let gz = Math.ceil(Math.min(a.z, b.z) + oz - 0.61);
        gz <= Math.max(a.z, b.z) + oz + 0.61;
        gz++
      ) {
        const tile = getTileAt(world, gx, gz);
        if (
          !tile.hasPath &&
          (tile.hasWall || tile.terrain === "water") &&
          intersects(
            a.x + ox,
            a.z + oz,
            b.x + ox,
            b.z + oz,
            [gx - 0.5, gz - 0.5, gx + 0.5, gz + 0.5],
            tile.hasWall ? 0.101 : 0
          )
        )
          return false;
      }
    }
    return true;
  };
}

export function laneStop(world: VillageWorld, cell: GridCoord): Stop {
  const [x, z] = gridToWorldXZ(cell.gx, cell.gz, world.width, world.height);
  return { x, z, lift: 0 };
}

export const span = (a: Stop, b: Stop) => Math.hypot(a.x - b.x, a.z - b.z);

// A tiny visibility graph connects the lane to the FRONT, even when the
// nearest tile is beside or behind the building. Only solve on dispatch.
export function approach(
  world: VillageWorld,
  building: VillageBuilding,
  cell: GridCoord,
  clear: ReturnType<typeof pedestrianSpace>
) {
  const { project, scale } = buildingPose(building, world.width, world.height);
  const point = (u: number, v: number, h = 0): Stop => {
    const [x, z] = project(u, v);
    return { x, z, lift: h * scale };
  };
  const home = building.kind === "cottage" || building.kind === "town_center";
  const finish = home ? point(...HOME_ENTRANCE.finish) : point(...marketVisitor);
  const tail = home
    ? [
        point(...HOME_ENTRANCE.foot, 0.09),
        point(...HOME_ENTRANCE.threshold, 0.162),
      ]
    : [];
  if (home && !clear(finish, tail[1]!)) return null;
  const nodes = [laneStop(world, cell), finish];
  for (const side of [-1, 1]) {
    for (const z of [-1, 0, 1.2]) nodes.push(point(1.22 * side, z));
  }
  if (!home) nodes.push(point(-1.22, 1.55), point(0, 1.55));
  return localRoute(nodes, clear, tail);
}

// The start and destination are followed by optional detour points.
export function localRoute(
  nodes: Stop[],
  clear: ReturnType<typeof pedestrianSpace>,
  tail: Stop[] = []
) {
  const costs = nodes.map(() => Infinity),
    prev = nodes.map(() => -1);
  const done = new Set<number>();
  costs[0] = 0;
  while (true) {
    let i = -1;
    for (let n = 0; n < nodes.length; n++)
      if (!done.has(n) && costs[n]! < (i < 0 ? Infinity : costs[i]!)) i = n;
    if (i < 0) return null;
    if (i === 1) break;
    done.add(i);
    for (let j = 0; j < nodes.length; j++) {
      if (done.has(j)) continue;
      const cost = costs[i]! + span(nodes[i]!, nodes[j]!);
      if (cost < costs[j]! && clear(nodes[i]!, nodes[j]!)) {
        costs[j] = cost;
        prev[j] = i;
      }
    }
  }
  for (let i = 1; i >= 0; i = prev[i]!) tail.unshift(nodes[i]!);
  return tail;
}

export function sampleWalk(points: Stop[], distance: number, reverse: boolean) {
  const step = reverse ? -1 : 1;
  for (let i = reverse ? points.length - 1 : 0; points[i + step]; i += step) {
    const a = points[i]!,
      b = points[i + step]!,
      length = span(a, b);
    if (distance < length) {
      const t = distance / length;
      return {
        worldX: a.x + (b.x - a.x) * t,
        worldZ: a.z + (b.z - a.z) * t,
        lift: a.lift + (b.lift - a.lift) * t,
        heading: Math.atan2(b.x - a.x, b.z - a.z),
      };
    }
    distance -= length;
  }
  return null;
}

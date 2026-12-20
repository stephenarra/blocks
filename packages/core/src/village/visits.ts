import {
  getTileAt,
  gridToWorldXZ,
  type GridCoord,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";
import { buildingPose, getBuildingPlace, type FootprintBox } from "./places";

export type Stop = { x: number; z: number; lift: number };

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

export const gardenFootprint: FootprintBox = [-0.49, -0.46, 0.64, 0.46];
// Clip the whole segment against each expanded rectangle, including turns
// taken in a single long tick. Work in the local frame of each obstacle.
function intersects(
  x: number,
  z: number,
  u: number,
  v: number,
  [l, b, r, t]: FootprintBox,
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
      const boxes = getBuildingPlace(b.kind).footprint;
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
  const entrance = getBuildingPlace(building.kind).entrance;
  const finish = entrance
    ? point(...entrance.finish)
    : point(...marketVisitor);
  const tail = entrance
    ? [
        point(...entrance.foot, entrance.footLift),
        point(...entrance.threshold, entrance.thresholdLift),
      ]
    : [];
  if (entrance && !clear(finish, tail[1]!)) return null;
  const nodes = [laneStop(world, cell), finish];
  for (const side of [-1, 1]) {
    for (const z of [-1, 0, 1.2]) nodes.push(point(1.22 * side, z));
  }
  if (!entrance) nodes.push(point(-1.22, 1.55), point(0, 1.55));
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

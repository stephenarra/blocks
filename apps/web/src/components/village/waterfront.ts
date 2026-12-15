import {
  getTileAt,
  gridToWorldXZ,
  type VillageWorld,
  type DerivedVillageFeatures,
} from "@blocks/core";
import type { PlaneGeometry } from "three";
import { deck, halfSpan } from "./crossing/brook";

// Match the two triangles in each PlaneGeometry cell after meadowSurface
// sculpts the bank. The field alone describes the riverbed below the paint.
export function surfaceY(surface: PlaneGeometry, x: number, z: number) {
  const {
    width,
    height,
    widthSegments: w,
    heightSegments: h,
  } = surface.parameters;
  const u = (x / width + 0.5) * w,
    v = (z / height + 0.5) * h;
  const i = Math.min(w - 1, Math.max(0, Math.floor(u))),
    j = Math.min(h - 1, Math.max(0, Math.floor(v)));
  const a = j * (w + 1) + i,
    du = u - i,
    dv = v - j;
  const p = surface.getAttribute("position");
  const b = p.getY(a + 1),
    c = p.getY(a + w + 1);
  return du + dv <= 1
    ? p.getY(a) * (1 - du - dv) + b * du + c * dv
    : p.getY(a + w + 2) * (du + dv - 1) + b * (1 - dv) + c * (1 - du);
}

export const bridgeHalfLength = 1.16;
export const spanScale: [number, number, number] = [bridgeHalfLength / halfSpan, 0.8, 0.56];
export function bridgeHeight(along: number) {
  return deck(along / spanScale[0]) * spanScale[1];
}
export const fisherScale = 0.52;
export const castDistance = 0.95;
export interface FishingSpot {
  key: string;
  role: "fisher";
  x: number;
  z: number;
  rotY: number;
  seatY: number;
  waterY: number;
}

export function fishingSpots(
  world: VillageWorld,
  features: DerivedVillageFeatures,
  surface: PlaneGeometry
) {
  const candidates: FishingSpot[] = [];
  const bridges = features.bridges.map((b) =>
    gridToWorldXZ(b.gx, b.gz, world.width, world.height)
  );
  const distance = (x: number, z: number) =>
    Math.min(
      Infinity,
      ...bridges.map(([bx, bz]) => Math.hypot(x - bx, z - bz))
    );
  const occupied = Object.values(world.buildings);
  for (let gz = 1; gz < world.height - 1; gz++)
    for (let gx = 1; gx < world.width - 1; gx++) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain !== "water" || tile.hasPath || tile.hasWall) continue;
      const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
      if (Math.hypot(wx, wz) > 7 || distance(wx, wz) < 1.55) continue;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const bank = getTileAt(world, gx + dx, gz + dz);
        if (
          bank.terrain !== "meadow" ||
          bank.hasWall ||
          bank.hasPath ||
          bank.foliage !== "none"
        )
          continue;
        if (
          occupied.some((b) => Math.hypot(b.gx - gx - dx, b.gz - gz - dz) < 1.4)
        )
          continue;
        for (const reach of [1, 1.1, 1.2, 1.3, 0.9]) {
          const x = wx + dx * reach,
            z = wz + dz * reach;
          const seatY = surfaceY(surface, x, z);
          if (seatY < 0.22 || distance(x, z) < 1.55) continue;
          const fx = x - dx * castDistance,
            fz = z - dz * castDistance;
          const waterY = surfaceY(surface, fx, fz);
          if (
            waterY > -0.03 ||
            surfaceY(surface, fx + dx * 0.15, fz + dz * 0.15) > -0.03
          )
            continue;
          candidates.push({
            role: "fisher",
            key: `fisher:${gx}:${gz}:${dx}:${dz}`,
            x,
            z,
            seatY,
            waterY,
            rotY: Math.atan2(-dx, -dz),
          });
          break;
        }
      }
    }
  candidates.sort((a, b) => distance(a.x, a.z) - distance(b.x, b.z));
  const spots: FishingSpot[] = [];
  for (const candidate of candidates) {
    if (
      spots.every((p) => Math.hypot(p.x - candidate.x, p.z - candidate.z) > 4.5)
    )
      spots.push(candidate);
    if (spots.length === 2) break;
  }
  return spots;
}

// Walk the ordered brook samples once on layout changes. Offset a waypoint
// past a float, then reject shortcuts that would send ducks over a bend.
export function duckTrack(
  cells: { x: number; z: number }[],
  spots: FishingSpot[],
  surface: PlaneGeometry
) {
  const floats = spots.map((s) => ({
    x: s.x + Math.sin(s.rotY) * castDistance,
    z: s.z + Math.cos(s.rotY) * castDistance,
    yaw: s.rotY,
  }));
  const clear = (x: number, z: number) =>
    surfaceY(surface, x, z) < -0.025 &&
    floats.every((f) => Math.hypot(x - f.x, z - f.z) > 0.24);
  let best: [number, number][] = [];
  let run: [number, number][] = [];
  for (const cell of cells) {
    let { x, z } = cell;
    const close = floats.find((f) => Math.hypot(x - f.x, z - f.z) < 0.36);
    if (close) {
      x = close.x + Math.sin(close.yaw) * 0.34;
      z = close.z + Math.cos(close.yaw) * 0.34;
    }
    if (!clear(x, z)) continue;
    const prev = run[run.length - 1];
    if (prev) {
      const dx = x - prev[0],
        dz = z - prev[1];
      let connected = Math.hypot(dx, dz) < 2.6;
      for (let i = 1; connected && i < 24; i++)
        connected = clear(prev[0] + (dx * i) / 24, prev[1] + (dz * i) / 24);
      if (!connected) run = [];
    }
    run.push([x, z]);
    if (run.length > best.length) best = run;
  }
  return best;
}

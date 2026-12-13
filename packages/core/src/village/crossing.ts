import { buildVillagePathGraph, findVillagePath } from "./pathfinding";
import {
  applyVillageCommand,
  createStarterVillage,
  deriveVillageFeatures,
} from "./rules";
import type { GridCoord, VillageWorld } from "./schema";

// A small, independent copy of the bend at Meadow's original (8, 11) bridge.
// The three landings are alternatives for a single editable path stroke.
export const CROSSING_ROWS = [10, 11, 12] as const;
export type CrossingRow = (typeof CROSSING_ROWS)[number];

const west = { gx: 7, gz: 11 };
const doorstep = { gx: 10, gz: 10 };

export function createCrossingMeadow() {
  let world = createStarterVillage("meadow_island", 42);
  world = applyVillageCommand(world, {
    type: "draw_path",
    erase: true,
    cells: [
      { gx: 8, gz: 11 },
      { gx: 9, gz: 11 },
      { gx: 9, gz: 12 },
    ],
  });
  return applyVillageCommand(world, {
    type: "paint_terrain",
    terrain: "meadow",
    cells: [
      { gx: 9, gz: 10 },
      { gx: 9, gz: 12 },
    ],
  });
}

export function connectCrossing(base: VillageWorld, row: CrossingRow) {
  const cells = [7, 8, 9].map((gx) => ({ gx, gz: row }));
  for (let gz = row; gz >= doorstep.gz; gz--) cells.push({ gx: 10, gz });
  return applyVillageCommand(base, { type: "draw_path", cells });
}

export function crossingRoute(world: VillageWorld) {
  const bridge = deriveVillageFeatures(world).bridges.find((b) => b.gx === 8);
  if (!bridge) return null;
  const graph = buildVillagePathGraph(world);
  // Route via both landings so a diagonal shortcut never skips a ramp.
  const left = { gx: 7, gz: bridge.gz };
  const right = { gx: 9, gz: bridge.gz };
  const start = findVillagePath(graph, west, left);
  const span = findVillagePath(graph, left, right);
  const end = findVillagePath(graph, right, doorstep);
  if (
    !start ||
    !span ||
    !end ||
    span[1]?.gx !== bridge.gx ||
    span[1]?.gz !== bridge.gz
  )
    return null;
  return {
    row: bridge.gz,
    path: [...start, ...span.slice(1), ...end.slice(1)],
  };
}

export type CrossingRoute = NonNullable<ReturnType<typeof crossingRoute>>;

export const crossingPoint = ({ gx, gz }: GridCoord) => ({
  x: (gx - 8) * 1.8,
  z: (gz - 11) * 1.5,
});

// Distances from the keystone, in walking units. The rabbit waits for the
// mouse, lowers her light, then falls into step ahead of him.
export function crossingBeat(seconds: number) {
  const walk = Math.max(0, seconds - 0.8);
  const arrive = Math.min(1, walk / 3);
  const leave = Math.max(0, walk - 6);
  const rabbit = 1.8 - 1.39 * arrive + Math.max(0, leave - 0.7) * 0.62;
  const mouse = -1.8 + 1.37 * arrive + Math.max(0, leave - 1.2) * 0.62;
  const dip = Math.max(0, Math.min(1, (walk - 3) / 0.8, (6 - walk) / 0.7));
  const turn = Math.min(1, leave / 0.7);
  return { rabbit, mouse, dip, turn };
}

import {
  getBuildingAt,
  getTileAt,
  gridToWorldXZ,
  isInVillageBounds,
  tileKey,
  worldXZToGrid,
  type GridCoord,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";
import { buildingPose } from "./places";
import { evaluateVillageEcosystem, findMarketFlowerSource } from "./ecosystem";
import {
  HANDOFF_SECONDS,
  localRoute,
  marketVisitor,
  pedestrianSpace,
  sampleWalk,
  span,
  type Stop,
} from "./visits";
import type { VillageAgent } from "./economy";

export interface KitchenGarden {
  marketId: string;
  x: number;
  z: number;
  yaw: number;
  route: Stop[];
  length: number;
  identity: string;
  faceVendor: number;
  /** Source flower bed tile. */
  gx: number;
  gz: number;
  /** Ecological vigor of the source flower bed (sun, waterside or shade). */
  vigor: number;
}

export interface GardenState {
  identity: string;
  phase:
    | "plant"
    | "water"
    | "grow"
    | "harvest"
    | "wait"
    | "deliver"
    | "handoff"
    | "return";
  progress: number;
  harvests: number;
}

export function marketGardenCells(market: Pick<VillageBuilding, "gx" | "gz" | "rotation">) {
  const yaw = (market.rotation * Math.PI) / 2;
  const dx = Math.round(Math.cos(yaw));
  const dz = -Math.round(Math.sin(yaw));
  return [1, 2].map(i => ({ gx: market.gx + i * dx, gz: market.gz + i * dz }));
}

const SURROUNDING_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
  { dx: 1, dz: -1 },
  { dx: 1, dz: 1 },
  { dx: -1, dz: 1 },
  { dx: -1, dz: -1 },
];

const GARDEN_STAND_RADII = [0.65, 0.75, 0.55, 0.85, 1] as const;
/** Plot art sits just beyond the source flower bed so the bed tile stays walkable. */
const GARDEN_PLOT_OFFSET = 0.8;

const canStandIn = (world: VillageWorld, gx: number, gz: number): boolean => {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) return false;
  if (getBuildingAt(world, gx, gz)) return false;
  const tile = getTileAt(world, gx, gz);
  if (tile.hasWall && !tile.hasPath) return false;
  if (tile.terrain === "water" && !tile.hasPath) return false;
  if (tile.foliage === "trees" && !tile.hasPath) return false;
  return true;
};

const gardenRoute = (
  world: VillageWorld,
  market: VillageBuilding,
  source: { gx: number; gz: number },
  bedX: number,
  bedZ: number,
  yaw: number,
  clear: ReturnType<typeof pedestrianSpace>
): { route: Stop[]; length: number } | null => {
  const pose = buildingPose(market, world.width, world.height);
  const dx = Math.round(Math.cos(yaw));
  const dz = -Math.round(Math.sin(yaw));
  const point = (along: number, front: number): Stop => ({
    x: pose.x + dx * along - dz * front,
    z: pose.z + dz * along + dx * front,
    lift: 0,
  });
  const [vx, vz] = pose.project(...marketVisitor);
  const target: Stop = { x: vx, z: vz, lift: 0 };

  const detours: Stop[] = [
    point(1.15, 0),
    point(1.04, 0.93),
    point(0.25, 1.04),
    point(0.78, 1.27),
  ];
  for (const radius of [1.15, 1.6]) {
    for (let index = 0; index < 8; index += 1) {
      const angle = (index * Math.PI) / 4;
      detours.push({
        x: pose.x + Math.cos(angle) * radius,
        z: pose.z + Math.sin(angle) * radius,
        lift: 0,
      });
    }
  }
  for (let index = 0; index < 8; index += 1) {
    const angle = (index * Math.PI) / 4;
    detours.push({
      x: bedX + Math.cos(angle) * 1.1,
      z: bedZ + Math.sin(angle) * 1.1,
      lift: 0,
    });
  }

  const toMarketX = pose.x - bedX;
  const toMarketZ = pose.z - bedZ;
  const toMarketLength = Math.hypot(toMarketX, toMarketZ) || 1;
  const approaches: Array<{
    gx: number;
    gz: number;
    dx: number;
    dz: number;
    alignment: number;
  }> = [];
  for (const offset of SURROUNDING_OFFSETS) {
    const gx = source.gx + offset.dx;
    const gz = source.gz + offset.dz;
    if (!canStandIn(world, gx, gz)) continue;
    const length = Math.hypot(offset.dx, offset.dz);
    const dirX = offset.dx / length;
    const dirZ = offset.dz / length;
    approaches.push({
      gx,
      gz,
      dx: dirX,
      dz: dirZ,
      alignment: (dirX * toMarketX + dirZ * toMarketZ) / toMarketLength,
    });
  }
  approaches.sort(
    (a, b) =>
      b.alignment - a.alignment ||
      a.gz - b.gz ||
      a.gx - b.gx
  );

  let best: { route: Stop[]; length: number } | null = null;
  for (const approach of approaches) {
    for (const radius of GARDEN_STAND_RADII) {
      const start: Stop = {
        x: bedX + approach.dx * radius,
        z: bedZ + approach.dz * radius,
        lift: 0,
      };
      if (!clear(start, start)) continue;
      const route = localRoute([start, target, ...detours], clear);
      if (!route) continue;
      const length = route
        .slice(1)
        .reduce(
          (distance, stop, index) => distance + span(route[index]!, stop),
          0
        );
      if (!best || length < best.length) best = { route, length };
    }
  }
  return best;
};

// A market gathers from any reachable flower bed within four Manhattan tiles,
// preferring the nearest sunny bed. Reserve sources in market ID order so two
// markets cannot use the same ground after a layout edit.
export function planGardens(
  world: VillageWorld,
  _clear: ReturnType<typeof pedestrianSpace>
) {
  const flowerBeds = evaluateVillageEcosystem(world).flowerBeds;
  const plots: KitchenGarden[] = [];
  const reserved = new Set<string>();
  const provisional: Array<{ x: number; z: number; yaw: number }> = [];
  const markets = Object.values(world.buildings)
    .filter((building) => building.kind === "market")
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const market of markets) {
    const excluded = new Set(reserved);
    while (true) {
      const source = findMarketFlowerSource(
        world,
        market,
        flowerBeds,
        excluded
      );
      if (!source) break;
      const key = tileKey(source.gx, source.gz);
      excluded.add(key);
      const yaw = (market.rotation * Math.PI) / 2;
      const [sourceX, sourceZ] = gridToWorldXZ(
        source.gx,
        source.gz,
        world.width,
        world.height
      );
      const [marketX, marketZ] = gridToWorldXZ(
        market.gx,
        market.gz,
        world.width,
        world.height
      );
      const awayX = sourceX - marketX;
      const awayZ = sourceZ - marketZ;
      const awayLength = Math.hypot(awayX, awayZ) || 1;
      let bedX = sourceX + (awayX / awayLength) * GARDEN_PLOT_OFFSET;
      let bedZ = sourceZ + (awayZ / awayLength) * GARDEN_PLOT_OFFSET;
      const plotCell = worldXZToGrid(
        bedX,
        bedZ,
        world.width,
        world.height
      );
      if (
        !plotCell ||
        getTileAt(world, plotCell.gx, plotCell.gz).terrain === "water" ||
        getTileAt(world, plotCell.gx, plotCell.gz).hasWall ||
        getBuildingAt(world, plotCell.gx, plotCell.gz)
      ) {
        bedX = sourceX;
        bedZ = sourceZ;
      }
      const trialClear = pedestrianSpace(world, [
        ...provisional,
        { x: bedX, z: bedZ, yaw },
      ]);
      const routed = gardenRoute(
        world,
        market,
        source,
        bedX,
        bedZ,
        yaw,
        trialClear
      );
      if (!routed) continue;
      const pose = buildingPose(market, world.width, world.height);
      reserved.add(key);
      provisional.push({ x: bedX, z: bedZ, yaw });
      plots.push({
        marketId: market.id,
        x: bedX,
        z: bedZ,
        yaw,
        gx: source.gx,
        gz: source.gz,
        vigor: source.vigor,
        route: routed.route,
        faceVendor: pose.yaw - Math.PI / 2,
        identity: JSON.stringify([
          source.gx,
          source.gz,
          source.vigor,
          bedX,
          bedZ,
          yaw,
          routed.route,
        ]),
        length: routed.length,
      });
      break;
    }
  }
  return plots;
}

export const atMarket = (state?: GardenState) =>
  state?.phase === "deliver" ||
  state?.phase === "handoff" ||
  state?.phase === "return";

export function advanceGardens(
  plots: KitchenGarden[],
  previous: Record<string, GardenState>,
  agents: VillageAgent[],
  dt: number
) {
  const result: Record<string, GardenState> = {};
  for (const plot of plots) {
    const old = previous[plot.marketId];
    const state: GardenState =
      old?.identity === plot.identity
        ? { ...old }
        : { identity: plot.identity, phase: "plant", progress: 0, harvests: 0 };
    result[plot.marketId] = state;
    const travel = plot.length / 0.82;
    const vigor =
      Number.isFinite(plot.vigor) && plot.vigor > 0 ? plot.vigor : 1;
    const seconds = {
      plant: 2.1,
      water: 2.8,
      grow: 8.5 / vigor,
      harvest: 2 / vigor,
      wait: 0,
      deliver: travel,
      handoff: HANDOFF_SECONDS,
      return: travel,
    };
    const next = {
      plant: "water",
      water: "grow",
      grow: "harvest",
      harvest: "wait",
      wait: "deliver",
      deliver: "handoff",
      handoff: "return",
      return: "plant",
    } as const;
    let remaining = dt;
    while (remaining > 0) {
      if (
        state.phase === "wait" &&
        agents.some(
          (a) =>
            a.targetId === plot.marketId &&
            a.visit &&
            ["approach", "handoff", "leave"].includes(a.visit.stage)
        )
      )
        break;
      const duration = seconds[state.phase];
      const left = duration * (1 - state.progress);
      if (remaining < left) {
        state.progress += remaining / duration;
        break;
      }
      remaining -= left;
      if (state.phase === "handoff")
        state.harvests = Math.min(255, state.harvests + 1);
      state.phase = next[state.phase];
      state.progress = 0;
    }
  }
  return result;
}

export function gardenerPose(plot: KitchenGarden, state: GardenState) {
  const { phase, progress } = state;
  const moving = phase === "deliver" || phase === "return";
  const distance = progress * plot.length;
  const walking = moving
    ? sampleWalk(plot.route, distance, phase === "return")
    : null;
  const stand =
    phase === "handoff" ? plot.route[plot.route.length - 1]! : plot.route[0]!;
  return {
    x: walking?.worldX ?? stand.x,
    z: walking?.worldZ ?? stand.z,
    yaw:
      walking?.heading ??
      (phase === "handoff" ? plot.faceVendor : plot.yaw + Math.PI / 2),
    moving,
    distance,
    loaded:
      phase === "wait" ||
      phase === "deliver" ||
      phase === "handoff" ||
      (phase === "harvest" && progress > 0.65),
    exchange: phase === "handoff" ? progress : 0,
  };
}

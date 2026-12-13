import { getTileAt, tileKey, type VillageWorld } from "./schema";
import {
  buildingPose,
  HANDOFF_SECONDS,
  localRoute,
  marketVisitor,
  sampleWalk,
  span,
  type pedestrianSpace,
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

// Keep a clear strip of meadow on the market's right. Reserve plots in ID
// order so two markets cannot use the same ground after a layout edit.
export function planGardens(
  world: VillageWorld,
  clear: ReturnType<typeof pedestrianSpace>
) {
  const occupied = new Set(
    Object.values(world.buildings).map((b) => tileKey(b.gx, b.gz))
  );
  const plots: KitchenGarden[] = [];
  for (const b of Object.values(world.buildings)
    .filter((b) => b.kind === "market")
    .sort((a, b) => a.id.localeCompare(b.id))) {
    const yaw = (b.rotation * Math.PI) / 2;
    const dx = Math.round(Math.cos(yaw)),
      dz = -Math.round(Math.sin(yaw));
    const cells = [1, 2].map((i) => [b.gx + i * dx, b.gz + i * dz] as const);
    if (
      !cells.every(([x, z]) => {
        const t = getTileAt(world, x, z);
        return (
          t.terrain === "meadow" &&
          !t.hasWall &&
          !t.hasPath &&
          t.foliage !== "trees" &&
          !occupied.has(tileKey(x, z))
        );
      })
    )
      continue;
    const pose = buildingPose(b, world.width, world.height);
    const point = (along: number, front: number): Stop => ({
      x: pose.x + dx * along - dz * front,
      z: pose.z + dz * along + dx * front,
      lift: 0,
    });
    const [x, z] = pose.project(...marketVisitor);
    const route = localRoute(
      [
        point(1.15, 0),
        { x, z, lift: 0 },
        point(1.04, 0.93),
        point(0.25, 1.04),
        point(0.78, 1.27),
      ],
      clear
    );
    if (!route) continue;
    cells.forEach(([x, z]) => occupied.add(tileKey(x, z)));
    const bed = point(1.8, 0);
    plots.push({
      marketId: b.id,
      x: bed.x,
      z: bed.z,
      yaw,
      route,
      faceVendor: pose.yaw - Math.PI / 2,
      identity: JSON.stringify([bed.x, bed.z, yaw, route]),
      length: route.slice(1).reduce((d, p, i) => d + span(route[i]!, p), 0),
    });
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
    const seconds = {
      plant: 2.1,
      water: 2.8,
      grow: 8.5,
      harvest: 2,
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

import {
  advanceAgent,
  hasArrived,
  makeAgent,
  type VillageAgent,
} from "./economy";
import { pathTravelCost, type VillagePathGraph } from "./pathfinding";
import {
  getTileAt,
  getBuildingAt,
  type TimberSite,
  tileKey,
  type GridCoord,
  type VillageColorId,
  type VillageWorld,
} from "./schema";
import { isTimberReserved, timberRoute } from "./timber";

/** Local daylight timber hauling: one visible hauler at a time. */
export const TIMBER_WALK_SPEED = 0.95;
/** Minimum time a very short pickup stays on screen before arriving. */
export const TIMBER_MIN_PICKUP_SECONDS = 1.5;

export interface StepTimberHaulOptions {
  world: VillageWorld;
  graph: VillagePathGraph;
  /** Dedicated timber haulers from the previous step (never normal flow jobs). */
  agents: readonly VillageAgent[];
  elapsed: number;
  dt: number;
  nextAgentSeq: number;
  traffic?: Record<string, number>;
  tileWear?: Record<string, number>;
}

export interface StepTimberHaulResult {
  agents: VillageAgent[];
  nextAgentSeq: number;
  /** Present only on the tick a timber load arrives at its site. */
  arrival?: { siteId: string; source: GridCoord };
}

export const isTimberAgent = (agent: VillageAgent): boolean =>
  agent.timberSiteId !== undefined && agent.timberSiteId !== null;

const copyCoord = (coord: GridCoord): GridCoord => ({
  gx: coord.gx,
  gz: coord.gz,
});

/**
 * Builds the visible walk from the tree to the site. `timberRoute` may return
 * lane cells only or include the off-road tree cell; either way the hauler
 * starts at the tree so the pickup is visible.
 */
const haulPath = (
  source: GridCoord,
  routePath: readonly GridCoord[]
): GridCoord[] => {
  const path = routePath.map(copyCoord);
  const first = path[0];
  if (!first || first.gx !== source.gx || first.gz !== source.gz) {
    return [copyCoord(source), ...path];
  }
  return path;
};

const haulSpeed = (path: readonly GridCoord[]): number => {
  const cost = pathTravelCost(path);
  if (cost <= 0) return 0;
  return Math.min(TIMBER_WALK_SPEED, cost / TIMBER_MIN_PICKUP_SECONDS);
};

const timberHaulerColor = (world: VillageWorld): VillageColorId => {
  const townCenter = world.buildings["town_center"];
  if (townCenter) return townCenter.color;
  const first = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  )[0];
  return first?.color ?? "terracotta";
};

/**
 * The gathering approach may cross open meadow before joining the road.
 * Once on the lane, an edit that cuts the remaining path stops the load.
 */
const timberRouteIsOpen = (
  agent: VillageAgent,
  site: TimberSite,
  world: VillageWorld,
  graph: VillagePathGraph
): boolean => {
  const path = agent.path;
  if (path.length === 0) return false;
  const source = path[0]!;
  if (site.source && (source.gx !== site.source.gx || source.gz !== site.source.gz)) return false;
  if (getTileAt(world, source.gx, source.gz).foliage !== "trees") return false;
  const last = path.length - 1;
  const isSiteCell = (cell: GridCoord): boolean =>
    cell.gx === site.gx && cell.gz === site.gz;
  const firstLane = agent.timberLaneStart ?? 1;
  const start = Math.max(1, Math.min(agent.segmentIndex, last));
  for (let index = start; index <= last; index += 1) {
    const cell = path[index]!;
    const key = tileKey(cell.gx, cell.gz);
    const laneNode = graph.nodes.has(key);
    // The first cell is the off-road tree gathering step (index 0, skipped
    // here); the last cell may be the off-road construction site itself.
    if (index < firstLane) {
      const tile = getTileAt(world, cell.gx, cell.gz);
      if (tile.terrain === "water" || tile.hasWall || isTimberReserved(world, cell) || getBuildingAt(world, cell.gx, cell.gz)) return false;
      continue;
    }
    if (!laneNode && !(index === last && isSiteCell(cell))) return false;
    const next = path[index + 1];
    if (!next) continue;
    const nextKey = tileKey(next.gx, next.gz);
    if (!graph.nodes.has(nextKey) && !(index + 1 === last && isSiteCell(next)))
      return false;
    if (
      laneNode &&
      graph.nodes.has(nextKey) &&
      !graph.neighbors
        .get(key)
        ?.some(({ to }) => to.gx === next.gx && to.gz === next.gz)
    ) {
      return false;
    }
  }
  return true;
};

/**
 * Advances local daylight timber hauling. A single dedicated hauler walks the
 * first routable site's timber route from its tree to the construction site.
 * Interrupted routes are dropped rather than teleported; the tree is untouched
 * until the parent commits the arrival tick.
 */
export const stepTimberHaul = (
  options: StepTimberHaulOptions
): StepTimberHaulResult => {
  const { world, graph, dt } = options;
  const traffic = options.traffic ?? {};
  const tileWear = options.tileWear;
  const sites = world.timberSites ?? [];
  let seq = options.nextAgentSeq;
  const nextAgents: VillageAgent[] = [];
  let arrival: StepTimberHaulResult["arrival"];
  let interrupted = false;

  const active = options.agents.filter(isTimberAgent);
  // Never duplicate a hauler; the older active trip wins deterministically.
  const agent = active.sort((a, b) => a.id.localeCompare(b.id))[0];
  if (agent) {
    const site = sites.find((candidate) => candidate.id === agent.timberSiteId);
    if (site && timberRouteIsOpen(agent, site, world, graph)) {
      const walked = advanceAgent(agent, dt, traffic, world, tileWear);
      if (!hasArrived(walked) || (walked.waitRemaining ?? 0) > 0) {
        nextAgents.push(walked);
      } else {
        const source = walked.path[0];
        if (source) {
          arrival = { siteId: site.id, source: copyCoord(source) };
        }
      }
    } else {
      // An edit broke the route or removed the site. Let the load fail
      // cleanly and wait for the next tick instead of snapping it across.
      interrupted = true;
    }
  }

  if (nextAgents.length === 0 && !arrival && !interrupted) {
    for (const site of sites) {
      const route = timberRoute(world, site, graph);
      if (!route) continue;
      const path = haulPath(route.source, route.path);
      if (path.length === 0) continue;
      const cost = pathTravelCost(path);
      const hauler = makeAgent(world, seq, {
        color: timberHaulerColor(world),
        homeId: `timber:${site.id}`,
        targetId: `timber:${site.id}`,
        path,
        cargo: "none",
        speed: haulSpeed(path),
        timberSiteId: site.id,
      });
      hauler.timberLaneStart = path.findIndex(c => graph.nodes.has(tileKey(c.gx, c.gz)));
      if (cost <= 0) hauler.waitRemaining = TIMBER_MIN_PICKUP_SECONDS;
      nextAgents.push(hauler);
      seq += 1;
      break;
    }
  }

  const result: StepTimberHaulResult = {
    agents: nextAgents,
    nextAgentSeq: seq,
  };
  if (arrival) result.arrival = arrival;
  return result;
};

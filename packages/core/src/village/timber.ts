import { buildFestivalPlacement, isValidCardPlacement, type VillageCard, type VillageCardKind } from "./cards";
import { getBuildingSpec } from "./catalog";
import { marketGardenCells } from "./gardens";
import { buildVillagePathGraph, type VillagePathGraph } from "./pathfinding";
import { bestBuildingRotation } from "./places";
import { applyVillageCommand } from "./rules";
import {
  TIMBER_SITE_KINDS,
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type GridCoord,
  type TimberSite,
  type TimberSiteKind,
  type VillageBuildingKind,
  type VillageCommand,
  type VillageWorld,
} from "./schema";

/**
 * Local Play timber expansion sites.
 *
 * The first two cottages, first market and first windmill come from the
 * hall's starter materials and build instantly. Every further cottage,
 * market or windmill, and every stone bridge, waits as a pending site until
 * one tree is gathered along real lanes and delivered to the site.
 */

export interface TimberRoute {
  source: GridCoord;
  path: GridCoord[];
}

const TIMBER_KIND_SET: ReadonlySet<string> = new Set(TIMBER_SITE_KINDS);

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const cloneCoord = (coord: GridCoord): GridCoord => ({
  gx: coord.gx,
  gz: coord.gz,
});

const cloneSite = (site: TimberSite): TimberSite => ({
  ...site,
  source: site.source ? cloneCoord(site.source) : null,
});

const isTimberSiteKind = (kind: VillageCardKind): kind is TimberSiteKind =>
  TIMBER_KIND_SET.has(kind);

/** Maps a pending site kind to the building it becomes, or null for a bridge. */
const timberBuildingKind = (
  kind: TimberSiteKind
): VillageBuildingKind | null => {
  switch (kind) {
    case "cottage":
      return "cottage";
    case "market":
      return "market";
    case "windmill":
      return "mill";
    case "stone_bridge":
      return null;
  }
};

const committedKindCount = (world: VillageWorld, kind: TimberSiteKind): number => {
  const buildingKind = timberBuildingKind(kind);
  const buildings = buildingKind
    ? Object.values(world.buildings).filter(
        (building) => building.kind === buildingKind
      ).length
    : 0;
  const pending = (world.timberSites ?? []).filter(
    (site) => site.kind === kind
  ).length;
  return buildings + pending;
};

/**
 * True when this card placement is beyond the hall's starter materials and
 * therefore needs a delivered tree. Every bridge always needs timber.
 */
export const cardNeedsTimber = (world: VillageWorld, kind: VillageCardKind): boolean => {
  switch (kind) {
    case "stone_bridge":
      return true;
    case "cottage":
      return committedKindCount(world, "cottage") >= 2;
    case "market":
      return committedKindCount(world, "market") >= 1;
    case "windmill":
      return committedKindCount(world, "windmill") >= 1;
    default:
      return false;
  }
};

const nextTimberSiteId = (
  sites: readonly TimberSite[],
  cell: GridCoord
): string => {
  const used = new Set(sites.map((site) => site.id));
  let index = sites.length;
  let id = `timber_${cell.gx}_${cell.gz}_${index}`;
  while (used.has(id)) {
    index += 1;
    id = `timber_${cell.gx}_${cell.gz}_${index}`;
  }
  return id;
};

/**
 * Cells claimed by pending sites: the site tile itself and its reserved
 * source tree. Other placements, lanes, and routes leave these cells alone.
 */
export const isTimberReserved = (
  world: VillageWorld,
  cell: GridCoord
): boolean => {
  for (const site of world.timberSites ?? []) {
    if (site.gx === cell.gx && site.gz === cell.gz) return true;
    if (
      site.source &&
      site.source.gx === cell.gx &&
      site.source.gz === cell.gz
    ) {
      return true;
    }
  }
  return false;
};

const reservedByOtherSite = (
  world: VillageWorld,
  site: TimberSite,
  coord: GridCoord
): boolean => {
  for (const other of world.timberSites ?? []) {
    if (other.id === site.id) continue;
    if (other.gx === coord.gx && other.gz === coord.gz) return true;
    if (
      other.source &&
      other.source.gx === coord.gx &&
      other.source.gz === coord.gz
    ) {
      return true;
    }
  }
  return false;
};

/**
 * Places a timber-required expansion as a pending site.
 *
 * Returns null for instant placements (starter cottages/market/windmill) and
 * non-timber cards; callers apply those with buildFestivalPlacement directly.
 * Otherwise returns a new world with the site appended last, any automatic
 * lane (and market beds) already built now, and a source tree selected when a
 * valid route exists. A bridge site never builds its water tile yet; only the
 * land approach lane is drawn.
 */
export const planTimberPlacement = (
  world: VillageWorld,
  card: VillageCard,
  cell: GridCoord
): VillageWorld | null => {
  if (!isTimberSiteKind(card.kind)) return null;
  const kind = card.kind;
  if (!cardNeedsTimber(world, kind)) return null;
  if (!isInVillageBounds(cell.gx, cell.gz, world.width, world.height)) {
    return null;
  }
  if (isTimberReserved(world, cell)) return null;
  if (!isValidCardPlacement(world, card, cell)) return null;

  const commands = buildFestivalPlacement(world, card, cell);
  if (commands.length === 0) return null;

  const placeCommand = commands.find(
    (
      command
    ): command is Extract<VillageCommand, { type: "place_building" }> =>
      command.type === "place_building"
  );

  let working = world;
  for (const command of commands) {
    if (command.type === "place_building") continue;
    if (command.type === "draw_path") {
      const cells = command.cells.filter(
        (coord) => !(coord.gx === cell.gx && coord.gz === cell.gz)
      );
      if (cells.length === 0) continue;
      working = applyVillageCommand(working, { ...command, cells });
      continue;
    }
    working = applyVillageCommand(working, command);
  }

  const existingSites = (world.timberSites ?? []).map(cloneSite);
  // Keep existing claims attached even if a command helper only clones tiles
  // and buildings.
  working = world.timberSites
    ? { ...working, timberSites: existingSites.map(cloneSite) }
    : working;
  const site: TimberSite = {
    id: nextTimberSiteId(existingSites, cell),
    gx: cell.gx,
    gz: cell.gz,
    kind,
    source: null,
    ...(placeCommand
      ? {
          color: placeCommand.color,
          rotation: placeCommand.rotation ?? 0,
          ...(placeCommand.floors !== undefined
            ? { floors: placeCommand.floors }
            : {}),
          ...(placeCommand.roofStyle !== undefined
            ? { roofStyle: placeCommand.roofStyle }
            : {}),
        }
      : {}),
  };

  const graph = buildVillagePathGraph(working);
  const route = timberRoute(working, site, graph);
  if (route) site.source = cloneCoord(route.source);

  return {
    ...working,
    timberSites: [...existingSites, cloneSite(site)],
  };
};

const siteNeighborLaneKeys = (
  world: VillageWorld,
  site: Pick<TimberSite, "gx" | "gz" | "kind">,
  graph: VillagePathGraph
): string[] => {
  const targets: string[] = [];
  for (const offset of CARDINAL_OFFSETS) {
    const gx = site.gx + offset.dx;
    const gz = site.gz + offset.dz;
    if (!isInVillageBounds(gx, gz, world.width, world.height)) continue;
    const key = tileKey(gx, gz);
    if (!graph.nodes.has(key)) continue;
    // A bridge site only accepts delivery on a near-bank lane tile. Its own
    // unbuilt water tile is never part of the walkable graph anyway.
    if (site.kind === "stone_bridge") {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water") continue;
    }
    targets.push(key);
  }
  targets.sort();
  return targets;
};

interface LanePath {
  path: GridCoord[];
  cost: number;
}

const shortestLanePathToTargets = (
  graph: VillagePathGraph,
  startKey: string,
  targetSet: ReadonlySet<string>,
  siteKey: string,
  cache: Map<string, LanePath | null>
): LanePath | null => {
  const cached = cache.get(startKey);
  if (cached !== undefined) return cached;
  if (!graph.nodes.has(startKey) || startKey === siteKey) {
    cache.set(startKey, null);
    return null;
  }

  const dist = new Map<string, number>([[startKey, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();

  while (true) {
    let current: string | null = null;
    let currentDist = Infinity;
    for (const [key, value] of dist) {
      if (done.has(key)) continue;
      if (
        value < currentDist - 1e-9 ||
        (Math.abs(value - currentDist) <= 1e-9 &&
          (current === null || key < current))
      ) {
        current = key;
        currentDist = value;
      }
    }
    if (current === null) break;
    done.add(current);

    if (targetSet.has(current)) {
      const path: GridCoord[] = [];
      let cursor: string | undefined = current;
      const seen = new Set<string>();
      while (cursor) {
        if (seen.has(cursor)) {
          cache.set(startKey, null);
          return null;
        }
        seen.add(cursor);
        const coord = parseTileKey(cursor);
        if (!coord) {
          cache.set(startKey, null);
          return null;
        }
        path.push(coord);
        if (cursor === startKey) break;
        cursor = prev.get(cursor);
      }
      path.reverse();
      if (tileKey(path[0]!.gx, path[0]!.gz) !== startKey) {
        cache.set(startKey, null);
        return null;
      }
      const result: LanePath = { path, cost: currentDist };
      cache.set(startKey, result);
      return result;
    }

    const edges = [...(graph.neighbors.get(current) ?? [])].sort((a, b) =>
      tileKey(a.to.gx, a.to.gz).localeCompare(tileKey(b.to.gx, b.to.gz))
    );
    for (const edge of edges) {
      const nextKey = tileKey(edge.to.gx, edge.to.gz);
      if (nextKey === siteKey) continue;
      if (!graph.nodes.has(nextKey)) continue;
      if (done.has(nextKey)) continue;
      const nextDist = currentDist + edge.cost;
      const known = dist.get(nextKey);
      if (known !== undefined && nextDist >= known - 1e-9) continue;
      dist.set(nextKey, nextDist);
      prev.set(nextKey, current);
    }
  }

  cache.set(startKey, null);
  return null;
};

interface ApproachPath {
  laneKey: string;
  steps: number;
  path: GridCoord[];
}

/**
 * Short land-only gathering approaches from a tree to a walkable lane tile,
 * up to three cardinal cells away. The tree tile itself counts as step zero.
 */
const offRoadApproaches = (
  world: VillageWorld,
  source: GridCoord,
  siteKey: string,
  graph: VillagePathGraph
): ApproachPath[] => {
  const sourceKey = tileKey(source.gx, source.gz);
  const queue: Array<{ coord: GridCoord; steps: number; path: GridCoord[] }> = [
    { coord: cloneCoord(source), steps: 0, path: [cloneCoord(source)] },
  ];
  const seen = new Set<string>([sourceKey]);
  const approaches: ApproachPath[] = [];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;
    const currentKey = tileKey(current.coord.gx, current.coord.gz);
    if (
      currentKey !== siteKey &&
      graph.nodes.has(currentKey)
    ) {
      approaches.push({
        laneKey: currentKey,
        steps: current.steps,
        path: current.path,
      });
    }
    if (current.steps >= 3) continue;

    for (const offset of CARDINAL_OFFSETS) {
      const gx = current.coord.gx + offset.dx;
      const gz = current.coord.gz + offset.dz;
      if (!isInVillageBounds(gx, gz, world.width, world.height)) continue;
      const key = tileKey(gx, gz);
      if (seen.has(key) || key === siteKey) continue;
      if (isTimberReserved(world, { gx, gz })) continue;
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water") continue;
      if (tile.hasWall && !tile.hasPath) continue;
      if (getBuildingAt(world, gx, gz)) continue;
      seen.add(key);
      queue.push({
        coord: { gx, gz },
        steps: current.steps + 1,
        path: [...current.path, { gx, gz }],
      });
    }
  }
  return approaches;
};

const pathKey = (path: readonly GridCoord[]): string =>
  path.map((coord) => tileKey(coord.gx, coord.gz)).join("|");

const isBetterRoute = (
  candidate: { cost: number; source: GridCoord; path: GridCoord[] },
  current: { cost: number; source: GridCoord; path: GridCoord[] } | null
): boolean => {
  if (!current) return true;
  if (Math.abs(candidate.cost - current.cost) > 1e-9) {
    return candidate.cost < current.cost;
  }
  if (candidate.source.gz !== current.source.gz) {
    return candidate.source.gz < current.source.gz;
  }
  if (candidate.source.gx !== current.source.gx) {
    return candidate.source.gx < current.source.gx;
  }
  if (candidate.path.length !== current.path.length) {
    return candidate.path.length < current.path.length;
  }
  return pathKey(candidate.path) < pathKey(current.path);
};

/**
 * Resolves the nearest valid, unreserved tree for a pending site and a path
 * from that tree to a walkable lane tile beside the site. The path may use up
 * to three land-only off-road steps from the tree to reach the lane, then
 * follows the real lane graph. No unbuilt bridge tile is ever crossed.
 */
export const timberRoute = (
  world: VillageWorld,
  site: TimberSite,
  graph: VillagePathGraph
): TimberRoute | null => {
  const targets = siteNeighborLaneKeys(world, site, graph);
  if (targets.length === 0) return null;
  const targetSet = new Set(targets);
  const siteKey = tileKey(site.gx, site.gz);
  const laneCache = new Map<string, LanePath | null>();

  let best: { cost: number; source: GridCoord; path: GridCoord[] } | null = null;

  // Keep an advertised pickup stable when another, closer pine is planted.
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (site.source && (gx !== site.source.gx || gz !== site.source.gz)) continue;
      if (gx === site.gx && gz === site.gz) continue;
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water" || tile.foliage !== "trees") continue;
      if (getBuildingAt(world, gx, gz)) continue;
      const source: GridCoord = { gx, gz };
      if (reservedByOtherSite(world, site, source)) continue;

      const approaches = offRoadApproaches(world, source, siteKey, graph);
      for (const approach of approaches) {
        const lane = shortestLanePathToTargets(
          graph,
          approach.laneKey,
          targetSet,
          siteKey,
          laneCache
        );
        if (!lane) continue;
        const combined: GridCoord[] = [
          ...approach.path.slice(0, -1),
          ...lane.path,
        ].map(cloneCoord);
        if (combined.length === 0) continue;
        const candidate = {
          cost: approach.steps + lane.cost,
          source: cloneCoord(source),
          path: combined,
        };
        if (isBetterRoute(candidate, best)) best = candidate;
      }
    }
  }

  if (!best) return null;
  return { source: cloneCoord(best.source), path: best.path };
};

/**
 * Completes a pending site: removes it, consumes the exact source tree stored
 * on the site (or the source supplied by the caller on the site), and builds
 * the finished cottage/market/windmill/bridge. A market keeps or plants its
 * two kitchen beds when the ground is still available.
 */
export const finishTimberSite = (
  world: VillageWorld,
  id: string
): VillageWorld => {
  const sites = world.timberSites ?? [];
  const index = sites.findIndex((site) => site.id === id);
  if (index < 0) return world;
  const site = sites[index]!;
  const remaining = sites
    .filter((_, siteIndex) => siteIndex !== index)
    .map(cloneSite);

  let next: VillageWorld = { ...world, timberSites: remaining };
  const buildingKind = timberBuildingKind(site.kind);

  if (buildingKind) {
    const rotation =
      site.rotation ??
      bestBuildingRotation(next, buildingKind, site.gx, site.gz);
    const color = site.color ?? getBuildingSpec(buildingKind).defaultColor;
    next = applyVillageCommand(next, {
      type: "place_building",
      gx: site.gx,
      gz: site.gz,
      kind: buildingKind,
      color,
      rotation,
      ...(site.floors !== undefined ? { floors: site.floors } : {}),
      ...(site.roofStyle !== undefined ? { roofStyle: site.roofStyle } : {}),
    });
    next = { ...next, timberSites: remaining };

    if (buildingKind === "market") {
      const market = getBuildingAt(next, site.gx, site.gz);
      if (market) {
        const cells = marketGardenCells(market);
        const available = cells.every(({ gx, gz }) => {
          const tile = getTileAt(next, gx, gz);
          return (
            tile.terrain === "meadow" &&
            !tile.hasWall &&
            !tile.hasPath &&
            tile.foliage !== "trees" &&
            !getBuildingAt(next, gx, gz) &&
            !isTimberReserved(next, { gx, gz })
          );
        });
        if (available) {
          next = applyVillageCommand(next, {
            type: "paint_foliage",
            cells,
            foliage: "flowers",
          });
        }
      }
    }
  } else {
    next = applyVillageCommand(next, {
      type: "draw_path",
      cells: [{ gx: site.gx, gz: site.gz }],
    });
  }

  if (
    site.source &&
    isInVillageBounds(
      site.source.gx,
      site.source.gz,
      next.width,
      next.height
    )
  ) {
    const source = site.source;
    const key = tileKey(source.gx, source.gz);
    const tile = next.tiles[key] ?? getTileAt(next, source.gx, source.gz);
    next.tiles[key] = { ...tile, foliage: "none" };
  }

  return { ...next, timberSites: remaining };
};

/** Assign newly reachable trees once per edit, in construction order. */
export function refreshTimberSources(world: VillageWorld): VillageWorld {
  if (!world.timberSites?.length) return world;
  const graph = buildVillagePathGraph(world);
  const sites = world.timberSites.map(cloneSite);
  const next = { ...world, timberSites: sites };
  let changed = false;
  for (const site of sites) {
    if (site.source && !timberRoute(next, site, graph)) {
      site.source = null;
      changed = true;
    }
  }
  for (const site of sites) {
    if (site.source) continue;
    const route = timberRoute(next, site, graph);
    if (route) {
      site.source = route.source;
      changed = true;
    }
  }
  return changed ? next : world;
}

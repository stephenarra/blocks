/**
 * Deterministic starter Smart Objects for the optional emergent village layer.
 *
 * Pure layout decoration only: it appends existing core `Smart Object` site
 * definitions (Hearth + Berry Grove) onto the ordinary compiled layout using
 * existing walkable graph node IDs. It never invents graph nodes, terrain or
 * production outcomes. When no legal node exists the object is skipped.
 */

import {
  createBerryGroveSiteDefinition,
  createHearthSiteDefinition,
  normalizeVillageLayout,
  villageReachableNodes,
  type VillageLayout,
  type VillageSiteDefinition,
} from "@blocks/core";

export interface VillageEmergentCell {
  readonly x: number;
  readonly z: number;
}

export interface VillageEmergentInjectionInput {
  readonly layout: VillageLayout;
  readonly nodeCells: ReadonlyMap<string, VillageEmergentCell>;
  readonly terrainKinds: readonly (readonly string[])[];
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function cellKey(cell: VillageEmergentCell): string {
  return `${cell.x},${cell.z}`;
}

function cellsForSites(
  sites: readonly VillageSiteDefinition[],
  nodeCells: ReadonlyMap<string, VillageEmergentCell>
): VillageEmergentCell[] {
  const cells: VillageEmergentCell[] = [];
  for (const site of sites) {
    for (const nodeId of site.nodeIds) {
      const cell = nodeCells.get(nodeId);
      if (cell) cells.push(cell);
    }
  }
  return cells;
}

function nearestCellDistance(
  from: VillageEmergentCell,
  anchors: readonly VillageEmergentCell[]
): number {
  if (anchors.length === 0) return Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  for (const anchor of anchors) {
    const distance = Math.abs(from.x - anchor.x) + Math.abs(from.z - anchor.z);
    if (distance < best) best = distance;
  }
  return best;
}

function reachableNodeSet(
  layout: VillageLayout,
  sites: readonly VillageSiteDefinition[]
): ReadonlySet<string> {
  const nodeIds = new Set(layout.graph.nodes.map((node) => node.id));
  const storeNode = sites.find((site) => site.rule.type === "store")?.nodeIds[0];
  const homeNode = sites.find((site) => site.rule.type === "home")?.nodeIds[0];
  const firstNode = [...nodeIds].sort(compareText)[0];
  const anchor = storeNode ?? homeNode ?? firstNode;
  if (!anchor || !nodeIds.has(anchor)) {
    return new Set<string>();
  }
  return new Set(villageReachableNodes(layout.graph, anchor));
}

function sortNodeIdsByCell(
  nodeIds: Iterable<string>,
  nodeCells: ReadonlyMap<string, VillageEmergentCell>
): Array<{ id: string; cell: VillageEmergentCell }> {
  const entries: Array<{ id: string; cell: VillageEmergentCell }> = [];
  for (const id of nodeIds) {
    const cell = nodeCells.get(id);
    if (!cell) continue;
    entries.push({ id, cell });
  }
  entries.sort(
    (left, right) =>
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x ||
      compareText(left.id, right.id)
  );
  return entries;
}

/**
 * Appends starter Smart Objects after the ordinary environment compile.
 * Returns the input layout untouched when emergent mode is off or no legal
 * node exists for either object.
 */
export function injectVillageEmergentSites(
  input: VillageEmergentInjectionInput
): VillageLayout {
  const { layout, nodeCells, terrainKinds } = input;
  const sites = layout.sites;
  const siteIds = new Set(sites.map((site) => site.id));
  const reachable = reachableNodeSet(layout, sites);
  if (reachable.size === 0) return layout;

  const allSiteNodes = new Set(sites.flatMap((site) => site.nodeIds));
  const workNodes = new Set(
    sites
      .filter(
        (site) =>
          site.kind === "garden" ||
          site.kind === "fishing" ||
          site.kind === "dock"
      )
      .flatMap((site) => site.nodeIds)
  );
  const produceNodes = new Set(
    sites
      .filter((site) => site.rule.type === "produce")
      .flatMap((site) => site.nodeIds)
  );
  const settlementSites = sites.filter(
    (site) => site.rule.type === "store" || site.rule.type === "home"
  );
  const settlementCells = cellsForSites(settlementSites, nodeCells);
  if (settlementCells.length === 0) return layout;

  const added: VillageSiteDefinition[] = [];

  // Hearth: reachable non-garden/fishing node nearest homes/store.
  const hearthCandidates = sortNodeIdsByCell(
    reachable,
    nodeCells
  ).filter((entry) => !workNodes.has(entry.id));
  hearthCandidates.sort((left, right) => {
    const leftUsed = allSiteNodes.has(left.id) ? 1 : 0;
    const rightUsed = allSiteNodes.has(right.id) ? 1 : 0;
    if (leftUsed !== rightUsed) return leftUsed - rightUsed;
    const leftDistance = nearestCellDistance(left.cell, settlementCells);
    const rightDistance = nearestCellDistance(right.cell, settlementCells);
    if (leftDistance !== rightDistance) return leftDistance - rightDistance;
    return compareText(left.id, right.id);
  });
  const hearth = hearthCandidates[0] ?? null;
  if (hearth) {
    const hearthId = `hearth:${cellKey(hearth.cell)}`;
    if (!siteIds.has(hearthId)) {
      siteIds.add(hearthId);
      const ringNodeIds = [hearth.id];
      const adjacentCandidates = hearthCandidates.filter((entry) => {
        if (entry.id === hearth.id) return false;
        const dx = Math.abs(entry.cell.x - hearth.cell.x);
        const dz = Math.abs(entry.cell.z - hearth.cell.z);
        return dx + dz === 1;
      });
      for (const neighbor of adjacentCandidates) {
        if (ringNodeIds.length >= 4) break;
        ringNodeIds.push(neighbor.id);
      }
      added.push(
        createHearthSiteDefinition({
          id: hearthId,
          nodeIds: ringNodeIds,
          label: "Hearth",
        })
      );
    }
  }

  // Berry Grove: reachable meadow node not already a produce site.
  // Prefer a short scout distance from the settlement so local memory can
  // discover it inside a watchable 60-90s arc, without placing it on the
  // hearth or an existing garden.
  const berryCandidates = sortNodeIdsByCell(reachable, nodeCells).filter(
    (entry) => {
      if (entry.id === hearth?.id) return false;
      if (produceNodes.has(entry.id)) return false;
      const terrain = terrainKinds[entry.cell.z]?.[entry.cell.x];
      return terrain === "meadow";
    }
  );
  const forageBand = (distance: number): number => {
    if (distance >= 4 && distance <= 8) return 0;
    if (distance > 8) return 1;
    return 2;
  };
  berryCandidates.sort((left, right) => {
    const leftUsed = allSiteNodes.has(left.id) ? 1 : 0;
    const rightUsed = allSiteNodes.has(right.id) ? 1 : 0;
    if (leftUsed !== rightUsed) return leftUsed - rightUsed;
    const leftDistance = nearestCellDistance(left.cell, settlementCells);
    const rightDistance = nearestCellDistance(right.cell, settlementCells);
    const leftBand = forageBand(leftDistance);
    const rightBand = forageBand(rightDistance);
    if (leftBand !== rightBand) return leftBand - rightBand;
    if (leftDistance !== rightDistance) return leftDistance - rightDistance;
    return compareText(left.id, right.id);
  });
  const berry = berryCandidates[0] ?? null;
  if (berry) {
    const berryId = `berry-grove:${cellKey(berry.cell)}`;
    if (!siteIds.has(berryId)) {
      siteIds.add(berryId);
      added.push(
        createBerryGroveSiteDefinition({
          id: berryId,
          nodeIds: [berry.id],
          label: "Berry Grove",
        })
      );
    }
  }

  if (added.length === 0) return layout;
  return normalizeVillageLayout({
    graph: layout.graph,
    sites: [...sites, ...added],
  });
}

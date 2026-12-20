import type { PaintedCanvasState } from "./paintedCanvas";
import { parseTileKey, tileKey, type VillageWorld } from "./schema";

/**
 * Tactile Foraging & Supplies for Chapter 1.
 *
 * The Bramwells and river otters gather timber from revealed trees (Oren and
 * Clara) and driftwood from painted riverbanks (Milo and Wren). Supplies are
 * plain numbers spent on buildings: timber, driftwood and warmth.
 */

export interface VillageSupplies {
  timber: number;
  driftwood: number;
  warmth: number;
}

export const INITIAL_CHAPTER1_SUPPLIES: VillageSupplies = {
  timber: 3,
  driftwood: 0,
  warmth: 3,
};

export type ForagerId = "oren" | "clara" | "milo" | "wren";

export interface ForageNode {
  id: string;
  kind: "timber" | "driftwood";
  gx: number;
  gz: number;
  gatherers: readonly ForagerId[];
}

const TIMBER_GATHERERS: readonly ForagerId[] = Object.freeze([
  "oren",
  "clara",
]);
const DRIFTWOOD_GATHERERS: readonly ForagerId[] = Object.freeze([
  "milo",
  "wren",
]);

export const MAX_TIMBER_FORAGE_NODES = 6;
export const MAX_DRIFTWOOD_FORAGE_NODES = 4;

const NO_COST: VillageSupplies = { timber: 0, driftwood: 0, warmth: 0 };

export function getBuildingSupplyCost(kind: string): VillageSupplies {
  switch (kind) {
    case "cottage":
      return { timber: 2, driftwood: 0, warmth: 1 };
    case "wall":
    case "tower":
      return { timber: 2, driftwood: 0, warmth: 0 };
    case "mill":
    case "market":
      return { timber: 2, driftwood: 0, warmth: 1 };
    case "bridge":
      return { timber: 2, driftwood: 3, warmth: 2 };
    case "path":
    case "tree":
    case "flower":
    default:
      return { ...NO_COST };
  }
}

export function canAffordSupplies(
  have: VillageSupplies,
  cost: VillageSupplies
): boolean {
  return (
    have.timber >= cost.timber &&
    have.driftwood >= cost.driftwood &&
    have.warmth >= cost.warmth
  );
}

export function spendSupplies(
  have: VillageSupplies,
  cost: VillageSupplies
): VillageSupplies {
  return {
    timber: Math.max(0, have.timber - cost.timber),
    driftwood: Math.max(0, have.driftwood - cost.driftwood),
    warmth: Math.max(0, have.warmth - cost.warmth),
  };
}

export function addSupplies(
  have: VillageSupplies,
  delta: Partial<VillageSupplies>
): VillageSupplies {
  return {
    timber: have.timber + (delta.timber ?? 0),
    driftwood: have.driftwood + (delta.driftwood ?? 0),
    warmth: have.warmth + (delta.warmth ?? 0),
  };
}

const CARDINAL_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const townCenterOf = (
  world: VillageWorld
): { gx: number; gz: number } => {
  const buildings = Object.values(world.buildings);
  const hall = buildings.find((building) => building.kind === "town_center");
  if (hall) return { gx: hall.gx, gz: hall.gz };
  return { gx: (world.width - 1) / 2, gz: (world.height - 1) / 2 };
};

const isPaintedTree = (world: VillageWorld, key: string): boolean => {
  const tile = world.tiles[key];
  if (!tile) return false;
  const foliage = tile.foliage as string;
  return foliage === "trees" || foliage === "tree";
};

const isPaintedRiverbank = (
  world: VillageWorld,
  key: string,
  gx: number,
  gz: number
): boolean => {
  const tile = world.tiles[key];
  if (!tile || tile.terrain === "water") return false;
  return CARDINAL_OFFSETS.some(
    (offset) =>
      world.tiles[tileKey(gx + offset.dx, gz + offset.dz)]?.terrain === "water"
  );
};

/**
 * Finds tactile foraging nodes inside the painted canvas only: timber from
 * painted trees, driftwood from painted riverbanks. Capped at the nearest 6
 * timber and 4 driftwood nodes to the Town Hall for a tidy, deterministic list.
 */
export function evaluateForageNodes(
  world: VillageWorld,
  canvas: PaintedCanvasState
): ForageNode[] {
  const center = townCenterOf(world);
  const timber: Array<{ node: ForageNode; distance: number }> = [];
  const driftwood: Array<{ node: ForageNode; distance: number }> = [];

  for (const key of canvas.paintedTiles) {
    const coord = parseTileKey(key);
    if (!coord) continue;
    const dx = coord.gx - center.gx;
    const dz = coord.gz - center.gz;
    const distance = dx * dx + dz * dz;

    if (isPaintedTree(world, key)) {
      timber.push({
        node: {
          id: `timber:${key}`,
          kind: "timber",
          gx: coord.gx,
          gz: coord.gz,
          gatherers: TIMBER_GATHERERS,
        },
        distance,
      });
    }

    if (isPaintedRiverbank(world, key, coord.gx, coord.gz)) {
      driftwood.push({
        node: {
          id: `driftwood:${key}`,
          kind: "driftwood",
          gx: coord.gx,
          gz: coord.gz,
          gatherers: DRIFTWOOD_GATHERERS,
        },
        distance,
      });
    }
  }

  const byDistance = (
    a: { node: ForageNode; distance: number },
    b: { node: ForageNode; distance: number }
  ): number =>
    a.distance - b.distance ||
    a.node.gz - b.node.gz ||
    a.node.gx - b.node.gx ||
    a.node.id.localeCompare(b.node.id);

  return [
    ...timber
      .sort(byDistance)
      .slice(0, MAX_TIMBER_FORAGE_NODES)
      .map((entry) => entry.node),
    ...driftwood
      .sort(byDistance)
      .slice(0, MAX_DRIFTWOOD_FORAGE_NODES)
      .map((entry) => entry.node),
  ];
}

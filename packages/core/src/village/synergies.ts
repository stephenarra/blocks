import { isBridgeTile, isGateTile } from "./pathfinding";
import {
  getTileAt,
  isInVillageBounds,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageTile,
  type VillageWorld,
} from "./schema";

export type VillageSynergyId =
  | "woodland_charm"
  | "waterside_peace"
  | "hilltop_breeze"
  | "crossroads_stall"
  | "riverside_trade"
  | "high_sightline"
  | "bridgehead_watch";

export interface VillageSynergyBonus {
  id: VillageSynergyId;
  label: string;
  effectLabel: string;
  bonusCoins: number;
  bonusRange: number;
  bonusVillagers: number;
  bonusSpeedMultiplier: number;
  sourceCoords: GridCoord[];
}

export interface VillageSynergyReport {
  kind: VillageBuildingKind;
  gx: number;
  gz: number;
  bonuses: VillageSynergyBonus[];
  totalBonusCoins: number;
  totalBonusRange: number;
  totalBonusVillagers: number;
  totalSpeedMultiplier: number;
}

const CARDINALS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const byCoord = (a: GridCoord, b: GridCoord): number =>
  a.gx - b.gx || a.gz - b.gz;

/**
 * Tiles the map actually stores. `getTileAt` fills every missing key with
 * ocean, and counting that basin would mark every sparse cottage as waterside.
 */
const authoredTile = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageTile | null => {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) return null;
  if (!Object.hasOwn(world.tiles, tileKey(gx, gz))) return null;
  return getTileAt(world, gx, gz);
};

const hasTree = (tile: VillageTile): boolean => tile.foliage === "trees";

const isWater = (tile: VillageTile): boolean => tile.terrain === "water";

/** Land paths and gates, plus bridge decks. */
const isApproachTile = (tile: VillageTile): boolean =>
  isBridgeTile(tile) || (tile.hasPath && tile.terrain !== "water");

const withinRadius = (
  world: VillageWorld,
  gx: number,
  gz: number,
  radius: number,
  match: (tile: VillageTile) => boolean
): GridCoord[] => {
  const found: GridCoord[] = [];
  for (let z = gz - radius; z <= gz + radius; z += 1) {
    for (let x = gx - radius; x <= gx + radius; x += 1) {
      const tile = authoredTile(world, x, z);
      if (!tile || !match(tile)) continue;
      found.push({ gx: x, gz: z });
    }
  }
  found.sort(byCoord);
  return found;
};

const cardinalApproaches = (
  world: VillageWorld,
  gx: number,
  gz: number
): GridCoord[] => {
  const found: GridCoord[] = [];
  for (const step of CARDINALS) {
    const x = gx + step.dx;
    const z = gz + step.dz;
    const tile = authoredTile(world, x, z);
    if (!tile || !isApproachTile(tile)) continue;
    found.push({ gx: x, gz: z });
  }
  found.sort(byCoord);
  return found;
};

const bonus = (
  id: VillageSynergyId,
  label: string,
  effectLabel: string,
  sourceCoords: GridCoord[],
  amounts: Partial<
    Pick<
      VillageSynergyBonus,
      "bonusCoins" | "bonusRange" | "bonusVillagers" | "bonusSpeedMultiplier"
    >
  > = {}
): VillageSynergyBonus => ({
  id,
  label,
  effectLabel,
  bonusCoins: amounts.bonusCoins ?? 0,
  bonusRange: amounts.bonusRange ?? 0,
  bonusVillagers: amounts.bonusVillagers ?? 0,
  bonusSpeedMultiplier: amounts.bonusSpeedMultiplier ?? 0,
  sourceCoords,
});

const finish = (
  kind: VillageBuildingKind,
  gx: number,
  gz: number,
  bonuses: VillageSynergyBonus[]
): VillageSynergyReport => ({
  kind,
  gx,
  gz,
  bonuses,
  totalBonusCoins: bonuses.reduce((sum, entry) => sum + entry.bonusCoins, 0),
  totalBonusRange: bonuses.reduce((sum, entry) => sum + entry.bonusRange, 0),
  totalBonusVillagers: bonuses.reduce(
    (sum, entry) => sum + entry.bonusVillagers,
    0
  ),
  totalSpeedMultiplier:
    1 + bonuses.reduce((sum, entry) => sum + entry.bonusSpeedMultiplier, 0),
});

const cottageBonuses = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageSynergyBonus[] => {
  const bonuses: VillageSynergyBonus[] = [];
  const trees = withinRadius(world, gx, gz, 1, hasTree);
  if (trees.length > 0) {
    bonuses.push(
      bonus("woodland_charm", "Woodland Charm", "+1 Villager", trees, {
        bonusVillagers: 1,
      })
    );
  }
  const water = withinRadius(world, gx, gz, 1, isWater);
  if (water.length > 0) {
    bonuses.push(
      bonus("waterside_peace", "Waterside Peace", "+1 Coin", water, {
        bonusCoins: 1,
      })
    );
  }
  return bonuses;
};

const millBonuses = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageSynergyBonus[] => {
  if (getTileAt(world, gx, gz).elevation < 2) return [];
  return [
    bonus(
      "hilltop_breeze",
      "Hilltop Breeze",
      "Hilltop · +1 Coin & Breeze",
      [{ gx, gz }],
      { bonusCoins: 1, bonusSpeedMultiplier: 0.1 }
    ),
  ];
};

const marketBonuses = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageSynergyBonus[] => {
  const bonuses: VillageSynergyBonus[] = [];
  const approaches = cardinalApproaches(world, gx, gz);
  const besideBridge = approaches.some((coord) => {
    const tile = authoredTile(world, coord.gx, coord.gz);
    return tile !== null && isBridgeTile(tile);
  });
  if (approaches.length >= 2 || besideBridge) {
    bonuses.push(
      bonus("crossroads_stall", "Crossroads", "+1 Coin", approaches, {
        bonusCoins: 1,
      })
    );
  }
  const bridges = withinRadius(world, gx, gz, 2, isBridgeTile);
  if (bridges.length > 0) {
    bonuses.push(
      bonus(
        "riverside_trade",
        "Riverside Trade",
        "Bridgehead · +1 Coin",
        bridges,
        { bonusCoins: 1 }
      )
    );
  }
  return bonuses;
};

const towerBonuses = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageSynergyBonus[] => {
  const bonuses: VillageSynergyBonus[] = [];
  if (getTileAt(world, gx, gz).elevation >= 2) {
    bonuses.push(
      bonus("high_sightline", "High Sightline", "+1.25 Range", [{ gx, gz }], {
        bonusRange: 1.25,
      })
    );
  }
  const crossings = withinRadius(
    world,
    gx,
    gz,
    2,
    (tile) => isBridgeTile(tile) || isGateTile(tile)
  );
  if (crossings.length > 0) {
    bonuses.push(
      bonus("bridgehead_watch", "Bridgehead Watch", "Guards Crossing", crossings)
    );
  }
  return bonuses;
};

export const evaluatePlacementSynergies = (
  world: VillageWorld,
  kind: VillageBuildingKind,
  gx: number,
  gz: number
): VillageSynergyReport => {
  switch (kind) {
    case "town_center":
      return finish(kind, gx, gz, cottageBonuses(world, gx, gz));
    case "cottage":
      return finish(kind, gx, gz, cottageBonuses(world, gx, gz));
    case "mill":
      return finish(kind, gx, gz, millBonuses(world, gx, gz));
    case "market":
      return finish(kind, gx, gz, marketBonuses(world, gx, gz));
    case "tower":
      return finish(kind, gx, gz, towerBonuses(world, gx, gz));
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
};

export const evaluateBuildingSynergies = (
  world: VillageWorld,
  building: VillageBuilding
): VillageSynergyReport =>
  evaluatePlacementSynergies(world, building.kind, building.gx, building.gz);

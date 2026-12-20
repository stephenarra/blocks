import { getBuildingSpec } from "./catalog";
import { getLandmarkSummary } from "./landmarks";
import { bestEntryPath, buildVillagePathGraph } from "./pathfinding";
import { marketGardenCells } from "./gardens";
import { bestBuildingRotation } from "./places";
import {
  VILLAGE_COLORS,
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageColorId,
  type VillageCommand,
  type VillageTile,
  type VillageWorld,
} from "./schema";

/**
 * Cozy Village card hand and living Flow deck.
 *
 * Draws are a pure function of `(seed, cursor)`. Placements become the same
 * `VillageCommand`s the rules engine already applies. The hand stays full,
 * deliveries pay Coins, and a real-time Day/Dusk cycle restores a free cycle
 * plus a Dawn bonus. Callers pass `dt` and the delivery total. No rendering.
 */

export const VILLAGE_CARD_KINDS = [
  "cobble_road",
  "stone_bridge",
  "cottage",
  "market",
  "windmill",
  "stone_wall",
  "watchtower",
  "pine_grove",
  "flower_bed",
  "terrace_hill",
] as const;

export type VillageCardKind = (typeof VILLAGE_CARD_KINDS)[number];

export interface VillageCardDef {
  kind: VillageCardKind;
  label: string;
  maxCharges: number;
  /** Coins charged the first time this card is played. Later charges are free. */
  cost: number;
  subtitle: string;
}

export const VILLAGE_CARD_DEFS: Record<VillageCardKind, VillageCardDef> = {
  cobble_road: {
    kind: "cobble_road",
    label: "Cobble Path",
    maxCharges: 3,
    cost: 1,
    subtitle: "A door can reach a job. The same road is a way in.",
  },
  stone_bridge: {
    kind: "stone_bridge",
    label: "Stone Bridge",
    maxCharges: 1,
    cost: 3,
    subtitle: "The far bank joins the walks. This deck is the tile the water can take.",
  },
  cottage: {
    kind: "cottage",
    label: "Cottage",
    maxCharges: 1,
    cost: 3,
    subtitle: "A door someone can leave from. Another household to serve.",
  },
  market: {
    kind: "market",
    label: "Market",
    maxCharges: 1,
    cost: 4,
    subtitle: "A meeting for the doors that can arrive. The doors that cannot stay home.",
  },
  windmill: {
    kind: "windmill",
    label: "Windmill",
    maxCharges: 1,
    cost: 5,
    subtitle: "Flour for whoever can reach the yard. Open sky is where crows circle.",
  },
  stone_wall: {
    kind: "stone_wall",
    label: "Stone Wall",
    maxCharges: 3,
    cost: 1,
    subtitle: "Fills a gap the cliffs and the river left open. A path through the stones is a gate.",
  },
  watchtower: {
    kind: "watchtower",
    label: "Stone Tower",
    maxCharges: 1,
    cost: 5,
    subtitle: "A tall stone tower over the lane. Someone has to carry to it.",
  },
  pine_grove: {
    kind: "pine_grove",
    label: "Pine Woods",
    maxCharges: 2,
    cost: 1,
    subtitle: "Sky closes over what the trees stand against. That ground is no longer a path, a yard, or a bed.",
  },
  flower_bed: {
    kind: "flower_bed",
    label: "Flower bed",
    maxCharges: 2,
    cost: 1,
    subtitle: "A bed at a door, so that resident stays home.",
  },
  terrace_hill: {
    kind: "terrace_hill",
    label: "Raise Land",
    maxCharges: 2,
    cost: 1,
    subtitle: "A watch here sees farther. The climb is longer.",
  },
};

export interface VillageCard {
  id: string;
  kind: VillageCardKind;
  /** Set for cottage, market, windmill, and watchtower. */
  color?: VillageColorId;
  charges: number;
  maxCharges: number;
}

export const VILLAGE_HAND_SIZE = 3;

/**
 * Shared-room progressive build kit. Local Play uses FESTIVAL_KIT with every
 * card available from the start.
 */
const PLAY_KIT_DAY_1: readonly VillageCardKind[] = [
  "cottage",
  "stone_wall",
  "flower_bed",
  "watchtower",
];
const PLAY_KIT_DAY_2_UNLOCKS: readonly VillageCardKind[] = [
  "stone_bridge",
  "market",
];
const PLAY_KIT_DAY_3_UNLOCKS: readonly VillageCardKind[] = ["windmill"];

export const getUnlockedPlayKit = (
  cycleCount: number
): readonly VillageCardKind[] => {
  const cycle = Math.max(0, Math.floor(cycleCount));
  if (cycle === 0) return PLAY_KIT_DAY_1;
  if (cycle === 1) return [...PLAY_KIT_DAY_1, ...PLAY_KIT_DAY_2_UNLOCKS];
  return [
    ...PLAY_KIT_DAY_1,
    ...PLAY_KIT_DAY_2_UNLOCKS,
    ...PLAY_KIT_DAY_3_UNLOCKS,
  ];
};

export const getNewlyUnlockedAtDawn = (
  cycleCount: number
): readonly VillageCardKind[] => {
  const cycle = Math.max(0, Math.floor(cycleCount));
  if (cycle === 1) return PLAY_KIT_DAY_2_UNLOCKS;
  if (cycle === 2) return PLAY_KIT_DAY_3_UNLOCKS;
  return [];
};

/**
 * Single-tile coin costs for the shared-room build kit (no 3-pack charges).
 * Local Play places every brush card for free.
 */
export const PLAY_KIT_COSTS: Record<VillageCardKind, number> = {
  cobble_road: 1,
  stone_wall: 1,
  pine_grove: 1,
  flower_bed: 1,
  terrace_hill: 1,
  cottage: 3,
  stone_bridge: 3,
  market: 4,
  windmill: 5,
  watchtower: 5,
};

export const getPlayKitCost = (kind: VillageCardKind): number =>
  PLAY_KIT_COSTS[kind];

const BUILDING_SELL_CARD: Record<VillageBuildingKind, VillageCardKind | null> =
  {
    town_center: null,
    cottage: "cottage",
    market: "market",
    mill: "windmill",
    tower: "watchtower",
  };

/** Coins returned when selling a building in Play. The Town Hall cannot be sold. */
export const getBuildingSellRefund = (
  building: Pick<VillageBuilding, "kind" | "floors">
): number => {
  const cardKind = BUILDING_SELL_CARD[building.kind];
  if (!cardKind) return 0;
  const base = PLAY_KIT_COSTS[cardKind];
  const upgrade =
    building.floors >= 2 ? getBuildingSpec(building.kind).upgradeCost : 0;
  return Math.max(1, Math.round((base + upgrade) / 2));
};
export const DELIVERIES_PER_CARD = 4;
export const EMPTY_HAND_REFILL_SEC = 4.0;
/** Legacy card-count marker. Playing cards no longer starts Dusk. */
export const CARDS_PER_DUSK = 6;
/** Length of one Day before Dusk begins. A full Dawn cycle is 60 seconds. */
export const DAY_DURATION_SEC = 45.0;
export const DUSK_DURATION_SEC = 15.0;
/** Cycles restored when a Dusk Tide ends and Dawn begins. */
export const CYCLES_PER_DAWN = 1;
/** A hand can bank at most this many card cycles between Dawns. */
export const MAX_STORED_CYCLES = 3;
/** Coins a new village starts with. */
export const STARTING_COINS = 4;
/** Coins charged to cycle a card after the free Dawn cycles are gone. */
export const PAID_CYCLE_COST = 2;
/** Coins awarded when Dusk ends and Dawn begins. */
export const DAWN_COIN_BONUS = 1;
/** Bonus Dawn coins awarded when a Dusk wave ends with zero breaches. */
export const CLEAN_DEFENSE_COIN_BONUS = 0;

export interface VillageDawnIncomeBreakdown {
  baseCoins: number;
  buildingCoins: number;
  synergyCoins: number;
  landmarkCoins: number;
  awakenedLandmarkCount: number;
  cleanDefenseBonus: number;
  connectedBuildingCount: number;
  unconnectedBuildingCount: number;
  ruinedBuildingCount: number;
  total: number;
}

const DAWN_BUILDING_COINS: Record<VillageBuildingKind, number> = {
  town_center: 1,
  cottage: 1,
  market: 2,
  mill: 1,
  tower: 0,
};

/**
 * Returns the IDs of all buildings connected to the village's Town Hall anchor
 * (either the anchor itself, cardinally adjacent to it, or reachable via
 * connected Cobble Paths and Stone Bridges).
 */
export const getConnectedBuildingIds = (world: VillageWorld): Set<string> => {
  const all = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const connected = new Set<string>();
  if (all.length === 0) return connected;

  const anchor =
    world.buildings["town_center"] ??
    all.find((b) => b.kind === "town_center") ??
    world.buildings["hearth_cottage"] ??
    all.find((b) => b.kind === "cottage") ??
    all[0]!;
  connected.add(anchor.id);

  const graph = buildVillagePathGraph(world);
  for (const building of all) {
    if (building.id === anchor.id) continue;
    const manhattan =
      Math.abs(building.gx - anchor.gx) + Math.abs(building.gz - anchor.gz);
    if (manhattan <= 1) {
      connected.add(building.id);
      continue;
    }
    if (bestEntryPath(graph, anchor.id, building.id) !== null) {
      connected.add(building.id);
    }
  }
  return connected;
};

/**
 * Shared-room Dawn coin payout: base allowance + road-connected intact
 * buildings + landmark coins + clean defense bonus.
 * Buildings ruined during Dusk earn 0 coins that night before auto-repairing.
 */
export const getDawnCoinBreakdown = (
  world: VillageWorld,
  breachesThisWave = 0,
  ruinedBuildingIds?: ReadonlySet<string> | readonly string[]
): VillageDawnIncomeBreakdown => {
  const connectedIds = getConnectedBuildingIds(world);
  const ruinedSet =
    ruinedBuildingIds instanceof Set
      ? ruinedBuildingIds
      : new Set(ruinedBuildingIds ?? []);
  let buildingCoins = 0;
  const synergyCoins = 0;
  let connectedBuildingCount = 0;
  let unconnectedBuildingCount = 0;
  let ruinedBuildingCount = 0;

  for (const building of Object.values(world.buildings)) {
    const base = DAWN_BUILDING_COINS[building.kind];
    if (base <= 0) continue;
    if (ruinedSet.has(building.id)) {
      ruinedBuildingCount += 1;
      continue;
    }
    if (!connectedIds.has(building.id)) {
      unconnectedBuildingCount += 1;
      continue;
    }
    connectedBuildingCount += 1;
    buildingCoins += base;
  }
  const cleanDefenseBonus =
    breachesThisWave === 0 ? CLEAN_DEFENSE_COIN_BONUS : 0;
  const landmarkSummary = getLandmarkSummary(world);
  const landmarkCoins = landmarkSummary.bonusDawnCoins;
  const awakenedLandmarkCount = landmarkSummary.awakenedCount;
  const baseCoins = DAWN_COIN_BONUS;
  return {
    baseCoins,
    buildingCoins,
    synergyCoins,
    landmarkCoins,
    awakenedLandmarkCount,
    cleanDefenseBonus,
    connectedBuildingCount,
    unconnectedBuildingCount,
    ruinedBuildingCount,
    total: baseCoins + buildingCoins + landmarkCoins + cleanDefenseBonus,
  };
};

/**
 * Prosperity a village must reach before the next Dawn feels earned.
 * Grows with each survived cycle so later nights ask for more.
 */
export const getDawnTarget = (cycleCount: number): number =>
  12 +
  Math.max(0, cycleCount) * 16 +
  Math.max(0, cycleCount) * Math.max(0, cycleCount) * 3;

/** Dawns a run survives before the meadow becomes endless. */
export const RUN_VICTORY_DAWN = 5;

/**
 * Dawn prosperity already banked by fortifications:
 * each gate (wall crossed by a path) is worth 1, each watchtower 2.
 */
export const getFortificationBonus = (world: VillageWorld): number => {
  let bonus = 0;
  for (const tile of Object.values(world.tiles)) {
    if (tile.hasWall && tile.hasPath) bonus += 1;
  }
  for (const building of Object.values(world.buildings)) {
    bonus += getBuildingSpec(building.kind).dawnFortBonus;
  }
  return bonus;
};

export interface VillageDeckState {
  seed: number;
  drawCursor: number;
  hand: VillageCard[];
  cardsPlayed: number;
  /** Deliveries already converted into Coins. */
  lastDeliveryMilestone: number;
  /** 1 when the hand is full. */
  drawProgress: number;
  /** Counts up while the hand is empty so the player is never soft-locked. */
  emptyRefillTimer: number;
  /** Seconds elapsed in the current Day. Resets when Dusk begins. */
  dayElapsed: number;
  /** Greater than 0 during an active Dusk Tide. */
  duskRemaining: number;
  /** How many Dawns have been survived. */
  cycleCount: number;
  /** Card cycles the player may still spend before the next Dawn. */
  cyclesRemaining: number;
  /** Spent on the first charge of a card and on paid cycles. */
  coins: number;
}

const STARTER_KINDS: readonly VillageCardKind[] = [
  "cobble_road",
  "stone_bridge",
  "cottage",
];

const MILESTONE_KINDS: readonly VillageCardKind[] = [
  "stone_bridge",
  "watchtower",
  "market",
];

/** Weights sum to 100 and are the percent chance of each free draw. */
const CARD_WEIGHTS: readonly { kind: VillageCardKind; weight: number }[] = [
  { kind: "cobble_road", weight: 20 },
  { kind: "cottage", weight: 16 },
  { kind: "stone_wall", weight: 12 },
  { kind: "stone_bridge", weight: 10 },
  { kind: "pine_grove", weight: 9 },
  { kind: "flower_bed", weight: 9 },
  { kind: "terrace_hill", weight: 8 },
  { kind: "market", weight: 6 },
  { kind: "windmill", weight: 5 },
  { kind: "watchtower", weight: 5 },
];

const WEIGHT_TOTAL = 100;

const BUILDING_CARD_KINDS: ReadonlySet<VillageCardKind> = new Set([
  "cottage",
  "market",
  "windmill",
  "watchtower",
]);

const CARDINALS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const DEFAULT_BUILDING_COLOR: Record<
  "cottage" | "market" | "windmill" | "watchtower",
  VillageColorId
> = {
  cottage: getBuildingSpec("cottage").defaultColor,
  market: getBuildingSpec("market").defaultColor,
  windmill: getBuildingSpec("mill").defaultColor,
  watchtower: getBuildingSpec("tower").defaultColor,
};

/**
 * Murmur-style finalizer. Successive cursors land uniformly on the weight table.
 */
const mix32 = (seed: number, cursor: number): number => {
  let h = ((seed >>> 0) ^ Math.imul((cursor + 1) | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};

const pickWeightedKind = (roll: number): VillageCardKind => {
  const bucket = roll % WEIGHT_TOTAL;
  let acc = 0;
  for (const entry of CARD_WEIGHTS) {
    acc += entry.weight;
    if (bucket < acc) return entry.kind;
  }
  return "cobble_road";
};

const resolveKind = (seed: number, cursor: number): VillageCardKind => {
  if (cursor >= 0 && cursor < STARTER_KINDS.length) {
    return STARTER_KINDS[cursor] ?? "cobble_road";
  }
  if (cursor > 0 && cursor % 6 === 0) {
    const index = Math.floor(cursor / 6) % MILESTONE_KINDS.length;
    return MILESTONE_KINDS[index] ?? "stone_bridge";
  }
  return pickWeightedKind(mix32(seed, cursor));
};

const colorForDraw = (seed: number, cursor: number): VillageColorId => {
  const index = mix32(seed ^ 0x9e3779b9, cursor) % VILLAGE_COLORS.length;
  return VILLAGE_COLORS[index] ?? "terracotta";
};

export const drawNextVillageCard = (
  seed: number,
  cursor: number
): VillageCard => {
  const kind = resolveKind(seed, cursor);
  const def = VILLAGE_CARD_DEFS[kind];
  const card: VillageCard = {
    id: `vcard_${seed}_${cursor}`,
    kind,
    charges: def.maxCharges,
    maxCharges: def.maxCharges,
  };
  if (BUILDING_CARD_KINDS.has(kind)) {
    card.color = colorForDraw(seed, cursor);
  }
  return card;
};

export const createInitialDeckState = (seed = 42): VillageDeckState => {
  const hand: VillageCard[] = [];
  for (let cursor = 0; cursor < VILLAGE_HAND_SIZE; cursor += 1) {
    hand.push(drawNextVillageCard(seed, cursor));
  }
  return {
    seed,
    drawCursor: VILLAGE_HAND_SIZE,
    hand,
    cardsPlayed: 0,
    lastDeliveryMilestone: 0,
    drawProgress: 0,
    emptyRefillTimer: 0,
    dayElapsed: 0,
    duskRemaining: 0,
    cycleCount: 0,
    cyclesRemaining: CYCLES_PER_DAWN,
    coins: STARTING_COINS,
  };
};

const cardinalTiles = (
  world: VillageWorld,
  gx: number,
  gz: number
): VillageTile[] => {
  const tiles: VillageTile[] = [];
  for (const step of CARDINALS) {
    const nx = gx + step.dx;
    const nz = gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    tiles.push(getTileAt(world, nx, nz));
  }
  return tiles;
};

const hasBridgeAnchor = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean =>
  cardinalTiles(world, gx, gz).some(
    (tile) => tile.terrain !== "water" || tile.hasPath
  );

const hasLandNeighbor = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean =>
  cardinalTiles(world, gx, gz).some((tile) => tile.terrain !== "water");

const canPlaceKind = (
  world: VillageWorld,
  kind: VillageCardKind,
  gx: number,
  gz: number,
  buildingHere: boolean
): boolean => {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) return false;
  const tile = getTileAt(world, gx, gz);
  const land = tile.terrain !== "water";

  switch (kind) {
    case "cobble_road":
      return land && !tile.hasPath && !buildingHere;
    case "stone_bridge":
      return (
        tile.terrain === "water" &&
        !tile.hasPath &&
        hasBridgeAnchor(world, gx, gz)
      );
    case "cottage":
    case "market":
    case "windmill":
    case "watchtower":
      return land && !buildingHere && !tile.hasWall;
    case "stone_wall":
      return land && !tile.hasWall && !buildingHere;
    case "pine_grove":
      return (
        land &&
        !tile.hasPath &&
        !tile.hasWall &&
        !buildingHere &&
        tile.foliage !== "trees"
      );
    case "flower_bed":
      return (
        land &&
        !tile.hasPath &&
        !tile.hasWall &&
        !buildingHere &&
        tile.foliage !== "flowers"
      );
    case "terrace_hill":
      if (tile.terrain === "meadow") return !buildingHere;
      return (
        tile.terrain === "water" &&
        !tile.hasPath &&
        hasLandNeighbor(world, gx, gz)
      );
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
};

const buildingCells = (world: VillageWorld): Set<string> => {
  const cells = new Set<string>();
  for (const building of Object.values(world.buildings)) {
    cells.add(tileKey(building.gx, building.gz));
  }
  return cells;
};

export const getValidCellsForCard = (
  world: VillageWorld,
  card: VillageCard
): GridCoord[] => {
  const occupied = buildingCells(world);
  const cells: GridCoord[] = [];
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (
        canPlaceKind(world, card.kind, gx, gz, occupied.has(tileKey(gx, gz)))
      ) {
        cells.push({ gx, gz });
      }
    }
  }
  return cells;
};

export const isValidCardPlacement = (
  world: VillageWorld,
  card: VillageCard,
  cell: GridCoord
): boolean => {
  if (!isInVillageBounds(cell.gx, cell.gz, world.width, world.height)) {
    return false;
  }
  return canPlaceKind(
    world,
    card.kind,
    cell.gx,
    cell.gz,
    getBuildingAt(world, cell.gx, cell.gz) !== undefined
  );
};

const timberReservedCells = (world: VillageWorld): Set<string> => {
  const reserved = new Set<string>();
  for (const site of world.timberSites ?? []) {
    reserved.add(tileKey(site.gx, site.gz));
    if (site.source) {
      reserved.add(tileKey(site.source.gx, site.source.gz));
    }
  }
  return reserved;
};

const placeCommands = (
  world: VillageWorld,
  cell: GridCoord,
  kind: VillageBuildingKind,
  color: VillageColorId,
  floors?: 2
): VillageCommand[] => {
  // Face the nearest lane so the doorstep path leaves from the front of the
  // building instead of circling around to a side or rear tile.
  const rotation = bestBuildingRotation(world, kind, cell.gx, cell.gz);
  return [
    {
      type: "place_building",
      gx: cell.gx,
      gz: cell.gz,
      kind,
      color,
      ...(floors !== undefined ? { floors } : {}),
      rotation,
    },
  ];
};

export const buildCommandsForCardPlacement = (
  world: VillageWorld,
  card: VillageCard,
  cell: GridCoord
): VillageCommand[] => {
  if (!isValidCardPlacement(world, card, cell)) return [];
  const at: GridCoord = { gx: cell.gx, gz: cell.gz };

  switch (card.kind) {
    case "cobble_road":
      return [{ type: "draw_path", cells: [at] }];
    case "stone_bridge":
      return [{ type: "draw_path", cells: [at] }];
    case "cottage":
      return placeCommands(
        world,
        at,
        "cottage",
        card.color ?? DEFAULT_BUILDING_COLOR.cottage
      );
    case "market":
      return placeCommands(
        world,
        at,
        "market",
        card.color ?? DEFAULT_BUILDING_COLOR.market
      );
    case "windmill":
      return placeCommands(
        world,
        at,
        "mill",
        card.color ?? DEFAULT_BUILDING_COLOR.windmill
      );
    case "watchtower":
      return placeCommands(
        world,
        at,
        "tower",
        card.color ?? DEFAULT_BUILDING_COLOR.watchtower,
        2
      );
    case "stone_wall":
      return [{ type: "draw_wall", cells: [at] }];
    case "pine_grove":
      return [{ type: "paint_foliage", cells: [at], foliage: "trees" }];
    case "flower_bed":
      return [{ type: "paint_foliage", cells: [at], foliage: "flowers" }];
    case "terrace_hill": {
      const tile = getTileAt(world, at.gx, at.gz);
      if (tile.terrain === "water") {
        return [
          {
            type: "paint_terrain",
            cells: [at],
            terrain: "meadow",
            elevation: 1,
          },
        ];
      }
      return [
        {
          type: "paint_terrain",
          cells: [at],
          terrain: "hill",
          elevation: 2,
        },
      ];
    }
    default: {
      const unreachable: never = card.kind;
      return unreachable;
    }
  }
};

const cloneDeck = (
  deck: VillageDeckState,
  patch: Partial<Omit<VillageDeckState, "hand">> & { hand?: VillageCard[] }
): VillageDeckState => ({
  seed: deck.seed,
  drawCursor: deck.drawCursor,
  hand: deck.hand,
  cardsPlayed: deck.cardsPlayed,
  lastDeliveryMilestone: deck.lastDeliveryMilestone,
  drawProgress: deck.drawProgress,
  emptyRefillTimer: deck.emptyRefillTimer,
  dayElapsed: deck.dayElapsed,
  duskRemaining: deck.duskRemaining,
  cycleCount: deck.cycleCount,
  cyclesRemaining: deck.cyclesRemaining,
  coins: deck.coins,
  ...patch,
});

/** A partial card was already paid for on its first charge. */
export const canAffordCard = (
  deck: VillageDeckState,
  card: VillageCard
): boolean =>
  card.charges < card.maxCharges ||
  deck.coins >= VILLAGE_CARD_DEFS[card.kind].cost;

/** Returns null when `amount` is not a finite non-negative number the deck can pay. */
export const spendCoins = (
  deck: VillageDeckState,
  amount: number
): VillageDeckState | null => {
  if (!Number.isFinite(amount) || amount < 0 || deck.coins < amount) return null;
  return cloneDeck(deck, { coins: deck.coins - amount });
};

export const consumeCardCharge = (
  deck: VillageDeckState,
  cardId: string
): {
  deck: VillageDeckState;
  cardCompleted: boolean;
  triggeredDusk: boolean;
} => {
  const index = deck.hand.findIndex((card) => card.id === cardId);
  if (index < 0) {
    return { deck, cardCompleted: false, triggeredDusk: false };
  }

  const card = deck.hand[index];
  if (!card) {
    return { deck, cardCompleted: false, triggeredDusk: false };
  }

  const def = VILLAGE_CARD_DEFS[card.kind];
  let coins = deck.coins;
  if (card.charges === card.maxCharges) {
    if (coins < def.cost) {
      return { deck, cardCompleted: false, triggeredDusk: false };
    }
    coins -= def.cost;
  }

  const charges = card.charges - 1;
  if (charges > 0) {
    const hand = deck.hand.slice();
    hand[index] = { ...card, charges };
    return {
      deck: cloneDeck(deck, { hand, coins }),
      cardCompleted: false,
      triggeredDusk: false,
    };
  }

  const hand = deck.hand.filter((_, i) => i !== index);
  const drawCursor = deck.drawCursor + 1;
  hand.push(drawNextVillageCard(deck.seed, deck.drawCursor));
  return {
    deck: cloneDeck(deck, {
      hand,
      cardsPlayed: deck.cardsPlayed + 1,
      coins,
      drawCursor,
    }),
    cardCompleted: true,
    triggeredDusk: false,
  };
};

export const cycleCardInHand = (
  deck: VillageDeckState,
  cardId: string
): VillageDeckState => {
  const index = deck.hand.findIndex((card) => card.id === cardId);
  if (index < 0) return deck;
  const useFree = deck.cyclesRemaining > 0;
  if (!useFree && deck.coins < PAID_CYCLE_COST) return deck;
  const hand = deck.hand.slice();
  hand[index] = drawNextVillageCard(deck.seed, deck.drawCursor);
  return cloneDeck(deck, {
    hand,
    drawCursor: deck.drawCursor + 1,
    ...(useFree
      ? { cyclesRemaining: deck.cyclesRemaining - 1 }
      : { coins: deck.coins - PAID_CYCLE_COST }),
  });
};

const deal = (hand: VillageCard[], seed: number, cursor: number): number => {
  hand.push(drawNextVillageCard(seed, cursor));
  return cursor + 1;
};

const fillHand = (
  hand: VillageCard[],
  seed: number,
  cursor: number
): number => {
  let drawCursor = cursor;
  while (hand.length < VILLAGE_HAND_SIZE) {
    drawCursor = deal(hand, seed, drawCursor);
  }
  return drawCursor;
};

export const advanceDeckState = (
  deck: VillageDeckState,
  totalDeliveries: number,
  dt: number,
  dawnCoinPayout: number = DAWN_COIN_BONUS
): { deck: VillageDeckState; duskStarted: boolean; duskEnded: boolean } => {
  const hand = deck.hand.slice();
  let coins = deck.coins;
  let lastDeliveryMilestone = deck.lastDeliveryMilestone;
  let drawCursor = deck.drawCursor;
  let duskRemaining = deck.duskRemaining;
  let cycleCount = deck.cycleCount;
  let cyclesRemaining = deck.cyclesRemaining;
  const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  let dayElapsed = deck.dayElapsed;
  const duskStarted = false;
  let duskEnded = false;

  // Deliveries are tracked for prosperity/stats, while Coins are awarded at Dawn
  // so untimed Day stays a crisp budget puzzle without passive coin farming.
  if (
    Number.isFinite(totalDeliveries) &&
    totalDeliveries > lastDeliveryMilestone
  ) {
    lastDeliveryMilestone = totalDeliveries;
  }

  drawCursor = fillHand(hand, deck.seed, drawCursor);

  if (duskRemaining > 0) {
    duskRemaining -= stepDt;
    if (duskRemaining <= 0) {
      duskRemaining = 0;
      dayElapsed = 0;
      cycleCount += 1;
      cyclesRemaining = Math.min(
        MAX_STORED_CYCLES,
        cyclesRemaining + CYCLES_PER_DAWN
      );
      const payout =
        Number.isFinite(dawnCoinPayout) && dawnCoinPayout > 0
          ? Math.floor(dawnCoinPayout)
          : 0;
      coins += payout;
      drawCursor = fillHand(hand, deck.seed, drawCursor);
      duskEnded = true;
    }
  } else {
    dayElapsed += stepDt;
  }

  return {
    deck: cloneDeck(deck, {
      hand,
      drawCursor,
      lastDeliveryMilestone,
      drawProgress: hand.length >= VILLAGE_HAND_SIZE ? 1 : 0,
      emptyRefillTimer: 0,
      dayElapsed,
      duskRemaining,
      cycleCount,
      cyclesRemaining,
      coins,
    }),
    duskStarted,
    duskEnded,
  };
};

/**
 * Local Play brush, ordered by ecological role:
 * Places (Cottage, Mill, Market), Connectors (Cobble Path, Stone Bridge),
 * Living Ground (Flower Bed, Pine Grove).
 */
export const FESTIVAL_KIT: readonly VillageCardKind[] = [
  "cottage", "windmill", "market",
  "cobble_road", "stone_bridge",
  "flower_bed", "pine_grove",
];

export const createFestivalDeck = (seed = 42): VillageDeckState => ({
  ...createInitialDeckState(seed),
  coins: PLAY_KIT_COSTS.windmill + PLAY_KIT_COSTS.market + 2 * PLAY_KIT_COSTS.cottage,
});

// A local stall brings seeds for its two kitchen beds. Its automatic lane,
// any existing trees and buildings get first claim on the ground.
export function buildFestivalPlacement(world: VillageWorld, card: VillageCard, cell: GridCoord) {
  const commands = buildCommandsForCardPlacement(world, card, cell);
  const building = commands[0];
  if (building?.type !== "place_building" || building.kind !== "market") return commands;
  const cells = marketGardenCells({ ...cell, rotation: building.rotation ?? 0 });
  const reserved = timberReservedCells(world);
  const available = cells.every(({ gx, gz }) => {
    const tile = getTileAt(world, gx, gz);
    return tile.terrain === "meadow" && !tile.hasWall && !tile.hasPath &&
      tile.foliage !== "trees" && !getBuildingAt(world, gx, gz) &&
      !reserved.has(tileKey(gx, gz)) &&
      !commands.some(command => command.type === "draw_path" &&
        command.cells.some(c => c.gx === gx && c.gz === gz));
  });
  if (available) commands.push({ type: "paint_foliage", cells, foliage: "flowers" });
  return commands;
}

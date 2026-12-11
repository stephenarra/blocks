import {
  VILLAGE_COLORS,
  getBuildingAt,
  getTileAt,
  isInVillageBounds,
  tileKey,
  type GridCoord,
  type VillageBuildingKind,
  type VillageColorId,
  type VillageCommand,
  type VillageTile,
  type VillageWorld,
} from "./schema";

/**
 * Cozy Village card hand and living Flow deck.
 *
 * Draws are a pure function of `(seed, cursor)`, placements become the same
 * `VillageCommand`s the rules engine already applies, and the deck advances
 * from deliveries, an empty-hand refill, and the Dusk Tide. No rendering,
 * no clock — callers pass `dt` and the delivery total.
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
  "terrace_hill",
] as const;

export type VillageCardKind = (typeof VILLAGE_CARD_KINDS)[number];

export interface VillageCardDef {
  kind: VillageCardKind;
  label: string;
  maxCharges: number;
  subtitle: string;
}

export const VILLAGE_CARD_DEFS: Record<VillageCardKind, VillageCardDef> = {
  cobble_road: {
    kind: "cobble_road",
    label: "Cobble Path",
    maxCharges: 3,
    subtitle: "Draw 3 road tiles",
  },
  stone_bridge: {
    kind: "stone_bridge",
    label: "Stone Bridge",
    maxCharges: 1,
    subtitle: "Span water with a bridge",
  },
  cottage: {
    kind: "cottage",
    label: "Cottage",
    maxCharges: 1,
    subtitle: "Homes & villagers",
  },
  market: {
    kind: "market",
    label: "Market",
    maxCharges: 1,
    subtitle: "Trade hub & deliveries",
  },
  windmill: {
    kind: "windmill",
    label: "Windmill",
    maxCharges: 1,
    subtitle: "Crafts goods & lanterns",
  },
  stone_wall: {
    kind: "stone_wall",
    label: "Stone Wall",
    maxCharges: 3,
    subtitle: "Fortify · Cross path for gate",
  },
  watchtower: {
    kind: "watchtower",
    label: "Watchtower",
    maxCharges: 1,
    subtitle: "Guards the island at dusk",
  },
  pine_grove: {
    kind: "pine_grove",
    label: "Pine Grove",
    maxCharges: 2,
    subtitle: "Plant swaying pines",
  },
  terrace_hill: {
    kind: "terrace_hill",
    label: "Raise Land",
    maxCharges: 2,
    subtitle: "Reclaim shore or lift hill",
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
export const DELIVERIES_PER_CARD = 3;
export const EMPTY_HAND_REFILL_SEC = 4.0;
export const CARDS_PER_DUSK = 6;
export const DUSK_DURATION_SEC = 18.0;

export interface VillageDeckState {
  seed: number;
  drawCursor: number;
  hand: VillageCard[];
  cardsPlayed: number;
  /** Total deliveries already converted into draws. */
  lastDeliveryMilestone: number;
  /** 0..1 progress toward the next delivery-earned card. */
  drawProgress: number;
  /** Counts up while the hand is empty so the player is never soft-locked. */
  emptyRefillTimer: number;
  /** Greater than 0 during an active Dusk Tide. */
  duskRemaining: number;
  /** How many Dawns have been survived. */
  cycleCount: number;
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
  { kind: "cobble_road", weight: 24 },
  { kind: "cottage", weight: 18 },
  { kind: "stone_wall", weight: 14 },
  { kind: "stone_bridge", weight: 11 },
  { kind: "pine_grove", weight: 9 },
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
  cottage: "terracotta",
  market: "ochre",
  windmill: "sage",
  watchtower: "harbor",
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
    duskRemaining: 0,
    cycleCount: 0,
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

const placeCommand = (
  cell: GridCoord,
  kind: VillageBuildingKind,
  color: VillageColorId,
  floors?: 2
): VillageCommand => ({
  type: "place_building",
  gx: cell.gx,
  gz: cell.gz,
  kind,
  color,
  ...(floors !== undefined ? { floors } : {}),
});

export const buildCommandsForCardPlacement = (
  world: VillageWorld,
  card: VillageCard,
  cell: GridCoord
): VillageCommand[] => {
  if (!isValidCardPlacement(world, card, cell)) return [];
  const at: GridCoord = { gx: cell.gx, gz: cell.gz };

  switch (card.kind) {
    case "cobble_road":
    case "stone_bridge":
      return [{ type: "draw_path", cells: [at] }];
    case "cottage":
      return [
        placeCommand(
          at,
          "cottage",
          card.color ?? DEFAULT_BUILDING_COLOR.cottage
        ),
      ];
    case "market":
      return [
        placeCommand(at, "market", card.color ?? DEFAULT_BUILDING_COLOR.market),
      ];
    case "windmill":
      return [
        placeCommand(at, "mill", card.color ?? DEFAULT_BUILDING_COLOR.windmill),
      ];
    case "watchtower":
      return [
        placeCommand(
          at,
          "tower",
          card.color ?? DEFAULT_BUILDING_COLOR.watchtower,
          2
        ),
      ];
    case "stone_wall":
      return [{ type: "draw_wall", cells: [at] }];
    case "pine_grove":
      return [{ type: "paint_foliage", cells: [at], foliage: "trees" }];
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
  duskRemaining: deck.duskRemaining,
  cycleCount: deck.cycleCount,
  ...patch,
});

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

  const charges = card.charges - 1;
  if (charges > 0) {
    const hand = deck.hand.slice();
    hand[index] = { ...card, charges };
    return {
      deck: cloneDeck(deck, { hand }),
      cardCompleted: false,
      triggeredDusk: false,
    };
  }

  const hand = deck.hand.filter((_, i) => i !== index);
  const cardsPlayed = deck.cardsPlayed + 1;
  const triggeredDusk =
    cardsPlayed % CARDS_PER_DUSK === 0 && deck.duskRemaining <= 0;
  return {
    deck: cloneDeck(deck, {
      hand,
      cardsPlayed,
      duskRemaining: triggeredDusk ? DUSK_DURATION_SEC : deck.duskRemaining,
    }),
    cardCompleted: true,
    triggeredDusk,
  };
};

export const cycleCardInHand = (
  deck: VillageDeckState,
  cardId: string
): VillageDeckState => {
  const index = deck.hand.findIndex((card) => card.id === cardId);
  if (index < 0) return deck;
  const hand = deck.hand.slice();
  hand[index] = drawNextVillageCard(deck.seed, deck.drawCursor);
  return cloneDeck(deck, { hand, drawCursor: deck.drawCursor + 1 });
};

const clamp01 = (value: number): number => {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
};

const deal = (hand: VillageCard[], seed: number, cursor: number): number => {
  hand.push(drawNextVillageCard(seed, cursor));
  return cursor + 1;
};

export const advanceDeckState = (
  deck: VillageDeckState,
  totalDeliveries: number,
  dt: number
): { deck: VillageDeckState; duskEnded: boolean } => {
  const hand = deck.hand.slice();
  let lastDeliveryMilestone = deck.lastDeliveryMilestone;
  let drawCursor = deck.drawCursor;
  let emptyRefillTimer = deck.emptyRefillTimer;
  let duskRemaining = deck.duskRemaining;
  let cycleCount = deck.cycleCount;

  const pendingDeliveries = totalDeliveries - lastDeliveryMilestone;
  let earned = Number.isFinite(pendingDeliveries)
    ? Math.floor(pendingDeliveries / DELIVERIES_PER_CARD)
    : 0;
  if (earned < 0) earned = 0;

  while (earned > 0 && hand.length < VILLAGE_HAND_SIZE) {
    drawCursor = deal(hand, deck.seed, drawCursor);
    lastDeliveryMilestone += DELIVERIES_PER_CARD;
    earned -= 1;
  }

  const drawProgress =
    hand.length >= VILLAGE_HAND_SIZE
      ? 1
      : clamp01(
          (totalDeliveries - lastDeliveryMilestone) / DELIVERIES_PER_CARD
        );

  if (hand.length === 0) {
    emptyRefillTimer += dt;
    if (emptyRefillTimer >= EMPTY_HAND_REFILL_SEC) {
      drawCursor = deal(hand, deck.seed, drawCursor);
      emptyRefillTimer = 0;
    }
  } else {
    emptyRefillTimer = 0;
  }

  let duskEnded = false;
  if (duskRemaining > 0) {
    duskRemaining -= dt;
    if (duskRemaining <= 0) {
      duskRemaining = 0;
      cycleCount += 1;
      if (hand.length < VILLAGE_HAND_SIZE) {
        drawCursor = deal(hand, deck.seed, drawCursor);
      }
      duskEnded = true;
    }
  }

  return {
    deck: cloneDeck(deck, {
      hand,
      drawCursor,
      lastDeliveryMilestone,
      drawProgress,
      emptyRefillTimer,
      duskRemaining,
      cycleCount,
    }),
    duskEnded,
  };
};

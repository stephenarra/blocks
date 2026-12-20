import {
  computeGladeBalance,
  resolveBuildingEvolution,
  type BuildingEvolution,
  type GladeBalance,
} from "./adjacencyEvolution";
import {
  VILLAGE_CHARACTER_IDS,
  type VillageCharacterId,
} from "./characterRegistry";
import { evaluatePaleFog, hasBrookBridgeCrossing } from "./paleFog";
import {
  parseTileKey,
  type StorybookMotif,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";

/**
 * Replayable "Book" runs for the village storybook.
 *
 * A book is a short, deterministic volume of days: the glade's live spatial
 * facts — hearths, crossings, lanterns, markets, pentimento and the people who
 * are actually on the paper — write its wishes and close its epilogue. Pure,
 * zero-UI and seed-stable so a shelf of bound books can be reopened forever.
 */

export const BOOK_SEASON_MODIFIER_IDS = [
  "quiet_mist",
  "long_thaw",
  "lantern_gale",
] as const;
export type BookSeasonModifierId = (typeof BOOK_SEASON_MODIFIER_IDS)[number];

export interface BookSeasonModifier {
  id: BookSeasonModifierId;
  /** Storybook title for the season's weather. */
  name: string;
  /** One-line poetic description of what the season changes. */
  description: string;
  /** Multiplier on how quickly the Pale Fog gathers during the book. */
  fogRateMultiplier: number;
  /** Extra warmth carried across a bridge plank and its lantern. */
  bridgeWarmthBonus: number;
  /** Extra reach granted to lanterns along the lane and far shore. */
  lanternReachBonus: number;
}

export const BOOK_SEASON_MODIFIERS: Readonly<
  Record<BookSeasonModifierId, BookSeasonModifier>
> = Object.freeze({
  quiet_mist: Object.freeze({
    id: "quiet_mist",
    name: "Quiet Mist",
    description:
      "A pale hush settles on the water, and every small light carries farther.",
    fogRateMultiplier: 0.8,
    bridgeWarmthBonus: 0.05,
    lanternReachBonus: 0.1,
  }),
  long_thaw: Object.freeze({
    id: "long_thaw",
    name: "Long Thaw",
    description:
      "Slow warmth creeps back into the bridge boards and the first green bank.",
    fogRateMultiplier: 1.05,
    bridgeWarmthBonus: 0.3,
    lanternReachBonus: 0.05,
  }),
  lantern_gale: Object.freeze({
    id: "lantern_gale",
    name: "Lantern Gale",
    description:
      "A bright wind shakes the reeds and lifts lantern light across the far shore.",
    fogRateMultiplier: 1.15,
    bridgeWarmthBonus: 0.1,
    lanternReachBonus: 0.35,
  }),
});

export interface BookWish {
  id: string;
  characterId: VillageCharacterId;
  label: string;
  cue: string;
  satisfied: boolean;
}

export interface BookRunConfig {
  seed: number;
  bookNumber: number;
  title: string;
  seasonId: BookSeasonModifierId;
  targetDays: number;
  deepFogDay: number;
}

export interface BookRunConfigOptions {
  bookNumber?: number;
  seasonId?: BookSeasonModifierId;
  targetDays?: number;
}

export const BOOK_RUN_TITLES = [
  "The River Bend",
  "Lanterns Along the Reeds",
  "The Quiet Crossing",
  "A Map of Small Lights",
  "The Hearth and the Far Shore",
  "Where the Paper Remembers",
  "The Bridge of Warm Bread",
] as const;

const DEFAULT_TARGET_DAYS = 5;

const sanitizeInteger = (
  value: number | undefined,
  fallback: number,
  min = 1
): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.trunc(value));
};

const sanitizeSeed = (seed: number): number =>
  typeof seed === "number" && Number.isFinite(seed) ? Math.trunc(seed) : 0;

const isSeasonModifierId = (value: unknown): value is BookSeasonModifierId =>
  typeof value === "string" &&
  (BOOK_SEASON_MODIFIER_IDS as readonly string[]).includes(value);

/**
 * Builds a deterministic book configuration from a seed. The same seed and
 * options always select the same season, title, length and Deep Fog night.
 */
export function createBookRunConfig(
  seed: number,
  options: BookRunConfigOptions = {}
): BookRunConfig {
  const safeSeed = sanitizeSeed(seed);
  const bookNumber = sanitizeInteger(options.bookNumber, 1);
  const targetDays = sanitizeInteger(options.targetDays, DEFAULT_TARGET_DAYS);
  const seasonId: BookSeasonModifierId = isSeasonModifierId(options.seasonId)
    ? options.seasonId
    : BOOK_SEASON_MODIFIER_IDS[
        Math.abs(safeSeed + (bookNumber - 1) * 2) %
          BOOK_SEASON_MODIFIER_IDS.length
      ]!;
  const titleIndex =
    Math.abs(safeSeed + (bookNumber - 1) * 5) % BOOK_RUN_TITLES.length;
  return {
    seed: safeSeed,
    bookNumber,
    title: BOOK_RUN_TITLES[titleIndex]!,
    seasonId,
    targetDays,
    deepFogDay: targetDays,
  };
}

interface BookWorldFacts {
  buildings: readonly VillageBuilding[];
  hasTownHall: boolean;
  hasCottage: boolean;
  hasMarket: boolean;
  hasPath: boolean;
  hasBridge: boolean;
  waterCells: ReadonlySet<string>;
  fog: ReturnType<typeof evaluatePaleFog>;
}

const nearWater = (
  waterCells: ReadonlySet<string>,
  world: VillageWorld,
  gx: number,
  gz: number,
  radius: number
): boolean => {
  for (let dz = -radius; dz <= radius; dz += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (Math.abs(dx) + Math.abs(dz) > radius) continue;
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= world.width || nz >= world.height) continue;
      if (waterCells.has(`${nx},${nz}`)) return true;
    }
  }
  return false;
};

const readWorldFacts = (world: VillageWorld): BookWorldFacts => {
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const waterCells = new Set<string>();
  const tiles = world.tiles ?? {};
  let hasPath = false;
  let hasBridgeTile = false;
  for (const [key, tile] of Object.entries(tiles)) {
    if (!tile) continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (tile.terrain === "water") waterCells.add(`${coord.gx},${coord.gz}`);
    if (tile.hasPath) hasPath = true;
    if (tile.terrain === "water" && tile.hasPath) hasBridgeTile = true;
  }
  let fog: ReturnType<typeof evaluatePaleFog>;
  try {
    fog = evaluatePaleFog(world);
  } catch {
    fog = {
      intensity: 0.36,
      fogTide: false,
      fadingCells: [],
      heldLanternSpots: buildings
        .filter(
          (building) =>
            building.kind === "town_center" || building.kind === "cottage"
        )
        .map((building) => ({
          gx: building.gx,
          gz: building.gz,
          kind: building.kind === "town_center" ? "hearth" : "hub",
          strength: 0.7,
        })),
      reconciledBridge: false,
    };
  }
  let bridgeCrossing = false;
  try {
    bridgeCrossing = hasBrookBridgeCrossing(world);
  } catch {
    bridgeCrossing = false;
  }
  return {
    buildings,
    hasTownHall: buildings.some((building) => building.kind === "town_center"),
    hasCottage: buildings.some((building) => building.kind === "cottage"),
    hasMarket: buildings.some((building) => building.kind === "market"),
    hasPath,
    hasBridge: bridgeCrossing || hasBridgeTile,
    waterCells,
    fog,
  };
};

const resolveRookBloomed = (
  world: VillageWorld,
  facts: BookWorldFacts,
  discoveredIds?: readonly VillageCharacterId[]
): boolean => {
  if (discoveredIds !== undefined) {
    return discoveredIds.includes("rook");
  }
  if (facts.hasBridge || facts.fog.reconciledBridge) return true;
  return facts.fog.heldLanternSpots.some((spot) => spot.kind === "bridge");
};

const makeWish = (
  id: string,
  characterId: VillageCharacterId,
  label: string,
  cue: string,
  satisfied: boolean
): BookWish => ({ id, characterId, label, cue, satisfied });

/**
 * Reads the seven cast wishes from the real world: hearth, map, bridge,
 * riverbank lantern, market, far-shore greeting and Rook's bloom.
 */
function evaluateBookWishes(
  world: VillageWorld,
  facts: BookWorldFacts,
  rookBloomed: boolean
): BookWish[] {
  const warmHearth =
    (facts.hasTownHall || facts.hasCottage) &&
    facts.fog.heldLanternSpots.some(
      (spot) => spot.kind === "hearth" || spot.kind === "hub"
    );
  const riverbankLantern = facts.fog.heldLanternSpots.some(
    (spot) =>
      (spot.kind === "bridge" || spot.kind === "hub") &&
      nearWater(facts.waterCells, world, spot.gx, spot.gz, 2)
  );
  const wishes: BookWish[] = [
    makeWish(
      "oren-valley-map",
      "oren",
      "Oren's valley map",
      "The hall hearth and a painted lane give Oren's valley map its first mark.",
      facts.hasTownHall && facts.hasPath
    ),
    makeWish(
      "clara-warm-hearth",
      "clara",
      "Clara's warm hearth",
      "A standing hearth holds warm lantern light for the Bramwell family.",
      warmHearth
    ),
    makeWish(
      "finch-bridge-crossing",
      "finch",
      "Finch's bridge crossing",
      "Planks span the river so the far shore is only a few strides from Finch.",
      facts.hasBridge
    ),
    makeWish(
      "pip-far-shore-wave",
      "pip",
      "Pip's wave to the far shore",
      "Pip waves across the water to Rook, who is no longer only an ink outline.",
      rookBloomed || facts.hasBridge
    ),
    makeWish(
      "milo-riverbank-lantern",
      "milo",
      "Milo's riverbank lantern",
      "A bridge or hub lantern glows beside the water where Milo reads the faded outline.",
      riverbankLantern
    ),
    makeWish(
      "wren-market-reeds",
      "wren",
      "Wren's market along the reeds",
      "A market rises near the riverbank where Wren races the reeds with the current.",
      facts.hasMarket
    ),
    makeWish(
      "rook-in-color",
      "rook",
      "Rook's bloom into color",
      "The solitary fox steps out of sepia ink and into full watercolor.",
      rookBloomed
    ),
  ];
  return wishes;
}

const resolveDay = (world: VillageWorld, targetDays: number): number => {
  const entries = world.storybookEntries ?? [];
  if (entries.length === 0) return 1;
  let latest = 0;
  for (const entry of entries) {
    if (Number.isFinite(entry.day) && entry.day > latest) {
      latest = entry.day;
    }
  }
  const day = latest > 0 ? Math.trunc(latest) : entries.length;
  return Math.max(1, Math.min(targetDays, day));
};

const resolveWorldEvolutions = (
  world: VillageWorld,
  fogIntensity: number
): BuildingEvolution[] => {
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  return buildings.map((building) =>
    resolveBuildingEvolution(building, world, fogIntensity)
  );
};

export interface BookRunProgress {
  day: number;
  targetDays: number;
  isDeepFogNight: boolean;
  isComplete: boolean;
  season: BookSeasonModifier;
  wishes: BookWish[];
  satisfiedWishCount: number;
  balance: GladeBalance;
}

/**
 * Evaluates the live progress of a Book run from the world's real facts.
 * Day comes from the storybook pages already written (1 before the first page),
 * and Deep Fog night arrives on or after `config.deepFogDay`.
 */
export function evaluateBookRunProgress(
  world: VillageWorld,
  config: BookRunConfig,
  evolutions?: readonly BuildingEvolution[],
  discoveredIds?: readonly VillageCharacterId[]
): BookRunProgress {
  const targetDays = sanitizeInteger(
    config.targetDays,
    DEFAULT_TARGET_DAYS,
    1
  );
  const deepFogDay = sanitizeInteger(config.deepFogDay, targetDays, 1);
  const season = isSeasonModifierId(config.seasonId)
    ? BOOK_SEASON_MODIFIERS[config.seasonId]
    : BOOK_SEASON_MODIFIERS.quiet_mist;
  const facts = readWorldFacts(world);
  const rookBloomed = resolveRookBloomed(world, facts, discoveredIds);
  const wishes = evaluateBookWishes(world, facts, rookBloomed);
  const satisfiedWishCount = wishes.filter((wish) => wish.satisfied).length;
  const day = resolveDay(world, targetDays);
  const balance =
    evolutions !== undefined
      ? computeGladeBalance(evolutions)
      : computeGladeBalance(resolveWorldEvolutions(world, facts.fog.intensity));
  return {
    day,
    targetDays,
    isDeepFogNight: day >= deepFogDay,
    isComplete: day >= targetDays,
    season,
    wishes,
    satisfiedWishCount,
    balance,
  };
}

export interface BookEpilogue {
  title: string;
  stance: GladeBalance["stance"];
  motif: StorybookMotif;
  heading: string;
  lines: [string, string, string];
  castNote: string;
  seasonLabel: string;
}

const chooseEpilogueMotif = (
  world: VillageWorld,
  facts: BookWorldFacts
): StorybookMotif => {
  if (facts.hasBridge && facts.hasMarket) return "bridge-bread";
  if (facts.fog.intensity >= 0.5 || facts.fog.fadingCells.length >= 4) {
    return "lantern-fog";
  }
  if (
    (world.pentimentoStains?.length ?? 0) > 0 &&
    !facts.hasBridge &&
    !facts.hasMarket
  ) {
    return "pentimento-shed";
  }
  if (facts.buildings.length > 0) return "warm-hearth";
  return "unpainted-edge";
};

const headingForStance = (stance: GladeBalance["stance"]): string => {
  switch (stance) {
    case "safety":
      return "A Wall Around the Hearth";
    case "becoming":
      return "A Bridge Into the Mist";
    case "balanced":
      return "The Hearth and the Open Lane";
  }
};

const rookLineFor = (
  stance: GladeBalance["stance"],
  rookBloomed: boolean
): string => {
  if (rookBloomed) {
    if (stance === "safety") {
      return "Rook has bloomed out of sepia ink into warm watercolor, though the wall still keeps him at the bridge rail.";
    }
    if (stance === "becoming") {
      return "Rook has bloomed into full color and walks the far shore beside Pip, his lantern hook shining.";
    }
    return "Rook has bloomed out of sepia ink into watercolor, standing easy between the hearth and the far shore.";
  }
  if (stance === "safety") {
    return "Rook remains a sepia-ink silhouette in the mist beyond the wall, his small lantern unanswered.";
  }
  if (stance === "becoming") {
    return "Even with the bridge reaching toward him, Rook remains in the sepia ink at the edge of the light, waiting.";
  }
  return "Rook remains in the sepia ink on the far shore, watching the lanterns with his lantern hook raised.";
};

const epilogueLinesFor = (
  stance: GladeBalance["stance"],
  rookBloomed: boolean
): [string, string, string] => {
  if (stance === "safety") {
    return [
      "The Bramwell Hares keep their hearth behind stone and pine, with Oren's valley map by the door, Clara banking the coals, and Finch and Pip watching the river from shelter.",
      "Milo and Wren read the faded outline from the sheltered reeds, keeping a low lantern along the quiet bank.",
      rookLineFor(stance, rookBloomed),
    ];
  }
  if (stance === "becoming") {
    return [
      "The Bramwell Hares carry their hearth to the water: Finch paces the new bridge across, Pip waves from the far planks, and Oren marks the crossing on his map while Clara keeps a lantern lit.",
      "Milo and Wren trade along the riverbank by lantern and market light, with faded outlines glowing warm beneath the bridge.",
      rookLineFor(stance, rookBloomed),
    ];
  }
  return [
    "The Bramwell Hares set their hearth beside an open door, with Oren's map and Clara's warm hearth holding the lane while Finch and Pip watch the river.",
    "Milo and Wren share the riverbank lantern and market while Wren races the reeds and Rook's far shore comes into view.",
    rookLineFor(stance, rookBloomed),
  ];
};

const castNoteFor = (rookBloomed: boolean): string =>
  rookBloomed
    ? "Oren, Clara, Finch, Pip, Milo, Wren and Rook stand together in full watercolor."
    : "Oren, Clara, Finch, Pip, Milo and Wren hold the hearth while Rook remains a sepia-ink figure on the far shore.";

/**
 * Composes the closing page of a book from the glade's settled stance, season
 * and the cast's lived relationships. Branches cleanly across Safety, Balanced
 * and Becoming while acknowledging whether Rook bloomed into color.
 */
export function composeBookEpilogue(
  world: VillageWorld,
  config: BookRunConfig,
  evolutions?: readonly BuildingEvolution[],
  discoveredIds?: readonly VillageCharacterId[]
): BookEpilogue {
  const progress = evaluateBookRunProgress(
    world,
    config,
    evolutions,
    discoveredIds
  );
  const facts = readWorldFacts(world);
  const rookBloomed = resolveRookBloomed(world, facts, discoveredIds);
  const stance = progress.balance.stance;
  return {
    title:
      typeof config.title === "string" && config.title.trim().length > 0
        ? config.title
        : createBookRunConfig(config.seed, {
            bookNumber: config.bookNumber,
            seasonId: config.seasonId,
            targetDays: config.targetDays,
          }).title,
    stance,
    motif: chooseEpilogueMotif(world, facts),
    heading: headingForStance(stance),
    lines: epilogueLinesFor(stance, rookBloomed),
    castNote: castNoteFor(rookBloomed),
    seasonLabel: progress.season.name,
  };
}

export interface BoundBookSummary {
  /** Deterministic shelf id for this book number and seed. */
  id: string;
  title: string;
  bookNumber: number;
  seed: number;
  seasonId: BookSeasonModifierId;
  seasonLabel: string;
  targetDays: number;
  daysPlayed: number;
  stance: GladeBalance["stance"];
  motif: StorybookMotif;
  heading: string;
  castNote: string;
  lines: [string, string, string];
}

/**
 * Binds a finished book into a compact shelf record. Pure and deterministic:
 * the same config, epilogue and day count always produce the same summary.
 */
export function bindBookSummary(
  config: BookRunConfig,
  epilogue: BookEpilogue,
  daysPlayed: number
): BoundBookSummary {
  const safeSeed = sanitizeSeed(config.seed);
  const bookNumber = sanitizeInteger(config.bookNumber, 1);
  const targetDays = sanitizeInteger(config.targetDays, DEFAULT_TARGET_DAYS);
  const seasonId = isSeasonModifierId(config.seasonId)
    ? config.seasonId
    : "quiet_mist";
  const played = sanitizeInteger(daysPlayed, targetDays);
  return {
    id: `book-${bookNumber}-${safeSeed}`,
    title: epilogue.title,
    bookNumber,
    seed: safeSeed,
    seasonId,
    seasonLabel: epilogue.seasonLabel,
    targetDays,
    daysPlayed: played,
    stance: epilogue.stance,
    motif: epilogue.motif,
    heading: epilogue.heading,
    castNote: epilogue.castNote,
    lines: [epilogue.lines[0], epilogue.lines[1], epilogue.lines[2]],
  };
}

// Keep the locked cast order explicit in this module's type dependency surface.
export const BOOK_CAST_IDS: readonly VillageCharacterId[] =
  VILLAGE_CHARACTER_IDS;

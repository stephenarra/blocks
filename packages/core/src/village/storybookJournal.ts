import { getLegacyCastName } from "./characterRegistry";
import { evaluateGladeStance, evaluatePaleFog } from "./paleFog";
import { isFoundingRiverShedStain } from "./pentimento";
import {
  evaluateCastPigmentStates,
  PIGMENT_NAMES,
  type PigmentCastId,
} from "./pigmentRules";
import {
  STORYBOOK_MAX_ENTRIES,
  STORYBOOK_MOTIFS,
  STORYBOOK_STANCES,
  StorybookEntrySchema,
  parseTileKey,
  type StorybookEntry,
  type StorybookMotif,
  type StorybookStance,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageWorld,
} from "./schema";

export {
  STORYBOOK_MAX_ENTRIES,
  STORYBOOK_MOTIFS,
  STORYBOOK_STANCES,
  StorybookEntrySchema,
};
export type { StorybookEntry, StorybookMotif, StorybookStance };

/**
 * The Living Illustrated Storybook.
 *
 * At the end of a day the book writes one page from the island's real spatial
 * facts: the pigment states, the Pale Fog reading, pentimento stains, and the
 * bridges, cottages and markets that actually stand. Nothing is invented that
 * the island cannot point at.
 */

export const STORYBOOK_MOTIF_PIGMENT_HEX: Record<StorybookMotif, string> = {
  "bridge-bread": "#bd8949",
  "lantern-fog": "#c28a45",
  "pentimento-shed": "#9a8a74",
  "warm-hearth": "#913d28",
  "unpainted-edge": "#b7a78c",
};

const CAST_ORDER: readonly PigmentCastId[] = [
  "rabbit",
  "hedgehog",
  "otter",
  "badger",
];

const BUILDING_LABELS: Record<VillageBuildingKind, string> = {
  town_center: "hall",
  cottage: "cottage",
  market: "market",
  mill: "mill",
  tower: "tower",
};

const joinWords = (words: readonly string[]): string => {
  if (words.length === 0) return "";
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
};

const capitalize = (value: string): string =>
  value.length > 0 ? value[0]!.toUpperCase() + value.slice(1) : value;

const plural = (count: number, singular: string, pluralForm: string): string =>
  count === 1 ? `1 ${singular}` : `${count} ${pluralForm}`;

const countNoun = (count: number, singular: string, pluralForm: string): string =>
  count === 1 ? `one ${singular}` : `${count} ${pluralForm}`;

const buildingsOfKind = (
  world: VillageWorld,
  kind: VillageBuildingKind
): VillageBuilding[] =>
  Object.values(world.buildings)
    .filter((building) => building.kind === kind)
    .sort((a, b) => a.id.localeCompare(b.id));

const bridgeCells = (world: VillageWorld): number => {
  let count = 0;
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain !== "water" || !tile.hasPath) continue;
    if (parseTileKey(key)) count += 1;
  }
  return count;
};

const pigmentLabel = (id: PigmentCastId): string =>
  `${getLegacyCastName(id)}'s ${PIGMENT_NAMES[id]}`;

const storybookWorldFacts = (world: VillageWorld) => {
  const pigment = evaluateCastPigmentStates(world);
  const fog = evaluatePaleFog(world);
  const stance = evaluateGladeStance(world);
  const buildings = Object.values(world.buildings);
  const halls = buildingsOfKind(world, "town_center");
  const cottages = buildingsOfKind(world, "cottage");
  const markets = buildingsOfKind(world, "market");
  const mills = buildingsOfKind(world, "mill");
  const bridges = bridgeCells(world);
  const stains = world.pentimentoStains ?? [];
  const crispNames = CAST_ORDER.filter(
    (id) => pigment[id].state === "crisp"
  ).map(pigmentLabel);
  const washedNames = CAST_ORDER.filter(
    (id) => pigment[id].state === "washed"
  ).map((id) => getLegacyCastName(id));
  return {
    fog,
    stance,
    buildings,
    halls,
    cottages,
    markets,
    mills,
    bridges,
    stains,
    crispNames,
    washedNames,
  };
};

type WorldFacts = ReturnType<typeof storybookWorldFacts>;

const chooseMotif = (facts: WorldFacts): StorybookMotif => {
  const {
    fog,
    bridges,
    markets,
    cottages,
    halls,
    stains,
    crispNames,
    buildings,
  } = facts;
  if (buildings.length === 0) return "unpainted-edge";
  const bridgeBreadReady =
    fog.reconciledBridge &&
    bridges > 0 &&
    markets.length > 0 &&
    cottages.length > 0;
  const lanternFogReady =
    fog.intensity >= 0.5 ||
    (fog.fogTide && fog.intensity >= 0.34) ||
    (fog.fadingCells.some((cell) => cell.reason === "isolated-building") &&
      fog.intensity >= 0.4);
  if (lanternFogReady) return "lantern-fog";
  if (bridgeBreadReady) return "bridge-bread";
  if (stains.length > 0) return "pentimento-shed";
  const hasHeart =
    halls.length > 0 || cottages.length > 0 || markets.length > 0;
  if (
    hasHeart &&
    fog.intensity <= 0.44 &&
    (crispNames.length > 0 || cottages.length > 0 || markets.length > 0)
  ) {
    return "warm-hearth";
  }
  return "unpainted-edge";
};

const bridgeBreadLines = (facts: WorldFacts): [string, string] => {
  const { bridges, cottages, markets, mills, crispNames } = facts;
  const crossing =
    bridges === 1 ? "A bridge" : `${bridges} bridges`;
  const marketWord = markets.length === 1 ? "market" : "markets";
  const cottageWord = cottages.length === 1 ? "cottage" : "cottages";
  const line1 = `${crossing} held the river, and warm bread passed between the ${marketWord} and ${cottages.length} ${cottageWord}.`;
  const line2 =
    crispNames.length > 0
      ? `${capitalize(joinWords(crispNames))} stayed crisp beside the crossing.`
      : mills.length > 0
        ? `The mill and ${cottages.length} ${cottageWord} kept their color along the lane.`
        : `${capitalize(cottageWord)} kept their color along the lane.`;
  return [line1, line2];
};

const lanternFogLines = (facts: WorldFacts): [string, string] => {
  const { fog } = facts;
  const opening = fog.fogTide
    ? "A fog tide crept in from the unpainted edge"
    : "The pale mist crept in from the unpainted edge";
  const fading = fog.fadingCells.length;
  const line1 =
    fading > 0
      ? `${opening}, and ${plural(fading, "place", "places")} began to pale toward blank paper.`
      : `${opening}.`;
  const hearths = fog.heldLanternSpots.filter(
    (spot) => spot.kind === "hearth"
  ).length;
  const bridgeLights = fog.heldLanternSpots.filter(
    (spot) => spot.kind === "bridge"
  ).length;
  const hubs = fog.heldLanternSpots.filter(
    (spot) => spot.kind === "hub"
  ).length;
  const holders: string[] = [];
  if (hearths > 0) {
    holders.push(plural(hearths, "hearth lantern", "hearth lanterns"));
  }
  if (bridgeLights > 0) {
    holders.push(plural(bridgeLights, "bridge lantern", "bridge lanterns"));
  }
  if (hubs > 0) {
    holders.push(plural(hubs, "sheltered hub", "sheltered hubs"));
  }
  const line2 =
    holders.length > 0
      ? `${capitalize(joinWords(holders))} held warm amber light${fog.reconciledBridge ? ", and the reconciled bridge kept both banks together" : ""}.`
      : "No lantern stood out against the mist yet.";
  return [line1, line2];
};

const pentimentoLines = (facts: WorldFacts): [string, string] => {
  const { stains, buildings, crispNames, washedNames } = facts;
  const latest = stains[stains.length - 1]!;
  const riverShed = isFoundingRiverShedStain(latest);
  const kindLabel = riverShed ? "river-shed" : BUILDING_LABELS[latest.kind];
  const line1 =
    stains.length === 1
      ? riverShed
        ? "Where the river-shed once stood, the paper remembered it as a faded outline."
        : `Where the ${kindLabel} once stood, the paper remembered it in a faint wash.`
      : `${plural(stains.length, "faint wash", "faint washes")} lingered on the paper where buildings had stood; the newest remembered a ${kindLabel}.`;
  const standing = buildings.length;
  const washedOthers = washedNames.filter((name) => name !== "Rook");
  const washed =
    washedNames.length === 0
      ? ""
      : washedNames.includes("Rook")
        ? ` ${
            washedOthers.length > 0
              ? `${capitalize(joinWords(washedOthers))} faded to damp ink, and `
              : ""
          }Rook waited across the river in sepia ink.`
        : ` ${capitalize(joinWords(washedNames))} faded at the unpainted edge.`;
  const line2 = riverShed
    ? standing > 0
      ? `Oren and Clara kept the hall in color beside the old riverbank stain${crispNames.length > 0 ? `, with ${joinWords(crispNames)} crisp` : ""}.${washed}`
      : `No building stood over the river-shed's old stain now.${washed}`
    : standing > 0
      ? `${plural(standing, "building", "buildings")} still stood in color around the old stain${crispNames.length > 0 ? `, with ${joinWords(crispNames)} crisp` : ""}.${washed}`
      : `No building stood over the old stain now.${washed}`;
  return [line1, line2];
};

const warmHearthLines = (facts: WorldFacts): [string, string] => {
  const { halls, cottages, markets, mills, crispNames, fog } = facts;
  const parts: string[] = [];
  if (halls.length > 0) {
    parts.push(halls.length === 1 ? "the hall hearth" : `${halls.length} hall hearths`);
  }
  if (markets.length > 0) {
    parts.push(
      markets.length === 1 ? "the open market" : `${markets.length} open markets`
    );
  }
  if (mills.length > 0) {
    parts.push(mills.length === 1 ? "the mill" : `${mills.length} mills`);
  }
  if (cottages.length > 0) {
    parts.push(countNoun(cottages.length, "cottage", "cottages"));
  }
  const line1 =
    parts.length > 0
      ? `${capitalize(joinWords(parts))} held warm color together.`
      : "A quiet warmth held the paper together.";
  const edgeCalm = fog.fadingCells.length === 0;
  const line2 =
    crispNames.length > 0
      ? `${capitalize(joinWords(crispNames))} stayed crisp${edgeCalm ? " and the pale mist stayed at the edge" : ""}.`
      : edgeCalm
        ? "The pale mist stayed beyond the edge."
        : "Most of the color held against a thin mist.";
  return [line1, line2];
};

const unpaintedEdgeLines = (facts: WorldFacts): [string, string] => {
  const { buildings, washedNames, fog } = facts;
  const total = buildings.length;
  const line1 =
    total === 0
      ? "The paper lay blank, with no building yet holding color on the island."
      : `Only ${plural(total, "building", "buildings")} held color on the island, while the outer paper stayed blank.`;
  const fading = fog.fadingCells.length;
  const line2 =
    washedNames.length > 0
      ? `${capitalize(joinWords(washedNames))} waited in sepia ink at the margin.`
      : fading > 0
        ? `${plural(fading, "exposed place", "exposed places")} paled toward the unpainted edge.`
        : fog.fogTide
          ? "A fog tide moved over the unpainted edge."
          : "The pale mist rested gently at the edge.";
  return [line1, line2];
};

const stanceClause = (stance: StorybookStance): string => {
  switch (stance) {
    case "safety":
      return "The glade chose safety, keeping its pigment behind sheltered walls.";
    case "becoming":
      return "The glade chose becoming, carrying color across the river into the mist.";
    case "balanced":
      return "The glade balanced shelter with the open lane.";
  }
};

/**
 * Composes one illustrated storybook page from the island's actual spatial
 * facts for `day`. Pure and deterministic. The page records both the day's
 * motif and the glade's *Safety vs. Becoming* stance from the live layout.
 */
export function composeStorybookEntry(
  world: VillageWorld,
  day: number
): StorybookEntry {
  const safeDay =
    Number.isFinite(day) && day >= 1 ? Math.max(1, Math.floor(day)) : 1;
  const facts = storybookWorldFacts(world);
  const motif = chooseMotif(facts);
  const rawLines =
    motif === "bridge-bread"
      ? bridgeBreadLines(facts)
      : motif === "lantern-fog"
        ? lanternFogLines(facts)
        : motif === "pentimento-shed"
          ? pentimentoLines(facts)
          : motif === "warm-hearth"
            ? warmHearthLines(facts)
            : unpaintedEdgeLines(facts);
  const lines: [string, string] = [
    rawLines[0],
    `${rawLines[1]} ${stanceClause(facts.stance.stance)}`,
  ];
  const pigmentHex =
    motif === "pentimento-shed"
      ? facts.stains[facts.stains.length - 1]!.pigmentHex
      : STORYBOOK_MOTIF_PIGMENT_HEX[motif];
  return {
    day: safeDay,
    motif,
    lines,
    pigmentHex,
    stance: facts.stance.stance,
  };
}

/**
 * Appends a page, replacing an earlier page for the same day and evicting the
 * oldest pages once the book reaches its cap.
 */
export function appendStorybookEntry(
  entries: readonly StorybookEntry[],
  entry: StorybookEntry
): StorybookEntry[] {
  const clean: StorybookEntry = {
    day: entry.day,
    motif: entry.motif,
    lines: [entry.lines[0], entry.lines[1]],
    pigmentHex: entry.pigmentHex.toLowerCase(),
    ...(entry.stance ? { stance: entry.stance } : {}),
  };
  const withoutDay = entries.filter((page) => page.day !== clean.day);
  const next = [...withoutDay, clean];
  return next.length > STORYBOOK_MAX_ENTRIES
    ? next.slice(next.length - STORYBOOK_MAX_ENTRIES)
    : next;
}

/** Returns a world with `entry` persisted in its storybook record. */
export function withStorybookEntry(
  world: VillageWorld,
  entry: StorybookEntry
): VillageWorld {
  return {
    ...world,
    storybookEntries: appendStorybookEntry(
      world.storybookEntries ?? [],
      entry
    ),
  };
}

/** Composes and persists one day's storybook page on the world. */
export function recordStorybookDay(
  world: VillageWorld,
  day: number
): { world: VillageWorld; entry: StorybookEntry } {
  const entry = composeStorybookEntry(world, day);
  return { world: withStorybookEntry(world, entry), entry };
}

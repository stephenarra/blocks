import {
  getTileAt,
  isInVillageBounds,
  type GridCoord,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";
import type {
  CritterPersonality,
  CritterSpecies,
  VillageAgent,
} from "./economy";
import type { PersonId } from "./cast";
import type { ProductionJob, VillageGood } from "./production";
import { cottageHasFisher } from "./fishing";

const SPECIES: readonly CritterSpecies[] = [
  "rabbit",
  "badger",
  "hedgehog",
  "otter",
];

const PERSONALITIES: readonly CritterPersonality[] = [
  "brisk",
  "curious",
  "jolly",
  "cautious",
];

const SPECIES_NAMES: Record<CritterSpecies, readonly string[]> = {
  rabbit: ["Barley", "Clover", "Pippin", "Thistle", "Wren", "Hazel", "Tansy", "Sorrel", "Briar", "Juniper"],
  badger: ["Barnaby", "Bracken", "Moss", "Rowan", "Burdock", "Hobble", "Gorse", "Alder", "Oakley", "Bristle"],
  hedgehog: ["Mabel", "Pippa", "Tilly", "Nettle", "Puddle", "Hattie", "Winnie", "Pip", "Dolly", "Bracken"],
  otter: ["Otto", "Marina", "Rill", "Brook", "Fennel", "Dapple", "Wade", "Pearl", "Reed", "Lark"],
};

const SURNAMES = [
  "Thornberry",
  "Hazelwick",
  "Hawthorn",
  "Tansyfoot",
  "Mossbank",
  "Chestnut",
  "Burrowes",
  "Puddlebrook",
  "Oakhollow",
  "Reedwhistle",
  "Barleycorn",
  "Cloverfield",
  "Windrow",
  "Hearthstone",
  "Appleby",
  "Fernwick",
];

const FAVORITE_DISHES: Record<VillageGood, readonly string[]> = {
  produce: [
    "Garden Carrots",
    "Summer Berries",
    "Orchard Apples",
    "Heirloom Tomatoes",
    "Sweet Peas",
  ],
  flour: [
    "Honey Oat Bread",
    "Seeded Loaf",
    "Apple Turnover",
    "Saffron Buns",
    "Farmhouse Flour",
  ],
};

export const CRITTER_FAVORITE_GOODS: readonly VillageGood[] = [
  "produce",
  "flour",
];

export interface CritterIdentity {
  name: string;
  species: CritterSpecies;
  personality: CritterPersonality;
  traitSeed: number;
  favoriteGood: VillageGood;
  favoriteDish: string;
  title: string;
  preferenceLabel: string;
}

export interface BuildingCritterView {
  id: string;
  identity: CritterIdentity;
  roleLabel: string;
  status: string;
  active: boolean;
}

/** Deterministic 31-bit hash for procedural villager appearance & personality. */
export const hashCritterSeed = (
  worldSeed: number,
  seq: number,
  homeId: string,
  targetId: string
): number => {
  let h = (worldSeed ^ (seq * 2654435761)) >>> 0;
  for (let i = 0; i < homeId.length; i += 1) {
    h = Math.imul(h ^ homeId.charCodeAt(i), 16777619) >>> 0;
  }
  for (let i = 0; i < targetId.length; i += 1) {
    h = Math.imul(h ^ targetId.charCodeAt(i), 16777619) >>> 0;
  }
  return h & 0x7fffffff;
};

const hashString = (value: string): number => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
};

const mixUint = (seed: number, salt: string): number => {
  let h = (seed ^ hashString(salt) ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
};

const pick = <T>(items: readonly T[], index: number): T =>
  items[Math.abs(index) % items.length]!;

const titleCase = (value: string): string =>
  value.length > 0 ? value[0]!.toUpperCase() + value.slice(1) : value;

export const goodLabel = (good: VillageGood): string =>
  good === "produce" ? "fresh produce" : "baked goods";

export const resolveCritterIdentity = (
  traitSeed: number,
  species: CritterSpecies,
  personality: CritterPersonality
): CritterIdentity => {
  const seed = Number.isFinite(traitSeed) ? Math.abs(Math.floor(traitSeed)) : 0;
  const firstRoll = mixUint(seed, `first:${species}`);
  const lastRoll = mixUint(seed, `last:${species}:${personality}`);
  const goodRoll = mixUint(seed, "favorite-good");
  const dishRoll = mixUint(seed, "favorite-dish");
  const name = `${pick(SPECIES_NAMES[species], firstRoll)} ${pick(
    SURNAMES,
    lastRoll
  )}`;
  const favoriteGood: VillageGood =
    goodRoll % 2 === 0 ? "produce" : "flour";
  const favoriteDish = pick(
    FAVORITE_DISHES[favoriteGood],
    dishRoll % FAVORITE_DISHES[favoriteGood].length
  );
  return {
    name,
    species,
    personality,
    traitSeed: seed,
    favoriteGood,
    favoriteDish,
    title: `${titleCase(personality)} ${titleCase(species)}`,
    preferenceLabel: `Loves ${favoriteDish} (${goodLabel(favoriteGood)})`,
  };
};

const CAST_PERSON_SPECIES: Record<PersonId, CritterSpecies> = {
  rabbit: "rabbit",
  otter: "otter",
  hedgehog: "hedgehog",
};

const CAST_PERSON_PERSONALITIES: Record<PersonId, CritterPersonality> = {
  rabbit: "curious",
  otter: "curious",
  hedgehog: "jolly",
};

// Separate stable slots keep each named person's appearance away from trip seq/target.
const CAST_PERSON_SLOTS: Record<PersonId, number> = {
  rabbit: 101,
  otter: 102,
  hedgehog: 103,
};

/**
 * Stable appearance and name for one of the three named cast people.
 * Derived only from the island seed and the person's slot, never from a
 * dispatched trip, so repeated walks cannot reroll the same person.
 */
export const resolveCastIdentity = (
  worldSeed: number,
  id: PersonId
): CritterIdentity => {
  const traitSeed = hashCritterSeed(
    worldSeed,
    CAST_PERSON_SLOTS[id],
    `cast:${id}`,
    "person"
  );
  return resolveCritterIdentity(
    traitSeed,
    CAST_PERSON_SPECIES[id],
    CAST_PERSON_PERSONALITIES[id]
  );
};

export const resolveAgentIdentity = (
  agent: Pick<
    VillageAgent,
    "traitSeed" | "species" | "personality" | "name" | "favoriteGood" | "favoriteDish"
  >
): CritterIdentity => {
  const derived = resolveCritterIdentity(
    agent.traitSeed,
    agent.species,
    agent.personality
  );
  if (!agent.name && !agent.favoriteGood && !agent.favoriteDish) return derived;
  const favoriteGood = agent.favoriteGood ?? derived.favoriteGood;
  const favoriteDish = agent.favoriteDish ?? derived.favoriteDish;
  return {
    ...derived,
    name: agent.name ?? derived.name,
    favoriteGood,
    favoriteDish,
    preferenceLabel: `Loves ${favoriteDish} (${goodLabel(favoriteGood)})`,
  };
};

const residentCount = (
  world: VillageWorld,
  building: Pick<VillageBuilding, "kind" | "floors" | "gx" | "gz">
): number => {
  const offsets: readonly GridCoord[] = [
    { gx: 0, gz: -1 },
    { gx: 1, gz: 0 },
    { gx: 0, gz: 1 },
    { gx: -1, gz: 0 },
  ];
  const besidePines = offsets.some(({ gx, gz }) => {
    const x = building.gx + gx;
    const z = building.gz + gz;
    if (!isInVillageBounds(x, z, world.width, world.height)) return false;
    return getTileAt(world, x, z).foliage === "trees";
  });
  const base = 2;
  return Math.min(
    4,
    base + (besidePines ? 1 : 0) + (building.floors >= 2 ? 1 : 0)
  );
};

interface StationaryCritter {
  id: string;
  identity: CritterIdentity;
  roleLabel: string;
  status: string;
}

const stationaryCritters = (
  world: VillageWorld,
  building: VillageBuilding
): StationaryCritter[] => {
  const out: StationaryCritter[] = [];
  if (building.kind === "cottage" || building.kind === "town_center") {
    const count = residentCount(world, building);
    for (let slot = 0; slot < count; slot += 1) {
      const traitSeed = hashCritterSeed(
        world.seed,
        100 + slot,
        building.id,
        "resident"
      );
      const species = pick(SPECIES, (traitSeed >>> 8) & 3);
      const personality = pick(PERSONALITIES, (traitSeed >>> 4) & 3);
      out.push({
        id: `resident:${building.id}:${slot}`,
        identity: resolveCritterIdentity(traitSeed, species, personality),
        roleLabel: "Resident",
        status: "Lives here",
      });
    }
    if (building.kind === "cottage" && cottageHasFisher(world, building.id)) {
      const fisherSeed = hashCritterSeed(
        world.seed,
        19,
        `fisher:${building.id}`,
        "fisher"
      );
      out.push({
        id: `fisher:${building.id}`,
        identity: resolveCritterIdentity(fisherSeed, "otter", "curious"),
        roleLabel: "Fisher",
        status: "Fishing at the river",
      });
    }
    return out;
  }
  if (building.kind === "market") {
    const vendorSeed = hashCritterSeed(
      world.seed,
      19,
      `vendor:${building.id}`,
      "vendor"
    );
    out.push({
      id: `vendor:${building.id}`,
      identity: resolveCritterIdentity(vendorSeed, "hedgehog", "jolly"),
      roleLabel: "Stallkeeper",
      status: "Tending the market stall",
    });
    const gardenerSeed = hashCritterSeed(101, 7, building.id, "garden");
    out.push({
      id: `gardener:${building.id}`,
      identity: resolveCritterIdentity(
        gardenerSeed,
        gardenerSeed % 3 === 0 ? "rabbit" : "hedgehog",
        gardenerSeed % 2 === 0 ? "jolly" : "curious"
      ),
      roleLabel: "Gardener",
      status: "Tending the kitchen garden",
    });
    return out;
  }
  if (building.kind === "mill") {
    const millerSeed = hashCritterSeed(world.seed, 23, building.id, "miller");
    out.push({
      id: `miller:${building.id}`,
      identity: resolveCritterIdentity(
        millerSeed,
        millerSeed % 3 === 0
          ? "rabbit"
          : millerSeed % 2 === 0
            ? "otter"
            : "hedgehog",
        pick(PERSONALITIES, (millerSeed >>> 4) & 3)
      ),
      roleLabel: "Miller",
      status: "Minding the windmill",
    });
    return out;
  }
  if (building.kind === "tower") {
    const keeperSeed = hashCritterSeed(
      world.seed,
      19,
      `tower:${building.id}`,
      "keeper"
    );
    out.push({
      id: `keeper:${building.id}`,
      identity: resolveCritterIdentity(keeperSeed, "badger", "cautious"),
      roleLabel: "Keeper",
      status: "Keeping the light",
    });
  }
  return out;
};

export const describeCritterRole = (agent: VillageAgent): string => {
  if (agent.timberSiteId) return "Timber hauler";
  if (agent.hallDelivery === "market") return "Merchant";
  if (agent.hallDelivery === "garden") return "Gardener";
  if (agent.productionJob) {
    return agent.productionJob === "market_to_mill"
      ? "Produce hauler"
      : "Mill hauler";
  }
  if (agent.cargo === "ammo") return "Keeper";
  if (agent.visit || agent.cargo === "coins") return "Courier";
  return "Villager";
};

export const describeCritterDuty = (
  agent: Pick<
    VillageAgent,
    | "returning"
    | "goods"
    | "hallDelivery"
    | "timberSiteId"
    | "productionJob"
    | "cargo"
    | "visit"
    | "waitRemaining"
    | "chatPartnerId"
  >
): string => {
  if (agent.timberSiteId) return "Carrying timber to the building site";
  if (agent.hallDelivery === "market") return "Taking one coin from the market to the town hall";
  if (agent.hallDelivery === "garden") return "Bringing a basket to the town hall for one coin";
  const job: ProductionJob | undefined = agent.productionJob;
  if (agent.returning) {
    if (job === "market_to_mill") return "Returning from the windmill";
    if (job === "mill_to_market") return "Returning from the market";
    if (agent.visit) return "Heading home from the stall";
    return "Heading home";
  }
  if (agent.goods === "produce" || job === "market_to_mill") {
    return "Carrying fresh produce to the windmill";
  }
  if (agent.goods === "flour" || job === "mill_to_market") {
    return "Carrying flour & bread to the market";
  }
  if (agent.cargo === "ammo") {
    return "Carrying lantern oil to the stone tower";
  }
  if (agent.chatPartnerId && (agent.waitRemaining ?? 0) > 0) {
    return "Chatting with a neighbor";
  }
  if ((agent.waitRemaining ?? 0) > 0) return "Pausing on the lane";
  if (agent.visit?.stage === "handoff") return "Handing over a basket";
  if (agent.visit && !agent.returning) return "Walking a basket to the stall";
  return "Walking the lane";
};

/**
 * Stable individual identities and preferences for the critters tied to a
 * building. Stationary workers/residents lead the list; active villagers
 * working from or visiting the building follow with their current duty.
 */
export function getBuildingCritters(
  world: VillageWorld,
  building: VillageBuilding,
  agents: readonly VillageAgent[] = []
): BuildingCritterView[] {
  const views: BuildingCritterView[] = stationaryCritters(world, building).map(
    (entry) => ({
      ...entry,
      active: false,
    })
  );
  const seen = new Set(views.map((entry) => entry.id));
  const activeAgents = agents
    .filter(
      (agent) =>
        agent.homeId === building.id || agent.targetId === building.id
    )
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const agent of activeAgents) {
    const id = `agent:${agent.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const identity = resolveAgentIdentity(agent);
    views.push({
      id,
      identity,
      roleLabel: describeCritterRole(agent),
      status: describeCritterDuty(agent),
      active: true,
    });
  }
  return views;
}



/**
 * Zero-UI procedural personalities and emergent city simulation for the
 * village.
 *
 * Every villager's temperament and ambition comes from a deterministic seeded
 * PRNG, and a headless multi-day simulation lets those traits shape fences,
 * markets, gardens, bridges, lantern nooks, watchtowers, and shared hearths.
 * The result is storybook-legible: cohorts diverge in density, openness,
 * social cohesion, cliques, and population trends, and every trend carries a
 * gentle spatial nudge rather than a hard directive.
 *
 * Pure data + pure functions only (no React, Three.js, DOM, or platform APIs).
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Four independent temperament axes, each clamped to [-1, 1]:
 * - generosity: Guarded (-1) <-> Generous (+1)
 * - sociability: Solitary (-1) <-> Social (+1)
 * - ambition: Content (-1) <-> Restless (+1)
 * - rhythm: EarlyRiser (-1) <-> NightOwl (+1)
 */
export interface TemperamentVector {
  generosity: number;
  sociability: number;
  ambition: number;
  rhythm: number;
}

export type AmbitionKind =
  | "enclose_meadow"
  | "build_market"
  | "keep_quiet_hollow"
  | "claim_bridge"
  | "lantern_gathering"
  | "grand_landmark";

export type VillageDistrict = "brook" | "meadow" | "hill" | "crossroads";

export type VillagerSpecies =
  | "rabbit"
  | "badger"
  | "hedgehog"
  | "otter"
  | "fox";

export interface ProceduralVillager {
  id: string;
  name: string;
  species: VillagerSpecies;
  temperament: TemperamentVector;
  ambition: AmbitionKind;
  district: VillageDistrict;
}

export type CohortPresetId =
  | "balanced_storybook"
  | "ambitious_merchants"
  | "quiet_hermits"
  | "night_owls_vs_early_risers"
  | "generous_commons";

export interface CohortPreset {
  id: CohortPresetId;
  label: string;
  description: string;
  /** Center of the temperament distribution before clamping to [-1, 1]. */
  temperamentBias: TemperamentVector;
  /** Half-width of the deterministic uniform spread around the bias. */
  temperamentSpread: TemperamentVector;
  /** Relative weight for each ambition when drawing a villager's calling. */
  ambitionWeights: Record<AmbitionKind, number>;
}

export type PopulationTrendKind =
  | "hoarding_enclosure"
  | "bridge_clique"
  | "dawn_dusk_split"
  | "market_boom"
  | "quiet_commons"
  | "species_enclave";

export interface PopulationTrend {
  kind: PopulationTrendKind;
  /** Storybook intensity in [0, 1]. */
  severity: number;
  involvedIds: string[];
  description: string;
  spatialNudge: string;
}

export interface CityStructureCounts {
  markets: number;
  fences: number;
  gardens: number;
  bridges: number;
  lanternNooks: number;
  watchtowers: number;
  sharedHearths: number;
}

export interface SpeciesGroup {
  species: VillagerSpecies;
  district: VillageDistrict;
  memberIds: string[];
  cohesion: number;
  dominantAmbition: AmbitionKind;
}

export interface CitySimulationResult {
  seed: number;
  preset: CohortPresetId;
  days: number;
  villagers: ProceduralVillager[];
  structures: CityStructureCounts;
  density: number;
  openness: number;
  socialCohesion: number;
  cliques: string[][];
  speciesGroups: SpeciesGroup[];
  trends: PopulationTrend[];
}

export interface CityComparison {
  structureDeltas: CityStructureCounts;
  densityDelta: number;
  opennessDelta: number;
  cohesionDelta: number;
  uniqueTrendsA: PopulationTrendKind[];
  uniqueTrendsB: PopulationTrendKind[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const AMBITION_KINDS: readonly AmbitionKind[] = [
  "enclose_meadow",
  "build_market",
  "keep_quiet_hollow",
  "claim_bridge",
  "lantern_gathering",
  "grand_landmark",
];

export const VILLAGE_DISTRICTS: readonly VillageDistrict[] = [
  "brook",
  "meadow",
  "hill",
  "crossroads",
];

export const VILLAGER_SPECIES: readonly VillagerSpecies[] = [
  "rabbit",
  "badger",
  "hedgehog",
  "otter",
  "fox",
];

export const COHORT_PRESETS: Readonly<
  Record<CohortPresetId, CohortPreset>
> = {
  balanced_storybook: {
    id: "balanced_storybook",
    label: "Balanced Storybook",
    description:
      "A gentle mix of temperaments and callings, like the opening pages of a picture book.",
    temperamentBias: {
      generosity: 0,
      sociability: 0,
      ambition: 0,
      rhythm: 0,
    },
    temperamentSpread: {
      generosity: 0.35,
      sociability: 0.35,
      ambition: 0.35,
      rhythm: 0.3,
    },
    ambitionWeights: {
      enclose_meadow: 0.18,
      build_market: 0.18,
      keep_quiet_hollow: 0.16,
      claim_bridge: 0.14,
      lantern_gathering: 0.17,
      grand_landmark: 0.17,
    },
  },
  ambitious_merchants: {
    id: "ambitious_merchants",
    label: "Ambitious Merchants",
    description:
      "Restless traders who fence the meadow, raise stalls, and always have a plan for tomorrow.",
    temperamentBias: {
      generosity: -0.18,
      sociability: 0.22,
      ambition: 0.5,
      rhythm: 0.04,
    },
    temperamentSpread: {
      generosity: 0.3,
      sociability: 0.3,
      ambition: 0.3,
      rhythm: 0.3,
    },
    ambitionWeights: {
      enclose_meadow: 0.32,
      build_market: 0.38,
      keep_quiet_hollow: 0.03,
      claim_bridge: 0.07,
      lantern_gathering: 0.05,
      grand_landmark: 0.15,
    },
  },
  quiet_hermits: {
    id: "quiet_hermits",
    label: "Quiet Hermits",
    description:
      "Solitary gardeners who keep to their hollows, tend small plots, and avoid a fuss.",
    temperamentBias: {
      generosity: 0.02,
      sociability: -0.5,
      ambition: -0.42,
      rhythm: -0.02,
    },
    temperamentSpread: {
      generosity: 0.25,
      sociability: 0.3,
      ambition: 0.28,
      rhythm: 0.3,
    },
    ambitionWeights: {
      enclose_meadow: 0.05,
      build_market: 0.04,
      keep_quiet_hollow: 0.68,
      claim_bridge: 0.05,
      lantern_gathering: 0.15,
      grand_landmark: 0.03,
    },
  },
  night_owls_vs_early_risers: {
    id: "night_owls_vs_early_risers",
    label: "Night Owls vs Early Risers",
    description:
      "Half the village wakes with the bread ovens; the other half lights lanterns after dusk.",
    temperamentBias: {
      generosity: 0.05,
      sociability: 0.08,
      ambition: 0.12,
      rhythm: 0,
    },
    temperamentSpread: {
      generosity: 0.3,
      sociability: 0.35,
      ambition: 0.35,
      rhythm: 0,
    },
    ambitionWeights: {
      enclose_meadow: 0.16,
      build_market: 0.16,
      keep_quiet_hollow: 0.14,
      claim_bridge: 0.14,
      lantern_gathering: 0.24,
      grand_landmark: 0.16,
    },
  },
  generous_commons: {
    id: "generous_commons",
    label: "Generous Commons",
    description:
      "Open-hearted neighbors who share hearths, hang lanterns, and leave the meadow paths wide.",
    temperamentBias: {
      generosity: 0.5,
      sociability: 0.38,
      ambition: -0.12,
      rhythm: 0.04,
    },
    temperamentSpread: {
      generosity: 0.28,
      sociability: 0.28,
      ambition: 0.3,
      rhythm: 0.3,
    },
    ambitionWeights: {
      enclose_meadow: 0.04,
      build_market: 0.12,
      keep_quiet_hollow: 0.18,
      claim_bridge: 0.08,
      lantern_gathering: 0.4,
      grand_landmark: 0.12,
    },
  },
};

const FIRST_NAMES = [
  "Bramble",
  "Clover",
  "Daisy",
  "Elowen",
  "Fennel",
  "Gideon",
  "Hazel",
  "Ivy",
  "Juniper",
  "Kestrel",
  "Linden",
  "Maple",
  "Nettle",
  "Oren",
  "Pip",
  "Quill",
  "Rowan",
  "Sorrel",
  "Thistle",
  "Ulla",
  "Vesper",
  "Wren",
  "Yarrow",
  "Zinnia",
] as const;

const LAST_NAMES = [
  "Ashdown",
  "Brookside",
  "Cloverfield",
  "Dewdrop",
  "Elderwood",
  "Fernway",
  "Honeybrook",
  "Ivywood",
  "Juniper",
  "Kindle",
  "Larksong",
  "Mossbank",
  "Nook",
  "Oakhollow",
  "Pebble",
  "Quietwater",
  "Reed",
  "Thimble",
  "Underhill",
  "Willowmere",
] as const;

// ---------------------------------------------------------------------------
// Deterministic PRNG & math helpers
// ---------------------------------------------------------------------------

/** Standard mulberry32 seeded PRNG returning values in [0, 1). */
export const createSeededRng = (seed: number): (() => number) => {
  let state = Math.floor(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const mixSeed = (seed: number, salt: number): number => {
  let hash = (Math.floor(seed) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
};

const clamp = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return 0;
  if (value < min) return min;
  if (value > max) return max;
  return value;
};

const clamp01 = (value: number): number => clamp(value, 0, 1);

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/** Deterministic shuffle of [0..count-1] used for stratified sampling. */
const shuffledStrata = (count: number, rng: () => number): number[] => {
  const order = Array.from({ length: Math.max(0, count) }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = order[i] as number;
    const b = order[j] as number;
    order[i] = b;
    order[j] = a;
  }
  return order;
};

const pickWeightedAmbition = (
  weights: Record<AmbitionKind, number>,
  unit: number
): AmbitionKind => {
  let total = 0;
  for (const kind of AMBITION_KINDS) {
    total += Math.max(0, weights[kind]);
  }
  if (total <= 0) return AMBITION_KINDS[0] as AmbitionKind;
  let cursor = clamp01(unit) * total;
  for (const kind of AMBITION_KINDS) {
    cursor -= Math.max(0, weights[kind]);
    if (cursor < 0) return kind;
  }
  return AMBITION_KINDS[AMBITION_KINDS.length - 1] as AmbitionKind;
};

const resolvePreset = (preset: CohortPresetId | undefined): CohortPreset =>
  COHORT_PRESETS[preset ?? "balanced_storybook"] ??
  COHORT_PRESETS.balanced_storybook;

/**
 * Gentle, non-rigid species affinity: traits, district, and calling nudge the
 * odds toward storybook archetypes (social rabbits, industrious badgers, shy
 * hedgehogs, riverside otters, ambitious foxes) while every species keeps a
 * healthy baseline chance so seeds still produce varied neighborhoods.
 */
const speciesAffinityWeight = (
  species: VillagerSpecies,
  temperament: TemperamentVector,
  district: VillageDistrict,
  ambition: AmbitionKind
): number => {
  let weight = 1;
  switch (species) {
    case "rabbit":
      weight +=
        temperament.sociability * 0.35 +
        temperament.generosity * 0.2 -
        temperament.rhythm * 0.15;
      if (district === "meadow" || district === "crossroads") weight += 0.25;
      if (ambition === "lantern_gathering" || ambition === "build_market") {
        weight += 0.1;
      }
      break;
    case "badger":
      weight +=
        -temperament.generosity * 0.25 + temperament.ambition * 0.3;
      if (district === "hill" || district === "brook") weight += 0.25;
      if (ambition === "enclose_meadow" || ambition === "keep_quiet_hollow") {
        weight += 0.1;
      }
      break;
    case "hedgehog":
      weight +=
        -temperament.sociability * 0.35 - temperament.ambition * 0.2;
      if (district === "meadow" || district === "hill") weight += 0.2;
      if (ambition === "keep_quiet_hollow") weight += 0.15;
      break;
    case "otter":
      weight +=
        temperament.sociability * 0.3 + temperament.rhythm * 0.15;
      if (district === "brook" || district === "crossroads") weight += 0.3;
      if (ambition === "claim_bridge" || ambition === "lantern_gathering") {
        weight += 0.1;
      }
      break;
    case "fox":
      weight +=
        temperament.ambition * 0.35 - temperament.generosity * 0.15;
      if (district === "hill" || district === "crossroads") weight += 0.2;
      if (ambition === "grand_landmark" || ambition === "build_market") {
        weight += 0.15;
      }
      break;
    default:
      break;
  }
  return Math.max(0.45, weight);
};

const pickWeightedSpecies = (
  temperament: TemperamentVector,
  district: VillageDistrict,
  ambition: AmbitionKind,
  unit: number
): VillagerSpecies => {
  const weights = VILLAGER_SPECIES.map((species) =>
    speciesAffinityWeight(species, temperament, district, ambition)
  );
  let total = 0;
  for (const weight of weights) total += weight;
  if (total <= 0) return VILLAGER_SPECIES[0] as VillagerSpecies;
  let cursor = clamp01(unit) * total;
  for (let i = 0; i < VILLAGER_SPECIES.length; i += 1) {
    cursor -= weights[i] as number;
    if (cursor < 0) return VILLAGER_SPECIES[i] as VillagerSpecies;
  }
  return VILLAGER_SPECIES[VILLAGER_SPECIES.length - 1] as VillagerSpecies;
};

// ---------------------------------------------------------------------------
// Cohort generation
// ---------------------------------------------------------------------------

/**
 * Deterministically generates a cohort of villagers from `(seed, count,
 * preset)`. Ambitions are stratified across the preset's weights so even small
 * cohorts keep the preset's character, while the PRNG still shuffles who gets
 * which calling and trait roll.
 */
export const generateVillagerCohort = (
  seed: number,
  count: number,
  preset: CohortPresetId = "balanced_storybook"
): ProceduralVillager[] => {
  const safeCount = Math.max(0, Math.floor(count));
  if (safeCount === 0) return [];

  const presetDef = resolvePreset(preset);
  const rng = createSeededRng(mixSeed(seed, 0x0c0e017));
  const speciesRng = createSeededRng(mixSeed(seed, 0x5bec1e5));
  const strata = shuffledStrata(safeCount, rng);

  // Night owls vs early risers get guaranteed balanced, strongly polarized
  // rhythms so the split is legible even for tiny cohorts.
  const rhythmSigns: number[] = [];
  if (preset === "night_owls_vs_early_risers") {
    for (let i = 0; i < safeCount; i += 2) {
      const firstSign = rng() < 0.5 ? -1 : 1;
      rhythmSigns.push(firstSign);
      if (i + 1 < safeCount) rhythmSigns.push(-firstSign);
    }
  }

  const villagers: ProceduralVillager[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)] as string;
    const last = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)] as string;

    const rollTrait = (axis: keyof TemperamentVector): number => {
      const bias = presetDef.temperamentBias[axis];
      const spread = presetDef.temperamentSpread[axis];
      const sample = rng() * 2 - 1;
      return round4(clamp(bias + spread * sample, -1, 1));
    };

    let rhythm: number;
    if (preset === "night_owls_vs_early_risers") {
      const sign = rhythmSigns[i] ?? 1;
      rhythm = round4(sign * (0.72 + rng() * 0.26));
    } else {
      rhythm = rollTrait("rhythm");
    }

    const temperament: TemperamentVector = {
      generosity: rollTrait("generosity"),
      sociability: rollTrait("sociability"),
      ambition: rollTrait("ambition"),
      rhythm,
    };

    const stratum = strata[i] as number;
    // Shuffled midpoint strata give near-exact preset quotas while the PRNG
    // decides who receives which calling.
    const ambitionUnit = (stratum + 0.5) / safeCount;
    const ambition = pickWeightedAmbition(
      presetDef.ambitionWeights,
      ambitionUnit
    );

    const district = VILLAGE_DISTRICTS[
      stratum % VILLAGE_DISTRICTS.length
    ] as VillageDistrict;
    const species = pickWeightedSpecies(
      temperament,
      district,
      ambition,
      speciesRng()
    );

    villagers.push({
      id: `villager-${i + 1}`,
      name: `${first} ${last}`,
      species,
      temperament,
      ambition,
      district,
    });
  }

  return villagers;
};

// ---------------------------------------------------------------------------
// Simulation helpers
// ---------------------------------------------------------------------------

interface TemperamentSummary {
  generosity: number;
  sociability: number;
  ambition: number;
  rhythm: number;
}

const averageTemperament = (
  villagers: ProceduralVillager[]
): TemperamentSummary => {
  if (villagers.length === 0) {
    return { generosity: 0, sociability: 0, ambition: 0, rhythm: 0 };
  }
  let generosity = 0;
  let sociability = 0;
  let ambition = 0;
  let rhythm = 0;
  for (const villager of villagers) {
    generosity += villager.temperament.generosity;
    sociability += villager.temperament.sociability;
    ambition += villager.temperament.ambition;
    rhythm += villager.temperament.rhythm;
  }
  const n = villagers.length;
  return {
    generosity: generosity / n,
    sociability: sociability / n,
    ambition: ambition / n,
    rhythm: rhythm / n,
  };
};

const ambitionFraction = (
  villagers: ProceduralVillager[],
  kind: AmbitionKind
): number => {
  if (villagers.length === 0) return 0;
  let total = 0;
  for (const villager of villagers) {
    if (villager.ambition === kind) total += 1;
  }
  return total / villagers.length;
};

interface ClusterVector {
  generosity: number;
  sociability: number;
  ambition: number;
  rhythm: number;
  district: VillageDistrict;
  species: VillagerSpecies;
}

const vectorFor = (villager: ProceduralVillager): ClusterVector => ({
  generosity: villager.temperament.generosity,
  sociability: villager.temperament.sociability,
  ambition: villager.temperament.ambition,
  rhythm: villager.temperament.rhythm,
  district: villager.district,
  species: villager.species,
});

const squaredDistance = (a: ClusterVector, b: ClusterVector): number => {
  const dg = a.generosity - b.generosity;
  const ds = a.sociability - b.sociability;
  const da = a.ambition - b.ambition;
  const dr = a.rhythm - b.rhythm;
  const districtPenalty = a.district === b.district ? 0 : 0.35;
  // Mild same-species affinity lets species gently gather in districts
  // without overwhelming temperament and geography.
  const speciesPenalty = a.species === b.species ? 0 : 0.18;
  return (
    dg * dg + ds * ds + da * da + dr * dr + districtPenalty + speciesPenalty
  );
};

const modalDistrict = (
  members: ProceduralVillager[],
  fallback: VillageDistrict
): VillageDistrict => {
  if (members.length === 0) return fallback;
  let best = VILLAGE_DISTRICTS[0] as VillageDistrict;
  let bestCount = -1;
  for (const district of VILLAGE_DISTRICTS) {
    let count = 0;
    for (const member of members) {
      if (member.district === district) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = district;
    }
  }
  return best;
};

const modalSpecies = (
  members: ProceduralVillager[],
  fallback: VillagerSpecies
): VillagerSpecies => {
  if (members.length === 0) return fallback;
  let best = VILLAGER_SPECIES[0] as VillagerSpecies;
  let bestCount = -1;
  for (const species of VILLAGER_SPECIES) {
    let count = 0;
    for (const member of members) {
      if (member.species === species) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = species;
    }
  }
  return best;
};

const meanClusterVector = (
  members: ProceduralVillager[],
  fallback: ClusterVector
): ClusterVector => {
  if (members.length === 0) return fallback;
  let generosity = 0;
  let sociability = 0;
  let ambition = 0;
  let rhythm = 0;
  for (const villager of members) {
    generosity += villager.temperament.generosity;
    sociability += villager.temperament.sociability;
    ambition += villager.temperament.ambition;
    rhythm += villager.temperament.rhythm;
  }
  const n = members.length;
  return {
    generosity: generosity / n,
    sociability: sociability / n,
    ambition: ambition / n,
    rhythm: rhythm / n,
    district: modalDistrict(members, fallback.district),
    species: modalSpecies(members, fallback.species),
  };
};

/**
 * Deterministic k-means-style cliques over temperament + district. Center
 * seeding is farthest-point from the first id-sorted villager, so the same
 * cohort always clusters identically.
 */
const buildCliques = (villagers: ProceduralVillager[]): string[][] => {
  if (villagers.length === 0) return [];
  const sorted = [...villagers].sort((a, b) => a.id.localeCompare(b.id));
  const vectors = sorted.map(vectorFor);
  const n = sorted.length;

  if (n === 1) return [[sorted[0]!.id]];

  const k = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(n))));
  const centers: ClusterVector[] = [vectors[0] as ClusterVector];

  while (centers.length < k) {
    let bestIndex = -1;
    let bestScore = -1;
    for (let i = 0; i < n; i += 1) {
      const point = vectors[i] as ClusterVector;
      let minDistance = Number.POSITIVE_INFINITY;
      for (const center of centers) {
        minDistance = Math.min(minDistance, squaredDistance(point, center));
      }
      if (minDistance > bestScore) {
        bestScore = minDistance;
        bestIndex = i;
      }
    }
    if (bestIndex < 0 || bestScore <= 1e-9) break;
    centers.push(vectors[bestIndex] as ClusterVector);
  }

  let assignments = new Array<number>(n).fill(0);

  for (let iteration = 0; iteration < 8; iteration += 1) {
    const nextAssignments = new Array<number>(n).fill(0);
    const buckets: ProceduralVillager[][] = centers.map(() => []);
    for (let i = 0; i < n; i += 1) {
      const point = vectors[i] as ClusterVector;
      let nearest = 0;
      let nearestDistance = Number.POSITIVE_INFINITY;
      for (let c = 0; c < centers.length; c += 1) {
        const distance = squaredDistance(point, centers[c] as ClusterVector);
        if (distance < nearestDistance - 1e-12) {
          nearestDistance = distance;
          nearest = c;
        }
      }
      nextAssignments[i] = nearest;
      (buckets[nearest] as ProceduralVillager[]).push(sorted[i]!);
    }

    for (let c = 0; c < centers.length; c += 1) {
      centers[c] = meanClusterVector(
        buckets[c] ?? [],
        centers[c] as ClusterVector
      );
    }

    const stable = nextAssignments.every(
      (value, index) => value === assignments[index]
    );
    assignments = nextAssignments;
    if (stable && iteration > 0) break;
  }

  const groups = new Map<number, string[]>();
  for (let i = 0; i < n; i += 1) {
    const cluster = assignments[i] as number;
    const list = groups.get(cluster);
    const id = (sorted[i] as ProceduralVillager).id;
    if (list) list.push(id);
    else groups.set(cluster, [id]);
  }

  return [...groups.values()].sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    return (a[0] ?? "").localeCompare(b[0] ?? "");
  });
};

const dominantAmbitionFor = (members: ProceduralVillager[]): AmbitionKind => {
  let best = AMBITION_KINDS[0] as AmbitionKind;
  let bestCount = -1;
  for (const kind of AMBITION_KINDS) {
    let count = 0;
    for (const member of members) {
      if (member.ambition === kind) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = kind;
    }
  }
  return best;
};

/**
 * Groups of 2+ same-species villagers sharing a district. Cohesion mixes
 * temperament similarity within the group with how much of the district the
 * species fills, so small tight clusters read as cohesive even without a
 * district majority.
 */
const buildSpeciesGroups = (
  villagers: ProceduralVillager[]
): SpeciesGroup[] => {
  const districtSizes = new Map<VillageDistrict, number>();
  for (const villager of villagers) {
    districtSizes.set(
      villager.district,
      (districtSizes.get(villager.district) ?? 0) + 1
    );
  }

  const groups: SpeciesGroup[] = [];
  for (const species of VILLAGER_SPECIES) {
    for (const district of VILLAGE_DISTRICTS) {
      const members = villagers
        .filter(
          (villager) =>
            villager.species === species && villager.district === district
        )
        .sort((a, b) => a.id.localeCompare(b.id));
      if (members.length < 2) continue;

      let pairwiseDistance = 0;
      let pairs = 0;
      for (let i = 0; i < members.length; i += 1) {
        for (let j = i + 1; j < members.length; j += 1) {
          const a = (members[i] as ProceduralVillager).temperament;
          const b = (members[j] as ProceduralVillager).temperament;
          pairwiseDistance +=
            Math.abs(a.generosity - b.generosity) +
            Math.abs(a.sociability - b.sociability) +
            Math.abs(a.ambition - b.ambition) +
            Math.abs(a.rhythm - b.rhythm);
          pairs += 1;
        }
      }
      // Four axes each span up to 2, so max L1 distance is 8.
      const similarity =
        pairs > 0 ? clamp01(1 - pairwiseDistance / (pairs * 8)) : 1;
      const localShare =
        members.length / Math.max(1, districtSizes.get(district) ?? 1);
      const cohesion = round4(
        clamp01(similarity * 0.55 + localShare * 0.45)
      );

      groups.push({
        species,
        district,
        memberIds: members.map((member) => member.id),
        cohesion,
        dominantAmbition: dominantAmbitionFor(members),
      });
    }
  }

  return groups.sort((a, b) => {
    if (b.memberIds.length !== a.memberIds.length) {
      return b.memberIds.length - a.memberIds.length;
    }
    const speciesOrder =
      VILLAGER_SPECIES.indexOf(a.species) - VILLAGER_SPECIES.indexOf(b.species);
    if (speciesOrder !== 0) return speciesOrder;
    return (
      VILLAGE_DISTRICTS.indexOf(a.district) -
      VILLAGE_DISTRICTS.indexOf(b.district)
    );
  });
};

// ---------------------------------------------------------------------------
// Cohort simulation
// ---------------------------------------------------------------------------

/**
 * Deterministic headless simulation of a villager cohort over `days`.
 *
 * Each villager works on structures driven by their ambition, temperament
 * shapes building pace and community structures, and the seed adds a small
 * deterministic daily jitter so two different seeds feel alive without
 * changing the cohort's broad character.
 */
export const simulatePersonalityCity = (
  cohort: ProceduralVillager[],
  days: number,
  seed: number,
  preset: CohortPresetId = "balanced_storybook"
): CitySimulationResult => {
  const villagers = cohort.map((villager) => ({
    ...villager,
    temperament: { ...villager.temperament },
  }));
  const safeDays = Math.max(0, Math.floor(Number.isFinite(days) ? days : 0));
  const n = villagers.length;
  const resolvedPreset =
    preset && COHORT_PRESETS[preset] ? preset : "balanced_storybook";

  const accumulators: CityStructureCounts = {
    markets: 0,
    fences: 0,
    gardens: 0,
    bridges: 0,
    lanternNooks: 0,
    watchtowers: 0,
    sharedHearths: 0,
  };

  if (n > 0 && safeDays > 0) {
    const rng = createSeededRng(mixSeed(seed, 0x51a71e5));

    for (let day = 0; day < safeDays; day += 1) {
      for (let i = 0; i < n; i += 1) {
        const villager = villagers[i] as ProceduralVillager;
        const { generosity, sociability, ambition, rhythm } =
          villager.temperament;
        const jitter = 0.6 + rng() * 0.8;

        const apply = (
          key: keyof CityStructureCounts,
          rate: number
        ): void => {
          accumulators[key] += Math.max(0, rate) * jitter;
        };

        switch (villager.ambition) {
          case "enclose_meadow":
            apply(
              "fences",
              0.22 *
                (0.85 + ambition * 0.35 + Math.max(0, -generosity) * 0.15)
            );
            break;
          case "build_market":
            apply(
              "markets",
              0.2 *
                (0.8 +
                  ambition * 0.35 +
                  Math.max(0, sociability) * 0.15)
            );
            break;
          case "keep_quiet_hollow":
            apply(
              "gardens",
              0.18 *
                (0.65 + Math.max(0, -sociability) * 0.25 + generosity * 0.1)
            );
            break;
          case "claim_bridge":
            apply("bridges", 0.14 * (0.55 + ambition * 0.25));
            break;
          case "lantern_gathering":
            apply(
              "lanternNooks",
              0.18 *
                (0.6 +
                  sociability * 0.25 +
                  Math.max(0, rhythm) * 0.2 +
                  generosity * 0.1)
            );
            break;
          case "grand_landmark":
            apply("watchtowers", 0.09 * (0.3 + ambition * 0.25));
            break;
          default:
            break;
        }

        // Open-hearted, social villagers keep shared hearths going every day.
        const hearthDrive = Math.max(0, (generosity + sociability) / 2);
        apply("sharedHearths", hearthDrive * 0.18);
      }
    }
  }

  const structures: CityStructureCounts = {
    markets: Math.round(accumulators.markets),
    fences: Math.round(accumulators.fences),
    gardens: Math.round(accumulators.gardens),
    bridges: Math.round(accumulators.bridges),
    lanternNooks: Math.round(accumulators.lanternNooks),
    watchtowers: Math.round(accumulators.watchtowers),
    sharedHearths: Math.round(accumulators.sharedHearths),
  };

  const averages = averageTemperament(villagers);
  const denom = Math.max(1, n * Math.max(1, safeDays));
  const perVillagerDay = (count: number): number =>
    n > 0 && safeDays > 0 ? count / denom : 0;

  const fenceRate = perVillagerDay(structures.fences);
  const marketRate = perVillagerDay(structures.markets);
  const gardenRate = perVillagerDay(structures.gardens);
  const bridgeRate = perVillagerDay(structures.bridges);
  const lanternRate = perVillagerDay(structures.lanternNooks);
  const watchRate = perVillagerDay(structures.watchtowers);
  const hearthRate = perVillagerDay(structures.sharedHearths);

  const footprint =
    structures.markets * 1.4 +
    structures.fences * 0.25 +
    structures.gardens * 0.5 +
    structures.bridges * 0.8 +
    structures.lanternNooks * 0.35 +
    structures.watchtowers * 1.0 +
    structures.sharedHearths * 0.7;

  const density =
    n === 0 || safeDays === 0
      ? 0
      : round4(clamp01(footprint / Math.max(1, n * safeDays * 0.4)));

  const openness =
    n === 0
      ? 0
      : round4(
          clamp01(
            0.5 +
              averages.generosity * 0.28 +
              averages.sociability * 0.1 +
              hearthRate * 0.9 +
              lanternRate * 0.35 +
              gardenRate * 0.15 -
              fenceRate * 1.2 -
              watchRate * 0.15
          )
        );

  const cliques = buildCliques(villagers);
  const speciesGroups = buildSpeciesGroups(villagers);

  const cohesion =
    n === 0
      ? 0
      : round4(
          clamp01(
            0.48 +
              averages.sociability * 0.32 +
              averages.generosity * 0.22 +
              hearthRate * 0.8 +
              lanternRate * 0.3 -
              fenceRate * 0.9
          )
        );

  const trends = derivePopulationTrends(villagers, {
    averages,
    fenceRate,
    marketRate,
    gardenRate,
    bridgeRate,
    lanternRate,
    watchRate,
    hearthRate,
    speciesGroups,
  });

  return {
    seed,
    preset: resolvedPreset,
    days: safeDays,
    villagers,
    structures,
    density,
    openness,
    socialCohesion: cohesion,
    cliques,
    speciesGroups,
    trends,
  };
};

interface TrendRates {
  averages: TemperamentSummary;
  fenceRate: number;
  marketRate: number;
  gardenRate: number;
  bridgeRate: number;
  lanternRate: number;
  watchRate: number;
  hearthRate: number;
  speciesGroups: SpeciesGroup[];
}

const derivePopulationTrends = (
  villagers: ProceduralVillager[],
  rates: TrendRates
): PopulationTrend[] => {
  const trends: PopulationTrend[] = [];
  const n = villagers.length;
  if (n === 0) return trends;

  const { averages } = rates;
  const encloseFraction = ambitionFraction(villagers, "enclose_meadow");
  const marketFraction = ambitionFraction(villagers, "build_market");
  const bridgeFraction = ambitionFraction(villagers, "claim_bridge");

  // Cohort-level pressures smooth over small-cohort/day jitter so a preset's
  // character stays legible even in a four-villager, short-season run.
  const enclosurePressure =
    encloseFraction *
    (0.85 +
      averages.ambition * 0.35 +
      Math.max(0, -averages.generosity) * 0.15);
  const marketPressure =
    marketFraction *
    (0.8 +
      averages.ambition * 0.35 +
      Math.max(0, averages.sociability) * 0.15);

  // Hoarding enclosure: many fences relative to generosity.
  if (rates.fenceRate >= 0.025 && enclosurePressure >= 0.21) {
    const severity = clamp01(
      (rates.fenceRate - 0.02) * 8 +
        Math.max(0, -averages.generosity) * 0.5 +
        encloseFraction * 0.5
    );
    const involvedIds = villagers
      .filter(
        (villager) =>
          villager.ambition === "enclose_meadow" ||
          villager.temperament.generosity <= -0.3
      )
      .map((villager) => villager.id);
    trends.push({
      kind: "hoarding_enclosure",
      severity: round4(severity),
      involvedIds: involvedIds.length > 0 ? involvedIds : villagers.map((v) => v.id),
      description:
        "Fences are creeping across the meadow, quietly carving shared ground into private yards.",
      spatialNudge:
        "Offer a gate or a shared gap along the fence line so neighbors can still wander through.",
    });
  }

  // Market boom: stalls and awnings multiply faster than the lanes can hold.
  if (rates.marketRate >= 0.02 && marketPressure >= 0.22) {
    const severity = clamp01(
      (rates.marketRate - 0.025) * 10 +
        marketFraction * 0.6 +
        Math.max(0, averages.ambition) * 0.2
    );
    const involvedIds = villagers
      .filter(
        (villager) =>
          villager.ambition === "build_market" ||
          (villager.temperament.sociability >= 0.4 &&
            villager.temperament.ambition >= 0.2)
      )
      .map((villager) => villager.id);
    trends.push({
      kind: "market_boom",
      severity: round4(severity),
      involvedIds: involvedIds.length > 0 ? involvedIds : villagers.map((v) => v.id),
      description:
        "Awnings and handcarts spill across the crossroads as the market finds its loudest season.",
      spatialNudge:
        "Leave one soft lane between stalls so the morning foot-traffic can still breathe.",
    });
  }

  // Bridge clique: a cluster of bridge-claimers gathers around the crossing.
  const bridgeCount = villagers.filter(
    (villager) => villager.ambition === "claim_bridge"
  ).length;
  if (bridgeCount >= 2 && rates.bridgeRate >= 0.008) {
    const severity = clamp01(
      (rates.bridgeRate - 0.006) * 60 + bridgeFraction * 0.5
    );
    const involvedIds = villagers
      .filter((villager) => villager.ambition === "claim_bridge")
      .map((villager) => villager.id);
    trends.push({
      kind: "bridge_clique",
      severity: round4(severity),
      involvedIds,
      description:
        "A close circle of bridge-keepers has formed, meeting where the planks cross the brook.",
      spatialNudge:
        "Set a lantern and a bench on the far bank so the crossing welcomes passersby too.",
    });
  }

  // Dawn/dusk split: strongly polarized rhythms on both ends of the day.
  if (n >= 2) {
    const earlyRisers = villagers.filter(
      (villager) => villager.temperament.rhythm <= -0.35
    );
    const nightOwls = villagers.filter(
      (villager) => villager.temperament.rhythm >= 0.35
    );
    const earlyFraction = earlyRisers.length / n;
    const owlFraction = nightOwls.length / n;
    let absRhythm = 0;
    for (const villager of villagers) {
      absRhythm += Math.abs(villager.temperament.rhythm);
    }
    absRhythm /= n;
    if (earlyFraction >= 0.25 && owlFraction >= 0.25) {
      const severity = clamp01(
        Math.min(earlyFraction, owlFraction) * 1.4 + absRhythm * 0.35
      );
      const involvedIds = villagers
        .filter((villager) => Math.abs(villager.temperament.rhythm) >= 0.35)
        .map((villager) => villager.id);
      trends.push({
        kind: "dawn_dusk_split",
        severity: round4(severity),
        involvedIds,
        description:
          "Early risers and night owls pass each other like ships in the square, each keeping their own hours.",
        spatialNudge:
          "Tuck a shared bench at the day's seam — by the bakery at dawn, by the lantern post at dusk.",
      });
    }
  }

  // Quiet commons: generous, social, open-ground living with shared hearths.
  if (
    averages.generosity > 0.2 &&
    averages.sociability > 0.1 &&
    rates.fenceRate < 0.02 &&
    rates.hearthRate + rates.lanternRate > 0.02
  ) {
    const severity = clamp01(
      (averages.generosity - 0.1) * 1.2 +
        averages.sociability * 0.6 +
        (rates.hearthRate + rates.lanternRate) * 4 -
        rates.fenceRate * 10
    );
    const involvedIds = villagers
      .filter(
        (villager) =>
          villager.temperament.generosity >= 0.2 ||
          villager.temperament.sociability >= 0.25
      )
      .map((villager) => villager.id);
    trends.push({
      kind: "quiet_commons",
      severity: round4(severity),
      involvedIds: involvedIds.length > 0 ? involvedIds : villagers.map((v) => v.id),
      description:
        "Shared hearths glow late and the paths stay wide, with lanterns marking a gentle commons.",
      spatialNudge:
        "Keep a small garden or bench near each hearth so quiet neighbors have a place to linger.",
    });
  }

  // Species enclave: species strongly cluster into separate districts with
  // little cross-species mixing between them.
  {
    const speciesTotals = new Map<VillagerSpecies, number>();
    const districtTotals = new Map<VillageDistrict, number>();
    const districtSpeciesCounts = new Map<string, number>();
    for (const villager of villagers) {
      speciesTotals.set(
        villager.species,
        (speciesTotals.get(villager.species) ?? 0) + 1
      );
      districtTotals.set(
        villager.district,
        (districtTotals.get(villager.district) ?? 0) + 1
      );
      const key = `${villager.district}:${villager.species}`;
      districtSpeciesCounts.set(key, (districtSpeciesCounts.get(key) ?? 0) + 1);
    }
    const countIn = (district: VillageDistrict, species: VillagerSpecies) =>
      districtSpeciesCounts.get(`${district}:${species}`) ?? 0;

    let mixing = 0;
    for (const [district, districtTotal] of districtTotals) {
      let sumSquares = 0;
      for (const species of VILLAGER_SPECIES) {
        const count = countIn(district, species);
        if (count > 0) {
          const share = count / districtTotal;
          sumSquares += share * share;
        }
      }
      mixing += (districtTotal / n) * (1 - sumSquares);
    }

    const strongEnclaves = rates.speciesGroups.filter((group) => {
      const memberCount = group.memberIds.length;
      if (memberCount < 2) return false;
      const speciesTotal = speciesTotals.get(group.species) ?? 0;
      if (speciesTotal <= 0) return false;
      const speciesShare = memberCount / speciesTotal;
      if (speciesShare < 0.5) return false;
      if (group.cohesion < 0.5) return false;
      let largestOther = 0;
      for (const species of VILLAGER_SPECIES) {
        if (species === group.species) continue;
        largestOther = Math.max(
          largestOther,
          countIn(group.district, species)
        );
      }
      return memberCount > largestOther;
    });

    const distinctEnclaveSpecies = new Set(
      strongEnclaves.map((group) => group.species)
    );
    if (
      strongEnclaves.length >= 2 &&
      distinctEnclaveSpecies.size >= 2 &&
      mixing <= 0.35
    ) {
      const avgCohesion =
        strongEnclaves.reduce((sum, group) => sum + group.cohesion, 0) /
        strongEnclaves.length;
      const avgSpeciesShare =
        strongEnclaves.reduce(
          (sum, group) =>
            sum +
            group.memberIds.length /
              Math.max(1, speciesTotals.get(group.species) ?? 1),
          0
        ) / strongEnclaves.length;
      const severity = round4(
        clamp01(
          avgCohesion * 0.45 +
            avgSpeciesShare * 0.35 +
            Math.max(0, 0.35 - mixing) * 0.8
        )
      );
      const involvedIds = strongEnclaves.flatMap((group) => group.memberIds);
      const clauses = strongEnclaves.map((group) => {
        const speciesLabel =
          group.species.charAt(0).toUpperCase() + group.species.slice(1);
        return `${speciesLabel} families gather around the ${group.district}`;
      });
      const anchorDistricts = [
        ...new Set(strongEnclaves.map((group) => group.district)),
      ];
      const between =
        anchorDistricts.length >= 2
          ? `the ${anchorDistricts[0]} and the ${anchorDistricts[1]}`
          : `the ${anchorDistricts[0]}`;
      trends.push({
        kind: "species_enclave",
        severity,
        involvedIds,
        description: `${clauses.join(", while ")} — separate species pockets are forming with few paths crossing between them.`,
        spatialNudge: `Place a shared garden or hearth on the path between ${between} so neighbors from each pocket can meet in the middle.`,
      });
    }
  }

  return trends.sort((a, b) => {
    if (b.severity !== a.severity) return b.severity - a.severity;
    return a.kind.localeCompare(b.kind);
  });
};

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/**
 * Compares outcome `b` against outcome `a` (deltas are `b - a`).
 */
export const compareCityOutcomes = (
  a: CitySimulationResult,
  b: CitySimulationResult
): CityComparison => {
  const delta = (key: keyof CityStructureCounts): number =>
    b.structures[key] - a.structures[key];

  const kindsA = new Set(a.trends.map((trend) => trend.kind));
  const kindsB = new Set(b.trends.map((trend) => trend.kind));

  const uniqueTrendsA: PopulationTrendKind[] = [];
  for (const trend of a.trends) {
    if (!kindsB.has(trend.kind) && !uniqueTrendsA.includes(trend.kind)) {
      uniqueTrendsA.push(trend.kind);
    }
  }

  const uniqueTrendsB: PopulationTrendKind[] = [];
  for (const trend of b.trends) {
    if (!kindsA.has(trend.kind) && !uniqueTrendsB.includes(trend.kind)) {
      uniqueTrendsB.push(trend.kind);
    }
  }

  return {
    structureDeltas: {
      markets: delta("markets"),
      fences: delta("fences"),
      gardens: delta("gardens"),
      bridges: delta("bridges"),
      lanternNooks: delta("lanternNooks"),
      watchtowers: delta("watchtowers"),
      sharedHearths: delta("sharedHearths"),
    },
    densityDelta: b.density - a.density,
    opennessDelta: b.openness - a.openness,
    cohesionDelta: b.socialCohesion - a.socialCohesion,
    uniqueTrendsA,
    uniqueTrendsB,
  };
};

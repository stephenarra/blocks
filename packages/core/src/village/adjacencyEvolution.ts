import { parseTileKey } from "./schema";

/**
 * Diegetic adjacency-driven building evolution for the glade.
 *
 * Buildings do not open modal upgrade trees. They evolve from what actually
 * sits beside them on the grid: walls, pines and stone lead toward Safety;
 * lanterns, bridges, open paths, gardens and shared workshops lead toward
 * Becoming. The result is pure and deterministic so the renderer, storybook
 * journal and run balance all read the same fork.
 */

export const EVOLUTION_BRANCHES = ["neutral", "safety", "becoming"] as const;
export type EvolutionBranch = (typeof EVOLUTION_BRANCHES)[number];

export type EvolutionBuildingKind =
  | "hearth"
  | "hall"
  | "bridge"
  | "market"
  | "mill"
  | "tower"
  | "generic";

export interface BuildingEvolution {
  branch: EvolutionBranch;
  formName: string;
  /** Extra hold against the Pale Fog, used by the run balance. */
  fogShieldBonus: number;
  /** Extra pull for Unpainted Strangers and wayside visitors. */
  strangerDrawBonus: number;
  /** Extra warmth and relationship bloom around shared spaces. */
  bondBonus: number;
  /** Short diegetic cue explaining why the building shifted. */
  storyCue: string;
}

export interface GladeBalance {
  safetyScore: number;
  becomingScore: number;
  stance: "safety" | "balanced" | "becoming";
}

export interface BuildingEvolutionNeighborCounts {
  walls: number;
  pines: number;
  stone: number;
  lanterns: number;
  paths: number;
  bridges: number;
  gardens: number;
  water: number;
  shelters: number;
  commons: number;
  open: number;
}

type EvolutionInputRecord = Record<string, unknown>;

export type EvolutionBuildingInput =
  | string
  | ({
      id?: string;
      kind?: string;
      type?: string;
      buildingKind?: string;
      gx?: number;
      gz?: number;
      neighbors?: unknown;
    } & EvolutionInputRecord);

export type EvolutionFogInput =
  | number
  | { intensity?: number; fogIntensity?: number; fogLevel?: number; level?: number }
  | null
  | undefined;

const clamp01 = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
};

const round2 = (value: number): number =>
  Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;

const round3 = (value: number): number =>
  Math.round((Number.isFinite(value) ? value : 0) * 1000) / 1000;

function isRecord(value: unknown): value is EvolutionInputRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toCoord(value: unknown): { gx: number; gz: number } | null {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const gx = finiteNumber(value[0]);
    const gz = finiteNumber(value[1]);
    return gx !== null && gz !== null ? { gx, gz } : null;
  }
  if (typeof value === "string") return parseTileKey(value);
  if (!isRecord(value)) return null;
  const gx = finiteNumber(value.gx) ?? finiteNumber(value.x);
  const gz = finiteNumber(value.gz) ?? finiteNumber(value.z);
  if (gx !== null && gz !== null) return { gx, gz };
  for (const key of ["position", "coord", "at", "cell", "location"]) {
    const nested = toCoord(value[key]);
    if (nested) return nested;
  }
  return null;
}

function normalizeToken(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function buildingGroupOf(building: EvolutionBuildingInput): EvolutionBuildingKind {
  let rawKind = "";
  let id = "";
  if (typeof building === "string") {
    rawKind = building;
  } else if (isRecord(building)) {
    rawKind =
      typeof building.kind === "string"
        ? building.kind
        : typeof building.type === "string"
          ? building.type
          : typeof building.buildingKind === "string"
            ? building.buildingKind
            : "";
    id = typeof building.id === "string" ? building.id : "";
  }
  const token = normalizeToken(rawKind || id);
  if (
    token.includes("bridge") ||
    token.includes("crossing") ||
    token.includes("span") ||
    token.includes("footbridge")
  ) {
    return "bridge";
  }
  if (
    token.includes("town_center") ||
    token.includes("towncentre") ||
    token.includes("townhall") ||
    token.includes("town_hall") ||
    token === "hall"
  ) {
    return "hall";
  }
  if (
    token.includes("cottage") ||
    token.includes("hearth") ||
    token.includes("home") ||
    token.includes("house") ||
    token.includes("dwelling")
  ) {
    return "hearth";
  }
  if (
    token.includes("market") ||
    token.includes("workshop") ||
    token.includes("stall") ||
    token.includes("store") ||
    token.includes("pantry") ||
    token.includes("commons")
  ) {
    return "market";
  }
  if (
    token.includes("mill") ||
    token.includes("watermill") ||
    token.includes("windmill")
  ) {
    return "mill";
  }
  if (
    token.includes("tower") ||
    token.includes("lighthouse") ||
    token.includes("beacon")
  ) {
    return "tower";
  }
  return "generic";
}

const FORM_NAMES: Readonly<
  Record<
    EvolutionBuildingKind,
    Record<EvolutionBranch, string>
  >
> = Object.freeze({
  hearth: {
    neutral: "Hearth Cottage",
    safety: "Shuttered Hearth",
    becoming: "Open Porch",
  },
  hall: {
    neutral: "Town Hall",
    safety: "Walled Hall",
    becoming: "Lantern Hall",
  },
  bridge: {
    neutral: "River Crossing",
    safety: "Gated Crossing",
    becoming: "Lantern-Span",
  },
  market: {
    neutral: "Market Stall",
    safety: "Pantry & Store",
    becoming: "Commons Table",
  },
  mill: {
    neutral: "Mill",
    safety: "Sheltered Mill",
    becoming: "River-Drawn Mill",
  },
  tower: {
    neutral: "Tower",
    safety: "Beacon Keep",
    becoming: "Signal Spire",
  },
  generic: {
    neutral: "Glade Building",
    safety: "Sheltered Building",
    becoming: "Open House",
  },
});

const emptyCounts = (): BuildingEvolutionNeighborCounts => ({
  walls: 0,
  pines: 0,
  stone: 0,
  lanterns: 0,
  paths: 0,
  bridges: 0,
  gardens: 0,
  water: 0,
  shelters: 0,
  commons: 0,
  open: 0,
});

function addCount(
  counts: BuildingEvolutionNeighborCounts,
  key: keyof BuildingEvolutionNeighborCounts,
  amount: number
): void {
  if (!Number.isFinite(amount) || amount <= 0) return;
  counts[key] += amount;
}

function classifyString(
  counts: BuildingEvolutionNeighborCounts,
  value: string,
  amount = 1
): void {
  const token = normalizeToken(value);
  if (!token) return;
  if (
    token.includes("lantern") ||
    token.includes("lamp") ||
    token.includes("light")
  ) {
    addCount(counts, "lanterns", amount);
    return;
  }
  if (
    token.includes("bridge") ||
    token.includes("crossing") ||
    token.includes("span") ||
    token.includes("footbridge")
  ) {
    addCount(counts, "bridges", amount);
    return;
  }
  if (
    token.includes("garden") ||
    token.includes("flower") ||
    token.includes("bloom") ||
    token.includes("flowerbed") ||
    token.includes("flower_bed") ||
    token.includes("bed")
  ) {
    addCount(counts, "gardens", amount);
    return;
  }
  if (
    token.includes("path") ||
    token.includes("road") ||
    token.includes("lane") ||
    token.includes("walk") ||
    token.includes("trail") ||
    token.includes("cobble") ||
    token.includes("dock")
  ) {
    addCount(counts, "paths", amount);
    return;
  }
  if (
    token.includes("wall") ||
    token.includes("fence") ||
    token.includes("palisade") ||
    token.includes("gate")
  ) {
    addCount(counts, "walls", amount);
    return;
  }
  if (
    token.includes("stone") ||
    token.includes("rock") ||
    token.includes("cliff") ||
    token.includes("boulder")
  ) {
    addCount(counts, "stone", amount);
    return;
  }
  if (
    token.includes("pine") ||
    token.includes("tree") ||
    token.includes("forest") ||
    token.includes("grove") ||
    token.includes("wood")
  ) {
    addCount(counts, "pines", amount);
    return;
  }
  if (
    token.includes("water") ||
    token.includes("river") ||
    token.includes("brook") ||
    token.includes("pond") ||
    token.includes("stream") ||
    token.includes("sea")
  ) {
    addCount(counts, "water", amount);
    return;
  }
  if (
    token.includes("market") ||
    token.includes("workshop") ||
    token.includes("mill") ||
    token.includes("tower") ||
    token.includes("store") ||
    token.includes("forge") ||
    token.includes("commons") ||
    token.includes("bench")
  ) {
    addCount(counts, "commons", amount);
    return;
  }
  if (
    token.includes("cottage") ||
    token.includes("hearth") ||
    token.includes("home") ||
    token.includes("house") ||
    token.includes("hall") ||
    token.includes("town_center") ||
    token.includes("townhall") ||
    token.includes("shelter")
  ) {
    addCount(counts, "shelters", amount);
    return;
  }
  if (
    token.includes("open") ||
    token.includes("meadow") ||
    token.includes("field") ||
    token.includes("clearing") ||
    token.includes("fog") ||
    token.includes("mist")
  ) {
    addCount(counts, "open", amount);
  }
}

const SUMMARY_KEYS: Readonly<Record<string, keyof BuildingEvolutionNeighborCounts>> = {
  wall: "walls",
  walls: "walls",
  fence: "walls",
  fences: "walls",
  pine: "pines",
  pines: "pines",
  tree: "pines",
  trees: "pines",
  forest: "pines",
  grove: "pines",
  stone: "stone",
  stones: "stone",
  rock: "stone",
  rocks: "stone",
  cliff: "stone",
  lantern: "lanterns",
  lanterns: "lanterns",
  lamp: "lanterns",
  lamps: "lanterns",
  light: "lanterns",
  lights: "lanterns",
  path: "paths",
  paths: "paths",
  road: "paths",
  roads: "paths",
  lane: "paths",
  lanes: "paths",
  bridge: "bridges",
  bridges: "bridges",
  crossing: "bridges",
  crossings: "bridges",
  garden: "gardens",
  gardens: "gardens",
  flower: "gardens",
  flowers: "gardens",
  flowerbed: "gardens",
  flowerbeds: "gardens",
  flower_bed: "gardens",
  flower_beds: "gardens",
  water: "water",
  waters: "water",
  river: "water",
  brook: "water",
  pond: "water",
  shelter: "shelters",
  shelters: "shelters",
  cottage: "shelters",
  cottages: "shelters",
  hearth: "shelters",
  hearths: "shelters",
  hall: "shelters",
  hall_lee: "shelters",
  shelterBuilding: "shelters",
  shelterBuildingCount: "shelters",
  commons: "commons",
  common: "commons",
  market: "commons",
  markets: "commons",
  workshop: "commons",
  workshops: "commons",
  mill: "commons",
  mills: "commons",
  tower: "commons",
  towers: "commons",
  open: "open",
  openCell: "open",
  openCells: "open",
  meadow: "open",
  meadowCell: "open",
  meadowCells: "open",
  fogEdge: "open",
};

function classifyObject(
  counts: BuildingEvolutionNeighborCounts,
  value: EvolutionInputRecord,
  amount = 1
): void {
  // Summary objects such as `{ walls: 2, lanterns: 1 }`.
  let handledSummary = false;
  for (const [key, mapped] of Object.entries(SUMMARY_KEYS)) {
    if (!(key in value)) continue;
    const entry = value[key];
    if (typeof entry === "number" && Number.isFinite(entry)) {
      addCount(counts, mapped, entry * amount);
      handledSummary = true;
    } else if (entry === true) {
      addCount(counts, mapped, 1 * amount);
      handledSummary = true;
    } else if (Array.isArray(entry)) {
      addCount(counts, mapped, entry.length * amount);
      handledSummary = true;
    }
  }
  if (handledSummary) return;

  if (isRecord(value.tile)) {
    classifyObject(counts, value.tile, amount);
  }
  if (value.building !== undefined) {
    if (typeof value.building === "string") {
      classifyString(counts, value.building, amount);
    } else if (isRecord(value.building)) {
      const buildingKind =
        value.building.kind ??
        value.building.type ??
        value.building.buildingKind ??
        value.building.name;
      if (typeof buildingKind === "string") {
        const token = normalizeToken(buildingKind);
        if (
          token.includes("bridge") ||
          token.includes("crossing")
        ) {
          addCount(counts, "bridges", amount);
        } else if (
          token.includes("market") ||
          token.includes("workshop") ||
          token.includes("mill") ||
          token.includes("tower") ||
          token.includes("store")
        ) {
          addCount(counts, "commons", amount);
        } else if (
          token.includes("cottage") ||
          token.includes("hall") ||
          token.includes("house") ||
          token.includes("hearth")
        ) {
          addCount(counts, "shelters", amount);
        }
      }
      return;
    }
  }

  if (isRecord(value.neighbor)) {
    classifyObject(counts, value.neighbor, amount);
    return;
  }

  let classified = false;
  if (value.hasWall === true) {
    addCount(counts, "walls", amount);
    classified = true;
  }
  if (value.hasPath === true) {
    addCount(counts, "paths", amount);
    classified = true;
  }
  if (value.lantern === true || value.isLantern === true || value.hasLantern === true) {
    addCount(counts, "lanterns", amount);
    classified = true;
  }
  if (value.hasBridge === true || value.bridge === true) {
    addCount(counts, "bridges", amount);
    classified = true;
  }
  if (value.hasGarden === true || value.garden === true) {
    addCount(counts, "gardens", amount);
    classified = true;
  }
  if (value.hasWater === true) {
    addCount(counts, "water", amount);
    classified = true;
  }
  if (value.hasTree === true || value.hasPine === true) {
    addCount(counts, "pines", amount);
    classified = true;
  }
  if (value.hasStone === true) {
    addCount(counts, "stone", amount);
    classified = true;
  }

  const terrain = normalizeToken(value.terrain);
  if (terrain === "water") {
    addCount(counts, "water", amount);
    classified = true;
  }
  const foliage = normalizeToken(value.foliage);
  if (foliage === "trees" || foliage === "tree") {
    addCount(counts, "pines", amount);
    classified = true;
  } else if (foliage === "flowers" || foliage === "flower") {
    addCount(counts, "gardens", amount);
    classified = true;
  }
  if (
    terrain === "water" &&
    (value.hasPath === true || value.path === true || value.bridge === true)
  ) {
    addCount(counts, "bridges", amount);
  }

  const source = normalizeToken(value.source);
  if (source.includes("lantern")) {
    addCount(counts, "lanterns", amount);
    classified = true;
  } else if (source.includes("bridge")) {
    addCount(counts, "lanterns", amount);
    classified = true;
  }

  for (const key of [
    "kind",
    "type",
    "feature",
    "neighborKind",
    "name",
    "label",
  ] as const) {
    const raw = value[key];
    if (typeof raw !== "string") continue;
    const token = normalizeToken(raw);
    if (
      token === "" ||
      token === "neighbor" ||
      token === "neighbour" ||
      token === "tile" ||
      token === "adjacent" ||
      token === "cell" ||
      token === "building"
    ) {
      continue;
    }
    // If the object also had a `building` field, it was handled above.
    if (token === "building" && key === "kind" && value.building !== undefined) {
      continue;
    }
    // When a building kind was carried in `kind` with a nested building, avoid
    // double counting the outer label.
    if (key === "kind" && value.hasWall !== true && value.hasPath !== true) {
      const before =
        counts.shelters + counts.commons + counts.bridges + counts.lanterns;
      classifyString(counts, raw, amount);
      const after =
        counts.shelters + counts.commons + counts.bridges + counts.lanterns;
      if (after !== before) {
        classified = true;
        break;
      }
    } else {
      classifyString(counts, raw, amount);
      classified = true;
      break;
    }
  }
  void classified;
}

function classifyNeighborValue(
  counts: BuildingEvolutionNeighborCounts,
  value: unknown
): void {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    classifyString(counts, value);
    return;
  }
  if (typeof value === "number") return;
  if (Array.isArray(value)) {
    for (const item of value) classifyNeighborValue(counts, item);
    return;
  }
  if (!isRecord(value)) return;

  // Collections of adjacent descriptors.
  for (const key of ["adjacent", "neighbors", "neighbours"] as const) {
    if (key in value && Array.isArray(value[key])) {
      for (const item of value[key] as unknown[]) {
        classifyNeighborValue(counts, item);
      }
      return;
    }
  }

  // A compact feature bag with arrays, e.g. `{ lanterns: [...], paths: [...] }`.
  let handledCollection = false;
  for (const [key, mapped] of Object.entries(SUMMARY_KEYS)) {
    if (!(key in value)) continue;
    const entry = value[key];
    if (Array.isArray(entry)) {
      addCount(counts, mapped, entry.length);
      handledCollection = true;
    }
  }
  if (handledCollection) return;

  classifyObject(counts, value);
}

function buildingAtWorldCoord(
  world: EvolutionInputRecord,
  coord: { gx: number; gz: number }
): EvolutionInputRecord | null {
  if (!isRecord(world.buildings)) return null;
  for (const building of Object.values(world.buildings)) {
    if (!isRecord(building)) continue;
    if (building.gx === coord.gx && building.gz === coord.gz) return building;
  }
  return null;
}

const WORLD_SURROUNDING_OFFSETS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 1, dz: 1 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 1 },
  { dx: -1, dz: 0 },
  { dx: -1, dz: -1 },
];

function collectWorldNeighborCounts(
  world: EvolutionInputRecord,
  coord: { gx: number; gz: number }
): BuildingEvolutionNeighborCounts {
  const counts = emptyCounts();
  const tiles = isRecord(world.tiles) ? world.tiles : {};
  const buildings = isRecord(world.buildings) ? world.buildings : {};
  const width = finiteNumber(world.width) ?? 20;
  const height = finiteNumber(world.height) ?? 20;

  for (const offset of WORLD_SURROUNDING_OFFSETS) {
    const nx = coord.gx + offset.dx;
    const nz = coord.gz + offset.dz;
    if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
    const key = `${nx},${nz}`;
    const tile = tiles[key];
    if (isRecord(tile)) {
      classifyObject(counts, tile);
    }
    const neighborBuilding = buildingAtWorldCoord(world, { gx: nx, gz: nz });
    if (neighborBuilding) {
      const buildingKind =
        neighborBuilding.kind ??
        neighborBuilding.type ??
        neighborBuilding.buildingKind;
      if (typeof buildingKind === "string") {
        const token = normalizeToken(buildingKind);
        if (token.includes("bridge") || token.includes("crossing")) {
          addCount(counts, "bridges", 1);
        } else if (
          token.includes("market") ||
          token.includes("workshop") ||
          token.includes("mill") ||
          token.includes("tower") ||
          token.includes("store")
        ) {
          addCount(counts, "commons", 1);
        } else if (
          token.includes("cottage") ||
          token.includes("hall") ||
          token.includes("house") ||
          token.includes("hearth") ||
          token.includes("town_center")
        ) {
          addCount(counts, "shelters", 1);
        }
      }
    }
  }

  // Derived lantern spots in a preview/world object also count if adjacent.
  if (Array.isArray(world.heldLanternSpots)) {
    for (const spot of world.heldLanternSpots) {
      if (!isRecord(spot)) continue;
      const sx = finiteNumber(spot.gx);
      const sz = finiteNumber(spot.gz);
      if (sx === null || sz === null) continue;
      const adjacent =
        Math.max(Math.abs(sx - coord.gx), Math.abs(sz - coord.gz)) <= 1;
      if (adjacent && spot.kind !== "hearth") addCount(counts, "lanterns", 1);
    }
  }
  void buildings;
  return counts;
}

function collectNeighborCounts(
  building: EvolutionBuildingInput,
  neighbors: unknown
): BuildingEvolutionNeighborCounts {
  // A building descriptor may carry its own `neighbors` hint.
  if (neighbors === undefined && isRecord(building) && building.neighbors !== undefined) {
    return collectNeighborCounts(building, building.neighbors);
  }
  if (neighbors === undefined || neighbors === null) return emptyCounts();

  // World-backed call: derive the eight surrounding cells from the grid.
  if (
    isRecord(neighbors) &&
    isRecord(neighbors.tiles) &&
    isRecord(neighbors.buildings)
  ) {
    const coord = toCoord(building);
    if (!coord) return emptyCounts();
    return collectWorldNeighborCounts(neighbors, coord);
  }

  const counts = emptyCounts();
  classifyNeighborValue(counts, neighbors);
  return counts;
}

function normalizeFogLevel(fogLevel: EvolutionFogInput | unknown): number {
  const direct = finiteNumber(fogLevel);
  if (direct !== null) return clamp01(direct);
  if (isRecord(fogLevel)) {
    const nested =
      finiteNumber(fogLevel.intensity) ??
      finiteNumber(fogLevel.fogIntensity) ??
      finiteNumber(fogLevel.fogLevel) ??
      finiteNumber(fogLevel.level);
    if (nested !== null) return clamp01(nested);
  }
  return 0;
}

const BRANCH_MARGIN = 0.35;

/**
 * Resolves a building's diegetic fork from adjacent grid features and the
 * Pale Fog level. Pure: the same building, neighbors and fog always produce
 * the same branch, form, balance modifiers and story cue.
 */
export function resolveBuildingEvolution(
  building: EvolutionBuildingInput,
  neighbors?: unknown,
  fogLevel?: EvolutionFogInput
): BuildingEvolution {
  const group = buildingGroupOf(building);
  const counts = collectNeighborCounts(building, neighbors);
  const fog = normalizeFogLevel(fogLevel);

  const safetyAdjacency =
    counts.walls * 1.8 +
    counts.pines * 1.2 +
    counts.stone * 1.6 +
    counts.shelters * 0.9;
  const becomingAdjacency =
    counts.lanterns * 1.8 +
    counts.bridges * 1.5 +
    counts.paths * 0.8 +
    counts.gardens * 1.1 +
    counts.commons * 0.9 +
    counts.open * 0.3;

  const safetyMomentum =
    safetyAdjacency + (safetyAdjacency > 0 ? fog * 0.45 : 0);
  const becomingMomentum =
    becomingAdjacency +
    (becomingAdjacency > 0 && counts.lanterns > 0 ? 0.15 : 0);

  let branch: EvolutionBranch = "neutral";
  if (safetyAdjacency === 0 && becomingAdjacency === 0) {
    branch = "neutral";
  } else if (safetyMomentum - becomingMomentum > BRANCH_MARGIN) {
    branch = "safety";
  } else if (becomingMomentum - safetyMomentum > BRANCH_MARGIN) {
    branch = "becoming";
  }

  let fogShieldBonus: number;
  let strangerDrawBonus: number;
  let bondBonus: number;
  let storyCue: string;

  if (branch === "safety") {
    fogShieldBonus = round2(
      1.5 +
        fog * 1.5 +
        counts.walls * 0.2 +
        counts.pines * 0.15 +
        counts.stone * 0.25 +
        counts.shelters * 0.1
    );
    strangerDrawBonus = 0;
    bondBonus = round2(
      0.25 +
        counts.shelters * 0.12 +
        counts.walls * 0.03 +
        counts.pines * 0.03
    );
    if (
      (counts.walls > 0 || counts.stone > 0) &&
      counts.pines > 0
    ) {
      storyCue = "Sheltered by stone and pine";
    } else if (counts.stone > 0) {
      storyCue = "Stone shoulders turn the wind away";
    } else if (counts.pines > 0) {
      storyCue = "Tucked beneath sheltering pine boughs";
    } else if (counts.walls > 0) {
      storyCue = "A wall keeps the weather out";
    } else if (counts.shelters > 0) {
      storyCue = "Warm walls crowd close around the door";
    } else {
      storyCue = "Hunkered down against the fog";
    }
  } else if (branch === "becoming") {
    fogShieldBonus = round2(
      Math.max(
        0.1,
        0.4 -
          fog * 0.15 +
          counts.lanterns * 0.08 +
          counts.bridges * 0.06 +
          counts.shelters * 0.02
      )
    );
    strangerDrawBonus = round2(
      1.5 +
        counts.lanterns * 0.35 +
        counts.bridges * 0.3 +
        counts.paths * 0.12 +
        counts.commons * 0.2 +
        (1 - fog) * 0.2
    );
    bondBonus = round2(
      1.4 +
        counts.commons * 0.2 +
        counts.gardens * 0.12 +
        counts.paths * 0.06 +
        counts.lanterns * 0.1 +
        counts.bridges * 0.1
    );
    if (counts.lanterns > 0) {
      storyCue = "Lit by a wayside lantern";
    } else if (counts.bridges > 0) {
      storyCue = "A crossing carries colour across the river";
    } else if (counts.gardens > 0) {
      storyCue = "Flowers spill toward the open lane";
    } else if (counts.commons > 0) {
      storyCue = "A shared table faces the road";
    } else if (counts.paths > 0) {
      storyCue = "An open lane invites the neighbours in";
    } else {
      storyCue = "Open to the lane and the wider world";
    }
  } else {
    fogShieldBonus = round2(
      0.75 + fog * 0.5 + Math.min(0.4, safetyAdjacency * 0.05)
    );
    strangerDrawBonus = round2(
      0.25 +
        Math.min(0.4, becomingAdjacency * 0.05) +
        counts.lanterns * 0.08 +
        counts.bridges * 0.05
    );
    bondBonus = round2(
      0.4 + Math.min(0.35, (safetyAdjacency + becomingAdjacency) * 0.04)
    );
    if (counts.walls > 0 || counts.lanterns > 0 || counts.stone > 0) {
      storyCue = "Wall and lantern balance each other";
    } else if (counts.paths > 0 || counts.gardens > 0 || counts.commons > 0) {
      storyCue = "The lane and quiet shelter hold even";
    } else {
      storyCue = "Quiet ground waits for what the neighbour builds";
    }
  }

  return {
    branch,
    formName: FORM_NAMES[group][branch],
    fogShieldBonus: round2(fogShieldBonus),
    strangerDrawBonus: round2(strangerDrawBonus),
    bondBonus: round2(bondBonus),
    storyCue,
  };
}

function evolutionArray(input: unknown): unknown[] {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  if (isRecord(input)) {
    if ("branch" in input || "formName" in input) return [input];
    if (Array.isArray(input.evolutions)) return input.evolutions;
    return Object.values(input);
  }
  return [];
}

/**
 * Sums resolved building evolutions into the glade's Safety vs. Becoming arc.
 * Empty or evenly matched evolutions read as balanced.
 */
export function computeGladeBalance(evolutions: unknown): GladeBalance {
  let safetyScore = 0;
  let becomingScore = 0;
  for (const raw of evolutionArray(evolutions)) {
    if (!isRecord(raw)) continue;
    const branchRaw = normalizeToken(raw.branch);
    const branch: EvolutionBranch =
      branchRaw === "safety" || branchRaw === "becoming" || branchRaw === "neutral"
        ? branchRaw
        : "neutral";
    const fogShield = Math.max(0, finiteNumber(raw.fogShieldBonus) ?? 0);
    const strangerDraw = Math.max(0, finiteNumber(raw.strangerDrawBonus) ?? 0);
    const bond = Math.max(0, finiteNumber(raw.bondBonus) ?? 0);
    if (branch === "safety") {
      safetyScore += 1 + fogShield * 0.5 + bond * 0.2;
    } else if (branch === "becoming") {
      becomingScore += 1 + strangerDraw * 0.5 + bond * 0.2;
    } else {
      safetyScore += 0.5 + fogShield * 0.25;
      becomingScore += 0.5 + strangerDraw * 0.25;
    }
  }
  safetyScore = round3(safetyScore);
  becomingScore = round3(becomingScore);
  const stance: GladeBalance["stance"] =
    safetyScore - becomingScore >= 0.75
      ? "safety"
      : becomingScore - safetyScore >= 0.75
        ? "becoming"
        : "balanced";
  return {
    safetyScore,
    becomingScore,
    stance,
  };
}

import {
  resolveCharacterExpression,
  VILLAGE_CHARACTER_IDS,
  type CharacterExpression,
} from "./characterRegistry";
import { evaluatePaleFog, hasBrookBridgeCrossing } from "./paleFog";
import { parseTileKey, type GridCoord, type VillageWorld } from "./schema";
import type { PigmentState } from "./pigmentRules";

/**
 * Autonomous character intents for the living storybook glade.
 *
 * Every cast member runs a pure, deterministic daily intent loop read from the
 * real grid: nearby hearths, porches, workshops, lanterns, bridges, paths,
 * gardens, the Pale Fog, and the other characters' positions. No click or
 * modal is required for the story to move; the scene itself supplies the beat,
 * the target kind, an expression the existing face atlas can draw, and an
 * urgency for the portrait rail.
 */

export const CHARACTER_INTENT_IDS = [
  "tend_hearth",
  "drift_to_bridge",
  "weave_porch",
  "avoid_rival",
  "pace_fog_edge",
  "seek_lantern",
  "gather_shared",
  "fetch_kin",
  "tend_garden",
  "tinker_workshop",
] as const;
export type CharacterIntentId = (typeof CHARACTER_INTENT_IDS)[number];

export const INTENT_TARGET_KINDS = [
  "hearth",
  "bridge",
  "fog_edge",
  "workshop",
  "lantern",
  "companion",
  "porch",
] as const;
export type IntentTargetKind = (typeof INTENT_TARGET_KINDS)[number];

export interface CharacterIntentDefinition {
  id: CharacterIntentId;
  label: string;
  targetKind: IntentTargetKind;
}

export const CHARACTER_INTENT_DEFINITIONS: Readonly<
  Record<CharacterIntentId, CharacterIntentDefinition>
> = Object.freeze({
  tend_hearth: {
    id: "tend_hearth",
    label: "Tend the hearth",
    targetKind: "hearth",
  },
  drift_to_bridge: {
    id: "drift_to_bridge",
    label: "Drift to the bridge",
    targetKind: "bridge",
  },
  weave_porch: {
    id: "weave_porch",
    label: "Mend on the porch",
    targetKind: "porch",
  },
  avoid_rival: {
    id: "avoid_rival",
    label: "Keep clear of a rival",
    targetKind: "porch",
  },
  pace_fog_edge: {
    id: "pace_fog_edge",
    label: "Pace the fog edge",
    targetKind: "fog_edge",
  },
  seek_lantern: {
    id: "seek_lantern",
    label: "Seek a lantern",
    targetKind: "lantern",
  },
  gather_shared: {
    id: "gather_shared",
    label: "Gather in shared company",
    targetKind: "companion",
  },
  fetch_kin: {
    id: "fetch_kin",
    label: "Fetch kin or a neighbour",
    targetKind: "companion",
  },
  tend_garden: {
    id: "tend_garden",
    label: "Tend the garden",
    targetKind: "porch",
  },
  tinker_workshop: {
    id: "tinker_workshop",
    label: "Tinker at the workshop",
    targetKind: "workshop",
  },
});

/** Locked seven-character saga cast from docs/village/STORY.md. */
export const FAMILY_CAST_IDS = VILLAGE_CHARACTER_IDS;
export type FamilyCastId = (typeof FAMILY_CAST_IDS)[number];

/** Backward-compatible alias for the locked cast id tuple. */
export const NEW_CAST_CHARACTER_IDS = VILLAGE_CHARACTER_IDS;
export type NewCastCharacterId = (typeof NEW_CAST_CHARACTER_IDS)[number];

/** The Bramwell Hares and River Otters start discovered every run. */
export const HEARTH_FAMILY_IDS = [
  "oren",
  "clara",
  "finch",
  "pip",
  "milo",
  "wren",
] as const;
export type HearthFamilyId = (typeof HEARTH_FAMILY_IDS)[number];

/** Rook, the Unpainted Stranger, begins as sepia ink until bridge or lantern. */
export const UNPAINTED_STRANGER_IDS = ["rook"] as const;
export type UnpaintedStrangerId = (typeof UNPAINTED_STRANGER_IDS)[number];

export const CHARACTER_PROFILE_IDS = NEW_CAST_CHARACTER_IDS;
export type CharacterProfileId = (typeof CHARACTER_PROFILE_IDS)[number];

type IntentArchetype =
  | "hearth_father"
  | "sharp_hearth"
  | "weaver"
  | "stranger_scout"
  | "tinker"
  | "captain"
  | "messenger";

export interface CharacterIntentProfile {
  id: CharacterProfileId;
  name: string;
  species: string;
  role: string;
  archetype: IntentArchetype;
  hearthFamily: boolean;
  discoveredByDefault: boolean;
  defaultIntent: CharacterIntentId;
  companionIds: readonly CharacterProfileId[];
  rivalIds: readonly CharacterProfileId[];
  aliases: readonly string[];
}

export type CharacterIdentity =
  | CharacterProfileId
  | NewCastCharacterId
  | string;

const PROFILE_DEFINITIONS: readonly CharacterIntentProfile[] = [
  {
    id: "oren",
    name: "Oren",
    species: "hare",
    role: "Bramwell elder & keeper of the valley map",
    archetype: "hearth_father",
    hearthFamily: true,
    discoveredByDefault: true,
    defaultIntent: "tend_hearth",
    companionIds: ["clara", "finch", "pip"],
    rivalIds: ["rook"],
    aliases: ["oren hare", "elder", "valley map", "badger"],
  },
  {
    id: "clara",
    name: "Clara",
    species: "hare",
    role: "Bramwell parent, hearth-builder & protector",
    archetype: "hearth_father",
    hearthFamily: true,
    discoveredByDefault: true,
    defaultIntent: "tend_hearth",
    companionIds: ["oren", "finch", "pip"],
    rivalIds: [],
    aliases: ["clara hare", "parent", "mother", "hearth-builder"],
  },
  {
    id: "finch",
    name: "Finch",
    species: "hare",
    role: "Restless Bramwell teen & bridge-watcher",
    archetype: "sharp_hearth",
    hearthFamily: true,
    discoveredByDefault: true,
    defaultIntent: "gather_shared",
    companionIds: ["clara", "oren", "pip", "wren"],
    rivalIds: [],
    aliases: ["finch hare", "teen", "rabbit", "madder scarf", "bridge-watcher"],
  },
  {
    id: "pip",
    name: "Pip",
    species: "hare",
    role: "Fearless Bramwell child who trusts Rook",
    archetype: "messenger",
    hearthFamily: true,
    discoveredByDefault: true,
    defaultIntent: "gather_shared",
    companionIds: ["oren", "clara", "finch", "rook"],
    rivalIds: [],
    aliases: ["pip hare", "child", "oversized hat"],
  },
  {
    id: "milo",
    name: "Milo",
    species: "otter",
    role: "Older river otter & reader of faded outlines",
    archetype: "tinker",
    hearthFamily: true,
    discoveredByDefault: true,
    defaultIntent: "tend_hearth",
    companionIds: ["wren", "oren"],
    rivalIds: [],
    aliases: ["milo otter", "older otter", "hedgehog", "pentimento reader"],
  },
  {
    id: "wren",
    name: "Wren",
    species: "otter",
    role: "Playful younger otter who races along the reeds",
    archetype: "messenger",
    hearthFamily: true,
    discoveredByDefault: true,
    defaultIntent: "fetch_kin",
    companionIds: ["milo", "finch"],
    rivalIds: [],
    aliases: ["wren otter", "younger otter", "reeds racer"],
  },
  {
    id: "rook",
    name: "Rook",
    species: "fox",
    role: "Solitary mist-touched fox scout in the sepia ink",
    archetype: "stranger_scout",
    hearthFamily: false,
    discoveredByDefault: false,
    defaultIntent: "pace_fog_edge",
    companionIds: ["pip", "oren"],
    rivalIds: [],
    aliases: ["rook fox", "fox", "lone fox", "otter", "lantern hook"],
  },
];

const PROFILE_BY_KEY: ReadonlyMap<string, CharacterIntentProfile> = (() => {
  const map = new Map<string, CharacterIntentProfile>();
  for (const profile of PROFILE_DEFINITIONS) {
    map.set(profile.id, profile);
    map.set(normalizeKey(profile.name), profile);
    for (const alias of profile.aliases) {
      map.set(normalizeKey(alias), profile);
    }
  }
  return map;
})();

export const CHARACTER_INTENT_PROFILES: Readonly<
  Record<CharacterProfileId, CharacterIntentProfile>
> = Object.freeze(
  Object.fromEntries(
    PROFILE_DEFINITIONS.map((profile) => [profile.id, profile])
  ) as Record<CharacterProfileId, CharacterIntentProfile>
);

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

/** Resolve a cast id, saved legacy id, species nickname, or display name. */
export function getCharacterIntentProfile(
  identity: unknown
): CharacterIntentProfile {
  const raw =
    typeof identity === "string"
      ? identity
      : identity && typeof identity === "object"
        ? (identity as Record<string, unknown>).id ??
          (identity as Record<string, unknown>).characterId ??
          (identity as Record<string, unknown>).personId ??
          (identity as Record<string, unknown>).name ??
          (identity as Record<string, unknown>).profileId
        : undefined;
  if (typeof raw === "string") {
    const found = PROFILE_BY_KEY.get(normalizeKey(raw));
    if (found) return found;
    const slug = raw.trim().toLowerCase();
    if (slug) {
      return {
        id: raw as CharacterProfileId,
        name: slug.charAt(0).toUpperCase() + slug.slice(1),
        species: "neighbour",
        role: "Neighbour of the glade",
        archetype: "hearth_father",
        hearthFamily: true,
        discoveredByDefault: true,
        defaultIntent: "tend_hearth",
        companionIds: [],
        rivalIds: [],
        aliases: [slug],
      };
    }
  }
  return CHARACTER_INTENT_PROFILES.oren;
}

function isProfileId(value: string): value is CharacterProfileId {
  return Object.prototype.hasOwnProperty.call(
    CHARACTER_INTENT_PROFILES,
    value
  );
}

function canonicalProfileId(identity: unknown): CharacterProfileId | null {
  if (typeof identity === "string") {
    const raw = identity.trim().toLowerCase();
    if (isProfileId(raw)) return raw;
    const profile = PROFILE_BY_KEY.get(normalizeKey(identity));
    return profile?.id ?? null;
  }
  if (identity && typeof identity === "object") {
    const record = identity as Record<string, unknown>;
    const raw =
      record.id ??
      record.characterId ??
      record.personId ??
      record.profileId ??
      record.name;
    if (typeof raw === "string") return canonicalProfileId(raw);
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Input & scene normalization                                                */
/* -------------------------------------------------------------------------- */

export type CharacterPositionInput =
  | GridCoord
  | { x: number; z: number }
  | readonly [number, number]
  | { position?: unknown; coord?: unknown; cell?: unknown; location?: unknown };

export interface CharacterIntentInput {
  characterId?: CharacterIdentity;
  id?: CharacterIdentity;
  character?: CharacterIdentity | Record<string, unknown>;
  personId?: CharacterIdentity;
  castId?: CharacterIdentity;
  profileId?: string;
  name?: string;
  world?: VillageWorld;
  position?: CharacterPositionInput;
  pos?: CharacterPositionInput;
  at?: CharacterPositionInput;
  cell?: CharacterPositionInput;
  coord?: CharacterPositionInput;
  fogLevel?: number | { intensity?: number } | null;
  fogIntensity?: number | { intensity?: number } | null;
  paleFog?: number | { intensity?: number } | null;
  paleFogIntensity?: number | { intensity?: number } | null;
  fog?: number | { intensity?: number } | null;
  discovered?: boolean;
  spotted?: boolean;
  colored?: boolean;
  inkOnly?: boolean;
  previousIntent?: CharacterIntentId | CharacterIntentState | string | null;
  previous?: CharacterIntentId | CharacterIntentState | string | null;
  prior?: CharacterIntentId | CharacterIntentState | string | null;
  previousState?: CharacterIntentState | null;
  characters?: unknown;
  others?: unknown;
  cast?: unknown;
  neighbors?: unknown;
  positions?: unknown;
  rival?: unknown;
  rivalId?: unknown;
  rivals?: unknown;
  rivalPosition?: CharacterPositionInput;
  rivalNear?: boolean;
  nearRival?: boolean;
  companion?: unknown;
  companionId?: unknown;
  companionPosition?: CharacterPositionInput;
  nearCompanion?: boolean;
  companionNear?: boolean;
  lanterns?: unknown;
  lantern?: unknown;
  paths?: unknown;
  path?: unknown;
  gardens?: unknown;
  garden?: unknown;
  bridges?: unknown;
  bridge?: unknown;
  hearths?: unknown;
  hearth?: unknown;
  porches?: unknown;
  porch?: unknown;
  workshops?: unknown;
  workshop?: unknown;
  walls?: unknown;
  wall?: unknown;
  features?: unknown;
  buildings?: unknown;
  painted?: unknown;
  paint?: unknown;
  event?: unknown;
  trigger?: unknown;
  change?: unknown;
  lastAction?: unknown;
  nearLantern?: boolean;
  nearBridge?: boolean;
  nearGarden?: boolean;
  nearPath?: boolean;
  nearWorkshop?: boolean;
  nearHearth?: boolean;
  nearPorch?: boolean;
  nearFog?: boolean;
  fogNearby?: boolean;
  atFogEdge?: boolean;
  radius?: number;
  nearbyRadius?: number;
  [key: string]: unknown;
}

interface NormalizedTrigger {
  kind:
    | "lantern"
    | "bridge"
    | "garden"
    | "path"
    | "building"
    | "wall"
    | "fog_edge"
    | "hearth"
    | "porch"
    | "workshop";
  buildingKind?: string;
  coord: GridCoord | null;
}

export interface CharacterIntentState {
  characterId: CharacterProfileId;
  characterName: string;
  intent: CharacterIntentId;
  intentId: CharacterIntentId;
  beat: string;
  storyBeat: string;
  intentBeat: string;
  targetKind: IntentTargetKind;
  target: GridCoord | null;
  mood: CharacterExpression;
  urgency: number;
  discovered: boolean;
  changed: boolean;
  previousIntent: CharacterIntentId | null;
  reaction: string;
  reactionBeat: string;
  trigger: NormalizedTrigger | null;
  position: GridCoord;
}

export interface CharacterIntentOptions {
  previousIntent?: CharacterIntentId | CharacterIntentState | string | null;
  previousState?: CharacterIntentState | null;
  trigger?: unknown;
  [key: string]: unknown;
}

interface SceneData {
  lanterns: GridCoord[];
  bridges: GridCoord[];
  paths: GridCoord[];
  gardens: GridCoord[];
  hearths: GridCoord[];
  porches: GridCoord[];
  workshops: GridCoord[];
  walls: GridCoord[];
  waters: GridCoord[];
  fading: GridCoord[];
  buildingKinds: string[];
  fogIntensity: number | null;
  hasBridgeCrossing: boolean;
}

const emptyScene = (): SceneData => ({
  lanterns: [],
  bridges: [],
  paths: [],
  gardens: [],
  hearths: [],
  porches: [],
  workshops: [],
  walls: [],
  waters: [],
  fading: [],
  buildingKinds: [],
  fogIntensity: null,
  hasBridgeCrossing: false,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isWorldLike(value: unknown): value is VillageWorld {
  if (!isRecord(value)) return false;
  return (
    isRecord(value.tiles) &&
    isRecord(value.buildings) &&
    typeof value.width === "number" &&
    typeof value.height === "number"
  );
}

function isWorldContainer(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isRecord(value.tiles) || isRecord(value.buildings);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toCoord(value: unknown): GridCoord | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    if (value.length >= 2) {
      const gx = finiteNumber(value[0]);
      const gz = finiteNumber(value[1]);
      if (gx !== null && gz !== null) return { gx, gz };
    }
    return null;
  }
  if (typeof value === "string") {
    const parsed = parseTileKey(value);
    return parsed;
  }
  if (!isRecord(value)) return null;
  const gx =
    finiteNumber(value.gx) ??
    finiteNumber(value.x) ??
    finiteNumber((value as Record<string, unknown>).gridX);
  const gz =
    finiteNumber(value.gz) ??
    finiteNumber(value.z) ??
    finiteNumber((value as Record<string, unknown>).gridZ);
  if (gx !== null && gz !== null) return { gx, gz };
  for (const key of ["position", "pos", "coord", "at", "cell", "location"]) {
    if (key in value) {
      const nested = toCoord(value[key]);
      if (nested) return nested;
    }
  }
  return null;
}

function collectCoords(value: unknown): GridCoord[] {
  if (!value) return [];
  const direct = toCoord(value);
  if (direct) return [direct];
  if (Array.isArray(value)) {
    const out: GridCoord[] = [];
    for (const item of value) {
      out.push(...collectCoords(item));
    }
    return out;
  }
  if (isRecord(value)) {
    if ("cells" in value) return collectCoords(value.cells);
    if ("coords" in value) return collectCoords(value.coords);
    const out: GridCoord[] = [];
    for (const item of Object.values(value)) {
      if (item && (typeof item === "object" || typeof item === "string")) {
        out.push(...collectCoords(item));
      }
    }
    return out;
  }
  return [];
}

function distance(a: GridCoord, b: GridCoord): number {
  return Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function normalizeKindToken(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function classifyBuildingKind(kind: string): {
  hearth: boolean;
  porch: boolean;
  workshop: boolean;
  bridge: boolean;
} {
  const token = normalizeKindToken(kind);
  return {
    hearth:
      token.includes("hearth") ||
      token === "town_center" ||
      token === "hall" ||
      token === "home" ||
      token === "house",
    porch:
      token === "cottage" ||
      token.includes("porch") ||
      token.includes("hearth") ||
      token === "home" ||
      token === "house" ||
      token === "town_center" ||
      token === "hall",
    workshop:
      token.includes("market") ||
      token.includes("workshop") ||
      token.includes("mill") ||
      token.includes("tower") ||
      token.includes("forge") ||
      token.includes("store") ||
      token.includes("pantry"),
    bridge: token.includes("bridge") || token.includes("crossing"),
  };
}

function addBuildingToScene(
  scene: SceneData,
  kind: string,
  coord: GridCoord
): void {
  const classes = classifyBuildingKind(kind);
  if (classes.hearth) scene.hearths.push(coord);
  if (classes.porch) scene.porches.push(coord);
  if (classes.workshop) scene.workshops.push(coord);
  if (classes.bridge) {
    scene.bridges.push(coord);
  }
  scene.buildingKinds.push(normalizeKindToken(kind));
}

function extractFogOverride(input: CharacterIntentInput): number | null {
  for (const key of [
    "fogLevel",
    "fogIntensity",
    "paleFog",
    "paleFogIntensity",
    "fog",
  ] as const) {
    const raw = input[key];
    const direct = finiteNumber(raw);
    if (direct !== null) return clamp01(direct);
    if (isRecord(raw)) {
      const record = raw as Record<string, unknown>;
      const nested =
        finiteNumber(record.intensity) ??
        finiteNumber(record.fogIntensity) ??
        finiteNumber(record.fogLevel) ??
        finiteNumber(record.level);
      if (nested !== null) return clamp01(nested);
    }
  }
  return null;
}

function collectWorldScene(world: unknown): SceneData {
  const scene = emptyScene();
  if (!isRecord(world)) return scene;

  const tiles = world.tiles;
  if (isRecord(tiles)) {
    for (const [key, rawTile] of Object.entries(tiles)) {
      const coord = parseTileKey(key) ?? toCoord(key);
      if (!coord || !isRecord(rawTile)) continue;
      const terrain = normalizeKindToken(rawTile.terrain);
      const hasPath = rawTile.hasPath === true;
      const hasWall = rawTile.hasWall === true;
      const foliage = normalizeKindToken(rawTile.foliage);
      if (terrain === "water") scene.waters.push(coord);
      if (hasPath) scene.paths.push(coord);
      if (terrain === "water" && hasPath) scene.bridges.push(coord);
      if (hasWall) scene.walls.push(coord);
      if (foliage === "flowers") scene.gardens.push(coord);
    }
  }

  const buildings = world.buildings;
  if (isRecord(buildings)) {
    for (const rawBuilding of Object.values(buildings)) {
      if (!isRecord(rawBuilding)) continue;
      const coord = toCoord(rawBuilding);
      if (!coord) continue;
      const kind =
        typeof rawBuilding.kind === "string"
          ? rawBuilding.kind
          : typeof rawBuilding.type === "string"
            ? rawBuilding.type
            : "building";
      addBuildingToScene(scene, kind, coord);
    }
  }

  // Optional synthetic/world-level feature lists are honoured if a preview
  // scene supplies them without a full tile record.
  for (const [key, kind] of [
    ["lanterns", "lantern"],
    ["bridges", "bridge"],
    ["paths", "path"],
    ["gardens", "garden"],
    ["hearths", "hearth"],
    ["porches", "porch"],
    ["workshops", "workshop"],
    ["walls", "wall"],
  ] as const) {
    if (!(key in world)) continue;
    const coords = collectCoords(world[key]);
    for (const coord of coords) pushFeature(scene, kind, coord);
  }

  let fullWorld: VillageWorld | null = null;
  try {
    if (isWorldLike(world)) fullWorld = world;
  } catch {
    fullWorld = null;
  }
  if (fullWorld) {
    try {
      const reading = evaluatePaleFog(fullWorld);
      scene.fogIntensity = clamp01(reading.intensity);
      scene.hasBridgeCrossing = reading.reconciledBridge;
      for (const spot of reading.heldLanternSpots) {
        const coordinate = { gx: spot.gx, gz: spot.gz };
        if (spot.kind === "bridge") {
          scene.bridges.push(coordinate);
        } else if (spot.kind === "hub") {
          const here = Object.values(fullWorld.buildings).find(
            (building) =>
              building.gx === spot.gx && building.gz === spot.gz
          );
          // A cottage's lit doorway is already read as a porch; keep
          // lantern-seeking for wayside/market/workshop lights and bridges.
          if (here && here.kind !== "cottage") {
            scene.lanterns.push(coordinate);
          }
        }
      }
      for (const cell of reading.fadingCells) {
        scene.fading.push({ gx: cell.gx, gz: cell.gz });
      }
    } catch {
      // Partial preview worlds can lack pathfinding prerequisites; fall back
      // to explicit features supplied with the intent call.
    }
    try {
      if (hasBrookBridgeCrossing(fullWorld)) scene.hasBridgeCrossing = true;
    } catch {
      // Keep whatever tile scan observed.
    }
  }
  return scene;
}

function pushFeature(
  scene: SceneData,
  kind:
    | "lantern"
    | "bridge"
    | "path"
    | "garden"
    | "hearth"
    | "porch"
    | "workshop"
    | "wall",
  coord: GridCoord
): void {
  switch (kind) {
    case "lantern":
      scene.lanterns.push(coord);
      break;
    case "bridge":
      scene.bridges.push(coord);
      break;
    case "path":
      scene.paths.push(coord);
      break;
    case "garden":
      scene.gardens.push(coord);
      break;
    case "hearth":
      scene.hearths.push(coord);
      scene.porches.push(coord);
      break;
    case "porch":
      scene.porches.push(coord);
      scene.hearths.push(coord);
      break;
    case "workshop":
      scene.workshops.push(coord);
      break;
    case "wall":
      scene.walls.push(coord);
      break;
  }
}

function classifyEventKind(value: unknown): NormalizedTrigger["kind"] | null {
  const token = normalizeKindToken(value);
  if (!token) return null;
  if (
    token.includes("lantern") ||
    token.includes("lamp") ||
    token.includes("light")
  ) {
    return "lantern";
  }
  if (token.includes("bridge") || token.includes("crossing")) return "bridge";
  if (
    token.includes("garden") ||
    token.includes("flower") ||
    token.includes("bed") ||
    token.includes("bloom")
  ) {
    return "garden";
  }
  if (
    token.includes("path") ||
    token.includes("road") ||
    token.includes("lane") ||
    token.includes("walk") ||
    token.includes("trail") ||
    token.includes("cobble")
  ) {
    return "path";
  }
  if (token.includes("wall") || token.includes("fence")) return "wall";
  if (token.includes("fog") || token.includes("mist")) return "fog_edge";
  if (token.includes("town_center") || token.includes("hall")) {
    return "hearth";
  }
  if (token.includes("cottage") || token.includes("porch") || token.includes("hearth")) {
    return "porch";
  }
  if (
    token.includes("market") ||
    token.includes("mill") ||
    token.includes("tower") ||
    token.includes("workshop") ||
    token.includes("store")
  ) {
    return "workshop";
  }
  if (
    token.includes("building") ||
    token.includes("place_building") ||
    token.includes("roof")) {
    return "building";
  }
  return null;
}

function normalizeTrigger(raw: unknown): NormalizedTrigger | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    const kind = classifyEventKind(raw);
    return kind ? { kind, coord: null } : null;
  }
  if (!isRecord(raw)) return null;
  const rawKind =
    raw.kind ??
    raw.type ??
    raw.command ??
    raw.feature ??
    raw.action ??
    raw.event ??
    raw.painted;
  let kind = classifyEventKind(rawKind);
  let buildingKind: string | undefined;
  if (kind === "building" || kind === null) {
    const nestedBuilding = raw.building;
    if (isRecord(nestedBuilding) && typeof nestedBuilding.kind === "string") {
      buildingKind = nestedBuilding.kind;
      const classified = classifyBuildingKind(buildingKind);
      kind = classified.bridge
        ? "bridge"
        : classified.workshop
          ? "workshop"
          : classified.porch && buildingKind === "cottage"
            ? "porch"
            : classified.hearth
              ? "hearth"
              : "building";
    } else if (typeof raw.buildingKind === "string") {
      buildingKind = raw.buildingKind;
    } else if (typeof raw.kind === "string" && raw.action === undefined) {
      const token = normalizeKindToken(raw.kind);
      if (token && token !== "building" && token !== "place") {
        buildingKind = raw.kind;
        const classified = classifyBuildingKind(buildingKind);
        if (classified.bridge) kind = "bridge";
        else if (classified.workshop) kind = "workshop";
        else if (classified.hearth) kind = "hearth";
        else if (classified.porch) kind = "porch";
      }
    }
  }
  if (typeof raw.foliage === "string") {
    const foliage = normalizeKindToken(raw.foliage);
    if (foliage === "flowers") kind = "garden";
  }
  if (typeof raw.terrain === "string" && !kind) {
    kind = normalizeKindToken(raw.terrain) === "water" ? "bridge" : "path";
  }
  if (rawKind === "place_building" || rawKind === "place-building") {
    if (typeof raw.kind === "string") {
      buildingKind = raw.kind;
      const classified = classifyBuildingKind(buildingKind);
      kind = classified.bridge
        ? "bridge"
        : classified.workshop
          ? "workshop"
          : classified.porch
            ? "porch"
            : classified.hearth
              ? "hearth"
              : "building";
    }
  }
  if (!kind) return null;
  const coord =
    toCoord(raw) ??
    toCoord(raw.position) ??
    toCoord(raw.coord) ??
    toCoord(raw.cell) ??
    toCoord(raw.at) ??
    collectCoords(raw.cells)[0] ??
    toCoord(raw.building) ??
    null;
  return { kind, buildingKind, coord };
}

function collectTriggers(input: CharacterIntentInput): NormalizedTrigger[] {
  const triggers: NormalizedTrigger[] = [];
  for (const key of [
    "painted",
    "paint",
    "event",
    "trigger",
    "change",
    "lastAction",
  ] as const) {
    const value = input[key];
    if (!value) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        const trigger = normalizeTrigger(item);
        if (trigger) triggers.push(trigger);
      }
    } else {
      const trigger = normalizeTrigger(value);
      if (trigger) triggers.push(trigger);
    }
  }
  return triggers;
}

function addExplicitFeatures(
  scene: SceneData,
  input: CharacterIntentInput
): void {
  const directArrays: Array<{
    keys: readonly string[];
    kind:
      | "lantern"
      | "bridge"
      | "path"
      | "garden"
      | "hearth"
      | "porch"
      | "workshop"
      | "wall";
  }> = [
    { keys: ["lanterns", "lantern"], kind: "lantern" },
    { keys: ["bridges", "bridge"], kind: "bridge" },
    { keys: ["paths", "path"], kind: "path" },
    { keys: ["gardens", "garden"], kind: "garden" },
    { keys: ["hearths", "hearth"], kind: "hearth" },
    { keys: ["porches", "porch"], kind: "porch" },
    { keys: ["workshops", "workshop"], kind: "workshop" },
    { keys: ["walls", "wall"], kind: "wall" },
  ];
  for (const { keys, kind } of directArrays) {
    for (const key of keys) {
      if (!(key in input)) continue;
      const raw = input[key];
      if (raw === true) {
        // Boolean proximity hints are handled separately; `true` here has no
        // coordinate to place.
        continue;
      }
      for (const coord of collectCoords(raw)) pushFeature(scene, kind, coord);
    }
  }

  if (input.buildings) {
    const raw = input.buildings;
    const items = Array.isArray(raw) ? raw : Object.values(raw as object);
    for (const item of items) {
      if (!isRecord(item)) continue;
      const coord = toCoord(item);
      if (!coord) continue;
      const kind =
        typeof item.kind === "string"
          ? item.kind
          : typeof item.type === "string"
            ? item.type
            : "building";
      addBuildingToScene(scene, kind, coord);
    }
  }

  if (input.features && Array.isArray(input.features)) {
    for (const item of input.features) {
      if (typeof item === "string") {
        const kind = classifyEventKind(item);
        if (kind && kind !== "building" && kind !== "fog_edge") {
          // A bare feature name without a coordinate only contributes a
          // global kind hint, handled by the caller.
        }
        continue;
      }
      if (!isRecord(item)) continue;
      const kind = classifyEventKind(
        item.kind ?? item.type ?? item.feature ?? item.name
      );
      const coord = toCoord(item);
      if (!kind || !coord) continue;
      if (kind === "building" || kind === "fog_edge") continue;
      pushFeature(scene, kind, coord);
    }
  }
}

function edgeDistance(
  coord: GridCoord,
  world: VillageWorld | null
): number | null {
  if (!world) return null;
  return Math.min(
    coord.gx,
    coord.gz,
    Math.max(0, world.width - 1 - coord.gx),
    Math.max(0, world.height - 1 - coord.gz)
  );
}

function defaultCharacterPosition(
  profile: CharacterIntentProfile,
  world: VillageWorld | null
): GridCoord {
  if (!world) return { gx: 0, gz: 0 };
  const buildings = Object.values(world.buildings ?? {});
  const anchor =
    buildings.find((building) => building.kind === "town_center") ??
    buildings.find((building) => building.kind === "cottage") ??
    buildings[0];
  const anchorCoord = anchor
    ? { gx: anchor.gx, gz: anchor.gz }
    : {
        gx: Math.floor(world.width / 2),
        gz: Math.floor(world.height / 2),
      };
  if (profile.id === "clara" || profile.id === "pip") {
    const cottage = buildings
      .filter((building) => building.kind === "cottage")
      .sort((a, b) => {
        const da = distance(anchorCoord, a);
        const db = distance(anchorCoord, b);
        return da - db || a.id.localeCompare(b.id);
      })[0];
    if (cottage) return { gx: cottage.gx, gz: cottage.gz };
    return anchorCoord;
  }
  if (profile.id === "milo" || profile.id === "wren") {
    const work = buildings
      .filter(
        (building) =>
          building.kind === "market" ||
          building.kind === "mill" ||
          building.kind === "tower"
      )
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (work) return { gx: work.gx, gz: work.gz };
    return anchorCoord;
  }
  if (!profile.hearthFamily || profile.archetype === "stranger_scout") {
    // Strangers watch from the far bank or the far edge of the painted ground.
    const land: GridCoord[] = [];
    const tiles = world.tiles ?? {};
    for (const [key, tile] of Object.entries(tiles)) {
      if (!tile || tile.terrain === "water") continue;
      const coord = parseTileKey(key);
      if (coord) land.push(coord);
    }
    if (land.length > 0) {
      land.sort((a, b) => {
        const da = distance(anchorCoord, a);
        const db = distance(anchorCoord, b);
        return db - da || a.gz - b.gz || a.gx - b.gx;
      });
      return land[0]!;
    }
    return {
      gx: anchorCoord.gx < world.width / 2 ? world.width - 1 : 0,
      gz: anchorCoord.gz < world.height / 2 ? world.height - 1 : 0,
    };
  }
  return anchorCoord;
}

interface NormalizedOthers {
  profileId: CharacterProfileId | null;
  rawId: string | null;
  coord: GridCoord | null;
}

function parseOtherItem(item: unknown): NormalizedOthers | null {
  if (!item) return null;
  if (typeof item === "string") {
    return {
      profileId: canonicalProfileId(item),
      rawId: normalizeKey(item),
      coord: null,
    };
  }
  if (!isRecord(item)) return null;
  const rawIdValue =
    item.characterId ??
    item.id ??
    item.personId ??
    item.profileId ??
    item.castId ??
    item.name ??
    item.character;
  const rawId =
    typeof rawIdValue === "string" ? normalizeKey(rawIdValue) : null;
  const profileId = canonicalProfileId(rawIdValue);
  const coord =
    toCoord(item) ??
    toCoord(item.position) ??
    toCoord(item.pos) ??
    toCoord(item.coord) ??
    toCoord(item.cell) ??
    toCoord(item.at) ??
    toCoord(item.location);
  return { profileId, rawId, coord };
}

function collectOthers(input: CharacterIntentInput): NormalizedOthers[] {
  const out: NormalizedOthers[] = [];
  const pushValue = (value: unknown): void => {
    if (!value) return;
    if (Array.isArray(value)) {
      for (const item of value) {
        const parsed = parseOtherItem(item);
        if (parsed) out.push(parsed);
      }
      return;
    }
    if (isRecord(value)) {
      // A map of id -> position/object.
      for (const [key, item] of Object.entries(value)) {
        if (isRecord(item)) {
          const parsed = parseOtherItem({
            ...item,
            id: (item.id as unknown) ?? key,
          });
          if (parsed) out.push(parsed);
        } else {
          const coord = toCoord(item);
          out.push({
            profileId: canonicalProfileId(key),
            rawId: normalizeKey(key),
            coord,
          });
        }
      }
      return;
    }
    if (typeof value === "string") {
      const parsed = parseOtherItem(value);
      if (parsed) out.push(parsed);
    }
  };
  for (const key of [
    "characters",
    "others",
    "cast",
    "neighbors",
    "positions",
  ] as const) {
    pushValue(input[key]);
  }
  for (const key of ["rival", "companion"] as const) {
    const value = input[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        const parsed = parseOtherItem(item);
        if (parsed) out.push(parsed);
      }
    } else if (value && typeof value === "object") {
      const parsed = parseOtherItem(value);
      if (parsed) out.push(parsed);
    }
  }
  for (const key of ["rivals"] as const) {
    pushValue(input[key]);
  }
  return out;
}

function normalizePrevious(
  raw: unknown,
  extra?: CharacterIntentState | null
): {
  intent: CharacterIntentId | null;
  state: CharacterIntentState | null;
} {
  if (extra && extra.intent) {
    return { intent: extra.intent, state: extra };
  }
  if (!raw) return { intent: null, state: null };
  if (typeof raw === "string") {
    return {
      intent: (CHARACTER_INTENT_IDS as readonly string[]).includes(raw)
        ? (raw as CharacterIntentId)
        : null,
      state: null,
    };
  }
  if (isRecord(raw)) {
    const intentRaw =
      raw.intent ?? raw.intentId ?? raw.previousIntent ?? raw.id;
    const intent =
      typeof intentRaw === "string" &&
      (CHARACTER_INTENT_IDS as readonly string[]).includes(intentRaw)
        ? (intentRaw as CharacterIntentId)
        : null;
    const looksLikeState =
      typeof raw.characterId === "string" &&
      typeof raw.targetKind === "string" &&
      typeof raw.mood === "string";
    return {
      intent,
      state: looksLikeState ? (raw as unknown as CharacterIntentState) : null,
    };
  }
  return { intent: null, state: null };
}

/* -------------------------------------------------------------------------- */
/* Intent selection                                                           */
/* -------------------------------------------------------------------------- */

interface IntentContext {
  profile: CharacterIntentProfile;
  scene: SceneData;
  position: GridCoord;
  world: VillageWorld | null;
  fogIntensity: number;
  radius: number;
  nearLantern: boolean;
  nearBridge: boolean;
  nearGarden: boolean;
  nearPath: boolean;
  nearWorkshop: boolean;
  nearHearth: boolean;
  nearPorch: boolean;
  nearFog: boolean;
  nearRival: boolean;
  nearCompanion: boolean;
  discovered: boolean;
  rivalName: string | null;
  companionName: string | null;
  trigger: NormalizedTrigger | null;
  triggerKind: NormalizedTrigger["kind"] | null;
}

function anyNear(
  coords: readonly GridCoord[],
  position: GridCoord,
  radius: number
): boolean {
  for (const coord of coords) {
    if (distance(coord, position) <= radius) return true;
  }
  return false;
}

function nearestCoord(
  coords: readonly GridCoord[],
  position: GridCoord
): GridCoord | null {
  let best: GridCoord | null = null;
  let bestDistance = Infinity;
  for (const coord of coords) {
    const d = distance(coord, position);
    if (d < bestDistance) {
      bestDistance = d;
      best = coord;
    }
  }
  return best;
}

function nameFor(profileId: CharacterProfileId | null): string | null {
  if (!profileId) return null;
  return CHARACTER_INTENT_PROFILES[profileId]?.name ?? null;
}

function pickTarget(
  intent: CharacterIntentId,
  ctx: IntentContext
): { targetKind: IntentTargetKind; target: GridCoord | null } {
  if (intent === "tend_garden") {
    return {
      targetKind: "porch",
      target:
        nearestCoord(ctx.scene.gardens, ctx.position) ??
        nearestCoord(ctx.scene.porches, ctx.position),
    };
  }
  const definition = CHARACTER_INTENT_DEFINITIONS[intent];
  switch (definition.targetKind) {
    case "lantern":
      return {
        targetKind: "lantern",
        target: nearestCoord(ctx.scene.lanterns, ctx.position),
      };
    case "bridge":
      return {
        targetKind: "bridge",
        target: nearestCoord(ctx.scene.bridges, ctx.position),
      };
    case "workshop":
      return {
        targetKind: "workshop",
        target: nearestCoord(ctx.scene.workshops, ctx.position),
      };
    case "hearth":
      return {
        targetKind: "hearth",
        target: nearestCoord(ctx.scene.hearths, ctx.position),
      };
    case "porch":
      return {
        targetKind: "porch",
        target: nearestCoord(ctx.scene.porches, ctx.position),
      };
    case "fog_edge":
      return {
        targetKind: "fog_edge",
        target:
          nearestCoord(ctx.scene.fading, ctx.position) ??
          nearestCoord(ctx.scene.waters, ctx.position),
      };
    case "companion":
      return { targetKind: "companion", target: null };
    default:
      return { targetKind: definition.targetKind, target: null };
  }
}

function beatFor(
  profile: CharacterIntentProfile,
  intent: CharacterIntentId,
  ctx: IntentContext
): string {
  switch (intent) {
    case "tend_hearth":
      if (profile.id === "oren") {
        return "Oren studies his valley map by the hearth, one ear turned toward the mist.";
      }
      if (profile.id === "clara") {
        return "Clara sweeps the hearth threshold and banks the coals warm for the family.";
      }
      if (profile.id === "milo") {
        return "Milo traces the riverbank's faded outline from the hearth, reading what the paper remembers.";
      }
      return "Keeping the hearth warm and the doorway watched.";
    case "drift_to_bridge":
      if (profile.id === "finch") {
        return "Finch paces the river bank, counting the planks a bridge across the water will need.";
      }
      if (profile.id === "pip") {
        return "Pip waves toward the far shore, certain someone is waving back.";
      }
      return "Drifting toward the bridge to watch the far bank.";
    case "weave_porch":
      if (profile.id === "clara") {
        return "Clara mends the porch eaves, keeping the hearth glow in sight.";
      }
      return "Working quietly on the porch where the lane can be seen.";
    case "avoid_rival": {
      const rival = ctx.rivalName ?? "a rival";
      return `Turning away from ${rival} and keeping to the sheltered side of the porch.`;
    }
    case "pace_fog_edge":
      if (profile.id === "rook") {
        return "Rook lingers in the sepia mist at the far edge, lantern hook glinting.";
      }
      return "Pacing the misty edge, watching what the fog gives back.";
    case "seek_lantern":
      if (profile.id === "rook") {
        return "Rook steps closer to the lantern at the edge of the sepia mist.";
      }
      if (profile.id === "finch" || profile.id === "pip") {
        return "Pausing by the lantern, waving the family toward its glow.";
      }
      return "Drawn toward the lantern's warm halo.";
    case "gather_shared":
      if (profile.id === "finch") {
        return "Finch saves a warm place by the hearth but keeps glancing toward the river for a bridge.";
      }
      if (profile.id === "pip") {
        return "Pip waves toward the far shore and the kind figure waiting in the sepia mist.";
      }
      if (profile.id === "clara") {
        return "Clara gathers the Bramwell family close beside the hearth and counts every ear.";
      }
      if (profile.id === "oren") {
        return "Oren studies his valley map where the family can gather close.";
      }
      if (profile.id === "milo" || profile.id === "wren") {
        return "Milo and Wren share the bank where river voices and warm bread meet.";
      }
      return "Gathering close where voices and warm bread are shared.";
    case "fetch_kin":
      if (profile.id === "wren") {
        return "Wren races along the reeds, carrying news between the riverbank and the hearth.";
      }
      if (profile.id === "finch") {
        return "Finch hurries down the lane to bring Clara and Pip to the bridge.";
      }
      if (profile.id === "pip") {
        return "Pip skips down the lane to fetch Rook toward the warm hearth.";
      }
      return "Hurrying down the lane to bring family back to the hearth.";
    case "tend_garden":
      if (profile.id === "clara") {
        return "Clara brushes soil from the garden bed with a small smile.";
      }
      if (profile.id === "milo") {
        return "Milo reads the riverbank's faded outline beside the flower bed.";
      }
      return "Tending the garden bed where new color is taking root.";
    case "tinker_workshop":
      if (profile.id === "milo") {
        return "Milo reads the riverbank's faded outline by the workshop, tracing the old river-shed.";
      }
      if (profile.id === "wren") {
        return "Wren sorts river keepsakes and tools at the workshop bench.";
      }
      if (profile.id === "oren") {
        return "Oren marks the workshop lane onto his valley map.";
      }
      return "Sorting tools and mending what the glade needs next.";
  }
}

function intentOtherThanDefault(
  profile: CharacterIntentProfile,
  preferred: CharacterIntentId,
  alternates: readonly CharacterIntentId[] = []
): CharacterIntentId {
  if (preferred !== profile.defaultIntent) return preferred;
  for (const alternate of alternates) {
    if (alternate !== profile.defaultIntent) return alternate;
  }
  const fallbacks: readonly CharacterIntentId[] = [
    "gather_shared",
    "fetch_kin",
    "tend_hearth",
    "seek_lantern",
  ];
  return (
    fallbacks.find((candidate) => candidate !== profile.defaultIntent) ??
    "gather_shared"
  );
}

function triggerOutcome(
  profile: CharacterIntentProfile,
  trigger: NormalizedTrigger,
  ctx: IntentContext
): CharacterIntentId {
  switch (trigger.kind) {
    case "lantern":
      return "seek_lantern";
    case "bridge":
      return "drift_to_bridge";
    case "garden":
      return "tend_garden";
    case "path":
      return intentOtherThanDefault(
        profile,
        profile.defaultIntent === "fetch_kin"
          ? "gather_shared"
          : "fetch_kin",
        ["fetch_kin", "gather_shared"]
      );
    case "wall":
      return intentOtherThanDefault(
        profile,
        profile.rivalIds.length > 0 ? "avoid_rival" : "tend_hearth",
        ["gather_shared", "fetch_kin"]
      );
    case "fog_edge":
      return intentOtherThanDefault(
        profile,
        profile.archetype === "hearth_father" ||
          profile.archetype === "weaver"
          ? "tend_hearth"
          : "pace_fog_edge",
        ["pace_fog_edge", "fetch_kin"]
      );
    case "hearth":
    case "porch":
      return intentOtherThanDefault(
        profile,
        profile.id === "clara" ? "weave_porch" : "tend_hearth",
        ["gather_shared", "fetch_kin"]
      );
    case "workshop":
      return intentOtherThanDefault(
        profile,
        profile.id === "milo" ? "tinker_workshop" : "gather_shared",
        ["fetch_kin", "gather_shared"]
      );
    case "building": {
      const buildingKind = normalizeKindToken(trigger.buildingKind);
      const classes = classifyBuildingKind(buildingKind || "building");
      if (classes.bridge) return "drift_to_bridge";
      if (classes.workshop) {
        return intentOtherThanDefault(
          profile,
          profile.id === "milo" ? "tinker_workshop" : "gather_shared",
          ["gather_shared", "fetch_kin"]
        );
      }
      if (classes.porch && buildingKind === "cottage") {
        return intentOtherThanDefault(
          profile,
          profile.id === "clara" ? "weave_porch" : "tend_hearth",
          ["gather_shared", "fetch_kin"]
        );
      }
      if (classes.hearth) {
        return intentOtherThanDefault(
          profile,
          "tend_hearth",
          ["gather_shared", "fetch_kin"]
        );
      }
      return intentOtherThanDefault(
        profile,
        "gather_shared",
        ["fetch_kin", "gather_shared"]
      );
    }
  }
  return profile.defaultIntent;
}

function pathIntentFor(profile: CharacterIntentProfile): CharacterIntentId {
  switch (profile.archetype) {
    case "hearth_father":
    case "sharp_hearth":
    case "stranger_scout":
    case "messenger":
      return "fetch_kin";
    case "weaver":
    case "tinker":
    case "captain":
      return "gather_shared";
  }
}

function chooseIntent(ctx: IntentContext): CharacterIntentId {
  const { profile } = ctx;
  if (ctx.triggerKind && profile) {
    const forced = triggerOutcome(
      profile,
      {
        kind: ctx.triggerKind,
        buildingKind: ctx.trigger?.buildingKind,
        coord: ctx.trigger?.coord ?? null,
      },
      ctx
    );
    return forced;
  }
  if (ctx.nearRival && profile.rivalIds.length > 0) return "avoid_rival";
  if (ctx.nearLantern) return "seek_lantern";
  if (ctx.nearBridge) {
    if (profile.archetype === "weaver" && ctx.nearPorch && !ctx.nearFog) {
      return "weave_porch";
    }
    return "drift_to_bridge";
  }
  // The hearth-keeper and weaver anchor to their own threshold first when it
  // is already near; a fresh painted feature still shifts them via a trigger
  // or when it is the closest call on an otherwise unsettled walk.
  if (profile.archetype === "hearth_father" && ctx.nearHearth) {
    return "tend_hearth";
  }
  if (profile.archetype === "weaver" && ctx.nearPorch) {
    return "weave_porch";
  }
  if (ctx.nearGarden) return "tend_garden";
  if (ctx.nearPath) return pathIntentFor(profile);
  if (ctx.nearFog) {
    if (profile.archetype === "hearth_father" || profile.archetype === "weaver") {
      return profile.id === "clara" && ctx.nearPorch
        ? "weave_porch"
        : "tend_hearth";
    }
    if (profile.archetype === "tinker") return profile.defaultIntent;
    if (profile.archetype === "messenger" && ctx.nearCompanion) return "fetch_kin";
    return "pace_fog_edge";
  }
  if (ctx.nearPorch) {
    if (profile.archetype === "hearth_father") return "tend_hearth";
  }
  if (ctx.nearWorkshop) {
    if (profile.archetype === "tinker") return "tinker_workshop";
    if (profile.archetype === "messenger") return "gather_shared";
    if (profile.archetype === "captain") return "gather_shared";
  }
  if (ctx.nearCompanion) {
    if (
      profile.defaultIntent === "fetch_kin" ||
      profile.archetype === "messenger"
    ) {
      return "fetch_kin";
    }
    if (profile.archetype === "stranger_scout" && !ctx.discovered) {
      return "pace_fog_edge";
    }
    return "gather_shared";
  }
  if (ctx.nearHearth) {
    if (profile.archetype === "hearth_father" || profile.archetype === "weaver") {
      return profile.defaultIntent;
    }
  }
  return profile.defaultIntent;
}

function reactionFor(
  profile: CharacterIntentProfile,
  intent: CharacterIntentId,
  ctx: IntentContext,
  previousIntent: CharacterIntentId | null,
  changed: boolean
): string {
  const name = profile.name;
  const triggerKind = ctx.triggerKind;
  if (triggerKind === "lantern") {
    if (profile.id === "finch") {
      const companion = nameFor(profile.companionIds[0] ?? null) ?? "Clara";
      const where = ctx.nearBridge ? "bridge lantern" : "lantern";
      return `${name} pauses at the new ${where} and waves ${companion} and Oren over.`;
    }
    if (profile.id === "pip") {
      return `${name} waves toward the new lantern${ctx.nearBridge ? " at the bridge" : ""}, calling Rook out of the sepia mist.`;
    }
    if (profile.id === "rook") {
      return `${name} steps closer to the lantern at the fog's edge.`;
    }
    if (profile.id === "clara") {
      return `${name} lets her sweeping rest and turns toward the new lantern.`;
    }
    if (profile.id === "oren") {
      return `${name} lifts his head from the valley map toward the new lantern.`;
    }
    if (profile.id === "milo") {
      return `${name} sets aside the faded outline sketch and turns toward the new lantern.`;
    }
    if (profile.id === "wren") {
      return `${name} splashes toward the new lantern, reeds swaying behind her.`;
    }
    return `${name} pauses at the new lantern, eyes catching the warm light.`;
  }
  if (triggerKind === "garden") {
    return `${name} drifts toward the new garden bed, shoulders easing.`;
  }
  if (triggerKind === "path") {
    return `${name} follows the fresh path, listening for footsteps.`;
  }
  if (triggerKind === "building") {
    const label = triggerBuildingLabel(ctx.trigger?.buildingKind);
    return `${name} looks up toward the new ${label} and changes course.`;
  }
  if (triggerKind === "bridge") {
    if (profile.id === "rook") {
      return `${name} steps onto the new bridge, color warming back into his coat.`;
    }
    if (profile.id === "finch") {
      return `${name} races onto the new bridge, madder scarf streaming toward the far shore.`;
    }
    return `${name} drifts toward the new bridge, watching the far bank.`;
  }
  if (triggerKind === "wall") {
    return `${name} studies the new wall and draws closer to the sheltered side.`;
  }
  if (triggerKind === "workshop") {
    return `${name} turns toward the new workshop and its waiting tools.`;
  }
  if (triggerKind === "hearth" || triggerKind === "porch") {
    return `${name} looks toward the new threshold and draws nearer.`;
  }
  if (changed) {
    if (ctx.nearPath && (intent === "fetch_kin" || intent === "gather_shared")) {
      return `${name} follows the fresh path, listening for footsteps.`;
    }
    if (ctx.nearGarden && intent === "tend_garden") {
      return `${name} drifts toward the garden bed, shoulders easing.`;
    }
    if (ctx.nearLantern && intent === "seek_lantern") {
      return `${name} turns toward the lantern's warm light.`;
    }
    if (ctx.nearBridge && intent === "drift_to_bridge") {
      return `${name} drifts toward the bridge, eyes on the pale mist.`;
    }
  }
  if (!changed) {
    return ctx.scene.lanterns.length > 0 && intent === "seek_lantern"
      ? `${name} keeps close to the lantern light.`
      : beatFor(profile, intent, ctx);
  }
  switch (intent) {
    case "tend_hearth":
      return `${name} turns back toward the hearth.`;
    case "drift_to_bridge":
      return `${name} drifts toward the bridge, eyes on the pale mist.`;
    case "weave_porch":
      return `${name} settles on the porch with quiet work.`;
    case "avoid_rival":
      return `${name} steps away from ${ctx.rivalName ?? "the commotion"} toward the porch.`;
    case "pace_fog_edge":
      return `${name} paces the edge of the pale mist.`;
    case "seek_lantern":
      return `${name} turns toward the lantern light.`;
    case "gather_shared":
      return `${name} moves closer to the shared hearth.`;
    case "fetch_kin":
      return `${name} hurries down the lane to fetch kin.`;
    case "tend_garden":
      return `${name} kneels beside the garden bed.`;
    case "tinker_workshop":
      return `${name} turns toward the workshop tools.`;
  }
  if (previousIntent) return `${name} changes course from ${previousIntent}.`;
  return `${name}: ${beatFor(profile, intent, ctx)}`;
}

function triggerBuildingLabel(kind: string | undefined): string {
  const token = normalizeKindToken(kind);
  if (!token) return "building";
  if (token === "town_center" || token === "hall") return "hall";
  if (token === "cottage" || token === "hearth") return "cottage";
  if (token.includes("market")) return "market";
  if (token.includes("mill")) return "mill";
  if (token.includes("tower")) return "tower";
  if (token.includes("workshop")) return "workshop";
  if (token.includes("bridge")) return "bridge";
  return token.replace(/_/g, " ");
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

function normalizeIntentInput(
  args: unknown[]
): CharacterIntentInput {
  const [first, ...rest] = args;
  if (isWorldLike(first) || isWorldContainer(first)) {
    const world = first as unknown as VillageWorld;
    if (typeof rest[0] === "string") {
      const characterId = rest[0];
      const position = rest[1];
      const options = isRecord(rest[2])
        ? (rest[2] as Partial<CharacterIntentInput>)
        : isRecord(rest[1]) && !toCoord(rest[1])
          ? (rest[1] as Partial<CharacterIntentInput>)
          : {};
      const hasPosition = position !== undefined && toCoord(position) !== null;
      return {
        ...options,
        characterId,
        world,
        ...(hasPosition ? { position: position as CharacterPositionInput } : {}),
      } as CharacterIntentInput;
    }
    if (isRecord(rest[0])) {
      const spec = rest[0] as Record<string, unknown>;
      const maybePosition = toCoord(spec);
      const options = isRecord(rest[1])
        ? (rest[1] as Partial<CharacterIntentInput>)
        : {};
      if (maybePosition && !("characterId" in spec) && !("position" in spec)) {
        return { ...options, ...spec, world } as CharacterIntentInput;
      }
      return { ...options, ...spec, world } as CharacterIntentInput;
    }
    return { world } as CharacterIntentInput;
  }

  if (typeof first === "string") {
    const characterId = first;
    const second = rest[0];
    if (isWorldLike(second) || isWorldContainer(second)) {
      const world = second as unknown as VillageWorld;
      const third = rest[1];
      const fourth = rest[2];
      if (isRecord(third) && !toCoord(third)) {
        return {
          ...(third as Partial<CharacterIntentInput>),
          characterId,
          world,
        } as CharacterIntentInput;
      }
      const position = third;
      const options = isRecord(fourth)
        ? (fourth as Partial<CharacterIntentInput>)
        : {};
      return {
        ...options,
        characterId,
        world,
        ...(position !== undefined ? { position: position as CharacterPositionInput } : {}),
      } as CharacterIntentInput;
    }
    if (isRecord(second)) {
      return {
        ...(second as Partial<CharacterIntentInput>),
        characterId,
      } as CharacterIntentInput;
    }
    return { characterId };
  }

  if (isRecord(first)) {
    const input = { ...(first as Partial<CharacterIntentInput>) } as CharacterIntentInput;
    // Optional second argument can be a previous state or extra options.
    const second = rest[0];
    if (second) {
      if (isRecord(second) && typeof second.intent === "string") {
        const previous = second as unknown as CharacterIntentState;
        input.previousState = previous;
        if (input.previousIntent === undefined) input.previousIntent = previous.intent;
      } else if (isRecord(second)) {
        Object.assign(input, second);
      }
    }
    return input;
  }

  return { characterId: first as CharacterIdentity };
}

export function stepCharacterIntent(input: CharacterIntentInput): CharacterIntentState;
export function stepCharacterIntent(
  world: VillageWorld,
  character: CharacterIdentity | Partial<CharacterIntentInput>,
  positionOrOptions?: CharacterPositionInput | Partial<CharacterIntentInput>,
  options?: Partial<CharacterIntentInput>
): CharacterIntentState;
export function stepCharacterIntent(
  character: CharacterIdentity,
  worldOrOptions: VillageWorld | Partial<CharacterIntentInput>,
  positionOrOptions?: CharacterPositionInput | Partial<CharacterIntentInput>,
  options?: Partial<CharacterIntentInput>
): CharacterIntentState;
export function stepCharacterIntent(
  ...args: unknown[]
): CharacterIntentState;
export function stepCharacterIntent(
  ...args: unknown[]
): CharacterIntentState {
  const rawInput = normalizeIntentInput(args);
  const nestedCharacter = isRecord(rawInput.character)
    ? (rawInput.character as Record<string, unknown>)
    : null;
  const input: CharacterIntentInput = nestedCharacter
    ? ({
        ...nestedCharacter,
        ...rawInput,
        characterId:
          rawInput.characterId ??
          rawInput.id ??
          nestedCharacter.characterId ??
          nestedCharacter.id ??
          nestedCharacter.name ??
          nestedCharacter.profileId,
      } as CharacterIntentInput)
    : rawInput;
  const profile = getCharacterIntentProfile(
    input.characterId ??
      input.id ??
      input.character ??
      input.personId ??
      input.castId ??
      input.profileId ??
      input.name
  );
  const rawWorld = input.world ?? input.scene ?? input.grid;
  const world = isWorldLike(rawWorld) || isWorldContainer(rawWorld)
    ? (rawWorld as VillageWorld)
    : null;

  const scene = world ? collectWorldScene(world) : emptyScene();
  addExplicitFeatures(scene, input);

  const fogOverride = extractFogOverride(input);
  const fogIntensity = clamp01(
    fogOverride ?? scene.fogIntensity ?? 0.35
  );

  const others = collectOthers(input);
  const selfOther = others.find(
    (other) => other.profileId === profile.id && other.coord !== null
  );
  const explicitPosition = toCoord(
    input.position ?? input.pos ?? input.at ?? input.cell ?? input.coord
  );
  const position =
    explicitPosition ??
    selfOther?.coord ??
    defaultCharacterPosition(profile, world);
  const radius = Math.max(
    1,
    Math.min(
      12,
      finiteNumber(input.radius) ?? finiteNumber(input.nearbyRadius) ?? 3
    )
  );

  const triggers = collectTriggers(input);
  const trigger = triggers
    .slice()
    .reverse()
    .find((candidate) => {
      if (!candidate.coord) return true;
      return distance(candidate.coord, position) <= radius;
    }) ?? null;
  // A trigger near the character also contributes the painted feature to the
  // immediate scene so a minimal context without a world still adapts.
  if (trigger && trigger.coord) {
    if (trigger.kind === "lantern") pushFeature(scene, "lantern", trigger.coord);
    else if (trigger.kind === "bridge") pushFeature(scene, "bridge", trigger.coord);
    else if (trigger.kind === "garden") pushFeature(scene, "garden", trigger.coord);
    else if (trigger.kind === "path") pushFeature(scene, "path", trigger.coord);
    else if (trigger.kind === "hearth") pushFeature(scene, "hearth", trigger.coord);
    else if (trigger.kind === "porch") pushFeature(scene, "porch", trigger.coord);
    else if (trigger.kind === "workshop") pushFeature(scene, "workshop", trigger.coord);
    else if (trigger.kind === "wall") pushFeature(scene, "wall", trigger.coord);
    else if (trigger.kind === "building" && trigger.buildingKind) {
      addBuildingToScene(scene, trigger.buildingKind, trigger.coord);
    }
  }

  const nearLantern =
    input.nearLantern === true ||
    input.hasLantern === true ||
    input.nearbyLantern === true ||
    anyNear(scene.lanterns, position, radius);
  const nearBridge =
    input.nearBridge === true ||
    input.hasBridge === true ||
    input.nearbyBridge === true ||
    anyNear(scene.bridges, position, radius);
  const nearGarden =
    input.nearGarden === true ||
    input.hasGarden === true ||
    input.nearbyGarden === true ||
    anyNear(scene.gardens, position, radius);
  const nearPath =
    input.nearPath === true ||
    input.hasPath === true ||
    input.nearbyPath === true ||
    anyNear(scene.paths, position, radius);
  const nearWorkshop =
    input.nearWorkshop === true ||
    input.hasWorkshop === true ||
    input.nearbyWorkshop === true ||
    anyNear(scene.workshops, position, radius);
  const nearHearth =
    input.nearHearth === true ||
    input.hasHearth === true ||
    input.nearbyHearth === true ||
    anyNear(scene.hearths, position, radius);
  const nearPorch =
    input.nearPorch === true ||
    input.hasPorch === true ||
    input.nearbyPorch === true ||
    anyNear(scene.porches, position, radius);

  const nearFog =
    input.nearFog === true ||
    input.fogNearby === true ||
    input.atFogEdge === true ||
    fogIntensity >= 0.55 ||
    anyNear(scene.fading, position, 2) ||
    (() => {
      const edge = edgeDistance(position, world);
      return edge !== null && edge <= 1;
    })();

  // Rival and companion proximity from the current cast/other positions.
  let rivalName: string | null = null;
  let companionName: string | null = null;
  const rivalIds = profile.rivalIds;
  const companionIds = profile.companionIds;
  const matches = (
    other: NormalizedOthers,
    ids: readonly CharacterProfileId[]
  ): CharacterProfileId | null => {
    if (other.profileId && ids.includes(other.profileId)) {
      return other.profileId;
    }
    if (other.rawId) {
      const resolved = canonicalProfileId(other.rawId);
      if (resolved && ids.includes(resolved)) return resolved;
      const key = normalizeKey(other.rawId);
      for (const id of ids) {
        const candidate = CHARACTER_INTENT_PROFILES[id];
        if (
          normalizeKey(candidate.name) === key ||
          candidate.aliases.some((alias) => normalizeKey(alias) === key)
        ) {
          return id;
        }
      }
    }
    return null;
  };

  let nearRival =
    input.rivalNear === true ||
    input.nearRival === true;
  let nearCompanion =
    input.nearCompanion === true ||
    input.companionNear === true;

  for (const other of others) {
    if (other.coord) {
      if (distance(other.coord, position) > radius) continue;
    }
    const matchedRival = matches(other, rivalIds);
    if (matchedRival) {
      nearRival = true;
      rivalName = nameFor(matchedRival);
    }
    const matchedCompanion = matches(other, companionIds);
    if (matchedCompanion) {
      nearCompanion = true;
      companionName = nameFor(matchedCompanion);
    }
  }
  for (const key of ["rivalId", "rival"] as const) {
    const value = input[key];
    if (typeof value === "string") {
      const resolved = canonicalProfileId(value);
      if (resolved && rivalIds.includes(resolved)) {
        nearRival = true;
        rivalName = nameFor(resolved);
      }
    }
  }
  const rivalPosition = toCoord(input.rivalPosition);
  if (rivalPosition && distance(rivalPosition, position) <= radius) {
    nearRival = true;
    if (!rivalName && rivalIds[0]) rivalName = nameFor(rivalIds[0]);
  }
  const companionPosition = toCoord(input.companionPosition);
  if (companionPosition && distance(companionPosition, position) <= radius) {
    nearCompanion = true;
    if (!companionName && companionIds[0]) companionName = nameFor(companionIds[0]);
  }
  for (const key of ["companionId", "companion"] as const) {
    const value = input[key];
    if (typeof value === "string") {
      const resolved = canonicalProfileId(value);
      if (resolved && companionIds.includes(resolved)) {
        nearCompanion = true;
        companionName = nameFor(resolved);
      }
    }
  }
  if (nearRival && !rivalName && rivalIds[0]) rivalName = nameFor(rivalIds[0]);
  if (nearCompanion && !companionName && companionIds[0]) {
    companionName = nameFor(companionIds[0]);
  }

  const nearbyPaintedFeature =
    scene.lanterns.some((coord) => distance(coord, position) <= radius) ||
    scene.bridges.some((coord) => distance(coord, position) <= radius) ||
    scene.paths.some((coord) => distance(coord, position) <= radius) ||
    scene.gardens.some((coord) => distance(coord, position) <= radius) ||
    scene.hearths.some((coord) => distance(coord, position) <= radius) ||
    scene.porches.some((coord) => distance(coord, position) <= radius) ||
    scene.workshops.some((coord) => distance(coord, position) <= radius);
  const spottedByWorld = nearbyPaintedFeature || trigger !== null;
  const coloredByWorld =
    scene.hasBridgeCrossing || trigger?.kind === "bridge";
  const discovered =
    typeof input.discovered === "boolean"
      ? input.discovered
      : typeof input.inkOnly === "boolean"
        ? !input.inkOnly
        : input.colored === true || input.spotted === true
          ? true
          : profile.hearthFamily
            ? true
            : coloredByWorld || spottedByWorld;

  const previousInfo = normalizePrevious(
    input.previousIntent ?? input.previous ?? input.prior,
    input.previousState ?? null
  );

  const ctx: IntentContext = {
    profile,
    scene,
    position,
    world,
    fogIntensity,
    radius,
    nearLantern,
    nearBridge,
    nearGarden,
    nearPath,
    nearWorkshop,
    nearHearth,
    nearPorch,
    nearFog,
    nearRival,
    nearCompanion,
    discovered,
    rivalName,
    companionName,
    trigger,
    triggerKind: trigger?.kind ?? null,
  };

  const intent = chooseIntent(ctx);
  const { targetKind, target } = pickTarget(intent, ctx);
  const beat = beatFor(profile, intent, ctx);

  const pigmentState: PigmentState = !discovered
    ? "washed"
    : nearFog && fogIntensity >= 0.65
      ? "washed"
      : nearFog || nearRival || nearCompanion || scene.fogIntensity !== null && fogIntensity >= 0.5
        ? "damp"
        : "crisp";
  const nearBridgeOrNeighbor =
    nearCompanion ||
    nearLantern ||
    nearBridge ||
    nearHearth ||
    nearPorch ||
    trigger?.kind === "lantern" ||
    trigger?.kind === "bridge";
  const resolvedMood = resolveCharacterExpression(
    pigmentState,
    fogIntensity,
    nearBridgeOrNeighbor
  );
  const mood: CharacterExpression =
    nearRival && resolvedMood === "curious_wide"
      ? "worried_guarded"
      : resolvedMood;

  const friction = nearRival ? 0.45 : 0;
  const fogPressure = nearFog ? 0.55 + fogIntensity * 0.45 : fogIntensity * 0.35;
  const undiscoveredPressure = discovered ? 0 : 0.35;
  const urgency = round3(
    clamp01(
      Math.max(
        0.08,
        fogPressure * 0.68 +
          friction +
          undiscoveredPressure +
          (discovered && nearFog ? 0.1 : 0)
      )
    )
  );

  const previousIntent = previousInfo.intent;
  const changed =
    previousIntent !== null &&
    (previousIntent !== intent ||
      (previousInfo.state !== null &&
        (previousInfo.state.targetKind !== targetKind ||
          previousInfo.state.discovered !== discovered)));

  const reaction = reactionFor(
    profile,
    intent,
    ctx,
    previousIntent,
    Boolean(changed)
  );

  const state: CharacterIntentState = {
    characterId: profile.id,
    characterName: profile.name,
    intent,
    intentId: intent,
    beat,
    storyBeat: beat,
    intentBeat: beat,
    targetKind,
    target,
    mood,
    urgency,
    discovered,
    changed: Boolean(changed),
    previousIntent,
    reaction,
    reactionBeat: reaction,
    trigger,
    position,
  };
  return state;
}

export interface CharacterReactionResult extends CharacterIntentState {
  reaction: string;
  reactionBeat: string;
}

function isIntentState(value: unknown): value is CharacterIntentState {
  return (
    isRecord(value) &&
    typeof value.intent === "string" &&
    typeof value.targetKind === "string" &&
    typeof value.mood === "string" &&
    typeof value.urgency === "number" &&
    typeof value.discovered === "boolean" &&
    typeof value.characterId === "string"
  );
}

function transitionReaction(
  previous: CharacterIntentState,
  next: CharacterIntentState
): string {
  const name = next.characterName ?? next.characterId;
  const triggerKind = next.trigger?.kind ?? null;
  if (triggerKind === "lantern") {
    if (next.characterId === "finch") {
      return `${name} pauses at the new lantern and waves ${nameFor("clara") ?? "Clara"} and Oren over.`;
    }
    if (next.characterId === "rook") {
      return `${name} steps closer to the lantern at the fog's edge.`;
    }
    if (next.characterId === "pip") {
      return `${name} waves toward the new lantern, calling Rook out of the sepia mist.`;
    }
    return `${name} pauses at the new lantern, eyes catching the warm light.`;
  }
  if (triggerKind === "garden") {
    return `${name} drifts toward the new garden bed, shoulders easing.`;
  }
  if (triggerKind === "path") {
    return `${name} follows the fresh path, listening for footsteps.`;
  }
  if (triggerKind === "building") {
    return `${name} looks up toward the new ${triggerBuildingLabel(next.trigger?.buildingKind)} and changes course.`;
  }
  if (next.intent !== previous.intent) {
    switch (next.intent) {
      case "tend_hearth":
        return `${name} turns back toward the hearth.`;
      case "drift_to_bridge":
        return `${name} drifts toward the bridge, eyes on the pale mist.`;
      case "weave_porch":
        return `${name} settles on the porch with quiet work.`;
      case "avoid_rival":
        return `${name} steps away toward the sheltered side of the porch.`;
      case "pace_fog_edge":
        return `${name} paces the edge of the pale mist.`;
      case "seek_lantern":
        return `${name} turns toward the lantern light.`;
      case "gather_shared":
        return `${name} moves closer to the shared hearth.`;
      case "fetch_kin":
        return `${name} hurries down the lane to fetch kin.`;
      case "tend_garden":
        return `${name} kneels beside the garden bed.`;
      case "tinker_workshop":
        return `${name} turns toward the workshop tools.`;
    }
  }
  return next.reaction || next.beat;
}

export function resolveCharacterReaction(
  input: CharacterIntentInput
): CharacterReactionResult;
export function resolveCharacterReaction(
  previous: CharacterIntentState,
  input: CharacterIntentInput
): CharacterReactionResult;
export function resolveCharacterReaction(
  previous: CharacterIntentState,
  next: CharacterIntentState
): CharacterReactionResult;
export function resolveCharacterReaction(
  world: VillageWorld,
  character: CharacterIdentity,
  event?: unknown
): CharacterReactionResult;
export function resolveCharacterReaction(
  ...args: unknown[]
): CharacterReactionResult;
export function resolveCharacterReaction(
  ...args: unknown[]
): CharacterReactionResult {
  const [first, second] = args;
  if (isIntentState(first) && isIntentState(second)) {
    const changed =
      first.intent !== second.intent ||
      first.targetKind !== second.targetKind ||
      first.discovered !== second.discovered ||
      first.mood !== second.mood;
    const reaction = transitionReaction(first, second);
    return {
      ...second,
      changed,
      previousIntent: first.intent,
      reaction,
      reactionBeat: reaction,
    };
  }

  if (isIntentState(first)) {
    if (typeof second === "string") {
      const next = stepCharacterIntent({
        characterId: first.characterId,
        position: first.position,
        trigger: second,
        previousIntent: first.intent,
        previousState: first,
      });
      const changed =
        first.intent !== next.intent ||
        first.targetKind !== next.targetKind ||
        first.discovered !== next.discovered;
      const reaction = next.trigger
        ? next.reaction
        : transitionReaction(first, next);
      return {
        ...next,
        changed,
        previousIntent: first.intent,
        reaction,
        reactionBeat: reaction,
      };
    }
    if (
      isRecord(second) &&
      isIntentLikeEvent(second) &&
      !("world" in second) &&
      !("characterId" in second) &&
      !("fogLevel" in second) &&
      !("fogIntensity" in second) &&
      !("previousIntent" in second)
    ) {
      const rest = args.slice(2);
      const options = isRecord(rest[0])
        ? (rest[0] as Partial<CharacterIntentInput>)
        : {};
      const next = stepCharacterIntent({
        ...options,
        characterId: first.characterId,
        position: options.position ?? first.position,
        trigger: second,
        previousIntent: first.intent,
        previousState: first,
      });
      const changed =
        first.intent !== next.intent ||
        first.targetKind !== next.targetKind ||
        first.discovered !== next.discovered ||
        first.mood !== next.mood;
      const reaction = next.trigger
        ? next.reaction
        : revisedReaction(first, next, changed);
      return {
        ...next,
        changed,
        previousIntent: first.intent,
        reaction,
        reactionBeat: reaction,
      };
    }
    const input = normalizeIntentInput(args.slice(1));
    const merged: CharacterIntentInput = {
      ...input,
      characterId: input.characterId ?? first.characterId,
      previousIntent: first.intent,
      previousState: first,
    };
    const next = stepCharacterIntent(merged);
    const changed =
      first.intent !== next.intent ||
      first.targetKind !== next.targetKind ||
      first.discovered !== next.discovered ||
      first.mood !== next.mood;
    const reaction = next.trigger
      ? next.reaction
      : revisedReaction(first, next, changed);
    return {
      ...next,
      changed,
      previousIntent: first.intent,
      reaction,
      reactionBeat: reaction,
    };
  }

  if (isWorldLike(first) && typeof second === "string" && args.length >= 3) {
    const event = args[2];
    if (typeof event === "string" || isIntentLikeEvent(event)) {
      const rest = args.slice(3);
      const options = isRecord(rest[0]) ? (rest[0] as Partial<CharacterIntentInput>) : {};
      const next = stepCharacterIntent({
        ...options,
        characterId: second,
        world: first,
        trigger: event,
      });
      return { ...next, reaction: next.reaction, reactionBeat: next.reactionBeat };
    }
  }

  const next = stepCharacterIntent(...args);
  return { ...next, reaction: next.reaction, reactionBeat: next.reactionBeat };
}

function isIntentLikeEvent(value: unknown): boolean {
  if (typeof value === "string") return true;
  if (!isRecord(value)) return false;
  return (
    "kind" in value ||
    "type" in value ||
    "painted" in value ||
    "foliage" in value ||
    "cells" in value
  );
}

function revisedReaction(
  previous: CharacterIntentState,
  next: CharacterIntentState,
  changed: boolean
): string {
  if (next.reaction && next.reaction !== next.beat) return next.reaction;
  if (changed) return transitionReaction(previous, next);
  return next.reaction || next.beat;
}

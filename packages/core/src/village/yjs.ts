import { fromUint8Array, toUint8Array } from "js-base64";
import * as Y from "yjs";
import { applyVillageCommand, createStarterVillage } from "./rules";
import {
  PENTIMENTO_MAX_STAINS,
  PentimentoStainSchema,
  STORYBOOK_MAX_ENTRIES,
  StorybookEntrySchema,
  VILLAGE_GRID_SIZE,
  VILLAGE_SCHEMA_VERSION,
  VillageBuildingSchema,
  VillageTileSchema,
  VillageWorldSchema,
  YJS_VILLAGE_ROOT,
  parseTileKey,
  type PentimentoStain,
  type StorybookEntry,
  type VillageBuilding,
  type VillageCommand,
  type VillagePresetId,
  type VillageTile,
  type VillageWorld,
} from "./schema";

const TILE_FIELDS = [
  "terrain",
  "elevation",
  "hasPath",
  "hasWall",
  "foliage",
] as const;

const BUILDING_FIELDS = [
  "id",
  "gx",
  "gz",
  "kind",
  "color",
  "floors",
  "roofStyle",
  "rotation",
] as const;

const META_FIELDS = [
  "version",
  "width",
  "height",
  "seed",
  "timeOfDay",
  "mode",
] as const;

const isDefaultWaterTile = (tile: VillageTile): boolean =>
  tile.terrain === "water" &&
  tile.elevation === 0 &&
  !tile.hasPath &&
  !tile.hasWall &&
  tile.foliage === "none";

const blankVillage = (): VillageWorld => ({
  version: VILLAGE_SCHEMA_VERSION,
  width: VILLAGE_GRID_SIZE,
  height: VILLAGE_GRID_SIZE,
  seed: 0,
  timeOfDay: "day",
  mode: "sandbox",
  tiles: {},
  buildings: {},
});

const ensureChildMap = (root: Y.Map<unknown>, key: string): Y.Map<unknown> => {
  const existing = root.get(key);
  if (existing instanceof Y.Map) return existing;
  const created = new Y.Map<unknown>();
  root.set(key, created);
  return created;
};

const readTileMap = (raw: unknown): Record<string, VillageTile> => {
  if (!(raw instanceof Y.Map)) return {};
  const tiles: Record<string, VillageTile> = {};
  for (const [key, value] of raw.entries()) {
    if (!parseTileKey(key)) continue;
    const plain = value instanceof Y.Map ? value.toJSON() : value;
    const parsed = VillageTileSchema.safeParse(plain);
    if (!parsed.success || isDefaultWaterTile(parsed.data)) continue;
    tiles[key] = parsed.data;
  }
  return tiles;
};

const readBuildingMap = (raw: unknown): Record<string, VillageBuilding> => {
  if (!(raw instanceof Y.Map)) return {};
  const buildings: Record<string, VillageBuilding> = {};
  for (const [key, value] of raw.entries()) {
    const plain = value instanceof Y.Map ? value.toJSON() : value;
    const parsed = VillageBuildingSchema.safeParse(plain);
    if (!parsed.success) continue;
    buildings[key] = parsed.data;
  }
  return buildings;
};

const readPentimentoStains = (raw: unknown): PentimentoStain[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const stains: PentimentoStain[] = [];
  for (const value of raw) {
    const parsed = PentimentoStainSchema.safeParse(value);
    if (!parsed.success) continue;
    stains.push(parsed.data);
  }
  if (stains.length === 0) return undefined;
  return stains.slice(Math.max(0, stains.length - PENTIMENTO_MAX_STAINS));
};

const readStorybookEntries = (raw: unknown): StorybookEntry[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const entries: StorybookEntry[] = [];
  for (const value of raw) {
    const parsed = StorybookEntrySchema.safeParse(value);
    if (!parsed.success) continue;
    entries.push(parsed.data);
  }
  if (entries.length === 0) return undefined;
  return entries.slice(Math.max(0, entries.length - STORYBOOK_MAX_ENTRIES));
};

/**
 * Reads the village CRDT. Returns null when the `village` root has not been
 * initialized. Missing tiles are calm water and are omitted from the record.
 */
export const readVillageWorldFromYDoc = (ydoc: Y.Doc): VillageWorld | null => {
  if (!ydoc.share.has(YJS_VILLAGE_ROOT)) return null;
  const root = ydoc.getMap<unknown>(YJS_VILLAGE_ROOT);
  if (root.size === 0) return null;

  const pentimentoStains = readPentimentoStains(root.get("pentimentoStains"));
  const storybookEntries = readStorybookEntries(root.get("storybookEntries"));
  const parsed = VillageWorldSchema.safeParse({
    version: root.get("version"),
    width: root.get("width"),
    height: root.get("height"),
    seed: root.get("seed"),
    timeOfDay: root.get("timeOfDay"),
    mode: root.get("mode"),
    tiles: readTileMap(root.get("tiles")),
    buildings: readBuildingMap(root.get("buildings")),
    ...(pentimentoStains ? { pentimentoStains } : {}),
    ...(storybookEntries ? { storybookEntries } : {}),
  });
  return parsed.success ? parsed.data : null;
};

const nestedMap = (
  parent: Y.Map<unknown>,
  key: string
): { entry: Y.Map<unknown>; created: boolean } => {
  const existing = parent.get(key);
  if (existing instanceof Y.Map) {
    return { entry: existing as Y.Map<unknown>, created: false };
  }
  const entry = new Y.Map<unknown>();
  parent.set(key, entry);
  return { entry, created: true };
};

const syncTile = (
  tiles: Y.Map<unknown>,
  key: string,
  prev: VillageTile | undefined,
  next: VillageTile
) => {
  const { entry, created } = nestedMap(tiles, key);
  for (const field of TILE_FIELDS) {
    const changed = created || prev === undefined || prev[field] !== next[field];
    if (changed && entry.get(field) !== next[field]) {
      entry.set(field, next[field]);
    }
  }
};

const syncBuilding = (
  buildings: Y.Map<unknown>,
  id: string,
  prev: VillageBuilding | undefined,
  next: VillageBuilding
) => {
  const { entry, created } = nestedMap(buildings, id);
  for (const field of BUILDING_FIELDS) {
    const changed = created || prev === undefined || prev[field] !== next[field];
    if (changed && entry.get(field) !== next[field]) {
      entry.set(field, next[field]);
    }
  }
};

/**
 * Writes the smallest key-level change between `before` and `next`.
 * Unchanged tile and building fields stay untouched so two players editing
 * different cells (or different fields of one cell) merge.
 */
const writeVillageDiff = (
  ydoc: Y.Doc,
  before: VillageWorld | null,
  next: VillageWorld
) => {
  const root = ydoc.getMap<unknown>(YJS_VILLAGE_ROOT);

  for (const field of META_FIELDS) {
    if (before && before[field] === next[field]) continue;
    if (root.get(field) !== next[field]) root.set(field, next[field]);
  }

  const tiles = ensureChildMap(root, "tiles");
  const desiredTiles = new Map<string, VillageTile>();
  for (const [key, tile] of Object.entries(next.tiles)) {
    if (!parseTileKey(key)) continue;
    const parsed = VillageTileSchema.safeParse(tile);
    if (!parsed.success || isDefaultWaterTile(parsed.data)) continue;
    desiredTiles.set(key, parsed.data);
  }
  for (const key of Array.from(tiles.keys())) {
    if (!desiredTiles.has(key)) tiles.delete(key);
  }
  for (const [key, tile] of desiredTiles) {
    syncTile(tiles, key, before?.tiles[key], tile);
  }

  const buildings = ensureChildMap(root, "buildings");
  const desiredIds = new Set(Object.keys(next.buildings));
  for (const id of Array.from(buildings.keys())) {
    if (!desiredIds.has(id)) buildings.delete(id);
  }
  for (const [id, building] of Object.entries(next.buildings)) {
    const parsed = VillageBuildingSchema.safeParse(building);
    if (!parsed.success) continue;
    syncBuilding(buildings, id, before?.buildings[id], parsed.data);
  }

  const previousStains = before?.pentimentoStains ?? [];
  const nextStains = next.pentimentoStains ?? [];
  if (JSON.stringify(previousStains) !== JSON.stringify(nextStains)) {
    if (nextStains.length > 0) {
      root.set(
        "pentimentoStains",
        nextStains.slice(-PENTIMENTO_MAX_STAINS).map((stain) => ({ ...stain }))
      );
    } else {
      root.delete("pentimentoStains");
    }
  }

  const previousEntries = before?.storybookEntries ?? [];
  const nextEntries = next.storybookEntries ?? [];
  if (JSON.stringify(previousEntries) !== JSON.stringify(nextEntries)) {
    if (nextEntries.length > 0) {
      root.set(
        "storybookEntries",
        nextEntries.slice(-STORYBOOK_MAX_ENTRIES).map((entry) => ({
          ...entry,
          lines: [entry.lines[0], entry.lines[1]] as [string, string],
        }))
      );
    } else {
      root.delete("storybookEntries");
    }
  }
};

/** Replaces the village root with `world` inside one transaction. */
export const writeVillageWorldToYDoc = (
  ydoc: Y.Doc,
  world: VillageWorld,
  origin?: unknown
): void => {
  const before = readVillageWorldFromYDoc(ydoc);
  ydoc.transact(() => {
    writeVillageDiff(ydoc, before, world);
  }, origin);
};

/** Returns the stored village, or seeds one from `createStarterVillage`. */
export const ensureVillageInYDoc = (
  ydoc: Y.Doc,
  preset?: VillagePresetId
): VillageWorld => {
  const existing = readVillageWorldFromYDoc(ydoc);
  if (existing) return existing;
  const world = createStarterVillage(preset);
  writeVillageWorldToYDoc(ydoc, world);
  return readVillageWorldFromYDoc(ydoc) ?? world;
};

/**
 * Applies one village command and commits only the cells, buildings, and
 * metadata that actually changed.
 */
export const applyVillageCommandToYDoc = (
  ydoc: Y.Doc,
  command: VillageCommand,
  origin?: unknown
): VillageWorld => {
  const before = readVillageWorldFromYDoc(ydoc);
  const next = applyVillageCommand(before ?? blankVillage(), command);
  ydoc.transact(() => {
    writeVillageDiff(ydoc, before, next);
  }, origin);
  return next;
};

/** Base64 Yjs update for a village world. The scene root is left unused. */
export const encodeVillageWorld = (world: VillageWorld): string => {
  const ydoc = new Y.Doc();
  writeVillageWorldToYDoc(ydoc, world);
  const encoded = fromUint8Array(Y.encodeStateAsUpdate(ydoc));
  ydoc.destroy();
  return encoded;
};

/** Decodes a base64 village update. Returns null when the payload is empty or invalid. */
export const decodeVillageWorld = (base64: string): VillageWorld | null => {
  if (!base64) return null;
  const ydoc = new Y.Doc();
  try {
    Y.applyUpdate(ydoc, toUint8Array(base64));
    return readVillageWorldFromYDoc(ydoc);
  } catch {
    return null;
  } finally {
    ydoc.destroy();
  }
};

/**
 * Shared deck cursor and living-card counters for a co-op room.
 * Stored on `root.get("game")` so village world reads keep ignoring it.
 */
export interface VillageRoomGameState {
  deckSeed: number;
  drawCursor: number;
  servedCount: number;
  cardsPlayed: number;
  duskRemaining: number;
  dayElapsed: number;
  cycleCount: number;
}

export const DEFAULT_VILLAGE_GAME_STATE: VillageRoomGameState = {
  deckSeed: 42,
  drawCursor: 0,
  servedCount: 0,
  cardsPlayed: 0,
  duskRemaining: 0,
  dayElapsed: 0,
  cycleCount: 0,
};

const GAME_FIELDS = [
  "deckSeed",
  "drawCursor",
  "servedCount",
  "cardsPlayed",
  "duskRemaining",
  "dayElapsed",
  "cycleCount",
] as const;

const MONOTONIC_GAME_FIELDS = [
  "servedCount",
  "cardsPlayed",
  "drawCursor",
  "cycleCount",
] as const;

const isFiniteNonNegative = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

const readGameField = (
  game: Y.Map<unknown>,
  field: keyof VillageRoomGameState
): number => {
  const value = game.get(field);
  return isFiniteNonNegative(value) ? value : DEFAULT_VILLAGE_GAME_STATE[field];
};

const readGameMap = (game: Y.Map<unknown>): VillageRoomGameState => ({
  deckSeed: readGameField(game, "deckSeed"),
  drawCursor: readGameField(game, "drawCursor"),
  servedCount: readGameField(game, "servedCount"),
  cardsPlayed: readGameField(game, "cardsPlayed"),
  duskRemaining: readGameField(game, "duskRemaining"),
  dayElapsed: readGameField(game, "dayElapsed"),
  cycleCount: readGameField(game, "cycleCount"),
});

const writeGameMap = (game: Y.Map<unknown>, next: VillageRoomGameState) => {
  for (const field of GAME_FIELDS) {
    if (game.get(field) !== next[field]) game.set(field, next[field]);
  }
};

/**
 * Reads the room's shared card-hand counters. Missing, empty, or invalid
 * values fall back to {@link DEFAULT_VILLAGE_GAME_STATE}. Does not create
 * the village root.
 */
export const readVillageGameStateFromYDoc = (ydoc: Y.Doc): VillageRoomGameState => {
  if (!ydoc.share.has(YJS_VILLAGE_ROOT)) return { ...DEFAULT_VILLAGE_GAME_STATE };
  const root = ydoc.getMap<unknown>(YJS_VILLAGE_ROOT);
  const game = root.get("game");
  if (!(game instanceof Y.Map)) return { ...DEFAULT_VILLAGE_GAME_STATE };
  return readGameMap(game);
};

const mergeGamePatch = (
  current: VillageRoomGameState,
  patch: Partial<VillageRoomGameState>
): VillageRoomGameState => {
  const incomingSeed = patch.deckSeed;
  const seedChanges =
    incomingSeed !== undefined &&
    isFiniteNonNegative(incomingSeed) &&
    incomingSeed !== current.deckSeed;

  const next: VillageRoomGameState =
    seedChanges && isFiniteNonNegative(incomingSeed)
      ? { ...DEFAULT_VILLAGE_GAME_STATE, deckSeed: incomingSeed }
      : { ...current };

  if (!seedChanges && isFiniteNonNegative(incomingSeed)) {
    next.deckSeed = incomingSeed;
  }

  for (const field of MONOTONIC_GAME_FIELDS) {
    const incoming = patch[field];
    if (!isFiniteNonNegative(incoming)) continue;
    if (!seedChanges && incoming < current[field]) continue;
    next[field] = incoming;
  }

  if (isFiniteNonNegative(patch.duskRemaining)) {
    next.duskRemaining = patch.duskRemaining;
  }

  if (isFiniteNonNegative(patch.dayElapsed)) {
    next.dayElapsed = patch.dayElapsed;
  }

  return next;
};

/**
 * Merges a game-state patch inside one transaction.
 * `servedCount`, `cardsPlayed`, `drawCursor`, and `cycleCount` only move
 * forward, unless `deckSeed` changes and resets the run. `duskRemaining`
 * and `dayElapsed` accept any finite value at or above `0`. A new
 * `deckSeed` resets both to `0` before the rest of the patch is applied.
 */
export const updateVillageGameStateInYDoc = (
  ydoc: Y.Doc,
  patch: Partial<VillageRoomGameState>,
  origin?: unknown
): VillageRoomGameState => {
  let result: VillageRoomGameState = { ...DEFAULT_VILLAGE_GAME_STATE };
  ydoc.transact(() => {
    const root = ydoc.getMap<unknown>(YJS_VILLAGE_ROOT);
    const game = ensureChildMap(root, "game");
    const next = mergeGamePatch(readGameMap(game), patch);
    writeGameMap(game, next);
    result = next;
  }, origin);
  return result;
};

/**
 * Reserves the next `count` draw cursors for this client and returns the
 * first one. Peers that sync before their own claim receive a later cursor.
 */
export const claimNextDeckCursorInYDoc = (
  ydoc: Y.Doc,
  count = 1,
  origin?: unknown
): { seed: number; startCursor: number } => {
  const amount = isFiniteNonNegative(count) && count >= 1 ? Math.floor(count) : 1;
  let seed = DEFAULT_VILLAGE_GAME_STATE.deckSeed;
  let startCursor = DEFAULT_VILLAGE_GAME_STATE.drawCursor;
  ydoc.transact(() => {
    const root = ydoc.getMap<unknown>(YJS_VILLAGE_ROOT);
    const game = ensureChildMap(root, "game");
    const current = readGameMap(game);
    seed = current.deckSeed;
    startCursor = current.drawCursor;
    writeGameMap(game, { ...current, drawCursor: startCursor + amount });
  }, origin);
  return { seed, startCursor };
};

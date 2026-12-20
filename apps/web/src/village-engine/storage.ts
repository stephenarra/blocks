/**
 * Persistence and postcard capture helpers for the clean village engine.
 *
 * Only terrain cells that differ from the deterministic seed baseline are
 * stored, keeping saved payloads small and resilient to baseline tweaks.
 */

import {
  GRID_SIZE,
  coordKey,
  createVillageWorld,
  type TerrainKind,
  type VillageWorldState,
} from "./world";

export const STORAGE_KEY = "blocks.village.v1";

export interface SerializedVillage {
  v: 1;
  seed: number;
  heights: Array<[string, number]>;
  terrainOverrides: Array<[string, TerrainKind]>;
  trees: string[];
}

const TERRAIN_ELEVATIONS: Record<TerrainKind, number> = {
  water: -0.18,
  bank: 0.02,
  meadow: 0.08,
  hill: 0.55,
};

const TERRAIN_KINDS: ReadonlySet<string> = new Set<TerrainKind>([
  "water",
  "bank",
  "meadow",
  "hill",
]);

const PAPER_BORDER_COLOR = "#f6eedb";
const FRAME_INK_COLOR = "#3d2e24";
const CAPTION_INK_COLOR = "#4a3a2d";
const BORDER_TOP = 36;
const BORDER_SIDES = 36;
const BORDER_BOTTOM = 64;

function isTerrainKind(value: unknown): value is TerrainKind {
  return typeof value === "string" && TERRAIN_KINDS.has(value);
}

function parseCoordKey(key: string): { x: number; z: number } | null {
  const match = /^(\d+),(\d+)$/.exec(key);
  if (!match) return null;
  const x = Number(match[1]!);
  const z = Number(match[2]!);
  if (!Number.isInteger(x) || !Number.isInteger(z)) return null;
  if (x < 0 || z < 0 || x >= GRID_SIZE || z >= GRID_SIZE) return null;
  if (coordKey(x, z) !== key) return null;
  return { x, z };
}

function parseHeights(value: unknown): Array<[string, number]> | null {
  if (!Array.isArray(value)) return null;
  const entries: Array<[string, number]> = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const key: unknown = entry[0];
    const height: unknown = entry[1];
    if (typeof key !== "string" || !parseCoordKey(key)) return null;
    if (
      typeof height !== "number" ||
      !Number.isFinite(height) ||
      height < 0
    ) {
      return null;
    }
    entries.push([key, height]);
  }
  return entries;
}

function parseTerrainOverrides(
  value: unknown
): Array<[string, TerrainKind]> | null {
  if (!Array.isArray(value)) return null;
  const entries: Array<[string, TerrainKind]> = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const key: unknown = entry[0];
    const kind: unknown = entry[1];
    if (typeof key !== "string" || !parseCoordKey(key)) return null;
    if (!isTerrainKind(kind)) return null;
    entries.push([key, kind]);
  }
  return entries;
}

function parseTrees(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const trees: string[] = [];
  for (const key of value) {
    if (typeof key !== "string" || !parseCoordKey(key)) return null;
    trees.push(key);
  }
  return trees;
}

export function serializeVillageState(state: VillageWorldState): string {
  const baseline = createVillageWorld(state.seed).getState();
  const terrainOverrides: Array<[string, TerrainKind]> = [];

  for (let z = 0; z < state.terrain.length; z += 1) {
    const row = state.terrain[z];
    if (!row) continue;
    for (let x = 0; x < row.length; x += 1) {
      const cell = row[x];
      if (!cell) continue;
      const baselineKind = baseline.terrain[z]?.[x]?.kind;
      if (cell.kind !== baselineKind) {
        terrainOverrides.push([coordKey(x, z), cell.kind]);
      }
    }
  }

  const payload: SerializedVillage = {
    v: 1,
    seed: state.seed,
    heights: [...state.heights.entries()],
    terrainOverrides,
    trees: [...state.trees],
  };
  return JSON.stringify(payload);
}

export function deserializeVillageState(
  raw: string
): VillageWorldState | null {
  if (typeof raw !== "string") return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (record.v !== 1) return null;
  if (typeof record.seed !== "number" || !Number.isFinite(record.seed)) {
    return null;
  }

  const heights = parseHeights(record.heights);
  if (!heights) return null;

  const terrainOverrides = parseTerrainOverrides(record.terrainOverrides);
  if (!terrainOverrides) return null;

  const trees = parseTrees(record.trees);
  if (!trees) return null;

  const state = createVillageWorld(record.seed).getState();
  state.heights.clear();

  for (const [key, kind] of terrainOverrides) {
    const coord = parseCoordKey(key);
    if (!coord) return null;
    const row = state.terrain[coord.z];
    if (!row) return null;
    row[coord.x] = { kind, elevation: TERRAIN_ELEVATIONS[kind] };
  }

  for (const [key, height] of heights) {
    state.heights.set(key, height);
  }

  state.trees = new Set(trees);

  return state;
}

function getLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveVillageToStorage(state: VillageWorldState): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, serializeVillageState(state));
    return true;
  } catch {
    return false;
  }
}

export function loadVillageFromStorage(): VillageWorldState | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    return deserializeVillageState(raw);
  } catch {
    return null;
  }
}

export function clearVillageStorage(): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    return;
  }
}

export function capturePostcardDataUrl(
  canvas: HTMLCanvasElement,
  caption = "Little Glade"
): string | null {
  const doc =
    canvas.ownerDocument ??
    (typeof document !== "undefined" ? document : null);
  if (!doc) return null;

  const width = canvas.width;
  const height = canvas.height;
  const outWidth = width + BORDER_SIDES * 2;
  const outHeight = height + BORDER_TOP + BORDER_BOTTOM;

  try {
    const offscreen = doc.createElement("canvas");
    offscreen.width = outWidth;
    offscreen.height = outHeight;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;

    // Warm cream cotton-paper border.
    ctx.fillStyle = PAPER_BORDER_COLOR;
    ctx.fillRect(0, 0, outWidth, outHeight);

    // The painted canvas itself.
    ctx.drawImage(canvas, BORDER_SIDES, BORDER_TOP, width, height);

    // Subtle hairline walnut frame around the image.
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = FRAME_INK_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(
      BORDER_SIDES + 0.5,
      BORDER_TOP + 0.5,
      Math.max(0, width - 1),
      Math.max(0, height - 1)
    );
    ctx.restore();

    // Quiet italic serif caption centered in the bottom margin.
    ctx.fillStyle = CAPTION_INK_COLOR;
    ctx.font =
      'italic 20px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      caption,
      outWidth / 2,
      BORDER_TOP + height + BORDER_BOTTOM / 2
    );

    return offscreen.toDataURL("image/png");
  } catch {
    return null;
  }
}

export function downloadPostcard(
  canvas: HTMLCanvasElement,
  filename = "little-glade-postcard.png"
): boolean {
  const dataUrl = capturePostcardDataUrl(canvas);
  if (!dataUrl) return false;
  if (typeof document === "undefined") return false;

  try {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    link.rel = "noopener";
    if (document.body) {
      document.body.appendChild(link);
    }
    link.click();
    link.remove();
    return true;
  } catch {
    return false;
  }
}

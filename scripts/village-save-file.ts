/**
 * Local file transport for the headless village session (CLI + MCP).
 *
 * The village runtime persists through the browser-safe save
 * helpers, which look for `window.localStorage`. Headless scripts install a
 * tiny in-memory shim so the same v2 village save JSON can be staged from a
 * file for resume and written back after edits/steps.
 */

import fs from "node:fs";
import path from "node:path";

import {
  createVillageSession,
  type VillageSession,
  type VillageSessionOptions,
} from "../apps/web/src/village-engine/session";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "../apps/web/src/village-engine/layouts";
import {
  parseVillageSave,
  villageStorageKeyFor,
  type VillageSaveV2,
} from "../apps/web/src/village-engine/save";

const memoryStorage = new Map<string, string>();

export function ensureHeadlessVillageStorage(): void {
  const globalObject = globalThis as unknown as {
    window?: { localStorage?: Storage } & Record<string, unknown>;
  };
  if (globalObject.window?.localStorage) return;
  const storage: Storage = {
    getItem: (key) => memoryStorage.get(key) ?? null,
    setItem: (key, value) => {
      memoryStorage.set(key, String(value));
    },
    removeItem: (key) => {
      memoryStorage.delete(key);
    },
    clear: () => {
      memoryStorage.clear();
    },
    key: (index) => [...memoryStorage.keys()][index] ?? null,
    get length() {
      return memoryStorage.size;
    },
  };
  const target = globalObject.window ?? {};
  target.localStorage = storage;
  globalObject.window = target;
}

export function createFreshVillageSession(
  options: Omit<VillageSessionOptions, "resume"> = {}
): VillageSession {
  ensureHeadlessVillageStorage();
  return createVillageSession(options);
}

export function readVillageSaveFile(filePath: string): VillageSaveV2 {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`file not found: ${filePath}`);
  }
  let raw: string;
  try {
    raw = fs.readFileSync(resolved, "utf8");
  } catch (error) {
    throw new Error(
      `could not read ${filePath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const save = parseVillageSave(raw);
  if (!save) {
    throw new Error(
      `invalid village v2 save JSON in ${filePath} (write one with --out)`
    );
  }
  return save;
}

export function loadVillageSessionFromFile(
  filePath: string,
  overrides: Omit<VillageSessionOptions, "resume"> = {}
): VillageSession {
  const save = readVillageSaveFile(filePath);
  const layout = normalizeVillageLayout(
    save.layout ?? DEFAULT_VILLAGE_LAYOUT_ID
  );
  const ecosystem = save.ecosystem === true;
  const landscape = save.landscape === true;
  const emergent = save.emergent === true;
  if (
    (overrides.seed !== undefined &&
      Math.floor(overrides.seed) !== save.seed) ||
    (overrides.layout !== undefined && overrides.layout !== layout) ||
    (overrides.ecosystem !== undefined && overrides.ecosystem !== ecosystem) ||
    (overrides.landscape !== undefined && overrides.landscape !== landscape) ||
    (overrides.emergent !== undefined && overrides.emergent !== emergent)
  ) {
    throw new Error(
      `saved village file ${filePath} uses seed ${save.seed}, layout ${layout}, ecosystem ${ecosystem}, landscape ${landscape}, emergent ${emergent}`
    );
  }
  ensureHeadlessVillageStorage();
  window.localStorage.setItem(villageStorageKeyFor(layout), JSON.stringify(save));
  const simProfile =
    ecosystem && landscape && emergent ? "living" : "logistics-only";
  return createVillageSession({
    seed: save.seed,
    layout: layout as VillageLayoutId,
    simProfile,
    resume: true,
  });
}

export function writeVillageSessionFile(
  filePath: string,
  session: VillageSession
): void {
  ensureHeadlessVillageStorage();
  const raw = session.serialize();
  if (raw === null) {
    throw new Error(
      "could not serialize village session (no storage slot available)"
    );
  }
  const resolved = path.resolve(process.cwd(), filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, raw + "\n");
}

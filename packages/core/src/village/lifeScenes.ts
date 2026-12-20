import {
  getTileAt,
  isInVillageBounds,
  VILLAGE_GRID_SIZE,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";

export const LIFE_SCENE_CAST = [
  "oren",
  "clara",
  "finch",
  "pip",
  "milo",
  "wren",
  "rook",
] as const;

export type LifeSceneVillagerId = (typeof LIFE_SCENE_CAST)[number];

export type LifeSceneKind =
  | "brook_picnic"
  | "market_morning"
  | "lantern_walk"
  | "housewarming";

export type LifeScenePhase = "gathering" | "active" | "ending";

export const MAX_BIG_SCENES = 1;
export const MAX_SMALL_SCENES = 1;
export const BIG_SCENE_GAP_SECONDS = 35;
export const SMALL_SCENE_GAP_SECONDS = 25;
export const NOTE_GAP_SECONDS = 45;

const FOG_LANTERN_THRESHOLD = 0.35;

export interface LifeSceneStepContext {
  isDusk?: boolean;
  fogIntensity?: number;
}

export interface ActiveLifeScene {
  id: string;
  kind: LifeSceneKind;
  title: string;
  big: boolean;
  noteworthy: boolean;
  urgent?: boolean;
  gx: number;
  gz: number;
  participants: string[];
  beganAt: number;
  duration: number;
  phase: LifeScenePhase;
}

export interface SceneRegister {
  step(dt: number, world: VillageWorld, context?: LifeSceneStepContext): void;
  triggerHousewarming(
    gx: number,
    gz: number,
    builderId: string
  ): ActiveLifeScene | null;
  getActiveScenes(): ActiveLifeScene[];
  getActiveNote(): ActiveLifeScene | null;
  dismissNote(sceneId: string): void;
  getCompletedScenes(): ActiveLifeScene[];
}

interface SceneSpec {
  kind: LifeSceneKind;
  title: string;
  big: boolean;
  noteworthy: boolean;
  urgent?: boolean;
  duration: number;
  minParticipants: number;
  maxParticipants: number;
}

const SCENE_SPECS: Record<LifeSceneKind, SceneSpec> = {
  brook_picnic: {
    kind: "brook_picnic",
    title: "A picnic by the brook",
    big: false,
    noteworthy: false,
    duration: 24,
    minParticipants: 2,
    maxParticipants: 3,
  },
  market_morning: {
    kind: "market_morning",
    title: "Market morning on the green",
    big: true,
    noteworthy: false,
    duration: 30,
    minParticipants: 3,
    maxParticipants: 4,
  },
  lantern_walk: {
    kind: "lantern_walk",
    title: "Lantern walk along the brook",
    big: true,
    noteworthy: true,
    duration: 32,
    minParticipants: 3,
    maxParticipants: 5,
  },
  housewarming: {
    kind: "housewarming",
    title: "Housewarming by the lane",
    big: true,
    noteworthy: true,
    urgent: false,
    duration: 28,
    minParticipants: 3,
    maxParticipants: 4,
  },
};

function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computePhase(elapsed: number, duration: number): LifeScenePhase {
  if (duration <= 0) return "ending";
  const ratio = elapsed / duration;
  if (ratio < 0.2) return "gathering";
  if (ratio < 0.8) return "active";
  return "ending";
}

function hasAdjacentWater(world: VillageWorld, gx: number, gz: number): boolean {
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  const width = world.width ?? VILLAGE_GRID_SIZE;
  const height = world.height ?? VILLAGE_GRID_SIZE;

  for (const [dx, dz] of dirs) {
    const nx = gx + dx;
    const nz = gz + dz;
    if (!isInVillageBounds(nx, nz, width, height)) continue;
    if (getTileAt(world, nx, nz).terrain === "water") {
      return true;
    }
  }
  return false;
}

function findBrookPicnicSpot(
  world: VillageWorld,
  rng: () => number
): { gx: number; gz: number } | null {
  const width = world.width ?? VILLAGE_GRID_SIZE;
  const height = world.height ?? VILLAGE_GRID_SIZE;
  const candidates: Array<{ gx: number; gz: number }> = [];

  for (let gz = 0; gz < height; gz++) {
    for (let gx = 0; gx < width; gx++) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water") continue;
      if (tile.foliage !== "flowers") continue;
      if (hasAdjacentWater(world, gx, gz)) {
        candidates.push({ gx, gz });
      }
    }
  }

  if (candidates.length === 0) return null;
  const idx = Math.floor(rng() * candidates.length);
  return candidates[idx] ?? candidates[0] ?? null;
}

function findMarketSpot(
  world: VillageWorld,
  rng: () => number
): { gx: number; gz: number } | null {
  const markets: VillageBuilding[] = Object.values(world.buildings).filter(
    (b) => b.kind === "market"
  );
  if (markets.length === 0) return null;
  markets.sort((a, b) => a.id.localeCompare(b.id));
  const idx = Math.floor(rng() * markets.length);
  const chosen = markets[idx] ?? markets[0];
  return chosen ? { gx: chosen.gx, gz: chosen.gz } : null;
}

function findLanternWalkSpot(
  world: VillageWorld,
  rng: () => number
): { gx: number; gz: number } | null {
  const width = world.width ?? VILLAGE_GRID_SIZE;
  const height = world.height ?? VILLAGE_GRID_SIZE;
  const brookside: Array<{ gx: number; gz: number }> = [];

  for (let gz = 0; gz < height; gz++) {
    for (let gx = 0; gx < width; gx++) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water") continue;
      if (hasAdjacentWater(world, gx, gz)) {
        brookside.push({ gx, gz });
      }
    }
  }

  if (brookside.length > 0) {
    const idx = Math.floor(rng() * brookside.length);
    return brookside[idx] ?? brookside[0] ?? null;
  }

  const townCenter = Object.values(world.buildings).find(
    (b) => b.kind === "town_center"
  );
  if (townCenter) {
    return { gx: townCenter.gx, gz: townCenter.gz };
  }

  return null;
}

function cloneScene(scene: ActiveLifeScene): ActiveLifeScene {
  return {
    ...scene,
    participants: [...scene.participants],
  };
}

export function createSceneRegister(seed: number): SceneRegister {
  const rng = createRng(seed);
  let now = 0;
  let nextSeq = 1;

  const activeScenes: ActiveLifeScene[] = [];
  const completedScenes: ActiveLifeScene[] = [];
  const dismissedNoteIds = new Set<string>();

  let activeNoteSceneId: string | null = null;
  let lastBigSceneEndedAt = Number.NEGATIVE_INFINITY;
  let lastSmallSceneEndedAt = Number.NEGATIVE_INFINITY;
  let lastNoteShownAt = Number.NEGATIVE_INFINITY;

  function getBusyVillagers(): Set<string> {
    const busy = new Set<string>();
    for (const scene of activeScenes) {
      for (const participant of scene.participants) {
        busy.add(participant);
      }
    }
    return busy;
  }

  function pickParticipants(
    minCount: number,
    maxCount: number,
    requiredFirst?: string
  ): string[] | null {
    const busy = getBusyVillagers();
    const chosen: string[] = [];

    if (requiredFirst) {
      if (busy.has(requiredFirst)) {
        return null;
      }
      chosen.push(requiredFirst);
    }

    const available = LIFE_SCENE_CAST.filter(
      (id) => !busy.has(id) && id !== requiredFirst
    );

    const neededMin = Math.max(0, minCount - chosen.length);
    if (available.length < neededMin) {
      return null;
    }

    // Deterministic Fisher-Yates shuffle on available cast
    const pool: string[] = [...available];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }

    const span = Math.max(0, maxCount - minCount);
    const targetCount = Math.min(
      LIFE_SCENE_CAST.length,
      minCount + (span > 0 ? Math.floor(rng() * (span + 1)) : 0)
    );
    const extraCount = Math.min(pool.length, Math.max(0, targetCount - chosen.length));
    for (let i = 0; i < extraCount; i++) {
      chosen.push(pool[i]!);
    }

    return chosen;
  }

  function canStartBigScene(): boolean {
    const activeBigCount = activeScenes.filter((s) => s.big).length;
    if (activeBigCount >= MAX_BIG_SCENES) return false;
    if (now - lastBigSceneEndedAt < BIG_SCENE_GAP_SECONDS) return false;
    return true;
  }

  function canStartSmallScene(): boolean {
    const activeSmallCount = activeScenes.filter((s) => !s.big).length;
    if (activeSmallCount >= MAX_SMALL_SCENES) return false;
    if (now - lastSmallSceneEndedAt < SMALL_SCENE_GAP_SECONDS) return false;
    return true;
  }

  function maybeSurfaceNote(scene: ActiveLifeScene): void {
    if (!scene.noteworthy) return;
    if (activeNoteSceneId !== null) return;
    if (now - lastNoteShownAt < NOTE_GAP_SECONDS) return;
    activeNoteSceneId = scene.id;
    lastNoteShownAt = now;
  }

  function startScene(
    spec: SceneSpec,
    gx: number,
    gz: number,
    requiredFirst?: string
  ): ActiveLifeScene | null {
    const participants = pickParticipants(
      spec.minParticipants,
      spec.maxParticipants,
      requiredFirst
    );
    if (!participants) return null;

    const scene: ActiveLifeScene = {
      id: `scene_${spec.kind}_${nextSeq++}`,
      kind: spec.kind,
      title: spec.title,
      big: spec.big,
      noteworthy: spec.noteworthy,
      ...(spec.urgent !== undefined ? { urgent: spec.urgent } : {}),
      gx,
      gz,
      participants,
      beganAt: now,
      duration: spec.duration,
      phase: "gathering",
    };

    activeScenes.push(scene);
    maybeSurfaceNote(scene);
    return scene;
  }

  function advanceActiveScenes(): void {
    for (let i = activeScenes.length - 1; i >= 0; i--) {
      const scene = activeScenes[i]!;
      const elapsed = now - scene.beganAt;
      if (elapsed >= scene.duration) {
        scene.phase = "ending";
        activeScenes.splice(i, 1);
        completedScenes.push(cloneScene(scene));
        if (scene.big) {
          lastBigSceneEndedAt = now;
        } else {
          lastSmallSceneEndedAt = now;
        }
        if (activeNoteSceneId === scene.id) {
          activeNoteSceneId = null;
        }
      } else {
        scene.phase = computePhase(elapsed, scene.duration);
      }
    }
  }

  function step(
    dt: number,
    world: VillageWorld,
    context?: LifeSceneStepContext
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    now += dt;

    advanceActiveScenes();

    const isDusk = context?.isDusk ?? world.timeOfDay === "dusk";
    const fogIntensity = context?.fogIntensity ?? 0;
    const isFoggy = fogIntensity >= FOG_LANTERN_THRESHOLD;

    if (canStartBigScene()) {
      if (isDusk || isFoggy) {
        const spot = findLanternWalkSpot(world, rng);
        if (spot) {
          startScene(SCENE_SPECS.lantern_walk, spot.gx, spot.gz);
        }
      } else {
        const spot = findMarketSpot(world, rng);
        if (spot) {
          startScene(SCENE_SPECS.market_morning, spot.gx, spot.gz);
        }
      }
    }

    if (!isDusk && canStartSmallScene()) {
      const spot = findBrookPicnicSpot(world, rng);
      if (spot) {
        startScene(SCENE_SPECS.brook_picnic, spot.gx, spot.gz);
      }
    }
  }

  function triggerHousewarming(
    gx: number,
    gz: number,
    builderId: string
  ): ActiveLifeScene | null {
    if (!canStartBigScene()) return null;
    const started = startScene(SCENE_SPECS.housewarming, gx, gz, builderId);
    return started ? cloneScene(started) : null;
  }

  function getActiveScenes(): ActiveLifeScene[] {
    return activeScenes.map(cloneScene);
  }

  function getActiveNote(): ActiveLifeScene | null {
    if (!activeNoteSceneId) return null;
    if (dismissedNoteIds.has(activeNoteSceneId)) return null;
    const scene = activeScenes.find((s) => s.id === activeNoteSceneId);
    return scene ? cloneScene(scene) : null;
  }

  function dismissNote(sceneId: string): void {
    dismissedNoteIds.add(sceneId);
    if (activeNoteSceneId === sceneId) {
      activeNoteSceneId = null;
    }
  }

  function getCompletedScenes(): ActiveLifeScene[] {
    if (completedScenes.length === 0) return [];
    return completedScenes.splice(0, completedScenes.length);
  }

  return {
    step,
    triggerHousewarming,
    getActiveScenes,
    getActiveNote,
    dismissNote,
    getCompletedScenes,
  };
}

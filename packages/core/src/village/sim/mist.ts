/**
 * Color-Draining Fog ("The Pale Mist") core simulation module.
 * Pure, deterministic, zero-UI TypeScript (no React, Three.js, DOM, Math.random, or timers).
 */

export const MIST_MAX_BANKS = 3;
export const MIST_DEFAULT_WORLD_SIZE = 24;
export const MIST_DEFAULT_FIRST_SPAWN_SECONDS = 25;
export const MIST_DEFAULT_SPAWN_INTERVAL_SECONDS = 35;
export const MIST_DEFAULT_FADE_IN_FRACTION = 0.2;
export const MIST_DEFAULT_FADE_OUT_FRACTION = 0.25;
export const MIST_EROSION_THRESHOLD = 0.25;
export const MIST_EROSION_COOLDOWN_TICKS = 50;
export const MIST_EROSION_AMOUNT_SCALE = 0.12;

export interface VillageMistBank {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly intensity: number;
  readonly vx: number;
  readonly vz: number;
  readonly ageSeconds: number;
  readonly maxAgeSeconds: number;
}

export interface VillageWarmthSource {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly strength: number;
}

export interface VillageMistSiteRef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

export interface VillageMistErosionEvent {
  readonly siteId: string;
  readonly intensity: number;
  readonly amount: number;
  readonly tick: number;
}

export interface VillageMistState {
  readonly banks: readonly VillageMistBank[];
  readonly nextSpawnAtSeconds: number;
  readonly nextBankSeq: number;
  readonly erosionBySite: Readonly<Record<string, number>>;
  readonly lastErosionTickBySite: Readonly<Record<string, number>>;
}

export interface VillageMistStepInput {
  readonly dt: number;
  readonly elapsedSeconds: number;
  readonly tick: number;
  readonly seed: number;
  readonly worldSize?: number;
  readonly sites?: readonly VillageMistSiteRef[];
  readonly warmthSources?: readonly VillageWarmthSource[];
  readonly spawnIntervalSeconds?: number;
}

export interface VillageMistStepResult {
  readonly state: VillageMistState;
  readonly erosionEvents: readonly VillageMistErosionEvent[];
  readonly spawnedBank: VillageMistBank | null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function smoothstep01(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/** Deterministic uint32 hash returning a value in [0, 1). */
function hash01(seed: number, salt: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca77)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h / 4294967296;
}

function bankLifeEnvelope(ageSeconds: number, maxAgeSeconds: number): number {
  if (maxAgeSeconds <= 0 || ageSeconds <= 0 || ageSeconds >= maxAgeSeconds) {
    return 0;
  }
  const progress = ageSeconds / maxAgeSeconds;
  if (progress < MIST_DEFAULT_FADE_IN_FRACTION) {
    return smoothstep01(progress / MIST_DEFAULT_FADE_IN_FRACTION);
  }
  const fadeOutStart = 1 - MIST_DEFAULT_FADE_OUT_FRACTION;
  if (progress > fadeOutStart) {
    return smoothstep01((1 - progress) / MIST_DEFAULT_FADE_OUT_FRACTION);
  }
  return 1;
}

function spawnBank(
  seed: number,
  seq: number,
  worldSize: number
): VillageMistBank {
  const saltBase = seq * 17 + 1;
  const edge = Math.floor(hash01(seed, saltBase) * 4);
  const offset = 0.15 + hash01(seed, saltBase + 1) * 0.7;
  const speed = 0.28 + hash01(seed, saltBase + 2) * 0.32;
  const radius = 3.2 + hash01(seed, saltBase + 3) * 2.6;
  const maxAgeSeconds = 26 + hash01(seed, saltBase + 4) * 20;
  const driftJitter = (hash01(seed, saltBase + 5) - 0.5) * 0.24;

  let x = 0;
  let z = 0;
  let vx = 0;
  let vz = 0;

  if (edge === 0) {
    x = 0;
    z = offset * worldSize;
    vx = speed;
    vz = driftJitter;
  } else if (edge === 1) {
    x = worldSize;
    z = offset * worldSize;
    vx = -speed;
    vz = driftJitter;
  } else if (edge === 2) {
    x = offset * worldSize;
    z = 0;
    vx = driftJitter;
    vz = speed;
  } else {
    x = offset * worldSize;
    z = worldSize;
    vx = driftJitter;
    vz = -speed;
  }

  return {
    id: `mist_${seq}`,
    x,
    z,
    radius,
    intensity: 0,
    vx,
    vz,
    ageSeconds: 0,
    maxAgeSeconds,
  };
}

export function createVillageMistState(options?: {
  readonly firstSpawnSeconds?: number;
}): VillageMistState {
  const firstSpawnSeconds =
    options?.firstSpawnSeconds !== undefined &&
    Number.isFinite(options.firstSpawnSeconds)
      ? Math.max(0, options.firstSpawnSeconds)
      : MIST_DEFAULT_FIRST_SPAWN_SECONDS;

  return {
    banks: [],
    nextSpawnAtSeconds: firstSpawnSeconds,
    nextBankSeq: 1,
    erosionBySite: {},
    lastErosionTickBySite: {},
  };
}

/**
 * Computes the Pale Mist intensity (0..1) at world coordinate `(x, z)`.
 * Warmth sources reduce intensity smoothly inside their radius so hearths
 * and lanterns hold back the mist and let watercolor bloom back.
 */
export function getMistIntensityAt(
  state: VillageMistState,
  x: number,
  z: number,
  warmthSources: readonly VillageWarmthSource[] = []
): number {
  if (state.banks.length === 0) return 0;

  let combined = 0;
  for (const bank of state.banks) {
    if (bank.intensity <= 0 || bank.radius <= 0) continue;
    const dx = x - bank.x;
    const dz = z - bank.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= bank.radius) continue;
    const falloff = smoothstep01(1 - dist / bank.radius);
    const contribution = bank.intensity * falloff;
    combined = 1 - (1 - combined) * (1 - contribution);
  }

  if (combined <= 0 || warmthSources.length === 0) {
    return clamp01(combined);
  }

  let warmthFactor = 1;
  for (const source of warmthSources) {
    if (source.radius <= 0 || source.strength <= 0) continue;
    const dx = x - source.x;
    const dz = z - source.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= source.radius) continue;
    const falloff = smoothstep01(1 - dist / source.radius);
    const suppression = clamp01(source.strength) * falloff;
    warmthFactor *= 1 - suppression;
  }

  return clamp01(combined * warmthFactor);
}

/**
 * Advances active mist banks, spawns new bounded banks deterministically,
 * and emits erosion events for unshielded sites covered by strong mist.
 */
export function stepVillageMist(
  state: VillageMistState,
  input: VillageMistStepInput
): VillageMistStepResult {
  const dt = Number.isFinite(input.dt) ? Math.max(0, input.dt) : 0;
  const elapsedSeconds = Number.isFinite(input.elapsedSeconds)
    ? Math.max(0, input.elapsedSeconds)
    : 0;
  const tick = Number.isFinite(input.tick) ? Math.max(0, Math.floor(input.tick)) : 0;
  const worldSize =
    input.worldSize !== undefined && Number.isFinite(input.worldSize) && input.worldSize > 0
      ? input.worldSize
      : MIST_DEFAULT_WORLD_SIZE;
  const spawnIntervalSeconds =
    input.spawnIntervalSeconds !== undefined &&
    Number.isFinite(input.spawnIntervalSeconds)
      ? Math.max(1, input.spawnIntervalSeconds)
      : MIST_DEFAULT_SPAWN_INTERVAL_SECONDS;
  const sites = input.sites ?? [];
  const warmthSources = input.warmthSources ?? [];

  const nextBanks: VillageMistBank[] = [];
  for (const bank of state.banks) {
    const ageSeconds = bank.ageSeconds + dt;
    if (ageSeconds >= bank.maxAgeSeconds) continue;
    nextBanks.push({
      ...bank,
      x: bank.x + bank.vx * dt,
      z: bank.z + bank.vz * dt,
      ageSeconds,
      intensity: bankLifeEnvelope(ageSeconds, bank.maxAgeSeconds),
    });
  }

  let nextSpawnAtSeconds = state.nextSpawnAtSeconds;
  let nextBankSeq = state.nextBankSeq;
  let spawnedBank: VillageMistBank | null = null;

  if (elapsedSeconds >= nextSpawnAtSeconds) {
    if (nextBanks.length < MIST_MAX_BANKS) {
      spawnedBank = spawnBank(input.seed, nextBankSeq, worldSize);
      nextBanks.push(spawnedBank);
      nextBankSeq += 1;
    }
    nextSpawnAtSeconds = elapsedSeconds + spawnIntervalSeconds;
  }

  const nextStateBase: VillageMistState = {
    banks: nextBanks,
    nextSpawnAtSeconds,
    nextBankSeq,
    erosionBySite: state.erosionBySite,
    lastErosionTickBySite: state.lastErosionTickBySite,
  };

  if (sites.length === 0 || nextBanks.length === 0) {
    return {
      state: nextStateBase,
      erosionEvents: [],
      spawnedBank,
    };
  }

  const erosionEvents: VillageMistErosionEvent[] = [];
  let erosionBySite: Record<string, number> | null = null;
  let lastErosionTickBySite: Record<string, number> | null = null;

  for (const site of sites) {
    const lastTick = state.lastErosionTickBySite[site.id];
    if (lastTick !== undefined && tick - lastTick < MIST_EROSION_COOLDOWN_TICKS) {
      continue;
    }
    const intensity = getMistIntensityAt(nextStateBase, site.x, site.z, warmthSources);
    if (intensity < MIST_EROSION_THRESHOLD) continue;

    const amount = Number((intensity * MIST_EROSION_AMOUNT_SCALE).toFixed(4));
    if (amount <= 0) continue;

    if (erosionBySite === null) {
      erosionBySite = { ...state.erosionBySite };
    }
    if (lastErosionTickBySite === null) {
      lastErosionTickBySite = { ...state.lastErosionTickBySite };
    }

    const prev = erosionBySite[site.id] ?? 0;
    erosionBySite[site.id] = clamp01(prev + amount);
    lastErosionTickBySite[site.id] = tick;

    erosionEvents.push({
      siteId: site.id,
      intensity,
      amount,
      tick,
    });
  }

  return {
    state: {
      ...nextStateBase,
      erosionBySite: erosionBySite ?? state.erosionBySite,
      lastErosionTickBySite: lastErosionTickBySite ?? state.lastErosionTickBySite,
    },
    erosionEvents,
    spawnedBank,
  };
}

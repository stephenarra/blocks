import { getBuildingSpec } from "./catalog";
import { nextLandStep } from "./pathfinding";
import {
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  worldXZToGrid,
  type VillageBuilding,
  type VillageColorId,
  type VillageTile,
  type VillageWorld,
} from "./schema";

/**
 * Legacy shared-room dusk siege.
 *
 * Pastoral threats gather at the water's edge through the day, then
 * come ashore at dusk: mist on the roads, bramble against the walls,
 * crows over the roofs, and surge along the brook. Stone towers spend
 * ammo to answer them. Walls and gates hold until their hit points fall.
 * Local Play does not step this system; shared rooms retain it.
 */

export const WALL_MAX_HP = 4;
export const GATE_MAX_HP = 5;
export const BRIDGE_MAX_HP = 4;
export const TOWER_BASE_RANGE = 4.5;
export const TOWER_LV2_RANGE = 5.5;
export const TOWER_BASE_COOLDOWN = 1.1;
export const TOWER_LV2_COOLDOWN = 0.8;
/** Extra tower range when the tower tile sits at elevation 2 or 3. */
export const TOWER_HIGH_GROUND_RANGE_BONUS = 1.25;
export const BOLT_FLIGHT_SEC = 0.28;
export const BREACH_EVENT_TTL_SEC = 3.5;
/** Pause after the last raider falls before the web loop ends Dusk. */
export const DUSK_CLEAR_SETTLE_SEC = 1.4;
/** Safety ceiling so a live wave is not cut off early. */
export const DUSK_MAX_DURATION_SEC = 45;

const BREACH_RANGE = 0.58;
const WALL_ATTACK_SEC = 1;
const BUILDING_ATTACK_SEC = 1;
const BRIDGE_ATTACK_SEC = 1;
const BOAT_APPROACH_RATE = 0.55;
const BOAT_SPAWN_PROGRESS = 0.85;
const INITIAL_SPAWN_DELAY = 0.6;
const SPAWN_INTERVAL_SEC = 1.8;
const CELL_LOOKAHEAD = 0.51;
const RAIDER_BOB_RATE = 3.4;

const CARDINALS: readonly { dx: number; dz: number }[] = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
];

const RAID_TARGETS: ReadonlySet<VillageBuilding["kind"]> = new Set([
  "town_center",
  "cottage",
  "market",
  "mill",
]);

const CROW_MILL: ReadonlySet<VillageBuilding["kind"]> = new Set(["mill"]);
const CROW_MARKET: ReadonlySet<VillageBuilding["kind"]> = new Set(["market"]);
const CROW_COTTAGE: ReadonlySet<VillageBuilding["kind"]> = new Set(["cottage"]);
const TOWN_CENTER_KIND: ReadonlySet<VillageBuilding["kind"]> = new Set([
  "town_center",
]);

export type PastoralThreatKind = "mist" | "bramble" | "crows" | "surge";

/** Speed multiplier applied to the wave's base raider speed. */
export const THREAT_SPEED_SCALE: Record<PastoralThreatKind, number> = {
  mist: 1,
  bramble: 0.72,
  crows: 1.35,
  surge: 1.05,
};

const THREAT_LABELS: Record<PastoralThreatKind, string> = {
  mist: "Twilight Mist",
  bramble: "Bramble-Tumble",
  crows: "Crow Flock",
  surge: "River Surge",
};

const THREAT_HINTS: Record<PastoralThreatKind, string> = {
  mist: "Crosses open meadow · Stopped by cliffs and walls",
  bramble: "Chews through walls · Cannot climb cliffs",
  crows: "Flies over walls · Targets mills",
  surge: "Rushes river · Watch riverbanks",
};

export const getThreatKindLabel = (kind: PastoralThreatKind): string =>
  THREAT_LABELS[kind];

export const getThreatKindHint = (kind: PastoralThreatKind): string =>
  THREAT_HINTS[kind];

const readThreatKind = (value: unknown): PastoralThreatKind => {
  if (
    value === "mist" ||
    value === "bramble" ||
    value === "crows" ||
    value === "surge"
  ) {
    return value;
  }
  return "mist";
};

const threatKindForBuoy = (
  wave: number,
  index: number,
  nearWater: boolean
): PastoralThreatKind => {
  if (wave <= 1) return "mist";
  if (wave === 2) return index === 1 ? "crows" : "mist";
  const cycle: readonly PastoralThreatKind[] = [
    "bramble",
    "crows",
    "surge",
    "mist",
  ];
  const slot = Math.abs(Math.floor(index + (wave - 3))) % cycle.length;
  const picked = cycle[slot] ?? "mist";
  if (picked === "surge" && !nearWater) return "bramble";
  return picked;
};

const touchesWater = (world: VillageWorld, gx: number, gz: number): boolean => {
  if (getTileAt(world, gx, gz).terrain === "water") return true;
  for (const step of CARDINALS) {
    const nx = gx + step.dx;
    const nz = gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (getTileAt(world, nx, nz).terrain === "water") return true;
  }
  return false;
};

export interface VillageThreatBuoy {
  id: string;
  gx: number;
  gz: number;
  wave: number;
  raiderCount: number;
  landGx: number;
  landGz: number;
  spawnedCount: number;
  nextSpawnIn: number;
  /** 0 offshore during Day. Eases toward 1 as the skiff sails in at Dusk. */
  boatProgress: number;
  /** Missing on older saves. Readers treat that as mist. */
  threatKind?: PastoralThreatKind;
}

export interface VillageRaider {
  id: string;
  gx: number;
  gz: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  hp: number;
  maxHp: number;
  speed: number;
  targetId: string | null;
  heading: number;
  bobPhase: number;
  attackCooldown: number;
  /** Missing on older saves. Readers treat that as mist. */
  threatKind?: PastoralThreatKind;
}

export interface VillageBolt {
  id: string;
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  progress: number;
}

export interface VillageBreachEvent {
  id: string;
  gx: number;
  gz: number;
  buildingKind: VillageBuilding["kind"];
  at: number;
  /** True when the hit reduced a building or bridge to 0 HP (ruined until Dawn). */
  ruined?: boolean;
  /** True when a bridge collapsed under a Surge / raider attack. */
  isBridge?: boolean;
}

export interface VillageCombatState {
  villageHearts: number;
  maxHearts: number;
  towerAmmo: Record<string, number>;
  wallHp: Record<string, number>;
  /** Current hit points per building id. 0 = ruined until Dawn auto-repair. */
  buildingHp: Record<string, number>;
  /** Current hit points per bridge tile key (`"gx,gz"`). 0 = collapsed until Dawn. */
  bridgeHp: Record<string, number>;
  /** Building ids reduced to 0 HP during the active Dusk wave. */
  ruinedBuildingIds: string[];
  /** Snapshot of buildings that ended the previous Dusk ruined (for Dawn payout). */
  lastDuskRuinedIds: string[];
  buoys: VillageThreatBuoy[];
  raiders: VillageRaider[];
  bolts: VillageBolt[];
  recentBreaches: VillageBreachEvent[];
  wave: number;
  raidersDefeated: number;
  breachesThisWave: number;
  gameOver: boolean;
  towerCooldowns: Record<string, number>;
  nextCombatSeq: number;
  wasDusk: boolean;
}

export interface VillageDefeatEvent {
  gx: number;
  gz: number;
  color: VillageColorId;
}

export interface VillageCombatStepResult {
  combat: VillageCombatState;
  defeatedCount: number;
  breachedCount: number;
  defeatedEvents: VillageDefeatEvent[];
}

export const createVillageCombatState = (): VillageCombatState => ({
  villageHearts: 10,
  maxHearts: 10,
  towerAmmo: {},
  wallHp: {},
  buildingHp: {},
  bridgeHp: {},
  ruinedBuildingIds: [],
  lastDuskRuinedIds: [],
  buoys: [],
  raiders: [],
  bolts: [],
  recentBreaches: [],
  wave: 1,
  raidersDefeated: 0,
  breachesThisWave: 0,
  gameOver: false,
  towerCooldowns: {},
  nextCombatSeq: 1,
  wasDusk: false,
});

/**
 * True once every planned raider has come ashore and none are still on the meadow.
 * The web loop then waits `DUSK_CLEAR_SETTLE_SEC` before ending Dusk.
 */
export const isDuskWaveCleared = (combat: VillageCombatState): boolean =>
  combat.buoys.length > 0 &&
  combat.buoys.every((buoy) => buoy.spawnedCount >= buoy.raiderCount) &&
  combat.raiders.length === 0;

export interface VillageCombatLimits {
  maxHp: number;
  ammoCap: number;
}

/**
 * Hit points and magazine size for a building.
 * A second-story stone tower holds two extra rounds and two extra hit points.
 */
export const getBuildingCombatLimits = (
  building: Pick<VillageBuilding, "kind" | "floors">
): VillageCombatLimits => {
  const spec = getBuildingSpec(building.kind);
  if (building.kind === "tower" && building.floors >= 2) {
    return { maxHp: spec.maxHp + 2, ammoCap: spec.ammoCap + 2 };
  }
  return { maxHp: spec.maxHp, ammoCap: spec.ammoCap };
};

const isDefenseBuilding = (building: VillageBuilding): boolean =>
  getBuildingSpec(building.kind).role === "defense";

const clampAmmo = (value: number, cap: number): number => {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(cap, value);
};

const structureMaxHp = (tile: Pick<VillageTile, "hasPath">): number =>
  tile.hasPath ? GATE_MAX_HP : WALL_MAX_HP;

const clampStructureHp = (value: number, maxHp: number): number => {
  if (!Number.isFinite(value)) return maxHp;
  return Math.min(maxHp, Math.max(0, value));
};

const copyBuoy = (buoy: VillageThreatBuoy): VillageThreatBuoy => ({
  id: buoy.id,
  gx: buoy.gx,
  gz: buoy.gz,
  wave: buoy.wave,
  raiderCount: buoy.raiderCount,
  landGx: buoy.landGx ?? buoy.gx,
  landGz: buoy.landGz ?? buoy.gz,
  spawnedCount: buoy.spawnedCount ?? 0,
  nextSpawnIn: buoy.nextSpawnIn ?? INITIAL_SPAWN_DELAY,
  boatProgress: buoy.boatProgress ?? 0,
  threatKind: readThreatKind(buoy.threatKind),
});

const copyRaider = (raider: VillageRaider): VillageRaider => ({
  ...raider,
  heading: raider.heading ?? 0,
  bobPhase: raider.bobPhase ?? 0,
  attackCooldown: raider.attackCooldown ?? 0,
  threatKind: readThreatKind(raider.threatKind),
});

const copyBolt = (bolt: VillageBolt): VillageBolt => ({ ...bolt });

const findTownCenter = (world: VillageWorld): VillageBuilding | null => {
  const direct = world.buildings["town_center"];
  if (direct && direct.kind === "town_center") return direct;
  const found = Object.values(world.buildings)
    .filter((b) => b.kind === "town_center")
    .sort((a, b) => a.id.localeCompare(b.id));
  return found[0] ?? null;
};

/**
 * Aligns tower magazines, wall/gate HP, building HP, and bridge HP with the map.
 * When a Town Hall (`town_center`) exists, `villageHearts` and `maxHearts` mirror
 * its HP so Game Over happens only when the Town Hall falls.
 */
export const syncVillageCombatState = (
  world: VillageWorld,
  state: VillageCombatState = createVillageCombatState()
): VillageCombatState => {
  const towerAmmo: Record<string, number> = {};
  const buildingHp: Record<string, number> = {};
  for (const building of Object.values(world.buildings)) {
    const limits = getBuildingCombatLimits(building);
    const currentHp = state.buildingHp?.[building.id];
    buildingHp[building.id] =
      currentHp === undefined || !Number.isFinite(currentHp)
        ? limits.maxHp
        : clampStructureHp(currentHp, limits.maxHp);

    if (!isDefenseBuilding(building)) continue;
    const current = state.towerAmmo[building.id];
    towerAmmo[building.id] =
      current === undefined
        ? Math.min(2, limits.ammoCap)
        : clampAmmo(current, limits.ammoCap);
  }

  const wallHp: Record<string, number> = {};
  const bridgeHp: Record<string, number> = {};
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.hasWall) {
      const maxHp = structureMaxHp(tile);
      const current = state.wallHp[key];
      wallHp[key] =
        current === undefined || !Number.isFinite(current)
          ? maxHp
          : clampStructureHp(current, maxHp);
    }
    if (tile.terrain === "water" && tile.hasPath) {
      const current = state.bridgeHp?.[key];
      bridgeHp[key] =
        current === undefined || !Number.isFinite(current)
          ? BRIDGE_MAX_HP
          : clampStructureHp(current, BRIDGE_MAX_HP);
    }
  }

  const townCenter = findTownCenter(world);
  const maxHearts = townCenter
    ? getBuildingCombatLimits(townCenter).maxHp
    : state.maxHearts;
  const villageHearts = townCenter
    ? (buildingHp[townCenter.id] ?? maxHearts)
    : state.villageHearts;

  return {
    villageHearts,
    maxHearts,
    towerAmmo,
    wallHp,
    buildingHp,
    bridgeHp,
    ruinedBuildingIds: [...(state.ruinedBuildingIds ?? [])],
    lastDuskRuinedIds: [...(state.lastDuskRuinedIds ?? [])],
    buoys: state.buoys.map(copyBuoy),
    raiders: state.raiders.map(copyRaider),
    bolts: state.bolts.map(copyBolt),
    recentBreaches: (state.recentBreaches ?? []).map((entry) => ({ ...entry })),
    wave: state.wave ?? 1,
    raidersDefeated: state.raidersDefeated ?? 0,
    breachesThisWave: state.breachesThisWave ?? 0,
    gameOver: state.gameOver ?? false,
    towerCooldowns: { ...(state.towerCooldowns ?? {}) },
    nextCombatSeq: state.nextCombatSeq ?? 1,
    wasDusk: state.wasDusk ?? false,
  };
};

const mixCoord = (
  seed: number,
  wave: number,
  gx: number,
  gz: number
): number => {
  let h = (seed >>> 0) ^ Math.imul((wave + 1) | 0, 0x9e3779b1);
  h = Math.imul(h ^ ((gx + 1) | 0), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ ((gz + 1) | 0), 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};

interface ShoreSpot {
  gx: number;
  gz: number;
  landGx: number;
  landGz: number;
  angle: number;
  hash: number;
}

const buoyCountForWave = (wave: number): number =>
  wave <= 1 ? 1 : Math.min(3, 1 + Math.floor(wave / 2));

const raiderCountForWave = (wave: number): number =>
  wave <= 1 ? 2 : Math.min(5, 1 + Math.floor((wave + 1) / 2));

const shoreSpots = (
  world: VillageWorld,
  wave: number,
  lowlandOnly: boolean
): ShoreSpot[] => {
  let sumX = 0;
  let sumZ = 0;
  let landCount = 0;
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (getTileAt(world, gx, gz).terrain === "water") continue;
      sumX += gx;
      sumZ += gz;
      landCount += 1;
    }
  }
  if (landCount === 0) return [];
  const cx = sumX / landCount;
  const cz = sumZ / landCount;
  const spots: ShoreSpot[] = [];

  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain !== "water" || tile.hasPath) continue;
      let landGx = 0;
      let landGz = 0;
      let landDist = Infinity;
      let foundLand = false;
      for (const step of CARDINALS) {
        const nx = gx + step.dx;
        const nz = gz + step.dz;
        if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
        const nTile = getTileAt(world, nx, nz);
        if (nTile.terrain === "water") continue;
        if (lowlandOnly && (nTile.elevation >= 2 || nTile.foliage === "trees")) {
          continue;
        }
        const dist = (nx - cx) ** 2 + (nz - cz) ** 2;
        const closer =
          !foundLand ||
          dist < landDist - 1e-9 ||
          (Math.abs(dist - landDist) <= 1e-9 &&
            (nx < landGx || (nx === landGx && nz < landGz)));
        if (!closer) continue;
        landGx = nx;
        landGz = nz;
        landDist = dist;
        foundLand = true;
      }
      if (!foundLand) continue;
      spots.push({
        gx,
        gz,
        landGx,
        landGz,
        angle: Math.atan2(gz - cz, gx - cx),
        hash: mixCoord(world.seed, wave, gx, gz),
      });
    }
  }
  return spots;
};

/**
 * Groups lowland shore spots into distinct geographic coves (separated by
 * bluffs, cliffs, or tree headlands) and picks the center tile of each cove.
 */
const clusterCoves = (spots: readonly ShoreSpot[]): ShoreSpot[] => {
  const visited = new Set<number>();
  const coves: ShoreSpot[][] = [];
  for (let i = 0; i < spots.length; i += 1) {
    if (visited.has(i)) continue;
    const group: ShoreSpot[] = [];
    const queue = [i];
    visited.add(i);
    while (queue.length > 0) {
      const idx = queue.shift()!;
      const cur = spots[idx]!;
      group.push(cur);
      for (let j = 0; j < spots.length; j += 1) {
        if (visited.has(j)) continue;
        const other = spots[j]!;
        if (
          Math.max(Math.abs(cur.gx - other.gx), Math.abs(cur.gz - other.gz)) <= 2
        ) {
          visited.add(j);
          queue.push(j);
        }
      }
    }
    coves.push(group);
  }
  // Pick the centermost spot of each cove deterministically.
  return coves.map((group) => {
    const avgX = group.reduce((s, p) => s + p.gx, 0) / group.length;
    const avgZ = group.reduce((s, p) => s + p.gz, 0) / group.length;
    let best = group[0]!;
    let bestD = Infinity;
    for (const p of group) {
      const d = (p.gx - avgX) ** 2 + (p.gz - avgZ) ** 2;
      if (
        d < bestD - 1e-9 ||
        (Math.abs(d - bestD) <= 1e-9 && (p.gz < best.gz || (p.gz === best.gz && p.gx < best.gx)))
      ) {
        best = p;
        bestD = d;
      }
    }
    return best;
  });
};

const angularManhattan = (a: ShoreSpot, b: ShoreSpot): number => {
  let dAng = Math.abs(a.angle - b.angle);
  if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
  const manhattan = Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz);
  return dAng * 64 + manhattan;
};

const earlierSpot = (a: ShoreSpot, b: ShoreSpot): boolean => {
  if (a.hash !== b.hash) return a.hash < b.hash;
  if (a.gx !== b.gx) return a.gx < b.gx;
  return a.gz < b.gz;
};

/**
 * Picks landscape-dictated shoreline landing coves for this wave.
 * Cliffs/bluffs (`elevation >= 2`) and wooded headlands shield their shores,
 * funneling attacks into the island's natural lowland coves. Wave 1 targets
 * the primary cove nearest the Town Hall; later waves add secondary coves.
 */
export const planWaveBuoys = (
  world: VillageWorld,
  wave: number
): VillageThreatBuoy[] => {
  const waveIndex = Number.isFinite(wave) ? wave : 1;
  const lowlandSpots = shoreSpots(world, waveIndex, true);
  const allSpots =
    lowlandSpots.length > 0 ? lowlandSpots : shoreSpots(world, waveIndex, false);
  const wanted = Math.min(buoyCountForWave(waveIndex), allSpots.length);
  if (wanted <= 0) return [];

  const coves = clusterCoves(allSpots);
  let picked: ShoreSpot[] = [];

  if (coves.length >= 2) {
    // Geography defines distinct coves — sort by proximity to Town Hall (or center)
    // so Wave 1 is predictable and later waves open flanking coves.
    const anchor = findTownCenter(world);
    const ax = anchor ? anchor.gx : world.width / 2;
    const az = anchor ? anchor.gz : world.height / 2;
    const ordered = coves.slice().sort((a, b) => {
      const da = (a.landGx - ax) ** 2 + (a.landGz - az) ** 2;
      const db = (b.landGx - ax) ** 2 + (b.landGz - az) ** 2;
      if (Math.abs(da - db) > 1e-6) return da - db;
      return a.gz - b.gz || a.gx - b.gx;
    });
    const take = Math.min(wanted, ordered.length);
    picked = ordered.slice(0, take);
  } else {
    // Single continuous open shore: fall back to angular separation.
    const remaining = allSpots.slice();
    let anchorIdx = 0;
    for (let index = 1; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      const current = remaining[anchorIdx];
      if (!candidate || !current) continue;
      if (earlierSpot(candidate, current)) anchorIdx = index;
    }
    const first = remaining.splice(anchorIdx, 1)[0];
    if (!first) return [];
    picked.push(first);

    while (picked.length < wanted && remaining.length > 0) {
      let bestIndex = 0;
      let bestScore = -1;
      for (let index = 0; index < remaining.length; index += 1) {
        const candidate = remaining[index];
        if (!candidate) continue;
        let minSep = Infinity;
        for (const chosen of picked) {
          const sep = angularManhattan(candidate, chosen);
          if (sep < minSep) minSep = sep;
        }
        const best = remaining[bestIndex];
        const take =
          index === 0 ||
          !best ||
          minSep > bestScore + 1e-6 ||
          (Math.abs(minSep - bestScore) <= 1e-6 && earlierSpot(candidate, best));
        if (!take) continue;
        bestIndex = index;
        bestScore = minSep;
      }
      const next = remaining.splice(bestIndex, 1)[0];
      if (!next) break;
      picked.push(next);
    }
  }

  picked.sort((a, b) => a.gz - b.gz || a.gx - b.gx);
  const raiderCount = raiderCountForWave(waveIndex);
  return picked.map((spot, index) => ({
    id: `buoy-${waveIndex}-${spot.gx}-${spot.gz}`,
    gx: spot.gx,
    gz: spot.gz,
    wave: waveIndex,
    raiderCount,
    landGx: spot.landGx,
    landGz: spot.landGz,
    spawnedCount: 0,
    nextSpawnIn: INITIAL_SPAWN_DELAY,
    boatProgress: 0,
    threatKind: threatKindForBuoy(
      waveIndex,
      index,
      touchesWater(world, spot.gx, spot.gz)
    ),
  }));
};

const repairAllWallsAtDawn = (world: VillageWorld): Record<string, number> => {
  const next: Record<string, number> = {};
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (!tile.hasWall) continue;
    next[key] = structureMaxHp(tile);
  }
  return next;
};

const repairAllBuildingsAtDawn = (
  world: VillageWorld
): Record<string, number> => {
  const next: Record<string, number> = {};
  for (const building of Object.values(world.buildings)) {
    next[building.id] = getBuildingCombatLimits(building).maxHp;
  }
  return next;
};

const repairAllBridgesAtDawn = (
  world: VillageWorld
): Record<string, number> => {
  const next: Record<string, number> = {};
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain === "water" && tile.hasPath) {
      next[key] = BRIDGE_MAX_HP;
    }
  }
  return next;
};

const advanceBolts = (bolts: VillageBolt[], dt: number): VillageBolt[] => {
  const next: VillageBolt[] = [];
  for (const bolt of bolts) {
    const progress = bolt.progress + (dt > 0 ? dt / BOLT_FLIGHT_SEC : 0);
    if (progress >= 1) continue;
    next.push({ ...bolt, progress });
  }
  return next;
};

const isBuildingIntact = (
  building: VillageBuilding,
  buildingHp: Record<string, number>
): boolean => (buildingHp[building.id] ?? 1) > 0;

const isBridgeIntact = (
  world: VillageWorld,
  gx: number,
  gz: number,
  bridgeHp: Record<string, number>
): boolean => {
  const tile = getTileAt(world, gx, gz);
  if (tile.terrain !== "water" || !tile.hasPath) return false;
  return (bridgeHp[tileKey(gx, gz)] ?? BRIDGE_MAX_HP) > 0;
};

const closestBuilding = (
  world: VillageWorld,
  x: number,
  z: number,
  kinds: ReadonlySet<VillageBuilding["kind"]> | null,
  buildingHp: Record<string, number>
): VillageBuilding | null => {
  let best: VillageBuilding | null = null;
  let bestDist = Infinity;
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  for (const building of buildings) {
    if (kinds && !kinds.has(building.kind)) continue;
    if (!isBuildingIntact(building, buildingHp)) continue;
    const [bx, bz] = gridToWorldXZ(
      building.gx,
      building.gz,
      world.width,
      world.height
    );
    const dist = (bx - x) ** 2 + (bz - z) ** 2;
    if (dist < bestDist) {
      best = building;
      bestDist = dist;
    }
  }
  return best;
};

const sharesLand = (
  world: VillageWorld,
  raider: VillageRaider,
  gx: number,
  gz: number,
  wallHp: Record<string, number>,
  bridgeHp: Record<string, number>
): boolean => {
  if (raider.gx === gx && raider.gz === gz) return true;
  return (
    nextLandStep(
      world,
      { gx: raider.gx, gz: raider.gz },
      { gx, gz },
      wallHp,
      bridgeHp,
      BRIDGE_MAX_HP,
      true
    ) !== null
  );
};

const skyClosedOver = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dz === 0) continue;
      const nx = gx + dx;
      const nz = gz + dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      if (getTileAt(world, nx, nz).foliage === "trees") return true;
    }
  }
  return false;
};

const findRaidTarget = (
  world: VillageWorld,
  raider: VillageRaider,
  buildingHp: Record<string, number>,
  wallHp: Record<string, number>,
  bridgeHp: Record<string, number>
): VillageBuilding | null => {
  const pick = (
    kinds: ReadonlySet<VillageBuilding["kind"]> | null
  ): VillageBuilding | null => {
    let best: VillageBuilding | null = null;
    let bestDist = Infinity;
    const buildings = Object.values(world.buildings).sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    for (const building of buildings) {
      if (kinds && !kinds.has(building.kind)) continue;
      if (!isBuildingIntact(building, buildingHp)) continue;
      if (
        !sharesLand(
          world,
          raider,
          building.gx,
          building.gz,
          wallHp,
          bridgeHp
        )
      ) {
        continue;
      }
      const [bx, bz] = gridToWorldXZ(
        building.gx,
        building.gz,
        world.width,
        world.height
      );
      const dist = (bx - raider.worldX) ** 2 + (bz - raider.worldZ) ** 2;
      if (dist < bestDist) {
        best = building;
        bestDist = dist;
      }
    }
    return best;
  };
  return pick(RAID_TARGETS) ?? pick(null);
};

const poseRaider = (
  raider: VillageRaider,
  world: VillageWorld,
  heading: number,
  dt: number,
  attackCooldown = raider.attackCooldown
): VillageRaider => {
  const tile = getTileAt(world, raider.gx, raider.gz);
  return {
    ...raider,
    heading,
    attackCooldown,
    bobPhase: raider.bobPhase + dt * RAIDER_BOB_RATE,
    worldY: elevationToWorldY(tile.elevation),
  };
};

const raiderStructureDamage = (kind: PastoralThreatKind): number =>
  kind === "bramble" || kind === "surge" ? 2 : 1;

const biteWall = (
  raider: VillageRaider,
  world: VillageWorld,
  wallHp: Record<string, number>,
  key: string,
  heading: number,
  dt: number
): VillageRaider => {
  let attackCooldown = Number.isFinite(raider.attackCooldown)
    ? raider.attackCooldown
    : 0;
  if (dt > 0) {
    attackCooldown -= dt;
    if (attackCooldown <= 0) {
      const dmg = raiderStructureDamage(readThreatKind(raider.threatKind));
      wallHp[key] = Math.max(0, (wallHp[key] ?? 0) - dmg);
      attackCooldown = WALL_ATTACK_SEC;
    }
  }
  return poseRaider(raider, world, heading, dt, attackCooldown);
};

interface Pursuit {
  raider: VillageRaider;
  breached: boolean;
  target: VillageBuilding | null;
  bridgeCollapsedKey?: string | null;
}

const idlePursuit = (
  raider: VillageRaider,
  world: VillageWorld,
  dt: number
): Pursuit => ({
  raider: poseRaider(raider, world, raider.heading, dt),
  breached: false,
  target: null,
});

const buildingXZ = (
  world: VillageWorld,
  building: VillageBuilding
): [number, number] =>
  gridToWorldXZ(building.gx, building.gz, world.width, world.height);

type PursuitFlight = "ground" | "fly" | "surge" | "mist";

const stepTowardBrook = (
  raider: VillageRaider,
  world: VillageWorld,
  wallHp: Record<string, number>,
  bridgeHp: Record<string, number>,
  goalX: number,
  goalZ: number,
  dt: number
): { worldX: number; worldZ: number; gx: number; gz: number } | null => {
  const current = Math.hypot(goalX - raider.worldX, goalZ - raider.worldZ);
  let bestGx = 0;
  let bestGz = 0;
  let bestScore = Infinity;
  let found = false;
  for (const step of CARDINALS) {
    const gx = raider.gx + step.dx;
    const gz = raider.gz + step.dz;
    if (!isInVillageBounds(gx, gz, world.width, world.height)) continue;
    const tile = getTileAt(world, gx, gz);
    const key = tileKey(gx, gz);
    if (tile.hasWall && (wallHp[key] ?? 0) > 0) continue;
    if (tile.terrain === "water" && !isBridgeIntact(world, gx, gz, bridgeHp)) {
      continue;
    }
    const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
    const dist = Math.hypot(goalX - wx, goalZ - wz);
    if (dist >= current - 1e-4) continue;
    const alongBrook =
      isBridgeIntact(world, gx, gz, bridgeHp) ||
      (tile.terrain !== "water" && touchesWater(world, gx, gz));
    const score = dist - (alongBrook ? 0.35 : 0);
    if (!found || score < bestScore) {
      found = true;
      bestScore = score;
      bestGx = gx;
      bestGz = gz;
    }
  }
  if (!found) return null;
  const [wx, wz] = gridToWorldXZ(bestGx, bestGz, world.width, world.height);
  const dx = wx - raider.worldX;
  const dz = wz - raider.worldZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return null;
  const travel = Math.min(dist, Math.max(0, raider.speed) * dt);
  const worldX = raider.worldX + (dx / dist) * travel;
  const worldZ = raider.worldZ + (dz / dist) * travel;
  const land = worldXZToGrid(worldX, worldZ, world.width, world.height) ?? {
    gx: raider.gx,
    gz: raider.gz,
  };
  return { worldX, worldZ, gx: land.gx, gz: land.gz };
};

/**
 * Ground threats follow the grid path around water/collapsed bridges and
 * chew through walls when sealed. Crows fly the straight line.
 * Reaching a building triggers a timed attack on its HP rather than an instant pop.
 */
const chaseTarget = (
  raider: VillageRaider,
  world: VillageWorld,
  wallHp: Record<string, number>,
  bridgeHp: Record<string, number>,
  dt: number,
  target: VillageBuilding,
  goalX: number,
  goalZ: number,
  flight: PursuitFlight
): Pursuit => {
  const [bx, bz] = buildingXZ(world, target);
  const aimed = { ...raider, targetId: target.id };
  const breachDist = Math.hypot(bx - raider.worldX, bz - raider.worldZ);
  if (breachDist <= BREACH_RANGE) {
    const faceHeading = Math.atan2(bx - raider.worldX, bz - raider.worldZ);
    let attackCooldown = Number.isFinite(aimed.attackCooldown)
      ? aimed.attackCooldown
      : 0;
    let struck = false;
    if (dt > 0) {
      attackCooldown -= dt;
      if (attackCooldown <= 0) {
        struck = true;
        attackCooldown = BUILDING_ATTACK_SEC;
      }
    }
    return {
      raider: poseRaider(aimed, world, faceHeading, dt, attackCooldown),
      breached: struck,
      target,
    };
  }
  const dx = goalX - raider.worldX;
  const dz = goalZ - raider.worldZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) {
    return {
      raider: poseRaider(aimed, world, aimed.heading, dt),
      breached: false,
      target,
    };
  }
  const dirX = dx / dist;
  const dirZ = dz / dist;
  const heading = Math.atan2(dirX, dirZ);
  const blocks = flight !== "fly";

  let probe: { gx: number; gz: number } | null = null;
  if (blocks) {
    const look = Math.min(dist, CELL_LOOKAHEAD);
    probe = worldXZToGrid(
      raider.worldX + dirX * look,
      raider.worldZ + dirZ * look,
      world.width,
      world.height
    );
    if (!probe) {
      return {
        raider: poseRaider(aimed, world, heading, dt),
        breached: false,
        target,
      };
    }
    const probeKey = tileKey(probe.gx, probe.gz);
    const probeTile = getTileAt(world, probe.gx, probe.gz);
    if (blocks && probeTile.elevation >= 2) {
      return {
        raider: poseRaider(aimed, world, heading, dt),
        breached: false,
        target,
      };
    }
    const gate = flight === "mist" && probeTile.hasPath;
    if (probeTile.hasWall && (wallHp[probeKey] ?? 0) > 0 && !gate) {
      if (flight === "mist") {
        return {
          raider: poseRaider(aimed, world, heading, dt),
          breached: false,
          target,
        };
      }
      return {
        raider: biteWall(aimed, world, wallHp, probeKey, heading, dt),
        breached: false,
        target,
      };
    }
  }

  const travel = Math.min(dist, Math.max(0, raider.speed) * dt);
  const nextX = raider.worldX + dirX * travel;
  const nextZ = raider.worldZ + dirZ * travel;
  const land = worldXZToGrid(nextX, nextZ, world.width, world.height) ?? probe;
  if (!land) {
    return {
      raider: poseRaider(aimed, world, heading, dt),
      breached: false,
      target,
    };
  }
  if (blocks) {
    const landKey = tileKey(land.gx, land.gz);
    const landTile = getTileAt(world, land.gx, land.gz);
    if (landTile.elevation >= 2) {
      return {
        raider: poseRaider(aimed, world, heading, dt),
        breached: false,
        target,
      };
    }
    if (landTile.hasWall && (wallHp[landKey] ?? 0) > 0 && !(flight === "mist" && landTile.hasPath)) {
      if (flight === "mist") {
        return {
          raider: poseRaider(aimed, world, heading, dt),
          breached: false,
          target,
        };
      }
      return {
        raider: biteWall(aimed, world, wallHp, landKey, heading, dt),
        breached: false,
        target,
      };
    }
    if (
      landTile.terrain === "water" &&
      !isBridgeIntact(world, land.gx, land.gz, bridgeHp)
    ) {
      if (flight === "surge") {
        const side = stepTowardBrook(
          raider,
          world,
          wallHp,
          bridgeHp,
          goalX,
          goalZ,
          dt
        );
        if (side) {
          const sideHeading = Math.atan2(
            side.worldX - raider.worldX,
            side.worldZ - raider.worldZ
          );
          const moved = poseRaider(
            { ...aimed, ...side },
            world,
            sideHeading,
            dt
          );
          return {
            raider: moved,
            breached: false,
            target,
          };
        }
      }
      return {
        raider: poseRaider(aimed, world, heading, dt),
        breached: false,
        target,
      };
    }
  }

  const moved = poseRaider(
    {
      ...aimed,
      worldX: nextX,
      worldZ: nextZ,
      gx: land.gx,
      gz: land.gz,
    },
    world,
    heading,
    dt
  );
  return { raider: moved, breached: false, target };
};

const pursueRaider = (
  raider: VillageRaider,
  world: VillageWorld,
  wallHp: Record<string, number>,
  buildingHp: Record<string, number>,
  bridgeHp: Record<string, number>,
  dt: number
): Pursuit => {
  const target = findRaidTarget(world, raider, buildingHp, wallHp, bridgeHp);
  if (!target) return idlePursuit(raider, world, dt);
  const kind = readThreatKind(raider.threatKind);
  if (kind === "bramble") {
    // Heavy Bramble plows straight toward buildings and smashes walls in its path.
    const [bx, bz] = buildingXZ(world, target);
    return chaseTarget(
      raider,
      world,
      wallHp,
      bridgeHp,
      dt,
      target,
      bx,
      bz,
      "ground"
    );
  }
  const goal = { gx: target.gx, gz: target.gz };
  const step = nextLandStep(
    world,
    { gx: raider.gx, gz: raider.gz },
    goal,
    wallHp,
    bridgeHp,
    BRIDGE_MAX_HP,
    false
  );
  if (!step) {
    const [bx, bz] = buildingXZ(world, target);
    if (Math.hypot(bx - raider.worldX, bz - raider.worldZ) <= BREACH_RANGE) {
      return chaseTarget(
        raider,
        world,
        wallHp,
        bridgeHp,
        dt,
        target,
        bx,
        bz,
        "mist"
      );
    }
    return idlePursuit({ ...raider, targetId: target.id }, world, dt);
  }
  const [tx, tz] = gridToWorldXZ(step.gx, step.gz, world.width, world.height);
  return chaseTarget(
    raider,
    world,
    wallHp,
    bridgeHp,
    dt,
    target,
    tx,
    tz,
    "mist"
  );
};

const findCrowTarget = (
  world: VillageWorld,
  raider: VillageRaider,
  buildingHp: Record<string, number>
): VillageBuilding | null => {
  const groups: readonly (ReadonlySet<VillageBuilding["kind"]> | null)[] = [
    CROW_MILL,
    CROW_MARKET,
    CROW_COTTAGE,
    TOWN_CENTER_KIND,
    null,
  ];
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  for (const kinds of groups) {
    let best: VillageBuilding | null = null;
    let bestDist = Infinity;
    for (const building of buildings) {
      if (kinds && !kinds.has(building.kind)) continue;
      if (!isBuildingIntact(building, buildingHp)) continue;
      if (skyClosedOver(world, building.gx, building.gz)) continue;
      const [bx, bz] = gridToWorldXZ(
        building.gx,
        building.gz,
        world.width,
        world.height
      );
      const dist = (bx - raider.worldX) ** 2 + (bz - raider.worldZ) ** 2;
      if (dist < bestDist) {
        best = building;
        bestDist = dist;
      }
    }
    if (best) return best;
  }
  return null;
};

const pursueCrows = (
  raider: VillageRaider,
  world: VillageWorld,
  wallHp: Record<string, number>,
  buildingHp: Record<string, number>,
  bridgeHp: Record<string, number>,
  dt: number
): Pursuit => {
  const target = findCrowTarget(world, raider, buildingHp);
  if (!target) return idlePursuit({ ...raider, targetId: null }, world, dt);
  const [tx, tz] = buildingXZ(world, target);
  return chaseTarget(
    raider,
    world,
    wallHp,
    bridgeHp,
    dt,
    target,
    tx,
    tz,
    "fly"
  );
};

const findSurgeBuilding = (
  world: VillageWorld,
  raider: VillageRaider,
  buildingHp: Record<string, number>,
  wallHp: Record<string, number>,
  bridgeHp: Record<string, number>
): VillageBuilding | null => {
  let best: VillageBuilding | null = null;
  let bestDist = Infinity;
  const buildings = Object.values(world.buildings).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  for (const building of buildings) {
    if (!RAID_TARGETS.has(building.kind)) continue;
    if (!isBuildingIntact(building, buildingHp)) continue;
    if (!touchesWater(world, building.gx, building.gz)) continue;
    if (!sharesLand(world, raider, building.gx, building.gz, wallHp, bridgeHp)) {
      continue;
    }
    const [bx, bz] = buildingXZ(world, building);
    const dist = (bx - raider.worldX) ** 2 + (bz - raider.worldZ) ** 2;
    if (dist < bestDist) {
      best = building;
      bestDist = dist;
    }
  }
  return best ?? findRaidTarget(world, raider, buildingHp, wallHp, bridgeHp);
};

const pursueSurge = (
  raider: VillageRaider,
  world: VillageWorld,
  wallHp: Record<string, number>,
  buildingHp: Record<string, number>,
  bridgeHp: Record<string, number>,
  dt: number
): Pursuit => {
  const target = findSurgeBuilding(
    world,
    raider,
    buildingHp,
    wallHp,
    bridgeHp
  );
  if (!target) return idlePursuit(raider, world, dt);
  const step = nextLandStep(
    world,
    { gx: raider.gx, gz: raider.gz },
    { gx: target.gx, gz: target.gz },
    wallHp,
    bridgeHp,
    BRIDGE_MAX_HP
  );
  const [tx, tz] = step
    ? gridToWorldXZ(step.gx, step.gz, world.width, world.height)
    : buildingXZ(world, target);
  const pursuit = chaseTarget(
    raider,
    world,
    wallHp,
    bridgeHp,
    dt,
    target,
    tx,
    tz,
    "surge"
  );

  // Brook Surge batters any intact bridge it crosses or brushes against.
  const curKey = tileKey(pursuit.raider.gx, pursuit.raider.gz);
  const curTile = getTileAt(world, pursuit.raider.gx, pursuit.raider.gz);
  if (curTile.terrain === "water" && curTile.hasPath && (bridgeHp[curKey] ?? BRIDGE_MAX_HP) > 0) {
    let cd = Number.isFinite(pursuit.raider.attackCooldown)
      ? pursuit.raider.attackCooldown
      : 0;
    if (dt > 0) {
      cd -= dt;
      if (cd <= 0) {
        const nextHp = Math.max(0, (bridgeHp[curKey] ?? BRIDGE_MAX_HP) - 2);
        bridgeHp[curKey] = nextHp;
        cd = BRIDGE_ATTACK_SEC;
        return {
          ...pursuit,
          raider: { ...pursuit.raider, attackCooldown: cd },
          bridgeCollapsedKey: nextHp <= 0 ? curKey : null,
        };
      }
      return {
        ...pursuit,
        raider: { ...pursuit.raider, attackCooldown: cd },
      };
    }
  }
  return pursuit;
};

const advanceRaider = (
  raider: VillageRaider,
  world: VillageWorld,
  wallHp: Record<string, number>,
  buildingHp: Record<string, number>,
  bridgeHp: Record<string, number>,
  dt: number
): Pursuit => {
  const kind = readThreatKind(raider.threatKind);
  if (kind === "crows") {
    return pursueCrows(raider, world, wallHp, buildingHp, bridgeHp, dt);
  }
  if (kind === "surge") {
    return pursueSurge(raider, world, wallHp, buildingHp, bridgeHp, dt);
  }
  return pursueRaider(raider, world, wallHp, buildingHp, bridgeHp, dt);
};

/** Long enough for one wall, bridge, or building bite to show up in a probe. */
const DUSK_STALL_PROBE_SEC =
  Math.max(WALL_ATTACK_SEC, BUILDING_ATTACK_SEC, BRIDGE_ATTACK_SEC) + 0.05;

const recordChanged = (
  before: Record<string, number>,
  after: Record<string, number>
): boolean => {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    if ((before[key] ?? 0) !== (after[key] ?? 0)) return true;
  }
  return false;
};

/**
 * True when the wave is fully ashore, the village is still standing, and
 * every raider is stuck: a probe step neither moves them nor damages a
 * wall, bridge, or building. The web loop then ends Dusk the same way it
 * does after a clear, instead of holding the clock until
 * `DUSK_MAX_DURATION_SEC`.
 */
export const isDuskThreatStalled = (
  combat: VillageCombatState,
  world: VillageWorld
): boolean => {
  if (world.mode !== "flow" || combat.gameOver || combat.villageHearts <= 0) {
    return false;
  }
  if (
    combat.buoys.length === 0 ||
    combat.buoys.some((buoy) => buoy.spawnedCount < buoy.raiderCount)
  ) {
    return false;
  }
  const living = combat.raiders.filter((raider) => raider.hp > 0);
  if (living.length === 0) return false;

  const wallHp = { ...combat.wallHp };
  const buildingHp = { ...combat.buildingHp };
  const bridgeHp = { ...combat.bridgeHp };
  const wallBefore = { ...wallHp };
  const bridgeBefore = { ...bridgeHp };

  for (const raider of living) {
    const pursuit = advanceRaider(
      raider,
      world,
      wallHp,
      buildingHp,
      bridgeHp,
      DUSK_STALL_PROBE_SEC
    );
    if (pursuit.breached || pursuit.bridgeCollapsedKey) return false;
    const moved =
      Math.hypot(
        pursuit.raider.worldX - raider.worldX,
        pursuit.raider.worldZ - raider.worldZ
      ) > 1e-3 ||
      pursuit.raider.gx !== raider.gx ||
      pursuit.raider.gz !== raider.gz;
    if (moved) return false;
  }

  return !recordChanged(wallBefore, wallHp) && !recordChanged(bridgeBefore, bridgeHp);
};

const raiderVitals = (
  wave: number,
  kind: PastoralThreatKind
): { hp: number; speed: number } => {
  const baseHp = wave >= 3 ? 3 : 2;
  const baseSpeed = 0.62 + Math.min(0.25, wave * 0.04);
  const speed = baseSpeed * THREAT_SPEED_SCALE[kind];
  if (kind === "bramble") return { hp: Math.max(3, baseHp + 1), speed };
  if (kind === "crows") return { hp: Math.max(1, baseHp - 1), speed };
  return { hp: baseHp, speed };
};

const spawnRaider = (
  draft: VillageCombatState,
  world: VillageWorld,
  buoy: VillageThreatBuoy
): VillageRaider => {
  const kind = readThreatKind(buoy.threatKind);
  const vitals = raiderVitals(draft.wave, kind);
  const [worldX, worldZ] = gridToWorldXZ(
    buoy.landGx,
    buoy.landGz,
    world.width,
    world.height
  );
  const ground = getTileAt(world, buoy.landGx, buoy.landGz);
  const seq = draft.nextCombatSeq;
  draft.nextCombatSeq += 1;
  return {
    id: `raider-${seq}`,
    gx: buoy.landGx,
    gz: buoy.landGz,
    worldX,
    worldY: elevationToWorldY(ground.elevation),
    worldZ,
    hp: vitals.hp,
    maxHp: vitals.hp,
    speed: vitals.speed,
    targetId: null,
    heading: 0,
    bobPhase: (seq % 8) * 0.65,
    attackCooldown: 0,
    threatKind: kind,
  };
};

const emptyStep = (combat: VillageCombatState): VillageCombatStepResult => ({
  combat,
  defeatedCount: 0,
  breachedCount: 0,
  defeatedEvents: [],
});

const closestRaider = (
  raiders: readonly VillageRaider[],
  x: number,
  z: number,
  range: number
): VillageRaider | null => {
  let best: VillageRaider | null = null;
  let bestDist = range;
  for (const raider of raiders) {
    if (raider.hp <= 0) continue;
    const dist = Math.hypot(raider.worldX - x, raider.worldZ - z);
    if (dist > range) continue;
    if (
      !best ||
      dist < bestDist - 1e-9 ||
      (Math.abs(dist - bestDist) <= 1e-9 && raider.id < best.id)
    ) {
      best = raider;
      bestDist = dist;
    }
  }
  return best;
};

/**
 * Advances one combat tick. The input state is left unchanged.
 * Sandbox play clears threats. A lost village stays frozen.
 * Dawn (Dusk to Day) retires the wave, patches walls, and relaunches buoys.
 */
export const stepVillageCombat = (
  combat: VillageCombatState,
  world: VillageWorld,
  dt: number,
  elapsed: number
): VillageCombatStepResult => {
  const synced = syncVillageCombatState(world, combat);
  const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const isDusk = world.timeOfDay === "dusk";

  if (world.mode === "sandbox") {
    return emptyStep({
      ...synced,
      buoys: [],
      raiders: [],
      bolts: [],
      recentBreaches: [],
    });
  }
  if (world.mode !== "flow" || synced.gameOver) {
    return emptyStep(synced);
  }

  const now = Number.isFinite(elapsed) ? elapsed : 0;
  const draft = synced;
  draft.recentBreaches = draft.recentBreaches.filter(
    (entry) => now - entry.at <= BREACH_EVENT_TTL_SEC && entry.at <= now + 0.01
  );
  if (draft.wasDusk && !isDusk) {
    draft.raiders = [];
    draft.bolts = [];
    draft.wave += 1;
    draft.breachesThisWave = 0;
    draft.lastDuskRuinedIds = [...draft.ruinedBuildingIds];
    draft.ruinedBuildingIds = [];
    draft.buoys = planWaveBuoys(world, draft.wave);
    draft.wallHp = repairAllWallsAtDawn(world);
    draft.buildingHp = repairAllBuildingsAtDawn(world);
    draft.bridgeHp = repairAllBridgesAtDawn(world);
    const townCenter = findTownCenter(world);
    if (townCenter) {
      const fullHp = getBuildingCombatLimits(townCenter).maxHp;
      draft.villageHearts = fullHp;
      draft.maxHearts = fullHp;
    }
  } else if (draft.buoys.length === 0) {
    draft.buoys = planWaveBuoys(world, draft.wave);
  }

  if (!isDusk) {
    draft.buoys = draft.buoys.map((buoy) => ({ ...buoy, boatProgress: 0 }));
    draft.bolts = advanceBolts(draft.bolts, stepDt);
    draft.wasDusk = false;
    return emptyStep(draft);
  }

  const spawned: VillageRaider[] = [];
  draft.buoys = draft.buoys.map((buoy) => {
    const boatProgress = Math.min(
      1,
      buoy.boatProgress + stepDt * BOAT_APPROACH_RATE
    );
    let spawnedCount = buoy.spawnedCount;
    let nextSpawnIn = buoy.nextSpawnIn;
    if (
      boatProgress >= BOAT_SPAWN_PROGRESS &&
      spawnedCount < buoy.raiderCount
    ) {
      nextSpawnIn -= stepDt;
      if (nextSpawnIn <= 0) {
        spawned.push(spawnRaider(draft, world, buoy));
        spawnedCount += 1;
        nextSpawnIn = SPAWN_INTERVAL_SEC;
      }
    }
    return { ...buoy, boatProgress, spawnedCount, nextSpawnIn };
  });
  draft.raiders = [...draft.raiders, ...spawned];

  const townCenter = findTownCenter(world);
  let breachedCount = 0;
  const living: VillageRaider[] = [];
  for (const raider of draft.raiders) {
    if (raider.hp <= 0) continue;
    const pursuit = advanceRaider(
      raider,
      world,
      draft.wallHp,
      draft.buildingHp,
      draft.bridgeHp,
      stepDt
    );

    if (pursuit.bridgeCollapsedKey) {
      const collapsedCoord = parseTileKey(pursuit.bridgeCollapsedKey);
      const seq = draft.nextCombatSeq;
      draft.nextCombatSeq += 1;
      draft.breachesThisWave += 1;
      breachedCount += 1;
      draft.recentBreaches.push({
        id: `breach-${seq}`,
        gx: collapsedCoord?.gx ?? pursuit.raider.gx,
        gz: collapsedCoord?.gz ?? pursuit.raider.gz,
        buildingKind: "cottage",
        at: now,
        ruined: true,
        isBridge: true,
      });
    }

    if (pursuit.breached && pursuit.target) {
      const target = pursuit.target;
      const dmg = raiderStructureDamage(readThreatKind(raider.threatKind));
      const curHp =
        draft.buildingHp[target.id] ?? getBuildingCombatLimits(target).maxHp;
      const nextHp = Math.max(0, curHp - dmg);
      draft.buildingHp[target.id] = nextHp;

      if (target.kind === "town_center") {
        draft.villageHearts = nextHp;
        draft.breachesThisWave += 1;
        breachedCount += 1;
        const seq = draft.nextCombatSeq;
        draft.nextCombatSeq += 1;
        draft.recentBreaches.push({
          id: `breach-${seq}`,
          gx: target.gx,
          gz: target.gz,
          buildingKind: target.kind,
          at: now,
          ruined: nextHp <= 0,
        });
        if (nextHp <= 0) draft.gameOver = true;
      } else if (townCenter) {
        if (nextHp <= 0) {
          if (!draft.ruinedBuildingIds.includes(target.id)) {
            draft.ruinedBuildingIds.push(target.id);
          }
          draft.breachesThisWave += 1;
          breachedCount += 1;
          const seq = draft.nextCombatSeq;
          draft.nextCombatSeq += 1;
          draft.recentBreaches.push({
            id: `breach-${seq}`,
            gx: target.gx,
            gz: target.gz,
            buildingKind: target.kind,
            at: now,
            ruined: true,
          });
        }
      } else {
        // Legacy world without a Town Hall: keep heart deduction on breach.
        if (nextHp <= 0 && !draft.ruinedBuildingIds.includes(target.id)) {
          draft.ruinedBuildingIds.push(target.id);
        }
        draft.villageHearts = Math.max(0, draft.villageHearts - 1);
        draft.breachesThisWave += 1;
        breachedCount += 1;
        const seq = draft.nextCombatSeq;
        draft.nextCombatSeq += 1;
        draft.recentBreaches.push({
          id: `breach-${seq}`,
          gx: target.gx,
          gz: target.gz,
          buildingKind: target.kind,
          at: now,
          ruined: nextHp <= 0,
        });
        if (draft.villageHearts === 0) draft.gameOver = true;
      }
    }
    living.push(pursuit.raider);
  }
  draft.raiders = living;

  const towerCooldowns: Record<string, number> = {};
  for (const [id, value] of Object.entries(draft.towerCooldowns)) {
    const next = value - stepDt;
    if (next > 0) towerCooldowns[id] = next;
  }
  draft.towerCooldowns = towerCooldowns;

  const stamp = Number.isFinite(elapsed) ? elapsed.toFixed(3) : "0";
  const bolts = draft.bolts.map(copyBolt);
  let defeatedCount = 0;
  const defeatedEvents: VillageDefeatEvent[] = [];
  const towers = Object.values(world.buildings)
    .filter(
      (building) =>
        building.kind === "tower" && (draft.buildingHp[building.id] ?? 1) > 0
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const tower of towers) {
    if ((draft.towerAmmo[tower.id] ?? 0) < 1) continue;
    if ((draft.towerCooldowns[tower.id] ?? 0) > 0) continue;
    const tile = getTileAt(world, tower.gx, tower.gz);
    const range =
      (tower.floors >= 2 ? TOWER_LV2_RANGE : TOWER_BASE_RANGE) +
      (tile.elevation >= 2 ? TOWER_HIGH_GROUND_RANGE_BONUS : 0);
    const [tx, tz] = gridToWorldXZ(
      tower.gx,
      tower.gz,
      world.width,
      world.height
    );
    const target = closestRaider(draft.raiders, tx, tz, range);
    if (!target) continue;
    draft.towerAmmo[tower.id] = (draft.towerAmmo[tower.id] ?? 0) - 1;
    draft.towerCooldowns[tower.id] =
      tower.floors >= 2 ? TOWER_LV2_COOLDOWN : TOWER_BASE_COOLDOWN;
    const fromY = elevationToWorldY(tile.elevation) + 1.1;
    const hover = readThreatKind(target.threatKind) === "crows" ? 0.65 : 0;
    const seq = draft.nextCombatSeq;
    draft.nextCombatSeq += 1;
    bolts.push({
      id: `bolt-${seq}-${stamp}`,
      fromX: tx,
      fromY,
      fromZ: tz,
      toX: target.worldX,
      toY: target.worldY + 0.25 + hover,
      toZ: target.worldZ,
      progress: 0,
    });
    const wounded = { ...target, hp: target.hp - 1 };
    if (wounded.hp <= 0) {
      draft.raiders = draft.raiders.filter((raider) => raider.id !== target.id);
      draft.raidersDefeated += 1;
      defeatedCount += 1;
      defeatedEvents.push({
        gx: target.gx,
        gz: target.gz,
        color: tower.color,
      });
    } else {
      draft.raiders = draft.raiders.map((raider) =>
        raider.id === target.id ? wounded : raider
      );
    }
  }

  draft.bolts = advanceBolts(bolts, stepDt);
  draft.wasDusk = true;
  return {
    combat: draft,
    defeatedCount,
    breachedCount,
    defeatedEvents,
  };
};

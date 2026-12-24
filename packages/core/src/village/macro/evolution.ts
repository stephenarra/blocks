/**
 * Global macro-level evolution & city-layout optimizer:
 * - Seasonal clock & recurring macro events (calm, pale_mist, trade_boat, lantern_feast)
 * - Passive civilization resource flows
 * - Building scoring, relocation of poorly-placed unpinned structures, upgrades, and organic sprouting
 * - Dynamic population that grows and breathes with housing, food, and morale
 */

import { detectMacroDistricts } from "./districts";
import { sampleMacroField } from "./fields";
import {
  clamp01,
  macroHash01,
  type MacroBuilding,
  type MacroBuildingKind,
  type MacroEraProject,
  type MacroEraProjectKind,
  type MacroEventKind,
  type MacroInfrastructureCell,
  type MacroSeason,
  type MacroVillageState,
} from "./types";

const ERA_PROJECT_ROTATION: readonly MacroEraProjectKind[] = [
  "beacon",
  "pavilion",
  "observatory",
  "shrine",
];

function stampBuildingDistrictKinds(state: MacroVillageState): void {
  const byId = new Map<string, MacroVillageState["districts"][number]["kind"]>();
  for (const d of state.districts) {
    for (const bid of d.buildingIds) {
      if (!byId.has(bid)) byId.set(bid, d.kind);
    }
  }
  for (const b of state.buildings) {
    b.districtKind = byId.get(b.id);
  }
}

export function computeMacroInfrastructure(
  state: MacroVillageState,
): MacroInfrastructureCell[] {
  const size = state.gridSize;
  const mask = state.buildableMask;
  const traffic = state.fields.traffic;
  const cells: MacroInfrastructureCell[] = [];
  const used = new Set<string>();

  // 1. Cobble cells on high-traffic non-water tiles (cap at 140)
  let cobbleCount = 0;
  for (let z = 0; z < size && cobbleCount < 140; z++) {
    for (let x = 0; x < size && cobbleCount < 140; x++) {
      const idx = z * size + x;
      const terrain = mask ? (mask[idx] ?? 1) : 1;
      if (terrain === 0) continue;
      if ((traffic[idx] ?? 0) >= 0.42) {
        cells.push({ x, z, kind: "cobble" });
        used.add(`${x},${z}`);
        cobbleCount++;
      }
    }
  }

  // 2. Cliff steps adjacent to cliff-shelf buildings (cap at 32)
  const centerX = size / 2;
  const centerZ = size / 2;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  let stepCount = 0;
  if (mask) {
    for (const b of state.buildings) {
      if (stepCount >= 32) break;
      const bx = Math.round(b.x);
      const bz = Math.round(b.z);
      if (bx < 0 || bz < 0 || bx >= size || bz >= size) continue;
      if (mask[bz * size + bx] !== 2) continue;

      let bestX = -1;
      let bestZ = -1;
      let bestDist = Infinity;
      for (const [dx, dz] of dirs) {
        const nx = bx + dx;
        const nz = bz + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const terrain = mask[nz * size + nx] ?? 0;
        if (terrain === 0) continue;
        const dist = Math.hypot(nx - centerX, nz - centerZ);
        if (dist < bestDist) {
          bestDist = dist;
          bestX = nx;
          bestZ = nz;
        }
      }
      if (bestX >= 0) {
        const key = `${bestX},${bestZ}`;
        if (!used.has(key)) {
          cells.push({ x: bestX, z: bestZ, kind: "cliff_step" });
          used.add(key);
          stepCount++;
        }
      }
    }
  }

  return cells;
}

function spawnEraProject(state: MacroVillageState): MacroEraProject {
  const kind =
    ERA_PROJECT_ROTATION[(Math.max(1, state.era) - 1) % ERA_PROJECT_ROTATION.length] ??
    "beacon";
  const prefersCliff = kind === "beacon" || kind === "observatory";
  const size = state.gridSize;
  const mask = state.buildableMask;
  const centerX = size / 2;
  const centerZ = size / 2;

  let bestX = Math.round(centerX);
  let bestZ = Math.round(centerZ);
  let bestScore = -Infinity;

  for (let z = 1; z < size - 1; z++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = z * size + x;
      const terrain = mask ? (mask[idx] ?? 1) : 1;
      if (terrain === 0) continue;

      let minDist = Infinity;
      for (const b of state.buildings) {
        const d = Math.hypot(b.x - x, b.z - z);
        if (d < minDist) minDist = d;
      }
      if (minDist < 1.5) continue;

      const centerDist = Math.hypot(x - centerX, z - centerZ);
      let score = macroHash01(state.seed, state.era * 97 + x * 13 + z * 31) * 0.05;
      if (prefersCliff) {
        score += terrain === 2 ? 2.0 : 0.0;
        score += Math.max(0, 8 - centerDist) * 0.04;
      } else {
        score += terrain === 1 ? 1.5 : 0.0;
        score += Math.max(0, 10 - centerDist) * 0.08;
      }

      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestZ = z;
      }
    }
  }

  return {
    id: `project-era-${state.era}-${kind}`,
    era: state.era,
    kind,
    x: bestX,
    z: bestZ,
    stage: 0,
    progress: 0,
  };
}

export const MACRO_SEASON_DURATION_SECONDS = 90;
export const MACRO_GROWTH_INTERVAL_SECONDS = 3.5;
export const MACRO_MAX_BUILDINGS = 48;
export const MACRO_MIN_BUILDING_SPACING = 1.9;
export const MACRO_MIN_POPULATION = 6;
export const MACRO_MAX_POPULATION = 32;
const MAX_LOG_ENTRIES = 16;

const SEASONS: readonly MacroSeason[] = ["spring", "summer", "autumn", "winter"];
const EVENT_ROTATION: readonly MacroEventKind[] = [
  "pale_mist",
  "trade_boat",
  "lantern_feast",
  "pale_mist",
];

export const MACRO_GHOST_TTL_SECONDS = 45;

function pushGhost(state: MacroVillageState, b: MacroBuilding, suffix: string): void {
  state.ghosts.push({
    id: `ghost-${b.id}-${suffix}-${state.tick}`,
    kind: b.kind,
    x: b.x,
    z: b.z,
    ttlSeconds: MACRO_GHOST_TTL_SECONDS,
    maxTtlSeconds: MACRO_GHOST_TTL_SECONDS,
  });
}

function pushLog(
  state: MacroVillageState,
  kind: MacroVillageState["log"][number]["kind"],
  message: string,
): void {
  state.log.push({ timeSeconds: state.timeSeconds, kind, message });
  if (state.log.length > MAX_LOG_ENTRIES) {
    state.log.splice(0, state.log.length - MAX_LOG_ENTRIES);
  }
}

/**
 * Score how well a building of `kind` fits at grid coordinate `(x, z)`.
 * Higher score = better city layout harmony & ecosystem efficiency.
 * Returns -Infinity if the tile is crowded / overlaps another building.
 */
export function scoreSiteForKind(
  state: MacroVillageState,
  kind: MacroBuildingKind,
  x: number,
  z: number,
  ignoreId?: string,
): number {
  let minDist = Infinity;
  for (const b of state.buildings) {
    if (b.id === ignoreId) continue;
    const d = Math.hypot(b.x - x, b.z - z);
    if (d < minDist) minDist = d;
  }
  if (minDist < MACRO_MIN_BUILDING_SPACING) {
    return -Infinity;
  }

  const size = state.gridSize;
  const tx = Math.round(x);
  const tz = Math.round(z);
  const terrain =
    state.buildableMask && tx >= 0 && tz >= 0 && tx < size && tz < size
      ? (state.buildableMask[tz * size + tx] ?? 1)
      : 1;
  if (state.buildableMask && terrain === 0) {
    return -Infinity;
  }

  const warmth = sampleMacroField(state.fields.warmth, size, x, z);
  const traffic = sampleMacroField(state.fields.traffic, size, x, z);
  const fertility = sampleMacroField(state.fields.fertility, size, x, z);
  const mist = sampleMacroField(state.fields.mist, size, x, z);

  // Prefer staying near the walkable interior while avoiding tight clustering.
  // Cliff shelves (terrain === 2) ignore the edge penalty and gain a lookout bonus
  // so the settlement naturally expands upward as the lowland fills.
  const isCliff = terrain === 2;
  const centerDist = Math.hypot(x - size / 2, z - size / 2);
  const edgePenalty = isCliff ? 0 : Math.max(0, centerDist - size * 0.36) * 0.08;
  const crowding = clamp01((state.buildings.length - 10) / 16);
  const cliffBonus = isCliff
    ? (kind === "cottage" || kind === "lantern" || kind === "landmark" ? 0.14 : 0.04) +
      crowding * 0.18
    : 0;
  const spacingBonus = clamp01((minDist - MACRO_MIN_BUILDING_SPACING) / 2.2) * 0.25;
  const mistPenalty = mist * 0.65;

  let fit = 0.5;
  if (kind === "garden") {
    fit = fertility * 0.75 + warmth * 0.15 + (1 - traffic) * 0.1;
  } else if (kind === "lantern") {
    // Lanterns optimize dark, high-traffic corridors
    fit = traffic * 0.55 + (1 - warmth) * 0.45;
  } else if (kind === "workshop" || kind === "store") {
    fit = traffic * 0.5 + warmth * 0.3 + (1 - Math.abs(minDist - 3.2) / 6) * 0.2;
  } else {
    // cottages / hearths / landmarks love warmth and gentle corridors
    fit = warmth * 0.55 + traffic * 0.3 + fertility * 0.15;
  }

  return clamp01(fit + spacingBonus + cliffBonus - mistPenalty - edgePenalty);
}

function chooseNeededBuildingKind(state: MacroVillageState, salt: number): MacroBuildingKind {
  let gardens = 0;
  let cottages = 0;
  let lanterns = 0;
  let workshops = 0;
  for (const b of state.buildings) {
    if (b.kind === "garden") gardens++;
    else if (b.kind === "cottage") cottages++;
    else if (b.kind === "lantern") lanterns++;
    else if (b.kind === "workshop" || b.kind === "store") workshops++;
  }

  if (state.ledger.food < 22 || gardens * 3 < cottages) return "garden";
  if (lanterns < Math.max(2, Math.floor(state.buildings.length / 5))) return "lantern";
  if (workshops < Math.max(2, Math.floor(state.buildings.length / 7))) return "workshop";
  if (macroHash01(state.seed, salt) > 0.78) return "garden";
  return "cottage";
}

function findBestCandidateTile(
  state: MacroVillageState,
  kind: MacroBuildingKind,
  salt: number,
  ignoreId?: string,
): { x: number; z: number; score: number } | null {
  const size = state.gridSize;
  let best: { x: number; z: number; score: number } | null = null;
  // Deterministic stratified search across the island including outer cliff shelves
  for (let z = 1; z <= size - 2; z += 1) {
    for (let x = 1; x <= size - 2; x += 1) {
      const score = scoreSiteForKind(state, kind, x, z, ignoreId);
      if (!Number.isFinite(score)) continue;
      // Tiny deterministic tie-breaker so the city evolves organically
      const jitter = macroHash01(state.seed, salt + x * 31 + z * 97) * 0.04;
      if (!best || score + jitter > best.score) {
        best = { x, z, score: score + jitter };
      }
    }
  }
  return best;
}

export function computeLayoutScore(state: MacroVillageState): number {
  if (state.buildings.length === 0) return 0;
  let sum = 0;
  let counted = 0;
  for (const b of state.buildings) {
    const s = scoreSiteForKind(state, b.kind, b.x, b.z, b.id);
    sum += Number.isFinite(s) ? s : 0.1;
    counted++;
  }
  return counted > 0 ? clamp01(sum / counted) : 0;
}

export function stepMacroClockAndEvents(state: MacroVillageState): void {
  const cyclePos = (state.timeSeconds / MACRO_SEASON_DURATION_SECONDS) % SEASONS.length;
  const seasonIdx = Math.floor(cyclePos);
  const nextSeason = SEASONS[seasonIdx] ?? "spring";
  state.seasonProgress = cyclePos - seasonIdx;
  if (nextSeason !== state.season) {
    state.season = nextSeason;
    pushLog(state, "season", `Season turned to ${nextSeason}.`);
  }

  if (state.activeEvent.kind !== "calm" && state.timeSeconds >= state.activeEvent.endsAtSeconds) {
    state.activeEvent = {
      kind: "calm",
      startedAtSeconds: state.timeSeconds,
      endsAtSeconds: state.nextEventAtSeconds,
      intensity: 0,
    };
  }

  if (state.activeEvent.kind !== "calm") {
    const span = Math.max(1, state.activeEvent.endsAtSeconds - state.activeEvent.startedAtSeconds);
    const p = clamp01((state.timeSeconds - state.activeEvent.startedAtSeconds) / span);
    state.activeEvent.intensity = Math.sin(p * Math.PI);
  }

  if (state.timeSeconds >= state.nextEventAtSeconds) {
    const idx = Math.floor(state.timeSeconds / 36) % EVENT_ROTATION.length;
    const kind = EVENT_ROTATION[idx] ?? "pale_mist";
    const duration = kind === "pale_mist" ? 26 : kind === "trade_boat" ? 22 : 24;
    state.activeEvent = {
      kind,
      startedAtSeconds: state.timeSeconds,
      endsAtSeconds: state.timeSeconds + duration,
      intensity: 0.15,
    };
    state.nextEventAtSeconds = state.timeSeconds + duration + 22;
    const label =
      kind === "pale_mist"
        ? "A Pale Mist rolls across the shore."
        : kind === "trade_boat"
          ? "A trade boat brings timber and new settlers."
          : "Lanterns glow for a village feast.";
    pushLog(state, "event", label);
  }
}

function stepPopulation(state: MacroVillageState): void {
  let cottages = 0;
  let totalTier = 0;
  for (const b of state.buildings) {
    if (b.kind === "cottage") cottages++;
    totalTier += b.tier;
  }

  const foodFactor = state.ledger.food >= 14 ? 1 : state.ledger.food >= 6 ? 0 : -2;
  const seasonPopMod = state.season === "winter" ? -2 : state.season === "spring" ? 1 : 0;
  const eventBonus =
    state.activeEvent.kind === "trade_boat" || state.activeEvent.kind === "lantern_feast"
      ? 2
      : state.activeEvent.kind === "pale_mist"
        ? -2
        : 0;
  const target = Math.max(
    MACRO_MIN_POPULATION,
    Math.min(
      MACRO_MAX_POPULATION,
      6 + cottages * 2 + Math.floor(totalTier * 0.5) + foodFactor + seasonPopMod + eventBonus,
    ),
  );

  if (state.residents.length < target && state.ledger.food >= 8) {
    const seq = state.nextResidentSeq++;
    const salt = state.tick * 29 + seq * 43;
    const dock = state.buildings.find((b) => b.kind === "dock") ?? state.buildings[0];
    const sx = dock ? dock.x + (macroHash01(state.seed, salt) - 0.5) * 1.4 : state.gridSize / 2;
    const sz = dock ? dock.z + (macroHash01(state.seed, salt + 1) - 0.5) * 1.4 : state.gridSize / 2;
    state.residents.push({
      id: `resident-${seq}`,
      x: Math.max(1.5, Math.min(state.gridSize - 2.5, sx)),
      z: Math.max(1.5, Math.min(state.gridSize - 2.5, sz)),
      targetX: state.gridSize / 2 + (macroHash01(state.seed, salt + 2) - 0.5) * 4,
      targetZ: state.gridSize / 2 + (macroHash01(state.seed, salt + 3) - 0.5) * 4,
      speed: 0.95 + macroHash01(state.seed, salt + 4) * 0.65,
      mood: "exploring",
      moodTimerSeconds: 2.5 + macroHash01(state.seed, salt + 5) * 2.5,
      warmthAffinity: 0.3 + macroHash01(state.seed, salt + 6) * 0.55,
      wanderAffinity: 0.3 + macroHash01(state.seed, salt + 7) * 0.6,
    });
    state.changeCount += 1;
    pushLog(state, "arrive", `A new villager arrived (${state.residents.length} total).`);
  } else if (state.residents.length > target + 1 && state.residents.length > MACRO_MIN_POPULATION) {
    state.residents.pop();
    state.changeCount += 1;
  }
}

export function stepMacroEconomyAndBuildings(state: MacroVillageState, dt: number): void {
  let foodRate = 0.14;
  let woodRate = 0.14;
  let prosperityDelta = 0.04;

  const seasonFoodMod =
    state.season === "autumn" ? 1.35 : state.season === "summer" ? 1.2 : state.season === "winter" ? 0.72 : 1.05;

  for (const b of state.buildings) {
    b.ageSeconds += dt;
    const mist = sampleMacroField(state.fields.mist, state.gridSize, b.x, b.z);
    const warmth = sampleMacroField(state.fields.warmth, state.gridSize, b.x, b.z);
    const traffic = sampleMacroField(state.fields.traffic, state.gridSize, b.x, b.z);
    const fertility = sampleMacroField(state.fields.fertility, state.gridSize, b.x, b.z);

    if (b.kind === "garden") {
      foodRate += (0.34 + b.tier * 0.16) * (0.45 + fertility) * seasonFoodMod * b.condition;
    } else if (b.kind === "workshop" || b.kind === "dock") {
      woodRate += (0.28 + b.tier * 0.14) * b.condition;
    } else if (b.kind === "cottage" || b.kind === "hearth" || b.kind === "landmark") {
      prosperityDelta += (0.06 + b.tier * 0.04) * (0.5 + warmth * 0.5) * b.condition;
    }

    const wear = (0.002 + mist * 0.025) * dt;
    const renew =
      (b.condition < 0.96 && state.ledger.wood > 2 ? 0.015 : 0.005) *
      (0.55 + traffic * 0.45) *
      dt;
    b.condition = clamp01(b.condition - wear + renew);
  }

  // Gentle food consumption proportional to population
  foodRate -= state.residents.length * 0.018;

  // Tick down visual memory ghost foundations
  if (state.ghosts.length > 0) {
    const alive = [];
    for (const g of state.ghosts) {
      g.ttlSeconds -= dt;
      if (g.ttlSeconds > 0) {
        alive.push(g);
      }
    }
    state.ghosts = alive;
  }

  // Passive emergent district bonuses
  let hasHamlet = false;
  let hasMarketTerrace = false;
  let hasHarborQuarter = false;
  for (const d of state.districts) {
    if (d.kind === "hamlet") hasHamlet = true;
    else if (d.kind === "market_terrace") hasMarketTerrace = true;
    else if (d.kind === "harbor_quarter") hasHarborQuarter = true;
  }
  if (hasHamlet) {
    prosperityDelta += 0.05;
  }
  if (hasMarketTerrace) {
    foodRate += 0.08;
    woodRate += 0.06;
  }

  if (state.activeEvent.kind === "trade_boat") {
    const harborMult = hasHarborQuarter ? 1.35 : 1;
    woodRate += 0.7 * state.activeEvent.intensity * harborMult;
    prosperityDelta += 0.3 * state.activeEvent.intensity * harborMult;
  } else if (state.activeEvent.kind === "lantern_feast") {
    foodRate += 0.3 * state.activeEvent.intensity;
    prosperityDelta += 0.45 * state.activeEvent.intensity;
    state.ledger.morale = clamp01(state.ledger.morale + 0.035 * dt);
  } else if (state.activeEvent.kind === "pale_mist") {
    state.ledger.morale = clamp01(state.ledger.morale - 0.014 * state.activeEvent.intensity * dt);
  }

  state.ledger.morale = clamp01(state.ledger.morale + (0.72 - state.ledger.morale) * 0.02 * dt);
  state.ledger.food = Math.max(0, Math.min(240, state.ledger.food + foodRate * dt));
  state.ledger.wood = Math.max(0, Math.min(240, state.ledger.wood + woodRate * dt));
  // Uncapped prosperity drives rolling Eras & milestones
  state.ledger.prosperity = Math.max(0, state.ledger.prosperity + prosperityDelta * dt);

  if (state.ledger.prosperity >= state.nextEraAtProsperity) {
    state.era += 1;
    state.nextEraAtProsperity += 150;
    state.ledger.morale = clamp01(state.ledger.morale + 0.12);
    state.changeCount += 1;
    pushLog(state, "era", `The village entered Era ${state.era}!`);
    state.activeProject = spawnEraProject(state);
    // Retire the oldest unpinned building at capacity so fresh sprouts keep blooming
    if (state.buildings.length >= MACRO_MAX_BUILDINGS) {
      let oldestIdx = -1;
      let oldestAge = -1;
      for (let i = 0; i < state.buildings.length; i++) {
        const b = state.buildings[i]!;
        if (!b.pinned && b.ageSeconds > oldestAge) {
          oldestAge = b.ageSeconds;
          oldestIdx = i;
        }
      }
      if (oldestIdx >= 0) {
        const removed = state.buildings.splice(oldestIdx, 1)[0]!;
        pushGhost(state, removed, "era");
        state.changeCount += 1;
        pushLog(state, "decay", `An old ${removed.kind} made room for Era ${state.era}.`);
      }
    }
  }

  // Ensure an Era project exists and advance it smoothly based on prosperity/morale
  if (!state.activeProject && state.era >= 1) {
    state.activeProject = spawnEraProject(state);
  }
  if (state.activeProject && state.activeProject.stage < 3) {
    const rate = 0.008 + clamp01(state.ledger.prosperity / 400) * 0.012 + state.ledger.morale * 0.008;
    const prevStage = state.activeProject.stage;
    state.activeProject.progress = clamp01(state.activeProject.progress + rate * dt);
    state.activeProject.stage = Math.min(3, Math.floor(state.activeProject.progress * 4));
    if (state.activeProject.stage === 3 && prevStage < 3) {
      state.changeCount += 1;
      pushLog(
        state,
        "era",
        `Completed the Era ${state.activeProject.era} ${state.activeProject.kind} at (${state.activeProject.x}, ${state.activeProject.z})!`,
      );
    }
  }

  // Smart trap-clearing: if residents are getting pinched between buildings,
  // order the obstructing building cleared so the city stays walkable.
  const stuckResident = state.residents.find((r) => (r.stuckSeconds ?? 0) >= 1.5);
  if (stuckResident && state.buildings.length > 2) {
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i]!;
      const d = Math.hypot(b.x - stuckResident.x, b.z - stuckResident.z);
      if (d > 2.2) continue;
      // Strongly prefer clearing unpinned buildings first; protect landmark/hearth last
      const pinPenalty = b.pinned ? 10 : 0;
      const corePenalty = b.kind === "landmark" || b.kind === "hearth" ? 20 : 0;
      const score = d + pinPenalty + corePenalty;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const candidate = state.buildings[bestIdx]!;
      const canClear = !candidate.pinned || (stuckResident.stuckSeconds ?? 0) >= 3.5;
      if (canClear && candidate.kind !== "landmark" && candidate.kind !== "hearth") {
        const removed = state.buildings.splice(bestIdx, 1)[0]!;
        pushGhost(state, removed, "clear");
        state.pendingWorldActions ??= [];
        state.pendingWorldActions.push({
          kind: "clear",
          id: removed.id,
          buildingKind: removed.kind,
          x: removed.x,
          z: removed.z,
        });
        state.changeCount += 1;
        pushLog(
          state,
          "clear",
          `Cleared a ${removed.kind} at (${removed.x}, ${removed.z}) to free trapped villagers.`,
        );
        for (const r of state.residents) {
          if (Math.hypot(r.x - removed.x, r.z - removed.z) < 2.5) {
            r.stuckSeconds = 0;
            r.moodTimerSeconds = 0.1;
          }
        }
        state.districts = detectMacroDistricts(state.buildings, state.buildableMask, state.gridSize);
        stampBuildingDistrictKinds(state);
        state.layoutScore = computeLayoutScore(state);
      }
    }
  }

  if (state.timeSeconds < state.nextGrowthAtSeconds) return;
  state.nextGrowthAtSeconds = state.timeSeconds + MACRO_GROWTH_INTERVAL_SECONDS;

  const salt = state.tick * 17 + state.nextBuildingSeq * 31;

  // 1. Prune severely weathered unpinned buildings so space stays alive
  const kept: MacroBuilding[] = [];
  for (const b of state.buildings) {
    if (!b.pinned && b.condition < 0.18) {
      pushGhost(state, b, "decay");
      state.changeCount += 1;
      pushLog(state, "decay", `A weathered ${b.kind} quietly returned to meadow.`);
      continue;
    }
    kept.push(b);
  }
  state.buildings = kept;

  // 2. Optimize layout: if an unpinned building sits on a poor tile, relocate it to a better one
  let worstBuilding: MacroBuilding | null = null;
  let worstScore = Infinity;
  for (const b of state.buildings) {
    if (b.pinned || b.ageSeconds < 20) continue;
    const s = scoreSiteForKind(state, b.kind, b.x, b.z, b.id);
    const val = Number.isFinite(s) ? s : -1;
    if (val < worstScore) {
      worstScore = val;
      worstBuilding = b;
    }
  }
  if (worstBuilding && worstScore < 0.42) {
    const better = findBestCandidateTile(state, worstBuilding.kind, salt + 11, worstBuilding.id);
    if (better && better.score > worstScore + 0.16) {
      pushGhost(state, worstBuilding, "relocate");
      const fromX = worstBuilding.x;
      const fromZ = worstBuilding.z;
      worstBuilding.x = better.x;
      worstBuilding.z = better.z;
      worstBuilding.condition = Math.max(worstBuilding.condition, 0.72);
      state.pendingWorldActions ??= [];
      state.pendingWorldActions.push({
        kind: "relocate",
        id: worstBuilding.id,
        buildingKind: worstBuilding.kind,
        fromX,
        fromZ,
        toX: better.x,
        toZ: better.z,
      });
      state.changeCount += 1;
      pushLog(state, "relocate", `Shifted a ${worstBuilding.kind} to (${better.x}, ${better.z}) for better flow.`);
    }
  }

  // 3. Upgrade a thriving building if enough wood & prosperity
  const upgradeCandidate = state.buildings.find(
    (b) =>
      b.tier < 3 &&
      b.condition > 0.68 &&
      state.ledger.wood >= 10 &&
      state.ledger.prosperity >= (b.tier + 1) * 14,
  );
  if (upgradeCandidate) {
    upgradeCandidate.tier += 1;
    state.ledger.wood = Math.max(0, state.ledger.wood - 8);
    state.changeCount += 1;
    pushLog(state, "upgrade", `A ${upgradeCandidate.kind} grew to tier ${upgradeCandidate.tier}.`);
  }

  // 4. Sprout a new optimized building to satisfy ecosystem need
  if (state.buildings.length < MACRO_MAX_BUILDINGS && state.ledger.wood >= 8 && state.ledger.food >= 6) {
    const kind = chooseNeededBuildingKind(state, salt + 5);
    const best = findBestCandidateTile(state, kind, salt + 19);
    if (best && best.score > 0.25) {
      const id = `macro-${state.nextBuildingSeq++}`;
      state.buildings.push({
        id,
        kind,
        x: best.x,
        z: best.z,
        tier: 0,
        condition: 0.92,
        ageSeconds: 0,
        pinned: false,
        variant: Math.floor(macroHash01(state.seed, salt + 23) * 3),
      });
      state.pendingWorldActions ??= [];
      state.pendingWorldActions.push({
        kind: "sprout",
        id,
        buildingKind: kind,
        x: best.x,
        z: best.z,
      });
      state.ledger.wood = Math.max(0, state.ledger.wood - 7);
      state.changeCount += 1;
      pushLog(state, "sprout", `A new ${kind} sprouted at (${best.x}, ${best.z}).`);
    }
  }

  // 5. Grow or breathe population to match city capacity
  stepPopulation(state);

  // 6. Refresh emergent districts, infrastructure, and global layout score
  state.districts = detectMacroDistricts(state.buildings, state.buildableMask, state.gridSize);
  stampBuildingDistrictKinds(state);
  state.infrastructure = computeMacroInfrastructure(state);
  state.layoutScore = computeLayoutScore(state);
}

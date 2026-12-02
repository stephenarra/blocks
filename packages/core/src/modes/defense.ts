import { z } from "zod";

export const DEFENSE_GRID_HALF_X = 9;
export const DEFENSE_GRID_HALF_Z = 7;
export const DEFENSE_TOTAL_WAVES = 10;
export const DEFENSE_START_ENERGY = 160;
export const DEFENSE_START_BASE_HP = 20;
export const DEFENSE_TICK_HZ = 20;
export const DEFENSE_TICK_DT = 1 / DEFENSE_TICK_HZ;

export const DEFENSE_TOWER_KINDS = [
  "blaster",
  "frost",
  "cannon",
  "tesla",
] as const;
export const DefenseTowerKindSchema = z.enum(DEFENSE_TOWER_KINDS);
export type DefenseTowerKind = z.infer<typeof DefenseTowerKindSchema>;

export const DEFENSE_ENEMY_KINDS = ["scout", "grunt", "tank", "boss"] as const;
export type DefenseEnemyKind = (typeof DEFENSE_ENEMY_KINDS)[number];

export const DEFENSE_PHASES = [
  "lobby",
  "playing",
  "victory",
  "defeat",
] as const;
export type DefensePhase = (typeof DEFENSE_PHASES)[number];

export interface DefenseTowerSpec {
  kind: DefenseTowerKind;
  label: string;
  tagline: string;
  color: string;
  cost: number;
  range: number;
  damage: number;
  fireInterval: number;
  projectileSpeed: number;
  splashRadius: number;
  slowSec: number;
  chainCount: number;
}

export const DEFENSE_TOWER_SPECS: Record<DefenseTowerKind, DefenseTowerSpec> = {
  blaster: {
    kind: "blaster",
    label: "Pulse Turret",
    tagline: "Fast, reliable single-target laser",
    color: "#38BDF8",
    cost: 50,
    range: 4.5,
    damage: 18,
    fireInterval: 0.45,
    projectileSpeed: 18,
    splashRadius: 0,
    slowSec: 0,
    chainCount: 1,
  },
  frost: {
    kind: "frost",
    label: "Cryo Coil",
    tagline: "Chills enemies (−45% speed)",
    color: "#22D3EE",
    cost: 75,
    range: 4.0,
    damage: 10,
    fireInterval: 0.75,
    projectileSpeed: 15,
    splashRadius: 1.6,
    slowSec: 2.6,
    chainCount: 1,
  },
  cannon: {
    kind: "cannon",
    label: "Mortar Cannon",
    tagline: "Heavy area-of-effect blast",
    color: "#F97316",
    cost: 110,
    range: 5.5,
    damage: 44,
    fireInterval: 1.35,
    projectileSpeed: 11,
    splashRadius: 2.4,
    slowSec: 0,
    chainCount: 1,
  },
  tesla: {
    kind: "tesla",
    label: "Arc Spire",
    tagline: "Instant chain lightning (3 targets)",
    color: "#A855F7",
    cost: 130,
    range: 4.2,
    damage: 24,
    fireInterval: 0.85,
    projectileSpeed: 0,
    splashRadius: 0,
    slowSec: 0,
    chainCount: 3,
  },
};

export interface DefenseEnemySpec {
  kind: DefenseEnemyKind;
  label: string;
  color: string;
  hp: number;
  speed: number;
  reward: number;
  baseDamage: number;
  scale: number;
}

export const DEFENSE_ENEMY_SPECS: Record<DefenseEnemyKind, DefenseEnemySpec> = {
  scout: {
    kind: "scout",
    label: "Scout",
    color: "#22C55E",
    hp: 42,
    speed: 3.1,
    reward: 12,
    baseDamage: 1,
    scale: 0.75,
  },
  grunt: {
    kind: "grunt",
    label: "Raider",
    color: "#F59E0B",
    hp: 95,
    speed: 2.0,
    reward: 18,
    baseDamage: 1,
    scale: 0.95,
  },
  tank: {
    kind: "tank",
    label: "Juggernaut",
    color: "#EF4444",
    hp: 260,
    speed: 1.25,
    reward: 35,
    baseDamage: 2,
    scale: 1.25,
  },
  boss: {
    kind: "boss",
    label: "Dreadnought",
    color: "#C026D3",
    hp: 950,
    speed: 0.95,
    reward: 120,
    baseDamage: 5,
    scale: 1.65,
  },
};

/** Winding S-curve track from Spawn Portal (-8, -5) to Base Core (8, 5). */
export const DEFENSE_WAYPOINTS: ReadonlyArray<readonly [number, number]> = [
  [-8, -5],
  [5, -5],
  [5, 0],
  [-5, 0],
  [-5, 5],
  [8, 5],
];

const buildPathTileSet = (): Set<string> => {
  const set = new Set<string>();
  for (let i = 0; i < DEFENSE_WAYPOINTS.length - 1; i++) {
    const [x1, z1] = DEFENSE_WAYPOINTS[i]!;
    const [x2, z2] = DEFENSE_WAYPOINTS[i + 1]!;
    const dx = Math.sign(x2 - x1);
    const dz = Math.sign(z2 - z1);
    let cx = x1;
    let cz = z1;
    set.add(`${cx},${cz}`);
    while (cx !== x2 || cz !== z2) {
      cx += dx;
      cz += dz;
      set.add(`${cx},${cz}`);
    }
  }
  return set;
};

export const DEFENSE_PATH_TILES: ReadonlySet<string> = buildPathTileSet();

export const isDefensePathTile = (x: number, z: number): boolean =>
  DEFENSE_PATH_TILES.has(`${Math.round(x)},${Math.round(z)}`);

export const isInsideDefenseGrid = (x: number, z: number): boolean =>
  Number.isInteger(x) &&
  Number.isInteger(z) &&
  x >= -DEFENSE_GRID_HALF_X &&
  x <= DEFENSE_GRID_HALF_X &&
  z >= -DEFENSE_GRID_HALF_Z &&
  z <= DEFENSE_GRID_HALF_Z;

export interface DefensePlayer {
  id: string;
  name: string;
  color: string;
  energy: number;
  kills: number;
  connected: boolean;
}

export interface DefenseTower {
  id: string;
  kind: DefenseTowerKind;
  x: number;
  z: number;
  level: number;
  ownerId: string;
  cooldown: number;
  aimYaw: number;
}

export interface DefenseEnemy {
  id: string;
  kind: DefenseEnemyKind;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  speed: number;
  slowTimer: number;
  waypointIndex: number;
  reward: number;
  baseDamage: number;
}

export interface DefenseProjectile {
  id: string;
  kind: DefenseTowerKind;
  x: number;
  z: number;
  targetId: string;
  targetX: number;
  targetZ: number;
  speed: number;
  damage: number;
  splashRadius: number;
  slowSec: number;
  ownerId: string;
}

export interface DefenseBeam {
  id: string;
  kind: DefenseTowerKind;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  ttl: number;
}

export interface DefenseMatchState {
  code: string;
  phase: DefensePhase;
  tick: number;
  wave: number;
  totalWaves: number;
  baseHp: number;
  maxBaseHp: number;
  nextWaveIn: number;
  spawnQueue: DefenseEnemyKind[];
  spawnCooldown: number;
  players: Record<string, DefensePlayer>;
  towers: Record<string, DefenseTower>;
  enemies: DefenseEnemy[];
  projectiles: DefenseProjectile[];
  beams: DefenseBeam[];
  totalKills: number;
  nextEntityId: number;
}

export const getTowerUpgradeCost = (tower: DefenseTower): number => {
  const spec = DEFENSE_TOWER_SPECS[tower.kind];
  return Math.round(spec.cost * (0.85 * tower.level));
};

export const getTowerSellRefund = (tower: DefenseTower): number => {
  const spec = DEFENSE_TOWER_SPECS[tower.kind];
  let invested = spec.cost;
  for (let lvl = 1; lvl < tower.level; lvl++) {
    invested += Math.round(spec.cost * (0.85 * lvl));
  }
  return Math.round(invested * 0.7);
};

export const getTowerEffectiveStats = (tower: DefenseTower) => {
  const spec = DEFENSE_TOWER_SPECS[tower.kind];
  const lvlMult = 1 + (tower.level - 1) * 0.45;
  return {
    damage: Math.round(spec.damage * lvlMult),
    range: Number((spec.range + (tower.level - 1) * 0.5).toFixed(2)),
    fireInterval: Math.max(0.2, spec.fireInterval * Math.pow(0.9, tower.level - 1)),
    splashRadius: spec.splashRadius,
    slowSec: spec.slowSec,
    chainCount: spec.chainCount + (tower.kind === "tesla" && tower.level >= 3 ? 1 : 0),
    projectileSpeed: spec.projectileSpeed,
  };
};

export const buildWaveQueue = (wave: number): DefenseEnemyKind[] => {
  const queue: DefenseEnemyKind[] = [];
  const count = 6 + wave * 3;
  for (let i = 0; i < count; i++) {
    if (wave >= 4 && i % 5 === 4) {
      queue.push("tank");
    } else if (wave >= 2 && i % 2 === 0) {
      queue.push("grunt");
    } else {
      queue.push("scout");
    }
  }
  if (wave === 5 || wave === 10) {
    queue.push("boss");
  }
  return queue;
};

export const createInitialDefenseState = (code = "DEF1"): DefenseMatchState => ({
  code,
  phase: "lobby",
  tick: 0,
  wave: 0,
  totalWaves: DEFENSE_TOTAL_WAVES,
  baseHp: DEFENSE_START_BASE_HP,
  maxBaseHp: DEFENSE_START_BASE_HP,
  nextWaveIn: 0,
  spawnQueue: [],
  spawnCooldown: 0,
  players: {},
  towers: {},
  enemies: [],
  projectiles: [],
  beams: [],
  totalKills: 0,
  nextEntityId: 1,
});

export const canPlaceDefenseTower = (
  state: DefenseMatchState,
  x: number,
  z: number
): boolean => {
  if (!isInsideDefenseGrid(x, z)) return false;
  if (isDefensePathTile(x, z)) return false;
  for (const t of Object.values(state.towers)) {
    if (t.x === x && t.z === z) return false;
  }
  return true;
};

export const startDefenseMatch = (state: DefenseMatchState): void => {
  state.phase = "playing";
  state.tick = 0;
  state.wave = 1;
  state.baseHp = state.maxBaseHp;
  state.towers = {};
  state.enemies = [];
  state.projectiles = [];
  state.beams = [];
  state.totalKills = 0;
  state.spawnQueue = buildWaveQueue(1);
  state.spawnCooldown = 1.5;
  state.nextWaveIn = 0;
  for (const player of Object.values(state.players)) {
    player.energy = DEFENSE_START_ENERGY;
    player.kills = 0;
  }
};

export const placeDefenseTower = (
  state: DefenseMatchState,
  playerId: string,
  kind: DefenseTowerKind,
  x: number,
  z: number
): DefenseTower | null => {
  if (state.phase !== "playing" && state.phase !== "lobby") return null;
  const player = state.players[playerId];
  if (!player) return null;
  if (!canPlaceDefenseTower(state, x, z)) return null;

  const spec = DEFENSE_TOWER_SPECS[kind];
  if (player.energy < spec.cost) return null;

  player.energy -= spec.cost;
  const id = `tw_${state.nextEntityId++}`;
  const tower: DefenseTower = {
    id,
    kind,
    x,
    z,
    level: 1,
    ownerId: playerId,
    cooldown: 0,
    aimYaw: 0,
  };
  state.towers[id] = tower;
  return tower;
};

export const upgradeDefenseTower = (
  state: DefenseMatchState,
  playerId: string,
  towerId: string
): boolean => {
  const player = state.players[playerId];
  const tower = state.towers[towerId];
  if (!player || !tower || tower.level >= 3) return false;
  const cost = getTowerUpgradeCost(tower);
  if (player.energy < cost) return false;
  player.energy -= cost;
  tower.level += 1;
  return true;
};

export const sellDefenseTower = (
  state: DefenseMatchState,
  playerId: string,
  towerId: string
): boolean => {
  const player = state.players[playerId];
  const tower = state.towers[towerId];
  if (!player || !tower) return false;
  if (tower.ownerId !== playerId) return false;
  player.energy += getTowerSellRefund(tower);
  delete state.towers[towerId];
  return true;
};

export const sendNextDefenseWaveNow = (
  state: DefenseMatchState,
  playerId: string
): boolean => {
  if (state.phase !== "playing") return false;
  if (state.spawnQueue.length > 0 || state.nextWaveIn <= 0) return false;
  if (state.wave >= state.totalWaves) return false;

  const player = state.players[playerId];
  if (player) {
    player.energy += 15;
  }
  state.wave += 1;
  state.spawnQueue = buildWaveQueue(state.wave);
  state.spawnCooldown = 0.25;
  state.nextWaveIn = 0;
  return true;
};

const damageEnemy = (
  state: DefenseMatchState,
  enemy: DefenseEnemy,
  damage: number,
  ownerId: string,
  slowSec = 0
) => {
  if (enemy.hp <= 0) return;
  enemy.hp -= damage;
  if (slowSec > 0) {
    enemy.slowTimer = Math.max(enemy.slowTimer, slowSec);
  }
  if (enemy.hp <= 0) {
    state.totalKills += 1;
    const owner = state.players[ownerId];
    if (owner) {
      owner.kills += 1;
    }
    // Every connected defender receives the kill bounty so co-op feels collaborative
    const connected = Object.values(state.players).filter((p) => p.connected);
    const recipients = connected.length > 0 ? connected : Object.values(state.players);
    for (const p of recipients) {
      p.energy += enemy.reward;
    }
  }
};

/**
 * Pure deterministic fixed-timestep Tower Defense simulation tick.
 * Identical on Cloudflare Durable Object and browser/tests.
 */
export const stepDefenseState = (
  state: DefenseMatchState,
  dt: number = DEFENSE_TICK_DT
): void => {
  if (state.phase !== "playing") return;
  const clampedDt = Math.min(Math.max(dt, 0.001), 0.1);
  state.tick += 1;

  // 1. Decay visual beams
  for (let i = state.beams.length - 1; i >= 0; i--) {
    const beam = state.beams[i]!;
    beam.ttl -= clampedDt;
    if (beam.ttl <= 0) {
      state.beams.splice(i, 1);
    }
  }

  // 2. Spawn enemies from the active wave queue
  if (state.spawnQueue.length > 0) {
    state.spawnCooldown -= clampedDt;
    if (state.spawnCooldown <= 0) {
      const kind = state.spawnQueue.shift()!;
      const spec = DEFENSE_ENEMY_SPECS[kind];
      const waveHpScale = 1 + (state.wave - 1) * 0.22;
      const [startX, startZ] = DEFENSE_WAYPOINTS[0]!;
      const maxHp = Math.round(spec.hp * waveHpScale);
      state.enemies.push({
        id: `en_${state.nextEntityId++}`,
        kind,
        x: startX,
        z: startZ,
        hp: maxHp,
        maxHp,
        speed: spec.speed,
        slowTimer: 0,
        waypointIndex: 1,
        reward: spec.reward,
        baseDamage: spec.baseDamage,
      });
      state.spawnCooldown = kind === "boss" ? 1.8 : 0.72;
    }
  }

  // 3. Move enemies along waypoints
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const enemy = state.enemies[i]!;
    if (enemy.hp <= 0) {
      state.enemies.splice(i, 1);
      continue;
    }
    if (enemy.slowTimer > 0) {
      enemy.slowTimer = Math.max(0, enemy.slowTimer - clampedDt);
    }
    const effectiveSpeed = enemy.slowTimer > 0 ? enemy.speed * 0.55 : enemy.speed;
    let remaining = effectiveSpeed * clampedDt;

    while (remaining > 0 && enemy.waypointIndex < DEFENSE_WAYPOINTS.length) {
      const [wx, wz] = DEFENSE_WAYPOINTS[enemy.waypointIndex]!;
      const dx = wx - enemy.x;
      const dz = wz - enemy.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= remaining) {
        enemy.x = wx;
        enemy.z = wz;
        remaining -= dist;
        enemy.waypointIndex += 1;
      } else {
        enemy.x += (dx / dist) * remaining;
        enemy.z += (dz / dist) * remaining;
        remaining = 0;
      }
    }

    // Reached Base Core!
    if (enemy.waypointIndex >= DEFENSE_WAYPOINTS.length) {
      state.baseHp = Math.max(0, state.baseHp - enemy.baseDamage);
      state.enemies.splice(i, 1);
      if (state.baseHp <= 0) {
        state.phase = "defeat";
        return;
      }
    }
  }

  // 4. Fire towers at the furthest-along enemy in range
  for (const tower of Object.values(state.towers)) {
    if (tower.cooldown > 0) {
      tower.cooldown = Math.max(0, tower.cooldown - clampedDt);
    }
    if (tower.cooldown > 0) continue;

    const stats = getTowerEffectiveStats(tower);
    const inRange = state.enemies.filter((e) => {
      if (e.hp <= 0) return false;
      return Math.hypot(e.x - tower.x, e.z - tower.z) <= stats.range;
    });
    if (inRange.length === 0) continue;

    // Target enemy closest to the Base Core (highest waypointIndex)
    inRange.sort((a, b) => b.waypointIndex - a.waypointIndex);
    const primary = inRange[0]!;
    tower.aimYaw = Math.atan2(primary.x - tower.x, primary.z - tower.z);
    tower.cooldown = stats.fireInterval;

    if (tower.kind === "tesla") {
      // Instant chain lightning hits up to chainCount enemies
      const targets = inRange.slice(0, stats.chainCount);
      let prevX = tower.x;
      let prevZ = tower.z;
      for (const target of targets) {
        damageEnemy(state, target, stats.damage, tower.ownerId, 0);
        state.beams.push({
          id: `bm_${state.nextEntityId++}`,
          kind: "tesla",
          fromX: prevX,
          fromZ: prevZ,
          toX: target.x,
          toZ: target.z,
          ttl: 0.16,
        });
        prevX = target.x;
        prevZ = target.z;
      }
    } else {
      state.projectiles.push({
        id: `pr_${state.nextEntityId++}`,
        kind: tower.kind,
        x: tower.x,
        z: tower.z,
        targetId: primary.id,
        targetX: primary.x,
        targetZ: primary.z,
        speed: stats.projectileSpeed,
        damage: stats.damage,
        splashRadius: stats.splashRadius,
        slowSec: stats.slowSec,
        ownerId: tower.ownerId,
      });
    }
  }

  // 5. Advance projectiles and resolve impacts
  const enemyById = new Map(state.enemies.map((e) => [e.id, e]));
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const proj = state.projectiles[i]!;
    const target = enemyById.get(proj.targetId);
    if (target && target.hp > 0) {
      proj.targetX = target.x;
      proj.targetZ = target.z;
    }

    const dx = proj.targetX - proj.x;
    const dz = proj.targetZ - proj.z;
    const dist = Math.hypot(dx, dz);
    const stepDist = proj.speed * clampedDt;

    if (dist <= stepDist + 0.25) {
      if (proj.splashRadius > 0) {
        for (const e of state.enemies) {
          if (
            e.hp > 0 &&
            Math.hypot(e.x - proj.targetX, e.z - proj.targetZ) <=
              proj.splashRadius
          ) {
            damageEnemy(state, e, proj.damage, proj.ownerId, proj.slowSec);
          }
        }
        state.beams.push({
          id: `bm_${state.nextEntityId++}`,
          kind: proj.kind,
          fromX: proj.targetX,
          fromZ: proj.targetZ,
          toX: proj.targetX,
          toZ: proj.targetZ,
          ttl: 0.2,
        });
      } else if (target && target.hp > 0) {
        damageEnemy(state, target, proj.damage, proj.ownerId, proj.slowSec);
      }
      state.projectiles.splice(i, 1);
    } else {
      proj.x += (dx / dist) * stepDist;
      proj.z += (dz / dist) * stepDist;
    }
  }

  // Prune dead enemies
  state.enemies = state.enemies.filter((e) => e.hp > 0);

  // 6. Wave completion & auto-progression
  if (state.spawnQueue.length === 0 && state.enemies.length === 0) {
    if (state.wave >= state.totalWaves) {
      state.phase = "victory";
      return;
    }
    if (state.nextWaveIn <= 0) {
      state.nextWaveIn = 6.0;
    } else {
      state.nextWaveIn = Math.max(0, state.nextWaveIn - clampedDt);
      if (state.nextWaveIn <= 0) {
        state.wave += 1;
        state.spawnQueue = buildWaveQueue(state.wave);
        state.spawnCooldown = 0.5;
      }
    }
  }
};

/** Wire protocol between /defense/[code] browser clients and DefenseRoom DO */
export const DefenseClientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("join"),
    name: z.string().min(1).max(24),
  }),
  z.object({
    type: z.literal("start_match"),
  }),
  z.object({
    type: z.literal("place_tower"),
    kind: DefenseTowerKindSchema,
    x: z.number().int(),
    z: z.number().int(),
  }),
  z.object({
    type: z.literal("upgrade_tower"),
    towerId: z.string().min(1),
  }),
  z.object({
    type: z.literal("sell_tower"),
    towerId: z.string().min(1),
  }),
  z.object({
    type: z.literal("send_wave"),
  }),
]);
export type DefenseClientMessage = z.infer<typeof DefenseClientMessageSchema>;

export type DefenseServerMessage =
  | {
      type: "welcome";
      playerId: string;
      state: DefenseMatchState;
    }
  | {
      type: "snapshot";
      state: DefenseMatchState;
    }
  | {
      type: "error";
      message: string;
    };

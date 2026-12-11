import {
  createDefaultEnvironmentField,
  type EnvironmentField,
  type EnvironmentZone,
} from "../environment";
import {
  createDefaultPart,
  DEFAULT_LAYER_ID,
  IDENTITY_TRANSFORM,
  type Assembly,
  type Part,
  type SceneState,
  type Wire,
} from "../schema";
import { getVisibleParts } from "../spatial";

/**
 * Daily Physics Gauntlet — Deterministic Seeded Contraption Auto-Battler
 *
 * Zero-UI domain primitives for:
 *  - Deterministic daily seed (`YYYY-MM-DD` -> arena, EnvironmentField, part budget)
 *  - Opposing-goal 3D arenas: Sumo Ring, Boulder Shove, King of the Tilting Deck
 *  - Autonomous contraption presets using Trigger -> Action wires & sensors
 *  - Bracket assembly & SceneState -> Assembly extraction for local Rapier duels
 */

export const GAUNTLET_ARENA_IDS = [
  "sumo_ring",
  "boulder_shove",
  "tilting_deck",
] as const;

export type GauntletArenaId = (typeof GAUNTLET_ARENA_IDS)[number];

export interface GauntletArenaSpec {
  id: GauntletArenaId;
  name: string;
  tagline: string;
  goalText: string;
  durationSec: number;
  ringRadius?: number;
  deckHalfExtents: [number, number, number];
}

export const GAUNTLET_ARENA_SPECS: Record<GauntletArenaId, GauntletArenaSpec> = {
  sumo_ring: {
    id: "sumo_ring",
    name: "Sumo Ring",
    tagline: "Elevated circular arena — knock your rival off the edge!",
    goalText: "Push the rival out of the 9m ring or hold the center after 12s.",
    durationSec: 12,
    ringRadius: 9,
    deckHalfExtents: [9, 0.5, 9],
  },
  boulder_shove: {
    id: "boulder_shove",
    name: "Boulder Shove",
    tagline: "Opposing-goal tug-of-war over a heavy central boulder.",
    goalText: "Shove the center boulder past your rival's endzone (-Z)!",
    durationSec: 14,
    deckHalfExtents: [6.5, 0.5, 11],
  },
  tilting_deck: {
    id: "tilting_deck",
    name: "King of the Tilting Deck",
    tagline: "A seesaw platform that tips under weight and momentum.",
    goalText: "Keep your build on the deck while dumping your rival off!",
    durationSec: 12,
    deckHalfExtents: [7.5, 0.4, 9.5],
  },
};

export interface DailyGauntletChallenge {
  dateKey: string;
  seed: number;
  title: string;
  subtitle: string;
  arenaId: GauntletArenaId;
  arena: GauntletArenaSpec;
  durationSec: number;
  partBudget: number;
  environmentField: EnvironmentField;
}

export interface GauntletOpponent {
  id: string;
  name: string;
  authorName: string;
  rating: number;
  tagline: string;
  modelId?: string;
  assembly: Assembly;
  wires: Record<string, Wire>;
}

/** Deterministic FNV-1a 32-bit hash */
export const hashDateKeyToSeed = (dateKey: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    hash ^= dateKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

/** Deterministic Mulberry32 PRNG */
const createSeededRng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const getDailyDateKey = (date: Date = new Date()): string => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

interface SeededModifierSpec {
  label: string;
  apply: (
    zones: EnvironmentZone[],
    rng: () => number
  ) => Partial<EnvironmentField>;
}

const DAILY_MODIFIERS: readonly SeededModifierSpec[] = [
  {
    label: "Crosswind Tunnel",
    apply: (zones, rng) => {
      const dir = rng() > 0.5 ? 1 : -1;
      zones.push({
        id: "daily_wind_tunnel",
        kind: "wind_tunnel",
        label: "Crosswind Tunnel",
        center: [0, 2.2, 0],
        halfExtents: [8, 2.6, 3.2],
        vector: [dir * 13, 0, 0],
        intensity: 1,
      });
      return { wind: [dir * 4.5, 0, 0] };
    },
  },
  {
    label: "Icy Center Patch",
    apply: (zones) => {
      zones.push({
        id: "daily_ice_patch",
        kind: "ice_patch",
        label: "Frost Patch",
        center: [0, 0.25, 0],
        halfExtents: [4.8, 0.8, 4.8],
        intensity: 0.08,
      });
      return { surfaceFriction: 0.45 };
    },
  },
  {
    label: "Thermal Updraft Core",
    apply: (zones) => {
      zones.push({
        id: "daily_updraft",
        kind: "updraft",
        label: "Thermal Updraft",
        center: [0, 3.0, 0],
        halfExtents: [3.2, 3.5, 3.2],
        vector: [0, 20, 0],
        intensity: 20,
      });
      return {};
    },
  },
  {
    label: "Low-G Pocket",
    apply: (zones) => {
      zones.push({
        id: "daily_low_g",
        kind: "low_gravity",
        label: "Low-G Field",
        center: [0, 2.5, 0],
        halfExtents: [4.5, 3.0, 4.5],
        intensity: 0.38,
      });
      return {};
    },
  },
  {
    label: "Flooded Moat",
    apply: (zones, rng) => {
      const flow = rng() > 0.5 ? 4 : -4;
      zones.push({
        id: "daily_water",
        kind: "water_plane",
        label: "Shallow Surge",
        center: [0, 0.15, 0],
        halfExtents: [5.5, 0.5, 3.5],
        vector: [flow, 0, 0],
      });
      return {};
    },
  },
];

const GRAVITY_FLAVORS = [
  { label: "Earth 1g", gravity: -10.5 },
  { label: "Lunar 0.6g", gravity: -6.4 },
  { label: "Heavy 1.35g", gravity: -14.2 },
] as const;

/**
 * Generates a 100% deterministic Daily Physics Gauntlet challenge for any UTC `dateKey` (`YYYY-MM-DD`).
 */
export const generateDailyGauntlet = (
  dateKey: string = getDailyDateKey()
): DailyGauntletChallenge => {
  const seed = hashDateKeyToSeed(`gauntlet:${dateKey}`);
  const rng = createSeededRng(seed);

  const arenaId =
    GAUNTLET_ARENA_IDS[Math.floor(rng() * GAUNTLET_ARENA_IDS.length)] ??
    "sumo_ring";
  const arena = GAUNTLET_ARENA_SPECS[arenaId];

  const gravityFlavor =
    GRAVITY_FLAVORS[Math.floor(rng() * GRAVITY_FLAVORS.length)] ??
    GRAVITY_FLAVORS[0];

  const firstModIdx = Math.floor(rng() * DAILY_MODIFIERS.length);
  const secondModIdx =
    (firstModIdx + 1 + Math.floor(rng() * (DAILY_MODIFIERS.length - 1))) %
    DAILY_MODIFIERS.length;

  const zones: EnvironmentZone[] = [];
  const modA = DAILY_MODIFIERS[firstModIdx]!;
  const modB = DAILY_MODIFIERS[secondModIdx]!;

  const fieldOverridesA = modA.apply(zones, rng);
  const useSecondModifier = rng() > 0.35;
  const fieldOverridesB = useSecondModifier ? modB.apply(zones, rng) : {};

  const partBudget = 14 + Math.floor(rng() * 5) * 2; // 14, 16, 18, 20, or 22

  const environmentField = createDefaultEnvironmentField({
    gravity: gravityFlavor.gravity,
    ...fieldOverridesA,
    ...fieldOverridesB,
    zones,
  });

  const subtitle = useSecondModifier
    ? `${gravityFlavor.label} · ${modA.label} + ${modB.label}`
    : `${gravityFlavor.label} · ${modA.label}`;

  return {
    dateKey,
    seed,
    title: `${arena.name} · ${modA.label}`,
    subtitle,
    arenaId,
    arena,
    durationSec: arena.durationSec,
    partBudget,
    environmentField,
  };
};

const makePart = (
  kind: string,
  position: [number, number, number],
  color: string,
  rotation: [number, number, number] = [0, 0, 0],
  props?: Record<string, unknown>
): Part =>
  createDefaultPart({
    kind,
    position,
    color,
    rotation,
    layer: DEFAULT_LAYER_ID,
    material: kind === "wedge" ? "metallic" : "glossy",
    ...(props ? { props } : {}),
  });

/**
 * Handcrafted autonomous contraption rivals wired with intuitive Trigger -> Action logic
 * so players always have a rich daily bracket with zero matchmaking wait.
 */
export const BUILTIN_GAUNTLET_OPPONENTS: readonly GauntletOpponent[] = [
  {
    id: "preset-wedge-rammer",
    name: "Bullseye Rammer",
    authorName: "Blocks Bot",
    rating: 1120,
    tagline: "Proximity Eye fires twin rear boosters the instant you enter its cone.",
    assembly: {
      id: "preset-wedge-rammer",
      name: "Bullseye Rammer",
      physicsMode: "dynamic",
      transform: { ...IDENTITY_TRANSFORM },
      parts: {
        core: makePart("cockpit", [0, 1, 0], "#EF4444"),
        eye: makePart("proximity_eye", [0, 2, -1], "#38BDF8", [0, 0, 0], {
          target: "rival",
          mode: "while_active",
          range: 11,
          fov: 80,
        }),
        plow: makePart("wedge", [0, 1, -1], "#475569", [0, 1, 0]),
        w_fl: makePart("wheel", [-1, 0, -1], "#1E293B"),
        w_fr: makePart("wheel", [1, 0, -1], "#1E293B"),
        w_bl: makePart("wheel", [-1, 0, 1], "#1E293B"),
        w_br: makePart("wheel", [1, 0, 1], "#1E293B"),
        t_l: makePart("thruster", [-1, 1, 1], "#F97316", [0, 0, 0], {
          thrustForce: 34,
          thrustDir: [0, 0, -1],
          needsSignal: true,
        }),
        t_r: makePart("thruster", [1, 1, 1], "#F97316", [0, 0, 0], {
          thrustForce: 34,
          thrustDir: [0, 0, -1],
          needsSignal: true,
        }),
      },
    },
    wires: {
      w_ram_1: {
        id: "w_ram_1",
        fromPartId: "eye",
        toPartId: "t_l",
        fromPort: "out",
        toPort: "trigger",
        kind: "signal",
        condition: { target: "rival", mode: "while_active", range: 11, fov: 80 },
        color: "#06B6D4",
      },
      w_ram_2: {
        id: "w_ram_2",
        fromPartId: "eye",
        toPartId: "t_r",
        fromPort: "out",
        toPort: "trigger",
        kind: "signal",
        condition: { target: "rival", mode: "while_active", range: 11, fov: 80 },
        color: "#06B6D4",
      },
    },
  },
  {
    id: "preset-bumper-juggernaut",
    name: "Shockwave Juggernaut",
    authorName: "Blocks Bot",
    rating: 1240,
    tagline: "Heavy low armor with a Touch Bumper wired to a pulsing forward piston.",
    assembly: {
      id: "preset-bumper-juggernaut",
      name: "Shockwave Juggernaut",
      physicsMode: "dynamic",
      transform: { ...IDENTITY_TRANSFORM },
      parts: {
        core: makePart("cockpit", [0, 1, 0], "#A855F7"),
        touch: makePart("touch_bumper", [0, 1, -2], "#F43F5E", [0, 0, 0], {
          target: "rival",
          mode: "pulse",
          range: 2.8,
          fov: 360,
          pulseDurationSec: 1.0,
        }),
        piston: makePart("piston", [0, 1, -1], "#FACC15", [0, 0, 0], {
          pushForce: 22,
          pushDir: [0, 0.25, -1],
        }),
        arm_l: makePart("wedge", [-1, 1, 0], "#334155", [0, 2, 0]),
        arm_r: makePart("wedge", [1, 1, 0], "#334155", [0, 0, 0]),
        w_fl: makePart("wheel", [-1, 0, -1], "#1E293B"),
        w_fr: makePart("wheel", [1, 0, -1], "#1E293B"),
        w_bl: makePart("wheel", [-1, 0, 1], "#1E293B"),
        w_br: makePart("wheel", [1, 0, 1], "#1E293B"),
        t_c: makePart("thruster", [0, 1, 1], "#F97316", [0, 0, 0], {
          thrustForce: 26,
          thrustDir: [0, 0, -1],
          needsSignal: false,
        }),
      },
    },
    wires: {
      w_jug_1: {
        id: "w_jug_1",
        fromPartId: "touch",
        toPartId: "piston",
        fromPort: "out",
        toPort: "in",
        kind: "signal",
        condition: {
          target: "rival",
          mode: "pulse",
          range: 2.8,
          fov: 360,
          pulseDurationSec: 1.0,
        },
        color: "#F59E0B",
      },
    },
  },
  {
    id: "preset-pulse-striker",
    name: "Tempo Striker",
    authorName: "Blocks Bot",
    rating: 1180,
    tagline: "Timer Pulse rhythmically bursts a center thruster + turret volley.",
    assembly: {
      id: "preset-pulse-striker",
      name: "Tempo Striker",
      physicsMode: "dynamic",
      transform: { ...IDENTITY_TRANSFORM },
      parts: {
        core: makePart("cockpit", [0, 1, 0], "#10B981"),
        timer: makePart("timer_pulse", [0, 2, 0], "#F59E0B", [0, 0, 0], {
          frequency: 0.7,
        }),
        turret: makePart("turret", [0, 2, -1], "#0EA5E9", [0, 0, 0], {
          needsSignal: true,
          pulseRadius: 10,
          pulseForce: 16,
          fireRate: 1.4,
        }),
        bumper_f: makePart("bumper", [0, 1, -1], "#EC4899", [3, 0, 0]),
        w_fl: makePart("wheel", [-1, 0, -1], "#1E293B"),
        w_fr: makePart("wheel", [1, 0, -1], "#1E293B"),
        w_bl: makePart("wheel", [-1, 0, 1], "#1E293B"),
        w_br: makePart("wheel", [1, 0, 1], "#1E293B"),
        t_back: makePart("thruster", [0, 1, 1], "#F97316", [0, 0, 0], {
          thrustForce: 40,
          thrustDir: [0, 0, -1],
          needsSignal: true,
        }),
      },
    },
    wires: {
      w_str_1: {
        id: "w_str_1",
        fromPartId: "timer",
        toPartId: "t_back",
        fromPort: "out",
        toPort: "trigger",
        kind: "signal",
        condition: { mode: "while_active" },
        color: "#06B6D4",
      },
      w_str_2: {
        id: "w_str_2",
        fromPartId: "timer",
        toPartId: "turret",
        fromPort: "out",
        toPort: "trigger",
        kind: "signal",
        condition: { mode: "while_active" },
        color: "#10B981",
      },
    },
  },
  {
    id: "preset-wide-fortress",
    name: "Bastion Bulldozer",
    authorName: "Blocks Bot",
    rating: 1310,
    tagline: "Wide low-CG shovel that resists crosswinds and flips top-heavy rivals.",
    assembly: {
      id: "preset-wide-fortress",
      name: "Bastion Bulldozer",
      physicsMode: "dynamic",
      transform: { ...IDENTITY_TRANSFORM },
      parts: {
        core: makePart("cockpit", [0, 1, 0], "#0EA5E9"),
        eye: makePart("proximity_eye", [0, 2, -1], "#38BDF8", [0, 0, 0], {
          target: "rival",
          mode: "while_active",
          range: 12,
          fov: 90,
        }),
        plow_l: makePart("wedge", [-1, 1, -1], "#64748B", [0, 1, 0]),
        plow_c: makePart("wedge", [0, 1, -1], "#64748B", [0, 1, 0]),
        plow_r: makePart("wedge", [1, 1, -1], "#64748B", [0, 1, 0]),
        w_fl: makePart("wheel", [-2, 0, -1], "#1E293B"),
        w_fr: makePart("wheel", [2, 0, -1], "#1E293B"),
        w_bl: makePart("wheel", [-2, 0, 1], "#1E293B"),
        w_br: makePart("wheel", [2, 0, 1], "#1E293B"),
        t_c: makePart("thruster", [0, 1, 1], "#F97316", [0, 0, 0], {
          thrustForce: 46,
          thrustDir: [0, 0, -1],
          needsSignal: true,
        }),
      },
    },
    wires: {
      w_for_1: {
        id: "w_for_1",
        fromPartId: "eye",
        toPartId: "t_c",
        fromPort: "out",
        toPort: "trigger",
        kind: "signal",
        condition: { target: "rival", mode: "while_active", range: 12, fov: 90 },
        color: "#06B6D4",
      },
    },
  },
];

export const getBuiltinGauntletOpponent = (
  id: string
): GauntletOpponent | undefined =>
  BUILTIN_GAUNTLET_OPPONENTS.find((opp) => opp.id === id);

/**
 * Returns today's deterministically ordered Gauntlet bracket, blending any
 * real player-published opponents with the built-in autonomous bots.
 */
export const getDailyGauntletBracket = (
  dateKey: string = getDailyDateKey(),
  extraOpponents: readonly GauntletOpponent[] = []
): GauntletOpponent[] => {
  const seed = hashDateKeyToSeed(`bracket:${dateKey}`);
  const rng = createSeededRng(seed);
  const pool = [...extraOpponents, ...BUILTIN_GAUNTLET_OPPONENTS];
  const deduped: GauntletOpponent[] = [];
  const seen = new Set<string>();
  for (const opp of pool) {
    if (seen.has(opp.id)) continue;
    seen.add(opp.id);
    deduped.push(opp);
  }
  // Fisher-Yates shuffle seeded by today's dateKey
  for (let i = deduped.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = deduped[i]!;
    deduped[i] = deduped[j]!;
    deduped[j] = tmp;
  }
  return deduped;
};

/**
 * Extracts a normalized, origin-centered spawnable `Assembly` from any `SceneState`
 * so any player-saved model can immediately fight in the Gauntlet or a Battle Postcard.
 */
export const extractContraptionAssembly = (
  scene: SceneState,
  name: string,
  ownerId?: string
): { assembly: Assembly; wires: Record<string, Wire> } => {
  const visible = getVisibleParts(scene);
  if (visible.length === 0) {
    const fallback = BUILTIN_GAUNTLET_OPPONENTS[0]!;
    return {
      assembly: {
        ...fallback.assembly,
        id: `asm_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        name,
        ...(ownerId ? { ownerId } : {}),
      },
      wires: { ...fallback.wires },
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const p of visible) {
    if (p.position[0] < minX) minX = p.position[0];
    if (p.position[0] > maxX) maxX = p.position[0];
    if (p.position[1] < minY) minY = p.position[1];
    if (p.position[2] < minZ) minZ = p.position[2];
    if (p.position[2] > maxZ) maxZ = p.position[2];
  }

  const centerX = Math.round((minX + maxX) / 2);
  const centerZ = Math.round((minZ + maxZ) / 2);

  const normalizedParts: Record<string, Part> = {};
  for (const p of visible) {
    normalizedParts[p.id] = createDefaultPart({
      ...p,
      position: [
        p.position[0] - centerX,
        p.position[1] - minY,
        p.position[2] - centerZ,
      ],
    });
  }

  const validIds = new Set(Object.keys(normalizedParts));
  const wires: Record<string, Wire> = {};
  for (const [wireId, wire] of Object.entries(scene.wires ?? {})) {
    if (validIds.has(wire.fromPartId) && validIds.has(wire.toPartId)) {
      wires[wireId] = { ...wire };
    }
  }

  return {
    assembly: {
      id: `asm_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
      name,
      parts: normalizedParts,
      transform: { ...IDENTITY_TRANSFORM },
      physicsMode: "dynamic",
      ...(ownerId ? { ownerId } : {}),
    },
    wires,
  };
};

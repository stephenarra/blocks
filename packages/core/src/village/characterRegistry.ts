import type { PigmentState } from "./pigmentRules";

/**
 * Data-driven character registry, procedural personality cadence, and
 * watercolor expression vocabulary for the locked seven-character saga cast.
 *
 * The live `/village` runtime bridges its stable legacy `rabbit | hedgehog |
 * otter | badger` PersonIds to the promoted Chapter 1 hero GLBs through
 * `getCharacterSpecByLegacyId` and the legacy hero file map below, keeping the
 * simulation and saved cast compatible while loading the authored characters.
 */

export const CHARACTER_EXPRESSIONS = [
  "neutral",
  "warm_soft",
  "worried_guarded",
  "curious_wide",
] as const;
export type CharacterExpression = (typeof CHARACTER_EXPRESSIONS)[number];

export const CHARACTER_PHASES = ["phase1", "phase2", "saga"] as const;
export type CharacterPhase = (typeof CHARACTER_PHASES)[number];

export const CHARACTER_SPECIES = ["hare", "otter", "fox"] as const;
export type CharacterSpecies = (typeof CHARACTER_SPECIES)[number];

export const CHARACTER_PROP_KINDS = [
  "valley-map",
  "patched-apron",
  "madder-scarf",
  "oversized-hat",
  "raft-pole",
  "neckerchief",
  "lantern-hook",
] as const;
export type CharacterPropKind = (typeof CHARACTER_PROP_KINDS)[number];

export const VILLAGE_CHARACTER_IDS = [
  "oren",
  "clara",
  "finch",
  "pip",
  "milo",
  "wren",
  "rook",
] as const;
export type VillageCharacterId = (typeof VILLAGE_CHARACTER_IDS)[number];

export const LEGACY_CAST_IDS = [
  "rabbit",
  "hedgehog",
  "otter",
  "badger",
] as const;
export type LegacyCastId = (typeof LEGACY_CAST_IDS)[number];

/** All eight promoted Chapter 1 cast hero GLB ids (seven live cast + Harlan). */
export const CHAPTER1_HERO_CAST_IDS = [
  "oren",
  "clara",
  "finch",
  "pip",
  "harlan",
  "milo",
  "wren",
  "rook",
] as const;
export type Chapter1HeroCastId = (typeof CHAPTER1_HERO_CAST_IDS)[number];

/** Promoted Chapter 1 hero GLB filename for each authored cast character. */
export const CHARACTER_HERO_GLB_FILES: Readonly<
  Record<Chapter1HeroCastId, string>
> = Object.freeze({
  oren: "oren.glb",
  clara: "clara.glb",
  finch: "finch.glb",
  pip: "pip.glb",
  harlan: "harlan.glb",
  milo: "milo.glb",
  wren: "wren.glb",
  rook: "rook.glb",
});

/** Stable legacy PersonId / save token -> promoted Chapter 1 hero GLB file. */
export const LEGACY_CAST_HERO_GLB_FILES: Readonly<
  Record<LegacyCastId, string>
> = Object.freeze({
  rabbit: "finch.glb",
  hedgehog: "milo.glb",
  otter: "rook.glb",
  badger: "oren.glb",
});

export interface CharacterCadence {
  /** Walk cadence multiplier layered over the species rig. */
  strideSpeed: number;
  /** Bounce/hop expressiveness multiplier. */
  bounce: number;
  /** Resting ear droop in radians; adds to the pigment posture overlay. */
  earDroopBias: number;
  /** Resting shoulder/chest hunch in radians. */
  shoulderHunchBias: number;
  /** 0..1 smoothing responsiveness for Head look-at yaw/pitch. */
  lookAtResponsiveness: number;
}

export interface CharacterSpec {
  id: VillageCharacterId;
  name: string;
  species: CharacterSpecies;
  /** Story role from docs/village/STORY.md. */
  role: string;
  /** Authored character height in metres (docs/village/art-pipeline.md). */
  heightMeters: number;
  /** Signature watercolor wash hex. */
  pigmentHex: string;
  cadence: CharacterCadence;
  /** Signature carried prop from the locked cast sheet. */
  propKind: CharacterPropKind;
  /** Authored hero GLB slot name (`<glbSlot>.glb` under `village/hero`). */
  glbSlot: string;
  phase: CharacterPhase;
  /** Stable legacy runtime cast/PersonId token bridged for save compatibility. */
  legacyCastId?: LegacyCastId;
}

const SPECS: readonly CharacterSpec[] = [
  {
    id: "oren",
    name: "Oren",
    species: "hare",
    role: "Bramwell elder & keeper of the valley map",
    heightMeters: 0.86,
    pigmentHex: "#73513a",
    cadence: {
      strideSpeed: 0.84,
      bounce: 0.58,
      earDroopBias: 0.2,
      shoulderHunchBias: 0.18,
      lookAtResponsiveness: 0.46,
    },
    propKind: "valley-map",
    glbSlot: "oren",
    phase: "phase2",
    legacyCastId: "badger",
  },
  {
    id: "clara",
    name: "Clara",
    species: "hare",
    role: "Bramwell parent, hearth-builder & protector",
    heightMeters: 0.82,
    pigmentHex: "#7c4635",
    cadence: {
      strideSpeed: 0.94,
      bounce: 0.78,
      earDroopBias: 0.08,
      shoulderHunchBias: 0.06,
      lookAtResponsiveness: 0.68,
    },
    propKind: "patched-apron",
    glbSlot: "clara",
    phase: "saga",
  },
  {
    id: "finch",
    name: "Finch",
    species: "hare",
    role: "restless Bramwell teen & bridge-watcher",
    heightMeters: 0.78,
    pigmentHex: "#913d28",
    cadence: {
      strideSpeed: 1.08,
      bounce: 0.94,
      earDroopBias: 0.03,
      shoulderHunchBias: 0.02,
      lookAtResponsiveness: 0.94,
    },
    propKind: "madder-scarf",
    glbSlot: "finch",
    phase: "phase1",
    legacyCastId: "rabbit",
  },
  {
    id: "pip",
    name: "Pip",
    species: "hare",
    role: "fearless Bramwell child who trusts Rook",
    heightMeters: 0.52,
    pigmentHex: "#9a5534",
    cadence: {
      strideSpeed: 1.16,
      bounce: 1.12,
      earDroopBias: 0.14,
      shoulderHunchBias: 0.01,
      lookAtResponsiveness: 0.96,
    },
    propKind: "oversized-hat",
    glbSlot: "pip",
    phase: "saga",
  },
  {
    id: "milo",
    name: "Milo",
    species: "otter",
    role: "older river otter & reader of faded outlines",
    heightMeters: 0.72,
    pigmentHex: "#bd8949",
    cadence: {
      strideSpeed: 0.96,
      bounce: 0.82,
      earDroopBias: 0.05,
      shoulderHunchBias: 0.05,
      lookAtResponsiveness: 0.64,
    },
    propKind: "raft-pole",
    glbSlot: "milo",
    phase: "phase1",
    legacyCastId: "hedgehog",
  },
  {
    id: "wren",
    name: "Wren",
    species: "otter",
    role: "playful younger otter & river diver",
    heightMeters: 0.62,
    pigmentHex: "#49634d",
    cadence: {
      strideSpeed: 1.12,
      bounce: 1.04,
      earDroopBias: 0.04,
      shoulderHunchBias: 0.03,
      lookAtResponsiveness: 0.84,
    },
    propKind: "neckerchief",
    glbSlot: "wren",
    phase: "saga",
  },
  {
    id: "rook",
    name: "Rook",
    species: "fox",
    role: "solitary mist-touched fox scout",
    heightMeters: 0.84,
    pigmentHex: "#517783",
    cadence: {
      strideSpeed: 0.98,
      bounce: 0.72,
      earDroopBias: 0.24,
      shoulderHunchBias: 0.22,
      lookAtResponsiveness: 0.84,
    },
    propKind: "lantern-hook",
    glbSlot: "rook",
    phase: "phase1",
    legacyCastId: "otter",
  },
];

const registry = {} as Record<VillageCharacterId, CharacterSpec>;
for (const spec of SPECS) {
  registry[spec.id] = spec;
}

export const VILLAGE_CHARACTER_REGISTRY: Readonly<
  Record<VillageCharacterId, CharacterSpec>
> = Object.freeze(registry);

const LEGACY_CAST_LOOKUP: Readonly<Record<LegacyCastId, VillageCharacterId>> =
  Object.freeze({
    rabbit: "finch",
    hedgehog: "milo",
    otter: "rook",
    badger: "oren",
  });

/** Look up one locked cast spec by its stable character id. */
export function getCharacterSpec(
  id: string | null | undefined
): CharacterSpec | undefined {
  if (!id) return undefined;
  const key = id.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(VILLAGE_CHARACTER_REGISTRY, key)
    ? VILLAGE_CHARACTER_REGISTRY[key as VillageCharacterId]
    : undefined;
}

/**
 * Resolve an existing live runtime cast id (`rabbit | hedgehog | otter |
 * badger`) to its locked saga cast character. Keeps internal PersonIds and
 * Yjs saves compatible while the live scene loads the promoted hero GLBs.
 */
export function getCharacterSpecByLegacyId(
  castId: string | null | undefined
): CharacterSpec | undefined {
  if (!castId) return undefined;
  const key = castId.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(LEGACY_CAST_LOOKUP, key)) {
    return undefined;
  }
  return VILLAGE_CHARACTER_REGISTRY[LEGACY_CAST_LOOKUP[key as LegacyCastId]];
}

/**
 * Player-facing name for an internal legacy cast id. Existing saves keep
 * using `rabbit | hedgehog | otter | badger` while the story copy and the
 * promoted Chapter 1 hero GLBs speak in the locked saga cast's names.
 */
export function getLegacyCastName(
  castId: string | null | undefined
): string {
  return getCharacterSpecByLegacyId(castId)?.name ?? "Neighbor";
}

const clamp01 = (value: number): number =>
  Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * Read a character's watercolor expression from their live pigment state,
 * the current Pale Fog weather, and whether they stand near a bridge or
 * neighbor. Pure and deterministic.
 */
export function resolveCharacterExpression(
  pigmentState: PigmentState,
  paleFogIntensity: number,
  nearBridgeOrNeighbor: boolean
): CharacterExpression {
  const fog = clamp01(paleFogIntensity);
  if (pigmentState === "washed") return "worried_guarded";
  if (fog >= 0.65) return "worried_guarded";
  if (pigmentState === "damp") {
    return nearBridgeOrNeighbor ? "curious_wide" : "worried_guarded";
  }
  if (pigmentState === "crisp") {
    if (nearBridgeOrNeighbor) return "warm_soft";
    return fog <= 0.28 ? "neutral" : "curious_wide";
  }
  return "neutral";
}

export interface CharacterPostureOverlay {
  /** Ear droop added symmetrically in radians. */
  earDroopRad: number;
  /** Forward shoulder/chest hunch added in radians. */
  shoulderHunchRad: number;
  /** Walk cadence multiplier. */
  strideScale: number;
  /** Bounce/hop multiplier. */
  bounceScale: number;
}

const POSTURE_STATE_MODIFIERS: Record<
  PigmentState,
  {
    stride: number;
    bounce: number;
    earDroop: number;
    shoulderHunch: number;
  }
> = {
  crisp: { stride: 1, bounce: 1, earDroop: 0, shoulderHunch: 0 },
  damp: { stride: 0.88, bounce: 0.84, earDroop: 0.08, shoulderHunch: 0.06 },
  washed: { stride: 0.72, bounce: 0.66, earDroop: 0.18, shoulderHunch: 0.14 },
};

/**
 * Layer a character's authored cadence with the live pigment state into
 * deterministic posture multipliers and bone offsets. Pure; never mutates
 * the spec or state.
 */
export function resolveCharacterPostureOverlay(
  spec: CharacterSpec,
  pigmentState: PigmentState
): CharacterPostureOverlay {
  const modifier =
    POSTURE_STATE_MODIFIERS[pigmentState] ?? POSTURE_STATE_MODIFIERS.crisp;
  return {
    earDroopRad: round3(spec.cadence.earDroopBias + modifier.earDroop),
    shoulderHunchRad: round3(
      spec.cadence.shoulderHunchBias + modifier.shoulderHunch
    ),
    strideScale: round3(spec.cadence.strideSpeed * modifier.stride),
    bounceScale: round3(spec.cadence.bounce * modifier.bounce),
  };
}

/**
 * Four-state watercolor expression strip plus one blink slot: a 5-column
 * horizontal UV atlas. `repeatX` is one slot wide; `offsetX` selects the
 * expression (or the closed-eye blink slot while blinking).
 */
export const CHARACTER_FACE_EXPRESSION_COUNT = CHARACTER_EXPRESSIONS.length;
export const CHARACTER_FACE_BLINK_SLOT = CHARACTER_FACE_EXPRESSION_COUNT;
export const CHARACTER_FACE_UV_SLOTS = CHARACTER_FACE_EXPRESSION_COUNT + 1;
export const CHARACTER_FACE_UV_REPEAT = 1 / CHARACTER_FACE_UV_SLOTS;

const EXPRESSION_SLOT_INDEX: Record<CharacterExpression, number> = {
  neutral: 0,
  warm_soft: 1,
  worried_guarded: 2,
  curious_wide: 3,
};

export interface ExpressionUvOffset {
  offsetX: number;
  repeatX: number;
}

/** Pure UV strip lookup used by the Face material expression swap. */
export function getExpressionUvOffset(
  expression: CharacterExpression,
  blinking: boolean
): ExpressionUvOffset {
  const index = blinking
    ? CHARACTER_FACE_BLINK_SLOT
    : (EXPRESSION_SLOT_INDEX[expression] ?? 0);
  return {
    offsetX: index / CHARACTER_FACE_UV_SLOTS,
    repeatX: CHARACTER_FACE_UV_REPEAT,
  };
}

/**
 * Zero-UI story beat and relationship engine for the village.
 *
 * Beats are data: each one names the cast member, the prop they carry, the
 * spatial facts that keep the beat waiting, the facts that resolve it, and the
 * relationship memories an evening outcome writes. The island supplies real
 * Reach, Company, Exposure, and Trace facts; this module only reads them and
 * never imports rendering, state stores, or game UI.
 */

/** The four people the story engine can follow. */
export const CHARACTER_IDS = ["rabbit", "hedgehog", "otter", "badger"] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];

export const SPATIAL_PREFERENCES = [
  "sheltered_lee",
  "near_water",
  "near_mill",
  "quiet_bank",
  "across_brook",
] as const;
export type SpatialPreference = (typeof SPATIAL_PREFERENCES)[number];

export type CharacterTemperament =
  | "hospitable"
  | "careful"
  | "generous"
  | "watchful";

export interface CharacterProfile {
  id: CharacterId;
  species: CharacterId;
  temperament: CharacterTemperament;
  heldProp: string;
  spatialPreferences: readonly SpatialPreference[];
}

/** Stable identities, habits, and where each person wants to stand. */
export const CHARACTER_PROFILES: Readonly<Record<CharacterId, CharacterProfile>> = {
  // Internal legacy ids stay stable for saves and the interim GLB rigs; the
  // player-facing names resolve through characterRegistry.ts (Finch, Milo,
  // Rook, Oren).
  rabbit: {
    id: "rabbit",
    species: "rabbit",
    temperament: "hospitable",
    heldProp: "madder_scarf",
    spatialPreferences: ["sheltered_lee", "near_mill"],
  },
  hedgehog: {
    id: "hedgehog",
    species: "hedgehog",
    temperament: "careful",
    heldProp: "raft_pole",
    spatialPreferences: ["sheltered_lee", "quiet_bank", "near_mill"],
  },
  otter: {
    id: "otter",
    species: "otter",
    temperament: "generous",
    heldProp: "lantern_hook",
    spatialPreferences: ["near_water", "across_brook", "quiet_bank"],
  },
  badger: {
    id: "badger",
    species: "badger",
    temperament: "watchful",
    heldProp: "valley_map",
    spatialPreferences: ["near_mill", "quiet_bank", "sheltered_lee"],
  },
};

/**
 * The four spatial facts the island writes (see docs/village/glade.md).
 * A beat declares which facts it reads; the context carries current values.
 */
export type SpatialFactKind = "reach" | "company" | "exposure" | "trace";

export interface ReachFacts {
  /** Bread from a working mill and market garden reaches the hall table. */
  breadReachesHall: boolean;
  /** A fish from the willow pool reaches the hall table. */
  fishReachesHall: boolean;
  /** Milo's cottage doorstep is joined to the path network. */
  hedgehogDoorReachable: boolean;
  /** Rook's far-bank home and the hall share a walk. */
  otterBankReachable: boolean;
  /** Oren's mill yard is joined to the path network. */
  badgerMillReachable: boolean;
}

export interface CompanyFacts {
  /** Characters currently present on the island. */
  present: readonly CharacterId[];
  /** Pairs who currently share a walk, door, garden, or bank. */
  together: readonly (readonly [CharacterId, CharacterId])[];
}

export type BrookCrossingState = "bridged" | "unbridged" | "cut_by_wall";

export interface ExposureFacts {
  /** True when Milo's doorstep sits in the sheltered lee. */
  hedgehogSheltered: boolean;
  /** Connectivity and water exposure across the river. */
  brookCrossing: BrookCrossingState;
  /** True when the mill yard still has open sky for crows and weather. */
  badgerMillOpenSky: boolean;
}

export interface TraceFacts {
  poolKnown: boolean;
  bridgeBuilt: boolean;
  wallBuilt: boolean;
  millBuilt: boolean;
}

export interface StoryContext {
  reach: ReachFacts;
  company: CompanyFacts;
  exposure: ExposureFacts;
  trace: TraceFacts;
}

export type BeatCondition = (context: StoryContext) => boolean;

/** Relationship state between two named people. */
export const RELATIONSHIP_STANCES = [
  "strangers",
  "acquainted",
  "warm",
  "strained",
  "shared_table",
] as const;
export type RelationshipStance = (typeof RELATIONSHIP_STANCES)[number];

/** Concrete memories written by spatial/evening outcomes, not generated stats. */
export const RELATIONSHIP_MEMORY_TAGS = [
  "shared_bread",
  "shared_fish",
  "bridged_brook",
  "wall_cut_crossing",
  "sheltered_seedling",
  "exposed_seedling",
] as const;
export type RelationshipMemoryTag = (typeof RELATIONSHIP_MEMORY_TAGS)[number];

export interface PairRelationship {
  /** Canonical pair order (CHARACTER_IDS order). */
  pair: readonly [CharacterId, CharacterId];
  stance: RelationshipStance;
  memories: readonly RelationshipMemoryTag[];
}

export interface RelationshipState {
  /** Keyed by canonical pair key; see relationshipPairKey. */
  pairs: Readonly<Record<string, PairRelationship>>;
}

const CHARACTER_ORDER: Readonly<Record<CharacterId, number>> = {
  rabbit: 0,
  hedgehog: 1,
  otter: 2,
  badger: 3,
};

/** Canonical key for an unordered pair, independent of argument order. */
export const relationshipPairKey = (a: CharacterId, b: CharacterId): string =>
  CHARACTER_ORDER[a] <= CHARACTER_ORDER[b] ? `${a}:${b}` : `${b}:${a}`;

const canonicalPair = (a: CharacterId, b: CharacterId): readonly [CharacterId, CharacterId] =>
  CHARACTER_ORDER[a] <= CHARACTER_ORDER[b] ? [a, b] : [b, a];

const STANCE_RANK: Readonly<Record<RelationshipStance, number>> = {
  strangers: 0,
  acquainted: 1,
  strained: 1,
  warm: 2,
  shared_table: 3,
};

export type StanceMode = "set" | "raise";

export interface BeatRelationshipEffect {
  pair: readonly [CharacterId, CharacterId];
  stance: RelationshipStance;
  /** "raise" keeps a stronger existing stance; defaults to "set". */
  stanceMode?: StanceMode;
  memory?: RelationshipMemoryTag;
}

export type BeatOutcome =
  | "bread"
  | "fish"
  | "exposed"
  | "sheltered_seedling"
  | "unbridged"
  | "bridged_brook"
  | "wall_cut_crossing";

export interface BeatResolution {
  outcome: BeatOutcome;
  when: BeatCondition;
  spatialMemoryClause: string;
  relationshipEffects: readonly BeatRelationshipEffect[];
}

export const STORY_BEAT_IDS = [
  "rabbit-opening",
  "hedgehog-exposed-doorstep",
  "hedgehog-sheltered-doorstep",
  "otter-crossing",
  "badger-mill-wall-tension",
] as const;
export type StoryBeatId = (typeof STORY_BEAT_IDS)[number];

/**
 * A reusable beat contract. New chapters compose from the four spatial facts
 * instead of one-off morning conditionals.
 */
export interface StoryBeat {
  id: StoryBeatId;
  title: string;
  castMember: CharacterId;
  prop: string;
  /** Which of Reach, Company, Exposure, and Trace this beat reads. */
  spatialFacts: readonly SpatialFactKind[];
  waitingCondition: BeatCondition;
  resolvedCondition: BeatCondition;
  /** Plain description of what the layout changes for the next event. */
  spatialConsequence: string;
  /** Standing spatial memory clause when no resolution clause is active. */
  spatialMemoryClause: string;
  nextBeatCandidates: readonly StoryBeatId[];
  resolutions: readonly BeatResolution[];
}

const present = (context: StoryContext, id: CharacterId): boolean =>
  context.company.present.includes(id);

/**
 * Catalog order is selection priority. A wall cutting the only crossing
 * outranks the hungry opening; the opening outranks the later doorstep and
 * crossing beats it introduces.
 */
export const STORY_BEATS: readonly StoryBeat[] = [
  {
    id: "badger-mill-wall-tension",
    title: "The wall across the river",
    castMember: "badger",
    prop: "valley_map",
    spatialFacts: ["reach", "company", "exposure", "trace"],
    waitingCondition: (context) =>
      present(context, "badger") &&
      present(context, "otter") &&
      context.exposure.brookCrossing === "cut_by_wall" &&
      context.trace.wallBuilt,
    resolvedCondition: (context) =>
      present(context, "badger") &&
      present(context, "otter") &&
      context.exposure.brookCrossing === "bridged",
    spatialConsequence:
      "Oren's mill wants open sky and a guarded yard; a wall across Rook's crossing trades reach for shelter and strains the far bank.",
    spatialMemoryClause:
      "Oren stands by the mill wall with his valley map, watching the crossing Rook can no longer use.",
    nextBeatCandidates: ["otter-crossing"],
    resolutions: [
      {
        outcome: "wall_cut_crossing",
        when: (context) => context.exposure.brookCrossing === "cut_by_wall",
        spatialMemoryClause:
          "Oren's wall cuts the crossing Rook needs; the mill yard and the quiet bank fall out, and Finch's bridge plan stalls.",
        relationshipEffects: [
          {
            pair: ["badger", "otter"],
            stance: "strained",
            stanceMode: "set",
            memory: "wall_cut_crossing",
          },
        ],
      },
      {
        outcome: "bridged_brook",
        when: (context) => context.exposure.brookCrossing === "bridged",
        spatialMemoryClause:
          "A bridge carries Rook across the river past the mill wall, and Oren's yard keeps its open sky.",
        relationshipEffects: [
          {
            pair: ["badger", "otter"],
            stance: "warm",
            stanceMode: "set",
            memory: "bridged_brook",
          },
        ],
      },
    ],
  },
  {
    id: "rabbit-opening",
    title: "The Washing at the hall",
    castMember: "rabbit",
    prop: "madder_scarf",
    spatialFacts: ["reach", "company", "trace"],
    waitingCondition: (context) =>
      present(context, "rabbit") &&
      !context.reach.breadReachesHall &&
      !context.reach.fishReachesHall,
    resolvedCondition: (context) =>
      present(context, "rabbit") &&
      (context.reach.breadReachesHall || context.reach.fishReachesHall),
    spatialConsequence:
      "The Washing, the pale mist that drained the valley's color, left this river bend faded. The Bramwell hares — Oren, Clara, Finch, and little Pip — have stopped beside the old river-shed while searching upriver for Harlan; Milo and Wren keep the river dock, and Rook waits in faded ink across the river. A bridge brings Rook into color, while a cottage gives the family a place to hold color against the mist and asks whether the glade chooses safety or becoming.",
    spatialMemoryClause:
      "Oren and Clara keep watch at the hall beside the river-shed's faded outline; Finch paces for a bridge while Pip waves to Rook across the river in faded ink; Milo and Wren wait at the dock.",
    nextBeatCandidates: [
      "hedgehog-exposed-doorstep",
      "hedgehog-sheltered-doorstep",
      "otter-crossing",
    ],
    resolutions: [
      {
        outcome: "bread",
        when: (context) =>
          context.reach.breadReachesHall &&
          !(context.reach.fishReachesHall && context.trace.poolKnown),
        spatialMemoryClause:
          "Oren and Clara share warm bread with Milo at the hall, and the lane holds its color against the pale mist.",
        relationshipEffects: [
          {
            pair: ["rabbit", "hedgehog"],
            stance: "shared_table",
            stanceMode: "set",
            memory: "shared_bread",
          },
        ],
      },
      {
        outcome: "fish",
        when: (context) => context.reach.fishReachesHall,
        spatialMemoryClause:
          "Milo and Wren send a fish from the willow pool across the bridged river, and Rook carries it to supper with Oren and Clara at the hall.",
        relationshipEffects: [
          {
            pair: ["rabbit", "otter"],
            stance: "shared_table",
            stanceMode: "set",
            memory: "shared_fish",
          },
        ],
      },
    ],
  },
  {
    id: "hedgehog-exposed-doorstep",
    title: "An open doorstep",
    castMember: "hedgehog",
    prop: "raft_pole",
    spatialFacts: ["reach", "company", "exposure"],
    waitingCondition: (context) =>
      present(context, "hedgehog") &&
      context.reach.hedgehogDoorReachable &&
      !context.exposure.hedgehogSheltered,
    resolvedCondition: (context) =>
      present(context, "hedgehog") &&
      context.reach.hedgehogDoorReachable &&
      context.exposure.hedgehogSheltered,
    spatialConsequence:
      "A reachable doorstep without shelter leaves Milo's raft pole and faded outline sketches exposed to wind and the pale mist.",
    spatialMemoryClause:
      "Milo lowers the raft pole on an exposed doorstep and looks for the lee.",
    nextBeatCandidates: ["hedgehog-sheltered-doorstep", "otter-crossing"],
    resolutions: [
      {
        outcome: "exposed",
        when: (context) => !context.exposure.hedgehogSheltered,
        spatialMemoryClause:
          "Milo's faded outline sketches sit exposed on the open doorstep while the wind tugs at the paper.",
        relationshipEffects: [
          {
            pair: ["hedgehog", "rabbit"],
            stance: "acquainted",
            stanceMode: "raise",
            memory: "exposed_seedling",
          },
        ],
      },
      {
        outcome: "sheltered_seedling",
        when: (context) => context.exposure.hedgehogSheltered,
        spatialMemoryClause:
          "Milo turns the sketchbook toward the sun in the sheltered lee of the hall.",
        relationshipEffects: [
          {
            pair: ["hedgehog", "rabbit"],
            stance: "warm",
            stanceMode: "raise",
            memory: "sheltered_seedling",
          },
        ],
      },
    ],
  },
  {
    id: "hedgehog-sheltered-doorstep",
    title: "A sheltered doorstep",
    castMember: "hedgehog",
    prop: "raft_pole",
    spatialFacts: ["reach", "company", "exposure"],
    waitingCondition: (context) =>
      present(context, "hedgehog") &&
      context.reach.hedgehogDoorReachable &&
      context.exposure.hedgehogSheltered,
    resolvedCondition: (context) =>
      present(context, "hedgehog") &&
      context.reach.hedgehogDoorReachable &&
      context.exposure.hedgehogSheltered,
    spatialConsequence:
      "The lee of the hall shelters Milo's doorstep and keeps his faded outline sketches crisp against the pale mist.",
    spatialMemoryClause:
      "Milo works at a faded outline sketch in the sheltered lee, checking the sun on the paper.",
    nextBeatCandidates: ["otter-crossing", "badger-mill-wall-tension"],
    resolutions: [
      {
        outcome: "sheltered_seedling",
        when: (context) => context.exposure.hedgehogSheltered,
        spatialMemoryClause:
          "Milo traces a faded outline in the sheltered lee beside the hall.",
        relationshipEffects: [
          {
            pair: ["hedgehog", "rabbit"],
            stance: "warm",
            stanceMode: "raise",
            memory: "sheltered_seedling",
          },
        ],
      },
    ],
  },
  {
    id: "otter-crossing",
    title: "The stranger across the river",
    castMember: "otter",
    prop: "lantern_hook",
    spatialFacts: ["reach", "company", "exposure", "trace"],
    waitingCondition: (context) =>
      present(context, "otter") &&
      context.exposure.brookCrossing !== "bridged",
    resolvedCondition: (context) =>
      present(context, "otter") &&
      context.exposure.brookCrossing === "bridged" &&
      context.reach.otterBankReachable,
    spatialConsequence:
      "An unbridged river leaves Rook a sepia-ink silhouette in the mist; a bridge across the river blooms his color and pushes the painted edge outward.",
    spatialMemoryClause:
      "Rook stands across the river as an unpainted stranger, watching the water where a bridge should be; Pip waves from the near bank.",
    nextBeatCandidates: ["badger-mill-wall-tension"],
    resolutions: [
      {
        outcome: "unbridged",
        when: (context) => context.exposure.brookCrossing !== "bridged",
        spatialMemoryClause:
          "Rook waits in sepia ink across the river while Pip waves from the near bank, listening for a bridge that has not reached the water.",
        relationshipEffects: [
          {
            pair: ["otter", "rabbit"],
            stance: "acquainted",
            stanceMode: "raise",
          },
        ],
      },
      {
        outcome: "bridged_brook",
        when: (context) => context.exposure.brookCrossing === "bridged",
        spatialMemoryClause:
          "Pip is first across the bridged river to meet Rook; the fox blooms into watercolor on the near bank, lantern hook shining.",
        relationshipEffects: [
          {
            pair: ["otter", "rabbit"],
            stance: "warm",
            stanceMode: "raise",
            memory: "bridged_brook",
          },
        ],
      },
    ],
  },
];

const BEAT_BY_ID: ReadonlyMap<StoryBeatId, StoryBeat> = new Map(
  STORY_BEATS.map((beat) => [beat.id, beat])
);

/** Every unordered pair begins as strangers with no shared memories. */
export const createInitialRelationships = (): RelationshipState => {
  const pairs: Record<string, PairRelationship> = {};
  for (let i = 0; i < CHARACTER_IDS.length; i += 1) {
    for (let j = i + 1; j < CHARACTER_IDS.length; j += 1) {
      const a = CHARACTER_IDS[i]!;
      const b = CHARACTER_IDS[j]!;
      pairs[relationshipPairKey(a, b)] = {
        pair: canonicalPair(a, b),
        stance: "strangers",
        memories: [],
      };
    }
  }
  return { pairs };
};

export interface StoryBeatEvaluation {
  /** Highest-priority beat whose waiting condition matches the context. */
  activeBeat: StoryBeat | null;
  /** Resolution already matched by the active beat, or null while still waiting. */
  activeOutcome: BeatOutcome | null;
  /** Declared next beats that are also currently waiting. */
  candidateNextBeats: readonly StoryBeat[];
  /** Concrete spatial-memory clauses for the active and resolved beats. */
  spatialMemoryClauses: readonly string[];
  /** Beats whose resolved condition the current layout already satisfies. */
  resolvedBeatIds: readonly StoryBeatId[];
}

const resolutionFor = (
  beat: StoryBeat,
  context: StoryContext
): BeatResolution | undefined =>
  beat.resolutions.find((resolution) => resolution.when(context));

/**
 * Reads the current spatial state and selects the beat in the light, the next
 * beats waiting behind it, and the concrete clauses written into memory.
 */
export const evaluateStoryBeats = (
  context: StoryContext
): StoryBeatEvaluation => {
  const activeBeat =
    STORY_BEATS.find((beat) => beat.waitingCondition(context)) ?? null;
  const activeResolution = activeBeat
    ? resolutionFor(activeBeat, context) ?? null
    : null;

  const resolvedBeatIds = STORY_BEATS.filter((beat) =>
    beat.resolvedCondition(context)
  ).map((beat) => beat.id);

  const candidateNextBeats = activeBeat
    ? activeBeat.nextBeatCandidates
        .map((id) => BEAT_BY_ID.get(id))
        .filter(
          (beat): beat is StoryBeat =>
            beat !== undefined &&
            beat.id !== activeBeat.id &&
            beat.waitingCondition(context)
        )
    : [];

  const spatialMemoryClauses: string[] = [];
  const pushClause = (clause: string | undefined): void => {
    if (clause && !spatialMemoryClauses.includes(clause)) {
      spatialMemoryClauses.push(clause);
    }
  };

  if (activeBeat) {
    pushClause(
      activeResolution?.spatialMemoryClause ?? activeBeat.spatialMemoryClause
    );
  }
  for (const beat of STORY_BEATS) {
    if (!beat.resolvedCondition(context)) continue;
    const resolution = resolutionFor(beat, context);
    pushClause(resolution?.spatialMemoryClause ?? beat.spatialMemoryClause);
  }

  return {
    activeBeat,
    activeOutcome: activeResolution?.outcome ?? null,
    candidateNextBeats,
    spatialMemoryClauses,
    resolvedBeatIds,
  };
};

const mergeStance = (
  current: RelationshipStance,
  next: RelationshipStance,
  mode: StanceMode
): RelationshipStance => {
  if (mode === "set") return next;
  return STANCE_RANK[next] > STANCE_RANK[current] ? next : current;
};

/**
 * Applies one evening outcome to the relationship web without mutating the
 * previous state. Memory tags accumulate in event order and never duplicate.
 */
export const applyBeatResolution = (
  relationships: RelationshipState,
  beatId: StoryBeatId,
  outcome: BeatOutcome
): RelationshipState => {
  const beat = BEAT_BY_ID.get(beatId);
  if (!beat) {
    throw new Error(`Unknown story beat "${beatId}"`);
  }
  const resolution = beat.resolutions.find(
    (candidate) => candidate.outcome === outcome
  );
  if (!resolution) {
    throw new Error(`Unknown outcome "${outcome}" for beat "${beatId}"`);
  }

  const pairs: Record<string, PairRelationship> = { ...relationships.pairs };
  for (const effect of resolution.relationshipEffects) {
    const key = relationshipPairKey(effect.pair[0], effect.pair[1]);
    const existing = pairs[key] ?? {
      pair: canonicalPair(effect.pair[0], effect.pair[1]),
      stance: "strangers" as const,
      memories: [],
    };
    const stance = mergeStance(
      existing.stance,
      effect.stance,
      effect.stanceMode ?? "set"
    );
    const memories =
      effect.memory && !existing.memories.includes(effect.memory)
        ? [...existing.memories, effect.memory]
        : existing.memories.slice();
    pairs[key] = { ...existing, stance, memories };
  }
  return { pairs };
};

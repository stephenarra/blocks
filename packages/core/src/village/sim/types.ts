/**
 * Pure data model for the deterministic village simulation.
 *
 * The simulation consumes a place-derived graph of string node IDs and typed
 * site rules. It owns residents, needs, one cargo shape, commitments, stores,
 * and causal events. Coordinates exist only in the editable-place input and
 * are translated to node IDs at the layout boundary.
 */

import type {
  VillageLandHistoryObservation,
  VillageLandHistoryState,
  VillageMinimumFootfall,
} from "./landHistory";
import type { VillagePopulationState } from "./population";
import type { VillageFieldState } from "./fields";
import type { VillageAlmanacBuffer } from "./almanac";
import type { VillageBlockageTracker } from "./adaptability";
import type { VillageResidentMemory } from "./memory";

export const VILLAGE_SCHEMA_VERSION = 1 as const;
/** Fixed simulation timestep. Every stepVillageSim call advances exactly this. */
export const VILLAGE_FIXED_STEP_SECONDS = 0.02;
export const VILLAGE_FOOD_ITEM = "food";
export const VILLAGE_MATERIALS_ITEM = "materials";
/** Bounded task-local water load carried on a garden's return leg. */
export const VILLAGE_WATER_LOAD = 1;

/**
 * Small bounded in-state event window. Core keeps only the newest events so
 * each fixed step does not copy an ever-growing history. Event IDs stay
 * deterministic and monotonic (`evt:<tick>:<seq>`); `causeId` may reference an
 * event that has already left this retained window. Opt in to the harness
 * collector (`createVillageHarness`) for a complete trace and causal chains.
 */
export const VILLAGE_EVENT_HISTORY_LIMIT = 64;

/**
 * Deterministic cadence for reconsidering idle/hunger work when no relevant
 * event has changed state. Events invalidate immediately; this is the
 * scheduled wakeup backstop. Physical travel and active work still step every
 * fixed tick.
 */
export const VILLAGE_IDLE_RECONSIDER_SECONDS = 0.5;
export const VILLAGE_IDLE_RECONSIDER_TICKS = Math.round(
  VILLAGE_IDLE_RECONSIDER_SECONDS / VILLAGE_FIXED_STEP_SECONDS
);

export const VILLAGE_DEFAULT_EDGE_TRAVEL_SECONDS = 0.5;
export const VILLAGE_DEFAULT_HANDOFF_SECONDS = 0.5;
export const VILLAGE_DEFAULT_HUNGER_PER_SECOND = 1 / 60;
export const VILLAGE_DEFAULT_INITIAL_HUNGER = 0.25;
export const VILLAGE_DEFAULT_HUNGER_SEEK_THRESHOLD = 0.55;

/** Single sparse cargo shape used for stores, carried loads, inputs and outputs. */
export type Cargo = Readonly<Record<string, number>>;

// ---------------------------------------------------------------------------
// Emergent village contracts (smart objects, utility AI, pacing)
// ---------------------------------------------------------------------------

/**
 * Opt-in emergence features layered over the deterministic foundation. Every
 * flag defaults to `false` so existing village behavior and tests are
 * preserved byte-for-byte when emergence is disabled.
 */
export interface VillageEmergenceFlags {
  readonly smartObjects: boolean;
  readonly utilityAi: boolean;
  readonly desirePathCost: boolean;
  readonly influenceFields: boolean;
  readonly skills: boolean;
  readonly localMemory: boolean;
  readonly microReactions: boolean;
  /** Record `lastDecisionTrace` on idle/hunger reassignments (living default on). */
  readonly recordDecisionTraces: boolean;
}

export const DEFAULT_VILLAGE_EMERGENCE_FLAGS: VillageEmergenceFlags =
  Object.freeze({
    smartObjects: false,
    utilityAi: false,
    desirePathCost: false,
    influenceFields: false,
    skills: false,
    localMemory: false,
    microReactions: false,
    recordDecisionTraces: false,
  });

export const EMERGENT_VILLAGE_FLAGS: VillageEmergenceFlags = Object.freeze({
  smartObjects: true,
  utilityAi: true,
  desirePathCost: true,
  influenceFields: true,
  skills: true,
  localMemory: true,
  microReactions: true,
  recordDecisionTraces: true,
});

/**
 * Tuning for emergent pacing. `desirePathWearMultipliers` is indexed by wear
 * tier (fresh to well-worn); higher wear lowers traversal cost. Rate and
 * duration values are in simulated seconds.
 */
export interface VillagePacingConfig {
  readonly desirePathWearMultipliers: readonly [
    number,
    number,
    number,
    number,
    number,
  ];
  readonly skillAffinityWeight: number;
  readonly skillXpRate: number;
  readonly diurnalCycleSeconds: number;
  readonly reactionDurationSeconds: number;
  readonly noveltyDecaySeconds: number;
  readonly sightHops: number;
}

export const DEFAULT_VILLAGE_PACING_CONFIG: VillagePacingConfig = {
  desirePathWearMultipliers: [1, 0.94, 0.88, 0.82, 0.75],
  skillAffinityWeight: 0.35,
  skillXpRate: 0.45,
  diurnalCycleSeconds: 120,
  reactionDurationSeconds: 0.8,
  noveltyDecaySeconds: 20,
  sightHops: 3,
};

/** Urgency drives in `0..1`; positive values are unmet need. */
export type VillageDriveId =
  | "hunger"
  | "energy"
  | "warmth"
  | "social"
  | "curiosity"
  | "safety";

export type VillageDrives = Readonly<Record<VillageDriveId, number>>;

export type VillageReactionKind =
  | "notice_edit"
  | "chat_share"
  | "shiver"
  | "stretch_rest"
  | "celebrate";

export interface VillageReactionState {
  readonly kind: VillageReactionKind;
  readonly targetNodeId: string | null;
  readonly counterpartyId: string | null;
  readonly remainingSeconds: number;
  readonly causeEventId: string | null;
}

export type VillageAdvertisementActionKind =
  | "eat"
  | "work"
  | "rest"
  | "warm"
  | "socialize"
  | "explore"
  | "deliver"
  | "project";

/**
 * Data-driven smart-object advertisement. `driveEffects` are additive changes
 * to resident drives (negative reduces urgency); `skillId`/`skillXp` describe
 * optional practice awarded on completion; `inputs`/`outputs` mirror site
 * cargo flows when present.
 */
export interface VillageAdvertisement {
  readonly id: string;
  readonly siteId: string;
  readonly nodeIds: readonly string[];
  readonly actionKind: VillageAdvertisementActionKind;
  readonly driveEffects: Partial<Record<VillageDriveId, number>>;
  readonly skillId?: string;
  readonly skillXp?: number;
  readonly durationSeconds: number;
  readonly inputs?: Cargo;
  readonly outputs?: Cargo;
  readonly maxConcurrentUsers: number;
}

/** One scored utility-AI candidate recorded for inspection. */
export interface VillageDecisionCandidateTrace {
  readonly advertisementId: string;
  readonly siteId: string;
  readonly actionKind: VillageAdvertisementActionKind;
  readonly totalScore: number;
  readonly driveScore: number;
  readonly skillBonus: number;
  readonly fieldModifier: number;
  readonly travelPenalty: number;
  readonly jitter: number;
  readonly proposalId?: string;
  readonly capabilityId?: string;
  readonly reasonCode?: string;
  readonly dutyBonus?: number;
}

/**
 * Bounded decision trace retaining the top scored candidates (up to three)
 * for one resident reconsideration.
 */
export interface VillageDecisionTrace {
  readonly residentId: string;
  readonly tick: number;
  readonly atSeconds: number;
  readonly chosenAdvertisementId: string | null;
  readonly chosenProposalId?: string | null;
  readonly chosenCapabilityId?: string | null;
  readonly chosenReasonCode?: string | null;
  readonly candidates: readonly VillageDecisionCandidateTrace[];
}

/** A site-emitted influence field sample read by nearby resident decisions. */
export interface VillageSiteFieldEmission {
  readonly channel: "warmth" | "safety" | "crowding" | "novelty";
  readonly strength: number;
  readonly radius: number;
}

/** Renewable stock capacity and replenishment cadence for forageable sites. */
export interface VillageSiteRegrowth {
  readonly maxStock: number;
  readonly regrowthSeconds: number;
}

// ---------------------------------------------------------------------------
// Place input -> graph and sites
// ---------------------------------------------------------------------------

export type VillageTerrainKind =
  | "water"
  | "bank"
  | "meadow"
  | "hill"
  | "cliff";

export interface VillageGridPoint {
  readonly x: number;
  readonly z: number;
}

export type VillagePlaceTerrainCell =
  | string
  | { readonly kind: string };

export interface VillagePlaceStructure extends VillageGridPoint {
  /** Stable ID for generated site/edge IDs. */
  readonly id?: string;
  /**
   * Recognized kinds: garden, fishing/dock, storehouse/store, bridge, home.
   * Other resolved building kinds are ignored by this adapter.
   */
  readonly kind: string;
  /**
   * Bridges only, required. Explicit endpoint cells the span connects.
   * The place compiler never guesses or substitutes endpoints.
   */
  readonly endpoints?: readonly [VillageGridPoint, VillageGridPoint];
  /** Bridges only. A damaged bridge keeps its edge and repair site but is closed. */
  readonly state?: "open" | "damaged";
  /** Optional rule overrides used by the derived site. */
  readonly workSeconds?: number;
  readonly inputs?: Cargo;
  readonly outputs?: Cargo;
  readonly label?: string;
  /**
   * Explicit walkable cells this structure can be approached from (doorstep,
   * garden stand, dock landing, cottage path). The first approach that is a
   * walkable graph node anchors the structure; when omitted the structure
   * falls back to its own cell (legacy markers) or a deterministic neighbor.
   */
  readonly approach?: readonly VillageGridPoint[];
  /** Cells this structure occupies; merged into the place's blocked cells. */
  readonly footprint?: readonly VillageGridPoint[];
}

/**
 * Minimal editable-place snapshot. The adapter reads terrain kinds and
 * structure markers; it does not inspect web/renderer modules.
 */
export interface VillagePlaceInput {
  /** Row-major terrain indexed as terrain[z][x]. */
  readonly terrain: readonly ReadonlyArray<VillagePlaceTerrainCell>[];
  readonly structures?: readonly VillagePlaceStructure[];
  /**
   * Occupied cells excluded from the walkable graph (building and garden
   * footprints). Callers may also/alternatively put footprints on structures.
   */
  readonly blockedCells?: readonly VillageGridPoint[];
}

export interface VillageGraphNode {
  readonly id: string;
}

export interface VillageGraphEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly kind: "path" | "bridge";
  /** Relative time to traverse this edge. Omission is ordinary walking. */
  readonly travelMultiplier?: number;
  /** Closed bridge edges remain referenced by repair sites but are not traversable. */
  readonly passable: boolean;
}

export interface VillageGraph {
  readonly nodes: readonly VillageGraphNode[];
  readonly edges: readonly VillageGraphEdge[];
}

/**
 * Manual watering requirement for a produce site. Source nodes are walkable
 * graph nodes; `irrigated` means a working channel removes the journey.
 */
export interface VillageProduceWaterRule {
  readonly sourceNodeIds: readonly string[];
  readonly irrigated: boolean;
}

export interface VillageProduceRule {
  readonly type: "produce";
  readonly workSeconds: number;
  readonly inputs: Cargo;
  readonly outputs: Cargo;
  /** Omitted means ordinary produce without a watering journey. */
  readonly water?: VillageProduceWaterRule;
}

export interface VillageStoreRule {
  readonly type: "store";
}

/**
 * Existing dwelling doorway(s). `nodeIds` are the environment-supplied
 * walkable door nodes; simulation preserves resident `homeNodeId` assignment
 * and only reads occupancy/capacity for housing evidence.
 */
export interface VillageHomeRule {
  readonly type: "home";
  readonly capacity: number;
}

export interface VillageRepairEdgeRule {
  readonly type: "repair_edge";
  readonly workSeconds: number;
  readonly inputs: Cargo;
  readonly edgeId: string;
}

/** Typed effect emitted by a completed project; the environment commits it. */
export interface VillageOpenEdgeCompletion {
  readonly kind: "open_edge";
  readonly edgeId: string;
}

/** Opaque authoritative place change committed once on acknowledgement. */
export interface VillagePlaceChangeCompletion {
  readonly kind: "place_change";
  readonly changeId: string;
}

export type VillageCompletionSpec =
  | VillageOpenEdgeCompletion
  | VillagePlaceChangeCompletion;

/**
 * Community decision need attached to a `place_change` project. `siteId` is
 * the existing subject site (for example a productive origin or exposed
 * facility), never the community project's own build site.
 */
export type VillageCommunityNeed =
  | {
      readonly kind: "haul";
      readonly siteId: string;
      readonly minimumSecondsSaved: number;
    }
  | {
      readonly kind: "water";
      readonly siteId: string;
      readonly minimumSecondsSaved: number;
    }
  | { readonly kind: "housing"; readonly scope?: "upgrade" }
  | { readonly kind: "food" }
  | {
      readonly kind: "protection";
      readonly siteId: string;
      readonly minimumDisruptions: number;
    }
  | { readonly kind: "retire"; readonly siteId: string }
  | {
      readonly kind: "trade";
      readonly tradeId:
        | "carpentry"
        | "baking"
        | "nets"
        | "milling"
        | "curing"
        | "kilning";
    }
  | {
      /** Upgrade an existing trade site to the next building tier. */
      readonly kind: "trade-upgrade";
      readonly siteId: string;
      readonly tier: 2 | 3;
    };

/**
 * Environment-provided build opportunity. Access is the site's `nodeIds`;
 * residents must bring `inputs`, work for `workSeconds` at a reachable access
 * node, and completion returns the typed `completion` effect to the
 * authoritative environment. Residents only start it after observed demand
 * (useful journey evidence for edge effects, or community evidence for
 * `place_change` projects with a `community` need).
 */
export interface VillageProjectRule {
  readonly type: "project";
  readonly workSeconds: number;
  readonly inputs: Cargo;
  readonly completion: VillageCompletionSpec;
  readonly community?: VillageCommunityNeed;
  /** Optional cumulative completed footfall gate over candidate path edges. */
  readonly minimumFootfall?: VillageMinimumFootfall;
}

/**
 * Shared typed site rules. The simulation engine branches on `rule.type`,
 * never on the site kind label, so sites compose from reusable rule shapes.
 * `repair_edge` remains a validated legacy adapter for a closed edge whose
 * completion kind is `bridge_open`.
 */
export type VillageSiteRule =
  | VillageProduceRule
  | VillageStoreRule
  | VillageHomeRule
  | VillageRepairEdgeRule
  | VillageProjectRule;

export interface VillageSiteDefinition {
  readonly id: string;
  /** Metadata label (garden, fishing, store, bridge, or custom). */
  readonly kind: string;
  /**
   * For produce/store/home sites these are their work/door node(s). For
   * repair_edge sites these are the edge endpoints; for project sites these
   * are explicit accessible work nodes. Work may proceed from any reachable
   * access node.
   */
  readonly nodeIds: readonly string[];
  readonly rule: VillageSiteRule;
  readonly label?: string;
  /** Optional metadata for protection evidence: `false` opts out. */
  readonly exposure?: boolean;
  /** A place where new residents can enter the settlement. */
  readonly arrival?: true;
  /** Explicit smart-object advertisements; omitted derives from `rule`. */
  readonly advertisements?: readonly VillageAdvertisement[];
  /** Optional influence fields this site contributes to nearby decisions. */
  readonly fieldEmissions?: readonly VillageSiteFieldEmission[];
  /** Optional renewable stock metadata for forageable sites. */
  readonly regrowth?: VillageSiteRegrowth;
}

export interface VillageLayout {
  readonly graph: VillageGraph;
  readonly sites: readonly VillageSiteDefinition[];
}

/**
 * Typed environment factors understood by the village simulation. Every
 * field is optional so the empty `{}` snapshot remains valid and existing
 * behavior is preserved until a factor is supplied. Unknown keys are rejected
 * at the runtime boundary.
 */
export interface VillageEnvironmentFactors {
  readonly timeOfDay?: "day" | "dusk" | "night";
  readonly weather?: "clear" | "rain" | "cold";
}

export interface VillageEnvironmentSnapshot {
  readonly revision: number;
  readonly layout: VillageLayout;
  readonly factors: VillageEnvironmentFactors;
}

export interface VillageEnvironmentDelta {
  readonly baseRevision: number;
  readonly revision: number;
  /** Edit command/event or completion id that caused the place update. */
  readonly causeId: string | null;
  readonly commandId?: string;
  /** Full canonical layout replacement on structural change. */
  readonly layout?: VillageLayout;
  /** Applied only when a typed factor value actually changes. */
  readonly factorChanges?: Partial<VillageEnvironmentFactors>;
  /** Completion ids persisted by the authoritative place. */
  readonly appliedCompletionIds?: readonly string[];
}

export interface VillageCompletionCommon {
  /** Deterministic completion:<eventId> key. */
  readonly id: string;
  readonly siteId: string;
  readonly causeEventId: string;
  readonly tick: number;
  readonly elapsedSeconds: number;
}

/**
 * Pending typed outcome. Discriminated by effect kind; edge effects retain
 * `edgeId`, while a `place_change` carries only its opaque `changeId`.
 */
export type VillageCompletion =
  | (VillageCompletionCommon & {
      readonly kind: "bridge_open";
      readonly edgeId: string;
    })
  | (VillageCompletionCommon & VillageOpenEdgeCompletion)
  | (VillageCompletionCommon & VillagePlaceChangeCompletion);

export interface VillageApplyEnvironmentCommand {
  readonly type: "apply_environment";
  readonly delta: VillageEnvironmentDelta;
}

// ---------------------------------------------------------------------------
// Configuration and state
// ---------------------------------------------------------------------------

export interface VillageConfig {
  readonly edgeTravelSeconds: number;
  /**
   * On-site time both residents spend during a cargo handoff. Part of the
   * coordination cost compared against the producer's solo round trip.
   */
  readonly handoffSeconds: number;
  /** Shared-store target per commodity; production is not started when met. */
  readonly targetStock: Readonly<Record<string, number>>;
  readonly hungerPerSecond: number;
  readonly hungerSeekThreshold: number;
  readonly initialHunger: number;
  /** Observed useful journeys required before a project opportunity starts. */
  readonly projectDemandThreshold: number;
  /** Deterministic cadence for community evidence and proposal evaluation. */
  readonly communityEvaluationSeconds: number;
  /** Linear evidence lifetime from observation to zero weight. */
  readonly communityEvidenceTtlSeconds: number;
  /** Delay before a cancelled community proposal may be proposed again. */
  readonly communityCancelCooldownSeconds: number;
  /** Continuous food-adequacy + occupancy duration for housing evidence. */
  readonly communityHousingSustainSeconds: number;
  /** Continuous per-capita food gap duration for food capacity evidence. */
  readonly communityFoodSustainSeconds: number;
  /** Optional emergence feature flags; omitted uses all-off defaults. */
  readonly emergence?: Partial<VillageEmergenceFlags>;
  /** Optional pacing overrides for emergent behavior. */
  readonly pacing?: Partial<VillagePacingConfig>;
}

export const DEFAULT_VILLAGE_CONFIG: VillageConfig = {
  edgeTravelSeconds: VILLAGE_DEFAULT_EDGE_TRAVEL_SECONDS,
  handoffSeconds: VILLAGE_DEFAULT_HANDOFF_SECONDS,
  targetStock: Object.freeze({ [VILLAGE_FOOD_ITEM]: 4 }),
  hungerPerSecond: VILLAGE_DEFAULT_HUNGER_PER_SECOND,
  hungerSeekThreshold: VILLAGE_DEFAULT_HUNGER_SEEK_THRESHOLD,
  initialHunger: VILLAGE_DEFAULT_INITIAL_HUNGER,
  projectDemandThreshold: 2,
  communityEvaluationSeconds: 0.5,
  communityEvidenceTtlSeconds: 60,
  communityCancelCooldownSeconds: 1,
  communityHousingSustainSeconds: 1,
  communityFoodSustainSeconds: 1,
};

export interface VillageCargoLedger {
  initialStored: Cargo;
  produced: Cargo;
  delivered: Cargo;
  withdrawn: Cargo;
  consumed: Cargo;
  lost: Cargo;
}

export interface VillageResidentInit {
  readonly id: string;
  readonly name?: string;
  readonly homeNodeId?: string;
  readonly nodeId?: string;
  /** Units of any cargo the resident can carry. A cart is only this number. */
  readonly capacity?: number;
  readonly carried?: Cargo;
  readonly hunger?: number;
}

export type VillageSimProfileId = "living" | "logistics-only";

export interface CreateVillageSimStateOptions {
  readonly seed?: number;
  /**
   * Product profile: `living` (default) or harness `logistics-only`. When set,
   * fills population growth, landscape and emergence defaults unless overridden.
   */
  readonly simProfile?: VillageSimProfileId;
  readonly populationGrowth?: boolean;
  /** Explicit arbitrary environment snapshot. */
  readonly environment?: VillageEnvironmentSnapshot;
  /**
   * Fixture convenience only: wrapped into an explicit environment snapshot
   * at revision 0 with empty factors, using the same authoritative path.
   */
  readonly layout?: VillageLayout;
  /**
   * Fixture convenience only: `deriveVillageLayout` output wrapped into an
   * explicit environment snapshot at revision 0 with empty factors.
   */
  readonly place?: VillagePlaceInput;
  readonly residents?: readonly VillageResidentInit[];
  /** Initial stock for the primary shared store (or every store when set). */
  readonly storeCargo?: Cargo;
  /** Per-store initial stock keyed by store site ID. */
  readonly initialStores?: Readonly<Record<string, Cargo>>;
  readonly config?: Partial<VillageConfig>;
  /** Opt-in landscape history profile (trails and fallow gardens). */
  readonly landscape?: boolean;
  /** Alias for `landscape`. */
  readonly landHistory?: boolean;
  /** Optional emergence feature flags; omitted uses all-off defaults. */
  readonly emergence?: Partial<VillageEmergenceFlags>;
  /** Optional pacing overrides for emergent behavior. */
  readonly pacing?: Partial<VillagePacingConfig>;
}

/**
 * Runtime progress for a work site. Staffing is not stored here: the
 * assigned resident's work task is authoritative and `workerId` on the
 * observation is derived from it, so ownership cannot drift out of sync.
 */
export interface VillageSiteRuntime {
  progressSeconds: number;
  completed: number;
  /** Orthogonal per-building evolution fields (safe defaults when absent in v2 saves). */
  activeAgeSeconds?: number;
  wear?: number;
  playerTouched?: boolean;
  lastTransitionAtSeconds?: number;
}

export type VillageProjectPhase =
  | "gathering"
  | "proposed"
  | "supported"
  | "selected"
  | "cancelled";

export interface VillageProjectSupportState {
  readonly residentId: string;
  readonly role: "proposer" | "supporter";
  readonly eventId: string;
  readonly evidenceIds: readonly string[];
  readonly atSeconds: number;
}

export interface VillageProjectCommunityState {
  proposerId: string | null;
  proposalEventId: string | null;
  supportedEventId: string | null;
  canceledEventId: string | null;
  supporters: VillageProjectSupportState[];
  cooldownUntilSeconds: number;
  retirementIdleSinceSeconds: number | null;
}

/**
 * Project opportunity demand and selection. Demand counts observed useful
 * journey detours or blocked useful journeys attributed to this opportunity;
 * selection is the one-way commit for edge projects, while community projects
 * track evidence, proposal, support and cancellable selection phases.
 */
export interface VillageProjectState {
  demand: number;
  selected: boolean;
  selectedEventId: string | null;
  lastDemandEventId: string | null;
  phase: VillageProjectPhase;
  community?: VillageProjectCommunityState;
}

export interface VillageCommunityEvidence {
  readonly id: string;
  readonly projectSiteId: string;
  readonly needKind: VillageCommunityNeed["kind"];
  readonly subjectSiteId: string | null;
  readonly residentId: string;
  readonly amount: number;
  readonly observedAtSeconds: number;
  readonly causeEventId: string | null;
  readonly summary: string;
}

export interface VillageCommunityState {
  nextEvidenceSequence: number;
  evidence: VillageCommunityEvidence[];
  /** Consecutive simulated seconds with both housing pressure and food adequacy. */
  housingSustainedSeconds: number;
  /** Consecutive simulated seconds of per-capita food gap with active production. */
  foodGapSustainedSeconds: number;
  /** Completion change ids already worked and emitted by community projects. */
  completedChanges: string[];
  /** Subjects retired by a completed community project (prevents oscillation). */
  retiredSubjects: string[];
  nextEvaluationTick: number;
}

export interface VillageStoreState {
  siteId: string;
  nodeId: string;
  cargo: Record<string, number>;
}

export interface VillageCommitment {
  readonly id: string;
  readonly storeId: string;
  readonly item: string;
  readonly quantity: number;
  readonly residentId: string;
  readonly purpose: "eat" | "site_input";
  readonly createdAtSeconds: number;
  readonly causeEventId: string | null;
}

export interface VillageTravel {
  readonly targetNodeId: string;
  /** Remaining node IDs to enter, ending at targetNodeId. */
  path: string[];
  /** Remaining edge IDs, parallel to path. */
  edgeIds: string[];
  legRemainingSeconds: number;
  /** Event ID that started this travel leg for causal arrival links. */
  startedEventId: string | null;
}

export interface VillageIdleTask {
  readonly kind: "idle";
  readonly reason: string;
}

/**
 * Authoritative display meaning for a resident, independent of presentation:
 * working at a site, in transit along a route, resting at a grounded location,
 * or waiting at a real service/claim entrance.
 */
export type VillageResidentActivity =
  | "working"
  | "transit"
  | "resting"
  | "waiting";

/**
 * Deliberate node a resident occupies or is traveling toward, and why.
 * `present` is false while in transit toward `nodeId`. `isHome` is true when
 * `nodeId` is the resident's existing `homeNodeId`; a resting resident with
 * `isHome: false` is grounded at a fallback deliberate node because its home
 * is unreachable (never a random wander).
 */
export interface VillageResidentOccupancy {
  readonly purpose: "work" | "service" | "rest";
  readonly nodeId: string;
  readonly present: boolean;
  readonly isHome: boolean;
}

export interface VillageEatTask {
  readonly kind: "eat";
  readonly storeId: string;
  readonly commitmentId: string;
  readonly phase: "to_store" | "at_store";
}

export interface VillageWorkTask {
  readonly kind: "work";
  readonly siteId: string;
  /** Production node or the chosen reachable endpoint for a repair site. */
  readonly workNodeId: string;
  readonly phase:
    | "to_store_inputs"
    | "to_water"
    | "to_site"
    | "working"
    | "awaiting_handoff";
  readonly inputStoreId: string | null;
  readonly inputCommitmentIds: string[];
  /** Set while an idle partner is fetching this resident's produced cargo. */
  readonly handoffPartnerId: string | null;
  readonly handoffStoreId: string | null;
  /** Chosen source node for the current staffed watering period, if any. */
  readonly waterSourceNodeId?: string | null;
  /** Task-local water load carried on the return leg; never store cargo. */
  readonly waterLoad?: number;
  /** Event IDs for stable causal chains. */
  readonly assignedEventId: string | null;
  readonly workEventId: string | null;
}

export interface VillageDeliverTask {
  readonly kind: "deliver";
  readonly storeId: string;
  readonly phase: "to_store";
}

/**
 * A partner carrying another resident's completed produce batch to a store.
 * The producer waits at the work node with the cargo; the partner travels to
 * that explicit participant and receives the load on arrival. Either side can
 * cancel cleanly before the single transfer, leaving the cargo with its
 * current holder.
 */
export interface VillageHandoffTask {
  readonly kind: "handoff";
  readonly fromResidentId: string;
  readonly siteId: string;
  readonly workNodeId: string;
  readonly storeId: string;
  readonly phase: "to_site" | "transferring";
  readonly remainingSeconds: number;
  readonly assignedEventId: string | null;
  readonly startedEventId: string | null;
}

export type VillageResidentTask =
  | VillageIdleTask
  | VillageEatTask
  | VillageWorkTask
  | VillageDeliverTask
  | VillageHandoffTask;

/** Internal provenance for carried cargo produced at a site; survives handoff. */
export interface VillageCarriedLot {
  readonly siteId: string;
  readonly cargo: Readonly<Record<string, number>>;
}

/** Active utility-AI engagement at an advertised node (warm/socialize/explore). */
export interface VillageResidentEngagement {
  readonly advertisementId: string;
  readonly siteId: string;
  readonly actionKind: VillageAdvertisementActionKind;
  readonly nodeId: string;
  remainingSeconds: number;
}

export interface VillageResident {
  id: string;
  name: string;
  homeNodeId: string;
  nodeId: string;
  capacity: number;
  carried: Record<string, number>;
  carriedLots: VillageCarriedLot[];
  hunger: number;
  hungerEventId: string | null;
  task: VillageResidentTask;
  travel: VillageTravel | null;
  pendingCauseEventId: string | null;
  lastEventId: string | null;
  /** Next deterministic tick for reconsidering idle/hunger work. */
  nextDecisionTick: number;
  /** Last event ID observed when idle/hunger work was evaluated. */
  lastDecisionEventId: string | null;
  /** Utility-AI drive urgencies in `0..1` when emergence is enabled. */
  drives?: VillageDrives;
  /** Learned skill affinity/level keyed by skill ID. */
  skills?: Readonly<Record<string, number>>;
  /** Active micro-reaction beat, or `null`/omitted when idle. */
  reaction?: VillageReactionState | null;
  /** Most recent utility-AI decision trace for inspection. */
  lastDecisionTrace?: VillageDecisionTrace | null;
  /** Resident local memory when the local-memory layer is enabled. */
  memory?: VillageResidentMemory;
  /** Active advertised-node engagement when utility AI runs. */
  emergentAction?: VillageResidentEngagement | null;
}

export type VillageEventKind =
  | "graph_replaced"
  | "site_removed"
  | "store_removed"
  | "resident_relocated"
  | "population_admitted"
  | "population_joined"
  | "population_canceled"
  | "population_paused"
  | "population_resumed"
  | "route_invalidated"
  | "route_changed"
  | "travel_started"
  | "travel_arrived"
  | "task_assigned"
  | "task_canceled"
  | "task_completed"
  | "resident_idle"
  | "resident_hungry"
  | "resident_seeking_food"
  | "resident_ate"
  | "commitment_reserved"
  | "commitment_released"
  | "commitment_fulfilled"
  | "work_started"
  | "work_completed"
  | "water_collected"
  | "garden_watered"
  | "cargo_produced"
  | "cargo_delivered"
  | "bridge_repaired"
  | "project_demand"
  | "project_proposed"
  | "project_supported"
  | "project_selected"
  | "project_canceled"
  | "project_completed"
  | "handoff_offered"
  | "handoff_started"
  | "handoff_completed";

export interface VillageEvent {
  readonly id: string;
  readonly tick: number;
  readonly time: number;
  readonly kind: VillageEventKind;
  /**
   * Causal parent event ID. Core retains only a bounded event window, so a
   * deterministic cause ID may reference an event evicted from `state.events`;
   * collect the full trace through the opt-in harness to resolve chains.
   */
  readonly causeId: string | null;
  readonly actorId: string | null;
  /** The other explicit participant for a two-resident action, when present. */
  readonly counterpartyId?: string | null;
  readonly siteId: string | null;
  readonly nodeId: string | null;
  /** Water source node for watering actions, when distinct from nodeId. */
  readonly sourceNodeId?: string | null;
  readonly edgeId: string | null;
  readonly commitmentId: string | null;
  readonly commandId: string | null;
  /** Cargo amount relevant to this event (movement/creation/consumption amount). */
  readonly cargo: Cargo;
  readonly summary: string;
}

export interface VillageSimState {
  schemaVersion: typeof VILLAGE_SCHEMA_VERSION;
  seed: number;
  /** Number of fixed steps executed. */
  tick: number;
  elapsedSeconds: number;
  /** Within-tick sequence reset at the start of every step. */
  tickEventSequence: number;
  nextCommitmentSequence: number;
  graphVersion: number;
  /** Accepted environment snapshot revision and typed factors. */
  environmentRevision: number;
  environmentFactors: VillageEnvironmentFactors;
  /** Canonical identity of the last accepted environment layout. */
  environmentLayoutFingerprint: string;
  /** Deterministic completion outcomes awaiting runtime place acknowledgement. */
  pendingCompletions: VillageCompletion[];
  graph: VillageGraph;
  sites: VillageSiteDefinition[];
  siteStates: Record<string, VillageSiteRuntime>;
  projects: Record<string, VillageProjectState>;
  community: VillageCommunityState;
  landHistory?: VillageLandHistoryState;
  population?: VillagePopulationState;
  fieldState?: VillageFieldState;
  stores: VillageStoreState[];
  commitments: VillageCommitment[];
  residents: VillageResident[];
  config: VillageConfig;
  ledger: VillageCargoLedger;
  events: VillageEvent[];
  lastEventId: string | null;
  almanac?: VillageAlmanacBuffer;
  blockageTracker?: VillageBlockageTracker;
}

// ---------------------------------------------------------------------------
// Commands and observation
// ---------------------------------------------------------------------------

export type VillageCommand = VillageApplyEnvironmentCommand;

export interface VillageRoute {
  /** Node IDs to enter after the start, ending at the target. */
  readonly nodeIds: readonly string[];
  /** Edge IDs for each leg, parallel to nodeIds. */
  readonly edgeIds: readonly string[];
}

export interface VillageSiteObservation {
  readonly id: string;
  readonly kind: string;
  readonly nodeIds: readonly string[];
  readonly rule: VillageSiteRule;
  readonly label?: string;
  readonly progressSeconds: number;
  readonly completed: number;
  readonly workerId: string | null;
  readonly passable: boolean | null;
}

export interface VillageCommunityContributorObservation {
  readonly residentId: string;
  /** Current decayed effective amount contributed by this resident. */
  readonly amount: number;
  readonly observationCount: number;
  readonly lastEvidenceId: string;
}

export interface VillageCommunityNeedObservation {
  readonly kind: VillageCommunityNeed["kind"];
  readonly subjectSiteId: string | null;
  /** Threshold in seconds saved (haul), disruption count, or contributors. */
  readonly threshold: number;
  readonly observed: number;
  readonly contributors: readonly VillageCommunityContributorObservation[];
  readonly satisfied: boolean;
  readonly reason: string;
}

export interface VillageProjectObservation {
  readonly siteId: string;
  readonly kind: string;
  readonly nodeIds: readonly string[];
  readonly rule: VillageRepairEdgeRule | VillageProjectRule;
  readonly inputs: Cargo;
  readonly workSeconds: number;
  readonly completion:
    | { readonly kind: "bridge_open" | "open_edge"; readonly edgeId: string }
    | VillagePlaceChangeCompletion;
  readonly demand: number;
  readonly demandThreshold: number;
  readonly selected: boolean;
  readonly selectedEventId: string | null;
  readonly lastDemandEventId: string | null;
  readonly phase: VillageProjectPhase;
  readonly proposerId: string | null;
  readonly proposalEventId: string | null;
  readonly supportedEventId: string | null;
  readonly canceledEventId: string | null;
  readonly supporters: readonly VillageProjectSupportState[];
  readonly needs: readonly VillageCommunityNeedObservation[];
  readonly progressSeconds: number;
  readonly completed: number;
  readonly workerId: string | null;
  readonly passable: boolean;
}

export interface VillageCommunityObservation {
  readonly evidence: readonly VillageCommunityEvidence[];
  readonly completedChanges: readonly string[];
  readonly retiredSubjects: readonly string[];
  readonly housingSustainedSeconds: number;
  readonly foodGapSustainedSeconds: number;
}

export interface VillageStoreObservation {
  readonly siteId: string;
  readonly nodeId: string;
  readonly cargo: Cargo;
  readonly committed: Cargo;
  readonly available: Cargo;
}

export interface VillageResidentObservation {
  readonly id: string;
  readonly name: string;
  readonly homeNodeId: string;
  readonly nodeId: string;
  readonly capacity: number;
  readonly carried: Cargo;
  readonly carriedTotal: number;
  readonly hunger: number;
  readonly task: VillageResidentTask;
  readonly travel: VillageTravel | null;
  readonly lastEventId: string | null;
  readonly activity: VillageResidentActivity;
  readonly occupancy: VillageResidentOccupancy;
  readonly drives?: VillageDrives;
  readonly skills?: Readonly<Record<string, number>>;
  readonly reaction?: VillageReactionState | null;
  readonly lastDecisionTrace?: VillageDecisionTrace | null;
  readonly emergentAction?: VillageResidentEngagement | null;
}

export interface VillageObservation {
  readonly schemaVersion: typeof VILLAGE_SCHEMA_VERSION;
  readonly seed: number;
  readonly tick: number;
  readonly elapsedSeconds: number;
  readonly fixedStepSeconds: number;
  readonly graphVersion: number;
  readonly environmentRevision: number;
  readonly environmentFactors: VillageEnvironmentFactors;
  readonly pendingCompletions: readonly VillageCompletion[];
  readonly graph: {
    readonly nodes: readonly string[];
    readonly edges: readonly VillageGraphEdge[];
  };
  readonly sites: readonly VillageSiteObservation[];
  readonly projects: readonly VillageProjectObservation[];
  readonly community: VillageCommunityObservation;
  readonly landHistory?: VillageLandHistoryObservation;
  readonly population?: VillagePopulationState;
  readonly stores: readonly VillageStoreObservation[];
  readonly commitments: readonly VillageCommitment[];
  readonly residents: readonly VillageResidentObservation[];
  readonly ledger: VillageCargoLedger;
  readonly totals: {
    readonly stored: Cargo;
    readonly carried: Cargo;
    readonly committed: Cargo;
    readonly available: Cargo;
  };
  readonly events: readonly VillageEvent[];
  readonly lastEventId: string | null;
}

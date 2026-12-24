/**
 * Shared constants and report types for the headless Village community experiment.
 *
 * Extracted from `communityExperiment.ts` to keep experiment execution separate
 * from its public contract types.
 */

import type {
  Cargo,
  VillageEvent,
  VillageEventKind,
  VillageMetricDifference,
  VillageMetricValue,
} from "@blocks/core";

import type { VillageLayoutId } from "./layouts";

export const VILLAGE_COMMUNITY_EXPERIMENT_KIND =
  "village-community-experiment" as const;
export const VILLAGE_COMMUNITY_EXPERIMENT_VERSION = 1 as const;
export const VILLAGE_COMMUNITY_DEFAULT_DURATION_SECONDS = 120;
export const VILLAGE_COMMUNITY_DEFAULT_MID_RUN_SECONDS = 60;
export const VILLAGE_COMMUNITY_DEFAULT_SAMPLE_SECONDS = 0.5;
export const VILLAGE_COMMUNITY_LOCAL_STORE_COUNT = 2;
export const VILLAGE_COMMUNITY_INITIAL_CARGO: Cargo = Object.freeze({
  food: 2,
  materials: 2,
});
export const VILLAGE_COMMUNITY_TARGET_STOCK: Cargo = Object.freeze({
  food: 40,
});
export const VILLAGE_COMMUNITY_MID_RUN_CAUSE = "mid-run-bridge-damage";
export const VILLAGE_COMMUNITY_EDIT_CAUSE_PREFIX = "community-setup";

export type VillageCommunityArm = "central-store" | "two-local-stores";

export interface VillageCommunityExperimentOptions {
  readonly seed?: number;
  readonly layouts?: readonly VillageLayoutId[];
  readonly durationSeconds?: number;
  readonly midRunSeconds?: number;
  /** Metadata cadence only; resident time is integrated every fixed tick. */
  readonly sampleSeconds?: number;
  readonly includeEvents?: boolean;
}

export interface VillageCommunityCell {
  readonly x: number;
  readonly z: number;
}

export interface VillageCommunityStoreSite {
  readonly siteId: string;
  readonly nodeId: string;
  readonly cell: VillageCommunityCell;
  readonly label: string;
  readonly provenance: "authored" | "typed-placement" | "promoted-base";
}

export interface VillageCommunitySetupEdit {
  readonly type: "erase" | "placeStructure";
  readonly cell: VillageCommunityCell;
  readonly placementId: string | null;
  readonly placementKind: "store" | null;
  readonly accepted: boolean;
  readonly note: string;
}

export interface VillageCommunityMidRunEdit {
  readonly atSeconds: number;
  readonly kind: "damageBridge";
  readonly causeId: string;
  readonly bridgeId: string;
  readonly edgeId: string;
  readonly cell: VillageCommunityCell;
  readonly baseRevision: number;
  readonly revision: number;
  readonly accepted: boolean;
  readonly note: string;
}

export interface VillageCommunityBranchSetupReport {
  readonly arm: VillageCommunityArm;
  readonly label: string;
  readonly environmentRevision: number;
  readonly layoutFingerprint: string;
  readonly stores: readonly VillageCommunityStoreSite[];
  readonly setupEdits: readonly VillageCommunitySetupEdit[];
  readonly initialStockMode: "primary-store-cargo" | "even-split-initial-stores";
  readonly initialStores: readonly {
    readonly siteId: string;
    readonly cargo: Cargo;
  }[];
  readonly midRunEdit: VillageCommunityMidRunEdit;
}

export interface VillageCommunityResidentTime {
  readonly ticks: VillageMetricValue;
  readonly walking: VillageMetricValue;
  readonly waiting: VillageMetricValue;
  readonly walkingPlusWaiting: VillageMetricValue;
  readonly working: VillageMetricValue;
  readonly resting: VillageMetricValue;
  readonly helperWalking: VillageMetricValue;
  readonly helperWaiting: VillageMetricValue;
  readonly producerAwaitingHandoff: VillageMetricValue;
}

export interface VillageCommunitySiteShare {
  readonly siteId: string;
  readonly siteKind: string;
  readonly count: VillageMetricValue;
  readonly share: VillageMetricValue;
}

export interface VillageCommunitySiteConcentration {
  readonly metric:
    | "work"
    | "delivery"
    | "handoff_offer"
    | "handoff_completion";
  readonly eventKind: VillageEventKind;
  readonly total: VillageMetricValue;
  readonly sites: readonly VillageCommunitySiteShare[];
  readonly topSiteId: string | null;
  readonly topSiteShare: VillageMetricValue;
  readonly excludedIdleEvents: VillageMetricValue;
}

export interface VillageCommunityPartnerSequence {
  readonly producerId: string;
  readonly helperIds: readonly string[];
  readonly uniqueHelperIds: readonly string[];
  readonly partnerChanges: number;
}

export interface VillageCommunityHandoffMetrics {
  readonly offered: VillageMetricValue;
  readonly started: VillageMetricValue;
  readonly completed: VillageMetricValue;
  readonly canceled: VillageMetricValue;
  readonly uniqueProducers: VillageMetricValue;
  readonly uniqueHelpers: VillageMetricValue;
  readonly uniqueProducerHelperPairs: VillageMetricValue;
  readonly partnerChanges: VillageMetricValue;
  readonly sequences: readonly VillageCommunityPartnerSequence[];
  readonly offersBySite: VillageCommunitySiteConcentration;
  readonly completionsBySite: VillageCommunitySiteConcentration;
}

export interface VillageCommunityCargoDelta {
  readonly produced: Cargo | null;
  readonly delivered: Cargo | null;
  readonly withdrawn: Cargo | null;
  readonly consumed: Cargo | null;
  readonly lost: Cargo | null;
}

export interface VillageCommunityStoreSnapshot {
  readonly siteId: string;
  readonly nodeId: string;
  readonly cargo: Cargo;
  readonly committed: Cargo;
  readonly available: Cargo;
}

export interface VillageCommunitySnapshot {
  readonly tick: number;
  readonly elapsedSeconds: number;
  readonly stored: Cargo;
  readonly carried: Cargo;
  readonly committed: Cargo;
  readonly available: Cargo;
  readonly produced: Cargo;
  readonly delivered: Cargo;
  readonly withdrawn: Cargo;
  readonly consumed: Cargo;
  readonly lost: Cargo;
  readonly stores: readonly VillageCommunityStoreSnapshot[];
}

export interface VillageCommunityWindowMetrics {
  readonly window: {
    readonly name: "early" | "late" | "total";
    readonly startSeconds: number;
    readonly endSeconds: number;
    readonly durationSeconds: number;
    readonly startTick: number;
    readonly endTick: number;
  };
  readonly eventCount: VillageMetricValue;
  readonly excludedIdleEvents: VillageMetricValue;
  readonly residentTime: VillageCommunityResidentTime;
  readonly decision: {
    readonly taskAssigned: VillageMetricValue;
    readonly taskCanceled: VillageMetricValue;
    readonly taskCompleted: VillageMetricValue;
  };
  readonly handoffs: VillageCommunityHandoffMetrics;
  readonly work: {
    readonly started: VillageMetricValue;
    readonly completed: VillageMetricValue;
    readonly bridgesRepaired: VillageMetricValue;
    readonly projectsCompleted: VillageMetricValue;
    readonly concentration: VillageCommunitySiteConcentration;
  };
  readonly delivery: {
    readonly cargoDelivered: VillageMetricValue;
    readonly deliveredCargo: Cargo | null;
    readonly concentration: VillageCommunitySiteConcentration;
  };
  readonly stock: {
    readonly stored: Cargo | null;
    readonly carried: Cargo | null;
    readonly committed: Cargo | null;
    readonly available: Cargo | null;
    readonly storedTotal: VillageMetricValue;
    readonly stores: readonly VillageCommunityStoreSnapshot[];
  };
  readonly ledgerDelta: VillageCommunityCargoDelta;
  readonly availability: {
    readonly connected: boolean | null;
    readonly passableEdges: VillageMetricValue;
    readonly totalEdges: VillageMetricValue;
    readonly note: string;
  };
  readonly sampling: {
    readonly startSnapshotTick: number | null;
    readonly endSnapshotTick: number | null;
  };
}

export interface VillageCommunityResponseSummary {
  readonly delaySeconds: VillageMetricValue;
  readonly atSeconds: number | null;
  readonly eventId: string | null;
  readonly kind: VillageEventKind | null;
  readonly actorId: string | null;
  readonly siteId: string | null;
  readonly summary: string | null;
}

export interface VillageCommunityResidentVisibleState {
  readonly activity: "working" | "transit" | "resting" | "waiting";
  readonly taskKind: string;
  readonly taskPhase: string | null;
  readonly taskSiteId: string | null;
  readonly taskStoreId: string | null;
  readonly handoffPartnerId: string | null;
  readonly nodeId: string;
  readonly travelTargetNodeId: string | null;
  readonly travelEdgeCount: number | null;
}

export interface VillageCommunityResidentResponse {
  readonly delaySeconds: VillageMetricValue;
  readonly atSeconds: number | null;
  readonly actorId: string | null;
  readonly before: VillageCommunityResidentVisibleState | null;
  readonly after: VillageCommunityResidentVisibleState | null;
  readonly note: string;
}

export interface VillageCommunityFirstDelivery {
  readonly siteId: string;
  readonly delaySeconds: VillageMetricValue;
  readonly atSeconds: number | null;
  readonly actorId: string | null;
}

export interface VillageCommunityPostEditResponse {
  readonly edit: VillageCommunityMidRunEdit;
  readonly firstResidentStateChange: VillageCommunityResidentResponse;
  readonly firstRouteEvent: VillageCommunityResponseSummary;
  readonly firstTaskOrWorkEvent: VillageCommunityResponseSummary;
  readonly firstDeliveryEvent: VillageCommunityResponseSummary;
  readonly firstStoreDelivery: readonly VillageCommunityFirstDelivery[];
  readonly note: string;
}

export interface VillageCommunityBranchReport {
  readonly arm: VillageCommunityArm;
  readonly label: string;
  readonly setup: VillageCommunityBranchSetupReport;
  readonly finalSnapshot: VillageCommunitySnapshot;
  readonly total: VillageCommunityWindowMetrics;
  readonly windows: {
    readonly early: VillageCommunityWindowMetrics;
    readonly late: VillageCommunityWindowMetrics;
  };
  readonly response: VillageCommunityPostEditResponse;
  readonly events?: readonly VillageEvent[];
  readonly note: string;
}

export interface VillageCommunityWindowComparison {
  readonly window: {
    readonly name: "early" | "late";
    readonly startSeconds: number;
    readonly endSeconds: number;
    readonly durationSeconds: number;
  };
  readonly treatment: VillageCommunityArm;
  readonly control: VillageCommunityArm;
  readonly residentTime: {
    readonly walking: VillageMetricDifference;
    readonly waiting: VillageMetricDifference;
    readonly walkingPlusWaiting: VillageMetricDifference;
    readonly working: VillageMetricDifference;
    readonly resting: VillageMetricDifference;
    readonly helperWalking: VillageMetricDifference;
    readonly helperWaiting: VillageMetricDifference;
    readonly producerAwaitingHandoff: VillageMetricDifference;
  };
  readonly handoffs: {
    readonly offered: VillageMetricDifference;
    readonly started: VillageMetricDifference;
    readonly completed: VillageMetricDifference;
    readonly canceled: VillageMetricDifference;
    readonly uniqueProducers: VillageMetricDifference;
    readonly uniqueHelpers: VillageMetricDifference;
    readonly uniqueProducerHelperPairs: VillageMetricDifference;
    readonly partnerChanges: VillageMetricDifference;
  };
  readonly decision: {
    readonly taskAssigned: VillageMetricDifference;
    readonly taskCanceled: VillageMetricDifference;
    readonly taskCompleted: VillageMetricDifference;
  };
  readonly work: {
    readonly started: VillageMetricDifference;
    readonly completed: VillageMetricDifference;
    readonly bridgesRepaired: VillageMetricDifference;
    readonly projectsCompleted: VillageMetricDifference;
    readonly concentration: readonly SiteShareDifference[];
  };
  readonly delivery: {
    readonly cargoDelivered: VillageMetricDifference;
    readonly concentration: readonly SiteShareDifference[];
  };
  readonly stock: {
    readonly storedTotal: VillageMetricDifference;
  };
}

export interface SiteShareDifference {
  readonly siteId: string;
  readonly siteKind: string;
  readonly treatment: VillageMetricValue;
  readonly control: VillageMetricValue;
  readonly countDifference: VillageMetricDifference;
  readonly treatmentShare: VillageMetricValue;
  readonly controlShare: VillageMetricValue;
  readonly shareDifference: VillageMetricDifference;
}

export interface VillageCommunityLayoutReport {
  readonly status: "ok";
  readonly layout: VillageLayoutId;
  readonly inputs: {
    readonly seed: number;
    readonly layout: VillageLayoutId;
    readonly cohort: readonly {
      readonly id: string;
      readonly name: string;
      readonly homeNodeId: string;
      readonly nodeId: string;
    }[];
    readonly durationSeconds: number;
    readonly midRunSeconds: number;
    readonly sampleSeconds: number;
    readonly fixedStepSeconds: number;
    readonly windows: {
      readonly early: {
        readonly startSeconds: number;
        readonly endSeconds: number;
      };
      readonly late: {
        readonly startSeconds: number;
        readonly endSeconds: number;
      };
    };
    readonly commands: readonly {
      readonly atSeconds: number;
      readonly branch: "control" | "treatment" | "both";
      readonly kind: string;
      readonly cell: VillageCommunityCell | null;
      readonly order: number;
    }[];
  };
  readonly branches: {
    readonly control: VillageCommunityBranchReport;
    readonly treatment: VillageCommunityBranchReport;
  };
  readonly comparison: {
    readonly early: VillageCommunityWindowComparison;
    readonly late: VillageCommunityWindowComparison;
    readonly note: string;
  };
  readonly notes: readonly string[];
}

export interface VillageCommunityLayoutUnavailable {
  readonly status: "unavailable";
  readonly layout: VillageLayoutId;
  readonly unavailableReason: string;
}

export interface VillageCommunityEventWindowInput {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly includeEnd: boolean;
}

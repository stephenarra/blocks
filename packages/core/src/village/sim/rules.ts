/**
 * Shared typed site rules.
 *
 * Garden and fishing are both plain `produce` rules with different timing and
 * cargo. Shared store is a `store` rule. Bridge repair is a `repair_edge`
 * legacy adapter; general build proposals are `project` rules with explicit
 * access (`site.nodeIds`), material (`inputs`), work and typed `completion`.
 * The engine interprets these rule types, never the site's metadata kind, so
 * new sites compose from the same primitives without engine branches.
 */

import { normalizeCargo } from "./cargo";
import {
  normalizeMinimumFootfall,
  type VillageMinimumFootfall,
} from "./landHistory";
import {
  VILLAGE_FOOD_ITEM,
  VILLAGE_MATERIALS_ITEM,
  type Cargo,
  type VillageCommunityNeed,
  type VillageCompletionSpec,
  type VillageHomeRule,
  type VillageProduceRule,
  type VillageProduceWaterRule,
  type VillageProjectRule,
  type VillageRepairEdgeRule,
  type VillageSiteRule,
  type VillageStoreRule,
} from "./types";

export const VILLAGE_GARDEN_WORK_SECONDS = 4;
export const VILLAGE_FISHING_WORK_SECONDS = 3;
export const VILLAGE_BRIDGE_REPAIR_WORK_SECONDS = 6;
export const VILLAGE_PROJECT_WORK_SECONDS = 6;

export interface ProduceRuleOptions {
  readonly workSeconds?: number;
  readonly inputs?: Cargo;
  readonly outputs?: Cargo;
  readonly water?: VillageProduceWaterRule;
}

export function createProduceRule(
  options: ProduceRuleOptions = {}
): VillageProduceRule {
  return {
    type: "produce",
    workSeconds: options.workSeconds ?? VILLAGE_GARDEN_WORK_SECONDS,
    inputs: normalizeCargo(options.inputs),
    outputs: normalizeCargo(
      options.outputs ?? { [VILLAGE_FOOD_ITEM]: 1 }
    ),
    ...(options.water !== undefined
      ? {
          water: {
            sourceNodeIds: [...options.water.sourceNodeIds],
            irrigated: options.water.irrigated,
          },
        }
      : {}),
  };
}

export function createStoreRule(): VillageStoreRule {
  return { type: "store" };
}

export function createHomeRule(capacity: number): VillageHomeRule {
  if (typeof capacity !== "number" || !Number.isFinite(capacity) || capacity <= 0) {
    throw new Error("village home capacity must be positive");
  }
  return { type: "home", capacity };
}

export interface RepairEdgeRuleOptions {
  readonly edgeId: string;
  readonly workSeconds?: number;
  readonly inputs?: Cargo;
}

export function createRepairEdgeRule(
  options: RepairEdgeRuleOptions
): VillageRepairEdgeRule {
  return {
    type: "repair_edge",
    edgeId: options.edgeId,
    workSeconds: options.workSeconds ?? VILLAGE_BRIDGE_REPAIR_WORK_SECONDS,
    inputs: normalizeCargo(
      options.inputs ?? { [VILLAGE_MATERIALS_ITEM]: 1 }
    ),
  };
}

export interface ProjectRuleOptions {
  readonly edgeId?: string;
  readonly workSeconds?: number;
  readonly inputs?: Cargo;
  readonly completion?: VillageCompletionSpec;
  readonly community?: VillageCommunityNeed;
  readonly minimumFootfall?: VillageMinimumFootfall;
}

export function createProjectRule(
  options: ProjectRuleOptions
): VillageProjectRule {
  let completion: VillageCompletionSpec;
  if (options.completion === undefined) {
    if (typeof options.edgeId !== "string" || options.edgeId.length === 0) {
      throw new Error("village project rule requires an edgeId or completion");
    }
    completion = { kind: "open_edge", edgeId: options.edgeId };
  } else {
    completion = options.completion;
  }
  if (completion.kind === "open_edge") {
    if (completion.edgeId.length === 0) {
      throw new Error("village open_edge completion requires an edgeId");
    }
    if (
      options.edgeId !== undefined &&
      completion.edgeId !== options.edgeId
    ) {
      throw new Error("village project completion edgeId must match rule edgeId");
    }
  } else {
    if (completion.changeId.length === 0) {
      throw new Error("village place_change completion requires a changeId");
    }
    if (options.edgeId !== undefined) {
      throw new Error("village place_change completion does not use edgeId");
    }
  }
  if (options.community !== undefined) {
    if (completion.kind !== "place_change") {
      throw new Error(
        "village project community need requires a place_change completion"
      );
    }
  }
  return {
    type: "project",
    workSeconds: options.workSeconds ?? VILLAGE_PROJECT_WORK_SECONDS,
    inputs: normalizeCargo(
      options.inputs ?? { [VILLAGE_MATERIALS_ITEM]: 1 }
    ),
    completion,
    ...(options.community !== undefined
      ? { community: normalizeCommunityNeedOption(options.community) }
      : {}),
    ...(options.minimumFootfall !== undefined
      ? { minimumFootfall: normalizeMinimumFootfall(options.minimumFootfall) }
      : {}),
  };
}

function normalizeCommunityNeedOption(
  community: VillageCommunityNeed
): VillageCommunityNeed {
  switch (community.kind) {
    case "haul":
      return {
        kind: "haul",
        siteId: community.siteId,
        minimumSecondsSaved: community.minimumSecondsSaved,
      };
    case "water":
      return {
        kind: "water",
        siteId: community.siteId,
        minimumSecondsSaved: community.minimumSecondsSaved,
      };
    case "housing":
      return community.scope === "upgrade"
        ? { kind: "housing", scope: "upgrade" }
        : { kind: "housing" };
    case "food":
      return { kind: "food" };
    case "protection":
      return {
        kind: "protection",
        siteId: community.siteId,
        minimumDisruptions: community.minimumDisruptions,
      };
    case "retire":
      return { kind: "retire", siteId: community.siteId };
    case "trade":
      return { kind: "trade", tradeId: community.tradeId };
    case "trade-upgrade":
      return {
        kind: "trade-upgrade",
        siteId: community.siteId,
        tier: community.tier === 3 ? 3 : 2,
      };
  }
}

function cargoKey(cargo: Cargo): string {
  return Object.entries(cargo)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([item, quantity]) => `${item}=${quantity}`)
    .join(",");
}

export function villageCommunityNeedKey(
  community: VillageCommunityNeed
): string {
  switch (community.kind) {
    case "haul":
      return `haul:${community.siteId}:${community.minimumSecondsSaved}`;
    case "water":
      return `water:${community.siteId}:${community.minimumSecondsSaved}`;
    case "housing":
      return community.scope === "upgrade" ? "housing:upgrade" : "housing";
    case "food":
      return "food";
    case "protection":
      return `protection:${community.siteId}:${community.minimumDisruptions}`;
    case "retire":
      return `retire:${community.siteId}`;
    case "trade":
      return `trade:${community.tradeId}`;
    case "trade-upgrade":
      return `trade-upgrade:${community.siteId}:tier${community.tier}`;
  }
}

export const DEFAULT_GARDEN_RULE = createProduceRule({
  workSeconds: VILLAGE_GARDEN_WORK_SECONDS,
  outputs: { [VILLAGE_FOOD_ITEM]: 1 },
});

export const DEFAULT_FISHING_RULE = createProduceRule({
  workSeconds: VILLAGE_FISHING_WORK_SECONDS,
  outputs: { [VILLAGE_FOOD_ITEM]: 1 },
});

export const DEFAULT_STORE_RULE = createStoreRule();

/** Stable structural signature for rule equality across graph replacements. */
export function villageRuleKey(rule: VillageSiteRule): string {
  switch (rule.type) {
    case "produce": {
      const inputs = Object.entries(rule.inputs)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([item, quantity]) => `${item}=${quantity}`)
        .join(",");
      const outputs = Object.entries(rule.outputs)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([item, quantity]) => `${item}=${quantity}`)
        .join(",");
      const water =
        rule.water === undefined
          ? ""
          : `:water:${rule.water.irrigated}:${[...rule.water.sourceNodeIds]
              .sort()
              .join("|")}`;
      return `produce:${rule.workSeconds}:${inputs}->${outputs}${water}`;
    }
    case "store":
      return "store";
    case "home":
      return `home:${rule.capacity}`;
    case "repair_edge": {
      const inputs = Object.entries(rule.inputs)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([item, quantity]) => `${item}=${quantity}`)
        .join(",");
      return `repair_edge:${rule.edgeId}:${rule.workSeconds}:${inputs}`;
    }
    case "project": {
      const inputs = cargoKey(rule.inputs);
      const completion =
        rule.completion.kind === "open_edge"
          ? `open_edge:${rule.completion.edgeId}`
          : `place_change:${rule.completion.changeId}`;
      const community =
        rule.community === undefined
          ? ""
          : `:${villageCommunityNeedKey(rule.community)}`;
      const footfall =
        rule.minimumFootfall === undefined
          ? ""
          : `:footfall:${rule.minimumFootfall.passages}:${rule.minimumFootfall.edgeIds.join("|")}`;
      return `project:${completion}:${rule.workSeconds}:${inputs}${community}${footfall}`;
    }
  }
}

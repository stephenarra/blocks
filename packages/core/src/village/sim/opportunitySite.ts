/**
 * Shared opportunity / project site helpers for work assignment and simulation.
 */

import { communityProjectWorkProblem, isCommunityProject } from "./community";
import { findVillageEdge } from "./graph";
import { projectMinimumFootfallSatisfied } from "./landHistory";
import type {
  Cargo,
  VillageCompletionSpec,
  VillageProjectRule,
  VillageRepairEdgeRule,
  VillageSiteDefinition,
  VillageSimState,
  VillageSiteRule,
} from "./types";

export type VillageOpportunityRule =
  | VillageRepairEdgeRule
  | VillageProjectRule;

export interface VillageOpportunitySite extends VillageSiteDefinition {
  readonly rule: VillageOpportunityRule;
}

export function isOpportunityRule(
  rule: VillageSiteRule
): rule is VillageOpportunityRule {
  return rule.type === "repair_edge" || rule.type === "project";
}

export function isOpportunitySite(
  site: VillageSiteDefinition
): site is VillageOpportunitySite {
  return isOpportunityRule(site.rule);
}

export type VillageOpportunityCompletion =
  | { readonly kind: "bridge_open"; readonly edgeId: string }
  | VillageCompletionSpec;

export function opportunityCompletion(
  rule: VillageOpportunityRule
): VillageOpportunityCompletion {
  return rule.type === "repair_edge"
    ? { kind: "bridge_open", edgeId: rule.edgeId }
    : rule.completion;
}

export function completionEdgeId(
  completion: VillageOpportunityCompletion
): string | null {
  return completion.kind === "place_change" ? null : completion.edgeId;
}

export function completionChangeId(
  completion: VillageOpportunityCompletion
): string | null {
  return completion.kind === "place_change" ? completion.changeId : null;
}

export function siteHasPendingCompletion(
  state: VillageSimState,
  siteId: string,
  completion: VillageOpportunityCompletion
): boolean {
  return state.pendingCompletions.some((pending) => {
    if (pending.siteId === siteId) return true;
    if (pending.kind === "place_change" || completion.kind === "place_change") {
      return (
        pending.kind === "place_change" &&
        completion.kind === "place_change" &&
        pending.changeId === completion.changeId
      );
    }
    return pending.edgeId === completion.edgeId;
  });
}

export function opportunityInputs(rule: VillageOpportunityRule): Cargo {
  return rule.inputs;
}

export function opportunityWorkProblem(
  state: VillageSimState,
  site: VillageOpportunitySite
): string | null {
  const completion = opportunityCompletion(site.rule);
  if (
    site.rule.type === "project" &&
    !projectMinimumFootfallSatisfied(state.landHistory, state, site.rule)
  ) {
    return "minimum_footfall_not_met";
  }
  const edgeId = completionEdgeId(completion);
  if (edgeId !== null) {
    const edge = findVillageEdge(state.graph, edgeId);
    if (!edge) return "edge_missing";
    if (edge.passable) {
      return site.rule.type === "repair_edge"
        ? "repair_not_needed"
        : "project_not_needed";
    }
    if (siteHasPendingCompletion(state, site.id, completion)) {
      return "project_not_needed";
    }
    return null;
  }
  if (isCommunityProject(site)) {
    return communityProjectWorkProblem(state, site);
  }
  return siteHasPendingCompletion(state, site.id, completion)
    ? "project_not_needed"
    : null;
}
/**
 * Resident travel helpers shared by the simulation kernel.
 */

import { villageRouteOptions } from "./emergence";
import { findVillageRoute, villageEdgeCost } from "./graph";
import type {
  VillageResident,
  VillageRoute,
  VillageSimState,
  VillageTravel,
} from "./types";

export function villageEdgeDuration(
  state: VillageSimState,
  edgeId: string
): number {
  const edgeMultipliers = villageRouteOptions(state)?.edgeMultipliers;
  return (
    state.config.edgeTravelSeconds *
    villageEdgeCost(state.graph, edgeId, edgeMultipliers)
  );
}

export function villageRoutesMatch(
  route: VillageRoute,
  travel: VillageTravel
): boolean {
  if (route.nodeIds.length !== travel.path.length) return false;
  if (route.edgeIds.length !== travel.edgeIds.length) return false;
  for (let index = 0; index < route.nodeIds.length; index += 1) {
    if (route.nodeIds[index] !== travel.path[index]) return false;
    if (route.edgeIds[index] !== travel.edgeIds[index]) return false;
  }
  return true;
}

export interface VillageBeginTravelHooks {
  readonly onTravelStarted: (input: {
    readonly targetNodeId: string;
    readonly route: VillageRoute;
    readonly causeId: string | null;
  }) => string;
  readonly onUsefulTravelFailed?: (
    targetNodeId: string,
    causeId: string | null
  ) => void;
  readonly onUsefulTravelStarted?: (
    targetNodeId: string,
    route: VillageRoute,
    causeEventId: string
  ) => void;
}

export function beginVillageResidentTravel(
  state: VillageSimState,
  resident: VillageResident,
  targetNodeId: string,
  causeId: string | null,
  hooks: VillageBeginTravelHooks
): { readonly ok: boolean; readonly arrived: boolean } {
  if (resident.nodeId === targetNodeId) {
    resident.travel = null;
    return { ok: true, arrived: true };
  }
  const routeOptions = villageRouteOptions(state);
  const route = findVillageRoute(
    state.graph,
    resident.nodeId,
    targetNodeId,
    routeOptions
  );
  if (!route) {
    if (resident.task.kind !== "idle") {
      hooks.onUsefulTravelFailed?.(
        targetNodeId,
        resident.pendingCauseEventId ?? causeId ?? resident.lastEventId
      );
    }
    return { ok: false, arrived: false };
  }
  const usefulJourney =
    resident.task.kind !== "idle" && resident.task.kind !== "handoff";
  resident.travel = {
    targetNodeId,
    path: [...route.nodeIds],
    edgeIds: [...route.edgeIds],
    legRemainingSeconds: villageEdgeDuration(state, route.edgeIds[0]!),
    startedEventId: null,
  };
  const startedEventId = hooks.onTravelStarted({
    targetNodeId,
    route,
    causeId,
  });
  resident.travel.startedEventId = startedEventId;
  if (usefulJourney) {
    hooks.onUsefulTravelStarted?.(targetNodeId, route, startedEventId);
  }
  return { ok: true, arrived: false };
}
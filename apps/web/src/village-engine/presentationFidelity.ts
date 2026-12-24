/**
 * Presentation fidelity helpers: map authoritative observation/view fields into
 * HUD copy and scene status without inferring sim state from opaque strings.
 *
 * See docs/village/PLAN_DECISION_LEGIBILITY.md (M5 presentation audit).
 */

import {
  activityHeadlineFromActivityInputs,
  mapResidentToActivityInput,
  type VillageResidentActivityInput,
} from "./villageHudModel";
import type { VillageResidentView } from "./sceneTypes";

export type { VillageResidentActivityInput };

/** Map a projected resident view into HUD activity inputs (task, cargo, occupancy, reaction, trace). */
export function mapResidentViewToActivityInput(
  resident: VillageResidentView
): VillageResidentActivityInput {
  return mapResidentToActivityInput({
    activity: resident.activity,
    taskKind: resident.taskKind ?? null,
    taskPhase: resident.taskPhase ?? null,
    workAction: resident.workAction,
    cargoLabel: resident.cargoLabel,
    cargoAmount: resident.cargoAmount,
    moving: resident.moving,
    occupancy: resident.occupancy,
    reaction: resident.reaction,
    lastDecisionTrace: resident.lastDecisionTrace,
  });
}

/** Settlement "Now" headline from projected residents only (no parallel core walks). */
export function activityHeadlineFromResidents(
  residents: readonly VillageResidentView[]
): string | null {
  return activityHeadlineFromActivityInputs(
    residents.map((resident) => mapResidentViewToActivityInput(resident))
  );
}

/** Presentation modules allowed to read sim outcomes (not step core). */
export const PRESENTATION_FIDELITY_MODULE_ALLOWLIST = [
  "scene.ts",
  "view.ts",
  "villageHudModel.ts",
  "presentationFidelity.ts",
  "VillageHud.tsx",
  "scenePlan.ts",
  "critters.ts",
  "critterMicro.ts",
  "figurineCritter.ts",
  "glbCritter.ts",
  "movement.ts",
  "playtestLegibility.ts",
] as const;
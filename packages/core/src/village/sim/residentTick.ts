/**
 * Per-resident fixed-step orchestration (travel, work, hunger, idle decisions).
 *
 * Graph/task helpers stay in `simulation.ts`; this module owns the tick order only.
 */

import type { VillageResident, VillageSimState } from "./types";

export interface VillageResidentTickKernel {
  taskPrerequisiteProblem(
    state: VillageSimState,
    resident: VillageResident
  ): string | null;
  clearResidentTask(
    state: VillageSimState,
    resident: VillageResident,
    causeEventId: string | null,
    reason: string,
    outcome: "canceled" | "completed"
  ): void;
  advanceTravel(
    state: VillageSimState,
    resident: VillageResident,
    dt: number
  ): void;
  advanceWork(
    state: VillageSimState,
    resident: VillageResident,
    dt: number
  ): void;
  advanceHandoff(
    state: VillageSimState,
    resident: VillageResident,
    dt: number
  ): void;
  advanceHunger(
    state: VillageSimState,
    resident: VillageResident,
    dt: number
  ): void;
  handleHunger(
    state: VillageSimState,
    resident: VillageResident,
    dueAtStart: boolean
  ): void;
  decisionIsDue(state: VillageSimState, resident: VillageResident): boolean;
  assignIdleTask(state: VillageSimState, resident: VillageResident): void;
  markDecisionEvaluated(
    state: VillageSimState,
    resident: VillageResident
  ): void;
  ensureIdleRest(state: VillageSimState, resident: VillageResident): void;
}

export function tickResident(
  state: VillageSimState,
  resident: VillageResident,
  dt: number,
  kernel: VillageResidentTickKernel
): void {
  const initialProblem = kernel.taskPrerequisiteProblem(state, resident);
  if (initialProblem) {
    kernel.clearResidentTask(
      state,
      resident,
      resident.lastEventId,
      initialProblem,
      "canceled"
    );
  }
  if (resident.travel) {
    kernel.advanceTravel(state, resident, dt);
  } else if (
    resident.task.kind === "work" &&
    resident.task.phase === "working"
  ) {
    kernel.advanceWork(state, resident, dt);
  } else if (
    resident.task.kind === "handoff" &&
    resident.task.phase === "transferring"
  ) {
    kernel.advanceHandoff(state, resident, dt);
  }
  kernel.advanceHunger(state, resident, dt);
  const dueAtStart = kernel.decisionIsDue(state, resident);
  kernel.handleHunger(state, resident, dueAtStart);
  const postHungerProblem = kernel.taskPrerequisiteProblem(state, resident);
  if (postHungerProblem) {
    kernel.clearResidentTask(
      state,
      resident,
      resident.lastEventId,
      postHungerProblem,
      "canceled"
    );
  }
  if (resident.task.kind === "idle") {
    if (dueAtStart || kernel.decisionIsDue(state, resident)) {
      kernel.assignIdleTask(state, resident);
      kernel.markDecisionEvaluated(state, resident);
      if (resident.task.kind === "idle") {
        kernel.ensureIdleRest(state, resident);
      }
    }
  } else if (dueAtStart) {
    kernel.markDecisionEvaluated(state, resident);
  }
}
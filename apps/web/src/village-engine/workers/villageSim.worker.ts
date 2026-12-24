/**
 * Off-main-thread village core stepping (`@blocks/core` only).
 */

import {
  applyVillageSimCommand,
  observeVillageSim,
  stepVillageSim,
  type VillageSimState,
} from "@blocks/core";

import {
  VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
  type VillageSimWorkerRequest,
  type VillageSimWorkerResponse,
} from "../sim/workerProtocol";

let state: VillageSimState | null = null;

function reply(message: VillageSimWorkerResponse): void {
  self.postMessage(message);
}

function reject(requestId: number | null, message: string): void {
  reply({
    v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
    type: "error",
    requestId,
    message,
  });
}

self.onmessage = (event: MessageEvent<VillageSimWorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.v !== VILLAGE_SIM_WORKER_PROTOCOL_VERSION) {
    reject(null, "unsupported worker protocol version");
    return;
  }
  try {
    switch (msg.type) {
      case "init":
        state = msg.state;
        reply({
          v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
          type: "ready",
        });
        return;
      case "set_state":
        state = msg.state;
        reply({
          v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
          type: "state_set",
          requestId: msg.requestId,
        });
        return;
      case "command": {
        if (!state) throw new Error("worker sim not initialized");
        state = applyVillageSimCommand(state, msg.command);
        reply({
          v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
          type: "command_applied",
          requestId: msg.requestId,
          state,
          observation: observeVillageSim(state),
        });
        return;
      }
      case "step": {
        if (!state) throw new Error("worker sim not initialized");
        const steps = Math.max(0, Math.floor(msg.steps));
        for (let index = 0; index < steps; index += 1) {
          state = stepVillageSim(state);
        }
        reply({
          v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
          type: "stepped",
          requestId: msg.requestId,
          steps,
          state,
          observation: observeVillageSim(state),
        });
        return;
      }
      default:
        reject(
          "requestId" in msg ? (msg as { requestId: number }).requestId : null,
          "unknown worker request"
        );
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "worker sim step failed";
    reject("requestId" in msg ? (msg as { requestId: number }).requestId : null, message);
  }
};
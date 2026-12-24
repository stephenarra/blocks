/**
 * Typed messages between the main-thread village runtime and the sim worker.
 */

import type {
  VillageCommand,
  VillageObservation,
  VillageSimState,
} from "@blocks/core";

export const VILLAGE_SIM_WORKER_PROTOCOL_VERSION = 1 as const;

export type VillageSimWorkerRequest =
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "init";
      readonly state: VillageSimState;
    }
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "step";
      readonly steps: number;
      readonly requestId: number;
    }
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "command";
      readonly command: VillageCommand;
      readonly requestId: number;
    }
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "set_state";
      readonly state: VillageSimState;
      readonly requestId: number;
    };

export type VillageSimWorkerResponse =
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "ready";
    }
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "stepped";
      readonly requestId: number;
      readonly steps: number;
      readonly state: VillageSimState;
      readonly observation: VillageObservation;
    }
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "command_applied";
      readonly requestId: number;
      readonly state: VillageSimState;
      readonly observation: VillageObservation;
    }
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "state_set";
      readonly requestId: number;
    }
  | {
      readonly v: typeof VILLAGE_SIM_WORKER_PROTOCOL_VERSION;
      readonly type: "error";
      readonly requestId: number | null;
      readonly message: string;
    };

export function isVillageSimWorkerResponse(
  value: unknown
): value is VillageSimWorkerResponse {
  if (!value || typeof value !== "object") return false;
  const record = value as { v?: unknown; type?: unknown };
  return (
    record.v === VILLAGE_SIM_WORKER_PROTOCOL_VERSION &&
    typeof record.type === "string"
  );
}
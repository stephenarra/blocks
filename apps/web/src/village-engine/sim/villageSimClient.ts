/**
 * Main-thread client for the village sim Web Worker.
 */

import type { VillageCommand, VillageObservation, VillageSimState } from "@blocks/core";
import { VILLAGE_SETTINGS_DEFAULTS } from "@blocks/core";

import { getVillageSettingsStore } from "@/lib/settings/stores";

import {
  isVillageSimWorkerResponse,
  VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
  type VillageSimWorkerRequest,
  type VillageSimWorkerResponse,
} from "./workerProtocol";

export interface VillageSimWorkerStepResult {
  readonly state: VillageSimState;
  readonly observation: VillageObservation;
  readonly steps: number;
}

type Pending = {
  readonly requestId: number;
  readonly resolve: (response: VillageSimWorkerResponse) => void;
  readonly reject: (error: Error) => void;
};

export class VillageSimWorkerClient {
  private readonly worker: Worker;
  private requestId = 0;
  private ready: Promise<void>;
  private readyResolve!: () => void;
  private pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(worker: Worker) {
    this.worker = worker;
    this.ready = new Promise((resolve) => {
      this.readyResolve = resolve;
    });
    this.worker.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (!isVillageSimWorkerResponse(data)) return;
      if (data.type === "ready") {
        this.readyResolve();
        return;
      }
      if (data.type === "error") {
        const pending =
          data.requestId !== null ? this.pending.get(data.requestId) : null;
        if (pending) {
          this.pending.delete(data.requestId!);
          pending.reject(new Error(data.message));
        }
        return;
      }
      const pending = this.pending.get(data.requestId);
      if (!pending) return;
      this.pending.delete(data.requestId);
      pending.resolve(data);
    };
    this.worker.onerror = () => {
      for (const entry of this.pending.values()) {
        entry.reject(new Error("village sim worker crashed"));
      }
      this.pending.clear();
    };
  }

  static tryCreate(): VillageSimWorkerClient | null {
    if (typeof Worker === "undefined") return null;
    try {
      const worker = new Worker(
        new URL("../workers/villageSim.worker.ts", import.meta.url),
        { type: "module" }
      );
      return new VillageSimWorkerClient(worker);
    } catch {
      return null;
    }
  }

  terminate(): void {
    this.worker.terminate();
  }

  private enqueue<T>(run: (requestId: number) => Promise<T>): Promise<T> {
    const task = this.queue.then(() => {
      const requestId = (this.requestId += 1);
      return run(requestId);
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  private post(request: VillageSimWorkerRequest): Promise<VillageSimWorkerResponse> {
    return this.enqueue(
      (requestId) =>
        new Promise<VillageSimWorkerResponse>((resolve, reject) => {
          const withId = { ...request, requestId } as VillageSimWorkerRequest;
          this.pending.set(requestId, { requestId, resolve, reject });
          this.worker.postMessage(withId);
        })
    );
  }

  async init(state: VillageSimState): Promise<void> {
    this.worker.postMessage({
      v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
      type: "init",
      state,
    } satisfies VillageSimWorkerRequest);
    await this.ready;
  }

  async syncState(state: VillageSimState): Promise<void> {
    await this.ready;
    const response = await this.post({
      v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
      type: "set_state",
      state,
      requestId: 0,
    });
    if (response.type !== "state_set") {
      throw new Error(`unexpected worker response ${response.type}`);
    }
  }

  async step(steps: number): Promise<VillageSimWorkerStepResult> {
    await this.ready;
    const response = await this.post({
      v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
      type: "step",
      steps,
      requestId: 0,
    });
    if (response.type !== "stepped") {
      throw new Error(`unexpected worker response ${response.type}`);
    }
    return {
      state: response.state,
      observation: response.observation,
      steps: response.steps,
    };
  }

  async applyCommand(
    command: VillageCommand
  ): Promise<{ state: VillageSimState; observation: VillageObservation }> {
    await this.ready;
    const response = await this.post({
      v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
      type: "command",
      command,
      requestId: 0,
    });
    if (response.type !== "command_applied") {
      throw new Error(`unexpected worker response ${response.type}`);
    }
    return {
      state: response.state,
      observation: response.observation,
    };
  }
}

export function villageSimWorkerEnabled(): boolean {
  if (typeof process !== "undefined") {
    const env = process.env.NEXT_PUBLIC_VILLAGE_SIM_WORKER;
    if (env === "1") return true;
    if (env === "0") return false;
  }
  return false;
}

/** Keep up to this many fixed steps on the main thread per frame; batch the rest to the worker. */
export const VILLAGE_MAX_SYNC_STEPS_PER_FRAME = 4;
/** Worker step batches publish observation between chunks so critters do not teleport whole seconds at once. */
export const VILLAGE_MAX_WORKER_STEPS_PER_BATCH = 8;
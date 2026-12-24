import { describe, expect, it } from "vitest";

import {
  VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
  isVillageSimWorkerResponse,
} from "../sim/workerProtocol";

describe("village sim worker protocol", () => {
  it("accepts typed worker responses", () => {
    expect(
      isVillageSimWorkerResponse({
        v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
        type: "ready",
      })
    ).toBe(true);
    expect(
      isVillageSimWorkerResponse({
        v: VILLAGE_SIM_WORKER_PROTOCOL_VERSION,
        type: "stepped",
        requestId: 1,
        steps: 3,
        state: {},
        observation: {},
      })
    ).toBe(true);
  });

  it("rejects unknown protocol versions", () => {
    expect(isVillageSimWorkerResponse({ v: 0, type: "ready" })).toBe(false);
    expect(isVillageSimWorkerResponse(null)).toBe(false);
    expect(isVillageSimWorkerResponse({ v: 1 })).toBe(false);
  });
});
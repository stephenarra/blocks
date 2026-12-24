import { describe, expect, it } from "vitest";

import {
  pickBestVillageTaskProposal,
  villageIdleDecisionMode,
  type VillageTaskProposal,
} from "../decisions";
import { createVillageSimState } from "../simulation";
import { deriveVillageLayout } from "../place";
import {
  VILLAGE_BENCHMARK_PLACE,
  VILLAGE_BENCHMARK_RESIDENTS,
} from "../harness";

describe("village decisions", () => {
  it("picks highest score with deterministic proposalId tie-break", () => {
    const proposals: VillageTaskProposal[] = [
      {
        capabilityId: "logistics",
        score: 1,
        reasonCode: "produce",
        proposalId: "b",
      },
      {
        capabilityId: "residentLife",
        score: 2,
        reasonCode: "warm",
        proposalId: "a",
      },
      {
        capabilityId: "logistics",
        score: 2,
        reasonCode: "project",
        proposalId: "c",
      },
    ];
    const picked = pickBestVillageTaskProposal(proposals);
    expect(picked?.proposalId).toBe("a");
  });

  it("routes living profile through utility-scoring mode", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const state = createVillageSimState({
      simProfile: "living",
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 1),
    });
    expect(villageIdleDecisionMode(state)).toBe("unified-arena");
  });

  it("routes logistics-only through logistics-priority mode", () => {
    const layout = deriveVillageLayout(VILLAGE_BENCHMARK_PLACE);
    const state = createVillageSimState({
      simProfile: "logistics-only",
      environment: { revision: 0, layout, factors: {} },
      residents: VILLAGE_BENCHMARK_RESIDENTS.slice(0, 1),
    });
    expect(villageIdleDecisionMode(state)).toBe("logistics-priority");
  });
});
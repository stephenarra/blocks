import { describe, expect, it } from "vitest";

import {
  villageCommittedQuantity,
  villageStoreAvailableCovers,
  villageStoreAvailableQuantity,
} from "../storeQueries";
import type { VillageSimState, VillageStoreState } from "../types";

function minimalStore(overrides: Partial<VillageStoreState> = {}): VillageStoreState {
  return {
    siteId: "store",
    nodeId: "store-node",
    cargo: { food: 4, materials: 2 },
    ...overrides,
  };
}

function stateWith(
  partial: Pick<VillageSimState, "stores" | "commitments">
): VillageSimState {
  return {
    stores: partial.stores,
    commitments: partial.commitments,
  } as VillageSimState;
}

describe("village store queries", () => {
  it("subtracts commitments from available quantity", () => {
    const store = minimalStore();
    const state = stateWith({
      stores: [store],
      commitments: [
        {
          id: "c1",
          storeId: "store",
          item: "food",
          quantity: 3,
          residentId: "r1",
          purpose: "eat",
          createdAtSeconds: 0,
          causeEventId: null,
        },
      ],
    });
    expect(villageCommittedQuantity(state, "store", "food")).toBe(3);
    expect(villageStoreAvailableQuantity(state, store, "food")).toBe(1);
    expect(villageStoreAvailableCovers(state, store, { food: 2 })).toBe(false);
    expect(villageStoreAvailableCovers(state, store, { food: 1 })).toBe(true);
  });
});
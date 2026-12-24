import { describe, expect, it } from "vitest";
import {
  VILLAGE_ALMANAC_MAX_ENTRIES,
  appendVillageAlmanacEntry,
  createVillageAlmanacBuffer,
} from "../almanac";
import { parseVillageSimState, serializeVillageSimState } from "../persistence";
import { createVillageSimState } from "../simulation";

describe("village almanac ring buffer", () => {
  it("caps entries at VILLAGE_ALMANAC_MAX_ENTRIES (50) and drops oldest", () => {
    let buffer = createVillageAlmanacBuffer();
    expect(buffer.maxEntries).toBe(VILLAGE_ALMANAC_MAX_ENTRIES);
    expect(buffer.entries).toEqual([]);

    for (let i = 0; i < 65; i += 1) {
      buffer = appendVillageAlmanacEntry(buffer, {
        tick: i,
        kind: "milestone",
        targetId: `site-${i}`,
        summary: `Event ${i}`,
      });
    }

    expect(buffer.entries).toHaveLength(50);
    expect(buffer.entries[0]?.tick).toBe(15);
    expect(buffer.entries[49]?.tick).toBe(64);
  });

  it("defaults per-building evolution fields when absent in legacy state", () => {
    const state = createVillageSimState({
      seed: 42,
      layout: {
        graph: {
          nodes: [{ id: "n1" }],
          edges: [],
        },
        sites: [
          {
            id: "garden",
            kind: "garden",
            nodeIds: ["n1"],
            rule: {
              type: "produce",
              inputs: {},
              outputs: { food: 1 },
              workSeconds: 1,
            },
          },
        ],
      },
      residents: [{ id: "r1", homeNodeId: "n1", startNodeId: "n1" }],
    });

    const serialized = serializeVillageSimState(state);
    // Simulate legacy v2 save without evolution fields
    const legacySiteState = serialized.siteStates["garden"]!;
    delete legacySiteState.activeAgeSeconds;
    delete legacySiteState.wear;
    delete legacySiteState.playerTouched;
    delete legacySiteState.lastTransitionAtSeconds;

    const restored = parseVillageSimState(serialized);
    expect(restored).not.toBeNull();
    expect(restored!.siteStates["garden"]).toEqual({
      progressSeconds: 0,
      completed: 0,
      activeAgeSeconds: 0,
      wear: 0,
      playerTouched: false,
      lastTransitionAtSeconds: 0,
    });
  });
});

import { describe, expect, it } from "vitest";

import {
  createVillageSimState,
  deriveVillageLayout,
  findVillageRoute,
  observeVillageSim,
  stepVillageSim,
  type VillagePlaceInput,
} from "..";

describe("village occupied footprints and explicit approaches", () => {
  it("excludes occupied cells and routes around a solid footprint to approach nodes", () => {
    const place: VillagePlaceInput = {
      terrain: [
        ["meadow", "meadow", "meadow", "meadow", "meadow"],
        ["meadow", "meadow", "meadow", "meadow", "meadow"],
        ["meadow", "meadow", "meadow", "meadow", "meadow"],
      ],
      blockedCells: [{ x: 2, z: 1 }],
      structures: [
        {
          id: "store",
          kind: "storehouse",
          x: 0,
          z: 1,
          footprint: [{ x: 0, z: 1 }],
          // The first approach is blocked; the explicit list must fall through
          // to the next walkable approach.
          approach: [
            { x: 2, z: 1 },
            { x: 1, z: 1 },
          ],
        },
        {
          id: "garden",
          kind: "garden",
          x: 4,
          z: 1,
          footprint: [{ x: 4, z: 1 }],
          approach: [{ x: 3, z: 1 }],
        },
        {
          id: "home-1",
          kind: "home",
          x: 0,
          z: 0,
          footprint: [{ x: 0, z: 0 }],
          approach: [{ x: 1, z: 0 }],
        },
      ],
    };

    const layout = deriveVillageLayout(place);
    const nodeIds = layout.graph.nodes.map((node) => node.id);
    for (const blocked of ["cell:0,0", "cell:0,1", "cell:2,1", "cell:4,1"]) {
      expect(nodeIds).not.toContain(blocked);
    }
    expect(nodeIds).toContain("cell:1,0");
    expect(nodeIds).toContain("cell:1,1");
    expect(nodeIds).toContain("cell:3,1");

    const store = layout.sites.find((site) => site.id === "store")!;
    const garden = layout.sites.find((site) => site.id === "garden")!;
    expect(store.nodeIds).toEqual(["cell:1,1"]);
    expect(garden.nodeIds).toEqual(["cell:3,1"]);
    expect(layout.sites.some((site) => site.id === "home-1")).toBe(false);

    const route = findVillageRoute(
      layout.graph,
      store.nodeIds[0]!,
      garden.nodeIds[0]!
    );
    expect(route).not.toBeNull();
    expect(route!.nodeIds).not.toContain("cell:2,1");
    expect(route!.nodeIds).not.toContain("cell:0,1");
    expect(route!.nodeIds).not.toContain("cell:4,1");
    expect(route!.edgeIds).toHaveLength(4);

    let state = createVillageSimState({
      seed: 7,
      place,
      residents: [
        {
          id: "r1",
          nodeId: "cell:1,0",
          homeNodeId: "cell:1,0",
          capacity: 1,
        },
      ],
      storeCargo: { food: 0 },
      config: {
        edgeTravelSeconds: 0.1,
        hungerPerSecond: 0,
        targetStock: { food: 1 },
      },
    });
    for (let index = 0; index < 400; index += 1) {
      state = stepVillageSim(state);
      const resident = observeVillageSim(state).residents[0];
      expect(resident?.nodeId).not.toBe("cell:2,1");
    }
    expect(observeVillageSim(state).totals.stored.food).toBe(1);
  });
});

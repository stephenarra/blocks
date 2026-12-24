import { describe, expect, it } from "vitest";
import {
  applyVillageSimCommand,
  createStoreRule,
  createVillageSimState,
  observeVillageSim,
  stepVillageSim,
} from "..";
import {
  assertCausalEvents,
  baseConfig,
  environmentDeltaForLayout,
} from "./helpers";
import type { VillageLayout, VillageSimState } from "..";

function nodeList(ids: readonly string[]) {
  return ids.map((id) => ({ id }));
}

function pathEdge(id: string, from: string, to: string, passable = true) {
  return { id, from, to, kind: "path" as const, passable };
}

function marketLayout(
  edges: VillageLayout["graph"]["edges"],
  nodes: readonly string[] = ["home", "lane", "store"]
): VillageLayout {
  return {
    graph: {
      nodes: nodeList(nodes),
      edges,
    },
    sites: [
      {
        id: "market",
        kind: "storehouse",
        nodeIds: ["store"],
        rule: createStoreRule(),
      },
    ],
  };
}

function layoutWith(
  state: VillageSimState,
  next: VillageLayout
): VillageSimState {
  return applyVillageSimCommand(state, {
    type: "apply_environment",
    delta: environmentDeltaForLayout(state, next, {
      commandId: "edit-enclosure",
    }),
  });
}

describe("village enclosure reconciliation", () => {
  it("relocates a resident when buildings remove every walkable exit around them", () => {
    const open = marketLayout([
      pathEdge("home-lane", "home", "lane"),
      pathEdge("lane-store", "lane", "store"),
    ]);
    let state = createVillageSimState({
      layout: open,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 2 },
      config: baseConfig(),
    });
    // Buildings replace the lane cell; only the resident's own cell and the
    // store side remain walkable, with no edge between them.
    const enclosed = marketLayout([], ["home", "store"]);
    state = layoutWith(state, enclosed);
    const observation = observeVillageSim(state);
    const resident = observation.residents[0]!;

    expect(resident.nodeId).toBe("store");
    expect(state.residents[0]!.homeNodeId).toBe("store");
    const relocated = observation.events.find(
      (event) => event.kind === "resident_relocated"
    );
    expect(relocated).toMatchObject({ actorId: "r1", nodeId: "store" });
    expect(relocated?.summary).toContain("home");
    expect(relocated?.summary).toContain("store");

    // From the serviced component the resident's normal needs keep working.
    let current = state;
    for (let step = 0; step < 100; step += 1) current = stepVillageSim(current);
    assertCausalEvents(observeVillageSim(current));
  });

  it("keeps route-disconnected residents waiting when cells remain but a crossing closes", () => {
    const open = marketLayout([
      pathEdge("home-lane", "home", "lane"),
      pathEdge("lane-store", "lane", "store"),
    ]);
    let state = createVillageSimState({
      layout: open,
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      storeCargo: { food: 2 },
      config: baseConfig(),
    });
    const cut = marketLayout([
      pathEdge("home-lane", "home", "lane", false),
      pathEdge("lane-store", "lane", "store"),
    ]);
    state = layoutWith(state, cut);
    const observation = observeVillageSim(state);
    expect(observation.residents[0]!.nodeId).toBe("home");
    expect(
      observation.events.some((event) => event.kind === "resident_relocated")
    ).toBe(false);
  });
});

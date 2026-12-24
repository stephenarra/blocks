import { describe, expect, it } from "vitest";
import {
  VILLAGE_FIXED_STEP_SECONDS,
  applyVillageSimCommand,
  applyVillageSimCommands,
  createVillageSimState,
  deriveVillageLayout,
  findVillageRoute,
  normalizeVillageLayout,
  observeVillageSim,
  stepVillageSim,
  type VillagePlaceInput,
} from "..";
import {
  applyEnvironmentLayout,
  baseConfig,
  assertCausalEvents,
  checkCargoConservation,
  environmentDeltaForLayout,
  findEventChain,
  makePlace,
  runSteps,
} from "./helpers";
import { createVillageOrchardFixtureState } from "./orchardFixture";

describe("village editable-place graph and legal route", () => {
  it("derives canonical string node IDs and typed site definitions", () => {
    const place: VillagePlaceInput = {
      terrain: [
        ["meadow", "meadow", "water", "meadow", "meadow"],
        ["meadow", "bank", "water", "bank", "meadow"],
        ["meadow", "meadow", "water", "meadow", "meadow"],
      ],
      structures: [
        { id: "store", kind: "storehouse", x: 0, z: 1 },
        { id: "garden", kind: "garden", x: 4, z: 1 },
        { id: "fishing", kind: "dock", x: 2, z: 0 },
        {
          id: "garden-bridge",
          kind: "bridge",
          x: 2,
          z: 1,
          endpoints: [
            { x: 1, z: 1 },
            { x: 3, z: 1 },
          ],
        },
        { id: "home-1", kind: "cottage", x: 1, z: 0 },
        { id: "ignored-bakery", kind: "bakery", x: 0, z: 0 },
      ],
    };
    const layout = deriveVillageLayout(place);
    const nodeIds = layout.graph.nodes.map((node) => node.id);
    expect(nodeIds).toEqual([...nodeIds].sort());
    expect(nodeIds).toContain("cell:0,1");
    expect(nodeIds).toContain("cell:1,1");
    expect(nodeIds).toContain("cell:3,1");
    expect(nodeIds).toContain("cell:4,1");
    expect(nodeIds).not.toContain("cell:2,1");
    expect(nodeIds).not.toContain("cell:2,0");

    const bridgeEdge = layout.graph.edges.find(
      (edge) => edge.id === "edge:garden-bridge"
    );
    expect(bridgeEdge).toMatchObject({
      from: "cell:1,1",
      to: "cell:3,1",
      kind: "bridge",
      passable: true,
    });

    const siteById = new Map(layout.sites.map((site) => [site.id, site]));
    expect(siteById.get("garden")?.rule.type).toBe("produce");
    expect(siteById.get("fishing")?.rule.type).toBe("produce");
    expect(siteById.get("fishing")?.nodeIds).toEqual(["cell:1,0"]);
    expect(siteById.get("store")?.rule.type).toBe("store");
    expect(siteById.get("garden-bridge")?.rule).toMatchObject({
      type: "repair_edge",
      edgeId: "edge:garden-bridge",
    });
    expect(siteById.get("garden-bridge")?.nodeIds).toEqual([
      "cell:1,1",
      "cell:3,1",
    ]);
    expect(siteById.has("home-1")).toBe(false);
    expect(siteById.has("ignored-bakery")).toBe(false);

    // Canonicalization rejects dangling references and duplicate ids.
    expect(() =>
      normalizeVillageLayout({
        graph: {
          nodes: [{ id: "a" }],
          edges: [{ id: "e", from: "a", to: "missing", kind: "path", passable: true }],
        },
        sites: [],
      })
    ).toThrow(/existing nodes/);
    expect(() =>
      normalizeVillageLayout({
        graph: { nodes: [{ id: "a" }, { id: "b" }], edges: [] },
        sites: [
          {
            id: "s",
            kind: "garden",
            nodeIds: ["a"],
            rule: {
              type: "repair_edge",
              edgeId: "missing",
              workSeconds: 1,
              inputs: {},
            },
          },
        ],
      })
    ).toThrow(/unknown edge/);

    // Bridge structures require explicit endpoints; the place compiler never
    // substitutes a neighbor pair.
    expect(() =>
      deriveVillageLayout({
        terrain: [["meadow", "meadow", "water", "meadow", "meadow"]],
        structures: [
          { id: "unnamed-bridge", kind: "bridge", x: 2, z: 0 },
        ],
      })
    ).toThrow(/explicit endpoints are required/);
  });

  it("routes across the bridge only while its edge is open", () => {
    const open = deriveVillageLayout(makePlace());
    const damaged = deriveVillageLayout(makePlace({ damaged: true }));
    const noBridge = deriveVillageLayout(makePlace({ bridge: false }));

    const route = findVillageRoute(open.graph, "cell:0,1", "cell:4,1");
    expect(route?.edgeIds).toEqual([
      "edge:cell:0,1~cell:1,1",
      "edge:garden-bridge",
      "edge:cell:3,1~cell:4,1",
    ]);
    expect(findVillageRoute(open.graph, "cell:1,1", "cell:1,1")).toEqual({
      nodeIds: [],
      edgeIds: [],
    });
    expect(findVillageRoute(damaged.graph, "cell:0,1", "cell:4,1")).toBeNull();
    expect(findVillageRoute(noBridge.graph, "cell:0,1", "cell:4,1")).toBeNull();
    expect(
      damaged.graph.edges.find((edge) => edge.id === "edge:garden-bridge")
        ?.passable
    ).toBe(false);
  });

  it("runs a legal work route through the bridge and records causal events", () => {
    let state = createVillageSimState({
      place: makePlace(),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 2 },
      ],
      storeCargo: { food: 0 },
      config: baseConfig(),
    });
    state = runSteps(state, 250);
    const observation = observeVillageSim(state);

    expect(observation.totals.stored).toEqual({ food: 2 });
    expect(observation.ledger).toMatchObject({
      initialStored: {},
      produced: { food: 2 },
      delivered: { food: 2 },
      consumed: {},
      lost: {},
    });
    expect(observation.residents[0]?.nodeId).toBe("cell:1,1");
    expect(observation.residents[0]?.task).toEqual({
      kind: "idle",
      reason: "store_satisfied",
    });
    expect(observation.residents[0]?.activity).toBe("resting");
    expect(observation.residents[0]?.occupancy).toEqual({
      purpose: "rest",
      nodeId: "cell:1,1",
      present: true,
      isHome: true,
    });
    // After handing off at the store the resident walked home on the fixed
    // edge clock rather than idling at the store approach.
    const homeArrivals = observation.events.filter(
      (event) =>
        event.kind === "travel_arrived" &&
        event.actorId === "r1" &&
        event.nodeId === "cell:1,1"
    );
    expect(homeArrivals.length).toBeGreaterThan(0);
    expect(observation.residents[0]?.travel).toBeNull();
    assertCausalEvents(observation);

    const delivered = observation.events.find(
      (event) => event.kind === "cargo_delivered"
    );
    expect(delivered).toBeDefined();
    expect(findEventChain(observation, delivered!.id)).toEqual(
      expect.arrayContaining([
        "cargo_delivered",
        "travel_arrived",
        "travel_started",
        "task_assigned",
        "work_completed",
        "work_started",
      ])
    );
    const travelStarted = observation.events.find(
      (event) => event.kind === "travel_started"
    );
    expect(travelStarted?.nodeId).toBe("cell:4,1");
  });
});

describe("village fixed time, commands and deterministic replay", () => {
  it("uses a fixed 0.02s step and rejects variable dt", () => {
    const state = createVillageSimState({
      place: makePlace(),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: baseConfig(),
    });
    expect(VILLAGE_FIXED_STEP_SECONDS).toBe(0.02);
    expect(() => stepVillageSim(state, 0.05)).toThrow(RangeError);
    expect(() => stepVillageSim(state, 1)).toThrow(RangeError);
    const stepped = stepVillageSim(state);
    expect(stepped.tick).toBe(1);
    expect(stepped.elapsedSeconds).toBe(0.02);
    expect(observeVillageSim(stepped).fixedStepSeconds).toBe(0.02);
    expect(state.tick).toBe(0);
    expect(state.events).toHaveLength(0);
  });

  it("replays environment deltas through the shared completion contract identically", () => {
    const openLayout = deriveVillageLayout(makePlace());
    const damagedLayout = deriveVillageLayout(makePlace({ damaged: true }));
    const script = (initial: ReturnType<typeof createVillageSimState>) => {
      let state = initial;
      state = runSteps(state, 2); // resident is crossing the bridge
      state = applyEnvironmentLayout(state, damagedLayout, {
        commandId: "break-bridge",
      });
      const breakEventId = state.events[state.events.length - 1]!.id;
      state = runSteps(state, 1);
      state = applyEnvironmentLayout(state, openLayout, {
        commandId: "player-open",
        causeId: breakEventId,
      });
      state = runSteps(state, 190);
      return state;
    };
    const initial = () =>
      createVillageSimState({
        place: makePlace(),
        residents: [
          {
            id: "r1",
            nodeId: "cell:1,1",
            homeNodeId: "cell:1,1",
            capacity: 2,
          },
        ],
        storeCargo: { food: 0, materials: 1 },
        config: baseConfig(),
      });

    const before = initial();
    const first = script(before);
    const second = script(initial());
    const observation = observeVillageSim(first);
    const repeated = observeVillageSim(second);

    expect(JSON.parse(JSON.stringify(observation))).toEqual(repeated);
    expect(before.tick).toBe(0);
    expect(before.graphVersion).toBe(0);
    expect(before.events).toHaveLength(0);
    expect(observation.graphVersion).toBe(2);
    expect(observation.environmentRevision).toBe(2);
    expect(observation.elapsedSeconds).toBeCloseTo(
      observation.tick * VILLAGE_FIXED_STEP_SECONDS,
      10
    );
    expect(observation.events.map((event) => event.tick)).toEqual(
      [...observation.events.map((event) => event.tick)].sort((a, b) => a - b)
    );
    assertCausalEvents(observation);

    const graphReplaced = observation.events.filter(
      (event) => event.kind === "graph_replaced"
    );
    expect(graphReplaced.map((event) => event.commandId)).toEqual([
      "break-bridge",
      "player-open",
    ]);
    expect(graphReplaced[0]).toMatchObject({
      actorId: "player",
      commandId: "break-bridge",
      causeId: null,
    });
    expect(graphReplaced[1]).toMatchObject({
      actorId: "player",
      commandId: "player-open",
    });
    expect(
      observation.events.some((event) => event.kind === "bridge_repaired")
    ).toBe(false);
  });

  it("applies environment commands in order at step boundaries and ignores duplicate revisions", () => {
    const state = createVillageSimState({
      place: makePlace({ damaged: true }),
      residents: [
        { id: "r1", nodeId: "cell:1,1", homeNodeId: "cell:1,1", capacity: 1 },
      ],
      storeCargo: { food: 0 },
      config: baseConfig(),
    });
    const openLayout = deriveVillageLayout(makePlace());
    const addedFishingLayout = deriveVillageLayout(
      makePlace({ fishing: true })
    );
    const repaired = applyVillageSimCommands(state, [
      {
        type: "apply_environment",
        delta: environmentDeltaForLayout(state, openLayout, {
          commandId: "fix",
        }),
      },
      {
        type: "apply_environment",
        delta: {
          baseRevision: 1,
          revision: 2,
          causeId: null,
          commandId: "add-fishing",
          layout: addedFishingLayout,
        },
      },
    ]);
    expect(repaired.graphVersion).toBe(2);
    expect(repaired.environmentRevision).toBe(2);
    expect(
      repaired.events.filter((event) => event.kind === "graph_replaced")
        .map((event) => event.commandId)
    ).toEqual(["fix", "add-fishing"]);
    // Re-applying the same revision/fingerprint is an idempotent no-op.
    const duplicate = applyVillageSimCommand(repaired, {
      type: "apply_environment",
      delta: {
        baseRevision: 2,
        revision: 2,
        causeId: null,
        commandId: "duplicate",
        layout: addedFishingLayout,
      },
    });
    expect(duplicate.graphVersion).toBe(repaired.graphVersion);
    expect(duplicate.events).toHaveLength(repaired.events.length);
  });
});

describe("village shared typed rules and cart capacity", () => {
  it("extends carrying with capacity alone and proves a cart by more deliveries per trip", () => {
    const linearPlace: VillagePlaceInput = {
      terrain: [["meadow", "meadow", "meadow", "meadow"]],
      structures: [
        { id: "store", kind: "storehouse", x: 0, z: 0 },
        { id: "garden", kind: "garden", x: 3, z: 0, workSeconds: 0.2 },
      ],
    };
    const runCart = (capacity: number) =>
      observeVillageSim(
        runSteps(
          createVillageSimState({
            place: linearPlace,
            residents: [
              {
                id: "carrier",
                nodeId: "cell:0,0",
                homeNodeId: "cell:0,0",
                capacity,
              },
            ],
            storeCargo: { food: 0 },
            config: {
              edgeTravelSeconds: 0.05,
              hungerPerSecond: 0,
              targetStock: { food: 20 },
            },
          }),
          150
        )
      );

    const hand = runCart(1);
    const cart = runCart(3);
    const handDelivered = hand.totals.stored.food ?? 0;
    const cartDelivered = cart.totals.stored.food ?? 0;
    expect(cartDelivered).toBeGreaterThan(handDelivered);
    expect(
      cart.events.filter((event) => event.kind === "cargo_delivered").length
    ).toBeLessThan(
      hand.events.filter((event) => event.kind === "cargo_delivered").length
    );
    expect(cart.residents[0]?.capacity).toBe(3);
    expect(hand.residents[0]?.capacity).toBe(1);
    // Both runs use the exact same site and rule; only capacity changes.
    expect(cart.sites.map((site) => site.rule)).toEqual(
      hand.sites.map((site) => site.rule)
    );
  });

  it("composes an orchard-like custom producer from the shared produce rule without scheduler changes", () => {
    const runOrchard = () =>
      observeVillageSim(
        runSteps(createVillageOrchardFixtureState(42), 120)
      );

    const first = runOrchard();
    const replayed = runOrchard();
    expect(JSON.parse(JSON.stringify(first))).toEqual(replayed);
    expect(first.ledger).toMatchObject({
      initialStored: {},
      produced: { apples: 1 },
      delivered: { apples: 1 },
      consumed: {},
      lost: {},
    });
    expect(first.totals.stored.apples).toBe(1);
    expect(
      first.events.some(
        (event) => event.kind === "work_completed" && event.siteId === "orchard"
      )
    ).toBe(true);
    expect(
      first.sites.find((site) => site.id === "orchard")
    ).toMatchObject({
      kind: "orchard",
      rule: {
        type: "produce",
        workSeconds: 0.2,
        inputs: {},
        outputs: { apples: 1 },
      },
    });
    assertCausalEvents(first);
    checkCargoConservation(first);
  });
});

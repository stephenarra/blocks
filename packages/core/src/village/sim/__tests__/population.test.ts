import { describe, expect, it } from "vitest";
import {
  VILLAGE_POPULATION_TUNING,
  createVillagePopulationResident,
  createVillagePopulationState,
  stepVillagePopulation,
  type VillagePopulationState,
  type VillagePopulationWorld,
} from "../population";
import { createHomeRule, createStoreRule } from "../rules";
import { createVillageHarness } from "../harness";
import type { VillageGraph, VillageResident, VillageSiteDefinition } from "../types";

function graph(nodes: readonly string[], edges: ReadonlyArray<readonly [string, string]>): VillageGraph {
  return {
    nodes: nodes.map((id) => ({ id })),
    edges: edges.map(([from, to]) => ({ id: `edge:${from}~${to}`, from, to, kind: "path" as const, passable: true })),
  };
}
function home(id: string, nodeIds: readonly string[], capacity: number): VillageSiteDefinition {
  return { id, kind: "home", nodeIds: [...nodeIds], rule: createHomeRule(capacity) };
}
function store(id: string, nodeId: string): VillageSiteDefinition {
  return { id, kind: "store", nodeIds: [nodeId], rule: createStoreRule() };
}
type Res = Pick<VillageResident, "id" | "homeNodeId" | "nodeId" | "travel">;
function resident(id = "founder", homeNodeId = "home-node", nodeId = homeNodeId): Res {
  return { id, homeNodeId, nodeId, travel: null };
}
const BASE_GRAPH = graph(["arrival", "lane", "home-node", "store-node"], [["arrival", "lane"], ["lane", "home-node"], ["lane", "store-node"]]);
const BASE_SITES = [home("home-a", ["home-node"], 2), store("store", "store-node")];

it("walks a new resident from an authored entrance before joining the village", () => {
  const village = createVillageHarness({
    populationGrowth: true,
    layout: {
      graph: BASE_GRAPH,
      sites: [
        ...BASE_SITES,
        {
          id: "landing",
          kind: "landing",
          nodeIds: ["arrival"],
          rule: createStoreRule(),
          arrival: true,
        },
      ],
    },
    residents: [resident()],
    initialStores: { store: { food: 5 } },
    config: { hungerPerSecond: 0 },
  });
  for (let step = 0; step < 60; step += 1) village.step();
  expect(village.getState().population?.pending?.arrivalNodeId).toBe("arrival");
  expect(village.getState().residents.find(({ id }) => id === "migrant:1")?.travel?.targetNodeId)
    .toBe("home-node");
  for (let step = 0; step < 60; step += 1) village.step();
  const arrival = village.getEvents().find(
    (event) => event.kind === "travel_arrived" && event.actorId === "migrant:1"
  );
  const joined = village.getEvents().find((event) => event.kind === "population_joined");
  expect(joined?.causeId).toBe(arrival?.id);
  expect(joined?.actorId).toBe("migrant:1");
  expect(village.getState().population?.pending).toBeNull();
  expect(village.getState().stores.find(({ siteId }) => siteId === "store")?.cargo).toEqual({ food: 5 });
});
function world(elapsedSeconds: number, overrides: Partial<VillagePopulationWorld> = {}): VillagePopulationWorld {
  return {
    elapsedSeconds,
    graph: BASE_GRAPH,
    sites: BASE_SITES,
    residents: [resident()],
    stores: [{ siteId: "store", nodeId: "store-node", cargo: { food: 6 } }],
    commitments: [],
    ...overrides,
  };
}
function at(state: VillagePopulationState, elapsedSeconds: number, overrides: Partial<VillagePopulationWorld> = {}, arrivals?: readonly string[]) {
  return stepVillagePopulation(world(elapsedSeconds, overrides), state, arrivals);
}
function admit(overrides: Partial<VillagePopulationWorld> = {}, arrivals?: readonly string[]) {
  let state = createVillagePopulationState();
  const start = at(state, 0, overrides, arrivals);
  state = start.state;
  const result = at(state, 1, overrides, arrivals);
  expect(result.decision.kind).toBe("admitted");
  return { start, result };
}
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
  }
  return value;
}

describe("village population growth slice", () => {
  it("admits a walking entrant after sustained local reserve, preserves cargo, joins at home, and preserves the existing cohort", () => {
    let state = createVillagePopulationState();
    const start = at(state, 0);
    expect(start.decision).toMatchObject({
      kind: "blocked",
      reason: "sustaining_reserve",
      foodAvailable: 6,
      foodRequired: 2,
      spareCapacity: 1,
      pauseChanged: false,
    });
    state = start.state;
    expect(at(state, 0.5).decision).toEqual({ kind: "idle" });

    const admittedWorld = world(1);
    const admitted = stepVillagePopulation(admittedWorld, state);
    expect(admitted.decision).toMatchObject({
      kind: "admitted",
      foodAvailable: 6,
      foodRequired: 2,
      spareCapacity: 1,
    });
    if (admitted.decision.kind !== "admitted") throw new Error("expected admitted");
    const entrant = admitted.decision.entrant;
    expect(entrant).toMatchObject({
      id: "migrant:1",
      name: "Migrant 1",
      homeSiteId: "home-a",
      homeNodeId: "home-node",
      arrivalNodeId: "lane",
      arrivalProvenance: "graph_access",
      welcomedAtSeconds: 1,
    });
    expect(entrant.route).toEqual({ nodeIds: ["home-node"], edgeIds: ["edge:lane~home-node"] });
    expect(createVillagePopulationResident(entrant)).toMatchObject({
      id: "migrant:1",
      name: "Migrant 1",
      homeNodeId: "home-node",
      nodeId: "lane",
      capacity: 1,
      carried: {},
    });
    expect(admittedWorld.stores[0]!.cargo).toEqual({ food: 6 });
    expect(admitted.state.pending?.id).toBe("migrant:1");
    expect(admitted.state.nextEntrantSequence).toBe(2);
    expect(admitted.state.cooldownUntilSeconds).toBe(1 + VILLAGE_POPULATION_TUNING.cooldownSeconds);

    // Traveling entrant reserves its home slot; no second admission.
    const traveling = [resident(), resident("migrant:1", "home-node", "lane")];
    expect(at(admitted.state, 1.5, { residents: traveling }).decision).toEqual({ kind: "idle" });
    const due = at(admitted.state, 2, { residents: traveling });
    expect(due.decision).toEqual({ kind: "idle" });
    expect(due.state.pending?.id).toBe("migrant:1");
    expect(due.state.nextEvaluationSeconds).toBe(3);

    // Ordinary arrival home completes the join; existing resident is untouched.
    const homeResidents = [resident(), resident("migrant:1", "home-node", "home-node")];
    const joined = at(due.state, 2.5, { residents: homeResidents });
    expect(joined.decision).toMatchObject({
      kind: "joined",
      entrant: { id: "migrant:1", homeNodeId: "home-node" },
    });
    expect(joined.state.pending).toBeNull();
    expect(joined.state.qualifiedSinceSeconds).toBeNull();
    expect(joined.state.cooldownUntilSeconds).toBe(2.5 + VILLAGE_POPULATION_TUNING.cooldownSeconds);
    expect(homeResidents[0]!.homeNodeId).toBe("home-node");

    const cooling = at(joined.state, 3, { residents: homeResidents });
    expect(cooling.decision).toMatchObject({ kind: "blocked", reason: "cooldown" });
  });

  it("blocks under scarcity using reachable net food, ignores unreachable stores, explains pause/recovery, and scales the reserve", () => {
    const sites = [home("home-a", ["home-node"], 3), store("store", "store-node")];
    const foodStore = { siteId: "store", nodeId: "store-node", cargo: { food: 4 } };
    const commitments = [{ storeId: "store", item: "food", quantity: 3 }];
    let result = at(createVillagePopulationState(), 0, { sites, stores: [foodStore], commitments });
    expect(result.decision).toMatchObject({
      kind: "blocked",
      reason: "food_reserve_low",
      foodAvailable: 1,
      foodRequired: 2,
      spareCapacity: 2,
      pauseChanged: true,
    });
    expect(result.state.pauseReason).toBe("food_reserve_low");
    expect(result.state.pauseSinceSeconds).toBe(0);
    expect(result.state.pending).toBeNull();

    const repeated = at(result.state, 1, { sites, stores: [foodStore], commitments });
    expect(repeated.decision).toMatchObject({ kind: "blocked", reason: "food_reserve_low", pauseChanged: false });
    expect(repeated.state.pauseSinceSeconds).toBe(0);

    const islandGraph = graph(
      ["arrival", "lane", "home-node", "store-node", "island"],
      [["arrival", "lane"], ["lane", "home-node"], ["lane", "store-node"]]
    );
    const island = at(repeated.state, 2, {
      graph: islandGraph,
      sites,
      stores: [
        { siteId: "store", nodeId: "store-node", cargo: { food: 1 } },
        { siteId: "island-store", nodeId: "island", cargo: { food: 100 } },
      ],
      commitments: [],
    });
    expect(island.decision).toMatchObject({
      kind: "blocked",
      reason: "food_reserve_low",
      foodAvailable: 1,
      foodRequired: 2,
      pauseChanged: false,
    });

    const recovered = at(island.state, 3, { sites, stores: [foodStore], commitments: [] });
    expect(recovered.decision).toMatchObject({
      kind: "blocked",
      reason: "sustaining_reserve",
      foodAvailable: 4,
      foodRequired: 2,
      pauseChanged: true,
    });
    expect(recovered.state.pauseReason).toBeNull();
    expect(recovered.state.qualifiedSinceSeconds).toBe(3);

    const admitted = at(recovered.state, 4, { sites, stores: [foodStore], commitments: [] });
    expect(admitted.decision).toMatchObject({
      kind: "admitted",
      foodAvailable: 4,
      foodRequired: 2,
      spareCapacity: 2,
    });
    if (admitted.decision.kind !== "admitted") throw new Error("expected admitted");
    expect(createVillagePopulationResident(admitted.decision.entrant).carried).toEqual({});
    expect(foodStore.cargo).toEqual({ food: 4 });

    // Joined population 2 grows required reserve to 3; two meals are too few.
    const joinedResidents = [resident(), resident("migrant:1", "home-node", "home-node")];
    const joined = at(admitted.state, 4.5, { sites, stores: [foodStore], residents: joinedResidents });
    expect(joined.decision.kind).toBe("joined");
    const scaled = at(joined.state, 7, {
      sites,
      stores: [{ siteId: "store", nodeId: "store-node", cargo: { food: 2 } }],
      residents: joinedResidents,
    });
    expect(scaled.decision).toMatchObject({
      kind: "blocked",
      reason: "food_reserve_low",
      foodAvailable: 2,
      foodRequired: 3,
      spareCapacity: 1,
      pauseChanged: true,
    });
  });

  it("prefers authored arrivals, falls back to explicit graph access, and requires a meaningful open walk", () => {
    const arrivalGraph = graph(
      ["home-node", "near", "far", "authored-port", "isolated"],
      [["home-node", "near"], ["near", "far"], ["far", "authored-port"]]
    );
    const overrides = {
      graph: arrivalGraph,
      sites: [home("home-a", ["home-node"], 2), store("store", "near")],
      stores: [{ siteId: "store", nodeId: "near", cargo: { food: 10 } }],
    };
    const authored = admit(overrides, ["authored-port"]);
    expect(authored.start.decision).toMatchObject({ kind: "blocked", reason: "sustaining_reserve" });
    if (authored.result.decision.kind !== "admitted") throw new Error("expected admitted");
    expect(authored.result.decision.entrant).toMatchObject({
      arrivalNodeId: "authored-port",
      arrivalProvenance: "authored_arrival",
      homeNodeId: "home-node",
    });
    expect(authored.result.decision.entrant.route).toEqual({
      nodeIds: ["far", "near", "home-node"],
      edgeIds: ["edge:far~authored-port", "edge:near~far", "edge:home-node~near"],
    });

    const fallback = admit(overrides, ["isolated", "missing"]);
    if (fallback.result.decision.kind !== "admitted") throw new Error("expected admitted");
    expect(fallback.result.decision.entrant).toMatchObject({
      arrivalNodeId: "near",
      arrivalProvenance: "graph_access",
    });
    expect(fallback.result.decision.entrant.route).toEqual({
      nodeIds: ["home-node"],
      edgeIds: ["edge:home-node~near"],
    });

    const isolated = { graph: graph(["home-node"], []), sites: [home("home-a", ["home-node"], 2), store("store", "home-node")], stores: [{ siteId: "store", nodeId: "home-node", cargo: { food: 10 } }] };
    const first = at(createVillagePopulationState(), 0, isolated);
    expect(first.decision).toMatchObject({
      kind: "blocked",
      reason: "no_meaningful_arrival",
      foodAvailable: 10,
      foodRequired: 2,
      spareCapacity: 1,
      pauseChanged: true,
    });
    expect(first.state.pending).toBeNull();
    const second = at(first.state, 1, isolated);
    expect(second.decision).toMatchObject({ kind: "blocked", reason: "no_meaningful_arrival", pauseChanged: false });
  });

  it("uses only spare explicit home capacity and preserves existing residents", () => {
    const homesGraph = graph(
      ["lane", "store-node", "home-a-node", "home-b-node"],
      [["lane", "home-a-node"], ["lane", "home-b-node"], ["lane", "store-node"]]
    );
    const sites = [home("home-a", ["home-a-node"], 1), home("home-b", ["home-b-node"], 2), store("store", "store-node")];
    const residents = [resident("resident-a", "home-a-node"), resident("resident-b", "home-b-node")];
    const stores = [{ siteId: "store", nodeId: "store-node", cargo: { food: 10 } }];
    const admitted = admit({ graph: homesGraph, sites, residents, stores });
    if (admitted.result.decision.kind !== "admitted") throw new Error("expected admitted");
    expect(admitted.result.decision).toMatchObject({ spareCapacity: 1 });
    expect(admitted.result.decision.entrant).toMatchObject({
      homeSiteId: "home-b",
      homeNodeId: "home-b-node",
    });
    expect(residents.map((r) => r.homeNodeId)).toEqual(["home-a-node", "home-b-node"]);

    const full = at(createVillagePopulationState(), 0, {
      graph: homesGraph,
      sites: [home("home-a", ["home-a-node"], 1), home("home-b", ["home-b-node"], 1), store("store", "store-node")],
      residents,
      stores,
    });
    expect(full.decision).toMatchObject({
      kind: "blocked",
      reason: "no_home_capacity",
      spareCapacity: 0,
      pauseChanged: true,
    });
    expect(full.state.pending).toBeNull();

    const overcrowdedResidents = [resident(), resident("founder-2")];
    const overcrowded = at(createVillagePopulationState(), 0, {
      sites: [home("home-a", ["home-node"], 1), store("store", "store-node")],
      residents: overcrowdedResidents,
    });
    expect(overcrowded.decision).toMatchObject({ kind: "blocked", reason: "no_home_capacity", spareCapacity: 0 });
    expect(overcrowdedResidents.map((r) => r.homeNodeId)).toEqual(["home-node", "home-node"]);

    const noHomes = at(createVillagePopulationState(), 0, { sites: [store("store", "store-node")] });
    expect(noHomes.decision).toMatchObject({ kind: "blocked", reason: "no_home_capacity", spareCapacity: 0 });
  });

  it("cancels interrupted pending entry, releases reservation, and recovers after a fresh sustained reserve", () => {
    const admitted = admit();
    expect(admitted.result.decision.kind).toBe("admitted");
    const traveling = [resident(), resident("migrant:1", "home-node", "lane")];
    const shrunkSites = [home("home-a", ["home-node"], 1), store("store", "store-node")];
    const canceled = at(admitted.result.state, 2, { sites: shrunkSites, residents: traveling });
    expect(canceled.decision).toMatchObject({
      kind: "canceled",
      reason: "capacity_lost",
      entrant: { id: "migrant:1", homeSiteId: "home-a", arrivalNodeId: "lane" },
    });
    expect(canceled.state.pending).toBeNull();
    expect(canceled.state.qualifiedSinceSeconds).toBeNull();
    expect(canceled.state.pauseReason).toBeNull();
    expect(canceled.state.cooldownUntilSeconds).toBe(4);
    expect(canceled.state.nextEvaluationSeconds).toBe(3);

    const restoredSites = [home("home-a", ["home-node"], 3), store("store", "store-node")];
    const resustaining = at(canceled.state, 4, { sites: restoredSites, residents: traveling });
    expect(resustaining.decision).toMatchObject({ kind: "blocked", reason: "sustaining_reserve" });
    expect(resustaining.state.qualifiedSinceSeconds).toBe(4);
    const recovered = at(resustaining.state, 5, { sites: restoredSites, residents: traveling });
    expect(recovered.decision.kind).toBe("admitted");
    if (recovered.decision.kind !== "admitted") throw new Error("expected admitted");
    expect(recovered.decision.entrant.id).toBe("migrant:2");
    expect(recovered.state.pending?.id).toBe("migrant:2");

    const interruptionCases: Array<{
      label: string;
      overrides: Partial<VillagePopulationWorld>;
      reason: "home_removed" | "route_lost" | "food_reserve_low";
    }> = [
      { label: "home removed", overrides: { sites: [store("store", "store-node")] }, reason: "home_removed" },
      {
        label: "route lost",
        overrides: { graph: graph(["arrival", "lane", "home-node", "store-node"], [["arrival", "lane"], ["lane", "store-node"]]) },
        reason: "route_lost",
      },
      {
        label: "food lost",
        overrides: { stores: [{ siteId: "store", nodeId: "store-node", cargo: { food: 0 } }] },
        reason: "food_reserve_low",
      },
    ];
    for (const { label, overrides, reason } of interruptionCases) {
      const caseAdmitted = admit();
      const result = at(caseAdmitted.result.state, 2, overrides);
      expect(result.decision, label).toMatchObject({ kind: "canceled", reason, entrant: { id: "migrant:1" } });
      expect(result.state.pending, label).toBeNull();
    }

    const timeoutAdmitted = admit();
    const timeout = at(timeoutAdmitted.result.state, 1 + VILLAGE_POPULATION_TUNING.entrantTimeoutSeconds);
    expect(timeout.decision).toMatchObject({
      kind: "canceled",
      reason: "entrant_timeout",
      entrant: { id: "migrant:1" },
    });
    expect(timeout.state.pending).toBeNull();
  });

  it("is deterministic, bounded by population cap, collision-free in IDs, and does not mutate frozen inputs", () => {
    const residents = Array.from({ length: VILLAGE_POPULATION_TUNING.maxPopulation }, (_, index) => resident(`r${index + 1}`));
    const limitedWorld = {
      graph: BASE_GRAPH,
      sites: [home("home-a", ["home-node"], 20), store("store", "store-node")],
      residents,
      stores: [{ siteId: "store", nodeId: "store-node", cargo: { food: 100 } }],
      commitments: [],
    };
    const limited = at(createVillagePopulationState(), 0, limitedWorld);
    expect(limited.decision).toMatchObject({
      kind: "blocked",
      reason: "population_limit",
      foodAvailable: null,
      foodRequired:
        VILLAGE_POPULATION_TUNING.foodReservePerResident *
        (VILLAGE_POPULATION_TUNING.visibleCastCap + 2),
      spareCapacity: null,
      pauseChanged: true,
    });
    expect(limited.state.pauseReason).toBe("population_limit");
    const limitedAgain = at(limited.state, 1, limitedWorld);
    expect(limitedAgain.decision).toMatchObject({ kind: "blocked", reason: "population_limit", pauseChanged: false });

    const collision = admit({ residents: [resident("migrant:1")] });
    if (collision.result.decision.kind !== "admitted") throw new Error("expected admitted");
    expect(collision.result.decision.entrant.id).toBe("migrant:2");
    expect(collision.result.state.nextEntrantSequence).toBe(3);

    const scenario = () => {
      const decisions: unknown[] = [];
      let state = createVillagePopulationState();
      const push = (result: ReturnType<typeof at>) => {
        decisions.push(result.decision);
        state = result.state;
      };
      push(at(state, 0));
      push(at(state, 1));
      const traveling = [resident(), resident("migrant:1", "home-node", "lane")];
      push(at(state, 1.5, { residents: traveling }));
      push(at(state, 2, { residents: traveling }));
      const homeResidents = [resident(), resident("migrant:1", "home-node", "home-node")];
      push(at(state, 2.5, { residents: homeResidents }));
      return { state, decisions };
    };
    const first = scenario();
    const second = scenario();
    expect(second).toEqual(first);
    expect(JSON.parse(JSON.stringify(first.state))).toEqual(first.state);

    const frozenState = deepFreeze(createVillagePopulationState());
    const frozenWorld = deepFreeze(world(0));
    expect(() => stepVillagePopulation(frozenWorld, frozenState)).not.toThrow();
    expect(frozenState).toEqual(createVillagePopulationState());
  });
});

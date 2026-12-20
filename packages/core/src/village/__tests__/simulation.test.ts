import { describe, expect, it } from "vitest";
import {
  BRIDGE_CROWD_SPEED_SCALE,
  MILL_SPEED_MULTIPLIER,
  createVillageCombatState,
  getBuildingCombatLimits,
  getBuildingSpec,
  getCottageCapacity,
  isNearWindmill,
  syncVillageCombatState,
  type VillageDeliveryEvent,
} from "../../index";
import {
  elevationToWorldY,
  gridToWorldXZ,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageColorId,
  type VillageMode,
  type VillageTile,
  type VillageWorld,
} from "../schema";
import {
  buildVillagePathGraph,
  createVillageSimState,
  findVillagePath,
  inspectVillageDiagnostics,
  stepVillageSim,
  type VillageAgent,
  type VillageSimState,
} from "../simulation";

const BRIDGE_ARCH = 0.22;

const tile = (overrides: Partial<VillageTile> = {}): VillageTile => ({
  terrain: "meadow",
  elevation: 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...overrides,
});

const building = (
  id: string,
  gx: number,
  gz: number,
  kind: VillageBuilding["kind"],
  color: VillageColorId = "terracotta",
  floors: VillageBuilding["floors"] = 1
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color,
  floors,
  roofStyle: "gable",
  rotation: 0,
});

const makeWorld = ({
  mode = "sandbox",
  tiles = {},
  buildings = {},
  seed = 7,
}: {
  mode?: VillageMode;
  tiles?: Record<string, VillageTile>;
  buildings?: Record<string, VillageBuilding>;
  seed?: number;
} = {}): VillageWorld => ({
  version: 1,
  width: 20,
  height: 20,
  seed,
  timeOfDay: "day",
  mode,
  tiles,
  buildings,
});

const paintPath = (
  tiles: Record<string, VillageTile>,
  cells: Array<[number, number]>,
  overrides: Partial<VillageTile> = {}
) => {
  for (const [gx, gz] of cells) {
    tiles[tileKey(gx, gz)] = tile({ hasPath: true, ...overrides });
  }
};

const coords = (...cells: Array<[number, number]>): GridCoord[] =>
  cells.map(([gx, gz]) => ({ gx, gz }));

const expectPath = (
  path: GridCoord[] | null,
  cells: Array<[number, number]>
) => {
  expect(path).toEqual(coords(...cells));
};

const populationTarget = (cottages: number, pathTiles: number) =>
  Math.floor(Math.min(16, Math.max(2, cottages * 2 + pathTiles / 6)));

const agentOn = (
  id: string,
  path: GridCoord[],
  extras: Partial<VillageAgent> = {}
): VillageAgent => ({
  id,
  color: "harbor",
  species: "rabbit",
  traitSeed: 1,
  personality: "jolly",
  activity: "walk",
  homeId: "scenic:0,0",
  targetId: "stroll:1,0",
  path,
  segmentIndex: 0,
  segmentT: 0,
  speed: 1.05,
  returning: false,
  cargo: "none",
  worldX: 0,
  worldY: 0,
  worldZ: 0,
  heading: 0,
  bobPhase: 0,
  ...extras,
});

const lineWorld = (
  mode: VillageMode,
  length: number,
  buildings: Record<string, VillageBuilding> = {}
): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gx = 0; gx < length; gx += 1) {
    tiles[tileKey(gx, 2)] = tile({ hasPath: true });
  }
  return makeWorld({ mode, tiles, buildings });
};

describe("village path graph", () => {
  it("walks across water bridges and through wall gates", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
    paintPath(
      tiles,
      [
        [3, 1],
        [4, 1],
        [5, 1],
      ],
      { terrain: "water", elevation: 0 }
    );
    paintPath(tiles, [
      [6, 1],
      [7, 1],
      [8, 1],
    ]);
    tiles[tileKey(4, 0)] = tile({ hasWall: true, hasPath: false });
    tiles[tileKey(4, 2)] = tile({ hasWall: true, hasPath: true });
    tiles[tileKey(4, 3)] = tile({ hasPath: true });

    const world = makeWorld({ tiles });
    const graph = buildVillagePathGraph(world);
    expect(graph.nodes.has("3,1")).toBe(true);
    expect(graph.nodes.has("4,2")).toBe(true);
    expect(graph.nodes.has("4,0")).toBe(false);

    expectPath(findVillagePath(graph, { gx: 0, gz: 1 }, { gx: 8, gz: 1 }), [
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
      [6, 1],
      [7, 1],
      [8, 1],
    ]);
    expectPath(findVillagePath(graph, { gx: 4, gz: 1 }, { gx: 4, gz: 3 }), [
      [4, 1],
      [4, 2],
      [4, 3],
    ]);
  });

  it("routes through a gate and refuses a solid wall", () => {
    const tiles: Record<string, VillageTile> = {};
    for (let gx = 0; gx <= 6; gx += 1) {
      tiles[tileKey(gx, 1)] = tile({
        hasWall: true,
        hasPath: gx === 3,
      });
      tiles[tileKey(gx, 0)] = tile({ hasPath: true });
      tiles[tileKey(gx, 2)] = tile({ hasPath: true });
    }
    const graph = buildVillagePathGraph(makeWorld({ tiles }));
    const throughGate = findVillagePath(
      graph,
      { gx: 0, gz: 0 },
      { gx: 0, gz: 2 }
    );
    expect(throughGate?.some((coord) => coord.gx === 3 && coord.gz === 1)).toBe(
      true
    );
    expect(throughGate?.[0]).toEqual({ gx: 0, gz: 0 });
    expect(throughGate?.[throughGate.length - 1]).toEqual({ gx: 0, gz: 2 });

    const blocked: Record<string, VillageTile> = {
      [tileKey(0, 1)]: tile({ hasPath: true }),
      [tileKey(2, 1)]: tile({ hasPath: true }),
      [tileKey(1, 1)]: tile({ hasWall: true, hasPath: false }),
    };
    expect(
      findVillagePath(
        buildVillagePathGraph(makeWorld({ tiles: blocked })),
        { gx: 0, gz: 1 },
        { gx: 2, gz: 1 }
      )
    ).toBeNull();
  });

  it("cuts corners on open diagonals and stops at solid walls", () => {
    const open: Record<string, VillageTile> = {};
    for (let gx = 0; gx <= 2; gx += 1) {
      for (let gz = 0; gz <= 2; gz += 1) {
        open[tileKey(gx, gz)] = tile({ hasPath: true });
      }
    }
    const openGraph = buildVillagePathGraph(makeWorld({ tiles: open }));
    const diagonal = openGraph.neighbors
      .get("0,0")
      ?.find((edge) => edge.to.gx === 1 && edge.to.gz === 1);
    expect(diagonal?.cost).toBe(1.414);
    expectPath(findVillagePath(openGraph, { gx: 0, gz: 0 }, { gx: 2, gz: 2 }), [
      [0, 0],
      [1, 1],
      [2, 2],
    ]);

    const walled: Record<string, VillageTile> = {
      [tileKey(0, 0)]: tile({ hasPath: true }),
      [tileKey(0, 1)]: tile({ hasPath: true }),
      [tileKey(1, 1)]: tile({ hasPath: true }),
      [tileKey(1, 0)]: tile({ hasWall: true, hasPath: false }),
    };
    const walledGraph = buildVillagePathGraph(makeWorld({ tiles: walled }));
    expect(
      walledGraph.neighbors
        .get("0,0")
        ?.some((edge) => edge.to.gx === 1 && edge.to.gz === 1)
    ).toBe(false);
    expectPath(
      findVillagePath(walledGraph, { gx: 0, gz: 0 }, { gx: 1, gz: 1 }),
      [
        [0, 0],
        [0, 1],
        [1, 1],
      ]
    );
  });

  it("maps buildings to their own path tile and cardinal entrances", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [3, 1],
      [3, 2],
      [4, 2],
    ]);
    const world = makeWorld({
      tiles,
      buildings: {
        cottage: building("cottage", 3, 2, "cottage"),
        market: building("market", 5, 2, "market"),
        tower: building("tower", 8, 8, "tower", "harbor"),
      },
    });
    const graph = buildVillagePathGraph(world);
    expect(graph.buildingEntries.cottage).toEqual(
      coords([3, 2], [3, 1], [4, 2])
    );
    expect(graph.buildingEntries.market).toEqual(coords([4, 2]));
    expect(graph.buildingEntries.tower).toEqual([]);
  });

  it("prefers a quiet bypass bridge when the short bridge is crowded", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [0, 2],
      [4, 2],
    ]);
    paintPath(
      tiles,
      [
        [1, 2],
        [2, 2],
        [3, 2],
      ],
      { terrain: "water", elevation: 0 }
    );
    paintPath(tiles, [
      [0, 1],
      [4, 1],
      [0, 0],
      [4, 0],
    ]);
    paintPath(
      tiles,
      [
        [1, 0],
        [2, 0],
        [3, 0],
      ],
      { terrain: "water", elevation: 0 }
    );
    const graph = buildVillagePathGraph(makeWorld({ tiles }));
    const quiet = findVillagePath(graph, { gx: 0, gz: 2 }, { gx: 4, gz: 2 });
    expect(quiet?.every((coord) => coord.gz === 2)).toBe(true);

    const crowded = findVillagePath(
      graph,
      { gx: 0, gz: 2 },
      { gx: 4, gz: 2 },
      {
        "1,2": 20,
        "2,2": 20,
        "3,2": 20,
      }
    );
    expect(crowded?.some((coord) => coord.gz === 0)).toBe(true);
    expect(crowded?.some((coord) => coord.gx === 2 && coord.gz === 2)).toBe(
      false
    );
  });
});

describe("village sandbox simulation", () => {
  it("fills the meadow with strolling villagers and clears demand", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [1, 1],
      [2, 1],
      [5, 1],
      [6, 1],
    ]);
    paintPath(
      tiles,
      [
        [3, 1],
        [4, 1],
      ],
      { terrain: "water", elevation: 0 }
    );
    const world = makeWorld({
      mode: "sandbox",
      tiles,
      buildings: {
        "cottage-a": building("cottage-a", 1, 1, "cottage", "terracotta"),
        "cottage-b": building("cottage-b", 6, 1, "cottage", "sage"),
      },
    });
    const initial = createVillageSimState();
    initial.demands["leftover"] = {
      buildingId: "leftover",
      color: "ochre",
      pins: 3,
      maxPins: 6,
      spawnTimer: 1,
      congestionScore: 0,
    };
    const sim = stepVillageSim(initial, world, 0.25);
    const pathTiles = 6;
    expect(sim.agents).toHaveLength(populationTarget(2, pathTiles));
    expect(sim.demands).toEqual({});
    expect(sim.activeTrips).toBe(0);
    expect(initial.agents).toEqual([]);
    expect(initial.demands.leftover?.pins).toBe(3);
    expect(
      sim.agents.some((agent) =>
        agent.path.some((coord) => coord.gx === 3 || coord.gx === 4)
      )
    ).toBe(true);
    for (const agent of sim.agents) {
      expect(Number.isFinite(agent.worldX)).toBe(true);
      expect(Number.isFinite(agent.worldY)).toBe(true);
      expect(Number.isFinite(agent.worldZ)).toBe(true);
      expect(agent.returning).toBe(false);
      expect(agent.cargo).toBe("none");
    }

    const started = sim.agents.map((agent) => ({
      id: agent.id,
      segmentT: agent.segmentT,
      worldX: agent.worldX,
    }));
    let moved = false;
    let walking = sim;
    for (let step = 0; step < 8; step += 1) {
      walking = stepVillageSim(walking, world, 0.25);
      for (const before of started) {
        const after = walking.agents.find((agent) => agent.id === before.id);
        if (!after) continue;
        if (
          after.segmentT !== before.segmentT ||
          after.worldX !== before.worldX
        ) {
          moved = true;
        }
      }
    }
    expect(moved).toBe(true);
    expect(walking.agents).toHaveLength(populationTarget(2, pathTiles));
    expect(walking.demands).toEqual({});
  });

  it("strolls scenic paths when the island has no cottages", () => {
    const world = lineWorld("sandbox", 18);
    const sim = stepVillageSim(createVillageSimState(), world, 0.25);
    expect(sim.agents).toHaveLength(populationTarget(0, 18));
    expect(
      sim.agents.every((agent) => agent.homeId.startsWith("scenic:"))
    ).toBe(true);
    expect(sim.agents.every((agent) => agent.path.length >= 2)).toBe(true);
  });

  it("caps the stroll at sixteen villagers", () => {
    const tiles: Record<string, VillageTile> = {};
    const buildings: Record<string, VillageBuilding> = {};
    for (let gx = 0; gx < 20; gx += 1) {
      for (let gz = 0; gz < 2; gz += 1) {
        tiles[tileKey(gx, gz)] = tile({ hasPath: true });
      }
    }
    for (let index = 0; index < 10; index += 1) {
      const id = `cottage-${index}`;
      buildings[id] = building(id, index, 0, "cottage", "ochre");
    }
    const world = makeWorld({ mode: "sandbox", tiles, buildings });
    const sim = stepVillageSim(createVillageSimState(), world, 0.25);
    expect(sim.agents).toHaveLength(16);
  });

  it("arches over a water bridge and slows gently in a crowd", () => {
    const tiles: Record<string, VillageTile> = {
      [tileKey(1, 1)]: tile({ terrain: "water", elevation: 0, hasPath: true }),
      [tileKey(2, 1)]: tile({ terrain: "water", elevation: 0, hasPath: true }),
      [tileKey(5, 5)]: tile({ hasPath: true, elevation: 1 }),
      [tileKey(6, 5)]: tile({ hasPath: true, elevation: 1 }),
    };
    const world = makeWorld({ mode: "sandbox", tiles });
    const bridge = agentOn("villager-7", coords([1, 1], [2, 1]), {
      segmentT: 0.5,
      speed: 0,
      homeId: "scenic:1,1",
      targetId: "stroll:2,1",
    });
    const meadow = agentOn("villager-8", coords([5, 5], [6, 5]), {
      segmentT: 0.5,
      speed: 0,
      color: "sage",
      homeId: "scenic:5,5",
      targetId: "stroll:6,5",
    });
    const posed = stepVillageSim(
      {
        ...createVillageSimState(),
        nextAgentSeq: 9,
        agents: [bridge, meadow],
      },
      world,
      0
    );
    const onBridge = posed.agents.find((agent) => agent.id === "villager-7");
    const onMeadow = posed.agents.find((agent) => agent.id === "villager-8");
    expect(onBridge?.worldY).toBeCloseTo(BRIDGE_ARCH, 5);
    expect(onMeadow?.worldY).toBeCloseTo(elevationToWorldY(1), 5);
    expect(onBridge?.heading).toBeCloseTo(Math.PI / 2, 5);
    const [x0] = gridToWorldXZ(1, 1);
    const [x1] = gridToWorldXZ(2, 1);
    expect(onBridge?.worldX).toBeCloseTo((x0 + x1) / 2, 5);
    expect(bridge.segmentT).toBe(0.5);

    const crowdWorld = lineWorld("sandbox", 2);
    const crowded = stepVillageSim(
      {
        ...createVillageSimState(),
        nextAgentSeq: 3,
        agents: [
          agentOn("villager-1", coords([0, 2], [1, 2])),
          agentOn("villager-2", coords([0, 2], [1, 2]), { bobPhase: 0.4 }),
        ],
      },
      crowdWorld,
      0.25
    );
    expect(crowded.bottlenecks).toEqual([
      { gx: 0, gz: 2, count: 2, isBridge: false, isGate: false },
    ]);
    expect(crowded.agents[0]?.segmentT).toBeCloseTo(1.05 * 0.25 * 0.8, 5);
    expect(crowded.tileTraffic["0,2"]).toBe(2);

    const alone = stepVillageSim(
      {
        ...createVillageSimState(),
        agents: [agentOn("villager-1", coords([0, 2], [1, 2]))],
      },
      crowdWorld,
      5
    );
    const solo = alone.agents.find((agent) => agent.id === "villager-1");
    expect(solo?.segmentT).toBeCloseTo(1.05 * 0.25, 5);
  });
});

describe("village flow simulation", () => {
  const flowTiles = (): Record<string, VillageTile> => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [2, 2],
      [4, 2],
    ]);
    paintPath(tiles, [[3, 2]], { terrain: "water", elevation: 0 });
    return tiles;
  };

  const flowWorld = (
    cottageColor: VillageColorId = "terracotta"
  ): VillageWorld =>
    makeWorld({
      mode: "flow",
      tiles: flowTiles(),
      buildings: {
        cottage: building("cottage", 1, 2, "cottage", cottageColor),
        market: building("market", 5, 2, "market", "terracotta"),
        mill: building("mill", 5, 4, "mill", "sage"),
      },
    });

  it("grows destination pins, dispatches a matching cottage, and serves the trip", () => {
    const world = flowWorld();
    let sim = createVillageSimState();
    let sawReturn = false;
    let sawDispatch = false;
    for (let step = 0; step < 80 && sim.servedCount < 1; step += 1) {
      sim = stepVillageSim(sim, world, 0.25);
      if (sim.agents.length > 0) sawDispatch = true;
      if (sim.agents.some((agent) => agent.returning)) sawReturn = true;
    }
    expect(sawDispatch).toBe(true);
    expect(sawReturn).toBe(true);
    expect(sim.servedCount).toBeGreaterThanOrEqual(1);
    expect(sim.demands.market?.maxPins).toBe(6);
    expect(sim.demands.market?.color).toBe("terracotta");
    expect(sim.demands.mill?.pins).toBeGreaterThan(0);
    expect(sim.activeTrips).toBe(sim.agents.length);
    expect(sim.agents.every((agent) => agent.color === "terracotta")).toBe(
      true
    );

    const delivered = sim.servedCount;
    let homeward = sim;
    for (let step = 0; step < 40; step += 1) {
      homeward = stepVillageSim(homeward, world, 0.25);
      if (homeward.servedCount > delivered) break;
    }
    expect(homeward.servedCount).toBeGreaterThanOrEqual(delivered);
  });

  const seededMarket = (): VillageSimState => ({
    ...createVillageSimState(),
    demands: {
      market: {
        buildingId: "market",
        color: "terracotta",
        pins: 6,
        maxPins: 6,
        spawnTimer: 5.5,
        congestionScore: 0,
      },
    },
  });

  const firstDelivery = (world: VillageWorld): VillageSimState => {
    let sim = seededMarket();
    for (let step = 0; step < 80 && sim.servedCount === 0; step += 1) {
      sim = stepVillageSim(sim, world, 0.25);
    }
    return sim;
  };

  it("lets a different-color cottage serve a market for one point", () => {
    const sim = firstDelivery(flowWorld("sage"));
    expect(sim.agents.length).toBeGreaterThan(0);
    expect(sim.servedCount).toBe(1);
    expect(sim.recentDeliveries).toHaveLength(1);
    expect(sim.recentDeliveries[0]).toMatchObject({
      gx: 5,
      gz: 2,
      color: "terracotta",
      points: 1,
      harmony: false,
      plaza: false,
      cargo: "coins",
    });
    expect(
      sim.agents.every(
        (agent) => agent.cargo === (agent.returning ? "none" : "coins")
      )
    ).toBe(true);
    expect(
      sim.agents.some((agent) => agent.returning && agent.cargo === "none")
    ).toBe(true);
    expect(sim.recentDeliveries[0]?.at).toBeCloseTo(sim.elapsed, 5);
    expect(sim.demands.mill).toBeDefined();
    expect(sim.agents.every((agent) => agent.targetId === "market")).toBe(
      true
    );
  });

  it("awards one point when the cottage matches the destination", () => {
    const sim = firstDelivery(flowWorld("terracotta"));
    expect(sim.servedCount).toBe(1);
    expect(sim.recentDeliveries[0]).toMatchObject({
      gx: 5,
      gz: 2,
      color: "terracotta",
      points: 1,
      harmony: false,
      plaza: false,
    });
  });

  it("does not send a household whose frontage tile holds flowers", () => {
    const world = flowWorld("terracotta");
    world.tiles[tileKey(1, 3)] = tile({ foliage: "flowers" });
    let sim = createVillageSimState();
    for (let step = 0; step < 80; step += 1) {
      sim = stepVillageSim(sim, world, 0.25);
    }
    expect(sim.agents).toEqual([]);
    expect(sim.servedCount).toBe(0);
  });

  it("keeps at most two villagers per cottage and waits out the cooldown", () => {
    const tiles: Record<string, VillageTile> = {};
    for (let gx = 1; gx <= 16; gx += 1) {
      tiles[tileKey(gx, 2)] = tile({ hasPath: true });
    }
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        cottage: building("cottage", 0, 2, "cottage"),
        market: building("market", 17, 2, "market"),
      },
    });
    let sim: VillageSimState = {
      ...createVillageSimState(),
      demands: {
        market: {
          buildingId: "market",
          color: "terracotta",
          pins: 6,
          maxPins: 6,
          spawnTimer: 5.5,
          congestionScore: 0,
        },
      },
    };
    const spawnedAt: number[] = [];
    const seen = new Set<string>();
    for (let step = 0; step < 12; step += 1) {
      sim = stepVillageSim(sim, world, 0.25);
      expect(sim.agents.length).toBeLessThanOrEqual(2);
      expect(sim.demands.market?.pins).toBeLessThanOrEqual(6);
      for (const agent of sim.agents) {
        if (seen.has(agent.id)) continue;
        seen.add(agent.id);
        spawnedAt.push(sim.elapsed);
      }
    }
    expect(spawnedAt.length).toBe(2);
    expect((spawnedAt[1] ?? 0) - (spawnedAt[0] ?? 0)).toBeGreaterThanOrEqual(
      1.2
    );
    expect(sim.agents).toHaveLength(2);
  });

  it("serves pins a little faster as completed trips accumulate, still capped at 6", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [[2, 2]]);
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        market: building("market", 2, 2, "market", "ochre"),
      },
    });
    const stepsUntilPin = (servedCount: number) => {
      let sim: VillageSimState = { ...createVillageSimState(), servedCount };
      let steps = 0;
      while (steps < 40 && (sim.demands.market?.pins ?? 0) === 0) {
        sim = stepVillageSim(sim, world, 0.25);
        steps += 1;
      }
      return steps;
    };
    expect(stepsUntilPin(0)).toBeGreaterThan(stepsUntilPin(40));

    let capped = createVillageSimState();
    for (let step = 0; step < 200; step += 1) {
      capped = stepVillageSim(capped, world, 0.25);
    }
    expect(capped.demands.market?.pins).toBe(6);
    expect(capped.servedCount).toBe(0);
  });

  const plazaWorld = (cottageColor: VillageColorId): VillageWorld => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [2, 2],
      [3, 2],
      [4, 1],
      [4, 2],
      [4, 3],
    ]);
    return makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        cottage: building("cottage", 1, 2, "cottage", cottageColor),
        market: building("market", 5, 2, "market", "terracotta"),
      },
    });
  };

  it("awards one point even when a destination opens onto a three-way path", () => {
    const matched = firstDelivery(plazaWorld("terracotta"));
    expect(matched.servedCount).toBe(1);
    expect(matched.recentDeliveries[0]).toMatchObject({
      points: 1,
      harmony: false,
      plaza: false,
      color: "terracotta",
      gx: 5,
      gz: 2,
    });

    const mismatched = firstDelivery(plazaWorld("sage"));
    expect(mismatched.servedCount).toBe(1);
    expect(mismatched.recentDeliveries[0]).toMatchObject({
      points: 1,
      harmony: false,
      plaza: false,
    });
  });

  it("keeps the base capacity when pines stand beside the cottage", () => {
    const tiles: Record<string, VillageTile> = {};
    for (let gx = 1; gx <= 16; gx += 1) {
      tiles[tileKey(gx, 2)] = tile({ hasPath: true });
    }
    tiles[tileKey(0, 1)] = tile({ foliage: "trees" });
    tiles[tileKey(0, 3)] = tile({ foliage: "trees" });
    const cottage = building("cottage", 0, 2, "cottage");
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        cottage,
        market: building("market", 17, 2, "market"),
      },
    });
    expect(getCottageCapacity(world, cottage)).toBe(2);

    const diagonalOnly = makeWorld({
      mode: "flow",
      tiles: {
        [tileKey(1, 1)]: tile({ foliage: "trees" }),
        [tileKey(1, 2)]: tile({ hasPath: true }),
      },
      buildings: { cottage },
    });
    expect(getCottageCapacity(diagonalOnly, cottage)).toBe(2);

    let sim: VillageSimState = {
      ...createVillageSimState(),
      demands: {
        market: {
          buildingId: "market",
          color: "terracotta",
          pins: 6,
          maxPins: 6,
          spawnTimer: 5.5,
          congestionScore: 0,
        },
      },
    };
    for (let step = 0; step < 12; step += 1) {
      sim = stepVillageSim(sim, world, 0.25);
      expect(sim.agents.length).toBeLessThanOrEqual(2);
    }
    expect(sim.agents).toHaveLength(2);
    expect(sim.agents.every((agent) => agent.homeId === "cottage")).toBe(true);
  });

  it("prefers a matching color when pins tie, and the fuller hub otherwise", () => {
    const tiles: Record<string, VillageTile> = {};
    for (let gx = 1; gx <= 12; gx += 1) {
      tiles[tileKey(gx, 2)] = tile({ hasPath: true });
    }
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        cottage: building("cottage", 0, 2, "cottage", "terracotta"),
        near: building("near", 3, 2, "market", "sage"),
        far: building("far", 12, 2, "market", "terracotta"),
      },
    });
    const demand = (
      buildingId: string,
      color: VillageColorId,
      pins: number
    ) => ({
      buildingId,
      color,
      pins,
      maxPins: 6,
      spawnTimer: 5.5,
      congestionScore: 0,
    });
    const dispatchedTo = (nearPins: number, farPins: number) => {
      const sim = stepVillageSim(
        {
          ...createVillageSimState(),
          demands: {
            near: demand("near", "sage", nearPins),
            far: demand("far", "terracotta", farPins),
          },
        },
        world,
        0.25
      );
      return sim.agents.map((agent) => agent.targetId);
    };
    expect(dispatchedTo(6, 6)).toEqual(["far"]);
    expect(dispatchedTo(6, 1)).toEqual(["near"]);
  });

  it("records a delivery pop and drops it after 1.8 seconds", () => {
    const quiet = makeWorld({ mode: "flow" });
    const event = (id: string, at: number): VillageDeliveryEvent => ({
      id,
      gx: 4,
      gz: 2,
      color: "ochre",
      points: 2,
      harmony: true,
      plaza: false,
      at,
    });
    const held = stepVillageSim(
      {
        ...createVillageSimState(),
        elapsed: 5,
        recentDeliveries: [
          event("keep", 5 - 1.8),
          event("drop", 5 - 1.8 - 0.01),
        ],
      },
      quiet,
      0
    );
    expect(held.elapsed).toBe(5);
    expect(held.recentDeliveries.map((entry) => entry.id)).toEqual(["keep"]);

    let aging = stepVillageSim(
      {
        ...createVillageSimState(),
        recentDeliveries: [event("old", 0)],
      },
      quiet,
      0.25
    );
    expect(aging.recentDeliveries.map((entry) => entry.id)).toEqual(["old"]);
    while (aging.elapsed <= 1.8) {
      aging = stepVillageSim(aging, quiet, 0.25);
    }
    expect(aging.recentDeliveries).toEqual([]);
    expect(createVillageSimState().recentDeliveries).toEqual([]);
  });
});

describe("village diagnostics", () => {
  it("describes linked cottages, the bridge, and served trips", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [1, 1],
      [2, 1],
      [2, 2],
      [4, 2],
      [5, 1],
      [6, 1],
      [5, 3],
      [6, 3],
      [1, 3],
      [2, 3],
    ]);
    paintPath(tiles, [[3, 2]], { terrain: "water", elevation: 0 });
    tiles[tileKey(0, 0)] = tile({ foliage: "trees" });
    tiles[tileKey(0, 1)] = tile({ foliage: "flowers" });
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        "cottage-a": building("cottage-a", 1, 1, "cottage", "terracotta"),
        "cottage-b": building("cottage-b", 1, 3, "cottage", "sage"),
        market: building("market", 6, 1, "market", "terracotta"),
        mill: building("mill", 6, 3, "mill", "sage"),
      },
    });
    const sim = createVillageSimState();
    sim.servedCount = 14;
    const diagnostics = inspectVillageDiagnostics(world, sim);
    expect(diagnostics).toMatchObject({
      buildingCount: 4,
      cottageCount: 2,
      destinationCount: 2,
      pathTileCount: 11,
      bridgeCount: 1,
      gateCount: 0,
      wallCount: 0,
      treeCount: 1,
      connectedDestinations: ["market", "mill"],
      disconnectedBuildings: [],
      servedCount: 14,
      activeAgents: 0,
      cottageCapacity: 4,
      pineBoostedCottages: 0,
      millBoostedCottages: 0,
      plazaDestinations: 0,
    });
    expect(diagnostics.summary).toBe(
      "2 cottages linked to 2 destinations via 1 bridge; 14 trips served, no bottlenecks."
    );
  });

  it("reports a disconnected destination and a gate link", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [[1, 1]]);
    tiles[tileKey(2, 1)] = tile({ hasWall: true, hasPath: true });
    paintPath(tiles, [[3, 1]]);
    tiles[tileKey(8, 8)] = tile({ foliage: "trees" });
    const linked = makeWorld({
      tiles,
      buildings: {
        cottage: building("cottage", 1, 1, "cottage", "harbor"),
        market: building("market", 3, 1, "market", "harbor"),
        tower: building("tower", 9, 9, "tower", "ochre"),
      },
    });
    const gateDiagnostics = inspectVillageDiagnostics(linked);
    expect(gateDiagnostics.gateCount).toBe(1);
    expect(gateDiagnostics.wallCount).toBe(1);
    expect(gateDiagnostics.disconnectedBuildings).toEqual([
      {
        id: "tower",
        kind: "tower",
        color: "ochre",
        gx: 9,
        gz: 9,
      },
    ]);
    expect(gateDiagnostics.summary).toBe(
      "1 cottage linked to 1 destination via 1 gate; 0 trips served, no bottlenecks; 1 building disconnected."
    );

    const split = makeWorld({
      tiles: {
        [tileKey(1, 1)]: tile({ hasPath: true }),
        [tileKey(4, 4)]: tile({
          terrain: "water",
          elevation: 0,
          hasPath: true,
        }),
      },
      buildings: {
        cottage: building("cottage", 1, 1, "cottage"),
        market: building("market", 8, 8, "market", "sage"),
      },
    });
    const splitDiagnostics = inspectVillageDiagnostics(split);
    expect(splitDiagnostics.connectedDestinations).toEqual([]);
    expect(splitDiagnostics.bridgeCount).toBe(1);
    expect(
      splitDiagnostics.disconnectedBuildings.map((entry) => entry.id)
    ).toEqual(["cottage", "market"]);
    expect(splitDiagnostics.summary).toContain("2 buildings disconnected");
    expect(splitDiagnostics.summary).toContain("no bottlenecks");
  });

  it("reports base cottage capacity, no mill auras, and plaza hubs", () => {
    const tiles: Record<string, VillageTile> = {};
    tiles[tileKey(0, 1)] = tile({ foliage: "trees" });
    paintPath(tiles, [
      [3, 2],
      [4, 1],
      [4, 2],
      [4, 3],
    ]);
    const pineCottage = building("pine", 0, 2, "cottage", "terracotta");
    const plainCottage = building("plain", 10, 10, "cottage", "sage");
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        pine: pineCottage,
        plain: plainCottage,
        mill: building("mill", 1, 2, "mill", "sage"),
        market: building("market", 5, 2, "market", "ochre"),
      },
    });
    const diagnostics = inspectVillageDiagnostics(world);
    expect(getCottageCapacity(world, pineCottage)).toBe(2);
    expect(getCottageCapacity(world, plainCottage)).toBe(2);
    expect(isNearWindmill(world, pineCottage.gx, pineCottage.gz)).toBe(false);
    expect(isNearWindmill(world, plainCottage.gx, plainCottage.gz)).toBe(false);
    expect(isNearWindmill(world, 4, 4)).toBe(false);
    expect(diagnostics).toMatchObject({
      cottageCapacity: 4,
      pineBoostedCottages: 0,
      millBoostedCottages: 0,
      plazaDestinations: 1,
    });
  });
});

describe("village movement speed", () => {
  it("walks at the same pace near a mill as anywhere else", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [10, 10],
      [11, 10],
      [12, 10],
      [13, 10],
    ]);
    const sentFromMill = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        "near-cottage": building("near-cottage", 0, 0, "cottage"),
        "far-cottage": building("far-cottage", 15, 15, "cottage", "sage"),
        mill: building("mill", 1, 1, "mill", "sage"),
        market: building("market", 18, 18, "market", "ochre"),
      },
    });
    expect(isNearWindmill(sentFromMill, 0, 0)).toBe(false);
    expect(isNearWindmill(sentFromMill, 2, 3)).toBe(false);
    expect(isNearWindmill(sentFromMill, 4, 1)).toBe(false);
    expect(isNearWindmill(sentFromMill, 10, 10)).toBe(false);

    const dispatched = stepVillageSim(
      {
        ...createVillageSimState(),
        nextAgentSeq: 3,
        agents: [
          agentOn("near", coords([10, 10], [11, 10]), {
            homeId: "near-cottage",
            targetId: "market",
            color: "terracotta",
          }),
          agentOn("far", coords([12, 10], [13, 10]), {
            homeId: "far-cottage",
            targetId: "market",
            color: "sage",
          }),
        ],
      },
      sentFromMill,
      0.25
    );
    expect(
      dispatched.agents.find((agent) => agent.id === "near")?.segmentT
    ).toBeCloseTo(1.05 * 0.25, 5);
    expect(
      dispatched.agents.find((agent) => agent.id === "far")?.segmentT
    ).toBeCloseTo(1.05 * 0.25, 5);

    const standingTiles: Record<string, VillageTile> = {};
    paintPath(standingTiles, [
      [0, 2],
      [1, 2],
      [8, 2],
      [9, 2],
    ]);
    const standing = makeWorld({
      mode: "sandbox",
      tiles: standingTiles,
      buildings: {
        mill: building("mill", 0, 3, "mill", "harbor"),
      },
    });
    const walked = stepVillageSim(
      {
        ...createVillageSimState(),
        nextAgentSeq: 3,
        agents: [
          agentOn("aura", coords([0, 2], [1, 2])),
          agentOn("clear", coords([8, 2], [9, 2]), { bobPhase: 0.2 }),
        ],
      },
      standing,
      0.25
    );
    expect(walked.agents.find((agent) => agent.id === "aura")?.segmentT).toBeCloseTo(
      1.05 * 0.25,
      5
    );
    expect(
      walked.agents.find((agent) => agent.id === "clear")?.segmentT
    ).toBeCloseTo(1.05 * 0.25, 5);
  });

  it("jams a crowded bridge harder than a crowded land path", () => {
    const bridgeWorld = makeWorld({
      mode: "sandbox",
      tiles: {
        [tileKey(0, 2)]: tile({
          terrain: "water",
          elevation: 0,
          hasPath: true,
        }),
        [tileKey(1, 2)]: tile({
          terrain: "water",
          elevation: 0,
          hasPath: true,
        }),
      },
    });
    const pair = [
      agentOn("villager-1", coords([0, 2], [1, 2])),
      agentOn("villager-2", coords([0, 2], [1, 2]), { bobPhase: 0.4 }),
    ];
    const onBridge = stepVillageSim(
      {
        ...createVillageSimState(),
        nextAgentSeq: 3,
        agents: pair,
      },
      bridgeWorld,
      0.25
    );
    expect(onBridge.bottlenecks).toEqual([
      { gx: 0, gz: 2, count: 2, isBridge: true, isGate: false },
    ]);
    expect(onBridge.agents[0]?.segmentT).toBeCloseTo(
      1.05 * 0.25 * BRIDGE_CROWD_SPEED_SCALE,
      5
    );

    const onPath = stepVillageSim(
      {
        ...createVillageSimState(),
        nextAgentSeq: 3,
        agents: pair,
      },
      lineWorld("sandbox", 2),
      0.25
    );
    expect(onPath.agents[0]?.segmentT).toBeCloseTo(1.05 * 0.25 * 0.8, 5);
    expect(onPath.bottlenecks[0]?.isBridge).toBe(false);
  });

  it("does not widen a second-story windmill aura or speed villagers", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [10, 10],
      [11, 10],
    ]);
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        cottage: building("cottage", 0, 0, "cottage"),
        mill: building("mill", 1, 1, "mill", "sage", 2),
      },
    });
    expect(isNearWindmill(world, 4, 1)).toBe(false);
    expect(isNearWindmill(world, 5, 1)).toBe(false);
    const walked = stepVillageSim(
      {
        ...createVillageSimState(),
        agents: [
          agentOn("near", coords([10, 10], [11, 10]), {
            homeId: "cottage",
            targetId: "mill",
            cargo: "coins",
          }),
        ],
      },
      world,
      0.25
    );
    expect(walked.agents[0]?.segmentT).toBeCloseTo(1.05 * 0.25, 5);
  });
});

describe("watchtower ammo and carried cargo", () => {
  const resupplyWorld = (linkMill: boolean): VillageWorld => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [2, 2],
      [3, 2],
      [4, 2],
    ]);
    const buildings: Record<string, VillageBuilding> = {
      cottage: building("cottage", 1, 2, "cottage", "terracotta"),
      tower: building("tower", 4, 3, "tower", "harbor"),
      mill: linkMill
        ? building("mill", 2, 1, "mill", "sage")
        : building("mill", 12, 12, "mill", "ochre"),
    };
    return makeWorld({ mode: "flow", tiles, buildings });
  };

  const untilAmmo = (world: VillageWorld, ammo: number) => {
    let sim = createVillageSimState();
    for (
      let step = 0;
      step < 40 && (sim.combat.towerAmmo.tower ?? 0) < ammo;
      step += 1
    ) {
      sim = stepVillageSim(sim, world, 0.25);
    }
    return sim;
  };

  it("starts a watchtower at 2/3 and reloads it from a connected windmill", () => {
    const world = resupplyWorld(true);
    const limits = getBuildingCombatLimits(world.buildings.tower!);
    expect(limits).toEqual({ maxHp: 5, ammoCap: 3 });
    const synced = syncVillageCombatState(world, createVillageCombatState());
    expect(synced.towerAmmo.tower).toBe(2);

    const first = stepVillageSim(createVillageSimState(), world, 0.25);
    expect(first.combat.towerAmmo.tower).toBe(2);
    const runner = first.agents.find((agent) => agent.cargo === "ammo");
    expect(runner).toMatchObject({
      homeId: "mill",
      targetId: "tower",
      returning: false,
      cargo: "ammo",
    });
    expect(runner?.speed).toBeCloseTo(1.05 * MILL_SPEED_MULTIPLIER, 5);
    expect(first.agents.some((agent) => agent.homeId === "cottage")).toBe(
      false
    );

    const reloaded = untilAmmo(world, 3);
    expect(reloaded.combat.towerAmmo.tower).toBe(3);
    expect(reloaded.recentDeliveries.find((event) => event.cargo === "ammo")).toMatchObject({
      points: 1,
      cargo: "ammo",
      gx: 4,
      gz: 3,
    });
    expect(
      reloaded.agents.some(
        (agent) =>
          agent.homeId === "mill" && agent.returning && agent.cargo === "none"
      )
    ).toBe(true);
  });

  it("falls back to a cottage when no windmill can reach the tower", () => {
    const world = resupplyWorld(false);
    const first = stepVillageSim(createVillageSimState(), world, 0.25);
    expect(first.combat.towerAmmo.tower).toBe(2);
    expect(first.agents).toHaveLength(1);
    expect(first.agents[0]).toMatchObject({
      homeId: "cottage",
      targetId: "tower",
      cargo: "ammo",
      returning: false,
    });
    expect(first.agents[0]?.speed).toBeCloseTo(1.05, 5);

    const reloaded = untilAmmo(world, 3);
    expect(reloaded.combat.towerAmmo.tower).toBe(3);
    expect(
      reloaded.recentDeliveries.some((event) => event.cargo === "ammo")
    ).toBe(true);
  });

  it("does not send a cottage runner while a windmill can reach but is cooling down", () => {
    const world = resupplyWorld(true);
    const held = stepVillageSim(
      {
        ...createVillageSimState(),
        dispatchReadyAt: { mill: 100 },
      },
      world,
      0.25
    );
    expect(held.agents.filter((agent) => agent.cargo === "ammo")).toHaveLength(
      0
    );
    expect(held.combat.towerAmmo.tower).toBe(2);
  });
});

describe("level 2 building upgrades", () => {
  it("keeps catalog capacity on second-story and pine-side cottages", () => {
    const tiles: Record<string, VillageTile> = {};
    tiles[tileKey(0, 1)] = tile({ foliage: "trees" });
    const plain = building("plain", 5, 5, "cottage", "sage", 2);
    const pine = building("pine", 0, 2, "cottage", "terracotta", 2);
    const world = makeWorld({
      tiles,
      buildings: { plain, pine },
    });
    expect(getCottageCapacity(world, plain)).toBe(2);
    expect(getCottageCapacity(world, pine)).toBe(2);
    expect(getCottageCapacity(world, { ...plain, floors: 1 })).toBe(2);
  });

  it("awards one point when the market has a second floor", () => {
    const tiles: Record<string, VillageTile> = {};
    paintPath(tiles, [
      [2, 2],
      [4, 2],
    ]);
    paintPath(tiles, [[3, 2]], { terrain: "water", elevation: 0 });
    const world = makeWorld({
      mode: "flow",
      tiles,
      buildings: {
        cottage: building("cottage", 1, 2, "cottage", "sage"),
        market: building("market", 5, 2, "market", "terracotta", 2),
      },
    });
    let sim: VillageSimState = {
      ...createVillageSimState(),
      demands: {
        market: {
          buildingId: "market",
          color: "terracotta",
          pins: 6,
          maxPins: 6,
          spawnTimer: 5.5,
          congestionScore: 0,
        },
      },
    };
    for (let step = 0; step < 80 && sim.servedCount === 0; step += 1) {
      sim = stepVillageSim(sim, world, 0.25);
    }
    expect(sim.servedCount).toBe(1);
    expect(sim.recentDeliveries[0]).toMatchObject({
      points: 1,
      harmony: false,
      plaza: false,
      cargo: "coins",
    });
  });

  it("charges less to raise a second story", () => {
    expect(getBuildingSpec("cottage").upgradeCost).toBe(4);
    expect(getBuildingSpec("market").upgradeCost).toBe(5);
    expect(getBuildingSpec("mill").upgradeCost).toBe(5);
    expect(getBuildingSpec("tower").upgradeCost).toBe(6);
  });

  it("gives a second-story watchtower a larger magazine and more health", () => {
    const tower = building("tower", 4, 3, "tower", "harbor", 2);
    expect(getBuildingCombatLimits(tower)).toEqual({ maxHp: 7, ammoCap: 5 });
    expect(getBuildingCombatLimits({ ...tower, floors: 1 })).toEqual({
      maxHp: 5,
      ammoCap: 3,
    });
    const world = makeWorld({
      mode: "flow",
      buildings: { tower },
    });
    expect(syncVillageCombatState(world).towerAmmo.tower).toBe(2);
    const kept = syncVillageCombatState(world, {
      ...createVillageCombatState(),
      towerAmmo: { tower: 3 },
    });
    expect(kept.towerAmmo.tower).toBe(3);
    const clamped = syncVillageCombatState(world, {
      ...createVillageCombatState(),
      towerAmmo: { tower: 9 },
    });
    expect(clamped.towerAmmo.tower).toBe(5);
    expect(stepVillageSim(createVillageSimState(), world, 0.25).combat.towerAmmo.tower).toBe(2);
  });
});

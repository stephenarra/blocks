import { describe, expect, it } from "vitest";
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
  color: VillageColorId = "terracotta"
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color,
  floors: 1,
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
  homeId: "scenic:0,0",
  targetId: "stroll:1,0",
  path,
  segmentIndex: 0,
  segmentT: 0,
  speed: 1.05,
  returning: false,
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

  it("does not dispatch a cottage whose color does not match the demand", () => {
    const world = flowWorld("sage");
    let sim = createVillageSimState();
    for (let step = 0; step < 40; step += 1) {
      sim = stepVillageSim(sim, world, 0.25);
    }
    expect(sim.agents).toEqual([]);
    expect(sim.servedCount).toBe(0);
    expect(sim.demands.market?.pins).toBeGreaterThan(0);
    expect(sim.demands.mill?.pins).toBeGreaterThan(0);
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
});

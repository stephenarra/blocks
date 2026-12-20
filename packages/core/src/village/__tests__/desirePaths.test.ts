import { describe, expect, it } from "vitest";
import {
  FRESH_MEADOW_SPEED_SCALE,
  WORN_MEADOW_SPEED_SCALE,
  advanceAgent,
  bestEntryPath,
  buildVillagePathGraph,
  createVillageSimState,
  findVillagePath,
  stepVillageSim,
  type VillageAgent,
} from "../simulation";
import {
  getTileAt,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageMode,
  type VillageTile,
  type VillageWorld,
} from "../schema";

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
  kind: VillageBuilding["kind"]
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color: "terracotta",
  floors: 1,
  roofStyle: "gable",
  rotation: 0,
});

const meadowWorld = ({
  mode = "flow",
  paint,
  buildings = {},
}: {
  mode?: VillageMode;
  paint?: Array<[number, number, Partial<VillageTile>]>;
  buildings?: Record<string, VillageBuilding>;
} = {}): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < 20; gz += 1) {
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  for (const [gx, gz, overrides] of paint ?? []) {
    tiles[tileKey(gx, gz)] = tile(overrides);
  }
  return {
    version: 1,
    width: 20,
    height: 20,
    seed: 7,
    timeOfDay: "day",
    mode,
    tiles,
    buildings,
  };
};

const coords = (...cells: Array<[number, number]>): GridCoord[] =>
  cells.map(([gx, gz]) => ({ gx, gz }));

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

describe("desire paths and organic meadow walking", () => {
  it("paths across open meadow between buildings without cobble roads", () => {
    const world = meadowWorld({
      buildings: {
        cottage: building("cottage", 3, 5, "cottage"),
        market: building("market", 10, 5, "market"),
      },
    });
    const graph = buildVillagePathGraph(world);
    expect(graph.unpaved.size).toBeGreaterThan(0);

    const path = bestEntryPath(graph, "cottage", "market");
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(1);
    for (const coord of path!) {
      expect(getTileAt(world, coord.gx, coord.gz).hasPath).toBe(false);
    }
  });

  it("prefers a cobble detour over walking straight across open meadow", () => {
    const paint: Array<[number, number, Partial<VillageTile>]> = [];
    for (let gx = 2; gx <= 8; gx += 1) {
      paint.push([gx, 4, { hasPath: true }]);
    }
    paint.push([2, 5, { hasPath: true }], [8, 5, { hasPath: true }]);
    const world = meadowWorld({ paint });
    const graph = buildVillagePathGraph(world);

    const path = findVillagePath(graph, { gx: 2, gz: 5 }, { gx: 8, gz: 5 });
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(2);
    expect(path![0]).toEqual({ gx: 2, gz: 5 });
    expect(path![path!.length - 1]).toEqual({ gx: 8, gz: 5 });
    expect(
      path!.every((coord) => getTileAt(world, coord.gx, coord.gz).hasPath)
    ).toBe(true);
    expect(path!.some((coord) => coord.gx === 5 && coord.gz === 5)).toBe(false);
  });

  it("wears unpaved meadow under foot traffic and heals when unused", () => {
    const world = meadowWorld({
      buildings: {
        cottage: building("cottage", 1, 3, "cottage"),
        market: building("market", 8, 3, "market"),
      },
    });
    const path = coords([2, 2], [3, 2], [4, 2]);
    const sim = stepVillageSim(
      {
        ...createVillageSimState(),
        agents: [
          agentOn("walker", path, {
            homeId: "cottage",
            targetId: "market",
            cargo: "none",
          }),
        ],
      },
      world,
      0.25
    );
    const key = tileKey(2, 2);
    expect(sim.tileTraffic[key]).toBe(1);
    const worn = sim.tileWear[key];
    expect(worn).toBeGreaterThan(0);
    expect(worn).toBeLessThanOrEqual(1);

    const decayed = stepVillageSim({ ...sim, agents: [] }, world, 0.25);
    expect(decayed.tileWear[key]).toBeGreaterThan(0);
    expect(decayed.tileWear[key]!).toBeLessThan(worn);

    let healed = decayed;
    for (let step = 0; step < 80 && healed.tileWear[key] !== undefined; step += 1) {
      healed = stepVillageSim({ ...healed, agents: [] }, world, 0.25);
    }
    expect(healed.tileWear[key]).toBeUndefined();
  });

  it("walks slower on fresh and worn meadow than on cobble path", () => {
    const meadow = meadowWorld();
    const cobble = meadowWorld({ paint: [[2, 2, { hasPath: true }]] });
    const path = coords([2, 2], [3, 2]);
    const agent = agentOn("walker", path);

    const onCobble = advanceAgent(agent, 0.5, {}, cobble);
    const onGrass = advanceAgent(agent, 0.5, {}, meadow);
    const onWorn = advanceAgent(agent, 0.5, {}, meadow, { [tileKey(2, 2)]: 1 });
    const onFresh = advanceAgent(agent, 0.5, {}, meadow, {
      [tileKey(2, 2)]: 0,
    });

    expect(onCobble.segmentT).toBeCloseTo(1.05 * 0.5, 5);
    expect(onGrass.segmentT).toBeCloseTo(
      1.05 * 0.5 * FRESH_MEADOW_SPEED_SCALE,
      5
    );
    expect(onFresh.segmentT).toBeCloseTo(onGrass.segmentT, 5);
    expect(onWorn.segmentT).toBeCloseTo(
      1.05 * 0.5 * WORN_MEADOW_SPEED_SCALE,
      5
    );
    expect(onGrass.segmentT).toBeLessThan(onCobble.segmentT);
    expect(onWorn.segmentT).toBeGreaterThan(onGrass.segmentT);
    expect(onWorn.segmentT).toBeLessThan(onCobble.segmentT);
  });
});

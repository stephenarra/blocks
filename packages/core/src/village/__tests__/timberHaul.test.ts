import { beforeEach, describe, expect, it, vi } from "vitest";
import { describeCritterDuty, describeCritterRole } from "../critterIdentity";
import { isTimberAgent, TIMBER_MIN_PICKUP_SECONDS } from "../timberHaul";
import {
  getTileAt,
  tileKey,
  type GridCoord,
  type TimberSite as TestSite,
  type VillageBuilding,
  type VillageTile,
  type VillageWorld,
} from "../schema";
import {
  buildVillagePathGraph,
  createVillageSimState,
  stepVillageSim,
  type VillageSimState,
} from "../simulation";

vi.mock("../timber", async (importOriginal) => ({
  ...await importOriginal<typeof import("../timber")>(),
  timberRoute: vi.fn(),
}));
import { timberRoute } from "../timber";

const routeMock = vi.mocked(timberRoute);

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

const haulWorld = (sites: TestSite[]): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < 20; gz += 1) {
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  for (let gx = 2; gx <= 12; gx += 1) {
    tiles[tileKey(gx, 11)] = tile({ hasPath: true });
  }
  // A reserved tree beside the lane for each source in the fixtures.
  tiles[tileKey(4, 10)] = tile({ foliage: "trees" });
  for (const site of sites) {
    if (site.source) {
      tiles[tileKey(site.source.gx, site.source.gz)] = tile({
        foliage: "trees",
      });
    }
  }
  return {
    version: 1,
    width: 20,
    height: 20,
    seed: 7,
    timeOfDay: "day",
    mode: "flow",
    tiles,
    buildings: {
      town_center: building("town_center", 2, 10, "town_center"),
      market: building("market", 10, 10, "market"),
    },
    timberSites: sites,
  };
};

const sitesOf = (world: VillageWorld): TestSite[] =>
  world.timberSites ?? [];

const laneBetween = (
  world: VillageWorld,
  graph: ReturnType<typeof buildVillagePathGraph>,
  source: GridCoord,
  site: TestSite
): GridCoord[] | null => {
  if (!source) return null;
  const startX = source.gx;
  const endX = site.gx;
  const step = endX >= startX ? 1 : -1;
  const lane: GridCoord[] = [];
  for (let gx = startX; gx !== endX + step; gx += step) {
    const cell = { gx, gz: 11 };
    if (!graph.nodes.has(tileKey(cell.gx, cell.gz))) return null;
    lane.push(cell);
  }
  if (lane.length < 2) return null;
  return lane;
};

let routes = new Map<string, { source: GridCoord; path: GridCoord[] } | null>();

beforeEach(() => {
  routes = new Map();
  routeMock.mockReset();
  routeMock.mockImplementation((world, site) => {
    const testSite = site as TestSite;
    if (routes.has(testSite.id)) return routes.get(testSite.id) ?? null;
    const source = testSite.source;
    if (!source) return null;
    if (getTileAt(world, source.gx, source.gz).foliage !== "trees") return null;
    const graph = buildVillagePathGraph(world);
    const lane = laneBetween(world, graph, source, testSite);
    if (!lane) return null;
    return { source, path: lane };
  });
});

const step = (
  sim: VillageSimState,
  world: VillageWorld,
  graph = buildVillagePathGraph(world),
  festival = true
) => stepVillageSim(sim, world, 0.1, graph, festival, 15);

describe("local daylight timber hauling", () => {
  it("walks the first routable site with one visible dedicated hauler and a single arrival tick", () => {
    const blocked: TestSite = {
      gx: 7,
      gz: 10,
      id: "site-blocked",
      kind: "cottage",
      source: null,
    };
    const first: TestSite = {
      gx: 8,
      gz: 10,
      id: "site-a",
      kind: "cottage",
      source: { gx: 4, gz: 10 },
    };
    const second: TestSite = {
      gx: 9,
      gz: 10,
      id: "site-b",
      kind: "market",
      source: { gx: 4, gz: 10 },
    };
    const world = haulWorld([blocked, first, second]);
    let sim = createVillageSimState();
    sim = step(sim, world);

    const haulers = sim.agents.filter(isTimberAgent);
    expect(haulers).toHaveLength(1);
    const hauler = haulers[0]!;
    expect(hauler.timberSiteId).toBe(first.id);
    expect(hauler.path[0]).toEqual({ gx: 4, gz: 10 });
    expect(hauler.path.some((cell) => cell.gx === 4 && cell.gz === 11)).toBe(true);
    expect(describeCritterRole(hauler)).toBe("Timber hauler");
    expect(describeCritterDuty(hauler)).toContain("timber");
    expect(sim.timberArrival).toBeUndefined();
    expect("timberArrival" in sim).toBe(false);

    let arrivalTick = -1;
    let arrivals = 0;
    const firstWorldZ = hauler.worldZ;
    for (let index = 0; index < 200 && arrivalTick < 0; index += 1) {
      const before = sim;
      sim = step(sim, world);
      const active = sim.agents.filter(isTimberAgent);
      expect(active.length).toBeLessThanOrEqual(1);
      if (sim.timberArrival) {
        arrivals += 1;
        arrivalTick = index;
        expect(sim.timberArrival).toEqual({
          siteId: first.id,
          source: { gx: 4, gz: 10 },
        });
        expect(active).toHaveLength(0);
        expect(sim.elapsed).toBeGreaterThan(before.elapsed);
        world.timberSites = sitesOf(world).filter((s) => s.id !== first.id);
        world.tiles[tileKey(4, 10)] = tile({ foliage: "none" });
      } else if (index === 0) {
        expect(sim.agents.some(isTimberAgent)).toBe(true);
        expect(active[0]!.worldZ).not.toBe(firstWorldZ);
      }
    }
    expect(arrivalTick).toBeGreaterThan(0);
    expect(arrivals).toBe(1);
    for (let index = 0; index < 30; index += 1) {
      sim = step(sim, world);
      expect(sim.timberArrival).toBeUndefined();
      expect(sim.agents.some(isTimberAgent)).toBe(false);
    }
    expect(sitesOf(world).map((site) => site.id)).toEqual(["site-blocked", "site-b"]);
  });

  it("keeps a very short pickup visible for the minimum duration", () => {
    const site: TestSite = {
      gx: 5,
      gz: 10,
      id: "short",
      kind: "cottage",
      source: { gx: 4, gz: 10 },
    };
    const world = haulWorld([site]);
    routes.set("short", {
      source: { gx: 4, gz: 10 },
      path: [{ gx: 4, gz: 10 }],
    });
    let sim = createVillageSimState();
    const startedAt = 0;
    let arrivedAt: number | undefined;
    for (let index = 0; index < 40; index += 1) {
      sim = step(sim, world);
      if (index === 4) {
        expect(sim.agents.some(isTimberAgent)).toBe(true);
        expect(sim.timberArrival).toBeUndefined();
      }
      if (sim.timberArrival) {
        arrivedAt = sim.elapsed;
        break;
      }
    }
    expect(arrivedAt).toBeDefined();
    expect((arrivedAt ?? 0) - startedAt).toBeGreaterThanOrEqual(
      TIMBER_MIN_PICKUP_SECONDS
    );
  });

  it("interrupts an edited timber route without teleporting and recovers once lanes return", () => {
    const site: TestSite = {
      gx: 8,
      gz: 10,
      id: "recover",
      kind: "cottage",
      source: { gx: 4, gz: 10 },
    };
    const world = haulWorld([site]);
    let sim = createVillageSimState();
    sim = step(sim, world);
    expect(sim.agents.filter(isTimberAgent)).toHaveLength(1);

    for (let index = 0; index < 8; index += 1) {
      sim = step(sim, world);
      expect(sim.timberArrival).toBeUndefined();
    }
    const beforeBreak = sim.agents.find(isTimberAgent)!;
    expect(beforeBreak.segmentIndex + beforeBreak.segmentT).toBeGreaterThan(0);

    world.tiles[tileKey(6, 11)] = tile({ terrain: "water", elevation: 0 });
    sim = step(sim, world);
    expect(sim.agents.some(isTimberAgent)).toBe(false);
    expect(sim.timberArrival).toBeUndefined();
    for (let index = 0; index < 20; index += 1) {
      sim = step(sim, world);
      expect(sim.agents.some(isTimberAgent)).toBe(false);
      expect(sim.timberArrival).toBeUndefined();
    }

    world.tiles[tileKey(6, 11)] = tile({ hasPath: true });
    sim = step(sim, world);
    const recovered = sim.agents.find(isTimberAgent);
    expect(recovered).toBeDefined();
    expect(recovered!.path[0]).toEqual({ gx: 4, gz: 10 });
    expect(recovered!.segmentIndex).toBe(0);
    expect(recovered!.worldZ).not.toBe(beforeBreak.worldZ);

    let arrivalCount = 0;
    for (let index = 0; index < 200 && arrivalCount === 0; index += 1) {
      world.timberSites = sitesOf(world);
      sim = step(sim, world);
      if (sim.timberArrival) {
        arrivalCount += 1;
        expect(sim.timberArrival.siteId).toBe(site.id);
        expect(sim.timberArrival.source).toEqual({ gx: 4, gz: 10 });
        world.timberSites = sitesOf(world).filter((entry) => entry.id !== site.id);
        world.tiles[tileKey(4, 10)] = tile({ foliage: "none" });
      }
    }
    expect(arrivalCount).toBe(1);
    for (let index = 0; index < 20; index += 1) {
      sim = step(sim, world);
      expect(sim.timberArrival).toBeUndefined();
    }
  });

  it("drops a haul if the reserved tree disappears before arrival", () => {
    const site: TestSite = {
      gx: 8,
      gz: 10,
      id: "tree-edit",
      kind: "cottage",
      source: { gx: 4, gz: 10 },
    };
    const world = haulWorld([site]);
    let sim = createVillageSimState();
    sim = step(sim, world);
    expect(sim.agents.filter(isTimberAgent)).toHaveLength(1);
    world.tiles[tileKey(4, 10)] = tile({ foliage: "none" });
    sim = step(sim, world);
    expect(sim.agents.some(isTimberAgent)).toBe(false);
    expect(sim.timberArrival).toBeUndefined();
  });

  it("leaves shared rooms and sandbox without timber haulers", () => {
    const site: TestSite = {
      gx: 8,
      gz: 10,
      id: "shared",
      kind: "cottage",
      source: { gx: 4, gz: 10 },
    };
    const world = haulWorld([site]);
    let shared = createVillageSimState();
    shared = step(shared, world, buildVillagePathGraph(world), false);
    expect(shared.agents.some(isTimberAgent)).toBe(false);
    expect(shared.timberArrival).toBeUndefined();

    const sandbox = { ...world, mode: "sandbox" as const };
    let box = createVillageSimState();
    box = step(box, sandbox, buildVillagePathGraph(sandbox), true);
    expect(box.agents.some(isTimberAgent)).toBe(false);
    expect(box.timberArrival).toBeUndefined();
  });
});

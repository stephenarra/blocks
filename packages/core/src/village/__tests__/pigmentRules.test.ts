import { describe, expect, it } from "vitest";
import {
  BADGER_SHORT_WALK,
  PIGMENT_BLEED_RADIUS,
  PIGMENT_HEX,
  PIGMENT_NAMES,
  PIGMENT_SATURATION,
  evaluateCastPigmentStates,
  getTileAt,
  tileKey,
  willowPool,
  type VillageBuilding,
  type VillageColorId,
  type VillageTile,
  type VillageWorld,
} from "../../index";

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

interface WorldOptions {
  paths?: Array<[number, number]>;
  water?: Array<[number, number]>;
  flowers?: Array<[number, number]>;
  trees?: Array<[number, number]>;
  walls?: Array<[number, number]>;
  low?: Array<[number, number]>;
}

const meadowWorld = (
  buildings: Record<string, VillageBuilding>,
  options: WorldOptions = {}
): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < 20; gz += 1) {
    for (let gx = 0; gx < 20; gx += 1) {
      tiles[tileKey(gx, gz)] = tile();
    }
  }
  for (const [gx, gz] of options.paths ?? []) {
    tiles[tileKey(gx, gz)] = tile({ hasPath: true });
  }
  for (const [gx, gz] of options.water ?? []) {
    tiles[tileKey(gx, gz)] = tile({ terrain: "water", elevation: 0 });
  }
  for (const [gx, gz] of options.flowers ?? []) {
    tiles[tileKey(gx, gz)] = tile({ foliage: "flowers" });
  }
  for (const [gx, gz] of options.trees ?? []) {
    tiles[tileKey(gx, gz)] = tile({ foliage: "trees" });
  }
  for (const [gx, gz] of options.walls ?? []) {
    tiles[tileKey(gx, gz)] = tile({ hasWall: true });
  }
  for (const [gx, gz] of options.low ?? []) {
    tiles[tileKey(gx, gz)] = tile({ elevation: 0 });
  }
  return {
    version: 1,
    width: 20,
    height: 20,
    seed: 11,
    timeOfDay: "day",
    mode: "flow",
    tiles,
    buildings,
  };
};

const withAddedBuildings = (
  world: VillageWorld,
  ...added: VillageBuilding[]
): VillageWorld => ({
  ...world,
  buildings: {
    ...world.buildings,
    ...Object.fromEntries(added.map((item) => [item.id, item])),
  },
});

const withWall = (world: VillageWorld, gx: number, gz: number): VillageWorld => {
  const existing = getTileAt(world, gx, gz);
  return {
    ...world,
    tiles: {
      ...world.tiles,
      [tileKey(gx, gz)]: { ...existing, hasWall: true, hasPath: false },
    },
  };
};

const verticalBrook = (gx: number): Array<[number, number]> =>
  Array.from({ length: 20 }, (_, gz) => [gx, gz] as [number, number]);

/**
 * Lay a contiguous path (bridging water where crossed) from a hall neighbor to
 * a target bank tile so the path graph's real crossing check is exercised.
 */
const drawPathFromHallTo = (
  world: VillageWorld,
  hall: VillageBuilding,
  target: { gx: number; gz: number }
): VillageWorld => {
  const blocked = new Set(
    Object.values(world.buildings).map((entry) => tileKey(entry.gx, entry.gz))
  );
  const offsets: Array<[number, number]> = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  const parent = new Map<string, string | null>();
  const queue: Array<{ gx: number; gz: number }> = [];
  for (const [dx, dz] of offsets) {
    const gx = hall.gx + dx;
    const gz = hall.gz + dz;
    if (gx < 0 || gz < 0 || gx >= world.width || gz >= world.height) continue;
    if (blocked.has(tileKey(gx, gz))) continue;
    const key = tileKey(gx, gz);
    if (parent.has(key)) continue;
    parent.set(key, null);
    queue.push({ gx, gz });
  }
  let cursor: string | null = null;
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    const key = tileKey(current.gx, current.gz);
    if (current.gx === target.gx && current.gz === target.gz) {
      cursor = key;
      break;
    }
    for (const [dx, dz] of offsets) {
      const nx = current.gx + dx;
      const nz = current.gz + dz;
      if (nx < 0 || nz < 0 || nx >= world.width || nz >= world.height) continue;
      const nextKey = tileKey(nx, nz);
      if (blocked.has(nextKey) || parent.has(nextKey)) continue;
      parent.set(nextKey, key);
      queue.push({ gx: nx, gz: nz });
    }
  }
  if (!cursor) throw new Error("No path from hall to target");
  const tiles = { ...world.tiles };
  while (cursor) {
    const [gx, gz] = cursor.split(",").map(Number) as [number, number];
    const existing = getTileAt(world, gx, gz);
    tiles[cursor] = { ...existing, hasPath: true };
    cursor = parent.get(cursor) ?? null;
  }
  return { ...world, tiles };
};

describe("cast pigment metadata", () => {
  it("maps each cast member's signature pigment, saturation and bleed reach", () => {
    const base = meadowWorld({
      town_center: building("town_center", 7, 10, "town_center"),
    });
    assertPigmentShape(base);
    const states = evaluateCastPigmentStates(base);
    expect(Object.keys(states).sort()).toEqual([
      "badger",
      "hedgehog",
      "otter",
      "rabbit",
    ]);
    expect(states.rabbit).toMatchObject({
      personId: "rabbit",
      pigment: "madder",
      pigmentHex: PIGMENT_HEX.rabbit,
      superstition: { id: "dry-table" },
    });
    expect(states.hedgehog).toMatchObject({
      personId: "hedgehog",
      pigment: "ochre",
      pigmentHex: PIGMENT_HEX.hedgehog,
      superstition: { id: "sheltered-seedling" },
    });
    expect(states.otter).toMatchObject({
      personId: "otter",
      pigment: "indigo",
      pigmentHex: PIGMENT_HEX.otter,
      superstition: { id: "open-water-sight" },
    });
    expect(states.badger).toMatchObject({
      personId: "badger",
      pigment: "umber",
      pigmentHex: PIGMENT_HEX.badger,
      superstition: { id: "dry-stone-plumb" },
    });
    expect(PIGMENT_NAMES.rabbit).toBe("madder");
    expect(states.rabbit.superstition.reason).toContain("Finch");
    expect(states.hedgehog.superstition.reason).toContain("Milo");
    expect(states.otter.superstition.reason).toContain("Rook");
    expect(states.badger.superstition.reason).toContain("Oren");
    for (const state of Object.values(states)) {
      expect(state.superstition.reason).not.toMatch(
        /Gideon|Mina|Bramble|Corbin|Alden|Tamsin|Rocco/i
      );
    }
    expect(evaluateCastPigmentStates(base)).toEqual(states);
  });
});

const assertPigmentShape = (world: VillageWorld) => {
  const states = evaluateCastPigmentStates(world);
  for (const state of Object.values(states)) {
    expect(["crisp", "damp", "washed"]).toContain(state.state);
    expect(state.saturation).toBe(PIGMENT_SATURATION[state.state]);
    expect(state.bleedRadius).toBe(PIGMENT_BLEED_RADIUS[state.state]);
    expect(state.saturation).toBeGreaterThanOrEqual(0);
    expect(state.saturation).toBeLessThanOrEqual(1);
    expect(state.bleedRadius).toBeGreaterThanOrEqual(0);
    expect(state.bleedRadius).toBeLessThanOrEqual(1);
    if (state.state === "crisp") expect(state.bleedRadius).toBe(0);
    else expect(state.bleedRadius).toBeGreaterThan(0);
    expect(state.superstition.id).toBeTruthy();
    expect(state.superstition.reason.length).toBeGreaterThan(0);
  }
};

describe("Finch — Hearth Table (madder)", () => {
  const breadBuildings = {
    town_center: building("town_center", 7, 10, "town_center"),
    market: building("market", 10, 10, "market"),
    mill: building("mill", 10, 12, "mill"),
  };

  it("stays crisp when the hall is fed and its lane is dry", () => {
    const world = meadowWorld(breadBuildings);
    const states = evaluateCastPigmentStates(world);
    expect(states.rabbit.state).toBe("crisp");
    expect(states.rabbit.saturation).toBe(1);
    expect(states.rabbit.bleedRadius).toBe(0);
    expect(states.rabbit.superstition.reason).toContain("dry hall");
    assertPigmentShape(world);
  });

  it("washes when the hall is hungry with no connected bread lane or fish crossing", () => {
    const hallOnly = meadowWorld({
      town_center: building("town_center", 7, 10, "town_center"),
    });
    expect(evaluateCastPigmentStates(hallOnly).rabbit.state).toBe("washed");

    const split = meadowWorld(
      {
        town_center: building("town_center", 5, 10, "town_center"),
        market: building("market", 12, 10, "market"),
        mill: building("mill", 12, 12, "mill"),
      },
      { water: verticalBrook(10) }
    );
    const washed = evaluateCastPigmentStates(split).rabbit;
    expect(washed.state).toBe("washed");
    expect(washed.saturation).toBe(PIGMENT_SATURATION.washed);
    expect(washed.bleedRadius).toBe(PIGMENT_BLEED_RADIUS.washed);
    expect(washed.superstition.reason).toContain("unconnected hall");
  });

  it("turns damp when water crowds the hall lane", () => {
    const world = meadowWorld(breadBuildings, { water: [[8, 10]] });
    const damp = evaluateCastPigmentStates(world).rabbit;
    expect(damp.state).toBe("damp");
    expect(damp.saturation).toBe(PIGMENT_SATURATION.damp);
    expect(damp.bleedRadius).toBe(PIGMENT_BLEED_RADIUS.damp);
    expect(damp.superstition.reason).toContain("water");
  });

  it("turns crisp when a fish path beside the willow pool reaches the hall", () => {
    const base = meadowWorld(
      {
        town_center: building("town_center", 5, 10, "town_center"),
      },
      { water: verticalBrook(10) }
    );
    const site = willowPool(base)!;
    const world = drawPathFromHallTo(
      base,
      base.buildings["town_center"]!,
      { gx: site.bankGx, gz: site.bankGz }
    );
    const rabbit = evaluateCastPigmentStates(world).rabbit;
    expect(rabbit.state).toBe("crisp");
    expect(rabbit.superstition.reason).toContain("fed lane");
  });
});

describe("Milo — Sheltered Doorstep (ochre)", () => {
  const hall = building("town_center", 6, 10, "town_center");

  it("stays crisp by a sheltered cottage door with a sunny flower bed", () => {
    const world = meadowWorld(
      {
        town_center: hall,
        cottage: building("cottage", 10, 10, "cottage"),
      },
      { trees: [[9, 9]], flowers: [[11, 10]] }
    );
    const crisp = evaluateCastPigmentStates(world).hedgehog;
    expect(crisp.state).toBe("crisp");
    expect(crisp.saturation).toBe(1);
    expect(crisp.bleedRadius).toBe(0);
    expect(crisp.superstition.reason).toContain("sheltered");
    assertPigmentShape(world);
  });

  it("counts the hall lee as shelter beside a sunny bed", () => {
    const world = meadowWorld(
      {
        town_center: building("town_center", 9, 10, "town_center"),
        cottage: building("cottage", 10, 10, "cottage"),
      },
      { flowers: [[11, 10]] }
    );
    expect(evaluateCastPigmentStates(world).hedgehog.state).toBe("crisp");
  });

  it("turns damp in an exposed yard or without a sunny flower bed", () => {
    const exposed = meadowWorld({
      town_center: hall,
      cottage: building("cottage", 10, 10, "cottage"),
    });
    const damp = evaluateCastPigmentStates(exposed).hedgehog;
    expect(damp.state).toBe("damp");
    expect(damp.saturation).toBe(PIGMENT_SATURATION.damp);
    expect(damp.bleedRadius).toBe(PIGMENT_BLEED_RADIUS.damp);
    expect(damp.superstition.reason).toContain("exposed");

    const noFlower = meadowWorld(
      {
        town_center: hall,
        cottage: building("cottage", 10, 10, "cottage"),
      },
      { trees: [[9, 9]] }
    );
    const shaded = evaluateCastPigmentStates(noFlower).hedgehog;
    expect(shaded.state).toBe("damp");
    expect(shaded.superstition.reason).toContain("flower bed");

    const shadedFlower = meadowWorld(
      {
        town_center: hall,
        cottage: building("cottage", 10, 10, "cottage"),
      },
      { trees: [[9, 9], [11, 9], [11, 11]], flowers: [[11, 10]] }
    );
    expect(evaluateCastPigmentStates(shadedFlower).hedgehog.state).toBe("damp");
  });

  it("washes when there is no cottage or the door is cut off from the hall", () => {
    const homeless = meadowWorld({ town_center: hall });
    expect(evaluateCastPigmentStates(homeless).hedgehog.state).toBe("washed");

    const unreached = meadowWorld(
      {
        town_center: building("town_center", 5, 10, "town_center"),
        cottage: building("cottage", 12, 10, "cottage"),
      },
      { water: verticalBrook(10), trees: [[11, 9]], flowers: [[13, 10]] }
    );
    const washed = evaluateCastPigmentStates(unreached).hedgehog;
    expect(washed.state).toBe("washed");
    expect(washed.superstition.reason).toContain("cut off");
  });
});

describe("Rook — Reflection-Watcher (indigo)", () => {
  const buildBrookWorld = (extraBuildings: VillageBuilding[] = []) => {
    const base = meadowWorld(
      {
        town_center: building("town_center", 5, 10, "town_center"),
      },
      { water: verticalBrook(10) }
    );
    const site = willowPool(base)!;
    expect(site).not.toBeNull();
    const withExtras = withAddedBuildings(base, ...extraBuildings);
    const world = drawPathFromHallTo(
      withExtras,
      withExtras.buildings["town_center"]!,
      { gx: site.bankGx, gz: site.bankGz }
    );
    return { world, site };
  };

  it("stays crisp beside open water with an unobstructed bank and crossing", () => {
    const { world } = buildBrookWorld();
    const crisp = evaluateCastPigmentStates(world).otter;
    expect(crisp.state).toBe("crisp");
    expect(crisp.saturation).toBe(1);
    expect(crisp.bleedRadius).toBe(0);
    expect(crisp.superstition.reason).toContain("unobstructed crossing");
    assertPigmentShape(world);
  });

  it("washes when cut off from the hall across an unbridged river", () => {
    const world = meadowWorld(
      {
        town_center: building("town_center", 5, 10, "town_center"),
      },
      { water: verticalBrook(10) }
    );
    const washed = evaluateCastPigmentStates(world).otter;
    expect(washed.state).toBe("washed");
    expect(washed.saturation).toBe(PIGMENT_SATURATION.washed);
    expect(washed.bleedRadius).toBe(PIGMENT_BLEED_RADIUS.washed);
    expect(washed.superstition.reason).toContain("unbridged river");
  });

  it("turns damp when a wall pinch the water's edge", () => {
    const { world, site } = buildBrookWorld();
    const walled = withWall(world, site.bankGx + 1, site.bankGz);
    const damp = evaluateCastPigmentStates(walled).otter;
    expect(damp.state).toBe("damp");
    expect(damp.saturation).toBe(PIGMENT_SATURATION.damp);
    expect(damp.bleedRadius).toBe(PIGMENT_BLEED_RADIUS.damp);
    expect(damp.superstition.reason).toContain("water's edge");
  });

  it("turns damp when two cottages crowd the water's edge", () => {
    const base = meadowWorld(
      {
        town_center: building("town_center", 5, 10, "town_center"),
      },
      { water: verticalBrook(10) }
    );
    const site = willowPool(base)!;
    const crowdedBase = withAddedBuildings(
      base,
      building("cottage_a", site.bankGx + 1, site.bankGz, "cottage"),
      building("cottage_b", site.bankGx, site.bankGz + 1, "cottage")
    );
    const world = drawPathFromHallTo(
      crowdedBase,
      crowdedBase.buildings["town_center"]!,
      { gx: site.bankGx, gz: site.bankGz }
    );
    expect(evaluateCastPigmentStates(world).otter.state).toBe("damp");
  });

  it("washes when no open water exists at all", () => {
    const dry = meadowWorld({
      town_center: building("town_center", 7, 10, "town_center"),
    });
    const washed = evaluateCastPigmentStates(dry).otter;
    expect(washed.state).toBe("washed");
    expect(washed.superstition.reason).toContain("no open water");
  });
});

describe("Oren — Dry-Stone Plumb (umber)", () => {
  it("stays crisp on dry ground with a short mill or stone walk", () => {
    const millWorld = meadowWorld({
      town_center: building("town_center", 7, 10, "town_center"),
      mill: building("mill", 7 + BADGER_SHORT_WALK - 2, 10, "mill"),
    });
    const crisp = evaluateCastPigmentStates(millWorld).badger;
    expect(crisp.state).toBe("crisp");
    expect(crisp.saturation).toBe(1);
    expect(crisp.bleedRadius).toBe(0);
    expect(crisp.superstition.reason).toContain("mill walk");
    assertPigmentShape(millWorld);

    const towerWorld = meadowWorld({
      town_center: building("town_center", 7, 10, "town_center"),
      tower: building("tower", 10, 10, "tower"),
    });
    const tower = evaluateCastPigmentStates(towerWorld).badger;
    expect(tower.state).toBe("crisp");
    expect(tower.superstition.reason).toContain("stone walk");
  });

  it("turns damp on low or wet bank exposure", () => {
    const wet = meadowWorld(
      {
        town_center: building("town_center", 7, 10, "town_center"),
        mill: building("mill", 11, 10, "mill"),
      },
      { water: [[12, 10]] }
    );
    const dampWet = evaluateCastPigmentStates(wet).badger;
    expect(dampWet.state).toBe("damp");
    expect(dampWet.saturation).toBe(PIGMENT_SATURATION.damp);
    expect(dampWet.bleedRadius).toBe(PIGMENT_BLEED_RADIUS.damp);
    expect(dampWet.superstition.reason).toContain("low wet bank");

    const low = meadowWorld(
      {
        town_center: building("town_center", 7, 10, "town_center"),
        mill: building("mill", 11, 10, "mill"),
      },
      { low: [[11, 10]] }
    );
    expect(evaluateCastPigmentStates(low).badger.state).toBe("damp");
  });

  it("washes when there is no mill or stone work at all", () => {
    const noWork = meadowWorld({
      town_center: building("town_center", 7, 10, "town_center"),
      market: building("market", 10, 10, "market"),
    });
    const washed = evaluateCastPigmentStates(noWork).badger;
    expect(washed.state).toBe("washed");
    expect(washed.saturation).toBe(PIGMENT_SATURATION.washed);
    expect(washed.bleedRadius).toBe(PIGMENT_BLEED_RADIUS.washed);
    expect(washed.superstition.reason).toContain("no mill or stone work");
  });

  it("turns damp when the mill walk is too long or broken", () => {
    const far = meadowWorld({
      town_center: building("town_center", 2, 2, "town_center"),
      mill: building("mill", 12, 12, "mill"),
    });
    const dampFar = evaluateCastPigmentStates(far).badger;
    expect(dampFar.state).toBe("damp");
    expect(dampFar.superstition.reason).toContain("long walk");

    const cutOff = meadowWorld(
      {
        town_center: building("town_center", 5, 10, "town_center"),
        mill: building("mill", 12, 10, "mill"),
      },
      { water: verticalBrook(9) }
    );
    const dampCut = evaluateCastPigmentStates(cutOff).badger;
    expect(dampCut.state).toBe("damp");
    expect(dampCut.superstition.reason).toContain("cut off");
  });
});

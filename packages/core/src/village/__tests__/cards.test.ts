import { describe, expect, it } from "vitest";
import {
  CARDS_PER_DUSK,
  CLEAN_DEFENSE_COIN_BONUS,
  CYCLES_PER_DAWN,
  DAWN_COIN_BONUS,
  DAY_DURATION_SEC,
  DELIVERIES_PER_CARD,
  DUSK_DURATION_SEC,
  EMPTY_HAND_REFILL_SEC,
  MAX_STORED_CYCLES,
  PAID_CYCLE_COST,
  PLAY_KIT_COSTS,
  RUN_VICTORY_DAWN,
  STARTING_COINS,
  VILLAGE_CARD_DEFS,
  VILLAGE_CARD_KINDS,
  VILLAGE_COLORS,
  VILLAGE_GRID_SIZE,
  VILLAGE_HAND_SIZE,
  VillageCommandSchema,
  VillageWorldSchema,
  advanceDeckState,
  applyVillageCommand,
  buildCommandsForCardPlacement,
  canAffordCard,
  consumeCardCharge,
  createFoundingVillage,
  createInitialDeckState,
  cycleCardInHand,
  deriveVillageFeatures,
  drawNextVillageCard,
  getBuildingAt,
  getDawnCoinBreakdown,
  getDawnTarget,
  getFortificationBonus,
  getNewlyUnlockedAtDawn,
  getPlayKitCost,
  getTileAt,
  getUnlockedPlayKit,
  getValidCellsForCard,
  isValidCardPlacement,
  spendCoins,
  tileKey,
  type GridCoord,
  type VillageCard,
  type VillageCardKind,
  type VillageColorId,
  type VillageCommand,
  type VillageDeckState,
  type VillageTile,
  type VillageWorld,
} from "../../index";

const EXPECTED_WEIGHTS: Record<VillageCardKind, number> = {
  cobble_road: 0.2,
  cottage: 0.16,
  stone_wall: 0.12,
  stone_bridge: 0.1,
  pine_grove: 0.09,
  flower_bed: 0.09,
  terrace_hill: 0.08,
  market: 0.06,
  windmill: 0.05,
  watchtower: 0.05,
};

const MILESTONE_BY_CURSOR: Record<number, VillageCardKind> = {
  6: "watchtower",
  12: "market",
  18: "stone_bridge",
  24: "watchtower",
  30: "market",
  36: "stone_bridge",
};

const tile = (
  terrain: VillageTile["terrain"],
  extras: Partial<VillageTile> = {}
): VillageTile => ({
  terrain,
  elevation: terrain === "water" ? 0 : terrain === "hill" ? 2 : 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...extras,
});

/** Meadow island on gx/gz 4..14, with a few authored exceptions. */
const makeIsland = (): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < VILLAGE_GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < VILLAGE_GRID_SIZE; gx += 1) {
      const land = gx >= 4 && gx <= 14 && gz >= 4 && gz <= 14;
      tiles[tileKey(gx, gz)] = tile(land ? "meadow" : "water");
    }
  }
  tiles[tileKey(6, 6)] = tile("meadow", { hasPath: true });
  tiles[tileKey(7, 6)] = tile("meadow", { hasWall: true });
  tiles[tileKey(9, 6)] = tile("meadow", { foliage: "trees" });
  tiles[tileKey(10, 6)] = tile("meadow", { foliage: "flowers" });
  tiles[tileKey(12, 6)] = tile("hill");
  tiles[tileKey(0, 19)] = tile("water", { hasPath: true });

  return {
    version: 1,
    width: VILLAGE_GRID_SIZE,
    height: VILLAGE_GRID_SIZE,
    seed: 1,
    timeOfDay: "day",
    mode: "sandbox",
    tiles,
    buildings: {
      cottage_a: {
        id: "cottage_a",
        gx: 11,
        gz: 6,
        kind: "cottage",
        color: "terracotta",
        floors: 1,
        roofStyle: "gable",
        rotation: 0,
      },
    },
  };
};

const testCard = (
  kind: VillageCardKind,
  color?: VillageColorId
): VillageCard => ({
  id: `test_${kind}`,
  kind,
  charges: VILLAGE_CARD_DEFS[kind].maxCharges,
  maxCharges: VILLAGE_CARD_DEFS[kind].maxCharges,
  ...(color ? { color } : {}),
});

const includesCell = (cells: GridCoord[], gx: number, gz: number): boolean =>
  cells.some((cell) => cell.gx === gx && cell.gz === gz);

const applyAll = (
  world: VillageWorld,
  commands: readonly VillageCommand[]
): VillageWorld =>
  commands.reduce(
    (current, command) => applyVillageCommand(current, command),
    world
  );

const isForcedDraw = (cursor: number): boolean =>
  (cursor >= 0 && cursor < 3) || (cursor > 0 && cursor % 6 === 0);

describe("village card catalog", () => {
  it("publishes the ten playable cards with their charges and copy", () => {
    expect(VILLAGE_CARD_KINDS).toEqual([
      "cobble_road",
      "stone_bridge",
      "cottage",
      "market",
      "windmill",
      "stone_wall",
      "watchtower",
      "pine_grove",
      "flower_bed",
      "terrace_hill",
    ]);
    expect(VILLAGE_HAND_SIZE).toBe(3);
    expect(DELIVERIES_PER_CARD).toBe(4);
    expect(EMPTY_HAND_REFILL_SEC).toBe(4);
    expect(CARDS_PER_DUSK).toBe(6);
    expect(DAY_DURATION_SEC).toBe(45);
    expect(DUSK_DURATION_SEC).toBe(15);
    expect(CYCLES_PER_DAWN).toBe(1);
    expect(MAX_STORED_CYCLES).toBe(3);

    expect(VILLAGE_CARD_DEFS.cobble_road).toMatchObject({
      label: "Cobble Path",
      maxCharges: 3,
      subtitle: "A door can reach a job. The same road is a way in.",
    });
    expect(VILLAGE_CARD_DEFS.stone_bridge).toMatchObject({
      label: "Stone Bridge",
      maxCharges: 1,
      subtitle:
        "The far bank joins the walks. This deck is the tile the water can take.",
    });
    expect(VILLAGE_CARD_DEFS.cottage).toMatchObject({
      label: "Cottage",
      maxCharges: 1,
      subtitle:
        "A door someone can leave from. Another household to serve.",
    });
    expect(VILLAGE_CARD_DEFS.market).toMatchObject({
      label: "Market",
      maxCharges: 1,
      subtitle:
        "A meeting for the doors that can arrive. The doors that cannot stay home.",
    });
    expect(VILLAGE_CARD_DEFS.windmill).toMatchObject({
      label: "Windmill",
      maxCharges: 1,
      subtitle:
        "Flour for whoever can reach the yard. Open sky is where crows circle.",
    });
    expect(VILLAGE_CARD_DEFS.stone_wall).toMatchObject({
      label: "Stone Wall",
      maxCharges: 3,
      subtitle:
        "Fills a gap the cliffs and the river left open. A path through the stones is a gate.",
    });
    expect(VILLAGE_CARD_DEFS.watchtower).toMatchObject({
      label: "Stone Tower",
      maxCharges: 1,
      subtitle: "A tall stone tower over the lane. Someone has to carry to it.",
    });
    expect(VILLAGE_CARD_DEFS.pine_grove).toMatchObject({
      label: "Pine Woods",
      maxCharges: 2,
      subtitle:
        "Sky closes over what the trees stand against. That ground is no longer a path, a yard, or a bed.",
    });
    expect(VILLAGE_CARD_DEFS.flower_bed).toMatchObject({
      label: "Flower bed",
      maxCharges: 2,
      subtitle:
        "A bed at a door, so that resident stays home.",
    });
    expect(VILLAGE_CARD_DEFS.terrace_hill).toMatchObject({
      label: "Raise Land",
      maxCharges: 2,
      subtitle: "A watch here sees farther. The climb is longer.",
    });

    for (const kind of VILLAGE_CARD_KINDS) {
      expect(VILLAGE_CARD_DEFS[kind].kind).toBe(kind);
    }
  });

  it("prices every card and the coin economy", () => {
    expect(STARTING_COINS).toBe(4);
    expect(PAID_CYCLE_COST).toBe(2);
    expect(DAWN_COIN_BONUS).toBe(1);
    expect(CLEAN_DEFENSE_COIN_BONUS).toBe(0);
    const defCosts = Object.fromEntries(
      VILLAGE_CARD_KINDS.map((kind) => [kind, VILLAGE_CARD_DEFS[kind].cost])
    );
    expect(defCosts).toEqual({
      cobble_road: 1,
      stone_wall: 1,
      pine_grove: 1,
      flower_bed: 1,
      terrace_hill: 1,
      cottage: 3,
      stone_bridge: 3,
      market: 4,
      windmill: 5,
      watchtower: 5,
    });
    expect(defCosts).toEqual(PLAY_KIT_COSTS);
  });
});

describe("drawNextVillageCard", () => {
  it("deals a fixed opening hand, then milestone cards on every 6th draw", () => {
    for (const seed of [1, 42, 99, -7]) {
      expect(drawNextVillageCard(seed, 0).kind).toBe("cobble_road");
      expect(drawNextVillageCard(seed, 1).kind).toBe("stone_bridge");
      expect(drawNextVillageCard(seed, 2).kind).toBe("cottage");
      for (const [cursor, kind] of Object.entries(MILESTONE_BY_CURSOR)) {
        expect(drawNextVillageCard(seed, Number(cursor)).kind).toBe(kind);
      }
    }
  });

  it("is a pure function of seed and cursor, with colors only on buildings", () => {
    const first = drawNextVillageCard(7, 2);
    expect(drawNextVillageCard(7, 2)).toEqual(first);
    expect(first).toMatchObject({
      id: "vcard_7_2",
      kind: "cottage",
      charges: 1,
      maxCharges: 1,
    });
    expect(VILLAGE_COLORS).toContain(first.color);

    const road = drawNextVillageCard(7, 0);
    expect(road.color).toBeUndefined();
    expect(road.charges).toBe(3);
    expect(drawNextVillageCard(7, 1).color).toBeUndefined();

    const colors = new Set<VillageColorId>();
    for (let seed = 0; seed < 40; seed += 1) {
      const cottage = drawNextVillageCard(seed, 2);
      expect(cottage.color).toBeDefined();
      if (cottage.color) colors.add(cottage.color);
    }
    expect(colors.size).toBeGreaterThan(1);

    const freeKinds = new Set<VillageCardKind>();
    for (let seed = 0; seed < 40; seed += 1) {
      freeKinds.add(drawNextVillageCard(seed, 3).kind);
    }
    expect(freeKinds.size).toBeGreaterThan(1);
  });

  it("hits the tuned weights on free draws", () => {
    const counts: Record<VillageCardKind, number> = {
      cobble_road: 0,
      stone_bridge: 0,
      cottage: 0,
      market: 0,
      windmill: 0,
      stone_wall: 0,
      watchtower: 0,
      pine_grove: 0,
      flower_bed: 0,
      terrace_hill: 0,
    };
    let samples = 0;
    for (let cursor = 0; cursor < 20000; cursor += 1) {
      if (isForcedDraw(cursor)) continue;
      counts[drawNextVillageCard(11, cursor).kind] += 1;
      samples += 1;
      const card = drawNextVillageCard(11, cursor);
      const building =
        card.kind === "cottage" ||
        card.kind === "market" ||
        card.kind === "windmill" ||
        card.kind === "watchtower";
      expect(card.color !== undefined).toBe(building);
      expect(card.charges).toBe(VILLAGE_CARD_DEFS[card.kind].maxCharges);
    }

    expect(samples).toBeGreaterThan(15000);
    for (const kind of VILLAGE_CARD_KINDS) {
      const share = counts[kind] / samples;
      expect(Math.abs(share - EXPECTED_WEIGHTS[kind])).toBeLessThan(0.012);
    }
  });
});

describe("createInitialDeckState", () => {
  it("deals the three starter cards and leaves the cursor on the next draw", () => {
    const deck = createInitialDeckState(5);
    expect(deck).toMatchObject({
      seed: 5,
      drawCursor: 3,
      cardsPlayed: 0,
      lastDeliveryMilestone: 0,
      drawProgress: 0,
      emptyRefillTimer: 0,
      dayElapsed: 0,
      duskRemaining: 0,
      cycleCount: 0,
      cyclesRemaining: CYCLES_PER_DAWN,
      coins: STARTING_COINS,
    });
    expect(deck.hand.map((card) => card.kind)).toEqual([
      "cobble_road",
      "stone_bridge",
      "cottage",
    ]);
    expect(deck.hand[0]).toEqual(drawNextVillageCard(5, 0));
    expect(deck.hand[1]).toEqual(drawNextVillageCard(5, 1));
    expect(deck.hand[2]).toEqual(drawNextVillageCard(5, 2));
    expect(new Set(deck.hand.map((card) => card.id)).size).toBe(3);
    expect(createInitialDeckState()).toEqual(createInitialDeckState(42));
  });
});

describe("card placement", () => {
  const world = makeIsland();

  it.each(VILLAGE_CARD_KINDS)(
    "%s valid cells match the fast predicate exactly",
    (kind) => {
      const card = testCard(kind, "harbor");
      const listed = getValidCellsForCard(world, card);
      const scanned: GridCoord[] = [];
      for (let gz = 0; gz < world.height; gz += 1) {
        for (let gx = 0; gx < world.width; gx += 1) {
          if (isValidCardPlacement(world, card, { gx, gz })) {
            scanned.push({ gx, gz });
          }
        }
      }
      expect(listed).toEqual(scanned);
      expect(listed.length).toBeGreaterThan(0);
      expect(isValidCardPlacement(world, card, { gx: -1, gz: 0 })).toBe(false);
      expect(
        isValidCardPlacement(world, card, { gx: VILLAGE_GRID_SIZE, gz: 0 })
      ).toBe(false);
    }
  );

  it("places roads on open land, including across a wall, and bridges only on anchored water", () => {
    const road = testCard("cobble_road");
    const bridge = testCard("stone_bridge");
    const roadCells = getValidCellsForCard(world, road);
    const bridgeCells = getValidCellsForCard(world, bridge);

    expect(includesCell(roadCells, 8, 8)).toBe(true);
    expect(includesCell(roadCells, 7, 6)).toBe(true);
    expect(includesCell(roadCells, 6, 6)).toBe(false);
    expect(includesCell(roadCells, 11, 6)).toBe(false);
    expect(includesCell(roadCells, 3, 6)).toBe(false);

    expect(includesCell(bridgeCells, 3, 6)).toBe(true);
    expect(includesCell(bridgeCells, 3, 4)).toBe(true);
    expect(includesCell(bridgeCells, 1, 19)).toBe(true);
    expect(includesCell(bridgeCells, 0, 0)).toBe(false);
    expect(includesCell(bridgeCells, 0, 19)).toBe(false);
    expect(includesCell(bridgeCells, 3, 3)).toBe(false);
    expect(includesCell(bridgeCells, 8, 8)).toBe(false);
  });

  it("places buildings on open land, walls where a gate can form, and pines on bare land", () => {
    const cottage = testCard("cottage", "sage");
    const wall = testCard("stone_wall");
    const pines = testCard("pine_grove");

    for (const kind of [
      "cottage",
      "market",
      "windmill",
      "watchtower",
    ] as const) {
      const cells = getValidCellsForCard(world, testCard(kind, "ochre"));
      expect(includesCell(cells, 8, 8)).toBe(true);
      expect(includesCell(cells, 6, 6)).toBe(true);
      expect(includesCell(cells, 7, 6)).toBe(false);
      expect(includesCell(cells, 11, 6)).toBe(false);
      expect(includesCell(cells, 3, 6)).toBe(false);
    }

    const wallCells = getValidCellsForCard(world, wall);
    expect(includesCell(wallCells, 6, 6)).toBe(true);
    expect(includesCell(wallCells, 8, 8)).toBe(true);
    expect(includesCell(wallCells, 7, 6)).toBe(false);
    expect(includesCell(wallCells, 11, 6)).toBe(false);
    expect(includesCell(wallCells, 0, 0)).toBe(false);

    const pineCells = getValidCellsForCard(world, pines);
    expect(includesCell(pineCells, 10, 6)).toBe(true);
    expect(includesCell(pineCells, 8, 8)).toBe(true);
    expect(includesCell(pineCells, 12, 6)).toBe(true);
    expect(includesCell(pineCells, 9, 6)).toBe(false);
    expect(includesCell(pineCells, 6, 6)).toBe(false);
    expect(includesCell(pineCells, 7, 6)).toBe(false);
    expect(includesCell(pineCells, 11, 6)).toBe(false);

    const bedCells = getValidCellsForCard(world, testCard("flower_bed"));
    expect(includesCell(bedCells, 9, 6)).toBe(true);
    expect(includesCell(bedCells, 8, 8)).toBe(true);
    expect(includesCell(bedCells, 10, 6)).toBe(false);
    expect(includesCell(bedCells, 6, 6)).toBe(false);
    expect(includesCell(bedCells, 7, 6)).toBe(false);
    expect(includesCell(bedCells, 11, 6)).toBe(false);
    expect(includesCell(bedCells, 0, 0)).toBe(false);

    expect(isValidCardPlacement(world, cottage, { gx: 8, gz: 8 })).toBe(true);
    expect(isValidCardPlacement(world, cottage, { gx: 7, gz: 6 })).toBe(false);
  });

  it("raises open meadow and reclaims only the shore, not open water or a bridge", () => {
    const terrace = testCard("terrace_hill");
    const cells = getValidCellsForCard(world, terrace);

    expect(includesCell(cells, 8, 8)).toBe(true);
    expect(includesCell(cells, 6, 6)).toBe(true);
    expect(includesCell(cells, 3, 6)).toBe(true);
    expect(includesCell(cells, 3, 4)).toBe(true);
    expect(includesCell(cells, 11, 6)).toBe(false);
    expect(includesCell(cells, 12, 6)).toBe(false);
    expect(includesCell(cells, 0, 0)).toBe(false);
    expect(includesCell(cells, 0, 19)).toBe(false);
    expect(includesCell(cells, 1, 19)).toBe(false);
    expect(includesCell(cells, 3, 3)).toBe(false);
  });
});

describe("buildCommandsForCardPlacement", () => {
  const world = makeIsland();
  const before = JSON.stringify(world);

  it("returns no commands for an illegal cell and does not touch the world", () => {
    expect(
      buildCommandsForCardPlacement(world, testCard("cottage", "sage"), {
        gx: 0,
        gz: 0,
      })
    ).toEqual([]);
    expect(
      buildCommandsForCardPlacement(world, testCard("stone_bridge"), {
        gx: 0,
        gz: 0,
      })
    ).toEqual([]);
    expect(
      buildCommandsForCardPlacement(world, testCard("pine_grove"), {
        gx: 9,
        gz: 6,
      })
    ).toEqual([]);
    expect(
      buildCommandsForCardPlacement(world, testCard("terrace_hill"), {
        gx: 1,
        gz: 19,
      })
    ).toEqual([]);
    expect(JSON.stringify(world)).toBe(before);
  });

  it("emits commands that apply into paths, gates, bridges, groves, and buildings", () => {
    const cases: {
      kind: VillageCardKind;
      cell: GridCoord;
      color?: VillageColorId;
      command: VillageCommand;
    }[] = [
      {
        kind: "cobble_road",
        cell: { gx: 8, gz: 9 },
        command: { type: "draw_path", cells: [{ gx: 8, gz: 9 }] },
      },
      {
        kind: "stone_bridge",
        cell: { gx: 3, gz: 6 },
        command: { type: "draw_path", cells: [{ gx: 3, gz: 6 }] },
      },
      {
        kind: "cottage",
        cell: { gx: 8, gz: 8 },
        color: "sage",
        command: {
          type: "place_building",
          gx: 8,
          gz: 8,
          kind: "cottage",
          color: "sage",
          rotation: 2,
        },
      },
      {
        kind: "market",
        cell: { gx: 8, gz: 10 },
        command: {
          type: "place_building",
          gx: 8,
          gz: 10,
          kind: "market",
          color: "ochre",
          rotation: 2,
        },
      },
      {
        kind: "windmill",
        cell: { gx: 8, gz: 11 },
        command: {
          type: "place_building",
          gx: 8,
          gz: 11,
          kind: "mill",
          color: "sage",
          rotation: 2,
        },
      },
      {
        kind: "watchtower",
        cell: { gx: 8, gz: 12 },
        color: "ochre",
        command: {
          type: "place_building",
          gx: 8,
          gz: 12,
          kind: "tower",
          color: "ochre",
          floors: 2,
          rotation: 2,
        },
      },
      {
        kind: "stone_wall",
        cell: { gx: 6, gz: 6 },
        command: { type: "draw_wall", cells: [{ gx: 6, gz: 6 }] },
      },
      {
        kind: "pine_grove",
        cell: { gx: 10, gz: 6 },
        command: {
          type: "paint_foliage",
          cells: [{ gx: 10, gz: 6 }],
          foliage: "trees",
        },
      },
      {
        kind: "flower_bed",
        cell: { gx: 9, gz: 6 },
        command: {
          type: "paint_foliage",
          cells: [{ gx: 9, gz: 6 }],
          foliage: "flowers",
        },
      },
    ];

    for (const entry of cases) {
      const commands = buildCommandsForCardPlacement(
        world,
        testCard(entry.kind, entry.color),
        entry.cell
      );
      expect(commands).toEqual([entry.command]);
      expect(VillageCommandSchema.parse(commands[0])).toEqual(entry.command);
      const next = applyAll(world, commands);
      expect(VillageWorldSchema.parse(next)).toEqual(next);
    }

    const road = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("cobble_road"), {
        gx: 8,
        gz: 9,
      })
    );
    expect(getTileAt(road, 8, 9)).toMatchObject({
      terrain: "meadow",
      hasPath: true,
    });

    const bridged = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("stone_bridge"), {
        gx: 3,
        gz: 6,
      })
    );
    expect(getTileAt(bridged, 3, 6)).toMatchObject({
      terrain: "water",
      hasPath: true,
      elevation: 0,
    });
    expect(
      deriveVillageFeatures(bridged).bridges.some(
        (bridge) => bridge.gx === 3 && bridge.gz === 6
      )
    ).toBe(true);

    const home = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("cottage", "sage"), {
        gx: 8,
        gz: 8,
      })
    );
    expect(getBuildingAt(home, 8, 8)).toMatchObject({
      kind: "cottage",
      color: "sage",
      floors: 1,
    });

    const tower = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("watchtower"), {
        gx: 8,
        gz: 12,
      })
    );
    expect(getBuildingAt(tower, 8, 12)).toMatchObject({
      kind: "tower",
      color: "harbor",
      floors: 2,
    });

    const gated = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("stone_wall"), {
        gx: 6,
        gz: 6,
      })
    );
    expect(getTileAt(gated, 6, 6)).toMatchObject({
      terrain: "meadow",
      hasPath: true,
      hasWall: true,
    });
    expect(
      deriveVillageFeatures(gated).gates.some(
        (gate) => gate.gx === 6 && gate.gz === 6
      )
    ).toBe(true);

    const roadOnWall = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("cobble_road"), {
        gx: 7,
        gz: 6,
      })
    );
    expect(getTileAt(roadOnWall, 7, 6)).toMatchObject({
      hasPath: true,
      hasWall: true,
    });

    const grove = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("pine_grove"), {
        gx: 10,
        gz: 6,
      })
    );
    expect(getTileAt(grove, 10, 6).foliage).toBe("trees");

    const bed = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("flower_bed"), {
        gx: 9,
        gz: 6,
      })
    );
    expect(getTileAt(bed, 9, 6).foliage).toBe("flowers");
    expect(JSON.stringify(world)).toBe(before);
  });

  it("reclaims a shore into meadow and then lifts that meadow into a hill", () => {
    const terrace = testCard("terrace_hill");
    const shore = { gx: 3, gz: 8 };
    const reclaim = buildCommandsForCardPlacement(world, terrace, shore);
    expect(reclaim).toEqual([
      {
        type: "paint_terrain",
        cells: [shore],
        terrain: "meadow",
        elevation: 1,
      },
    ]);
    const reclaimed = applyAll(world, reclaim);
    expect(getTileAt(reclaimed, 3, 8)).toMatchObject({
      terrain: "meadow",
      elevation: 1,
      hasPath: false,
    });

    const lift = buildCommandsForCardPlacement(reclaimed, terrace, shore);
    expect(lift).toEqual([
      {
        type: "paint_terrain",
        cells: [shore],
        terrain: "hill",
        elevation: 2,
      },
    ]);
    const raised = applyAll(reclaimed, lift);
    expect(getTileAt(raised, 3, 8)).toMatchObject({
      terrain: "hill",
      elevation: 2,
    });
    expect(buildCommandsForCardPlacement(raised, terrace, shore)).toEqual([]);

    const liftedRoad = applyAll(
      world,
      buildCommandsForCardPlacement(world, terrace, { gx: 6, gz: 6 })
    );
    expect(getTileAt(liftedRoad, 6, 6)).toMatchObject({
      terrain: "hill",
      elevation: 2,
      hasPath: true,
    });
  });
});

describe("consumeCardCharge", () => {
  it("spends charges and completes the card once without starting Dusk", () => {
    const deck = createInitialDeckState(3);
    const road = deck.hand[0];
    expect(road?.kind).toBe("cobble_road");
    if (!road) return;

    const once = consumeCardCharge(deck, road.id);
    expect(once.cardCompleted).toBe(false);
    expect(once.triggeredDusk).toBe(false);
    expect(once.deck.hand[0]?.charges).toBe(2);
    expect(once.deck.coins).toBe(STARTING_COINS - 1);
    expect(once.deck.cardsPlayed).toBe(0);
    expect(road.charges).toBe(3);
    expect(deck.hand[0]).toBe(road);
    expect(deck.coins).toBe(STARTING_COINS);

    const twice = consumeCardCharge(once.deck, road.id);
    expect(twice.deck.hand[0]?.charges).toBe(1);
    expect(twice.deck.coins).toBe(STARTING_COINS - 1);
    expect(twice.cardCompleted).toBe(false);

    const stillFree = consumeCardCharge({ ...twice.deck, coins: 0 }, road.id);
    expect(stillFree.cardCompleted).toBe(true);
    expect(stillFree.deck.coins).toBe(0);
    expect(stillFree.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(stillFree.deck.hand[0]).toBe(deck.hand[1]);
    expect(stillFree.deck.hand[1]).toBe(deck.hand[2]);
    expect(stillFree.deck.hand[2]).toEqual(drawNextVillageCard(3, 3));
    expect(stillFree.deck.drawCursor).toBe(4);
    expect(stillFree.deck.cardsPlayed).toBe(1);
    expect(stillFree.triggeredDusk).toBe(false);

    const done = stillFree;

    const missing = consumeCardCharge(done.deck, "missing");
    expect(missing.deck).toBe(done.deck);
    expect(missing.cardCompleted).toBe(false);
    expect(missing.triggeredDusk).toBe(false);
  });

  it("does not start Dusk when six cards are completed", () => {
    const singles = Array.from({ length: CARDS_PER_DUSK }, (_, index) => {
      const card = drawNextVillageCard(11, 40 + index);
      return { ...card, charges: 1 };
    });
    let deck: VillageDeckState = {
      ...createInitialDeckState(11),
      hand: singles,
      cardsPlayed: 0,
      duskRemaining: 0,
      dayElapsed: 12,
      coins: 100,
    };

    for (let played = 0; played < CARDS_PER_DUSK; played += 1) {
      const card = deck.hand[0];
      expect(card).toBeTruthy();
      if (!card) return;
      const result = consumeCardCharge(deck, card.id);
      expect(result.cardCompleted).toBe(true);
      expect(result.triggeredDusk).toBe(false);
      expect(result.deck.duskRemaining).toBe(0);
      expect(result.deck.dayElapsed).toBe(12);
      expect(result.deck.cardsPlayed).toBe(played + 1);
      deck = result.deck;
    }

    expect(deck.hand).toHaveLength(CARDS_PER_DUSK);
    expect(deck.cardsPlayed).toBe(CARDS_PER_DUSK);
    expect(deck.duskRemaining).toBe(0);

    const during: VillageDeckState = {
      ...createInitialDeckState(1),
      cardsPlayed: 3,
      hand: [{ ...drawNextVillageCard(1, 4), charges: 1 }],
      duskRemaining: 5,
    };
    const skipped = consumeCardCharge(during, during.hand[0]?.id ?? "");
    expect(skipped.triggeredDusk).toBe(false);
    expect(skipped.deck.duskRemaining).toBe(5);
    expect(skipped.deck.cardsPlayed).toBe(4);
    expect(during.duskRemaining).toBe(5);
  });
});

describe("cycleCardInHand", () => {
  it("replaces one card with the next draw and leaves the rest of the deck alone", () => {
    const deck = createInitialDeckState(9);
    const cycled = cycleCardInHand(deck, deck.hand[1]?.id ?? "");
    expect(cycled.hand).toHaveLength(3);
    expect(cycled.hand[1]).toEqual(drawNextVillageCard(9, 3));
    expect(cycled.hand[0]).toBe(deck.hand[0]);
    expect(cycled.hand[2]).toBe(deck.hand[2]);
    expect(cycled.drawCursor).toBe(4);
    expect(cycled.cyclesRemaining).toBe(0);
    expect(cycled.coins).toBe(STARTING_COINS);
    expect(cycled.cardsPlayed).toBe(0);
    expect(deck.drawCursor).toBe(3);
    expect(deck.cyclesRemaining).toBe(CYCLES_PER_DAWN);
    expect(deck.hand[1]?.kind).toBe("stone_bridge");
    expect(cycleCardInHand(deck, "missing")).toBe(deck);

    const paid = cycleCardInHand(cycled, cycled.hand[0]?.id ?? "");
    expect(paid.cyclesRemaining).toBe(0);
    expect(paid.coins).toBe(STARTING_COINS - PAID_CYCLE_COST);
    expect(paid.drawCursor).toBe(5);
    expect(paid.hand[0]).toEqual(drawNextVillageCard(9, 4));
    expect(paid.hand[1]).toBe(cycled.hand[1]);
    expect(paid.hand[2]).toBe(cycled.hand[2]);

    const broke: VillageDeckState = { ...paid, coins: PAID_CYCLE_COST - 1 };
    expect(cycleCardInHand(broke, broke.hand[2]?.id ?? "")).toBe(broke);
  });
});

describe("coin payments", () => {
  it("blocks a fresh card the village cannot afford and spends only on the first charge", () => {
    const deck = createInitialDeckState(3);
    const road = deck.hand[0];
    expect(road?.kind).toBe("cobble_road");
    if (!road) return;
    const broke: VillageDeckState = { ...deck, coins: 0 };
    expect(canAffordCard(broke, road)).toBe(false);
    const blocked = consumeCardCharge(broke, road.id);
    expect(blocked.deck).toBe(broke);
    expect(blocked.cardCompleted).toBe(false);
    expect(blocked.deck.hand[0]?.charges).toBe(road.maxCharges);

    expect(canAffordCard(deck, road)).toBe(true);
    const paid = consumeCardCharge(deck, road.id);
    const partial = paid.deck.hand[0];
    expect(partial?.charges).toBe(road.maxCharges - 1);
    if (!partial) return;
    const empty: VillageDeckState = { ...paid.deck, coins: 0 };
    expect(canAffordCard(empty, partial)).toBe(true);
    const again = consumeCardCharge(empty, partial.id);
    expect(again.deck.hand[0]?.charges).toBe(road.maxCharges - 2);
    expect(again.deck.coins).toBe(0);

    expect(spendCoins(deck, 4)?.coins).toBe(STARTING_COINS - 4);
    expect(spendCoins(deck, 0)?.coins).toBe(STARTING_COINS);
    expect(spendCoins(deck, STARTING_COINS + 1)).toBeNull();
    expect(spendCoins(deck, -1)).toBeNull();
    expect(spendCoins(deck, Number.NaN)).toBeNull();
    expect(deck.coins).toBe(STARTING_COINS);
  });
});

describe("advanceDeckState", () => {
  it("tracks deliveries without passive daytime coin drip and keeps the hand full", () => {
    const deck = createInitialDeckState(8);
    const stepped = advanceDeckState(deck, DELIVERIES_PER_CARD + 1, 0.1);
    expect(stepped.duskEnded).toBe(false);
    expect(stepped.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    // Untimed Day does not drip infinite coins from passive deliveries.
    expect(stepped.deck.coins).toBe(STARTING_COINS);
    expect(stepped.deck.lastDeliveryMilestone).toBe(DELIVERIES_PER_CARD + 1);
    expect(stepped.deck.drawProgress).toBe(1);
    expect(stepped.deck.drawCursor).toBe(VILLAGE_HAND_SIZE);
    expect(deck.coins).toBe(STARTING_COINS);
    expect(deck.hand).toHaveLength(VILLAGE_HAND_SIZE);

    const short: VillageDeckState = {
      ...deck,
      hand: [deck.hand[2] as VillageCard],
    };
    const topped = advanceDeckState(short, 4, 0);
    expect(topped.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(topped.deck.hand[0]).toBe(deck.hand[2]);
    expect(topped.deck.hand[1]).toEqual(drawNextVillageCard(8, 3));
    expect(topped.deck.hand[2]).toEqual(drawNextVillageCard(8, 4));
    expect(topped.deck.drawCursor).toBe(VILLAGE_HAND_SIZE + 2);
    expect(topped.deck.coins).toBe(STARTING_COINS);
    expect(topped.deck.lastDeliveryMilestone).toBe(4);
    expect(topped.deck.drawProgress).toBe(1);
    expect(short.hand).toHaveLength(1);

    const held = advanceDeckState(topped.deck, 4, 0);
    expect(held.deck.coins).toBe(topped.deck.coins);
    expect(held.deck.lastDeliveryMilestone).toBe(4);
    expect(held.deck.drawCursor).toBe(topped.deck.drawCursor);

    const nan = advanceDeckState(deck, Number.NaN, 0);
    expect(nan.deck.coins).toBe(STARTING_COINS);
    expect(nan.deck.lastDeliveryMilestone).toBe(0);
  });

  it("pays the Thronefall-style Dawn breakdown for connected buildings + landmarks + clean defense", () => {
    const world = makeIsland();
    // Add a hilltop mill (elevation 2 at 13,6) reachable across open meadow from cottage_a (11,6).
    world.tiles[tileKey(13, 6)] = tile("hill");
    world.buildings.mill_hill = {
      id: "mill_hill",
      gx: 13,
      gz: 6,
      kind: "mill",
      color: "sage",
      floors: 1,
      roofStyle: "gable",
      rotation: 0,
    };

    const unconnected = getDawnCoinBreakdown(world, 0);
    // Both the Hearth anchor (cottage_a) and the open-meadow mill_hill pay.
    expect(unconnected.connectedBuildingCount).toBe(2);
    expect(unconnected.unconnectedBuildingCount).toBe(0);
    expect(unconnected.buildingCoins).toBe(2);

    // Cobble the walk from cottage_a (11,6) toward mill_hill (13,6) along row 5.
    for (let gx = 11; gx <= 13; gx += 1) {
      world.tiles[tileKey(gx, 5)] = tile("meadow", { hasPath: true });
    }

    const clean = getDawnCoinBreakdown(world, 0);
    expect(clean.baseCoins).toBe(DAWN_COIN_BONUS);
    expect(clean.connectedBuildingCount).toBe(2);
    expect(clean.unconnectedBuildingCount).toBe(0);
    // cottage_a (+1) + mill_hill (+1) = 2
    expect(clean.buildingCoins).toBe(2);
    expect(clean.synergyCoins).toBe(0);
    expect(clean.cleanDefenseBonus).toBe(CLEAN_DEFENSE_COIN_BONUS);
    expect(clean.total).toBe(
      clean.baseCoins +
        clean.buildingCoins +
        clean.landmarkCoins +
        clean.cleanDefenseBonus
    );

    const breached = getDawnCoinBreakdown(world, 1);
    expect(breached.cleanDefenseBonus).toBe(0);
    expect(breached.total).toBe(clean.total - CLEAN_DEFENSE_COIN_BONUS);

    world.buildings.market_lv2 = {
      id: "market_lv2",
      gx: 12,
      gz: 6,
      kind: "market",
      color: "ochre",
      floors: 2,
      roofStyle: "gable",
      rotation: 0,
    };
    world.buildings.cottage_lv2 = {
      id: "cottage_lv2",
      gx: 10,
      gz: 6,
      kind: "cottage",
      color: "terracotta",
      floors: 2,
      roofStyle: "gable",
      rotation: 0,
    };
    const raised = getDawnCoinBreakdown(world, 1);
    // cottage_a +1, mill_hill +1, market_lv2 +2, cottage_lv2 +1
    expect(raised.synergyCoins).toBe(0);
    expect(raised.buildingCoins).toBe(breached.buildingCoins + 3);
    world.buildings.market_lv2 = {
      ...world.buildings.market_lv2,
      floors: 1,
    };
    const flatMarket = getDawnCoinBreakdown(world, 1);
    expect(flatMarket.buildingCoins).toBe(raised.buildingCoins);

    const deck = { ...createInitialDeckState(5), duskRemaining: 0.5 };
    const dawn = advanceDeckState(deck, 0, 1, clean.total);
    expect(dawn.duskEnded).toBe(true);
    expect(dawn.deck.coins).toBe(STARTING_COINS + clean.total);
  });

  it("tops an empty hand up to three cards immediately", () => {
    const empty: VillageDeckState = {
      ...createInitialDeckState(2),
      hand: [],
      emptyRefillTimer: 3.9,
    };
    const filled = advanceDeckState(empty, 0, 0);
    expect(filled.duskEnded).toBe(false);
    expect(filled.deck.hand).toEqual([
      drawNextVillageCard(2, 3),
      drawNextVillageCard(2, 4),
      drawNextVillageCard(2, 5),
    ]);
    expect(filled.deck.drawCursor).toBe(6);
    expect(filled.deck.emptyRefillTimer).toBe(0);
    expect(filled.deck.lastDeliveryMilestone).toBe(0);
    expect(filled.deck.coins).toBe(STARTING_COINS);
    expect(empty.hand).toEqual([]);

    const holding: VillageDeckState = {
      ...createInitialDeckState(2),
      emptyRefillTimer: 3.5,
    };
    const reset = advanceDeckState(holding, 0, 1);
    expect(reset.deck.emptyRefillTimer).toBe(0);
    expect(reset.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(reset.deck.drawCursor).toBe(VILLAGE_HAND_SIZE);
  });

  it("ends Dusk into Dawn, deals a bonus card when there is room, and can stack with a refill", () => {
    const base = createInitialDeckState(4);
    const ticking = advanceDeckState(
      { ...base, duskRemaining: 10, cycleCount: 2 },
      0,
      0.25
    );
    expect(ticking.duskEnded).toBe(false);
    expect(ticking.deck.duskRemaining).toBe(9.75);
    expect(ticking.deck.cycleCount).toBe(2);
    expect(ticking.deck.cyclesRemaining).toBe(CYCLES_PER_DAWN);
    expect(ticking.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);

    const ending = advanceDeckState(
      {
        ...base,
        hand: base.hand.slice(0, 2),
        duskRemaining: 0.4,
        cycleCount: 1,
      },
      0,
      0.5
    );
    expect(ending.duskEnded).toBe(true);
    expect(ending.deck.duskRemaining).toBe(0);
    expect(ending.deck.cycleCount).toBe(2);
    expect(ending.deck.cyclesRemaining).toBe(CYCLES_PER_DAWN + 1);
    expect(ending.deck.hand).toHaveLength(3);
    expect(ending.deck.hand[2]).toEqual(drawNextVillageCard(4, 3));
    expect(ending.deck.drawCursor).toBe(4);
    expect(ending.deck.drawProgress).toBe(1);
    expect(ending.deck.coins).toBe(STARTING_COINS + DAWN_COIN_BONUS);

    const full = advanceDeckState({ ...base, duskRemaining: 0.2 }, 0, 1);
    expect(full.duskEnded).toBe(true);
    expect(full.deck.cycleCount).toBe(1);
    expect(full.deck.cyclesRemaining).toBe(CYCLES_PER_DAWN + 1);
    expect(full.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(full.deck.drawCursor).toBe(VILLAGE_HAND_SIZE);
    expect(full.deck.cardsPlayed).toBe(0);
    expect(full.deck.coins).toBe(STARTING_COINS + DAWN_COIN_BONUS);

    const both: VillageDeckState = {
      ...base,
      hand: [],
      emptyRefillTimer: 3.5,
      duskRemaining: 0.2,
      cycleCount: 0,
    };
    const stacked = advanceDeckState(both, 0, 0.6);
    expect(stacked.duskEnded).toBe(true);
    expect(stacked.deck.cycleCount).toBe(1);
    expect(stacked.deck.cyclesRemaining).toBe(CYCLES_PER_DAWN + 1);
    expect(stacked.deck.duskRemaining).toBe(0);
    expect(stacked.deck.emptyRefillTimer).toBe(0);
    expect(stacked.deck.hand).toEqual([
      drawNextVillageCard(4, 3),
      drawNextVillageCard(4, 4),
      drawNextVillageCard(4, 5),
    ]);
    expect(stacked.deck.drawCursor).toBe(6);
    expect(stacked.deck.coins).toBe(STARTING_COINS + DAWN_COIN_BONUS);
    expect(both.hand).toEqual([]);
    expect(both.cycleCount).toBe(0);
    expect(both.cyclesRemaining).toBe(CYCLES_PER_DAWN);
  });

  it("refills a spent cycle bank at Dawn and never stores more than three", () => {
    const base = createInitialDeckState(4);
    const emptied: VillageDeckState = {
      ...base,
      cyclesRemaining: 0,
      duskRemaining: 0.2,
    };
    const restored = advanceDeckState(emptied, 0, 1);
    expect(restored.duskEnded).toBe(true);
    expect(restored.deck.cyclesRemaining).toBe(CYCLES_PER_DAWN);

    const banked: VillageDeckState = {
      ...base,
      cyclesRemaining: 2,
      duskRemaining: 0.2,
    };
    const filled = advanceDeckState(banked, 0, 1);
    expect(filled.deck.cyclesRemaining).toBe(MAX_STORED_CYCLES);

    const capped: VillageDeckState = {
      ...base,
      cyclesRemaining: MAX_STORED_CYCLES,
      duskRemaining: 0.2,
    };
    const held = advanceDeckState(capped, 0, 1);
    expect(held.duskEnded).toBe(true);
    expect(held.deck.cycleCount).toBe(1);
    expect(held.deck.cyclesRemaining).toBe(MAX_STORED_CYCLES);
    expect(capped.cyclesRemaining).toBe(MAX_STORED_CYCLES);
  });

  it("keeps Day untimed until the Dusk Bell is rung, then ends Dusk after 15s into Dawn", () => {
    const base = createInitialDeckState(4);
    const waiting = advanceDeckState(base, 0, DAY_DURATION_SEC + 30);
    expect(waiting.duskStarted).toBe(false);
    expect(waiting.duskEnded).toBe(false);
    expect(waiting.deck.dayElapsed).toBeCloseTo(DAY_DURATION_SEC + 30);
    expect(waiting.deck.duskRemaining).toBe(0);
    expect(waiting.deck.cycleCount).toBe(0);

    const frozen = advanceDeckState(waiting.deck, 0, Number.NaN);
    expect(frozen.duskStarted).toBe(false);
    expect(frozen.deck.dayElapsed).toBe(waiting.deck.dayElapsed);
    expect(advanceDeckState(waiting.deck, 0, -3).deck.dayElapsed).toBe(
      waiting.deck.dayElapsed
    );

    const startedDeck: VillageDeckState = {
      ...waiting.deck,
      dayElapsed: 0,
      duskRemaining: DUSK_DURATION_SEC,
    };
    expect(startedDeck.dayElapsed).toBe(0);
    expect(startedDeck.duskRemaining).toBe(DUSK_DURATION_SEC);
    expect(startedDeck.cycleCount).toBe(0);
    expect(startedDeck.cyclesRemaining).toBe(CYCLES_PER_DAWN);
    expect(startedDeck.coins).toBe(STARTING_COINS);
    expect(startedDeck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(base.dayElapsed).toBe(0);
    expect(base.duskRemaining).toBe(0);

    const midDusk = advanceDeckState(
      { ...startedDeck, dayElapsed: 10 },
      0,
      1
    );
    expect(midDusk.duskStarted).toBe(false);
    expect(midDusk.duskEnded).toBe(false);
    expect(midDusk.deck.dayElapsed).toBe(10);
    expect(midDusk.deck.duskRemaining).toBe(DUSK_DURATION_SEC - 1);

    const short: VillageDeckState = {
      ...startedDeck,
      hand: startedDeck.hand.slice(0, 2),
      cyclesRemaining: MAX_STORED_CYCLES - CYCLES_PER_DAWN,
      cycleCount: 2,
    };
    const ended = advanceDeckState(short, 0, DUSK_DURATION_SEC);
    expect(ended.duskStarted).toBe(false);
    expect(ended.duskEnded).toBe(true);
    expect(ended.deck.duskRemaining).toBe(0);
    expect(ended.deck.dayElapsed).toBe(0);
    expect(ended.deck.cycleCount).toBe(3);
    expect(ended.deck.cyclesRemaining).toBe(MAX_STORED_CYCLES);
    expect(ended.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(ended.deck.coins).toBe(STARTING_COINS + DAWN_COIN_BONUS);
    expect(ended.deck.hand[2]).toEqual(drawNextVillageCard(4, VILLAGE_HAND_SIZE));
    expect(ended.deck.drawCursor).toBe(VILLAGE_HAND_SIZE + 1);
    expect(short.hand).toHaveLength(2);
    expect(short.cycleCount).toBe(2);

    const capped = advanceDeckState(
      {
        ...startedDeck,
        cyclesRemaining: MAX_STORED_CYCLES,
        cycleCount: 4,
      },
      0,
      DUSK_DURATION_SEC
    );
    expect(capped.duskEnded).toBe(true);
    expect(capped.duskStarted).toBe(false);
    expect(capped.deck.cycleCount).toBe(5);
    expect(capped.deck.cyclesRemaining).toBe(MAX_STORED_CYCLES);
    expect(capped.deck.dayElapsed).toBe(0);
    expect(capped.deck.duskRemaining).toBe(0);
    expect(capped.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(capped.deck.drawCursor).toBe(startedDeck.drawCursor);
  });
});

describe("dawn milestones", () => {
  it("keeps the shared-room victory threshold", () => {
    expect(RUN_VICTORY_DAWN).toBe(5);
  });

  it("raises the dawn target with each survived cycle", () => {
    expect(getDawnTarget(0)).toBe(12);
    expect(getDawnTarget(1)).toBe(31);
    expect(getDawnTarget(2)).toBe(56);
    expect(getDawnTarget(3)).toBe(87);
    expect(getDawnTarget(-4)).toBe(12);
  });

  it("scores one prosperity per gate and two per watchtower", () => {
    const world = makeIsland();
    expect(getFortificationBonus(world)).toBe(0);

    const gated = applyAll(
      world,
      buildCommandsForCardPlacement(world, testCard("stone_wall"), {
        gx: 6,
        gz: 6,
      })
    );
    expect(getFortificationBonus(gated)).toBe(1);

    const fortified = applyAll(
      gated,
      buildCommandsForCardPlacement(gated, testCard("watchtower", "ochre"), {
        gx: 8,
        gz: 12,
      })
    );
    expect(getFortificationBonus(fortified)).toBe(3);

    const walledOnly: VillageWorld = {
      ...world,
      tiles: {
        ...world.tiles,
        [tileKey(8, 8)]: tile("meadow", { hasWall: true, hasPath: false }),
      },
      buildings: {
        tower_a: {
          id: "tower_a",
          gx: 8,
          gz: 8,
          kind: "tower",
          color: "harbor",
          floors: 2,
          roofStyle: "gable",
          rotation: 0,
        },
        tower_b: {
          id: "tower_b",
          gx: 9,
          gz: 9,
          kind: "tower",
          color: "ochre",
          floors: 2,
          roofStyle: "gable",
          rotation: 0,
        },
      },
    };
    expect(getFortificationBonus(walledOnly)).toBe(4);
  });
});

describe("founding village and progressive play kit", () => {
  it("starts a Play run with 1 pre-placed Town Hall, no bridges, and natural coastal bluffs", () => {
    const world = createFoundingVillage();
    expect(world.mode).toBe("flow");
    const buildings = Object.values(world.buildings);
    expect(buildings).toHaveLength(1);
    expect(buildings[0]?.kind).toBe("town_center");
    const features = deriveVillageFeatures(world);
    expect(features.bridges).toHaveLength(0);
    expect(Object.keys(features.wallMasks)).toHaveLength(0);
  });

  it("unlocks the streamlined Play build kit progressively across Dawns without terraforming", () => {
    expect(getUnlockedPlayKit(0)).toEqual([
      "cottage",
      "stone_wall",
      "flower_bed",
      "watchtower",
    ]);
    expect(getNewlyUnlockedAtDawn(0)).toEqual([]);

    expect(getUnlockedPlayKit(1)).toEqual([
      "cottage",
      "stone_wall",
      "flower_bed",
      "watchtower",
      "stone_bridge",
      "market",
    ]);
    expect(getNewlyUnlockedAtDawn(1)).toEqual(["stone_bridge", "market"]);

    expect(getUnlockedPlayKit(2)).toEqual([
      "cottage",
      "stone_wall",
      "flower_bed",
      "watchtower",
      "stone_bridge",
      "market",
      "windmill",
    ]);
    expect(getNewlyUnlockedAtDawn(2)).toEqual(["windmill"]);
    expect(getNewlyUnlockedAtDawn(3)).toEqual([]);
  });

  it("places a building on open meadow without stamping a cobble road in Play mode", () => {
    const world = createFoundingVillage();
    const card: VillageCard = {
      id: "open_meadow_cottage",
      kind: "cottage",
      color: "sage",
      charges: 1,
      maxCharges: 1,
    };
    const cmds = buildCommandsForCardPlacement(world, card, { gx: 4, gz: 10 });
    expect(cmds.map((command) => command.type)).toEqual(["place_building"]);
    const built = applyAll(world, cmds);
    expect(getBuildingAt(built, 4, 10)?.kind).toBe("cottage");
    const countPaths = (target: VillageWorld) =>
      Object.values(target.tiles).filter((entry) => entry.hasPath).length;
    expect(countPaths(built)).toBe(countPaths(world));
  });

  it("docks Dawn coin payout for buildings ruined during Dusk", () => {
    const world = createFoundingVillage();
    const withCottage = applyVillageCommand(world, {
      type: "place_building",
      id: "c_west",
      gx: 5,
      gz: 9,
      kind: "cottage",
      color: "sage",
    });
    const full = getDawnCoinBreakdown(withCottage, 0);
    const ruined = getDawnCoinBreakdown(withCottage, 1, ["c_west"]);
    expect(ruined.ruinedBuildingCount).toBe(1);
    expect(ruined.buildingCoins).toBeLessThan(full.buildingCoins);
  });

  it("prices walls at 1 coin per tile with a tight Day-1 purse", () => {
    expect(getPlayKitCost("cobble_road")).toBe(1);
    expect(getPlayKitCost("stone_wall")).toBe(1);
    expect(getPlayKitCost("pine_grove")).toBe(1);
    expect(getPlayKitCost("flower_bed")).toBe(1);
    expect(getPlayKitCost("terrace_hill")).toBe(1);
    // Starting coins (4) can buy a Cottage (3) + one wall tile (1), not a Watchtower (5).
    expect(
      getPlayKitCost("cottage") + getPlayKitCost("stone_wall")
    ).toBeLessThanOrEqual(STARTING_COINS);
    expect(getPlayKitCost("watchtower")).toBeGreaterThan(STARTING_COINS);
    expect(
      getPlayKitCost("cottage") + getPlayKitCost("watchtower")
    ).toBeGreaterThan(STARTING_COINS);
  });
});

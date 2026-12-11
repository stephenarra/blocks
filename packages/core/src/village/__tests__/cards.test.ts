import { describe, expect, it } from "vitest";
import {
  CARDS_PER_DUSK,
  DELIVERIES_PER_CARD,
  DUSK_DURATION_SEC,
  EMPTY_HAND_REFILL_SEC,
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
  consumeCardCharge,
  createInitialDeckState,
  cycleCardInHand,
  deriveVillageFeatures,
  drawNextVillageCard,
  getBuildingAt,
  getTileAt,
  getValidCellsForCard,
  isValidCardPlacement,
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
  cobble_road: 0.24,
  cottage: 0.18,
  stone_wall: 0.14,
  stone_bridge: 0.11,
  pine_grove: 0.09,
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
  it("publishes the nine playable cards with their charges and copy", () => {
    expect(VILLAGE_CARD_KINDS).toEqual([
      "cobble_road",
      "stone_bridge",
      "cottage",
      "market",
      "windmill",
      "stone_wall",
      "watchtower",
      "pine_grove",
      "terrace_hill",
    ]);
    expect(VILLAGE_HAND_SIZE).toBe(3);
    expect(DELIVERIES_PER_CARD).toBe(3);
    expect(EMPTY_HAND_REFILL_SEC).toBe(4);
    expect(CARDS_PER_DUSK).toBe(6);
    expect(DUSK_DURATION_SEC).toBe(18);

    expect(VILLAGE_CARD_DEFS.cobble_road).toMatchObject({
      label: "Cobble Path",
      maxCharges: 3,
      subtitle: "Draw 3 road tiles",
    });
    expect(VILLAGE_CARD_DEFS.stone_bridge).toMatchObject({
      label: "Stone Bridge",
      maxCharges: 1,
      subtitle: "Span water with a bridge",
    });
    expect(VILLAGE_CARD_DEFS.cottage).toMatchObject({
      label: "Cottage",
      maxCharges: 1,
      subtitle: "Homes & villagers",
    });
    expect(VILLAGE_CARD_DEFS.market).toMatchObject({
      label: "Market",
      maxCharges: 1,
      subtitle: "Trade hub & deliveries",
    });
    expect(VILLAGE_CARD_DEFS.windmill).toMatchObject({
      label: "Windmill",
      maxCharges: 1,
      subtitle: "Crafts goods & lanterns",
    });
    expect(VILLAGE_CARD_DEFS.stone_wall).toMatchObject({
      label: "Stone Wall",
      maxCharges: 3,
      subtitle: "Fortify · Cross path for gate",
    });
    expect(VILLAGE_CARD_DEFS.watchtower).toMatchObject({
      label: "Watchtower",
      maxCharges: 1,
      subtitle: "Guards the island at dusk",
    });
    expect(VILLAGE_CARD_DEFS.pine_grove).toMatchObject({
      label: "Pine Grove",
      maxCharges: 2,
      subtitle: "Plant swaying pines",
    });
    expect(VILLAGE_CARD_DEFS.terrace_hill).toMatchObject({
      label: "Raise Land",
      maxCharges: 2,
      subtitle: "Reclaim shore or lift hill",
    });

    for (const kind of VILLAGE_CARD_KINDS) {
      expect(VILLAGE_CARD_DEFS[kind].kind).toBe(kind);
    }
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
      duskRemaining: 0,
      cycleCount: 0,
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
  it("spends charges, completes the card once, and opens Dusk every sixth card", () => {
    const deck = createInitialDeckState(3);
    const road = deck.hand[0];
    expect(road?.kind).toBe("cobble_road");
    if (!road) return;

    const once = consumeCardCharge(deck, road.id);
    expect(once.cardCompleted).toBe(false);
    expect(once.triggeredDusk).toBe(false);
    expect(once.deck.hand[0]?.charges).toBe(2);
    expect(once.deck.cardsPlayed).toBe(0);
    expect(road.charges).toBe(3);
    expect(deck.hand[0]).toBe(road);

    const twice = consumeCardCharge(once.deck, road.id);
    expect(twice.deck.hand[0]?.charges).toBe(1);
    expect(twice.cardCompleted).toBe(false);

    const done = consumeCardCharge(twice.deck, road.id);
    expect(done.cardCompleted).toBe(true);
    expect(done.triggeredDusk).toBe(false);
    expect(done.deck.cardsPlayed).toBe(1);
    expect(done.deck.duskRemaining).toBe(0);
    expect(done.deck.hand.map((card) => card.id)).toEqual([
      deck.hand[1]?.id,
      deck.hand[2]?.id,
    ]);

    const missing = consumeCardCharge(done.deck, "missing");
    expect(missing.deck).toBe(done.deck);
    expect(missing.cardCompleted).toBe(false);
    expect(missing.triggeredDusk).toBe(false);
  });

  it("triggers Dusk only when the completed card lands on a quiet multiple of six", () => {
    const bridge = drawNextVillageCard(1, 1);
    const armed: VillageDeckState = {
      ...createInitialDeckState(1),
      cardsPlayed: CARDS_PER_DUSK - 1,
      hand: [bridge],
      duskRemaining: 0,
    };
    const dusk = consumeCardCharge(armed, bridge.id);
    expect(dusk.cardCompleted).toBe(true);
    expect(dusk.triggeredDusk).toBe(true);
    expect(dusk.deck.cardsPlayed).toBe(CARDS_PER_DUSK);
    expect(dusk.deck.duskRemaining).toBe(DUSK_DURATION_SEC);
    expect(dusk.deck.hand).toEqual([]);
    expect(armed.hand).toEqual([bridge]);
    expect(armed.cardsPlayed).toBe(5);

    const during: VillageDeckState = {
      ...dusk.deck,
      cardsPlayed: CARDS_PER_DUSK * 2 - 1,
      hand: [drawNextVillageCard(1, 4)],
      duskRemaining: 5,
    };
    const skipped = consumeCardCharge(during, during.hand[0]?.id ?? "");
    expect(skipped.triggeredDusk).toBe(false);
    expect(skipped.deck.duskRemaining).toBe(5);
    expect(skipped.deck.cardsPlayed).toBe(CARDS_PER_DUSK * 2);

    const after: VillageDeckState = { ...during, duskRemaining: 0 };
    const again = consumeCardCharge(after, after.hand[0]?.id ?? "");
    expect(again.triggeredDusk).toBe(true);
    expect(again.deck.duskRemaining).toBe(DUSK_DURATION_SEC);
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
    expect(cycled.cardsPlayed).toBe(0);
    expect(deck.drawCursor).toBe(3);
    expect(deck.hand[1]?.kind).toBe("stone_bridge");
    expect(cycleCardInHand(deck, "missing")).toBe(deck);
  });
});

describe("advanceDeckState", () => {
  it("draws from deliveries until the hand is full and remembers the remainder", () => {
    const deck: VillageDeckState = {
      ...createInitialDeckState(8),
      hand: [createInitialDeckState(8).hand[2] as VillageCard],
    };
    const stepped = advanceDeckState(deck, 4, 0.1);
    expect(stepped.duskEnded).toBe(false);
    expect(stepped.deck.hand).toHaveLength(2);
    expect(stepped.deck.hand[1]).toEqual(drawNextVillageCard(8, 3));
    expect(stepped.deck.lastDeliveryMilestone).toBe(DELIVERIES_PER_CARD);
    expect(stepped.deck.drawProgress).toBeCloseTo(1 / 3);
    expect(stepped.deck.drawCursor).toBe(4);
    expect(stepped.deck.emptyRefillTimer).toBe(0);
    expect(deck.hand).toHaveLength(1);

    const full = advanceDeckState(createInitialDeckState(8), 9, 0);
    expect(full.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(full.deck.lastDeliveryMilestone).toBe(0);
    expect(full.deck.drawProgress).toBe(1);
    expect(full.deck.drawCursor).toBe(VILLAGE_HAND_SIZE);

    const opened: VillageDeckState = {
      ...full.deck,
      hand: full.deck.hand.slice(0, 1),
    };
    const caught = advanceDeckState(opened, 9, 0);
    expect(caught.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(caught.deck.lastDeliveryMilestone).toBe(DELIVERIES_PER_CARD * 2);
    expect(caught.deck.drawCursor).toBe(VILLAGE_HAND_SIZE + 2);
    expect(caught.deck.drawProgress).toBe(1);
    expect(caught.deck.hand[1]).toEqual(drawNextVillageCard(8, 3));
    expect(caught.deck.hand[2]).toEqual(drawNextVillageCard(8, 4));
  });

  it("refills an empty hand after four seconds without spending a delivery", () => {
    const empty: VillageDeckState = {
      ...createInitialDeckState(2),
      hand: [],
      emptyRefillTimer: 0,
    };
    const partial = advanceDeckState(empty, 0, 1.5);
    expect(partial.deck.hand).toHaveLength(0);
    expect(partial.deck.emptyRefillTimer).toBe(1.5);
    expect(partial.deck.drawCursor).toBe(VILLAGE_HAND_SIZE);
    expect(partial.duskEnded).toBe(false);

    const refilled = advanceDeckState(partial.deck, 0, 2.5);
    expect(refilled.deck.hand).toEqual([drawNextVillageCard(2, 3)]);
    expect(refilled.deck.emptyRefillTimer).toBe(0);
    expect(refilled.deck.lastDeliveryMilestone).toBe(0);
    expect(refilled.deck.drawCursor).toBe(4);

    const holding: VillageDeckState = {
      ...createInitialDeckState(2),
      emptyRefillTimer: 3.5,
    };
    const reset = advanceDeckState(holding, 0, 1);
    expect(reset.deck.emptyRefillTimer).toBe(0);
    expect(reset.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);

    const raced: VillageDeckState = {
      ...createInitialDeckState(2),
      hand: [],
      emptyRefillTimer: 3.9,
    };
    const delivered = advanceDeckState(raced, DELIVERIES_PER_CARD, 1);
    expect(delivered.deck.hand).toEqual([drawNextVillageCard(2, 3)]);
    expect(delivered.deck.emptyRefillTimer).toBe(0);
    expect(delivered.deck.lastDeliveryMilestone).toBe(DELIVERIES_PER_CARD);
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
    expect(ending.deck.hand).toHaveLength(3);
    expect(ending.deck.hand[2]).toEqual(drawNextVillageCard(4, 3));
    expect(ending.deck.drawCursor).toBe(4);
    expect(ending.deck.drawProgress).toBe(0);

    const full = advanceDeckState({ ...base, duskRemaining: 0.2 }, 0, 1);
    expect(full.duskEnded).toBe(true);
    expect(full.deck.cycleCount).toBe(1);
    expect(full.deck.hand).toHaveLength(VILLAGE_HAND_SIZE);
    expect(full.deck.drawCursor).toBe(VILLAGE_HAND_SIZE);
    expect(full.deck.cardsPlayed).toBe(0);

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
    expect(stacked.deck.duskRemaining).toBe(0);
    expect(stacked.deck.emptyRefillTimer).toBe(0);
    expect(stacked.deck.hand).toEqual([
      drawNextVillageCard(4, 3),
      drawNextVillageCard(4, 4),
    ]);
    expect(stacked.deck.drawCursor).toBe(5);
    expect(both.hand).toEqual([]);
    expect(both.cycleCount).toBe(0);
  });
});

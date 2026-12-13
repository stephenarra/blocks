import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  describeVillageForLLM,
  interpretVillagePrompt,
  parseVillageCommandBatch,
} from "../ai";
import { applyVillageCommand, createStarterVillage } from "../rules";
import {
  VILLAGE_SCHEMA_VERSION,
  YJS_VILLAGE_ROOT,
  getBuildingAt,
  getTileAt,
  tileKey,
  type GridCoord,
  type VillageCommand,
  type VillageTile,
  type VillageWorld,
} from "../schema";
import {
  applyVillageCommandToYDoc,
  claimNextDeckCursorInYDoc,
  decodeVillageWorld,
  DEFAULT_VILLAGE_GAME_STATE,
  encodeVillageWorld,
  ensureVillageInYDoc,
  readVillageGameStateFromYDoc,
  readVillageWorldFromYDoc,
  updateVillageGameStateInYDoc,
  writeVillageWorldToYDoc,
} from "../yjs";

const meadow = (partial: Partial<VillageTile> = {}): VillageTile => ({
  terrain: "meadow",
  elevation: 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...partial,
});

const sampleIsland = (): VillageWorld => {
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 6; gz <= 12; gz += 1) {
    for (let gx = 2; gx <= 6; gx += 1) {
      tiles[tileKey(gx, gz)] = meadow();
    }
    for (let gx = 12; gx <= 16; gx += 1) {
      tiles[tileKey(gx, gz)] = meadow();
    }
  }
  for (let gx = 2; gx <= 6; gx += 1) {
    tiles[tileKey(gx, 9)] = meadow({ hasPath: true });
  }
  tiles[tileKey(14, 7)] = meadow({ terrain: "hill", elevation: 2 });
  tiles[tileKey(4, 12)] = meadow({ hasWall: true });
  tiles[tileKey(5, 12)] = meadow({ foliage: "flowers" });
  tiles[tileKey(8, 4)] = {
    terrain: "water",
    elevation: 0,
    hasPath: true,
    hasWall: false,
    foliage: "none",
  };

  return {
    version: VILLAGE_SCHEMA_VERSION,
    width: 20,
    height: 20,
    seed: 7,
    timeOfDay: "day",
    mode: "sandbox",
    tiles,
    buildings: {
      "lane-cottage": {
        id: "lane-cottage",
        gx: 15,
        gz: 11,
        kind: "cottage",
        color: "sage",
        floors: 1,
        roofStyle: "gable",
        rotation: 0,
      },
    },
  };
};

const expectSameVillage = (actual: VillageWorld, expected: VillageWorld) => {
  expect(actual.version).toBe(expected.version);
  expect(actual.width).toBe(expected.width);
  expect(actual.height).toBe(expected.height);
  expect(actual.seed).toBe(expected.seed);
  expect(actual.timeOfDay).toBe(expected.timeOfDay);
  expect(actual.mode).toBe(expected.mode);
  const height = Math.max(actual.height, expected.height);
  const width = Math.max(actual.width, expected.width);
  for (let gz = 0; gz < height; gz += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      expect(getTileAt(actual, gx, gz)).toEqual(getTileAt(expected, gx, gz));
    }
  }
  expect(Object.keys(actual.buildings).sort()).toEqual(
    Object.keys(expected.buildings).sort()
  );
  for (const id of Object.keys(expected.buildings)) {
    expect(actual.buildings[id]).toEqual(expected.buildings[id]);
  }
};

const applyAll = (world: VillageWorld, commands: VillageCommand[]): VillageWorld =>
  commands.reduce((current, command) => applyVillageCommand(current, command), world);

const syncDocs = (docA: Y.Doc, docB: Y.Doc) => {
  const updateA = Y.encodeStateAsUpdate(docA, Y.encodeStateVector(docB));
  const updateB = Y.encodeStateAsUpdate(docB, Y.encodeStateVector(docA));
  Y.applyUpdate(docA, updateB);
  Y.applyUpdate(docB, updateA);
};

const expectOneSentence = (reply: string) => {
  expect(reply.endsWith(".")).toBe(true);
  expect(reply.slice(0, -1).includes(".")).toBe(false);
  expect(reply.includes("\n")).toBe(false);
};

describe("village yjs", () => {
  it("round-trips a world through a Y.Doc and a base64 update", () => {
    const world = sampleIsland();
    const doc = new Y.Doc();
    expect(readVillageWorldFromYDoc(doc)).toBeNull();
    expect(doc.share.has("scene")).toBe(false);

    writeVillageWorldToYDoc(doc, world);
    const read = readVillageWorldFromYDoc(doc);
    expect(read).not.toBeNull();
    expectSameVillage(read as VillageWorld, world);

    const root = doc.getMap<unknown>(YJS_VILLAGE_ROOT);
    const tiles = root.get("tiles");
    expect(tiles).toBeInstanceOf(Y.Map);
    const tileMap = tiles as Y.Map<unknown>;
    expect(tileMap.size).toBe(71);
    for (const [, value] of tileMap.entries()) {
      const plain = value instanceof Y.Map ? value.toJSON() : value;
      expect(plain).not.toEqual({
        terrain: "water",
        elevation: 0,
        hasPath: false,
        hasWall: false,
        foliage: "none",
      });
    }
    expect(getTileAt(read as VillageWorld, 8, 4)).toMatchObject({
      terrain: "water",
      hasPath: true,
    });

    const decoded = decodeVillageWorld(encodeVillageWorld(world));
    expect(decoded).not.toBeNull();
    expectSameVillage(decoded as VillageWorld, world);
    expect(decodeVillageWorld("")).toBeNull();
    doc.destroy();
  });

  it("round-trips a starter preset without opening a scene map", () => {
    const starter = createStarterVillage("meadow_island", 3);
    const encoded = encodeVillageWorld(starter);
    const decoded = decodeVillageWorld(encoded);
    expect(decoded).not.toBeNull();
    expectSameVillage(decoded as VillageWorld, starter);

    const doc = new Y.Doc();
    const ensured = ensureVillageInYDoc(doc, "twin_rivers");
    expectSameVillage(ensured, createStarterVillage("twin_rivers"));
    applyVillageCommandToYDoc(doc, {
      type: "set_time_of_day",
      timeOfDay: "dusk",
    });
    const again = ensureVillageInYDoc(doc, "meadow_island");
    expect(again.timeOfDay).toBe("dusk");
    expect(doc.share.has("scene")).toBe(false);
    expect(doc.share.has(YJS_VILLAGE_ROOT)).toBe(true);
    doc.destroy();
  });

  it("merges disjoint concurrent edits and same-tile path plus wall", () => {
    const world = sampleIsland();
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    writeVillageWorldToYDoc(docA, world);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    applyVillageCommandToYDoc(
      docA,
      { type: "draw_path", cells: [{ gx: 9, gz: 8 }] },
      "player-a"
    );
    applyVillageCommandToYDoc(
      docB,
      {
        type: "place_building",
        id: "east-mill",
        gx: 13,
        gz: 8,
        kind: "mill",
        color: "ochre",
        floors: 2,
        roofStyle: "cone",
      },
      "player-b"
    );
    syncDocs(docA, docB);

    const mergedA = readVillageWorldFromYDoc(docA);
    const mergedB = readVillageWorldFromYDoc(docB);
    expect(mergedA).not.toBeNull();
    expect(mergedB).not.toBeNull();
    expectSameVillage(mergedA as VillageWorld, mergedB as VillageWorld);
    const merged = mergedA as VillageWorld;
    expect(getTileAt(merged, 9, 8)).toMatchObject({
      terrain: "water",
      hasPath: true,
    });
    expect(getBuildingAt(merged, 13, 8)?.kind).toBe("mill");
    expect(merged.buildings["lane-cottage"]).toEqual(world.buildings["lane-cottage"]);
    expect(getTileAt(merged, 4, 9).hasPath).toBe(true);

    const gateA = new Y.Doc();
    const gateB = new Y.Doc();
    writeVillageWorldToYDoc(gateA, world);
    Y.applyUpdate(gateB, Y.encodeStateAsUpdate(gateA));
    const cell: GridCoord = { gx: 4, gz: 10 };
    applyVillageCommandToYDoc(gateA, { type: "draw_path", cells: [cell] }, "path");
    applyVillageCommandToYDoc(gateB, { type: "draw_wall", cells: [cell] }, "wall");
    syncDocs(gateA, gateB);
    const gated = readVillageWorldFromYDoc(gateA) as VillageWorld;
    expectSameVillage(gated, readVillageWorldFromYDoc(gateB) as VillageWorld);
    expect(getTileAt(gated, cell.gx, cell.gz)).toMatchObject({
      terrain: "meadow",
      elevation: 1,
      hasPath: true,
      hasWall: true,
    });

    docA.destroy();
    docB.destroy();
    gateA.destroy();
    gateB.destroy();
  });

  it("applies a command inside one transaction and keeps the pure result", () => {
    const world = sampleIsland();
    const doc = new Y.Doc();
    writeVillageWorldToYDoc(doc, world);
    const origins: unknown[] = [];
    doc.on("afterTransaction", (transaction) => {
      origins.push(transaction.origin);
    });
    const command: VillageCommand = { type: "set_mode", mode: "flow" };
    const fromDoc = applyVillageCommandToYDoc(doc, command, "player-2");
    const fromPure = applyVillageCommand(world, command);
    expectSameVillage(fromDoc, fromPure);
    const read = readVillageWorldFromYDoc(doc);
    expect(read).not.toBeNull();
    expectSameVillage(read as VillageWorld, fromPure);
    expect(origins).toContain("player-2");
    doc.destroy();
  });

  it("shares room game state, keeps counters monotonic, and deals distinct cursors", () => {
    const empty = new Y.Doc();
    expect(readVillageGameStateFromYDoc(empty)).toEqual(DEFAULT_VILLAGE_GAME_STATE);
    expect(empty.share.has(YJS_VILLAGE_ROOT)).toBe(false);
    empty.destroy();

    const world = sampleIsland();
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    writeVillageWorldToYDoc(docA, world);
    syncDocs(docA, docB);

    const updated = updateVillageGameStateInYDoc(docA, {
      servedCount: 4,
      cardsPlayed: 2,
      duskRemaining: 9.5,
      dayElapsed: 22.5,
      cycleCount: 1,
      drawCursor: 6,
    });
    expect(updated).toEqual({
      deckSeed: 42,
      drawCursor: 6,
      servedCount: 4,
      cardsPlayed: 2,
      duskRemaining: 9.5,
      dayElapsed: 22.5,
      cycleCount: 1,
    });
    syncDocs(docA, docB);
    expect(readVillageGameStateFromYDoc(docB)).toEqual(readVillageGameStateFromYDoc(docA));
    expectSameVillage(readVillageWorldFromYDoc(docA) as VillageWorld, world);
    expectSameVillage(readVillageWorldFromYDoc(docB) as VillageWorld, world);

    updateVillageGameStateInYDoc(docB, { servedCount: 1, cardsPlayed: 1, drawCursor: 3 });
    syncDocs(docA, docB);
    expect(readVillageGameStateFromYDoc(docA)).toMatchObject({
      servedCount: 4,
      cardsPlayed: 2,
      drawCursor: 6,
    });

    updateVillageGameStateInYDoc(docA, { servedCount: 5, cardsPlayed: 3, duskRemaining: 2 });
    syncDocs(docA, docB);
    expect(readVillageGameStateFromYDoc(docB)).toMatchObject({
      servedCount: 5,
      cardsPlayed: 3,
      duskRemaining: 2,
      dayElapsed: 22.5,
      cycleCount: 1,
    });

    const rewound = updateVillageGameStateInYDoc(docA, { dayElapsed: 4 });
    expect(rewound.dayElapsed).toBe(4);
    expect(rewound.servedCount).toBe(5);
    expect(rewound.duskRemaining).toBe(2);
    updateVillageGameStateInYDoc(docA, { dayElapsed: Number.NaN });
    updateVillageGameStateInYDoc(docA, { dayElapsed: -2 });
    expect(readVillageGameStateFromYDoc(docA).dayElapsed).toBe(4);
    syncDocs(docA, docB);
    expect(readVillageGameStateFromYDoc(docB).dayElapsed).toBe(4);

    const first = claimNextDeckCursorInYDoc(docA);
    const second = claimNextDeckCursorInYDoc(docA);
    expect(first).toEqual({ seed: 42, startCursor: 6 });
    expect(second).toEqual({ seed: 42, startCursor: 7 });
    syncDocs(docA, docB);
    const third = claimNextDeckCursorInYDoc(docB, 2);
    expect(third).toEqual({ seed: 42, startCursor: 8 });
    syncDocs(docA, docB);
    expect(readVillageGameStateFromYDoc(docA).drawCursor).toBe(10);
    expect(readVillageGameStateFromYDoc(docB).drawCursor).toBe(10);
    expect(first.startCursor).not.toBe(third.startCursor);

    const reset = updateVillageGameStateInYDoc(docA, { deckSeed: 99 });
    expect(reset).toEqual({ ...DEFAULT_VILLAGE_GAME_STATE, deckSeed: 99 });
    syncDocs(docA, docB);
    expect(readVillageGameStateFromYDoc(docB)).toEqual(reset);
    expectSameVillage(readVillageWorldFromYDoc(docB) as VillageWorld, world);

    applyVillageCommandToYDoc(docB, { type: "set_mode", mode: "flow" });
    expect(readVillageGameStateFromYDoc(docB).deckSeed).toBe(99);
    syncDocs(docA, docB);
    expect(readVillageWorldFromYDoc(docA)?.mode).toBe("flow");
    expect(readVillageGameStateFromYDoc(docA)).toEqual(readVillageGameStateFromYDoc(docB));
    expect(readVillageGameStateFromYDoc(docA).deckSeed).toBe(99);

    const messy = new Y.Doc();
    const root = messy.getMap<unknown>(YJS_VILLAGE_ROOT);
    const game = new Y.Map<unknown>();
    game.set("deckSeed", "nope");
    game.set("servedCount", -3);
    game.set("cardsPlayed", Number.NaN);
    game.set("duskRemaining", Number.POSITIVE_INFINITY);
    game.set("dayElapsed", Number.NaN);
    game.set("drawCursor", 4);
    root.set("game", game);
    expect(readVillageGameStateFromYDoc(messy)).toEqual({
      ...DEFAULT_VILLAGE_GAME_STATE,
      drawCursor: 4,
    });
    expect(readVillageWorldFromYDoc(messy)).toBeNull();

    docA.destroy();
    docB.destroy();
    messy.destroy();
  });
});

describe("village architect", () => {
  const world = sampleIsland();

  it("describes a compact summary and parses command batches", () => {
    const summary = describeVillageForLLM(world);
    expect(summary.mode).toBe("sandbox");
    expect(summary.timeOfDay).toBe("day");
    expect(summary.landBounds).toEqual({
      minGx: 2,
      minGz: 6,
      maxGx: 16,
      maxGz: 12,
    });
    expect(summary.waterCellsCount).toBe(330);
    expect(summary.pathCount).toBe(6);
    expect(summary.wallCount).toBe(1);
    expect(summary.buildings).toEqual([
      {
        id: "lane-cottage",
        kind: "cottage",
        color: "sage",
        gx: 15,
        gz: 11,
        floors: 1,
      },
    ]);
    expect(summary.presets).toEqual([
      "meadow_island",
      "willow_bend",
      "twin_rivers",
      "harbor_cove",
      "hilltop_keep",
    ]);
    expect(summary.colors).toEqual(["terracotta", "sage", "ochre", "harbor"]);

    const examples = parseVillageCommandBatch(summary.commandExamples);
    expect(examples.ok).toBe(true);
    if (examples.ok) {
      const types = examples.commands.map((command) => command.type);
      expect(types).toEqual([
        "paint_terrain",
        "draw_path",
        "draw_wall",
        "place_building",
        "paint_foliage",
        "set_time_of_day",
        "load_preset",
      ]);
    }

    const wrapped = parseVillageCommandBatch({
      commands: [{ type: "set_time_of_day", timeOfDay: "dusk" }],
    });
    expect(wrapped).toEqual({
      ok: true,
      commands: [{ type: "set_time_of_day", timeOfDay: "dusk" }],
    });
    const invalid = parseVillageCommandBatch({ commands: [{ type: "nope" }] });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.length).toBeGreaterThan(0);
    expect(parseVillageCommandBatch({ preset: "harbor_cove" }).ok).toBe(false);
  });

  it("plans a bridge, hamlet, market square, forest, dusk, and presets", () => {
    const bridge = interpretVillagePrompt("build a stone bridge across the water", world);
    expectOneSentence(bridge.reply);
    const span = bridge.commands.find((command) => command.type === "draw_path");
    expect(span?.type).toBe("draw_path");
    if (span?.type === "draw_path") {
      expect(span.cells.some((cell) => getTileAt(world, cell.gx, cell.gz).terrain === "water")).toBe(true);
      expect(span.cells.some((cell) => cell.gx <= 6 && getTileAt(world, cell.gx, cell.gz).terrain !== "water")).toBe(true);
      expect(span.cells.some((cell) => cell.gx >= 12 && getTileAt(world, cell.gx, cell.gz).terrain !== "water")).toBe(true);
    }
    const bridged = applyAll(world, bridge.commands);
    expect(
      bridge.commands.some(
        (command) =>
          command.type === "draw_path" &&
          command.cells.some(
            (cell) =>
              getTileAt(world, cell.gx, cell.gz).terrain === "water" &&
              getTileAt(bridged, cell.gx, cell.gz).hasPath
          )
      )
    ).toBe(true);

    const hamlet = interpretVillagePrompt("a cozy hamlet of cottages", world);
    expectOneSentence(hamlet.reply);
    const cottages = hamlet.commands.filter(
      (command) => command.type === "place_building" && command.kind === "cottage"
    );
    expect(cottages.length).toBeGreaterThanOrEqual(2);
    expect(cottages.length).toBeLessThanOrEqual(3);
    const colors = new Set(cottages.map((command) => command.type === "place_building" && command.color));
    expect(colors.size).toBeGreaterThan(1);
    expect(hamlet.commands.some((command) => command.type === "draw_path")).toBe(true);
    for (const cottage of cottages) {
      if (cottage.type !== "place_building") continue;
      expect(getTileAt(world, cottage.gx, cottage.gz).terrain).not.toBe("water");
      expect(getBuildingAt(world, cottage.gx, cottage.gz)).toBeUndefined();
    }

    const market = interpretVillagePrompt("add a walled market square", world);
    expectOneSentence(market.reply);
    expect(market.commands.some((command) => command.type === "place_building" && command.kind === "market")).toBe(true);
    expect(market.commands.some((command) => command.type === "draw_wall")).toBe(true);
    expect(market.commands.some((command) => command.type === "draw_path")).toBe(true);
    const withMarket = applyAll(world, market.commands);
    const stall = Object.values(withMarket.buildings).find((building) => building.kind === "market");
    expect(stall).toBeTruthy();
    const gate = stall
      ? [-1, 0, 1].some((dz) =>
          [-1, 0, 1].some((dx) => {
            if (dx === 0 && dz === 0) return false;
            const tile = getTileAt(withMarket, stall.gx + dx, stall.gz + dz);
            return tile.hasPath && tile.hasWall && tile.terrain !== "water";
          })
        )
      : false;
    expect(gate).toBe(true);

    const forest = interpretVillagePrompt("plant a small forest", world);
    expectOneSentence(forest.reply);
    const grove = forest.commands.find(
      (command) => command.type === "paint_foliage" && command.foliage === "trees"
    );
    expect(grove?.type).toBe("paint_foliage");
    if (grove?.type === "paint_foliage") {
      expect(grove.cells.length).toBeGreaterThanOrEqual(4);
      for (const cell of grove.cells) {
        const tile = getTileAt(world, cell.gx, cell.gz);
        expect(tile.terrain === "meadow" || tile.terrain === "hill").toBe(true);
        expect(tile.hasPath).toBe(false);
        expect(tile.hasWall).toBe(false);
        expect(getBuildingAt(world, cell.gx, cell.gz)).toBeUndefined();
      }
    }
    const planted = applyAll(world, forest.commands);
    if (grove?.type === "paint_foliage") {
      for (const cell of grove.cells) {
        expect(getTileAt(planted, cell.gx, cell.gz).foliage).toBe("trees");
      }
    }

    const dusk = interpretVillagePrompt("make it dusk", world);
    expectOneSentence(dusk.reply);
    expect(dusk.commands).toEqual([{ type: "set_time_of_day", timeOfDay: "dusk" }]);
    expect(interpretVillagePrompt("night falls", world).commands).toEqual([
      { type: "set_time_of_day", timeOfDay: "dusk" },
    ]);

    expect(interpretVillagePrompt("load the harbor", world).commands).toEqual([
      { type: "load_preset", preset: "harbor_cove" },
    ]);
    expect(interpretVillagePrompt("twin rivers", world).commands).toEqual([
      { type: "load_preset", preset: "twin_rivers" },
    ]);
    expect(interpretVillagePrompt("a hilltop castle", world).commands).toEqual([
      { type: "load_preset", preset: "hilltop_keep" },
    ]);

    const surprise = interpretVillagePrompt("surprise me", world);
    expectOneSentence(surprise.reply);
    expect(surprise.commands.some((command) => command.type === "place_building" && command.kind === "cottage")).toBe(true);
    expect(surprise.commands.some((command) => command.type === "paint_foliage" && command.foliage === "flowers")).toBe(true);
    expect(surprise.commands.some((command) => command.type === "paint_foliage" && command.foliage === "trees")).toBe(true);
    expect(surprise.commands.some((command) => command.type === "draw_path")).toBe(true);

    for (const prompt of [
      "build a stone bridge across the water",
      "a cozy hamlet of cottages",
      "add a walled market square",
      "plant a small forest",
      "make it dusk",
      "load the harbor",
      "surprise me",
    ]) {
      const parsed = parseVillageCommandBatch(interpretVillagePrompt(prompt, world).commands);
      expect(parsed.ok).toBe(true);
    }
  });
});

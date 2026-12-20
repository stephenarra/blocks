import { describe, expect, it } from "vitest";
import {
  PALE_FOG_MAX_FADING_CELLS,
  PALE_FOG_MAX_LANTERN_SPOTS,
  STORYBOOK_MAX_ENTRIES,
  STORYBOOK_MOTIF_PIGMENT_HEX,
  STORYBOOK_MOTIFS,
  StorybookEntrySchema,
  VillageWorldSchema,
  appendStorybookEntry,
  applyVillageCommand,
  composeStorybookEntry,
  createFoundingVillage,
  createStarterVillage,
  decodeVillageWorld,
  encodeVillageWorld,
  evaluatePaleFog,
  paleFogTideDay,
  recordStorybookDay,
  withStorybookEntry,
  type StorybookEntry,
  type VillageWorld,
} from "../../index";

const founding = (seed = 42): VillageWorld => createFoundingVillage(seed);
const meadow = (seed = 7): VillageWorld => createStarterVillage("meadow_island", seed);

const addFarCottage = (
  world: VillageWorld,
  id = "far_cottage",
  gx = 14,
  gz = 11
): VillageWorld =>
  applyVillageCommand(world, {
    type: "place_building",
    id,
    gx,
    gz,
    kind: "cottage",
    color: "sage",
  });

const addConnectedCottage = (world: VillageWorld): VillageWorld =>
  applyVillageCommand(world, {
    type: "place_building",
    id: "hearth_cottage",
    gx: 4,
    gz: 7,
    kind: "cottage",
    color: "sage",
  });

const addOuterLandCell = (world: VillageWorld): VillageWorld => ({
  ...world,
  tiles: {
    ...world.tiles,
    "0,0": {
      terrain: "meadow",
      elevation: 1,
      hasPath: false,
      hasWall: false,
      foliage: "none",
    },
  },
});

const page = (overrides: Partial<StorybookEntry> = {}): StorybookEntry => ({
  day: 1,
  motif: "warm-hearth",
  lines: ["A warm page.", "The hearth held."],
  pigmentHex: STORYBOOK_MOTIF_PIGMENT_HEX["warm-hearth"],
  ...overrides,
});

describe("pale fog core rules", () => {
  it("is pure, deterministic, and returns a bounded reading shape", () => {
    const world = founding();
    const first = evaluatePaleFog(world);
    const second = evaluatePaleFog(world);
    expect(first).toEqual(second);
    expect(first.intensity).toBeGreaterThanOrEqual(0);
    expect(first.intensity).toBeLessThanOrEqual(1);
    expect(first.fadingCells.length).toBeLessThanOrEqual(
      PALE_FOG_MAX_FADING_CELLS
    );
    expect(first.heldLanternSpots.length).toBeLessThanOrEqual(
      PALE_FOG_MAX_LANTERN_SPOTS
    );
    expect(first.fogTide).toBe(paleFogTideDay(world));
    // Reading a world never mutates it. The founding glade already carries
    // its one seeded Day-1 river-shed pentimento stain.
    expect(world.storybookEntries).toBeUndefined();
    expect(world.pentimentoStains).toHaveLength(1);
  });

  it("fades an isolated cottage and raises intensity over a warmly connected island", () => {
    const connected = founding(1);
    const isolated = addFarCottage(connected);
    const warmReading = evaluatePaleFog(connected);
    const isolatedReading = evaluatePaleFog(isolated);
    expect(isolatedReading.intensity).toBeGreaterThan(warmReading.intensity);
    expect(isolatedReading.intensity).toBeGreaterThan(0.3);
    expect(
      isolatedReading.fadingCells.some(
        (cell) =>
          cell.buildingId === "far_cottage" &&
          cell.reason === "isolated-building" &&
          cell.gx === 14 &&
          cell.gz === 11 &&
          cell.severity > 0.4
      )
    ).toBe(true);
  });

  it("recedes when a bridged crossing reconciles the banks", () => {
    const reading = evaluatePaleFog(meadow());
    expect(reading.reconciledBridge).toBe(true);
    expect(reading.heldLanternSpots[0]).toMatchObject({ kind: "hearth" });
    expect(
      reading.heldLanternSpots.some((spot) => spot.kind === "bridge")
    ).toBe(true);
    expect(
      reading.heldLanternSpots.some((spot) => spot.kind === "hub")
    ).toBe(true);
    expect(reading.intensity).toBeLessThan(0.25);
  });

  it("does not reconcile an unconnected bridge tile", () => {
    const withStrayBridge = applyVillageCommand(founding(1), {
      type: "draw_path",
      cells: [{ gx: 11, gz: 3 }],
    });
    const reading = evaluatePaleFog(withStrayBridge);
    expect(reading.reconciledBridge).toBe(false);
    const bridge = reading.heldLanternSpots.find(
      (spot) => spot.kind === "bridge"
    );
    expect(bridge).toMatchObject({ gx: 11, gz: 3, strength: 0.55 });
  });

  it("marks exposed outer land cells as losing pigment", () => {
    const reading = evaluatePaleFog(addOuterLandCell(founding(1)));
    const edge = reading.fadingCells.find(
      (cell) => cell.gx === 0 && cell.gz === 0
    );
    expect(edge).toMatchObject({ reason: "exposed-edge" });
    expect(edge!.severity).toBeGreaterThan(0);
    expect(edge!.severity).toBeLessThan(0.5);
  });

  it("raises intensity gently on fog-tide days for the same layout", () => {
    const tideWorld = founding(0);
    const calmWorld = founding(1);
    expect(paleFogTideDay(tideWorld)).toBe(true);
    expect(paleFogTideDay(calmWorld)).toBe(false);
    const tide = evaluatePaleFog(tideWorld);
    const calm = evaluatePaleFog(calmWorld);
    expect(tide.fogTide).toBe(true);
    expect(calm.fogTide).toBe(false);
    expect(tide.intensity).toBeGreaterThan(calm.intensity);
    expect(tide.intensity - calm.intensity).toBeCloseTo(0.16, 2);
  });

  it("caps fading cells deterministically on an exposed map", () => {
    const base = founding(1);
    const tiles = { ...base.tiles };
    for (let gx = 0; gx < base.width; gx += 1) {
      for (const gz of [0, base.height - 1]) {
        tiles[`${gx},${gz}`] = {
          terrain: "meadow",
          elevation: 1,
          hasPath: false,
          hasWall: false,
          foliage: "none",
        };
      }
    }
    const world: VillageWorld = { ...base, tiles };
    const reading = evaluatePaleFog(world);
    expect(reading.fadingCells.length).toBe(PALE_FOG_MAX_FADING_CELLS);
    expect(reading.fadingCells).toEqual(evaluatePaleFog(world).fadingCells);
  });
});

describe("living illustrated storybook journal", () => {
  it("composes a deterministic, schema-valid two-line entry", () => {
    const world = meadow(7);
    const first = composeStorybookEntry(world, 3);
    const second = composeStorybookEntry(world, 3);
    expect(first).toEqual(second);
    expect(StorybookEntrySchema.parse(first)).toEqual(first);
    expect(STORYBOOK_MOTIFS).toContain(first.motif);
    expect(first.day).toBe(3);
    expect(first.lines).toHaveLength(2);
    expect(first.lines[0].length).toBeGreaterThan(10);
    expect(first.lines[1].length).toBeGreaterThan(8);
    expect(first.pigmentHex).toBe(STORYBOOK_MOTIF_PIGMENT_HEX[first.motif]);
  });

  it("writes a bridge-bread page when a reconciled bridge links market and cottages", () => {
    const world = meadow(7);
    const entry = composeStorybookEntry(world, 2);
    expect(entry.motif).toBe("bridge-bread");
    expect(entry.pigmentHex).toBe(STORYBOOK_MOTIF_PIGMENT_HEX["bridge-bread"]);
    expect(entry.lines[0]).toMatch(/bridge/i);
    expect(entry.lines[0]).toMatch(/bread/i);
    expect(entry.lines[1]).toMatch(/crisp|cottage|lane/i);
  });

  it("writes a lantern-fog page from fading cells and held lantern spots", () => {
    const world = addFarCottage(founding(0));
    const fog = evaluatePaleFog(world);
    expect(fog.intensity).toBeGreaterThanOrEqual(0.5);
    const entry = composeStorybookEntry(world, 4);
    expect(entry.motif).toBe("lantern-fog");
    expect(entry.lines[0]).toMatch(/fog/i);
    expect(entry.lines[0]).toMatch(/1 place/);
    expect(entry.lines[1]).toMatch(/lantern/i);
  });

  it("writes a faded-outline page only when a ghost-stain exists", () => {
    const world = applyVillageCommand(
      applyVillageCommand(meadow(7), {
        type: "remove_building",
        id: "market_east",
      }),
      {
        type: "draw_path",
        cells: [{ gx: 8, gz: 11 }],
        erase: true,
      }
    );
    expect(world.pentimentoStains).toHaveLength(1);
    const entry = composeStorybookEntry(world, 5);
    expect(entry.motif).toBe("pentimento-shed");
    expect(entry.pigmentHex).toBe(world.pentimentoStains![0]!.pigmentHex);
    expect(entry.lines[0]).toMatch(/market/i);
    expect(entry.lines[0]).toMatch(/faint wash/i);
  });

  it("writes a warm-hearth page for a connected hall and cottage", () => {
    const base = addConnectedCottage(founding(1));
    const world: VillageWorld = { ...base, pentimentoStains: undefined };
    const entry = composeStorybookEntry(world, 6);
    expect(entry.motif).toBe("warm-hearth");
    expect(entry.lines[0]).toMatch(/hall hearth/i);
    expect(entry.lines[0]).toMatch(/cottage/i);
    expect(entry.pigmentHex).toBe(STORYBOOK_MOTIF_PIGMENT_HEX["warm-hearth"]);
  });

  it("writes an unpainted-edge page grounded in a nearly blank island", () => {
    const clean: VillageWorld = {
      ...founding(1),
      pentimentoStains: undefined,
    };
    const entry = composeStorybookEntry(clean, 1);
    expect(entry.motif).toBe("unpainted-edge");
    expect(entry.lines[0]).toMatch(/1 building/i);
    expect(entry.lines[1]).toMatch(/sepia ink|edge|fog/i);
    const blank: VillageWorld = {
      ...founding(1),
      buildings: {},
      pentimentoStains: undefined,
    };
    const blankEntry = composeStorybookEntry(blank, 1);
    expect(blankEntry.motif).toBe("unpainted-edge");
    expect(blankEntry.lines[0]).toMatch(/blank/i);
  });

  it("replaces a day's page and caps the accumulated book at 24 entries", () => {
    let entries: StorybookEntry[] = [];
    for (let day = 1; day <= STORYBOOK_MAX_ENTRIES + 5; day += 1) {
      entries = appendStorybookEntry(entries, page({ day }));
    }
    expect(entries).toHaveLength(STORYBOOK_MAX_ENTRIES);
    expect(entries[0]!.day).toBe(6);
    expect(entries[entries.length - 1]!.day).toBe(
      STORYBOOK_MAX_ENTRIES + 5
    );

    const replaced = appendStorybookEntry(entries, page({
      day: 10,
      motif: "warm-hearth",
      lines: ["Replaced page.", "Second line."],
    }));
    expect(replaced).toHaveLength(STORYBOOK_MAX_ENTRIES);
    expect(replaced.filter((entry) => entry.day === 10)).toHaveLength(1);
    expect(replaced[replaced.length - 1]!.lines[0]).toBe("Replaced page.");
  });

  it("persists entries on the world, survives commands, and round-trips Yjs", () => {
    const base = founding(1);
    const recorded = recordStorybookDay(base, 1);
    expect(recorded.world.storybookEntries).toEqual([recorded.entry]);
    expect(base.storybookEntries).toBeUndefined();

    const withMoved = applyVillageCommand(recorded.world, {
      type: "set_time_of_day",
      timeOfDay: "dusk",
    });
    expect(withMoved.storybookEntries).toEqual([recorded.entry]);

    const decoded = decodeVillageWorld(encodeVillageWorld(withMoved));
    expect(decoded?.storybookEntries).toEqual([recorded.entry]);
    expect(VillageWorldSchema.parse(withMoved)).toEqual(withMoved);
  });

  it("appendStorybookEntry returns a fresh array when unchanged input already has the day", () => {
    const entries = [page({ day: 1 })];
    const next = withStorybookEntry(
      { ...founding(1), storybookEntries: entries },
      page({ day: 1, lines: ["New first.", "New second."] })
    );
    expect(next.storybookEntries).toHaveLength(1);
    expect(next.storybookEntries![0]!.lines[0]).toBe("New first.");
    expect(entries[0]!.lines[0]).toBe("A warm page.");
  });
});

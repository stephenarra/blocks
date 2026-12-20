import { describe, expect, it } from "vitest";
import {
  FOUNDING_RIVER_SHED_CELL,
  STORY_BEATS,
  WILLOW_POOL_ID,
  applyVillageCommand,
  buildFestivalPlacement,
  composeStorybookEntry,
  createFoundingVillage,
  createOpeningCast,
  decodeVillageWorld,
  encodeVillageWorld,
  evaluateCastPigmentStates,
  evaluateGladeStance,
  evaluateSafetyVsBecoming,
  getTileAt,
  getValidCellsForCard,
  hasBrookBridgeCrossing,
  isFoundingRiverShedStain,
  morningThought,
  personById,
  revealWillowPool,
  type VillageCard,
  type VillageWorld,
} from "../../index";

const bridgeCard: VillageCard = {
  id: "kit_stone_bridge",
  kind: "stone_bridge",
  charges: 1,
  maxCharges: 1,
};

const drawBridgeAt = (world: VillageWorld, gx: number, gz: number): VillageWorld =>
  applyVillageCommand(world, {
    type: "draw_path",
    cells: [{ gx, gz }],
  });

describe("Day-1 river-shed faded outline", () => {
  it("seeds the local Play founding glade with one faint stain on the riverbank", () => {
    const world = createFoundingVillage(42);
    expect(world.pentimentoStains).toHaveLength(1);
    const stain = world.pentimentoStains![0]!;
    expect(isFoundingRiverShedStain(stain)).toBe(true);
    expect(stain).toMatchObject({
      x: FOUNDING_RIVER_SHED_CELL.gx,
      z: FOUNDING_RIVER_SHED_CELL.gz,
      kind: "cottage",
      createdTick: 1,
    });
    // The stain sits beside the river, not under a standing building.
    const neighbors = [
      getTileAt(world, stain.x + 1, stain.z),
      getTileAt(world, stain.x - 1, stain.z),
      getTileAt(world, stain.x, stain.z + 1),
      getTileAt(world, stain.x, stain.z - 1),
    ];
    expect(neighbors.some((tile) => tile.terrain === "water")).toBe(true);
    expect(world.buildings.town_center).toBeDefined();
    expect(
      Object.values(world.buildings).some(
        (building) => building.gx === stain.x && building.gz === stain.z
      )
    ).toBe(false);
  });

  it("is deterministic, survives Yjs, and is covered by a new building on its cell", () => {
    const world = createFoundingVillage(42);
    expect(createFoundingVillage(42).pentimentoStains).toEqual(
      world.pentimentoStains
    );
    expect(
      decodeVillageWorld(encodeVillageWorld(world))?.pentimentoStains
    ).toEqual(world.pentimentoStains);

    const rebuilt = applyVillageCommand(world, {
      type: "place_building",
      id: "river_shed_rebuilt",
      gx: FOUNDING_RIVER_SHED_CELL.gx,
      gz: FOUNDING_RIVER_SHED_CELL.gz,
      kind: "cottage",
      color: "sage",
    });
    expect(rebuilt.buildings.river_shed_rebuilt).toBeDefined();
    expect(rebuilt.pentimentoStains).toBeUndefined();
    // Input world is never mutated.
    expect(world.pentimentoStains).toHaveLength(1);
  });
});

describe("Safety vs. Becoming spatial reading", () => {
  it("is pure and reads balanced, safety and becoming from real layout facts", () => {
    const founding = createFoundingVillage(42);
    const balanced = evaluateGladeStance(founding);
    expect(evaluateGladeStance(founding)).toEqual(balanced);
    expect(evaluateSafetyVsBecoming(founding)).toEqual(balanced);
    expect(balanced.stance).toBe("balanced");
    expect(balanced.signals.wallCells).toBe(0);
    expect(balanced.signals.bridgeCells).toBe(0);

    const walled = applyVillageCommand(founding, {
      type: "draw_wall",
      cells: [
        { gx: 6, gz: 10 },
        { gx: 7, gz: 8 },
      ],
    });
    const safety = evaluateGladeStance(walled);
    expect(safety.stance).toBe("safety");
    expect(safety.safetyScore).toBeGreaterThan(safety.becomingScore);
    expect(safety.signals.wallCells).toBe(2);

    const bridged = drawBridgeAt(founding, 9, 10);
    const becoming = evaluateGladeStance(bridged);
    expect(becoming.stance).toBe("becoming");
    expect(becoming.becomingScore).toBeGreaterThan(becoming.safetyScore);
    expect(becoming.signals.bridgeCells).toBe(1);

    const both = drawBridgeAt(walled, 9, 10);
    expect(evaluateGladeStance(both).stance).toBe("balanced");
  });

  it("surfaces the stance on the evening journal page and lines", () => {
    const world = createFoundingVillage(42);
    const entry = composeStorybookEntry(world, 1);
    expect(entry.stance).toBe("balanced");
    expect(entry.lines.join(" ")).toMatch(/balanced/i);

    const walled = applyVillageCommand(world, {
      type: "draw_wall",
      cells: [
        { gx: 6, gz: 10 },
        { gx: 7, gz: 8 },
      ],
    });
    const safetyEntry = composeStorybookEntry(walled, 2);
    expect(safetyEntry.stance).toBe("safety");
    expect(safetyEntry.lines[1]).toMatch(/safety/i);

    const bridged = drawBridgeAt(world, 9, 10);
    const becomingEntry = composeStorybookEntry(bridged, 2);
    expect(becomingEntry.stance).toBe("becoming");
    expect(becomingEntry.lines[1]).toMatch(/becoming/i);
  });
});

describe("Rook's immediate bridge bloom", () => {
  it("starts as an unpainted ink stranger across the river", () => {
    const world = createFoundingVillage(42);
    const otter = evaluateCastPigmentStates(world).otter;
    expect(otter.state).toBe("washed");
    expect(otter.saturation).toBeLessThan(0.3);
    expect(hasBrookBridgeCrossing(world)).toBe(false);
  });

  it("blooms on the bridge stroke without waiting for a market sale", () => {
    const world = createFoundingVillage(42);
    const cells = getValidCellsForCard(world, bridgeCard);
    const bridgeCell =
      cells.find((cell) => cell.gx === 9 && cell.gz === 10) ?? cells[0]!;
    const commands = buildFestivalPlacement(world, bridgeCard, bridgeCell);
    expect(commands.length).toBeGreaterThan(0);
    const bridged = commands.reduce(
      (current, command) => applyVillageCommand(current, command),
      world
    );
    expect(hasBrookBridgeCrossing(bridged)).toBe(true);
    // No market or mill was placed; the crossing itself brings Rook's color.
    expect(
      Object.values(bridged.buildings).some(
        (building) => building.kind === "market" || building.kind === "mill"
      )
    ).toBe(false);
    const otter = evaluateCastPigmentStates(bridged).otter;
    expect(otter.state).not.toBe("washed");
    expect(otter.state).toBe("crisp");

    // The cast reveal also brings Rook into the living cast on that stroke.
    const revealed = revealWillowPool(createOpeningCast(), bridged);
    expect(revealed.revealed).toContain(WILLOW_POOL_ID);
    expect(personById(revealed, "otter").present).toBe(true);
  });
});

describe("new storyline copy", () => {
  it("speaks in Oren, Finch, Milo and Rook instead of legacy species props", () => {
    const world = createFoundingVillage(42);
    const opening = morningThought(createOpeningCast(), world);
    expect(opening.text).toContain("Washing");
    expect(opening.text).toContain("pale mist");
    expect(opening.text).toContain("Bramwell hares");
    expect(opening.text).toContain("Oren");
    expect(opening.text).toContain("Clara");
    expect(opening.text).toContain("Finch");
    expect(opening.text).toContain("Pip");
    expect(opening.text).toContain("Harlan");
    expect(opening.text).toContain("Milo");
    expect(opening.text).toContain("Wren");
    expect(opening.text).toContain("Rook");
    expect(opening.text).toContain("faded ink");
    expect(opening.text).not.toMatch(
      /Rabbit|Hedgehog|Otter|Gideon|Mina|Bramble|Corbin|Alden|Tamsin|Rocco|red cloth|seedling|creel/i
    );
    expect(opening.text).not.toMatch(/\bbrook\b|\bgrove\b|\bloom\b|\bpentimento\b|Pale Fog|\bbread\b/i);
    expect(opening.hint).toBe(
      "Paint a Bridge across the river to bring Rook out of the mist, or build a Cottage to shelter the family."
    );

    const entry = composeStorybookEntry(world, 1);
    expect(entry.motif).toBe("pentimento-shed");
    expect(entry.lines[0]).toMatch(/river-shed/i);
    expect(entry.lines[0]).toMatch(/faded outline/i);
    expect(entry.lines[1]).toMatch(/riverbank/i);
    expect(entry.lines[1]).toContain("Oren");
    expect(entry.lines[1]).toContain("Finch");
    expect(entry.lines[1]).toContain("Rook");
    expect(entry.lines[1]).toMatch(/sepia ink/i);
    expect(entry.lines.join(" ")).not.toMatch(
      /Rabbit|Hedgehog|Otter|Gideon|Mina|Bramble|Corbin|Alden|Tamsin|Rocco|empty red cloth|seedling|creel/i
    );

    const beatCopy = STORY_BEATS.map((beat) =>
      [
        beat.title,
        beat.spatialConsequence,
        beat.spatialMemoryClause,
        ...beat.resolutions.map((resolution) => resolution.spatialMemoryClause),
      ].join(" ")
    ).join(" ");
    expect(beatCopy).not.toMatch(
      /Rabbit|Hedgehog|Otter|Badger|Gideon|Mina|Bramble|Corbin|Alden|Tamsin|Rocco|red cloth|seedling pot|creel/i
    );
    expect(beatCopy).not.toMatch(/\bbrook\b|\bgrove\b|\bloom\b|\bpentimento\b|Pale Fog/i);
    expect(beatCopy).toContain("Clara");
    expect(beatCopy).toContain("Oren");
    expect(beatCopy).toContain("Finch");
    expect(beatCopy).toContain("Pip");
    expect(beatCopy).toContain("Milo");
    expect(beatCopy).toContain("Wren");
    expect(beatCopy).toContain("Rook");
    expect(beatCopy).toMatch(/Washing/);
    expect(beatCopy).toMatch(/faded outline/);
    expect(beatCopy).toMatch(/safety|becoming/i);
  });
});

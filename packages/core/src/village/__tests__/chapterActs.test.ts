import { describe, expect, it } from "vitest";
import {
  applyVillageCommand,
  createFoundingVillage,
  evaluateChapter1Act,
  evaluatePaintedCanvas,
  hasBrookBridgeCrossing,
  type VillageBuildingKind,
  type VillageWorld,
} from "../../index";

const placeBuilding = (
  world: VillageWorld,
  id: string,
  kind: VillageBuildingKind,
  gx = 6,
  gz = 6
): VillageWorld =>
  applyVillageCommand(world, {
    type: "place_building",
    id,
    gx,
    gz,
    kind,
    color: "sage",
  });

/**
 * A quiet pocket of the valley with the founding hall and trail cleared, so a
 * cottage can stand without already reaching the river.
 */
const quietValley = (): VillageWorld => {
  const cleared = applyVillageCommand(createFoundingVillage(42), {
    type: "remove_building",
    id: "town_center",
  });
  return applyVillageCommand(cleared, {
    type: "draw_path",
    cells: [
      { gx: 5, gz: 8 },
      { gx: 6, gz: 8 },
      { gx: 6, gz: 9 },
      { gx: 7, gz: 9 },
    ],
    erase: true,
  });
};

const shelterWorld = (): VillageWorld =>
  placeBuilding(quietValley(), "test_cottage", "cottage", 14, 7);

const bridgeWorld = (world: VillageWorld): VillageWorld =>
  applyVillageCommand(world, {
    type: "draw_path",
    cells: [{ gx: 9, gz: 10 }],
  });

const riverbankTile = (
  world: VillageWorld
): { gx: number; gz: number } => {
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain === "water") continue;
    const [gx, gz] = key.split(",").map(Number) as [number, number];
    const adjacentToWater = [
      { gx: gx + 1, gz },
      { gx: gx - 1, gz },
      { gx, gz: gz + 1 },
      { gx, gz: gz - 1 },
    ].some(
      (neighbor) =>
        world.tiles[`${neighbor.gx},${neighbor.gz}`]?.terrain === "water"
    );
    if (adjacentToWater) return { gx, gz };
  }
  throw new Error("Expected the founding world to contain a riverbank tile");
};

describe("evaluateChapter1Act", () => {
  it("starts in Beat 1 with the family cold on the last green hill", () => {
    const world = createFoundingVillage(42);
    const act = evaluateChapter1Act(world);

    expect(act.act).toBe(1);
    expect(act.title).toBe("Part 1 · A Warm Shelter");
    expect(act.story).toContain(
      "A pale fog washed the color from the valley"
    );
    expect(act.story).toContain("cold on the last green hill");
    expect(act.goal).toBe("Paint a Warm Shelter so the family can rest.");
    expect(act.discovery).toBe(
      "The fog fades lonely places, but being together holds color."
    );
    expect(act.visibleCast).toEqual(["oren", "clara", "finch", "pip"]);
    expect(act.bridgeBuilt).toBe(false);
    expect(evaluateChapter1Act(world)).toEqual(act);
  });

  it("moves to Beat 2 when a Cottage becomes the family's warm shelter", () => {
    const world = shelterWorld();
    expect(evaluatePaintedCanvas(world).riverReached).toBe(false);
    const act = evaluateChapter1Act(world);

    expect(act.act).toBe(2);
    expect(act.title).toBe("Part 2 · The Way to the Water");
    expect(act.story).toContain("Grandpa Oren holds up Father's compass");
    expect(act.goal).toBe(
      "Paint a Lantern Path toward the blue river line."
    );
    expect(act.discovery).toBe(
      "Every painted stone pushes the white paper back and wakes the grass."
    );
    expect(act.visibleCast).toEqual(["oren", "clara", "finch", "pip"]);
    expect(act.bridgeBuilt).toBe(false);
  });

  it("moves to Beat 3 with the shelter and no river reach, bringing Milo, Wren, and Rook", () => {
    const world = shelterWorld();

    expect(evaluatePaintedCanvas(world).riverReached).toBe(false);
    const act = evaluateChapter1Act(world);

    expect(act.act).toBe(2);
    expect(act.visibleCast).toEqual(["oren", "clara", "finch", "pip"]);

    const withBank = applyVillageCommand(world, {
      type: "draw_path",
      cells: [riverbankTile(world)],
    });
    expect(evaluatePaintedCanvas(withBank).riverReached).toBe(true);
    expect(hasBrookBridgeCrossing(withBank)).toBe(false);

    const riverAct = evaluateChapter1Act(withBank);
    expect(riverAct.act).toBe(3);
    expect(riverAct.title).toBe("Part 3 · Friends on the River");
    expect(riverAct.story).toContain("Milo and Wren");
    expect(riverAct.goal).toBe(
      "Paint a Stone Bridge across the river to bring Rook into color."
    );
    expect(riverAct.discovery).toBe(
      "Across the water, Rook saw Father's lantern glowing upriver."
    );
    expect(riverAct.visibleCast).toEqual([
      "oren",
      "clara",
      "finch",
      "pip",
      "milo",
      "wren",
      "rook",
    ]);
    expect(riverAct.bridgeBuilt).toBe(false);
  });

  it("moves to Beat 4 with the celebration copy once the bridge spans the brook", () => {
    const world = bridgeWorld(createFoundingVillage(42));
    expect(hasBrookBridgeCrossing(world)).toBe(true);

    const act = evaluateChapter1Act(world);
    expect(act.act).toBe(4);
    expect(act.title).toBe("Together in Color");
    expect(act.story).toContain("The moment the bridge touches the far shore");
    expect(act.story).toContain("Rook blooms into full color");
    expect(act.goal).toBe(
      "Keep painting your cozy glade, or open your Journal to turn the page!"
    );
    expect(act.discovery).toBe(
      "Every bridge and warm hearth pushes the fog a little further back."
    );
    expect(act.visibleCast).toEqual([
      "oren",
      "clara",
      "finch",
      "pip",
      "milo",
      "wren",
      "rook",
    ]);
    expect(act.bridgeBuilt).toBe(true);
  });

  it("does not require a Market or Mill to reach the river", () => {
    const world = shelterWorld();
    const withBank = applyVillageCommand(world, {
      type: "draw_path",
      cells: [riverbankTile(world)],
    });
    expect(Object.values(withBank.buildings).map((b) => b.kind)).not.toContain(
      "market"
    );
    expect(Object.values(withBank.buildings).map((b) => b.kind)).not.toContain(
      "mill"
    );
    expect(evaluateChapter1Act(withBank).act).toBe(3);
  });
});

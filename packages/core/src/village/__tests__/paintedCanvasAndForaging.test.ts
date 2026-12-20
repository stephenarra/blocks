import { describe, expect, it } from "vitest";
import {
  INITIAL_CHAPTER1_SUPPLIES,
  PAINT_RADIUS_BY_KIND,
  addSupplies,
  applyVillageCommand,
  canAffordSupplies,
  castOtterStage,
  createFoundingVillage,
  evaluateForageNodes,
  evaluatePaintedCanvas,
  getBuildingSupplyCost,
  isTilePaintedOrFrontier,
  spendSupplies,
  tileKey,
  type VillageWorld,
} from "../../index";

const founding = (): VillageWorld => createFoundingVillage(42);

describe("Painted Canvas watercolor fog-of-war", () => {
  it("founds a small painted pocket around Town Hall with frontier around the edge", () => {
    const world = founding();
    const canvas = evaluatePaintedCanvas(world);
    const hall = world.buildings.town_center!;

    expect(evaluatePaintedCanvas(world)).toEqual(canvas);
    expect(canvas.paintCoverage).toBeGreaterThan(0);
    expect(canvas.paintCoverage).toBeLessThan(0.35);
    expect(canvas.paintedTiles.has(tileKey(hall.gx, hall.gz))).toBe(true);
    expect(canvas.paintedTiles.size).toBeGreaterThan(0);
    expect(canvas.paintedTiles.size).toBeLessThan(
      Object.keys(world.tiles).length
    );

    // Unpainted tiles exist far from the hall, and frontier tiles ring the pocket.
    const outsideKey = tileKey(18, 18);
    expect(canvas.paintedTiles.has(outsideKey)).toBe(false);
    expect(canvas.frontierTiles.has(outsideKey)).toBe(false);
    expect(canvas.frontierTiles.size).toBeGreaterThan(0);
    for (const key of canvas.frontierTiles) {
      expect(canvas.paintedTiles.has(key)).toBe(false);
    }
    const frontier = [...canvas.frontierTiles][0]!;
    const [fx, fz] = frontier.split(",").map(Number) as [number, number];
    expect(isTilePaintedOrFrontier(canvas, fx, fz)).toBe(true);
    expect(
      isTilePaintedOrFrontier(canvas, hall.gx, hall.gz)
    ).toBe(true);
    expect(isTilePaintedOrFrontier(canvas, 18, 18)).toBe(false);

    // Founding glade stays on the home bank of the brook.
    expect(canvas.farBankReached).toBe(false);
    expect(PAINT_RADIUS_BY_KIND.town_center).toBe(3.2);
  });

  it("expands paintedTiles and paintCoverage when a cottage or path is placed", () => {
    const world = founding();
    const before = evaluatePaintedCanvas(world);

    const withCottage = applyVillageCommand(world, {
      type: "place_building",
      id: "river_cottage",
      gx: 14,
      gz: 11,
      kind: "cottage",
      color: "sage",
    });
    const afterCottage = evaluatePaintedCanvas(withCottage);
    expect(afterCottage.paintedTiles.size).toBeGreaterThan(
      before.paintedTiles.size
    );
    expect(afterCottage.paintCoverage).toBeGreaterThan(before.paintCoverage);
    expect(afterCottage.paintedTiles.has(tileKey(14, 11))).toBe(true);
    expect(afterCottage.farBankReached).toBe(true);

    const withPath = applyVillageCommand(world, {
      type: "draw_path",
      cells: [
        { gx: 10, gz: 16 },
        { gx: 11, gz: 16 },
        { gx: 12, gz: 16 },
      ],
    });
    const afterPath = evaluatePaintedCanvas(withPath);
    expect(afterPath.paintedTiles.size).toBeGreaterThan(
      before.paintedTiles.size
    );
    expect(afterPath.paintCoverage).toBeGreaterThan(before.paintCoverage);
    expect(afterPath.paintedTiles.has(tileKey(12, 16))).toBe(true);
  });

  it("expands the painted canvas across Rook's far bank when a bridge spans the brook", () => {
    const world = founding();
    const rookCell = castOtterStage(world)?.cell;
    expect(rookCell).toBeDefined();
    const rookKey = tileKey(rookCell!.gx, rookCell!.gz);
    const before = evaluatePaintedCanvas(world);
    expect(before.paintedTiles.has(rookKey)).toBe(false);

    const bridged = applyVillageCommand(world, {
      type: "draw_path",
      cells: [{ gx: 9, gz: 10 }],
    });
    const after = evaluatePaintedCanvas(bridged);
    expect(after.paintedTiles.has(rookKey)).toBe(true);
    expect(
      after.anchors.some(
        (anchor) =>
          anchor.id === "bridge:far-bank" &&
          anchor.radius === PAINT_RADIUS_BY_KIND.bridge &&
          anchor.gx === rookCell!.gx &&
          anchor.gz === rookCell!.gz
      )
    ).toBe(true);
  });
});

describe("Tactile foraging and supplies", () => {
  it("returns forage nodes only inside painted tiles", () => {
    const world = founding();
    const canvas = evaluatePaintedCanvas(world);
    const nodes = evaluateForageNodes(world, canvas);

    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) {
      expect(canvas.paintedTiles.has(tileKey(node.gx, node.gz))).toBe(true);
    }
    const timber = nodes.filter((node) => node.kind === "timber");
    const driftwood = nodes.filter((node) => node.kind === "driftwood");
    expect(timber.length).toBeLessThanOrEqual(6);
    expect(driftwood.length).toBeLessThanOrEqual(4);
    for (const node of timber) {
      expect(node.gatherers).toEqual(["oren", "clara"]);
    }
    for (const node of driftwood) {
      expect(node.gatherers).toEqual(["milo", "wren"]);
    }
    expect(evaluateForageNodes(world, canvas)).toEqual(nodes);

    // A far-away tree outside the painted pocket never becomes a forage node.
    const farTree = applyVillageCommand(world, {
      type: "paint_foliage",
      cells: [{ gx: 18, gz: 18 }],
      foliage: "trees",
    });
    const farCanvas = evaluatePaintedCanvas(farTree);
    expect(farCanvas.paintedTiles.has(tileKey(18, 18))).toBe(false);
    const farNodes = evaluateForageNodes(farTree, farCanvas);
    expect(
      farNodes.some((node) => node.gx === 18 && node.gz === 18)
    ).toBe(false);
  });

  it("manages supplies accurately and prices buildings", () => {
    expect(INITIAL_CHAPTER1_SUPPLIES).toEqual({
      timber: 3,
      driftwood: 0,
      warmth: 3,
    });
    expect(getBuildingSupplyCost("cottage")).toEqual({
      timber: 2,
      driftwood: 0,
      warmth: 1,
    });
    expect(getBuildingSupplyCost("wall")).toEqual({
      timber: 2,
      driftwood: 0,
      warmth: 0,
    });
    expect(getBuildingSupplyCost("tower")).toEqual({
      timber: 2,
      driftwood: 0,
      warmth: 0,
    });
    expect(getBuildingSupplyCost("mill")).toEqual({
      timber: 2,
      driftwood: 0,
      warmth: 1,
    });
    expect(getBuildingSupplyCost("market")).toEqual({
      timber: 2,
      driftwood: 0,
      warmth: 1,
    });
    expect(getBuildingSupplyCost("bridge")).toEqual({
      timber: 2,
      driftwood: 3,
      warmth: 2,
    });
    for (const free of ["path", "tree", "flower", "mystery"]) {
      expect(getBuildingSupplyCost(free)).toEqual({
        timber: 0,
        driftwood: 0,
        warmth: 0,
      });
    }

    const cottageCost = getBuildingSupplyCost("cottage");
    expect(canAffordSupplies(INITIAL_CHAPTER1_SUPPLIES, cottageCost)).toBe(
      true
    );
    expect(
      canAffordSupplies(INITIAL_CHAPTER1_SUPPLIES, getBuildingSupplyCost("bridge"))
    ).toBe(false);

    const afterCottage = spendSupplies(INITIAL_CHAPTER1_SUPPLIES, cottageCost);
    expect(afterCottage).toEqual({ timber: 1, driftwood: 0, warmth: 2 });
    expect(INITIAL_CHAPTER1_SUPPLIES).toEqual({
      timber: 3,
      driftwood: 0,
      warmth: 3,
    });

    const gathered = addSupplies(afterCottage, { timber: 2, driftwood: 3 });
    expect(gathered).toEqual({ timber: 3, driftwood: 3, warmth: 2 });
    expect(addSupplies(gathered, { warmth: 1 })).toEqual({
      timber: 3,
      driftwood: 3,
      warmth: 3,
    });
  });
});

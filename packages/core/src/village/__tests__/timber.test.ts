import { describe, expect, it } from "vitest";
import {
  FESTIVAL_KIT,
  VillageWorldSchema,
  applyVillageCommand,
  buildFestivalPlacement,
  buildVillagePathGraph,
  createFoundingVillage,
  finishTimberSite,
  getBuildingAt,
  getTileAt,
  getValidCellsForCard,
  isBridgeTile,
  isTimberReserved,
  marketGardenCells,
  planTimberPlacement,
  timberRoute,
  tileKey,
  type GridCoord,
  type TimberSite,
  type VillageCard,
  type VillageCardKind,
  type VillageWorld,
} from "../index";

const cardFor = (kind: VillageCardKind, color?: VillageCard["color"]): VillageCard => ({
  id: `timber_${kind}`,
  kind,
  charges: 1,
  maxCharges: 1,
  ...(color ? { color } : {}),
});

const placeInstant = (
  world: VillageWorld,
  kind: VillageCardKind,
  cell: GridCoord,
  color?: VillageCard["color"]
): VillageWorld => {
  const card = cardFor(kind, color);
  expect(FESTIVAL_KIT).toContain(kind);
  expect(planTimberPlacement(world, card, cell)).toBeNull();
  const commands = buildFestivalPlacement(world, card, cell);
  expect(commands.length).toBeGreaterThan(0);
  return commands.reduce(
    (current, command) => applyVillageCommand(current, command),
    world
  );
};

const clearAllTrees = (world: VillageWorld): VillageWorld => {
  const trees: GridCoord[] = [];
  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      if (getTileAt(world, gx, gz).foliage === "trees") {
        trees.push({ gx, gz });
      }
    }
  }
  return applyVillageCommand(world, {
    type: "paint_foliage",
    cells: trees,
    foliage: "none",
  });
};

const makeOpeningWorld = (): VillageWorld => {
  let world = createFoundingVillage(42);
  // Mill-first opening beside the brook: all four cards use starter materials.
  world = placeInstant(world, "windmill", { gx: 8, gz: 9 }, "sage");
  world = placeInstant(world, "cottage", { gx: 7, gz: 10 }, "terracotta");
  world = placeInstant(world, "market", { gx: 3, gz: 9 }, "ochre");
  world = placeInstant(world, "cottage", { gx: 7, gz: 6 }, "sage");
  return world;
};

const expectAdjacentPath = (path: readonly GridCoord[]) => {
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1]!;
    const to = path[index]!;
    expect(Math.abs(to.gx - from.gx)).toBeLessThanOrEqual(1);
    expect(Math.abs(to.gz - from.gz)).toBeLessThanOrEqual(1);
    expect(from.gx === to.gx && from.gz === to.gz).toBe(false);
  }
};

const siteOf = (world: VillageWorld): TimberSite => {
  const sites = world.timberSites ?? [];
  expect(sites.length).toBeGreaterThan(0);
  return sites[sites.length - 1]!;
};

describe("local Play timber expansion sites", () => {
  it("uses hall starter materials for the opening, then appends timber sites", () => {
    const opening = makeOpeningWorld();
    const buildings = Object.values(opening.buildings);
    expect(buildings.filter((b) => b.kind === "cottage")).toHaveLength(2);
    expect(buildings.filter((b) => b.kind === "market")).toHaveLength(1);
    expect(buildings.filter((b) => b.kind === "mill")).toHaveLength(1);
    expect(opening.timberSites).toBeUndefined();

    const market = buildings.find((b) => b.kind === "market")!;
    for (const bed of marketGardenCells(market)) {
      expect(getTileAt(opening, bed.gx, bed.gz).foliage).toBe("flowers");
    }

    const thirdCottage = planTimberPlacement(
      opening,
      cardFor("cottage"),
      { gx: 2, gz: 5 }
    );
    expect(thirdCottage).not.toBeNull();
    expect(opening.timberSites).toBeUndefined();
    const site = siteOf(thirdCottage!);
    expect(site).toMatchObject({
      gx: 2,
      gz: 5,
      kind: "cottage",
    });
    expect(site.source).not.toBeNull();
    expect(getTileAt(thirdCottage!, site.source!.gx, site.source!.gz).foliage).toBe(
      "trees"
    );
    expect(getBuildingAt(thirdCottage!, 2, 5)).toBeUndefined();
    // No automatic cobble lane is stamped; the site stays reachable over meadow.
    expect(getTileAt(thirdCottage!, 2, 6).hasPath).toBe(false);

    const secondWindmill = planTimberPlacement(
      opening,
      cardFor("windmill"),
      { gx: 7, gz: 5 }
    );
    expect(secondWindmill).not.toBeNull();
    expect(siteOf(secondWindmill!)).toMatchObject({
      gx: 7,
      gz: 5,
      kind: "windmill",
    });
    const finishedWindmill = finishTimberSite(
      secondWindmill!,
      siteOf(secondWindmill!).id
    );
    expect(getBuildingAt(finishedWindmill, 7, 5)?.kind).toBe("mill");

    // Non-timber cards never become sites; every bridge always does.
    expect(
      planTimberPlacement(opening, cardFor("cobble_road"), { gx: 2, gz: 5 })
    ).toBeNull();
    const bridge = planTimberPlacement(
      createFoundingVillage(42),
      cardFor("stone_bridge"),
      { gx: 9, gz: 9 }
    );
    expect(bridge).not.toBeNull();
    expect(siteOf(bridge!).kind).toBe("stone_bridge");
  });

  it("preserves a planned market's kitchen beds through completion", () => {
    let world = createFoundingVillage(42);
    world = placeInstant(world, "market", { gx: 6, gz: 3 }, "ochre");

    const planned = planTimberPlacement(
      world,
      cardFor("market"),
      { gx: 7, gz: 3 }
    );
    expect(planned).not.toBeNull();
    const site = siteOf(planned!);
    expect(site.kind).toBe("market");
    expect(site.rotation).toBe(0);
    expect(getBuildingAt(planned!, 7, 3)).toBeUndefined();
    const beds = marketGardenCells({
      gx: site.gx,
      gz: site.gz,
      rotation: site.rotation ?? 0,
    });
    expect(beds).toEqual([
      { gx: 8, gz: 3 },
      { gx: 9, gz: 3 },
    ]);
    for (const bed of beds) {
      expect(getTileAt(planned!, bed.gx, bed.gz).foliage).toBe("flowers");
    }

    const finished = finishTimberSite(planned!, site.id);
    const market = getBuildingAt(finished, 7, 3);
    expect(market).toMatchObject({ kind: "market", rotation: 0 });
    expect(finished.timberSites).toEqual([]);
    for (const bed of beds) {
      expect(getTileAt(finished, bed.gx, bed.gz).foliage).toBe("flowers");
    }
  });

  it("finishes a site using the exact source tree stored on the site", () => {
    const opening = makeOpeningWorld();
    const planned = planTimberPlacement(
      opening,
      cardFor("cottage"),
      { gx: 2, gz: 5 }
    )!;
    const site = siteOf(planned);
    // Point the site at a different real tree than the nearest one, as when
    // the delivered source is updated by the simulation.
    const otherTree: GridCoord = { gx: 4, gz: 4 };
    expect(getTileAt(planned, otherTree.gx, otherTree.gz).foliage).toBe("trees");
    const exactWorld: VillageWorld = {
      ...planned,
      timberSites: (planned.timberSites ?? []).map((entry) =>
        entry.id === site.id ? { ...entry, source: otherTree } : entry
      ),
    };

    const finished = finishTimberSite(exactWorld, site.id);
    expect(getTileAt(finished, otherTree.gx, otherTree.gz).foliage).toBe("none");
    expect(getTileAt(finished, 3, 5).foliage).toBe("trees");
    expect(getBuildingAt(finished, 2, 5)).toMatchObject({
      kind: "cottage",
      gx: 2,
      gz: 5,
    });
    expect(finished.timberSites).toEqual([]);
  });

  it("reserves site and source cells and keeps lanes and beds off them", () => {
    const opening = makeOpeningWorld();
    const planned = planTimberPlacement(
      opening,
      cardFor("cottage"),
      { gx: 2, gz: 5 }
    )!;
    const site = siteOf(planned);
    expect(isTimberReserved(planned, { gx: 2, gz: 5 })).toBe(true);
    expect(isTimberReserved(planned, site.source!)).toBe(true);
    expect(isTimberReserved(planned, { gx: 18, gz: 18 })).toBe(false);

    // A second placement on the occupied site tile is not planned.
    expect(
      planTimberPlacement(planned, cardFor("cottage"), { gx: 2, gz: 5 })
    ).toBeNull();
    expect(planned.timberSites).toHaveLength(1);

    const next = planTimberPlacement(
      planned,
      cardFor("stone_bridge"),
      { gx: 9, gz: 9 }
    );
    expect(next).not.toBeNull();
    expect(next!.timberSites).toHaveLength(2);
    expect(next!.timberSites![0]).toEqual(site);
    expect(siteOf(next!).kind).toBe("stone_bridge");

    // One occupied site and one reserved source stay untouched by an instant
    // market placement, and no automatic cobble lane is stamped across them.
    const blocked: VillageWorld = {
      ...createFoundingVillage(42),
      timberSites: [
        {
          id: "block_site",
          gx: 6,
          gz: 5,
          kind: "cottage",
          source: { gx: 3, gz: 5 },
        },
      ],
    };
    const commands = buildFestivalPlacement(
      blocked,
      cardFor("market"),
      { gx: 6, gz: 3 }
    );
    expect(commands.some((command) => command.type === "place_building")).toBe(
      true
    );
    const lanes = commands
      .filter((command) => command.type === "draw_path")
      .flatMap((command) => (command.type === "draw_path" ? command.cells : []));
    expect(lanes).not.toContainEqual({ gx: 6, gz: 5 });
    expect(lanes).not.toContainEqual({ gx: 3, gz: 5 });
    const planted = commands
      .filter((command) => command.type === "paint_foliage")
      .flatMap((command) =>
        command.type === "paint_foliage" ? command.cells : []
      );
    expect(planted).not.toContainEqual({ gx: 6, gz: 5 });
    expect(planted).not.toContainEqual({ gx: 3, gz: 5 });

    const bedBlocked: VillageWorld = {
      ...createFoundingVillage(42),
      timberSites: [
        {
          id: "block_bed",
          gx: 7,
          gz: 3,
          kind: "cottage",
          source: null,
        },
      ],
    };
    const bedCommands = buildFestivalPlacement(
      bedBlocked,
      cardFor("market"),
      { gx: 6, gz: 3 }
    );
    expect(
      bedCommands.some(
        (command) =>
          command.type === "paint_foliage" &&
          command.cells.some((cell) => cell.gx === 7 && cell.gz === 3)
      )
    ).toBe(false);
  });

  it("routes to lanes, blocks when cut, and resolves newly planted groves", () => {
    const opening = makeOpeningWorld();
    const planned = planTimberPlacement(
      opening,
      cardFor("cottage"),
      { gx: 2, gz: 5 }
    )!;
    const site = siteOf(planned);
    const graph = buildVillagePathGraph(planned);
    const route = timberRoute(planned, site, graph);
    expect(route).not.toBeNull();
    expect(route!.source).toEqual({ gx: 3, gz: 5 });
    expect(route!.path[0]).toEqual(route!.source);
    expect(route!.path[route!.path.length - 1]).toEqual({ gx: 2, gz: 6 });
    expectAdjacentPath(route!.path);
    expect(route!.path).not.toContainEqual({ gx: 2, gz: 5 });
    for (const coord of route!.path) {
      const tile = getTileAt(planned, coord.gx, coord.gz);
      expect(tile.terrain === "water" && !tile.hasPath).toBe(false);
    }

    const cut = applyVillageCommand(planned, {
      type: "paint_foliage",
      cells: [{ gx: 2, gz: 6 }],
      foliage: "trees",
    });
    expect(timberRoute(cut, site, buildVillagePathGraph(cut))).toBeNull();
    const restored = applyVillageCommand(cut, {
      type: "paint_foliage",
      cells: [{ gx: 2, gz: 6 }],
      foliage: "none",
    });
    expect(timberRoute(restored, site, buildVillagePathGraph(restored))).toEqual(
      route
    );

    // With no trees at plan time the site waits with no source. Planting a
    // pine grove on reachable ground restores the route.
    const bare = clearAllTrees(opening);
    const waiting = planTimberPlacement(bare, cardFor("cottage"), {
      gx: 2,
      gz: 5,
    })!;
    const waitingSite = siteOf(waiting);
    expect(waitingSite.source).toBeNull();
    expect(
      timberRoute(waiting, waitingSite, buildVillagePathGraph(waiting))
    ).toBeNull();

    const planted = applyVillageCommand(waiting, {
      type: "paint_foliage",
      cells: [{ gx: 3, gz: 5 }],
      foliage: "trees",
    });
    const plantedRoute = timberRoute(
      planted,
      waitingSite,
      buildVillagePathGraph(planted)
    );
    expect(plantedRoute).not.toBeNull();
    expect(plantedRoute!.source).toEqual({ gx: 3, gz: 5 });
    expect(plantedRoute!.path).toEqual([
      { gx: 3, gz: 5 },
      { gx: 3, gz: 6 },
      { gx: 2, gz: 6 },
    ]);
    expect(
      getValidCellsForCard(waiting, cardFor("pine_grove")).some(
        (cell) => cell.gx === 3 && cell.gz === 5
      )
    ).toBe(true);
  });

  it("does not claim a tree reserved by another pending site", () => {
    const opening = makeOpeningWorld();
    const planned = planTimberPlacement(
      opening,
      cardFor("cottage"),
      { gx: 2, gz: 5 }
    )!;
    const site = siteOf(planned);
    const unreservedSite: TimberSite = { ...site, source: null };
    const withOther: VillageWorld = {
      ...planned,
      timberSites: [
        unreservedSite,
        {
          id: "other_site",
          gx: 7,
          gz: 1,
          kind: "cottage",
          source: { gx: 3, gz: 5 },
        },
      ],
    };
    const route = timberRoute(
      withOther,
      unreservedSite,
      buildVillagePathGraph(withOther)
    );
    expect(route).not.toBeNull();
    expect(route!.source).not.toEqual({ gx: 3, gz: 5 });
    expect(
      getTileAt(withOther, route!.source.gx, route!.source.gz).foliage
    ).toBe("trees");
    expectAdjacentPath(route!.path);
  });

  it("delivers to a bridge's near bank without crossing the unbuilt tile", () => {
    const fresh = createFoundingVillage(42);
    const planned = planTimberPlacement(fresh, cardFor("stone_bridge"), {
      gx: 9,
      gz: 9,
    })!;
    const site = siteOf(planned);
    expect(site.kind).toBe("stone_bridge");
    const bridgeCell = getTileAt(planned, 9, 9);
    expect(bridgeCell.terrain).toBe("water");
    expect(bridgeCell.hasPath).toBe(false);
    // No approach lane is auto-stamped; the near bank stays open meadow.
    expect(getTileAt(planned, 8, 9).hasPath).toBe(false);

    const route = timberRoute(planned, site, buildVillagePathGraph(planned));
    expect(route).not.toBeNull();
    expect(route!.path).not.toContainEqual({ gx: 9, gz: 9 });
    const end = route!.path[route!.path.length - 1]!;
    expect(Math.abs(end.gx - 9) + Math.abs(end.gz - 9)).toBe(1);
    expect(getTileAt(planned, end.gx, end.gz).terrain).not.toBe("water");
    expectAdjacentPath(route!.path);

    // A tree on the far bank cannot teleport over the unbuilt deck.
    const bare = clearAllTrees(planned);
    const bareSite: TimberSite = { ...site, source: null };
    const bareWorld: VillageWorld = {
      ...bare,
      timberSites: [bareSite],
    };
    const farBank = applyVillageCommand(bareWorld, {
      type: "paint_foliage",
      cells: [{ gx: 10, gz: 9 }],
      foliage: "trees",
    });
    expect(farBank.tiles[tileKey(10, 9)]?.foliage).toBe("trees");
    expect(
      timberRoute(farBank, bareSite, buildVillagePathGraph(farBank))
    ).toBeNull();

    // A planted near-bank tree completes the route and the bridge builds.
    const nearBank = applyVillageCommand(farBank, {
      type: "paint_foliage",
      cells: [{ gx: 8, gz: 8 }],
      foliage: "trees",
    });
    const nearRoute = timberRoute(
      nearBank,
      bareSite,
      buildVillagePathGraph(nearBank)
    );
    expect(nearRoute).not.toBeNull();
    expect(nearRoute!.source).toEqual({ gx: 8, gz: 8 });
    expect(nearRoute!.path).toEqual([
      { gx: 8, gz: 8 },
      { gx: 8, gz: 9 },
    ]);

    const ready: VillageWorld = {
      ...nearBank,
      timberSites: [{ ...bareSite, source: nearRoute!.source }],
    };
    const finished = finishTimberSite(ready, bareSite.id);
    const deck = getTileAt(finished, 9, 9);
    expect(deck.hasPath).toBe(true);
    expect(isBridgeTile(deck)).toBe(true);
    expect(finished.timberSites).toEqual([]);
    expect(getTileAt(finished, 8, 8).foliage).toBe("none");
    expect(getTileAt(finished, 10, 9).foliage).toBe("trees");
  });

  it("round-trips pending sites through the village schema", () => {
    const opening = makeOpeningWorld();
    const planned = planTimberPlacement(
      opening,
      cardFor("cottage"),
      { gx: 2, gz: 5 }
    )!;
    expect(VillageWorldSchema.parse(planned)).toEqual(planned);
    expect(VillageWorldSchema.parse(opening)).toEqual(opening);
  });
});

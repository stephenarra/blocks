import { describe, expect, it } from "vitest";
import {
  WILLOW_POOL_ID,
  advanceStory,
  applyVillageCommand,
  buildFestivalPlacement,
  buildVillagePathGraph,
  canTurnPage,
  createFoundingVillage,
  createOpeningCast,
  createVillageSimState,
  entriesReach,
  inspectVillageDiagnostics,
  isWaitingFact,
  isValidCardPlacement,
  nextPageFact,
  personById,
  resolveEvening,
  stepVillageSim,
  willowPool,
  type CastState,
  type GridCoord,
  type VillageCard,
  type VillageCardKind,
  type VillageSimState,
  type VillageWorld,
} from "../index";

const SEED = 42;
const DT = 0.1;

const kitCard = (kind: VillageCardKind): VillageCard => ({
  id: `kit_${kind}`,
  kind,
  charges: 1,
  maxCharges: 1,
});

const placeCard = (
  world: VillageWorld,
  kind: VillageCardKind,
  gx: number,
  gz: number
): VillageWorld => {
  const card = kitCard(kind);
  const cell = { gx, gz };
  expect(isValidCardPlacement(world, card, cell)).toBe(true);
  const commands = buildFestivalPlacement(world, card, cell);
  expect(commands.length).toBeGreaterThan(0);
  return commands.reduce(
    (current, command) => applyVillageCommand(current, command),
    world
  );
};

interface LocalPlayState {
  world: VillageWorld;
  cast: CastState;
  sim: VillageSimState;
  undoStack: VillageWorld[];
}

const createLocalPlay = (): LocalPlayState => ({
  world: createFoundingVillage(SEED),
  cast: createOpeningCast(),
  sim: createVillageSimState(),
  undoStack: [],
});

/** Mirrors local Play placement: every brush card is free, snapshot for undo. */
const placePlay = (
  play: LocalPlayState,
  kind: VillageCardKind,
  gx: number,
  gz: number
): LocalPlayState => {
  const world = placeCard(play.world, kind, gx, gz);
  return {
    ...play,
    world,
    undoStack: [...play.undoStack, structuredClone(play.world)],
  };
};

const undoPlay = (play: LocalPlayState): LocalPlayState => {
  const previous = play.undoStack[play.undoStack.length - 1];
  if (!previous) throw new Error("No local Play undo snapshot");
  return {
    ...play,
    world: structuredClone(previous),
    undoStack: play.undoStack.slice(0, -1),
  };
};

const reachable = (
  graph: ReturnType<typeof buildVillagePathGraph>,
  fromId: string,
  toId: string
): boolean =>
  entriesReach(
    graph,
    graph.buildingEntries[fromId] ?? [],
    graph.buildingEntries[toId] ?? []
  );

const connectWillowPool = (world: VillageWorld): VillageWorld => {
  const site = willowPool(world);
  if (!site) throw new Error("Founding island is missing the willow pool");
  const goal = { gx: site.bankGx, gz: site.bankGz };
  const start = { gx: 7, gz: 9 };
  const steps = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  const previous = new Map<string, string>();
  const queue = [`${start.gx},${start.gz}`];
  previous.set(queue[0]!, "");
  while (queue.length > 0) {
    const current = queue.shift()!;
    const [gx, gz] = current.split(",").map(Number);
    if (gx === goal.gx && gz === goal.gz) break;
    for (const [dx, dz] of steps) {
      const nx = gx! + dx;
      const nz = gz! + dz;
      const key = `${nx},${nz}`;
      if (previous.has(key)) continue;
      const tile = world.tiles[key];
      if (!tile || (tile.terrain === "hill" && !tile.hasPath)) continue;
      previous.set(key, current);
      queue.push(key);
    }
  }
  const cells: GridCoord[] = [];
  let cursor: string | undefined = `${goal.gx},${goal.gz}`;
  while (cursor) {
    const [gx, gz] = cursor.split(",").map(Number);
    cells.push({ gx: gx!, gz: gz! });
    const prior: string | undefined = previous.get(cursor);
    if (!prior) break;
    cursor = prior;
  }
  expect(cells.length).toBeGreaterThan(1);
  return applyVillageCommand(world, { type: "draw_path", cells });
};

describe("founding island pacing and economy curves", () => {
  it("Optimal Bread Opening: market, mill and household build a real bread route, pay only on arrival, and resolve Rabbit within the bound", () => {
    let play = createLocalPlay();
    expect(play.world.mode).toBe("flow");
    expect(canTurnPage(play.cast, play.world)).toBe(false);
    expect(nextPageFact(play.cast, play.world)).toBeNull();

    // Market, mill and cottage are all free to place and open the bread lane.
    play = placePlay(play, "market", 7, 8);
    play = placePlay(play, "windmill", 7, 10);
    play = placePlay(play, "cottage", 7, 6);

    const market = Object.values(play.world.buildings).find(
      (building) => building.kind === "market"
    )!;
    const mill = Object.values(play.world.buildings).find(
      (building) => building.kind === "mill"
    )!;
    const cottage = Object.values(play.world.buildings).find(
      (building) => building.kind === "cottage"
    )!;
    const hall = play.world.buildings.town_center!;
    expect(market).toBeDefined();
    expect(mill).toBeDefined();
    expect(cottage).toBeDefined();

    const graph = buildVillagePathGraph(play.world);
    expect(reachable(graph, hall.id, market.id)).toBe(true);
    expect(reachable(graph, market.id, mill.id)).toBe(true);
    expect(reachable(graph, market.id, cottage.id)).toBe(true);
    expect(nextPageFact(play.cast, play.world)).toBe("rabbit-fed-bread");
    expect(canTurnPage(play.cast, play.world)).toBe(true);

    const maxSeconds = 60;
    const maxSteps = Math.round(maxSeconds / DT);
    let sim = play.sim;
    let firstResolvableAt: number | null = null;
    let firstWelcomeAt: number | null = null;
    let firstSaleAt: number | null = null;
    let saleDeliveredDelta = -1;
    let salePending: number | undefined;
    let firstMarketArrivalAt: number | null = null;
    let arrivalDeliveredDelta = -1;

    for (
      let step = 0;
      step < maxSteps && firstMarketArrivalAt === null;
      step += 1
    ) {
      const deliveredBefore = sim.treasury.delivered;
      const soldBefore = sim.production.totals.sold;

      sim = stepVillageSim(sim, play.world, DT, graph, true, 15);

      if (
        firstResolvableAt === null &&
        canTurnPage(play.cast, play.world)
      ) {
        firstResolvableAt = sim.elapsed;
      }
      if (
        firstWelcomeAt === null &&
        sim.treasury.delivered > deliveredBefore &&
        sim.recentDeliveries.some(
          (event) =>
            event.at === sim.elapsed &&
            event.id.startsWith("hall-garden-")
        )
      ) {
        firstWelcomeAt = sim.elapsed;
      }
      if (
        firstSaleAt === null &&
        sim.production.totals.sold > soldBefore
      ) {
        firstSaleAt = sim.elapsed;
        saleDeliveredDelta = sim.treasury.delivered - deliveredBefore;
        salePending = sim.treasury.pending[market.id];
        // A sale queues a pouch at the market; it does not pay the hall yet.
        expect(saleDeliveredDelta).toBe(0);
        expect(salePending).toBeGreaterThanOrEqual(1);
      }
      if (
        firstMarketArrivalAt === null &&
        sim.recentDeliveries.some(
          (event) =>
            event.at === sim.elapsed &&
            event.id.startsWith("hall-market-")
        )
      ) {
        firstMarketArrivalAt = sim.elapsed;
        arrivalDeliveredDelta = sim.treasury.delivered - deliveredBefore;
        // The pouch pays two when the courier arrives.
        expect(arrivalDeliveredDelta).toBe(2);
        expect(sim.treasury.hasTraded).toBe(true);
        expect(sim.treasury.pending[market.id]).toBeUndefined();
      }
    }

    expect(firstResolvableAt).not.toBeNull();
    expect(firstResolvableAt!).toBeLessThanOrEqual(maxSeconds);
    expect(firstWelcomeAt).not.toBeNull();
    expect(firstWelcomeAt!).toBeLessThanOrEqual(7);
    expect(firstSaleAt).not.toBeNull();
    expect(firstSaleAt!).toBeLessThanOrEqual(maxSeconds);
    expect(firstMarketArrivalAt).not.toBeNull();
    expect(firstMarketArrivalAt!).toBeLessThanOrEqual(maxSeconds);
    expect(firstMarketArrivalAt!).toBeGreaterThan(firstSaleAt!);
    expect(salePending).toBeGreaterThanOrEqual(1);
    expect(saleDeliveredDelta).toBe(0);
    expect(arrivalDeliveredDelta).toBe(2);

    expect(nextPageFact(play.cast, play.world)).toBe("rabbit-fed-bread");
    const evening = advanceStory(play.cast, play.world);
    expect(isWaitingFact(evening.lastFact)).toBe(false);
    expect(evening.lastFact).toBe("rabbit-fed-bread");
    expect(evening.day).toBe(2);
    expect(evening.focusId).toBe("hedgehog");
  });

  it("Clumsy Opening: a missing mill leaves Rabbit waiting until it is placed free", () => {
    let play = createLocalPlay();
    play = placePlay(play, "market", 7, 8);
    play = placePlay(play, "cottage", 7, 6);
    play = placePlay(play, "cottage", 5, 10);
    play = placePlay(play, "flower_bed", 7, 1);

    expect(nextPageFact(play.cast, play.world)).toBeNull();
    expect(canTurnPage(play.cast, play.world)).toBe(false);
    const waiting = advanceStory(play.cast, play.world);
    expect(waiting.day).toBe(1);
    expect(waiting.lastFact).toBeNull();
    expect(waiting.focusId).toBe("rabbit");
    const evening = resolveEvening(play.cast, play.world);
    expect(evening.lastFact).toBe("still-hungry");
    expect(isWaitingFact(evening.lastFact)).toBe(true);

    const completed = placePlay(play, "windmill", 7, 10);
    expect(nextPageFact(completed.cast, completed.world)).toBe(
      "rabbit-fed-bread"
    );
    expect(canTurnPage(completed.cast, completed.world)).toBe(true);
    const recovered = advanceStory(completed.cast, completed.world);
    expect(recovered.lastFact).toBe("rabbit-fed-bread");
    expect(recovered.day).toBe(2);
    expect(isWaitingFact(recovered.lastFact)).toBe(false);
  });

  it("Clumsy Opening: a disconnected market leaves Rabbit waiting and undo restores the island for a clean opening", () => {
    let play = createLocalPlay();
    play = placePlay(play, "market", 5, 5);

    const diagnostics = inspectVillageDiagnostics(play.world);
    expect(diagnostics.connectedDestinations).toEqual([]);
    expect(
      diagnostics.disconnectedBuildings.some(
        (building) => building.kind === "market"
      )
    ).toBe(true);
    expect(nextPageFact(play.cast, play.world)).toBeNull();
    expect(canTurnPage(play.cast, play.world)).toBe(false);
    const waiting = advanceStory(play.cast, play.world);
    expect(waiting.day).toBe(1);
    expect(waiting.lastFact).toBeNull();
    expect(waiting.focusId).toBe("rabbit");
    expect(resolveEvening(play.cast, play.world).lastFact).toBe("still-hungry");

    const undone = undoPlay(play);
    expect(Object.values(undone.world.buildings).map((b) => b.kind)).toEqual([
      "town_center",
    ]);
    expect(inspectVillageDiagnostics(undone.world).disconnectedBuildings).toEqual(
      []
    );
    expect(nextPageFact(undone.cast, undone.world)).toBeNull();

    let recovered = undone;
    recovered = placePlay(recovered, "market", 7, 8);
    recovered = placePlay(recovered, "windmill", 7, 10);
    recovered = placePlay(recovered, "cottage", 7, 6);
    expect(nextPageFact(recovered.cast, recovered.world)).toBe(
      "rabbit-fed-bread"
    );
    expect(canTurnPage(recovered.cast, recovered.world)).toBe(true);
    const evening = advanceStory(recovered.cast, recovered.world);
    expect(evening.lastFact).toBe("rabbit-fed-bread");
    expect(isWaitingFact(evening.lastFact)).toBe(false);
  });

  it("Route Divergence: bread and willow-pool routes write distinct evening facts and cast state", () => {
    const opening = createOpeningCast();
    const founding = createFoundingVillage(SEED);
    expect(nextPageFact(opening, founding)).toBeNull();
    expect(isWaitingFact(resolveEvening(opening, founding).lastFact)).toBe(true);

    let bread = createLocalPlay();
    bread = placePlay(bread, "market", 7, 8);
    bread = placePlay(bread, "windmill", 7, 10);
    bread = placePlay(bread, "cottage", 7, 6);
    expect(nextPageFact(opening, bread.world)).toBe("rabbit-fed-bread");
    const breadCast = advanceStory(opening, bread.world);
    expect(breadCast.lastFact).toBe("rabbit-fed-bread");
    expect(breadCast.day).toBe(2);
    expect(breadCast.focusId).toBe("hedgehog");
    expect(personById(breadCast, "rabbit")).toMatchObject({
      fedBy: "bread",
      settled: true,
      helpedBy: null,
    });
    expect(personById(breadCast, "hedgehog")).toMatchObject({
      present: true,
      helpedBy: "rabbit",
    });
    expect(personById(breadCast, "otter").present).toBe(false);

    const fishWorld = connectWillowPool(createFoundingVillage(SEED));
    expect(nextPageFact(opening, fishWorld)).toBe("rabbit-fed-fish");
    const fishCast = advanceStory(opening, fishWorld);
    expect(fishCast.lastFact).toBe("rabbit-fed-fish");
    expect(fishCast.day).toBe(2);
    expect(fishCast.focusId).toBe("otter");
    expect(fishCast.revealed).toContain(WILLOW_POOL_ID);
    expect(personById(fishCast, "rabbit")).toMatchObject({
      fedBy: "fish",
      helpedBy: "otter",
      settled: true,
    });
    expect(personById(fishCast, "otter")).toMatchObject({
      present: true,
      home: "far-bank",
    });

    expect(fishCast.lastFact).not.toBe(breadCast.lastFact);
    expect(fishCast.focusId).not.toBe(breadCast.focusId);
    expect(fishCast).not.toEqual(breadCast);
  });
});

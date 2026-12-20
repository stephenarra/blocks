import { describe, expect, it } from "vitest";
import {
  advanceStory,
  applyVillageCommand,
  buildFestivalPlacement,
  buildingPose,
  canTurnPage,
  castHedgehogStage,
  castOtterStage,
  castRabbitStage,
  createFoundingVillage,
  createOpeningCast,
  getTileAt,
  gridToWorldXZ,
  isPersonFed,
  isWaitingFact,
  makeAgent,
  morningThought,
  nextPageFact,
  personById,
  personCell,
  CastStateSchema,
  rabbitFedBy,
  rabbitLiveAnswer,
  rabbitMood,
  resolveCastIdentity,
  resolveEvening,
  revealWillowPool,
  willowPool,
  type CastState,
  type VillageCard,
  type VillageCardKind,
  type VillageWorld,
} from "../index";

const card = (kind: VillageCardKind): VillageCard => ({
  id: `day_${kind}`,
  kind,
  charges: 1,
  maxCharges: 1,
});

const place = (world: VillageWorld, kind: VillageCardKind, gx: number, gz: number) => {
  const commands = buildFestivalPlacement(world, card(kind), { gx, gz });
  expect(commands.length).toBeGreaterThan(0);
  return commands.reduce((current, command) => applyVillageCommand(current, command), world);
};

describe("a day with three people", () => {
  it("opens on the Day 1 story at the river bend", () => {
    const world = createFoundingVillage();
    const cast = createOpeningCast();
    const thought = morningThought(cast, world);

    expect(thought).toMatchObject({ personId: "rabbit", kind: "hungry-lane" });
    expect(thought.text).toContain("Washing");
    expect(thought.text).toContain("pale mist");
    expect(thought.text).toContain("Bramwell hares");
    expect(thought.text).toContain("Oren");
    expect(thought.text).toContain("Clara");
    expect(thought.text).toContain("Finch");
    expect(thought.text).toContain("Pip");
    expect(thought.text).toContain("Harlan");
    expect(thought.text).toContain("Milo");
    expect(thought.text).toContain("Wren");
    expect(thought.text).toContain("river dock");
    expect(thought.text).toContain("Rook");
    expect(thought.text).toContain("faded ink");
    expect(thought.text).toContain("river bend");
    expect(thought.text).not.toMatch(/bread/i);
    expect(thought.text).not.toMatch(/\bbrook\b|\bgrove\b|\bloom\b|\bpentimento\b|Pale Fog/i);
    expect(thought.hint).toBe(
      "Paint a Bridge across the river to bring Rook out of the mist, or build a Cottage to shelter the family."
    );
    expect(personById(cast, "otter").present).toBe(false);
    expect(personById(cast, "hedgehog").present).toBe(false);
    expect(willowPool(world)?.bankGx).toBeTypeOf("number");
  });

  it("feeds the rabbit with bread and brings the hedgehog to the edge", () => {
    let world = createFoundingVillage();
    world = place(world, "market", 7, 8);
    world = place(world, "windmill", 7, 10);
    const next = resolveEvening(createOpeningCast(), world);

    expect(next.lastFact).toBe("rabbit-fed-bread");
    expect(next.day).toBe(2);
    expect(next.focusId).toBe("hedgehog");
    expect(personById(next, "rabbit")).toMatchObject({ fedBy: "bread", settled: true });
    expect(personById(next, "hedgehog").present).toBe(true);
    expect(morningThought(next, world)).toMatchObject({
      kind: "needs-door",
      hint: "Rook has stepped into color! Build a Cottage or Watermill to anchor the river bend.",
    });
    world = place(world, "cottage", 7, 6);
    const housed = resolveEvening(next, world);
    expect(housed.lastFact).toBe("hedgehog-housed");
    expect(personById(housed, "hedgehog")).toMatchObject({ door: true, home: "green" });
    expect(morningThought(housed, world).kind).toBe("tend-garden");
  });

  it("does not turn the page until the rabbit can eat", () => {
    const world = createFoundingVillage();
    const cast = createOpeningCast();
    expect(advanceStory(cast, world)).toBe(cast);
    expect(cast.day).toBe(1);
  });

  it("offers a page turn only when the island can settle the thought", () => {
    let world = createFoundingVillage();
    const cast = createOpeningCast();
    expect(canTurnPage(cast, world)).toBe(false);
    expect(nextPageFact(cast, world)).toBeNull();
    world = place(world, "market", 7, 8);
    world = place(world, "windmill", 7, 10);
    expect(nextPageFact(cast, world)).toBe("rabbit-fed-bread");
    expect(canTurnPage(cast, world)).toBe(true);
    expect(isWaitingFact("still-hungry")).toBe(true);
    expect(isWaitingFact(null)).toBe(true);
    expect(isWaitingFact("rabbit-fed-bread")).toBe(false);
  });

  it("feeds the rabbit with fish once the pool joins the hall", () => {
    let world = createFoundingVillage();
    const site = willowPool(world)!;
    const goal = { gx: site.bankGx, gz: site.bankGz };
    const start = { gx: 7, gz: 9 };
    const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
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
    const cells: { gx: number; gz: number }[] = [];
    let cursor: string | undefined = `${goal.gx},${goal.gz}`;
    while (cursor) {
      const [gx, gz] = cursor.split(",").map(Number);
      cells.push({ gx: gx!, gz: gz! });
      const prior: string | undefined = previous.get(cursor);
      if (!prior) break;
      cursor = prior;
    }
    expect(cells.length).toBeGreaterThan(1);
    world = applyVillageCommand(world, { type: "draw_path", cells });
    const next = resolveEvening(createOpeningCast(), world);
    expect(next.lastFact).toBe("rabbit-fed-fish");
    expect(next.focusId).toBe("otter");
    expect(personById(next, "rabbit")).toMatchObject({ fedBy: "fish", helpedBy: "otter" });
    expect(morningThought(next, world).text).toContain("Rook");
  });
});

describe("the cast rabbit at the door", () => {
  it("does not count a missing fedBy as fed", () => {
    const world = createFoundingVillage();
    const opening = createOpeningCast();
    expect(rabbitFedBy(opening)).toBeNull();
    expect(rabbitMood(opening)).toBe("hungry");
    const missing = {
      ...opening,
      people: opening.people.map((person) =>
        person.id === "rabbit" ? { ...person, fedBy: undefined } : person
      ),
    } as unknown as CastState;
    expect(isPersonFed(personById(missing, "rabbit"))).toBe(false);
    expect(rabbitFedBy(missing)).toBeNull();
    expect(rabbitMood(missing)).toBe("hungry");
    expect(morningThought(missing, world).kind).toBe("hungry-lane");

    const bread = {
      ...opening,
      people: opening.people.map((person) =>
        person.id === "rabbit" ? { ...person, fedBy: "bread" as const } : person
      ),
    };
    const fish = {
      ...opening,
      people: opening.people.map((person) =>
        person.id === "rabbit" ? { ...person, fedBy: "fish" as const } : person
      ),
    };
    expect(rabbitFedBy(bread)).toBe("bread");
    expect(rabbitMood(bread)).toBe("fed");
    expect(rabbitFedBy(fish)).toBe("fish");
    expect(rabbitMood(fish)).toBe("fed");
  });

  it("keeps the named rabbit's identity across a dispatched trip", () => {
    const world = createFoundingVillage();
    const before = resolveCastIdentity(world.seed, "rabbit");
    const first = makeAgent(world, 1, {
      color: "terracotta",
      homeId: "town_center",
      targetId: "town_center",
      path: [
        { gx: 5, gz: 8 },
        { gx: 6, gz: 8 },
      ],
      personId: "rabbit",
    });
    const second = makeAgent(world, 2, {
      color: "ochre",
      homeId: "town_center",
      targetId: "town_center",
      path: [
        { gx: 6, gz: 8 },
        { gx: 5, gz: 8 },
      ],
      personId: "rabbit",
    });
    for (const trip of [first, second]) {
      expect(trip.species).toBe(before.species);
      expect(trip.personality).toBe(before.personality);
      expect(trip.traitSeed).toBe(before.traitSeed);
      expect(trip.name).toBe(before.name);
      expect(trip.favoriteDish).toBe(before.favoriteDish);
    }
    expect(resolveCastIdentity(world.seed, "rabbit")).toEqual(before);
    // Anonymous traffic still rolls its own fresh identity.
    const anonymous = makeAgent(world, 3, {
      color: "sage",
      homeId: "town_center",
      targetId: "town_center",
      path: [{ gx: 5, gz: 8 }],
    });
    expect(anonymous.name).toBeTruthy();
  });

  it("stages the cast rabbit on open meadow outside the hall, clear of entrance and traffic", () => {
    const world = createFoundingVillage();
    const hall = world.buildings.town_center!;
    const spot = castRabbitStage(world)!;
    expect(spot).not.toBeNull();
    const pose = buildingPose(hall, world.width, world.height);
    const foot = pose.project(0.425, 1.02);
    const doorDistance = Math.hypot(spot.x - foot[0], spot.z - foot[1]);
    expect(doorDistance).toBeGreaterThan(1.2);
    expect(doorDistance).toBeLessThan(2.6);
    for (const [gx, gz] of [
      [5, 8],
      [6, 8],
      [6, 9],
      [7, 9],
    ] as const) {
      const [laneX, laneZ] = gridToWorldXZ(gx, gz, world.width, world.height);
      expect(Math.hypot(spot.x - laneX, spot.z - laneZ)).toBeGreaterThan(0.65);
    }
    const anchor = {
      gx: Math.round(spot.x + (world.width - 1) / 2),
      gz: Math.round(spot.z + (world.height - 1) / 2),
    };
    const tile = getTileAt(world, anchor.gx, anchor.gz);
    expect(tile.terrain).toBe("meadow");
    expect(tile.hasPath).toBe(false);
    expect(tile.foliage).toBe("none");
    // Without cast facts the stable hallway pose faces out from the door and
    // listens down the lane with its ear/head rather than showing its back.
    expect(spot.rotY).toBeCloseTo(pose.yaw, 5);
    expect(spot.attention).toBe("lane");
  });

  it("turns the same planted rabbit toward the road for bread and the bank for fish", () => {
    const world = createFoundingVillage();
    const opening = createOpeningCast();
    const withFedBy = (fedBy: "bread" | "fish" | null) => ({
      ...opening,
      people: opening.people.map((person) =>
        person.id === "rabbit" ? { ...person, fedBy } : person
      ),
    });
    const hungry = castRabbitStage(world, opening)!;
    const bread = castRabbitStage(world, withFedBy("bread"))!;
    const fish = castRabbitStage(world, withFedBy("fish"))!;
    expect(hungry.state).toBe("hungry-lane");
    expect(bread.state).toBe("fed-road");
    expect(bread.attention).toBe("road");
    expect(fish.state).toBe("fed-bank");
    expect(fish.attention).toBe("bank");
    // The feet stay planted on dry ground; only the resolved facing changes.
    expect(bread.x).toBeCloseTo(hungry.x, 5);
    expect(bread.z).toBeCloseTo(hungry.z, 5);
    expect(fish.x).toBeCloseTo(hungry.x, 5);
    expect(fish.z).toBeCloseTo(hungry.z, 5);
    expect(bread.rotY).toBeCloseTo(bread.roadYaw, 5);
    expect(fish.rotY).toBeCloseTo(fish.bankYaw, 5);
    expect(Math.abs(bread.rotY - fish.rotY)).toBeGreaterThan(0.6);
  });

  it("sees the live morning answer before the evening writes fedBy", () => {
    const opening = createOpeningCast();
    const world = createFoundingVillage();
    expect(rabbitLiveAnswer(opening, world)).toBeNull();
    expect(rabbitLiveAnswer(null, world)).toBeNull();

    let breadWorld = place(world, "market", 7, 8);
    breadWorld = place(breadWorld, "windmill", 7, 10);
    expect(rabbitLiveAnswer(opening, breadWorld)).toBe("bread");
    // The presentation predicate never settles the day or writes fedBy.
    expect(personById(opening, "rabbit").fedBy).toBeNull();
    expect(morningThought(opening, breadWorld).kind).toBe("hungry-lane");
    expect(resolveEvening(opening, breadWorld).lastFact).toBe("rabbit-fed-bread");

    let fishWorld = createFoundingVillage();
    const site = willowPool(fishWorld)!;
    const goal = { gx: site.bankGx, gz: site.bankGz };
    const start = { gx: 7, gz: 9 };
    const previous = new Map<string, string>();
    const queue = [`${start.gx},${start.gz}`];
    previous.set(queue[0]!, "");
    const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    while (queue.length > 0) {
      const current = queue.shift()!;
      const [gx, gz] = current.split(",").map(Number);
      if (gx === goal.gx && gz === goal.gz) break;
      for (const [dx, dz] of steps) {
        const nx = gx! + dx;
        const nz = gz! + dz;
        const key = `${nx},${nz}`;
        if (previous.has(key)) continue;
        const tile = fishWorld.tiles[key];
        if (!tile || (tile.terrain === "hill" && !tile.hasPath)) continue;
        previous.set(key, current);
        queue.push(key);
      }
    }
    const cells: { gx: number; gz: number }[] = [];
    let cursor: string | undefined = `${goal.gx},${goal.gz}`;
    while (cursor) {
      const [gx, gz] = cursor.split(",").map(Number);
      cells.push({ gx: gx!, gz: gz! });
      const prior: string | undefined = previous.get(cursor);
      if (!prior) break;
      cursor = prior;
    }
    fishWorld = applyVillageCommand(fishWorld, { type: "draw_path", cells });
    expect(rabbitLiveAnswer(opening, fishWorld)).toBe("fish");
    expect(opening.revealed).toEqual([]);
    expect(personById(opening, "rabbit").fedBy).toBeNull();
    expect(resolveEvening(opening, fishWorld).lastFact).toBe("rabbit-fed-fish");
  });

  it("stages the hedgehog at the edge and the otter on the bank", () => {
    const world = createFoundingVillage();
    const opening = createOpeningCast();
    const hedgehog = castHedgehogStage(world, opening)!;
    expect(hedgehog).not.toBeNull();
    expect(hedgehog.personId).toBe("hedgehog");
    expect(hedgehog.attention).toBe("door");
    expect(Number.isFinite(hedgehog.x)).toBe(true);
    expect(Number.isFinite(hedgehog.z)).toBe(true);
    expect(Number.isFinite(hedgehog.rotY)).toBe(true);
    const hedgehogTile = getTileAt(
      world,
      Math.round(hedgehog.x + (world.width - 1) / 2),
      Math.round(hedgehog.z + (world.height - 1) / 2)
    );
    expect(hedgehogTile.terrain).toBe("meadow");
    expect(hedgehogTile.hasPath).toBe(false);

    const otter = castOtterStage(world, opening)!;
    const site = willowPool(world)!;
    const [bankX, bankZ] = gridToWorldXZ(
      site.bankGx,
      site.bankGz,
      world.width,
      world.height
    );
    const [waterX, waterZ] = gridToWorldXZ(
      site.gx,
      site.gz,
      world.width,
      world.height
    );
    expect(otter.personId).toBe("otter");
    expect(otter.attention).toBe("water");
    expect(Math.hypot(otter.x - bankX, otter.z - bankZ)).toBeCloseTo(0.26, 5);
    expect(
      Math.hypot(otter.x - waterX, otter.z - waterZ)
    ).toBeLessThan(Math.hypot(bankX - waterX, bankZ - waterZ));
    expect(Number.isFinite(otter.rotY)).toBe(true);
    expect(castHedgehogStage(world, opening)).toEqual(hedgehog);
    expect(castOtterStage(world, opening)).toEqual(otter);
  });
});

it("lets a late discovery open Otter’s chapter after the bread ending", () => {
  const lane = place(place(createFoundingVillage(), "market", 7, 8), "windmill", 7, 10);
  const village = place(lane, "cottage", 7, 6);
  const guest = advanceStory(createOpeningCast(), lane);
  const housed = advanceStory(guest, village);
  const settled = advanceStory(housed, village);
  expect(morningThought(settled, village)).toMatchObject({
    kind: "settled",
    hint: "The river bend is glowing. Everyone has a place to hold color against the mist.",
  });
  const pool = willowPool(village)!;
  const found = revealWillowPool(settled, village, pool);
  expect(morningThought(found, village)).toMatchObject({ personId: "otter", kind: "needs-door" });
  expect(found.day).toBe(settled.day);
  expect(revealWillowPool(found, village, pool)).toBe(found);
});

it("keeps Hedgehog at the doorstep she chose as the village grows", () => {
  const lane = place(place(createFoundingVillage(), "market", 7, 8), "windmill", 7, 10);
  const home = place(lane, "cottage", 7, 6);
  const cast = CastStateSchema.parse(advanceStory(advanceStory(createOpeningCast(), lane), home));
  const expanded = place(home, "cottage", 5, 10);
  expect(personCell(cast, expanded, "hedgehog")).toEqual({ gx: 7, gz: 6 });
  expect(castHedgehogStage(expanded, cast)).toEqual(castHedgehogStage(home, cast));
});

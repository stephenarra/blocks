import {
  cloneCast,
  createOpeningCast,
  isPersonFed,
  mapPerson,
  personById,
  type CastState,
  type Food,
  type PersonId,
  type PersonRecord,
} from "./cast";
import { revealWillowPool, willowPool, WILLOW_POOL_ID } from "./discoveries";
import { floodVillageHomeLandComponent } from "./exploration";
import { buildVillagePathGraph, entriesReach } from "./pathfinding";
import { getFestivalResult } from "./placementRead";
import { buildingPose, getBuildingPlace } from "./places";
import {
  getTileAt,
  gridToWorldXZ,
  parseTileKey,
  tileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageWorld,
} from "./schema";

/**
 * One morning thought, resolved by one evening fact.
 * The live thought is recomputed from the cast and the island, so a discovery
 * the focused person can reach changes the day before the page turns.
 */
export type ThoughtKind =
  | "hungry-lane"
  | "hungry-fish"
  | "needs-door"
  | "tend-garden"
  | "fish-for-them"
  | "settled";

export interface MorningThought {
  personId: PersonId;
  kind: ThoughtKind;
  text: string;
  hint: string;
  gx: number;
  gz: number;
}

const HINTS: Record<ThoughtKind, string> = {
  "hungry-lane":
    "Paint a Bridge across the river to bring Rook out of the mist, or build a Cottage to shelter the family.",
  "hungry-fish":
    "The willow pool can reach the hall across a bridge. Rook will cross from the far bank when that walk exists.",
  "needs-door":
    "Rook has stepped into color! Build a Cottage or Watermill to anchor the river bend.",
  "tend-garden": "Milo's door needs a path to a mill and a market.",
  "fish-for-them": "Rook's door needs a path from the willow pool to the hall.",
  settled:
    "The river bend is glowing. Everyone has a place to hold color against the mist.",
};

const WAITING_FACTS = new Set([
  "still-hungry",
  "still-at-the-edge",
  "garden-waiting",
  "pool-waiting",
  "quiet-morning",
]);

/** True when an evening fact leaves the day where it was (no new page). */
export const isWaitingFact = (fact: string | null | undefined): boolean =>
  !fact || WAITING_FACTS.has(fact);

const hallOf = (world: VillageWorld): VillageBuilding | null => {
  const hall = world.buildings["town_center"];
  return hall?.kind === "town_center" ? hall : null;
};

const cottages = (world: VillageWorld): VillageBuilding[] =>
  Object.values(world.buildings)
    .filter((building) => building.kind === "cottage")
    .sort((a, b) => a.id.localeCompare(b.id));

const reach = (world: VillageWorld, from: readonly GridCoord[], to: readonly GridCoord[]): boolean => {
  if (from.length === 0 || to.length === 0) return false;
  return entriesReach(buildVillagePathGraph(world), from, to);
};

const buildingEntries = (world: VillageWorld, building: VillageBuilding): readonly GridCoord[] =>
  buildVillagePathGraph(world).buildingEntries[building.id] ?? [];

const breadFrom = (world: VillageWorld, origin: VillageBuilding): boolean => {
  const from = buildingEntries(world, origin);
  const markets = Object.values(world.buildings).filter((building) => building.kind === "market");
  const mills = Object.values(world.buildings).filter((building) => building.kind === "mill");
  return markets.some(
    (market) =>
      reach(world, from, buildingEntries(world, market)) &&
      mills.some((mill) => reach(world, buildingEntries(world, market), buildingEntries(world, mill)))
  );
};

const pathCells = (world: VillageWorld): GridCoord[] => {
  const cells: GridCoord[] = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (!tile.hasPath) continue;
    const cell = parseTileKey(key);
    if (cell) cells.push(cell);
  }
  return cells;
};

const beside = (cell: GridCoord, site: { gx: number; gz: number; bankGx: number; bankGz: number }): boolean => {
  const water = Math.max(Math.abs(cell.gx - site.gx), Math.abs(cell.gz - site.gz)) <= 1;
  const bank = Math.max(Math.abs(cell.gx - site.bankGx), Math.abs(cell.gz - site.bankGz)) <= 1;
  return water || bank;
};

/** The otter can bring fish to the hall when a path reaches the pool and the hall. */
export const fishReachesHall = (world: VillageWorld): boolean => {
  const site = willowPool(world);
  const hall = hallOf(world);
  if (!site || !hall) return false;
  const doors = buildingEntries(world, hall);
  return pathCells(world).some((cell) => beside(cell, site) && reach(world, [cell], doors));
};

const homeLand = (world: VillageWorld): Set<string> => {
  const hall = hallOf(world);
  return hall ? floodVillageHomeLandComponent(world, hall) : new Set();
};

const onHomeSide = (world: VillageWorld, building: VillageBuilding): boolean =>
  homeLand(world).has(tileKey(building.gx, building.gz));

const housed = (world: VillageWorld, onHome: boolean, person?: PersonRecord): VillageBuilding | null => {
  const saved = person?.cottageId && world.buildings[person.cottageId];
  if (saved && saved.kind === "cottage" && onHomeSide(world, saved) === onHome) return saved;
  // Older saves and a removed home can use another cottage on the same bank.
  return cottages(world).find(cottage => onHomeSide(world, cottage) === onHome) ?? null;
};

const edgeCell = (world: VillageWorld): GridCoord => {
  const hall = hallOf(world);
  if (!hall) return { gx: 0, gz: 0 };
  const land = homeLand(world);
  // Meet Oren and Clara beside the lane, clear of the hall facade and flower beds.
  const host = castRabbitStage(world);
  const paths = pathCells(world);
  const occupied = new Set(Object.values(world.buildings).map(b => tileKey(b.gx, b.gz)));
  let best: GridCoord = { gx: hall.gx, gz: hall.gz };
  let bestDistance = Infinity;
  for (const key of land) {
    const cell = parseTileKey(key);
    if (!cell) continue;
    const tile = getTileAt(world, cell.gx, cell.gz);
    if (tile.terrain !== "meadow" || tile.hasPath) continue;
    if (occupied.has(key)) continue;
    const besidePath = paths.some(
      (path) => Math.abs(path.gx - cell.gx) + Math.abs(path.gz - cell.gz) === 1
    );
    if (!besidePath) continue;
    const [x, z] = gridToWorldXZ(cell.gx, cell.gz, world.width, world.height);
    const distance = host ? Math.abs(Math.hypot(x - host.x, z - host.z) - 1.15)
      : Math.abs(cell.gx - hall.gx) + Math.abs(cell.gz - hall.gz);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = cell;
    }
  }
  return best;
};

export const personCell = (cast: CastState, world: VillageWorld, id: PersonId): GridCoord => {
  const hall = hallOf(world);
  const person = personById(cast, id);
  if (id === "rabbit") return hall ? { gx: hall.gx, gz: hall.gz } : { gx: 0, gz: 0 };
  if (id === "otter") {
    if (person.door) {
      const cottage = housed(world, false, person);
      if (cottage) return { gx: cottage.gx, gz: cottage.gz };
    }
    const site = willowPool(world);
    return site ? { gx: site.bankGx, gz: site.bankGz } : edgeCell(world);
  }
  if (person.door) {
    const cottage = housed(world, true, person);
    if (cottage) return { gx: cottage.gx, gz: cottage.gz };
  }
  return edgeCell(world);
};

const gardenFeeds = (world: VillageWorld, person: PersonRecord): boolean => {
  const cottage = housed(world, true, person);
  // A household competes for a real place at the stall. The hall's
  // introductory loaf only teaches the connection and takes no cottage slot.
  return cottage ? getFestivalResult(world).servedIds.includes(cottage.id) : false;
};

export const morningThought = (cast: CastState, world: VillageWorld): MorningThought => {
  const focus = personById(cast, cast.focusId);
  const at = personCell(cast, world, focus.id);
  const thought = (kind: ThoughtKind, text: string): MorningThought => ({
    personId: focus.id,
    kind,
    text,
    hint: HINTS[kind],
    gx: at.gx,
    gz: at.gz,
  });

  if (focus.id === "rabbit" && !isPersonFed(focus)) {
    if (cast.revealed.includes(WILLOW_POOL_ID) && fishReachesHall(world)) {
      return thought(
        "hungry-fish",
        "The Washing left the hall table bare; Oren and Clara look toward the water where Rook's lantern waits."
      );
    }
    return thought(
      "hungry-lane",
      "The Washing, the pale mist that drained the valley's color, left the lane and the old river-shed faded. At this river bend the Bramwell hares — Oren, Clara, Finch, and little Pip — have stopped while searching upriver for Harlan; Milo and Wren wait at the river dock, and across the river Rook stands in faded ink, waiting to be painted back into color."
    );
  }
  if (focus.id === "hedgehog" && !focus.door) {
    return thought(
      "needs-door",
      "Milo waits by the river bend with a raft pole and sketches of faded outlines, needing a door."
    );
  }
  if (focus.id === "otter" && !focus.door) {
    return thought(
      "needs-door",
      "Rook stands across the river in faded ink and needs a door."
    );
  }
  if (focus.id === "hedgehog" && !focus.settled) {
    return thought(
      "tend-garden",
      "Milo wants the garden path to reach the bread."
    );
  }
  if (focus.id === "otter" && !focus.settled) {
    return thought(
      "fish-for-them",
      "Rook watches the willow pool from across the river."
    );
  }
  return thought(
    "settled",
    "The morning is quiet. The river bend holds its color against the pale mist."
  );
};

/**
 * The food the live morning can already set on the rabbit's cloth, without
 * writing fedBy or settling the day. Null while the island still leaves the
 * rabbit waiting.
 */
export const rabbitLiveAnswer = (
  cast: CastState | null | undefined,
  world: VillageWorld
): Food | null => {
  if (!cast) return null;
  const known = revealWillowPool(cast, world);
  const rabbit = personById(known, "rabbit");
  if (isPersonFed(rabbit)) return rabbit.fedBy as Food;
  if (known.focusId !== "rabbit") return null;
  const thought = morningThought(known, world);
  if (thought.kind === "hungry-fish" && fishReachesHall(world)) return "fish";
  const hall = hallOf(world);
  if (thought.kind === "hungry-lane" && hall && breadFrom(world, hall)) {
    return "bread";
  }
  return null;
};

/** Open meadow just outside the hall, clear of the apron, roof and lane foot traffic. */
const RABBIT_STAGE_LOCAL = { u: 0.4, v: 4.25 } as const;

export type CastRabbitDoorState =
  | "hungry-lane"
  | "hungry-bank"
  | "fed-road"
  | "fed-bank";

export type CastRabbitAttention = "lane" | "road" | "bank";

export interface CastRabbitStage {
  hallId: string;
  x: number;
  z: number;
  rotY: number;
  state: CastRabbitDoorState;
  attention: CastRabbitAttention;
  roadYaw: number;
  bankYaw: number;
}

const rabbitRoadYaw = (
  world: VillageWorld,
  hall: VillageBuilding,
  fallback: number
): number => {
  const [hx, hz] = gridToWorldXZ(hall.gx, hall.gz, world.width, world.height);
  let bestX = 0;
  let bestZ = 0;
  let bestDistance = 0;
  let bestKey = "";
  for (const cell of pathCells(world)) {
    if (
      Math.abs(cell.gx - hall.gx) > 4 ||
      Math.abs(cell.gz - hall.gz) > 4
    ) {
      continue;
    }
    const [px, pz] = gridToWorldXZ(
      cell.gx,
      cell.gz,
      world.width,
      world.height
    );
    const distance = (px - hx) ** 2 + (pz - hz) ** 2;
    const key = `${cell.gx},${cell.gz}`;
    if (
      distance > bestDistance + 1e-9 ||
      (Math.abs(distance - bestDistance) <= 1e-9 && key < bestKey)
    ) {
      bestDistance = distance;
      bestKey = key;
      bestX = px;
      bestZ = pz;
    }
  }
  if (bestDistance <= 0) return fallback;
  return Math.atan2(bestX - hx, bestZ - hz);
};

const rabbitBankYaw = (
  world: VillageWorld,
  x: number,
  z: number,
  fallback: number
): number => {
  let bestX = 0;
  let bestZ = 0;
  let bestDistance = Infinity;
  let bestKey = "";
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain !== "water") continue;
    const cell = parseTileKey(key);
    if (!cell) continue;
    const [wx, wz] = gridToWorldXZ(
      cell.gx,
      cell.gz,
      world.width,
      world.height
    );
    const dx = wx - x;
    const dz = wz - z;
    // The hall-side bank sits across the lane, not behind the foreground
    // hill downstream. Keep that addressee stable for every resolved pose.
    if (dx <= 0.25 || Math.abs(dz) > 1) continue;
    const distance = dx * dx + dz * dz;
    if (
      distance < bestDistance - 1e-9 ||
      (Math.abs(distance - bestDistance) <= 1e-9 && key < bestKey)
    ) {
      bestDistance = distance;
      bestKey = key;
      bestX = wx;
      bestZ = wz;
    }
  }
  if (!Number.isFinite(bestDistance)) return fallback;
  return Math.atan2(bestX - x, bestZ - z);
};

/**
 * The staged spot of the hall household (internal PersonId "rabbit"):
 * Oren and Clara outside the town hall. Derived from the hall placement so it
 * stays clear of the doorway, roof eave, lane centre and passing traffic. With
 * cast facts the same planted feet turn the resolved pose toward the road
 * (bread) or the bank (fish / Rook's crossing).
 */
export const castRabbitStage = (
  world: VillageWorld,
  cast?: CastState | null
): CastRabbitStage | null => {
  const hall = hallOf(world);
  if (!hall) return null;
  const pose = buildingPose(hall, world.width, world.height);
  const [x, z] = pose.project(RABBIT_STAGE_LOCAL.u, RABBIT_STAGE_LOCAL.v);
  // Stand at the hall door facing outward into the light; the lane is a
  // listening/head-turn addressee, not a reason to show the back of the coat.
  const outwardYaw = pose.yaw;
  const roadYaw = rabbitRoadYaw(world, hall, outwardYaw);
  const bankYaw = rabbitBankYaw(world, x, z, outwardYaw);

  let state: CastRabbitDoorState = "hungry-lane";
  let attention: CastRabbitAttention = "lane";
  if (cast) {
    const answer = rabbitLiveAnswer(cast, world);
    if (answer === "bread") {
      state = "fed-road";
      attention = "road";
    } else if (answer === "fish") {
      state = "fed-bank";
      attention = "bank";
    } else {
      const thought = morningThought(cast, world);
      if (thought.personId === "rabbit" && thought.kind === "hungry-fish") {
        state = "hungry-bank";
        attention = "bank";
      }
    }
  }

  let rotY = outwardYaw;
  if (cast) {
    if (state === "fed-road") rotY = roadYaw;
    else if (state === "fed-bank") rotY = bankYaw;
    else if (state === "hungry-bank") {
      const delta = Math.atan2(
        Math.sin(bankYaw - outwardYaw),
        Math.cos(bankYaw - outwardYaw)
      );
      rotY = outwardYaw + delta * 0.4;
    }
  }

  return {
    hallId: hall.id,
    x,
    z,
    rotY,
    state,
    attention,
    roadYaw,
    bankYaw,
  };
};

export type CastHedgehogAttention = "door";
export type CastOtterAttention = "water";

export interface CastHedgehogStage {
  personId: "hedgehog";
  cell: GridCoord;
  x: number;
  z: number;
  rotY: number;
  attention: CastHedgehogAttention;
}

export interface CastOtterStage {
  personId: "otter";
  cell: GridCoord;
  x: number;
  z: number;
  rotY: number;
  attention: CastOtterAttention;
}

const yawToWater = (
  world: VillageWorld,
  x: number,
  z: number,
  fallback: number
): number => {
  let bestDistance = Infinity;
  let sumX = 0;
  let sumZ = 0;
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.terrain !== "water") continue;
    const cell = parseTileKey(key);
    if (!cell) continue;
    const [wx, wz] = gridToWorldXZ(cell.gx, cell.gz, world.width, world.height);
    const dx = wx - x;
    const dz = wz - z;
    const distance = dx * dx + dz * dz;
    if (distance > 4.01) continue;
    if (distance < bestDistance - 1e-9) {
      bestDistance = distance;
      sumX = dx;
      sumZ = dz;
    } else if (Math.abs(distance - bestDistance) <= 1e-9) {
      sumX += dx;
      sumZ += dz;
    }
  }
  if (!Number.isFinite(bestDistance) || Math.hypot(sumX, sumZ) < 1e-4) {
    return fallback;
  }
  return Math.atan2(sumX, sumZ);
};

function doorstep(world: VillageWorld, cast: CastState, id: "otter" | "hedgehog") {
  if (!personById(cast, id).door) return null;
  const home = housed(world, id === "hedgehog", personById(cast, id));
  if (!home) return null;
  const pose = buildingPose(home, world.width, world.height);
  const [u, v] = getBuildingPlace(home.kind).entrance!.finish;
  const [x, z] = pose.project(u, v + .22);
  return { x, z, rotY: pose.yaw };
}

export const castHedgehogStage = (
  world: VillageWorld,
  cast?: CastState | null
): CastHedgehogStage | null => {
  const state = cast ?? createOpeningCast();
  const cell = personCell(state, world, "hedgehog");
  const outside = doorstep(world, state, "hedgehog");
  if (outside) return { personId: "hedgehog", cell, ...outside, attention: "door" };
  const [x, z] = gridToWorldXZ(cell.gx, cell.gz, world.width, world.height);
  const host = castRabbitStage(world);
  const rotY = host ? Math.atan2(host.x - x, host.z - z) : 0;
  return { personId: "hedgehog", cell, x, z, rotY, attention: "door" };
};

/**
 * Rook (internal PersonId "otter") at the willow pool bank across the river,
 * lantern low and eyes on the water. The spot is the day's bank cell and the
 * heading turns toward the pool.
 */
export const castOtterStage = (
  world: VillageWorld,
  cast?: CastState | null
): CastOtterStage | null => {
  const state = cast ?? createOpeningCast();
  const cell = personCell(state, world, "otter");
  const outside = doorstep(world, state, "otter");
  if (outside) return { personId: "otter", cell, ...outside, attention: "water" };
  const [cellX, cellZ] = gridToWorldXZ(cell.gx, cell.gz, world.width, world.height);
  const site = willowPool(world);
  let x = cellX;
  let z = cellZ;
  let rotY = yawToWater(world, cellX, cellZ, 0);
  if (site) {
    const [wx, wz] = gridToWorldXZ(site.gx, site.gz, world.width, world.height);
    const dx = wx - cellX;
    const dz = wz - cellZ;
    const length = Math.hypot(dx, dz);
    rotY = Math.atan2(dx, dz);
    if (length > 1e-4 && length < 2.5) {
      // Stand at the water's edge on the bank cell, not in the water.
      x = cellX + (dx / length) * 0.26;
      z = cellZ + (dz / length) * 0.26;
    }
  }
  return { personId: "otter", cell, x, z, rotY, attention: "water" };
};

const remember = (person: PersonRecord, discovery: string): PersonRecord =>
  person.knows.includes(discovery) ? person : { ...person, knows: [...person.knows, discovery] };

const fail = (cast: CastState, fact: string): CastState => ({
  ...cloneCast(cast),
  day: cast.day + 1,
  phase: "morning",
  lastFact: fact,
});

const succeed = (cast: CastState, fact: string, focusId: PersonId): CastState => ({
  ...cast,
  day: cast.day + 1,
  phase: "morning",
  focusId,
  lastFact: fact,
});

/**
 * Writes one fact for the live thought and turns the page.
 * A thought the island cannot yet answer returns the same person tomorrow.
 */
export const resolveEvening = (cast: CastState, world: VillageWorld): CastState => {
  const known = revealWillowPool(cast, world);
  const thought = morningThought(known, world);
  const hall = hallOf(world);

  if (thought.kind === "hungry-fish" && hall && fishReachesHall(world)) {
    let next = mapPerson(known, "rabbit", (person) =>
      remember({ ...person, fedBy: "fish", helpedBy: "otter", settled: true }, WILLOW_POOL_ID)
    );
    next = succeed(next, "rabbit-fed-fish", "otter");
    return next;
  }

  if (thought.kind === "hungry-lane" && hall && breadFrom(world, hall)) {
    let next = mapPerson(known, "rabbit", (person) => ({ ...person, fedBy: "bread", settled: true }));
    next = mapPerson(next, "hedgehog", (person) => ({ ...person, present: true, helpedBy: "rabbit" }));
    return succeed(next, "rabbit-fed-bread", "hedgehog");
  }

  if (thought.kind === "needs-door") {
    const near = thought.personId === "hedgehog";
    const cottage = housed(world, near);
    if (cottage) {
      const next = mapPerson(known, thought.personId, person => ({
        ...person, door: true, home: near ? "green" : "far-bank", cottageId: cottage.id,
      }));
      return succeed(next, near ? "hedgehog-housed" : "otter-housed", thought.personId);
    }
  }

  if (thought.kind === "tend-garden" && gardenFeeds(world, personById(known, "hedgehog"))) {
    let next = mapPerson(known, "hedgehog", (person) => ({ ...person, settled: true, fedBy: "bread" }));
    const otter = personById(next, "otter");
    const focusId: PersonId = otter.present && !otter.settled ? "otter" : "rabbit";
    return succeed(next, "garden-feeds-bread", focusId);
  }

  if (thought.kind === "fish-for-them" && fishReachesHall(world)) {
    let next = mapPerson(known, "otter", (person) => ({ ...person, settled: true, fedBy: "fish" }));
    const hedgehog = personById(next, "hedgehog");
    if (!hedgehog.present) {
      next = mapPerson(next, "hedgehog", (person) => ({ ...person, present: true, helpedBy: "otter" }));
      return succeed(next, "fish-kept", "hedgehog");
    }
    return succeed(next, "fish-kept", hedgehog.settled ? "rabbit" : "hedgehog");
  }

  if (thought.kind === "settled") return fail(known, "quiet-morning");
  if (thought.kind === "needs-door") return fail(known, "still-at-the-edge");
  if (thought.kind === "tend-garden") return fail(known, "garden-waiting");
  if (thought.kind === "fish-for-them") return fail(known, "pool-waiting");
  return fail(known, "still-hungry");
};

/**
 * Advances one morning only when the player's island meets the current thought.
 * A visit that reveals the pool is kept. An unmet thought leaves the day where it is.
 */
export const advanceStory = (
  cast: CastState,
  world: VillageWorld,
  visit?: GridCoord
): CastState => {
  const known = revealWillowPool(cast, world, visit);
  const next = resolveEvening(known, world);
  if (isWaitingFact(next.lastFact)) return known;
  return next;
};

/**
 * The fact the live thought would write if the page turned now, or null while
 * the island still leaves the day waiting.
 */
export const nextPageFact = (
  cast: CastState,
  world: VillageWorld
): string | null => {
  const known = revealWillowPool(cast, world);
  const next = resolveEvening(known, world);
  return isWaitingFact(next.lastFact) ? null : next.lastFact ?? null;
};

/** True only when turning the page would settle the thought and write a new fact. */
export const canTurnPage = (cast: CastState, world: VillageWorld): boolean =>
  nextPageFact(cast, world) !== null;

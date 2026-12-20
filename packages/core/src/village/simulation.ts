import { advanceGardens, type GardenState } from "./gardens";
import { getBuildingSpec, isDestinationBuildingKind } from "./catalog";
import {
  advanceProduction,
  createProductionState,
  syncProductionState,
  type VillageProductionState,
} from "./production";
import {
  createVillageCombatState,
  stepVillageCombat,
  syncVillageCombatState,
  type VillageCombatState,
} from "./combat";
import {
  cloneAgent,
  getCottageCapacity,
  isNearWindmill,
  poseAgent,
  runFlow,
  runSandbox,
  type DestinationDemand,
  type VillageAgent,
  type VillageDeliveryEvent,
  type VillageTreasury,
} from "./economy";
import {
  createVillageTreasury,
  isHallDeliveryAgent,
  stepHallDeliveries,
} from "./hallDeliveries";
import {
  buildVillagePathGraph,
  computeBottlenecks,
  countTraffic,
  eachStoredTile,
  entriesReach,
  hasPlazaEntry,
  isBridgeTile,
  isGateTile,
  type VillageBottleneck,
} from "./pathfinding";
import {
  getTileAt,
  parseTileKey,
  type GridCoord,
  type VillageBuilding,
  type VillageColorId,
  type VillageWorld,
} from "./schema";
import { homeDoorWorld } from "./places";
import { isTimberAgent, stepTimberHaul } from "./timberHaul";

export * from "./pathfinding";
export * from "./economy";
export * from "./combat";
export * from "./hallDeliveries";
export * from "./timberHaul";

const MAX_DT = 0.25;
const DELIVERY_POP_SEC = 1.8;
/** Desire-path wear added per second of foot traffic on one unpaved land tile. */
export const TILE_WEAR_GAIN_PER_SEC = 0.3;
/** Unused desire paths slowly regrow toward grass. */
export const TILE_WEAR_DECAY_PER_SEC = 0.015;
const TILE_WEAR_FORGET = 0.01;

/** A home's hinged door: 0 closed, 1 fully open, with spring momentum. */
export interface VillageDoorState {
  open: number;
  velocity: number;
}

export interface VillageSimState {
  gardens: Record<string, GardenState>;
  doorstepTrips: Record<string, number>;
  /** Live door swing per home building. Transient; resets with the sim. */
  doors: Record<string, VillageDoorState>;
  elapsed: number;
  agents: VillageAgent[];
  demands: Record<string, DestinationDemand>;
  servedCount: number;
  activeTrips: number;
  tileTraffic: Record<string, number>;
  /** Desire-path wear per unpaved land tile, 0..1. Heals when unused. */
  tileWear: Record<string, number>;
  bottlenecks: VillageBottleneck[];
  nextAgentSeq: number;
  /** Sim elapsed time when each cottage may dispatch its next villager. */
  dispatchReadyAt: Record<string, number>;
  /** Short-lived pops shown where a delivery just scored. */
  recentDeliveries: VillageDeliveryEvent[];
  /** Hearts, walls, tower ammo, and the live dusk siege. */
  combat: VillageCombatState;
  /** Garden harvest -> windmill -> market stall production chain. */
  production: VillageProductionState;
  /** Local daylight hall ledger: delivered coins, market pouches, welcome basket. */
  treasury: VillageTreasury;
  /** Local daylight timber load that reached its site this tick only. */
  timberArrival?: { siteId: string; source: GridCoord };
}

export interface VillageDiagnostics {
  buildingCount: number;
  cottageCount: number;
  destinationCount: number;
  pathTileCount: number;
  bridgeCount: number;
  gateCount: number;
  wallCount: number;
  treeCount: number;
  connectedDestinations: string[];
  disconnectedBuildings: Array<{
    id: string;
    kind: string;
    color: VillageColorId;
    gx: number;
    gz: number;
  }>;
  bottlenecks: VillageBottleneck[];
  servedCount: number;
  activeAgents: number;
  cottageCapacity: number;
  pineBoostedCottages: number;
  millBoostedCottages: number;
  plazaDestinations: number;
  summary: string;
}

const clampDt = (dt: number): number => {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return Math.min(MAX_DT, dt);
};

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id.localeCompare(b.id);

const countLabel = (
  count: number,
  singular: string,
  plural = `${singular}s`
): string => `${count} ${count === 1 ? singular : plural}`;

export const createVillageSimState = (): VillageSimState => ({
  elapsed: 0,
  doorstepTrips: {},
  doors: {},
  gardens: {},
  agents: [],
  demands: {},
  servedCount: 0,
  activeTrips: 0,
  tileTraffic: {},
  tileWear: {},
  bottlenecks: [],
  nextAgentSeq: 1,
  dispatchReadyAt: {},
  recentDeliveries: [],
  combat: createVillageCombatState(),
  production: createProductionState(),
  treasury: createVillageTreasury(),
});

const DOOR_NEAR_DISTANCE = 0.72;
const DOOR_STEP = 1 / 120;
const DOOR_OPEN_STIFFNESS = 140;
const DOOR_OPEN_DAMPING = 16;
const DOOR_CLOSE_STIFFNESS = 38;
const DOOR_CLOSE_DAMPING = 9;
const DOOR_MAX_OPEN = 1.05;

/** Swing each home's door open while a resident is at its threshold. */
const advanceDoors = (
  world: VillageWorld,
  agents: VillageSimState["agents"],
  previous: Record<string, VillageDoorState>,
  dt: number
): Record<string, VillageDoorState> => {
  const doors: Record<string, VillageDoorState> = {};
  const homes = Object.values(world.buildings).filter(
    (building): building is VillageBuilding =>
      getBuildingSpec(building.kind).role === "home"
  );
  for (const home of homes) {
    const door = homeDoorWorld(home, world.width, world.height);
    const near = agents.some(
      (agent) =>
        agent.homeId === home.id &&
        Math.hypot(agent.worldX - door.x, agent.worldZ - door.z) <=
          DOOR_NEAR_DISTANCE
    );
    const prior = previous[home.id];
    let open = prior?.open ?? 0;
    let velocity = prior?.velocity ?? 0;
    if (dt > 0) {
      const target = near ? 1 : 0;
      const stiffness = near ? DOOR_OPEN_STIFFNESS : DOOR_CLOSE_STIFFNESS;
      const damping = near ? DOOR_OPEN_DAMPING : DOOR_CLOSE_DAMPING;
      let remaining = dt;
      while (remaining > 1e-7) {
        const h = Math.min(remaining, DOOR_STEP);
        remaining -= h;
        const accel = stiffness * (target - open) - damping * velocity;
        velocity += accel * h;
        open += velocity * h;
        if (open < 0) {
          open = 0;
          velocity = 0;
        } else if (open > DOOR_MAX_OPEN) {
          open = DOOR_MAX_OPEN;
          velocity = Math.min(0, velocity);
        }
      }
      if (
        !near &&
        Math.abs(open) < 0.002 &&
        Math.abs(velocity) < 0.02
      ) {
        open = 0;
        velocity = 0;
      }
    }
    if (open > 0.0001 || near) doors[home.id] = { open, velocity };
  }
  return doors;
};

const isUnpavedLand = (world: VillageWorld, key: string): boolean => {
  const coord = parseTileKey(key);
  if (!coord) return false;
  const tile = getTileAt(world, coord.gx, coord.gz);
  return (
    !tile.hasPath &&
    tile.terrain !== "water" &&
    !tile.hasWall &&
    tile.foliage !== "trees"
  );
};

const stepTileWear = (
  world: VillageWorld,
  previous: Record<string, number>,
  traffic: Record<string, number>,
  dt: number
): Record<string, number> => {
  const next: Record<string, number> = {};
  if (!(dt > 0)) {
    for (const [key, value] of Object.entries(previous)) {
      if (Number.isFinite(value) && value > 0) next[key] = value;
    }
    return next;
  }
  const walked = new Set<string>();
  for (const [key, count] of Object.entries(traffic)) {
    if (!(count > 0)) continue;
    if (!isUnpavedLand(world, key)) continue;
    const prior =
      typeof previous[key] === "number" && Number.isFinite(previous[key])
        ? previous[key]!
        : 0;
    next[key] = Math.min(
      1,
      Math.max(0, prior + count * dt * TILE_WEAR_GAIN_PER_SEC)
    );
    walked.add(key);
  }
  for (const [key, value] of Object.entries(previous)) {
    if (walked.has(key)) continue;
    if (!Number.isFinite(value)) continue;
    if (!isUnpavedLand(world, key)) continue;
    const decayed = Math.max(0, value) - dt * TILE_WEAR_DECAY_PER_SEC;
    if (decayed >= TILE_WEAR_FORGET) next[key] = decayed;
  }
  return next;
};

export const stepVillageSim = (
  sim: VillageSimState,
  world: VillageWorld,
  dt: number,
  graph = buildVillagePathGraph(world),
  festivalWeek = false,
  purse = 15
): VillageSimState => {
  const stepDt = clampDt(dt);
  const elapsed = sim.elapsed + stepDt;
  const existing = sim.agents.map(cloneAgent);
  const trafficBefore = countTraffic(existing);
  const readyAt = { ...(sim.dispatchReadyAt ?? {}) };
  const localDaylight = festivalWeek && world.mode === "flow";
  let treasury = sim.treasury ?? createVillageTreasury();

  let agents: VillageAgent[];
  let demands: Record<string, DestinationDemand>;
  let servedCount = sim.servedCount;
  let nextAgentSeq = sim.nextAgentSeq;
  let dispatchReadyAt = readyAt;
  let deliveries: VillageDeliveryEvent[] = [];
  let productionSales: VillageDeliveryEvent[] = [];
  let hallAgents: VillageAgent[] = [];
  let hallDeliveries: VillageDeliveryEvent[] = [];
  let timberAgents: VillageAgent[] = [];
  let timberArrival: VillageSimState["timberArrival"];
  let combat = festivalWeek ? sim.combat : syncVillageCombatState(
    world,
    sim.combat ?? createVillageCombatState()
  );
  let production = syncProductionState(
    world,
    sim.production ?? createProductionState()
  );

  if (world.mode === "sandbox") {
    const sandbox = runSandbox(
      world,
      graph,
      existing,
      stepDt,
      nextAgentSeq,
      trafficBefore,
      sim.tileWear
    );
    agents = sandbox.agents;
    nextAgentSeq = sandbox.nextAgentSeq;
    demands = {};
    combat = stepVillageCombat(combat, world, stepDt, elapsed).combat;
  } else {
    const flow = runFlow(
      world,
      graph,
      localDaylight
        ? existing.filter(
            (agent) => !isHallDeliveryAgent(agent) && !isTimberAgent(agent)
          )
        : existing,
      sim.demands,
      servedCount,
      stepDt,
      elapsed,
      nextAgentSeq,
      readyAt,
      trafficBefore,
      combat,
      sim.gardens,
      production,
      festivalWeek,
      sim.tileWear
    );
    agents = flow.agents;
    demands = flow.demands;
    servedCount = flow.servedCount;
    nextAgentSeq = flow.nextAgentSeq;
    dispatchReadyAt = flow.dispatchReadyAt;
    deliveries = flow.deliveries;
    combat = flow.combat;
    production = flow.production;
    if (!festivalWeek) {
      const combatStep = stepVillageCombat(combat, world, stepDt, elapsed);
      combat = combatStep.combat;
      if (combatStep.defeatedCount > 0) {
        servedCount += combatStep.defeatedCount;
        combatStep.defeatedEvents.forEach((event, index) => {
          deliveries.push({
            id: `raid-${event.gx}-${event.gz}-${elapsed.toFixed(3)}-${index}`,
            gx: event.gx,
            gz: event.gz,
            color: event.color,
            points: 1,
            harmony: false,
            plaza: false,
            at: elapsed,
            cargo: "coins",
          });
        });
      }
    }
  }

  const posedFlow = agents.map((agent) => poseAgent(agent, world, stepDt));
  const gardens = advanceGardens(graph.gardens, sim.gardens, posedFlow, stepDt);
  if (world.mode === "flow") {
    const productionStep = advanceProduction(
      world,
      graph,
      production,
      gardens,
      posedFlow,
      elapsed,
      stepDt,
      { timedCustomers: festivalWeek }
    );
    production = productionStep.production;
    servedCount += productionStep.servedDelta;
    productionSales = productionStep.deliveries;
  }

  if (localDaylight) {
    const hallStep = stepHallDeliveries({
      world,
      graph,
      agents: existing.filter(isHallDeliveryAgent),
      treasury,
      sales: productionSales,
      elapsed,
      dt: stepDt,
      nextAgentSeq,
      traffic: trafficBefore,
      purse,
      tileWear: sim.tileWear,
    });
    treasury = hallStep.treasury;
    hallAgents = hallStep.agents;
    hallDeliveries = hallStep.deliveries;
    nextAgentSeq = hallStep.nextAgentSeq;
    const timberStep = stepTimberHaul({
      world,
      graph,
      agents: existing.filter(isTimberAgent),
      elapsed,
      dt: stepDt,
      nextAgentSeq,
      traffic: trafficBefore,
      tileWear: sim.tileWear,
    });
    timberAgents = timberStep.agents;
    timberArrival = timberStep.arrival;
    nextAgentSeq = timberStep.nextAgentSeq;
  }
  const posed = [
    ...posedFlow,
    ...hallAgents.map((agent) => poseAgent(agent, world, stepDt)),
    ...timberAgents.map((agent) => poseAgent(agent, world, stepDt)),
  ];

  const doorstepEvents = [...deliveries, ...productionSales];
  const popupDeliveries = localDaylight ? hallDeliveries : doorstepEvents;
  const recentDeliveries = [
    ...(sim.recentDeliveries ?? []).filter(
      (event) => elapsed - event.at <= DELIVERY_POP_SEC
    ),
    ...popupDeliveries,
  ];

  const doorstepTrips = { ...sim.doorstepTrips };
  for (const event of doorstepEvents) {
    if (event.homeId)
      doorstepTrips[event.homeId] = Math.min(
        24,
        (doorstepTrips[event.homeId] ?? 0) + 1
      );
  }
  const doors = advanceDoors(world, posed, sim.doors ?? {}, stepDt);
  const tileTraffic = countTraffic(posed);
  const tileWear = stepTileWear(
    world,
    sim.tileWear ?? {},
    tileTraffic,
    stepDt
  );
  const nextSim: VillageSimState = {
    elapsed,
    agents: posed,
    doors,
    gardens,
    doorstepTrips,
    demands,
    servedCount,
    activeTrips:
      world.mode === "flow"
        ? posed.filter((agent) => !agent.targetId.startsWith("ambient:")).length
        : 0,
    tileTraffic,
    tileWear,
    bottlenecks: computeBottlenecks(world, tileTraffic),
    nextAgentSeq,
    dispatchReadyAt,
    recentDeliveries,
    combat,
    production,
    treasury,
  };
  if (timberArrival) nextSim.timberArrival = timberArrival;
  return nextSim;
};

export const inspectVillageDiagnostics = (
  world: VillageWorld,
  sim?: VillageSimState
): VillageDiagnostics => {
  const graph = buildVillagePathGraph(world);
  const buildings = Object.values(world.buildings).sort(byId);
  const cottages = buildings.filter((building) => building.kind === "cottage");
  const destinations = buildings.filter((building) =>
    isDestinationBuildingKind(building.kind)
  );
  const cottageSpec = getBuildingSpec("cottage");

  let pathTileCount = 0;
  let bridgeCount = 0;
  let gateCount = 0;
  let wallCount = 0;
  let treeCount = 0;
  eachStoredTile(world, (_coord, tile) => {
    if (tile.hasPath) pathTileCount += 1;
    if (isBridgeTile(tile)) bridgeCount += 1;
    if (isGateTile(tile)) gateCount += 1;
    if (tile.hasWall) wallCount += 1;
    if (tile.foliage === "trees") treeCount += 1;
  });

  const reachableDestination = new Set<string>();
  const linkedCottageIds = new Set<string>();
  for (const cottage of cottages) {
    const cottageEntries = graph.buildingEntries[cottage.id] ?? [];
    for (const destination of destinations) {
      const destinationEntries = graph.buildingEntries[destination.id] ?? [];
      if (!entriesReach(graph, cottageEntries, destinationEntries)) continue;
      reachableDestination.add(destination.id);
      linkedCottageIds.add(cottage.id);
    }
  }

  const disconnectedBuildings = buildings
    .filter((building) => {
      const entries = graph.buildingEntries[building.id] ?? [];
      if (entries.length === 0) return true;
      if (isDestinationBuildingKind(building.kind)) {
        return !reachableDestination.has(building.id);
      }
      if (building.kind === "cottage") {
        if (destinations.length === 0) return false;
        return !linkedCottageIds.has(building.id);
      }
      return false;
    })
    .map((building) => ({
      id: building.id,
      kind: building.kind,
      color: building.color,
      gx: building.gx,
      gz: building.gz,
    }));

  const connectedDestinations = [...reachableDestination].sort((a, b) =>
    a.localeCompare(b)
  );
  const bottlenecks = sim?.bottlenecks ?? [];
  const servedCount = sim?.servedCount ?? 0;
  const activeAgents = sim?.agents.length ?? 0;
  let cottageCapacity = 0;
  let pineBoostedCottages = 0;
  let millBoostedCottages = 0;
  for (const cottage of cottages) {
    const capacity = getCottageCapacity(world, cottage);
    cottageCapacity += capacity;
    if (capacity > cottageSpec.baseVillagerCap) pineBoostedCottages += 1;
    if (isNearWindmill(world, cottage.gx, cottage.gz)) millBoostedCottages += 1;
  }
  const plazaDestinations = destinations.filter((destination) =>
    hasPlazaEntry(world, graph, destination)
  ).length;
  const viaParts: string[] = [];
  if (connectedDestinations.length > 0 && bridgeCount > 0) {
    viaParts.push(countLabel(bridgeCount, "bridge"));
  }
  if (connectedDestinations.length > 0 && gateCount > 0) {
    viaParts.push(countLabel(gateCount, "gate"));
  }
  const via = viaParts.length > 0 ? ` via ${viaParts.join(" and ")}` : "";
  const servedLabel = `${servedCount} ${
    servedCount === 1 ? "trip" : "trips"
  } served`;
  const bottleneckLabel =
    bottlenecks.length === 0
      ? "no bottlenecks"
      : countLabel(bottlenecks.length, "bottleneck");
  let summary = `${countLabel(
    linkedCottageIds.size,
    "cottage"
  )} linked to ${countLabel(
    connectedDestinations.length,
    "destination"
  )}${via}; ${servedLabel}, ${bottleneckLabel}.`;
  if (disconnectedBuildings.length > 0) {
    summary = `${summary.slice(0, -1)}; ${countLabel(
      disconnectedBuildings.length,
      "building"
    )} disconnected.`;
  }

  return {
    buildingCount: buildings.length,
    cottageCount: cottages.length,
    destinationCount: destinations.length,
    pathTileCount,
    bridgeCount,
    gateCount,
    wallCount,
    treeCount,
    connectedDestinations,
    disconnectedBuildings,
    bottlenecks,
    servedCount,
    activeAgents,
    cottageCapacity,
    pineBoostedCottages,
    millBoostedCottages,
    plazaDestinations,
    summary,
  };
};

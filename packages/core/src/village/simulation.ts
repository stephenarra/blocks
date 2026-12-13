import { advanceGardens, type GardenState } from "./gardens";
import { getBuildingSpec, isDestinationBuildingKind } from "./catalog";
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
} from "./economy";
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
import type { VillageColorId, VillageWorld } from "./schema";

export * from "./pathfinding";
export * from "./economy";
export * from "./combat";

const MAX_DT = 0.25;
const DELIVERY_POP_SEC = 1.8;

export interface VillageSimState {
  gardens: Record<string, GardenState>;
  doorstepTrips: Record<string, number>;
  elapsed: number;
  agents: VillageAgent[];
  demands: Record<string, DestinationDemand>;
  servedCount: number;
  activeTrips: number;
  tileTraffic: Record<string, number>;
  bottlenecks: VillageBottleneck[];
  nextAgentSeq: number;
  /** Sim elapsed time when each cottage may dispatch its next villager. */
  dispatchReadyAt: Record<string, number>;
  /** Short-lived pops shown where a delivery just scored. */
  recentDeliveries: VillageDeliveryEvent[];
  /** Hearts, walls, tower ammo, and the live dusk siege. */
  combat: VillageCombatState;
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
  gardens: {},
  agents: [],
  demands: {},
  servedCount: 0,
  activeTrips: 0,
  tileTraffic: {},
  bottlenecks: [],
  nextAgentSeq: 1,
  dispatchReadyAt: {},
  recentDeliveries: [],
  combat: createVillageCombatState(),
});

export const stepVillageSim = (
  sim: VillageSimState,
  world: VillageWorld,
  dt: number,
  graph = buildVillagePathGraph(world)
): VillageSimState => {
  const stepDt = clampDt(dt);
  const elapsed = sim.elapsed + stepDt;
  const existing = sim.agents.map(cloneAgent);
  const trafficBefore = countTraffic(existing);
  const readyAt = { ...(sim.dispatchReadyAt ?? {}) };

  let agents: VillageAgent[];
  let demands: Record<string, DestinationDemand>;
  let servedCount = sim.servedCount;
  let nextAgentSeq = sim.nextAgentSeq;
  let dispatchReadyAt = readyAt;
  let deliveries: VillageDeliveryEvent[] = [];
  let combat = syncVillageCombatState(
    world,
    sim.combat ?? createVillageCombatState()
  );

  if (world.mode === "sandbox") {
    const sandbox = runSandbox(
      world,
      graph,
      existing,
      stepDt,
      nextAgentSeq,
      trafficBefore
    );
    agents = sandbox.agents;
    nextAgentSeq = sandbox.nextAgentSeq;
    demands = {};
    combat = stepVillageCombat(combat, world, stepDt, elapsed).combat;
  } else {
    const flow = runFlow(
      world,
      graph,
      existing,
      sim.demands,
      servedCount,
      stepDt,
      elapsed,
      nextAgentSeq,
      readyAt,
      trafficBefore,
      combat,
      sim.gardens
    );
    agents = flow.agents;
    demands = flow.demands;
    servedCount = flow.servedCount;
    nextAgentSeq = flow.nextAgentSeq;
    dispatchReadyAt = flow.dispatchReadyAt;
    deliveries = flow.deliveries;
    combat = flow.combat;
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

  const recentDeliveries = [
    ...(sim.recentDeliveries ?? []).filter(
      (event) => elapsed - event.at <= DELIVERY_POP_SEC
    ),
    ...deliveries,
  ];

  const doorstepTrips = { ...sim.doorstepTrips };
  for (const event of deliveries) {
    if (event.homeId)
      doorstepTrips[event.homeId] = Math.min(
        24,
        (doorstepTrips[event.homeId] ?? 0) + 1
      );
  }
  const posed = agents.map((agent) => poseAgent(agent, world, stepDt));
  const tileTraffic = countTraffic(posed);
  return {
    elapsed,
    agents: posed,
    gardens: advanceGardens(graph.gardens, sim.gardens, posed, stepDt),
    doorstepTrips,
    demands,
    servedCount,
    activeTrips:
      world.mode === "flow"
        ? posed.filter((agent) => !agent.targetId.startsWith("ambient:")).length
        : 0,
    tileTraffic,
    bottlenecks: computeBottlenecks(world, tileTraffic),
    nextAgentSeq,
    dispatchReadyAt,
    recentDeliveries,
    combat,
  };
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

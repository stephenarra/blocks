/**
 * Web runtime adapter for the live `/village` village simulation.
 *
 * Owns the single authoritative editable island place, resolves it through the
 * shared environment resolver, and sends explicit environment snapshots/deltas
 * to core (`apply_environment`). Simulation repair completions are drained at
 * step boundaries, applied once to the place through the idempotent completion
 * transaction, and acknowledged with the resulting environment delta. There is
 * no passability polling, primary-crossing election or hidden preset styling.
 *
 * State persists under an isolated versioned village key (place + sim sidecar
 * on v3 saves) and may restore by replay in harnesses when enabled.
 */

export { VILLAGE_FIXED_STEP_SECONDS } from "@blocks/core";

import {
  VILLAGE_FIXED_STEP_SECONDS,
  advanceVillageTensionState,
  appendVillageAlmanacEntry,
  applyVillageSimCommand,
  chooseAdaptationPlan,
  createBlockageTracker,
  createVillageAlmanacBuffer,
  createVillageSimState,
  createVillageTensionState,
  getTradeBoatState,
  observeVillageSim,
  villageCensusPopulation,
  villageMaterialsTarget,
  villageReachableNodes,
  stepVillageSim,
  villageSimEnvironmentLayoutFingerprint,
  VILLAGE_SECOND_TRADE_CENSUS,
  type TradeBoatState,
  type VillageAdaptationPlan,
  type VillageAlmanacBuffer,
  type VillageAlmanacEntry,
  type VillageBlockageTracker,
  type VillageBlockerInfo,
  type VillageCommand,
  type VillageCompletion,
  type VillageEnvironmentSnapshot,
  type VillageGraph,
  type VillageObservation,
  type VillageResidentInit,
  type VillageSimState,
  type VillageTensionState,
} from "@blocks/core";

import {
  describeAdaptationAction,
  isBlockerProtected,
} from "./adaptabilityObserver";

import {
  getPolishSocketsForStage,
  type PolishSocketStage,
} from "./buildingRegistry";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "./layouts";
import {
  compileVillagePlace,
  type CompiledVillagePlace,
} from "./place";
import {
  createBridgePlacement,
  createStructurePlacement,
  findBridgePlacementAtCell,
  findPlacementAtCell,
  isStructurePlacement,
  type BridgePlacement,
  type BridgeVariant,
  type VillagePlacement,
  type StructurePlacement,
  type StructurePlacementKind,
} from "./placements";
import {
  previewBridgeEndpoints,
  previewBridgePlacement,
  previewVillagePlacement,
  previewStructurePlacement,
  revalidateVillagePlaceChange,
  type VillagePlace,
} from "./environment";
import {
  VILLAGE_RESIDENT_SPECS,
  projectVillageView,
} from "./view";
import type {
  VillageBridgePreview,
  VillageCell,
  VillageObservationView,
  VillagePaintKind,
  VillagePlacementPreview,
  VillageRuntime,
  VillageStructurePreview,
} from "./sceneTypes";
import {
  createVillageWorld,
  type VillageWorld,
  type VillageWorldState,
} from "./world";
import {
  loadVillageSave,
  takeVillageFreshStart,
  villageFreshStartBlocksPersist,
  MAX_VILLAGE_RESTORE_SIM_STEPS,
  VILLAGE_SAVE_VERSION,
  saveVillageSave,
  restoreVillagePlaceSnapshot,
  serializeVillagePlaceSnapshot,
  serializeVillageSaveSim,
  type VillageEditRecord,
  type VillageSaveV2,
} from "./save";

export { VILLAGE_STORAGE_KEY } from "./save";
export type { VillageAlmanacEntry };

export const POLISH_STAGE_THRESHOLDS_SECONDS = {
  settled: 60,
  established: 180,
  thriving: 360,
} as const;

export interface VillageSiteEvolutionInput {
  readonly activeAgeSeconds?: number;
  readonly wear?: number;
  readonly playerTouched?: boolean;
}

export interface VillageSiteEvolutionObservation {
  readonly activeAgeSeconds: number;
  readonly polishStage: PolishSocketStage;
  readonly polishSockets: readonly string[];
  readonly wear: number;
  readonly playerTouched: boolean;
}

/**
 * Derive a building's additive polish socket stage from its active age.
 * Thresholds: <180s -> settled (~60s baseline), >=180s -> established, >=360s -> thriving.
 */
export function getPolishStageForAge(
  activeAgeSeconds: number
): PolishSocketStage {
  if (activeAgeSeconds >= POLISH_STAGE_THRESHOLDS_SECONDS.thriving) {
    return "thriving";
  }
  if (activeAgeSeconds >= POLISH_STAGE_THRESHOLDS_SECONDS.established) {
    return "established";
  }
  return "settled";
}

/**
 * Project a site's Phase A evolution state with safe defaults for wear (0)
 * and playerTouched (false), plus active cumulative polish sockets.
 */
export function observeVillageSiteEvolution(
  site: VillageSiteEvolutionInput = {}
): VillageSiteEvolutionObservation {
  const activeAgeSeconds = Math.max(0, site.activeAgeSeconds ?? 0);
  const polishStage = getPolishStageForAge(activeAgeSeconds);
  return {
    activeAgeSeconds,
    polishStage,
    polishSockets: getPolishSocketsForStage(polishStage),
    wear: site.wear ?? 0,
    playerTouched: site.playerTouched ?? false,
  };
}

/** Create an in-memory capped Almanac ring buffer without altering save format. */
export function createRuntimeAlmanacBuffer(
  maxEntries?: number
): VillageAlmanacBuffer {
  return createVillageAlmanacBuffer(maxEntries);
}

/** Append an entry to the capped Almanac ring buffer. */
export function recordRuntimeAlmanacEntry(
  buffer: VillageAlmanacBuffer,
  entry: VillageAlmanacEntry
): VillageAlmanacBuffer {
  return appendVillageAlmanacEntry(buffer, entry);
}

export interface RuntimeWorldBeatsObservation {
  readonly tradeBoat: TradeBoatState;
  readonly tension: VillageTensionState;
}

/**
 * Pure observation helper projecting deterministic Phase B world beats
 * (periodic trade boat schedule and active gentle tension state) with safe
 * defaults when no tension state is provided.
 */
export function observeRuntimeWorldBeats(
  simSeconds: number,
  tensionState?: VillageTensionState
): RuntimeWorldBeatsObservation {
  const safeTension = tensionState ?? createVillageTensionState();
  return {
    tradeBoat: getTradeBoatState(simSeconds),
    tension: advanceVillageTensionState(safeTension, simSeconds).state,
  };
}

export interface RuntimeAdaptabilityInput {
  readonly fromId: string;
  readonly toId: string;
  readonly directCost: number;
  readonly detourCost: number | null;
  readonly count: number;
  readonly blockers: readonly VillageBlockerInfo[];
}

export interface RuntimeAdaptabilityObservation {
  readonly plan: VillageAdaptationPlan;
  readonly almanacSummary: string | null;
}

/** Create an empty in-memory blockage tracker without altering save format. */
export function createRuntimeBlockageTracker(): VillageBlockageTracker {
  return createBlockageTracker();
}

/**
 * Observe a route blockage and compute its deterministic adaptation plan plus
 * an optional human-readable Almanac summary.
 */
export function observeRuntimeAdaptability(
  input: RuntimeAdaptabilityInput
): RuntimeAdaptabilityObservation {
  const plan = chooseAdaptationPlan(input);
  if (plan.kind === "detour_path") {
    return {
      plan,
      almanacSummary: describeAdaptationAction({
        action: "detour_path",
        routeId: `${plan.fromId}->${plan.toId}`,
        reason: plan.reason,
      }),
    };
  }
  if (plan.kind === "clear_blocker") {
    const blocker = input.blockers.find((entry) => entry.id === plan.blockerId);
    if (blocker && isBlockerProtected(blocker)) {
      return { plan, almanacSummary: null };
    }
    return {
      plan,
      almanacSummary: describeAdaptationAction({
        action: "clear_blocker",
        blockerId: plan.blockerId,
        blockerKind: blocker?.kind,
        routeId: `${plan.fromId}->${plan.toId}`,
        reason: plan.reason,
      }),
    };
  }
  return { plan, almanacSummary: null };
}

const DEFAULT_VILLAGE_WORLD_SEED = 42;
const AUTO_PERSIST_TICK_INTERVAL = 1000;

function connectedComponentsWithoutBridges(
  compiled: CompiledVillagePlace
): string[][] {
  const { layout } = compiled;
  const graphWithoutBridges: VillageGraph = {
    nodes: layout.graph.nodes,
    edges: layout.graph.edges.filter(
      (edge) => edge.kind !== "bridge" && edge.passable
    ),
  };
  const seen = new Set<string>();
  const components: string[][] = [];
  for (const node of layout.graph.nodes) {
    if (seen.has(node.id)) continue;
    const component = villageReachableNodes(graphWithoutBridges, node.id);
    for (const nodeId of component) seen.add(nodeId);
    components.push(component);
  }
  components.sort((left, right) => {
    const leftKey = left[0] ?? "";
    const rightKey = right[0] ?? "";
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  return components;
}

function pickHomeNodes(
  compiled: CompiledVillagePlace,
  count: number
): string[] {
  if (count <= 0) return [];
  const { layout, nodeCells, homes } = compiled;
  const nodeIds = new Set(layout.graph.nodes.map((node) => node.id));
  const allComponents = connectedComponentsWithoutBridges(compiled);
  // Isolated terrain pockets without any shop/workplace must not trap a
  // resident at a doorstep they can never leave for food or work.
  const siteNodeIds = new Set(
    layout.sites
      .filter((site) => site.rule.type === "store" || site.rule.type === "produce")
      .flatMap((site) => site.nodeIds)
  );
  const siteComponents = allComponents.filter((component) =>
    component.some((nodeId) => siteNodeIds.has(nodeId))
  );
  const components =
    siteComponents.length > 0 ? siteComponents : allComponents;
  const homeNodes = homes
    .filter((home) => nodeIds.has(home.nodeId) && nodeCells.has(home.nodeId))
    .map((home) => ({ id: home.nodeId, cell: home.cell }));
  const gardenNode =
    layout.sites.find((site) => site.kind === "garden")?.nodeIds[0] ?? null;
  const gardenCell = gardenNode ? nodeCells.get(gardenNode) : undefined;

  const componentHomes = components.map((component) => {
    const componentSet = new Set(component);
    const seenPreferred = new Set<string>();
    const preferred = homeNodes
      .filter((home) => componentSet.has(home.id))
      .sort(
        (left, right) =>
          left.cell.z - right.cell.z ||
          left.cell.x - right.cell.x ||
          (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
      )
      .map((home) => home.id)
      .filter((id) => {
        if (seenPreferred.has(id)) return false;
        seenPreferred.add(id);
        return true;
      });
    const anchorCell =
      gardenCell ??
      (() => {
        const firstCell = nodeCells.get(component[0] ?? "");
        return firstCell ?? { x: 0, z: 0 };
      })();
    const fallback = component
      .filter((id) => !seenPreferred.has(id))
      .map((id) => ({ id, cell: nodeCells.get(id)! }))
      .filter((entry) => entry.cell !== undefined)
      .sort((left, right) => {
        const leftDist = Math.hypot(
          left.cell.x - anchorCell.x,
          left.cell.z - anchorCell.z
        );
        const rightDist = Math.hypot(
          right.cell.x - anchorCell.x,
          right.cell.z - anchorCell.z
        );
        return (
          leftDist - rightDist ||
          left.cell.z - right.cell.z ||
          left.cell.x - right.cell.x ||
          (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
        );
      })
      .map((entry) => entry.id);
    return [...preferred, ...fallback];
  });

  const nonEmptyComponents = componentHomes.filter(
    (homes) => homes.length > 0
  );
  if (nonEmptyComponents.length === 0) {
    const center = (Math.sqrt(compiled.walkableCells.length) - 1) / 2;
    const sorted = [...compiled.walkableCells]
      .sort((left, right) => {
        const leftDist = Math.hypot(left.x - center, left.z - center);
        const rightDist = Math.hypot(right.x - center, right.z - center);
        return leftDist - rightDist || left.z - right.z || left.x - right.x;
      })
      .map((cell) => `cell:${cell.x},${cell.z}`);
    return Array.from(
      { length: count },
      (_, index) => sorted[index % Math.max(1, sorted.length)] ?? ""
    );
  }

  // Keep most residents on the garden-side component (preserving the normal
  // commute loop) but guarantee residents on every disconnected bank so a
  // damaged crossing leaves reachable workers and supplies on both sides.
  const gardenComponentIndex = (() => {
    if (!gardenNode) return 0;
    const rawIndex = components.findIndex((component) =>
      component.includes(gardenNode)
    );
    if (rawIndex < 0) return 0;
    let nonEmptyIndex = 0;
    for (let index = 0; index < components.length; index += 1) {
      if ((componentHomes[index]?.length ?? 0) === 0) continue;
      if (index === rawIndex) return nonEmptyIndex;
      nonEmptyIndex += 1;
    }
    return 0;
  })();
  const allocation = new Array<number>(nonEmptyComponents.length).fill(0);
  if (nonEmptyComponents.length === 1) {
    allocation[0] = count;
  } else {
    let remaining = count;
    for (let index = 0; index < nonEmptyComponents.length; index += 1) {
      if (index === gardenComponentIndex) continue;
      const share = Math.min(1, remaining);
      allocation[index] = share;
      remaining -= share;
    }
    allocation[gardenComponentIndex] =
      (allocation[gardenComponentIndex] ?? 0) + remaining;
  }
  const nextIndex = new Array<number>(nonEmptyComponents.length).fill(0);
  const selectedHomeNodes: string[] = [];
  const order: number[] = [];
  for (let index = 0; index < nonEmptyComponents.length; index += 1) {
    if (index === gardenComponentIndex) continue;
    order.push(index);
  }
  order.push(gardenComponentIndex);
  for (const componentIndex of order) {
    const homesInComponent = nonEmptyComponents[componentIndex]!;
    for (let slot = 0; slot < (allocation[componentIndex] ?? 0); slot += 1) {
      const pick = nextIndex[componentIndex]! % homesInComponent.length;
      nextIndex[componentIndex] = nextIndex[componentIndex]! + 1;
      selectedHomeNodes.push(homesInComponent[pick]!);
    }
  }
  return selectedHomeNodes.slice(0, count);
}

/**
 * Detects an old saved simulation where a resident is isolated on a walkable
 * cell with no reachable store or produce site (for example a cell sealed by
 * four later placements). New edits relocate such residents through topology
 * reconciliation; this lets a pre-existing save replay its edits once to heal.
 */
function hasTrappedEnclosedResident(
  compiled: CompiledVillagePlace,
  state: VillageSimState
): boolean {
  const graph = compiled.layout.graph;
  if (state.residents.length === 0) return false;
  const serviced = new Set<string>();
  for (const site of compiled.layout.sites) {
    if (site.rule.type !== "store" && site.rule.type !== "produce") continue;
    for (const nodeId of site.nodeIds) {
      for (const reachable of villageReachableNodes(graph, nodeId)) {
        serviced.add(reachable);
      }
    }
  }
  if (serviced.size === 0) return false;
  const nodeIds = new Set(compiled.nodeCells.keys());
  const structureCells = new Set(
    (compiled.environment.structures ?? []).map(
      (structure) => `${structure.x},${structure.z}`
    )
  );
  return state.residents.some((resident) => {
    if (serviced.has(resident.nodeId)) return false;
    if (villageReachableNodes(graph, resident.nodeId).length > 1) return false;
    const cell = compiled.nodeCells.get(resident.nodeId);
    if (!cell) return false;
    const neighbors = [
      { x: cell.x + 1, z: cell.z },
      { x: cell.x - 1, z: cell.z },
      { x: cell.x, z: cell.z + 1 },
      { x: cell.x, z: cell.z - 1 },
    ];
    if (
      neighbors.some((neighbor) =>
        nodeIds.has(`cell:${neighbor.x},${neighbor.z}`)
      )
    ) {
      return false;
    }
    return neighbors.some((neighbor) =>
      structureCells.has(`${neighbor.x},${neighbor.z}`)
    );
  });
}

function buildResidentInits(
  compiled: CompiledVillagePlace
): VillageResidentInit[] {
  const homes = pickHomeNodes(compiled, VILLAGE_RESIDENT_SPECS.length);
  if (homes.length === 0) return [];
  const inits: VillageResidentInit[] = [];
  for (let index = 0; index < VILLAGE_RESIDENT_SPECS.length; index += 1) {
    const spec = VILLAGE_RESIDENT_SPECS[index]!;
    const nodeId = homes[index] ?? "";
    if (!nodeId) continue;
    inits.push({
      id: spec.id,
      name: spec.name,
      homeNodeId: nodeId,
      nodeId,
      capacity: 1,
      carried: {},
    });
  }
  return inits;
}

import {
  resolveVillageSimProfileFlags,
  type VillageSimProfile,
  type VillageSimProfileResolveInput,
} from "./livingVillageProfile";
import {
  VillageSimWorkerClient,
  VILLAGE_MAX_SYNC_STEPS_PER_FRAME,
  VILLAGE_MAX_WORKER_STEPS_PER_BATCH,
  villageSimWorkerEnabled,
} from "./sim/villageSimClient";

export interface VillageRuntimeOptions extends VillageSimProfileResolveInput {
  seed?: number;
  /** Layout identity; defaults to Cliffside Harbor. */
  layout?: VillageLayoutId;
  /** Live `/village` uses `living`; harnesses may pass `logistics-only`. */
  simProfile?: VillageSimProfile;
  /**
   * Off-main-thread core stepping when supported. Defaults to village settings
   * (`simWorker`, on by default). `NEXT_PUBLIC_VILLAGE_SIM_WORKER=0|1` overrides.
   */
  simWorker?: boolean;
  /**
   * When true, reload replays every edit and steps the sim to `saved.tick`
   * (slow). Live `/village` restores the place snapshot and clock only;
   * Vitest defaults this to true unless overridden.
   */
  replayEditsOnLoad?: boolean;
}

function defaultReplayEditsOnLoad(): boolean {
  if (typeof process === "undefined") return false;
  return process.env.VITEST === "true";
}

function cellKeyOf(cell: VillageCell): string {
  return `${cell.x},${cell.z}`;
}

function cloneEditRecord(record: VillageEditRecord): VillageEditRecord {
  if (record.type === "placeBridge") {
    return {
      atTick: record.atTick,
      type: "placeBridge",
      placement: {
        id: record.placement.id,
        kind: "bridge",
        cells: record.placement.cells.map((cell) => ({ ...cell })),
        endpoints: [
          { ...record.placement.endpoints[0] },
          { ...record.placement.endpoints[1] },
        ],
        variant: record.placement.variant,
        status: record.placement.status,
      },
    };
  }
  if (record.type === "placeStructure") {
    return {
      atTick: record.atTick,
      type: "placeStructure",
      placement: {
        id: record.placement.id,
        kind: record.placement.kind,
        cells: record.placement.cells.map((cell) => ({ ...cell })),
        approach: { ...record.placement.approach },
        facing: record.placement.facing,
      },
    };
  }
  return { ...record };
}

export function createVillageRuntime(
  runtimeOptions: VillageRuntimeOptions = {}
): VillageRuntime {
  const layout = normalizeVillageLayout(
    runtimeOptions.layout ?? DEFAULT_VILLAGE_LAYOUT_ID
  );
  const requestedWorldSeed =
    runtimeOptions.seed !== undefined && Number.isFinite(runtimeOptions.seed)
      ? Math.floor(runtimeOptions.seed)
      : DEFAULT_VILLAGE_WORLD_SEED;
  const profile = resolveVillageSimProfileFlags(runtimeOptions);
  const { ecosystem, landscape, emergent, emergence } = profile;
  const saved: VillageSaveV2 | null = takeVillageFreshStart(layout)
    ? null
    : loadVillageSave(layout);
  let simSeed = saved ? saved.seed : requestedWorldSeed;
  let world: VillageWorld = createVillageWorld(simSeed, layout);
  world.setEcosystem(ecosystem);
  world.setLandscape(landscape);
  // Deliberately demolished crossings/structures live on the authoritative
  // place state, so compilation excludes them on edits, undo/redo and reload.
  // Derivation runs once per authoritative place revision/version and is
  // reused across ticks and read-only inspections.
  let compileCacheKey: string | null = null;
  let compileCacheValue: CompiledVillagePlace | null = null;
  let compileCensus = 0;
  let environmentRevisionFloor = 0;
  const compileCurrentPlace = (): CompiledVillagePlace => {
    const state = world.getState();
    const placeRevision =
      typeof state.revision === "number" &&
      Number.isInteger(state.revision) &&
      state.revision >= 0
        ? state.revision
        : 0;
    const revision = Math.max(placeRevision, environmentRevisionFloor);
    const cacheKey = `${simSeed}:${state.preset ?? layout}:${state.version}:${placeRevision}:${revision}:${profile.simProfile}:${compileCensus}`;
    if (compileCacheKey === cacheKey && compileCacheValue) {
      return compileCacheValue;
    }
    const next = compileVillagePlace(state, undefined, {
      ecosystem,
      landscape,
      emergent,
      census: compileCensus,
      ...(revision > placeRevision ? { revision } : {}),
    });
    compileCacheKey = cacheKey;
    compileCacheValue = next;
    return next;
  };
  let compiled: CompiledVillagePlace = compileCurrentPlace();

  // Trade-enhanced produce batches (for example mill + bakery garden food)
  // can reach three units; live ecosystem walking residents carry a small
  // harvest basket so those batches are deliverable. The cast cap stays 12.
  const VILLAGE_ECOSYSTEM_CARRY_CAPACITY = 3;
  const withLiveEcosystemTargets = (state: VillageSimState): VillageSimState => {
    if (!ecosystem) return state;
    const currentMaterials = state.config.targetStock.materials ?? 0;
    const nextMaterials =
      currentMaterials > 0 ? villageMaterialsTarget(state) : currentMaterials;
    const currentFood = state.config.targetStock.food ?? 0;
    const nextFood =
      currentFood > 0
        ? Math.max(40, state.residents.length * 4)
        : currentFood;
    const needsCapacity = state.residents.some(
      (resident) => resident.capacity < VILLAGE_ECOSYSTEM_CARRY_CAPACITY
    );
    const needsTarget =
      nextMaterials !== currentMaterials || nextFood !== currentFood;
    if (!needsCapacity && !needsTarget) return state;
    return {
      ...state,
      ...(needsCapacity
        ? {
            residents: state.residents.map((resident) =>
              resident.capacity < VILLAGE_ECOSYSTEM_CARRY_CAPACITY
                ? {
                    ...resident,
                    capacity: VILLAGE_ECOSYSTEM_CARRY_CAPACITY,
                  }
                : resident
            ),
          }
        : {}),
      ...(needsTarget
        ? {
            config: {
              ...state.config,
              targetStock: {
                ...state.config.targetStock,
                materials: nextMaterials,
                food: nextFood,
              },
            },
          }
        : {}),
    };
  };

  const createCoreStateFor = (
    currentCompiled: CompiledVillagePlace
  ): VillageSimState => {
    const environment: VillageEnvironmentSnapshot = {
      revision: currentCompiled.environment.revision,
      layout: currentCompiled.environment.layout,
      factors: {},
    };
    return withLiveEcosystemTargets(
      createVillageSimState({
        seed: simSeed,
        simProfile: ecosystem ? "living" : "logistics-only",
        ...(emergence !== undefined ? { emergence } : {}),
        environment,
        residents: buildResidentInits(currentCompiled),
        storeCargo: ecosystem
          ? { food: 12, materials: 4 }
          : { food: 2, materials: 2 },
        config: {
          targetStock: ecosystem ? { food: 40, materials: 3 } : { food: 40 },
        },
      })
    );
  };

  let coreState: VillageSimState = createCoreStateFor(compiled);
  let latestObservation: VillageObservation = observeVillageSim(coreState);
  const useSimWorker = runtimeOptions.simWorker ?? villageSimWorkerEnabled();
  let simWorker: VillageSimWorkerClient | null = null;
  let simWorkerBusy = false;
  if (useSimWorker) {
    simWorker = VillageSimWorkerClient.tryCreate();
    if (simWorker) {
      void simWorker.init(coreState).catch(() => {
        simWorker = null;
      });
    }
  }
  let pendingSeconds = 0;
  let cachedView: VillageObservationView | null = null;
  let viewDirty = true;
  let simulationObservationEpoch = 0;
  const markObservationUpdated = (): void => {
    simulationObservationEpoch += 1;
    viewDirty = true;
  };
  let applyingReplay = false;
  let lastSavedTick = saved ? saved.tick : 0;
  const editLog: VillageEditRecord[] = [];

  const syncSimWorkerState = (): void => {
    if (!simWorker) return;
    void simWorker.syncState(coreState).catch(() => {
      simWorker = null;
    });
  };

  const dispatch = (command: VillageCommand): void => {
    coreState = applyVillageSimCommand(coreState, command);
    latestObservation = observeVillageSim(coreState);
    markObservationUpdated();
    syncSimWorkerState();
  };

  /**
   * Resolve the current editable place and dispatch one environment delta when
   * the revision/fingerprint advanced or a completion acknowledgement is due.
   */
  const syncEnvironment = (
    causeId: string | null,
    options: { appliedCompletionIds?: readonly string[]; forceAck?: boolean } = {}
  ): boolean => {
    const baseRevision = coreState.environmentRevision;
    compiled = compileCurrentPlace();
    let env = compiled.environment;
    if (
      env.fingerprint !== coreState.environmentLayoutFingerprint &&
      env.revision <= baseRevision
    ) {
      environmentRevisionFloor = baseRevision + 1;
      compiled = compileCurrentPlace();
      env = compiled.environment;
    }
    const appliedCompletionIds = options.appliedCompletionIds ?? [];
    const needsAck = options.forceAck === true || appliedCompletionIds.length > 0;
    if (env.revision < baseRevision) {
      throw new Error(
        `village environment revision regressed (${env.revision} < ${baseRevision})`
      );
    }
    const revisionAdvanced = env.revision > baseRevision;
    const fingerprintChanged =
      env.fingerprint !== coreState.environmentLayoutFingerprint;
    if (!revisionAdvanced && !fingerprintChanged && !needsAck) return false;
    const layoutForDelta =
      revisionAdvanced || fingerprintChanged ? env.layout : undefined;
    dispatch({
      type: "apply_environment",
      delta: {
        baseRevision,
        revision: env.revision,
        causeId,
        ...(layoutForDelta !== undefined ? { layout: layoutForDelta } : {}),
        ...(needsAck ? { appliedCompletionIds } : {}),
      },
    });
    return true;
  };

  const refreshCensusOffers = (): void => {
    if (!ecosystem) return;
    const census = villageCensusPopulation(coreState);
    const nextCensus =
      census >= VILLAGE_SECOND_TRADE_CENSUS
        ? VILLAGE_SECOND_TRADE_CENSUS
        : 0;
    if (nextCensus === compileCensus) return;
    compileCensus = nextCensus;
    syncEnvironment(coreState.lastEventId, {});
  };

  const stepCoreOnce = (): boolean => {
    coreState = withLiveEcosystemTargets(stepVillageSim(coreState));
    const completionApplied = drainCompletions();
    refreshCensusOffers();
    return completionApplied;
  };

  /**
   * Drain deterministic repair completions emitted by simulation work. Each
   * completion maps through the stable repair edge/placement identity, applies
   * once to the place, and is acknowledged in the following environment delta.
   */
  const completionChangeIdFor = (
    completion: VillageCompletion
  ): string | null => {
    const record = completion as unknown as {
      readonly kind?: unknown;
      readonly changeId?: unknown;
      readonly siteId?: unknown;
    };
    if (
      typeof record.changeId === "string" &&
      record.changeId.length > 0
    ) {
      return record.changeId;
    }
    if (typeof record.siteId === "string") {
      const site = compiled.layout.sites.find(
        (candidate) => candidate.id === record.siteId
      );
      if (
        site &&
        site.rule.type === "project" &&
        site.rule.completion.kind === "place_change"
      ) {
        return site.rule.completion.changeId;
      }
    }
    return null;
  };

  /**
   * Drain deterministic completions emitted by simulation work. Place-change
   * completions map their opaque change id back to the currently validated
   * compiled plan, revalidate it against the live place, apply once through the
   * ordinary placement domain, and acknowledge it in the following delta.
   */
  const drainCompletions = (): boolean => {
    let changedAnything = false;
    let guard = 0;
    while (coreState.pendingCompletions.length > 0 && guard < 16) {
      guard += 1;
      const completion = coreState.pendingCompletions[0]!;
      const completionKind = (
        completion as unknown as { readonly kind?: unknown }
      ).kind;
      const changeId = completionChangeIdFor(completion);
      const placeChange =
        completionKind === "place_change" ||
        changeId !== null ||
        compiled.placeChanges.some(
          (candidate) => candidate.siteId === completion.siteId
        );
      if (placeChange) {
        const opportunity = changeId
          ? compiled.placeChanges.find(
              (candidate) => candidate.changeId === changeId
            )
          : compiled.placeChanges.find(
              (candidate) => candidate.siteId === completion.siteId
            );
        const plan = opportunity?.plan ?? null;
        const currentState = world.getState();
        const revalidation =
          plan === null
            ? null
            : revalidateVillagePlaceChange(
                currentState as VillagePlace,
                plan
              );
        let applied: boolean;
        if (
          plan &&
          revalidation?.valid &&
          plan.demolitionPlacementId
        ) {
          applied = world.applyPlaceChangeCompletion(completion.id, {
            kind: "demolishStructure",
            placementId: plan.demolitionPlacementId,
          });
        } else if (plan && revalidation?.valid && plan.channel) {
          applied = world.applyPlaceChangeCompletion(completion.id, {
            kind: "placeChannel",
            placement: plan.channel,
          });
        } else if (
          plan &&
          revalidation?.valid &&
          (plan.upgrade || plan.tradeTier !== undefined) &&
          plan.placement
        ) {
          applied = world.applyPlaceChangeCompletion(completion.id, {
            kind: "upgradeStructure",
            placement: plan.placement,
          });
        } else if (plan && revalidation?.valid && plan.placement) {
          applied = world.applyPlaceChangeCompletion(completion.id, {
            kind: "placeStructure",
            placement: plan.placement,
          });
        } else {
          // Unknown/stale/invalid plan: consume the completion exactly once
          // with no place change and acknowledge it to core.
          applied = world.applyPlaceChangeCompletion(completion.id, null);
        }
        const dispatched = syncEnvironment(completion.id, {
          appliedCompletionIds: [completion.id],
          forceAck: true,
        });
        if (applied || dispatched) changedAnything = true;
        if (!dispatched) break;
        continue;
      }
      const completionEdgeId =
        "edgeId" in completion ? completion.edgeId : undefined;
      const bridge = compiled.bridges.find(
        (candidate) =>
          candidate.edgeId === completionEdgeId ||
          candidate.placementId === completion.siteId ||
          candidate.id === completion.siteId
      );
      const opportunity = bridge
        ? undefined
        : compiled.opportunities.find(
            (candidate) =>
              candidate.kind === "crossing" &&
              candidate.edgeId === completionEdgeId ||
              candidate.kind === "crossing" &&
                (candidate.placementId === completion.siteId ||
                  candidate.siteId === completion.siteId)
          );
      const placementId =
        bridge?.placementId ?? opportunity?.placementId ?? completion.siteId;
      // A new-crossing project materializes its validated placement through
      // the same completion mutator as bridge repair; a repair completion for
      // a missing/removed bridge never invents a phantom crossing.
      const fallbackPlacement =
        !bridge &&
        opportunity &&
        opportunity.kind === "crossing" &&
        completionKind === "open_edge"
          ? createBridgePlacement({
              id: opportunity.placementId,
              cell: opportunity.cell,
              endpoints: opportunity.endpointCells,
              variant: opportunity.variant,
              status: "open",
            })
          : undefined;
      const applied = world.applyBridgeCompletion(
        completion.id,
        placementId,
        fallbackPlacement
      );
      const dispatched = syncEnvironment(completion.id, {
        appliedCompletionIds: [completion.id],
        forceAck: true,
      });
      if (applied || dispatched) changedAnything = true;
      if (!dispatched) break;
    }
    if (changedAnything) {
      latestObservation = observeVillageSim(coreState);
      markObservationUpdated();
    }
    return changedAnything;
  };

  const drainAllCompletions = (): boolean => {
    let changed = false;
    let guard = 0;
    while (coreState.pendingCompletions.length > 0 && guard < 16) {
      guard += 1;
      if (!drainCompletions()) break;
      refreshCensusOffers();
      changed = true;
    }
    return changed;
  };

  const simWorkerMayStep = (): boolean =>
    Boolean(simWorker && !applyingReplay && !simWorkerBusy);

  const editCauseId = (record: VillageEditRecord, index: number): string =>
    `edit:${record.atTick}:${index}`;

  const applyEdit = (
    record: VillageEditRecord,
    options: { record: boolean; strict?: boolean; index: number }
  ): boolean => {
    let changed = false;
    switch (record.type) {
      case "place":
        changed = world.place(record.x, record.z);
        break;
      case "erase":
        changed = world.erase(record.x, record.z);
        break;
      case "paint":
        changed = world.paintTerrain(record.x, record.z, record.kind);
        break;
      case "placeBridge": {
        const rawState = world.getState();
        const state = rawState as VillagePlace;
        if (
          findBridgePlacementAtCell(rawState.placements ?? [], {
            x: record.placement.cells[0]?.x ?? -1,
            z: record.placement.cells[0]?.z ?? -1,
          })
        ) {
          break;
        }
        const preview = previewBridgePlacement(state, record.placement);
        if (!preview.placement || preview.errors.length > 0) {
          break;
        }
        const normalized: BridgePlacement = {
          id: preview.placement.placementId,
          kind: "bridge",
          cells: preview.placement.cells.map((cell) => ({ ...cell })),
          endpoints: [
            { ...preview.placement.endpointCells[0] },
            { ...preview.placement.endpointCells[1] },
          ],
          variant: preview.placement.variant,
          status: record.placement.status,
        };
        changed = world.commitBridgePlacement(normalized);
        break;
      }
      case "placeStructure": {
        const rawState = world.getState();
        const state = rawState as VillagePlace;
        const cell = record.placement.cells[0];
        if (
          cell &&
          findPlacementAtCell(rawState.placements ?? [], cell)
        ) {
          break;
        }
        const preview = previewVillagePlacement(state, record.placement);
        if (
          !preview.placement ||
          preview.placement.kind === "bridge" ||
          preview.placement.kind === "channel" ||
          preview.errors.length > 0
        ) {
          break;
        }
        const normalized: StructurePlacement = createStructurePlacement({
          id: preview.placement.placementId,
          kind: preview.placement.kind,
          cell: preview.placement.cell,
          cells: preview.placement.cells,
          approach: preview.placement.approach,
          facing: preview.placement.facing,
        });
        changed = world.commitStructurePlacement(normalized);
        break;
      }
      case "damageBridge":
        changed = world.damageBridgePlacement(record.placementId);
        break;
      case "demolishBridge":
        changed = world.demolishBridgePlacement(record.placementId);
        break;
      case "demolishStructure":
        changed = world.demolishStructurePlacement(record.placementId);
        break;
      case "undo":
        changed = world.undo();
        break;
      case "redo":
        changed = world.redo();
        break;
    }
    if (!changed) {
      if (options.strict) {
        throw new Error(`village edit replay failed: ${record.type}`);
      }
      return false;
    }
    if (options.record) editLog.push(cloneEditRecord(record));
    changed = syncEnvironment(editCauseId(record, options.index)) || changed;
    if (coreState.residents.length === 0) {
      const homeSites = compiled.layout.sites.filter(
        (site) => site.rule.type === "home"
      ).length;
      if (homeSites > 0) {
        const desiredCount = Math.min(
          homeSites * 2,
          VILLAGE_RESIDENT_SPECS.length
        );
        const initialResidents = buildResidentInits(compiled).slice(
          0,
          desiredCount
        );
        if (initialResidents.length > 0) {
          const environment: VillageEnvironmentSnapshot = {
            revision: compiled.environment.revision,
            layout: compiled.environment.layout,
            factors: {},
          };
          coreState = withLiveEcosystemTargets(
            createVillageSimState({
              seed: simSeed,
              simProfile: ecosystem ? "living" : "logistics-only",
              ...(emergence !== undefined ? { emergence } : {}),
              environment,
              residents: initialResidents,
              storeCargo: ecosystem
                ? { food: 12, materials: 4 }
                : { food: 2, materials: 2 },
              config: {
                targetStock: ecosystem
                  ? { food: 40, materials: 3 }
                  : { food: 40 },
              },
            })
          );
          latestObservation = observeVillageSim(coreState);
          if (simWorker) {
            void simWorker.init(coreState).catch(() => {
              simWorker = null;
            });
          }
          markObservationUpdated();
        }
      }
    }
    viewDirty = true;
    return true;
  };

  let restoreSimStepsRemaining = MAX_VILLAGE_RESTORE_SIM_STEPS;

  const stepUntilTick = (targetTick: number): void => {
    while (coreState.tick < targetTick) {
      if (applyingReplay) {
        if (restoreSimStepsRemaining <= 0) {
          throw new Error("village restore sim step budget exceeded");
        }
        restoreSimStepsRemaining -= 1;
      }
      stepCoreOnce();
    }
    latestObservation = observeVillageSim(coreState);
    markObservationUpdated();
  };

  const restoreSimFromSave = (
    save: VillageSaveV2,
    currentCompiled: CompiledVillagePlace
  ): VillageSimState | null => {
    if (!save.sim) return null;
    if (
      save.sim.environmentLayoutFingerprint !==
      villageSimEnvironmentLayoutFingerprint(currentCompiled.environment.layout)
    ) {
      return null;
    }
    if (save.sim.environmentRevision > currentCompiled.environment.revision) {
      return null;
    }
    if (save.sim.seed !== save.seed || save.sim.tick !== save.tick) {
      return null;
    }
    return save.sim;
  };

  const restoreFromPlaceSnapshotOnly = (save: VillageSaveV2): void => {
    const restoredPlace = restoreVillagePlaceSnapshot(save.place);
    if (!restoredPlace) {
      throw new Error("village place snapshot restore failed");
    }
    simSeed = save.seed;
    resetRuntimeWorld(simSeed);
    world.loadState({
      ...restoredPlace,
      ecosystem,
      landscape,
    });
    compileCacheKey = null;
    compileCacheValue = null;
    environmentRevisionFloor = save.sim?.environmentRevision ?? 0;
    compileCensus = save.sim ? villageCensusPopulation(save.sim) : 0;
    compiled = compileCurrentPlace();
    const restoredCore = restoreSimFromSave(save, compiled);
    if (restoredCore) {
      coreState = restoredCore;
      compileCensus = villageCensusPopulation(coreState);
    } else {
      coreState = createCoreStateFor(compiled);
      coreState = {
        ...coreState,
        tick: save.tick,
        elapsedSeconds: save.tick * VILLAGE_FIXED_STEP_SECONDS,
      };
    }
    refreshCensusOffers();
    syncEnvironment("restore-place", { forceAck: true });
    latestObservation = observeVillageSim(coreState);
    markObservationUpdated();
    pendingSeconds = save.pendingSeconds;
    lastSavedTick = save.tick;
    editLog.length = 0;
    editLog.push(...save.edits.map(cloneEditRecord));
    cachedView = null;
    viewDirty = true;
    syncSimWorkerState();
  };

  let autoPersistScheduled = false;
  const scheduleAutoPersist = (): void => {
    if (autoPersistScheduled) return;
    if (typeof requestIdleCallback === "function") {
      autoPersistScheduled = true;
      requestIdleCallback(
        () => {
          autoPersistScheduled = false;
          persist();
        },
        { timeout: 1000 }
      );
      return;
    }
    persist();
  };

  const persist = (): void => {
    if (applyingReplay || villageFreshStartBlocksPersist() || simWorkerBusy) {
      return;
    }
    const state = world.getState();
    const save: VillageSaveV2 = {
      v: VILLAGE_SAVE_VERSION,
      seed: simSeed,
      layout,
      tick: coreState.tick,
      pendingSeconds,
      edits: editLog.map(cloneEditRecord),
      place: serializeVillagePlaceSnapshot(state),
      sim: serializeVillageSaveSim(coreState),
      ...(profile.simProfile === "living"
        ? { ecosystem: true, landscape: true, emergent: true }
        : {}),
    };
    saveVillageSave(save);
    lastSavedTick = coreState.tick;
  };

  const resetRuntimeWorld = (seed: number): void => {
    world.reset(seed, layout);
    world.setEcosystem(ecosystem);
    world.setLandscape(landscape);
  };

  const initializeFresh = (): void => {
    simSeed = requestedWorldSeed;
    resetRuntimeWorld(simSeed);
    compileCacheKey = null;
    compileCacheValue = null;
    compileCensus = 0;
    environmentRevisionFloor = 0;
    compiled = compileCurrentPlace();
    coreState = createCoreStateFor(compiled);
    refreshCensusOffers();
    latestObservation = observeVillageSim(coreState);
    pendingSeconds = 0;
    cachedView = null;
    viewDirty = true;
    editLog.length = 0;
    lastSavedTick = 0;
    syncSimWorkerState();
  };

  const replayEditsOnLoad =
    runtimeOptions.replayEditsOnLoad ?? defaultReplayEditsOnLoad();

  if (saved) {
    let restored = false;
    let restoreFailedOnBudget = false;
    const restoredEdits: VillageEditRecord[] = [];
    const skipReplay =
      saved.tick > MAX_VILLAGE_RESTORE_SIM_STEPS ||
      saved.tick * VILLAGE_FIXED_STEP_SECONDS +
        saved.pendingSeconds >
        MAX_VILLAGE_RESTORE_SIM_STEPS * VILLAGE_FIXED_STEP_SECONDS;
    applyingReplay = true;
    restoreSimStepsRemaining = MAX_VILLAGE_RESTORE_SIM_STEPS;
    try {
      const readSnapshotOnly = replayEditsOnLoad ? skipReplay : true;
      if (readSnapshotOnly) {
        restoreFromPlaceSnapshotOnly(saved);
        restored = true;
        if (
          !replayEditsOnLoad &&
          !skipReplay &&
          hasTrappedEnclosedResident(compiled, coreState)
        ) {
          restored = false;
        }
      }
      if (!restored && !skipReplay) {
        simSeed = saved.seed;
        resetRuntimeWorld(simSeed);
        compileCacheKey = null;
        compileCacheValue = null;
        compileCensus = 0;
        environmentRevisionFloor = 0;
        editLog.length = 0;
        const replayEdits = saved.edits.map(cloneEditRecord);
        compiled = compileCurrentPlace();
        coreState = createCoreStateFor(compiled);
        refreshCensusOffers();
        latestObservation = observeVillageSim(coreState);
        markObservationUpdated();
        for (let index = 0; index < replayEdits.length; index += 1) {
          const record = replayEdits[index]!;
          stepUntilTick(record.atTick);
          const ok = applyEdit(record, {
            record: false,
            strict: true,
            index,
          });
          if (!ok) {
            throw new Error(`village edit replay skipped ${record.type}`);
          }
          restoredEdits.push(cloneEditRecord(record));
        }
        stepUntilTick(saved.tick);
        const restoredPlace = restoreVillagePlaceSnapshot(saved.place);
        if (!restoredPlace) {
          throw new Error("village place snapshot restore failed");
        }
        const replayFingerprint = compileCurrentPlace().environment.fingerprint;
        world.loadState({
          ...restoredPlace,
          ecosystem,
          landscape,
        });
        compileCacheKey = null;
        compileCacheValue = null;
        const restoredCompiled = compileCurrentPlace();
        if (restoredCompiled.environment.fingerprint !== replayFingerprint) {
          syncEnvironment("restore-place");
        } else {
          compiled = restoredCompiled;
        }
        refreshCensusOffers();
        pendingSeconds = saved.pendingSeconds;
        lastSavedTick = saved.tick;
        editLog.push(...restoredEdits);
        syncSimWorkerState();
        restored = true;
      }
    } catch (error) {
      restored = false;
      restoreFailedOnBudget =
        error instanceof Error &&
        error.message.includes("village restore sim step budget exceeded");
    }
    if (!restored && (skipReplay || restoreFailedOnBudget)) {
      try {
        restoreFromPlaceSnapshotOnly(saved);
        restored = true;
      } catch {
        restored = false;
      }
    }
    applyingReplay = false;
    if (!restored) initializeFresh();
  } else {
    initializeFresh();
  }

  const buildView = (): VillageObservationView =>
    projectVillageView({
      observation: latestObservation,
      layout: compiled.layout,
      nodeCells: compiled.nodeCells,
      siteCells: compiled.siteCells,
      bridges: compiled.bridges,
      opportunities: compiled.opportunities,
      placeChanges: compiled.placeChanges,
      markers: compiled.markers,
      edgeTravelSeconds: coreState.config.edgeTravelSeconds,
    });

  const previewBridge = (
    cell: VillageCell,
    options: {
      variant?: BridgeVariant;
      endpoints?: readonly [VillageCell, VillageCell];
    } = {}
  ): VillageBridgePreview => {
    const state = world.getState() as VillagePlace;
    const variant = options.variant ?? "rope";
    const cellPoint = { x: cell.x, z: cell.z };
    let endpoints: readonly [VillageCell, VillageCell] | null | undefined =
      options.endpoints;
    if (!endpoints) {
      endpoints = previewBridgeEndpoints(state, cellPoint);
    }
    if (!endpoints) {
      return {
        cell: cellPoint,
        variant,
        endpoints: null,
        placement: null,
        errors: [
          {
            placementId: `bridge:${cell.x},${cell.z}`,
            cell: cellPoint,
            code: "no_walkable_endpoints",
            message:
              "Bridge placement needs two opposite walkable bank endpoints",
          },
        ],
      };
    }
    const candidate = createBridgePlacement({
      cell: cellPoint,
      endpoints: [
        { x: endpoints[0].x, z: endpoints[0].z },
        { x: endpoints[1].x, z: endpoints[1].z },
      ],
      variant,
      status: "open",
    });
    const preview = previewBridgePlacement(state, candidate);
    return {
      cell: cellPoint,
      variant,
      endpoints: [
        { x: endpoints[0].x, z: endpoints[0].z },
        { x: endpoints[1].x, z: endpoints[1].z },
      ],
      placement: preview.placement,
      errors: preview.errors,
    };
  };

  const previewStructure = (
    kind: StructurePlacementKind,
    cell: VillageCell
  ): VillageStructurePreview => {
    const state = world.getState() as VillagePlace;
    const cellPoint = { x: cell.x, z: cell.z };
    const preview = previewStructurePlacement(state, kind, cellPoint);
    return {
      kind,
      cell: cellPoint,
      placement: preview.placement,
      approach: preview.placement
        ? { x: preview.placement.approach.x, z: preview.placement.approach.z }
        : null,
      facing: preview.placement?.facing ?? null,
      errors: preview.errors,
    };
  };

  const runtime: VillageRuntime = {
    getWorld(): VillageWorld {
      return world;
    },
    getLayout(): VillageLayoutId {
      return layout;
    },
    getEcosystemEnabled(): boolean {
      return ecosystem;
    },
    getLandscapeEnabled(): boolean {
      return landscape;
    },
    getEmergentEnabled(): boolean {
      return emergent;
    },
    getWorldState(): VillageWorldState {
      return world.getState();
    },
    getEnvironment() {
      return compiled.environment;
    },
    getObservation(): VillageObservationView {
      if (!cachedView || viewDirty) {
        cachedView = buildView();
        viewDirty = false;
      }
      return cachedView;
    },
    getSimulationObservationEpoch(): number {
      return simulationObservationEpoch;
    },
    isSimWorkerStepInFlight(): boolean {
      return simWorkerBusy;
    },
    getSimulationDisplaySeconds(): number {
      return coreState.elapsedSeconds + pendingSeconds;
    },
    advance(dtSeconds: number): void {
      if (!(dtSeconds > 0)) return;
      const fixedStepCall =
        Math.abs(dtSeconds - VILLAGE_FIXED_STEP_SECONDS) <= 1e-9;
      pendingSeconds += dtSeconds;
      if (simWorkerBusy) {
        // Worker owns coreState while a batch is in flight; keep accumulating
        // pendingSeconds so we never step synchronously and get rolled back.
        return;
      }
      let stepsNeeded = 0;
      while (pendingSeconds + 1e-9 >= VILLAGE_FIXED_STEP_SECONDS) {
        pendingSeconds -= VILLAGE_FIXED_STEP_SECONDS;
        stepsNeeded += 1;
      }
      if (pendingSeconds < 0) pendingSeconds = 0;
      if (stepsNeeded <= 0) return;

      const workerEligible = simWorkerMayStep();
      const syncCap = workerEligible
        ? VILLAGE_MAX_SYNC_STEPS_PER_FRAME
        : stepsNeeded;
      let syncSteps = Math.min(stepsNeeded, syncCap);
      let workerSteps = stepsNeeded - syncSteps;
      if (workerSteps > 0 && !workerEligible) {
        syncSteps = stepsNeeded;
        workerSteps = 0;
      }

      let completionApplied = false;
      for (let index = 0; index < syncSteps; index += 1) {
        if (stepCoreOnce()) completionApplied = true;
      }

      const publishObservation = (forcePersist: boolean): void => {
        latestObservation = observeVillageSim(coreState);
        markObservationUpdated();
        if (forcePersist || completionApplied || fixedStepCall) {
          persist();
        } else if (coreState.tick - lastSavedTick >= AUTO_PERSIST_TICK_INTERVAL) {
          scheduleAutoPersist();
        }
      };

      if (syncSteps > 0) {
        publishObservation(false);
      }

      if (workerSteps > 0 && simWorker) {
        simWorkerBusy = true;
        const worker = simWorker;
        const totalWorkerSteps = workerSteps;
        const runWorkerBatches = async (): Promise<void> => {
          if (syncSteps > 0) {
            await worker.syncState(coreState);
          }
          let remaining = totalWorkerSteps;
          while (remaining > 0) {
            const batch = Math.min(
              remaining,
              VILLAGE_MAX_WORKER_STEPS_PER_BATCH
            );
            const result = await worker.step(batch);
            coreState = withLiveEcosystemTargets(result.state);
            const drained = drainAllCompletions();
            completionApplied = completionApplied || drained;
            latestObservation = drained
              ? observeVillageSim(coreState)
              : result.observation;
            markObservationUpdated();
            remaining -= batch;
          }
          if (completionApplied) {
            syncSimWorkerState();
          }
          if (completionApplied) {
            persist();
          } else if (coreState.tick - lastSavedTick >= AUTO_PERSIST_TICK_INTERVAL) {
            scheduleAutoPersist();
          }
        };
        void runWorkerBatches()
          .catch(() => {
            simWorker = null;
            for (let index = 0; index < totalWorkerSteps; index += 1) {
              if (stepCoreOnce()) completionApplied = true;
            }
            publishObservation(true);
          })
          .finally(() => {
            simWorkerBusy = false;
          });
      }
    },
    previewPlacement(kind, cell, options = {}) {
      if (kind === "bridge") {
        const bridge = previewBridge(cell, options);
        const preview: VillagePlacementPreview = {
          kind: "bridge",
          cell: bridge.cell,
          placement: bridge.placement,
          errors: bridge.errors,
          variant: bridge.variant,
          endpoints: bridge.endpoints,
          approach: null,
          facing: bridge.placement?.yaw ?? null,
        };
        return preview;
      }
      if (kind === "channel") {
        const cellPoint = { x: cell.x, z: cell.z };
        return {
          kind,
          cell: cellPoint,
          placement: null,
          errors: [
            {
              placementId: null,
              cell: cellPoint,
              code: "unsupported_tool",
              message: "Irrigation channels are built through water projects",
            },
          ],
          approach: null,
          facing: null,
        };
      }
      const structure = previewStructure(kind, cell);
      const preview: VillagePlacementPreview = {
        kind,
        cell: structure.cell,
        placement: structure.placement,
        errors: structure.errors,
        approach: structure.approach,
        facing: structure.facing,
      };
      return preview;
    },
    previewBridge,
    previewStructure,
    placePlacement(kind, cell, options = {}) {
      if (kind === "bridge") {
        return runtime.placeBridge(cell, options);
      }
      if (kind === "channel") return false;
      return runtime.placeStructure(kind, cell);
    },
    placeBridge(cell, options = {}): boolean {
      const state = world.getState();
      const cellPoint = { x: cell.x, z: cell.z };
      const existing = findBridgePlacementAtCell(
        state.placements ?? [],
        cellPoint
      );
      if (existing) return false;
      const preview = previewBridge(cellPoint, options);
      if (!preview.placement || preview.errors.length > 0) return false;
      const placement: BridgePlacement = {
        id: preview.placement.placementId,
        kind: "bridge",
        cells: [{ x: preview.placement.cells[0]!.x, z: preview.placement.cells[0]!.z }],
        endpoints: [
          { ...preview.placement.endpointCells[0] },
          { ...preview.placement.endpointCells[1] },
        ],
        variant: preview.placement.variant,
        status: "open",
      };
      const changed = applyEdit(
        {
          atTick: coreState.tick,
          type: "placeBridge",
          placement,
        },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    placeStructure(kind: StructurePlacementKind, cell: VillageCell): boolean {
      const state = world.getState();
      const cellPoint = { x: cell.x, z: cell.z };
      if (findPlacementAtCell(state.placements ?? [], cellPoint)) return false;
      const preview = previewStructure(kind, cellPoint);
      if (!preview.placement || preview.errors.length > 0) return false;
      const placement = createStructurePlacement({
        id: preview.placement.placementId,
        kind: preview.placement.kind,
        cell: preview.placement.cell,
        cells: preview.placement.cells,
        approach: preview.placement.approach,
        facing: preview.placement.facing,
      });
      const changed = applyEdit(
        {
          atTick: coreState.tick,
          type: "placeStructure",
          placement,
        },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    placeAt(x: number, z: number): boolean {
      const changed = applyEdit(
        { atTick: coreState.tick, type: "place", x, z },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    eraseAt(x: number, z: number): boolean {
      const changed = applyEdit(
        { atTick: coreState.tick, type: "erase", x, z },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    paintTerrainAt(x: number, z: number, kind: VillagePaintKind): boolean {
      const changed = applyEdit(
        { atTick: coreState.tick, type: "paint", x, z, kind },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    damageBridgeAt(x: number, z: number): boolean {
      const state = world.getState();
      const placement = findBridgePlacementAtCell(state.placements ?? [], {
        x,
        z,
      });
      if (!placement) return false;
      const changed = applyEdit(
        {
          atTick: coreState.tick,
          type: "damageBridge",
          placementId: placement.id,
        },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    damageBridge(cell: VillageCell): boolean {
      return runtime.damageBridgeAt(cell.x, cell.z);
    },
    demolishBridgeAt(x: number, z: number): boolean {
      const state = world.getState();
      const placement = findBridgePlacementAtCell(state.placements ?? [], {
        x,
        z,
      });
      if (!placement) return false;
      const changed = applyEdit(
        {
          atTick: coreState.tick,
          type: "demolishBridge",
          placementId: placement.id,
        },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    demolishAt(x: number, z: number): boolean {
      const state = world.getState();
      const placement = findPlacementAtCell(state.placements ?? [], { x, z });
      if (!placement) return false;
      if (placement.kind === "bridge") {
        return runtime.demolishBridgeAt(x, z);
      }
      return runtime.demolishStructureAt(x, z);
    },
    demolishBridge(cell: VillageCell): boolean {
      return runtime.demolishBridgeAt(cell.x, cell.z);
    },
    demolishStructureAt(x: number, z: number): boolean {
      const state = world.getState();
      const placement = findPlacementAtCell(state.placements ?? [], { x, z });
      if (!placement || placement.kind === "bridge") return false;
      const changed = applyEdit(
        {
          atTick: coreState.tick,
          type: "demolishStructure",
          placementId: placement.id,
        },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    demolishStructure(cell: VillageCell): boolean {
      return runtime.demolishStructureAt(cell.x, cell.z);
    },
    undo(): boolean {
      const changed = applyEdit(
        { atTick: coreState.tick, type: "undo" },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    redo(): boolean {
      const changed = applyEdit(
        { atTick: coreState.tick, type: "redo" },
        { record: true, index: editLog.length }
      );
      if (changed) persist();
      return changed;
    },
    canUndo(): boolean {
      return world.canUndo();
    },
    canRedo(): boolean {
      return world.canRedo();
    },
    persist,
    dispose(options?: { persist?: boolean }): void {
      if (options?.persist !== false) persist();
      cachedView = null;
    },
  };

  return runtime;
}

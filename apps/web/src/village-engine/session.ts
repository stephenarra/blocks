/**
 * Headless `/village` session backed by the village simulation runtime.
 *
 * Same browser-safe runtime as the live `VillageHud`, exposed with a
 * small JSON-serializable inspection view and an explicit action subset for
 * the local CLI, stdio MCP server and tests. No DOM/Three.js or node:* imports.
 */

import type {
  Cargo,
  VillageCargoLedger,
  VillageObservation,
} from "@blocks/core";

import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "./layouts";
import {
  summarizeVillageInspectionLegibility,
  type VillageInspectionLegibility,
} from "./playtestLegibility";
import {
  isBridgePlacement,
  isChannelPlacement,
  isStructurePlacementKind,
  type VillagePlacement,
  type StructurePlacementKind,
} from "./placements";
import {
  resolveVillageSimProfileFlags,
  type VillageSimProfile,
  type VillageSimProfileResolveInput,
} from "./livingVillageProfile";
import {
  createVillageRuntime,
  type VillageRuntimeOptions,
} from "./runtime";
import {
  clearVillageSave,
  loadVillageSave,
  serializeVillageSave,
  VILLAGE_SAVE_VERSION,
} from "./save";
import type {
  VillageCell,
  VillageGraphView,
  VillageOpportunityView,
  VillagePaintKind,
  VillageWorkSiteView,
} from "./sceneTypes";

export const DEFAULT_VILLAGE_SESSION_SEED = 42;

export interface VillageSessionOptions extends VillageSimProfileResolveInput {
  seed?: number;
  layout?: VillageLayoutId;
  simProfile?: VillageSimProfile;
  /**
   * Resume from an existing save in the active storage slot instead of
   * clearing the slot and starting fresh. Used by file-backed loaders after
   * staging a village save; headless callers default to fresh.
   */
  resume?: boolean;
}

export type VillageSessionAction =
  | {
      type: "place_structure";
      kind: StructurePlacementKind;
      x: number;
      z: number;
    }
  | { type: "place_bridge"; x: number; z: number }
  | { type: "demolish"; x: number; z: number }
  | { type: "damage_bridge"; x: number; z: number }
  | { type: "paint_terrain"; x: number; z: number; kind: VillagePaintKind }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "step"; seconds: number };

export interface VillageSessionApplyResult {
  applied: number;
  results: boolean[];
}

export interface VillageSessionInspection {
  seed: number;
  layout: VillageLayoutId;
  ecosystem: boolean;
  landscape: boolean;
  emergent: boolean;
  timeSeconds: number;
  tick: number;
  census: {
    population: number;
    residents: number;
    walking: number;
    waiting: number;
    working: number;
    resting: number;
  };
  residents: Array<{
    id: string;
    name: string;
    species: string;
    activity: string;
    x: number;
    z: number;
    moving: boolean;
    homeNodeId: string | null;
    nodeId: string;
    taskKind: string | null;
    cargo: Cargo;
    cargoLabel: string;
    cargoAmount: number;
    waiting: boolean;
    workSiteId: string | null;
    workAction: string | null;
  }>;
  homes: Array<{
    id: string;
    kind: string;
    label: string | null;
    nodeIds: string[];
    capacity: number;
    occupants: number;
  }>;
  sites: Array<{
    id: string;
    kind: string;
    label: string | null;
    ruleType: string;
    nodeIds: string[];
    cell: VillageCell | null;
    progressSeconds: number;
    completed: number;
    progress: number | null;
    active: boolean;
    waiting: boolean;
    workerId: string | null;
    workerIds: string[];
    passable: boolean | null;
    blockedReason: string | null;
    selected?: boolean;
    demand?: number;
    demandThreshold?: number;
  }>;
  stores: Array<{
    siteId: string;
    nodeId: string;
    cargo: Cargo;
    committed: Cargo;
    available: Cargo;
  }>;
  cargo: {
    ledger: VillageCargoLedger;
    totals: VillageObservation["totals"];
  };
  deliveries: number;
  placements: Array<Record<string, unknown>>;
  opportunities: Array<Record<string, unknown>>;
  projects: Array<Record<string, unknown>>;
  graph: VillageGraphView;
  lastEventId: string | null;
  legibility: VillageInspectionLegibility;
}

const PAINT_KINDS: ReadonlySet<string> = new Set<VillagePaintKind>([
  "meadow",
  "hill",
  "water",
]);

const isIntegerCoordinate = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value);

const isFiniteSeconds = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

export function parseVillageSessionActions(
  raw: unknown
): VillageSessionAction[] | null {
  if (!Array.isArray(raw)) return null;
  const actions: VillageSessionAction[] = [];
  for (const entry of raw) {
    const action = parseVillageSessionAction(entry);
    if (!action) return null;
    actions.push(action);
  }
  return actions;
}

function parseVillageSessionAction(
  raw: unknown
): VillageSessionAction | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  switch (record.type) {
    case "place_structure": {
      if (
        !isStructurePlacementKind(record.kind) ||
        !isIntegerCoordinate(record.x) ||
        !isIntegerCoordinate(record.z)
      ) {
        return null;
      }
      return {
        type: "place_structure",
        kind: record.kind,
        x: record.x,
        z: record.z,
      };
    }
    case "place_bridge":
    case "demolish":
    case "damage_bridge": {
      if (!isIntegerCoordinate(record.x) || !isIntegerCoordinate(record.z)) {
        return null;
      }
      return { type: record.type, x: record.x, z: record.z };
    }
    case "paint_terrain": {
      if (
        !isIntegerCoordinate(record.x) ||
        !isIntegerCoordinate(record.z) ||
        typeof record.kind !== "string" ||
        !PAINT_KINDS.has(record.kind)
      ) {
        return null;
      }
      return {
        type: "paint_terrain",
        x: record.x,
        z: record.z,
        kind: record.kind as VillagePaintKind,
      };
    }
    case "undo":
    case "redo":
      return { type: record.type };
    case "step": {
      if (!isFiniteSeconds(record.seconds)) return null;
      return { type: "step", seconds: record.seconds };
    }
    default:
      return null;
  }
}

function cloneCargo(cargo: Cargo | undefined): Cargo {
  return { ...(cargo ?? {}) };
}

function cloneCell(cell: VillageCell): VillageCell {
  return { x: cell.x, z: cell.z };
}

function summarizePlacement(
  placement: VillagePlacement
): Record<string, unknown> {
  const cells = placement.cells.map(cloneCell);
  if (isBridgePlacement(placement)) {
    return {
      id: placement.id,
      kind: placement.kind,
      cells,
      endpoints: [
        cloneCell(placement.endpoints[0]),
        cloneCell(placement.endpoints[1]),
      ],
      variant: placement.variant,
      status: placement.status,
    };
  }
  if (isChannelPlacement(placement)) {
    return {
      id: placement.id,
      kind: placement.kind,
      cells,
      targetSiteId: placement.targetSiteId,
      sourceCell: cloneCell(placement.sourceCell),
    };
  }
  return {
    id: placement.id,
    kind: placement.kind,
    cells,
    approach: cloneCell(placement.approach),
    facing: placement.facing,
    ...(placement.replacesSiteId !== undefined
      ? { replacesSiteId: placement.replacesSiteId }
      : {}),
    ...(placement.upgrade !== undefined ? { upgrade: placement.upgrade } : {}),
  };
}

function summarizeOpportunity(
  opportunity: VillageOpportunityView
): Record<string, unknown> {
  return {
    kind: opportunity.kind,
    siteId: opportunity.siteId,
    label: opportunity.label,
    cell: cloneCell(opportunity.cell),
    ...(opportunity.markerCell
      ? { markerCell: cloneCell(opportunity.markerCell) }
      : {}),
    ...(opportunity.markerKind !== undefined
      ? { markerKind: opportunity.markerKind }
      : {}),
    ...(opportunity.phase !== undefined ? { phase: opportunity.phase } : {}),
    ...(opportunity.completionKind !== undefined
      ? { completionKind: opportunity.completionKind }
      : {}),
    progress: opportunity.progress,
    active: opportunity.active,
    workerIds: [...opportunity.workerIds],
    demand: opportunity.demand,
    demandThreshold: opportunity.demandThreshold,
    selected: opportunity.selected,
    inputs: cloneCargo(opportunity.inputs),
    workSeconds: opportunity.workSeconds,
    completed: opportunity.completed,
  };
}

function summarizeSite(
  site: VillageObservation["sites"][number],
  workSite: VillageWorkSiteView | undefined
): VillageSessionInspection["sites"][number] {
  return {
    id: site.id,
    kind: site.kind,
    label: site.label ?? workSite?.label ?? null,
    ruleType: site.rule.type,
    nodeIds: [...site.nodeIds],
    cell: workSite ? cloneCell(workSite.cell) : null,
    progressSeconds: site.progressSeconds,
    completed: site.completed,
    progress: workSite?.progress ?? null,
    active: workSite?.active ?? Boolean(site.workerId),
    waiting: workSite?.waiting ?? false,
    workerId: site.workerId,
    workerIds: workSite
      ? [...workSite.workerIds]
      : site.workerId
        ? [site.workerId]
        : [],
    passable: site.passable,
    blockedReason: workSite?.blockedReason ?? null,
    ...(workSite?.selected !== undefined
      ? {
          selected: workSite.selected,
          demand: workSite.demand,
          demandThreshold: workSite.demandThreshold,
        }
      : {}),
  };
}

interface NormalizedVillageSessionOptions {
  seed: number;
  layout: VillageLayoutId;
  simProfile: VillageSimProfile;
  ecosystem: boolean;
  landscape: boolean;
  emergent: boolean;
}

function normalizeOptions(
  options: Omit<VillageSessionOptions, "resume">
): NormalizedVillageSessionOptions {
  const flags = resolveVillageSimProfileFlags(options);
  return {
    seed:
      typeof options.seed === "number" && Number.isFinite(options.seed)
        ? Math.floor(options.seed)
        : DEFAULT_VILLAGE_SESSION_SEED,
    layout: normalizeVillageLayout(
      options.layout ?? DEFAULT_VILLAGE_LAYOUT_ID
    ),
    simProfile: flags.simProfile,
    ecosystem: flags.ecosystem,
    landscape: flags.landscape,
    emergent: flags.emergent,
  };
}

export class VillageSession {
  private options: NormalizedVillageSessionOptions;
  private runtime: ReturnType<typeof createVillageRuntime>;

  constructor(options: VillageSessionOptions = {}) {
    this.options = normalizeOptions(options);
    if (options.resume !== true) this.clearStoredSave();
    this.runtime = this.createRuntime();
  }

  private runtimeOptions(): VillageRuntimeOptions {
    return {
      seed: this.options.seed,
      layout: this.options.layout,
      simProfile: this.options.simProfile,
    };
  }

  private createRuntime(): ReturnType<typeof createVillageRuntime> {
    return createVillageRuntime(this.runtimeOptions());
  }

  private clearStoredSave(): void {
    clearVillageSave(this.options.layout);
  }

  getSeed(): number {
    return this.options.seed;
  }

  getLayout(): VillageLayoutId {
    return this.options.layout;
  }

  getEcosystemEnabled(): boolean {
    return this.options.ecosystem;
  }

  getLandscapeEnabled(): boolean {
    return this.options.landscape;
  }

  getEmergentEnabled(): boolean {
    return this.options.emergent;
  }

  getRuntime(): ReturnType<typeof createVillageRuntime> {
    return this.runtime;
  }

  step(seconds: number): void {
    if (!(seconds > 0)) return;
    this.runtime.advance(seconds);
  }

  applyAction(action: VillageSessionAction): boolean {
    switch (action.type) {
      case "place_structure":
        return this.runtime.placeStructure(action.kind, {
          x: action.x,
          z: action.z,
        });
      case "place_bridge":
        return this.runtime.placeBridge({ x: action.x, z: action.z });
      case "demolish":
        return this.runtime.demolishAt(action.x, action.z);
      case "damage_bridge":
        return this.runtime.damageBridgeAt(action.x, action.z);
      case "paint_terrain":
        return this.runtime.paintTerrainAt(action.x, action.z, action.kind);
      case "undo":
        return this.runtime.undo();
      case "redo":
        return this.runtime.redo();
      case "step":
        this.step(action.seconds);
        return true;
    }
  }

  applyActions(
    actions: readonly VillageSessionAction[]
  ): VillageSessionApplyResult {
    const results = actions.map((action) => this.applyAction(action));
    return {
      applied: results.filter(Boolean).length,
      results,
    };
  }

  inspect(): VillageSessionInspection {
    const worldState = this.runtime.getWorldState();
    const view = this.runtime.getObservation();
    const core = view.core as VillageObservation;
    const coreResidentById = new Map(
      core.residents.map((resident) => [resident.id, resident])
    );
    const counts = { working: 0, transit: 0, resting: 0, waiting: 0 };
    for (const resident of view.residents) {
      counts[resident.activity] += 1;
    }
    const residents = view.residents.map((resident) => {
      const coreResident = coreResidentById.get(resident.id);
      return {
        id: resident.id,
        name: resident.name,
        species: resident.species,
        activity: resident.activity,
        x: resident.x,
        z: resident.z,
        moving: resident.moving,
        homeNodeId: coreResident?.homeNodeId ?? null,
        nodeId: coreResident?.nodeId ?? resident.occupancy.nodeId,
        taskKind: coreResident?.task.kind ?? null,
        cargo: cloneCargo(coreResident?.carried),
        cargoLabel: resident.cargoLabel,
        cargoAmount: resident.cargoAmount,
        waiting: resident.waiting,
        workSiteId: resident.workSiteId,
        workAction: resident.workAction,
      };
    });
    const workSiteById = new Map(
      view.workSites.map((workSite) => [workSite.id, workSite])
    );
    const homes = core.sites
      .filter((site) => site.rule.type === "home")
      .map((site) => ({
        id: site.id,
        kind: site.kind,
        label: site.label ?? null,
        nodeIds: [...site.nodeIds],
        capacity: site.rule.type === "home" ? site.rule.capacity : 0,
        occupants: core.residents.filter((resident) =>
          site.nodeIds.includes(resident.homeNodeId)
        ).length,
      }));
    return {
      seed: this.options.seed,
      layout: this.options.layout,
      ecosystem: this.options.ecosystem,
      landscape: this.options.landscape,
      emergent: this.options.emergent,
      timeSeconds: view.timeSeconds,
      tick: core.tick,
      census: {
        population: core.population?.census ?? view.residents.length,
        residents: view.residents.length,
        walking: counts.transit,
        waiting: counts.waiting,
        working: counts.working,
        resting: counts.resting,
      },
      residents,
      homes,
      sites: core.sites.map((site) =>
        summarizeSite(site, workSiteById.get(site.id))
      ),
      stores: core.stores.map((store) => ({
        siteId: store.siteId,
        nodeId: store.nodeId,
        cargo: cloneCargo(store.cargo),
        committed: cloneCargo(store.committed),
        available: cloneCargo(store.available),
      })),
      cargo: {
        ledger: {
          initialStored: cloneCargo(core.ledger.initialStored),
          produced: cloneCargo(core.ledger.produced),
          delivered: cloneCargo(core.ledger.delivered),
          withdrawn: cloneCargo(core.ledger.withdrawn),
          consumed: cloneCargo(core.ledger.consumed),
          lost: cloneCargo(core.ledger.lost),
        },
        totals: {
          stored: cloneCargo(core.totals.stored),
          carried: cloneCargo(core.totals.carried),
          committed: cloneCargo(core.totals.committed),
          available: cloneCargo(core.totals.available),
        },
      },
      deliveries: view.deliveries,
      placements: (worldState.placements ?? []).map(summarizePlacement),
      opportunities: view.opportunities
        .filter((opportunity) => !opportunity.completed)
        .map(summarizeOpportunity),
      projects: core.projects.map((project) => ({
        siteId: project.siteId,
        kind: project.kind,
        phase: project.phase,
        completionKind: project.completion.kind,
        nodeIds: [...project.nodeIds],
        inputs: cloneCargo(project.inputs),
        workSeconds: project.workSeconds,
        progressSeconds: project.progressSeconds,
        completed: project.completed,
        selected: project.selected,
        demand: project.demand,
        demandThreshold: project.demandThreshold,
        workerId: project.workerId,
        passable: project.passable,
        proposerId: project.proposerId,
        supporterCount: project.supporters.length,
      })),
      graph: {
        ...view.graph,
        bridges: view.graph.bridges.map((bridge) => ({
          ...bridge,
          cells: bridge.cells.map(cloneCell),
          endpointCells: [
            cloneCell(bridge.endpointCells[0]),
            cloneCell(bridge.endpointCells[1]),
          ] as [VillageCell, VillageCell],
        })),
      },
      lastEventId: core.lastEventId,
      legibility: summarizeVillageInspectionLegibility(core),
    };
  }

  /**
   * Persist the current runtime into the active village save slot and return
   * its village save JSON. Returns null when no browser/localStorage slot
   * is available (plain Node tests without a headless storage shim).
   */
  serialize(): string | null {
    this.runtime.persist();
    const save = loadVillageSave(this.options.layout);
    if (!save || save.v !== VILLAGE_SAVE_VERSION) return null;
    return serializeVillageSave(save);
  }

  reset(options: Omit<VillageSessionOptions, "resume"> = {}): void {
    this.clearStoredSave();
    this.runtime.dispose({ persist: false });
    this.options = normalizeOptions({
      seed: options.seed ?? this.options.seed,
      layout: options.layout ?? this.options.layout,
      simProfile: options.simProfile ?? this.options.simProfile,
      ecosystem: options.ecosystem,
      landscape: options.landscape,
      emergent: options.emergent,
    });
    this.runtime = this.createRuntime();
  }

  dispose(): void {
    this.runtime.dispose();
  }
}

export function createVillageSession(
  options: VillageSessionOptions = {}
): VillageSession {
  return new VillageSession(options);
}

export function formatVillageSessionInspection(
  inspection: VillageSessionInspection
): string {
  const lines: string[] = [];
  lines.push(
    `Village seed ${inspection.seed} · ${inspection.layout} · profile ${inspection.ecosystem && inspection.landscape && inspection.emergent ? "living" : "logistics-only"}`
  );
  lines.push(
    `Time ${inspection.timeSeconds.toFixed(2)}s · tick ${inspection.tick} · census ${inspection.census.population} · residents ${inspection.census.residents} · walking ${inspection.census.walking} · working ${inspection.census.working} · waiting ${inspection.census.waiting} · resting ${inspection.census.resting}`
  );
  lines.push(`Deliveries ${inspection.deliveries}`);
  if (inspection.residents.length > 0) {
    lines.push(`Residents (${inspection.residents.length}):`);
    for (const resident of inspection.residents) {
      const carry =
        resident.cargoAmount > 0
          ? `${resident.cargoLabel} ${resident.cargoAmount}`
          : "empty";
      lines.push(
        `  ${resident.id} ${resident.name} (${resident.species}) · ${resident.activity} · ${carry} · @ (${resident.x.toFixed(2)},${resident.z.toFixed(2)}) · node ${resident.nodeId}${resident.waiting ? " · WAITING" : ""}`
      );
    }
  }
  if (inspection.homes.length > 0) {
    lines.push(
      `Homes (${inspection.homes.length}): ${inspection.homes
        .map((home) => `${home.id} (${home.occupants}/${home.capacity})`)
        .join(", ")}`
    );
  }
  if (inspection.sites.length > 0) {
    const counts = new Map<string, number>();
    for (const site of inspection.sites) {
      const key = `${site.kind}:${site.ruleType}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    lines.push(
      `Sites (${inspection.sites.length}): ${[...counts.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([kind, count]) => `${kind} ${count}`)
        .join(", ")}`
    );
  }
  if (inspection.stores.length > 0) {
    lines.push(`Stores (${inspection.stores.length}):`);
    for (const store of inspection.stores) {
      const cargo =
        Object.keys(store.cargo).length > 0
          ? Object.entries(store.cargo)
              .map(([item, amount]) => `${item} ${amount}`)
              .join(", ")
          : "empty";
      lines.push(`  ${store.siteId} @ ${store.nodeId}: ${cargo}`);
    }
  }
  const placementCounts = new Map<string, number>();
  for (const placement of inspection.placements) {
    const kind = String(placement.kind ?? "unknown");
    placementCounts.set(kind, (placementCounts.get(kind) ?? 0) + 1);
  }
  lines.push(
    `Placements (${inspection.placements.length}): ${
      placementCounts.size === 0
        ? "none"
        : [...placementCounts.entries()]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([kind, count]) => `${kind} ${count}`)
            .join(", ")
    }`
  );
  lines.push(
    `Pending opportunities: ${inspection.opportunities.length} · projects: ${inspection.projects.length}`
  );
  if (inspection.opportunities.length > 0) {
    for (const opportunity of inspection.opportunities) {
      lines.push(
        `  ${String(opportunity.kind)} ${String(opportunity.siteId)} · ${String(opportunity.phase ?? "pending")} · progress ${Number(opportunity.progress ?? 0).toFixed(2)}`
      );
    }
  }
  lines.push(`Graph: ${inspection.graph.summary}`);
  return lines.join("\n");
}

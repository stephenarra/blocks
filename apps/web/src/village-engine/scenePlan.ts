/**
 * Pure village scene plan: the shared resolved plan plus explicit
 * placement-driven bridges, realized roads (folded into existing path data)
 * and physical wall segments. No geometry is derived from simulation state:
 * only authoritative environment placements draw roads or walls.
 */

import type { PathCell, ResolvedBuilding, VillagePlan } from "./resolve";
import type { ResolvedVillageEnvironment } from "./environment";
import type {
  VillageCell,
  VillageChannelView,
  VillageChannelWorkView,
  VillageFallowView,
  VillageOpportunityView,
  VillageTrailView,
} from "./sceneTypes";
import type { VillageWorldState } from "./world";

interface PlacementRecord {
  readonly kind?: unknown;
  readonly id?: unknown;
  readonly placementId?: unknown;
  readonly cell?: unknown;
  readonly cells?: unknown;
  readonly yaw?: unknown;
  readonly facing?: unknown;
  readonly rotation?: unknown;
  readonly rotationY?: unknown;
  readonly axis?: unknown;
  readonly orientation?: unknown;
  readonly visualAssetId?: unknown;
  readonly label?: unknown;
  readonly length?: unknown;
}

function isFiniteCell(value: unknown): value is VillageCell {
  if (!value || typeof value !== "object") return false;
  const cell = value as { x?: unknown; z?: unknown };
  return (
    typeof cell.x === "number" &&
    typeof cell.z === "number" &&
    Number.isFinite(cell.x) &&
    Number.isFinite(cell.z)
  );
}

function placementCells(record: PlacementRecord): VillageCell[] {
  const cells: VillageCell[] = [];
  if (Array.isArray(record.cells)) {
    for (const candidate of record.cells) {
      if (isFiniteCell(candidate)) {
        cells.push({ x: candidate.x, z: candidate.z });
      }
    }
  }
  if (cells.length === 0 && isFiniteCell(record.cell)) {
    cells.push({ x: record.cell.x, z: record.cell.z });
  }
  return cells;
}

function environmentPlacementRecords(
  environment: ResolvedVillageEnvironment
): readonly PlacementRecord[] {
  const raw = (environment as { readonly placements?: unknown }).placements;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (placement): placement is PlacementRecord =>
      Boolean(placement) && typeof placement === "object"
  );
}

function channelPathCells(record: PlacementRecord): VillageCell[] {
  const cells = placementCells(record);
  if (cells.length > 0) return cells;
  for (const key of ["path", "tiles", "cellPath"] as const) {
    const value = (record as Record<string, unknown>)[key];
    if (!Array.isArray(value)) continue;
    for (const candidate of value) {
      if (isFiniteCell(candidate)) {
        cells.push({ x: candidate.x, z: candidate.z });
      }
    }
    if (cells.length > 0) break;
  }
  return cells;
}

function finiteCellValue(value: unknown): VillageCell | null {
  if (isFiniteCell(value)) return { x: value.x, z: value.z };
  if (typeof value === "string") {
    const match = /^(?:cell:)?(-?\d+),(-?\d+)$/.exec(value);
    if (match) {
      const x = Number(match[1]);
      const z = Number(match[2]);
      if (Number.isInteger(x) && Number.isInteger(z)) return { x, z };
    }
  }
  return null;
}

function readBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return null;
}

function channelRecordState(record: Record<string, unknown>): {
  wet: boolean | null;
  blocked: boolean;
} {
  const explicitBlocked = readBoolean(record.blocked);
  const blockedFlag =
    explicitBlocked === true ||
    readBoolean(record.dry) === true ||
    readBoolean(record.damped) === true ||
    readBoolean(record.dammed) === true;
  const blockedValue = explicitBlocked ?? blockedFlag;
  for (const key of [
    "status",
    "state",
    "waterState",
    "wetState",
    "water",
    "flowState",
    "irrigationState",
    "channelState",
  ]) {
    const raw = record[key];
    if (typeof raw !== "string") continue;
    const normalized = raw.trim().toLowerCase();
    if (
      normalized === "blocked" ||
      normalized === "dry" ||
      normalized === "dammed" ||
      normalized === "unwatered" ||
      normalized === "closed" ||
      normalized === "empty"
    ) {
      return { wet: false, blocked: explicitBlocked ?? true };
    }
    if (
      normalized === "wet" ||
      normalized === "flowing" ||
      normalized === "filled" ||
      normalized === "open" ||
      normalized === "watered"
    ) {
      return { wet: !blockedFlag, blocked: blockedFlag };
    }
  }
  for (const key of [
    "wet",
    "isWet",
    "watered",
    "flowing",
    "filled",
    "hasWater",
    "irrigating",
  ]) {
    const flag = readBoolean(record[key]);
    if (flag !== null) {
      return {
        wet: flag && !blockedValue,
        blocked: blockedValue,
      };
    }
  }
  if (blockedValue) return { wet: false, blocked: true };
  return { wet: null, blocked: false };
}

function environmentWetChannelCellKeys(
  environment: ResolvedVillageEnvironment
): Set<string> {
  const keys = new Set<string>();
  const rawEnv = environment as unknown as Record<string, unknown>;
  for (const key of ["channelWetCells", "wetChannelCells", "wetCells"]) {
    const value = rawEnv[key];
    if (Array.isArray(value)) {
      for (const entry of value) {
        const cell = finiteCellValue(entry);
        if (cell) {
          keys.add(`${cell.x},${cell.z}`);
        } else if (typeof entry === "string") {
          keys.add(entry);
        }
      }
    } else if (value instanceof Set) {
      for (const entry of value) {
        if (typeof entry === "string") keys.add(entry);
        else {
          const cell = finiteCellValue(entry);
          if (cell) keys.add(`${cell.x},${cell.z}`);
        }
      }
    }
  }
  return keys;
}

/**
 * Stable channel placements plus the resolver's authoritative wet/dry state.
 * Reads resolved environment records and, when supplied, the raw editable
 * place placements (which may carry wet/grade fields omitted from the plan).
 */
export function collectVillageChannelPlacements(
  environment: ResolvedVillageEnvironment,
  state?: VillageWorldState
): VillageChannelView[] {
  const rawEnv = environment as unknown as Record<string, unknown>;
  const records: Array<{ record: PlacementRecord; assumeChannel: boolean }> = [];
  for (const record of environmentPlacementRecords(environment)) {
    records.push({ record, assumeChannel: false });
  }
  const structurePlacements = Array.isArray(rawEnv.structurePlacements)
    ? (rawEnv.structurePlacements as unknown[])
    : [];
  for (const candidate of structurePlacements) {
    if (candidate && typeof candidate === "object") {
      records.push({ record: candidate as PlacementRecord, assumeChannel: false });
    }
  }
  if (Array.isArray(rawEnv.channels)) {
    for (const candidate of rawEnv.channels) {
      if (candidate && typeof candidate === "object") {
        records.push({
          record: candidate as PlacementRecord,
          assumeChannel: true,
        });
      }
    }
  }
  if (state && Array.isArray(state.placements)) {
    for (const candidate of state.placements) {
      if (candidate && typeof candidate === "object") {
        records.push({ record: candidate as PlacementRecord, assumeChannel: false });
      }
    }
  }

  const wetCellKeys = environmentWetChannelCellKeys(environment);
  const byId = new Map<
    string,
    {
      placementId: string;
      cells: VillageCell[];
      wet: boolean;
      blocked: boolean;
      explicitWet: boolean;
      inletCell: VillageCell | null;
    }
  >();
  for (const entry of records) {
    const rawRecord = entry.record as unknown as Record<string, unknown>;
    const kind =
      typeof entry.record.kind === "string"
        ? entry.record.kind
        : typeof rawRecord.type === "string"
          ? rawRecord.type
          : null;
    if (!entry.assumeChannel && kind !== "channel") continue;
    const cells = channelPathCells(entry.record);
    if (cells.length === 0) continue;
    const idValue =
      typeof entry.record.placementId === "string" &&
      entry.record.placementId.length > 0
        ? entry.record.placementId
        : typeof entry.record.id === "string" &&
            entry.record.id.length > 0
          ? entry.record.id
          : `channel:${cells[0]!.x},${cells[0]!.z}`;
    const parsedState = channelRecordState(rawRecord);
    const recordWetByCells = cells.some((cell) =>
      wetCellKeys.has(`${cell.x},${cell.z}`)
    );
    const inletCell =
      finiteCellValue(rawRecord.inletCell) ??
      finiteCellValue(rawRecord.inlet) ??
      finiteCellValue(rawRecord.sourceCell) ??
      finiteCellValue(rawRecord.source) ??
      null;
    let existing = byId.get(idValue);
    if (!existing) {
      existing = {
        placementId: idValue,
        cells: [],
        wet: false,
        blocked: false,
        explicitWet: false,
        inletCell: null,
      };
      byId.set(idValue, existing);
    }
    const cellKeys = new Set(existing.cells.map((cell) => `${cell.x},${cell.z}`));
    for (const cell of cells) {
      const key = `${cell.x},${cell.z}`;
      if (cellKeys.has(key)) continue;
      cellKeys.add(key);
      existing.cells.push(cell);
    }
    if (parsedState.wet !== null) {
      existing.explicitWet = true;
      existing.wet = existing.wet || parsedState.wet;
      existing.blocked = existing.blocked || parsedState.blocked;
    } else if (recordWetByCells) {
      existing.explicitWet = true;
      existing.wet = true;
    }
    if (!existing.inletCell && inletCell) existing.inletCell = inletCell;
  }

  const channels: VillageChannelView[] = [];
  for (const entry of byId.values()) {
    entry.cells.sort(
      (left, right) => left.z - right.z || left.x - right.x
    );
    const wet = entry.explicitWet ? entry.wet && !entry.blocked : false;
    channels.push({
      placementId: entry.placementId,
      cells: entry.cells,
      waterState: wet ? "wet" : "dry",
      wet,
      blocked: entry.blocked,
      inletCell: entry.inletCell,
    });
  }
  channels.sort(
    (left, right) =>
      (left.cells[0]?.z ?? 0) - (right.cells[0]?.z ?? 0) ||
      (left.cells[0]?.x ?? 0) - (right.cells[0]?.x ?? 0) ||
      left.placementId.localeCompare(right.placementId)
  );
  return channels;
}

export const collectVillageChannels = collectVillageChannelPlacements;

export interface VillageChannelCell {
  readonly placementId: string;
  readonly cell: VillageCell;
  readonly waterState: "wet" | "dry";
  readonly wet: boolean;
  readonly blocked: boolean;
}

/** Flat per-cell channel view for ground overlays and focused tests. */
export function collectVillageChannelCells(
  environment: ResolvedVillageEnvironment,
  state?: VillageWorldState
): VillageChannelCell[] {
  const cells: VillageChannelCell[] = [];
  for (const channel of collectVillageChannelPlacements(environment, state)) {
    for (const cell of channel.cells) {
      cells.push({
        placementId: channel.placementId,
        cell: { x: cell.x, z: cell.z },
        waterState: channel.waterState,
        wet: channel.wet,
        blocked: channel.blocked,
      });
    }
  }
  return cells;
}

interface RawProjectState {
  readonly siteId?: unknown;
  readonly workerId?: unknown;
  readonly progressSeconds?: unknown;
  readonly workSeconds?: unknown;
  readonly completed?: unknown;
  readonly phase?: unknown;
  readonly selected?: unknown;
}

/**
 * Active irrigation/channel construction strips derived from real project
 * state. Proposed/supported/canceled/completed work yields no dirt strip.
 */
export function collectVillageChannelWorks(
  environment: ResolvedVillageEnvironment,
  opportunities: readonly VillageOpportunityView[] = [],
  rawProjects: readonly unknown[] = []
): VillageChannelWorkView[] {
  const projectBySite = new Map<string, RawProjectState>();
  for (const candidate of rawProjects) {
    if (!candidate || typeof candidate !== "object") continue;
    const project = candidate as RawProjectState;
    if (typeof project.siteId === "string") {
      projectBySite.set(project.siteId, project);
    }
  }
  const opportunityBySite = new Map(
    opportunities.map((entry) => [entry.siteId, entry] as const)
  );
  const workBySite = new Map<string, VillageChannelWorkView>();

  const isChannelOpportunity = (
    kind: unknown,
    purpose?: unknown
  ): boolean =>
    kind === "channel" ||
    purpose === "channel" ||
    purpose === "project:channel" ||
    (typeof kind === "string" && kind.endsWith(":channel"));

  const rawEnv = environment as unknown as {
    readonly placeChanges?: readonly unknown[];
  };
  for (const candidate of rawEnv.placeChanges ?? []) {
    if (!candidate || typeof candidate !== "object") continue;
    const change = candidate as {
      readonly siteId?: unknown;
      readonly kind?: unknown;
      readonly purpose?: unknown;
      readonly cells?: unknown;
      readonly cell?: unknown;
      readonly markerCell?: unknown;
    };
    if (
      typeof change.siteId !== "string" ||
      !isChannelOpportunity(change.kind, change.purpose)
    ) {
      continue;
    }
    const cells = placementCells(change as PlacementRecord);
    if (cells.length === 0) {
      const fallback = finiteCellValue(change.markerCell) ?? finiteCellValue(change.cell);
      if (fallback) cells.push(fallback);
    }
    if (cells.length === 0) continue;
    workBySite.set(change.siteId, {
      siteId: change.siteId,
      cells,
      active: false,
      progress: 0,
      workerIds: [],
    });
  }
  for (const opportunity of opportunities) {
    if (
      !isChannelOpportunity(opportunity.kind, opportunity.purpose) &&
      opportunity.markerKind !== "channel"
    ) {
      continue;
    }
    const cells =
      opportunity.cells && opportunity.cells.length > 0
        ? opportunity.cells.map((cell) => ({ x: cell.x, z: cell.z }))
        : [{ x: opportunity.cell.x, z: opportunity.cell.z }];
    const existing = workBySite.get(opportunity.siteId);
    const canceled =
      opportunity.phase === "cancelled" ||
      opportunity.phase === "canceled" ||
      opportunity.completed;
    const active =
      !canceled && (opportunity.active || opportunity.progress > 0);
    const workerIds = opportunity.workerIds.filter(
      (id) => typeof id === "string" && id.length > 0
    );
    workBySite.set(opportunity.siteId, {
      siteId: opportunity.siteId,
      cells: existing?.cells ?? cells,
      active: (existing?.active ?? false) || active,
      progress: Math.max(existing?.progress ?? 0, opportunity.progress),
      workerIds: workerIds.length > 0 ? workerIds : existing?.workerIds ?? [],
    });
  }
  for (const [siteId, work] of workBySite) {
    const project = projectBySite.get(siteId);
    if (!project) continue;
    const phase = typeof project.phase === "string" ? project.phase : "";
    const canceled =
      phase === "cancelled" ||
      phase === "canceled" ||
      (typeof project.completed === "number" && project.completed > 0);
    if (canceled) {
      workBySite.delete(siteId);
      continue;
    }
    const workerId =
      typeof project.workerId === "string" && project.workerId.length > 0
        ? project.workerId
        : null;
    const progressSeconds =
      typeof project.progressSeconds === "number" &&
      Number.isFinite(project.progressSeconds)
        ? Math.max(0, project.progressSeconds)
        : 0;
    const workSeconds =
      typeof project.workSeconds === "number" &&
      Number.isFinite(project.workSeconds) &&
      project.workSeconds > 0
        ? project.workSeconds
        : 0;
    const progress = workSeconds > 0 ? Math.min(1, progressSeconds / workSeconds) : 0;
    work.active = work.active || workerId !== null || progressSeconds > 0;
    work.progress = Math.max(work.progress, progress);
    if (workerId && !work.workerIds.includes(workerId)) {
      work.workerIds.push(workerId);
    }
  }
  const works = [...workBySite.values()]
    .filter((work) => work.active && work.cells.length > 0)
    .map((work) => ({
      ...work,
      cells: work.cells.map((cell) => ({ x: cell.x, z: cell.z })),
    }));
  works.sort(
    (left, right) =>
      (left.cells[0]?.z ?? 0) - (right.cells[0]?.z ?? 0) ||
      (left.cells[0]?.x ?? 0) - (right.cells[0]?.x ?? 0) ||
      left.siteId.localeCompare(right.siteId)
  );
  return works;
}

/**
 * Filters projected desire trails against authoritative ground: improved
 * road placements, water cells and bridge edges never receive wear.
 */
export function filterVillageTrails(
  trails: readonly VillageTrailView[],
  options: {
    readonly environment?: ResolvedVillageEnvironment;
    readonly state?: VillageWorldState;
  } = {}
): VillageTrailView[] {
  const blockedKeys = new Set<string>();
  if (options.environment) {
    for (const road of collectVillageRoadCells(options.environment)) {
      blockedKeys.add(`${road.cell.x},${road.cell.z}`);
    }
  }
  const state = options.state;
  const terrainAt = (cell: VillageCell) =>
    state?.terrain[cell.z]?.[cell.x];
  return trails.filter((trail) => {
    if (
      blockedKeys.has(`${trail.from.x},${trail.from.z}`) ||
      blockedKeys.has(`${trail.to.x},${trail.to.z}`)
    ) {
      return false;
    }
    if (state) {
      const fromTerrain = terrainAt(trail.from);
      const toTerrain = terrainAt(trail.to);
      if (
        !fromTerrain ||
        !toTerrain ||
        fromTerrain.kind === "water" ||
        toTerrain.kind === "water"
      ) {
        return false;
      }
    }
    return true;
  });
}

/** Pure fallow view markers when only environment/site cells are available. */
export function collectVillageFallowMarkers(
  fallowSiteIds: readonly string[],
  siteCells: ReadonlyMap<string, VillageCell>
): VillageFallowView[] {
  const fallow: VillageFallowView[] = [];
  const seen = new Set<string>();
  for (const siteId of fallowSiteIds) {
    if (typeof siteId !== "string" || siteId.length === 0) continue;
    if (seen.has(siteId)) continue;
    seen.add(siteId);
    const cell = siteCells.get(siteId);
    if (!cell) continue;
    fallow.push({ siteId, cell: { x: cell.x, z: cell.z } });
  }
  fallow.sort(
    (left, right) =>
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x ||
      left.siteId.localeCompare(right.siteId)
  );
  return fallow;
}

function placementIdentity(
  record: PlacementRecord,
  cell: VillageCell
): { placementId: string; id: string } {
  const placementId =
    typeof record.placementId === "string" && record.placementId.length > 0
      ? record.placementId
      : typeof record.id === "string" && record.id.length > 0
        ? record.id
        : null;
  const fallback = `placement:${cell.x},${cell.z}`;
  const placementIdValue = placementId ?? fallback;
  return {
    placementId: placementIdValue,
    id: placementIdValue,
  };
}

export interface VillageRoadCell {
  readonly placementId: string;
  readonly cell: VillageCell;
  readonly visualAssetId?: string;
}

/** Realized road placements from the authoritative editable environment. */
export function collectVillageRoadCells(
  environment: ResolvedVillageEnvironment
): VillageRoadCell[] {
  const roads: VillageRoadCell[] = [];
  for (const record of environmentPlacementRecords(environment)) {
    if (record.kind !== "road") continue;
    for (const cell of placementCells(record)) {
      const { placementId } = placementIdentity(record, cell);
      roads.push({
        placementId,
        cell,
        ...(typeof record.visualAssetId === "string"
          ? { visualAssetId: record.visualAssetId }
          : {}),
      });
    }
  }
  roads.sort(
    (left, right) =>
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x ||
      left.placementId.localeCompare(right.placementId)
  );
  return roads;
}

export interface VillageWallSegment {
  readonly id: string;
  readonly placementId: string;
  readonly cell: VillageCell;
  readonly cells: readonly VillageCell[];
  /** Rotation around Y for a wall run along local X. */
  readonly rotationY: number;
  readonly length: number;
  readonly visualAssetId?: string;
  readonly label?: string;
}

function wallRotationForCell(
  record: PlacementRecord,
  cells: readonly VillageCell[],
  cell: VillageCell
): number {
  if (typeof record.yaw === "number" && Number.isFinite(record.yaw)) {
    return record.yaw;
  }
  if (typeof record.rotation === "number" && Number.isFinite(record.rotation)) {
    return record.rotation;
  }
  if (
    typeof record.rotationY === "number" &&
    Number.isFinite(record.rotationY)
  ) {
    return record.rotationY;
  }
  const neighbors = cells.filter(
    (candidate) =>
      (candidate.x !== cell.x || candidate.z !== cell.z) &&
      Math.abs(candidate.x - cell.x) + Math.abs(candidate.z - cell.z) === 1
  );
  const alongX = neighbors.some((candidate) => candidate.z === cell.z);
  const alongZ = neighbors.some((candidate) => candidate.x === cell.x);
  if (alongX && !alongZ) return 0;
  if (alongZ && !alongX) return Math.PI / 2;
  if (alongX && alongZ) return 0;
  if (typeof record.facing === "number" && Number.isFinite(record.facing)) {
    return -record.facing;
  }
  const axis = record.axis ?? record.orientation;
  if (axis === "z" || axis === "+z" || axis === "-z") return Math.PI / 2;
  if (axis === "x" || axis === "+x" || axis === "-x") return 0;
  return 0;
}

/** Realized physical wall placements from the authoritative environment. */
export function collectVillageWallSegments(
  environment: ResolvedVillageEnvironment
): VillageWallSegment[] {
  const segments: VillageWallSegment[] = [];
  for (const record of environmentPlacementRecords(environment)) {
    if (record.kind !== "wall") continue;
    const cells = placementCells(record);
    if (cells.length === 0) continue;
    for (let index = 0; index < cells.length; index += 1) {
      const cell = cells[index]!;
      const rotationY = wallRotationForCell(record, cells, cell);
      const identity = placementIdentity(record, cell);
      const id =
        cells.length > 1
          ? `${identity.placementId}:${index}`
          : identity.placementId;
      segments.push({
        id,
        placementId: identity.placementId,
        cell,
        cells,
        rotationY,
        // One physical stone segment per occupied wall cell; multi-cell runs
        // line up into a continuous boundary rather than overlapping.
        length: 1,
        ...(typeof record.visualAssetId === "string"
          ? { visualAssetId: record.visualAssetId }
          : {}),
        ...(typeof record.label === "string" && record.label.length > 0
          ? { label: record.label }
          : {}),
      });
    }
  }
  segments.sort(
    (left, right) =>
      left.cell.z - right.cell.z ||
      left.cell.x - right.cell.x ||
      left.id.localeCompare(right.id)
  );
  return segments;
}

export type VillageProjectMarkerStage =
  | "proposed"
  | "supported"
  | "claimed"
  | "building";

export interface VillageProjectMarkerDescription {
  readonly siteId: string;
  readonly kind: string;
  readonly markerKind: string;
  readonly cell: VillageCell;
  /** Planned project footprint/channel cells when the compiled view exposes them. */
  readonly cells?: readonly VillageCell[];
  readonly rotationY: number;
  readonly yaw: number;
  readonly span: number;
  readonly stage: VillageProjectMarkerStage;
  readonly progress: number;
  readonly supporterCount: number;
  readonly proposerId: string | null;
  readonly crossing: boolean;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Pure lifecycle classification for one authoritative project opportunity.
 * Returns null when no mark should be drawn (canceled/unselected crossing or
 * completed project). No marker invents attendance, cargo or progress.
 */
export function describeVillageProjectMarker(
  opportunity: VillageOpportunityView
): VillageProjectMarkerDescription | null {
  if (opportunity.completed) return null;
  if (
    opportunity.phase === "cancelled" ||
    opportunity.phase === "canceled" ||
    (opportunity.phase === undefined &&
      typeof opportunity.canceledEventId === "string" &&
      opportunity.canceledEventId.length > 0)
  ) {
    return null;
  }
  const cell = opportunity.markerCell
    ? { x: opportunity.markerCell.x, z: opportunity.markerCell.z }
    : { x: opportunity.cell.x, z: opportunity.cell.z };
  const markerCells =
    opportunity.cells && opportunity.cells.length > 0
      ? opportunity.cells.map((entry) => ({ x: entry.x, z: entry.z }))
      : undefined;
  const progress = Math.max(0, Math.min(1, opportunity.progress));
  const supporterCount =
    opportunity.supporterCount ?? opportunity.supporterIds?.length ?? 0;
  const proposerId = opportunity.proposerId ?? null;
  const crossing =
    opportunity.kind === "crossing" ||
    opportunity.completionKind === "open_edge" ||
    opportunity.completionKind === "bridge_open";
  if (crossing) {
    if (!opportunity.selected) return null;
    return {
      siteId: opportunity.siteId,
      kind: opportunity.kind,
      markerKind: opportunity.markerKind ?? "crossing",
      cell,
      ...(markerCells ? { cells: markerCells } : {}),
      rotationY: finite(opportunity.yaw) ? opportunity.yaw : 0,
      yaw: finite(opportunity.yaw) ? opportunity.yaw : 0,
      span: finite(opportunity.span) ? opportunity.span : 1.22,
      stage:
        opportunity.active || progress > 0 ? "building" : "claimed",
      progress,
      supporterCount,
      proposerId,
      crossing: true,
    };
  }
  const gatheringOnly =
    opportunity.phase === "gathering" &&
    !opportunity.selected &&
    !opportunity.active &&
    progress <= 0 &&
    proposerId === null &&
    supporterCount === 0;
  if (gatheringOnly) return null;
  const observed =
    opportunity.phase === "proposed" ||
    opportunity.phase === "supported" ||
    opportunity.phase === "selected" ||
    opportunity.selected ||
    opportunity.active ||
    progress > 0 ||
    proposerId !== null ||
    supporterCount > 0 ||
    opportunity.demand > 0;
  if (!observed) return null;
  const building = opportunity.active || progress > 0;
  const stage: VillageProjectMarkerStage = building
    ? "building"
    : opportunity.phase === "selected" || opportunity.selected
      ? "claimed"
      : opportunity.phase === "supported" || supporterCount > 0
        ? "supported"
        : "proposed";
  return {
    siteId: opportunity.siteId,
    kind: opportunity.kind,
    markerKind: opportunity.markerKind ?? opportunity.kind,
    cell,
    ...(markerCells ? { cells: markerCells } : {}),
    rotationY: finite(opportunity.yaw) ? opportunity.yaw : 0,
    yaw: finite(opportunity.yaw) ? opportunity.yaw : 0,
    span: finite(opportunity.span) ? opportunity.span : 1,
    stage,
    progress,
    supporterCount,
    proposerId,
    crossing: false,
  };
}

export function resolveVillageScenePlan(
  state: VillageWorldState,
  environment: ResolvedVillageEnvironment
): VillagePlan {
  const base = environment.plan;
  const buildings: ResolvedBuilding[] = base.buildings.filter(
    (building) => building.kind !== "bridge"
  );
  for (const bridge of environment.bridges) {
    const cell = bridge.cells[0];
    if (!cell) continue;
    const terrain = state.terrain[cell.z]?.[cell.x];
    buildings.push({
      id: `bridge-${bridge.placementId}`,
      x: cell.x,
      z: cell.z,
      height: 1,
      kind: "bridge",
      facing: 0,
      paletteIndex: 0,
      baseElevation: terrain?.elevation ?? 0,
      bridge: {
        placementId: bridge.placementId,
        variant: bridge.variant,
        visualAssetId: bridge.visualAssetId,
        endpointCells: [
          {
            x: bridge.endpointCells[0].x,
            z: bridge.endpointCells[0].z,
          },
          {
            x: bridge.endpointCells[1].x,
            z: bridge.endpointCells[1].z,
          },
        ],
        yaw: bridge.yaw,
        span: bridge.span,
        status: bridge.status,
      },
    });
  }
  const paths: PathCell[] = base.paths.filter((path) => !path.isBridge);
  const pathKeys = new Set(paths.map((path) => `${path.x},${path.z}`));
  for (const road of collectVillageRoadCells(environment)) {
    const key = `${road.cell.x},${road.cell.z}`;
    if (pathKeys.has(key)) continue;
    const terrain = state.terrain[road.cell.z]?.[road.cell.x];
    if (!terrain) continue;
    pathKeys.add(key);
    paths.push({
      x: road.cell.x,
      z: road.cell.z,
      elevation: terrain.elevation ?? 0,
      isBridge: false,
    });
  }
  return { ...base, buildings, paths };
}

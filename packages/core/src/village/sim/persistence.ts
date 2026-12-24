/**
 * JSON persistence for full in-memory village simulation state.
 *
 * Used by the web village v3 save sidecar. Graph indexes are not serialized;
 * they rebuild from the graph object identity after load.
 */

import { cloneVillageSimState } from "./simulation";
import {
  VILLAGE_SCHEMA_VERSION,
  type VillageGraph,
  type VillageSimState,
} from "./types";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseGraph(value: unknown): VillageGraph | null {
  if (!isPlainObject(value)) return null;
  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null;
  for (const node of value.nodes) {
    if (!isPlainObject(node) || typeof node.id !== "string") return null;
  }
  for (const edge of value.edges) {
    if (!isPlainObject(edge)) return null;
    if (typeof edge.id !== "string") return null;
    if (typeof edge.from !== "string" || typeof edge.to !== "string") return null;
    if (edge.kind !== "path" && edge.kind !== "bridge") return null;
    if (typeof edge.passable !== "boolean") return null;
    if (
      edge.travelMultiplier !== undefined &&
      !isFiniteNumber(edge.travelMultiplier)
    ) {
      return null;
    }
  }
  return value as unknown as VillageGraph;
}

/** Validates the persisted JSON shape before cloning into live state. */
export function parseVillageSimState(raw: unknown): VillageSimState | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!isPlainObject(value)) return null;
  if (value.schemaVersion !== VILLAGE_SCHEMA_VERSION) return null;
  if (!isFiniteNumber(value.seed) || !Number.isInteger(value.seed)) return null;
  if (!isFiniteNumber(value.tick) || !Number.isInteger(value.tick) || value.tick < 0) {
    return null;
  }
  if (!isFiniteNumber(value.elapsedSeconds) || value.elapsedSeconds < 0) return null;
  if (
    !isFiniteNumber(value.tickEventSequence) ||
    !Number.isInteger(value.tickEventSequence) ||
    value.tickEventSequence < 0
  ) {
    return null;
  }
  if (
    !isFiniteNumber(value.nextCommitmentSequence) ||
    !Number.isInteger(value.nextCommitmentSequence) ||
    value.nextCommitmentSequence < 0
  ) {
    return null;
  }
  if (!isFiniteNumber(value.graphVersion) || !Number.isInteger(value.graphVersion)) {
    return null;
  }
  if (
    !isFiniteNumber(value.environmentRevision) ||
    !Number.isInteger(value.environmentRevision)
  ) {
    return null;
  }
  if (typeof value.environmentLayoutFingerprint !== "string") return null;
  if (!parseGraph(value.graph)) return null;
  if (!Array.isArray(value.sites)) return null;
  if (!isPlainObject(value.siteStates)) return null;
  if (!isPlainObject(value.projects)) return null;
  if (!isPlainObject(value.community)) return null;
  if (!Array.isArray(value.stores)) return null;
  if (!Array.isArray(value.commitments)) return null;
  if (!Array.isArray(value.residents)) return null;
  if (!isPlainObject(value.config)) return null;
  if (!isPlainObject(value.ledger)) return null;
  if (!Array.isArray(value.events)) return null;
  if (
    value.lastEventId !== null &&
    value.lastEventId !== undefined &&
    typeof value.lastEventId !== "string"
  ) {
    return null;
  }
  if (!Array.isArray(value.pendingCompletions)) return null;
  if (!isPlainObject(value.environmentFactors)) return null;
  return cloneVillageSimState(value as unknown as VillageSimState);
}

/** Serializes full simulation state for village save sidecar storage. */
export function serializeVillageSimState(state: VillageSimState): VillageSimState {
  return JSON.parse(JSON.stringify(cloneVillageSimState(state))) as VillageSimState;
}
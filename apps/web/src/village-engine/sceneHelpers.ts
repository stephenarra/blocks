/**
 * Pure helper functions and constants extracted from `scene.ts`.
 *
 * These utilities hold no closure state over a mounted Three.js scene and are
 * safe to import from tests or sibling village-engine modules.
 */

import type * as THREE from "three";

import type {
  VillageCell,
  VillageObservationView,
  VillagePlacementPreview,
} from "./sceneTypes";

export const VILLAGE_TRADE_BY_PLACEMENT_KIND: Readonly<Record<string, string>> =
  Object.freeze({
    workshop: "carpentry",
    bakery: "baking",
    boathouse: "nets",
    mill: "milling",
    smokehouse: "curing",
    kiln: "kilning",
  });

export const DAY_FOG_NEAR = 42;
export const DAY_FOG_FAR = 95;
export const STATUS_CADENCE_SECONDS = 0.25;
export const BRIDGE_DECK_Y = 0.22;
export const PROJECT_MARKER_SURFACE_OFFSET = 0.015;
export const MAX_TRAIL_SEGMENTS = 128;
export const TRAIL_VERTS_PER_SEGMENT = 6;
export const TRAIL_INDICES_PER_SEGMENT = 12;
export const MAX_CHANNEL_CELLS = 96;
export const CHANNEL_VERTS_PER_CELL = 6;
export const CHANNEL_INDICES_PER_CELL = 12;
export const MAX_FALLOW_SITES = 24;
export const FALLOW_TUFTS_PER_SITE = 6;
export const TRAIL_SURFACE_LIFT = 0.026;
export const CHANNEL_EARTH_LIFT = 0.034;
export const CHANNEL_WATER_LIFT = 0.045;
export const FALLOW_PATCH_LIFT = 0.022;
export const EMPTY_PROJECTS: readonly unknown[] = [];
export const PROJECT_SUPPORT_STONE_OFFSETS: ReadonlyArray<
  readonly [number, number]
> = [
  [0.2, -0.2],
  [-0.2, 0.2],
  [0.02, 0.28],
];

export const LANDSCAPE_CHANNEL_HASH_KEYS: readonly string[] = [
  "status",
  "state",
  "waterState",
  "wetState",
  "water",
  "flowState",
  "irrigationState",
  "channelState",
  "wet",
  "isWet",
  "watered",
  "blocked",
  "dry",
  "damped",
  "dammed",
  "drained",
  "flowing",
  "filled",
  "hasWater",
  "irrigating",
  "inlet",
  "inletCell",
  "source",
  "sourceCell",
];

export function hashId(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function hashMix(hash: number, value: number): number {
  hash ^= value | 0;
  return Math.imul(hash, 16777619) >>> 0;
}

export function hashMixString(hash: number, value: string): number {
  for (let i = 0; i < value.length; i += 1) {
    hash = hashMix(hash, value.charCodeAt(i));
  }
  return hash;
}

export function hashMixCell(hash: number, x: unknown, z: unknown): number {
  const cx = typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) : 0;
  const cz = typeof z === "number" && Number.isFinite(z) ? Math.round(z * 100) : 0;
  return hashMix(hashMix(hash, cx), cz);
}

export function hashChannelRecords(
  records: unknown,
  assumeChannel: boolean,
  initialHash: number
): number {
  let hash = initialHash;
  if (!Array.isArray(records)) return hash;
  for (const candidate of records) {
    if (!candidate || typeof candidate !== "object") continue;
    const record = candidate as Record<string, unknown>;
    const kind =
      typeof record.kind === "string"
        ? record.kind
        : typeof record.type === "string"
          ? record.type
          : null;
    if (!assumeChannel && kind !== "channel") continue;
    hash = hashMixString(
      hash,
      typeof record.id === "string"
        ? record.id
        : typeof record.placementId === "string"
          ? record.placementId
          : ""
    );
    const cells = Array.isArray(record.cells)
      ? record.cells
      : Array.isArray(record.path)
        ? record.path
        : [];
    hash = hashMix(hash, cells.length);
    for (const cell of cells) {
      if (!cell || typeof cell !== "object") continue;
      const point = cell as { x?: unknown; z?: unknown };
      hash = hashMixCell(hash, point.x, point.z);
    }
    for (const key of LANDSCAPE_CHANNEL_HASH_KEYS) {
      const value = record[key];
      if (typeof value === "string") {
        hash = hashMixString(hash, value);
      } else if (typeof value === "boolean") {
        hash = hashMix(hash, value ? 1 : 0);
      } else if (value && typeof value === "object") {
        const point = value as { x?: unknown; z?: unknown };
        hash = hashMixCell(hash, point.x, point.z);
      }
    }
  }
  return hash;
}

export function bridgeCellFromObservation(
  observation: VillageObservationView
): VillageCell | null {
  for (const bridge of observation.graph.bridges) {
    const cell = bridge.cells[0];
    if (cell) return { x: cell.x, z: cell.z };
  }
  return null;
}

export function structureToolLabel(toolName: string): string | null {
  if (toolName === "cottage") return "Cottage";
  if (toolName === "garden") return "Garden";
  if (toolName === "store") return "Storehouse";
  if (toolName === "dock") return "Dock";
  if (toolName === "road") return "Road";
  if (toolName === "wall") return "Wall";
  return null;
}

export function placementRotation(
  preview: VillagePlacementPreview | null
): number {
  if (!preview) return 0;
  const record = preview as VillagePlacementPreview & {
    yaw?: unknown;
    placement?: { yaw?: unknown; rotationY?: unknown } | null;
  };
  const yaw =
    typeof record.placement?.yaw === "number" &&
    Number.isFinite(record.placement.yaw)
      ? record.placement.yaw
      : typeof record.yaw === "number" && Number.isFinite(record.yaw)
        ? record.yaw
        : null;
  if (yaw !== null) return yaw;
  if (typeof preview.facing === "number" && Number.isFinite(preview.facing)) {
    return -preview.facing;
  }
  return 0;
}

export function isObjectEffectivelyVisible(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (current.visible === false) return false;
    current = current.parent;
  }
  return true;
}

export function isDescendantOf(
  object: THREE.Object3D,
  ancestor: THREE.Object3D
): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (current === ancestor) return true;
    current = current.parent;
  }
  return false;
}

export function isOccluderCandidate(object: THREE.Object3D): boolean {
  const mesh = object as THREE.Mesh;
  if (mesh.isMesh !== true) return false;
  if (!isObjectEffectivelyVisible(object)) return false;
  if (
    /overlay|water|wash|ghost|marker|fog|postcard|paper|resident|trail|fallow|channel|weed|pail|hearth|berry/i.test(
      object.name ?? ""
    )
  ) {
    return false;
  }
  const rawMaterial = mesh.material;
  const materials = Array.isArray(rawMaterial) ? rawMaterial : [rawMaterial];
  if (materials.length === 0) return false;
  return materials.some((material) => {
    if (!material || material.visible === false) return false;
    if (material.transparent === true) return false;
    if (material.depthWrite === false) return false;
    const opacity = (material as THREE.MeshBasicMaterial).opacity;
    return opacity === undefined || opacity >= 0.75;
  });
}

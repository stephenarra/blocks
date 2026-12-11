import {
  DEFAULT_LAYER_ID,
  IDENTITY_TRANSFORM,
  type Assembly,
  type Command,
  type Part,
  type Position,
} from "./schema";
import { generateAssemblyId } from "./commands";
import type { OpenSocket } from "./sockets";
import type { StampDefinition, StampPart } from "./stamps";

export interface KitbashSelectionOptions {
  id?: string;
  ownerId?: string;
  tags?: string[];
  physicsMode?: Assembly["physicsMode"];
}

/** Readonly-compatible part shape (supports Valtio snapshots directly) */
export interface ReadonlyPartLike {
  readonly position: readonly [number, number, number];
  readonly color: string;
  readonly layer: string;
  readonly kind: string;
  readonly material: Part["material"];
  readonly rotation: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly label?: string;
  readonly studs?: boolean;
  readonly decal?: Part["decal"];
  readonly props?: Readonly<Record<string, unknown>>;
}

export interface ReadonlyAssemblyLike {
  readonly id: string;
  readonly name: string;
  readonly parts: Readonly<Record<string, ReadonlyPartLike>>;
}

/**
 * Packages a user's selected parts into a reusable Kitbash `Assembly` ("My Parts"),
 * normalizing coordinates around the selection's bottom-center anchor `[0, 0, 0]`.
 */
export const createKitbashAssemblyFromSelection = (
  name: string,
  parts: Readonly<Record<string, ReadonlyPartLike>>,
  selectedIds: readonly string[],
  options: KitbashSelectionOptions = {}
): Assembly | null => {
  const picked: Array<[string, ReadonlyPartLike]> = [];
  for (const id of selectedIds) {
    const part = parts[id];
    if (part) picked.push([id, part]);
  }
  if (picked.length === 0) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const [, p] of picked) {
    if (p.position[0] < minX) minX = p.position[0];
    if (p.position[0] > maxX) maxX = p.position[0];
    if (p.position[1] < minY) minY = p.position[1];
    if (p.position[2] < minZ) minZ = p.position[2];
    if (p.position[2] > maxZ) maxZ = p.position[2];
  }

  const anchorX = Math.round((minX + maxX) / 2);
  const anchorY = minY;
  const anchorZ = Math.round((minZ + maxZ) / 2);

  const normalizedParts: Record<string, Part> = {};
  for (let i = 0; i < picked.length; i++) {
    const [, p] = picked[i]!;
    normalizedParts[`kp_${i}`] = {
      position: [
        p.position[0] - anchorX,
        p.position[1] - anchorY,
        p.position[2] - anchorZ,
      ],
      color: p.color,
      layer: p.layer,
      kind: p.kind,
      material: p.material,
      rotation: [p.rotation[0], p.rotation[1], p.rotation[2]],
      ...(p.scale ? { scale: [p.scale[0], p.scale[1], p.scale[2]] } : {}),
      ...(p.label ? { label: p.label } : {}),
      ...(p.studs ? { studs: true } : {}),
      ...(p.decal ? { decal: p.decal } : {}),
      ...(p.props ? { props: { ...p.props } } : {}),
    };
  }

  const cleanName = name.trim() || "My Part";
  const tags = Array.from(new Set(["kitbash", "my_parts", ...(options.tags ?? [])]));

  return {
    id: options.id ?? generateAssemblyId(),
    name: cleanName,
    parts: normalizedParts,
    transform: {
      position: [...IDENTITY_TRANSFORM.position],
      quaternion: [...IDENTITY_TRANSFORM.quaternion],
      scale: IDENTITY_TRANSFORM.scale,
    },
    physicsMode: options.physicsMode ?? "dynamic",
    ...(options.ownerId ? { ownerId: options.ownerId } : {}),
    tags,
  };
};

/**
 * Converts a Kitbash `Assembly` into a `StampDefinition` (`category: "custom"`)
 * so it can be registered in `stampRegistry` and stamped with `stamp_parts`.
 */
export const assemblyToStampDefinition = (
  assembly: ReadonlyAssemblyLike
): StampDefinition => {
  const stampParts: StampPart[] = Object.values(assembly.parts).map((part) => ({
    offset: [part.position[0], part.position[1], part.position[2]],
    color: part.color,
    kind: part.kind,
    rotation: [part.rotation[0], part.rotation[1], part.rotation[2]],
    ...(part.scale ? { scale: [part.scale[0], part.scale[1], part.scale[2]] } : {}),
    material: part.material,
    ...(part.label ? { label: part.label } : {}),
    ...(part.studs ? { studs: true } : {}),
    ...(part.decal ? { decal: part.decal } : {}),
    ...(part.props ? { props: { ...part.props } } : {}),
  }));

  return {
    id: `kitbash:${assembly.id}`,
    label: assembly.name,
    category: "custom",
    parts: stampParts,
  };
};

const normalToRotationY = (normal: readonly [number, number, number]): number => {
  const [nx, , nz] = normal;
  if (nx > 0.5) return 3;
  if (nx < -0.5) return 1;
  if (nz > 0.5) return 2;
  return 0;
};

/**
 * Creates a `stamp_parts` Command that snaps a Kitbash `Assembly` or `StampDefinition`
 * directly onto an `OpenSocket`, oriented outward along the socket's normal.
 */
export const createSocketStampCommand = (
  module: Assembly | StampDefinition,
  socket: Pick<OpenSocket, "position" | "hostNormal">,
  options: {
    layer?: string;
    color?: string;
    rotationY?: number;
  } = {}
): Command => {
  const stamp = "parts" in module && Array.isArray(module.parts)
    ? (module as StampDefinition)
    : assemblyToStampDefinition(module as Assembly);

  const origin: Position = [
    socket.position[0],
    socket.position[1],
    socket.position[2],
  ];

  return {
    type: "stamp_parts",
    origin,
    parts: [...stamp.parts],
    color: options.color ?? stamp.parts[0]?.color ?? "#3C82F6",
    layer: options.layer ?? DEFAULT_LAYER_ID,
    rotationY: options.rotationY ?? normalToRotationY(socket.hostNormal),
  };
};

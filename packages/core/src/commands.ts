import {
  coordKey,
  FACE_DIRECTIONS,
  getPositionsFromBounds,
  getSpherePositions,
  resolveBoxBounds,
} from "./math";
import { DEFAULT_MATERIAL_ID } from "./materials";
import { DEFAULT_PART_KIND, DEFAULT_ROTATION, normalizeRotation } from "./parts";
import { areSolidsFaceAdjacent, resolveSolid, type SolidInput } from "./proportion";
import { rotateStampParts } from "./stampPart";
import {
  Command,
  createDefaultPart,
  createDefaultSceneState,
  Part,
  Position,
  SceneState,
} from "./schema";
import {
  buildQuantumIndex,
  buildSpatialIndex,
  getPartIdsAt,
  getPartIdsInBounds,
  hasOverlapAtLayer,
  hasPartAtLayer,
  indexMovePart,
  quantumIndexAddPart,
  QuantumIndex,
  SpatialIndex,
} from "./spatial";

let idCounter = 0;

export const generatePartId = (): string => {
  idCounter += 1;
  const rand = Math.random().toString(16).slice(2, 10);
  return `p_${rand}_${idCounter}`;
};

export const generateAssemblyId = (): string => {
  idCounter += 1;
  const rand = Math.random().toString(16).slice(2, 10);
  return `a_${rand}_${idCounter}`;
};

export const getNextLayerId = (existing: string[], prefix = "layer"): string => {
  const cleanPrefix = prefix.replace(/_+$/, "");
  const existingSet = new Set(existing);
  let i = 1;
  let id = `${cleanPrefix}_${i}`;
  while (existingSet.has(id)) {
    i += 1;
    id = `${cleanPrefix}_${i}`;
  }
  return id;
};

export const generateWireId = (): string => {
  idCounter += 1;
  const rand = Math.random().toString(16).slice(2, 10);
  return `w_${rand}_${idCounter}`;
};

export interface ApplyCommandOptions {
  generateId?: () => string;
  spatialIndex?: SpatialIndex;
}

export interface CommandResult {
  changed: boolean;
  createdPartIds: string[];
  removedPartIds: string[];
  updatedPartIds: string[];
  createdWireIds?: string[];
  updatedWireIds?: string[];
  removedWireIds?: string[];
  createdAssemblyId?: string;
  updatedAssemblyId?: string;
  removedAssemblyId?: string;
  createdLayerId?: string;
  removedLayerId?: string;
}

const emptyResult = (): CommandResult => ({
  changed: false,
  createdPartIds: [],
  removedPartIds: [],
  updatedPartIds: [],
});

const hasPartInScene = (state: SceneState, partId: string): boolean => {
  if (state.parts[partId]) return true;
  for (const assembly of Object.values(state.assemblies)) {
    if (assembly.parts[partId]) return true;
  }
  return false;
};

interface PartPlacement {
  position: Position;
  color: string;
  layer: string;
  material?: Part["material"];
  kind?: string;
  rotation?: Part["rotation"];
  scale?: Part["scale"];
  label?: string;
  studs?: boolean;
  decal?: Part["decal"];
  behaviors?: Part["behaviors"];
  props?: Record<string, unknown>;
}

const placementSolid = (placement: PartPlacement): SolidInput => {
  const normalizedRot = normalizeRotation(placement.rotation) ?? [
    ...DEFAULT_ROTATION,
  ];
  return {
    position: placement.position,
    kind: placement.kind ?? DEFAULT_PART_KIND,
    rotation: normalizedRot,
    ...(placement.scale ? { scale: placement.scale } : {}),
  };
};

/** Unit bricks still reject on the center index before the quantum scan. */
const occupiesUnitCell = (part: SolidInput): boolean => {
  const solid = resolveSolid(part);
  return (
    !solid.isLegacyPlate &&
    solid.size[0] === 1 &&
    solid.size[1] === 1 &&
    solid.size[2] === 1
  );
};

const isUnitLatticePart = (part: Part): boolean => {
  const [x, y, z] = part.position;
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) {
    return false;
  }
  return occupiesUnitCell(part);
};

const samePosition = (a: Position, b: Position): boolean =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

const sameScale = (a?: Part["scale"], b?: Part["scale"]): boolean => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
};

const sameRotation = (a?: Part["rotation"], b?: Part["rotation"]): boolean => {
  const left = a ?? DEFAULT_ROTATION;
  const right = b ?? DEFAULT_ROTATION;
  return left[0] === right[0] && left[1] === right[1] && left[2] === right[2];
};

/**
 * Single canonical insertion path enforcing spatial uniqueness and explicit Part defaults.
 * Same-layer quantum overlap is rejected. Other layers may occupy the same cells.
 */
const insertPart = (
  state: SceneState,
  index: SpatialIndex,
  genId: () => string,
  placement: PartPlacement,
  quantumIndex?: QuantumIndex
): string | null => {
  const solid = placementSolid(placement);
  if (
    occupiesUnitCell(solid) &&
    hasPartAtLayer(index, state.parts, placement.position, placement.layer)
  ) {
    return null;
  }
  if (hasOverlapAtLayer(state, solid, placement.layer, undefined, quantumIndex)) {
    return null;
  }
  const id = genId();
  const normalizedRot = solid.rotation ?? [...DEFAULT_ROTATION];
  state.parts[id] = createDefaultPart({
    position: placement.position,
    color: placement.color,
    layer: placement.layer,
    material: placement.material ?? DEFAULT_MATERIAL_ID,
    kind: placement.kind ?? DEFAULT_PART_KIND,
    rotation: normalizedRot,
    scale: placement.scale,
    label: placement.label,
    studs: placement.studs,
    decal: placement.decal,
    behaviors: placement.behaviors,
    props: placement.props,
  });

  const key = coordKey(placement.position);
  const bucket = index.get(key);
  if (bucket) {
    bucket.push(id);
  } else {
    index.set(key, [id]);
  }
  if (quantumIndex) {
    quantumIndexAddPart(quantumIndex, id, solid);
  }
  return id;
};

/**
 * Applies a typed Command to a SceneState in place.
 */
export const applyCommand = (
  state: SceneState,
  command: Command,
  options: ApplyCommandOptions = {}
): CommandResult => {
  const genId = options.generateId ?? generatePartId;
  const result = emptyResult();

  switch (command.type) {
    case "add_parts": {
      if (!command.positions.length || !command.color || !command.layer) {
        return result;
      }
      if (!state.layers[command.layer]?.visible) {
        return result;
      }

      const index = options.spatialIndex ?? buildSpatialIndex(state.parts);
      const quantumIndex = buildQuantumIndex(state.parts);
      for (const pos of command.positions) {
        const id = insertPart(state, index, genId, {
          position: pos,
          color: command.color,
          layer: command.layer,
          material: command.material,
          kind: command.kind,
          rotation: command.rotation,
          scale: command.scale,
          label: command.label,
          decal: command.decal,
          behaviors: command.behaviors,
          props: command.props,
        }, quantumIndex);
        if (id) {
          result.createdPartIds.push(id);
          result.changed = true;
        }
      }
      return result;
    }

    case "remove_parts": {
      const removedSet = new Set<string>();
      for (const id of command.ids) {
        if (state.parts[id]) {
          delete state.parts[id];
          result.removedPartIds.push(id);
          removedSet.add(id);
          result.changed = true;
        }
      }
      if (removedSet.size > 0 && state.wires) {
        for (const [wireId, wire] of Object.entries(state.wires)) {
          if (
            removedSet.has(wire.fromPartId) ||
            removedSet.has(wire.toPartId)
          ) {
            delete state.wires[wireId];
            result.removedWireIds = result.removedWireIds ?? [];
            result.removedWireIds.push(wireId);
          }
        }
      }
      return result;
    }

    case "update_parts": {
      const spatialIndex = options.spatialIndex;
      for (const id of command.ids) {
        const existing = state.parts[id];
        if (!existing) continue;
        const next: Part = {
          ...existing,
          ...command.patch,
          kind: command.patch.kind ?? existing.kind,
          material: command.patch.material ?? existing.material,
          rotation: command.patch.rotation
            ? normalizeRotation(command.patch.rotation) ?? [...DEFAULT_ROTATION]
            : existing.rotation,
        };
        const positionChanged = !samePosition(next.position, existing.position);
        const scaleChanged = !sameScale(next.scale, existing.scale);
        const rotationChanged = !sameRotation(next.rotation, existing.rotation);
        const kindChanged = next.kind !== existing.kind;
        const layerChanged = next.layer !== existing.layer;
        if (
          (positionChanged || scaleChanged || rotationChanged || kindChanged || layerChanged) &&
          hasOverlapAtLayer(state, next, next.layer, id)
        ) {
          continue;
        }
        state.parts[id] = next;
        if (spatialIndex && positionChanged) {
          indexMovePart(spatialIndex, id, existing.position, next.position);
        }
        result.updatedPartIds.push(id);
        result.changed = true;
      }
      return result;
    }

    case "fill_box": {
      const bounds = resolveBoxBounds(command);
      if (!bounds) return result;
      const positions = getPositionsFromBounds(bounds);
      return applyCommand(
        state,
        {
          type: "add_parts",
          positions,
          color: command.color,
          layer: command.layer,
          material: command.material,
          kind: command.kind,
          rotation: command.rotation,
          scale: command.scale,
          props: command.props,
        },
        options
      );
    }

    case "fill_sphere": {
      const positions = getSpherePositions(command.center, command.radius, {
        hollow: command.hollow,
        bounds: state.bounds,
      });
      return applyCommand(
        state,
        {
          type: "add_parts",
          positions,
          color: command.color,
          layer: command.layer,
          material: command.material,
          kind: command.kind,
          rotation: command.rotation,
          scale: command.scale,
          props: command.props,
        },
        options
      );
    }

    case "erase_box": {
      const bounds = resolveBoxBounds(command);
      if (!bounds) return result;
      const ids = getPartIdsInBounds(state, bounds, {
        visibleOnly: true,
      });
      return applyCommand(state, { type: "remove_parts", ids }, options);
    }

    case "paint_box": {
      const bounds = resolveBoxBounds(command);
      if (!bounds) return result;
      const ids = getPartIdsInBounds(state, bounds, {
        visibleOnly: true,
      });
      return applyCommand(
        state,
        {
          type: "update_parts",
          ids,
          patch: {
            color: command.color,
            ...(command.material ? { material: command.material } : {}),
          },
        },
        options
      );
    }

    case "flood_fill": {
      const index = options.spatialIndex ?? buildSpatialIndex(state.parts);
      const startIds = getPartIdsAt(index, command.start).filter((id) => {
        const p = state.parts[id];
        if (!p || !state.layers[p.layer]?.visible) return false;
        if (command.layer && p.layer !== command.layer) return false;
        return true;
      });
      const seedId = startIds[0];
      if (!seedId) return result;

      const seedPart = state.parts[seedId]!;
      const targetColor = seedPart.color;
      const targetLayer = seedPart.layer;
      const targetMaterial = seedPart.material;

      if (
        targetColor === command.color &&
        (command.material === undefined || targetMaterial === command.material)
      ) {
        return result;
      }

      const maxCount = command.maxCount ?? 2000;
      const matchesFill = (part: Part | undefined): part is Part =>
        Boolean(
          part &&
            part.layer === targetLayer &&
            part.color === targetColor &&
            part.material === targetMaterial
        );

      let everyMatchIsUnit = isUnitLatticePart(seedPart);
      if (everyMatchIsUnit) {
        for (const part of Object.values(state.parts)) {
          if (matchesFill(part) && !isUnitLatticePart(part)) {
            everyMatchIsUnit = false;
            break;
          }
        }
      }

      const matchedIds: string[] = [];
      if (everyMatchIsUnit) {
        const visited = new Set<string>([coordKey(seedPart.position)]);
        const queue: Position[] = [seedPart.position];
        while (queue.length > 0 && matchedIds.length < maxCount) {
          const pos = queue.shift()!;
          const matchId = getPartIdsAt(index, pos).find((id) =>
            matchesFill(state.parts[id])
          );
          if (!matchId) continue;
          matchedIds.push(matchId);
          for (const dir of FACE_DIRECTIONS) {
            const next: Position = [
              pos[0] + dir[0],
              pos[1] + dir[1],
              pos[2] + dir[2],
            ];
            const key = coordKey(next);
            if (!visited.has(key)) {
              visited.add(key);
              queue.push(next);
            }
          }
        }
      } else {
        const candidates: Array<{ id: string; solid: ReturnType<typeof resolveSolid> }> = [];
        for (const [id, part] of Object.entries(state.parts)) {
          if (matchesFill(part)) {
            candidates.push({ id, solid: resolveSolid(part) });
          }
        }
        const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
        const visited = new Set<string>([seedId]);
        const queue = [seedId];
        while (queue.length > 0 && matchedIds.length < maxCount) {
          const id = queue.shift()!;
          const current = byId.get(id);
          if (!current) continue;
          matchedIds.push(id);
          for (const other of candidates) {
            if (visited.has(other.id)) continue;
            if (areSolidsFaceAdjacent(current.solid, other.solid)) {
              visited.add(other.id);
              queue.push(other.id);
            }
          }
        }
      }

      return applyCommand(
        state,
        {
          type: "update_parts",
          ids: matchedIds,
          patch: {
            color: command.color,
            ...(command.material ? { material: command.material } : {}),
          },
        },
        options
      );
    }

    case "extrude_face": {
      const index = options.spatialIndex ?? buildSpatialIndex(state.parts);
      const [dx, dy, dz] = command.direction;
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) !== 1) {
        return result;
      }

      const startId = getPartIdsAt(index, command.start).find((id) => {
        const p = state.parts[id];
        return Boolean(p && state.layers[p.layer]?.visible);
      });
      if (!startId) return result;

      const seedPart = state.parts[startId]!;
      const targetColor = seedPart.color;
      const targetLayer = seedPart.layer;
      const targetMaterial = seedPart.material;
      const seedSolid = resolveSolid(seedPart);
      const stride = (dir: readonly [number, number, number]): Position => [
        dir[0] * seedSolid.size[0],
        dir[1] * seedSolid.size[1],
        dir[2] * seedSolid.size[2],
      ];

      const planeDirs = FACE_DIRECTIONS.filter(
        ([fx, fy, fz]) => fx * dx + fy * dy + fz * dz === 0
      );

      const maxCount = command.maxCount ?? 500;
      const visited = new Set<string>([coordKey(seedPart.position)]);
      const queue: Position[] = [seedPart.position];
      const extrudePositions: Position[] = [];

      while (queue.length > 0 && extrudePositions.length < maxCount) {
        const pos = queue.shift()!;
        const hasMatch = getPartIdsAt(index, pos).some((id) => {
          const p = state.parts[id];
          return (
            p &&
            p.layer === targetLayer &&
            p.color === targetColor &&
            p.material === targetMaterial
          );
        });
        if (!hasMatch) continue;

        const step = stride(command.direction);
        const targetPos: Position = [
          pos[0] + step[0],
          pos[1] + step[1],
          pos[2] + step[2],
        ];
        const extruded: SolidInput = {
          position: targetPos,
          kind: seedPart.kind,
          rotation: seedPart.rotation,
          ...(seedPart.scale ? { scale: seedPart.scale } : {}),
        };
        if (hasOverlapAtLayer(state, extruded, targetLayer)) {
          continue;
        }

        extrudePositions.push(targetPos);

        for (const dir of planeDirs) {
          const delta = stride(dir);
          const next: Position = [
            pos[0] + delta[0],
            pos[1] + delta[1],
            pos[2] + delta[2],
          ];
          const key = coordKey(next);
          if (!visited.has(key)) {
            visited.add(key);
            queue.push(next);
          }
        }
      }

      return applyCommand(
        state,
        {
          type: "add_parts",
          positions: extrudePositions,
          color: targetColor,
          layer: targetLayer,
          material: targetMaterial,
          kind: seedPart.kind,
          rotation: seedPart.rotation,
          scale: seedPart.scale,
          props: seedPart.props,
        },
        options
      );
    }

    case "stamp_parts": {
      if (!command.parts.length || !command.layer) {
        return result;
      }
      if (!state.layers[command.layer]?.visible) {
        return result;
      }

      const index = options.spatialIndex ?? buildSpatialIndex(state.parts);
      const quantumIndex = buildQuantumIndex(state.parts);
      const rotated = rotateStampParts(command.parts, command.rotationY ?? 0);
      const createdByIndex: Array<string | null> = [];

      for (const part of rotated) {
        const pos: Position = [
          command.origin[0] + part.offset[0],
          command.origin[1] + part.offset[1],
          command.origin[2] + part.offset[2],
        ];
        const id = insertPart(state, index, genId, {
          position: pos,
          color: part.useActiveColor
            ? command.color
            : part.color ?? command.color,
          layer: command.layer,
          material: part.material ?? command.material,
          kind: part.kind,
          rotation: part.rotation,
          scale: part.scale,
          label: part.label,
          studs: part.studs,
          decal: part.decal,
          props: part.props,
        }, quantumIndex);
        createdByIndex.push(id);
        if (id) {
          result.createdPartIds.push(id);
          result.changed = true;
        }
      }

      if (command.wires && command.wires.length > 0) {
        state.wires = state.wires ?? {};
        for (const w of command.wires) {
          const fromId = createdByIndex[w.fromIndex];
          const toId = createdByIndex[w.toIndex];
          if (!fromId || !toId || fromId === toId) continue;
          const wireId = generateWireId();
          state.wires[wireId] = {
            id: wireId,
            fromPartId: fromId,
            toPartId: toId,
            ...(w.fromPort ? { fromPort: w.fromPort } : {}),
            ...(w.toPort ? { toPort: w.toPort } : {}),
            ...(w.kind ? { kind: w.kind } : {}),
            ...(w.condition ? { condition: { ...w.condition } } : {}),
            ...(w.label ? { label: w.label } : {}),
            ...(w.color ? { color: w.color } : {}),
          };
          result.createdWireIds = result.createdWireIds ?? [];
          result.createdWireIds.push(wireId);
          result.changed = true;
        }
      }
      return result;
    }

    case "add_wire": {
      if (
        command.fromPartId === command.toPartId ||
        !hasPartInScene(state, command.fromPartId) ||
        !hasPartInScene(state, command.toPartId)
      ) {
        return result;
      }
      state.wires = state.wires ?? {};
      // Prevent duplicate identical directional pin-to-pin wires
      const duplicate = Object.values(state.wires).find(
        (w) =>
          w.fromPartId === command.fromPartId &&
          w.toPartId === command.toPartId &&
          (w.fromPort ?? "") === (command.fromPort ?? "") &&
          (w.toPort ?? "") === (command.toPort ?? "")
      );
      if (duplicate) {
        return result;
      }
      const id = command.id ?? generateWireId();
      state.wires[id] = {
        id,
        fromPartId: command.fromPartId,
        toPartId: command.toPartId,
        ...(command.fromPort ? { fromPort: command.fromPort } : {}),
        ...(command.toPort ? { toPort: command.toPort } : {}),
        ...(command.kind ? { kind: command.kind } : {}),
        ...(command.condition ? { condition: { ...command.condition } } : {}),
        ...(command.label ? { label: command.label } : {}),
        ...(command.color ? { color: command.color } : {}),
      };
      result.createdWireIds = [id];
      result.changed = true;
      return result;
    }

    case "update_wire": {
      const existing = state.wires?.[command.id];
      if (!existing || !state.wires) {
        return result;
      }
      state.wires[command.id] = {
        ...existing,
        ...(command.patch.fromPort !== undefined
          ? { fromPort: command.patch.fromPort }
          : {}),
        ...(command.patch.toPort !== undefined
          ? { toPort: command.patch.toPort }
          : {}),
        ...(command.patch.kind !== undefined
          ? { kind: command.patch.kind }
          : {}),
        ...(command.patch.condition !== undefined
          ? { condition: { ...(existing.condition ?? {}), ...command.patch.condition } }
          : {}),
        ...(command.patch.label !== undefined
          ? { label: command.patch.label }
          : {}),
        ...(command.patch.color !== undefined
          ? { color: command.patch.color }
          : {}),
      };
      result.updatedWireIds = [command.id];
      result.changed = true;
      return result;
    }

    case "remove_wire": {
      if (!state.wires || !state.wires[command.id]) {
        return result;
      }
      delete state.wires[command.id];
      result.removedWireIds = [command.id];
      result.changed = true;
      return result;
    }

    case "add_assembly": {
      const id = command.assembly.id ?? generateAssemblyId();
      if (state.assemblies[id]) {
        return result;
      }
      state.assemblies[id] = {
        ...command.assembly,
        id,
        parts: { ...command.assembly.parts },
        transform: {
          position: [...command.assembly.transform.position],
          quaternion: [...command.assembly.transform.quaternion],
          scale: command.assembly.transform.scale,
        },
      };
      result.createdAssemblyId = id;
      result.changed = true;
      return result;
    }

    case "update_assembly": {
      const existing = state.assemblies[command.id];
      if (!existing) return result;
      state.assemblies[command.id] = {
        ...existing,
        ...command.patch,
        id: existing.id,
      };
      result.updatedAssemblyId = command.id;
      result.changed = true;
      return result;
    }

    case "remove_assembly": {
      const existing = state.assemblies[command.id];
      if (!existing) return result;
      const removedPartIds = new Set(Object.keys(existing.parts));
      delete state.assemblies[command.id];
      result.removedAssemblyId = command.id;
      result.changed = true;
      if (removedPartIds.size > 0 && state.wires) {
        for (const [wireId, wire] of Object.entries(state.wires)) {
          if (
            removedPartIds.has(wire.fromPartId) ||
            removedPartIds.has(wire.toPartId)
          ) {
            delete state.wires[wireId];
            result.removedWireIds = result.removedWireIds ?? [];
            result.removedWireIds.push(wireId);
          }
        }
      }
      return result;
    }

    case "add_layer": {
      const id = command.id ?? getNextLayerId(Object.keys(state.layers));
      if (state.layers[id]) {
        return result;
      }
      const name = command.name ?? `Layer ${state.layerOrder.length + 1}`;
      state.layers[id] = { name, visible: true };
      state.layerOrder = [...state.layerOrder, id];
      result.createdLayerId = id;
      result.changed = true;
      return result;
    }

    case "update_layer": {
      const existing = state.layers[command.id];
      if (!existing) return result;
      state.layers[command.id] = { ...existing, ...command.patch };
      result.changed = true;
      return result;
    }

    case "remove_layer": {
      if (state.layerOrder.length <= 1 || !state.layers[command.id]) {
        return result;
      }

      state.layerOrder = state.layerOrder.filter(
        (layerId) => layerId !== command.id
      );
      delete state.layers[command.id];

      for (const [partId, part] of Object.entries(state.parts)) {
        if (part?.layer === command.id) {
          delete state.parts[partId];
          result.removedPartIds.push(partId);
        }
      }

      result.removedLayerId = command.id;
      result.changed = true;
      return result;
    }

    case "reorder_layers": {
      const currentIds = new Set(state.layerOrder);
      const nextIds = new Set(command.layerOrder);
      if (
        currentIds.size !== nextIds.size ||
        command.layerOrder.length !== state.layerOrder.length
      ) {
        return result;
      }
      for (const id of command.layerOrder) {
        if (!currentIds.has(id)) return result;
      }
      state.layerOrder = [...command.layerOrder];
      result.changed = true;
      return result;
    }

    case "set_world_bounds": {
      state.bounds = command.bounds
        ? {
            min: [...command.bounds.min],
            max: [...command.bounds.max],
          }
        : null;
      result.changed = true;
      return result;
    }

    case "set_workspace_mode": {
      if (state.workspaceMode === command.mode) {
        return result;
      }
      state.workspaceMode = command.mode;
      result.changed = true;
      return result;
    }

    case "set_environment": {
      if (state.environmentId === command.environmentId) {
        return result;
      }
      state.environmentId = command.environmentId;
      result.changed = true;
      return result;
    }

    case "set_environment_field": {
      state.environmentField = command.field
        ? {
            ...command.field,
            wind: [...command.field.wind],
            ...(command.field.waterCurrent
              ? { waterCurrent: [...command.field.waterCurrent] }
              : {}),
            zones: command.field.zones.map((z) => ({
              ...z,
              center: [...z.center],
              halfExtents: [...z.halfExtents],
              ...(z.vector ? { vector: [...z.vector] } : {}),
            })),
          }
        : null;
      result.changed = true;
      return result;
    }

    case "set_hero_camera": {
      state.heroCamera = command.camera
        ? {
            position: [...command.camera.position],
            target: [...command.camera.target],
          }
        : null;
      result.changed = true;
      return result;
    }

    case "restore_scene": {
      const next = command.state;
      state.version = next.version;
      state.workspaceMode = next.workspaceMode ?? state.workspaceMode;
      state.environmentId = next.environmentId ?? state.environmentId;
      state.heroCamera =
        next.heroCamera !== undefined ? next.heroCamera : state.heroCamera;
      state.bounds = next.bounds
        ? { min: [...next.bounds.min], max: [...next.bounds.max] }
        : null;
      state.parts = Object.fromEntries(
        Object.entries(next.parts).map(([id, p]) => [id, createDefaultPart(p)])
      );
      state.assemblies = { ...next.assemblies };
      state.wires = { ...(next.wires ?? {}) };
      state.layers = Object.fromEntries(
        Object.entries(next.layers).map(([id, l]) => [id, { ...l }])
      );
      state.layerOrder = [...next.layerOrder];
      result.changed = true;
      return result;
    }

    case "reset_scene": {
      const defaults = createDefaultSceneState(state.bounds, state.workspaceMode);
      state.version = defaults.version;
      state.workspaceMode = defaults.workspaceMode;
      state.bounds = defaults.bounds;
      state.parts = defaults.parts;
      state.assemblies = defaults.assemblies;
      state.wires = defaults.wires;
      state.layers = defaults.layers;
      state.layerOrder = defaults.layerOrder;
      result.changed = true;
      return result;
    }
  }
};

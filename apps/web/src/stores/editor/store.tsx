import { proxy } from "valtio";
import { cloneDeep, xor, pick } from "lodash";
import { type Model } from "database";
import type * as THREE from "three";
import type * as Y from "yjs";

import {
  applyCommandToYDoc,
  applyYjsEventsToSceneState,
  BUCKET_MODE,
  buildAssemblyFromStamp,
  buildSpatialIndex,
  COLOR_MODE,
  coordKey,
  createDefaultSceneState,
  createDefaultPart,
  PartSchema,
  DEFAULT_LAYER_ID,
  DEFAULT_PART_KIND,
  DEFAULT_ROTATION,
  DRAW_MODE,
  ERASE_MODE,
  expandSymmetryPositions,
  EXTRUDE_MODE,
  getPartIdsInBounds,
  getPositionsFromBounds,
  getProportionPreset,
  isUnitScale,
  resolveSolid,
  rotateScale,
  getSpherePositions,
  getStampDefinition,
  readSceneStateFromYDoc,
  registerStamp,
  resolveBoxBounds,
  resolveSmartWirePorts,
  rotateQuarterTurn,
  rotateStampParts,
  SELECT_MODE,
  SPHERE_MODE,
  STAMP_MODE,
  WIRE_MODE,
  type Assembly,
  type Bounds3,
  type Command,
  type CommandResult,
  type DetailScale,
  type EnvironmentField,
  type ExecutionMode,
  type Layer,
  type MaterialId,
  type Part,
  type PhysicsMode,
  type Position,
  type ProportionPresetId,
  type QuarterTurn,
  type Scale3,
  type SharedState,
  type SpatialIndex,
  type StampDefinition,
  type StampPart,
  type SymmetryAxes,
  type ToolMode,
  type WireCondition,
  type WireKind,
  type WorkspaceMode,
  type WorldBounds,
} from "@blocks/core";
import {
  collectNewRemoteActions,
  isLocalPhysicsHost,
  isPartStatic,
  SANDBOX_JOINED_FIELD,
  sendRemoteSimAction,
  type SimAwarenessLike,
} from "@/simulation";

import {
  playEraseSound,
  playPaintSound,
  playPlaceSound,
  playRotateSound,
  playStampSound,
  playUndoSound,
  setSoundEnabled,
} from "@/lib/sound";
import {
  AWARENESS_PROPS,
  DEFAULT_LOCAL_STATE,
  type AwarenessProps,
  type BuildDragStyle,
  type CameraAction,
  type CameraViewPreset,
  type EditorUiMode,
  type EnvironmentId,
  type LocalState,
} from "./types";
import { createRoomSync, getBaseDocument, LOCAL_ORIGIN } from "./sync";

export {
  DRAW_MODE,
  SELECT_MODE,
  ERASE_MODE,
  COLOR_MODE,
  BUCKET_MODE,
  EXTRUDE_MODE,
  SPHERE_MODE,
  STAMP_MODE,
  WIRE_MODE,
  getBaseDocument,
  type Position,
  type Layer,
  type Part,
  type Assembly,
  type SharedState,
  type Command,
  type CommandResult,
  type MaterialId,
  type SymmetryAxes,
  type QuarterTurn,
  type ToolMode as Mode,
  type LocalState,
  type AwarenessProps,
  type BuildDragStyle,
  type EditorUiMode,
  type CameraAction,
  type CameraViewPreset,
};

export interface DispatchOptions {
  /** If false, merges into the current UndoManager capture group until endStroke() is called */
  captureUndo?: boolean;
  /** Optional musical pitch step for continuous 3D brush strokes */
  pitchStep?: number;
}

export const DEFAULT_SHARED_STATE: SharedState = createDefaultSceneState();

const box3ToBounds3 = (box: THREE.Box3): Bounds3 => ({
  min: [box.min.x, box.min.y, box.min.z],
  max: [box.max.x, box.max.y, box.max.z],
});

const hasSymmetry = (axes: SymmetryAxes) =>
  Boolean(axes.x || axes.y || axes.z || axes.radial4);

const playFeedbackForCommand = (
  command: Command,
  result: CommandResult,
  pitchStep?: number
) => {
  if (!result.changed) return;
  switch (command.type) {
    case "add_parts":
    case "fill_box":
    case "fill_sphere":
    case "extrude_face":
      playPlaceSound(
        pitchStep !== undefined
          ? pitchStep
          : Math.min(6, Math.max(0, result.createdPartIds.length - 1))
      );
      break;
    case "stamp_parts":
    case "add_assembly":
      playStampSound();
      break;
    case "remove_parts":
    case "remove_assembly":
    case "erase_box":
      playEraseSound();
      break;
    case "update_parts":
    case "paint_box":
    case "flood_fill":
      playPaintSound();
      break;
    default:
      break;
  }
};

const CUSTOM_STAMPS_STORAGE_KEY = "blocks:custom-stamps";

if (typeof window !== "undefined") {
  try {
    const raw = window.localStorage.getItem(CUSTOM_STAMPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StampDefinition[];
      if (Array.isArray(parsed)) {
        for (const stamp of parsed) {
          if (stamp?.id && stamp?.label && Array.isArray(stamp.parts)) {
            registerStamp(stamp);
          }
        }
      }
    }
  } catch {
    // ignore corrupted storage
  }
}

export const createStore = (
  model: Model,
  options?: { sandbox?: boolean; offline?: boolean }
) => {
  const sharedState = proxy<SharedState>(createDefaultSceneState());
  const localState = proxy<LocalState>(cloneDeep(DEFAULT_LOCAL_STATE));
  let spatialIndex: SpatialIndex = buildSpatialIndex(sharedState.parts);

  const pruneSelected = () => {
    localState.selected = localState.selected.filter((id) => {
      const layer = sharedState.parts[id]?.layer;
      return Boolean(layer && sharedState.layers[layer]?.visible);
    });
    if (
      localState.selectedAssemblyId &&
      !sharedState.assemblies[localState.selectedAssemblyId]
    ) {
      localState.selectedAssemblyId = null;
    }
  };

  let sync: ReturnType<typeof createRoomSync>;

  const syncFromYDoc = (
    events?: ReadonlyArray<Y.YEvent<Y.AbstractType<unknown>>>
  ) => {
    if (!sync) return;
    if (events && events.length > 0) {
      applyYjsEventsToSceneState(sync.ydoc, events, sharedState, spatialIndex);
      pruneSelected();
      return;
    }
    const next = readSceneStateFromYDoc(sync.ydoc);
    sharedState.version = next.version;
    sharedState.workspaceMode = next.workspaceMode;
    sharedState.bounds = next.bounds;
    sharedState.parts = next.parts;
    sharedState.assemblies = next.assemblies;
    sharedState.wires = next.wires ?? {};
    sharedState.layers = next.layers;
    sharedState.layerOrder = next.layerOrder;
    spatialIndex = buildSpatialIndex(next.parts);
    pruneSelected();
  };

  sync = createRoomSync(model, syncFromYDoc, !options?.offline);
  syncFromYDoc();

  const loosePartRequests: { id: string; part: Part | null }[] = [];
  const sandbox = options?.sandbox ? sync.ydoc.getMap("sandbox") : null;
  const syncSandboxTransport = (event?: Y.YMapEvent<unknown>) => {
    const running = sandbox?.get("paused") !== true;
    localState.executionMode = running ? "live" : "edit";
    localState.playMode = running;
    const reset = event?.keysChanged.has("reset");
    if (!running || reset) loosePartRequests.length = 0;
    if (reset) localState.physicsResetSeq += 1;
  };
  if (sandbox) {
    sandbox.observe(syncSandboxTransport);
    syncSandboxTransport();
  }

  let lastAwarenessPosSentAt = 0;
  const AWARENESS_POSITION_THROTTLE_MS = 80;
  const lastRoomActionByClient = new Map<number, number>();
  const awarenessLike = sync.provider.awareness as unknown as SimAwarenessLike;

  const enqueueLooseParts = (
    clientId: number,
    actionId: number,
    parts: Part[]
  ) => {
    parts.forEach((part, index) => {
      loosePartRequests.push({ id: `loose_${clientId}_${actionId}_${index}`, part });
    });
  };
  const requestLooseParts = (parts: Part[]) => {
    if (!parts.length) return [];
    const action = sendRemoteSimAction(awarenessLike, {
      type: "spawn_loose_parts",
      parts,
    });
    if (isLocalPhysicsHost(awarenessLike)) {
      enqueueLooseParts(awarenessLike.clientID, action.id, parts);
    }
    return parts.map((_, index) => `loose_${awarenessLike.clientID}_${action.id}_${index}_part`);
  };

  const enqueueLooseRemovals = (ids: string[]) => {
    for (const id of ids) {
      loosePartRequests.push({ id: id.slice(0, -"_part".length), part: null });
    }
  };
  const isLoosePartId = (id: unknown): id is string =>
    typeof id === "string" && /^loose_\d+_\d+_\d+_part$/.test(id);

  const handleRoomSimAwareness = () => {
    if (typeof awarenessLike.getStates !== "function") return;
    const actionsFromPeers = collectNewRemoteActions(
      awarenessLike,
      lastRoomActionByClient
    );
    for (const action of actionsFromPeers) {
      if (
        action.type === "spawn_loose_parts" &&
        action.clientId !== undefined &&
        sandbox &&
        localState.executionMode === "live" &&
        isLocalPhysicsHost(awarenessLike) &&
        Array.isArray(action.parts)
      ) {
        const parts = action.parts.flatMap((part) => {
          const result = PartSchema.safeParse(part);
          return result.success ? [result.data] : [];
        });
        enqueueLooseParts(action.clientId, action.id, parts);
      } else if (
        action.type === "remove_loose_parts" &&
        sandbox &&
        localState.executionMode === "live" &&
        isLocalPhysicsHost(awarenessLike) &&
        Array.isArray(action.ids)
      ) {
        enqueueLooseRemovals(action.ids.filter(isLoosePartId));
      } else if (action.type === "set_test_running" && !sandbox) {
        localState.playMode = action.running;
        localState.executionMode = action.running ? "test" : "edit";
        if (action.running) {
          localState.selected = [];
          localState.selectedAssemblyId = null;
          localState.wireSourcePartId = null;
        }
      } else if (action.type === "reset") {
        localState.physicsResetSeq += 1;
      }
    }
  };
  if (typeof awarenessLike.on === "function") {
    awarenessLike.on("change", handleRoomSimAwareness);
  }

  sync.provider.awareness.setLocalState({
    ...pick(DEFAULT_LOCAL_STATE, AWARENESS_PROPS),
    name: "Unknown",
    ...(sandbox && { [SANDBOX_JOINED_FIELD]: Date.now() }),
  });

  const actions = {
    /**
     * Execute any serializable @blocks/core Command atomically against the Y.Doc.
     */
    dispatch: (command: Command, options?: DispatchOptions): CommandResult => {
      const isLiveSandbox = sandbox && localState.executionMode === "live";
      if (
        isLiveSandbox &&
        (command.type === "add_parts" || command.type === "fill_box" || command.type === "fill_sphere") &&
        !isPartStatic({ kind: command.kind ?? DEFAULT_PART_KIND, props: command.props })
      ) {
        const positions = command.type === "add_parts"
          ? command.positions
          : command.type === "fill_box"
            ? (() => {
                const resolved = resolveBoxBounds(command);
                return resolved ? getPositionsFromBounds(resolved) : [];
              })()
            : getSpherePositions(command.center, command.radius, {
                bounds: sharedState.bounds,
                hollow: command.hollow,
              });
        const createdPartIds = sharedState.layers[command.layer]?.visible
          ? requestLooseParts(positions.map((position) => createDefaultPart({
              ...command,
              position,
              scale: command.type === "add_parts" ? command.scale : undefined,
            })))
          : [];
        return {
          changed: createdPartIds.length > 0,
          createdPartIds,
          removedPartIds: [],
          updatedPartIds: [],
        };
      }

      const looseIds = isLiveSandbox && command.type === "remove_parts"
        ? command.ids.filter(isLoosePartId)
        : [];
      if (looseIds.length) {
        sendRemoteSimAction(awarenessLike, { type: "remove_loose_parts", ids: looseIds });
        if (isLocalPhysicsHost(awarenessLike)) enqueueLooseRemovals(looseIds);
      }

      const result = applyCommandToYDoc(sync.ydoc, command, {
        spatialIndex,
        origin: LOCAL_ORIGIN,
      });

      if (looseIds.length) {
        result.changed = true;
        result.removedPartIds.push(...looseIds);
      }

      if (result.changed) {
        if (
          command.type === "remove_layer" &&
          localState.activeLayer === command.id
        ) {
          localState.activeLayer =
            sharedState.layerOrder[0] ?? DEFAULT_LAYER_ID;
        }
        if (command.type === "reset_scene") {
          Object.assign(localState, cloneDeep(DEFAULT_LOCAL_STATE));
        } else if (options?.captureUndo !== false) {
          sync.capture();
        }
        playFeedbackForCommand(command, result, options?.pitchStep);
      }

      return result;
    },

    /** Finalize a continuous 3D brush stroke into a single atomic Undo step. */
    endStroke: () => {
      sync.capture();
    },

    reset: () => {
      actions.dispatch({ type: "reset_scene" });
    },

    addCubes: (
      positions: Position[],
      rotationOverride?: QuarterTurn,
      options?: DispatchOptions
    ) => {
      const step = localState.detailScale;
      const activeScale: Scale3 | null = localState.partScale
        ? [localState.partScale[0], localState.partScale[1], localState.partScale[2]]
        : step !== 1
          ? [step, step, step]
          : null;
      const rotation = rotationOverride ?? localState.partRotation;
      const worldSize = rotateScale(activeScale ?? [1, 1, 1], rotation);
      const symmetryStep = worldSize[1] > 0 ? worldSize[1] : step;
      const expanded = hasSymmetry(localState.symmetry)
        ? expandSymmetryPositions(
            positions,
            localState.symmetry,
            sharedState.bounds,
            symmetryStep
          )
        : positions;
      const scale: Scale3 | undefined =
        activeScale && !isUnitScale(activeScale) ? activeScale : undefined;
      return actions.dispatch(
        {
          type: "add_parts",
          positions: expanded,
          color: localState.color,
          material: localState.material,
          kind: localState.partKind,
          rotation: [...rotation],
          scale,
          layer: localState.activeLayer,
        },
        options
      );
    },

    placeStamp: (origin: Position, stampId?: string) => {
      const stamp = getStampDefinition(stampId ?? localState.activeStampId);
      if (stamp.placement === "assembly") {
        const id = `asm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const { assembly, wires } = buildAssemblyFromStamp(stamp, {
          id,
          origin,
          color: localState.color,
          material: localState.material,
          layer: localState.activeLayer,
          rotationY: localState.partRotation[1] ?? 0,
        });
        actions.dispatch(
          { type: "add_assembly", assembly },
          { captureUndo: false }
        );
        for (const wire of wires) {
          actions.dispatch(
            {
              type: "add_wire",
              ...wire,
            },
            { captureUndo: false }
          );
        }
        actions.endStroke();
        return;
      }
      actions.dispatch({
        type: "stamp_parts",
        origin,
        parts: [...stamp.parts],
        ...(stamp.wires ? { wires: [...stamp.wires] } : {}),
        color: localState.color,
        material: localState.material,
        layer: localState.activeLayer,
        rotationY: localState.partRotation[1] ?? 0,
      });
    },

    connectWirePart: (partId?: string) => {
      const findPart = (id: string): Part | undefined => {
        if (sharedState.parts[id]) return sharedState.parts[id];
        for (const asm of Object.values(sharedState.assemblies)) {
          if (asm.parts[id]) return asm.parts[id];
        }
        return undefined;
      };
      if (!partId || !findPart(partId)) {
        localState.wireSourcePartId = null;
        return;
      }
      if (!localState.wireSourcePartId) {
        localState.wireSourcePartId = partId;
        playRotateSound();
        return;
      }
      if (localState.wireSourcePartId === partId) {
        localState.wireSourcePartId = null;
        return;
      }
      const fromPart = findPart(localState.wireSourcePartId);
      const toPart = findPart(partId);
      if (!fromPart || !toPart) {
        localState.wireSourcePartId = null;
        return;
      }
      const binding = resolveSmartWirePorts(
        localState.wireSourcePartId,
        fromPart,
        partId,
        toPart,
        Object.values(sharedState.wires ?? {})
      );
      actions.dispatch({
        type: "add_wire",
        fromPartId: binding.fromPartId,
        toPartId: binding.toPartId,
        ...(binding.fromPort ? { fromPort: binding.fromPort } : {}),
        ...(binding.toPort ? { toPort: binding.toPort } : {}),
        ...(binding.condition ? { condition: binding.condition } : {}),
        color: binding.color,
      });
      localState.wireSourcePartId = null;
      playStampSound();
    },

    setWireSourcePart: (partId: string | null) => {
      localState.wireSourcePartId = partId;
    },

    updateWire: (
      id: string,
      patch: {
        fromPort?: string;
        toPort?: string;
        kind?: WireKind;
        condition?: WireCondition;
        label?: string;
        color?: string;
      }
    ) => {
      actions.dispatch({ type: "update_wire", id, patch });
    },

    setEnvironmentField: (field: EnvironmentField | null) => {
      actions.dispatch({ type: "set_environment_field", field });
    },

    removeWire: (id: string) => {
      actions.dispatch({ type: "remove_wire", id });
      playEraseSound();
    },

    triggerLiveDrop: (kind: "sphere" | "patrol_bot") => {
      requestLooseParts([createDefaultPart({
        position: [0, kind === "sphere" ? 7.5 : 2.5, 0],
        kind,
        color: kind === "sphere" ? "#F97316" : "#22C55E",
        material: "glossy",
        layer: DEFAULT_LAYER_ID,
      })]);
    },

    updateSelectedProps: (patch: Record<string, unknown>) => {
      if (!localState.selected.length) return;
      for (const id of localState.selected) {
        const part = sharedState.parts[id];
        if (!part) continue;
        const nextProps = { ...(part.props ?? {}), ...patch };
        actions.updateCubes([id], { props: nextProps }, { captureUndo: false });
      }
      actions.endStroke();
    },

    startWireFromSelected: () => {
      const firstId = localState.selected[0];
      if (!firstId || !sharedState.parts[firstId]) return;
      localState.wireSourcePartId = firstId;
      localState.mode = WIRE_MODE;
      localState.selected = [];
      playRotateSound();
    },

    pokeSelected: () => {
      const firstId = localState.selected[0];
      if (!firstId) return;
      localState.pokePartRequest = {
        seq: (localState.pokePartRequest?.seq ?? 0) + 1,
        partId: firstId,
      };
    },

    addAssembly: (assembly: Omit<Assembly, "id"> & { id?: string }) => {
      return actions.dispatch({ type: "add_assembly", assembly });
    },

    updateAssembly: (id: string, patch: Partial<Omit<Assembly, "id">>) => {
      return actions.dispatch({ type: "update_assembly", id, patch });
    },

    removeAssembly: (id: string) => {
      if (localState.selectedAssemblyId === id) {
        localState.selectedAssemblyId = null;
      }
      return actions.dispatch({ type: "remove_assembly", id });
    },

    selectAssembly: (id: string | null) => {
      localState.selectedAssemblyId =
        id && sharedState.assemblies[id] ? id : null;
      if (localState.selectedAssemblyId) {
        localState.selected = [];
      }
    },

    nudgeSelectedAssembly: (delta: Position) => {
      const id = localState.selectedAssemblyId;
      if (!id) return;
      const assembly = sharedState.assemblies[id];
      if (!assembly) return;
      const [dx, dy, dz] = delta;
      const nextPos: Position = [
        assembly.transform.position[0] + dx,
        Math.max(0, assembly.transform.position[1] + dy),
        assembly.transform.position[2] + dz,
      ];
      actions.updateAssembly(id, {
        transform: {
          ...assembly.transform,
          position: nextPos,
        },
      });
      playPlaceSound(0);
    },

    rotateSelectedAssembly: (axis: "x" | "y" | "z" = "y", delta = 1) => {
      const id = localState.selectedAssemblyId;
      if (!id) return;
      const assembly = sharedState.assemblies[id];
      if (!assembly) return;
      const entries = Object.entries(assembly.parts);
      if (entries.length === 0) return;
      const stampParts: StampPart[] = entries.map(([, part]) => ({
        offset: [part.position[0], part.position[1], part.position[2]],
        color: part.color,
        kind: part.kind,
        material: part.material,
        rotation: [...part.rotation],
        ...(part.scale ? { scale: [...part.scale] } : {}),
        ...(part.label ? { label: part.label } : {}),
        ...(part.studs ? { studs: true } : {}),
        ...(part.props ? { props: { ...part.props } } : {}),
      }));
      const rotated =
        axis === "y"
          ? rotateStampParts(stampParts, delta)
          : stampParts.map((sp) => ({
              ...sp,
              rotation: rotateQuarterTurn(sp.rotation, axis, delta),
            }));
      const nextParts: Record<string, Part> = {};
      entries.forEach(([partId, origPart], idx) => {
        const r = rotated[idx]!;
        nextParts[partId] = createDefaultPart({
          ...origPart,
          position: [...r.offset],
          rotation: r.rotation ?? [...origPart.rotation],
          scale: r.scale ? [...r.scale] : undefined,
        });
      });
      actions.updateAssembly(id, { parts: nextParts });
      playRotateSound();
    },

    setSelectedAssemblyPhysicsMode: (mode: PhysicsMode) => {
      const id = localState.selectedAssemblyId;
      if (!id || !sharedState.assemblies[id]) return;
      actions.updateAssembly(id, { physicsMode: mode });
    },

    paintAssembly: (id: string): CommandResult => {
      const assembly = sharedState.assemblies[id];
      if (!assembly) {
        return {
          changed: false,
          createdPartIds: [],
          removedPartIds: [],
          updatedPartIds: [],
        };
      }
      const nextParts: Record<string, Part> = {};
      for (const [partId, part] of Object.entries(assembly.parts)) {
        nextParts[partId] = {
          ...part,
          color: localState.color,
          material: localState.material,
        };
      }
      playPaintSound();
      return actions.updateAssembly(id, { parts: nextParts });
    },

    ungroupSelectedAssembly: () => {
      const id = localState.selectedAssemblyId;
      if (!id) return;
      const assembly = sharedState.assemblies[id];
      if (!assembly) return;

      const entries = Object.entries(assembly.parts);
      const wiresToRemap = Object.values(sharedState.wires ?? {}).filter((w) =>
        Boolean(assembly.parts[w.fromPartId] || assembly.parts[w.toPartId])
      );

      const oldToNew = new Map<string, string>();
      const createdIds: string[] = [];

      for (const [oldId, part] of entries) {
        const worldPos: Position = [
          assembly.transform.position[0] + part.position[0],
          assembly.transform.position[1] + part.position[1],
          assembly.transform.position[2] + part.position[2],
        ];
        const res = actions.dispatch(
          {
            type: "add_parts",
            positions: [worldPos],
            color: part.color,
            layer: part.layer,
            material: part.material,
            kind: part.kind,
            rotation: [...part.rotation],
            ...(part.scale ? { scale: [...part.scale] } : {}),
            ...(part.props ? { props: { ...part.props } } : {}),
          },
          { captureUndo: false }
        );
        const newId = res.createdPartIds[0];
        if (newId) {
          oldToNew.set(oldId, newId);
          createdIds.push(newId);
          if (part.label || part.studs) {
            actions.dispatch(
              {
                type: "update_parts",
                ids: [newId],
                patch: {
                  ...(part.label ? { label: part.label } : {}),
                  ...(part.studs ? { studs: true } : {}),
                },
              },
              { captureUndo: false }
            );
          }
        }
      }

      actions.dispatch({ type: "remove_assembly", id }, { captureUndo: false });

      for (const wire of wiresToRemap) {
        const fromPartId = oldToNew.get(wire.fromPartId) ?? wire.fromPartId;
        const toPartId = oldToNew.get(wire.toPartId) ?? wire.toPartId;
        actions.dispatch(
          {
            type: "add_wire",
            fromPartId,
            toPartId,
            ...(wire.fromPort ? { fromPort: wire.fromPort } : {}),
            ...(wire.toPort ? { toPort: wire.toPort } : {}),
            ...(wire.kind ? { kind: wire.kind } : {}),
            ...(wire.label ? { label: wire.label } : {}),
            ...(wire.color ? { color: wire.color } : {}),
          },
          { captureUndo: false }
        );
      }

      actions.endStroke();
      localState.selectedAssemblyId = null;
      localState.selected = createdIds;
      localState.mode = SELECT_MODE;
    },

    removeCubes: (ids: string[], options?: DispatchOptions) => {
      return actions.dispatch({ type: "remove_parts", ids }, options);
    },

    updateCubes: (
      ids: string[],
      data: Partial<Part>,
      options?: DispatchOptions
    ) => {
      return actions.dispatch(
        { type: "update_parts", ids, patch: data },
        options
      );
    },

    updateCubesColor: (ids: string[], options?: DispatchOptions) => {
      return actions.updateCubes(
        ids,
        {
          color: localState.color,
          material: localState.material,
        },
        options
      );
    },

    floodFill: (start: Position) => {
      actions.dispatch({
        type: "flood_fill",
        start,
        color: localState.color,
        material: localState.material,
      });
    },

    extrudeFace: (start: Position, direction: Position) => {
      actions.dispatch({
        type: "extrude_face",
        start,
        direction,
      });
    },

    fillSphere: (center: Position, radius: number, hollow = false) => {
      actions.dispatch({
        type: "fill_sphere",
        center,
        radius,
        hollow,
        color: localState.color,
        material: localState.material,
        layer: localState.activeLayer,
      });
    },

    removeSelected: () => {
      if (localState.selectedAssemblyId) {
        actions.removeAssembly(localState.selectedAssemblyId);
        localState.selectedAssemblyId = null;
        return;
      }
      if (!localState.selected.length) return;
      actions.removeCubes([...localState.selected]);
      localState.selected = [];
    },

    /**
     * Cycle or step non-uniform scale along a single axis (X/Y/Z) for all selected parts,
     * enabling fast wings, axles, beams, and stretched panels without placing dozens of cubes.
     */
    stretchSelected: (axis: "x" | "y" | "z", nextFactor?: number) => {
      if (!localState.selected.length) return;
      const axisIndex = axis === "x" ? 0 : axis === "y" ? 1 : 2;
      const SCALE_CYCLE = [0.5, 1, 2, 3, 4] as const;

      for (const id of localState.selected) {
        const part = sharedState.parts[id];
        if (!part) continue;
        const cur: Scale3 = part.scale
          ? [part.scale[0], part.scale[1], part.scale[2]]
          : [1, 1, 1];
        const nextVal =
          nextFactor ??
          SCALE_CYCLE[
            (SCALE_CYCLE.findIndex((s) => s >= cur[axisIndex]) + 1) %
              SCALE_CYCLE.length
          ] ??
          1;
        cur[axisIndex] = nextVal;
        const isUnit = cur[0] === 1 && cur[1] === 1 && cur[2] === 1;
        actions.updateCubes(
          [id],
          { scale: isUnit ? undefined : cur },
          { captureUndo: false }
        );
      }
      actions.endStroke();
    },

    /**
     * Duplicate all selected parts one unit upward (offset [0, 1, 0]) and select the new copies.
     */
    duplicateSelected: () => {
      if (!localState.selected.length) return;
      const createdIds: string[] = [];
      for (const id of localState.selected) {
        const part = sharedState.parts[id];
        if (!part) continue;
        const nextPos: Position = [
          part.position[0],
          part.position[1] + 1,
          part.position[2],
        ];
        const res = actions.dispatch(
          {
            type: "add_parts",
            positions: [nextPos],
            color: part.color,
            material: part.material,
            kind: part.kind,
            rotation: [...part.rotation],
            scale: part.scale
              ? [part.scale[0], part.scale[1], part.scale[2]]
              : undefined,
            layer: part.layer,
          },
          { captureUndo: false }
        );
        createdIds.push(...res.createdPartIds);
      }
      if (createdIds.length > 0) {
        actions.endStroke();
        localState.selected = createdIds;
      }
    },

    /**
     * Nudge all selected parts by [dx, dy, dz] in one undoable gesture (used by 3D move gizmo).
     */
    nudgeSelected: (delta: Position) => {
      if (!localState.selected.length) return;
      const [dx, dy, dz] = delta;
      for (const id of localState.selected) {
        const part = sharedState.parts[id];
        if (!part) continue;
        const nextPos: Position = [
          part.position[0] + dx,
          Math.max(0, part.position[1] + dy),
          part.position[2] + dz,
        ];
        actions.updateCubes([id], { position: nextPos }, { captureUndo: false });
      }
      actions.endStroke();
      playPlaceSound(0);
    },

    /**
     * Save the currently selected parts as a reusable custom Stamp/Prefab in stampRegistry
     * and localStorage, then activate it in Stamp mode.
     */
    saveSelectionAsStamp: (label?: string): StampDefinition | null => {
      const selectedParts = localState.selected
        .map((id) => sharedState.parts[id])
        .filter((p): p is Part => Boolean(p));
      if (selectedParts.length === 0) return null;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of selectedParts) {
        minX = Math.min(minX, p.position[0]);
        maxX = Math.max(maxX, p.position[0]);
        minY = Math.min(minY, p.position[1]);
        minZ = Math.min(minZ, p.position[2]);
        maxZ = Math.max(maxZ, p.position[2]);
      }
      const originX = Math.round((minX + maxX) / 2);
      const originY = minY;
      const originZ = Math.round((minZ + maxZ) / 2);

      const stampParts: StampPart[] = selectedParts.map((p) => ({
        offset: [
          p.position[0] - originX,
          p.position[1] - originY,
          p.position[2] - originZ,
        ],
        color: p.color,
        kind: p.kind,
        material: p.material,
        rotation: [...p.rotation],
        ...(p.scale ? { scale: [p.scale[0], p.scale[1], p.scale[2]] } : {}),
      }));

      const stamp: StampDefinition = {
        id: `custom_${Date.now().toString(36)}`,
        label: label?.trim() || `Custom (${selectedParts.length})`,
        category: "custom",
        placement: "assembly",
        physicsMode: "dynamic",
        parts: stampParts,
      };

      registerStamp(stamp);
      if (typeof window !== "undefined") {
        try {
          const key = "blocks:custom-stamps";
          const raw = window.localStorage.getItem(key);
          const existing = raw ? (JSON.parse(raw) as StampDefinition[]) : [];
          const next = [...existing.filter((s) => s.id !== stamp.id), stamp];
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
      }

      localState.activeStampId = stamp.id;
      localState.mode = STAMP_MODE;
      localState.selected = [];
      playStampSound();
      return stamp;
    },

    /**
     * Pick color, material, and part shape from the first selected part (eyedropper).
     */
    pickFromSelected: () => {
      const firstId = localState.selected[0];
      if (!firstId) return;
      const part = sharedState.parts[firstId];
      if (!part) return;
      localState.color = part.color;
      localState.material = part.material;
      localState.partKind = part.kind;
      sync.provider.awareness.setLocalStateField("color", part.color);
      sync.provider.awareness.setLocalStateField("partKind", part.kind);
    },

    setColor: (color: string) => {
      localState.color = color;
      sync.provider.awareness.setLocalStateField("color", color);
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { color });
      }
    },

    setMaterial: (material: MaterialId) => {
      localState.material = material;
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { material });
      }
    },

    setPartKind: (kind: string) => {
      const previousPreset = localState.proportionPresetId
        ? getProportionPreset(localState.proportionPresetId)
        : undefined;
      const scale = localState.partScale;
      const presetScale = previousPreset?.scale;
      const stillSelectedPreset =
        previousPreset?.kind === kind &&
        (presetScale
          ? Boolean(
              scale &&
                scale[0] === presetScale[0] &&
                scale[1] === presetScale[1] &&
                scale[2] === presetScale[2]
            )
          : isUnitScale(scale));
      localState.partKind = kind;
      sync.provider.awareness.setLocalStateField("partKind", kind);
      if (kind === "cube" && isUnitScale(scale)) {
        localState.proportionPresetId = "brick";
      } else if (!stillSelectedPreset) {
        localState.proportionPresetId = null;
      }
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { kind });
      }
    },

    cyclePartKind: (delta: 1 | -1 = 1) => {
      const sculptKinds = [
        "cube",
        "sphere",
        "wedge",
        "cylinder",
        "chute",
        "dome",
        "arch",
        "stairs",
      ];
      const idx = sculptKinds.indexOf(localState.partKind);
      const nextIdx =
        idx === -1
          ? 0
          : (idx + delta + sculptKinds.length) % sculptKinds.length;
      const nextKind = sculptKinds[nextIdx] ?? "cube";
      actions.setPartKind(nextKind);
      playRotateSound();
    },

    getPartIdAt: (position: Position): string | null => {
      const prefer = (ids: readonly string[]): string | null => {
        if (ids.length === 0) return null;
        const activeMatch = ids.find(
          (id) => sharedState.parts[id]?.layer === localState.activeLayer
        );
        if (activeMatch) return activeMatch;
        const visibleMatch = ids.find((id) => {
          const part = sharedState.parts[id];
          return part
            ? Boolean(sharedState.layers[part.layer]?.visible)
            : false;
        });
        return visibleMatch ?? ids[0] ?? null;
      };

      const exact = spatialIndex.get(coordKey(position));
      if (exact && exact.length > 0) return prefer(exact);

      const contained: string[] = [];
      const eps = 1e-4;
      for (const [id, part] of Object.entries(sharedState.parts)) {
        if (!part) continue;
        const solid = resolveSolid(part);
        const inside =
          Math.abs(position[0] - solid.center[0]) <=
            solid.halfExtents[0] + eps &&
          Math.abs(position[1] - solid.center[1]) <=
            solid.halfExtents[1] + eps &&
          Math.abs(position[2] - solid.center[2]) <=
            solid.halfExtents[2] + eps;
        if (inside) contained.push(id);
      }
      return prefer(contained);
    },

    rotatePart: (axis: "x" | "y" | "z" = "y", delta = 1) => {
      if (localState.selectedAssemblyId) {
        actions.rotateSelectedAssembly(axis, delta);
        return;
      }
      const next = rotateQuarterTurn(localState.partRotation, axis, delta);
      localState.partRotation = next;
      sync.provider.awareness.setLocalStateField("partRotation", [...next]);
      playRotateSound();
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], { rotation: [...next] });
      }
    },

    setDetailScale: (detailScale: DetailScale) => {
      localState.detailScale = detailScale;
      localState.partScale =
        detailScale === 1 ? null : [detailScale, detailScale, detailScale];
      localState.proportionPresetId =
        detailScale === 1 && localState.partKind === "cube" ? "brick" : null;
      sync.provider.awareness.setLocalStateField("detailScale", detailScale);
    },

    setProportionPreset: (presetId: ProportionPresetId) => {
      const preset = getProportionPreset(presetId);
      if (!preset) return;
      localState.proportionPresetId = preset.id;
      localState.partKind = preset.kind;
      localState.partScale = preset.scale ? [...preset.scale] : null;
      localState.detailScale = 1;
      sync.provider.awareness.setLocalStateField("partKind", preset.kind);
      sync.provider.awareness.setLocalStateField("detailScale", 1);
    },

    setPartScale: (scale: Scale3 | null) => {
      localState.partScale = scale ? [...scale] : null;
      localState.proportionPresetId = null;
    },

    toggleAutoOrient: () => {
      localState.autoOrient = !localState.autoOrient;
      if (!localState.autoOrient) {
        localState.hoverRotation = null;
      }
    },

    setBuildDragStyle: (style: BuildDragStyle) => {
      localState.buildDragStyle = style;
    },

    setWorkplaneY: (y: number) => {
      const clamped = Math.max(0, Math.min(48, Math.round(y)));
      localState.workplaneY = clamped;
    },

    stepWorkplaneY: (delta: number) => {
      actions.setWorkplaneY(localState.workplaneY + delta);
    },

    setShowExperimentalTools: (enabled: boolean) => {
      localState.showExperimentalTools = enabled;
      if (!enabled && localState.mode === SPHERE_MODE) {
        actions.setMode(DRAW_MODE);
      }
    },

    toggleExperimentalTools: () => {
      actions.setShowExperimentalTools(!localState.showExperimentalTools);
    },

    setShowPerfHud: (enabled: boolean) => {
      localState.showPerfHud = enabled;
    },

    togglePerfHud: () => {
      localState.showPerfHud = !localState.showPerfHud;
    },

    setHoverRotation: (rotation: QuarterTurn | null) => {
      localState.hoverRotation = rotation;
    },

    setHoverFace: (
      cubePosition: Position | null,
      faceDirection: Position | null
    ) => {
      localState.hoverCubePosition = cubePosition;
      localState.hoverFaceDirection = faceDirection;
    },

    setStampId: (stampId: string) => {
      localState.activeStampId = stampId;
      sync.provider.awareness.setLocalStateField("activeStampId", stampId);
    },

    toggleSound: () => {
      localState.soundEnabled = !localState.soundEnabled;
      setSoundEnabled(localState.soundEnabled);
    },

    resetPartRotation: () => {
      localState.partRotation = [...DEFAULT_ROTATION];
      sync.provider.awareness.setLocalStateField("partRotation", [
        ...DEFAULT_ROTATION,
      ]);
      if (localState.selected.length) {
        actions.updateCubes([...localState.selected], {
          rotation: [...DEFAULT_ROTATION],
        });
      }
    },

    toggleSymmetry: (axis: keyof SymmetryAxes) => {
      localState.symmetry[axis] = !localState.symmetry[axis];
    },

    setUiMode: (uiMode: EditorUiMode) => {
      localState.uiMode = uiMode;
      if (uiMode === "lite") {
        localState.detailScale = 1;
        localState.selected = [];
        localState.selectedAssemblyId = null;
        localState.wireSourcePartId = null;
        if (localState.mode !== DRAW_MODE && localState.mode !== ERASE_MODE) {
          localState.mode = DRAW_MODE;
        }
      }
    },

    setExecutionMode: (
      executionMode: ExecutionMode,
      options?: { broadcast?: boolean }
    ) => {
      const running = executionMode !== "edit";
      if (sandbox) {
        sandbox.set("paused", !running);
        return;
      }
      localState.executionMode = executionMode;
      localState.playMode = running;
      if (executionMode === "test") {
        localState.selected = [];
        localState.selectedAssemblyId = null;
        localState.wireSourcePartId = null;
      }
      if (
        options?.broadcast !== false &&
        typeof sync.provider.awareness.setLocalStateField === "function"
      ) {
        sendRemoteSimAction(
          sync.provider.awareness as unknown as SimAwarenessLike,
          { type: "set_test_running", running }
        );
      }
    },

    setPlayMode: (playMode: boolean, options?: { broadcast?: boolean }) => {
      actions.setExecutionMode(playMode ? "test" : "edit", options);
    },

    togglePlayMode: () => {
      actions.setExecutionMode(
        localState.executionMode === "edit" ? "test" : "edit"
      );
    },

    setWorkspaceMode: (workspaceMode: WorkspaceMode) => {
      actions.dispatch({ type: "set_workspace_mode", mode: workspaceMode });
      localState.selected = [];
      localState.selectedAssemblyId = null;
      localState.wireSourcePartId = null;
      if (!sandbox) {
        localState.executionMode = "edit";
        localState.playMode = false;
      }
      if (workspaceMode === "sculpt" && localState.mode === WIRE_MODE) {
        actions.setMode(DRAW_MODE);
      }
    },

    resetPhysics: (options?: { broadcast?: boolean }) => {
      if (sandbox) {
        const reset = sandbox.get("reset");
        sandbox.set("reset", (typeof reset === "number" ? reset : 0) + 1);
        return;
      }
      localState.physicsResetSeq += 1;
      if (
        options?.broadcast !== false &&
        typeof sync.provider.awareness.setLocalStateField === "function"
      ) {
        sendRemoteSimAction(
          sync.provider.awareness as unknown as SimAwarenessLike,
          { type: "reset" }
        );
      }
    },

    setIsPhysicsHost: (isHost: boolean) => {
      if (localState.isPhysicsHost !== isHost) {
        localState.isPhysicsHost = isHost;
      }
    },

    setTurntableMode: (enabled: boolean) => {
      localState.turntableMode = enabled;
    },

    setEnvironment: (environment: EnvironmentId) => {
      localState.environment = environment;
      actions.dispatch({ type: "set_environment", environmentId: environment });
    },

    captureHeroCamera: () => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "capture_cover",
      };
    },

    setHeroCamera: (
      camera: { position: Position; target: Position } | null
    ) => {
      actions.dispatch({ type: "set_hero_camera", camera });
    },

    setWorldBounds: (bounds: WorldBounds) => {
      actions.dispatch({ type: "set_world_bounds", bounds });
    },

    recenterCamera: () => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "recenter",
      };
    },

    setCameraView: (view: CameraViewPreset) => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "view",
        view,
      };
    },

    orbitCameraYaw: (deltaYaw: number) => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "orbit_yaw",
        deltaYaw,
      };
    },

    focusCamera: (target: Position) => {
      localState.cameraAction = {
        seq: (localState.cameraAction?.seq ?? 0) + 1,
        type: "focus",
        target: [...target],
      };
    },

    setPosition: (position: Position | null) => {
      const prev = localState.position;
      if (
        prev === position ||
        (prev !== null &&
          position !== null &&
          prev[0] === position[0] &&
          prev[1] === position[1] &&
          prev[2] === position[2])
      ) {
        return;
      }
      localState.position = position;

      // Only broadcast cursor position over WebSocket when at least one other peer is in the room,
      // throttled to ~12.5Hz so solo editing sends 0 awareness frames and the DO hibernates immediately.
      const states =
        typeof sync.provider.awareness.getStates === "function"
          ? sync.provider.awareness.getStates()
          : null;
      if (states && states.size <= 1) return;

      const now = Date.now();
      if (
        position === null ||
        now - lastAwarenessPosSentAt >= AWARENESS_POSITION_THROTTLE_MS
      ) {
        lastAwarenessPosSentAt = now;
        sync.provider.awareness.setLocalStateField("position", position);
      }
    },

    setActiveLayer: (activeLayer: string) => {
      localState.activeLayer = activeLayer;
    },

    setUser: (data: { name: string }) => {
      sync.provider.awareness.setLocalStateField("name", data.name);
    },

    setMode: (mode: ToolMode) => {
      if (mode !== SELECT_MODE) {
        localState.selected = [];
        localState.selectedAssemblyId = null;
      }
      sync.provider.awareness.setLocalStateField("mode", mode);
      localState.mode = mode;
    },

    onBoxSelect: (box: THREE.Box3, append?: boolean) => {
      const bounds = box3ToBounds3(box);
      const mode = localState.mode;

      if (mode === DRAW_MODE) {
        actions.dispatch({
          type: "fill_box",
          bounds,
          color: localState.color,
          material: localState.material,
          kind: localState.partKind,
          rotation: [...localState.partRotation],
          layer: localState.activeLayer,
        });
      } else if (mode === SELECT_MODE) {
        const ids = getPartIdsInBounds(sharedState, bounds, {
          visibleOnly: true,
        });
        actions.selectCubes(ids, append);
      } else if (mode === ERASE_MODE) {
        actions.dispatch({ type: "erase_box", bounds });
      } else if (mode === COLOR_MODE) {
        actions.dispatch({
          type: "paint_box",
          bounds,
          color: localState.color,
          material: localState.material,
        });
      }
    },

    addLayer: (name?: string) => {
      actions.dispatch({ type: "add_layer", name });
    },

    updateLayer: (id: string, data: Partial<Layer>) => {
      actions.dispatch({ type: "update_layer", id, patch: data });
    },

    removeLayer: (id: string) => {
      actions.dispatch({ type: "remove_layer", id });
    },

    selectCubes: (ids: string[], append?: boolean) => {
      localState.selectedAssemblyId = null;
      localState.selected = append ? xor(localState.selected, ids) : ids;
    },

    undo: () => {
      if (sync.undoManager.undoStack.length) {
        sync.undoManager.undo();
        playUndoSound();
      }
    },
    redo: () => {
      if (sync.undoManager.redoStack.length) {
        sync.undoManager.redo();
        playPlaceSound(2);
      }
    },
  };

  return {
    id: model.id,
    drainLoosePartRequests: () => loosePartRequests.splice(0),
    ydoc: sync.ydoc,
    localState,
    sharedState,
    provider: sync.provider,
    undoManager: sync.undoManager,
    clientId: sync.clientId,
    actions,
    flush: sync.flush,
    destroy: () => {
      sandbox?.unobserve(syncSandboxTransport);
      if (typeof awarenessLike.off === "function") {
        awarenessLike.off("change", handleRoomSimAwareness);
      }
      sync.destroy();
    },
  };
};

export type EditorStore = ReturnType<typeof createStore>;
export type EditorActions = EditorStore["actions"];

import { type ReactNode, useEffect, useRef } from "react";
import { useGesture } from "@use-gesture/react";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Edges } from "@react-three/drei";
import {
  COLOR_MODE,
  coordKey,
  DEFAULT_PART_KIND,
  DRAW_MODE,
  ERASE_MODE,
  getAdjacentPosition,
  getAutoRotationForNormal,
  getBoundingBoxFromPoints,
  getFaceDirection,
  resolveSolid,
  rotateScale,
  snapPosition,
  snapPositionForScale,
  WIRE_MODE,
  type DetailScale,
  type Position,
  type QuarterTurn,
  type ResolvedSolid,
  type WorldBounds,
} from "@blocks/core";

import {
  useActions,
  useLocalState,
  useSharedState,
} from "@/stores/editor/useStore";
import type { CubeRenderItem } from "./Cubes";
import { quarterTurnToRadians } from "./parts/geometries";
import {
  clampCenterForScale,
  computeFlushFaceCenter,
  computeGroundPlacementCenter,
  computePullSteps,
  extentAlongNormal,
  projectRayOntoAxis,
  stepPositionAlongNormal,
} from "./sculptMath";
import { getTool } from "./tools/registry";
import type { ToolHit } from "./tools/types";

type R3FEvent = ThreeEvent<PointerEvent> | ThreeEvent<MouseEvent>;

interface BoxDragInfo {
  kind: "box";
  down?: Position | null;
  downHit?: ToolHit | null;
  start?: Position;
  end?: Position;
  box?: THREE.Box3;
}

interface StrokeDragInfo {
  kind: "stroke";
  plane: THREE.Plane;
  lockedNormal: Position;
  lockedOrigin: Position;
  lockedRotation?: QuarterTurn;
  worldSize: readonly [number, number, number];
  visitedKeys: Set<string>;
  visitedIds: Set<string>;
  strokeCount: number;
  lastPoint: THREE.Vector3;
}

interface PullDragInfo {
  kind: "pull";
  anchorPos: Position;
  anchorId: string;
  normal: Position;
  rotation?: QuarterTurn;
  stepSize: number;
  worldSize: readonly [number, number, number];
  initialT: number;
  currentSteps: number;
  addedIdsByStep: Map<number, string[]>;
  removedCount: number;
  hasMoved: boolean;
}

interface WireDragInfo {
  kind: "wire";
  sourcePartId: string;
}

type DragInfo = BoxDragInfo | StrokeDragInfo | PullDragInfo | WireDragInfo;

const tempNormal = new THREE.Vector3();
const tempWorldPos = new THREE.Vector3();
const tempWorldQuat = new THREE.Quaternion();
const tempEuler = new THREE.Euler();
const tempIntersect = new THREE.Vector3();
const tempRaycaster = new THREE.Raycaster();
const tempNdc = new THREE.Vector2();

const getDominantDirection = (
  normal: THREE.Vector3,
  rotation?: readonly [number, number, number],
  worldQuat?: THREE.Quaternion
): Position => {
  tempNormal.copy(normal);
  if (rotation) {
    const [rx, ry, rz] = quarterTurnToRadians(rotation);
    tempEuler.set(rx, ry, rz, "XYZ");
    tempNormal.applyEuler(tempEuler);
  }
  if (worldQuat) {
    tempNormal.applyQuaternion(worldQuat);
  }
  const ax = Math.abs(tempNormal.x);
  const ay = Math.abs(tempNormal.y);
  const az = Math.abs(tempNormal.z);
  if (ax >= ay && ax >= az) {
    return [tempNormal.x >= 0 ? 1 : -1, 0, 0];
  }
  if (ay >= ax && ay >= az) {
    return [0, tempNormal.y >= 0 ? 1 : -1, 0];
  }
  return [0, 0, tempNormal.z >= 0 ? 1 : -1];
};

const findAssemblyId = (object: THREE.Object3D | null): string | undefined => {
  let cur: THREE.Object3D | null = object;
  while (cur) {
    if (cur.name.startsWith("assembly:")) {
      return cur.name.slice("assembly:".length);
    }
    cur = cur.parent;
  }
  return undefined;
};

const activeBrushScale = (
  partScale: readonly [number, number, number] | null,
  detailScale: DetailScale
): [number, number, number] =>
  partScale
    ? [partScale[0], partScale[1], partScale[2]]
    : detailScale !== 1
      ? [detailScale, detailScale, detailScale]
      : [1, 1, 1];

/**
 * Auto-orient wins when it asks for a real turn. Identity means the shape
 * (bricks, panels, beams) keeps the user's partRotation.
 */
const placementRotation = (
  autoOrient: boolean,
  partKind: string,
  partRotation: readonly [number, number, number],
  normal?: readonly [number, number, number] | null
): QuarterTurn => {
  const user: QuarterTurn = [partRotation[0], partRotation[1], partRotation[2]];
  if (!autoOrient || !normal) return user;
  const auto = getAutoRotationForNormal(partKind, normal);
  if (auto[0] === 0 && auto[1] === 0 && auto[2] === 0) return user;
  return auto;
};

const worldSolidFromEvent = (evt: R3FEvent): ResolvedSolid | null => {
  if (evt.object.name !== "cube") return null;
  const cubes = evt.object.userData?.cubes as CubeRenderItem[] | undefined;
  const instanceIndex = evt.instanceId ?? evt.batchId;
  const cube =
    instanceIndex !== undefined ? cubes?.[instanceIndex] : undefined;
  const position: [number, number, number] = cube
    ? [cube.position[0], cube.position[1], cube.position[2]]
    : [evt.object.position.x, evt.object.position.y, evt.object.position.z];
  const scale = cube?.scale;
  const rotation: QuarterTurn = cube?.rotation
    ? [cube.rotation[0], cube.rotation[1], cube.rotation[2]]
    : [0, 0, 0];
  const kind = cube?.kind ?? DEFAULT_PART_KIND;
  const solid = resolveSolid(
    scale
      ? {
          position,
          kind,
          rotation,
          scale: [scale[0], scale[1], scale[2]],
        }
      : { position, kind, rotation }
  );

  evt.object.updateWorldMatrix(true, false);
  const e = evt.object.matrixWorld.elements;
  const hasParentTransform =
    e[12] !== 0 ||
    e[13] !== 0 ||
    e[14] !== 0 ||
    e[0] !== 1 ||
    e[5] !== 1 ||
    e[10] !== 1 ||
    e[1] !== 0 ||
    e[2] !== 0 ||
    e[4] !== 0 ||
    e[6] !== 0 ||
    e[8] !== 0 ||
    e[9] !== 0;
  if (!hasParentTransform) return solid;

  tempWorldPos
    .set(solid.center[0], solid.center[1], solid.center[2])
    .applyMatrix4(evt.object.matrixWorld);
  const hx = solid.halfExtents[0];
  const hy = solid.halfExtents[1];
  const hz = solid.halfExtents[2];
  const halfExtents: [number, number, number] = [
    Math.abs(e[0]) * hx + Math.abs(e[4]) * hy + Math.abs(e[8]) * hz,
    Math.abs(e[1]) * hx + Math.abs(e[5]) * hy + Math.abs(e[9]) * hz,
    Math.abs(e[2]) * hx + Math.abs(e[6]) * hy + Math.abs(e[10]) * hz,
  ];
  return {
    ...solid,
    center: [tempWorldPos.x, tempWorldPos.y, tempWorldPos.z],
    halfExtents,
    size: [halfExtents[0] * 2, halfExtents[1] * 2, halfExtents[2] * 2],
  };
};

const resolveHit = (
  evt: R3FEvent,
  hoverOut: boolean,
  bounds: WorldBounds,
  detailScale: DetailScale,
  autoOrient: boolean,
  partKind: string,
  workplaneY: number,
  partScale: readonly [number, number, number] | null,
  partRotation: readonly [number, number, number]
): ToolHit | null => {
  const brushScale = activeBrushScale(partScale, detailScale);

  if (evt.object.name === "ground" || evt.object.name === "workplane") {
    const supportLayer = evt.object.name === "workplane" ? workplaneY : 0;
    const normal: Position = [0, 1, 0];
    const rotation = placementRotation(
      autoOrient,
      partKind,
      partRotation,
      normal
    );
    const worldSize = rotateScale(brushScale, rotation);
    const center = clampCenterForScale(
      computeGroundPlacementCenter(
        [evt.point.x, evt.point.y, evt.point.z],
        supportLayer,
        worldSize
      ),
      worldSize,
      bounds
    );
    return {
      position: center,
      faceDirection: normal,
      autoRotation: autoOrient ? rotation : undefined,
      shiftKey: evt.shiftKey,
    };
  }

  if (
    evt.object.name === "cube" &&
    evt.faceIndex !== undefined &&
    evt.faceIndex !== null
  ) {
    const cubes = evt.object.userData?.cubes as CubeRenderItem[] | undefined;
    const instanceIndex = evt.instanceId ?? evt.batchId;
    const instancedCube =
      instanceIndex !== undefined ? cubes?.[instanceIndex] : undefined;

    const cubeId =
      instancedCube?.id ?? (evt.object.userData?.id as string | undefined);
    const localCubePos: Position = instancedCube
      ? [
          instancedCube.position[0],
          instancedCube.position[1],
          instancedCube.position[2],
        ]
      : [evt.object.position.x, evt.object.position.y, evt.object.position.z];

    // Transform local part coords into world space (critical in Live Sandbox where
    // parts render inside moving/positioned `sim_body:*` groups!)
    evt.object.updateWorldMatrix(true, false);
    const hasParentTransform =
      evt.object.matrixWorld.elements[12] !== 0 ||
      evt.object.matrixWorld.elements[13] !== 0 ||
      evt.object.matrixWorld.elements[14] !== 0 ||
      evt.object.matrixWorld.elements[0] !== 1 ||
      evt.object.matrixWorld.elements[5] !== 1 ||
      evt.object.matrixWorld.elements[10] !== 1;

    let cubePosition: Position = localCubePos;
    if (hasParentTransform) {
      tempWorldPos
        .set(localCubePos[0], localCubePos[1], localCubePos[2])
        .applyMatrix4(evt.object.matrixWorld);
      cubePosition = snapPosition(
        [tempWorldPos.x, tempWorldPos.y, tempWorldPos.z],
        bounds,
        detailScale
      );
      evt.object.getWorldQuaternion(tempWorldQuat);
    }

    const isPlainUnrotatedCube =
      !hasParentTransform &&
      (!instancedCube?.kind || instancedCube.kind === DEFAULT_PART_KIND) &&
      !instancedCube?.rotation;

    const faceDirection = isPlainUnrotatedCube
      ? getFaceDirection(evt.faceIndex)
      : evt.face?.normal
        ? getDominantDirection(
            evt.face.normal,
            instancedCube?.rotation,
            hasParentTransform ? tempWorldQuat : undefined
          )
        : getFaceDirection(evt.faceIndex);

    const rotation = placementRotation(
      autoOrient,
      partKind,
      partRotation,
      faceDirection
    );
    const worldSize = rotateScale(brushScale, rotation);

    let targetPos: Position | null;
    if (!hoverOut) {
      targetPos = cubePosition;
    } else if (faceDirection) {
      const hitSolid = worldSolidFromEvent(evt);
      if (hitSolid) {
        targetPos = clampCenterForScale(
          computeFlushFaceCenter(hitSolid, faceDirection, worldSize, [
            evt.point.x,
            evt.point.y,
            evt.point.z,
          ]),
          worldSize,
          bounds
        );
      } else if (detailScale < 1) {
        const half = detailScale * 0.5;
        targetPos = snapPosition(
          [
            evt.point.x + faceDirection[0] * half,
            evt.point.y + faceDirection[1] * half,
            evt.point.z + faceDirection[2] * half,
          ],
          bounds,
          detailScale
        );
      } else {
        targetPos = isPlainUnrotatedCube
          ? getAdjacentPosition(cubePosition, evt.faceIndex)
          : [
              cubePosition[0] + faceDirection[0],
              cubePosition[1] + faceDirection[1],
              cubePosition[2] + faceDirection[2],
            ];
      }
    } else {
      targetPos = null;
    }

    if (!targetPos) return null;

    const assemblyId = findAssemblyId(evt.object.parent);

    return {
      position: targetPos,
      cubeId,
      ...(assemblyId ? { assemblyId } : {}),
      cubePosition,
      faceDirection,
      autoRotation: autoOrient && faceDirection ? rotation : undefined,
      shiftKey: evt.shiftKey,
    };
  }

  const assemblyId = findAssemblyId(evt.object.parent);
  if (assemblyId) {
    const snapped = snapPosition(
      [evt.point.x, evt.point.y, evt.point.z],
      bounds,
      detailScale
    );
    return {
      position: snapped,
      assemblyId,
      shiftKey: evt.shiftKey,
    };
  }

  return null;
};

const getBoundingBox = (startPos: Position, endPos: Position) => {
  const bounds = getBoundingBoxFromPoints(startPos, endPos);
  return new THREE.Box3(
    new THREE.Vector3(...bounds.min),
    new THREE.Vector3(...bounds.max)
  );
};

export default function PointerControls({
  children,
}: {
  children: ReactNode;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}) {
  const actions = useActions();
  const {
    mode,
    detailScale,
    autoOrient,
    partKind,
    partScale,
    partRotation,
    buildDragStyle,
    workplaneY,
  } = useLocalState();
  const { bounds } = useSharedState();
  const tool = getTool(mode);
  const useBrushStroke =
    Boolean(tool.supportsStroke) && buildDragStyle === "brush";
  // In Sculpt (Potter's Wheel) Build mode, grabbing an existing block face does live Push/Pull extrude
  // while dragging on the ground or empty sky spins the Potter's Wheel cleanly.
  const useFacePull = mode === DRAW_MODE && buildDragStyle === "sculpt";
  const supportsActiveDrag =
    tool.supportsDrag && (!tool.supportsStroke || buildDragStyle !== "sculpt");

  const getHit = (evt: R3FEvent) =>
    resolveHit(
      evt,
      tool.hoverOut,
      bounds as never,
      detailScale,
      autoOrient,
      partKind,
      workplaneY,
      partScale,
      partRotation
    );

  const ref = useRef<THREE.Group>(null);
  const selectionRef = useRef<THREE.Mesh>(null);
  const dragInfo = useRef<DragInfo | null>(null);
  const activeTouchIds = useRef<Set<number>>(new Set());
  const multiTouchCooldownUntil = useRef<number>(0);
  const suppressClickUntil = useRef<number>(0);
  const defaultControls = useThree(
    (state) => state.controls as { enabled: boolean } | null
  );
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const pullCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      pullCleanupRef.current?.();
      pullCleanupRef.current = null;
    };
  }, []);

  const rayFromClientPoint = (clientX: number, clientY: number) => {
    const rect = gl.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    tempNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    tempRaycaster.setFromCamera(tempNdc, camera);
    return tempRaycaster.ray;
  };

  const positionAtPullStep = (
    pull: PullDragInfo,
    stepIndex: number
  ): Position =>
    clampCenterForScale(
      snapPositionForScale(
        stepPositionAlongNormal(
          pull.anchorPos,
          pull.normal,
          stepIndex,
          pull.stepSize
        ),
        pull.worldSize
      ),
      pull.worldSize,
      bounds as WorldBounds
    );

  const applyPullStepForRay = (pull: PullDragInfo, ray: THREE.Ray) => {
    const currentT = projectRayOntoAxis(
      pull.anchorPos,
      pull.normal,
      ray.origin,
      ray.direction
    );
    if (currentT === null) return;

    const targetSteps = computePullSteps(
      currentT,
      pull.initialT,
      pull.stepSize
    );
    if (targetSteps === pull.currentSteps) return;
    pull.hasMoved = true;

    // 1. Retracting previously extruded blocks when pulling back toward anchor
    if (targetSteps < pull.currentSteps && pull.currentSteps > 0) {
      const retractTo = Math.max(0, targetSteps);
      for (let s = pull.currentSteps; s > retractTo; s -= 1) {
        const ids = pull.addedIdsByStep.get(s);
        if (ids && ids.length > 0) {
          actions.removeCubes(ids, {
            captureUndo: false,
            pitchStep: s,
          });
        }
        pull.addedIdsByStep.delete(s);
      }
      pull.currentSteps = retractTo;
      const tipPos = positionAtPullStep(pull, retractTo);
      actions.setHoverFace(tipPos, pull.normal);
      actions.setPosition(positionAtPullStep(pull, retractTo + 1));
    }

    // 2. Pulling outward: extrude new blocks along face normal
    if (targetSteps > pull.currentSteps && targetSteps > 0) {
      const startStep = Math.max(1, pull.currentSteps + 1);
      for (let s = startStep; s <= targetSteps; s += 1) {
        const pos = positionAtPullStep(pull, s);
        const res = actions.addCubes([pos], pull.rotation, {
          captureUndo: false,
          pitchStep: s,
        });
        if (res.createdPartIds.length > 0) {
          pull.addedIdsByStep.set(s, res.createdPartIds);
        }
        actions.setPosition(pos);
        actions.setHoverFace(pos, pull.normal);
      }
      pull.currentSteps = targetSteps;
    }

    // 3. Pushing inward: carve anchor and blocks behind it along -normal
    if (targetSteps < pull.currentSteps && targetSteps < 0) {
      const startStep = Math.min(-1, pull.currentSteps - 1);
      for (let s = startStep; s >= targetSteps; s -= 1) {
        const carveIndex = s + 1;
        const pos = positionAtPullStep(pull, carveIndex);
        const id = s === -1 ? pull.anchorId : actions.getPartIdAt(pos);
        if (id) {
          const res = actions.removeCubes([id], {
            captureUndo: false,
            pitchStep: Math.abs(s),
          });
          if (res.changed) {
            pull.removedCount += 1;
          }
        }
        actions.setPosition(pos);
        actions.setHoverFace(null, null);
      }
      pull.currentSteps = targetSteps;
    }
  };

  const finishPull = () => {
    pullCleanupRef.current?.();
    pullCleanupRef.current = null;
    if (defaultControls) {
      defaultControls.enabled = true;
    }
    if (dragInfo.current?.kind === "pull") {
      const changed =
        dragInfo.current.addedIdsByStep.size > 0 ||
        dragInfo.current.removedCount > 0;
      if (dragInfo.current.hasMoved && changed) {
        actions.endStroke();
        suppressClickUntil.current = Date.now() + 180;
      }
      dragInfo.current = null;
    }
  };

  const startPullTracking = (
    pull: PullDragInfo,
    startClientX: number,
    startClientY: number
  ) => {
    pullCleanupRef.current?.();
    const DRAG_THRESHOLD_PX = 8;

    const handleMove = (e: PointerEvent) => {
      if (isMultiTouchActive()) {
        finishPull();
        return;
      }
      if (!pull.hasMoved) {
        const dist = Math.hypot(
          e.clientX - startClientX,
          e.clientY - startClientY
        );
        if (dist < DRAG_THRESHOLD_PX) return;
        pull.hasMoved = true;
      }
      const ray = rayFromClientPoint(e.clientX, e.clientY);
      if (ray) {
        applyPullStepForRay(pull, ray);
      }
    };

    const handleUp = () => {
      finishPull();
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    pullCleanupRef.current = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
  };

  const cancelActiveDrag = () => {
    pullCleanupRef.current?.();
    pullCleanupRef.current = null;
    if (
      dragInfo.current?.kind === "stroke" &&
      dragInfo.current.strokeCount > 0
    ) {
      actions.endStroke();
    } else if (
      dragInfo.current?.kind === "pull" &&
      (dragInfo.current.addedIdsByStep.size > 0 ||
        dragInfo.current.removedCount > 0)
    ) {
      actions.endStroke();
    }
    dragInfo.current = null;
    if (selectionRef.current) {
      selectionRef.current.visible = false;
    }
    if (defaultControls) {
      defaultControls.enabled = true;
    }
  };

  const isMultiTouchActive = () =>
    activeTouchIds.current.size > 1 ||
    Date.now() < multiTouchCooldownUntil.current;

  const bind = useGesture(
    {
      onPointerMove: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (isMultiTouchActive()) return;
        if (evt.object.type === "Object") return;
        if (dragInfo.current && dragInfo.current.kind !== "wire") return;
        evt.stopPropagation();

        const hit = getHit(evt);
        actions.setPosition(hit ? hit.position : null);
        actions.setHoverRotation(hit?.autoRotation ?? null);
        actions.setHoverFace(
          hit?.cubePosition ?? hit?.position ?? null,
          hit?.cubePosition ? hit.faceDirection ?? null : null
        );
      },
      onPointerOut: () => {
        if (!dragInfo.current) {
          actions.setPosition(null);
          actions.setHoverRotation(null);
          actions.setHoverFace(null, null);
        }
      },
      onPointerDown: ({ event }) => {
        const evt = event as unknown as ThreeEvent<PointerEvent>;
        // Allow right-click / middle-click to pass through to OrbitControls for pan/orbit
        if (evt.pointerType === "mouse" && evt.button !== 0) {
          return;
        }
        if (evt.pointerType === "touch") {
          activeTouchIds.current.add(evt.pointerId);
          if (activeTouchIds.current.size > 1) {
            multiTouchCooldownUntil.current = Date.now() + 280;
            cancelActiveDrag();
            return;
          }
        }
        evt.stopPropagation();

        // 1-Drag "When -> Do" Wiring on touch & mouse without pin-picker friction
        if (mode === WIRE_MODE && evt.object.name === "cube") {
          const hit = getHit(evt);
          if (hit?.cubeId) {
            if (defaultControls) {
              defaultControls.enabled = false;
            }
            dragInfo.current = {
              kind: "wire",
              sourcePartId: hit.cubeId,
            };
            actions.setWireSourcePart(hit.cubeId);
            actions.setHoverFace(hit.cubePosition ?? hit.position, hit.faceDirection ?? null);
          }
          return;
        }

        // Surface-aware Live Push/Pull on existing block faces in Sculpt mode
        if (useFacePull && evt.object.name === "cube") {
          const hit = getHit(evt);
          if (hit?.cubeId && hit.cubePosition && hit.faceDirection && evt.ray) {
            const grabbed = worldSolidFromEvent(evt);
            const anchorPos: Position = grabbed
              ? [grabbed.center[0], grabbed.center[1], grabbed.center[2]]
              : hit.cubePosition;
            const worldSize =
              grabbed?.size ?? activeBrushScale(partScale, detailScale);
            const stepSize = extentAlongNormal(worldSize, hit.faceDirection);
            const initialT = projectRayOntoAxis(
              anchorPos,
              hit.faceDirection,
              evt.ray.origin,
              evt.ray.direction
            );
            if (initialT !== null) {
              if (defaultControls) {
                defaultControls.enabled = false;
              }
              const pull: PullDragInfo = {
                kind: "pull",
                anchorPos,
                anchorId: hit.cubeId,
                normal: hit.faceDirection,
                rotation: hit.autoRotation,
                stepSize,
                worldSize,
                initialT,
                currentSteps: 0,
                addedIdsByStep: new Map(),
                removedCount: 0,
                hasMoved: false,
              };
              dragInfo.current = pull;
              startPullTracking(
                pull,
                evt.nativeEvent.clientX,
                evt.nativeEvent.clientY
              );
            }
          }
          return;
        }

        if (!supportsActiveDrag) return;
        const hit = getHit(evt);
        dragInfo.current = {
          kind: "box",
          down: hit?.position ?? null,
          downHit: hit,
        };
      },
      onPointerUp: ({ event }) => {
        const evt = event as unknown as ThreeEvent<PointerEvent>;
        if (evt.pointerType === "touch") {
          activeTouchIds.current.delete(evt.pointerId);
          if (activeTouchIds.current.size > 0) {
            multiTouchCooldownUntil.current = Date.now() + 280;
          }
        }
        // Complete 1-drag "When -> Do" wire connection when releasing on a different part
        if (dragInfo.current?.kind === "wire") {
          const sourceId = dragInfo.current.sourcePartId;
          dragInfo.current = null;
          if (defaultControls) {
            defaultControls.enabled = true;
          }
          const hit = getHit(evt);
          if (hit?.cubeId && hit.cubeId !== sourceId) {
            actions.connectWirePart(hit.cubeId);
            suppressClickUntil.current = Date.now() + 180;
          }
          return;
        }

        // If the user simply tapped a cube face without dragging, release OrbitControls so click places cleanly
        if (dragInfo.current?.kind === "pull" && !dragInfo.current.hasMoved) {
          dragInfo.current = null;
          if (defaultControls) {
            defaultControls.enabled = true;
          }
        }
      },
      onClick: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (isMultiTouchActive() || Date.now() < suppressClickUntil.current) {
          return;
        }
        if (evt.object.type === "Object") return;
        if (evt.delta > 10) return; // camera pan
        evt.stopPropagation();

        const hit = getHit(evt);
        if (!hit) return;

        // Alt+Click snaps the Workplane elevation directly to the clicked part's height
        if (evt.altKey && hit.cubePosition) {
          actions.setWorkplaneY(hit.cubePosition[1]);
          return;
        }

        tool.onClick(actions, hit);
      },
      onDoubleClick: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (isMultiTouchActive()) return;
        const hit = getHit(evt);
        if (hit?.cubePosition) {
          evt.stopPropagation();
          actions.focusCamera(hit.cubePosition);
        }
      },
      onDragStart: ({ event }) => {
        if (isMultiTouchActive()) return;
        const evt = event as unknown as ThreeEvent<PointerEvent>;
        if (evt.pointerType === "mouse" && evt.buttons !== 1) return;

        // Live Push/Pull on an existing cube face in Sculpt mode
        if (dragInfo.current?.kind === "pull") {
          dragInfo.current.hasMoved = true;
          return;
        }

        if (!supportsActiveDrag) return;

        const initialHit =
          (dragInfo.current?.kind === "box" ? dragInfo.current.downHit : null) ??
          getHit(evt);
        if (!initialHit) return;

        if (defaultControls) {
          defaultControls.enabled = false;
        }

        // Continuous Plane-Locked 3D Brush Stroke
        if (useBrushStroke) {
          const normal: Position = initialHit.faceDirection ?? [0, 1, 0];
          const origin: Position = initialHit.position;
          const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
            new THREE.Vector3(normal[0], normal[1], normal[2]),
            new THREE.Vector3(origin[0], origin[1], origin[2])
          );
          const visitedKeys = new Set<string>();
          const visitedIds = new Set<string>();
          let strokeCount = 0;

          if (mode === DRAW_MODE) {
            visitedKeys.add(coordKey(origin));
            const res = actions.addCubes([origin], initialHit.autoRotation, {
              captureUndo: false,
              pitchStep: 0,
            });
            if (res.changed) strokeCount = 1;
          } else if (mode === COLOR_MODE && initialHit.cubeId) {
            visitedIds.add(initialHit.cubeId);
            const res = actions.updateCubesColor([initialHit.cubeId], {
              captureUndo: false,
              pitchStep: 0,
            });
            if (res.changed) strokeCount = 1;
          } else if (mode === ERASE_MODE && initialHit.cubeId) {
            visitedIds.add(initialHit.cubeId);
            const res = actions.removeCubes([initialHit.cubeId], {
              captureUndo: false,
              pitchStep: 0,
            });
            if (res.changed) strokeCount = 1;
          }

          const strokeRotation: QuarterTurn = initialHit.autoRotation ?? [
            partRotation[0],
            partRotation[1],
            partRotation[2],
          ];
          dragInfo.current = {
            kind: "stroke",
            plane,
            lockedNormal: normal,
            lockedOrigin: origin,
            lockedRotation: initialHit.autoRotation,
            worldSize: rotateScale(
              activeBrushScale(partScale, detailScale),
              strokeRotation
            ),
            visitedKeys,
            visitedIds,
            strokeCount,
            lastPoint: new THREE.Vector3(...origin),
          };
          actions.setPosition(origin);
          return;
        }

        // Bounding-Box Drag (Select / Box Fill / Sphere)
        dragInfo.current = {
          kind: "box",
          start: initialHit.position,
        };
        if (selectionRef.current) {
          selectionRef.current.visible = true;
        }
      },
      onDrag: ({ event }) => {
        if (isMultiTouchActive()) {
          cancelActiveDrag();
          return;
        }
        if (!dragInfo.current) return;
        // Pull and wire drags are handled separately
        if (dragInfo.current.kind === "pull" || dragInfo.current.kind === "wire") return;
        const evt = event as unknown as R3FEvent;

        if (!supportsActiveDrag) return;

        if (dragInfo.current.kind === "stroke") {
          const stroke = dragInfo.current;

          if (mode === DRAW_MODE) {
            // Intersect pointer ray directly with the locked placement plane
            const ray = evt.ray;
            if (
              !ray ||
              Math.abs(ray.direction.dot(stroke.plane.normal)) < 0.08
            ) {
              return;
            }
            if (!ray.intersectPlane(stroke.plane, tempIntersect)) {
              return;
            }
            // Guard against wild horizon projections
            if (tempIntersect.distanceTo(stroke.lastPoint) > 28) {
              return;
            }

            const snapped = clampCenterForScale(
              snapPositionForScale(
                [tempIntersect.x, tempIntersect.y, tempIntersect.z],
                stroke.worldSize
              ),
              stroke.worldSize,
              bounds as WorldBounds
            );
            // Pin the locked normal axis so the stroke never drifts off-plane
            if (stroke.lockedNormal[0] !== 0) {
              snapped[0] = stroke.lockedOrigin[0];
            }
            if (stroke.lockedNormal[1] !== 0) {
              snapped[1] = stroke.lockedOrigin[1];
            }
            if (stroke.lockedNormal[2] !== 0) {
              snapped[2] = stroke.lockedOrigin[2];
            }

            actions.setPosition(snapped);
            const key = coordKey(snapped);
            if (!stroke.visitedKeys.has(key)) {
              stroke.visitedKeys.add(key);
              stroke.lastPoint.set(snapped[0], snapped[1], snapped[2]);
              const res = actions.addCubes([snapped], stroke.lockedRotation, {
                captureUndo: false,
                pitchStep: stroke.strokeCount,
              });
              if (res.changed) {
                stroke.strokeCount += 1;
              }
            }
            return;
          }

          // Paint / Erase continuous brush swipe across cubes
          const hit = getHit(evt);
          actions.setPosition(hit ? hit.position : null);
          if (!hit?.cubeId || stroke.visitedIds.has(hit.cubeId)) return;

          stroke.visitedIds.add(hit.cubeId);
          if (mode === COLOR_MODE) {
            const res = actions.updateCubesColor([hit.cubeId], {
              captureUndo: false,
              pitchStep: stroke.strokeCount,
            });
            if (res.changed) stroke.strokeCount += 1;
          } else if (mode === ERASE_MODE) {
            const res = actions.removeCubes([hit.cubeId], {
              captureUndo: false,
              pitchStep: stroke.strokeCount,
            });
            if (res.changed) stroke.strokeCount += 1;
          }
          return;
        }

        // Bounding-Box Drag
        if (!dragInfo.current.start) return;
        if (evt.intersections.length < 2) {
          actions.setPosition(null);
          return;
        }
        const hit = getHit(evt);
        actions.setPosition(hit ? hit.position : null);
        if (!hit) return;

        const bbox = getBoundingBox(dragInfo.current.start, hit.position);
        dragInfo.current.end = hit.position;
        dragInfo.current.box = bbox.clone();

        const size = bbox.max.clone().sub(bbox.min);
        if (selectionRef.current) {
          selectionRef.current.position.copy(
            bbox.min.clone().add(size.clone().multiplyScalar(0.5))
          );
          selectionRef.current.scale.copy(size);
        }
      },
      onDragEnd: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (defaultControls) {
          defaultControls.enabled = true;
        }

        if (dragInfo.current?.kind === "pull") {
          finishPull();
          return;
        }

        if (dragInfo.current?.kind === "wire") {
          return;
        }

        if (dragInfo.current?.kind === "stroke") {
          if (dragInfo.current.strokeCount > 0) {
            actions.endStroke();
            suppressClickUntil.current = Date.now() + 180;
          }
          dragInfo.current = null;
          return;
        }

        if (
          !supportsActiveDrag ||
          !dragInfo.current?.start ||
          !dragInfo.current?.end ||
          !dragInfo.current?.box
        ) {
          dragInfo.current = null;
          if (selectionRef.current) {
            selectionRef.current.visible = false;
          }
          return;
        }

        if (selectionRef.current) {
          selectionRef.current.visible = false;
        }

        tool.onDragEnd?.(actions, {
          start: dragInfo.current.start,
          end: dragInfo.current.end,
          box: dragInfo.current.box,
          shiftKey: evt.shiftKey,
        });
        suppressClickUntil.current = Date.now() + 180;

        dragInfo.current = null;
        actions.setPosition(null);
      },
    },
    { drag: { filterTaps: true } }
  );

  return (
    <>
      {/* Keep mesh out of group so raycaster doesn't pick it up */}
      <mesh ref={selectionRef} visible={false}>
        <meshBasicMaterial color="#333" opacity={0.1} transparent={true} />
        <boxGeometry />
        <Edges visible={true} scale={1} threshold={15}>
          <meshBasicMaterial transparent color="#333" side={THREE.DoubleSide} />
        </Edges>
      </mesh>
      <group
        ref={ref}
        {...(bind() as Record<string, unknown>)}
        onContextMenu={(evt: ThreeEvent<MouseEvent>) => {
          evt.nativeEvent.preventDefault();
          if (isMultiTouchActive() || evt.delta > 8) return;
          if (mode !== DRAW_MODE) return;
          const hit = getHit(evt);
          if (hit?.assemblyId) {
            evt.stopPropagation();
            actions.removeAssembly(hit.assemblyId);
          } else if (hit?.cubeId) {
            evt.stopPropagation();
            actions.removeCubes([hit.cubeId]);
          }
        }}
      >
        {children}
      </group>
    </>
  );
}

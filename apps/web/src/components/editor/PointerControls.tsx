import { type ReactNode, useRef } from "react";
import { useGesture } from "@use-gesture/react";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Edges } from "@react-three/drei";
import {
  DEFAULT_PART_KIND,
  getAdjacentPosition,
  getAutoRotationForNormal,
  getBoundingBoxFromPoints,
  getFaceDirection,
  snapPosition,
  type DetailScale,
  type Position,
  type WorldBounds,
} from "@blocks/core";

import { snap } from "@/lib/utils";
import {
  useActions,
  useLocalState,
  useSharedState,
} from "@/stores/editor/useStore";
import type { CubeRenderItem } from "./Cubes";
import { quarterTurnToRadians } from "./parts/geometries";
import { getTool } from "./tools/registry";
import type { ToolHit } from "./tools/types";

type R3FEvent = ThreeEvent<PointerEvent> | ThreeEvent<MouseEvent>;

interface DragInfo {
  down?: Position | null;
  start?: Position;
  end?: Position;
  box?: THREE.Box3;
}

const tempNormal = new THREE.Vector3();
const tempEuler = new THREE.Euler();

const getDominantDirection = (
  normal: THREE.Vector3,
  rotation?: readonly [number, number, number]
): Position => {
  tempNormal.copy(normal);
  if (rotation) {
    const [rx, ry, rz] = quarterTurnToRadians(rotation);
    tempEuler.set(rx, ry, rz, "XYZ");
    tempNormal.applyEuler(tempEuler);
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

const resolveHit = (
  evt: R3FEvent,
  hoverOut: boolean,
  bounds: WorldBounds,
  detailScale: DetailScale,
  autoOrient: boolean,
  partKind: string
): ToolHit | null => {
  if (evt.object.name === "ground") {
    const snapped = snap(evt.point, bounds, detailScale);
    return {
      position: [snapped.x, snapped.y, snapped.z],
      faceDirection: [0, 1, 0],
      autoRotation: autoOrient
        ? getAutoRotationForNormal(partKind, [0, 1, 0])
        : undefined,
      shiftKey: evt.shiftKey,
    };
  }

  if (
    evt.object.name === "cube" &&
    evt.faceIndex !== undefined &&
    evt.faceIndex !== null
  ) {
    const cubes = evt.object.userData?.cubes as CubeRenderItem[] | undefined;
    const instancedCube =
      evt.instanceId !== undefined ? cubes?.[evt.instanceId] : undefined;

    const cubeId =
      instancedCube?.id ?? (evt.object.userData?.id as string | undefined);
    const cubePosition: Position = instancedCube
      ? [
          instancedCube.position[0],
          instancedCube.position[1],
          instancedCube.position[2],
        ]
      : [evt.object.position.x, evt.object.position.y, evt.object.position.z];

    const isPlainUnrotatedCube =
      (!instancedCube?.kind || instancedCube.kind === DEFAULT_PART_KIND) &&
      !instancedCube?.rotation;

    const faceDirection = isPlainUnrotatedCube
      ? getFaceDirection(evt.faceIndex)
      : evt.face?.normal
        ? getDominantDirection(evt.face.normal, instancedCube?.rotation)
        : getFaceDirection(evt.faceIndex);

    let targetPos: Position | null;
    if (!hoverOut) {
      targetPos = cubePosition;
    } else if (detailScale < 1 && faceDirection) {
      // Sub-grid detail placement snaps flush against the exact hit surface point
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
        : faceDirection
          ? [
              cubePosition[0] + faceDirection[0],
              cubePosition[1] + faceDirection[1],
              cubePosition[2] + faceDirection[2],
            ]
          : null;
    }

    if (!targetPos) return null;

    return {
      position: targetPos,
      cubeId,
      cubePosition,
      faceDirection,
      autoRotation:
        autoOrient && faceDirection
          ? getAutoRotationForNormal(partKind, faceDirection)
          : undefined,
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
  const { mode, detailScale, autoOrient, partKind } = useLocalState();
  const { bounds } = useSharedState();
  const tool = getTool(mode);

  const getHit = (evt: R3FEvent) =>
    resolveHit(evt, tool.hoverOut, bounds as never, detailScale, autoOrient, partKind);

  const ref = useRef<THREE.Group>(null);
  const selectionRef = useRef<THREE.Mesh>(null);
  const dragInfo = useRef<DragInfo | null>(null);
  const activeTouchIds = useRef<Set<number>>(new Set());
  const multiTouchCooldownUntil = useRef<number>(0);
  const defaultControls = useThree(
    (state) => state.controls as { enabled: boolean } | null
  );

  const cancelActiveDrag = () => {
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
        if (evt.object.type === "Object" || dragInfo.current) return;
        evt.stopPropagation();

        const hit = getHit(evt);
        actions.setPosition(hit ? hit.position : null);
        actions.setHoverRotation(hit?.autoRotation ?? null);
      },
      onPointerOut: () => {
        actions.setPosition(null);
        actions.setHoverRotation(null);
      },
      onPointerDown: ({ event }) => {
        const evt = event as unknown as ThreeEvent<PointerEvent>;
        if (evt.pointerType === "touch") {
          activeTouchIds.current.add(evt.pointerId);
          if (activeTouchIds.current.size > 1) {
            multiTouchCooldownUntil.current = Date.now() + 280;
            cancelActiveDrag();
            return;
          }
        }
        evt.stopPropagation();
        const hit = getHit(evt);
        dragInfo.current = { down: hit?.position ?? null };
      },
      onPointerUp: ({ event }) => {
        const evt = event as unknown as ThreeEvent<PointerEvent>;
        if (evt.pointerType === "touch") {
          activeTouchIds.current.delete(evt.pointerId);
          if (activeTouchIds.current.size > 0) {
            multiTouchCooldownUntil.current = Date.now() + 280;
          }
        }
      },
      onClick: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (isMultiTouchActive()) return;
        if (evt.object.type === "Object") return;
        if (evt.delta > 10) return; // camera pan
        evt.stopPropagation();

        const hit = getHit(evt);
        if (hit) {
          tool.onClick(actions, hit);
        }
      },
      onDragStart: ({ event }) => {
        if (!tool.supportsDrag || isMultiTouchActive()) return;
        const evt = event as unknown as R3FEvent;
        if (defaultControls) {
          defaultControls.enabled = false;
        }
        const pos =
          dragInfo.current?.down ?? getHit(evt)?.position;
        if (!pos) return;

        dragInfo.current = { start: pos };
        if (selectionRef.current) {
          selectionRef.current.visible = true;
        }
      },
      onDrag: ({ event }) => {
        if (isMultiTouchActive()) {
          cancelActiveDrag();
          return;
        }
        if (!tool.supportsDrag || !dragInfo.current?.start) return;
        const evt = event as unknown as R3FEvent;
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
        if (
          !tool.supportsDrag ||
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
      <group ref={ref} {...(bind() as Record<string, unknown>)}>
        {children}
      </group>
    </>
  );
}

import { type ReactNode, useRef } from "react";
import { useGesture } from "@use-gesture/react";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Edges } from "@react-three/drei";
import {
  getAdjacentPosition,
  getBoundingBoxFromPoints,
  getFaceDirection,
  type Position,
} from "@blocks/core";

import { snap } from "@/lib/utils";
import { useActions, useLocalState } from "@/stores/editor/useStore";
import type { CubeRenderItem } from "./Cubes";
import { getTool } from "./tools/registry";
import type { ToolHit } from "./tools/types";

type R3FEvent = ThreeEvent<PointerEvent> | ThreeEvent<MouseEvent>;

interface DragInfo {
  down?: Position | null;
  start?: Position;
  end?: Position;
  box?: THREE.Box3;
}

const resolveHit = (evt: R3FEvent, hoverOut: boolean): ToolHit | null => {
  if (evt.object.name === "ground") {
    const snapped = snap(evt.point);
    return {
      position: [snapped.x, snapped.y, snapped.z],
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

    const faceDirection = getFaceDirection(evt.faceIndex);
    const targetPos = hoverOut
      ? getAdjacentPosition(cubePosition, evt.faceIndex)
      : cubePosition;

    if (!targetPos) return null;

    return {
      position: targetPos,
      cubeId,
      cubePosition,
      faceDirection,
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
  const { mode } = useLocalState();
  const tool = getTool(mode);

  const ref = useRef<THREE.Group>(null);
  const selectionRef = useRef<THREE.Mesh>(null);
  const dragInfo = useRef<DragInfo | null>(null);
  const defaultControls = useThree(
    (state) => state.controls as { enabled: boolean } | null
  );

  const bind = useGesture(
    {
      onPointerMove: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (evt.object.type === "Object" || dragInfo.current) return;
        evt.stopPropagation();

        const hit = resolveHit(evt, tool.hoverOut);
        actions.setPosition(hit ? hit.position : null);
      },
      onPointerOut: () => {
        actions.setPosition(null);
      },
      onPointerDown: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        evt.stopPropagation();
        const hit = resolveHit(evt, tool.hoverOut);
        dragInfo.current = { down: hit?.position ?? null };
      },
      onClick: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (evt.object.type === "Object") return;
        if (evt.delta > 10) return; // camera pan
        evt.stopPropagation();

        const hit = resolveHit(evt, tool.hoverOut);
        if (hit) {
          tool.onClick(actions, hit);
        }
      },
      onDragStart: ({ event }) => {
        if (!tool.supportsDrag) return;
        const evt = event as unknown as R3FEvent;
        if (defaultControls) {
          defaultControls.enabled = false;
        }
        const pos =
          dragInfo.current?.down ?? resolveHit(evt, tool.hoverOut)?.position;
        if (!pos) return;

        dragInfo.current = { start: pos };
        if (selectionRef.current) {
          selectionRef.current.visible = true;
        }
      },
      onDrag: ({ event }) => {
        if (!tool.supportsDrag || !dragInfo.current?.start) return;
        const evt = event as unknown as R3FEvent;
        if (evt.intersections.length < 2) {
          actions.setPosition(null);
          return;
        }
        const hit = resolveHit(evt, tool.hoverOut);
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

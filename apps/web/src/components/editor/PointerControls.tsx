import { type ReactNode, useRef } from "react";
import { useGesture } from "@use-gesture/react";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Edges } from "@react-three/drei";
import {
  COLOR_MODE,
  DRAW_MODE,
  ERASE_MODE,
  getAdjacentPosition,
  getBoundingBoxFromPoints,
  SELECT_MODE,
  type ToolMode,
} from "@blocks/core";

import { snap } from "@/lib/utils";
import { useActions, useLocalState } from "@/stores/editor/useStore";

type R3FEvent = ThreeEvent<PointerEvent> | ThreeEvent<MouseEvent>;

interface DragInfo {
  down?: THREE.Vector3 | null;
  start?: THREE.Vector3;
  end?: THREE.Vector3;
  box?: THREE.Box3;
}

const getPosition = (evt: R3FEvent, out = true): THREE.Vector3 | null => {
  if (evt.object.name === "ground") {
    return snap(evt.point);
  }

  if (
    evt.object.name === "cube" &&
    evt.faceIndex !== undefined &&
    evt.faceIndex !== null
  ) {
    const pos = evt.object.position.clone();
    if (out) {
      const adjacent = getAdjacentPosition(
        [pos.x, pos.y, pos.z],
        evt.faceIndex
      );
      return adjacent ? new THREE.Vector3(...adjacent) : null;
    }
    return pos;
  }

  return null;
};

const getBoundingBox = (startPos: THREE.Vector3, endPos: THREE.Vector3) => {
  const bounds = getBoundingBoxFromPoints(
    [startPos.x, startPos.y, startPos.z],
    [endPos.x, endPos.y, endPos.z]
  );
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
  const {
    setPosition,
    addCubes,
    removeCubes,
    updateCubesColor,
    selectCubes,
    onBoxSelect,
  } = useActions();
  const { mode } = useLocalState();

  const ref = useRef<THREE.Group>(null);
  const selectionRef = useRef<THREE.Mesh>(null);
  const dragInfo = useRef<DragInfo | null>(null);
  const defaultControls = useThree(
    (state) => state.controls as { enabled: boolean } | null
  );

  const clickActions: Record<ToolMode, (event: R3FEvent) => void> = {
    [SELECT_MODE]: (event) => {
      const id = event.object.userData?.id as string | undefined;
      selectCubes(id ? [id] : [], event.shiftKey);
    },
    [DRAW_MODE]: (event) => {
      const pos = getPosition(event);
      if (!pos) return;
      addCubes([pos.toArray()]);
    },
    [ERASE_MODE]: (event) => {
      const id = event.object.userData?.id as string | undefined;
      if (event.object.name === "cube" && id) {
        removeCubes([id]);
      }
    },
    [COLOR_MODE]: (event) => {
      const id = event.object.userData?.id as string | undefined;
      if (event.object.name === "cube" && id) {
        updateCubesColor([id]);
      }
    },
  };

  const bind = useGesture(
    {
      onPointerMove: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (evt.object.type === "Object" || dragInfo.current) return;
        evt.stopPropagation();

        const pos = getPosition(evt, mode === DRAW_MODE);
        setPosition(pos ? pos.toArray() : null);
      },
      onPointerOut: () => {
        setPosition(null);
      },
      onPointerDown: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        evt.stopPropagation();
        const pos = getPosition(evt, mode === DRAW_MODE);
        dragInfo.current = { down: pos };
      },
      onClick: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (evt.object.type === "Object") return;
        if (evt.delta > 10) return; // assume this was a camera pan
        evt.stopPropagation();

        clickActions[mode]?.(evt);
      },
      onDragStart: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (defaultControls) {
          defaultControls.enabled = false;
        }
        // use pointer down position, the start drag position may be off due to "filterTaps"
        const pos =
          dragInfo.current?.down || getPosition(evt, mode === DRAW_MODE);
        if (!pos) return;

        dragInfo.current = { start: pos };
        if (selectionRef.current) {
          selectionRef.current.visible = true;
        }
      },
      onDrag: ({ event }) => {
        const evt = event as unknown as R3FEvent;
        if (!dragInfo.current?.start) return;
        if (evt.intersections.length < 2) {
          // not hovering on anything, first intersection is the start
          setPosition(null);
          return;
        }
        const pos = getPosition(evt, mode === DRAW_MODE);
        setPosition(pos ? pos.toArray() : null);
        if (!pos) return;

        const bbox = getBoundingBox(dragInfo.current.start, pos);
        dragInfo.current.end = pos;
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
        if (!dragInfo.current?.box) {
          dragInfo.current = null;
          return;
        }

        if (selectionRef.current) {
          selectionRef.current.visible = false;
        }
        onBoxSelect(dragInfo.current.box, evt.shiftKey);
        dragInfo.current = null;
        setPosition(null);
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

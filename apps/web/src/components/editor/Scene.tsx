import { useEffect, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewcube } from "@react-three/drei";
import { type OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";

import Cubes from "./Cubes";
import Background from "./Background";
import UserIndication from "./UserIndication";
import KeyboardEvents from "./KeyboardEvents";
import PointerControls from "./PointerControls";
import SelectedCubes from "./SelectedCubes";
import PlaySimulation from "./PlaySimulation";
import { SIZE } from "@/lib/utils";
import { useLocalState, useSharedState } from "@/stores/editor/useStore";

const DEFAULT_TARGET = new THREE.Vector3(SIZE / 2, SIZE / 2, SIZE / 2);

export default function Scene() {
  const [drag, setDrag] = useState(false);
  const { playMode } = useLocalState();
  const sharedState = useSharedState();

  const dragProps = {
    onDragStart: () => setDrag(true),
    onDragEnd: () => setDrag(false),
  };

  return (
    <Canvas
      data-testid="scene"
      shadows
      className="touch-none select-none"
      gl={{ alpha: false }}
      camera={{ fov: 45, position: [SIZE * 2, SIZE * 1.5, SIZE * 2] }}
    >
      <color attach="background" args={["white"]} />
      {!playMode && <KeyboardEvents />}

      <Lights />

      {!playMode && <UserIndication />}
      {!playMode && <SelectedCubes />}

      {playMode ? (
        <>
          <group position={[-0.5, -0.5, -0.5]}>
            <Background />
          </group>
          <PlaySimulation sceneState={sharedState as never} />
        </>
      ) : (
        <PointerControls {...dragProps}>
          <group position={[-0.5, -0.5, -0.5]}>
            <Background />
          </group>
          <Cubes />
        </PointerControls>
      )}

      <Orbit drag={drag} />
    </Canvas>
  );
}

const Orbit = ({ drag }: { drag: boolean }) => {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const { turntableMode, cameraAction } = useLocalState();

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !cameraAction) return;

    const target = DEFAULT_TARGET.clone();
    const dist = SIZE * 2.4;

    if (cameraAction.type === "recenter") {
      controls.target.copy(target);
      camera.position.set(SIZE * 2, SIZE * 1.5, SIZE * 2);
      controls.update();
      return;
    }

    if (cameraAction.type === "view" && cameraAction.view) {
      controls.target.copy(target);
      if (cameraAction.view === "front") {
        camera.position.set(target.x, target.y, target.z + dist);
      } else if (cameraAction.view === "side") {
        camera.position.set(target.x + dist, target.y, target.z);
      } else if (cameraAction.view === "top") {
        camera.position.set(target.x, target.y + dist, target.z + 0.01);
      } else {
        camera.position.set(SIZE * 2, SIZE * 1.5, SIZE * 2);
      }
      controls.update();
      return;
    }

    if (
      cameraAction.type === "orbit_yaw" &&
      typeof cameraAction.deltaYaw === "number"
    ) {
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), cameraAction.deltaYaw);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    }
  }, [camera, cameraAction]);

  return (
    <>
      <OrbitControls
        enabled={!drag}
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        target={[SIZE / 2, SIZE / 2, SIZE / 2]}
        minDistance={8}
        maxDistance={100}
        minPolarAngle={turntableMode ? 0.16 : 0}
        maxPolarAngle={turntableMode ? Math.PI / 2 - 0.05 : Math.PI}
        touches={{
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        }}
      />

      <GizmoHelper
        alignment="bottom-right"
        margin={[64, 64]}
        onTarget={() => controlsRef?.current?.target || new THREE.Vector3()}
        onUpdate={() => controlsRef.current?.update()}
      >
        <GizmoViewcube
          color="rgba(255, 255, 255, 0.85)"
          strokeColor="#cbd5e1"
          textColor="#334155"
        />
      </GizmoHelper>
    </>
  );
};

const Lights = () => {
  return (
    <>
      <ambientLight intensity={Math.PI * 0.35} />
      <pointLight
        castShadow
        decay={0}
        intensity={Math.PI * 0.8}
        position={[200, 200, 0]}
      />
    </>
  );
};

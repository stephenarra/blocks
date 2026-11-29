import { useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewcube } from "@react-three/drei";
import { type OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { Vector3 } from "three";

import Cubes from "./Cubes";
import Background from "./Background";
import UserIndication from "./UserIndication";
import KeyboardEvents from "./KeyboardEvents";
import PointerControls from "./PointerControls";
import SelectedCubes from "./SelectedCubes";
import { SIZE } from "@/lib/utils";

export default function Scene() {
  const [drag, setDrag] = useState(false);

  const dragProps = {
    onDragStart: () => setDrag(true),
    onDragEnd: () => setDrag(false),
  };

  return (
    <Canvas
      data-testid="scene"
      shadows
      gl={{ alpha: false }}
      camera={{ fov: 45, position: [SIZE * 2, SIZE * 1.5, SIZE * 2] }}
    >
      <color attach="background" args={["white"]} />
      <KeyboardEvents />

      <Lights />

      <UserIndication />
      <SelectedCubes />

      <PointerControls {...dragProps}>
        <group position={[-0.5, -0.5, -0.5]}>
          <Background />
        </group>
        <Cubes />
      </PointerControls>

      <Orbit drag={drag} />
    </Canvas>
  );
}

const Orbit = ({ drag }: { drag: boolean }) => {
  const controlsRef = useRef<OrbitControlsImpl>(null);

  return (
    <>
      <OrbitControls
        enabled={!drag}
        ref={controlsRef}
        makeDefault
        target={[SIZE / 2, SIZE / 2, SIZE / 2]}
        minDistance={10}
        maxDistance={100}
      />

      <GizmoHelper
        alignment="bottom-right"
        margin={[80, 80]}
        onTarget={() => controlsRef?.current?.target || new Vector3()}
        onUpdate={() => controlsRef.current?.update()}
      >
        <GizmoViewcube
          color="rgba(255, 255, 255, 0.2)"
          strokeColor="#ccc"
          textColor="#333"
        />
      </GizmoHelper>
    </>
  );
};

const Lights = () => {
  return (
    <>
      <ambientLight intensity={Math.PI * 0.3} />
      <pointLight
        castShadow
        decay={0}
        intensity={Math.PI * 0.8}
        position={[200, 200, 0]}
      />
    </>
  );
};

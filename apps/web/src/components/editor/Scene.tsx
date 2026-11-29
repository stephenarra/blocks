import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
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
import { PerfSampler } from "./PerfHud";
import { getEnvironmentPreset } from "./environments";
import { getTool } from "./tools/registry";
import { useLocalState, useSharedState } from "@/stores/editor/useStore";

const DEFAULT_TARGET = new THREE.Vector3(0, 2, 0);
const DEFAULT_CAMERA_POS: [number, number, number] = [18, 15, 18];

export default function Scene() {
  const [drag, setDrag] = useState(false);
  const { playMode, environment, showPerfHud } = useLocalState();
  const sharedState = useSharedState();
  const env = getEnvironmentPreset(environment);

  const dragProps = {
    onDragStart: () => setDrag(true),
    onDragEnd: () => setDrag(false),
  };

  return (
    <Canvas
      data-testid="scene"
      shadows="percentage"
      className="touch-none select-none"
      gl={{ alpha: false, antialias: true }}
      camera={{ fov: 45, position: DEFAULT_CAMERA_POS, near: 0.2, far: 300 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <color attach="background" args={[env.background]} />
      <fog attach="fog" args={[env.fogColor, env.fogNear, env.fogFar]} />
      {!playMode && <KeyboardEvents />}

      <Lights environmentId={environment} />

      {!playMode && <UserIndication />}
      {!playMode && <SelectedCubes />}

      {playMode ? (
        <>
          <Background />
          <PlaySimulation sceneState={sharedState as never} />
        </>
      ) : (
        <PointerControls {...dragProps}>
          <Background />
          <Cubes />
        </PointerControls>
      )}

      <Orbit drag={drag} />
      {showPerfHud && <PerfSampler />}
    </Canvas>
  );
}

const Orbit = ({ drag }: { drag: boolean }) => {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const focusGoalRef = useRef<THREE.Vector3 | null>(null);
  const { camera } = useThree();
  const { turntableMode, cameraAction, mode, buildDragStyle, playMode } =
    useLocalState();
  const activeTool = getTool(mode);
  // Only reserve left-mouse drag for drawing in explicit 2D Slice (brush) or Box modes.
  // In default Sculpt (Potter's Wheel) mode, left-drag always spins smoothly around the model.
  const leftDragDraws =
    !playMode &&
    activeTool.supportsDrag &&
    (!activeTool.supportsStroke || buildDragStyle !== "sculpt");

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    const goal = focusGoalRef.current;
    if (!controls || !goal) return;

    const alpha = 1 - Math.exp(-Math.min(delta, 0.1) * 12);
    const prevTarget = controls.target.clone();
    controls.target.lerp(goal, alpha);
    // Keep camera's relative offset while smoothly gliding focus to the target block
    camera.position.add(controls.target.clone().sub(prevTarget));
    controls.update();

    if (controls.target.distanceToSquared(goal) < 0.0025) {
      controls.target.copy(goal);
      focusGoalRef.current = null;
      controls.update();
    }
  });

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !cameraAction) return;

    const target = DEFAULT_TARGET.clone();
    const dist = 26;

    if (cameraAction.type === "focus" && cameraAction.target) {
      focusGoalRef.current = new THREE.Vector3(
        cameraAction.target[0],
        cameraAction.target[1],
        cameraAction.target[2]
      );
      return;
    }

    focusGoalRef.current = null;

    if (cameraAction.type === "recenter") {
      controls.target.copy(target);
      camera.position.set(...DEFAULT_CAMERA_POS);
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
        camera.position.set(...DEFAULT_CAMERA_POS);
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
        target={[DEFAULT_TARGET.x, DEFAULT_TARGET.y, DEFAULT_TARGET.z]}
        minDistance={6}
        maxDistance={120}
        minPolarAngle={turntableMode ? 0.14 : 0}
        maxPolarAngle={turntableMode ? Math.PI / 2 - 0.04 : Math.PI}
        touches={{
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        }}
        mouseButtons={
          leftDragDraws
            ? {
                LEFT: undefined,
                MIDDLE: THREE.MOUSE.DOLLY,
                RIGHT: THREE.MOUSE.ROTATE,
              }
            : {
                LEFT: THREE.MOUSE.ROTATE,
                MIDDLE: THREE.MOUSE.DOLLY,
                RIGHT: THREE.MOUSE.PAN,
              }
        }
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

const Lights = ({ environmentId }: { environmentId: string }) => {
  const env = getEnvironmentPreset(environmentId);
  return (
    <>
      <hemisphereLight
        args={[env.hemiSky, env.hemiGround, env.hemiIntensity]}
      />
      <directionalLight
        castShadow
        color={env.keyColor}
        intensity={env.keyIntensity}
        position={env.keyPosition}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-camera-left={-36}
        shadow-camera-right={36}
        shadow-camera-top={36}
        shadow-camera-bottom={-36}
        shadow-camera-near={2}
        shadow-camera-far={120}
      />
      <directionalLight
        color={env.rimColor}
        intensity={env.rimIntensity}
        position={[-22, 18, -24]}
      />
    </>
  );
};

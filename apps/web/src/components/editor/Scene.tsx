import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewcube, PerformanceMonitor } from "@react-three/drei";
import { type OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { isVisualSensorPartKind, WIRE_MODE } from "@blocks/core";


import Cubes from "./Cubes";
import Background from "./Background";
import EnvironmentFieldVisuals from "./EnvironmentFieldVisuals";
import UserIndication from "./UserIndication";
import KeyboardEvents from "./KeyboardEvents";
import PointerControls from "./PointerControls";
import SelectedCubes from "./SelectedCubes";
import SensorVolumes, { type SensorVisualEntry } from "./SensorVolumes";
import PlaySimulation from "./PlaySimulation";
import Wires from "./Wires";
import { PerfSampler } from "./PerfHud";
import { getEnvironmentLightRig, getEnvironmentPreset } from "./environments";
import { PostStack } from "./PostStack";
import {
  qualityOverrideFromSearch,
  resolveRenderQuality,
} from "./renderQuality";
import { getTool } from "./tools/registry";
import {
  useActions,
  useLocalState,
  useSharedState,
} from "@/stores/editor/useStore";

const DEFAULT_TARGET = new THREE.Vector3(0, 2, 0);
const DEFAULT_CAMERA_POS: [number, number, number] = [18, 15, 18];

export default function Scene() {
  const [drag, setDrag] = useState(false);
  const [quality, setQuality] = useState(1);
  const { executionMode, environment, showPerfHud } = useLocalState();
  const sharedState = useSharedState();
  const activeEnvironmentId = sharedState.environmentId ?? environment;
  const env = getEnvironmentPreset(activeEnvironmentId);
  const isEditing = executionMode !== "test";
  const search = typeof window === "undefined" ? "" : window.location.search;
  const qualityOverride = qualityOverrideFromSearch(search);
  const batchOneChunk =
    showPerfHud &&
    isEditing &&
    new URLSearchParams(search).get("perfBatch") === "1";
  const { adaptive, dpr, shadowSize, bloom } = resolveRenderQuality(
    typeof window === "undefined" ? 1 : window.devicePixelRatio,
    qualityOverride,
    quality
  );

  const dragProps = {
    onDragStart: () => setDrag(true),
    onDragEnd: () => setDrag(false),
  };

  return (
    <Canvas
      data-testid="scene"
      shadows="percentage"
      dpr={dpr}
      className="touch-none select-none"
      gl={{
        alpha: false,
        antialias: true,
        toneMapping: bloom ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
      }}
      camera={{ fov: 45, position: DEFAULT_CAMERA_POS, near: 0.2, far: 300 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <color attach="background" args={[env.background]} />
      <fog attach="fog" args={[env.fogColor, env.fogNear, env.fogFar]} />
      <KeyboardEvents />

      <Lights environmentId={activeEnvironmentId} shadowSize={shadowSize} />
      {adaptive && (
        <PerformanceMonitor
          factor={1}
          step={0.2}
          iterations={4}
          bounds={(refreshrate) => (refreshrate > 100 ? [50, 90] : [40, 55])}
          onChange={({ factor }) => setQuality(factor)}
        />
      )}

      <UserIndication />
      {isEditing && <SelectedCubes />}

      {executionMode === "test" ? (
        <>
          <Background />
          <PlaySimulation sceneState={sharedState as never} />
        </>
      ) : executionMode === "live" ? (
        <PointerControls {...dragProps}>
          <Background />
          <PlaySimulation sceneState={sharedState as never} liveSync />
        </PointerControls>
      ) : (
        <PointerControls {...dragProps}>
          <Background />
          <EnvironmentFieldVisuals field={sharedState.environmentField as never} />
          <Cubes batchOneChunk={batchOneChunk} />
          <EditSensorVolumes />
          <Wires />
        </PointerControls>
      )}

      <Orbit drag={drag} />
      <PostStack enabled={bloom} />
      {showPerfHud && <PerfSampler />}
    </Canvas>
  );
}

const EditSensorVolumes = () => {
  const { parts, layers } = useSharedState();
  const { selected, hoverCubePosition, mode } = useLocalState();

  const entries = useMemo<SensorVisualEntry[]>(() => {
    const selectedSet = new Set(selected);
    const list: SensorVisualEntry[] = [];
    for (const [id, part] of Object.entries(parts)) {
      if (!isVisualSensorPartKind(part.kind)) continue;
      if (!layers[part.layer]?.visible) continue;
      const isHovered =
        Boolean(hoverCubePosition) &&
        part.position[0] === hoverCubePosition![0] &&
        part.position[1] === hoverCubePosition![1] &&
        part.position[2] === hoverCubePosition![2];
      if (mode === WIRE_MODE || selectedSet.has(id) || isHovered) {
        list.push({ id, part: part as never });
      }
    }
    return list;
  }, [parts, layers, selected, hoverCubePosition, mode]);

  return <SensorVolumes sensors={entries} playMode={false} />;
};

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
};

const tempForward = new THREE.Vector3();
const tempRight = new THREE.Vector3();
const tempMove = new THREE.Vector3();
const UP_AXIS = new THREE.Vector3(0, 1, 0);

const Orbit = ({ drag }: { drag: boolean }) => {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const focusGoalRef = useRef<THREE.Vector3 | null>(null);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const [spacePan, setSpacePan] = useState(false);
  const { camera } = useThree();
  const { turntableMode, cameraAction, mode, buildDragStyle } =
    useLocalState();
  const { setHeroCamera } = useActions();
  const sharedState = useSharedState();
  const appliedInitialHeroRef = useRef(false);

  // Restore saved Hero Camera once on initial load if present
  useEffect(() => {
    if (appliedInitialHeroRef.current) return;
    const hero = sharedState.heroCamera;
    const controls = controlsRef.current;
    if (!hero || !controls) return;
    appliedInitialHeroRef.current = true;
    camera.position.set(hero.position[0], hero.position[1], hero.position[2]);
    controls.target.set(hero.target[0], hero.target[1], hero.target[2]);
    controls.update();
  }, [camera, sharedState.heroCamera]);
  const activeTool = getTool(mode);
  // Only reserve left-mouse drag for drawing in explicit 2D Slice (brush) or Box modes.
  // In default Sculpt (Potter's Wheel) mode, left-drag always spins smoothly around the model.
  const leftDragDraws =
    !spacePan &&
    activeTool.supportsDrag &&
    (!activeTool.supportsStroke || buildDragStyle !== "sculpt");

  // Track Arrow keys for smooth floor-plane camera gliding & Spacebar for temporary pan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.code === "Space") {
        e.preventDefault();
        setSpacePan(true);
        return;
      }
      if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "Shift"
      ) {
        heldKeysRef.current.add(e.key);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setSpacePan(false);
      }
      heldKeysRef.current.delete(e.key);
    };
    const onBlur = () => {
      heldKeysRef.current.clear();
      setSpacePan(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const clampedDelta = Math.min(delta, 0.1);

    // Smooth floor-plane camera glide via Arrow keys (hold Shift for 2.5x speed)
    const keys = heldKeysRef.current;
    const moveForward =
      (keys.has("ArrowUp") ? 1 : 0) - (keys.has("ArrowDown") ? 1 : 0);
    const moveRight =
      (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
    if (moveForward !== 0 || moveRight !== 0) {
      focusGoalRef.current = null;
      camera.getWorldDirection(tempForward);
      tempForward.y = 0;
      if (tempForward.lengthSq() < 0.0001) {
        tempForward.set(0, 0, -1);
      } else {
        tempForward.normalize();
      }
      tempRight.crossVectors(tempForward, UP_AXIS).normalize();
      const speed = (keys.has("Shift") ? 30 : 14) * clampedDelta;
      tempMove
        .set(0, 0, 0)
        .addScaledVector(tempForward, moveForward * speed)
        .addScaledVector(tempRight, moveRight * speed);
      camera.position.add(tempMove);
      controls.target.add(tempMove);
      controls.update();
    }

    const goal = focusGoalRef.current;
    if (!goal) return;

    const alpha = 1 - Math.exp(-clampedDelta * 12);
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

    if (cameraAction.type === "capture_cover") {
      const round2 = (n: number) => Math.round(n * 100) / 100;
      setHeroCamera({
        position: [
          round2(camera.position.x),
          round2(camera.position.y),
          round2(camera.position.z),
        ],
        target: [
          round2(controls.target.x),
          round2(controls.target.y),
          round2(controls.target.z),
        ],
      });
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
  }, [camera, cameraAction, setHeroCamera]);

  return (
    <>
      <OrbitControls
        enabled={!drag}
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        screenSpacePanning={false}
        panSpeed={1.15}
        target={[DEFAULT_TARGET.x, DEFAULT_TARGET.y, DEFAULT_TARGET.z]}
        minDistance={2}
        maxDistance={140}
        minPolarAngle={turntableMode ? 0.14 : 0}
        maxPolarAngle={turntableMode ? Math.PI / 2 - 0.04 : Math.PI}
        touches={{
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        }}
        mouseButtons={
          spacePan
            ? {
                LEFT: THREE.MOUSE.PAN,
                MIDDLE: THREE.MOUSE.PAN,
                RIGHT: THREE.MOUSE.ROTATE,
              }
            : leftDragDraws
              ? {
                  LEFT: undefined,
                  MIDDLE: THREE.MOUSE.PAN,
                  RIGHT: THREE.MOUSE.ROTATE,
                }
              : {
                  LEFT: THREE.MOUSE.ROTATE,
                  MIDDLE: THREE.MOUSE.PAN,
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

const Lights = ({ environmentId, shadowSize }: { environmentId: string; shadowSize: number }) => {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const shadow = lightRef.current?.shadow;
    if (!shadow) return;
    // Three retains the old shadow target until it is disposed.
    return () => {
      shadow.map?.dispose();
      shadow.map = null;
    };
  }, [shadowSize]);
  const rig = getEnvironmentLightRig(environmentId);
  return (
    <>
      <hemisphereLight args={[rig.hemiSky, rig.hemiGround, rig.hemiIntensity]} />
      <directionalLight
        ref={lightRef}
        castShadow
        color={rig.keyColor}
        intensity={rig.keyIntensity}
        position={rig.keyPosition}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-bias={-0.0004}
        shadow-camera-left={-36}
        shadow-camera-right={36}
        shadow-camera-top={36}
        shadow-camera-bottom={-36}
        shadow-camera-near={2}
        shadow-camera-far={120}
      />
      <directionalLight
        color={rig.rimColor}
        intensity={rig.rimIntensity}
        position={rig.rimPosition}
      />
    </>
  );
};

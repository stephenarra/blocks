import { buildingPose } from "./doorsteps";
import type { VillageField } from "./villageField";
import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { type OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { gridToWorldXZ, type VillageBuilding } from "@blocks/core";
import * as THREE from "three";

export type VillageCameraCommand =
  | { id: number; type: "focus_cell"; gx: number; gz: number }
  | { id: number; type: "rotate_step"; deltaRadians: number }
  | { id: number; type: "reset" };

export interface VillageCameraProps {
  isDrawingRef: MutableRefObject<boolean>;
  cameraCommand?: VillageCameraCommand | null;
  storySubject?: VillageBuilding;
  field: VillageField;
  worldWidth?: number;
  worldHeight?: number;
}

const LOOK_TARGET: [number, number, number] = [0, 0.36, .4];
const DEFAULT_POSITION = new THREE.Vector3(0, 31.5, 38.5);
const TARGET_LIMIT = 8.5;
const KEY_PAN_SPEED = 3.35;
const KEY_YAW_SPEED = 1.35;
const MOTION_SEC = 0.35;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const scratchOffset = new THREE.Vector3();

const MOUSE_BUTTONS = {
  LEFT: THREE.MOUSE.ROTATE,
  MIDDLE: THREE.MOUSE.PAN,
  RIGHT: THREE.MOUSE.PAN,
};

const TOUCH_MAP = {
  ONE: THREE.TOUCH.ROTATE,
  TWO: THREE.TOUCH.DOLLY_PAN,
};

const PAN_CODES = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

const YAW_CODES = new Set(["KeyQ", "KeyE"]);

const smoothstep01 = (value: number): number => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

interface CameraMotion {
  kind: "focus" | "yaw" | "reset";
  elapsed: number;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromOffset: THREE.Vector3;
  fromPosition: THREE.Vector3;
  toPosition: THREE.Vector3;
  yawDelta: number;
}

const createMotion = (
  command: VillageCameraCommand,
  controls: OrbitControlsImpl,
  camera: THREE.Camera,
  worldWidth?: number,
  worldHeight?: number
): CameraMotion => {
  const fromTarget = controls.target.clone();
  const fromPosition = camera.position.clone();
  const fromOffset = fromPosition.clone().sub(fromTarget);
  if (command.type === "focus_cell") {
    const [wx, wz] = gridToWorldXZ(command.gx, command.gz, worldWidth, worldHeight);
    return {
      kind: "focus",
      elapsed: 0,
      fromTarget,
      toTarget: new THREE.Vector3(wx, LOOK_TARGET[1], wz),
      fromOffset,
      fromPosition,
      toPosition: fromPosition.clone(),
      yawDelta: 0,
    };
  }
  if (command.type === "rotate_step") {
    return {
      kind: "yaw",
      elapsed: 0,
      fromTarget,
      toTarget: fromTarget.clone(),
      fromOffset,
      fromPosition,
      toPosition: fromPosition.clone(),
      yawDelta: command.deltaRadians,
    };
  }
  return {
    kind: "reset",
    elapsed: 0,
    fromTarget,
    toTarget: new THREE.Vector3(LOOK_TARGET[0], LOOK_TARGET[1], LOOK_TARGET[2]),
    fromOffset,
    fromPosition,
    toPosition: DEFAULT_POSITION.clone(),
    yawDelta: 0,
  };
};

const advanceMotion = (
  motion: CameraMotion,
  dt: number,
  controls: OrbitControlsImpl,
  camera: THREE.Camera
): boolean => {
  motion.elapsed += dt;
  const u = smoothstep01(motion.elapsed / MOTION_SEC);
  if (motion.kind === "focus") {
    controls.target.lerpVectors(motion.fromTarget, motion.toTarget, u);
    camera.position.copy(controls.target).add(motion.fromOffset);
  } else if (motion.kind === "yaw") {
    scratchOffset.copy(motion.fromOffset).applyAxisAngle(Y_AXIS, motion.yawDelta * u);
    camera.position.copy(controls.target).add(scratchOffset);
  } else {
    controls.target.lerpVectors(motion.fromTarget, motion.toTarget, u);
    camera.position.lerpVectors(motion.fromPosition, motion.toPosition, u);
  }
  return u >= 1;
};

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
};

const primeCamera = (camera: THREE.Camera) => {
  if (!(camera instanceof THREE.PerspectiveCamera)) return;
  camera.fov = 13.2;
  camera.position.copy(DEFAULT_POSITION);
  camera.up.set(0, 1, 0);
  camera.lookAt(LOOK_TARGET[0], LOOK_TARGET[1], LOOK_TARGET[2]);
  camera.updateProjectionMatrix();
};

const clampTarget = (controls: OrbitControlsImpl, camera: THREE.Camera) => {
  const target = controls.target;
  const nextX = THREE.MathUtils.clamp(target.x, -TARGET_LIMIT, TARGET_LIMIT);
  const nextZ = THREE.MathUtils.clamp(target.z, -TARGET_LIMIT, TARGET_LIMIT);
  const dx = nextX - target.x;
  const dz = nextZ - target.z;
  if (dx === 0 && dz === 0) return;
  target.x = nextX;
  target.z = nextZ;
  camera.position.x += dx;
  camera.position.z += dz;
};

/**
 * Bounded diorama orbit. While a brush stroke is down, the island stays
 * put. Otherwise left-drag and one-finger drags orbit, right-drag,
 * Shift+left, and two-finger drags pan, and Q/E yaw around the target.
 */
export function VillageCamera({
  isDrawingRef,
  cameraCommand = null,
  storySubject, field,
  worldWidth,
  worldHeight,
}: VillageCameraProps) {
  const camera = useThree((state) => state.camera);
  const aspect=useThree(state=>state.size.width/state.size.height);
  const gl = useThree((state) => state.gl);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const primedRef = useRef(false);
  const keysRef = useRef(new Set<string>());
  const activeTouchesRef = useRef(0);
  const dragRef = useRef(false);
  const motionRef = useRef<CameraMotion | null>(null);
  const appliedCommandIdRef = useRef<number | null>(null);
  const commandRef = useRef(cameraCommand);
  commandRef.current = cameraCommand;
  const worldSizeRef = useRef({ width: worldWidth, height: worldHeight });
  worldSizeRef.current.width = worldWidth;
  worldSizeRef.current.height = worldHeight;
  const panScratch = useRef({
    forward: new THREE.Vector3(),
    right: new THREE.Vector3(),
    pan: new THREE.Vector3(),
  });

  if (!primedRef.current) {
    primedRef.current = true;
    primeCamera(camera);
  }

  useLayoutEffect(() => {
    primeCamera(camera);
    const controls = controlsRef.current;
    if (!controls) return;
    controls.target.set(LOOK_TARGET[0], LOOK_TARGET[1], LOOK_TARGET[2]);
    controls.mouseButtons.LEFT = MOUSE_BUTTONS.LEFT;
    controls.mouseButtons.MIDDLE = MOUSE_BUTTONS.MIDDLE;
    controls.mouseButtons.RIGHT = MOUSE_BUTTONS.RIGHT;
    controls.touches.ONE = TOUCH_MAP.ONE;
    controls.touches.TWO = TOUCH_MAP.TWO;
    controls.update();
    const onStart = () => {
      dragRef.current = true;
      motionRef.current = null;
    };
    const onEnd = () => {
      dragRef.current = false;
    };
    controls.addEventListener("start", onStart);
    controls.addEventListener("end", onEnd);
    return () => {
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("end", onEnd);
    };
  }, [camera]);

  const pose = storySubject && buildingPose(storySubject);
  const ground = pose ? field.sampleHeight(pose.x,pose.z) : 0;
  const {x, z, yaw, scale} = pose ?? {x:0,z:0,yaw:0,scale:1};
  const reading = !!storySubject;
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !(camera instanceof THREE.PerspectiveCamera)) return;
    if (!reading) {
      camera.fov = 2*Math.atan(Math.max(Math.tan(13.2*Math.PI/360),6.9/(49.25*aspect)))*180/Math.PI;
      camera.updateProjectionMatrix();
      return;
    }
    motionRef.current = null;
    keysRef.current.clear();
    const before = camera.position.clone();
    const target = controls.target.clone();
    const local = (right:number, up:number, front:number) => new THREE.Vector3(right,up,front)
      .multiplyScalar(scale).applyAxisAngle(Y_AXIS,yaw).add(new THREE.Vector3(x,ground-.03,z));
    controls.minDistance = 1.4;
    controls.maxDistance = Math.max(8, scale * 4.2 / aspect);
    controls.maxPolarAngle = 1.51;
    camera.fov = 36;
    camera.updateProjectionMatrix();
    const wide = aspect > 1.15;
    const distance = Math.max(4.5, 3.95/aspect);
    controls.target.copy(local(wide ? 1.22 : .08,.79,.13));
    camera.position.copy(local(-1.65,1.49,distance));
    controls.update();
    return () => {
      controls.minDistance = 8;
      controls.maxDistance = 65;
      controls.maxPolarAngle = 1.24;
      controls.target.copy(target);
      camera.position.copy(before);
      controls.update();
    };
  },[camera,aspect,reading,x,z,yaw,scale,ground]);

  useEffect(() => {
    const keys = keysRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (!PAN_CODES.has(event.code) && !YAW_CODES.has(event.code)) return;
      keys.add(event.code);
      if (event.code.startsWith("Arrow")) event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      keys.delete(event.code);
    };
    const onBlur = () => {
      keys.clear();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      keys.clear();
    };
  }, []);

  useEffect(() => {
    const element = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let previousAngle: number | null = null;
    const offset = new THREE.Vector3();

    const angleOf = (): number | null => {
      if (pointers.size < 2) return null;
      const points = Array.from(pointers.values());
      const a = points[0];
      const b = points[1];
      if (!a || !b) return null;
      return Math.atan2(b.y - a.y, b.x - a.x);
    };

    const noteTouches = () => {
      activeTouchesRef.current = pointers.size;
      const controls = controlsRef.current;
      if (controls && pointers.size >= 2) controls.enabled = true;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      noteTouches();
      previousAngle = angleOf();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const controls = controlsRef.current;
      const drawingAlone = isDrawingRef.current && pointers.size < 2;
      if (!controls || drawingAlone || !controls.enabled) {
        previousAngle = angleOf();
        return;
      }
      const angle = angleOf();
      if (angle === null || previousAngle === null) {
        previousAngle = angle;
        return;
      }
      let delta = angle - previousAngle;
      if (delta > Math.PI) delta -= Math.PI * 2;
      if (delta < -Math.PI) delta += Math.PI * 2;
      previousAngle = angle;
      if (Math.abs(delta) < 0.001 || Math.abs(delta) > 1.2) return;
      offset.copy(camera.position).sub(controls.target);
      offset.applyAxisAngle(Y_AXIS, delta);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };
    const onPointerEnd = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      noteTouches();
      previousAngle = angleOf();
    };

    const syncEnabled = () => {
      const controls = controlsRef.current;
      if (!controls) return;
      controls.enabled = activeTouchesRef.current >= 2 || !isDrawingRef.current;
    };
    element.addEventListener("pointerdown", onPointerDown, true);
    element.addEventListener("pointermove", onPointerMove);
    element.addEventListener("pointerup", onPointerEnd);
    element.addEventListener("pointercancel", onPointerEnd);
    element.ownerDocument.addEventListener("pointermove", syncEnabled, true);
    return () => {
      activeTouchesRef.current = 0;
      element.removeEventListener("pointerdown", onPointerDown, true);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerup", onPointerEnd);
      element.removeEventListener("pointercancel", onPointerEnd);
      element.ownerDocument.removeEventListener("pointermove", syncEnabled, true);
    };
  }, [camera, gl, isDrawingRef]);

  useFrame(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.enabled = activeTouchesRef.current >= 2 || !isDrawingRef.current;
  }, -3);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const dt = Math.min(0.05, delta);
    const keys = keysRef.current;
    const keysActive = !isDrawingRef.current && keys.size > 0;
    if (keysActive) motionRef.current = null;
    const command = commandRef.current;
    if (
      command &&
      command.id !== appliedCommandIdRef.current &&
      !dragRef.current &&
      !keysActive
    ) {
      appliedCommandIdRef.current = command.id;
      motionRef.current = createMotion(
        command,
        controls,
        camera,
        worldSizeRef.current.width,
        worldSizeRef.current.height
      );
    }
    let moved = false;
    const motion = motionRef.current;
    if (motion && !dragRef.current) {
      const done = advanceMotion(motion, dt, controls, camera);
      if (done) motionRef.current = null;
      moved = true;
    }
    if (keysActive) {
      const { forward, right, pan } = panScratch.current;
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
      forward.normalize();
      right.crossVectors(forward, Y_AXIS).normalize();
      let along = 0;
      let across = 0;
      let yaw = 0;
      if (keys.has("KeyW") || keys.has("ArrowUp")) along += 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) along -= 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) across += 1;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) across -= 1;
      if (keys.has("KeyQ")) yaw += 1;
      if (keys.has("KeyE")) yaw -= 1;
      pan.set(0, 0, 0);
      pan.addScaledVector(forward, along);
      pan.addScaledVector(right, across);
      if (pan.lengthSq() > 0) {
        pan.normalize().multiplyScalar(KEY_PAN_SPEED * dt);
        controls.target.add(pan);
        camera.position.add(pan);
      }
      if (yaw !== 0) {
        scratchOffset.copy(camera.position).sub(controls.target);
        scratchOffset.applyAxisAngle(Y_AXIS, yaw * KEY_YAW_SPEED * dt);
        camera.position.copy(controls.target).add(scratchOffset);
      }
      moved = true;
    }
    clampTarget(controls, camera);
    if (moved) controls.update();
  }, -2);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enableRotate
      enablePan
      enableZoom
      screenSpacePanning={false}
      minPolarAngle={0.42}
      maxPolarAngle={1.24}
      minDistance={8}
      maxDistance={65}
      target={LOOK_TARGET}
      mouseButtons={MOUSE_BUTTONS}
      touches={TOUCH_MAP}
    />
  );
}

import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { type OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";

export interface VillageCameraProps {
  isDrawingRef: MutableRefObject<boolean>;
}

const LOOK_TARGET: [number, number, number] = [0, 0.3, 0];
const TARGET_LIMIT = 8.5;
const KEY_PAN_SPEED = 3.35;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

const MOUSE_BUTTONS = {
  LEFT: undefined as unknown as THREE.MOUSE,
  MIDDLE: THREE.MOUSE.PAN,
  RIGHT: THREE.MOUSE.ROTATE,
};

const TOUCH_MAP = {
  ONE: undefined as unknown as THREE.TOUCH,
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

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
};

const primeCamera = (camera: THREE.Camera) => {
  if (!(camera instanceof THREE.PerspectiveCamera)) return;
  camera.fov = 38;
  camera.position.set(11, 12.5, 13);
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
 * Bounded diorama orbit. Left-drag and one-finger drags stay with the
 * build tools; right-drag orbits, middle-drag (and shift+right) pans,
 * and a two-finger twist yaws around the island.
 */
export function VillageCamera({ isDrawingRef }: VillageCameraProps) {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const primedRef = useRef(false);
  const keysRef = useRef(new Set<string>());
  const activeTouchesRef = useRef(0);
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
  }, [camera]);

  useEffect(() => {
    const keys = keysRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (!PAN_CODES.has(event.code)) return;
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

    element.addEventListener("pointerdown", onPointerDown, true);
    element.addEventListener("pointermove", onPointerMove);
    element.addEventListener("pointerup", onPointerEnd);
    element.addEventListener("pointercancel", onPointerEnd);
    return () => {
      activeTouchesRef.current = 0;
      element.removeEventListener("pointerdown", onPointerDown, true);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerup", onPointerEnd);
      element.removeEventListener("pointercancel", onPointerEnd);
    };
  }, [camera, gl, isDrawingRef]);

  useFrame(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.enabled = activeTouchesRef.current >= 2 || !isDrawingRef.current;
  }, 1);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const dt = Math.min(0.05, delta);
    if (!isDrawingRef.current && keysRef.current.size > 0) {
      const { forward, right, pan } = panScratch.current;
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
      forward.normalize();
      right.crossVectors(forward, Y_AXIS).normalize();
      let along = 0;
      let across = 0;
      const keys = keysRef.current;
      if (keys.has("KeyW") || keys.has("ArrowUp")) along += 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) along -= 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) across += 1;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) across -= 1;
      pan.set(0, 0, 0);
      pan.addScaledVector(forward, along);
      pan.addScaledVector(right, across);
      if (pan.lengthSq() > 0) {
        pan.normalize().multiplyScalar(KEY_PAN_SPEED * dt);
        controls.target.add(pan);
        camera.position.add(pan);
      }
    }
    clampTarget(controls, camera);
    if (keysRef.current.size > 0) controls.update();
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
      minDistance={6.5}
      maxDistance={29}
      target={LOOK_TARGET}
      mouseButtons={MOUSE_BUTTONS}
      touches={TOUCH_MAP}
    />
  );
}

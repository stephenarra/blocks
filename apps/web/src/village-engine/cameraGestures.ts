/**
 * Pure pointer/camera gesture math for the live `/village` scene.
 *
 * Tracks active mouse/touch pointers so one-finger drag orbits, two-finger
 * pinch zooms, two-finger drag pans and mouse middle/right/Shift-drag pans.
 * No DOM or Three.js imports so the gesture rules can be unit tested.
 */

export const VILLAGE_CLICK_THRESHOLD_PX = 6;
export const VILLAGE_ORBIT_SPEED = 0.0055;
export const VILLAGE_ZOOM_SPEED = 0.0012;
export const VILLAGE_PINCH_MIN_SPAN_PX = 12;
export const VILLAGE_PAN_SPEED = 0.0016;
export const VILLAGE_PAN_FORWARD_RATIO = 0.7;
export const VILLAGE_PITCH_MIN = 0.18;
export const VILLAGE_PITCH_MAX = 1.38;

export interface VillageGesturePointer {
  id: number;
  pointerType: string;
  button: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  panning: boolean;
}

export interface VillageMultiTouchState {
  ids: [number, number];
  lastCenterX: number;
  lastCenterY: number;
  lastSpan: number;
}

export interface VillageGestureState {
  pointers: Map<number, VillageGesturePointer>;
  multiTouch: VillageMultiTouchState | null;
}

export interface VillagePointerDownInput {
  id: number;
  pointerType: string;
  button: number;
  clientX: number;
  clientY: number;
  shiftKey: boolean;
}

export interface VillagePointerDownResult {
  accepted: boolean;
  pointer: VillageGesturePointer | null;
  startedMultiTouch: boolean;
}

export interface VillagePointerMoveInput {
  id: number;
  clientX: number;
  clientY: number;
}

export interface VillageGestureEffect {
  orbitDx: number;
  orbitDy: number;
  panDx: number;
  panDy: number;
  /** Multiplier applied to camera distance (1 when not pinching). */
  zoomScale: number;
  moved: boolean;
}

export interface VillagePointerEndResult {
  pointer: VillageGesturePointer;
  clicked: boolean;
  endedMultiTouch: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function noEffect(moved = false): VillageGestureEffect {
  return {
    orbitDx: 0,
    orbitDy: 0,
    panDx: 0,
    panDy: 0,
    zoomScale: 1,
    moved,
  };
}

export function createVillageGestureState(): VillageGestureState {
  return { pointers: new Map(), multiTouch: null };
}

export function isVillagePanPointer(
  button: number,
  shiftKey: boolean
): boolean {
  return button === 1 || button === 2 || (button === 0 && shiftKey);
}

export function beginVillagePointer(
  state: VillageGestureState,
  input: VillagePointerDownInput
): VillagePointerDownResult {
  const rejected: VillagePointerDownResult = {
    accepted: false,
    pointer: null,
    startedMultiTouch: false,
  };
  if (state.pointers.has(input.id)) return rejected;
  if (input.button !== 0 && input.button !== 1 && input.button !== 2) {
    return rejected;
  }
  if (input.pointerType === "touch" && state.multiTouch) return rejected;
  const pointer: VillageGesturePointer = {
    id: input.id,
    pointerType: input.pointerType,
    button: input.button,
    x: input.clientX,
    y: input.clientY,
    startX: input.clientX,
    startY: input.clientY,
    lastX: input.clientX,
    lastY: input.clientY,
    moved: false,
    panning: isVillagePanPointer(input.button, input.shiftKey),
  };
  state.pointers.set(input.id, pointer);
  let startedMultiTouch = false;
  if (input.pointerType === "touch") {
    const touches: VillageGesturePointer[] = [];
    for (const candidate of state.pointers.values()) {
      if (candidate.pointerType === "touch") touches.push(candidate);
    }
    if (touches.length >= 2) {
      const first = touches[0]!;
      const second = touches[1]!;
      state.multiTouch = {
        ids: [first.id, second.id],
        lastCenterX: (first.x + second.x) / 2,
        lastCenterY: (first.y + second.y) / 2,
        lastSpan: Math.hypot(first.x - second.x, first.y - second.y),
      };
      for (const touch of touches) {
        touch.lastX = touch.x;
        touch.lastY = touch.y;
        touch.moved = true;
      }
      startedMultiTouch = true;
    }
  }
  return { accepted: true, pointer, startedMultiTouch };
}

export function moveVillagePointer(
  state: VillageGestureState,
  input: VillagePointerMoveInput
): VillageGestureEffect | null {
  const pointer = state.pointers.get(input.id);
  if (!pointer) return null;
  pointer.x = input.clientX;
  pointer.y = input.clientY;
  const multi = state.multiTouch;
  if (multi) {
    const inMulti = multi.ids[0] === input.id || multi.ids[1] === input.id;
    if (!inMulti) return noEffect(false);
    const first = state.pointers.get(multi.ids[0]);
    const second = state.pointers.get(multi.ids[1]);
    if (!first || !second) {
      state.multiTouch = null;
      return noEffect(false);
    }
    const centerX = (first.x + second.x) / 2;
    const centerY = (first.y + second.y) / 2;
    const span = Math.hypot(first.x - second.x, first.y - second.y);
    const panDx = centerX - multi.lastCenterX;
    const panDy = centerY - multi.lastCenterY;
    const zoomScale =
      span >= VILLAGE_PINCH_MIN_SPAN_PX &&
      multi.lastSpan >= VILLAGE_PINCH_MIN_SPAN_PX
        ? multi.lastSpan / span
        : 1;
    multi.lastCenterX = centerX;
    multi.lastCenterY = centerY;
    multi.lastSpan = span;
    for (const active of state.pointers.values()) {
      if (active.pointerType !== "touch") continue;
      active.lastX = active.x;
      active.lastY = active.y;
      active.moved = true;
    }
    return {
      orbitDx: 0,
      orbitDy: 0,
      panDx,
      panDy,
      zoomScale,
      moved: true,
    };
  }
  const dx = pointer.x - pointer.startX;
  const dy = pointer.y - pointer.startY;
  if (
    !pointer.moved &&
    Math.hypot(dx, dy) >= VILLAGE_CLICK_THRESHOLD_PX
  ) {
    pointer.moved = true;
  }
  const stepDx = pointer.x - pointer.lastX;
  const stepDy = pointer.y - pointer.lastY;
  pointer.lastX = pointer.x;
  pointer.lastY = pointer.y;
  if (!pointer.moved) return noEffect(false);
  if (pointer.panning) {
    return {
      orbitDx: 0,
      orbitDy: 0,
      panDx: stepDx,
      panDy: stepDy,
      zoomScale: 1,
      moved: true,
    };
  }
  return {
    orbitDx: stepDx,
    orbitDy: stepDy,
    panDx: 0,
    panDy: 0,
    zoomScale: 1,
    moved: true,
  };
}

export function endVillagePointer(
  state: VillageGestureState,
  id: number,
  cancelled = false
): VillagePointerEndResult | null {
  const pointer = state.pointers.get(id);
  if (!pointer) return null;
  const multi = state.multiTouch;
  const wasInMulti =
    multi !== null && (multi.ids[0] === id || multi.ids[1] === id);
  if (multi && wasInMulti) {
    state.multiTouch = null;
    state.pointers.delete(id);
    const remainingId = multi.ids[0] === id ? multi.ids[1] : multi.ids[0];
    const remaining = state.pointers.get(remainingId);
    if (remaining) {
      remaining.lastX = remaining.x;
      remaining.lastY = remaining.y;
      remaining.moved = true;
    }
    return { pointer, clicked: false, endedMultiTouch: true };
  }
  state.pointers.delete(id);
  return {
    pointer,
    clicked: !cancelled && !pointer.moved,
    endedMultiTouch: false,
  };
}

export function applyVillageOrbitDelta(
  yaw: number,
  pitch: number,
  orbitDx: number,
  orbitDy: number
): { yaw: number; pitch: number } {
  return {
    yaw: yaw - orbitDx * VILLAGE_ORBIT_SPEED,
    pitch: clamp(
      pitch + orbitDy * VILLAGE_ORBIT_SPEED * 0.85,
      VILLAGE_PITCH_MIN,
      VILLAGE_PITCH_MAX
    ),
  };
}

export function applyVillageWheelZoom(
  distance: number,
  deltaY: number,
  minDistance: number,
  maxDistance: number,
  zoomSpeed: number = VILLAGE_ZOOM_SPEED
): number {
  return clamp(
    distance * Math.exp(deltaY * zoomSpeed),
    minDistance,
    maxDistance
  );
}

export function applyVillagePinchZoom(
  distance: number,
  zoomScale: number,
  minDistance: number,
  maxDistance: number
): number {
  if (!Number.isFinite(zoomScale) || zoomScale <= 0) return distance;
  return clamp(distance * zoomScale, minDistance, maxDistance);
}

export function applyVillagePanDelta(
  pan: { x: number; z: number },
  forwardX: number,
  forwardZ: number,
  dx: number,
  dy: number,
  distance: number,
  limit: number
): { x: number; z: number } {
  let normalizedX = forwardX;
  let normalizedZ = forwardZ;
  const length = Math.hypot(normalizedX, normalizedZ);
  if (length < 1e-6) {
    normalizedX = 0;
    normalizedZ = -1;
  } else {
    normalizedX /= length;
    normalizedZ /= length;
  }
  const scale = distance * VILLAGE_PAN_SPEED;
  const rightX = -normalizedZ;
  const rightZ = normalizedX;
  return {
    x: clamp(
      pan.x -
        rightX * dx * scale +
        normalizedX * dy * scale * VILLAGE_PAN_FORWARD_RATIO,
      -limit,
      limit
    ),
    z: clamp(
      pan.z -
        rightZ * dx * scale +
        normalizedZ * dy * scale * VILLAGE_PAN_FORWARD_RATIO,
      -limit,
      limit
    ),
  };
}

import { describe, expect, it } from "vitest";

import {
  VILLAGE_ORBIT_SPEED,
  VILLAGE_PITCH_MAX,
  VILLAGE_PITCH_MIN,
  applyVillageOrbitDelta,
  applyVillagePanDelta,
  applyVillagePinchZoom,
  applyVillageWheelZoom,
  beginVillagePointer,
  createVillageGestureState,
  endVillagePointer,
  isVillagePanPointer,
  moveVillagePointer,
} from "../cameraGestures";

function touchDown(
  state: ReturnType<typeof createVillageGestureState>,
  id: number,
  x: number,
  y: number
) {
  return beginVillagePointer(state, {
    id,
    pointerType: "touch",
    button: 0,
    clientX: x,
    clientY: y,
    shiftKey: false,
  });
}

describe("village camera gestures", () => {
  it("orbits on one-finger drag once past the tap threshold", () => {
    const state = createVillageGestureState();
    const down = touchDown(state, 1, 100, 100);
    expect(down.accepted).toBe(true);
    expect(down.startedMultiTouch).toBe(false);
    expect(down.pointer?.panning).toBe(false);

    const belowThreshold = moveVillagePointer(state, {
      id: 1,
      clientX: 102,
      clientY: 101,
    });
    expect(belowThreshold).not.toBeNull();
    expect(belowThreshold?.moved).toBe(false);
    expect(belowThreshold?.orbitDx).toBe(0);

    const orbit = moveVillagePointer(state, {
      id: 1,
      clientX: 108,
      clientY: 104,
    });
    expect(orbit?.moved).toBe(true);
    expect(orbit?.orbitDx).toBe(6);
    expect(orbit?.orbitDy).toBe(3);
    expect(orbit?.panDx).toBe(0);
    expect(orbit?.zoomScale).toBe(1);

    const end = endVillagePointer(state, 1);
    expect(end?.clicked).toBe(false);
    expect(end?.endedMultiTouch).toBe(false);
  });

  it("treats a stationary press as a click and cancels cleanly", () => {
    const state = createVillageGestureState();
    touchDown(state, 1, 100, 100);
    moveVillagePointer(state, { id: 1, clientX: 101, clientY: 101 });
    expect(endVillagePointer(state, 1)?.clicked).toBe(true);
    expect(state.pointers.size).toBe(0);

    touchDown(state, 2, 100, 100);
    expect(endVillagePointer(state, 2, true)?.clicked).toBe(false);
    expect(state.pointers.size).toBe(0);
  });

  it("pans with middle-drag, right-drag and Shift-drag while keeping clicks", () => {
    expect(isVillagePanPointer(1, false)).toBe(true);
    expect(isVillagePanPointer(2, false)).toBe(true);
    expect(isVillagePanPointer(0, true)).toBe(true);
    expect(isVillagePanPointer(0, false)).toBe(false);

    for (const [button, shiftKey] of [
      [1, false],
      [2, false],
      [0, true],
    ] as const) {
      const state = createVillageGestureState();
      const down = beginVillagePointer(state, {
        id: 1,
        pointerType: "mouse",
        button,
        clientX: 100,
        clientY: 100,
        shiftKey,
      });
      expect(down.accepted).toBe(true);
      expect(down.pointer?.panning).toBe(true);
      const pan = moveVillagePointer(state, {
        id: 1,
        clientX: 130,
        clientY: 110,
      });
      expect(pan?.moved).toBe(true);
      expect(pan?.panDx).toBe(30);
      expect(pan?.panDy).toBe(10);
      expect(pan?.orbitDx).toBe(0);
      expect(endVillagePointer(state, 1)?.clicked).toBe(false);
    }

    // A right-click without dragging still reaches the demolish click path.
    const state = createVillageGestureState();
    const rightDown = beginVillagePointer(state, {
      id: 1,
      pointerType: "mouse",
      button: 2,
      clientX: 100,
      clientY: 100,
      shiftKey: false,
    });
    expect(rightDown.pointer?.panning).toBe(true);
    const end = endVillagePointer(state, 1);
    expect(end?.clicked).toBe(true);
    expect(end?.pointer.button).toBe(2);
  });

  it("pinches to zoom and two-finger drags to pan without orbiting", () => {
    const state = createVillageGestureState();
    touchDown(state, 1, 150, 100);
    moveVillagePointer(state, { id: 1, clientX: 150, clientY: 100 });
    const second = touchDown(state, 2, 200, 100);
    expect(second.startedMultiTouch).toBe(true);
    expect(state.multiTouch?.ids).toEqual([1, 2]);
    expect(state.pointers.get(1)?.moved).toBe(true);
    expect(state.pointers.get(2)?.moved).toBe(true);

    // Spread fingers apart -> pinch in (distance shrinks).
    const pinchOut = moveVillagePointer(state, {
      id: 2,
      clientX: 220,
      clientY: 100,
    });
    expect(pinchOut?.moved).toBe(true);
    expect(pinchOut?.orbitDx).toBe(0);
    expect(pinchOut?.panDx).toBe(10);
    expect(pinchOut?.zoomScale).toBeCloseTo(50 / 70, 5);
    expect(
      applyVillagePinchZoom(10, pinchOut!.zoomScale, 2, 20)
    ).toBeLessThan(10);

    // Both fingers travel right together -> net pan, net zoom ~1.
    const panFirst = moveVillagePointer(state, {
      id: 1,
      clientX: 180,
      clientY: 100,
    });
    const panSecond = moveVillagePointer(state, {
      id: 2,
      clientX: 250,
      clientY: 100,
    });
    expect((panFirst?.panDx ?? 0) + (panSecond?.panDx ?? 0)).toBeCloseTo(30, 5);
    expect((panFirst?.zoomScale ?? 1) * (panSecond?.zoomScale ?? 1)).toBeCloseTo(
      1,
      5
    );

    const liftSecond = endVillagePointer(state, 2);
    expect(liftSecond?.endedMultiTouch).toBe(true);
    expect(liftSecond?.clicked).toBe(false);
    expect(state.multiTouch).toBeNull();

    // Remaining finger continues orbiting from its current position, no jump.
    const remaining = moveVillagePointer(state, {
      id: 1,
      clientX: 190,
      clientY: 100,
    });
    expect(remaining?.orbitDx).toBe(10);
    expect(remaining?.panDx).toBe(0);
    expect(endVillagePointer(state, 1)?.clicked).toBe(false);
  });

  it("does not zoom when fingers pinch closer than the minimum span", () => {
    const state = createVillageGestureState();
    touchDown(state, 1, 100, 100);
    touchDown(state, 2, 110, 100);
    const move = moveVillagePointer(state, { id: 2, clientX: 104, clientY: 100 });
    expect(move?.zoomScale).toBe(1);
  });

  it("ignores extra touches and unsupported buttons", () => {
    const state = createVillageGestureState();
    expect(
      beginVillagePointer(state, {
        id: 9,
        pointerType: "mouse",
        button: 3,
        clientX: 0,
        clientY: 0,
        shiftKey: false,
      }).accepted
    ).toBe(false);
    touchDown(state, 1, 100, 100);
    expect(touchDown(state, 1, 120, 100).accepted).toBe(false);
    touchDown(state, 2, 200, 100);
    expect(touchDown(state, 3, 250, 100).accepted).toBe(false);
    expect(moveVillagePointer(state, { id: 99, clientX: 0, clientY: 0 })).toBeNull();
  });

  it("applies orbit and zoom deltas with clamping", () => {
    const orbit = applyVillageOrbitDelta(0.5, 0.65, 10, 0);
    expect(orbit.yaw).toBeCloseTo(0.5 - 10 * VILLAGE_ORBIT_SPEED, 6);
    expect(orbit.pitch).toBeCloseTo(0.65, 6);
    expect(applyVillageOrbitDelta(0, 0, 0, 100000).pitch).toBe(
      VILLAGE_PITCH_MAX
    );
    expect(applyVillageOrbitDelta(0, 1, 0, -100000).pitch).toBe(
      VILLAGE_PITCH_MIN
    );

    const zoomedIn = applyVillageWheelZoom(10, -100, 4, 20);
    expect(zoomedIn).toBeLessThan(10);
    const zoomedOut = applyVillageWheelZoom(10, 100, 4, 20);
    expect(zoomedOut).toBeGreaterThan(10);
    expect(applyVillageWheelZoom(10, 1e6, 4, 20)).toBe(20);
    expect(applyVillageWheelZoom(10, -1e6, 4, 20)).toBe(4);
    expect(applyVillagePinchZoom(10, 0, 4, 20)).toBe(10);
    expect(applyVillagePinchZoom(10, Number.NaN, 4, 20)).toBe(10);
  });

  it("pans relative to the camera forward direction and clamps", () => {
    const rightDrag = applyVillagePanDelta(
      { x: 0, z: 0 },
      0,
      -1,
      10,
      0,
      10,
      5
    );
    expect(rightDrag.x).toBeLessThan(0);
    expect(rightDrag.z).toBeCloseTo(0, 6);

    const downDrag = applyVillagePanDelta({ x: 0, z: 0 }, 0, -1, 0, 10, 10, 5);
    expect(downDrag.x).toBeCloseTo(0, 6);
    expect(downDrag.z).toBeLessThan(0);

    const clamped = applyVillagePanDelta(
      { x: 0, z: 0 },
      0,
      -1,
      1e6,
      0,
      100,
      1.5
    );
    expect(clamped.x).toBe(-1.5);

    // Degenerate forward falls back to looking down -Z.
    const fallback = applyVillagePanDelta({ x: 0, z: 0 }, 0, 0, 10, 0, 10, 5);
    expect(fallback.x).toBeLessThan(0);
    expect(fallback.z).toBeCloseTo(0, 6);
  });
});

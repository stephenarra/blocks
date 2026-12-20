import { describe, expect, it } from "vitest";
import {
  MILL_DEFAULT_TIDE_LEVEL,
  MILL_FOAM_TARGET_RATIO,
  MILL_WHEEL_TARGET_VELOCITY,
  createMillMachineryState,
  millMachineryEquilibrium,
  stepMillMachinery,
  type MillMachineryState,
} from "../../index";

const runSteps = (
  state: MillMachineryState,
  dt: number,
  count: number,
  options?: { tideLevel?: number; reducedMotion?: boolean }
): MillMachineryState => {
  let current = state;
  for (let i = 0; i < count; i += 1) {
    current = stepMillMachinery(current, dt, options);
  }
  return current;
};

describe("mill sluice & waterwheel machinery", () => {
  it("creates settled open and closed states with the expected defaults", () => {
    const open = createMillMachineryState();
    expect(open).toEqual({
      sluiceOpen: true,
      gateHeight: 1,
      waterLevel: MILL_DEFAULT_TIDE_LEVEL,
      foamIntensity: MILL_DEFAULT_TIDE_LEVEL * MILL_FOAM_TARGET_RATIO,
      wheelVelocity: MILL_WHEEL_TARGET_VELOCITY,
      wheelAngle: 0,
    });

    const closed = createMillMachineryState(false);
    expect(closed).toEqual({
      sluiceOpen: false,
      gateHeight: 0,
      waterLevel: 0,
      foamIntensity: 0,
      wheelVelocity: 0,
      wheelAngle: 0,
    });

    expect(millMachineryEquilibrium(true, 0.5)).toEqual({
      gateHeight: 1,
      waterLevel: 0.5,
      foamIntensity: 0.5 * MILL_FOAM_TARGET_RATIO,
      wheelVelocity: MILL_WHEEL_TARGET_VELOCITY,
    });
    expect(millMachineryEquilibrium(false, 0.5)).toEqual({
      gateHeight: 0,
      waterLevel: 0,
      foamIntensity: 0,
      wheelVelocity: 0,
    });
  });

  it("is pure: the same input always produces the same output and never mutates", () => {
    const input = createMillMachineryState(true);
    const snapshot = { ...input };
    const first = stepMillMachinery(input, 0.25);
    const second = stepMillMachinery(input, 0.25);
    expect(first).toEqual(second);
    expect(input).toEqual(snapshot);
    expect(first).not.toBe(input);
  });

  it("closes the gate: gate lowers, water drains, foam subsides, and the wheel coast stops", () => {
    let state: MillMachineryState = {
      ...createMillMachineryState(true),
      sluiceOpen: false,
    };
    const start = { ...state };

    // Nothing jumps instantly when the sluice is closed.
    const first = stepMillMachinery(state, 0.05);
    expect(first.gateHeight).toBeLessThan(start.gateHeight);
    expect(first.gateHeight).toBeGreaterThan(0);
    expect(first.waterLevel).toBeLessThan(start.waterLevel);
    expect(first.waterLevel).toBeGreaterThan(0);
    expect(first.foamIntensity).toBeLessThan(start.foamIntensity);
    expect(first.foamIntensity).toBeGreaterThan(0);
    expect(first.wheelVelocity).toBeLessThan(start.wheelVelocity);
    expect(first.wheelVelocity).toBeGreaterThan(0);
    expect(first.wheelAngle).toBeGreaterThan(start.wheelAngle);

    // Monotonic drainage and coasting over the closure window.
    let previous = state;
    for (let i = 0; i < 400; i += 1) {
      state = stepMillMachinery(state, 0.05);
      expect(state.sluiceOpen).toBe(false);
      expect(state.gateHeight).toBeLessThanOrEqual(previous.gateHeight);
      expect(state.waterLevel).toBeLessThanOrEqual(previous.waterLevel);
      expect(state.foamIntensity).toBeLessThanOrEqual(previous.foamIntensity);
      expect(state.wheelVelocity).toBeLessThanOrEqual(previous.wheelVelocity);
      expect(state.gateHeight).toBeGreaterThanOrEqual(0);
      expect(state.waterLevel).toBeGreaterThanOrEqual(0);
      expect(state.foamIntensity).toBeGreaterThanOrEqual(0);
      expect(state.wheelVelocity).toBeGreaterThanOrEqual(0);
      expect(state.wheelAngle).toBeGreaterThanOrEqual(previous.wheelAngle);
      previous = state;
    }

    // Long after closing, the raceway is dry and the wheel has settled.
    expect(state.gateHeight).toBe(0);
    expect(state.waterLevel).toBe(0);
    expect(state.foamIntensity).toBe(0);
    expect(state.wheelVelocity).toBe(0);

    const angleAfterStop = state.wheelAngle;
    const later = stepMillMachinery(state, 1);
    expect(later.wheelVelocity).toBe(0);
    expect(later.wheelAngle).toBe(angleAfterStop);
    expect(later.gateHeight).toBe(0);
    expect(later.waterLevel).toBe(0);
    expect(later.foamIntensity).toBe(0);
  });

  it("coasts with rotational inertia instead of stopping abruptly", () => {
    const running = createMillMachineryState(true);
    const closed = { ...running, sluiceOpen: false };
    const afterHalfSecond = stepMillMachinery(closed, 0.5);
    expect(afterHalfSecond.wheelVelocity).toBeGreaterThan(
      running.wheelVelocity * 0.6
    );
    expect(afterHalfSecond.wheelVelocity).toBeLessThan(running.wheelVelocity);

    const afterTwoSeconds = runSteps(closed, 0.1, 20);
    expect(afterTwoSeconds.wheelVelocity).toBeGreaterThan(0);
    expect(afterTwoSeconds.wheelVelocity).toBeLessThan(
      afterHalfSecond.wheelVelocity
    );
    expect(afterTwoSeconds.wheelAngle).toBeGreaterThan(
      afterHalfSecond.wheelAngle
    );
  });

  it("opens the gate: lifts smoothly, fills by tide, raises foam, and accelerates the wheel", () => {
    const start: MillMachineryState = {
      ...createMillMachineryState(false),
    };
    const opening: MillMachineryState = { ...start, sluiceOpen: true };

    const first = stepMillMachinery(opening, 0.05, { tideLevel: 0.6 });
    expect(first.gateHeight).toBeGreaterThan(0);
    expect(first.gateHeight).toBeLessThan(1);
    expect(first.waterLevel).toBeGreaterThan(0);
    expect(first.waterLevel).toBeLessThan(0.6);
    expect(first.foamIntensity).toBeGreaterThan(0);
    expect(first.wheelVelocity).toBeGreaterThan(0);
    expect(first.wheelVelocity).toBeLessThan(MILL_WHEEL_TARGET_VELOCITY);
    expect(first.wheelAngle).toBeGreaterThan(0);

    let state = opening;
    let previous = start;
    for (let i = 0; i < 600; i += 1) {
      state = stepMillMachinery(state, 0.05, { tideLevel: 0.6 });
      expect(state.sluiceOpen).toBe(true);
      expect(state.gateHeight).toBeGreaterThanOrEqual(previous.gateHeight);
      expect(state.waterLevel).toBeGreaterThanOrEqual(previous.waterLevel);
      expect(state.wheelVelocity).toBeGreaterThanOrEqual(
        previous.wheelVelocity
      );
      expect(state.gateHeight).toBeLessThanOrEqual(1);
      expect(state.waterLevel).toBeLessThanOrEqual(0.6);
      expect(state.foamIntensity).toBeLessThanOrEqual(1);
      expect(state.wheelVelocity).toBeLessThanOrEqual(
        MILL_WHEEL_TARGET_VELOCITY
      );
      previous = state;
    }

    expect(state.gateHeight).toBe(1);
    expect(state.waterLevel).toBeCloseTo(0.6, 4);
    expect(state.foamIntensity).toBeCloseTo(
      0.6 * MILL_FOAM_TARGET_RATIO,
      4
    );
    expect(state.wheelVelocity).toBeCloseTo(MILL_WHEEL_TARGET_VELOCITY, 4);
  });

  it("scales settled raceway water and foam with tide level", () => {
    const closed = createMillMachineryState(false);
    const high = runSteps(
      { ...closed, sluiceOpen: true },
      0.2,
      300,
      { tideLevel: 1 }
    );
    const mid = runSteps(
      { ...closed, sluiceOpen: true },
      0.2,
      300,
      { tideLevel: 0.5 }
    );
    const low = runSteps(
      { ...closed, sluiceOpen: true },
      0.2,
      300,
      { tideLevel: 0 }
    );

    expect(high.waterLevel).toBeCloseTo(1, 4);
    expect(mid.waterLevel).toBeCloseTo(0.5, 4);
    expect(low.waterLevel).toBe(0);
    expect(high.foamIntensity).toBeGreaterThan(mid.foamIntensity);
    expect(mid.foamIntensity).toBeGreaterThan(low.foamIntensity);
    expect(low.foamIntensity).toBe(0);
    // Wheel target speed is independent of tide once the gate is open.
    expect(high.wheelVelocity).toBeCloseTo(mid.wheelVelocity, 4);
    expect(mid.wheelVelocity).toBeCloseTo(low.wheelVelocity, 4);
  });

  it("clamps invalid tide levels and advances deterministically", () => {
    const closed = { ...createMillMachineryState(false), sluiceOpen: true };
    const high = stepMillMachinery(closed, 0.5, { tideLevel: 5 });
    const defaultTide = stepMillMachinery(closed, 0.5);
    const low = stepMillMachinery(closed, 0.5, { tideLevel: -3 });
    expect(high.waterLevel).toBe(defaultTide.waterLevel);
    expect(low.waterLevel).toBeGreaterThanOrEqual(0);
    expect(low.waterLevel).toBeLessThan(high.waterLevel);

    const nanTide = stepMillMachinery(closed, 0.5, { tideLevel: Number.NaN });
    expect(nanTide.waterLevel).toBe(defaultTide.waterLevel);
  });

  it("snaps directly to settled equilibrium under reduced motion", () => {
    const running = { ...createMillMachineryState(true), wheelAngle: 1.25 };

    const closedSnap = stepMillMachinery(
      { ...running, sluiceOpen: false },
      0.016,
      { reducedMotion: true, tideLevel: 0.8 }
    );
    expect(closedSnap).toEqual({
      sluiceOpen: false,
      gateHeight: 0,
      waterLevel: 0,
      foamIntensity: 0,
      wheelVelocity: 0,
      wheelAngle: 1.25,
    });

    const openSnap = stepMillMachinery(
      { ...createMillMachineryState(false), sluiceOpen: true, wheelAngle: 2.5 },
      0.016,
      { reducedMotion: true, tideLevel: 0.4 }
    );
    expect(openSnap).toEqual({
      sluiceOpen: true,
      gateHeight: 1,
      waterLevel: 0.4,
      foamIntensity: 0.4 * MILL_FOAM_TARGET_RATIO,
      wheelVelocity: MILL_WHEEL_TARGET_VELOCITY,
      wheelAngle: 2.5,
    });

    // Repeated reduced-motion steps stay settled and never spin the wheel.
    const settled = stepMillMachinery(openSnap, 0.5, {
      reducedMotion: true,
      tideLevel: 0.4,
    });
    expect(settled).toEqual(openSnap);
  });

  it("is frame-rate independent for gate, water, foam, wheel speed and angle", () => {
    const start = {
      ...createMillMachineryState(true),
      sluiceOpen: false,
      wheelAngle: 0,
    };
    const coarse = runSteps(start, 0.25, 8);
    const fine = runSteps(start, 1 / 120, 240);
    expect(coarse.gateHeight).toBeCloseTo(fine.gateHeight, 8);
    expect(coarse.waterLevel).toBeCloseTo(fine.waterLevel, 8);
    expect(coarse.foamIntensity).toBeCloseTo(fine.foamIntensity, 8);
    expect(coarse.wheelVelocity).toBeCloseTo(fine.wheelVelocity, 8);
    expect(coarse.wheelAngle).toBeCloseTo(fine.wheelAngle, 8);
  });

  it("ignores zero and non-finite time steps without changing state", () => {
    const state = {
      ...createMillMachineryState(true),
      wheelAngle: 0.75,
    };
    expect(stepMillMachinery(state, 0)).toEqual(state);
    expect(stepMillMachinery(state, -1)).toEqual(state);
    expect(stepMillMachinery(state, Number.NaN)).toEqual(state);
    expect(stepMillMachinery(state, Number.POSITIVE_INFINITY)).toEqual(state);
  });

  it("sanitizes malformed state values into finite bounds", () => {
    const malformed: MillMachineryState = {
      sluiceOpen: false,
      gateHeight: Number.NaN,
      waterLevel: 2,
      foamIntensity: -1,
      wheelVelocity: Number.NaN,
      wheelAngle: Number.POSITIVE_INFINITY,
    };
    const next = stepMillMachinery(malformed, 0.5);
    expect(next.gateHeight).toBeGreaterThanOrEqual(0);
    expect(next.gateHeight).toBeLessThanOrEqual(1);
    expect(next.waterLevel).toBeGreaterThanOrEqual(0);
    expect(next.waterLevel).toBeLessThanOrEqual(1);
    expect(next.foamIntensity).toBeGreaterThanOrEqual(0);
    expect(next.foamIntensity).toBeLessThanOrEqual(1);
    expect(Number.isFinite(next.wheelVelocity)).toBe(true);
    expect(Number.isFinite(next.wheelAngle)).toBe(true);
  });
});

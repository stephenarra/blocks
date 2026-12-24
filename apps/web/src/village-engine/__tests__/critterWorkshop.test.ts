import { describe, expect, it } from "vitest";

import {
  CRITTER_GESTURES,
  computeFootContact,
  createCritterGesturePose,
  createCritterWorkshopControls,
  createCritterWorkshopFrame,
  dampTowards,
  evaluateCritterGesture,
  evaluateGaze,
  evaluateGazeScalars,
  evaluateLocomotionWorkshop,
  evaluatePropLift,
  gestureProgress,
  isCritterGesture,
  normalizeCritterWorkshopControls,
} from "../critters/critterWorkshop";

describe("critterWorkshop controls", () => {
  it("clamps invalid and out-of-range controls to deterministic bounds", () => {
    const controls = createCritterWorkshopControls({
      playing: false,
      speed: 99,
      weight: -2,
      gazeX: 3,
      gazeY: -3,
      propLift: 4,
      contact: false,
    });
    expect(controls).toEqual({
      playing: false,
      speed: 2,
      weight: 0,
      gazeX: 1,
      gazeY: -1,
      propLift: 1,
      contact: false,
    });

    const fallback = createCritterWorkshopControls({
      speed: Number.NaN,
      weight: Number.NaN,
      gazeX: Number.POSITIVE_INFINITY,
      propLift: Number.NaN,
    });
    expect(fallback.speed).toBe(0.25);
    expect(fallback.weight).toBe(0);
    expect(fallback.gazeX).toBe(-1);
    expect(fallback.propLift).toBe(0);
  });

  it("normalizes partial updates into the same target object", () => {
    const controls = createCritterWorkshopControls();
    const target = normalizeCritterWorkshopControls(
      { weight: 2, gazeY: -0.5, playing: false },
      controls
    );
    expect(target).toBe(controls);
    expect(target.weight).toBe(1);
    expect(target.gazeY).toBe(-0.5);
    expect(target.playing).toBe(false);
    expect(target.speed).toBe(1);
  });

  it("damps a scalar toward target deterministically", () => {
    expect(dampTowards(0, 1, 0, 10)).toBe(0);
    const first = dampTowards(0, 1, 0.016, 10);
    const second = dampTowards(0, 1, 0.016, 10);
    expect(first).toBe(second);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(1);
    expect(dampTowards(Number.NaN, 1, 0.1)).toBeGreaterThan(0);
  });
});

describe("locomotion, weight, gaze and contact curves", () => {
  it("blends speed, weight lean, dip and planted foot contact", () => {
    const frame = createCritterWorkshopFrame();
    const light = createCritterWorkshopControls({ speed: 1.5, weight: 0 });
    const heavy = createCritterWorkshopControls({ speed: 1.5, weight: 1 });

    evaluateLocomotionWorkshop(light, true, Math.PI / 2, 0.05, frame);
    expect(frame.speedScale).toBe(1.5);
    expect(frame.strideScale).toBe(1);
    expect(frame.weightDip).toBeCloseTo(0, 6);
    expect(frame.lean).toBeCloseTo(0.02, 6);
    expect(frame.contactOffset).toBeCloseTo(-0.05, 6);

    evaluateLocomotionWorkshop(heavy, true, Math.PI / 2, 0.05, frame);
    expect(frame.strideScale).toBeCloseTo(0.78, 6);
    expect(frame.weightDip).toBeLessThan(-0.02);
    expect(frame.lean).toBeGreaterThan(0.1);
    expect(frame.plantedFoot).toBe(0);

    evaluateLocomotionWorkshop(heavy, true, 0, 0, frame);
    expect(frame.plantedFoot).toBe(1);
    expect(frame.contactOffset).toBe(0);

    evaluateLocomotionWorkshop(
      createCritterWorkshopControls({ contact: false }),
      true,
      Number.NaN,
      Number.NaN,
      frame
    );
    expect(frame.contactOffset).toBe(0);
    expect(Number.isFinite(frame.weightDip)).toBe(true);
  });

  it("limits foot contact correction and reports planted state", () => {
    expect(computeFootContact(0.028, 0.028, true)).toEqual({
      bodyOffset: 0,
      planted: true,
    });
    const slight = computeFootContact(0.03, 0.028, true);
    expect(slight.bodyOffset).toBeCloseTo(-0.002, 8);
    expect(slight.planted).toBe(true);
    const high = computeFootContact(0.5, 0.028, true, 0.1);
    expect(high.bodyOffset).toBe(-0.1);
    expect(high.planted).toBe(false);
    expect(computeFootContact(0.03, 0.028, false).bodyOffset).toBe(0);
    expect(computeFootContact(Number.NaN, 0.028, true)).toEqual({
      bodyOffset: 0,
      planted: false,
    });
  });

  it("evaluates symmetric additive gaze yaw and pitch", () => {
    const frame = createCritterWorkshopFrame();
    evaluateGaze({ gazeX: 0, gazeY: 0 }, 1, frame);
    expect(frame.gazeYaw).toBe(0);
    expect(frame.gazePitch).toBe(0);

    evaluateGaze({ gazeX: 1, gazeY: -1 }, 1, frame);
    expect(frame.gazeYaw).toBeGreaterThan(0.3);
    expect(frame.gazePitch).toBeLessThan(-0.2);

    evaluateGaze({ gazeX: 1, gazeY: 1 }, 0.5, frame);
    expect(frame.gazeYaw).toBeCloseTo(evaluateGazeScalars(1, 0).yaw * 0.5, 8);

    evaluateGaze({ gazeX: 99, gazeY: -99 }, 2, frame);
    expect(Number.isFinite(frame.gazeYaw)).toBe(true);
    expect(frame.gazePitch).toBe(-0.24);
  });
});

describe("prop-lift and gesture curves", () => {
  it("arcs props from the ground into the hand and weights the hoist", () => {
    const frame = createCritterWorkshopFrame();
    evaluatePropLift(0, 0, frame, 0);
    expect(frame.propGroundOffset).toBeCloseTo(-0.3, 6);
    expect(frame.propGroundBlend).toBe(0);
    expect(frame.propArc).toBe(0);
    expect(frame.propTilt).toBe(0);
    expect(frame.propHoist).toBe(0);

    evaluatePropLift(0.5, 0, frame, 0);
    expect(frame.propGroundOffset).toBeCloseTo(-0.15, 6);
    expect(frame.propGroundBlend).toBeCloseTo(0.5, 6);
    expect(frame.propArc).toBeCloseTo(1, 6);
    expect(frame.propTilt).toBeGreaterThan(0.2);
    expect(frame.liftBodyDip).toBeLessThan(0);

    evaluatePropLift(1, 0, frame, 0);
    expect(frame.propGroundOffset).toBe(0);
    expect(frame.propGroundBlend).toBe(1);
    expect(frame.propArc).toBe(0);
    expect(frame.liftBodyDip).toBe(0);

    evaluatePropLift(0.5, 1, frame, 0);
    const lightHoist = frame.propHoist;
    const lightDip = frame.liftBodyDip;
    evaluatePropLift(0.5, 1, frame, 1);
    expect(frame.propHoist).toBeLessThan(lightHoist);
    expect(frame.liftBodyDip).toBeLessThan(lightDip);
    expect(Number.isFinite(frame.propTilt)).toBe(true);
  });

  it("produces finite deterministic gesture poses for every gesture", () => {
    const pose = createCritterGesturePose();
    const first = createCritterGesturePose();
    expect(CRITTER_GESTURES).toContain("none");
    for (const gesture of CRITTER_GESTURES) {
      expect(isCritterGesture(gesture)).toBe(true);
      const a = evaluateCritterGesture(gesture, 0.35, 1.2, pose);
      expect(a).toBe(pose);
      const b = evaluateCritterGesture(gesture, 0.35, 1.2, first);
      expect(a).toEqual(b);
      for (const value of Object.values(a)) {
        expect(Number.isFinite(value)).toBe(true);
      }
      if (gesture !== "none") {
        const energy = Object.values(a).reduce(
          (sum, value) => sum + Math.abs(value),
          0
        );
        expect(energy).toBeGreaterThan(0.005);
      }
    }
    const none = evaluateCritterGesture("none", 0.5, 2, pose);
    expect(Object.values(none).every((value) => value === 0)).toBe(true);
    const timedA = { ...evaluateCritterGesture("wave", 0.5, 0.2, pose) };
    const timedA2 = evaluateCritterGesture("wave", 0.5, 1.1, pose);
    expect(timedA).not.toEqual(timedA2);
    expect(isCritterGesture("moonwalk")).toBe(false);
    expect(isCritterGesture(null)).toBe(false);
  });

  it("computes bounded gesture progress", () => {
    expect(gestureProgress(0.5, 2)).toBe(0.25);
    expect(gestureProgress(5, 2)).toBe(1);
    expect(gestureProgress(-1, 2)).toBe(0);
    expect(gestureProgress(Number.NaN, 2)).toBe(0);
    expect(gestureProgress(1, 0)).toBe(1);
  });
});

import { describe, expect, it } from "vitest";
import {
  BODY_BUILD_SPRINGS,
  MAX_SECONDARY_SPRING_DT,
  computeCloakAndEquipmentSway,
  createSecondaryMotionSpringState,
  stepDampedSpring,
  type CharacterBodyBuild,
  type SpringScalarState,
} from "../village-engine/springSecondary";

const BUILDS: readonly CharacterBodyBuild[] = [
  "tall_hare",
  "stout_badger",
  "small_kit",
  "sleek_otter",
  "solitary_fox",
];

function settle(
  state: SpringScalarState,
  target: number,
  stiffness: number,
  damping: number,
  steps: number,
  dt = 1 / 60
): void {
  for (let i = 0; i < steps; i += 1) {
    stepDampedSpring(state, target, stiffness, damping, dt, false);
  }
}

describe("damped harmonic spring solver", () => {
  it("converges smoothly to the target with zero remaining velocity", () => {
    const state: SpringScalarState = { value: 0, velocity: 0 };
    settle(state, 1, 120, 24, 600);
    expect(state.value).toBeCloseTo(1, 5);
    expect(Math.abs(state.velocity)).toBeLessThan(1e-4);

    // Mutates in place, no replacement allocation.
    const result = stepDampedSpring(state, 2, 120, 24, 1 / 60, false);
    expect(result).toBe(state);
    expect(state.value).toBeGreaterThan(1);
    expect(state.value).toBeLessThan(2);
  });

  it("overshoots when underdamped and stays bounded for overdamped springs", () => {
    const under: SpringScalarState = { value: 13, velocity: 0 };
    let peak = under.value;
    for (let i = 0; i < 660; i += 1) {
      stepDampedSpring(under, 37, 180, 4, 1 / 60, false);
      peak = Math.max(peak, under.value);
    }
    expect(peak).toBeGreaterThan(37);
    expect(under.value).toBeCloseTo(37, 2);

    const over: SpringScalarState = { value: 0, velocity: 0 };
    settle(over, 10, 100, 30, 300);
    expect(over.value).toBeGreaterThan(0);
    expect(over.value).toBeLessThanOrEqual(10);
    expect(over.value).toBeCloseTo(10, 4);
  });

  it("clamps large or invalid dt deltas without exploding state", () => {
    const state: SpringScalarState = { value: 0, velocity: 0 };
    stepDampedSpring(state, 1, 100, 12, 10_000, false);
    expect(Number.isFinite(state.value)).toBe(true);
    expect(Number.isFinite(state.velocity)).toBe(true);
    // A huge delta is clamped to the integration guard, not teleported.
    expect(state.value).toBeGreaterThan(0);
    expect(state.value).toBeLessThan(1);

    const reference: SpringScalarState = { value: 0, velocity: 0 };
    stepDampedSpring(
      reference,
      1,
      100,
      12,
      MAX_SECONDARY_SPRING_DT,
      false
    );
    expect(state.value).toBeCloseTo(reference.value, 10);
    expect(state.velocity).toBeCloseTo(reference.velocity, 10);

    const before = { ...state };
    stepDampedSpring(state, 5, 100, 12, Number.NaN, false);
    stepDampedSpring(state, 5, 100, 12, -1, false);
    expect(state).toEqual(before);

    // Degenerate tuning still resolves to finite values.
    const degenerate: SpringScalarState = { value: 2, velocity: 1 };
    stepDampedSpring(degenerate, 0, 0, 0, 1 / 60, false);
    expect(Number.isFinite(degenerate.value)).toBe(true);
    expect(Number.isFinite(degenerate.velocity)).toBe(true);
  });

  it("snaps instantly with zero velocity under reduced motion", () => {
    const state: SpringScalarState = { value: 0.2, velocity: -3 };
    stepDampedSpring(state, 0.75, 50, 8, 1 / 60, true);
    expect(state.value).toBe(0.75);
    expect(state.velocity).toBe(0);
  });
});

describe("body build spring profiles and secondary sway", () => {
  it("defines distinct presets for all five body builds", () => {
    expect(Object.keys(BODY_BUILD_SPRINGS).sort()).toEqual([...BUILDS].sort());
    for (const build of BUILDS) {
      const profile = BODY_BUILD_SPRINGS[build];
      for (const part of [
        profile.cloak,
        profile.scarf,
        profile.ear,
        profile.equipment,
      ]) {
        expect(part.stiffness).toBeGreaterThan(0);
        expect(part.damping).toBeGreaterThan(0);
      }
      expect(profile.windResponsiveness).toBeGreaterThan(0);
    }
    expect(BODY_BUILD_SPRINGS.tall_hare.windResponsiveness).not.toBe(
      BODY_BUILD_SPRINGS.stout_badger.windResponsiveness
    );
  });

  it("produces distinct deterministic sway per build", () => {
    const run = (build: CharacterBodyBuild) => {
      const state = createSecondaryMotionSpringState();
      let out = computeCloakAndEquipmentSway(state, 1.2, 0.8, 1 / 60, build, false);
      for (let i = 0; i < 90; i += 1) {
        out = computeCloakAndEquipmentSway(state, 1.2, 0.8, 1 / 60, build, false);
      }
      return out;
    };

    const byBuild = Object.fromEntries(
      BUILDS.map((build) => [build, run(build)])
    ) as Record<CharacterBodyBuild, ReturnType<typeof run>>;

    for (const build of BUILDS) {
      expect(run(build)).toEqual(byBuild[build]);
      expect(Number.isFinite(byBuild[build].cloakPitch)).toBe(true);
      expect(Number.isFinite(byBuild[build].lateralFlutter)).toBe(true);
      expect(Number.isFinite(byBuild[build].earLag)).toBe(true);
    }

    // Lighter, more wind-responsive builds trail further in a gust.
    expect(byBuild.tall_hare.cloakPitch).toBeGreaterThan(
      byBuild.stout_badger.cloakPitch
    );
    expect(byBuild.tall_hare.earLag).toBeGreaterThan(
      byBuild.stout_badger.earLag
    );

    const signatures = new Set(
      BUILDS.map((build) =>
        [
          byBuild[build].cloakPitch.toFixed(4),
          byBuild[build].lateralFlutter.toFixed(4),
          byBuild[build].earLag.toFixed(4),
        ].join(":")
      )
    );
    expect(signatures.size).toBe(BUILDS.length);
  });

  it("responds to wind gusts and movement while clamping large dt", () => {
    const calmState = createSecondaryMotionSpringState();
    const gustState = createSecondaryMotionSpringState();
    let calm = computeCloakAndEquipmentSway(
      calmState,
      0,
      0,
      1 / 60,
      "tall_hare",
      false
    );
    let gust = computeCloakAndEquipmentSway(
      gustState,
      0,
      1,
      1 / 60,
      "tall_hare",
      false
    );
    for (let i = 0; i < 40; i += 1) {
      calm = computeCloakAndEquipmentSway(
        calmState,
        0,
        0,
        1 / 60,
        "tall_hare",
        false
      );
      gust = computeCloakAndEquipmentSway(
        gustState,
        0,
        1,
        1 / 60,
        "tall_hare",
        false
      );
    }
    expect(Math.abs(calm.cloakPitch)).toBeLessThan(1e-5);
    expect(gust.cloakPitch).toBeGreaterThan(0.1);
    expect(gust.lateralFlutter).toBeGreaterThan(0);
    expect(gust.earLag).toBeGreaterThan(0);

    // Huge / negative deltas stay finite and do not fling the springs.
    const guarded = createSecondaryMotionSpringState();
    const huge = computeCloakAndEquipmentSway(
      guarded,
      3,
      1,
      9999,
      "small_kit",
      false
    );
    expect(Number.isFinite(huge.cloakPitch)).toBe(true);
    expect(Math.abs(huge.cloakPitch)).toBeLessThan(2);
    expect(
      computeCloakAndEquipmentSway(
        guarded,
        3,
        1,
        -2,
        "small_kit",
        false
      ).cloakPitch
    ).toBeCloseTo(huge.cloakPitch, 10);
  });

  it("snaps sway instantly under reduced motion", () => {
    const state = createSecondaryMotionSpringState();
    state.cloakPitch.value = 10;
    state.lateralFlutter.value = -10;
    state.earLag.velocity = 50;
    const snapped = computeCloakAndEquipmentSway(
      state,
      1.4,
      0.9,
      1 / 60,
      "sleek_otter",
      true
    );
    expect(snapped.cloakPitch).toBe(state.cloakPitch.value);
    expect(snapped.lateralFlutter).toBe(state.lateralFlutter.value);
    expect(snapped.earLag).toBe(state.earLag.value);
    expect(state.cloakPitch.velocity).toBe(0);
    expect(state.lateralFlutter.velocity).toBe(0);
    expect(state.earLag.velocity).toBe(0);

    const still = computeCloakAndEquipmentSway(
      state,
      1.4,
      0.9,
      1 / 60,
      "sleek_otter",
      true
    );
    expect(still).toEqual(snapped);
  });
});

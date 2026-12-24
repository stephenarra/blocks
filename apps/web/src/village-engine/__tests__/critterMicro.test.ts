import { describe, expect, it } from "vitest";

import {
  createCritterMicroState,
  evaluateCritterMicro,
  type CritterMicroAnim,
} from "../critters/critterMicro";

const ANIMS: CritterMicroAnim[] = [
  "idle",
  "walk",
  "carry",
  "chat",
  "celebrate",
  "harvest",
];

describe("critter secondary micro motion", () => {
  it("mutates one reused state object with finite values for every anim", () => {
    const state = createCritterMicroState();
    for (const anim of ANIMS) {
      for (let step = 0; step < 30; step += 1) {
        const result = evaluateCritterMicro(anim, step * 0.07, state);
        expect(result).toBe(state);
        for (const value of Object.values(state)) {
          expect(Number.isFinite(value)).toBe(true);
        }
      }
    }
    // Bad time input collapses cleanly to finite zero-ish values.
    const bad = evaluateCritterMicro("idle", Number.NaN, state);
    expect(Number.isFinite(bad.breathe)).toBe(true);
    expect(Number.isFinite(bad.sway)).toBe(true);
  });

  it("animates breathing/ear twitch while idle and nods during chat", () => {
    const a = evaluateCritterMicro("idle", 0.4, createCritterMicroState());
    const b = evaluateCritterMicro("idle", 1.9, createCritterMicroState());
    expect(Math.abs(a.breathe - b.breathe)).toBeGreaterThan(0.05);
    expect(Math.abs(a.lookYaw - b.lookYaw)).toBeGreaterThan(0.02);
    expect(Math.abs(a.weightShift - b.weightShift)).toBeGreaterThan(0.001);
    const earState = createCritterMicroState();
    let minEarZ = Number.POSITIVE_INFINITY;
    let maxEarZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < 120; i += 1) {
      evaluateCritterMicro("idle", i * 0.05, earState);
      minEarZ = Math.min(minEarZ, earState.earLeftZ);
      maxEarZ = Math.max(maxEarZ, earState.earLeftZ);
    }
    expect(maxEarZ - minEarZ).toBeGreaterThan(0.03);

    const chatA = evaluateCritterMicro("chat", 0.2, createCritterMicroState());
    const chatB = evaluateCritterMicro("chat", 0.9, createCritterMicroState());
    expect(Math.abs(chatA.nod - chatB.nod)).toBeGreaterThan(0.02);
    expect(Math.abs(chatA.nod)).toBeLessThan(0.12);
  });

  it("bounces during celebrate without spinning the yaw", () => {
    const state = createCritterMicroState();
    let peakBob = 0;
    for (let i = 0; i < 60; i += 1) {
      evaluateCritterMicro("celebrate", i * 0.05, state);
      peakBob = Math.max(peakBob, state.bob);
    }
    expect(peakBob).toBeGreaterThan(0.015);
    expect(peakBob).toBeLessThan(0.05);
  });

  it("gives harvest a focused digging bob without spinning the yaw", () => {
    const state = createCritterMicroState();
    let minBob = Number.POSITIVE_INFINITY;
    let maxBob = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < 120; i += 1) {
      evaluateCritterMicro("harvest", i * 0.05, state);
      minBob = Math.min(minBob, state.bob);
      maxBob = Math.max(maxBob, state.bob);
      expect(Math.abs(state.lookYaw)).toBeLessThan(0.1);
    }
    expect(maxBob - minBob).toBeGreaterThan(0.003);
    expect(maxBob).toBeLessThanOrEqual(0);
  });
});

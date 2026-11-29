import { describe, expect, it } from "vitest";
import {
  computePullSteps,
  projectRayOntoAxis,
  stepPositionAlongNormal,
} from "@/components/editor/sculptMath";

describe("sculptMath (Push/Pull Face Extrude)", () => {
  it("projects a 3D pointer ray accurately onto the grabbed face normal", () => {
    // Camera at (0, 0, 10) pointing through (0, 3, 0) onto Y-axis anchor (0, 0, 0)
    const t = projectRayOntoAxis(
      [0, 0, 0],
      [0, 1, 0],
      { x: 0, y: 0, z: 10 },
      { x: 0, y: 3, z: -10 }
    );
    expect(t).not.toBeNull();
    expect(t!).toBeCloseTo(3, 5);
  });

  it("returns null when the viewing ray is nearly parallel to the face normal", () => {
    const t = projectRayOntoAxis(
      [0, 0, 0],
      [0, 1, 0],
      { x: 0, y: 12, z: 0 },
      { x: 0, y: -1, z: 0.01 }
    );
    expect(t).toBeNull();
  });

  it("converts pull deltas into clamped discrete steps for both 1x and 1/2x scales", () => {
    expect(computePullSteps(4.2, 1.0, 1)).toBe(3);
    expect(computePullSteps(0.0, 2.1, 1)).toBe(-2);
    expect(computePullSteps(2.0, 0.5, 0.5)).toBe(3);
    // Horizon spikes are safely clamped
    expect(computePullSteps(999, 0, 1)).toBe(24);
    expect(computePullSteps(-999, 0, 1)).toBe(-12);
  });

  it("steps positions cleanly along positive and negative face normals", () => {
    expect(stepPositionAlongNormal([2, 1, 0], [0, 1, 0], 3, 1)).toEqual([
      2, 4, 0,
    ]);
    expect(stepPositionAlongNormal([2, 1, 0], [1, 0, 0], -1, 0.5)).toEqual([
      1.5, 1, 0,
    ]);
  });
});

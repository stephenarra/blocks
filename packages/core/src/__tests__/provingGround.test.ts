import { describe, expect, it } from "vitest";
import {
  analyzeContraption,
  createTrialStarterParts,
  getLiteAutoRotation,
  getLiteSockets,
  getThrusterForceDirection,
  PROVING_TRIALS,
  removeLitePartAndPrune,
} from "../provingGround";

describe("provingGround core primitives", () => {
  it("auto-orients thrusters so exhaust points outward and thrust pushes inward", () => {
    // Back face (+Z normal) -> thrusts forward (-Z)
    const backRot = getLiteAutoRotation("thruster", [0, 0, 1]);
    expect(getThrusterForceDirection(backRot)).toEqual([0, 0, -1]);

    // Bottom face (-Y normal) -> thrusts upward (+Y)
    const bottomRot = getLiteAutoRotation("thruster", [0, -1, 0]);
    expect(getThrusterForceDirection(bottomRot)).toEqual([0, 1, 0]);

    // Top face (+Y normal) -> thrusts downward (-Y)
    const topRot = getLiteAutoRotation("thruster", [0, 1, 0]);
    expect(getThrusterForceDirection(topRot)).toEqual([0, -1, 0]);
  });

  it("generates full 3D open sockets with Mirror X pairing", () => {
    const parts = createTrialStarterParts("wrecking_ball");
    const sockets = getLiteSockets(parts, "cube", true);

    expect(sockets.length).toBeGreaterThan(6);
    const sideSocket = sockets.find((s) => s.position[0] !== 0);
    expect(sideSocket).toBeDefined();
    expect(sideSocket?.mirrorPosition).toEqual([
      -sideSocket!.position[0],
      sideSocket!.position[1],
      sideSocket!.position[2],
    ]);
  });

  it("never removes the Core and prunes disconnected branches", () => {
    const parts = createTrialStarterParts("canyon_jump");
    // Attempting to delete cockpit does nothing
    expect(Object.keys(removeLitePartAndPrune(parts, "core")).length).toBe(
      Object.keys(parts).length
    );

    // Deleting f_back should also prune t_back (which was only attached to f_back)
    const pruned = removeLitePartAndPrune(parts, "f_back");
    expect(pruned.f_back).toBeUndefined();
    expect(pruned.t_back).toBeUndefined();
    expect(pruned.core).toBeDefined();
  });

  it("computes center of mass and diagnostics for all 4 trials", () => {
    for (const trial of PROVING_TRIALS) {
      const parts = trial.starterParts();
      const diag = analyzeContraption(parts);
      expect(diag.partCount).toBeGreaterThanOrEqual(4);
      expect(diag.totalMass).toBeGreaterThan(0);
      expect(diag.stability).toBeGreaterThanOrEqual(0);
      expect(diag.stability).toBeLessThanOrEqual(1);
    }
  });
});

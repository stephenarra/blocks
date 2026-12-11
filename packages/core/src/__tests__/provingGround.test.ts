import { describe, expect, it } from "vitest";
import {
  analyzeContraption,
  createBlankCoreParts,
  createTrialStarterParts,
  getLiteAutoRotation,
  getLiteSockets,
  getThrusterForceDirection,
  LITE_BUILD_BOUNDS,
  normalizePartsToFloor,
  PROVING_TRIALS,
  removeLitePartAndPrune,
} from "../modes/provingGround";
import { findWheelSuspensionHost } from "../sockets";
import { rotateVectorByQuarterTurn } from "../parts";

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

  it("points armor slopes outward and hangs every starter wheel off the chassis", () => {
    expect(rotateVectorByQuarterTurn([1, 0, 0], getLiteAutoRotation("wedge", [0, 0, -1]))).toEqual([0, 0, -1]);
    expect(rotateVectorByQuarterTurn([1, 0, 0], getLiteAutoRotation("wedge", [-1, 0, 0]))).toEqual([-1, 0, 0]);
    expect(rotateVectorByQuarterTurn([1, 0, 0], getLiteAutoRotation("wedge", [0, 1, 0]))).toEqual([0, 1, 0]);
    expect(getLiteAutoRotation("wheel", [1, 0, 0])).toEqual([0, 0, 0]);

    for (const trial of PROVING_TRIALS) {
      const parts = trial.starterParts();
      for (const [id, part] of Object.entries(parts)) {
        if (part.kind !== "wheel") continue;
        expect(findWheelSuspensionHost(parts, id), `${trial.id}:${id}`).toBeDefined();
      }
    }
  });

  it("hangs wheel wells one cell below a ground-level cockpit", () => {
    const parts = createBlankCoreParts();
    const sockets = getLiteSockets(parts, "wheel", true);
    const sideWell = sockets.find((socket) => socket.position.join(",") === "1,-1,0");
    const corner = sockets.find((socket) => socket.position.join(",") === "1,-1,-1");
    expect(sideWell?.autoRotation).toEqual([0, 0, 0]);
    expect(sideWell?.mirrorPosition).toEqual([-1, -1, 0]);
    expect(corner?.mirrorPosition).toEqual([-1, -1, -1]);
    expect(getLiteSockets(parts, "cube", false).some((socket) => socket.position[1] < 0)).toBe(false);

    // Snapping into a y = -1 well normalizes the contraption back onto y >= 0.
    const snapped = normalizePartsToFloor({
      ...parts,
      w_r: { ...parts.core!, kind: "wheel", position: sideWell!.position },
    });
    expect(snapped.w_r?.position).toEqual([1, 0, 0]);
    expect(snapped.core?.position).toEqual([0, 1, 0]);

    // When a contraption already touches maxY, do not offer under-floor wells that
    // would push parts above maxY on lift.
    const tall = {
      ...parts,
      top: { ...parts.core!, kind: "cube", position: [0, LITE_BUILD_BOUNDS.maxY, 0] as [number, number, number] },
    };
    expect(getLiteSockets(tall, "wheel", false).some((socket) => socket.position[1] < 0)).toBe(false);
  });

  it("offers boulder wheel wells and hangs them from the nearer rail", () => {
    const parts = createTrialStarterParts("boulder_push");
    delete parts.w_fl;
    delete parts.w_fr;
    delete parts.w_bl;
    delete parts.w_br;

    const sockets = getLiteSockets(parts, "wheel", true);
    const frontLeft = sockets.find(
      (socket) => socket.position[0] === -1 && socket.position[1] === 0 && socket.position[2] === -1
    );
    expect(frontLeft?.autoRotation).toEqual([0, 0, 0]);
    expect(frontLeft?.hostPartId).toBe("f_front");
    expect(frontLeft?.mirrorPosition).toEqual([1, 0, -1]);
    expect(frontLeft?.mirrorRotation).toEqual([0, 0, 0]);

    const raisedCore = { core: parts.core! };
    const wells = getLiteSockets(raisedCore, "wheel", false);
    expect(
      wells.some((socket) => socket.position[0] === -1 && socket.position[1] === 0 && socket.position[2] === -1)
    ).toBe(true);
    expect(
      wells.some((socket) => socket.position[0] === -1 && socket.position[1] === 0 && socket.position[2] === 0)
    ).toBe(true);
    // Straight ahead, and a same-height diagonal, are not wheel mounts.
    expect(wells.some((socket) => socket.position[0] === 0 && socket.position[2] === -1)).toBe(false);
    expect(
      wells.some((socket) => socket.position[0] === -1 && socket.position[1] === 1 && socket.position[2] === -1)
    ).toBe(false);

    const withRail = {
      ...raisedCore,
      rail: { ...parts.core!, kind: "cube" as const, position: [1, 1, 0] as [number, number, number] },
    };
    const underRail = getLiteSockets(withRail, "wheel", false).find(
      (socket) => socket.position[0] === 1 && socket.position[1] === 0 && socket.position[2] === 0
    );
    expect(underRail?.hostPartId).toBe("rail");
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

  it("keeps a corner wheel whose strut still reaches the core", () => {
    const parts = createTrialStarterParts("canyon_jump");
    const pruned = removeLitePartAndPrune(parts, "f_front");
    expect(pruned.w_fl).toBeDefined();
    expect(pruned.f_front).toBeUndefined();

    const orphan = {
      ...parts,
      loose: {
        ...parts.w_fl!,
        position: [4, 0, 4] as [number, number, number],
      },
    };
    expect(removeLitePartAndPrune(orphan, "f_back").loose).toBeUndefined();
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

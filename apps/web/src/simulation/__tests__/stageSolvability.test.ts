import { describe, expect, it } from "vitest";
import {
  createTrialStarterParts,
  DEFAULT_LAYER_ID,
  getProvingTrial,
  LITE_BUILD_BOUNDS,
  LITE_MAX_PARTS,
  LITE_PART_SPECS,
  PROVING_TRIALS,
  type LitePartKind,
  type Part,
  type Position,
  type ProvingTrialId,
  type QuarterTurn,
} from "@blocks/core";
import {
  ProvingGroundSimulation,
  type PilotControls,
  type ProvingSimSnapshot,
} from "../provingGroundSim";

type PilotPolicy = (snap: ProvingSimSnapshot) => PilotControls;

const makePart = (
  kind: LitePartKind,
  position: Position,
  rotation: QuarterTurn = [0, 0, 0]
): Part => {
  const spec = LITE_PART_SPECS[kind];
  return {
    kind,
    position,
    rotation,
    color: spec.color,
    material: spec.material,
    layer: DEFAULT_LAYER_ID,
  };
};

const assertValidLiteBuild = (parts: Record<string, Part>) => {
  const list = Object.values(parts);
  expect(list.length).toBeGreaterThan(0);
  expect(list.length).toBeLessThanOrEqual(LITE_MAX_PARTS);
  expect(list.some((p) => p.kind === "cockpit")).toBe(true);
  for (const p of list) {
    expect(p.position[0]).toBeGreaterThanOrEqual(LITE_BUILD_BOUNDS.minX);
    expect(p.position[0]).toBeLessThanOrEqual(LITE_BUILD_BOUNDS.maxX);
    expect(p.position[1]).toBeGreaterThanOrEqual(LITE_BUILD_BOUNDS.minY);
    expect(p.position[1]).toBeLessThanOrEqual(LITE_BUILD_BOUNDS.maxY);
    expect(p.position[2]).toBeGreaterThanOrEqual(LITE_BUILD_BOUNDS.minZ);
    expect(p.position[2]).toBeLessThanOrEqual(LITE_BUILD_BOUNDS.maxZ);
  }
};

const runTrial = async (
  trialId: ProvingTrialId,
  parts: Record<string, Part>,
  policy: PilotPolicy
): Promise<ProvingSimSnapshot> => {
  assertValidLiteBuild(parts);
  const trial = getProvingTrial(trialId);
  const sim = await ProvingGroundSimulation.create(trialId, parts);
  let snap = sim.getSnapshot();
  const maxSteps = Math.ceil((trial.durationSec + 1) * 60);

  for (let i = 0; i < maxSteps; i++) {
    snap = sim.step(1 / 60, policy(snap));
    if (snap.status !== "running") break;
  }

  sim.dispose();
  return snap;
};

/** Valid upgraded contraption for Wrecking Ball (wide heavy armored anchor + top downforce thrusters) */
const createWreckingBallSolution = (): Record<string, Part> => ({
  core: makePart("cockpit", [0, 1, 0]),
  b_c: makePart("cube", [0, 0, 0]),
  a_l1: makePart("wedge", [-1, 0, 0], [0, 1, 0]),
  a_l2: makePart("wedge", [-2, 0, 0], [0, 1, 0]),
  a_r1: makePart("wedge", [1, 0, 0], [0, 3, 0]),
  a_r2: makePart("wedge", [2, 0, 0], [0, 3, 0]),
  a_f: makePart("wedge", [0, 0, -1], [0, 0, 0]),
  a_b: makePart("wedge", [0, 0, 1], [0, 2, 0]),
  a_fl: makePart("wedge", [-1, 0, -1], [0, 1, 0]),
  a_fr: makePart("wedge", [1, 0, -1], [0, 3, 0]),
  a_bl: makePart("wedge", [-1, 0, 1], [0, 1, 0]),
  a_br: makePart("wedge", [1, 0, 1], [0, 3, 0]),
  // Top downforce thrusters (exhaust +Y -> pushes down -Y) + left counter-thrust (-X)
  down_c: makePart("thruster", [0, 2, 0], [3, 0, 0]),
  down_l: makePart("thruster", [-1, 1, 0], [3, 0, 0]),
  down_r: makePart("thruster", [1, 1, 0], [3, 0, 0]),
});

/** Valid upgraded contraption for 16m Drop Test (wide bumper landing cage + bottom retro-thrusters) */
const createEggDropSolution = (): Record<string, Part> => ({
  core: makePart("cockpit", [0, 1, 0]),
  f_l: makePart("cube", [-1, 1, 0]),
  f_r: makePart("cube", [1, 1, 0]),
  f_f: makePart("cube", [0, 1, -1]),
  f_b: makePart("cube", [0, 1, 1]),
  bmp_fl: makePart("bumper", [-1, 0, -1], [2, 0, 0]),
  bmp_fr: makePart("bumper", [1, 0, -1], [2, 0, 0]),
  bmp_bl: makePart("bumper", [-1, 0, 1], [2, 0, 0]),
  bmp_br: makePart("bumper", [1, 0, 1], [2, 0, 0]),
  retro_l: makePart("thruster", [-1, 0, 0], [1, 0, 0]),
  retro_r: makePart("thruster", [1, 0, 0], [1, 0, 0]),
});

describe("Stage Runner Solvability Verification (all 9 stages)", () => {
  const solutions: Record<
    ProvingTrialId,
    { parts: () => Record<string, Part>; policy: PilotPolicy }
  > = {
    battle_bots: {
      parts: () => createTrialStarterParts("battle_bots"),
      policy: (s) => {
        if (!s.rival) return { boost: true, steer: 0, pitch: 1 };
        const dx = s.rival.position[0] - s.contraption.position[0];
        return {
          boost: true,
          steer: Math.abs(dx) > 0.6 ? Math.sign(dx) : 0,
          pitch: 1,
        };
      },
    },
    sky_hoops: {
      parts: () => createTrialStarterParts("sky_hoops"),
      policy: (s) => {
        const trial = getProvingTrial("sky_hoops");
        const nextHoop = trial.hoops?.find(
          (h) => !s.clearedHoopIds.includes(h.id)
        );
        if (!nextHoop) return { boost: false, steer: 0, pitch: 0 };
        const dx = nextHoop.position[0] - s.contraption.position[0];
        const dy = nextHoop.position[1] - s.contraption.position[1];
        // Boost on runway takeoff, then cruise smoothly so you can bank cleanly through all 3 hoops
        const onRunway = s.contraption.position[2] > 0;
        return {
          boost: onRunway,
          steer: Math.abs(dx) > 0.5 ? Math.sign(dx) : 0,
          pitch: dy > 0.4 ? 1 : dy < -0.6 ? -1 : 0,
        };
      },
    },
    harbor_crossing: {
      parts: () => createTrialStarterParts("harbor_crossing"),
      policy: (s) => {
        const [x, , z] = s.contraption.position;
        let targetX = 0;
        if (z > -4 && z < 4) targetX = 1.6;
        else if (z <= -4 && z > -13) targetX = -1.2;
        const dx = targetX - x;
        return {
          boost: true,
          steer: Math.abs(dx) > 0.4 ? Math.sign(dx) : 0,
          pitch: 1,
        };
      },
    },
    windmill_gauntlet: {
      parts: () => createTrialStarterParts("windmill_gauntlet"),
      policy: (s) => {
        // Weave right (+X) past Windmill 1 (hub at x=-1.6, z=4.5), then left (-X) past Windmill 2 (hub at x=+1.6, z=-5.5)
        const [x, , z] = s.contraption.position;
        const [qx, qy, qz, qw] = s.contraption.quaternion;
        // Forward -Z rotated by quaternion: fx = -2*(qx*qz + qw*qy), fz = -(1 - 2*(qx*qx + qy*qy))
        const fx = -2 * (qx * qz + qw * qy);
        const fz = -(1 - 2 * (qx * qx + qy * qy));
        const yaw = Math.atan2(fx, -fz); // + when nose points +X (right)
        const targetX = z > 3.0 ? 3.8 : z > -7.5 ? -3.8 : 0;
        const desiredYaw = Math.max(-0.55, Math.min(0.55, (targetX - x) * 0.25));
        const err = desiredYaw - yaw;
        return {
          boost: z < 3.0 && z > -7.5 ? false : true,
          steer: Math.abs(err) > 0.06 ? Math.sign(err) : 0,
          pitch: 1,
        };
      },
    },
    orbital_pad: {
      parts: () => createTrialStarterParts("orbital_pad"),
      policy: (s) => {
        const [x, y, z] = s.contraption.position;
        const dx = 6 - x;
        const dz = -20 - z;
        const overPad = Math.abs(dx) < 3.6 && Math.abs(dz) < 3.6;
        // Climb to cruising altitude 11.5m, translate over pad, then cut thrust to settle softly!
        const boost = overPad ? y < 9.3 : y < 11.2;
        return {
          boost,
          steer: Math.abs(dx) > 0.9 ? Math.sign(dx) : 0,
          pitch: Math.abs(dz) > 0.9 ? -Math.sign(dz) : 0,
        };
      },
    },
    canyon_jump: {
      parts: () => createTrialStarterParts("canyon_jump"),
      policy: (s) => ({
        boost: true,
        steer: s.contraption.position[0] > 0.5 ? -1 : 0,
        pitch: 1,
      }),
    },
    wrecking_ball: {
      parts: createWreckingBallSolution,
      policy: () => ({ boost: false, steer: 0, pitch: 0 }),
    },
    egg_drop: {
      parts: createEggDropSolution,
      policy: () => ({ boost: false, steer: 0, pitch: 0 }),
    },
    boulder_push: {
      parts: () => createTrialStarterParts("boulder_push"),
      policy: () => ({ boost: true, steer: 0, pitch: 1 }),
    },
  };

  for (const trial of PROVING_TRIALS) {
    it(`verifies "${trial.name}" (${trial.id}) is solvable in Rapier 3D`, async () => {
      const cfg = solutions[trial.id];
      const snap = await runTrial(trial.id, cfg.parts(), cfg.policy);
      expect(
        snap.status,
        `${trial.id} ended ${snap.status} at t=${snap.elapsed.toFixed(1)}s pos=[${snap.contraption.position.map((n) => n.toFixed(1)).join(",")}] hoops=${snap.clearedHoopIds.length}: ${snap.outcomeReason ?? ""}`
      ).toBe("won");
    });
  }

  it("verifies build-puzzle stages (Wrecking Ball & 16m Drop Test) challenge un-upgraded starters", async () => {
    const wbSnap = await runTrial(
      "wrecking_ball",
      createTrialStarterParts("wrecking_ball"),
      () => ({ boost: false, steer: 0, pitch: 0 })
    );
    expect(wbSnap.status).toBe("failed");

    const eggSnap = await runTrial(
      "egg_drop",
      createTrialStarterParts("egg_drop"),
      () => ({ boost: false, steer: 0, pitch: 0 })
    );
    expect(eggSnap.status).toBe("failed");
  });
});

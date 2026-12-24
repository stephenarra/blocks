import { describe, expect, it } from "vitest";

import {
  CRATE_EXERCISE_DURATION,
  CRATE_EXERCISE_LAYOUT,
  CRATE_EXERCISE_PHASES,
  CRATE_EXERCISE_PHASE_STARTS,
  createCrateExercisePose,
  createCrateExerciseStatus,
  evaluateCrateExercise,
  snapshotCrateExercise,
  type CrateExercisePose,
} from "../studio/studioCrateExercise";

function phaseStart(phase: string): number {
  const index = CRATE_EXERCISE_PHASES.findIndex((entry) => entry.phase === phase);
  expect(index).toBeGreaterThanOrEqual(0);
  return CRATE_EXERCISE_PHASE_STARTS[index]!;
}

function phaseMid(phase: string): number {
  const index = CRATE_EXERCISE_PHASES.findIndex((entry) => entry.phase === phase);
  const def = CRATE_EXERCISE_PHASES[index]!;
  return phaseStart(phase) + def.duration * 0.5;
}

function at(time: number): CrateExercisePose {
  return evaluateCrateExercise(time, createCrateExercisePose());
}

describe("studio crate exercise timeline", () => {
  it("defines the ordered benchmark beats with contiguous starts", () => {
    expect(CRATE_EXERCISE_PHASES.map((entry) => entry.phase)).toEqual([
      "ready",
      "approach",
      "anticipate",
      "grip",
      "lift",
      "carry",
      "turn",
      "lower",
      "release",
      "depart",
      "settled",
    ]);
    let running = 0;
    CRATE_EXERCISE_PHASES.forEach((entry, index) => {
      expect(CRATE_EXERCISE_PHASE_STARTS[index]).toBeCloseTo(running, 8);
      expect(entry.duration).toBeGreaterThan(0);
      expect(entry.label.length).toBeGreaterThan(0);
      running += entry.duration;
    });
    expect(CRATE_EXERCISE_DURATION).toBeCloseTo(running, 8);
    expect(createCrateExerciseStatus().duration).toBeCloseTo(running, 8);
  });

  it("clamps invalid times and stays deterministic in a reused pose", () => {
    const pose = createCrateExercisePose();
    const first = evaluateCrateExercise(Number.NaN, pose);
    expect(first).toBe(pose);
    expect(pose.time).toBe(0);
    expect(pose.phase).toBe("ready");
    expect(evaluateCrateExercise(-5, pose).time).toBe(0);
    const end = evaluateCrateExercise(999, pose);
    expect(end.time).toBeCloseTo(CRATE_EXERCISE_DURATION, 8);
    expect(end.phase).toBe("settled");
    expect(end.completed).toBe(true);
    const again = evaluateCrateExercise(999, createCrateExercisePose());
    expect(again.crateX).toBeCloseTo(end.crateX, 8);
    expect(again.crateZ).toBeCloseTo(end.crateZ, 8);
  });

  it("approaches the grounded crate, anticipates and grips before lifting", () => {
    const start = at(0);
    expect(start.phase).toBe("ready");
    expect(start.crateGrounded).toBe(true);
    expect(start.crateY).toBe(0);
    expect(start.actorX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.actorStart.x, 6);
    expect(start.actorZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.actorStart.z, 6);
    expect(start.handContact).toBe(false);

    const approachMid = at(phaseMid("approach"));
    expect(approachMid.phase).toBe("approach");
    expect(approachMid.actorAnim).toBe("walk");
    expect(approachMid.crateGrounded).toBe(true);
    expect(approachMid.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateStart.x, 6);
    expect(approachMid.separation).toBeLessThan(start.separation);

    const anticipateMid = at(phaseMid("anticipate"));
    expect(anticipateMid.phase).toBe("anticipate");
    expect(anticipateMid.actorCrouch).toBeGreaterThan(0.4);
    expect(anticipateMid.anticipation).toBeGreaterThan(0.5);
    expect(anticipateMid.crateGrounded).toBe(true);
    expect(anticipateMid.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateStart.x, 6);

    const grip = at(phaseMid("grip"));
    expect(grip.phase).toBe("grip");
    expect(grip.actorCrouch).toBeGreaterThan(0.85);
    expect(grip.anticipation).toBe(1);
    expect(grip.handContact).toBe(true);
    expect(grip.leftHandContact).toBe(true);
    expect(grip.rightHandContact).toBe(true);
    expect(grip.crateGrounded).toBe(true);
    expect(grip.groundHold).toBe(true);
    expect(grip.crateY).toBe(0);
    expect(grip.separation).toBeCloseTo(0.25, 2);
  });

  it("lifts with weight transfer, carries weighted, turns, and sets down", () => {
    const liftMid = at(phaseMid("lift"));
    expect(liftMid.phase).toBe("lift");
    expect(liftMid.crateY).toBeGreaterThan(0);
    expect(liftMid.crateGrounded).toBe(false);
    expect(liftMid.crateHoldBlend).toBeGreaterThan(0.1);
    expect(liftMid.crateHoldBlend).toBeLessThan(0.95);
    expect(liftMid.weightTransfer).toBeGreaterThan(0.2);
    expect(liftMid.actorCrouch).toBeGreaterThan(0.2);
    expect(liftMid.handContact).toBe(true);

    const carryStart = at(phaseStart("carry") + 0.01);
    const carryMid = at(phaseMid("carry"));
    const carryEnd = at(phaseStart("carry") + CRATE_EXERCISE_PHASES[5]!.duration - 0.01);
    expect(carryMid.phase).toBe("carry");
    expect(carryMid.actorWeight).toBe(1);
    expect(carryMid.weightTransfer).toBe(1);
    expect(carryMid.crateHeld).toBe(true);
    expect(carryMid.crateGrounded).toBe(false);
    expect(carryMid.crateY).toBeGreaterThan(0.05);
    expect(carryMid.handContact).toBe(true);
    expect(carryMid.separation).toBeCloseTo(0.25, 2);
    expect(carryEnd.crateX).not.toBeCloseTo(carryStart.crateX, 3);
    expect(carryEnd.actorX).not.toBeCloseTo(carryStart.actorX, 3);

    const turnMid = at(phaseMid("turn"));
    const turnEnd = at(phaseStart("lower") + 0.001);
    expect(turnMid.phase).toBe("turn");
    expect(turnMid.crateHeld).toBe(true);
    expect(turnMid.crateYaw).toBeCloseTo(turnMid.actorYaw, 6);
    expect(turnMid.weightTransfer).toBe(1);
    expect(turnEnd.actorYaw).toBeCloseTo(CRATE_EXERCISE_LAYOUT.turnYaw, 4);
    expect(turnEnd.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.x, 3);
    expect(turnEnd.crateZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.z, 3);

    const lowerMid = at(phaseMid("lower"));
    expect(lowerMid.phase).toBe("lower");
    expect(lowerMid.crateY).toBeGreaterThan(0);
    expect(lowerMid.crateHoldBlend).toBeGreaterThan(0.1);
    expect(lowerMid.crateHoldBlend).toBeLessThan(0.9);
    expect(lowerMid.actorCrouch).toBeGreaterThan(0.3);
    expect(lowerMid.handContact).toBe(true);

    const lowerEnd = at(
      phaseStart("lower") + CRATE_EXERCISE_PHASES[7]!.duration - 0.001
    );
    expect(lowerEnd.crateGrounded).toBe(true);
    expect(lowerEnd.crateY).toBe(0);
    expect(lowerEnd.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.x, 5);
    expect(lowerEnd.crateZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.z, 5);
    expect(lowerEnd.handContact).toBe(true);
  });

  it("releases, steps away empty-handed and leaves the crate grounded", () => {
    const releaseStart = at(phaseStart("release") + 0.01);
    const releaseMid = at(phaseMid("release"));
    expect(releaseStart.crateGrounded).toBe(true);
    expect(releaseMid.crateGrounded).toBe(true);
    const releaseEnd = at(
      phaseStart("release") + CRATE_EXERCISE_PHASES[8]!.duration - 0.01
    );
    expect(releaseEnd.crateGrounded).toBe(true);
    expect(releaseEnd.handContact).toBe(false);
    expect(releaseEnd.released).toBe(true);
    expect(releaseEnd.emptyHanded).toBe(true);

    const departed = at(
      phaseStart("depart") + CRATE_EXERCISE_PHASES[9]!.duration - 0.01
    );
    expect(departed.phase).toBe("depart");
    expect(departed.crateGrounded).toBe(true);
    expect(departed.groundHold).toBe(true);
    expect(departed.handContact).toBe(false);
    expect(departed.emptyHanded).toBe(true);
    expect(departed.actorYaw).toBeCloseTo(CRATE_EXERCISE_LAYOUT.departYaw, 4);
    expect(departed.actorX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.actorFinal.x, 3);
    expect(departed.actorZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.actorFinal.z, 3);
    expect(departed.separation).toBeGreaterThan(0.35);
    expect(departed.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.x, 5);
    expect(departed.crateZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.z, 5);

    const settled = at(CRATE_EXERCISE_DURATION);
    expect(settled.phase).toBe("settled");
    expect(settled.completed).toBe(true);
    expect(settled.crateGrounded).toBe(true);
    expect(settled.handContact).toBe(false);
    expect(settled.emptyHanded).toBe(true);
    expect(settled.actorAnim).toBe("idle");
    expect(settled.separation).toBeGreaterThan(0.35);
    expect(settled.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.x, 5);
    expect(settled.crateZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.z, 5);
  });

  it("keeps the crate grounded on its anchor before pickup and after set-down", () => {
    const before = [
      at(0),
      at(phaseMid("approach")),
      at(phaseMid("anticipate")),
      at(phaseMid("grip")),
    ];
    for (const pose of before) {
      expect(pose.crateGrounded).toBe(true);
      expect(pose.groundHold).toBe(true);
      expect(pose.crateY).toBe(0);
      expect(pose.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateStart.x, 6);
      expect(pose.crateZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateStart.z, 6);
    }
    const after = [
      at(phaseStart("release") + 0.35),
      at(phaseMid("depart")),
      at(CRATE_EXERCISE_DURATION),
    ];
    for (const pose of after) {
      expect(pose.crateGrounded).toBe(true);
      expect(pose.groundHold).toBe(true);
      expect(pose.crateY).toBe(0);
      expect(pose.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.x, 6);
      expect(pose.crateZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.z, 6);
    }
    // Crate elevation is never negative anywhere across the timeline.
    for (let t = 0; t <= CRATE_EXERCISE_DURATION; t += 0.25) {
      expect(at(t).crateY).toBeGreaterThanOrEqual(0);
    }
  });

  it("snapshots readable status fields for tests and HUD proof", () => {
    const snap = snapshotCrateExercise(at(phaseMid("carry")));
    expect(snap.phaseLabel).toBe("Weighted carry");
    expect(snap.weightTransfer).toBe(1);
    expect(snap.crateGrounded).toBe(false);
    expect(snap.handContact).toBe(true);
    expect(snap.emptyHanded).toBe(false);
    expect(snap.separation).toBeCloseTo(0.25, 2);
    const inactive = createCrateExerciseStatus();
    expect(inactive.active).toBe(false);
    expect(inactive.phase).toBe("ready");
    expect(inactive.crateGrounded).toBe(true);
    expect(inactive.groundHold).toBe(true);
  });
});

import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  scene: null as THREE.Group | null,
  animations: [] as THREE.AnimationClip[],
}));

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => {
  class MockGLTFLoader {
    setMeshoptDecoder(_decoder: unknown): void {
      // no-op for tests
    }
    loadAsync(_url: string): Promise<{
      scene: THREE.Group;
      animations: THREE.AnimationClip[];
    }> {
      if (!mock.scene) return Promise.reject(new Error("missing scene"));
      return Promise.resolve({
        scene: mock.scene,
        animations: mock.animations,
      });
    }
  }
  return { GLTFLoader: MockGLTFLoader };
});

import { createFigurineCritter } from "../critters/figurineCritter";
import {
  CRATE_EXERCISE_DURATION,
  CRATE_EXERCISE_LAYOUT,
  CRATE_EXERCISE_PHASES,
  CRATE_EXERCISE_PHASE_STARTS,
} from "../studio/studioCrateExercise";
import {
  createStudioCritterStage,
  type StudioCritterStage,
} from "../studio/studioCritterStage";

function makeCritterScene(): {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
} {
  const scene = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = "mixamorigHips";
  hips.position.set(0, 1, 0);
  scene.add(hips);
  const spine = new THREE.Bone();
  spine.name = "mixamorigSpine";
  spine.position.set(0, 0.35, 0);
  hips.add(spine);
  const head = new THREE.Bone();
  head.name = "mixamorigHead";
  head.position.set(0, 0.45, 0);
  spine.add(head);
  const rightArm = new THREE.Bone();
  rightArm.name = "mixamorigRightArm";
  rightArm.position.set(-0.3, 0.3, 0);
  spine.add(rightArm);
  const leftArm = new THREE.Bone();
  leftArm.name = "mixamorigLeftArm";
  leftArm.position.set(0.3, 0.3, 0);
  spine.add(leftArm);
  const rightHand = new THREE.Bone();
  rightHand.name = "mixamorigRightHand";
  rightHand.position.set(0, -0.35, 0.1);
  rightArm.add(rightHand);
  const leftHand = new THREE.Bone();
  leftHand.name = "mixamorigLeftHand";
  leftHand.position.set(0, -0.35, 0.1);
  leftArm.add(leftHand);
  const leftFoot = new THREE.Bone();
  leftFoot.name = "mixamorigLeftFoot";
  leftFoot.position.set(0.15, -1, 0.05);
  hips.add(leftFoot);
  const rightFoot = new THREE.Bone();
  rightFoot.name = "mixamorigRightFoot";
  rightFoot.position.set(-0.15, -1, 0.05);
  hips.add(rightFoot);
  const geometry = new THREE.BoxGeometry(0.8, 2, 0.5);
  geometry.translate(0, 1, 0);
  const body = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  body.name = "Critter_Body";
  scene.add(body);
  return {
    scene,
    animations: [
      new THREE.AnimationClip("Idle", 1, []),
      new THREE.AnimationClip("Walk", 1, []),
      new THREE.AnimationClip("Carry", 1, []),
    ],
  };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function phaseMid(phase: string): number {
  const index = CRATE_EXERCISE_PHASES.findIndex((entry) => entry.phase === phase);
  const def = CRATE_EXERCISE_PHASES[index]!;
  return CRATE_EXERCISE_PHASE_STARTS[index]! + def.duration * 0.5;
}

const STAGE_TIMES: Record<string, number> = {
  grip: phaseMid("grip"),
  lift: phaseMid("lift"),
  carry: phaseMid("carry"),
  turn: phaseMid("turn"),
  lower: phaseMid("lower"),
  release: phaseMid("release"),
  depart: phaseMid("depart"),
  settled: CRATE_EXERCISE_DURATION,
};

async function mountStage(
  url = "/models/village/hero/rabbit-mixamo.glb"
): Promise<StudioCritterStage> {
  const critter = createFigurineCritter(url, {
    includeBase: false,
    initialAnim: "idle",
    initialProp: "basket",
    useSkeletalClips: true,
    useGlbProps: false,
    includeInkOutline: false,
    modelCastShadow: false,
  });
  await flush();
  const stage = createStudioCritterStage(critter, {
    initialAnim: "idle",
    initialProp: "basket",
  });
  stage.setWorkshop({ playing: false, speed: 1, weight: 0.25, contact: true });
  return stage;
}

beforeAll(() => {
  const built = makeCritterScene();
  mock.scene = built.scene;
  mock.animations = built.animations;
  vi.stubGlobal("window", { devicePixelRatio: 1 });
});

afterAll(() => {
  vi.unstubAllGlobals();
  mock.scene = null;
  mock.animations = [];
});

describe("studio critter crate stage", () => {
  it("hides the crate while idle and preserves user prop/anim across the exercise", async () => {
    const stage = await mountStage();
    const crate = stage.group.getObjectByName("StudioSlattedCrate")!;
    const actor = stage.group.getObjectByName("FigurineCritterRoot")!;
    const basket = stage.group.getObjectByName("CarriedProp_basket")!;
    expect(crate.visible).toBe(false);
    expect(actor.position.length()).toBe(0);

    const listener = vi.fn();
    stage.setCrateExerciseListener(listener);
    expect(listener).toHaveBeenCalled();
    const initialStatus = stage.getCrateExerciseState();
    expect(initialStatus.active).toBe(false);
    expect(initialStatus.crateGrounded).toBe(true);

    stage.setAnim("walk");
    stage.setProp("basket");
    stage.setCrateExercise({ active: true, time: STAGE_TIMES.grip });
    expect(crate.visible).toBe(true);
    expect(basket.visible).toBe(false);
    expect(stage.getCrateExerciseState()).toMatchObject({
      active: true,
      phase: "grip",
      crateGrounded: true,
      handContact: true,
      actorPropVisible: false,
    });

    // User prop changes while running stay deferred until exercise exit.
    stage.setProp("timber");
    expect(stage.group.getObjectByName("CarriedProp_timber")!.visible).toBe(false);
    stage.setCrateExercise({ active: false });
    expect(crate.visible).toBe(false);
    expect(actor.position.length()).toBe(0);
    expect(stage.group.getObjectByName("CarriedProp_timber")!.visible).toBe(true);
    expect(stage.getCrateExerciseState().active).toBe(false);
    expect(stage.getGesture()).toBe("none");
    stage.dispose();
  });

  it("tracks hand contact, lifts, carries weighted, sets down and departs empty-handed", async () => {
    const stage = await mountStage();
    stage.setCrateExercise({ active: true, time: STAGE_TIMES.grip });
    stage.update(0.1, 0, 0);
    const grip = stage.getCrateExerciseState();
    expect(grip.phase).toBe("grip");
    expect(grip.crateGrounded).toBe(true);
    expect(grip.crateY).toBe(0);
    expect(grip.handContact).toBe(true);
    expect(grip.handContactDistance).not.toBeNull();
    expect(grip.handContactDistance!).toBeLessThan(0.3);

    stage.setCrateExercise({ active: true, time: STAGE_TIMES.lift });
    stage.update(0.2, 0, 0);
    const lift = stage.getCrateExerciseState();
    expect(lift.phase).toBe("lift");
    expect(lift.crateY).toBeGreaterThan(0);
    expect(lift.crateGrounded).toBe(false);
    expect(lift.weightTransfer).toBeGreaterThan(0.2);

    stage.setCrateExercise({ active: true, time: STAGE_TIMES.carry });
    stage.update(0.3, 0, 0);
    const carry = stage.getCrateExerciseState();
    expect(carry.phase).toBe("carry");
    expect(carry.actorWeight).toBe(1);
    expect(carry.weightTransfer).toBe(1);
    expect(carry.crateHeld).toBe(true);
    expect(carry.crateGrounded).toBe(false);
    expect(carry.handContact).toBe(true);
    expect(carry.handContactDistance).toBeCloseTo(0, 4);
    expect(carry.actorPropVisible).toBe(false);

    stage.setCrateExercise({ active: true, time: STAGE_TIMES.turn });
    stage.update(0.4, 0, 0);
    const turn = stage.getCrateExerciseState();
    expect(turn.phase).toBe("turn");
    expect(turn.crateHeld).toBe(true);
    expect(turn.handContact).toBe(true);
    expect(turn.crateYaw).not.toBeCloseTo(carry.crateYaw, 2);

    stage.setCrateExercise({ active: true, time: STAGE_TIMES.release });
    stage.update(0.5, 0, 0);
    const release = stage.getCrateExerciseState();
    expect(release.phase).toBe("release");
    expect(release.crateGrounded).toBe(true);
    expect(release.crateY).toBe(0);

    stage.setCrateExercise({ active: true, time: STAGE_TIMES.settled });
    stage.update(0.6, 0, 0);
    const settled = stage.getCrateExerciseState();
    expect(settled.phase).toBe("settled");
    expect(settled.completed).toBe(true);
    expect(settled.crateGrounded).toBe(true);
    expect(settled.groundHold).toBe(true);
    expect(settled.crateY).toBe(0);
    expect(settled.handContact).toBe(false);
    expect(settled.emptyHanded).toBe(true);
    expect(settled.actorPropVisible).toBe(false);
    expect(settled.separation).toBeGreaterThan(0.35);
    expect(settled.handContactDistance!).toBeGreaterThan(0.25);
    expect(settled.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.x, 3);
    expect(settled.crateZ).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateFinal.z, 3);
    stage.dispose();
  });

  it("respects pause, speed, replay and species-safe state restore", async () => {
    const stage = await mountStage();
    stage.setWorkshop({ playing: false, speed: 1 });
    stage.setCrateExercise({ active: true, time: STAGE_TIMES.carry });
    stage.update(1, 0.5, 0);
    const paused = stage.getCrateExerciseState();
    expect(paused.playing).toBe(false);
    expect(paused.time).toBeCloseTo(STAGE_TIMES.carry, 4);
    stage.update(2, 0.5, 0);
    const stillPaused = stage.getCrateExerciseState();
    expect(stillPaused.time).toBeCloseTo(paused.time, 6);
    expect(stillPaused.actorX).toBeCloseTo(paused.actorX, 8);
    expect(stillPaused.crateX).toBeCloseTo(paused.crateX, 8);
    expect(stillPaused.crateY).toBeCloseTo(paused.crateY, 8);

    stage.setWorkshop({ playing: true, speed: 0.5 });
    stage.update(2.1, 0.2, 0);
    const slowStep = stage.getCrateExerciseState().time - paused.time;
    expect(slowStep).toBeCloseTo(0.1, 6);

    stage.setWorkshop({ speed: 2 });
    const beforeFast = stage.getCrateExerciseState().time;
    stage.update(2.3, 0.2, 0);
    const fastStep = stage.getCrateExerciseState().time - beforeFast;
    expect(fastStep).toBeCloseTo(0.4, 6);
    expect(fastStep).toBeGreaterThan(slowStep * 3);

    stage.setWorkshop({ playing: false });
    stage.setCrateExercise({ active: true, replay: true });
    const replayed = stage.getCrateExerciseState();
    expect(replayed.time).toBe(0);
    expect(replayed.phase).toBe("ready");
    expect(replayed.completed).toBe(false);
    expect(replayed.actorX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.actorStart.x, 4);
    expect(replayed.crateX).toBeCloseTo(CRATE_EXERCISE_LAYOUT.crateStart.x, 4);
    stage.dispose();

    // Same paused timeline state can be applied to another species stage.
    const rabbit = await mountStage("/models/village/hero/rabbit-mixamo.glb");
    const badger = await mountStage("/models/village/hero/badger-mixamo.glb");
    for (const [target, time] of [
      [rabbit, STAGE_TIMES.grip],
      [badger, STAGE_TIMES.grip],
    ] as const) {
      target.setCrateExercise({ active: true, time });
      target.update(0, 0, 0);
    }
    expect(rabbit.getCrateExerciseState().phase).toBe("grip");
    expect(badger.getCrateExerciseState().phase).toBe("grip");
    expect(badger.getCrateExerciseState().crateGrounded).toBe(true);
    rabbit.dispose();
    badger.dispose();
  });

  it("disposes cleanly and idempotently", async () => {
    const stage = await mountStage();
    stage.setCrateExercise({ active: true, time: phaseMid("carry") });
    stage.update(0, 0, 0);
    stage.dispose();
    expect(stage.group.children.length).toBe(0);
    expect(() => stage.dispose()).not.toThrow();
  });
});

import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  scene: null as THREE.Group | null,
  animations: [] as THREE.AnimationClip[],
  loadCount: 0,
}));

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => {
  class MockGLTFLoader {
    setMeshoptDecoder(_decoder: unknown): void {
      // no-op for tests
    }
    loadAsync(_url: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> {
      mock.loadCount += 1;
      if (!mock.scene) return Promise.reject(new Error("missing scene"));
      return Promise.resolve({
        scene: mock.scene,
        animations: mock.animations,
      });
    }
  }
  return { GLTFLoader: MockGLTFLoader };
});

import {
  clearFigurineCritterGripTargets,
  createFigurineCritter,
  getFigurineCritterVisualHeight,
  setFigurineCritterGripTarget,
} from "../critters/figurineCritter";
import { createCritterRig } from "../critters/critters";
import { CRITTER_GESTURES } from "../critters/critterWorkshop";
import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
} from "../critters/heroCritter";

const ANIMS: CritterAnimState[] = [
  "idle",
  "walk",
  "carry",
  "chat",
  "celebrate",
  "harvest",
];
const PROPS: CritterPropKind[] = ["none", "basket", "lantern", "timber"];
const ACCESSORIES: CritterAccessoryKind[] = [
  "none",
  "sunhat",
  "spectacles",
  "satchel",
];
const STUDIO_URLS = [
  "/models/village/hero/rabbit-mixamo.glb",
  "/models/village/hero/badger-mixamo.glb",
  "/models/village/hero/fox-mixamo.glb",
  "/models/village/hero/mouse-mixamo.glb",
  "/models/village/hero/otter-mixamo.glb",
];

function makeCritterScene(): {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
} {
  const scene = new THREE.Group();
  scene.name = "FigurineRig";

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

  const earL = new THREE.Bone();
  earL.name = "Ear_L";
  earL.position.set(-0.1, 0.2, 0);
  head.add(earL);

  const earR = new THREE.Bone();
  earR.name = "Ear_R";
  earR.position.set(0.1, 0.2, 0);
  head.add(earR);

  const rightArm = new THREE.Bone();
  rightArm.name = "mixamorigRightArm";
  rightArm.position.set(-0.3, 0.3, 0);
  spine.add(rightArm);

  const leftArm = new THREE.Bone();
  leftArm.name = "mixamorigLeftArm";
  leftArm.position.set(0.3, 0.3, 0);
  spine.add(leftArm);

  const rightForeArm = new THREE.Bone();
  rightForeArm.name = "mixamorigRightForeArm";
  rightForeArm.position.set(0, -0.175, 0);
  rightArm.add(rightForeArm);

  const rightHand = new THREE.Bone();
  rightHand.name = "mixamorigRightHand";
  rightHand.position.set(0, -0.175, 0);
  rightForeArm.add(rightHand);

  const leftForeArm = new THREE.Bone();
  leftForeArm.name = "mixamorigLeftForeArm";
  leftForeArm.position.set(0, -0.175, 0);
  leftArm.add(leftForeArm);

  const leftHand = new THREE.Bone();
  leftHand.name = "mixamorigLeftHand";
  leftHand.position.set(0, -0.175, 0);
  leftForeArm.add(leftHand);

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
  const material = new THREE.MeshStandardMaterial();
  const body = new THREE.Mesh(geometry, material);
  body.name = "Critter_Body";
  scene.add(body);

  const walkClip = new THREE.AnimationClip("Walk", 1, [
    new THREE.VectorKeyframeTrack(
      "mixamorigLeftFoot.position",
      [0, 0.5, 1],
      [0.15, -1, 0.05, 0.15, -0.82, 0.05, 0.15, -1, 0.05]
    ),
    new THREE.VectorKeyframeTrack(
      "mixamorigRightFoot.position",
      [0, 0.5, 1],
      [-0.15, -1, 0.05, -0.15, -1, 0.05, -0.15, -0.82, 0.05]
    ),
  ]);
  const idleClip = new THREE.AnimationClip("Idle", 1, []);
  const harvestClip = new THREE.AnimationClip("Harvest", 5.5, [
    new THREE.VectorKeyframeTrack(
      "mixamorigHead.position",
      [0, 2.75, 5.5],
      [0, 0.45, 0, 0, 0.42, 0, 0, 0.45, 0]
    ),
  ]);
  return { scene, animations: [idleClip, walkClip, harvestClip] };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
};

async function mountLoaded(
  url = STUDIO_URLS[0]!,
  options: Parameters<typeof createFigurineCritter>[1] = {}
) {
  const critter = createFigurineCritter(url, {
    includeBase: false,
    useSkeletalClips: true,
    useGlbProps: false,
    includeInkOutline: false,
    modelCastShadow: false,
    ...options,
  });
  await flush();
  return critter;
}

function expectFiniteNode(node: THREE.Object3D): void {
  expect(Number.isFinite(node.position.x)).toBe(true);
  expect(Number.isFinite(node.position.y)).toBe(true);
  expect(Number.isFinite(node.position.z)).toBe(true);
  expect(Number.isFinite(node.quaternion.x)).toBe(true);
  expect(Number.isFinite(node.quaternion.y)).toBe(true);
  expect(Number.isFinite(node.quaternion.z)).toBe(true);
  expect(Number.isFinite(node.quaternion.w)).toBe(true);
  expect(Number.isFinite(node.scale.x)).toBe(true);
  expect(Number.isFinite(node.scale.y)).toBe(true);
  expect(Number.isFinite(node.scale.z)).toBe(true);
}

function lowestFootLocalY(
  critter: ReturnType<typeof createFigurineCritter>
): number {
  const root = critter.group;
  root.updateMatrixWorld(true);
  const left = root.getObjectByName("mixamorigLeftFoot");
  const right = root.getObjectByName("mixamorigRightFoot");
  const tmp = new THREE.Vector3();
  let lowest = Number.POSITIVE_INFINITY;
  for (const foot of [left, right]) {
    if (!foot) continue;
    foot.getWorldPosition(tmp);
    root.worldToLocal(tmp);
    lowest = Math.min(lowest, tmp.y);
  }
  return lowest;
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

describe("figurineCritter animation workshop", () => {
  it("mounts and updates across every studio species, animation, prop, gesture and accessory", async () => {
    let workshopIndex = 0;
    const workshopPresets = [
      { playing: true, speed: 1, weight: 0.25, gazeX: 0, gazeY: 0, propLift: 0, contact: true },
      { playing: true, speed: 1.6, weight: 0.85, gazeX: 0.6, gazeY: -0.4, propLift: 0.7, contact: true },
      { playing: false, speed: 0.5, weight: 0.1, gazeX: -1, gazeY: 1, propLift: 1, contact: false },
      { playing: true, speed: 0.4, weight: 0.55, gazeX: -0.3, gazeY: 0.2, propLift: 0.25, contact: true },
    ] as const;

    for (const url of STUDIO_URLS) {
      const critter = await mountLoaded(url, { initialAnim: "idle", initialProp: "none" });
      expect(critter.getWorkshop).toBeTypeOf("function");
      expect(critter.setGesture).toBeTypeOf("function");
      for (const anim of ANIMS) {
        critter.setAnim(anim);
        for (const prop of PROPS) {
          critter.setProp(prop);
          for (const gesture of CRITTER_GESTURES) {
            critter.setGesture!(gesture, 0.4);
            critter.setWorkshop!(workshopPresets[workshopIndex % workshopPresets.length]!);
            workshopIndex += 1;
            expect(() => critter.update(0.2, 0.016, 0.3)).not.toThrow();
            expectFiniteNode(critter.group);
            expectFiniteNode(critter.group.getObjectByName("FigurineBodyPivot")!);
            expectFiniteNode(critter.group.getObjectByName("PropAnchor")!);
            expectFiniteNode(critter.group.getObjectByName("mixamorigHead")!);
            expectFiniteNode(critter.group.getObjectByName("mixamorigRightHand")!);
          }
        }
      }
      for (const accessory of ACCESSORIES) {
        critter.setAccessory(accessory);
        critter.setWorkshop!({ playing: true, speed: 1, weight: 0.3 });
        critter.update(0.5, 0.016, 0.4);
        expectFiniteNode(critter.group.getObjectByName("HeadAccessoryAnchor")!);
      }
      critter.dispose();
    }
  });

  it("applies additive gaze on the head bone and pauses workshop time", async () => {
    const critter = await mountLoaded(STUDIO_URLS[0]!, {
      initialAnim: "idle",
      initialProp: "none",
    });
    const head = critter.group.getObjectByName("mixamorigHead")!;

    critter.setWorkshop!({
      playing: false,
      gazeX: 0,
      gazeY: 0,
      weight: 0,
      contact: true,
    });
    critter.update(0, 0, 0);
    const neutral = head.quaternion.clone();

    critter.setWorkshop!({ gazeX: 1, gazeY: 0.5 });
    critter.update(0, 0, 0);
    expect(head.quaternion.equals(neutral)).toBe(false);
    expectFiniteNode(head);

    critter.setWorkshop!({ gazeX: -1, gazeY: -1 });
    critter.update(0, 0, 0);
    expectFiniteNode(head);
    expect(head.quaternion.equals(neutral)).toBe(false);

    // Paused time freezes body pivot scale/offset even if dt is supplied.
    const pivot = critter.group.getObjectByName("FigurineBodyPivot")!;
    critter.setWorkshop!({ gazeX: 0, gazeY: 0 });
    critter.update(1, 0.5, 0);
    const frozenY = pivot.position.y;
    critter.update(2, 0.5, 0);
    expect(pivot.position.y).toBeCloseTo(frozenY, 8);
    critter.dispose();
  });

  it("solves paired paw grip targets to the arm chain and restores the clip pose", async () => {
    const critter = await mountLoaded(STUDIO_URLS[0]!, {
      initialAnim: "idle",
      initialProp: "none",
    });
    expect(getFigurineCritterVisualHeight(critter.group)).toBeGreaterThan(0.1);
    critter.setWorkshop!({
      playing: false,
      speed: 1,
      weight: 0,
      gazeX: 0,
      gazeY: 0,
      propLift: 0,
      contact: true,
    });
    critter.setGesture!("none", 0);
    critter.update(0, 0, 0);
    const rightArm = critter.group.getObjectByName("mixamorigRightArm")!;
    const rightHand = critter.group.getObjectByName("mixamorigRightHand")!;
    const leftArm = critter.group.getObjectByName("mixamorigLeftArm")!;
    const leftHand = critter.group.getObjectByName("mixamorigLeftHand")!;
    const restRight = rightHand.getWorldPosition(new THREE.Vector3());
    const restLeft = leftHand.getWorldPosition(new THREE.Vector3());
    const shoulderRight = rightArm.getWorldPosition(new THREE.Vector3());
    const shoulderLeft = leftArm.getWorldPosition(new THREE.Vector3());
    const rightLen = shoulderRight.distanceTo(restRight);
    const leftLen = shoulderLeft.distanceTo(restLeft);
    const targetRight = shoulderRight
      .clone()
      .add(new THREE.Vector3(0.25, -0.08, 0.95).normalize().multiplyScalar(rightLen * 0.85));
    const targetLeft = shoulderLeft
      .clone()
      .add(new THREE.Vector3(-0.1, -0.12, 0.95).normalize().multiplyScalar(leftLen * 0.85));

    setFigurineCritterGripTarget(
      critter.group,
      "right",
      targetRight.x,
      targetRight.y,
      targetRight.z
    );
    setFigurineCritterGripTarget(
      critter.group,
      "left",
      targetLeft.x,
      targetLeft.y,
      targetLeft.z
    );
    critter.update(0.016, 0.016, 0);
    const solvedRight = rightHand.getWorldPosition(new THREE.Vector3());
    const solvedLeft = leftHand.getWorldPosition(new THREE.Vector3());
    expect(solvedRight.distanceTo(targetRight)).toBeLessThan(0.01);
    expect(solvedLeft.distanceTo(targetLeft)).toBeLessThan(0.01);

    clearFigurineCritterGripTargets(critter.group);
    critter.update(0.032, 0.016, 0);
    const restoredRight = rightHand.getWorldPosition(new THREE.Vector3());
    const restoredLeft = leftHand.getWorldPosition(new THREE.Vector3());
    expect(restoredRight.distanceTo(restRight)).toBeLessThan(0.005);
    expect(restoredLeft.distanceTo(restLeft)).toBeLessThan(0.005);
    critter.dispose();
  });

  it("settles the lowest foot onto the ground when contact is enabled", async () => {
    const critter = await mountLoaded(STUDIO_URLS[1]!, {
      initialAnim: "walk",
      initialProp: "none",
      initialAccessory: "none",
    });
    critter.setWorkshop!({ playing: false, contact: true, weight: 0.6 });
    critter.update(0, 0, 0);
    expect(lowestFootLocalY(critter)).toBeCloseTo(0.028, 3);

    critter.setWorkshop!({ contact: false });
    critter.update(0, 0, 0);
    const uncontacted = lowestFootLocalY(critter);
    expect(uncontacted).toBeGreaterThan(0.028);

    // Walk through the skeletal clip with contact enabled; feet stay grounded.
    critter.setWorkshop!({ playing: true, speed: 1, contact: true, weight: 0.4 });
    for (let i = 1; i <= 24; i += 1) {
      critter.update(i * 0.05, 0.05, 0);
      const lowest = lowestFootLocalY(critter);
      expect(lowest).toBeGreaterThan(0.015);
      expect(lowest).toBeLessThan(0.045);
    }
    critter.dispose();
  });

  it("lifts a crate from ground to hand, walks weighted, and sets it back down", async () => {
    const critter = await mountLoaded(STUDIO_URLS[2]!, {
      initialAnim: "idle",
      initialProp: "none",
      initialAccessory: "none",
    });
    const anchor = critter.group.getObjectByName("PropAnchor")!;
    const pivot = critter.group.getObjectByName("FigurineBodyPivot")!;
    critter.setWorkshop!({ playing: true, speed: 1, weight: 0, contact: true });
    critter.setAnim("carry");
    critter.setProp("timber");

    critter.update(0.016, 0.016, 0);
    const startY = anchor.position.y;
    expect(startY).toBeLessThan(0.08);
    expect(anchor.position.z).toBeGreaterThan(0.1);

    let previous = startY;
    let sawArcTilt = false;
    for (let i = 0; i < 40; i += 1) {
      critter.update((i + 2) * 0.016, 0.016, 0);
      if (i > 0) {
        // Hand bob from the skeletal clip can cause tiny frame-to-frame dips,
        // but the lift itself must progress upward.
        expect(anchor.position.y).toBeGreaterThan(previous - 0.03);
      }
      if (Math.abs(anchor.rotation.x) > 0.02) sawArcTilt = true;
      previous = anchor.position.y;
    }
    const carriedY = anchor.position.y;
    expect(carriedY).toBeGreaterThan(startY + 0.15);
    expect(sawArcTilt).toBe(true);

    // Walk with the crate carried; foot contact and weighted lean stay active.
    critter.setAnim("walk");
    critter.setGesture!("tug", 0.4);
    critter.setWorkshop!({ weight: 0.9 });
    for (let i = 0; i < 12; i += 1) {
      critter.update(i * 0.04, 0.04, 0);
    }
    expect(pivot.rotation.x).toBeGreaterThan(0.04);
    expect(lowestFootLocalY(critter)).toBeCloseTo(0.028, 2);

    // Controlled hoist up, then set back down to the carried pose.
    critter.setWorkshop!({ propLift: 1 });
    critter.update(1, 0.03, 0);
    const hoistedY = anchor.position.y;
    expect(hoistedY).toBeGreaterThan(carriedY + 0.03);
    critter.setWorkshop!({ propLift: 0 });
    critter.update(1.04, 0.03, 0);
    expect(anchor.position.y).toBeLessThan(hoistedY - 0.02);

    // Set-down to ground by selecting a different prop; old prop hides.
    critter.setProp("none");
    critter.update(1.08, 0.03, 0);
    expect(critter.group.getObjectByName("CarriedProp_timber")?.visible).toBe(
      false
    );
    critter.dispose();
  });

  it("is weighted: heavy loads lift slower and dip deeper than light ones", async () => {
    const light = await mountLoaded(STUDIO_URLS[3]!, {
      initialAnim: "walk",
      initialProp: "none",
      initialAccessory: "none",
    });
    const heavy = await mountLoaded(STUDIO_URLS[3]!, {
      initialAnim: "walk",
      initialProp: "none",
      initialAccessory: "none",
    });
    light.setWorkshop!({ weight: 0, contact: true });
    heavy.setWorkshop!({ weight: 1, contact: true });
    light.setProp("basket");
    heavy.setProp("basket");

    for (let i = 0; i < 5; i += 1) {
      light.update(i * 0.03, 0.03, 0);
      heavy.update(i * 0.03, 0.03, 0);
    }
    const lightAnchor = light.group.getObjectByName("PropAnchor")!;
    const heavyAnchor = heavy.group.getObjectByName("PropAnchor")!;
    expect(heavyAnchor.position.y).toBeLessThan(lightAnchor.position.y);

    const lightPivot = light.group.getObjectByName("FigurineBodyPivot")!;
    const heavyPivot = heavy.group.getObjectByName("FigurineBodyPivot")!;
    expect(heavyPivot.rotation.x).toBeGreaterThan(lightPivot.rotation.x);
    expect(heavyPivot.scale.y).toBeLessThan(lightPivot.scale.y);

    light.dispose();
    heavy.dispose();
  });

  it("keeps controller state clamped and readable for all controls", async () => {
    const critter = await mountLoaded(STUDIO_URLS[4]!, {
      initialAnim: "idle",
      initialProp: "basket",
    });
    critter.setWorkshop!({
      playing: false,
      speed: 9,
      weight: -1,
      gazeX: 4,
      gazeY: -4,
      propLift: 3,
      contact: false,
    });
    expect(critter.getWorkshop?.()).toEqual({
      playing: false,
      speed: 2,
      weight: 0,
      gazeX: 1,
      gazeY: -1,
      propLift: 1,
      contact: false,
    });
    critter.setGesture!("cheer", 2);
    expect(critter.getGesture?.()).toBe("cheer");
    critter.update(0.1, 0.016, 0.2);
    expectFiniteNode(critter.group);
    critter.dispose();
    critter.dispose();
  });

  it("exposes weighted workshop and gesture hooks on the live critter rig", async () => {
    const rig = createCritterRig("rabbit", 42);
    await flush();
    expect(rig.getWorkshop().weight).toBeCloseTo(0.15, 4);
    rig.setLoad("timber");
    expect(rig.getWorkshop().weight).toBeCloseTo(0.75, 4);
    expect(rig.getWorkshop().contact).toBe(true);

    rig.setWorkshop({ weight: 0.3, gazeX: 0.5, contact: true });
    expect(rig.getWorkshop().weight).toBeCloseTo(0.3, 4);
    rig.setLoad("bread");
    // Explicit workshop overrides survive load changes.
    expect(rig.getWorkshop().weight).toBeCloseTo(0.3, 4);
    expect(rig.getWorkshop().gazeX).toBeCloseTo(0.5, 4);

    rig.setGesture("tug", 0.5);
    expect(rig.getGesture()).toBe("tug");
    for (let i = 0; i < 8; i += 1) {
      expect(() =>
        rig.setPose(i * 0.1, 0, true, false, 0.016, false, 0.5)
      ).not.toThrow();
      expectFiniteNode(rig.group);
    }
    for (let i = 0; i < 8; i += 1) {
      expect(() =>
        rig.setPose(i * 0.1, 0, false, false, 0.016, false, 0, true)
      ).not.toThrow();
      expectFiniteNode(rig.group);
    }
    rig.setLoad("none");
    expectFiniteNode(rig.group);
    rig.dispose();
  });
});

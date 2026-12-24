/**
 * Hero Studio critter stage wrapper.
 *
 * Keeps the live-village figurine rig untouched while giving Hero Studio:
 *  - a fixed studio plinth shared by every critter,
 *  - the real slatted crate prop,
 *  - the replayable crate exercise timeline (actor root motion + weighted gait),
 *  - skeletal hand-bone contact solving so hands grip the grounded crate and the
 *    crate follows the hands through lift, weighted carry, turn and set-down,
 *  - reusable telemetry (ground hold, hand contact, empty-handed departure).
 */

import * as THREE from "three";

import {
  createCritterWorkshopControls,
  normalizeCritterWorkshopControls,
  type CritterGesture,
  type CritterWorkshopControls,
} from "../critters/critterWorkshop";
import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
  HeroCritterInstance,
} from "../critters/heroCritter";
import {
  CRATE_EXERCISE_DURATION,
  CRATE_EXERCISE_LAYOUT,
  CRATE_GRIP_HEIGHT,
  createCrateExercisePose,
  createCrateExerciseStatus,
  evaluateCrateExercise,
  type CrateExerciseOptions,
  type CrateExerciseStatus,
} from "./studioCrateExercise";
import { createSlattedCrate } from "./studioCrateProp";

export interface StudioCritterStage {
  group: THREE.Group;
  update(elapsed: number, dt: number, duskFactor: number): void;
  setAnim(anim: CritterAnimState): void;
  setProp(prop: CritterPropKind): void;
  setAccessory(accessory: CritterAccessoryKind): void;
  setWorkshop(controls: Partial<CritterWorkshopControls>): void;
  getWorkshop(): Readonly<CritterWorkshopControls>;
  setGesture(gesture: CritterGesture, progress?: number): void;
  getGesture(): CritterGesture;
  setCrateExercise(options: CrateExerciseOptions | boolean): void;
  getCrateExerciseState(): CrateExerciseStatus;
  setCrateExerciseListener(
    listener: ((status: CrateExerciseStatus) => void) | null
  ): void;
  dispose(): void;
}

export interface StudioCritterStageOptions {
  initialAnim?: CritterAnimState;
  initialProp?: CritterPropKind;
}

const RIGHT_HAND_NAMES = [
  "GripRight",
  "RightHand",
  "mixamorig:RightHand",
  "mixamorigRightHand",
  "Hand_R",
  "hand.R",
];
const LEFT_HAND_NAMES = [
  "GripLeft",
  "LeftHand",
  "mixamorig:LeftHand",
  "mixamorigLeftHand",
  "Hand_L",
  "hand.L",
];

function findFirstBone(
  root: THREE.Object3D,
  names: readonly string[]
): THREE.Object3D | null {
  for (const name of names) {
    const found = root.getObjectByName(name);
    if (found) return found;
  }
  return null;
}

const clamp = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
};

export function createStudioCritterStage(
  inner: HeroCritterInstance,
  options: StudioCritterStageOptions = {}
): StudioCritterStage {
  const root = new THREE.Group();
  root.name = "StudioCritterStage";

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  // --- Studio plinth shared by all Studio critters -------------------------
  const plinthGeometry = new THREE.CylinderGeometry(0.46, 0.5, 0.05, 32);
  const plinthMaterial = new THREE.MeshStandardMaterial({
    color: "#d9cfa8",
    roughness: 0.96,
    metalness: 0,
  });
  const plinth = new THREE.Mesh(plinthGeometry, plinthMaterial);
  plinth.name = "StudioCritterPlinth";
  plinth.position.y = -0.025;
  plinth.receiveShadow = true;
  root.add(plinth);
  ownedGeos.push(plinthGeometry);
  ownedMats.push(plinthMaterial);

  // Actor root is the authored figurine GLB group (no base, no plinth inside).
  const actorGroup = inner.group;
  actorGroup.position.set(0, 0, 0);
  root.add(actorGroup);

  // --- Real slatted crate + soft grounded contact shadow --------------------
  const crate = createSlattedCrate();
  crate.group.visible = false;
  root.add(crate.group);

  const crateShadowGeometry = new THREE.CircleGeometry(0.215, 24);
  crateShadowGeometry.rotateX(-Math.PI / 2);
  const crateShadowMaterial = new THREE.MeshBasicMaterial({
    color: "#4a3c31",
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  const crateShadow = new THREE.Mesh(crateShadowGeometry, crateShadowMaterial);
  crateShadow.name = "StudioCrateContactShadow";
  crateShadow.position.y = 0.003;
  crateShadow.visible = false;
  root.add(crateShadow);
  ownedGeos.push(crateShadowGeometry);
  ownedMats.push(crateShadowMaterial);

  const bodyPivot = inner.group.getObjectByName("FigurineBodyPivot");
  const carriedPropMeshes: THREE.Object3D[] = [
    "CarriedProp_basket",
    "CarriedProp_lantern",
    "CarriedProp_timber",
  ]
    .map((name) => inner.group.getObjectByName(name) ?? null)
    .filter((node): node is THREE.Object3D => node !== null);

  let disposed = false;

  // --- User-facing Studio state (preserved while exercise overrides) --------
  const controls = createCritterWorkshopControls(inner.getWorkshop?.() ?? {});
  let userAnim: CritterAnimState = options.initialAnim ?? "idle";
  let userProp: CritterPropKind = options.initialProp ?? "none";
  let userGesture: CritterGesture = "none";
  let userGestureProgress: number | undefined = undefined;
  let innerPropForcedNone = false;
  let activeInnerAnim: CritterAnimState | null = null;
  let activeInnerGesture: CritterGesture | null = null;
  let activeInnerGestureProgress: number | undefined = undefined;

  const innerControls: CritterWorkshopControls = {
    playing: controls.playing,
    speed: controls.speed,
    weight: controls.weight,
    gazeX: controls.gazeX,
    gazeY: controls.gazeY,
    propLift: controls.propLift,
    contact: controls.contact,
  };

  // --- Exercise state -------------------------------------------------------
  let active = false;
  let exerciseTime = 0;
  const pose = createCrateExercisePose();
  const status = createCrateExerciseStatus();
  let externalListener: ((status: CrateExerciseStatus) => void) | null = null;
  let lastNotifiedPhase = "";
  let lastNotifiedTime = Number.NEGATIVE_INFINITY;
  let lastNotifiedActive = false;
  let lastNotifiedCompleted = false;
  let lastNotifiedPlaying = true;
  let lastElapsed = 0;
  let lastDusk = 0;
  let scrubSettleFrames = 0;

  // --- Hand contact caches (bones resolve asynchronously after GLB load) ----
  let rightHandBone: THREE.Object3D | null = null;
  let leftHandBone: THREE.Object3D | null = null;
  let handsReady = false;
  let handContactDistance: number | null = null;
  const tmpHandR = new THREE.Vector3();
  const tmpHandL = new THREE.Vector3();
  const tmpHandMid = new THREE.Vector3();
  const tmpVec = new THREE.Vector3();

  const findHands = (): void => {
    if (handsReady || !inner.group) return;
    if (!rightHandBone) {
      rightHandBone = findFirstBone(inner.group, RIGHT_HAND_NAMES);
    }
    if (!leftHandBone) {
      leftHandBone = findFirstBone(inner.group, LEFT_HAND_NAMES);
    }
    handsReady = Boolean(rightHandBone && leftHandBone);
  };

  const measureHandMidpoint = (): boolean => {
    if (!handsReady || !rightHandBone || !leftHandBone) return false;
    root.updateMatrixWorld(true);
    rightHandBone.getWorldPosition(tmpHandR);
    leftHandBone.getWorldPosition(tmpHandL);
    root.worldToLocal(tmpHandR);
    root.worldToLocal(tmpHandL);
    tmpHandMid.set(
      (tmpHandR.x + tmpHandL.x) * 0.5,
      (tmpHandR.y + tmpHandL.y) * 0.5,
      (tmpHandR.z + tmpHandL.z) * 0.5
    );
    return true;
  };

  const copyStatus = (): CrateExerciseStatus => ({ ...status });

  const notifyStatus = (force = false): void => {
    if (!externalListener) return;
    const phaseChanged = status.phase !== lastNotifiedPhase;
    const completedChanged = status.completed !== lastNotifiedCompleted;
    const activeChanged = status.active !== lastNotifiedActive;
    const playingChanged = status.playing !== lastNotifiedPlaying;
    // Keep React panel status on the same ~HUD cadence as the live scene
    // (~4 Hz) while still notifying immediately on phase/contact/control edges.
    const timeAdvanced =
      Math.abs(status.time - lastNotifiedTime) >= 0.24 ||
      lastNotifiedTime === Number.NEGATIVE_INFINITY;
    if (
      !force &&
      !phaseChanged &&
      !completedChanged &&
      !activeChanged &&
      !playingChanged &&
      !timeAdvanced
    ) {
      return;
    }
    lastNotifiedPhase = status.phase;
    lastNotifiedCompleted = status.completed;
    lastNotifiedActive = status.active;
    lastNotifiedPlaying = status.playing;
    lastNotifiedTime = status.time;
    externalListener(copyStatus());
  };

  const syncStatus = (): void => {
    status.active = active;
    status.playing = controls.playing;
    status.time = exerciseTime;
    status.duration = CRATE_EXERCISE_DURATION;
    status.completed = pose.completed;
    status.phase = pose.phase;
    status.phaseIndex = pose.phaseIndex;
    status.phaseLabel = pose.phaseLabel;
    status.phaseProgress = pose.phaseProgress;
    status.actorX = actorGroup.position.x;
    status.actorY = actorGroup.position.y;
    status.actorZ = actorGroup.position.z;
    status.actorYaw = actorGroup.rotation.y;
    status.actorCrouch = pose.actorCrouch;
    status.actorWeight = pose.actorWeight;
    status.crateX = crate.group.position.x;
    status.crateY = crate.group.position.y;
    status.crateZ = crate.group.position.z;
    status.crateYaw = crate.group.rotation.y;
    status.crateGrounded =
      crate.group.position.y <= 0.0015 && pose.crateHoldBlend <= 0.001;
    status.crateHeld = pose.crateHeld;
    status.handContact = active && pose.handContact;
    status.leftHandContact = active && pose.leftHandContact;
    status.rightHandContact = active && pose.rightHandContact;
    status.handContactDistance = active ? handContactDistance : null;
    status.groundHold = status.crateGrounded && pose.crateHoldBlend <= 0.001;
    status.released = pose.released;
    status.emptyHanded = pose.emptyHanded;
    status.separation = Math.hypot(
      actorGroup.position.x - crate.group.position.x,
      actorGroup.position.z - crate.group.position.z
    );
    status.anticipation = pose.anticipation;
    status.weightTransfer = pose.weightTransfer;
    status.release = pose.release;
    status.contactWeight = pose.crateContactWeight;
    status.holdBlend = pose.crateHoldBlend;
    let propVisible = false;
    for (const mesh of carriedPropMeshes) {
      if (mesh.visible) {
        propVisible = true;
        break;
      }
    }
    status.actorPropVisible = propVisible;
  };

  /** Reapply the user's deferred anim/gesture/prop after leaving the exercise. */
  const restoreUserPresentation = (): void => {
    innerPropForcedNone = false;
    inner.setProp(userProp);
    activeInnerAnim = null;
    activeInnerGesture = null;
    activeInnerGestureProgress = undefined;
    inner.setAnim(userAnim);
    activeInnerAnim = userAnim;
    inner.setGesture?.(userGesture, userGestureProgress);
    activeInnerGesture = userGesture;
    activeInnerGestureProgress = userGestureProgress;
    innerControls.playing = controls.playing;
    innerControls.speed = controls.speed;
    innerControls.weight = controls.weight;
    innerControls.gazeX = controls.gazeX;
    innerControls.gazeY = controls.gazeY;
    innerControls.propLift = controls.propLift;
    innerControls.contact = controls.contact;
    inner.setWorkshop?.(innerControls);
  };

  /**
   * Stage one frame of the active crate exercise. Does not advance exercise
   * time; callers either advance first (update) or scrub explicitly.
   */
  const applyExerciseFrame = (
    dt: number,
    elapsed: number,
    duskFactor: number,
    forceNotify = false
  ): void => {
    findHands();
    evaluateCrateExercise(exerciseTime, pose);

    // Root follows the pure timeline until the hand-contact solver refines XZ.
    actorGroup.position.set(pose.actorX, 0, pose.actorZ);
    actorGroup.rotation.set(0, pose.actorYaw, 0);

    // Exercise drives gait weight + holding gesture; pause/speed stay shared.
    innerControls.playing = controls.playing;
    innerControls.speed = controls.speed;
    innerControls.weight = pose.actorWeight;
    innerControls.gazeX = controls.gazeX;
    innerControls.gazeY = controls.gazeY;
    innerControls.propLift = 0;
    innerControls.contact = controls.contact;
    inner.setWorkshop?.(innerControls);

    if (activeInnerAnim !== pose.actorAnim) {
      inner.setAnim(pose.actorAnim);
      activeInnerAnim = pose.actorAnim;
    }
    if (
      activeInnerGesture !== pose.actorGesture ||
      activeInnerGestureProgress !== pose.actorGestureProgress
    ) {
      inner.setGesture?.(pose.actorGesture, pose.actorGestureProgress);
      activeInnerGesture = pose.actorGesture;
      activeInnerGestureProgress = pose.actorGestureProgress;
    }
    if (!innerPropForcedNone) {
      inner.setProp("none");
      innerPropForcedNone = true;
    }

    // If the user scrubbed while paused we still let the clip cross-fade land
    // over a handful of short sub-steps before freezing at the scrub time.
    if (scrubSettleFrames > 0 && !controls.playing) {
      const settleSteps = scrubSettleFrames;
      scrubSettleFrames = 0;
      innerControls.playing = true;
      innerControls.speed = 1;
      inner.setWorkshop?.(innerControls);
      for (let i = 0; i < settleSteps; i += 1) {
        inner.update(elapsed, 0.025, duskFactor);
      }
      innerControls.playing = false;
      innerControls.speed = controls.speed;
      inner.setWorkshop?.(innerControls);
    }

    inner.update(elapsed, dt, duskFactor);

    // Extra storybook crouch bend layered over the rig's own clip/gesture.
    if (bodyPivot && pose.actorCrouch > 0.0001) {
      const crouch = pose.actorCrouch;
      bodyPivot.scale.y *= 1 - 0.16 * crouch;
      bodyPivot.scale.x *= 1 + 0.045 * crouch;
      bodyPivot.scale.z *= 1 + 0.045 * crouch;
      bodyPivot.position.y -= 0.006 * crouch;
      bodyPivot.rotation.x += 0.32 * crouch;
    }
    root.updateMatrixWorld(true);

    const hold = pose.crateHoldBlend;
    const contact = pose.crateContactWeight;
    const hasHands = measureHandMidpoint();

    let crateX = pose.crateX;
    let crateY = pose.crateY;
    let crateZ = pose.crateZ;
    let crateYaw = pose.crateYaw;

    if (hasHands) {
      const handMidX = tmpHandMid.x;
      const handMidY = tmpHandMid.y;
      const handMidZ = tmpHandMid.z;
      const isLatePhase =
        pose.phase === "lower" ||
        pose.phase === "release" ||
        pose.phase === "depart" ||
        pose.phase === "settled";
      const groundX = isLatePhase
        ? CRATE_EXERCISE_LAYOUT.crateFinal.x
        : CRATE_EXERCISE_LAYOUT.crateStart.x;
      const groundZ = isLatePhase
        ? CRATE_EXERCISE_LAYOUT.crateFinal.z
        : CRATE_EXERCISE_LAYOUT.crateStart.z;

      // Held crate center tracks the measured hand midpoint every frame.
      // While grounded, blend back to the fixed ground anchor, then solve the
      // actor root so the hands stay planted on the crate through lift/lower.
      crateX = groundX * (1 - hold) + handMidX * hold;
      crateZ = groundZ * (1 - hold) + handMidZ * hold;
      const shiftX = (crateX - handMidX) * contact;
      const shiftZ = (crateZ - handMidZ) * contact;
      if (Math.abs(shiftX) > 1e-7 || Math.abs(shiftZ) > 1e-7) {
        actorGroup.position.x += shiftX;
        actorGroup.position.z += shiftZ;
        root.updateMatrixWorld(true);
      }

      const heldBottomY = Math.max(0, handMidY - CRATE_GRIP_HEIGHT);
      crateY = Math.max(0, heldBottomY * hold);
      crateYaw = pose.crateYaw;

      // Actual hand-to-crate grip-band distance after the contact solve.
      root.updateMatrixWorld(true);
      rightHandBone!.getWorldPosition(tmpHandR);
      leftHandBone!.getWorldPosition(tmpHandL);
      root.worldToLocal(tmpHandR);
      root.worldToLocal(tmpHandL);
      tmpVec.set(
        (tmpHandR.x + tmpHandL.x) * 0.5,
        (tmpHandR.y + tmpHandL.y) * 0.5,
        (tmpHandR.z + tmpHandL.z) * 0.5
      );
      const gripX = crateX;
      const gripY = crateY + CRATE_GRIP_HEIGHT;
      const gripZ = crateZ;
      handContactDistance = Math.hypot(
        tmpVec.x - gripX,
        tmpVec.y - gripY,
        tmpVec.z - gripZ
      );
    } else {
      handContactDistance = null;
    }

    crate.group.position.set(crateX, crateY, crateZ);
    crate.group.rotation.order = "YXZ";
    crate.group.rotation.set(pose.crateTilt, crateYaw, pose.crateTilt * 0.25);

    // Grounded contact shadow stays under the crate while it lifts.
    crateShadow.position.set(crateX, 0.003, crateZ);
    const liftHeight = Math.max(0, crateY);
    const shadowScale = 1 + Math.min(0.22, liftHeight) * 0.55;
    crateShadow.scale.set(shadowScale, 1, shadowScale);
    crateShadowMaterial.opacity = clamp(0.26 - liftHeight * 0.55, 0.11, 0.26);

    syncStatus();
    notifyStatus(forceNotify);
  };

  const activateExercise = (): void => {
    crate.group.visible = true;
    crateShadow.visible = true;
    innerPropForcedNone = false;
    activeInnerAnim = null;
    activeInnerGesture = null;
    activeInnerGestureProgress = undefined;
    handContactDistance = null;
  };

  const deactivateExercise = (): void => {
    active = false;
    completedReset();
    crate.group.visible = false;
    crateShadow.visible = false;
    crate.group.position.set(
      CRATE_EXERCISE_LAYOUT.crateStart.x,
      0,
      CRATE_EXERCISE_LAYOUT.crateStart.z
    );
    actorGroup.position.set(0, 0, 0);
    actorGroup.rotation.set(0, 0, 0);
    handContactDistance = null;
    restoreUserPresentation();
    evaluateCrateExercise(0, pose);
    syncStatus();
    status.active = false;
    status.playing = controls.playing;
    status.time = 0;
    status.crateGrounded = true;
    status.crateHeld = false;
    status.handContact = false;
    status.leftHandContact = false;
    status.rightHandContact = false;
    status.groundHold = true;
    status.released = false;
    status.emptyHanded = false;
    status.separation = Math.hypot(
      CRATE_EXERCISE_LAYOUT.actorStart.x - CRATE_EXERCISE_LAYOUT.crateStart.x,
      CRATE_EXERCISE_LAYOUT.actorStart.z - CRATE_EXERCISE_LAYOUT.crateStart.z
    );
    notifyStatus(true);
  };

  const completedReset = (): void => {
    exerciseTime = 0;
    scrubSettleFrames = 0;
  };

  // Ensure the crate rests at its initial ground anchor even before activation.
  evaluateCrateExercise(0, pose);
  crate.group.position.set(
    CRATE_EXERCISE_LAYOUT.crateStart.x,
    0,
    CRATE_EXERCISE_LAYOUT.crateStart.z
  );
  crate.group.rotation.set(0, CRATE_EXERCISE_LAYOUT.approachYaw, 0);
  syncStatus();
  status.active = false;
  status.actorPropVisible = false;

  return {
    group: root,
    update(elapsed: number, dt: number, duskFactor: number): void {
      if (disposed) return;
      lastElapsed = elapsed;
      lastDusk = duskFactor;
      if (active) {
        const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
        if (controls.playing && exerciseTime < CRATE_EXERCISE_DURATION) {
          exerciseTime = Math.min(
            CRATE_EXERCISE_DURATION,
            exerciseTime + step * controls.speed
          );
        }
        applyExerciseFrame(step, elapsed, duskFactor);
      } else {
        inner.update(elapsed, dt, duskFactor);
      }
    },
    setAnim(anim: CritterAnimState): void {
      userAnim = anim;
      if (!active && !disposed) {
        inner.setAnim(anim);
        activeInnerAnim = anim;
      }
    },
    setProp(prop: CritterPropKind): void {
      userProp = prop;
      if (!active && !disposed) {
        innerPropForcedNone = false;
        inner.setProp(prop);
      }
    },
    setAccessory(accessory: CritterAccessoryKind): void {
      if (!disposed) inner.setAccessory(accessory);
    },
    setWorkshop(next: Partial<CritterWorkshopControls>): void {
      if (disposed) return;
      normalizeCritterWorkshopControls(next, controls);
      if (!active) {
        innerControls.playing = controls.playing;
        innerControls.speed = controls.speed;
        innerControls.weight = controls.weight;
        innerControls.gazeX = controls.gazeX;
        innerControls.gazeY = controls.gazeY;
        innerControls.propLift = controls.propLift;
        innerControls.contact = controls.contact;
        inner.setWorkshop?.(innerControls);
      }
      notifyStatus(false);
    },
    getWorkshop(): Readonly<CritterWorkshopControls> {
      return controls;
    },
    setGesture(gesture: CritterGesture, progress?: number): void {
      userGesture = gesture;
      userGestureProgress =
        typeof progress === "number" && Number.isFinite(progress)
          ? Math.min(1, Math.max(0, progress))
          : undefined;
      if (!active && !disposed) {
        inner.setGesture?.(gesture, userGestureProgress);
        activeInnerGesture = gesture;
        activeInnerGestureProgress = userGestureProgress;
      }
    },
    getGesture(): CritterGesture {
      return userGesture;
    },
    setCrateExercise(optionsOrBool: CrateExerciseOptions | boolean): void {
      if (disposed) return;
      const opts: CrateExerciseOptions =
        typeof optionsOrBool === "boolean"
          ? { active: optionsOrBool }
          : optionsOrBool;

      if (opts.active === false) {
        if (!active) return;
        deactivateExercise();
        return;
      }

      const wasActive = active;
      const numericTime =
        typeof opts.time === "number" && Number.isFinite(opts.time)
          ? opts.time
          : null;
      const shouldReset =
        opts.replay === true || (!wasActive && numericTime === null);

      if (opts.active === true || opts.replay === true || numericTime !== null) {
        active = true;
      }
      if (!active) return;

      if (opts.completed === true) {
        exerciseTime = CRATE_EXERCISE_DURATION;
      } else if (numericTime !== null) {
        exerciseTime = clamp(numericTime, 0, CRATE_EXERCISE_DURATION);
      } else if (shouldReset) {
        exerciseTime = 0;
      }
      scrubSettleFrames = wasActive && numericTime !== null ? 14 : 0;

      if (!wasActive) {
        activateExercise();
      }
      applyExerciseFrame(0, lastElapsed, lastDusk, true);
    },
    getCrateExerciseState(): CrateExerciseStatus {
      if (active) {
        syncStatus();
      } else {
        status.active = false;
        status.playing = controls.playing;
        status.time = 0;
        status.completed = false;
        status.phase = "ready";
        status.phaseIndex = 0;
        status.phaseLabel = "Ready";
        status.phaseProgress = 0;
        status.crateGrounded = true;
        status.crateHeld = false;
        status.handContact = false;
        status.leftHandContact = false;
        status.rightHandContact = false;
        status.handContactDistance = null;
        status.groundHold = true;
        status.released = false;
        status.emptyHanded = false;
        status.actorPropVisible = carriedPropMeshes.some((mesh) => mesh.visible);
      }
      return copyStatus();
    },
    setCrateExerciseListener(listener): void {
      externalListener = listener;
      if (listener) notifyStatus(true);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      externalListener = null;
      inner.dispose();
      crate.dispose();
      root.clear();
      root.removeFromParent();
      for (const geometry of ownedGeos) geometry.dispose();
      ownedGeos.length = 0;
      for (const material of ownedMats) material.dispose();
      ownedMats.length = 0;
    },
  };
}

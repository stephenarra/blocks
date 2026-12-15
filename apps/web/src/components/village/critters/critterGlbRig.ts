import { createFace } from "./critterFace";
import { actingPose } from "./critterActing";
import type { CritterPersonality, CritterSpecies } from "@blocks/core";
import * as T from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { fishingRig } from "../fishingRig";
import { attachImportedInk, importedPaint } from "../importedPaint";
import { applyCritterPose, type CritterRigPivots } from "./critterAnimator";
import {
  addPuppetMarker,
  BoneOverlay,
  createPuppetProp,
  findPuppetArm,
  solvePuppetArmIK,
  type PuppetArm,
} from "./critterPuppet";
import { BARROW_RADIUS, BASKET_RADIUS, STAFF_GRIP, barrowGrip } from "./critterProps";
import { resolveCritterTraits } from "./critterTraits";
import type {
  ArticulatedCritter3D,
  CritterGeometryKit,
  CritterPoseInput,
  CritterRole,
} from "./types";

const GLB_SCALE: Record<
  CritterSpecies,
  { hipY: number; baseScale: number; targetHeight: number }
> = {
  rabbit: { hipY: 0.22, baseScale: 0.98, targetHeight: 0.86 },
  badger: { hipY: 0.24, baseScale: 1.05, targetHeight: 0.85 },
  hedgehog: { hipY: 0.2, baseScale: 0.92, targetHeight: 0.74 },
  otter: { hipY: 0.21, baseScale: 1.0, targetHeight: 0.82 },
};

/** World-unit ground travel per complete Walk clip cycle. */
const WALK_CYCLE_DISTANCE: Record<CritterSpecies, number> = {
  rabbit: 0.5,
  hedgehog: 0.36,
  badger: 0.48,
  otter: 0.42,
};

// Cache eight support samples on each sole. The mixer rotates around the
// ankle, so the lowest point can move from heel to toe during a step.
const soleSamples = new WeakMap<T.BufferGeometry, number[]>();
function soleHeight(mesh: T.SkinnedMesh, root: T.Group) {
  const geometry = mesh.geometry;
  let samples = soleSamples.get(geometry);
  if (!samples) {
    const positions = geometry.getAttribute("position");
    const indices = geometry.getAttribute("skinIndex");
    const foot = mesh.skeleton.bones.map(b => /^Foot_[LR]$/.test(b.name));
    const best = Array<number>(16).fill(Infinity);
    const selected = new Map<number, number>();
    for (let i = 0; i < positions.count; i++) {
      if (!foot[indices.getX(i)]) continue;
      const x = positions.getX(i);
      const z = positions.getZ(i);
      for (let k = 0; k < 8; k++) {
        const slot = x < 0 ? k : k + 8;
        const angle = k * Math.PI / 4;
        const score = positions.getY(i) + 0.48 * (x * Math.cos(angle) + z * Math.sin(angle));
        if (score < best[slot]!) {
          best[slot] = score;
          selected.set(slot, i);
        }
      }
    }
    samples = [...new Set(selected.values())];
    soleSamples.set(geometry, samples);
  }
  const point = new T.Vector3();
  const local = new T.Matrix4();
  return () => {
    if (!samples.length) return 0;
    local.copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
    let floor = Infinity;
    for (const i of samples) {
      mesh.getVertexPosition(i, point).applyMatrix4(local);
      floor = Math.min(floor, point.y);
    }
    return floor;
  };
}

function pickClip(
  clips: readonly T.AnimationClip[],
  pattern: RegExp
): T.AnimationClip | undefined {
  return clips.find((c) => pattern.test(c.name));
}

/** Smooth one-shot pulse used for curious glances and ear-like beats. */
function periodicPulse(
  time: number,
  phase: number,
  period: number,
  width = 0.5
): number {
  const local = (((time + phase) % period) + period) % period;
  if (local > width) return 0;
  return Math.sin((local / width) * Math.PI) ** 2;
}

/**
 * Instantiate an articulated Beatrix Potter / Redwall woodland critter from a
 * sculpted or Image-to-3D GLB (`badger_hero.glb`, `otter_hero.glb`, etc.).
 *
 * - Uses `SkeletonUtils.clone` so `SkinnedMesh` skeletons animate independently.
 * - If the GLB includes skeletal clips (`animations.length > 0`), drives them
 *   via `THREE.AnimationMixer` with smooth `crossFadeTo` transitions and
 *   distance-driven `timeScale`, then layers species gait
 *   bounce, curious head turns, role props and hand IK for rod, staff, basket
 *   and wheelbarrow.
 * - Otherwise binds named pivots (`Hip`, `Torso`, `Head`, `Ear_L/R`, `Arm_L/R`,
 *   `Leg_L/R`, `Tail`) to `applyCritterPose`.
 */
export function createCritterFromGLB(options: {
  glb: T.Group;
  animations?: readonly T.AnimationClip[];
  kit: CritterGeometryKit;
  species: CritterSpecies;
  role: CritterRole;
  traitSeed: number;
  personality: CritterPersonality;
  dusk: boolean;
  material: T.Material;
  inkMaterial: T.Material;
  waterDrop?: number;
}): ArticulatedCritter3D {
  const {
    glb,
    animations = [],
    kit,
    species,
    role,
    traitSeed,
    personality,
    dusk,
    material,
    inkMaterial,
    waterDrop = 0.28,
  } = options;

  const traits = resolveCritterTraits(species, traitSeed, personality, role);
  const layout = GLB_SCALE[species];

  const root = new T.Group();
  root.name = `critter-glb-${species}-${role}`;

  // Grounded soft contact shadow
  const shadow = new T.Mesh(kit.shadowGeo, kit.shadowMat);
  shadow.position.set(0, 0.015, 0);
  shadow.raycast = () => null;
  root.add(shadow);

  // Use SkeletonUtils.clone so skinned critters each get their own independent skeleton
  const model = cloneSkinned(glb) as T.Group;

  // Auto-normalize Image-to-3D / external GLBs that aren't ~0.75m tall or grounded at y=0
  let hasSkinnedMesh = false;
  model.traverse((obj) => {
    if (obj instanceof T.SkinnedMesh) hasSkinnedMesh = true;
  });

  // Blender-authored critters face +Y (-> -Z in glTF), while Tripo/Meshy skinned GLBs face +Z
  if (!hasSkinnedMesh) {
    model.rotation.y = Math.PI;
  } else {
    const bounds = new T.Box3().setFromObject(model);
    const size = bounds.getSize(new T.Vector3());
    if (size.y > 0.05 && (size.y < 0.45 || size.y > 1.1)) {
      const s = layout.targetHeight / size.y;
      model.scale.multiplyScalar(s);
      bounds.setFromObject(model);
    }
    const center = bounds.getCenter(new T.Vector3());
    model.position.set(-center.x, -bounds.min.y, -center.z);
  }

  // Inner body group lets us bounce, roll and lean the whole character while
  // keeping its contact shadow planted on the ground.
  const body = new T.Group();
  body.name = "critter-body";
  body.add(model);
  root.add(body);

  // Subtle per-individual watercolor wash tint so neighbors aren't identical clones
  const tintPalette = ["#ffffff", "#f7efe4", "#eef4f0"];
  const tint = tintPalette[traits.variantIndex % tintPalette.length] ?? "#ffffff";

  const face = createFace(traits, role);
  const paint = importedPaint(dusk, tint, false, undefined, face);

  // Collect meshes BEFORE adding ink-hull children so traverse() never recurses on them
  const meshes: T.Mesh[] = [];
  model.traverse((obj) => {
    if (obj instanceof T.Mesh) meshes.push(obj);
  });

  for (const obj of meshes) {
    obj.castShadow = true;
    obj.receiveShadow = true;
    obj.raycast = () => null;

    obj.material = Array.isArray(obj.material)
      ? obj.material.map((source) => paint.wrap(source, obj))
      : paint.wrap(obj.material, obj);
    attachImportedInk(obj, inkMaterial);
  }

  function disposePaint() {
    paint.dispose();
    const skeletons = new Set<T.Skeleton>();
    for (const mesh of meshes) {
      if (mesh instanceof T.SkinnedMesh) skeletons.add(mesh.skeleton);
    }
    skeletons.forEach((skeleton) => skeleton.dispose());
  }

  // Hide seated riverside boulder when Otter is walking along lanes
  const seatBoulder = model.getObjectByName("Seat_Boulder");
  if (seatBoulder) {
    seatBoulder.visible = role === "fisher";
  }

  // --- MODE A: SKELETAL ANIMATION MIXER (Tripo / Meshy / Blender Armature GLBs) ---
  if (animations.length > 0) {
    const idleClip =
      pickClip(animations, /idle|stand|breath|rest/i) ?? animations[0]!;
    const walkClip =
      pickClip(animations, /walk|run|hop|jog|move|stride/i) ?? idleClip;
    const workClip =
      pickClip(animations, /wave|chat|talk|work|carry|interact|action|fish|sit/i) ??
      idleClip;

    type ActionKey = "idle" | "walk" | "work";
    interface MixerState {
      mixer: T.AnimationMixer;
      actions: Record<ActionKey, T.AnimationAction>;
      activeKey: ActionKey;
    }

    const createMixerState = (): MixerState => {
      const mixer = new T.AnimationMixer(model);
      const actions: Record<ActionKey, T.AnimationAction> = {
        idle: mixer.clipAction(idleClip),
        walk: mixer.clipAction(walkClip),
        work: mixer.clipAction(workClip),
      };
      actions.idle.time = traits.phaseOffset % Math.max(idleClip.duration, 0.001);
      actions.idle.play();
      return { mixer, actions, activeKey: "idle" };
    };

    let state: MixerState | null = createMixerState();
    let prevTime: number | undefined;
    let prevDistance = 0;

    // Skeleton handles for the living layer. GLBs without named humanoid bones
    // (tests or earlier exports) still animate via the mixer alone.
    const armL = findPuppetArm(model, "L");
    const armR = findPuppetArm(model, "R");
    const bones = {
      spine: model.getObjectByName("Spine") ?? null,
      chest: model.getObjectByName("Chest") ?? null,
      neck: model.getObjectByName("Neck") ?? null,
      head: model.getObjectByName("Head") ?? null,
      leftEar: model.getObjectByName("Ear_L"),
      rightEar: model.getObjectByName("Ear_R"),
    };
    const overlay = new BoneOverlay(root);
    const skin = meshes.find((mesh): mesh is T.SkinnedMesh => mesh instanceof T.SkinnedMesh);
    const support = skin && soleHeight(skin, root);
    // PropertyMixer skips unchanged keys. Restore the clean clip pose before
    // evaluating it again, including on paused frames and constant tracks.
    const layered = new Map<T.Object3D, T.Quaternion>();
    for (const bone of [
      ...Object.values(bones),
      armL?.shoulder, armL?.upper, armL?.fore,
      armR?.shoulder, armR?.upper, armR?.fore,
    ]) {
      if (bone) layered.set(bone, bone.quaternion.clone());
    }

    const rigFish =
      role === "fisher" ? fishingRig(root, material, waterDrop, inkMaterial) : undefined;

    // Badger lantern crook (wardens, watchtower sentries and walkers).
    let staffMount: T.Group | null = null;
    let staffGrip: T.Object3D | null = null;
    let lanternLight: T.PointLight | null = null;
    if (species === "badger" && !rigFish && role !== "carter" && role !== "courier") {
      staffMount = createPuppetProp(
        kit.props.lanternStaff,
        material,
        inkMaterial,
        "lantern-staff"
      );
      root.add(staffMount);
      staffGrip = addPuppetMarker(staffMount, "staff-grip", ...STAFF_GRIP);
      lanternLight = new T.PointLight("#ffc459", 0.55, 2.8, 1.6);
      lanternLight.position.set(0.02, 0.37, 0.145);
      staffMount.add(lanternLight);
    }

    // Carried harvest basket for walkers transporting goods.
    let basketMount: T.Group | null = null;
    let basketLeft: T.Object3D | null = null;
    let basketRight: T.Object3D | null = null;
    if (!rigFish && !staffMount && role !== "carter") {
      basketMount = createPuppetProp(
        kit.props.basket,
        material,
        inkMaterial,
        "delivery-basket"
      );
      basketMount.position.set(0, 0.32, species === "hedgehog" ? 0.278 : species === "badger" ? 0.175 : 0.19);
      basketMount.scale.setScalar(0.84);
      body.add(basketMount);
      basketLeft = addPuppetMarker(basketMount, "basket-grip-left", -BASKET_RADIUS, 0.021, 0);
      basketRight = addPuppetMarker(basketMount, "basket-grip-right", BASKET_RADIUS, 0.021, 0);
      basketMount.visible = false;
    }

    // Hedgehog harvest wheelbarrow pushed with both paws.
    let barrowMount: T.Group | null = null;
    let barrowLeft: T.Object3D | null = null;
    let barrowRight: T.Object3D | null = null;
    let barrowWheel: T.Group | null = null;
    if (!rigFish && role === "carter") {
      barrowMount = new T.Group();
      barrowMount.name = "wheelbarrow";
      barrowMount.position.set(0, 0, 0.425);
      barrowMount.scale.setScalar(0.72);
      barrowMount.add(
        createPuppetProp(
          kit.props.wheelbarrowBed,
          material,
          inkMaterial,
          "wheelbarrow-bed"
        )
      );
      barrowLeft = addPuppetMarker(barrowMount, "barrow-grip-left", ...barrowGrip(-1));
      barrowRight = addPuppetMarker(barrowMount, "barrow-grip-right", ...barrowGrip(1));
      barrowWheel = createPuppetProp(
        kit.props.wheelbarrowWheel,
        material,
        inkMaterial,
        "wheelbarrow-wheel"
      );
      barrowWheel.position.set(0, BARROW_RADIUS, 0.42);
      barrowMount.add(barrowWheel);
      root.add(barrowMount);
    }

    root.scale.set(
      layout.baseScale * traits.widthScale,
      layout.baseScale * traits.heightScale,
      layout.baseScale * traits.widthScale
    );

    const target = new T.Vector3();
    const targetLocal = new T.Vector3();
    const aimHand = (arm: PuppetArm | null, marker: T.Object3D | null) => {
      if (!arm || !marker) return;
      marker.getWorldPosition(target);
      solvePuppetArmIK(arm, target, 20);
    };

    return {
      root,
      species,
      traits,
      pose(input: CritterPoseInput) {
        // React 18 StrictMode can run effect cleanup (dispose) then keep ticking
        // the same memoized actorModel; lazily re-bind the mixer if uncached.
        if (!state) {
          state = createMixerState();
        }
        const { mixer, actions } = state;
        const dt =
          prevTime === undefined ? 1 / 60 : Math.min(0.1, Math.max(0, input.time - prevTime));
        const stepDist = Math.max(0, input.distance - prevDistance);
        prevTime = input.time;
        prevDistance = input.distance;

        const desiredKey: ActionKey = input.moving
          ? "walk"
          : input.activity === "chat" ||
              input.activity === "handoff" ||
              input.activity === "repair" ||
              input.activity === "garden"
            ? "work"
            : "idle";

        if (desiredKey !== state.activeKey) {
          const prevAction = actions[state.activeKey];
          const nextAction = actions[desiredKey];
          if (nextAction !== prevAction) {
            nextAction.reset().play();
            prevAction.crossFadeTo(nextAction, 0.24, true);
          }
          state.activeKey = desiredKey;
        }

        // Match walk cadence to ground travel so small feet patter briskly and
        // don't skate across the cobbles.
        if (state.activeKey === "walk" && dt > 0.001) {
          const speed = stepDist / dt;
          const cycleDistance =
            WALK_CYCLE_DISTANCE[species] / traits.cadenceScale;
          actions.walk.timeScale = T.MathUtils.clamp(
            (speed * walkClip.duration) / cycleDistance,
            0.95,
            3.0
          );
        } else if (state.activeKey === "idle") {
          actions.idle.timeScale = 0.82 + 0.18 * traits.bounceScale;
        } else {
          actions[state.activeKey].timeScale = traits.cadenceScale;
        }

        layered.forEach((pose, bone) => bone.quaternion.copy(pose));
        mixer.update(dt);
        layered.forEach((pose, bone) => pose.copy(bone.quaternion));

        face.update(input);
        const act = actingPose(input, role, traits);
        const t = input.time;
        const phase = traits.phaseOffset;
        const breath = Math.sin(t * 2.15 + phase);
        const activeKey = state.activeKey;
        // Let the secondary motion fade with the feet when a villager
        // stops to chat or sets off again.
        const gait = actions.walk === actions.idle
          ? Number(activeKey === "walk")
          : actions.walk.isRunning() ? actions.walk.getEffectiveWeight() : 0;
        const exchange = input.exchange ?? 0;
        const reach = Math.sin(exchange * Math.PI);
        const duration = Math.max(walkClip.duration, 1e-3);
        const wp =
          (T.MathUtils.euclideanModulo(actions.walk.time, duration) / duration) *
          Math.PI *
          2;

        // Reset per-frame body transforms and prop visibility.
        body.position.set(0, 0, 0);
        body.rotation.set(0, 0, 0);
        if (basketMount) basketMount.visible = false;
        if (staffMount) staffMount.visible = true;
        if (barrowMount) barrowMount.visible = true;

        // --- FISHER: rod cradled in both paws with nibble & lift reactions ---
        if (rigFish) {
          const { tug, lift } = rigFish.update(t);
          // Watch the float, lean into the second bite, then settle a beat
          // after the rod. Keep breathing across the nine-second loop seam.
          const follow = rigFish.motion(t - 0.14);
          const weight = Math.sin(t * 0.82 + phase);

          overlay
            .add(bones.spine, 0.09 + 0.018 * breath + 0.042 * follow.tug - 0.09 * lift,
              -0.035, 0.028 * weight)
            .add(bones.chest, act.lean + 0.045 + 0.022 * tug - 0.035 * follow.lift,
              act.turn - 0.045 + 0.03 * weight, -0.012 * weight)
            .add(bones.neck, 0.04 + 0.025 * follow.tug, 0.2 * act.yaw, 0)
            .add(bones.head,
              act.pitch + 0.16 + 0.062 * tug - 0.13 * follow.lift - 0.02 * breath,
              0.07 + act.yaw + 0.035 * Math.sin(t * 0.57 + phase),
              act.roll - 0.035 * follow.tug)
            .apply();
          root.updateMatrixWorld(true);
          aimHand(armR, rigFish.lowerGrip);
          aimHand(armL, rigFish.upperGrip);
          return;
        }

        // --- LIVING LAYER: species gait, breathing, glances and work beats ---
        let bob = 0;
        let roll = 0;
        let headPitch = 0;
        let headYaw = 0;
        let headRoll = 0;

        if (gait > 0) {
          const step = Math.sin(wp);
          const hop = step * step;
          if (species === "rabbit") {
            bob = 0.036 * traits.bounceScale * hop;
            roll = 0.018 * traits.bounceScale * Math.sin(wp);
            body.rotation.x = 0.025 + 0.025 * hop;
            overlay.add(bones.chest, 0.02 * gait, -0.045 * step * gait, -roll * gait * 0.4);
            headPitch += -0.035 - 0.025 * hop;
            headYaw += 0.05 * Math.sin(wp + 0.4);
          } else if (species === "hedgehog") {
            bob = 0.013 * traits.bounceScale * hop;
            roll = 0.08 * traits.bounceScale * step;
            body.rotation.y = 0.035 * Math.sin(wp);
            overlay.add(bones.chest, 0.015 * gait, -0.055 * step * gait, -roll * gait * 0.45);
            headRoll += -roll * 0.4;
            headYaw += 0.045 * Math.sin(wp + 0.5);
          } else if (species === "badger") {
            bob = 0.014 * traits.bounceScale * hop;
            roll = 0.032 * traits.bounceScale * step;
            overlay.add(bones.chest, 0.015 * gait, -0.04 * step * gait, -roll * gait * 0.45);
            headPitch += -0.015 - 0.015 * hop;
            headYaw += 0.035 * Math.sin(wp + 0.3);
          } else {
            bob = 0.024 * traits.bounceScale * hop;
            roll = 0.045 * traits.bounceScale * step;
            body.rotation.x = 0.025;
            overlay.add(bones.chest, 0.02 * gait, -0.045 * step * gait, -roll * gait * 0.45);
            headPitch += -0.03 - 0.02 * hop;
            headYaw += 0.04 * Math.sin(wp + 0.4);
          }
          headPitch += 0.012 * breath;
          if (role === "carter") {
            // Lean in behind the wheelbarrow with both paws on the handles.
            overlay.add(bones.spine, 0.1 * gait, 0, 0);
            overlay.add(bones.chest, 0.05 * gait, 0, 0);
            headPitch -= 0.07;
          }
          bob *= gait;
          roll *= gait;
          headYaw *= gait;
          headPitch *= gait;
          headRoll *= gait;
          body.rotation.x *= gait;
          body.rotation.y *= gait;
        }
        if (gait < 1) {
          roll += (1 - gait) * 0.012 * Math.sin(t * 0.62 + phase);
          overlay.add(bones.spine, 0.01 * breath * (1 - gait), 0, 0);
          overlay.add(bones.chest, 0.014 * breath * (1 - gait), 0, 0);

          headPitch += (1 - gait) * (0.035 + 0.022 * breath);

          if (activeKey === "work") {
            bob +=
              0.008 * Math.abs(Math.sin(t * 4.1 + phase)) * (0.4 + 0.6 * reach);
            roll += 0.02 * Math.sin(t * 2.05 + phase) * (0.5 + 0.5 * reach);
            overlay.add(bones.spine, 0.05 * reach, 0, 0);
            overlay.add(
              bones.chest,
              0.05 * reach,
              0.035 * Math.sin(t * 2.05 + phase) * (0.5 + 0.5 * reach),
              0
            );
          }
        }

        // Watchtower lookout: sweeping gaze over the meadow, alert at dusk.
        if (role === "watchtower") {
          const alert = input.dusk ? 1 : 0;
          headPitch = (alert ? 0.05 : 0.025) + 0.018 * breath;
          overlay.add(bones.chest, 0.02 + alert * 0.02, 0, 0);
          bob += alert * 0.004 * Math.abs(Math.sin(t * 1.9 + phase));
        }

        headPitch += act.pitch;
        headYaw += act.yaw;
        headRoll += act.roll;
        overlay.add(bones.chest, act.lean, act.turn, 0);
        if (bones.leftEar && bones.rightEar) {
          // The ears settle after the landing. Only one pricks up to listen.
          const lag = 0.085 * gait * Math.sin(2 * wp - 0.8);
          const listen = periodicPulse(t, phase, traits.quirkPeriod, 0.54);
          overlay
            .add(bones.leftEar, lag - 0.12 * listen - 0.24 * act.ear, 0, 0.05 * listen + 0.13 * act.ear)
            .add(bones.rightEar, lag * 0.78, 0, -0.035 * breath);
        }
        // The authored idle rotates around bone-local axes, leaving the paws
        // splayed behind the hips. Lower free arms in character space instead.
        const idle = actions.idle === actions.walk
          ? Number(activeKey === "idle")
          : actions.idle.isRunning() ? actions.idle.getEffectiveWeight() : 0;
        const carrying = Boolean(input.loaded) && exchange < 0.5;
        if (idle && !barrowMount && !(carrying && basketMount)) {
          const tuck = species === "badger" ? 0.22 : species === "otter" ? 0.4 : 0.46;
          const relax = (arm: PuppetArm | null, side: number) => {
            if (!arm) return;
            // Let the otter's right paw settle over the creel rim.
            const forward = species === "otter" && side === 1 ? 0.58 : 0.17;
            overlay
              .add(arm.upper, -forward * idle, 0, -side * idle * (tuck + 0.016 * breath))
              .add(arm.fore, -idle * (0.43 + side * 0.035 + 0.025 * breath), 0, -side * idle * 0.17);
          };
          relax(armL, -1);
          if (!staffMount && role !== "vendor") relax(armR, 1);
        }
        body.position.y = bob;
        body.rotation.z = roll;
        overlay
          .add(bones.neck, headPitch * 0.25, headYaw * 0.25, headRoll * 0.3)
          .add(bones.head, headPitch, headYaw, headRoll)
          .apply();

        // Keep a supporting foot down. A rabbit alone gets a short flight
        // interval at the crest of its hop. Apply before solving held props.
        if (support) {
          root.updateMatrixWorld(true);
          const flight = species === "rabbit" ? Math.max(0, bob - 0.013) : 0;
          body.position.y += flight - support();
        }

        // Staff placement for badgers.
        if (staffMount && staffGrip) {
          const step = Math.sin(wp);
          const hop = step * step;
          const walkBob = gait * hop;
          const onDuty =
            (role === "watchtower" || role === "warden") &&
            (input.dusk || input.activity === "ward");
          if (role === "watchtower") {
            const alert = input.dusk ? 1 : 0;
            staffMount.position.set(
              0.19 - alert * 0.035,
              0.345 +
                alert * 0.14 +
                0.008 * Math.sin(t * 1.7 + phase) * (0.4 + alert),
              0.105 + alert * 0.02
            );
            staffMount.rotation.set(
              -0.03 + alert * 0.05,
              0,
              -0.035 -
                alert * 0.07 +
                0.025 * Math.sin(t * 1.4 + phase) * alert
            );
          } else if (onDuty) {
            staffMount.position.set(
              0.195,
              0.36 + 0.025 * walkBob + 0.008 * Math.sin(t * 1.8 + phase),
              0.115
            );
            staffMount.rotation.set(
              0.03 * Math.sin(t * 1.5 + phase),
              0,
              0.06 + 0.035 * Math.sin(wp) * gait
            );
          } else {
            staffMount.position.set(
              0.205,
              0.342 + 0.022 * walkBob,
              0.105 + 0.012 * gait * step
            );
            staffMount.rotation.set(
              0.035 * Math.sin(t * 1.4 + phase) + 0.04 * gait * step,
              0,
              -0.035 + 0.025 * gait * step
            );
          }
          if (lanternLight) {
            const flicker = 0.92 + 0.08 * Math.sin(t * 8.4 + phase);
            const base = input.dusk ? (onDuty ? 1.9 : 1.25) : 0.42;
            lanternLight.intensity = base * flicker;
          }
        }

        if (barrowWheel && barrowMount) {
          barrowWheel.rotation.x = input.distance / (BARROW_RADIUS * barrowMount.scale.z * root.scale.z);
        }
        if (basketMount) {
          // Present the load with the gesture, then let its weight settle.
          basketMount.position.y = 0.32 + 0.028 * reach - 0.32 * bob;
          basketMount.rotation.z = -0.6 * roll;
          basketMount.visible = carrying;
        }

        root.updateMatrixWorld(true);

        // Role props & expressive hand IK.
        if (staffMount && staffGrip) aimHand(armR, staffGrip);
        if (barrowLeft && barrowRight) {
          aimHand(armL, barrowLeft);
          aimHand(armR, barrowRight);
        }
        if (basketMount && basketMount.visible) {
          aimHand(armL, basketLeft);
          aimHand(armR, basketRight);
        }
        if (role === "vendor" && armR && !(basketMount?.visible)) {
          if (input.activity !== "handoff" && exchange < 0.02) {
            // Friendly market wave every few seconds, blending smoothly from
            // a relaxed hand-at-side rest target.
            const period = 6.2 + (traits.quirkPeriod % 1.7);
            const local = T.MathUtils.euclideanModulo(t + phase * 1.37, period);
            const waveTime = 1.55;
            const env =
              local < waveTime ? Math.sin((local / waveTime) * Math.PI) : 0;
            const wave =
              Math.sin((local / waveTime) * Math.PI * 4) * env;
            targetLocal.set(
              0.17 + 0.045 * wave,
              0.3 +
                0.325 * env +
                0.02 * wave * env +
                0.012 * Math.sin(t * 2.2 + phase),
              0.075 + 0.035 * env
            );
            target.copy(targetLocal);
            root.localToWorld(target);
            solvePuppetArmIK(armR, target);
          }
        }
      },
      sync() {},
      dispose() {
        if (state) {
          state.mixer.stopAllAction();
          state.mixer.uncacheRoot(model);
          state = null;
        }
        rigFish?.dispose();
        disposePaint();
      },
    };
  }

  // --- MODE B: NAMED-PIVOT PROCEDURAL ANIMATION FALLBACK ---
  const findPivot = (name: string): T.Group => {
    const found = model.getObjectByName(name);
    if (found instanceof T.Group) return found;
    if (found) {
      const wrap = new T.Group();
      wrap.name = `${name}_pivot`;
      return wrap;
    }
    return new T.Group();
  };

  const hipPivot = findPivot("Hip");
  const torsoPivot = findPivot("Torso");
  const headPivot = findPivot("Head");
  const leftEarPivot = findPivot("Ear_L");
  const rightEarPivot = findPivot("Ear_R");
  const leftArmPivot = findPivot("Arm_L");
  const rightArmPivot = findPivot("Arm_R");
  const leftLegPivot = findPivot("Leg_L");
  const rightLegPivot = findPivot("Leg_R");
  const tailPivot = findPivot("Tail");
  const baseHipY = hipPivot.position.y || layout.hipY;

  // Warm dusk PointLight on the Badger's lantern crook
  let lanternLight: T.PointLight | undefined;
  const staffNode = model.getObjectByName("Prop_LanternStaff");
  if (staffNode) {
    lanternLight = new T.PointLight("#ffc459", 0.65, 2.6, 1.6);
    lanternLight.position.set(0.032, 0.45, -0.14);
    staffNode.add(lanternLight);
  }

  const rigFish =
    role === "fisher"
      ? fishingRig(root, material, waterDrop, inkMaterial)
      : undefined;

  root.scale.set(
    layout.baseScale * traits.widthScale,
    layout.baseScale * traits.heightScale,
    layout.baseScale * traits.widthScale
  );

  const pivots: CritterRigPivots = {
    hipPivot,
    torsoPivot,
    headPivot,
    leftEarPivot,
    rightEarPivot,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    tailPivot,
    baseHipY,
    role,
    traits,
    lanternLight,
    fishingRig: rigFish,
  };

  return {
    root,
    species,
    traits,
    pose(input: CritterPoseInput) {
      applyCritterPose(pivots, input);
    },
    sync() {},
    dispose() {
      rigFish?.dispose();
      disposePaint();
    },
  };
}

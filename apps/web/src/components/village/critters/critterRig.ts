import type { CritterPersonality, CritterSpecies } from "@blocks/core";
import * as T from "three";
import { fishingRig } from "../fishingRig";
import type { Point } from "../crossing/paint";
import { applyCritterPose, type CritterRigPivots } from "./critterAnimator";
import type { CritterBatch, CritterBatchHandle } from "./critterBatch";
import { BARROW_RADIUS, barrowGrip } from "./critterProps";
import { addPuppetMarker } from "./critterPuppet";
import { resolveCritterTraits } from "./critterTraits";
import type {
  ArticulatedCritter3D,
  CritterGeometryKit,
  CritterPoseInput,
  CritterRole,
} from "./types";

interface SpeciesLayout {
  hipY: number;
  headAt: Point;
  leftEarAt: Point;
  rightEarAt: Point;
  leftArmAt: Point;
  rightArmAt: Point;
  leftLegAt: Point;
  rightLegAt: Point;
  tailAt: Point;
  neckAt: Point;
  satchelAt: Point;
  baseScale: number;
}

const SPECIES_LAYOUTS: Record<CritterSpecies, SpeciesLayout> = {
  rabbit: {
    hipY: 0.22,
    headAt: [0, 0.37, 0.012],
    leftEarAt: [-0.052, 0.11, -0.015],
    rightEarAt: [0.052, 0.11, -0.015],
    leftArmAt: [-0.145, 0.285, 0.01],
    rightArmAt: [0.145, 0.285, 0.01],
    leftLegAt: [-0.068, 0, 0],
    rightLegAt: [0.068, 0, 0],
    tailAt: [0, 0.035, -0.118],
    neckAt: [0, 0.325, 0.015],
    satchelAt: [-0.145, 0.075, 0.02],
    baseScale: 0.98,
  },
  badger: {
    hipY: 0.21,
    headAt: [0, 0.38, 0.022],
    leftEarAt: [-0.095, 0.095, -0.025],
    rightEarAt: [0.095, 0.095, -0.025],
    leftArmAt: [-0.175, 0.28, 0.015],
    rightArmAt: [0.175, 0.28, 0.015],
    leftLegAt: [-0.086, 0, 0],
    rightLegAt: [0.086, 0, 0],
    tailAt: [0, 0.03, -0.13],
    neckAt: [0, 0.33, 0.02],
    satchelAt: [-0.175, 0.085, 0.03],
    baseScale: 1.05,
  },
  hedgehog: {
    hipY: 0.2,
    headAt: [0, 0.34, 0.025],
    leftEarAt: [-0.095, 0.055, 0.02],
    rightEarAt: [0.095, 0.055, 0.02],
    leftArmAt: [-0.148, 0.245, 0.025],
    rightArmAt: [0.148, 0.245, 0.025],
    leftLegAt: [-0.064, 0, 0],
    rightLegAt: [0.064, 0, 0],
    tailAt: [0, 0.02, -0.14],
    neckAt: [0, 0.3, 0.025],
    satchelAt: [-0.155, 0.075, 0.02],
    baseScale: 0.92,
  },
  otter: {
    hipY: 0.21,
    headAt: [0, 0.365, 0.018],
    leftEarAt: [-0.108, 0.052, -0.01],
    rightEarAt: [0.108, 0.052, -0.01],
    leftArmAt: [-0.142, 0.275, 0.015],
    rightArmAt: [0.142, 0.275, 0.015],
    leftLegAt: [-0.066, 0, 0],
    rightLegAt: [0.066, 0, 0],
    tailAt: [0, 0.025, -0.11],
    neckAt: [0, 0.32, 0.02],
    satchelAt: [0.155, 0.08, 0.01],
    baseScale: 1.0,
  },
};

interface BatchAnchor {
  anchor: T.Object3D;
  handle: CritterBatchHandle;
}

function attachMesh(
  geo: T.BufferGeometry,
  parent: T.Object3D,
  material: T.Material,
  inkMaterial: T.Material,
  at: Point = [0, 0, 0],
  withInk = true,
  castShadow = false,
  batch?: CritterBatch,
  batchAnchors?: BatchAnchor[]
): T.Object3D {
  if (batch) {
    const anchor = new T.Object3D();
    anchor.position.set(...at);
    parent.add(anchor);
    batchAnchors?.push({ anchor, handle: batch.addBody(geo, withInk) });
    return anchor;
  }
  const mesh = new T.Mesh(geo, material);
  mesh.position.set(...at);
  // Only the main body volumes need shadow-map passes; limbs, accessories and
  // ink hulls read from the soft contact blob without adding extra draws.
  mesh.castShadow = castShadow;
  mesh.raycast = () => null;
  if (withInk) {
    const hull = new T.Mesh(geo, inkMaterial);
    hull.raycast = () => null;
    mesh.add(hull);
  }
  parent.add(mesh);
  return mesh;
}

/**
 * Instantiate a lightweight, procedurally varied Beatrix Potter / Redwall
 * articulated woodland critter sharing cached BufferGeometries from `kit`.
 */
export function createCritter3D(options: {
  kit: CritterGeometryKit;
  species: CritterSpecies;
  role: CritterRole;
  traitSeed: number;
  personality: CritterPersonality;
  material: T.Material;
  inkMaterial: T.Material;
  waterDrop?: number;
  batch?: CritterBatch;
}): ArticulatedCritter3D {
  const {
    kit,
    species,
    role,
    traitSeed,
    personality,
    material,
    inkMaterial,
    waterDrop = 0.28,
    batch,
  } = options;

  const traits = resolveCritterTraits(species, traitSeed, personality, role);
  const layout = SPECIES_LAYOUTS[species];
  const variants = kit.species[species];
  const parts = variants[traits.variantIndex % variants.length]!;

  const root = new T.Group();
  root.name = `critter-${species}-${role}`;
  const batchAnchors: BatchAnchor[] = [];
  const attach = (
    geo: T.BufferGeometry,
    parent: T.Object3D,
    at: Point = [0, 0, 0],
    withInk = true,
    castShadow = false
  ) =>
    attachMesh(
      geo,
      parent,
      material,
      inkMaterial,
      at,
      withInk,
      castShadow,
      batch,
      batchAnchors
    );

  // Grounded watercolor contact shadow (shared geo & mat from kit)
  if (batch) {
    const anchor = new T.Object3D();
    anchor.position.set(0, 0.015, role === "carter" ? 0.28 : 0);
    if (role === "carter") anchor.scale.set(1.5, 1, 1.5);
    root.add(anchor);
    batchAnchors.push({ anchor, handle: batch.addShadow() });
  } else {
    const shadow = new T.Mesh(kit.shadowGeo, kit.shadowMat);
    shadow.position.set(0, 0.015, role === "carter" ? 0.28 : 0);
    if (role === "carter") shadow.scale.set(1.5, 1, 1.5);
    shadow.raycast = () => null;
    root.add(shadow);
  }

  // Articulated rig hierarchy
  const hipPivot = new T.Group();
  hipPivot.position.set(0, layout.hipY, 0);
  root.add(hipPivot);

  const torsoPivot = new T.Group();
  hipPivot.add(torsoPivot);
  attach(parts.torso, torsoPivot, [0, 0, 0], true, true);

  // Head + independently articulated ears + optional procedural hat
  const headPivot = new T.Group();
  headPivot.position.set(...layout.headAt);
  torsoPivot.add(headPivot);
  attach(parts.head, headPivot, [0, 0, 0], true, true);

  const leftEarPivot = new T.Group();
  leftEarPivot.position.set(...layout.leftEarAt);
  headPivot.add(leftEarPivot);
  attach(parts.leftEar, leftEarPivot);

  const rightEarPivot = new T.Group();
  rightEarPivot.position.set(...layout.rightEarAt);
  headPivot.add(rightEarPivot);
  attach(parts.rightEar, rightEarPivot);

  if (traits.wearsHat && parts.hat) {
    attach(parts.hat, headPivot);
  }
  if (traits.wearsNeckerchief) {
    attach(parts.neckerchief, torsoPivot, layout.neckAt);
  }

  // Arms
  const leftArmPivot = new T.Group();
  leftArmPivot.position.set(...layout.leftArmAt);
  torsoPivot.add(leftArmPivot);
  attach(parts.leftArm, leftArmPivot);

  const rightArmPivot = new T.Group();
  rightArmPivot.position.set(...layout.rightArmAt);
  torsoPivot.add(rightArmPivot);
  attach(parts.rightArm, rightArmPivot);

  // Legs (omitted for seated riverside fisher)
  const leftLegPivot = new T.Group();
  leftLegPivot.position.set(...layout.leftLegAt);
  hipPivot.add(leftLegPivot);

  const rightLegPivot = new T.Group();
  rightLegPivot.position.set(...layout.rightLegAt);
  hipPivot.add(rightLegPivot);

  if (role !== "fisher") {
    attach(parts.leftLeg, leftLegPivot);
    attach(parts.rightLeg, rightLegPivot);
  }

  // Articulated tail
  const tailPivot = new T.Group();
  tailPivot.position.set(...layout.tailAt);
  torsoPivot.add(tailPivot);
  attach(parts.tail, tailPivot);

  // Procedural hip satchel or otter reed fishing creel
  if (traits.carriesSatchel) {
    const bagGeo = species === "otter" ? kit.props.creel : kit.props.satchel;
    attach(bagGeo, torsoPivot, layout.satchelAt);
  }

  // Role & species props (all geometries shared from kit)
  let basket: T.Object3D | undefined;
  if (role === "courier" || role === "vendor" || role === "gardener" || role === "miller") {
    basket = attach(
      role === "vendor" ? kit.props.crate : kit.props.basket,
      torsoPivot,
      [0, 0.14, 0.23]
    );
    basket.name = "delivery-basket";
  }

  let mallet: T.Object3D | undefined;
  if (species === "rabbit" && role !== "fisher" && role !== "carter") {
    mallet = attach(kit.props.mallet, rightArmPivot, [0.018, -0.21, 0.045]);
    mallet.name = "carpenter-mallet";
  }

  let lanternStaff: T.Object3D | undefined;
  let lanternLight: T.PointLight | undefined;
  if (role === "warden" || role === "watchtower" || species === "badger") {
    lanternStaff = attach(kit.props.lanternStaff, rightArmPivot, [0.025, -0.18, 0.05]);
    lanternStaff.name = "lantern-staff";
    lanternLight = new T.PointLight("#ffc459", 0.55, 2.4, 1.6);
    lanternLight.position.set(0.02, 0.37, 0.145);
    lanternStaff.add(lanternLight);
  }

  let wateringCan: T.Object3D | undefined;
  let waterStream: T.Object3D | undefined;
  if (role === "gardener") {
    wateringCan = attach(kit.props.wateringCan, torsoPivot, [0, 0.16, 0.24]);
    wateringCan.name = "copper-can";
    waterStream = attach(kit.props.waterStream, wateringCan, [0, 0.11, 0.24], false);
    waterStream.name = "watering";
  }

  let wheelbarrowWheel: T.Object3D | undefined;
  let handles: [T.Object3D, T.Object3D] | undefined;
  if (role === "carter") {
    const bed = attach(kit.props.wheelbarrowBed, root, [0, 0, 0.44]);
    handles = [
      addPuppetMarker(bed, "barrow-grip-left", ...barrowGrip(-1)),
      addPuppetMarker(bed, "barrow-grip-right", ...barrowGrip(1)),
    ];
    wheelbarrowWheel = attach(kit.props.wheelbarrowWheel, root, [0, BARROW_RADIUS, 0.86]);
  }

  const rigFish =
    role === "fisher"
      ? fishingRig(root, material, waterDrop, inkMaterial)
      : undefined;

  // Apply subtle procedural proportions per individual (height + stoutness)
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
    baseHipY: layout.hipY,
    role,
    traits,
    basket,
    mallet,
    lanternStaff,
    lanternLight,
    wateringCan,
    waterStream,
    wheelbarrowWheel,
    fishingRig: rigFish,
  };

  // The lightweight otter has one rigid sleeve per arm. Aim its painted
  // paw centre at the same moving handle used by the skinned model.
  const reach = new T.Vector3();
  const paw = new T.Vector3();
  function clasp(arm: T.Group, marker: T.Object3D, side: number) {
    torsoPivot.worldToLocal(marker.getWorldPosition(reach));
    reach.sub(arm.position);
    const x = side * 0.02;
    const z = 0.042;
    const length = Math.sqrt(Math.max(0, reach.lengthSq() - x * x - z * z));
    arm.scale.y = length / 0.2;
    arm.quaternion.setFromUnitVectors(paw.set(x, -length, z).normalize(), reach.normalize());
  }

  let removeTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelPendingRemoval = () => {
    if (removeTimer !== null) {
      clearTimeout(removeTimer);
      removeTimer = null;
    }
  };

  const sync = () => {
    if (!batch || batchAnchors.length === 0) return;
    cancelPendingRemoval();
    root.updateMatrixWorld(true);
    for (const { anchor, handle } of batchAnchors) {
      let visible = true;
      for (let p: T.Object3D | null = anchor; p; p = p.parent) {
        if (!p.visible) {
          visible = false;
          break;
        }
      }
      batch.setVisible(handle, visible);
      if (visible) batch.setTransform(handle, anchor.matrixWorld);
    }
  };

  return {
    root,
    species,
    traits,
    pose(input: CritterPoseInput) {
      applyCritterPose(pivots, input);
      if (rigFish && species === "otter") {
        torsoPivot.rotation.x = 0.18;
        clasp(leftArmPivot, rigFish.upperGrip, -1);
        clasp(rightArmPivot, rigFish.lowerGrip, 1);
      }
      if (handles && wheelbarrowWheel) {
        clasp(leftArmPivot, handles[0], -1);
        clasp(rightArmPivot, handles[1], 1);
        wheelbarrowWheel.rotation.x = input.distance / (BARROW_RADIUS * root.scale.z);
      }
      sync();
    },
    sync,
    dispose() {
      rigFish?.dispose();
      if (!batch) return;
      // Hide immediately, then defer slot reclamation so Strict Mode's
      // immediate mount -> cleanup -> mount cycle can revive the same rig.
      for (const { handle } of batchAnchors) batch.setVisible(handle, false);
      if (removeTimer !== null) return;
      removeTimer = setTimeout(() => {
        removeTimer = null;
        for (const { handle } of batchAnchors) batch.remove(handle);
      }, 250);
    },
  };
}

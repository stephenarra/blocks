import type { CritterPersonality, CritterSpecies } from "@blocks/core";
import * as T from "three";
import { fishingRig } from "../fishingRig";
import type { Point } from "../crossing/paint";
import { applyCritterPose, type CritterRigPivots } from "./critterAnimator";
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
    baseScale: 0.88,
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
    baseScale: 0.94,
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
    baseScale: 0.85,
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
    baseScale: 0.89,
  },
};

function attachMesh(
  geo: T.BufferGeometry,
  parent: T.Object3D,
  material: T.Material,
  inkMaterial: T.Material,
  at: Point = [0, 0, 0],
  withInk = true
): T.Mesh {
  const mesh = new T.Mesh(geo, material);
  mesh.position.set(...at);
  mesh.castShadow = true;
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
  } = options;

  const traits = resolveCritterTraits(species, traitSeed, personality, role);
  const layout = SPECIES_LAYOUTS[species];
  const variants = kit.species[species];
  const parts = variants[traits.variantIndex % variants.length]!;

  const root = new T.Group();
  root.name = `critter-${species}-${role}`;

  // Grounded watercolor contact shadow (shared geo & mat from kit)
  const shadow = new T.Mesh(kit.shadowGeo, kit.shadowMat);
  shadow.position.set(0, 0.015, role === "carter" ? 0.28 : 0);
  if (role === "carter") shadow.scale.set(1.5, 1, 1.5);
  shadow.raycast = () => null;
  root.add(shadow);

  // Articulated rig hierarchy
  const hipPivot = new T.Group();
  hipPivot.position.set(0, layout.hipY, 0);
  root.add(hipPivot);

  const torsoPivot = new T.Group();
  hipPivot.add(torsoPivot);
  attachMesh(parts.torso, torsoPivot, material, inkMaterial);

  // Head + independently articulated ears + optional procedural hat
  const headPivot = new T.Group();
  headPivot.position.set(...layout.headAt);
  torsoPivot.add(headPivot);
  attachMesh(parts.head, headPivot, material, inkMaterial);

  const leftEarPivot = new T.Group();
  leftEarPivot.position.set(...layout.leftEarAt);
  headPivot.add(leftEarPivot);
  attachMesh(parts.leftEar, leftEarPivot, material, inkMaterial);

  const rightEarPivot = new T.Group();
  rightEarPivot.position.set(...layout.rightEarAt);
  headPivot.add(rightEarPivot);
  attachMesh(parts.rightEar, rightEarPivot, material, inkMaterial);

  if (traits.wearsHat && parts.hat) {
    attachMesh(parts.hat, headPivot, material, inkMaterial);
  }
  if (traits.wearsNeckerchief) {
    attachMesh(parts.neckerchief, torsoPivot, material, inkMaterial, layout.neckAt);
  }

  // Arms
  const leftArmPivot = new T.Group();
  leftArmPivot.position.set(...layout.leftArmAt);
  torsoPivot.add(leftArmPivot);
  attachMesh(parts.leftArm, leftArmPivot, material, inkMaterial);

  const rightArmPivot = new T.Group();
  rightArmPivot.position.set(...layout.rightArmAt);
  torsoPivot.add(rightArmPivot);
  attachMesh(parts.rightArm, rightArmPivot, material, inkMaterial);

  // Legs (omitted for seated riverside fisher)
  const leftLegPivot = new T.Group();
  leftLegPivot.position.set(...layout.leftLegAt);
  hipPivot.add(leftLegPivot);

  const rightLegPivot = new T.Group();
  rightLegPivot.position.set(...layout.rightLegAt);
  hipPivot.add(rightLegPivot);

  if (role !== "fisher") {
    attachMesh(parts.leftLeg, leftLegPivot, material, inkMaterial);
    attachMesh(parts.rightLeg, rightLegPivot, material, inkMaterial);
  }

  // Articulated tail
  const tailPivot = new T.Group();
  tailPivot.position.set(...layout.tailAt);
  torsoPivot.add(tailPivot);
  attachMesh(parts.tail, tailPivot, material, inkMaterial);

  // Procedural hip satchel or otter reed fishing creel
  if (traits.carriesSatchel) {
    const bagGeo = species === "otter" ? kit.props.creel : kit.props.satchel;
    attachMesh(bagGeo, torsoPivot, material, inkMaterial, layout.satchelAt);
  }

  // Role & species props (all geometries shared from kit)
  let basket: T.Mesh | undefined;
  if (role === "courier" || role === "vendor" || role === "gardener" || role === "miller") {
    basket = attachMesh(
      role === "vendor" ? kit.props.crate : kit.props.basket,
      torsoPivot,
      material,
      inkMaterial,
      [0, 0.14, 0.23]
    );
    basket.name = "delivery-basket";
  }

  let mallet: T.Mesh | undefined;
  if (species === "rabbit" && role !== "fisher" && role !== "carter") {
    mallet = attachMesh(
      kit.props.mallet,
      rightArmPivot,
      material,
      inkMaterial,
      [0.018, -0.21, 0.045]
    );
    mallet.name = "carpenter-mallet";
  }

  let lanternStaff: T.Mesh | undefined;
  let lanternLight: T.PointLight | undefined;
  if (role === "warden" || role === "watchtower" || species === "badger") {
    lanternStaff = attachMesh(
      kit.props.lanternStaff,
      rightArmPivot,
      material,
      inkMaterial,
      [0.025, -0.18, 0.05]
    );
    lanternStaff.name = "lantern-staff";
    lanternLight = new T.PointLight("#ffc459", 0.55, 2.4, 1.6);
    lanternLight.position.set(0.02, 0.37, 0.145);
    lanternStaff.add(lanternLight);
  }

  let wateringCan: T.Mesh | undefined;
  let waterStream: T.Mesh | undefined;
  if (role === "gardener") {
    wateringCan = attachMesh(
      kit.props.wateringCan,
      torsoPivot,
      material,
      inkMaterial,
      [0, 0.16, 0.24]
    );
    wateringCan.name = "copper-can";
    waterStream = attachMesh(
      kit.props.waterStream,
      wateringCan,
      material,
      inkMaterial,
      [0, 0.11, 0.24],
      false
    );
    waterStream.name = "watering";
  }

  let wheelbarrowWheel: T.Mesh | undefined;
  if (role === "carter") {
    attachMesh(kit.props.wheelbarrowBed, root, material, inkMaterial, [0, 0, 0.44]);
    wheelbarrowWheel = attachMesh(
      kit.props.wheelbarrowWheel,
      root,
      material,
      inkMaterial,
      [0, 0.145, 0.86]
    );
  }

  const rigFish = role === "fisher" ? fishingRig(root, material, waterDrop) : undefined;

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

  return {
    root,
    species,
    traits,
    pose(input: CritterPoseInput) {
      applyCritterPose(pivots, input);
    },
    dispose() {
      rigFish?.dispose();
    },
  };
}

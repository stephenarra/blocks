import * as T from "three";

/** A single arm chain from shoulder socket to the authored grip anchor. */
export interface PuppetArm {
  shoulder?: T.Object3D;
  upper: T.Object3D;
  fore: T.Object3D;
  grip: T.Object3D;
}

export function findPuppetArm(
  model: T.Object3D,
  side: "L" | "R"
): PuppetArm | null {
  const upper = model.getObjectByName(`UpperArm_${side}`);
  const fore = model.getObjectByName(`Forearm_${side}`);
  const grip = model.getObjectByName(side === "L" ? "GripLeft" : "GripRight");
  if (!upper || !fore || !grip) return null;
  return {
    shoulder: model.getObjectByName(`Shoulder_${side}`) ?? undefined,
    upper,
    fore,
    grip,
  };
}

/**
 * Collect root-relative additive rotations for a frame, then apply them after
 * the animation mixer. Parent bones are always solved before children so the
 * deltas compose in the character's own frame rather than bone-local axes.
 */
export class BoneOverlay {
  private rotations = new Map<T.Object3D, T.Vector3>();

  constructor(private readonly root: T.Object3D) {}

  add(
    bone: T.Object3D | null | undefined,
    x = 0,
    y = 0,
    z = 0
  ): this {
    if (!bone || (!x && !y && !z)) return this;
    let value = this.rotations.get(bone);
    if (!value) {
      value = new T.Vector3();
      this.rotations.set(bone, value);
    }
    value.x += x;
    value.y += y;
    value.z += z;
    return this;
  }

  apply(): void {
    if (this.rotations.size === 0) return;
    this.root.updateMatrixWorld(true);
    const rootQ = new T.Quaternion();
    const rootQInv = new T.Quaternion();
    const parentQ = new T.Quaternion();
    const parentQInv = new T.Quaternion();
    const localQ = new T.Quaternion();
    const deltaW = new T.Quaternion();
    const deltaL = new T.Quaternion();
    const euler = new T.Euler(0, 0, 0, "YXZ");
    this.root.getWorldQuaternion(rootQ);
    rootQInv.copy(rootQ).invert();
    const ordered = [...this.rotations.entries()].sort(
      ([a], [b]) => boneDepth(a) - boneDepth(b)
    );
    for (const [bone, rotation] of ordered) {
      const parent = bone.parent;
      if (!parent) continue;
      euler.set(rotation.x, rotation.y, rotation.z, "YXZ");
      localQ.setFromEuler(euler);
      deltaW.copy(rootQ).multiply(localQ).multiply(rootQInv);
      parent.getWorldQuaternion(parentQ);
      parentQInv.copy(parentQ).invert();
      deltaL.copy(parentQInv).multiply(deltaW).multiply(parentQ);
      bone.quaternion.premultiply(deltaL).normalize();
      bone.updateWorldMatrix(false, true);
    }
    this.rotations.clear();
  }
}

function boneDepth(bone: T.Object3D): number {
  let depth = 0;
  for (let node: T.Object3D | null = bone; node; node = node.parent) depth += 1;
  return depth;
}

/**
 * Cyclic-coordinate-descent IK for a small arm chain. Rotations are applied in
 * world space so the solver is independent of the GLB's bone-axis convention.
 */
export function solvePuppetArmIK(
  arm: PuppetArm,
  targetWorld: T.Vector3,
  iterations = 10,
  maxStep = 0.42
): number {
  const chain = arm.shoulder
    ? [arm.shoulder, arm.upper, arm.fore]
    : [arm.upper, arm.fore];
  const joint = new T.Vector3();
  const end = arm.grip.getWorldPosition(new T.Vector3());
  const toEnd = new T.Vector3();
  const toTarget = new T.Vector3();
  const axis = new T.Vector3();
  const deltaW = new T.Quaternion();
  const parentQ = new T.Quaternion();
  const parentQInv = new T.Quaternion();
  const deltaL = new T.Quaternion();

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    let moved = false;
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const bone = chain[index]!;
      bone.getWorldPosition(joint);
      toEnd.subVectors(end, joint);
      toTarget.subVectors(targetWorld, joint);
      const endLength = toEnd.length();
      const targetLength = toTarget.length();
      if (endLength < 1e-6 || targetLength < 1e-6) continue;
      const cosine = T.MathUtils.clamp(
        toEnd.dot(toTarget) / (endLength * targetLength),
        -1,
        1
      );
      const angle = Math.acos(cosine);
      if (angle < 1e-4) continue;
      axis.crossVectors(toEnd, toTarget);
      if (axis.lengthSq() < 1e-10) continue;
      axis.normalize();
      const step = Math.min(angle, index === 0 && arm.shoulder ? maxStep * 0.6 : maxStep);
      deltaW.setFromAxisAngle(axis, step);
      const parent = bone.parent;
      if (!parent) continue;
      parent.getWorldQuaternion(parentQ);
      parentQInv.copy(parentQ).invert();
      deltaL.copy(parentQInv).multiply(deltaW).multiply(parentQ);
      bone.quaternion.premultiply(deltaL).normalize();
      bone.updateWorldMatrix(false, true);
      end.copy(arm.grip.getWorldPosition(end));
      moved = true;
    }
    if (!moved || end.distanceToSquared(targetWorld) < 1e-7) break;
  }
  return end.distanceTo(targetWorld);
}

/** A watermark-style painted prop sharing cached kit geometry + sepia ink hull. */
export function createPuppetProp(
  geometry: T.BufferGeometry,
  material: T.Material,
  inkMaterial: T.Material,
  name?: string
): T.Group {
  const group = new T.Group();
  if (name) group.name = name;
  const mesh = new T.Mesh(geometry, material);
  mesh.raycast = () => null;
  if (inkMaterial) {
    const hull = new T.Mesh(geometry, inkMaterial);
    hull.raycast = () => null;
    mesh.add(hull);
  }
  group.add(mesh);
  return group;
}

export function addPuppetMarker(
  parent: T.Object3D,
  name: string,
  x: number,
  y: number,
  z: number
): T.Object3D {
  const marker = new T.Object3D();
  marker.name = name;
  marker.position.set(x, y, z);
  parent.add(marker);
  return marker;
}

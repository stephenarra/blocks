import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Part, Position } from "@blocks/core";
import {
  resolveConnectedAppearance,
  type ConnectedAppearance,
  type ConnectedAppearanceOptions,
} from "./connectedAppearance";

import { getPartGeometry, quarterTurnToRadians } from "./geometries";

const wingSegments = new Map<string, THREE.BufferGeometry>();
const armorPlates = new Map<string, THREE.BufferGeometry>();
const derivedGeometries = new WeakMap<
  THREE.BufferGeometry,
  Map<string, THREE.BufferGeometry>
>();

function getDerivedCache(base: THREE.BufferGeometry) {
  let cache = derivedGeometries.get(base);
  if (!cache) {
    cache = new Map();
    derivedGeometries.set(base, cache);
  }
  return cache;
}

function wingSegment(
  index: number,
  length: number,
  reversed: boolean,
  joinFront: boolean,
  joinBack: boolean,
  horizontalRotation?: Part["rotation"]
) {
  const key = [index, length, reversed, joinFront, joinBack, horizontalRotation?.join(",")].join(":");
  const cached = wingSegments.get(key);
  if (cached) return cached;

  const left = (reversed ? length - index : index) / length;
  const right = (reversed ? length - index - 1 : index + 1) / length;
  const leading = (span: number) => joinFront ? 0.5 : 0.46 - 0.68 * span;
  const trailing = (span: number) => joinBack ? -0.5 : -0.5 + 0.08 * span;
  const shape = new THREE.Shape()
    .moveTo(-0.5, leading(left))
    .lineTo(0.5, leading(right))
    .lineTo(0.5, trailing(right))
    .lineTo(-0.5, trailing(left))
    .closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: false });
  geometry.translate(0, 0, -0.18);
  geometry.rotateX(-Math.PI / 2);
  if (horizontalRotation) {
    const rotation = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(...quarterTurnToRadians(horizontalRotation))
    );
    geometry.applyQuaternion(rotation.invert());
  }
  wingSegments.set(key, geometry);
  return geometry;
}

function armorPlate(t0: number, t1: number) {
  const key = `${t0.toFixed(4)}:${t1.toFixed(4)}`;
  const cached = armorPlates.get(key);
  if (cached) return cached;

  const lip = (t: number) => 0.5 - t * 0.92;
  const shape = new THREE.Shape()
    .moveTo(-0.5, -0.5)
    .lineTo(0.5, -0.5)
    .lineTo(0.5, lip(t1))
    .lineTo(-0.5, lip(t0))
    .closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  geometry.translate(0, 0, -0.5);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  armorPlates.set(key, geometry);
  return geometry;
}

function wheelHub(base: THREE.BufferGeometry, toward: Position) {
  const cache = getDerivedCache(base);
  const key = `wheel_hub:${toward.join(",")}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const length = Math.hypot(...toward);
  const reach = Math.max(0.45, length - 0.2);
  const axle = new THREE.CylinderGeometry(0.11, 0.13, reach, 8);
  const dir = new THREE.Vector3(...toward).multiplyScalar(1 / length);
  axle.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
  );
  axle.translate(...dir.multiplyScalar(reach / 2).toArray());
  if (base.hasAttribute("color")) {
    const colors = new Float32Array(axle.getAttribute("position").count * 3);
    const color = new THREE.Color(0x8d879c);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    axle.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  const copy = base.clone();
  const geometry = mergeGeometries([copy, axle]) ?? base;
  copy.dispose();
  axle.dispose();
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  cache.set(key, geometry);
  return geometry;
}

function mountedGeometry(
  base: THREE.BufferGeometry,
  bumper: boolean,
  mounted: boolean,
  joinLeft: boolean,
  joinRight: boolean
) {
  const cache = getDerivedCache(base);
  const key = `mounted:${bumper}:${mounted}:${joinLeft}:${joinRight}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const geometry = base.clone();
  const positions = geometry.getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    let nextX = x;
    let nextY = y;
    let nextZ = z;
    if (bumper && y < -0.4) {
      nextX = x * 1.32;
      nextY = y - 0.13;
      nextZ = z * 1.32;
    } else if (!bumper && mounted && z > 0.3) {
      nextZ = z + 0.12 * (z - 0.3) / 0.2;
    }
    if (!bumper && joinRight && x > 0.35) nextX = 0.5;
    if (!bumper && joinLeft && x < -0.35) nextX = -0.5;
    positions.setXYZ(i, nextX, nextY, nextZ);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  cache.set(key, geometry);
  return geometry;
}

export function getConnectedGeometries(
  parts: Readonly<Record<string, Part>>,
  getBaseGeometry: (kind: string) => THREE.BufferGeometry,
  options?: ConnectedAppearanceOptions
) {
  if (options?.profile === "architecture") {
    return collectArchitectureGeometries(parts, options.showPiers === true);
  }
  const geometries = new Map<string, THREE.BufferGeometry>();
  for (const [id, appearance] of resolveConnectedAppearance(parts)) {
    if (appearance.kind === "wing_panel") {
      const { index, length, reversed, joinFront, joinBack, horizontalRotation } = appearance;
      geometries.set(id, wingSegment(index, length, reversed, joinFront, joinBack, horizontalRotation));
    } else if (appearance.kind === "armor_plate") {
      geometries.set(id, armorPlate(appearance.t0, appearance.t1));
    } else if (appearance.kind === "wheel_hub") {
      geometries.set(id, wheelHub(getBaseGeometry("wheel"), appearance.toward));
    } else if (appearance.kind === "bumper_mount") {
      geometries.set(id, mountedGeometry(getBaseGeometry("bumper"), true, true, false, false));
    } else if (appearance.kind === "shield_mount") {
      geometries.set(id, mountedGeometry(
        getBaseGeometry("shield"),
        false,
        appearance.mounted,
        appearance.joinLeft,
        appearance.joinRight
      ));
    }
  }
  return geometries;
}

type Axis = "px" | "nx" | "py" | "ny" | "pz" | "nz";
type XYZ = [number, number, number];

/** Bit layout matches the mask written by `resolveArchitectureAppearance`. */
const AXIS_BIT: Record<Axis, number> = {
  px: 1,
  nx: 2,
  py: 4,
  ny: 8,
  pz: 16,
  nz: 32,
};

const AXIS_VECTOR: Record<Axis, THREE.Vector3> = {
  px: new THREE.Vector3(1, 0, 0),
  nx: new THREE.Vector3(-1, 0, 0),
  py: new THREE.Vector3(0, 1, 0),
  ny: new THREE.Vector3(0, -1, 0),
  pz: new THREE.Vector3(0, 0, 1),
  nz: new THREE.Vector3(0, 0, -1),
};

const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = {
  px: 0,
  nx: 0,
  py: 1,
  ny: 1,
  pz: 2,
  nz: 2,
};

interface BlockSpec {
  up: Axis;
  mask: number;
  top: boolean;
  pier: boolean;
}

interface SideFlags {
  posU: boolean;
  negU: boolean;
  posV: boolean;
  negV: boolean;
}

interface MeshAccum {
  positions: number[];
  normals: number[];
  uvs: number[];
}

const architectureGeometries = new Map<string, THREE.BufferGeometry>();

function opposite(axis: Axis): Axis {
  switch (axis) {
    case "px": return "nx";
    case "nx": return "px";
    case "py": return "ny";
    case "ny": return "py";
    case "pz": return "nz";
    case "nz": return "pz";
  }
}

/** Right-handed in-plane axes whose cross product is `up`. */
function basis(up: Axis): [Axis, Axis] {
  switch (up) {
    case "py": return ["pz", "px"];
    case "ny": return ["px", "pz"];
    case "px": return ["py", "pz"];
    case "nx": return ["pz", "py"];
    case "pz": return ["px", "py"];
    case "nz": return ["py", "px"];
  }
}

function parseBlockKey(appearanceKey: string): BlockSpec | undefined {
  const match = /^b:(px|nx|py|ny|pz|nz):([0-9a-fA-F]{2}):([01])([01])$/.exec(appearanceKey);
  if (!match) return undefined;
  return {
    up: match[1] as Axis,
    mask: Number.parseInt(match[2], 16),
    top: match[3] === "1",
    pier: match[4] === "1",
  };
}

export function getConnectedAppearanceKey(appearance: ConnectedAppearance): string {
  switch (appearance.kind) {
    case "block":
    case "arch_run":
      return appearance.appearanceKey;
    case "bumper_mount":
      return "bumper_mount";
    case "shield_mount":
      return `shield:${Number(appearance.mounted)}${Number(appearance.joinLeft)}${Number(appearance.joinRight)}`;
    case "armor_plate":
      return `armor:${appearance.t0.toFixed(4)}:${appearance.t1.toFixed(4)}`;
    case "wheel_hub":
      return `wheel:${appearance.toward.join(",")}`;
    case "wing_panel":
      return [
        "wing",
        appearance.index,
        appearance.length,
        Number(appearance.reversed),
        Number(appearance.joinFront),
        Number(appearance.joinBack),
        appearance.horizontalRotation?.join(",") ?? "",
      ].join(":");
  }
}

/**
 * One BufferGeometry per appearance key and base kind. Identical keys reuse
 * the cached mesh so instancing never builds a unique mesh per part.
 */
export function getArchitectureGeometry(appearanceKey: string, baseKind: string): THREE.BufferGeometry {
  const cacheKey = `${baseKind}:${appearanceKey}`;
  const cached = architectureGeometries.get(cacheKey);
  if (cached) return cached;
  const geometry = appearanceKey.startsWith("arch:")
    ? buildArchRunGeometry(appearanceKey)
    : buildBlockGeometry(appearanceKey, baseKind);
  if (!geometry.getAttribute("uv")) writePlanarUv(geometry);
  const spec = parseBlockKey(appearanceKey);
  paintStone(geometry, spec ? AXIS_VECTOR[spec.up].clone() : new THREE.Vector3(0, 1, 0));
  architectureGeometries.set(cacheKey, geometry);
  return geometry;
}

function collectArchitectureGeometries(parts: Readonly<Record<string, Part>>, showPiers: boolean) {
  const geometries = new Map<string, THREE.BufferGeometry>();
  for (const [id, appearance] of resolveConnectedAppearance(parts, { profile: "architecture", showPiers })) {
    if (appearance.kind !== "block" && appearance.kind !== "arch_run") continue;
    const part = parts[id];
    if (!part) continue;
    geometries.set(id, getArchitectureGeometry(getConnectedAppearanceKey(appearance), part.kind));
  }
  return geometries;
}

function writePlanarUv(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) + 0.5;
    uv[i * 2 + 1] = position.getY(i) + 0.5;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function paintStone(geometry: THREE.BufferGeometry, up: THREE.Vector3) {
  geometry.computeVertexNormals();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const colors = new Float32Array(position.count * 3);
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(normal, i);
    p.fromBufferAttribute(position, i);
    const facing = n.dot(up);
    const along = p.dot(up);
    let shade = 0.7 + facing * 0.22;
    if (along > 0.32) shade += 0.06;
    if (along < -0.62) shade = 0.48 + facing * 0.06;
    const clamped = Math.min(1, Math.max(0.32, shade));
    colors[i * 3] = clamped;
    colors[i * 3 + 1] = clamped;
    colors[i * 3 + 2] = clamped;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function prepareGeometry(geometry: THREE.BufferGeometry) {
  let geo = geometry;
  if (geo.index) {
    const flat = geo.toNonIndexed();
    geo.dispose();
    geo = flat;
  }
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  if (!geo.getAttribute("uv")) writePlanarUv(geo);
  for (const name of Object.keys(geo.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "uv") geo.deleteAttribute(name);
  }
  return geo;
}

function mergeParts(pieces: THREE.BufferGeometry[]) {
  const prepared = pieces.map(prepareGeometry);
  const first = prepared[0];
  if (!first) return new THREE.BufferGeometry();
  if (prepared.length === 1) return first;
  const merged = mergeGeometries(prepared);
  if (!merged) {
    for (const piece of prepared.slice(1)) piece.dispose();
    return first;
  }
  for (const piece of prepared) piece.dispose();
  return merged;
}

function addFace(mesh: MeshAccum, a: XYZ, b: XYZ, c: XYZ) {
  const ax = b[0] - a[0];
  const ay = b[1] - a[1];
  const az = b[2] - a[2];
  const bx = c[0] - a[0];
  const by = c[1] - a[1];
  const bz = c[2] - a[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  for (const p of [a, b, c]) {
    mesh.positions.push(p[0], p[1], p[2]);
    mesh.normals.push(nx, ny, nz);
    mesh.uvs.push(p[0] + 0.5, p[2] + 0.5);
  }
}

function addWalls(mesh: MeshAccum, bottom: XYZ[], top: XYZ[]) {
  for (let i = 0; i < bottom.length; i++) {
    const j = (i + 1) % bottom.length;
    const bi = bottom[i];
    const bj = bottom[j];
    const ti = top[i];
    const tj = top[j];
    if (!bi || !bj || !ti || !tj) continue;
    addFace(mesh, bi, tj, bj);
    addFace(mesh, bi, ti, tj);
  }
}

function addCap(mesh: MeshAccum, ring: XYZ[], outwardUp: boolean) {
  const center: XYZ = [0, 0, 0];
  for (const p of ring) {
    center[0] += p[0];
    center[1] += p[1];
    center[2] += p[2];
  }
  const count = ring.length || 1;
  center[0] /= count;
  center[1] /= count;
  center[2] /= count;
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const current = ring[i];
    const next = ring[j];
    if (!current || !next) continue;
    if (outwardUp) addFace(mesh, center, next, current);
    else addFace(mesh, center, current, next);
  }
}

function meshToGeometry(mesh: MeshAccum) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(mesh.positions), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(mesh.normals), 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(mesh.uvs), 2));
  return geometry;
}

function place(u: number, h: number, v: number, uAxis: Axis, up: Axis, vAxis: Axis): XYZ {
  const U = AXIS_VECTOR[uAxis];
  const H = AXIS_VECTOR[up];
  const V = AXIS_VECTOR[vAxis];
  return [
    u * U.x + h * H.x + v * V.x,
    u * U.y + h * H.y + v * V.y,
    u * U.z + h * H.z + v * V.z,
  ];
}

function footprint(
  flags: SideFlags,
  outward: { posU: number; negU: number; posV: number; negV: number },
  chamfer: number
): Array<[number, number]> {
  const u0 = -0.5 - outward.negU;
  const u1 = 0.5 + outward.posU;
  const v0 = -0.5 - outward.negV;
  const v1 = 0.5 + outward.posV;
  const cu = Math.min(chamfer, Math.max(0.04, (u1 - u0) * 0.35));
  const cv = Math.min(chamfer, Math.max(0.04, (v1 - v0) * 0.35));
  const cutPN = flags.posU && flags.negV;
  const cutPP = flags.posU && flags.posV;
  const cutNP = flags.negU && flags.posV;
  const cutNN = flags.negU && flags.negV;
  const pts: Array<[number, number]> = [];
  pts.push(cutPN ? [u1, v0 + cv] : [u1, v0]);
  if (cutPP) pts.push([u1, v1 - cv], [u1 - cu, v1]);
  else pts.push([u1, v1]);
  if (cutNP) pts.push([u0 + cu, v1], [u0, v1 - cv]);
  else pts.push([u0, v1]);
  if (cutNN) pts.push([u0, v0 + cv], [u0 + cu, v0]);
  else pts.push([u0, v0]);
  if (cutPN) pts.push([u1 - cu, v0]);
  return pts;
}

function sideFlags(spec: BlockSpec) {
  const [uAxis, vAxis] = basis(spec.up);
  const exposed = (axis: Axis) => (spec.mask & AXIS_BIT[axis]) !== 0;
  const flags: SideFlags = {
    posU: exposed(uAxis),
    negU: exposed(opposite(uAxis)),
    posV: exposed(vAxis),
    negV: exposed(opposite(vAxis)),
  };
  return { flags, uAxis, vAxis };
}

function makePier(up: Axis, offset?: THREE.Vector3) {
  const shaft = new THREE.CylinderGeometry(0.09, 0.12, 0.88, 6);
  shaft.translate(0, -1.06, 0);
  const capital = new THREE.CylinderGeometry(0.16, 0.13, 0.12, 6);
  capital.translate(0, -0.56, 0);
  const pier = mergeParts([shaft, capital]);
  pier.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), AXIS_VECTOR[up].clone())
  );
  if (offset) pier.translate(offset.x, offset.y, offset.z);
  return pier;
}

function buildCubePrism(spec: BlockSpec) {
  const { flags, uAxis, vAxis } = sideFlags(spec);
  const chamfer = 0.12;
  const square = { posU: 0, negU: 0, posV: 0, negV: 0 };
  const body = footprint(flags, square, chamfer);
  const cope = spec.top
    ? footprint(flags, {
      posU: flags.posU ? 0.05 : -0.04,
      negU: flags.negU ? 0.05 : -0.04,
      posV: flags.posV ? 0.05 : -0.04,
      negV: flags.negV ? 0.05 : -0.04,
    }, chamfer)
    : body;
  const y0 = -0.5;
  const y1 = 0.5;
  const yCope = spec.top ? 0.4 : y1;
  const mesh: MeshAccum = { positions: [], normals: [], uvs: [] };
  const ring = (pts: Array<[number, number]>, h: number) =>
    pts.map(([u, v]) => place(u, h, v, uAxis, spec.up, vAxis));
  const bottom = ring(body, y0);
  const seam = ring(body, yCope);
  const top = ring(cope, y1);
  addWalls(mesh, bottom, spec.top ? seam : top);
  if (spec.top) addWalls(mesh, seam, top);
  addCap(mesh, top, true);
  addCap(mesh, bottom, false);
  const prism = meshToGeometry(mesh);
  return spec.pier ? mergeParts([prism, makePier(spec.up)]) : prism;
}

function exposedCorners(mask: number, up: Axis): Array<[Axis, Axis]> {
  const sides = (Object.keys(AXIS_BIT) as Axis[]).filter((axis) =>
    axis !== up && axis !== opposite(up) && (mask & AXIS_BIT[axis]) !== 0
  );
  const pairs: Array<[Axis, Axis]> = [];
  for (let i = 0; i < sides.length; i++) {
    for (let j = i + 1; j < sides.length; j++) {
      const a = sides[i];
      const b = sides[j];
      if (!a || !b) continue;
      if (Math.abs(AXIS_VECTOR[a].dot(AXIS_VECTOR[b])) < 0.1) pairs.push([a, b]);
    }
  }
  return pairs;
}

function makeCoping(spec: BlockSpec, bb: THREE.Box3) {
  const min = bb.min.clone();
  const max = bb.max.clone();
  const idx = AXIS_INDEX[spec.up];
  const positive = spec.up[0] === "p";
  const face = positive ? max.getComponent(idx) : min.getComponent(idx);
  const span = Math.max(0.08, max.getComponent(idx) - min.getComponent(idx));
  const thickness = Math.min(0.08, span * 0.34);
  const proud = 0.028;
  if (positive) {
    max.setComponent(idx, face + proud);
    min.setComponent(idx, face - thickness);
  } else {
    min.setComponent(idx, face - proud);
    max.setComponent(idx, face + thickness);
  }
  for (const axis of Object.keys(AXIS_BIT) as Axis[]) {
    if (axis === spec.up || axis === opposite(spec.up)) continue;
    const si = AXIS_INDEX[axis];
    const exposed = (spec.mask & AXIS_BIT[axis]) !== 0;
    const delta = exposed ? 0.05 : -0.04;
    if (axis[0] === "p") max.setComponent(si, max.getComponent(si) + delta);
    else min.setComponent(si, min.getComponent(si) - delta);
  }
  for (const key of ["x", "y", "z"] as const) {
    if (min[key] > max[key]) {
      const mid = (min[key] + max[key]) / 2;
      min[key] = mid - 0.03;
      max[key] = mid + 0.03;
    }
  }
  const size = max.clone().sub(min);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const cap = new THREE.BoxGeometry(
    Math.max(size.x, 0.04),
    Math.max(size.y, 0.04),
    Math.max(size.z, 0.04)
  );
  cap.translate(center.x, center.y, center.z);
  return cap;
}

function makeKindCoping(spec: BlockSpec, baseKind: string, bb: THREE.Box3) {
  if (spec.up === "py" && baseKind === "wedge") {
    const ridge = new THREE.BoxGeometry(0.2, 0.08, 1.08);
    ridge.translate(-0.42, 0.46, 0);
    const drip = new THREE.BoxGeometry(0.12, 0.04, 1.14);
    drip.translate(-0.48, 0.4, 0);
    return mergeParts([ridge, drip]);
  }
  if (spec.up === "py" && baseKind === "stairs") {
    const tread = new THREE.BoxGeometry(0.54, 0.07, 1.08);
    tread.translate(-0.23, 0.48, 0);
    return tread;
  }
  if (spec.up === "py" && baseKind === "arch") {
    const cap = new THREE.BoxGeometry(1.02, 0.06, 0.96);
    cap.translate(0, 0.47, 0);
    const drip = new THREE.BoxGeometry(1.02, 0.035, 1.08);
    drip.translate(0, 0.43, 0);
    return mergeParts([cap, drip]);
  }
  return makeCoping(spec, bb);
}

function makeQuoin(up: Axis, sideA: Axis, sideB: Axis, bb: THREE.Box3) {
  const upIndex = AXIS_INDEX[up];
  const length = Math.max(0.2, bb.max.getComponent(upIndex) - bb.min.getComponent(upIndex));
  const mid = (bb.max.getComponent(upIndex) + bb.min.getComponent(upIndex)) / 2;
  const post = new THREE.CylinderGeometry(0.07, 0.08, length, 5);
  post.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), AXIS_VECTOR[up].clone())
  );
  const corner = bb.getCenter(new THREE.Vector3());
  const aIndex = AXIS_INDEX[sideA];
  const bIndex = AXIS_INDEX[sideB];
  corner.setComponent(aIndex, sideA[0] === "p" ? bb.max.getComponent(aIndex) : bb.min.getComponent(aIndex));
  corner.setComponent(bIndex, sideB[0] === "p" ? bb.max.getComponent(bIndex) : bb.min.getComponent(bIndex));
  corner.setComponent(upIndex, mid);
  corner.addScaledVector(AXIS_VECTOR[sideA], -0.02);
  corner.addScaledVector(AXIS_VECTOR[sideB], -0.02);
  post.translate(corner.x, corner.y, corner.z);
  return post;
}

function buildTrimmedBody(spec: BlockSpec, baseKind: string) {
  const body = getPartGeometry(baseKind).clone();
  body.computeBoundingBox();
  const bb = body.boundingBox?.clone()
    ?? new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const pieces: THREE.BufferGeometry[] = [body];
  if (spec.top) pieces.push(makeKindCoping(spec, baseKind, bb));
  for (const [sideA, sideB] of exposedCorners(spec.mask, spec.up)) {
    pieces.push(makeQuoin(spec.up, sideA, sideB, bb));
  }
  if (spec.pier) {
    if (baseKind === "arch") {
      pieces.push(makePier(spec.up, new THREE.Vector3(-0.4, 0, 0)));
      pieces.push(makePier(spec.up, new THREE.Vector3(0.4, 0, 0)));
    } else {
      pieces.push(makePier(spec.up));
    }
  }
  return mergeParts(pieces);
}

function buildBlockGeometry(appearanceKey: string, baseKind: string) {
  const spec = parseBlockKey(appearanceKey) ?? { up: "py" as const, mask: 0, top: true, pier: false };
  return baseKind === "cube" ? buildCubePrism(spec) : buildTrimmedBody(spec, baseKind);
}

function archCrown(span: number) {
  const s = Math.min(1, Math.max(0, span));
  return -0.5 + Math.sin(Math.PI * s) * 0.76;
}

function buildArchRunGeometry(appearanceKey: string) {
  const match = /^arch:(\d+):(\d+):([01]):([01])$/.exec(appearanceKey);
  const index = match ? Number(match[1]) : 0;
  const length = match ? Math.max(1, Number(match[2])) : 1;
  const joinStart = match ? match[3] === "1" : false;
  const joinEnd = match ? match[4] === "1" : false;
  const s0 = index / length;
  const s1 = (index + 1) / length;
  const steps = 4;
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0.5);
  shape.lineTo(0.5, 0.5);
  shape.lineTo(0.5, archCrown(s1));
  for (let i = steps - 1; i >= 1; i--) {
    const t = i / steps;
    shape.lineTo(-0.5 + t, archCrown(s0 + (s1 - s0) * t));
  }
  shape.lineTo(-0.5, archCrown(s0));
  shape.closePath();

  const depth = 0.88;
  const arch = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  arch.translate(0, 0, -depth / 2);
  const cap = new THREE.BoxGeometry(1, 0.05, 0.96);
  cap.translate(0, 0.475, 0);
  const drip = new THREE.BoxGeometry(1, 0.03, 1.08);
  drip.translate(0, 0.435, 0);
  const pieces = [arch, cap, drip];
  if (!joinStart) {
    const jamb = new THREE.BoxGeometry(0.14, 0.9, 1);
    jamb.translate(-0.43, -0.05, 0);
    pieces.push(jamb);
  }
  if (!joinEnd) {
    const jamb = new THREE.BoxGeometry(0.14, 0.9, 1);
    jamb.translate(0.43, -0.05, 0);
    pieces.push(jamb);
  }
  return mergeParts(pieces);
}

import * as T from "three";
import { LEAF_A, LEAF_B, BLOSSOM_C, BLOSSOM_W } from "./buildingParts";
import { Paint, sheet, seeded, tau, type Point } from "./crossing/paint";

/**
 * Beatrix Potter willows and spring apples for the painted village.
 *
 * Both trees stand with the root flare on y = 0 and share the silhouette of
 * the procedural pair in storybook3DKit: a willow about three units tall whose
 * curtain spreads a little past two, and a slender apple whose crown ends near
 * one and a half. Wood and foliage are separate merged meshes so the crown
 * can sway on its own. Color lives on the vertices — furrowed bark, moss on
 * the willow's grip, olive shade inside the curtain, and cream-to-blush petals.
 */

const barkDeep = new T.Color("#5c4636");
const barkMid = new T.Color("#8b7257");
const barkWarm = new T.Color("#a08668");
const barkLit = new T.Color("#c2a888");
const mossDeep = new T.Color("#4d5a34");
const moss = new T.Color("#6d7c49");
const oliveShade = new T.Color("#4a5632");
const olive = new T.Color("#6a7a46");
const sage = new T.Color("#8fa45c");
const leafLit = new T.Color("#c5d48a");
const goldLeaf = new T.Color("#e6eeb0");
const stemOlive = new T.Color("#5a6738");

const taupeDeep = new T.Color("#6e5644");
const taupe = new T.Color("#91775e");
const taupeLit = new T.Color("#b2977c");
const knotBrown = new T.Color("#5a4334");
const cream = new T.Color(BLOSSOM_W);
const warmWhite = new T.Color(BLOSSOM_C);
const blush = new T.Color("#f6d2cb");
const blushDeep = new T.Color("#f0bfb6");
const goldDeep = new T.Color("#e0b44e");
const goldRim = new T.Color("#f3e0a2");
const leafBase = new T.Color("#4f5c38");
const leafMid = new T.Color(LEAF_A);
const leafTip = new T.Color(LEAF_B);
const leafEdge = new T.Color("#5c6b40");

const scratch = new T.Color();

interface Sweep {
  curve: T.Curve<T.Vector3>;
  steps: number;
  sides: number;
  radius: (t: number, angle: number) => number;
  tint: (t: number, angle: number, up: number) => T.Color;
  twist?: number;
  /** Squash the cross-section toward the soil. 1 keeps a round limb. */
  flat?: number;
  clampBottom?: boolean;
  capStart?: boolean;
}

interface Ribbon {
  curve: T.Curve<T.Vector3>;
  along: number;
  across: number;
  width: (t: number) => number;
  tint: (t: number, across: number) => T.Color;
  /** Direction the leaf face prefers. Parallel transport keeps it from flipping. */
  hint: T.Vector3;
  twist?: number;
  camber?: number;
  edgeDroop?: number;
}

function adopt(paint: Paint, geometry: T.BufferGeometry) {
  const indexed = geometry.index !== null;
  paint.raw(geometry);
  if (indexed) geometry.dispose();
}

function paintSheet(
  paint: Paint,
  nx: number,
  ny: number,
  point: (along: number, across: number) => Point,
  tint: (along: number, across: number) => T.Color,
) {
  const geometry = sheet(nx, ny, point);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const along = (i % (nx + 1)) / nx;
    const across = Math.floor(i / (nx + 1)) / ny;
    tint(along, across).toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  adopt(paint, geometry);
}

function curveThrough(points: Point[]) {
  return new T.CatmullRomCurve3(
    points.map((pt) => new T.Vector3(pt[0], pt[1], pt[2])),
    false,
    "centripetal",
  );
}

function knotBump(t: number, angle: number, at: number, facing: number) {
  const dt = (t - at) / 0.046;
  const da = Math.atan2(Math.sin(angle - facing), Math.cos(angle - facing));
  return Math.exp(-(dt * dt + (da / 0.62) * (da / 0.62)));
}

function assemble(paint: Paint, name: string) {
  const geometry = paint.finish();
  geometry.name = name;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const color = geometry.getAttribute("color");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      position.setXYZ(i, 0, 0, 0);
    }
    const nx = normal.getX(i);
    const ny = normal.getY(i);
    const nz = normal.getZ(i);
    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(nz) ||
      nx * nx + ny * ny + nz * nz < 1e-8
    ) {
      normal.setXYZ(i, 0, 1, 0);
    }
    const r = color.getX(i);
    const g = color.getY(i);
    const b = color.getZ(i);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      color.setXYZ(i, 0.55, 0.48, 0.34);
    }
  }
  return geometry;
}

function addCap(paint: Paint, ring: Float32Array, sides: number, tint: T.Color) {
  const positions = new Float32Array((sides + 1) * 3);
  const colors = new Float32Array((sides + 1) * 3);
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let s = 0; s < sides; s++) {
    cx += ring[s * 3]!;
    cy += ring[s * 3 + 1]!;
    cz += ring[s * 3 + 2]!;
    positions[(s + 1) * 3] = ring[s * 3]!;
    positions[(s + 1) * 3 + 1] = ring[s * 3 + 1]!;
    positions[(s + 1) * 3 + 2] = ring[s * 3 + 2]!;
    tint.toArray(colors, (s + 1) * 3);
  }
  positions[0] = cx / sides;
  positions[1] = cy / sides;
  positions[2] = cz / sides;
  tint.toArray(colors, 0);
  const indices: number[] = [];
  for (let s = 0; s < sides; s++) indices.push(0, 1 + ((s + 1) % sides), 1 + s);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  adopt(paint, geometry);
}

function addSwept(paint: Paint, spec: Sweep) {
  const { curve, steps, sides } = spec;
  const twist = spec.twist ?? 0;
  const flat = spec.flat ?? 1;
  const rings = steps + 1;
  const positions = new Float32Array(rings * sides * 3);
  const colors = new Float32Array(rings * sides * 3);
  const point = new T.Vector3();
  const tangent = new T.Vector3();
  const normal = new T.Vector3();
  const binormal = new T.Vector3();
  const spunN = new T.Vector3();
  const spunB = new T.Vector3();

  const transport = (t: number, carry: T.Vector3 | null) => {
    curve.getPoint(t, point);
    curve.getTangent(t, tangent);
    if (tangent.lengthSq() < 1e-10) tangent.set(0, 1, 0);
    else tangent.normalize();
    if (!carry) {
      const ref = Math.abs(tangent.y) > 0.82 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
      normal.crossVectors(ref, tangent);
      if (normal.lengthSq() < 1e-8) normal.set(1, 0, 0);
      else normal.normalize();
    } else {
      normal.copy(carry);
      normal.addScaledVector(tangent, -normal.dot(tangent));
      if (normal.lengthSq() < 1e-8) normal.set(1, 0, 0);
      else normal.normalize();
      if (twist !== 0) normal.applyAxisAngle(tangent, twist / steps);
    }
    binormal.crossVectors(tangent, normal).normalize();
  };

  for (let i = 0; i <= steps; i++) {
    transport(i / steps, i === 0 ? null : normal);
    const t = i / steps;
    spunN.copy(normal);
    spunB.copy(binormal);
    for (let s = 0; s < sides; s++) {
      const angle = (s / sides) * tau;
      const radial = Math.max(0.004, spec.radius(t, angle));
      const ox = Math.cos(angle) * radial;
      const oy = Math.sin(angle) * radial;
      const up = (spunN.y * Math.cos(angle) + spunB.y * Math.sin(angle));
      let y = point.y + (spunN.y * ox + spunB.y * oy) * flat;
      if (spec.clampBottom && y < 0) y = 0;
      const o = i * sides + s;
      positions[o * 3] = point.x + spunN.x * ox + spunB.x * oy;
      positions[o * 3 + 1] = y;
      positions[o * 3 + 2] = point.z + spunN.z * ox + spunB.z * oy;
      spec.tint(t, angle, up).toArray(colors, o * 3);
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < steps; i++) {
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      const a = i * sides + s;
      const b = (i + 1) * sides + s;
      const c = (i + 1) * sides + s2;
      const d = i * sides + s2;
      indices.push(a, b, d, b, c, d);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  adopt(paint, geometry);
  if (spec.capStart) addCap(paint, positions, sides, spec.tint(0, 0, -1));
}

function addRibbon(paint: Paint, spec: Ribbon) {
  const along = spec.along;
  const across = spec.across;
  const cols = across + 1;
  const rows = along + 1;
  const positions = new Float32Array(cols * rows * 3);
  const colors = new Float32Array(cols * rows * 3);
  const point = new T.Vector3();
  const tangent = new T.Vector3();
  const side = new T.Vector3();
  const normal = new T.Vector3();
  const hint = spec.hint;
  const twist = spec.twist ?? 0;
  const camber = spec.camber ?? 0;
  const edgeDroop = spec.edgeDroop ?? 0;

  for (let i = 0; i <= along; i++) {
    const t = i / along;
    spec.curve.getPoint(t, point);
    spec.curve.getTangent(t, tangent);
    if (tangent.lengthSq() < 1e-10) tangent.set(0, 1, 0);
    else tangent.normalize();
    if (i === 0) {
      side.crossVectors(tangent, hint);
      if (side.lengthSq() < 1e-8) {
        const alt = Math.abs(tangent.y) < 0.85 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0);
        side.crossVectors(tangent, alt);
      }
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      else side.normalize();
    } else {
      side.addScaledVector(tangent, -side.dot(tangent));
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      else side.normalize();
      if (twist !== 0) side.applyAxisAngle(tangent, twist / along);
    }
    normal.crossVectors(side, tangent);
    if (normal.lengthSq() < 1e-8) normal.set(0, 1, 0);
    else normal.normalize();

    const w = Math.max(0.008, spec.width(t));
    for (let s = 0; s <= across; s++) {
      const u = s / across;
      const flank = u - 0.5;
      const spine = 1 - Math.abs(flank) * 2;
      const half = flank * w;
      const lift = spine * w * camber;
      const droop = Math.abs(flank) * 2 * w * edgeDroop;
      const o = i * cols + s;
      positions[o * 3] = point.x + side.x * half + normal.x * lift;
      positions[o * 3 + 1] = point.y + side.y * half + normal.y * lift - droop;
      positions[o * 3 + 2] = point.z + side.z * half + normal.z * lift;
      spec.tint(t, u).toArray(colors, o * 3);
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < along; i++) {
    for (let s = 0; s < across; s++) {
      const a = i * cols + s;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  adopt(paint, geometry);
}

function willowGirth(t: number, angle: number) {
  const flare = Math.pow(1 - t, 1.7);
  const base = 0.086 + 0.128 * flare;
  const ridge = 1 + 0.085 * Math.sin(angle * 5 + t * 3.1);
  const knots =
    0.042 * knotBump(t, angle, 0.3, 1.05) +
    0.034 * knotBump(t, angle, 0.56, -0.7) +
    0.026 * knotBump(t, angle, 0.18, 2.5);
  return base * ridge + knots;
}

function willowBark(t: number, angle: number, up: number) {
  const ridge = Math.sin(angle * 5 + t * 3.1);
  scratch.copy(barkDeep).lerp(barkMid, Math.min(1, 0.22 + t * 1.05));
  if (t > 0.42) scratch.lerp(barkWarm, (t - 0.42) / 0.58);
  scratch.lerp(barkDeep, Math.max(0, -ridge) * 0.58);
  scratch.lerp(barkLit, Math.max(0, ridge) * 0.26 * (0.4 + t));
  const crease = Math.pow(Math.abs(Math.sin(t * 23 + angle * 0.7)), 16);
  scratch.lerp(barkDeep, crease * 0.38);
  const knots =
    knotBump(t, angle, 0.3, 1.05) +
    knotBump(t, angle, 0.56, -0.7) +
    knotBump(t, angle, 0.18, 2.5);
  scratch.lerp(barkDeep, Math.min(1, knots) * 0.7);
  if (up > 0.28 && t < 0.34) {
    scratch.lerp(up > 0.62 ? moss : mossDeep, (up - 0.28) * (1 - t / 0.34) * 0.95);
  }
  return scratch;
}

function limbGirth(t: number, angle: number) {
  return (0.04 + 0.052 * (1 - t)) * (1 + 0.07 * Math.sin(angle * 4 + t * 2.4));
}

function boughBark(t: number, angle: number, up: number) {
  const ridge = Math.sin(angle * 4 + t * 2.4);
  scratch.copy(barkMid).lerp(barkWarm, 0.32 + t * 0.55);
  scratch.lerp(barkDeep, Math.max(0, -ridge) * 0.48);
  scratch.lerp(barkLit, Math.max(0, ridge) * 0.2);
  if (up > 0.6) scratch.lerp(barkLit, (up - 0.6) * 0.16);
  return scratch;
}

function willowRootTint(t: number, angle: number, up: number) {
  scratch.copy(barkMid).lerp(barkDeep, 0.18 + t * 0.4);
  scratch.lerp(barkDeep, Math.max(0, -Math.sin(angle * 3 + t * 2)) * 0.28);
  if (up > 0.12) scratch.lerp(moss, Math.min(1, (up - 0.12) * 1.2) * (0.4 + t * 0.55));
  if (up < -0.15) scratch.lerp(barkDeep, -up * 0.5);
  return scratch;
}

function willowGreen(along: number, across: number, shade: number, lobes: number) {
  const edge = Math.abs(across - 0.5) * 2;
  const wrapped = lobes <= 1 ? along : along * lobes - Math.floor(along * lobes);
  const lobe = Math.sin(Math.min(1, wrapped) * Math.PI);
  const sunAlong = lobes <= 1 ? along : 0.18 + along * 0.82;
  const sun = Math.min(1, Math.max(0, (1 - shade) * sunAlong));
  scratch.copy(oliveShade).lerp(olive, 0.4 + 0.6 * Math.min(1, along + 0.12));
  scratch.lerp(sage, sun * 0.92);
  scratch.lerp(leafLit, Math.max(0, sun - 0.26) * 1.15);
  scratch.lerp(goldLeaf, Math.max(0, sun - 0.48) * (0.32 + 0.68 * lobe) * 1.3);
  if (lobes > 1) scratch.lerp(stemOlive, (1 - lobe) * 0.66);
  scratch.lerp(oliveShade, edge * (0.1 + shade * 0.16));
  if (sun > 0.58 && edge > 0.5) scratch.lerp(goldLeaf, (edge - 0.5) * (sun - 0.58));
  return scratch;
}

function scallopWidth(max: number, lobes: number) {
  return (t: number) => {
    const wrapped = t * lobes - Math.floor(t * lobes);
    const lobe = Math.sin(wrapped * Math.PI);
    const taper = 0.76 + 0.24 * (1 - t);
    return max * taper * (0.18 + 0.82 * Math.pow(lobe, 0.62));
  };
}

function lanceWidth(max: number) {
  return (t: number) => {
    const lance = Math.sin(Math.pow(t, 0.7) * Math.PI);
    return max * (0.14 + 0.86 * lance);
  };
}

function hangCurtain(
  crown: Paint,
  bough: T.Curve<T.Vector3>,
  dx: number,
  dz: number,
  count: number,
  t0: number,
  t1: number,
  dropScale: number,
  shade: number,
  width: number,
  along: number,
  random: () => number,
) {
  for (let j = 0; j < count; j++) {
    const u = count === 1 ? 0.5 : j / (count - 1);
    const start = bough.getPoint(t0 + (t1 - t0) * u).clone();
    const ang = Math.atan2(dz, dx) + (random() - 0.5) * 0.42;
    const ox = Math.cos(ang);
    const oz = Math.sin(ang);
    const drop = (0.92 + u * 1.48 + random() * 0.46) * dropScale;
    const endY = Math.max(0.1, start.y - drop);
    const fall = start.y - endY;
    const sway = 0.16 + random() * 0.3;
    const side = (random() - 0.5) * 0.2;
    const curve = new T.QuadraticBezierCurve3(
      start,
      new T.Vector3(
        start.x + ox * sway * 0.48 + side,
        start.y - fall * 0.46,
        start.z + oz * sway * 0.48,
      ),
      new T.Vector3(
        start.x + ox * sway + side * 1.35,
        endY,
        start.z + oz * sway + side * 0.35,
      ),
    );
    const strandShade = Math.min(0.92, Math.max(0, shade + (random() - 0.5) * 0.08));
    addRibbon(crown, {
      curve,
      along,
      across: 2,
      width: scallopWidth(width * (0.86 + random() * 0.28), 5),
      tint: (alongT, across) => willowGreen(alongT, across, strandShade, 5),
      hint: new T.Vector3(ox, 0.16, oz),
      twist: (random() - 0.5) * 0.7,
      camber: 0.2,
      edgeDroop: 0.5,
    });
  }
}

function addPlume(
  crown: Paint,
  start: T.Vector3,
  dx: number,
  dz: number,
  length: number,
  lift: number,
  width: number,
  shade: number,
  along: number,
  random: () => number,
) {
  const curve = new T.QuadraticBezierCurve3(
    start.clone(),
    new T.Vector3(start.x + dx * length * 0.46, start.y + lift, start.z + dz * length * 0.46),
    new T.Vector3(
      start.x + dx * length,
      start.y + lift * 0.18 - length * 0.05,
      start.z + dz * length,
    ),
  );
  addRibbon(crown, {
    curve,
    along,
    across: 2,
    width: lanceWidth(width),
    tint: (t, across) => willowGreen(t, across, shade, 1),
    hint: new T.Vector3(dx * 0.38, 1, dz * 0.38),
    twist: (random() - 0.5) * 0.45,
    camber: 0.26,
    edgeDroop: 0.32,
  });
}

function addWillowRoots(wood: Paint, random: () => number) {
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * tau + (random() - 0.5) * 0.28;
    const reach = 0.5 + random() * 0.48;
    const midLift = 0.06 + random() * 0.06;
    const girth = 0.055 + random() * 0.02;
    addSwept(wood, {
      curve: curveThrough([
        [Math.cos(a) * 0.06, 0.2, Math.sin(a) * 0.06],
        [Math.cos(a) * reach * 0.48, midLift, Math.sin(a) * reach * 0.48],
        [Math.cos(a) * reach, 0, Math.sin(a) * reach],
      ]),
      steps: 5,
      sides: 5,
      flat: 0.7,
      clampBottom: true,
      radius: (t, angle) =>
        girth * (1 - t * 0.68) * (1 + 0.08 * Math.sin(angle * 3 + i)),
      tint: willowRootTint,
    });
  }
}

function addWillowMoss(wood: Paint, random: () => number) {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * tau + 0.2 + random() * 0.15;
    const reach = 0.18 + random() * 0.2;
    paintSheet(
      wood,
      3,
      2,
      (s, t) => {
        const ang = a + (s - 0.5) * 0.5;
        const r = 0.12 + t * reach;
        const crest = Math.sin(s * Math.PI);
        return [Math.cos(ang) * r, (1 - t) * 0.1 * crest, Math.sin(ang) * r];
      },
      (_s, t) => scratch.copy(mossDeep).lerp(moss, 0.3 + (1 - t) * 0.65),
    );
  }
}

function addWillowCrown(
  wood: Paint,
  crown: Paint,
  trunkCurve: T.CatmullRomCurve3,
  limbCurve: T.CatmullRomCurve3,
  random: () => number,
) {
  for (let i = 0; i < 8; i++) {
    const fromLimb = i % 3 === 0;
    const lowSweep = i === 1;
    const source = fromLimb ? limbCurve : trunkCurve;
    const originT = lowSweep ? 0.5 : fromLimb ? 0.42 + (i % 2) * 0.3 : 0.68 + (i % 2) * 0.22;
    const origin = source.getPoint(originT);
    const a = (i / 8) * tau + (random() - 0.5) * 0.36;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const reach = (lowSweep ? 1.82 : 1.4) + random() * (lowSweep ? 0.42 : 0.7);
    const peak = (lowSweep ? 1.88 : 2.52) + random() * (lowSweep ? 0.26 : 0.42);
    const tipDrop = 0.28 + random() * 0.22;
    const bough = curveThrough([
      [origin.x, origin.y, origin.z],
      [origin.x + dx * reach * 0.46, peak, origin.z + dz * reach * 0.46],
      [origin.x + dx * reach, peak - tipDrop, origin.z + dz * reach],
    ]);
    const girth = (lowSweep ? 0.05 : 0.034) + random() * 0.012;
    addSwept(wood, {
      curve: bough,
      steps: 7,
      sides: 5,
      twist: (random() - 0.5) * 0.5,
      radius: (t, angle) =>
        (girth * (1 - t * 0.72) + 0.012) * (1 + 0.06 * Math.sin(angle * 3 + i)),
      tint: boughBark,
    });

    const forkA = a + (i % 2 === 0 ? 0.55 : -0.5);
    const forkLen = reach * (0.28 + random() * 0.12);
    const forkAt = bough.getPoint(0.62);
    addSwept(wood, {
      curve: curveThrough([
        [forkAt.x, forkAt.y, forkAt.z],
        [
          forkAt.x + Math.cos(forkA) * forkLen * 0.55,
          forkAt.y + 0.16 + random() * 0.08,
          forkAt.z + Math.sin(forkA) * forkLen * 0.55,
        ],
        [
          forkAt.x + Math.cos(forkA) * forkLen,
          forkAt.y + 0.02,
          forkAt.z + Math.sin(forkA) * forkLen,
        ],
      ]),
      steps: 4,
      sides: 4,
      radius: (t) => 0.02 * (1 - t * 0.6) + 0.008,
      tint: boughBark,
    });

    const dropScale = lowSweep ? 1.12 : 0.92 + random() * 0.16;
    hangCurtain(crown, bough, dx, dz, 14, 0.22, 0.98, dropScale, 0.14, 0.072, 10, random);
    hangCurtain(crown, bough, dx, dz, 5, 0.16, 0.72, dropScale * 0.62, 0.68, 0.05, 8, random);

    for (let p = 0; p < 4; p++) {
      const at = bough.getPoint(0.34 + p * 0.16);
      at.y += 0.03;
      const fan = a + (p - 1.5) * 0.28;
      addPlume(
        crown,
        at,
        Math.cos(fan),
        Math.sin(fan),
        0.42 + random() * 0.22,
        0.26 + random() * 0.16,
        0.16 + random() * 0.05,
        0.06 + p * 0.02,
        5,
        random,
      );
    }
  }

  const heart = trunkCurve.getPoint(0.9);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * tau + 0.15;
    const at = heart.clone();
    at.y += 0.04;
    addPlume(
      crown,
      at,
      Math.cos(a),
      Math.sin(a),
      0.28 + (i % 3) * 0.06,
      0.16,
      0.11,
      0.74,
      4,
      random,
    );
  }
}

/** Connect the pollarded study trunk to the live crown with tapering branches. */
export function buildWillowBoughs() {
  const wood = new Paint();
  const random = seeded(491);
  for (let i = 0; i < 8; i++) {
    const a = tau * i / 8 + .12 * random();
    const dx = Math.cos(a), dz = Math.sin(a);
    const top = 2.18 + random() * .34;
    const fork: Point = [.43 * dx, 1.83, .43 * dz];
    const curve = curveThrough([
      [0, 1.08, 0], fork,
      [.82 * dx + .22, top, .82 * dz],
      [1.23 * dx + .18, 1.96 + .23 * random(), 1.23 * dz],
    ]);
    addSwept(wood, {
      curve, steps: 9, sides: 6, twist: .34,
      radius: t => .012 + .081 * (1-t) ** 1.5,
      tint: boughBark,
    });
    const tip = curve.getPoint(.62);
    wood.rod("#786345", tip.toArray(), [tip.x + .36 * dz, top+.22, tip.z-.35 * dx], .032, .009, 5);
  }
  return assemble(wood, "willow-boughs");
}

export function buildWeepingWillow(): { trunk: T.BufferGeometry; crown: T.BufferGeometry } {
  const random = seeded(919);
  const wood = new Paint();
  const crown = new Paint();
  const trunkCurve = curveThrough([
    [0, 0.12, 0],
    [0.1, 0.64, 0.04],
    [-0.05, 1.3, 0.09],
    [0.07, 1.9, 0.02],
  ]);
  const limbCurve = curveThrough([
    [0.03, 0.84, 0.05],
    [-0.24, 1.4, -0.08],
    [-0.5, 1.96, -0.16],
  ]);

  addSwept(wood, {
    curve: trunkCurve,
    steps: 18,
    sides: 8,
    twist: 1.05,
    clampBottom: true,
    capStart: true,
    radius: willowGirth,
    tint: willowBark,
  });
  addSwept(wood, {
    curve: limbCurve,
    steps: 10,
    sides: 6,
    twist: -0.55,
    radius: limbGirth,
    tint: boughBark,
  });
  addWillowRoots(wood, random);
  addWillowMoss(wood, random);
  addWillowCrown(wood, crown, trunkCurve, limbCurve, random);

  return {
    trunk: assemble(wood, "willow-trunk"),
    crown: assemble(crown, "willow-crown"),
  };
}

function appleGirth(t: number, angle: number) {
  const base = 0.034 + 0.03 * (1 - t) + 0.048 * Math.pow(1 - t, 3.2);
  const knots = 0.016 * knotBump(t, angle, 0.34, 0.7) + 0.013 * knotBump(t, angle, 0.62, -1.5);
  return base * (1 + 0.06 * Math.sin(angle * 4 + t * 6)) + knots;
}

function appleBark(t: number, angle: number, up: number) {
  const ridge = Math.sin(angle * 4 + t * 6);
  scratch.copy(taupeDeep).lerp(taupe, 0.28 + t * 0.62);
  scratch.lerp(taupeLit, Math.max(0, ridge) * 0.22);
  scratch.lerp(taupeDeep, Math.max(0, -ridge) * 0.42);
  const knots = knotBump(t, angle, 0.34, 0.7) + knotBump(t, angle, 0.62, -1.5);
  scratch.lerp(knotBrown, Math.min(1, knots * 0.85));
  if (t < 0.14 && up < 0.2) scratch.lerp(taupeDeep, ((0.14 - t) / 0.14) * 0.3);
  return scratch;
}

function appleRootTint(t: number, angle: number, up: number) {
  scratch.copy(taupe).lerp(taupeDeep, 0.15 + t * 0.5);
  scratch.lerp(taupeDeep, Math.max(0, -Math.sin(angle * 3)) * 0.22);
  if (up < -0.1) scratch.lerp(taupeDeep, -up * 0.45);
  return scratch;
}

function twigTint(t: number, angle: number) {
  const ridge = Math.sin(angle * 3 + 0.8);
  scratch.copy(taupe).lerp(taupeDeep, 0.22 + (1 - t) * 0.28);
  scratch.lerp(taupeLit, Math.max(0, ridge) * 0.16);
  scratch.lerp(taupeDeep, Math.max(0, -ridge) * 0.28);
  return scratch;
}

function petalTint(along: number, across: number, blushAmount: number) {
  const pink = blushAmount * (1 - along * 0.72);
  scratch.copy(warmWhite).lerp(cream, 0.35 + along * 0.45);
  scratch.lerp(blush, pink);
  if (along < 0.28) scratch.lerp(blushDeep, ((0.28 - along) / 0.28) * blushAmount * 0.65);
  if (across > 0.72) scratch.lerp(blush, (across - 0.72) * blushAmount * 0.45);
  if (along > 0.75) scratch.lerp(cream, ((along - 0.75) / 0.25) * 0.55);
  return scratch;
}

function boughPoint(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function sageTint(along: number, across: number) {
  const edge = Math.abs(across - 0.5) * 2;
  scratch.copy(leafBase).lerp(leafMid, Math.min(1, along * 1.3));
  if (along > 0.38) scratch.lerp(leafTip, (along - 0.38) / 0.62);
  scratch.lerp(leafEdge, edge * 0.3);
  return scratch;
}

function addDome(
  paint: Paint,
  origin: T.Vector3,
  axis: T.Vector3,
  x: T.Vector3,
  z: T.Vector3,
  radius: number,
) {
  const sides = 6;
  const positions = new Float32Array((sides + 1) * 3);
  const colors = new Float32Array((sides + 1) * 3);
  origin.clone().addScaledVector(axis, radius * 0.55).toArray(positions, 0);
  goldDeep.toArray(colors, 0);
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * tau;
    origin
      .clone()
      .addScaledVector(x, Math.cos(a) * radius)
      .addScaledVector(z, Math.sin(a) * radius)
      .addScaledVector(axis, radius * 0.12)
      .toArray(positions, (s + 1) * 3);
    goldRim.toArray(colors, (s + 1) * 3);
  }
  const indices: number[] = [];
  for (let s = 0; s < sides; s++) indices.push(0, 1 + s, 1 + ((s + 1) % sides));
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  adopt(paint, geometry);
}

function addFlower(
  paint: Paint,
  at: Point,
  yaw: number,
  tilt: number,
  blushAmount: number,
  scale: number,
  spin: number,
) {
  const axis = new T.Vector3(
    Math.sin(yaw) * Math.sin(tilt),
    Math.cos(tilt),
    Math.cos(yaw) * Math.sin(tilt),
  ).normalize();
  const ref = Math.abs(axis.y) > 0.92 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
  const wing0 = new T.Vector3().crossVectors(axis, ref).normalize();
  const forward0 = new T.Vector3().crossVectors(wing0, axis).normalize();
  const length = 0.058 * scale;
  const width = 0.034 * scale;
  const origin = new T.Vector3(at[0], at[1], at[2]);

  for (let i = 0; i < 5; i++) {
    const ang = spin + (i / 5) * tau;
    const dir = forward0
      .clone()
      .multiplyScalar(Math.cos(ang))
      .addScaledVector(wing0, Math.sin(ang));
    const wing = new T.Vector3().crossVectors(axis, dir).normalize();
    paintSheet(
      paint,
      3,
      2,
      (along, across) => {
        const flank = across - 0.5;
        const belly = Math.pow(along, 0.48);
        const tipFade = along > 0.8 ? 1 - ((along - 0.8) / 0.2) ** 2 * 0.6 : 1;
        const half = flank * width * (0.26 + 0.74 * belly) * tipFade;
        const reach = length * (0.07 + 0.93 * along);
        const cup = (Math.abs(flank) * 2) ** 2 * length * 0.18 * (1 - along * 0.2);
        const bow = Math.sin(along * Math.PI) * length * 0.12;
        const lift = cup + bow;
        return [
          origin.x + dir.x * reach + wing.x * half + axis.x * lift,
          origin.y + dir.y * reach + wing.y * half + axis.y * lift,
          origin.z + dir.z * reach + wing.z * half + axis.z * lift,
        ];
      },
      (along, across) => petalTint(along, across, blushAmount),
    );
  }
  addDome(paint, origin, axis, wing0, forward0, 0.015 * scale);
}

function addSageLeaf(
  paint: Paint,
  at: Point,
  yaw: number,
  pitch: number,
  length: number,
  width: number,
) {
  const dirX = Math.sin(yaw);
  const dirZ = Math.cos(yaw);
  const sideX = Math.cos(yaw);
  const sideZ = -Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  paintSheet(
    paint,
    4,
    2,
    (along, across) => {
      const flank = across - 0.5;
      const lance = Math.sin(Math.pow(along, 0.7) * Math.PI);
      const half = flank * width * (0.16 + 0.84 * lance);
      const spine = (1 - Math.abs(flank) * 2) * width * 0.26 * Math.max(0.15, lance);
      const reach = along * length;
      const y = at[1] + sp * reach - along * along * length * 0.14 + spine * 0.3;
      const forward = cp * reach;
      return [at[0] + dirX * forward + sideX * half, y, at[2] + dirZ * forward + sideZ * half];
    },
    sageTint,
  );
}

function addCluster(
  crown: Paint,
  center: Point,
  flowers: number,
  spread: number,
  leaves: number,
  random: () => number,
) {
  for (let k = 0; k < flowers; k++) {
    const ang = random() * tau;
    const rad = Math.sqrt(random()) * spread;
    const blushAmount = random() < 0.58 ? random() * 0.32 : 0.42 + random() * 0.5;
    addFlower(
      crown,
      [center[0] + Math.cos(ang) * rad, center[1] + (random() - 0.42) * spread * 0.8, center[2] + Math.sin(ang) * rad],
      ang,
      0.28 + random() * 0.62,
      blushAmount,
      0.86 + random() * 0.28,
      random() * tau,
    );
  }
  for (let k = 0; k < leaves; k++) {
    const yaw = Math.atan2(center[0], center[2]) + (random() - 0.5) * 1.1;
    const out = 0.04 + random() * 0.06;
    addSageLeaf(
      crown,
      [
        center[0] + Math.sin(yaw) * out,
        center[1] - 0.02 - random() * 0.03,
        center[2] + Math.cos(yaw) * out,
      ],
      yaw,
      0.15 + random() * 0.45,
      0.11 + random() * 0.05,
      0.032 + random() * 0.012,
    );
  }
}

export function buildBlossomTree(): { trunk: T.BufferGeometry; crown: T.BufferGeometry } {
  const random = seeded(1031);
  const wood = new Paint();
  const crown = new Paint();
  const trunkCurve = curveThrough([
    [0, 0.1, 0],
    [0.048, 0.36, -0.02],
    [-0.02, 0.72, 0.022],
  ]);

  addSwept(wood, {
    curve: trunkCurve,
    steps: 14,
    sides: 6,
    twist: 0.45,
    clampBottom: true,
    capStart: true,
    radius: appleGirth,
    tint: appleBark,
  });

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * tau + 0.35;
    const reach = 0.16 + (i % 2) * 0.06 + random() * 0.04;
    addSwept(wood, {
      curve: curveThrough([
        [Math.cos(a) * 0.02, 0.08, Math.sin(a) * 0.02],
        [Math.cos(a) * reach * 0.55, 0.035, Math.sin(a) * reach * 0.55],
        [Math.cos(a) * reach, 0, Math.sin(a) * reach],
      ]),
      steps: 4,
      sides: 4,
      flat: 0.66,
      clampBottom: true,
      radius: (t) => 0.034 * (1 - t * 0.55) + 0.01,
      tint: appleRootTint,
    });
  }

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * tau + (random() - 0.5) * 0.34;
    const len = 0.54 + random() * 0.32;
    const tipY = 1.06 + random() * 0.36;
    const bx = Math.cos(a) * len;
    const bz = Math.sin(a) * len;
    const neck = trunkCurve.getPoint(0.6 + (i / 6) * 0.28);
    const midY = 0.86 + random() * 0.1;
    const mid: Point = [bx * 0.52, midY, bz * 0.52];
    const tip: Point = [bx, tipY, bz];
    addSwept(wood, {
      curve: curveThrough([
        [neck.x, neck.y, neck.z],
        mid,
        tip,
      ]),
      steps: 5,
      sides: 4,
      radius: (t, angle) => (0.026 * (1 - t) + 0.009) * (1 + 0.05 * Math.sin(angle * 3)),
      tint: (t, angle, up) => appleBark(0.45 + t * 0.4, angle + i, up),
    });
    addCluster(crown, mid, 2, 0.1, 1, random);

    for (const dir of [-1, 1] as const) {
      const a2 = a + dir * (0.42 + random() * 0.22);
      const tLen = len * (0.42 + random() * 0.22);
      const mx = bx * 0.56;
      const my = 0.88 + random() * 0.08;
      const mz = bz * 0.56;
      const tx = mx + Math.cos(a2) * tLen;
      const ty = my + 0.16 + random() * 0.22;
      const tz = mz + Math.sin(a2) * tLen;
      addSwept(wood, {
        curve: curveThrough([
          [mx, my, mz],
          [(mx + tx) / 2, (my + ty) / 2 + 0.04, (mz + tz) / 2],
          [tx, ty, tz],
        ]),
        steps: 4,
        sides: 4,
        radius: (t) => 0.013 * (1 - t * 0.55) + 0.005,
        tint: (t, angle) => twigTint(t, angle),
      });
      addCluster(crown, [tx, ty, tz], 3, 0.12, 2, random);
    }

    const spurA = a + (i % 2 === 0 ? 0.9 : -0.85);
    const spur = boughPoint(mid, tip, 0.45);
    addSwept(wood, {
      curve: curveThrough([
        spur,
        [
          spur[0] + Math.cos(spurA) * 0.12,
          spur[1] + 0.08,
          spur[2] + Math.sin(spurA) * 0.12,
        ],
        [
          spur[0] + Math.cos(spurA) * 0.2,
          spur[1] + 0.12,
          spur[2] + Math.sin(spurA) * 0.2,
        ],
      ]),
      steps: 3,
      sides: 3,
      radius: (t) => 0.009 * (1 - t * 0.4) + 0.004,
      tint: (t, angle) => twigTint(t, angle),
    });
    addCluster(crown, tip, 4, 0.15, 2, random);
  }

  addCluster(crown, [0, 1.26, 0], 6, 0.13, 2, random);

  return {
    trunk: assemble(wood, "blossom-trunk"),
    crown: assemble(crown, "blossom-crown"),
  };
}

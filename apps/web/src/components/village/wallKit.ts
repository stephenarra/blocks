import * as T from "three";
import { Paint, seeded, type Point } from "./crossing/paint";

/**
 * Dry-stone posts, runs, and gates for the painted village.
 *
 * Pivots match the storybook kit so a mesh can be swapped in place:
 * - buildWallPost sits on the ground at the cell center and rises about 0.49.
 * - buildWallSegment starts at that post and runs along +X to about 0.52.
 * - buildWallGate sits on the ground at the cell center. Piers stand at ±Z
 *   and the opening runs along X, under the arch.
 *
 * Stones are skewed blocks with a few truly cut corners. Moss is low, in the
 * joints. The gate's worn latch, splash course, and foot-scuff sit on the
 * jamb or the ground so the path under the arch stays empty.
 */

const LIMESTONE = ["#ccc3b2", "#bab2a2", "#c4b7a4", "#b5aa9c", "#d8d0c2"] as const;
const DAMP = ["#8a8276", "#7a736a", "#948c80"] as const;
const CAP = ["#f0e3cb", "#e7d9c0", "#ddd0b6"] as const;
const MOSS_TINT = ["#6b7846", "#7c8a54", "#5a683c"] as const;
const PALE = "#efe4d4";
const SCUFF = "#ddd4c4";
const OAK = "#926f51";
const OAK_WORN = "#e4d8c4";
const IRON = "#5a5148";

// Corner bits: 1 = +X, 2 = +Y, 4 = +Z. Loops run around each face.
const FACES: { outward: Point; loop: number[] }[] = [
  { outward: [1, 0, 0], loop: [5, 1, 3, 7] },
  { outward: [-1, 0, 0], loop: [0, 4, 6, 2] },
  { outward: [0, 1, 0], loop: [2, 6, 7, 3] },
  { outward: [0, -1, 0], loop: [0, 1, 5, 4] },
  { outward: [0, 0, 1], loop: [4, 5, 7, 6] },
  { outward: [0, 0, -1], loop: [1, 0, 2, 3] },
];

function pick(random: () => number, palette: readonly string[], prev: { v: string }) {
  let tint = palette[Math.floor(random() * palette.length)]!;
  if (tint === prev.v) tint = palette[(palette.indexOf(tint) + 1) % palette.length]!;
  prev.v = tint;
  return tint;
}

function masks(random: () => number, facets: number, lockFacet = 0) {
  const tops = [2, 3, 6, 7];
  let facet = lockFacet;
  if (lockFacet === 0) {
    const count = Math.min(facets, tops.length);
    for (let n = 0; n < count; n++) {
      const slot = n + Math.floor(random() * (tops.length - n));
      const bit = tops[slot]!;
      tops[slot] = tops[n]!;
      tops[n] = bit;
      facet |= 1 << bit;
    }
  }
  let skew = 0;
  for (const bit of tops) {
    if ((facet & (1 << bit)) !== 0) continue;
    if (random() > 0.42) skew |= 1 << bit;
  }
  if (random() > 0.28) {
    const foot = [0, 1, 4, 5][Math.floor(random() * 4)]!;
    skew |= 1 << foot;
  }
  return { skew, facet };
}

function pushTri(pos: number[], nrm: number[], a: Point, b: Point, c: Point, outward: Point) {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];
  let nx = aby * acz - abz * acy;
  let ny = abz * acx - abx * acz;
  let nz = abx * acy - aby * acx;
  if (nx * outward[0] + ny * outward[1] + nz * outward[2] < 0) {
    const swap = b;
    b = c;
    c = swap;
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-8) return;
  nx /= len;
  ny /= len;
  nz /= len;
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

function edgePoint(from: Point, to: Point, depth: number): Point {
  return [
    from[0] + (to[0] - from[0]) * depth,
    from[1] + (to[1] - from[1]) * depth,
    from[2] + (to[2] - from[2]) * depth,
  ];
}

// A block with pulled corners. `facet` bits cut a real triangular break (+4 triangles each).
function chippedStone(size: Point, skew: number, facet: number, random: () => number) {
  const hx = size[0] * 0.5;
  const hy = size[1] * 0.5;
  const hz = size[2] * 0.5;
  const corners: Point[] = [];
  for (let i = 0; i < 8; i++) {
    const sx = i & 1 ? 1 : -1;
    const sy = i & 2 ? 1 : -1;
    const sz = i & 4 ? 1 : -1;
    const jx = (random() - 0.5) * Math.min(0.01, hx * 0.16);
    const jz = (random() - 0.5) * Math.min(0.01, hz * 0.16);
    const jyRoll = (random() - 0.5) * Math.min(0.008, hy * 0.14);
    corners.push([sx * hx + jx, sy * hy + (sy < 0 ? 0 : jyRoll), sz * hz + jz]);
  }
  for (let i = 0; i < 8; i++) {
    if ((skew & (1 << i)) === 0 || (facet & (1 << i)) !== 0) continue;
    const amount = 0.16 + random() * 0.14;
    const c = corners[i]!;
    const lockFoot = (i & 2) === 0;
    corners[i] = [
      c[0] * (1 - amount),
      lockFoot ? c[1] : c[1] * (1 - amount),
      c[2] * (1 - amount),
    ];
  }
  const depth = [0, 1, 2, 3, 4, 5, 6, 7].map(() => 0.17 + random() * 0.12);
  const pos: number[] = [];
  const nrm: number[] = [];
  for (const face of FACES) {
    const poly: Point[] = [];
    const loop = face.loop;
    for (let k = 0; k < loop.length; k++) {
      const i = loop[k]!;
      const prev = corners[loop[(k + loop.length - 1) % loop.length]!]!;
      const next = corners[loop[(k + 1) % loop.length]!]!;
      const corner = corners[i]!;
      if ((facet & (1 << i)) !== 0) {
        const d = depth[i]!;
        poly.push(edgePoint(corner, prev, d));
        poly.push(edgePoint(corner, next, d));
      } else {
        poly.push(corner);
      }
    }
    for (let k = 1; k < poly.length - 1; k++) {
      pushTri(pos, nrm, poly[0]!, poly[k]!, poly[k + 1]!, face.outward);
    }
  }
  for (let i = 0; i < 8; i++) {
    if ((facet & (1 << i)) === 0) continue;
    const corner = corners[i]!;
    const d = depth[i]!;
    const cuts = [i ^ 1, i ^ 2, i ^ 4].map((j) => edgePoint(corner, corners[j]!, d));
    const outward: Point = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1];
    pushTri(pos, nrm, cuts[0]!, cuts[1]!, cuts[2]!, outward);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nrm, 3));
  return g;
}

function lay(
  p: Paint,
  random: () => number,
  tint: string,
  at: Point,
  size: Point,
  spin: Point = [0, 0, 0],
  facets = 1,
  lockFacet = 0
) {
  const mask = masks(random, facets, lockFacet);
  p.add(chippedStone(size, mask.skew, mask.facet, random), tint, at, spin);
}

function moss(p: Paint, tint: string, at: Point, size: Point, spin: Point) {
  p.add(new T.OctahedronGeometry(1, 0).scale(...size), tint, at, spin);
}

// Four stones in a square pier course. jointX / jointZ step between courses.
function quadCourse(
  p: Paint,
  random: () => number,
  palette: readonly string[],
  prev: { v: string },
  y: number,
  h: number,
  reach: number,
  jointX: number,
  jointZ: number,
  facets: number
) {
  const gap = 0.007;
  const spans: [number, number, number, number][] = [
    [-reach, jointX - gap, -reach, jointZ - gap],
    [jointX + gap, reach, -reach, jointZ - gap],
    [-reach, jointX - gap, jointZ + gap, reach],
    [jointX + gap, reach, jointZ + gap, reach],
  ];
  for (const [x0, x1, z0, z1] of spans) {
    const sx = x1 - x0;
    const sz = z1 - z0;
    const yaw = 0.012 * (x0 < 0 ? 1 : -1) * (z0 < 0 ? 1 : -1);
    lay(
      p,
      random,
      pick(random, palette, prev),
      [(x0 + x1) / 2, y, (z0 + z1) / 2],
      [sx, h, sz],
      [0, yaw, 0],
      facets
    );
  }
}

function runCourse(
  p: Paint,
  random: () => number,
  palette: readonly string[],
  prev: { v: string },
  y: number,
  h: number,
  stones: { x0: number; x1: number; z: number; depth: number; facets?: number; yaw?: number }[]
) {
  for (const s of stones) {
    lay(
      p,
      random,
      pick(random, palette, prev),
      [(s.x0 + s.x1) / 2, y, s.z],
      [s.x1 - s.x0, h, s.depth],
      [0, s.yaw ?? 0, 0],
      s.facets ?? 1
    );
  }
}

/** Corner and end pillar. Ground center; the coping stands proud of the field wall. */
export function buildWallPost(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(1201);
  const prev = { v: "" };
  // Each course moves the cross-joint so the break does not stack.
  quadCourse(p, random, DAMP, prev, 0.06, 0.12, 0.155, 0.012, -0.018, 1);
  quadCourse(p, random, LIMESTONE, prev, 0.17, 0.11, 0.145, -0.05, 0.042, 1);
  quadCourse(p, random, LIMESTONE, prev, 0.275, 0.11, 0.138, 0.042, -0.036, 1);
  quadCourse(p, random, LIMESTONE, prev, 0.375, 0.1, 0.128, -0.028, 0.03, 1);
  lay(p, random, pick(random, CAP, prev), [0, 0.455, 0], [0.31, 0.075, 0.31], [0, -0.03, 0], 2);
  moss(p, MOSS_TINT[0]!, [0.01, 0.048, 0.128], [0.044, 0.015, 0.026], [0.3, 0.4, 0.12]);
  moss(p, MOSS_TINT[2]!, [-0.12, 0.05, 0.02], [0.026, 0.014, 0.038], [0.2, -0.5, 0.2]);
  moss(p, MOSS_TINT[1]!, [0.03, 0.042, -0.122], [0.038, 0.013, 0.024], [-0.25, 0.6, 0.15]);
  return p.finish();
}

/**
 * Half-tile run along +X. Stones begin inside the post and end at the next run.
 * Alternate courses step their joints; the far coping is a little narrower.
 */
export function buildWallSegment(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(1409);
  const foot = { v: "" };
  const stone = { v: "" };
  const cap = { v: "" };
  runCourse(p, random, DAMP, foot, 0.06, 0.12, [
    { x0: 0.11, x1: 0.2, z: 0.006, depth: 0.24, yaw: 0.015 },
    { x0: 0.208, x1: 0.32, z: -0.007, depth: 0.22, yaw: -0.012 },
    { x0: 0.328, x1: 0.44, z: 0.004, depth: 0.23, yaw: 0.01 },
    { x0: 0.448, x1: 0.512, z: -0.002, depth: 0.2, yaw: -0.008 },
  ]);
  runCourse(p, random, LIMESTONE, stone, 0.17, 0.11, [
    { x0: 0.12, x1: 0.26, z: -0.004, depth: 0.2, yaw: 0.012 },
    { x0: 0.268, x1: 0.38, z: 0.006, depth: 0.19, yaw: -0.01 },
    { x0: 0.388, x1: 0.51, z: -0.003, depth: 0.185, yaw: 0.008 },
  ]);
  runCourse(p, random, LIMESTONE, stone, 0.275, 0.11, [
    { x0: 0.115, x1: 0.23, z: 0.003, depth: 0.19, facets: 2, yaw: -0.01 },
    { x0: 0.238, x1: 0.35, z: -0.005, depth: 0.18, facets: 2 },
    { x0: 0.358, x1: 0.51, z: 0.004, depth: 0.19, facets: 2, yaw: 0.012 },
  ]);
  runCourse(p, random, CAP, cap, 0.355, 0.08, [
    { x0: 0.1, x1: 0.3, z: 0, depth: 0.25, facets: 2, yaw: 0.008 },
    { x0: 0.308, x1: 0.512, z: 0.002, depth: 0.23, facets: 2, yaw: -0.006 },
  ]);
  moss(p, MOSS_TINT[1]!, [0.2, 0.05, 0.105], [0.044, 0.014, 0.026], [0.35, 0.25, 0.1]);
  moss(p, MOSS_TINT[0]!, [0.33, 0.046, -0.092], [0.038, 0.013, 0.03], [-0.2, 0.7, 0.15]);
  moss(p, MOSS_TINT[2]!, [0.43, 0.052, 0.088], [0.034, 0.012, 0.024], [0.15, -0.4, 0.2]);
  return p.finish();
}

function pier(p: Paint, random: () => number, side: number) {
  const prev = { v: "" };
  const put = (
    palette: readonly string[],
    x: number,
    y: number,
    z: number,
    size: Point,
    facets: number,
    yaw = 0
  ) =>
    lay(
      p,
      random,
      pick(random, palette, prev),
      [x * side, y, z * side],
      size,
      [0, yaw * side, 0],
      facets
    );

  // Splash course, a little proud of the jamb.
  put(DAMP, -0.08, 0.06, 0.372, [0.14, 0.12, 0.22], 1, 0.015);
  put(DAMP, 0.075, 0.058, 0.374, [0.145, 0.116, 0.21], 1, -0.012);
  // Bond turns: one course split toward the path, the next split along the wall.
  put(LIMESTONE, 0.008, 0.17, 0.305, [0.27, 0.11, 0.11], 1, 0.01);
  put(LIMESTONE, -0.01, 0.168, 0.415, [0.26, 0.108, 0.11], 1, -0.008);
  put(LIMESTONE, -0.055, 0.275, 0.36, [0.16, 0.11, 0.22], 1, 0.012);
  put(LIMESTONE, 0.09, 0.272, 0.358, [0.1, 0.108, 0.21], 2, -0.01);
  put(LIMESTONE, 0.006, 0.375, 0.31, [0.26, 0.1, 0.1], 1);
  put(LIMESTONE, -0.008, 0.372, 0.41, [0.25, 0.098, 0.1], 1, 0.01);
  put(LIMESTONE, -0.07, 0.47, 0.36, [0.12, 0.1, 0.22], 1, -0.008);
  put(LIMESTONE, 0.05, 0.468, 0.362, [0.15, 0.1, 0.21], 1, 0.012);
  put(CAP, -0.04, 0.585, 0.37, [0.2, 0.16, 0.22], 2, 0.008);
  put(CAP, 0.09, 0.582, 0.368, [0.12, 0.155, 0.21], 2, -0.01);
  moss(
    p,
    side > 0 ? MOSS_TINT[0]! : MOSS_TINT[2]!,
    [0.04 * side, 0.05, 0.46 * side],
    [0.046, 0.015, 0.028],
    [0.25, 0.4 * side, 0.1]
  );
  moss(
    p,
    MOSS_TINT[1]!,
    [-0.05 * side, 0.1, 0.45 * side],
    [0.034, 0.012, 0.024],
    [-0.2, -0.3 * side, 0.15]
  );
}

/** Arch over the path. Opening along X; piers at ±Z. Wear stays on the jamb and the ground. */
export function buildWallGate(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(1511);
  const stone = { v: "" };
  pier(p, random, 1);
  pier(p, random, -1);

  const tangent = [0.168, 0.176, 0.162, 0.188, 0.164, 0.174, 0.16];
  const shift = [0.006, -0.005, 0.008, 0, -0.007, 0.004, -0.006];
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.5) / 7;
    const angle = Math.PI * (1 - t);
    const key = i === 3;
    lay(
      p,
      random,
      key ? CAP[1]! : pick(random, LIMESTONE, stone),
      [shift[i]!, 0.64 + Math.sin(angle) * 0.28, Math.cos(angle) * 0.34],
      [key ? 0.28 : 0.25, key ? 0.15 : 0.126, tangent[i]!],
      [angle - Math.PI / 2, (i - 3) * 0.004, 0],
      key ? 2 : 1
    );
  }

  // Hewn tie above head height. The opening has no hanging lantern.
  p.box(OAK, [0, 0.815, 0], [0.05, 0.036, 0.5], [0.01, 0, 0.008], 0.003);
  // Pale threshold and the darker line feet polish.
  p.box(PALE, [0, 0.018, 0], [0.39, 0.04, 0.56], undefined, 0.002);
  p.box(SCUFF, [0.01, 0.04, 0], [0.34, 0.008, 0.105]);
  // Latch left up on the inner jamb, with the catch it no longer meets.
  p.box(IRON, [0.016, 0.362, 0.246], [0.02, 0.012, 0.01]);
  p.box(IRON, [0.02, 0.4, 0.244], [0.016, 0.08, 0.01]);
  p.box(OAK, [0.058, 0.432, 0.238], [0.08, 0.015, 0.012], [0, 0, 0.48], 0.002);
  p.box(OAK_WORN, [0.094, 0.46, 0.234], [0.018, 0.011, 0.011]);
  return p.finish();
}

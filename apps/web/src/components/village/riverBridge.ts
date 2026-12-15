import * as T from "three";
import { deck, halfSpan, riverY } from "./crossing/brook";
import { Paint, seeded, type Point } from "./crossing/paint";

/**
 * Limestone arch for the painted village, in brook-bridge local space.
 *
 * The parent seats this mesh on deckY and scales it by
 * [1.35/halfSpan, 0.8, 0.79], shared with the walking surface.
 * Walking surface is deck(x). Entries are open. Parapets stand outside the
 * walker corridor (|z| > 0.48/0.79) so the central path stays clear.
 *
 * One merged, vertex-painted mesh: chipped blocks in bonded courses, moss in
 * the damp joints, a pale strip where feet pass, and a darker splash line.
 */

const LIMESTONE = ["#d4cab6", "#c4baa6", "#cbbca6", "#b8ad9d", "#dfd6c5"] as const;
const DAMP = ["#8a8276", "#7a736a", "#948c80", "#6f6a62"] as const;
const CAP = ["#f2e5cd", "#e9dbc1", "#dfd1b7", "#e4d4b6"] as const;
const WORN = ["#e9dec9", "#f0e7d6", "#dfd4c0", "#e5dac5"] as const;
const SCUFF = "#cbbda3";
const MOSS_TINT = ["#6b7d45", "#7f9254", "#596a3a", "#8fa05f"] as const;

/** Walker half-width in this mesh, before the parent Z scale. */
const PATH_Z = 0.48 / 0.79;
const WALL_INNER = PATH_Z + 0.048;
const WALL_OUTER = WALL_INNER + 0.135;
const COPING_INNER = PATH_Z + 0.036;
const COPING_OUTER = WALL_OUTER + 0.024;

const ARCH_RX = 1.08;
const ARCH_RY = 0.902;
const ARCH_CY = -0.58;
const DECK_H = 0.08;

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
  if (tint === prev.v && palette.length > 1) {
    tint = palette[(palette.indexOf(tint) + 1) % palette.length]!;
  }
  prev.v = tint;
  return tint;
}

function masks(random: () => number, facets: number) {
  const tops = [2, 3, 6, 7];
  let facet = 0;
  const count = Math.min(facets, tops.length);
  for (let n = 0; n < count; n++) {
    const slot = n + Math.floor(random() * (tops.length - n));
    const bit = tops[slot]!;
    tops[slot] = tops[n]!;
    tops[n] = bit;
    facet |= 1 << bit;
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

/** A block with pulled corners. Even tops stay planar so the deck can be walked. */
function chippedStone(
  size: Point,
  skew: number,
  facet: number,
  random: () => number,
  evenTop: boolean
) {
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
    const yJitter = evenTop ? 0 : sy < 0 ? 0 : jyRoll;
    corners.push([sx * hx + jx, sy * hy + yJitter, sz * hz + jz]);
  }
  // Pavers keep a flat, full footprint. Skew would open the joints underfoot.
  if (!evenTop) {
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
      } else poly.push(corner);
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
  evenTop = false
) {
  if (size[0] < 0.02 || size[1] < 0.02 || size[2] < 0.02) return;
  const mask = masks(random, evenTop ? 0 : facets);
  p.add(chippedStone(size, mask.skew, evenTop ? 0 : mask.facet, random, evenTop), tint, at, spin);
}

function masonryTint(random: () => number, prev: { v: string }, y: number) {
  if (y < riverY - 0.02) return pick(random, DAMP, prev);
  if (y < riverY + 0.22) return random() < 0.78 ? pick(random, DAMP, prev) : pick(random, LIMESTONE, prev);
  return pick(random, LIMESTONE, prev);
}

function deckSlope(x: number) {
  if (Math.abs(x) >= halfSpan) return 0;
  const k = Math.PI / (2 * halfSpan);
  return Math.atan(-0.55 * k * Math.sin(k * x));
}

/** Top center of a stone of `height`, tilted to the deck, lands on (x, yTop, z). */
function slopedAt(x: number, yTop: number, z: number, height: number): { at: Point; spin: Point } {
  const slope = deckSlope(x);
  const h = height / 2;
  return {
    at: [x + h * Math.sin(slope), yTop - h * Math.cos(slope), z],
    spin: [0, 0, slope],
  };
}

function archFrame(a: number) {
  const dx = ARCH_RX * Math.sin(a);
  const dy = ARCH_RY * Math.cos(a);
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len;
  const ty = dy / len;
  return { nx: -ty, ny: tx, phi: Math.atan2(ty, tx) };
}

function archPoint(a: number): Point {
  return [-ARCH_RX * Math.cos(a), ARCH_CY + ARCH_RY * Math.sin(a), 0];
}

function soffitY(x: number) {
  const u = x / ARCH_RX;
  if (u * u >= 1) return null;
  return ARCH_CY + ARCH_RY * Math.sqrt(1 - u * u);
}

/** Outer face of the arch ring. Outside the ellipse, the footing line. */
function extradosY(x: number) {
  const y = soffitY(x);
  if (y == null) return -0.58;
  const a = Math.acos(Math.min(1, Math.max(-1, -x / ARCH_RX)));
  return y + archFrame(a).ny * 0.16;
}

/** Highest soffit along a stone, so a flat course cannot cut the opening. */
function aboveArch(x0: number, x1: number) {
  let soffitMax = -Infinity;
  let extradosMin = Infinity;
  let seen = false;
  for (let i = 0; i <= 4; i++) {
    const x = x0 + ((x1 - x0) * i) / 4;
    const s = soffitY(x);
    if (s == null) continue;
    seen = true;
    soffitMax = Math.max(soffitMax, s);
    extradosMin = Math.min(extradosMin, extradosY(x));
  }
  if (!seen) return -0.56;
  return Math.max(extradosMin, soffitMax + 0.03);
}

function voussoirs(p: Paint, random: () => number, prev: { v: string }) {
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI;
    const a1 = ((i + 1) / n) * Math.PI;
    const am = (a0 + a1) / 2;
    const p0 = archPoint(a0);
    const p1 = archPoint(a1);
    const chord = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const frame = archFrame(am);
    const origin = archPoint(am);
    const key = i === 5;
    let radial = (key ? 0.195 : 0.15) + (random() - 0.5) * 0.012;
    for (let k = 0; k < 4; k++) {
      const ox = origin[0] + frame.nx * radial;
      const oy = origin[1] + frame.ny * radial;
      if (oy >= deck(ox) - 0.04 || radial > 0.22) break;
      radial += 0.016;
    }
    const zHalf = key ? WALL_OUTER + 0.03 : 0.68 + (i % 2) * 0.06;
    const seam = i % 2 === 0 ? 0.04 : -0.05;
    const spans: [number, number][] = [
      [-zHalf, seam + 0.02],
      [seam - 0.02, zHalf],
    ];
    const tangent = chord * (key ? 1.14 : 1.05);
    for (let s = 0; s < spans.length; s++) {
      const span = spans[s]!;
      const sink = (key ? 0.008 : 0) + (s === 1 ? 0.006 : 0);
      const t = radial / 2 - sink;
      const at: Point = [
        origin[0] + frame.nx * t,
        origin[1] + frame.ny * t,
        (span[0] + span[1]) / 2,
      ];
      const tint = key
        ? CAP[0]!
        : i === 0 || i === n - 1
          ? pick(random, DAMP, prev)
          : masonryTint(random, prev, at[1]);
      lay(
        p,
        random,
        tint,
        at,
        [tangent, radial, span[1] - span[0]],
        [0, 0, frame.phi],
        key ? 2 : 1
      );
    }
  }
}

/**
 * Bonded courses following the deck. `top` is the world height of the highest
 * face; stones stay under it. Z spans are not mirrored here.
 */
function courses(
  p: Paint,
  random: () => number,
  prev: { v: string },
  spec: {
    x0: number;
    x1: number;
    spans: [number, number][];
    bottom: (x0: number, x1: number) => number;
    top: (x: number) => number;
    course: number;
    facets: number;
    evenTop: boolean;
    palette?: readonly string[];
    /** 0 keeps the inner face put. ±1 nudges each course so faces are not coplanar. */
    stagger?: number;
    /** Stone length relative to its slot. Under 1 leaves a joint. */
    along?: number;
    maxLen?: number;
  }
) {
  const along = spec.along ?? 1.02;
  let x = spec.x0;
  let row = 0;
  while (x < spec.x1 - 0.05) {
    const room = spec.x1 - x;
    const len = room < 0.3 ? room : Math.min(spec.maxLen ?? 0.28, 0.15 + random() * 0.11);
    const xm = x + len / 2;
    const stoneLen = len * along;
    const yTop0 = spec.top(xm);
    const yBot = spec.bottom(xm - stoneLen / 2, xm + stoneLen / 2);
    const slope = deckSlope(xm);
    let yTop = yTop0;
    let c = 0;
    while (yTop > yBot + 0.04 && c < 8) {
      const reach = (yTop - yBot) / Math.max(0.4, Math.cos(slope));
      const height = Math.min(spec.course, Math.max(0.05, reach));
      const nudge = ((row + c) % 2 === 0 ? 0.008 : -0.006) * (spec.stagger ?? 1);
      for (const [z0, z1] of spec.spans) {
        const zc = (z0 + z1) / 2 + Math.sign(z0 + z1 || 1) * nudge;
        const placed = slopedAt(xm, yTop, zc, height);
        const tint = spec.palette
          ? pick(random, spec.palette, prev)
          : masonryTint(random, prev, placed.at[1]);
        lay(
          p,
          random,
          tint,
          placed.at,
          [stoneLen, height, Math.abs(z1 - z0)],
          placed.spin,
          spec.facets,
          spec.evenTop
        );
      }
      const next = yTop - height * Math.cos(slope) + 0.012;
      if (next > yTop - 0.02) break;
      yTop = next;
      c++;
    }
    x += len;
    row++;
  }
}

function spandrels(p: Paint, random: () => number, prev: { v: string }) {
  for (const side of [-1, 1]) {
    const cheek: [number, number][] = [
      [side * 0.36, side * 0.6],
    ];
    courses(p, random, prev, {
      x0: side > 0 ? -1.22 : -1.16,
      x1: side > 0 ? 1.16 : 1.22,
      spans: cheek,
      bottom: aboveArch,
      top: (x) => deck(x) - 0.03,
      course: 0.13,
      facets: 1,
      evenTop: false,
      stagger: side,
      maxLen: 0.18,
    });
  }
}

function abutments(p: Paint, random: () => number, prev: { v: string }) {
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? 1.2 : -1.52;
    const x1 = side > 0 ? 1.52 : -1.2;
    courses(p, random, prev, {
      x0,
      x1,
      spans: [
        [-0.56, -0.04],
        [0.04, 0.56],
      ],
      bottom: (a, b) => Math.max(-0.56, aboveArch(a, b)),
      top: (x) => deck(x) - 0.034,
      course: 0.14,
      facets: 1,
      evenTop: false,
      maxLen: 0.2,
    });
  }
}

function footings(p: Paint, random: () => number, prev: { v: string }) {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      lay(
        p,
        random,
        pick(random, DAMP, prev),
        [sx * 1.34, riverY - 0.16, sz * 0.48],
        [0.36, 0.22, 0.46],
        [0, sx * sz * 0.02, 0],
        1
      );
      // Splash course: the darker line the water leaves on the face.
      lay(
        p,
        random,
        DAMP[0]!,
        [sx * 1.32, riverY + 0.06, sz * 0.66],
        [0.3, 0.07, 0.09],
        [0, 0, sx * 0.04],
        1
      );
    }
  }
}

function paving(p: Paint, random: () => number, prev: { v: string }) {
  // Center is the pale traffic line. Side flags meet it with a hairline joint
  // and run out to a lip under the coping.
  const strips: { z: number; w: number; worn: boolean; phase: number }[] = [
    { z: 0, w: 0.3, worn: true, phase: 0 },
    { z: -0.282, w: 0.24, worn: false, phase: 0.07 },
    { z: 0.282, w: 0.24, worn: false, phase: 0.11 },
    { z: -0.654, w: 0.48, worn: false, phase: 0.04 },
    { z: 0.654, w: 0.48, worn: false, phase: 0.13 },
  ];
  const end = halfSpan;
  for (const strip of strips) {
    let x = -end;
    let lead = true;
    while (x < end - 0.05) {
      const room = end - x;
      let len = room < 0.28 ? room : 0.16 + random() * 0.1;
      if (lead) {
        len = Math.min(len, 0.08 + strip.phase);
        lead = false;
      }
      const xm = x + len / 2;
      const tint = strip.worn
        ? random() < 0.16
          ? SCUFF
          : pick(random, WORN, prev)
        : pick(random, LIMESTONE, prev);
      const height = DECK_H + (strip.worn ? 0 : random() * 0.008);
      const placed = slopedAt(xm, deck(xm), strip.z, height);
      lay(
        p,
        random,
        tint,
        placed.at,
        [Math.max(0.06, len - 0.008), height, strip.w],
        placed.spin,
        0,
        true
      );
      x += len;
    }
  }
}

function parapets(p: Paint, random: () => number, prev: { v: string }) {
  const wall: [number, number][] = [
    [-WALL_OUTER, -WALL_INNER],
    [WALL_INNER, WALL_OUTER],
  ];
  const coping: [number, number][] = [
    [-COPING_OUTER, -COPING_INNER],
    [COPING_INNER, COPING_OUTER],
  ];
  // Graceful humpbacked parapet that rises over the arch crown and tapers softly down into the banks
  const parapetH = (x: number) => {
    const t = Math.min(1, Math.abs(x) / 1.32);
    return 0.22 - 0.115 * t * t;
  };
  courses(p, random, prev, {
    x0: -1.32,
    x1: 1.32,
    spans: wall,
    bottom: (a, b) => deck((a + b) / 2) - 0.014,
    top: (x) => deck(x) + parapetH(x),
    course: 0.13,
    facets: 1,
    evenTop: false,
    stagger: 0,
    along: 0.96,
    maxLen: 0.26,
  });
  // Rounded weathered coping stones following the tapered parapet line
  courses(p, random, prev, {
    x0: -1.3,
    x1: 1.3,
    spans: coping,
    bottom: (a, b) => deck((a + b) / 2) + parapetH((a + b) / 2) - 0.018,
    top: (x) => deck(x) + parapetH(x) + 0.062,
    course: 0.08,
    facets: 2,
    evenTop: false,
    palette: CAP,
    stagger: 0,
    along: 0.94,
    maxLen: 0.24,
  });

  // Low, gently flared end stones melting the parapet into the grassy banks
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const flareYaw = -sx * sz * 0.28;
      const xBase = sx * 1.39;
      const zBase = sz * (WALL_OUTER + 0.02);
      const yDeck = deck(sx * 1.38);
      lay(
        p,
        random,
        pick(random, LIMESTONE, prev),
        [xBase, yDeck + 0.035, zBase],
        [0.24, 0.11, 0.17],
        [0, flareYaw, 0],
        1
      );
      lay(
        p,
        random,
        pick(random, CAP, prev),
        [xBase, yDeck + 0.105, zBase + sz * 0.01],
        [0.22, 0.065, 0.18],
        [0, flareYaw, 0],
        2
      );
    }
  }
}

function clumps(p: Paint, random: () => number) {
  const put = (x: number, y: number, z: number, size: Point) => {
    const tint = MOSS_TINT[Math.floor(random() * MOSS_TINT.length)]!;
    p.add(
      new T.OctahedronGeometry(1, 0).scale(...size),
      tint,
      [x + (random() - 0.5) * 0.02, y, z + (random() - 0.5) * 0.015],
      [random() * 0.4, random() * 1.2, random() * 0.3]
    );
  };
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      put(sx * 1.18, riverY + 0.02, sz * 0.68, [0.058, 0.018, 0.034]);
      put(sx * 1.02, riverY + 0.12, sz * 0.65, [0.046, 0.016, 0.028]);
      put(sx * 0.9, extradosY(sx * 0.9) + 0.02, sz * 0.68, [0.042, 0.015, 0.026]);
    }
  }
  for (const sz of [-1, 1]) {
    for (const t of [-0.88, -0.42, 0.04, 0.46, 0.84]) {
      const h = 0.22 - 0.115 * Math.min(1, Math.abs(t) / 1.32) ** 2;
      put(t, deck(t) + h - 0.02, sz * (WALL_OUTER + 0.016), [0.052, 0.017, 0.028]);
    }
    // Trailing ivy clusters draping down the outer spandrel beside the keystone
    for (const t of [-0.48, 0.36]) {
      const yTop = deck(t) + 0.15;
      for (let k = 0; k < 3; k++) {
        put(t + k * 0.032, yTop - k * 0.068, sz * (WALL_OUTER + 0.018), [0.038, 0.022, 0.022]);
      }
    }
  }
  // One face keeps more moss, the way a shaded haunch does.
  for (const x of [-0.7, -0.42, 0.5, 0.78]) {
    put(x, (deck(x) + extradosY(x)) * 0.5, -(WALL_OUTER - 0.02), [0.044, 0.015, 0.03]);
  }
}

export function buildRiverBridge(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(4217);
  const prev = { v: "" };
  voussoirs(p, random, prev);
  spandrels(p, random, prev);
  abutments(p, random, prev);
  footings(p, random, prev);
  paving(p, random, prev);
  parapets(p, random, prev);
  clumps(p, random);
  return p.finish();
}

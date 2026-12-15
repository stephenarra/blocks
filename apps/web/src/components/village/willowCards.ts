import * as T from "three";
import { seeded, tau } from "./crossing/paint";
import type { IslandRimSample } from "./paintedMeadow";

export const WILLOW_CARD_TEXTURE_URL =
  "/textures/village/willow-foliage-cards.webp";
export const APPLE_BLOSSOM_CARD_TEXTURE_URL =
  "/textures/village/apple-blossom-cards.webp";
export const CLIFF_OVERHANG_CARD_TEXTURE_URL =
  "/textures/village/cliff-overhang-cards.webp";
export const CLIFF_WATERCOLOR_TEXTURE_URL =
  "/textures/village/cliff-watercolor.webp";

/**
 * Quadrant UV bounds inside the 2x2 Beatrix Potter willow foliage atlas
 * (WebGL flipY = true: top half is v = 0.51..0.99, bottom half is v = 0.01..0.49).
 *   0 = Top-Left: Lush sage-olive willow crown cluster
 *   1 = Top-Right: Sunlit warm chartreuse willow crown cluster
 *   2 = Bottom-Left: Airy cascading weeping willow frond curtain
 *   3 = Bottom-Right: Fuller shaded weeping willow frond curtain
 */
const ATLAS_QUADS: readonly [number, number, number, number][] = [
  [0.012, 0.488, 0.512, 0.988],
  [0.512, 0.988, 0.512, 0.988],
  [0.012, 0.488, 0.012, 0.488],
  [0.512, 0.988, 0.012, 0.488],
];

interface CardBuilder {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  sways: number[];
  indices: number[];
}

const CANOPY_CENTER = new T.Vector3(0, 2.1, 0);
const tmpPos = new T.Vector3();
const tmpNorm = new T.Vector3();
const tmpRight = new T.Vector3();
const tmpUp = new T.Vector3();
const tmpFwd = new T.Vector3();
const tmpColor = new T.Color();

const SUN_TINT = new T.Color("#fffbe6");
const MID_TINT = new T.Color("#f3f6e4");
const SHADE_TINT = new T.Color("#c5d2ad");

/**
 * Emit one curved 3D leaf-cluster or weeping-frond card into the merged geometry.
 * Normals are transferred smoothly from `CANOPY_CENTER` so sunlight washes across
 * the whole willow crown like a single Beatrix Potter watercolor painting with zero
 * flat-card lighting seams.
 */
function pushCurvedCard(
  b: CardBuilder,
  origin: T.Vector3,
  right: T.Vector3,
  up: T.Vector3,
  fwd: T.Vector3,
  width: number,
  height: number,
  archOut: number,
  archSide: number,
  nx: number,
  ny: number,
  quadIndex: 0 | 1 | 2 | 3,
  swayBase: number,
  swayTip: number,
  phase: number,
  shade: number,
  /** When true, origin is at the top-center of the card (hanging curtains); else center. */
  hangFromTop: boolean,
) {
  const [u0, u1, v0, v1] = ATLAS_QUADS[quadIndex]!;
  const baseVertex = b.positions.length / 3;

  for (let iy = 0; iy <= ny; iy++) {
    const ty = iy / ny; // 0 = top of sprite, 1 = bottom of sprite
    const localY = hangFromTop ? -ty * height : (0.5 - ty) * height;
    const outBow = hangFromTop
      ? Math.sin(ty * Math.PI * 0.85) * archOut
      : (1 - (ty - 0.5) * (ty - 0.5) * 4) * archOut;
    const swayWeight = T.MathUtils.lerp(swayBase, swayTip, ty * ty);

    for (let ix = 0; ix <= nx; ix++) {
      const tx = ix / nx;
      const localX = (tx - 0.5) * width;
      const sideBow = (1 - (tx - 0.5) * (tx - 0.5) * 4) * archSide;

      tmpPos
        .copy(origin)
        .addScaledVector(right, localX)
        .addScaledVector(up, localY)
        .addScaledVector(fwd, outBow + sideBow);

      // Dome-transferred smooth normal pointing outward/upward from canopy center
      tmpNorm.copy(tmpPos).sub(CANOPY_CENTER);
      tmpNorm.y = tmpNorm.y * 0.9 + 0.42;
      if (tmpNorm.lengthSq() < 1e-5) {
        tmpNorm.set(0, 1, 0);
      } else {
        tmpNorm.normalize();
      }

      // Subtle Beatrix Potter top-lit wash + interior shade near trunk forks
      const lift = T.MathUtils.clamp((tmpPos.y - 1.2) / 2.0, 0, 1);
      tmpColor.copy(SHADE_TINT).lerp(MID_TINT, 0.35 + 0.65 * (1 - shade));
      tmpColor.lerp(SUN_TINT, T.MathUtils.clamp(lift * (1 - shade * 0.65), 0, 1) * 0.72);

      b.positions.push(tmpPos.x, tmpPos.y, tmpPos.z);
      b.normals.push(tmpNorm.x, tmpNorm.y, tmpNorm.z);
      // v1 is top of quadrant, v0 is bottom of quadrant
      b.uvs.push(T.MathUtils.lerp(u0, u1, tx), T.MathUtils.lerp(v1, v0, ty));
      b.colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
      b.sways.push(swayWeight, phase);
    }
  }

  const stride = nx + 1;
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = baseVertex + iy * stride + ix;
      const c = a + stride;
      b.indices.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
}

/**
 * Build a true 360° 3D Beatrix Potter weeping willow canopy composed of curved,
 * alpha-tested painted watercolor leaf-cluster & weeping-frond cards with
 * dome-transferred lighting normals and per-frond wind weights.
 */
export function buildWillowCardCanopyGeometry(): T.BufferGeometry {
  const random = seeded(1902);
  const b: CardBuilder = {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    sways: [],
    indices: [],
  };

  const emitDomeCluster = (
    cx: number,
    cy: number,
    cz: number,
    size: number,
    shade: number,
    quad: 0 | 1,
    tiltBias = 0.25,
  ) => {
    const origin = new T.Vector3(cx, cy, cz);
    const out = origin.clone().sub(CANOPY_CENTER);
    if (out.lengthSq() < 0.01) out.set(0.2, 1, 0.1);
    out.normalize();

    const yaw = Math.atan2(out.x, out.z) + (random() - 0.5) * 0.55;
    // Primary outward-facing curved leaf cluster
    tmpFwd.set(Math.sin(yaw), tiltBias + (random() - 0.5) * 0.28, Math.cos(yaw)).normalize();
    tmpRight.crossVectors(T.Object3D.DEFAULT_UP, tmpFwd);
    if (tmpRight.lengthSq() < 1e-4) tmpRight.set(1, 0, 0);
    tmpRight.normalize();
    tmpUp.crossVectors(tmpFwd, tmpRight).normalize();

    const phase = cx * 1.3 + cz * 1.1 + random() * 2.5;
    pushCurvedCard(
      b,
      origin,
      tmpRight,
      tmpUp,
      tmpFwd,
      size * (1.02 + random() * 0.18),
      size * (0.94 + random() * 0.16),
      size * 0.16,
      size * 0.1,
      2,
      2,
      quad,
      0.06,
      0.24,
      phase,
      shade,
      false,
    );

    // Crossed companion card pitched ~68° so the cluster stays full from top-down AND side views
    const crossYaw = yaw + Math.PI * (0.42 + (random() - 0.5) * 0.14);
    tmpFwd
      .set(Math.sin(crossYaw), 0.55 + (random() - 0.5) * 0.25, Math.cos(crossYaw))
      .normalize();
    tmpRight.crossVectors(T.Object3D.DEFAULT_UP, tmpFwd).normalize();
    tmpUp.crossVectors(tmpFwd, tmpRight).normalize();

    pushCurvedCard(
      b,
      origin.clone().add(new T.Vector3(0, 0.05, 0)),
      tmpRight,
      tmpUp,
      tmpFwd,
      size * 0.92,
      size * 0.86,
      size * 0.14,
      size * 0.08,
      2,
      2,
      quad === 0 ? 1 : 0,
      0.05,
      0.22,
      phase + 1.1,
      Math.min(1, shade + 0.08),
      false,
    );
  };

  // 1. Sunlit crown cap (top-down fullness + soft Beatrix Potter asymmetric dome)
  const capPoints: [number, number, number, number, number][] = [
    [0.0, 2.98, 0.02, 1.28, 0.0],
    [-0.36, 2.92, 0.18, 1.14, 0.02],
    [0.38, 2.84, -0.16, 1.12, 0.08],
    [0.06, 2.82, 0.42, 1.08, 0.05],
    [-0.14, 2.86, -0.4, 1.06, 0.1],
  ];
  for (let i = 0; i < capPoints.length; i++) {
    const [cx, cy, cz, size, shade] = capPoints[i]!;
    emitDomeCluster(cx, cy, cz, size, shade, (i % 2) as 0 | 1, 0.52);
  }

  // 2. Upper-mid billowing ring (12 clusters cradling the upper trunk forks)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * tau + (random() - 0.5) * 0.22;
    const rad = 0.62 + random() * 0.32;
    const cy = 2.46 + random() * 0.34;
    const size = 1.04 + random() * 0.28;
    emitDomeCluster(
      Math.cos(a) * rad,
      cy,
      Math.sin(a) * rad,
      size,
      0.06 + (i % 3) * 0.08,
      (i % 2) as 0 | 1,
      0.32,
    );
  }

  // 3. Outer shoulder ring (14 clusters giving the wide, airy weeping overhang)
  for (let i = 0; i < 14; i++) {
    const a = ((i + 0.5) / 14) * tau + (random() - 0.5) * 0.2;
    const rad = 1.04 + random() * 0.31 + .14 * Math.sin(3*a);
    const cy = 2.14 + random() * 0.32 + .15 * Math.cos(2*a);
    const size = 0.96 + random() * 0.26;
    emitDomeCluster(
      Math.cos(a) * rad,
      cy,
      Math.sin(a) * rad,
      size,
      0.16 + (i % 2) * 0.1,
      (i % 2) as 0 | 1,
      0.14,
    );
  }

  // 4. Inner under-canopy clusters tucked right around the TRELLIS trunk forks
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * tau + 0.3;
    const rad = 0.38 + random() * 0.22;
    emitDomeCluster(
      Math.cos(a) * rad,
      1.92 + random() * 0.2,
      Math.sin(a) * rad,
      0.86 + random() * 0.18,
      0.48,
      0,
      -0.12,
    );
  }

  // 5. Outer cascading weeping willow frond curtains (28 curved hanging drapes)
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * tau + (random() - 0.5) * 0.16;
    const rad = 0.95 + random() * 0.52;
    const topY = 2.05 + random() * 0.42;
    const cx = Math.cos(a) * rad;
    const cz = Math.sin(a) * rad;
    // Hang the longest sprays on the outer bank. Let the lane show
    // through the branches on the house-facing side of the trunk.
    const drop = Math.min(topY - 0.21, .88 + random() * .65 + .42 * Math.cos(a));
    const width = 0.58 + random() * 0.32;

    // Slight radial twist so curtains read softly from every 360° orbit angle
    const faceYaw = a + (random() - 0.5) * 0.55;
    tmpFwd.set(Math.cos(faceYaw), 0, Math.sin(faceYaw)).normalize();
    tmpRight.set(-tmpFwd.z, 0, tmpFwd.x);
    tmpUp.set(0, 1, 0);

    pushCurvedCard(
      b,
      new T.Vector3(cx, topY, cz),
      tmpRight,
      tmpUp,
      tmpFwd,
      width,
      drop,
      0.16 + random() * 0.14,
      0.08,
      2,
      3,
      i % 3 === 0 ? 3 : 2,
      0.06,
      1.0,
      a * 2.1 + random() * 3.0,
      i % 3 === 0 ? 0.24 : 0.08,
      true,
    );
  }

  // 6. Inner shaded weeping veil curtains (16 deeper mossy-olive drapes behind the outer ring)
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * tau + (random() - 0.5) * 0.2;
    const rad = 0.62 + random() * 0.34;
    const topY = 1.98 + random() * 0.28;
    const drop = .65 + random() * .54 + .22 * Math.cos(a);
    const width = 0.68 + random() * 0.26;

    const faceYaw = a + (i % 2 === 0 ? 0.48 : -0.48);
    tmpFwd.set(Math.cos(faceYaw), 0, Math.sin(faceYaw)).normalize();
    tmpRight.set(-tmpFwd.z, 0, tmpFwd.x);
    tmpUp.set(0, 1, 0);

    pushCurvedCard(
      b,
      new T.Vector3(Math.cos(a) * rad, topY, Math.sin(a) * rad),
      tmpRight,
      tmpUp,
      tmpFwd,
      width,
      drop,
      0.1,
      0.06,
      2,
      3,
      3,
      0.04,
      0.75,
      a * 1.7 + random() * 2.5,
      0.42,
      true,
    );
  }

  // Bow the upper growth away from the roof. Lower forks keep their
  // original sockets, regardless of the hour or the camera bearing.
  for (let i = 0; i < b.positions.length; i += 3) {
    const lift = T.MathUtils.smoothstep(b.positions[i + 1]!, 1.3, 3.2);
    const x = b.positions[i]!;
    b.positions[i] = x * (1 + .09 * lift) + .39 * lift;
    b.positions[i + 1] = b.positions[i + 1]! + .13 * Math.sin(x * 3.2) * lift;
  }
  const geo = new T.BufferGeometry();
  geo.name = "willow-card-canopy";
  geo.setAttribute("position", new T.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(b.normals, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(b.uvs, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(b.colors, 3));
  geo.setAttribute("aSway", new T.Float32BufferAttribute(b.sways, 2));
  geo.setIndex(b.indices);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

const BLOSSOM_CENTER = new T.Vector3(0, 1.38, 0);

/**
 * Build a true 360° 3D Beatrix Potter spring apple blossom canopy using curved,
 * alpha-tested painted blossom-cluster cards with dome-transferred normals.
 * Cradles `kit.appleTrunk` (whose branches spread around y = 0.85..1.45).
 */
export function buildAppleBlossomCardCanopyGeometry(): T.BufferGeometry {
  const random = seeded(2047);
  const b: CardBuilder = {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    sways: [],
    indices: [],
  };

  const emitBlossomCluster = (
    cx: number,
    cy: number,
    cz: number,
    size: number,
    shade: number,
    quad: 0 | 1 | 2 | 3,
    tiltBias = 0.35,
  ) => {
    const origin = new T.Vector3(cx, cy, cz);
    const out = origin.clone().sub(BLOSSOM_CENTER);
    if (out.lengthSq() < 0.01) out.set(0.15, 1, 0.1);
    out.normalize();

    const yaw = Math.atan2(out.x, out.z) + (random() - 0.5) * 0.6;
    tmpFwd.set(Math.sin(yaw), tiltBias + (random() - 0.5) * 0.25, Math.cos(yaw)).normalize();
    tmpRight.crossVectors(T.Object3D.DEFAULT_UP, tmpFwd);
    if (tmpRight.lengthSq() < 1e-4) tmpRight.set(1, 0, 0);
    tmpRight.normalize();
    tmpUp.crossVectors(tmpFwd, tmpRight).normalize();

    const phase = cx * 1.9 + cz * 1.7 + random() * 3.0;
    pushCurvedCard(
      b,
      origin,
      tmpRight,
      tmpUp,
      tmpFwd,
      size * (1.02 + random() * 0.16),
      size * (0.94 + random() * 0.16),
      size * 0.14,
      size * 0.08,
      2,
      2,
      quad,
      0.06,
      0.24,
      phase,
      shade,
      false,
    );

    // Crossed companion blossom spray so every 360° angle reads full & airy
    const crossYaw = yaw + Math.PI * (0.44 + (random() - 0.5) * 0.14);
    tmpFwd
      .set(Math.sin(crossYaw), 0.56 + (random() - 0.5) * 0.24, Math.cos(crossYaw))
      .normalize();
    tmpRight.crossVectors(T.Object3D.DEFAULT_UP, tmpFwd).normalize();
    tmpUp.crossVectors(tmpFwd, tmpRight).normalize();

    pushCurvedCard(
      b,
      origin.clone().add(new T.Vector3(0, 0.04, 0)),
      tmpRight,
      tmpUp,
      tmpFwd,
      size * 0.9,
      size * 0.84,
      size * 0.12,
      size * 0.06,
      2,
      2,
      ((quad + 1) % 4) as 0 | 1 | 2 | 3,
      0.05,
      0.22,
      phase + 1.2,
      Math.min(1, shade + 0.08),
      false,
    );
  };

  // Crown top blossoms (airy rounded Beatrix Potter spring orchard silhouette)
  const topPts: [number, number, number, number, number][] = [
    [0.0, 1.82, 0.02, 0.82, 0.0],
    [-0.28, 1.76, 0.16, 0.72, 0.02],
    [0.28, 1.72, -0.14, 0.7, 0.06],
  ];
  for (let i = 0; i < topPts.length; i++) {
    const [cx, cy, cz, size, shade] = topPts[i]!;
    emitBlossomCluster(cx, cy, cz, size, shade, (i % 2) as 0 | 1, 0.52);
  }

  // Mid-canopy ring of 9 blossom sprays around the branching boughs
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * tau + (random() - 0.5) * 0.28;
    const rad = 0.44 + random() * 0.28;
    const cy = 1.32 + random() * 0.34;
    const size = 0.68 + random() * 0.22;
    emitBlossomCluster(
      Math.cos(a) * rad,
      cy,
      Math.sin(a) * rad,
      size,
      0.04 + (i % 3) * 0.08,
      (i % 4) as 0 | 1 | 2 | 3,
      0.28,
    );
  }

  // Inner leafy blossom clusters cradling the fork so branches feel naturally nested
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * tau + 0.4;
    const rad = 0.22 + random() * 0.16;
    emitBlossomCluster(
      Math.cos(a) * rad,
      1.16 + random() * 0.18,
      Math.sin(a) * rad,
      0.62 + random() * 0.14,
      0.34,
      3,
      0.08,
    );
  }

  // Re-center normals around BLOSSOM_CENTER instead of CANOPY_CENTER
  for (let i = 0; i < b.positions.length; i += 3) {
    tmpNorm.set(
      b.positions[i]! - BLOSSOM_CENTER.x,
      (b.positions[i + 1]! - BLOSSOM_CENTER.y) * 0.92 + 0.38,
      b.positions[i + 2]! - BLOSSOM_CENTER.z,
    );
    if (tmpNorm.lengthSq() > 1e-5) tmpNorm.normalize();
    else tmpNorm.set(0, 1, 0);
    b.normals[i] = tmpNorm.x;
    b.normals[i + 1] = tmpNorm.y;
    b.normals[i + 2] = tmpNorm.z;
  }

  const geo = new T.BufferGeometry();
  geo.name = "apple-blossom-card-canopy";
  geo.setAttribute("position", new T.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(b.normals, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(b.uvs, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(b.colors, 3));
  geo.setAttribute("aSway", new T.Float32BufferAttribute(b.sways, 2));
  geo.setIndex(b.indices);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Build a 360° ring of painted Beatrix Potter trailing English ivy garlands
 * and dangling sepia tree roots draping down the floating island's cliff face
 * (tucked cleanly below the meadow lip and skipping waterfall mouths).
 */
export function buildIslandRimOverhangGeometry(
  samples: readonly IslandRimSample[],
  seed: number,
): T.BufferGeometry {
  const random = seeded(seed + 7717);
  const b: CardBuilder = {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    sways: [],
    indices: [],
  };

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    if (s.nearWaterfall) continue;
    const outX = Math.cos(s.angle);
    const outZ = Math.sin(s.angle);
    const tanX = -outZ;
    const tanZ = outX;

    // Start each vine within the turf, then bow out over the rock face.
    // 1. Trailing English ivy vines draping down the ochre cliff face (~every 3rd rim segment)
    if (i % 3 === 1) {
      const ivyDrop = 1.15 + random() * 0.85;
      const ivyW = 0.88 + random() * 0.34;
      tmpFwd.set(outX, -0.08, outZ).normalize();
      tmpRight.set(tanX, 0, tanZ).normalize();
      tmpUp.set(0, 1, 0);

      pushCurvedCard(
        b,
        new T.Vector3(s.x - outX * 0.21, s.y + 0.02, s.z - outZ * 0.21),
        tmpRight,
        tmpUp,
        tmpFwd,
        ivyW,
        ivyDrop,
        0.66,
        0.05,
        2,
        3,
        2,
        0.03,
        0.65,
        s.angle * 2.4 + random() * 2.5,
        0.14,
        true,
      );
    }

    // 2. Dangling sepia tree roots & moss wisps tucked under the cliff overhang (~every 4th segment)
    if (i % 4 === 2) {
      const rootDrop = 1.05 + random() * 0.72;
      const rootW = 0.84 + random() * 0.32;
      tmpFwd.set(outX, -0.14, outZ).normalize();
      tmpRight.set(tanX, 0, tanZ).normalize();
      tmpUp.set(0, 1, 0);

      pushCurvedCard(
        b,
        new T.Vector3(s.x - outX * 0.18, s.y - 0.36, s.z - outZ * 0.18),
        tmpRight,
        tmpUp,
        tmpFwd,
        rootW,
        rootDrop,
        0.08,
        0.04,
        2,
        3,
        3,
        0.02,
        0.44,
        s.angle * 1.9 + random() * 2.5,
        0.28,
        true,
      );
    }
  }

  // Smooth outward-upward rim normals so grass lips & ivy blend seamlessly into the meadow light
  for (let i = 0; i < b.positions.length; i += 3) {
    const px = b.positions[i]!;
    const py = b.positions[i + 1]!;
    const pz = b.positions[i + 2]!;
    tmpNorm.set(px * 0.12, 0.75 + T.MathUtils.clamp((py + 1.5) * 0.18, 0, 0.35), pz * 0.12);
    tmpNorm.normalize();
    b.normals[i] = tmpNorm.x;
    b.normals[i + 1] = tmpNorm.y;
    b.normals[i + 2] = tmpNorm.z;
  }

  const geo = new T.BufferGeometry();
  geo.name = "island-rim-overhang-cards";
  geo.setAttribute("position", new T.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(b.normals, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(b.uvs, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(b.colors, 3));
  geo.setAttribute("aSway", new T.Float32BufferAttribute(b.sways, 2));
  geo.setIndex(b.indices);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

const willowCardVertex = /* glsl */ `
attribute vec2 aSway;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vColor;
varying vec3 vWorldPos;

uniform float uTime;
uniform float uGust;

void main() {
  vUv = uv;
  vColor = color;
  vec3 pos = position;

  // Soft per-frond weeping breeze (anchored at top, flowing smoothly toward hanging tips)
  float w = aSway.x;
  float ph = aSway.y;
  float wave =
    sin(uTime * 1.35 + ph) * 0.055 +
    sin(uTime * 2.45 + ph * 1.7 + pos.y * 1.6) * 0.024 +
    uGust * 0.095;
  pos.x += wave * w;
  pos.z += (cos(uTime * 1.05 + ph * 1.3) * 0.038 + uGust * 0.045) * w;
  pos.y += abs(wave) * 0.022 * w;

  mat4 instModel = modelMatrix;
  #ifdef USE_INSTANCING
    instModel = modelMatrix * instanceMatrix;
  #endif
  vec4 wp = instModel * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(instModel) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const willowCardFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uDusk;

varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vColor;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

void main() {
  vec4 tex = texture2D(uMap, vUv);
  if (tex.a < 0.34) discard;

  // Smooth dome-normal lighting (identical warm-cream sun + cool lavender shadow as village watercolor)
  vec3 n = normalize(vNormalW);
  vec3 sunDir = normalize(vec3(0.42, 0.82, 0.38));
  float ndl = dot(n, sunDir) * 0.5 + 0.5;
  float softLit = smoothstep(0.12, 0.92, ndl);

  vec3 dayLight = mix(vec3(0.84, 0.88, 0.82), vec3(1.06, 1.04, 0.95), softLit);
  vec3 duskLight = mix(vec3(0.46, 0.50, 0.68), vec3(0.76, 0.72, 0.84), softLit);
  vec3 light = mix(dayLight, duskLight, uDusk);

  // Subtle cold-press cotton watercolor paper tooth
  float grain = (hash21(floor(gl_FragCoord.xy * 0.45)) - 0.5) * 0.032;

  vec3 col = tex.rgb * vColor * light + grain;
  // Soft atmospheric veil to sit seamlessly on the watercolor meadow
  vec3 skyTint = mix(vec3(0.95, 0.94, 0.92), vec3(0.42, 0.45, 0.64), uDusk);
  col = mix(col, skyTint, 0.045);

  gl_FragColor = vec4(col, 1.0);
}
`;

export interface WillowCardMaterialHandle {
  material: T.ShaderMaterial;
  depthMaterial: T.MeshDepthMaterial;
  dispose: () => void;
}

/**
 * Create the alpha-tested watercolor foliage ShaderMaterial and matching
 * alpha-tested depth material (for dappled leafy shadows).
 */
export function createWillowCardMaterial(
  texture: T.Texture,
  dusk: boolean,
): WillowCardMaterialHandle {
  const material = new T.ShaderMaterial({
    vertexShader: willowCardVertex,
    fragmentShader: willowCardFragment,
    uniforms: {
      uMap: { value: texture },
      uDusk: { value: dusk ? 1 : 0 },
      uTime: { value: 0 },
      uGust: { value: 0 },
    },
    vertexColors: true,
    side: T.DoubleSide,
  });

  const depthMaterial = new T.MeshDepthMaterial({
    depthPacking: T.RGBADepthPacking,
    map: texture,
    alphaTest: 0.42,
    side: T.DoubleSide,
  });

  return {
    material,
    depthMaterial,
    dispose() {
      material.dispose();
      depthMaterial.dispose();
    },
  };
}

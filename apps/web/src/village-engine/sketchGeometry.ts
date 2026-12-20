/**
 * Build-time hand-drawn geometry toolkit for the procedural watercolor
 * storybook village.
 *
 * Every primitive is warped once at construction time (never per frame) with a
 * deterministic lattice value noise, so repeated builds from the same seed are
 * byte-for-byte identical. All functions return ordinary `THREE.BufferGeometry`
 * / `THREE.LineSegments` instances that callers own and dispose normally.
 */

import * as THREE from "three";

export interface WobbleOptions {
  amplitude?: number;
  frequency?: number;
  seed?: number;
  lockBottom?: boolean;
  yWeight?: number;
}

export interface SketchBoxOptions extends WobbleOptions {
  widthSegments?: number;
  heightSegments?: number;
  depthSegments?: number;
  batter?: number;
  belly?: number;
}

export interface SketchRoofOptions extends WobbleOptions {
  sag?: number;
  eavesFlare?: number;
}

export interface InkEdgesOptions {
  thresholdAngle?: number;
  wobble?: number;
  seed?: number;
  color?: number;
  opacity?: number;
  maxSegmentLength?: number;
}

const DEFAULT_WOBBLE: Required<WobbleOptions> = {
  amplitude: 0.02,
  frequency: 3,
  seed: 1,
  lockBottom: false,
  yWeight: 1,
};

function resolveWobbleOptions(
  opts: WobbleOptions | undefined,
  defaults: Required<WobbleOptions>
): WobbleOptions {
  return {
    amplitude: opts?.amplitude ?? defaults.amplitude,
    frequency: opts?.frequency ?? defaults.frequency,
    seed: opts?.seed ?? defaults.seed,
    lockBottom: opts?.lockBottom ?? defaults.lockBottom,
    yWeight: opts?.yWeight ?? defaults.yWeight,
  };
}

/** Integer lattice hash mapped to [0, 1). */
function hashLattice(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d);
  h ^= Math.imul(iy | 0, 0x165667b1);
  h ^= Math.imul(iz | 0, 0x9e3779b1);
  h ^= Math.imul(seed | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth 3D value noise in [-1, 1). */
function valueNoise3D(
  x: number,
  y: number,
  z: number,
  seed: number
): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);

  const c000 = hashLattice(ix, iy, iz, seed);
  const c100 = hashLattice(ix + 1, iy, iz, seed);
  const c010 = hashLattice(ix, iy + 1, iz, seed);
  const c110 = hashLattice(ix + 1, iy + 1, iz, seed);
  const c001 = hashLattice(ix, iy, iz + 1, seed);
  const c101 = hashLattice(ix + 1, iy, iz + 1, seed);
  const c011 = hashLattice(ix, iy + 1, iz + 1, seed);
  const c111 = hashLattice(ix + 1, iy + 1, iz + 1, seed);

  const x00 = lerp(c000, c100, u);
  const x10 = lerp(c010, c110, u);
  const x01 = lerp(c001, c101, u);
  const x11 = lerp(c011, c111, u);
  const y0 = lerp(x00, x10, v);
  const y1 = lerp(x01, x11, v);
  return lerp(y0, y1, w) * 2 - 1;
}

function getPositionAttribute(geo: THREE.BufferGeometry): THREE.BufferAttribute {
  const attr = geo.getAttribute("position");
  if (!attr) {
    throw new Error("Sketch geometry requires a position attribute.");
  }
  return attr as THREE.BufferAttribute;
}

/**
 * Deterministically warps every vertex of `geo` with smooth 3D value noise and
 * recomputes normals + bounds. When `lockBottom` is set, vertices at the lowest
 * Y (within 0.002) keep their exact Y and receive only a small fraction of the
 * horizontal displacement so foundations sit cleanly on the ground.
 */
export function wobbleGeometry<T extends THREE.BufferGeometry>(
  geo: T,
  opts?: WobbleOptions
): T {
  const amplitude = opts?.amplitude ?? DEFAULT_WOBBLE.amplitude;
  const frequency = opts?.frequency ?? DEFAULT_WOBBLE.frequency;
  const seed = opts?.seed ?? DEFAULT_WOBBLE.seed;
  const lockBottom = opts?.lockBottom ?? DEFAULT_WOBBLE.lockBottom;
  const yWeight = opts?.yWeight ?? DEFAULT_WOBBLE.yWeight;

  const position = getPositionAttribute(geo);
  const count = position.count;

  let minY = Number.POSITIVE_INFINITY;
  if (lockBottom) {
    for (let i = 0; i < count; i += 1) {
      const y = position.getY(i);
      if (y < minY) minY = y;
    }
  }

  for (let i = 0; i < count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);

    const grounded = lockBottom && y <= minY + 0.002;
    const xzScale = grounded ? 0.25 : 1;

    const dx =
      valueNoise3D(
        x * frequency + 1.7,
        y * frequency + 9.2,
        z * frequency - 3.4,
        seed + 11
      ) *
      amplitude *
      xzScale;
    const dy = grounded
      ? 0
      : valueNoise3D(
          x * frequency - 4.1,
          y * frequency + 2.6,
          z * frequency + 7.8,
          seed + 37
        ) *
        amplitude *
        yWeight;
    const dz =
      valueNoise3D(
        x * frequency + 6.3,
        y * frequency - 8.5,
        z * frequency + 1.1,
        seed + 73
      ) *
      amplitude *
      xzScale;

    position.setXYZ(i, x + dx, y + dy, z + dz);
  }

  position.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Subdivided box with optional stone-foundation `batter` (base wider than top)
 * and `belly` (gentle outward bow at mid-height), warped by `wobbleGeometry`.
 */
export function createSketchBox(
  w: number,
  h: number,
  d: number,
  opts?: SketchBoxOptions
): THREE.BufferGeometry {
  const widthSegments = opts?.widthSegments ?? 4;
  const heightSegments = opts?.heightSegments ?? 4;
  const depthSegments = opts?.depthSegments ?? 4;
  const batter = opts?.batter ?? 0;
  const belly = opts?.belly ?? 0;

  const geo = new THREE.BoxGeometry(
    w,
    h,
    d,
    widthSegments,
    heightSegments,
    depthSegments
  );

  if (batter !== 0 || belly !== 0) {
    const position = getPositionAttribute(geo);
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const t = h !== 0 ? Math.min(1, Math.max(0, (y + h / 2) / h)) : 0;
      const batterScale = 1 + batter * (0.5 - t);
      const bellyScale = 1 + belly * Math.sin(Math.PI * t);
      const scale = batterScale * bellyScale;
      position.setXYZ(i, x * scale, y, z * scale);
    }
    position.needsUpdate = true;
  }

  return wobbleGeometry(
    geo,
    resolveWobbleOptions(opts, {
      amplitude: 0.022,
      frequency: 3.2,
      seed: 1,
      lockBottom: true,
      yWeight: 1,
    })
  );
}

/**
 * Subdivided gable roof centered at the origin.
 *
 * Orientation: the ridge runs along X and the gable ends sit on -X / +X. The
 * eaves run along Z at -Z / +Z. Nominal base is `y = -h/2`, ridge is
 * `y = +h/2`; the ridge has 6 segments along X and each slope has 4 segments
 * from eave to ridge. `sag` drops the middle of the ridge in a gentle catenary,
 * and `eavesFlare` kicks the bottom eaves slightly outward and upward.
 */
export function createSketchRoof(
  w: number,
  h: number,
  d: number,
  opts?: SketchRoofOptions
): THREE.BufferGeometry {
  const sag = opts?.sag ?? 0.045;
  const eavesFlare = opts?.eavesFlare ?? 0.04;

  const ridgeSegments = 6;
  const slopeSegments = 4;
  const halfW = w / 2;
  const halfD = d / 2;
  const halfH = h / 2;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pointAt = (side: 1 | -1, ix: number, j: number): THREE.Vector3 => {
    const u = (ix / ridgeSegments) * 2 - 1;
    const t = j / slopeSegments;
    const across = 1 - u * u;

    const x = u * halfW;
    let y = -halfH + t * h;
    let z = side * halfD * (1 - t);

    y -= sag * across * t;

    const flareWeight = (1 - t) * (1 - t);
    z += side * eavesFlare * flareWeight;
    y += eavesFlare * 0.35 * flareWeight;

    return new THREE.Vector3(x, y, z);
  };

  const stride = slopeSegments + 1;

  // Slopes: +Z then -Z, each sharing vertices internally for smooth normals.
  for (const side of [1, -1] as const) {
    const base = positions.length / 3;
    for (let ix = 0; ix <= ridgeSegments; ix += 1) {
      for (let j = 0; j <= slopeSegments; j += 1) {
        const p = pointAt(side, ix, j);
        positions.push(p.x, p.y, p.z);
        // Tiled roof UVs: u spans the ridge length, v climbs eave -> ridge so
        // shingle rows stay crisp and right-side-up on both slopes.
        uvs.push(
          (ix / ridgeSegments) * 2.2,
          (j / slopeSegments) * 1.8
        );
      }
    }

    for (let ix = 0; ix < ridgeSegments; ix += 1) {
      for (let j = 0; j < slopeSegments; j += 1) {
        const a = base + ix * stride + j;
        const b = base + (ix + 1) * stride + j;
        const c = base + ix * stride + j + 1;
        const dIdx = base + (ix + 1) * stride + j + 1;
        if (side === 1) {
          indices.push(a, b, c, b, dIdx, c);
        } else {
          indices.push(a, c, b, b, c, dIdx);
        }
      }
    }
  }

  // Flat gable end caps, duplicated vertices so they read as crisp triangles.
  for (const endIx of [0, ridgeSegments]) {
    const left = pointAt(-1, endIx, 0);
    const right = pointAt(1, endIx, 0);
    const ridge = pointAt(1, endIx, slopeSegments);
    const base = positions.length / 3;
    positions.push(left.x, left.y, left.z);
    positions.push(right.x, right.y, right.z);
    positions.push(ridge.x, ridge.y, ridge.z);
    for (const capPoint of [left, right, ridge]) {
      const uNorm = Math.min(
        1,
        Math.max(0, (capPoint.z + halfD) / Math.max(1e-5, 2 * halfD))
      );
      const vNorm = Math.min(
        1,
        Math.max(0, (capPoint.y + halfH) / Math.max(1e-5, h))
      );
      uvs.push(uNorm * 2.2, vNorm * 1.8);
    }
    if (endIx === ridgeSegments) {
      // +X end faces +X.
      indices.push(base, base + 2, base + 1);
    } else {
      // -X end faces -X.
      indices.push(base, base + 1, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setAttribute(
    "uv",
    new THREE.BufferAttribute(new Float32Array(uvs), 2)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals();

  return wobbleGeometry(
    geo,
    resolveWobbleOptions(opts, {
      amplitude: 0.024,
      frequency: 4,
      seed: 1,
      lockBottom: false,
      yWeight: 1,
    })
  );
}

/**
 * Subdivided cylinder warped with `wobbleGeometry`, plus a subtle deterministic
 * lean toward the top so posts, chimneys and tree trunks feel hand-cut.
 */
export function createSketchCylinder(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  radialSegments = 12,
  heightSegments = 5,
  opts?: WobbleOptions
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(
    radiusTop,
    radiusBottom,
    height,
    radialSegments,
    heightSegments
  );

  const seed = opts?.seed ?? 1;
  const lean = Math.max(height, 0) * 0.025;
  const leanX = valueNoise3D(1.31, 2.47, 0.93, seed + 151) * lean;
  const leanZ = valueNoise3D(4.07, 0.61, 3.19, seed + 193) * lean;

  if (height !== 0) {
    const position = getPositionAttribute(geo);
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const t = (y + height / 2) / height;
      const bend = t * t;
      position.setXYZ(
        i,
        x + leanX * bend,
        y,
        z + leanZ * bend
      );
    }
    position.needsUpdate = true;
  }

  return wobbleGeometry(
    geo,
    resolveWobbleOptions(opts, {
      amplitude: 0.018,
      frequency: 3,
      seed: 1,
      lockBottom: false,
      yWeight: 1,
    })
  );
}

/**
 * Subdivided plank (4 x 1 x 2 segments) with a gentle midpoint bow along its
 * width and edge wobble, for docks, fences and timber beams.
 */
export function createSketchPlank(
  w: number,
  h: number,
  d: number,
  seed = 1
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, 4, 1, 2);
  const position = getPositionAttribute(geo);
  const halfW = w / 2;
  const bow = 0.016;

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const u = halfW !== 0 ? x / halfW : 0;
    const bowWeight = Math.max(0, 1 - u * u);
    position.setXYZ(i, x, y + bow * bowWeight, z);
  }
  position.needsUpdate = true;

  return wobbleGeometry(
    geo,
    resolveWobbleOptions(undefined, {
      amplitude: 0.012,
      frequency: 4.5,
      seed,
      lockBottom: false,
      yWeight: 1,
    })
  );
}

/**
 * Extracts crease edges from `geo` via `EdgesGeometry`, subdivides edges longer
 * than `maxSegmentLength`, and nudges intermediate vertices with deterministic
 * noise so silhouettes and crease lines read like dip-pen ink.
 */
export function createInkEdges(
  geo: THREE.BufferGeometry,
  opts?: InkEdgesOptions
): THREE.LineSegments {
  const thresholdAngle = opts?.thresholdAngle ?? 22;
  const wobble = opts?.wobble ?? 0.012;
  const seed = opts?.seed ?? 1;
  const color = opts?.color ?? 0x2c221b;
  const opacity = opts?.opacity ?? 0.62;
  const maxSegmentLength = opts?.maxSegmentLength ?? 0.18;

  const edges = new THREE.EdgesGeometry(geo, thresholdAngle);
  const source = getPositionAttribute(edges);
  const out: number[] = [];
  const noiseFrequency = 5.5;

  for (let i = 0; i < source.count; i += 2) {
    const ax = source.getX(i);
    const ay = source.getY(i);
    const az = source.getZ(i);
    const bx = source.getX(i + 1);
    const by = source.getY(i + 1);
    const bz = source.getZ(i + 1);

    const length = Math.hypot(bx - ax, by - ay, bz - az);
    const steps =
      maxSegmentLength > 0 && length > maxSegmentLength
        ? Math.ceil(length / maxSegmentLength)
        : 1;

    let prevX = ax;
    let prevY = ay;
    let prevZ = az;

    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      let cx = ax + (bx - ax) * t;
      let cy = ay + (by - ay) * t;
      let cz = az + (bz - az) * t;

      if (step < steps && wobble !== 0) {
        cx +=
          valueNoise3D(
            cx * noiseFrequency + 2.3,
            cy * noiseFrequency - 6.1,
            cz * noiseFrequency + 4.7,
            seed + 211
          ) * wobble;
        cy +=
          valueNoise3D(
            cx * noiseFrequency - 7.9,
            cy * noiseFrequency + 1.5,
            cz * noiseFrequency - 3.3,
            seed + 227
          ) * wobble;
        cz +=
          valueNoise3D(
            cx * noiseFrequency + 5.1,
            cy * noiseFrequency + 8.4,
            cz * noiseFrequency + 0.9,
            seed + 241
          ) * wobble;
      }

      out.push(prevX, prevY, prevZ, cx, cy, cz);
      prevX = cx;
      prevY = cy;
      prevZ = cz;
    }
  }

  edges.dispose();

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(out), 3)
  );
  outGeo.computeBoundingSphere();

  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
  });

  return new THREE.LineSegments(outGeo, material);
}

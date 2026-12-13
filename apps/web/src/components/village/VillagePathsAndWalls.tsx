import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  VILLAGE_CARDINAL_BITS,
  VILLAGE_PATH_BITS,
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  tileKey,
  type DerivedVillageFeatures,
  type VillageBridgeFeature,
  type VillageGateFeature,
  type VillageLanternFeature,
  type VillageTimeOfDay,
  type VillageWorld,
} from "@blocks/core";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import {
  applyStorybookWatercolor,
  getVillageTexture,
} from "@/components/village/storybookShader";
import type { VillageField } from "@/components/village/villageField";

const NO_RAYCAST = () => null;

const LIMESTONE = "#dcc7a4";
const KEYSTONE = "#edd7ae";
const BRIDGE_STONE = "#c2c0a0";
const MOSS = "#6e7c50";
const IVY = "#5f7a45";
const WOOD = "#5c4330";
const OAK = "#3e2c22";
const IRON = "#38312c";
const BRASS = "#c9924a";
const COLLAR_STONE = "#b7a892";
const PLINTH = "#5e6844";
const BULB = "#ffbe5c";
const BULB_EMISSIVE = "#ff9d3c";
const RIVERBED_Y = -0.3;

/** Warm parchment-sandstone lanes so roads pop cleanly against the green meadow. */
const PATH_TONES = ["#e8dcc4", "#efe4ce", "#dfd1b6", "#e6d8be", "#f2e8d4", "#d9cab0"] as const;
const PEBBLE_TONES = ["#d4c5ab", "#e2d5be", "#c4b59b", "#ece1cc", "#b8a990"] as const;
const STONE_TONES = ["#efe2c8", "#e4d4b4", "#dac8a6", "#f5ebd6", "#e8d8ba", "#d6c4a0"] as const;
const PLINTH_TONES = ["#7a6c58", "#6b7852", "#86765e", "#5b6e4e", "#766852"] as const;
const COPING_TONES = ["#f7eedc", "#efe0c2", "#fbf4e6", "#e8d6b6"] as const;

const STORY_STONE = {
  inkRimStrength: 0.32,
  pigmentPooling: 0.28,
  warmCoolShift: 0.24,
  grainStrength: 0.22,
} as const;

const PAD_RADIUS = 0.26;
const PLAZA_RADIUS = 0.4;
const PAD_HEIGHT = 0.032;
const BAR_WIDTH = 0.28;
const BAR_THICK = 0.028;
const PAD_SINK = 0.01;
const PATH_TOP = PAD_HEIGHT - PAD_SINK;

const WALL_HEIGHT = 0.56;
const WALL_THICK = 0.26;
const POST_SIZE = 0.34;
const POST_HEIGHT = 0.64;
const CELL_HALF = 0.5;
const POST_HALF = POST_SIZE / 2;

const CARDINALS = [
  { bit: VILLAGE_CARDINAL_BITS.N, dx: 0, dz: -1 },
  { bit: VILLAGE_CARDINAL_BITS.E, dx: 1, dz: 0 },
  { bit: VILLAGE_CARDINAL_BITS.S, dx: 0, dz: 1 },
  { bit: VILLAGE_CARDINAL_BITS.W, dx: -1, dz: 0 },
] as const;

const PATH_LINKS = [
  ...CARDINALS.map((dir) => ({ ...dir, diagonal: false })),
  { bit: VILLAGE_PATH_BITS.NE, dx: 1, dz: -1, diagonal: true },
  { bit: VILLAGE_PATH_BITS.SE, dx: 1, dz: 1, diagonal: true },
  { bit: VILLAGE_PATH_BITS.SW, dx: -1, dz: 1, diagonal: true },
  { bit: VILLAGE_PATH_BITS.NW, dx: -1, dz: -1, diagonal: true },
] as const;

interface SolidItem {
  px: number;
  py: number;
  pz: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
  hex: string;
  colorId?: string;
}

interface ArchSegment {
  x: number;
  y: number;
  length: number;
  angle: number;
  upX: number;
  upY: number;
}

const dummy = new THREE.Object3D();
const euler = new THREE.Euler();
const tempColor = new THREE.Color();
const barYAxis = new THREE.Vector3();
const barXAxis = new THREE.Vector3();
const barZAxis = new THREE.Vector3();
const barBasis = new THREE.Matrix4();
const barQuat = new THREE.Quaternion();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

const cardinalDegree = (mask: number): number =>
  (mask & VILLAGE_CARDINAL_BITS.N ? 1 : 0) +
  (mask & VILLAGE_CARDINAL_BITS.E ? 1 : 0) +
  (mask & VILLAGE_CARDINAL_BITS.S ? 1 : 0) +
  (mask & VILLAGE_CARDINAL_BITS.W ? 1 : 0);

const ownsFullLink = (
  gx: number,
  gz: number,
  nx: number,
  nz: number
): boolean => gx < nx || (gx === nx && gz < nz);

const archSegments = (
  span: number,
  endY: number,
  rise: number,
  segments: number,
  overlap = 1.18
): ArchSegment[] => {
  const point = (t: number) => ({
    x: (t - 0.5) * span,
    y: endY + Math.sin(t * Math.PI) * rise,
  });
  const out: ArchSegment[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a = point(i / segments);
    const b = point((i + 1) / segments);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    out.push({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      length: chord * overlap,
      angle,
      upX: -Math.sin(angle),
      upY: Math.cos(angle),
    });
  }
  return out;
};

const placeBox = (
  parts: THREE.BufferGeometry[],
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  rotZ = 0
) => {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  if (rotZ !== 0) geometry.rotateZ(rotZ);
  geometry.translate(x, y, z);
  parts.push(geometry);
};

const mergeParts = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const merged = parts.length > 0 ? mergeGeometries(parts, false) : null;
  for (const part of parts) {
    if (part !== merged) part.dispose();
  }
  return merged ?? new THREE.BoxGeometry(0.4, 0.2, 0.4);
};

const bridgeProfile = (deckY: number) => {
  const deckT = 0.1;
  const endTop = deckY + PATH_TOP;
  const centerTop = deckY + 0.16;
  const endLine = endTop - deckT / 2;
  const centerLine = centerTop - deckT / 2;
  return {
    deckT,
    deckW: 0.76,
    span: 1.28,
    endLine,
    centerLine,
    rise: centerLine - endLine,
    keystoneY: centerLine - 0.01,
  };
};

const archSurfaceY = (
  profile: ReturnType<typeof bridgeProfile>,
  x: number
): number => {
  const t = x / profile.span + 0.5;
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  return (
    profile.endLine +
    Math.sin(clamped * Math.PI) * profile.rise +
    profile.deckT / 2
  );
};

const createBridgeGeometry = (
  deckY: number
): { stone: THREE.BufferGeometry; moss: THREE.BufferGeometry } => {
  const profile = bridgeProfile(deckY);
  const stone: THREE.BufferGeometry[] = [];
  const moss: THREE.BufferGeometry[] = [];
  const segments = archSegments(profile.span, profile.endLine, profile.rise, 9);
  const railH = 0.2;
  const railT = 0.09;
  const parapetLift = profile.deckT / 2 + railH / 2;
  const railZ = profile.deckW / 2 - 0.02;

  for (const seg of segments) {
    placeBox(
      stone,
      seg.length,
      profile.deckT,
      profile.deckW,
      seg.x,
      seg.y,
      0,
      seg.angle
    );
    // Voussoir course tucked under the deck so the arch reads as cut stones.
    placeBox(
      stone,
      seg.length * 0.92,
      0.085,
      profile.deckW * 0.72,
      seg.x - seg.upX * 0.075,
      seg.y - seg.upY * 0.075,
      0,
      seg.angle
    );
    for (const side of [-1, 1]) {
      placeBox(
        stone,
        seg.length,
        railH,
        railT,
        seg.x + seg.upX * parapetLift,
        seg.y + seg.upY * parapetLift,
        side * railZ,
        seg.angle
      );
      const capLift = parapetLift + railH / 2 + 0.02;
      placeBox(
        stone,
        seg.length,
        0.046,
        railT + 0.04,
        seg.x + seg.upX * capLift,
        seg.y + seg.upY * capLift,
        side * railZ,
        seg.angle
      );
      if (seg.y < profile.endLine + profile.rise * 0.72) {
        placeBox(
          moss,
          seg.length * 0.7,
          0.034,
          0.07,
          seg.x - seg.upX * 0.12,
          seg.y - seg.upY * 0.12,
          side * (profile.deckW / 2 + 0.012),
          seg.angle
        );
      }
    }
  }

  const pierX = profile.span / 2 - 0.2;
  const pierTop = archSurfaceY(profile, pierX) - 0.02;
  const pierHeight = Math.max(0.24, pierTop - RIVERBED_Y);
  const pierY = RIVERBED_Y + pierHeight / 2;
  for (const side of [-1, 1]) {
    placeBox(stone, 0.44, pierHeight, 1.02, side * pierX, pierY, 0);
    placeBox(stone, 0.6, 0.14, 1.2, side * pierX, RIVERBED_Y + 0.07, 0);
    placeBox(moss, 0.52, 0.05, 1.08, side * pierX, RIVERBED_Y + 0.17, 0);
  }

  return { stone: mergeParts(stone), moss: mergeParts(moss) };
};

const createGateGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  const pillarH = 1.04;
  placeBox(parts, 0.34, pillarH, 0.46, 0.5, pillarH / 2, 0);
  placeBox(parts, 0.34, pillarH, 0.46, -0.5, pillarH / 2, 0);

  const thickness = 0.26;
  const endLine = 0.58;
  const centerLine = 0.75 + thickness / 2;
  const segments = archSegments(0.92, endLine, centerLine - endLine, 7, 1.24);
  for (const seg of segments) {
    placeBox(parts, seg.length, thickness, 0.42, seg.x, seg.y, 0, seg.angle);
    placeBox(
      parts,
      seg.length,
      0.07,
      0.5,
      seg.x + seg.upX * 0.13,
      seg.y + seg.upY * 0.13,
      0,
      seg.angle
    );
  }

  const slope = (x0: number, y0: number, x1: number, y1: number) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const length = Math.hypot(dx, dy) * 1.18;
    const angle = Math.atan2(dy, dx);
    placeBox(parts, length, 0.22, 0.54, (x0 + x1) / 2, (y0 + y1) / 2, 0, angle);
  };
  slope(-0.7, 1.02, 0, 1.14);
  slope(0.7, 1.02, 0, 1.14);
  placeBox(parts, 0.22, 0.16, 0.56, 0, 1.12, 0);
  // Lintel mass above the opening so the arch, piers, and cap read as one stone.
  placeBox(parts, 0.78, 0.22, 0.4, 0, 0.98, 0);
  return mergeParts(parts);
};

const translatePart = (
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number
) => {
  geometry.translate(x, y, z);
  return geometry;
};

interface LanternAssembly {
  collar: THREE.BufferGeometry | null;
  post: THREE.BufferGeometry | null;
  bracket: THREE.BufferGeometry;
  housing: THREE.BufferGeometry;
  bulb: readonly [number, number, number];
}

const disposeAssembly = (assembly: LanternAssembly) => {
  assembly.collar?.dispose();
  assembly.post?.dispose();
  assembly.bracket.dispose();
  assembly.housing.dispose();
};

const placeRod = (
  parts: THREE.BufferGeometry[],
  radius: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
) => {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-4) return;
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 5);
  geometry.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(dx / length, dy / length, dz / length)
    )
  );
  geometry.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  parts.push(geometry);
};

const placeCurve = (
  parts: THREE.BufferGeometry[],
  radius: number,
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  p2: readonly [number, number, number],
  steps: number
) => {
  const at = (t: number): [number, number, number] => {
    const u = 1 - t;
    return [
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
      u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2],
    ];
  };
  let prev = at(0);
  for (let i = 1; i <= steps; i += 1) {
    const next = at(i / steps);
    placeRod(parts, radius, prev[0], prev[1], prev[2], next[0], next[1], next[2]);
    prev = next;
  }
};

/** Warm-brass cage: ribs, brim, and a little pitched cap. Bulb sits in the middle. */
const addBrassHousing = (
  parts: THREE.BufferGeometry[],
  x: number,
  top: number,
  bottom: number
) => {
  const mid = (top + bottom) / 2;
  const height = top - bottom;
  const cage = 0.046;
  for (const cx of [-cage, cage]) {
    for (const cz of [-cage, cage]) {
      parts.push(
        translatePart(
          new THREE.CylinderGeometry(0.0065, 0.0065, height, 5),
          x + cx,
          mid,
          cz
        )
      );
    }
  }
  parts.push(
    translatePart(new THREE.CylinderGeometry(0.066, 0.058, 0.016, 8), x, top, 0)
  );
  parts.push(
    translatePart(new THREE.CylinderGeometry(0.05, 0.058, 0.014, 8), x, bottom, 0)
  );
  parts.push(
    translatePart(new THREE.CylinderGeometry(0.01, 0.068, 0.046, 8), x, top + 0.016, 0)
  );
  parts.push(
    translatePart(new THREE.SphereGeometry(0.012, 6, 5), x, top + 0.046, 0)
  );
};

/**
 * Timber-post hanging lantern. The old iron pole topped out near y=1.02;
 * the bracket arch peaks near y=0.81 (~0.79×) and the brass house hangs beside the post.
 */
const createTimberPostLantern = (): LanternAssembly => {
  const collarParts: THREE.BufferGeometry[] = [];
  collarParts.push(
    translatePart(new THREE.CylinderGeometry(0.102, 0.12, 0.028, 8), 0, 0.014, 0)
  );
  collarParts.push(
    translatePart(new THREE.CylinderGeometry(0.07, 0.086, 0.034, 8), 0, 0.042, 0)
  );

  const postParts: THREE.BufferGeometry[] = [];
  postParts.push(
    translatePart(new THREE.CylinderGeometry(0.02, 0.033, 0.62, 7), 0, 0.36, 0)
  );
  postParts.push(
    translatePart(new THREE.CylinderGeometry(0.028, 0.028, 0.022, 7), 0, 0.678, 0)
  );

  const bracketParts: THREE.BufferGeometry[] = [];
  bracketParts.push(
    translatePart(new THREE.CylinderGeometry(0.026, 0.03, 0.02, 7), 0, 0.668, 0)
  );
  const root: [number, number, number] = [0.02, 0.68, 0];
  const arch: [number, number, number] = [0.12, 0.93, 0];
  const hook: [number, number, number] = [0.2, 0.7, 0];
  placeCurve(bracketParts, 0.011, root, arch, hook, 7);
  placeCurve(bracketParts, 0.008, hook, [0.232, 0.66, 0], [0.198, 0.638, 0], 4);
  placeRod(bracketParts, 0.005, 0.2, 0.69, 0, 0.2, 0.575, 0);

  const housingParts: THREE.BufferGeometry[] = [];
  addBrassHousing(housingParts, 0.2, 0.565, 0.365);

  return {
    collar: mergeParts(collarParts),
    post: mergeParts(postParts),
    bracket: mergeParts(bracketParts),
    housing: mergeParts(housingParts),
    bulb: [0.2, 0.465, 0],
  };
};

const createHangingBrassLantern = (): LanternAssembly => {
  const bracketParts: THREE.BufferGeometry[] = [];
  bracketParts.push(
    translatePart(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 6), 0, -0.006, 0)
  );
  placeRod(bracketParts, 0.0055, 0, -0.01, 0, 0, -0.1, 0);

  const housingParts: THREE.BufferGeometry[] = [];
  addBrassHousing(housingParts, 0, -0.11, -0.31);

  return {
    collar: null,
    post: null,
    bracket: mergeParts(bracketParts),
    housing: mergeParts(housingParts),
    bulb: [0, -0.21, 0],
  };
};

/** Chamfered coping extruded along Y, sitting on local +Z so it caps a wall. */
const createChamferedCoping = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  placeBox(parts, 0.3, 1, 0.038, 0, 0, 0.019);
  placeBox(parts, 0.21, 1, 0.03, 0, 0, 0.049);
  placeBox(parts, 0.12, 1, 0.024, 0, 0, 0.074);
  return mergeParts(parts);
};

const GATE_HOOK_LIFT = 0.78;

const smooth01 = (t: number): number => {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
};

const unitHash = (gx: number, gz: number, salt: number): number => {
  let n =
    Math.imul(gx + 3, 374761393) ^
    Math.imul(gz + 11, 668265263) ^
    Math.imul(salt, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

const pickTone = (
  tones: readonly string[],
  gx: number,
  gz: number,
  salt: number
): string => tones[Math.floor(unitHash(gx, gz, salt) * tones.length)] ?? tones[0]!;

const terrainY = (
  field: VillageField | undefined,
  wx: number,
  wz: number,
  fallback: number
): number => (field ? field.sampleHeight(wx, wz) : fallback);

/** Sampled ground that refuses to dive into the riverbed beside a known land anchor. */
const anchoredY = (
  field: VillageField | undefined,
  wx: number,
  wz: number,
  fallback: number,
  anchorX: number,
  anchorZ: number
): number => {
  if (!field) return fallback;
  const y = field.sampleHeight(wx, wz);
  const shore = field.sampleWaterDistance(wx, wz);
  if (shore >= 0.22) return y;
  const anchor = field.sampleHeight(anchorX, anchorZ);
  if (shore <= 0) return anchor;
  return anchor + (y - anchor) * smooth01(shore / 0.22);
};

const spanAxis = (orientation: "ns" | "ew") =>
  orientation === "ew"
    ? [
        { dx: 1, dz: 0 },
        { dx: -1, dz: 0 },
      ]
    : [
        { dx: 0, dz: 1 },
        { dx: 0, dz: -1 },
      ];

const resolveDeckY = (
  bridge: VillageBridgeFeature,
  world: VillageWorld,
  field: VillageField | undefined
): number => {
  if (!field) return bridge.deckY;
  let best = bridge.deckY;
  let found = false;
  for (const step of spanAxis(bridge.orientation)) {
    const tile = getTileAt(world, bridge.gx + step.dx, bridge.gz + step.dz);
    if (tile.terrain === "water") continue;
    const [wx, wz] = gridToWorldXZ(
      bridge.gx + step.dx,
      bridge.gz + step.dz,
      world.width,
      world.height
    );
    const y = field.sampleHeight(wx, wz);
    if (!found || y > best) {
      best = y;
      found = true;
    }
  }
  return best;
};

interface SpanFrame {
  mx: number;
  my: number;
  mz: number;
  ux: number;
  uy: number;
  uz: number;
  dx: number;
  dy: number;
  dz: number;
  length: number;
}

const spanFrame = (
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number
): SpanFrame => {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const length = Math.hypot(dx, dy, dz);
  const inv = length > 1e-6 ? 1 / length : 0;
  const ax = dx * inv;
  const ay = dy * inv;
  const az = dz * inv;
  let ux = -ax * ay;
  let uy = 1 - ay * ay;
  let uz = -az * ay;
  const upLength = Math.hypot(ux, uy, uz);
  if (upLength > 1e-6) {
    ux /= upLength;
    uy /= upLength;
    uz /= upLength;
  } else {
    ux = 0;
    uy = 1;
    uz = 0;
  }
  return {
    mx: (x0 + x1) / 2,
    my: (y0 + y1) / 2,
    mz: (z0 + z1) / 2,
    ux,
    uy,
    uz,
    dx,
    dy,
    dz,
    length,
  };
};

const sampleSpan = (frame: SpanFrame, t: number) => ({
  x: frame.mx + frame.dx * (t - 0.5),
  y: frame.my + frame.dy * (t - 0.5),
  z: frame.mz + frame.dz * (t - 0.5),
});

/** Pitch a wall so its long axis follows the ground. Flat spans stay axis-aligned. */
const spanQuaternion = (
  along: "x" | "z",
  dx: number,
  dy: number,
  dz: number
): [number, number, number, number] | null => {
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-6 || Math.abs(dy) < 0.0008) return null;
  barYAxis.set(dx / length, dy / length, dz / length);
  barZAxis.set(0, 1, 0).addScaledVector(barYAxis, -barYAxis.y);
  if (barZAxis.lengthSq() < 1e-8) return null;
  barZAxis.normalize();
  if (along === "z") {
    barXAxis.crossVectors(barZAxis, barYAxis).normalize();
    barBasis.makeBasis(barXAxis, barZAxis, barYAxis);
  } else {
    barXAxis.crossVectors(barYAxis, barZAxis).normalize();
    barBasis.makeBasis(barYAxis, barZAxis, barXAxis);
  }
  barQuat.setFromRotationMatrix(barBasis);
  return [barQuat.x, barQuat.y, barQuat.z, barQuat.w];
};

const barQuaternion = (
  dx: number,
  dy: number,
  dz: number
): [number, number, number, number] => {
  barYAxis.set(dx, dy, dz);
  const length = barYAxis.length();
  if (length < 1e-6) return [0, 0, 0, 1];
  barYAxis.divideScalar(length);
  barZAxis.copy(WORLD_UP).addScaledVector(barYAxis, -WORLD_UP.dot(barYAxis));
  if (barZAxis.lengthSq() < 1e-8) barZAxis.set(0, 0, 1);
  else barZAxis.normalize();
  barXAxis.crossVectors(barYAxis, barZAxis).normalize();
  barBasis.makeBasis(barXAxis, barYAxis, barZAxis);
  barQuat.setFromRotationMatrix(barBasis);
  return [barQuat.x, barQuat.y, barQuat.z, barQuat.w];
};

function useFinishMaterial(
  color: string,
  finish: "stone" | null,
  roughness: number,
  metalness = 0.02,
  storyKey?: string
) {
  const map = useMemo(
    () => (finish ? getVillageTexture("stone", 1.5, 1.5) : null),
    [finish]
  );
  const material = useMemo(() => {
    const next = new THREE.MeshStandardMaterial({
      color,
      map: map ?? null,
      roughness,
      metalness,
    });
    if (storyKey) {
      applyStorybookWatercolor(next, { ...STORY_STONE, cacheKey: storyKey });
    }
    return next;
  }, [color, map, metalness, roughness, storyKey]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

function SolidInstances({
  geometry,
  material,
  items,
  name,
  castShadow = true,
  receiveShadow = true,
}: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  items: readonly SolidItem[];
  name: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    mesh.count = items.length;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      dummy.position.set(item.px, item.py, item.pz);
      dummy.scale.set(item.sx, item.sy, item.sz);
      if (item.qw === undefined) {
        euler.set(item.rx, item.ry, item.rz);
        dummy.quaternion.setFromEuler(euler);
      } else {
        dummy.quaternion.set(item.qx ?? 0, item.qy ?? 0, item.qz ?? 0, item.qw);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (item.colorId) {
        mesh.setColorAt(
          i,
          applyPartColorJitter(item.hex, item.colorId, tempColor)
        );
      } else {
        mesh.setColorAt(i, tempColor.set(item.hex));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      ref={ref}
      name={name}
      args={[geometry, material, items.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
    />
  );
}

function StoryLantern({
  assembly,
  wood,
  collar,
  iron,
  brass,
  bulb,
  glow,
  scale = 1,
}: {
  assembly: LanternAssembly;
  wood: THREE.Material;
  collar: THREE.Material;
  iron: THREE.Material;
  brass: THREE.Material;
  bulb: THREE.Material;
  glow: THREE.Material;
  scale?: number;
}) {
  const [bx, by, bz] = assembly.bulb;
  return (
    <group scale={scale}>
      {assembly.collar ? (
        <mesh
          geometry={assembly.collar}
          material={collar}
          castShadow
          receiveShadow
          raycast={NO_RAYCAST}
        />
      ) : null}
      {assembly.post ? (
        <mesh
          geometry={assembly.post}
          material={wood}
          castShadow
          receiveShadow
          raycast={NO_RAYCAST}
        />
      ) : null}
      <mesh
        geometry={assembly.bracket}
        material={iron}
        castShadow
        raycast={NO_RAYCAST}
      />
      <mesh
        geometry={assembly.housing}
        material={brass}
        castShadow
        receiveShadow
        raycast={NO_RAYCAST}
      />
      <mesh position={[bx, by, bz]} material={bulb} raycast={NO_RAYCAST}>
        <sphereGeometry args={[0.04, 12, 10]} />
      </mesh>
      <mesh position={[bx, by, bz]} material={glow} raycast={NO_RAYCAST}>
        <sphereGeometry args={[0.125, 10, 8]} />
      </mesh>
    </group>
  );
}

function StoneBridge({
  bridge,
  world,
  field,
  stone,
  moss,
  trim,
  iron,
  bulb,
  glow,
  lantern,
  wood,
  collar,
  brass,
}: {
  bridge: VillageBridgeFeature;
  world: VillageWorld;
  field: VillageField | undefined;
  stone: THREE.Material;
  moss: THREE.Material;
  trim: THREE.Material;
  iron: THREE.Material;
  bulb: THREE.Material;
  glow: THREE.Material;
  lantern: LanternAssembly;
  wood: THREE.Material;
  collar: THREE.Material;
  brass: THREE.Material;
}) {
  const deckY = resolveDeckY(bridge, world, field);
  const geometry = useMemo(() => createBridgeGeometry(deckY), [deckY]);
  useEffect(
    () => () => {
      geometry.stone.dispose();
      geometry.moss.dispose();
    },
    [geometry]
  );
  const [wx, wz] = gridToWorldXZ(
    bridge.gx,
    bridge.gz,
    world.width,
    world.height
  );
  const yaw = bridge.orientation === "ns" ? Math.PI / 2 : 0;
  const profile = bridgeProfile(deckY);
  const lampX = profile.span / 2 - 0.26;
  const lampZ = profile.deckW / 2 - 0.16;

  return (
    <group name="village-bridge" position={[wx, 0, wz]} rotation={[0, yaw, 0]}>
      <mesh geometry={geometry.stone} material={stone} castShadow receiveShadow />
      <mesh geometry={geometry.moss} material={moss} castShadow receiveShadow />
      <mesh
        position={[0, profile.keystoneY, 0]}
        material={trim}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.16, 0.2, 0.92]} />
      </mesh>
      {([-1, 1] as const).map((side) => (
        <group
          key={side}
          position={[
            side * lampX,
            archSurfaceY(profile, side * lampX),
            side * lampZ,
          ]}
          rotation={[0, side > 0 ? 0 : Math.PI, 0]}
        >
          <StoryLantern
            assembly={lantern}
            wood={wood}
            collar={collar}
            iron={iron}
            brass={brass}
            bulb={bulb}
            glow={glow}
            scale={0.68}
          />
        </group>
      ))}
    </group>
  );
}

function StoneGate({
  gate,
  world,
  field,
  geometry,
  stone,
  trim,
  plinth,
  timber,
  oak,
  iron,
  shade,
}: {
  gate: VillageGateFeature;
  world: VillageWorld;
  field: VillageField | undefined;
  geometry: THREE.BufferGeometry;
  stone: THREE.Material;
  trim: THREE.Material;
  plinth: THREE.Material;
  timber: THREE.Material;
  oak: THREE.Material;
  iron: THREE.Material;
  shade: THREE.Material;
}) {
  const [wx, wz] = gridToWorldXZ(gate.gx, gate.gz, world.width, world.height);
  const yaw = gate.orientation === "ns" ? Math.PI / 2 : 0;
  const ground = terrainY(field, wx, wz, elevationToWorldY(gate.elevation));
  return (
    <group name="village-gate" position={[wx, ground, wz]} rotation={[0, yaw, 0]}>
      <mesh geometry={geometry} material={stone} castShadow receiveShadow />
      <mesh position={[0, 0.98, 0]} material={trim} castShadow receiveShadow>
        <boxGeometry args={[0.16, 0.18, 0.5]} />
      </mesh>
      {([-1, 1] as const).map((side) => (
        <mesh
          key={`plinth-${side}`}
          position={[side * 0.5, 0.07, 0]}
          material={plinth}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.42, 0.14, 0.54]} />
        </mesh>
      ))}
      <mesh position={[0, 0.84, 0.27]} material={timber} castShadow receiveShadow>
        <boxGeometry args={[0.92, 0.07, 0.06]} />
      </mesh>
      <mesh position={[0, 0.7, 0]} material={shade} raycast={NO_RAYCAST}>
        <boxGeometry args={[0.58, 0.05, 0.32]} />
      </mesh>
      <mesh position={[0, 0.02, 0.06]} material={shade} raycast={NO_RAYCAST}>
        <boxGeometry args={[0.64, 0.018, 0.22]} />
      </mesh>
      {(
        [
          { hinge: -0.3, yawLeaf: 0.64, leafX: 0.12 },
          { hinge: 0.3, yawLeaf: -0.64, leafX: -0.12 },
        ] as const
      ).map((leaf) => (
        <group
          key={leaf.hinge}
          position={[leaf.hinge, 0.3, 0.045]}
          rotation={[0, leaf.yawLeaf, 0]}
        >
          <mesh
            position={[leaf.leafX, 0, 0]}
            material={oak}
            castShadow
            receiveShadow
            raycast={NO_RAYCAST}
          >
            <boxGeometry args={[0.24, 0.56, 0.032]} />
          </mesh>
          <mesh
            position={[leaf.leafX, 0.16, 0.02]}
            material={oak}
            castShadow
            raycast={NO_RAYCAST}
          >
            <boxGeometry args={[0.22, 0.03, 0.016]} />
          </mesh>
          <mesh
            position={[leaf.leafX, -0.16, 0.02]}
            material={oak}
            castShadow
            raycast={NO_RAYCAST}
          >
            <boxGeometry args={[0.22, 0.03, 0.016]} />
          </mesh>
        </group>
      ))}
      {([-1, 1] as const).map((side) =>
        [0.12, 0.3, 0.48].map((y) => (
          <mesh
            key={`hinge-${side}-${y}`}
            position={[side * 0.33, y, 0.06]}
            material={iron}
            castShadow
            raycast={NO_RAYCAST}
          >
            <cylinderGeometry args={[0.016, 0.016, 0.04, 6]} />
          </mesh>
        ))
      )}
    </group>
  );
}

function lanternOffset(mask: number): [number, number] {
  const ns = (mask & (VILLAGE_CARDINAL_BITS.N | VILLAGE_CARDINAL_BITS.S)) !== 0;
  const ew = (mask & (VILLAGE_CARDINAL_BITS.E | VILLAGE_CARDINAL_BITS.W)) !== 0;
  if (ew && !ns) return [0, 0.38];
  if (ns && !ew) return [0.38, 0];
  return [0.3, 0.3];
}

function LanternField({
  world,
  features,
  field,
  timeOfDay,
  standing,
  hanging,
  wood,
  collar,
  iron,
  brass,
  bulb,
  glow,
}: {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  field: VillageField | undefined;
  timeOfDay: VillageTimeOfDay;
  standing: LanternAssembly;
  hanging: LanternAssembly;
  wood: THREE.Material;
  collar: THREE.Material;
  iron: THREE.Material;
  brass: THREE.Material;
  bulb: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
}) {
  const timeRef = useRef(timeOfDay);
  timeRef.current = timeOfDay;

  useFrame(({ clock }, delta) => {
    const dusk = timeRef.current === "dusk";
    const wobble = dusk
      ? Math.sin(clock.elapsedTime * 8.4) * 0.16 +
        Math.sin(clock.elapsedTime * 12.9 + 1.4) * 0.07
      : 0;
    bulb.emissiveIntensity = THREE.MathUtils.damp(
      bulb.emissiveIntensity,
      dusk ? 2.25 + wobble : 0.58,
      dusk ? 8 : 2.8,
      delta
    );
    glow.opacity = THREE.MathUtils.damp(
      glow.opacity,
      dusk ? 0.34 + wobble * 0.28 : 0.1,
      5,
      delta
    );
  });

  const gateByKey = useMemo(() => {
    const map = new Map<string, VillageGateFeature>();
    for (const gate of features.gates) map.set(tileKey(gate.gx, gate.gz), gate);
    return map;
  }, [features.gates]);

  return (
    <group name="village-lanterns">
      {features.lanterns.map((lantern) => (
        <Lantern
          key={`${lantern.source}:${lantern.gx},${lantern.gz}`}
          lantern={lantern}
          world={world}
          field={field}
          mask={features.pathMasks[tileKey(lantern.gx, lantern.gz)] ?? 0}
          gate={gateByKey.get(tileKey(lantern.gx, lantern.gz))}
          standing={standing}
          hanging={hanging}
          wood={wood}
          collar={collar}
          iron={iron}
          brass={brass}
          bulb={bulb}
          glow={glow}
        />
      ))}
    </group>
  );
}

function Lantern({
  lantern,
  world,
  field,
  mask,
  gate,
  standing,
  hanging,
  wood,
  collar,
  iron,
  brass,
  bulb,
  glow,
}: {
  lantern: VillageLanternFeature;
  world: VillageWorld;
  field: VillageField | undefined;
  mask: number;
  gate: VillageGateFeature | undefined;
  standing: LanternAssembly;
  hanging: LanternAssembly;
  wood: THREE.Material;
  collar: THREE.Material;
  iron: THREE.Material;
  brass: THREE.Material;
  bulb: THREE.Material;
  glow: THREE.Material;
}) {
  const [wx, wz] = gridToWorldXZ(
    lantern.gx,
    lantern.gz,
    world.width,
    world.height
  );
  const onGate = lantern.source === "gate";
  const [ox, oz] = onGate ? [0, 0] : lanternOffset(mask);
  const footX = onGate ? wx : wx + ox;
  const footZ = onGate ? wz : wz + oz;
  const sampled = field ? field.sampleHeight(footX, footZ) : null;
  const ground = onGate
    ? (sampled ?? elevationToWorldY(gate?.elevation ?? 1)) + GATE_HOOK_LIFT
    : (sampled ?? lantern.y);
  let yaw = Math.atan2(-oz, ox);
  if (onGate) yaw = gate?.orientation === "ns" ? Math.PI / 2 : 0;

  return (
    <group position={[wx + ox, ground, wz + oz]} rotation={[0, yaw, 0]}>
      <StoryLantern
        assembly={onGate ? hanging : standing}
        wood={wood}
        collar={collar}
        iron={iron}
        brass={brass}
        bulb={bulb}
        glow={glow}
      />
    </group>
  );
}

export interface VillagePathsAndWallsProps {
  painted?:boolean;
  world: VillageWorld;
  features: DerivedVillageFeatures;
  timeOfDay: VillageTimeOfDay;
  /** Continuous ground. Paths, walls, and gates drape onto it when present. */
  field?: VillageField;
}

/**
 * Mossy cobbles, arched river bridges, weathered limestone walls, gatehouses, and timber lanterns.
 * Connectors include diagonal links, and a field lets lanes follow the hills into each bridge.
 */
export function VillagePathsAndWalls({
  painted=false,
  world,
  features,
  timeOfDay,
  field,
}: VillagePathsAndWallsProps) {
  const padGeometry = useMemo(
    () =>
      new THREE.CylinderGeometry(
        PAD_RADIUS,
        PAD_RADIUS * 0.92,
        PAD_HEIGHT,
        7
      ),
    []
  );
  const barGeometry = useMemo(
    () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
    []
  );
  const unitGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const copingGeometry = useMemo(() => createChamferedCoping(), []);
  const tuftGeometry = useMemo(() => new THREE.SphereGeometry(0.08, 6, 5), []);
  const postGeometry = useMemo(
    () => new THREE.BoxGeometry(POST_SIZE, POST_HEIGHT, POST_SIZE),
    []
  );
  const postCapGeometry = useMemo(
    () => new THREE.CylinderGeometry(0.21, 0.21, 0.08, 12),
    []
  );
  const gateGeometry = useMemo(() => createGateGeometry(), []);
  const standingLantern = useMemo(() => createTimberPostLantern(), []);
  const hangingLantern = useMemo(() => createHangingBrassLantern(), []);

  useEffect(() => {
    return () => {
      padGeometry.dispose();
      barGeometry.dispose();
      unitGeometry.dispose();
      copingGeometry.dispose();
      tuftGeometry.dispose();
      postGeometry.dispose();
      postCapGeometry.dispose();
      gateGeometry.dispose();
      disposeAssembly(standingLantern);
      disposeAssembly(hangingLantern);
    };
  }, [
    barGeometry,
    copingGeometry,
    gateGeometry,
    hangingLantern,
    padGeometry,
    postCapGeometry,
    postGeometry,
    standingLantern,
    tuftGeometry,
    unitGeometry,
  ]);

  const cobble = useFinishMaterial(
    "#ffffff",
    null,
    0.9,
    0.02,
    "village-cobble-wc"
  );
  const wallStone = useFinishMaterial(
    "#ffffff",
    null,
    0.9,
    0.02,
    "village-wall-wc"
  );
  const limestone = useFinishMaterial(
    LIMESTONE,
    null,
    0.9,
    0.02,
    "village-limestone-wc"
  );
  const keystone = useFinishMaterial(
    KEYSTONE,
    null,
    0.62,
    0.02,
    "village-keystone-wc"
  );
  const bridgeStone = useFinishMaterial(
    BRIDGE_STONE,
    null,
    0.86,
    0.02,
    "village-bridge-wc"
  );
  const moss = useFinishMaterial(MOSS, null, 0.96, 0.02, "village-moss-wc");
  const iron = useFinishMaterial(IRON, null, 0.46, 0.74, "village-iron-wc");
  const timber = useFinishMaterial(WOOD, null, 0.88, 0.02, "village-timber-wc");
  const oak = useFinishMaterial(OAK, null, 0.9, 0.02, "village-oak-wc");
  const brass = useFinishMaterial(BRASS, null, 0.4, 0.58, "village-brass-wc");
  const collarStone = useFinishMaterial(
    COLLAR_STONE,
    null,
    0.92,
    0.02,
    "village-collar-wc"
  );
  const ivyMat = useFinishMaterial("#ffffff", null, 0.97, 0, "village-ivy-wc");
  const plinthMat = useFinishMaterial(PLINTH, null, 0.95, 0.02, "village-plinth-wc");
  const bulb = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color: BULB,
      emissive: BULB_EMISSIVE,
      emissiveIntensity: timeOfDay === "dusk" ? 2.25 : 0.58,
      roughness: 0.16,
      metalness: 0,
      transparent: true,
      opacity: 0.94,
    });
    // Intensity eases from this initial value; timeOfDay is read in the lantern field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const glow = useMemo(() => {
    return new THREE.MeshBasicMaterial({
      color: BULB_EMISSIVE,
      transparent: true,
      opacity: timeOfDay === "dusk" ? 0.34 : 0.1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // Opacity eases from this initial value inside the lantern field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const shade = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#241c16",
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    []
  );
  useEffect(() => () => bulb.dispose(), [bulb]);
  useEffect(() => () => glow.dispose(), [glow]);
  useEffect(() => () => shade.dispose(), [shade]);

  const bridgeDeckByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const bridge of features.bridges) {
      map.set(tileKey(bridge.gx, bridge.gz), resolveDeckY(bridge, world, field));
    }
    return map;
  }, [features.bridges, field, world]);

  const { pads, bars, walls, copings, posts, postCaps, plinths, ivy } = useMemo(() => {
    const padItems: SolidItem[] = [];
    const barItems: SolidItem[] = [];
    const wallItems: SolidItem[] = [];
    const copingItems: SolidItem[] = [];
    const postItems: SolidItem[] = [];
    const postCapItems: SolidItem[] = [];
    const plinthItems: SolidItem[] = [];
    const ivyItems: SolidItem[] = [];

    const laneCenter = (ground: number) => ground + PATH_TOP - BAR_THICK / 2;

    const pushBar = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      width: number,
      colorId: string
    ) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const dz = z1 - z0;
      const length = Math.hypot(dx, dy, dz);
      if (length < 0.04) return;
      const [qx, qy, qz, qw] = barQuaternion(dx, dy, dz);
      barItems.push({
        px: (x0 + x1) / 2,
        py: (y0 + y1) / 2,
        pz: (z0 + z1) / 2,
        sx: width,
        sy: length,
        sz: BAR_THICK,
        rx: 0,
        ry: 0,
        rz: 0,
        qx,
        qy,
        qz,
        qw,
        hex: pickTone(PATH_TONES, Math.round(x0 * 4), Math.round(z0 * 4), 3),
        colorId,
      });
    };

    for (let gz = 0; gz < world.height; gz += 1) {
      for (let gx = 0; gx < world.width; gx += 1) {
        const tile = getTileAt(world, gx, gz);
        if (tile.terrain === "water" || !tile.hasPath) continue;
        const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
        const key = tileKey(gx, gz);
        const mask = features.pathMasks[key] ?? 0;
        const plaza = cardinalDegree(mask) >= 3;
        const radius = plaza ? PLAZA_RADIUS : PAD_RADIUS;
        const scale = radius / PAD_RADIUS;
        const squash = 0.74 + unitHash(gx, gz, 5) * 0.38;
        const breathe = 0.9 + unitHash(gx, gz, 7) * 0.16;
        const nudgeX = (unitHash(gx, gz, 9) - 0.5) * 0.08;
        const nudgeZ = (unitHash(gx, gz, 13) - 0.5) * 0.08;
        const ground = terrainY(
          field,
          wx,
          wz,
          elevationToWorldY(tile.elevation)
        );
        padItems.push({
          px: wx + nudgeX,
          py: ground + PAD_HEIGHT / 2 - PAD_SINK * 1.55,
          pz: wz + nudgeZ,
          sx: scale * squash * breathe,
          sy: 0.82 + unitHash(gx, gz, 15) * 0.28,
          sz: scale * (1.72 - squash * 0.72) * breathe,
          rx: 0,
          ry: (unitHash(gx, gz, 3) - 0.5) * 1.35,
          rz: 0,
          hex: pickTone(PATH_TONES, gx, gz, 5),
          colorId: `path:${key}`,
        });

        const accents = 3 + (unitHash(gx, gz, 19) > 0.58 ? 1 : 0);
        for (let s = 0; s < accents; s += 1) {
          const ang = unitHash(gx, gz, 23 + s * 5) * Math.PI * 2;
          const reach = radius * (0.92 + unitHash(gx, gz, 29 + s * 3) * 0.48);
          const px = wx + Math.cos(ang) * reach;
          const pz = wz + Math.sin(ang) * reach;
          if (field && field.sampleWaterDistance(px, pz) < 0) continue;
          const footprint = 0.2 + unitHash(gx, gz, 37 + s) * 0.18;
          const oval = 0.72 + unitHash(gx, gz, 43 + s) * 0.4;
          const sy = 0.5 + unitHash(gx, gz, 53 + s) * 0.22;
          padItems.push({
            px,
            py: ground + (PAD_HEIGHT * sy) / 2 - PAD_SINK * 1.2,
            pz,
            sx: footprint * oval,
            sy,
            sz: footprint * (1.2 - oval * 0.28),
            rx: (unitHash(gx, gz, 59 + s) - 0.5) * 0.28,
            ry: (unitHash(gx, gz, 47 + s) - 0.5) * Math.PI,
            rz: (unitHash(gx, gz, 67 + s) - 0.5) * 0.22,
            hex: pickTone(PEBBLE_TONES, gx, gz, 40 + s),
            colorId: `step:${key}:${s}`,
          });
        }

        const pushTuft = (px: number, pz: number, salt: number) => {
          if (painted) return;
          if (field && field.sampleWaterDistance(px, pz) < 0.04) return;
          const tuft = 0.7 + unitHash(gx, gz, salt) * 0.75;
          ivyItems.push({
            px,
            py: ground + 0.016,
            pz,
            sx: tuft,
            sy: 0.3 + unitHash(gx, gz, salt + 1) * 0.24,
            sz: tuft * (0.82 + unitHash(gx, gz, salt + 2) * 0.35),
            rx: 0,
            ry: unitHash(gx, gz, salt + 3) * Math.PI,
            rz: 0,
            hex: IVY,
            colorId: `tuft:${key}:${salt}`,
          });
        };
        if (unitHash(gx, gz, 61) > 0.46) {
          const ang = unitHash(gx, gz, 67) * Math.PI * 2;
          const reach = radius * (1.08 + unitHash(gx, gz, 71) * 0.4);
          pushTuft(wx + Math.cos(ang) * reach, wz + Math.sin(ang) * reach, 61);
        }
        if (unitHash(gx, gz, 73) > 0.74) {
          const ang = unitHash(gx, gz, 79) * Math.PI * 2;
          const reach = radius * (0.96 + unitHash(gx, gz, 83) * 0.5);
          pushTuft(wx + Math.cos(ang) * reach, wz + Math.sin(ang) * reach, 73);
        }

        for (const link of PATH_LINKS) {
          if ((mask & link.bit) === 0) continue;
          const nx = gx + link.dx;
          const nz = gz + link.dz;
          const far = getTileAt(world, nx, nz);
          const full = far.hasPath && far.terrain !== "water";
          if (full && !ownsFullLink(gx, gz, nx, nz)) continue;
          const toWater = far.terrain === "water";
          const reach = toWater ? 0.42 : full ? 1 : 0.72;
          const endX = wx + link.dx * reach;
          const endZ = wz + link.dz * reach;
          let endGround: number;
          if (toWater) {
            const deck = bridgeDeckByKey.get(tileKey(nx, nz));
            if (deck === undefined) {
              endGround = elevationToWorldY(1);
            } else {
              const profile = bridgeProfile(deck);
              const archT = (reach - 1) / profile.span + 0.5;
              const clamped = archT < 0 ? 0 : archT > 1 ? 1 : archT;
              endGround =
                deck + Math.sin(clamped * Math.PI) * profile.rise;
            }
          } else if (field) {
            const sampled = field.sampleHeight(endX, endZ);
            endGround =
              field.sampleWaterDistance(endX, endZ) > 0.02
                ? sampled
                : Math.max(sampled, ground);
          } else {
            const farY = elevationToWorldY(far.elevation);
            endGround = ground + (farY - ground) * reach;
          }
          const steps = field ? 4 : 1;
          let prevX = wx;
          let prevY = laneCenter(ground);
          let prevZ = wz;
          for (let step = 1; step <= steps; step += 1) {
            const width =
              (link.diagonal ? BAR_WIDTH * 0.9 : BAR_WIDTH) *
              (0.88 + unitHash(gx, gz, link.bit + step * 17) * 0.2);
            const t = step / steps;
            const x = wx + (endX - wx) * t;
            const z = wz + (endZ - wz) * t;
            let sample: number;
            if (step === steps) {
              sample = endGround;
            } else if (!field || toWater) {
              const blend = field && toWater ? smooth01(t) : t;
              sample = ground + (endGround - ground) * blend;
            } else {
              const raw = field.sampleHeight(x, z);
              sample =
                field.sampleWaterDistance(x, z) > 0.02
                  ? raw
                  : Math.max(raw, ground, endGround);
            }
            const y = laneCenter(sample);
            pushBar(
              prevX,
              prevY,
              prevZ,
              x,
              y,
              z,
              width,
              `pathbar:${key}:${link.bit}:${step}`
            );
            prevX = x;
            prevY = y;
            prevZ = z;
          }
        }
      }
    }

    for (let gz = 0; gz < world.height; gz += 1) {
      for (let gx = 0; gx < world.width; gx += 1) {
        const tile = getTileAt(world, gx, gz);
        if (tile.terrain === "water" || !tile.hasWall || tile.hasPath) continue;
        const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
        const key = tileKey(gx, gz);
        const mask = features.wallMasks[key] ?? 0;
        const north = (mask & VILLAGE_CARDINAL_BITS.N) !== 0;
        const east = (mask & VILLAGE_CARDINAL_BITS.E) !== 0;
        const south = (mask & VILLAGE_CARDINAL_BITS.S) !== 0;
        const west = (mask & VILLAGE_CARDINAL_BITS.W) !== 0;
        const straightNS = north && south && !east && !west;
        const straightEW = east && west && !north && !south;
        const tileY = elevationToWorldY(tile.elevation);
        const ground = terrainY(field, wx, wz, tileY);
        const endY = (x: number, z: number) =>
          anchoredY(field, x, z, tileY, wx, wz);

        const pushCourse = (
          x0: number,
          y0: number,
          z0: number,
          x1: number,
          y1: number,
          z1: number,
          along: "x" | "z",
          id: string
        ) => {
          const horizontal = Math.hypot(x1 - x0, z1 - z0);
          const pieces = field && horizontal > 0.7 ? 2 : 1;
          for (let i = 0; i < pieces; i += 1) {
            const t0 = i / pieces;
            const t1 = (i + 1) / pieces;
            const ax = x0 + (x1 - x0) * t0;
            const az = z0 + (z1 - z0) * t0;
            const bx = x0 + (x1 - x0) * t1;
            const bz = z0 + (z1 - z0) * t1;
            const ay =
              pieces === 1 || i === 0
                ? y0
                : anchoredY(field, ax, az, y0, wx, wz);
            const by =
              pieces === 1 || i === pieces - 1
                ? y1
                : anchoredY(field, bx, bz, y1, wx, wz);
            const frame = spanFrame(ax, ay, az, bx, by, bz);
            if (frame.length < 0.04) continue;
            const quat = spanQuaternion(along, frame.dx, frame.dy, frame.dz);
            const orient = quat
              ? { qx: quat[0], qy: quat[1], qz: quat[2], qw: quat[3] }
              : {};
            const blockCount = Math.max(1, Math.round(frame.length / 0.32));
            for (let s = 0; s < blockCount; s += 1) {
              const point = sampleSpan(frame, (s + 0.5) / blockCount);
              const segLen = (frame.length / blockCount) * 1.02;
              const hx = Math.round(point.x * 5);
              const hz = Math.round(point.z * 5);
              const bulge = 0.96 + unitHash(hx, hz, s + 4) * 0.1;
              const thick = WALL_THICK * bulge;
              const lift = WALL_HEIGHT / 2;
              wallItems.push({
                px: point.x + frame.ux * lift,
                py: point.y + frame.uy * lift,
                pz: point.z + frame.uz * lift,
                sx: along === "x" ? segLen : thick,
                sy: WALL_HEIGHT,
                sz: along === "z" ? segLen : thick,
                rx: 0,
                ry: 0,
                rz: 0,
                ...orient,
                hex: pickTone(STONE_TONES, hx, hz, s + 2),
                colorId: `${id}:b${i}:${s}`,
              });
              const plinthH = 0.15;
              plinthItems.push({
                px: point.x + frame.ux * (plinthH / 2),
                py: point.y + frame.uy * (plinthH / 2),
                pz: point.z + frame.uz * (plinthH / 2),
                sx: along === "x" ? segLen : WALL_THICK * 1.16,
                sy: plinthH,
                sz: along === "z" ? segLen : WALL_THICK * 1.16,
                rx: 0,
                ry: 0,
                rz: 0,
                ...orient,
                hex: pickTone(PLINTH_TONES, hx, hz, s + 8),
                colorId: `${id}:plinth${i}:${s}`,
              });
              if (s === 0 && unitHash(hx, hz, 11) > 0.68) {
                const side = unitHash(hx, hz, 17) > 0.5 ? 1 : -1;
                const ivyLift = WALL_HEIGHT * 0.86;
                ivyItems.push({
                  px: point.x + frame.ux * ivyLift + (along === "z" ? side * 0.16 : 0),
                  py: point.y + frame.uy * ivyLift,
                  pz: point.z + frame.uz * ivyLift + (along === "x" ? side * 0.16 : 0),
                  sx: 1.35,
                  sy: 0.62,
                  sz: 1.1,
                  rx: 0.45,
                  ry: side,
                  rz: 0.15,
                  hex: IVY,
                  colorId: `${id}:ivy${i}`,
                });
              }
            }
            const copeCount = Math.max(1, Math.round(frame.length / 0.26));
            const [qx, qy, qz, qw] = barQuaternion(frame.dx, frame.dy, frame.dz);
            for (let s = 0; s < copeCount; s += 1) {
              const point = sampleSpan(frame, (s + 0.5) / copeCount);
              const capLift = WALL_HEIGHT + 0.004;
              copingItems.push({
                px: point.x + frame.ux * capLift,
                py: point.y + frame.uy * capLift,
                pz: point.z + frame.uz * capLift,
                sx: 1,
                sy: (frame.length / copeCount) * 0.88,
                sz: 1,
                rx: 0,
                ry: 0,
                rz: 0,
                qx,
                qy,
                qz,
                qw,
                hex: pickTone(
                  COPING_TONES,
                  Math.round(point.x * 7),
                  Math.round(point.z * 7),
                  s + 3
                ),
                colorId: `${id}:cap${i}:${s}`,
              });
            }
          }
        };

        if (straightNS) {
          pushCourse(
            wx,
            endY(wx, wz - 0.5),
            wz - 0.5,
            wx,
            endY(wx, wz + 0.5),
            wz + 0.5,
            "z",
            `wall:${key}:ns`
          );
        } else if (straightEW) {
          pushCourse(
            wx - 0.5,
            endY(wx - 0.5, wz),
            wz,
            wx + 0.5,
            endY(wx + 0.5, wz),
            wz,
            "x",
            `wall:${key}:ew`
          );
        } else {
          postItems.push({
            px: wx,
            py: ground + POST_HEIGHT / 2,
            pz: wz,
            sx: 1,
            sy: 1,
            sz: 1,
            rx: 0,
            ry: 0,
            rz: 0,
            hex: pickTone(STONE_TONES, gx, gz, 21),
            colorId: `post:${key}`,
          });
          postCapItems.push({
            px: wx,
            py: ground + POST_HEIGHT,
            pz: wz,
            sx: 1,
            sy: 1,
            sz: 1,
            rx: 0,
            ry: 0,
            rz: 0,
            hex: pickTone(COPING_TONES, gx, gz, 22),
            colorId: `postcap:${key}`,
          });
          plinthItems.push({
            px: wx,
            py: ground + 0.07,
            pz: wz,
            sx: POST_SIZE * 1.16,
            sy: 0.14,
            sz: POST_SIZE * 1.16,
            rx: 0,
            ry: 0,
            rz: 0,
            hex: pickTone(PLINTH_TONES, gx, gz, 23),
            colorId: `plinth:post:${key}`,
          });
          ivyItems.push({
            px: wx + 0.12,
            py: ground + POST_HEIGHT * 0.84,
            pz: wz - 0.06,
            sx: 1.45,
            sy: 0.65,
            sz: 1.15,
            rx: 0.5,
            ry: unitHash(gx, gz, 4) * Math.PI,
            rz: 0.1,
            hex: IVY,
            colorId: `ivy:post:${key}`,
          });
          ivyItems.push({
            px: wx - 0.08,
            py: ground + 0.05,
            pz: wz + 0.12,
            sx: 1.15,
            sy: 0.42,
            sz: 1.05,
            rx: 0,
            ry: 0.6,
            rz: 0,
            hex: IVY,
            colorId: `ivy:postbase:${key}`,
          });
          const stubNear = POST_HALF - 0.02;
          if (north) {
            pushCourse(
              wx,
              ground,
              wz - stubNear,
              wx,
              endY(wx, wz - CELL_HALF),
              wz - CELL_HALF,
              "z",
              `wall:${key}:n`
            );
          }
          if (south) {
            pushCourse(
              wx,
              ground,
              wz + stubNear,
              wx,
              endY(wx, wz + CELL_HALF),
              wz + CELL_HALF,
              "z",
              `wall:${key}:s`
            );
          }
          if (east) {
            pushCourse(
              wx + stubNear,
              ground,
              wz,
              wx + CELL_HALF,
              endY(wx + CELL_HALF, wz),
              wz,
              "x",
              `wall:${key}:e`
            );
          }
          if (west) {
            pushCourse(
              wx - stubNear,
              ground,
              wz,
              wx - CELL_HALF,
              endY(wx - CELL_HALF, wz),
              wz,
              "x",
              `wall:${key}:w`
            );
          }
        }
      }
    }

    for (const gate of features.gates) {
      const [gwx, gwz] = gridToWorldXZ(gate.gx, gate.gz, world.width, world.height);
      const gateGround = terrainY(
        field,
        gwx,
        gwz,
        elevationToWorldY(gate.elevation)
      );
      const yaw = gate.orientation === "ns" ? Math.PI / 2 : 0;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const shoulders: Array<[number, number, number, number]> = [
        [-0.58, 0.98, 0.16, 1.4],
        [0.56, 0.95, -0.12, 1.15],
        [-0.44, 0.84, 0.22, 0.95],
        [0.46, 0.88, 0.18, 0.85],
      ];
      shoulders.forEach(([lx, ly, lz, scale], index) => {
        ivyItems.push({
          px: gwx + lx * cos - lz * sin,
          py: gateGround + ly,
          pz: gwz + lx * sin + lz * cos,
          sx: scale,
          sy: scale * 0.52,
          sz: scale * 0.9,
          rx: 0.35,
          ry: yaw + index * 0.4,
          rz: 0.12,
          hex: IVY,
          colorId: `ivy:gate:${gate.gx},${gate.gz}:${index}`,
        });
      });
    }

    return {
      pads: padItems,
      bars: barItems,
      walls: wallItems,
      copings: copingItems,
      posts: postItems,
      postCaps: postCapItems,
      plinths: plinthItems,
      ivy: ivyItems,
    };
  }, [painted,bridgeDeckByKey, features.gates, features.pathMasks, features.wallMasks, field, world]);

  return (
    <group name="village-paths-walls">
      {/* Smooth country lanes are painted seamlessly into VillageTerrain;
          keep cobble/bars/pads off to avoid overlapping geometric seams. */}
      <SolidInstances
        name="village-plinths"
        geometry={unitGeometry}
        material={wallStone}
        items={plinths}
      />
      <SolidInstances
        name="village-walls"
        geometry={unitGeometry}
        material={wallStone}
        items={walls}
      />
      <SolidInstances
        name="village-coping"
        geometry={copingGeometry}
        material={wallStone}
        items={copings}
      />
      <SolidInstances
        name="village-ivy"
        geometry={tuftGeometry}
        material={ivyMat}
        items={ivy}
      />
      <SolidInstances
        name="village-posts"
        geometry={postGeometry}
        material={wallStone}
        items={posts}
      />
      <SolidInstances
        name="village-post-caps"
        geometry={postCapGeometry}
        material={wallStone}
        items={postCaps}
      />
      {!painted && features.bridges.map((bridge) => (
        <StoneBridge
          key={tileKey(bridge.gx, bridge.gz)}
          bridge={bridge}
          world={world}
          field={field}
          stone={bridgeStone}
          moss={moss}
          trim={keystone}
          iron={iron}
          bulb={bulb}
          glow={glow}
          lantern={standingLantern}
          wood={timber}
          collar={collarStone}
          brass={brass}
        />
      ))}
      {features.gates.map((gate) => (
        <StoneGate
          key={tileKey(gate.gx, gate.gz)}
          gate={gate}
          world={world}
          field={field}
          geometry={gateGeometry}
          stone={limestone}
          trim={keystone}
          plinth={plinthMat}
          timber={timber}
          oak={oak}
          iron={iron}
          shade={shade}
        />
      ))}
      {(!painted||timeOfDay==="dusk")&&<LanternField
        world={world}
        features={features}
        field={field}
        timeOfDay={timeOfDay}
        standing={standingLantern}
        hanging={hangingLantern}
        wood={timber}
        collar={collarStone}
        iron={iron}
        brass={brass}
        bulb={bulb}
        glow={glow}
      />}
    </group>
  );
}

/**
 * World-locked watercolor brush marks for soft village forms.
 *
 * Architecture and critters stay meshes. Meadow tufts, willow hang, reeds,
 * flame and smoke are instanced strokes with a world position, direction,
 * size, pigment ramp and seed, so the picture stays painted while the camera
 * orbits. Season retints and thins the same marks instead of swapping assets.
 */

import * as THREE from "three";

import { PAINTED_PALETTE, mixPaintedHex } from "./palette";
import type { SeasonBlend } from "./seasonVisuals";
import type { TerrainKind, VillageWorldState } from "./world";

export type PaintMarkKind = "grass" | "willow" | "reed" | "cattail";

export interface PaintMark {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  length: number;
  width: number;
  seed: number;
  kind: PaintMarkKind;
  tone: number;
}

export interface WillowMarkSite {
  x: number;
  y: number;
  z: number;
  scale: number;
}

export interface PaintMarkWorldQuery {
  size: number;
  seed: number;
  kindAt(x: number, z: number): TerrainKind | undefined;
  heightAt(gx: number, gz: number): number;
  occupied(x: number, z: number): boolean;
  willowSites: readonly WillowMarkSite[];
}

export interface PaintMarkLayer {
  group: THREE.Group;
  count: number;
  setSeasonBlend(blend: SeasonBlend): void;
  update(elapsed: number, wind: number): void;
  dispose(): void;
}

const KIND_ID: Record<PaintMarkKind, number> = {
  grass: 0,
  willow: 1,
  reed: 2,
  cattail: 3,
};

const MARK_VERTEX = /* glsl */ `
attribute vec3 iOffset;
attribute vec3 iDir;
attribute vec2 iSize;
attribute float iSeed;
attribute float iKind;
attribute float iTone;

uniform float uTime;
uniform float uWind;
uniform float uHighWater;
uniform float uWinter;

varying vec2 vMarkUv;
varying vec3 vMarkWorldPos;
varying vec3 vMarkNormal;
varying float vMarkSeed;
varying float vMarkKind;
varying float vMarkTone;
varying float vMarkAlong;

void main() {
  vec3 dir = normalize(iDir);
  vec3 helper = abs(dir.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 side = normalize(cross(dir, helper));
  vec3 bitangent = normalize(cross(side, dir));
  float yaw = iSeed * 6.2831853;
  vec3 widthAxis = normalize(side * cos(yaw) + bitangent * sin(yaw));

  float along = position.y;
  float across = position.x;
  // Weather seasons thin the same strokes. Standing reeds still swell a little
  // in high water so bank plants stay readable without becoming dirt-khaki.
  float winterThin = mix(1.0, 0.66, clamp(uWinter, 0.0, 1.0));
  float standing = iKind > 1.5 ? 1.0 : 0.0;
  float wetBoost = standing * clamp(uHighWater, 0.0, 1.0);
  float wetThin = mix(1.0, 0.84, clamp(uHighWater, 0.0, 1.0) * (1.0 - standing));
  float markLength = iSize.x * winterThin * wetThin * mix(1.0, 1.18, wetBoost);
  float markWidth = iSize.y
    * mix(1.0, 0.74, clamp(uWinter, 0.0, 1.0))
    * mix(1.0, 0.86, clamp(uHighWater, 0.0, 1.0) * (1.0 - standing))
    * mix(1.0, 1.14, wetBoost);

  vec3 world;
  vec3 markNormal;
  if (iKind < 0.5) {
    // Meadow marks are elongated watercolor dabs laid in clusters on the
    // ground. iDir.xz carries the brush-stroke direction so clustered dabs
    // sweep together instead of scattering as round confetti dots.
    vec2 stroke = iDir.xz;
    float strokeLength = length(stroke);
    stroke = strokeLength > 0.0001 ? stroke / strokeLength : vec2(1.0, 0.0);
    vec2 strokeSide = vec2(-stroke.y, stroke.x);
    vec2 worldXZ =
      stroke * (position.z * markLength) + strokeSide * (position.x * markWidth);
    world = iOffset + vec3(worldXZ.x, 0.012, worldXZ.y);
    markNormal = vec3(0.0, 1.0, 0.0);
    vMarkAlong = position.z * markLength * 4.0 + iSeed * 2.0;
  } else {
    vec3 depthAxis = normalize(cross(dir, widthAxis));
    vec3 local = widthAxis * across * markWidth
      + depthAxis * position.z * markWidth
      + dir * along * markLength;
    float sway = sin(uTime * 1.65 + iSeed * 11.7) * uWind * along * along * 0.05;
    local += widthAxis * sway;
    world = iOffset + local;
    markNormal = normalize(cross(widthAxis, dir));
    vMarkAlong = along;
  }

  vMarkUv = uv;
  vMarkWorldPos = world;
  vMarkNormal = markNormal;
  vMarkSeed = iSeed;
  vMarkKind = iKind;
  vMarkTone = iTone;

  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const MARK_FRAGMENT = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uGrassDeep;
uniform vec3 uGrassShade;
uniform vec3 uGrassLit;
uniform vec3 uWillowDeep;
uniform vec3 uWillowShade;
uniform vec3 uWillowLit;
uniform vec3 uReedDeep;
uniform vec3 uReedShade;
uniform vec3 uReedLit;
uniform vec3 uCattail;
uniform vec3 uFrost;
uniform vec3 uWet;
uniform float uBloom;
uniform float uHighWater;
uniform float uWinter;
uniform float uDusk;

varying vec2 vMarkUv;
varying vec3 vMarkWorldPos;
varying vec3 vMarkNormal;
varying float vMarkSeed;
varying float vMarkKind;
varying float vMarkTone;
varying float vMarkAlong;

float markHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float markNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = markHash(i);
  float b = markHash(i + vec2(1.0, 0.0));
  float c = markHash(i + vec2(0.0, 1.0));
  float d = markHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

  vec3 markRamp(vec3 deep, vec3 shade, vec3 lit, float facing, float tone) {
  vec3 color = mix(shade, lit, smoothstep(0.12, 0.78, facing));
  color = mix(color, deep, (1.0 - facing) * 0.08);
  return mix(color, mix(shade, lit, tone), 0.55);
}

void main() {
  float facing = abs(dot(normalize(vMarkNormal), normalize(uSunDir)));
  vec3 color;
  float cattailHead = 0.0;
  if (vMarkKind < 0.5) {
    color = markRamp(uGrassDeep, uGrassShade, uGrassLit, facing, vMarkTone);
  } else if (vMarkKind < 1.5) {
    color = markRamp(uWillowDeep, uWillowShade, uWillowLit, facing, vMarkTone);
  } else {
    color = markRamp(uReedDeep, uReedShade, uReedLit, facing, vMarkTone);
    if (vMarkKind > 2.5) {
      cattailHead = smoothstep(0.60, 0.68, vMarkUv.y)
        * (1.0 - smoothstep(0.88, 0.96, vMarkUv.y));
      color = mix(color, uCattail, cattailHead * 0.86);
    }
  }

  // High water retints marks lush wet green; winter frosts them cool while
  // preserving their green pigment.
  color = mix(color, uWet, clamp(uHighWater, 0.0, 1.0) * 0.24);
  color = mix(color, uFrost, clamp(uWinter, 0.0, 1.0) * 0.36);
  color *= mix(1.0, 0.78, clamp(uDusk, 0.0, 1.0));
  color = mix(color, color * vec3(1.08, 0.92, 0.72), clamp(uDusk, 0.0, 1.0) * 0.35);

  float grain = markNoise(vMarkWorldPos.xz * 7.4 + vMarkWorldPos.y * 3.1);
  float fiber = markNoise(vec2(vMarkAlong * 9.0, vMarkSeed * 13.0));
  color *= 1.0 + (grain - 0.5) * 0.16 + (fiber - 0.5) * 0.08;

  float alpha;
  if (vMarkKind < 0.5) {
    vec2 dab = vMarkUv * 2.0 - 1.0;
    float radius = length(dab * vec2(0.92, 1.06));
    float edgeNoise = markNoise(vMarkUv * vec2(2.6, 4.4) + vMarkSeed * 5.0);
    float ragged = 0.84 + 0.16 * markNoise(vMarkUv * 4.2 + vMarkSeed * 4.0);
    alpha = (1.0 - smoothstep(
      0.24,
      0.94,
      radius + (edgeNoise - 0.5) * 0.18
    )) * ragged;
    // Dry-brush paper tooth breaks up big dabs so they read as pigment pools.
    alpha *= 0.82 + 0.18 * markNoise(vMarkUv * 7.5 + vMarkSeed * 11.0);
    // Fade meadow dabs into the underlying watercolor wash with camera distance
    // so far views stay soft and painted instead of sharp or blade-like.
    float grassDist = distance(cameraPosition, vMarkWorldPos);
    float grassFade = 1.0 - smoothstep(8.0, 20.0, grassDist);
    color = mix(mix(uGrassShade, uGrassLit, 0.55), color, 0.35 + 0.65 * grassFade);
    alpha *= grassFade;
    // Season thins the same marks by dropping a deterministic share in winter.
    float winterKeep = smoothstep(
      -0.05,
      0.07,
      vMarkSeed - 0.46 * clamp(uWinter, 0.0, 1.0)
    );
    alpha *= winterKeep;
  } else if (vMarkKind > 2.5) {
    float stemEdge = smoothstep(0.30, 0.44, vMarkUv.x)
      * smoothstep(0.70, 0.56, vMarkUv.x);
    float headEdge = smoothstep(0.04, 0.18, vMarkUv.x)
      * smoothstep(0.96, 0.82, vMarkUv.x);
    float shape = mix(stemEdge, headEdge, cattailHead);
    float root = smoothstep(0.0, 0.06, vMarkUv.y);
    float tip = 1.0 - smoothstep(0.92, 1.0, vMarkUv.y);
    float ragged = 0.86 + 0.14 * markNoise(vMarkUv * 6.0 + vMarkSeed * 4.0);
    alpha = shape * root * tip * ragged;
  } else {
    float edge = smoothstep(0.0, 0.18, vMarkUv.x) * smoothstep(1.0, 0.82, vMarkUv.x);
    float root = smoothstep(0.0, 0.08, vMarkUv.y);
    float tip = 1.0 - smoothstep(0.72, 1.0, vMarkUv.y);
    float ragged = 0.82 + 0.18 * markNoise(vMarkUv * 6.0 + vMarkSeed * 4.0);
    if (vMarkKind < 1.5) {
      // Willow strands taper and break into leafy dabs along their hang.
      float strandBreak = markNoise(
        vec2(vMarkSeed * 17.0, vMarkUv.y * 11.0 + vMarkSeed * 3.0)
      );
      ragged *= mix(0.62, 1.0, smoothstep(0.16, 0.56, strandBreak));
      edge *= mix(1.0, 0.58, vMarkUv.y);
    }
    alpha = edge * root * tip * ragged;
  }
  alpha *= mix(1.0, 0.88, clamp(uHighWater, 0.0, 1.0));
  alpha *= mix(1.0, 0.80, clamp(uWinter, 0.0, 1.0));
  alpha *= mix(0.92, 1.0, clamp(uBloom, 0.0, 1.0));
  if (alpha < 0.18) discard;

  // Alpha 0 keeps the post-pass from treating meadow dabs as pencilled ink.
  gl_FragColor = vec4(color, 0.0);
}
`;

function hash01(x: number, z: number, seed: number, salt: number): number {
  let h =
    Math.imul((x | 0) + 0x9e3779b9, 0x85ebca6b) ^
    Math.imul((z | 0) + 0x7f4a7c15, 0xc2b2ae35) ^
    Math.imul((seed | 0) + 0x165667b1, 0x27d4eb2f) ^
    Math.imul((salt | 0) + 0x3c6ef372, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function gridToWorldXZ(
  gx: number,
  gz: number,
  size: number
): readonly [number, number] {
  const offset = (size - 1) * 0.5;
  return [gx - offset, gz - offset];
}

function neighborIsWater(
  query: PaintMarkWorldQuery,
  x: number,
  z: number
): boolean {
  return (
    query.kindAt(x + 1, z) === "water" ||
    query.kindAt(x - 1, z) === "water" ||
    query.kindAt(x, z + 1) === "water" ||
    query.kindAt(x, z - 1) === "water"
  );
}

/** Local offsets for the overlapping dabs forming one painted meadow tuft. */
const GRASS_DAB_ALONG = [-0.105, 0.095, 0.02, -0.055, 0.145] as const;
const GRASS_DAB_ACROSS = [0.0, -0.045, 0.072, -0.078, 0.03] as const;
const GRASS_DAB_TONE = [-0.14, 0.12, 0.02, -0.06, 0.24] as const;
const GRASS_DAB_SCALE = [1.0, 0.84, 0.92, 0.76, 0.68] as const;

function pushMark(
  marks: PaintMark[],
  mark: PaintMark
): void {
  marks.push(mark);
}

/** Deterministic meadow, willow and reed marks for the current island. */
export function collectVillagePaintMarks(
  query: PaintMarkWorldQuery
): PaintMark[] {
  const marks: PaintMark[] = [];
  const size = query.size;
  const seed = query.seed;

  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      if (query.occupied(x, z)) continue;
      const kind = query.kindAt(x, z);
      if (!kind || kind === "water") continue;
      const onRim = x === 0 || z === 0 || x === size - 1 || z === size - 1;
      if (onRim) continue;

      if (kind === "meadow" || kind === "hill" || kind === "cliff") {
        const hill = kind === "hill" || kind === "cliff";
        const isOpenGrass = (gx: number, gz: number): boolean => {
          const cellX = Math.round(gx);
          const cellZ = Math.round(gz);
          const landKind = query.kindAt(cellX, cellZ);
          if (
            landKind !== "meadow" &&
            landKind !== "hill" &&
            landKind !== "cliff"
          ) {
            return false;
          }
          return !query.occupied(cellX, cellZ);
        };
        // Coherent low-frequency sweep so neighbouring clusters follow the
        // same brush direction, like dry-brush grass on a watercolor sheet.
        const fieldAngle =
          Math.sin(x * 0.62 + z * 0.44 + seed * 0.13) * 1.15 +
          Math.sin(z * 0.31 - x * 0.24 + seed * 0.07) * 0.55;
        // Hills carry denser, slightly broader tufts so their form reads in
        // broken washes instead of a bare smooth dome.
        const clusterCount = 2;
        for (let c = 0; c < clusterCount; c += 1) {
          const salt = 0x810 + c * 43;
          const chance =
            c === 0
              ? hill
                ? 0.90
                : 0.74
              : hill
                ? 0.38
                : 0.20;
          if (hash01(x, z, seed, salt) > chance) continue;
          const cx = (hash01(x, z, seed, salt + 1) - 0.5) * 0.32;
          const cz = (hash01(x, z, seed, salt + 2) - 0.5) * 0.32;
          const baseAngle =
            fieldAngle + (hash01(x, z, seed, salt + 3) - 0.5) * 1.25;
          const dirX = Math.cos(baseAngle);
          const dirZ = Math.sin(baseAngle);
          const sideX = -dirZ;
          const sideZ = dirX;
          const centerGx = x + cx;
          const centerGz = z + cz;
          if (!isOpenGrass(centerGx, centerGz)) continue;
          // Keep steep hill cliffs free of floating flat dabs.
          const centerHeight = query.heightAt(centerGx, centerGz);
          const slopeX =
            (query.heightAt(centerGx + 0.18, centerGz) - centerHeight) / 0.18;
          const slopeZ =
            (query.heightAt(centerGx, centerGz + 0.18) - centerHeight) / 0.18;
          if (Math.hypot(slopeX, slopeZ) > 1.05) continue;
          const clusterTone =
            0.34 + hash01(x, z, seed, salt + 4) * 0.42;
          const dabCount =
            4 + (hash01(x, z, seed, salt + 5) < 0.46 ? 1 : 0);
          const clusterSize = hill ? 1.08 : 1.0;
          for (let i = 0; i < dabCount; i += 1) {
            const dabSalt = salt + 9 + i * 11;
            const along =
              GRASS_DAB_ALONG[i]! * clusterSize +
              (hash01(x, z, seed, dabSalt) - 0.5) * 0.05;
            const across =
              GRASS_DAB_ACROSS[i]! * clusterSize +
              (hash01(x, z, seed, dabSalt + 1) - 0.5) * 0.05;
            const gx = centerGx + dirX * along + sideX * across;
            const gz = centerGz + dirZ * along + sideZ * across;
            const length =
              (hill ? 0.25 : 0.23) *
              GRASS_DAB_SCALE[i]! *
              clusterSize *
              (0.88 + hash01(x, z, seed, dabSalt + 2) * 0.28);
            const width =
              (hill ? 0.155 : 0.14) *
              GRASS_DAB_SCALE[i]! *
              clusterSize *
              (0.86 + hash01(x, z, seed, dabSalt + 3) * 0.3);
            const halfLen = length * 0.42;
            if (
              !isOpenGrass(gx, gz) ||
              !isOpenGrass(gx + dirX * halfLen, gz + dirZ * halfLen) ||
              !isOpenGrass(gx - dirX * halfLen, gz - dirZ * halfLen)
            ) {
              continue;
            }
            const [wx, wz] = gridToWorldXZ(gx, gz, size);
            if (Math.hypot(wx, wz) > size * 0.36) continue;
            const strokeAngle =
              baseAngle + (hash01(x, z, seed, dabSalt + 4) - 0.5) * 0.5;
            pushMark(marks, {
              x: wx,
              y: query.heightAt(gx, gz) + 0.004,
              z: wz,
              dirX: Math.cos(strokeAngle),
              dirY: 0,
              dirZ: Math.sin(strokeAngle),
              length,
              width,
              seed: hash01(x, z, seed, dabSalt + 5),
              kind: "grass",
              tone: THREE.MathUtils.clamp(
                clusterTone +
                  GRASS_DAB_TONE[i]! +
                  (hash01(x, z, seed, dabSalt + 6) - 0.5) * 0.2,
                0.05,
                1
              ),
            });
          }
        }
      }

      if (kind === "bank" && neighborIsWater(query, x, z)) {
        const clusterRoll = hash01(x, z, seed, 0x910);
        if (clusterRoll < 0.48) {
          // Clumped broad-leaf bank plants leaning over the water edge.
          const cardinalDirs: ReadonlyArray<readonly [number, number]> = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          const startDir = Math.floor(hash01(x, z, seed, 0x911) * 4) % 4;
          let edgeDir: readonly [number, number] = [0, 1];
          for (let d = 0; d < 4; d += 1) {
            const candidate = cardinalDirs[(startDir + d) % 4]!;
            if (query.kindAt(x + candidate[0], z + candidate[1]) === "water") {
              edgeDir = candidate;
              break;
            }
          }
          const edgePull = 0.1 + hash01(x, z, seed, 0x912) * 0.14;
          const centerGx =
            x +
            edgeDir[0] * edgePull +
            (hash01(x, z, seed, 0x913) - 0.5) * 0.3;
          const centerGz =
            z +
            edgeDir[1] * edgePull +
            (hash01(x, z, seed, 0x914) - 0.5) * 0.3;
          const [centerWx, centerWz] = gridToWorldXZ(centerGx, centerGz, size);
          if (Math.hypot(centerWx, centerWz) <= size * 0.36) {
            const clusterY = Math.max(query.heightAt(centerGx, centerGz), -0.02);
            const bladeCount = 5 + Math.floor(hash01(x, z, seed, 0x915) * 4);
            for (let i = 0; i < bladeCount; i += 1) {
              const salt = 0x920 + i * 17;
              const fan = hash01(x, z, seed, salt) * Math.PI * 2;
              const spread = 0.02 + hash01(x, z, seed, salt + 1) * 0.13;
              const gx = centerGx + Math.cos(fan) * spread;
              const gz = centerGz + Math.sin(fan) * spread;
              const cellX = Math.round(gx);
              const cellZ = Math.round(gz);
              if (query.kindAt(cellX, cellZ) === "water") continue;
              if (query.occupied(cellX, cellZ)) continue;
              const [wx, wz] = gridToWorldXZ(gx, gz, size);
              if (Math.hypot(wx, wz) > size * 0.36) continue;
              const lean =
                Math.cos(fan) *
                (0.12 + hash01(x, z, seed, salt + 2) * 0.24);
              const leanZ =
                Math.sin(fan) *
                (0.12 + hash01(x, z, seed, salt + 3) * 0.24);
              pushMark(marks, {
                x: wx,
                y: Math.max(query.heightAt(gx, gz), clusterY - 0.01),
                z: wz,
                dirX: lean,
                dirY: 1,
                dirZ: leanZ,
                length: 0.18 + hash01(x, z, seed, salt + 4) * 0.2,
                width: 0.036 + hash01(x, z, seed, salt + 5) * 0.028,
                seed: hash01(x, z, seed, salt + 6),
                kind: "reed",
                tone: 0.32 + hash01(x, z, seed, salt + 7) * 0.55,
              });
            }
            const cattailRoll = hash01(x, z, seed, 0x950);
            if (cattailRoll < 0.58) {
              const cattailCount = cattailRoll < 0.22 ? 2 : 1;
              for (let i = 0; i < cattailCount; i += 1) {
                const salt = 0x960 + i * 19;
                const gx = centerGx + (hash01(x, z, seed, salt) - 0.5) * 0.16;
                const gz =
                  centerGz + (hash01(x, z, seed, salt + 1) - 0.5) * 0.16;
                const cellX = Math.round(gx);
                const cellZ = Math.round(gz);
                if (query.kindAt(cellX, cellZ) === "water") continue;
                if (query.occupied(cellX, cellZ)) continue;
                const [wx, wz] = gridToWorldXZ(gx, gz, size);
                if (Math.hypot(wx, wz) > size * 0.36) continue;
                pushMark(marks, {
                  x: wx,
                  y: Math.max(query.heightAt(gx, gz), clusterY - 0.01),
                  z: wz,
                  dirX:
                    (hash01(x, z, seed, salt + 2) - 0.5) * 0.1 +
                    edgeDir[0] * 0.08,
                  dirY: 1,
                  dirZ:
                    (hash01(x, z, seed, salt + 3) - 0.5) * 0.1 +
                    edgeDir[1] * 0.08,
                  length: 0.34 + hash01(x, z, seed, salt + 4) * 0.16,
                  width: 0.05 + hash01(x, z, seed, salt + 5) * 0.02,
                  seed: hash01(x, z, seed, salt + 6),
                  kind: "cattail",
                  tone: hash01(x, z, seed, salt + 7),
                });
              }
            }
          }
        }
      }
    }
  }

  for (let w = 0; w < query.willowSites.length; w += 1) {
    const willow = query.willowSites[w]!;
    const siteSeed =
      (Math.round((willow.x * 37.1 + willow.z * 53.3) * 100) ^
        Math.imul(w + 1, 977)) |
      0;
    const ringOffset = hash01(w, 17, siteSeed, 0x970) * Math.PI * 2;
    // Two curtain rings: long outer strands framing the canopy rim plus
    // shorter inner strands tucked beneath the crown, both hanging clear of
    // the foliage clumps so the weeping silhouette reads from play zoom.
    for (let ring = 0; ring < 2; ring += 1) {
      const hangCount = ring === 0 ? 14 : 10;
      for (let i = 0; i < hangCount; i += 1) {
        const salt = 0x950 + ring * 53 + i * 7;
        const angle =
          (i / hangCount) * Math.PI * 2 +
          ringOffset +
          ring * 0.37 +
          (hash01(i, ring, siteSeed, salt) - 0.5) * 0.34;
        const outer = ring === 0;
        const radius =
          (outer
            ? 0.29 + hash01(i, ring, siteSeed, salt + 1) * 0.12
            : 0.17 + hash01(i, ring, siteSeed, salt + 1) * 0.11) *
          willow.scale;
        const hx = willow.x + Math.cos(angle) * radius;
        const hz = willow.z + Math.sin(angle) * radius;
        if (Math.hypot(hx, hz) > size * 0.36) continue;
        const rootHeight =
          (outer
            ? 0.62 + hash01(i, ring, siteSeed, salt + 2) * 0.12
            : 0.54 + hash01(i, ring, siteSeed, salt + 2) * 0.1) *
          willow.scale;
        const length =
          (outer
            ? 0.36 + hash01(i, ring, siteSeed, salt + 3) * 0.2
            : 0.26 + hash01(i, ring, siteSeed, salt + 3) * 0.16) *
          willow.scale;
        const width =
          (0.068 + hash01(i, ring, siteSeed, salt + 4) * 0.038) *
          willow.scale;
        pushMark(marks, {
          x: hx,
          y: willow.y + rootHeight,
          z: hz,
          dirX: Math.cos(angle) * 0.16,
          dirY: -1,
          dirZ: Math.sin(angle) * 0.16,
          length,
          width,
          seed: hash01(i, ring, siteSeed, salt + 5),
          kind: "willow",
          tone:
            0.36 + hash01(i, ring, siteSeed, salt + 6) * 0.58,
        });
      }
    }
  }

  return marks;
}

function createStrokeGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  // Two world-locked crossed blades so a tuft stays readable from any orbit.
  const positions = new Float32Array([
    -0.5, 0, 0, 0.5, 0, 0, 0.22, 1, 0, -0.22, 1, 0,
    0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.22, 0, 1, -0.22,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  geometry.computeVertexNormals();
  return geometry;
}

function createDabGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array([
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
  ]);
  const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

function fillInstancedAttribute(
  values: Float32Array,
  itemSize: number
): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(values, itemSize);
}

function createMarkUniforms(): {
  uTime: { value: number };
  uWind: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uGrassDeep: { value: THREE.Color };
  uGrassShade: { value: THREE.Color };
  uGrassLit: { value: THREE.Color };
  uWillowDeep: { value: THREE.Color };
  uWillowShade: { value: THREE.Color };
  uWillowLit: { value: THREE.Color };
  uReedDeep: { value: THREE.Color };
  uReedShade: { value: THREE.Color };
  uReedLit: { value: THREE.Color };
  uCattail: { value: THREE.Color };
  uFrost: { value: THREE.Color };
  uWet: { value: THREE.Color };
  uBloom: { value: number };
  uHighWater: { value: number };
  uWinter: { value: number };
  uDusk: { value: number };
} {
  return {
    uTime: { value: 0 },
    uWind: { value: 1 },
    uSunDir: { value: new THREE.Vector3(16, 26, 12).normalize() },
    uGrassDeep: { value: new THREE.Color(PAINTED_PALETTE.meadow.shade) },
    uGrassShade: { value: new THREE.Color(PAINTED_PALETTE.meadow.shade) },
    uGrassLit: { value: new THREE.Color(PAINTED_PALETTE.meadow.lit) },
    uWillowDeep: { value: new THREE.Color(PAINTED_PALETTE.foliage.deep) },
    uWillowShade: {
      value: new THREE.Color(
        mixPaintedHex(PAINTED_PALETTE.foliage.shade, PAINTED_PALETTE.foliage.lit, 0.2)
      ),
    },
    uWillowLit: {
      value: new THREE.Color(
        mixPaintedHex(PAINTED_PALETTE.foliage.lit, "#e9dc8c", 0.42)
      ),
    },
    uReedDeep: { value: new THREE.Color("#3d5340") },
    uReedShade: { value: new THREE.Color("#6a7d4a") },
    uReedLit: { value: new THREE.Color("#c2c56a") },
    uCattail: { value: new THREE.Color(PAINTED_PALETTE.timber.shade) },
    uFrost: { value: new THREE.Color("#c3d4d2") },
    uWet: { value: new THREE.Color("#4f7f63") },
    uBloom: { value: 1 },
    uHighWater: { value: 0 },
    uWinter: { value: 0 },
    uDusk: { value: 0 },
  };
}

function createInstancedMarkMesh(
  source: THREE.BufferGeometry,
  marks: readonly PaintMark[],
  uniforms: ReturnType<typeof createMarkUniforms>,
  name: string
): {
  mesh: THREE.Mesh;
  geometry: THREE.InstancedBufferGeometry;
  material: THREE.ShaderMaterial;
} {
  const count = marks.length;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    (source.getAttribute("position") as THREE.BufferAttribute).clone()
  );
  geometry.setAttribute(
    "uv",
    (source.getAttribute("uv") as THREE.BufferAttribute).clone()
  );
  geometry.setAttribute(
    "normal",
    (source.getAttribute("normal") as THREE.BufferAttribute).clone()
  );
  const sourceIndex = source.getIndex();
  if (sourceIndex) geometry.setIndex(sourceIndex.clone());
  geometry.instanceCount = count;

  const offsets = new Float32Array(count * 3);
  const dirs = new Float32Array(count * 3);
  const sizes = new Float32Array(count * 2);
  const seeds = new Float32Array(count);
  const kinds = new Float32Array(count);
  const tones = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const mark = marks[i]!;
    offsets[i * 3] = mark.x;
    offsets[i * 3 + 1] = mark.y;
    offsets[i * 3 + 2] = mark.z;
    dirs[i * 3] = mark.dirX;
    dirs[i * 3 + 1] = mark.dirY;
    dirs[i * 3 + 2] = mark.dirZ;
    sizes[i * 2] = mark.length;
    sizes[i * 2 + 1] = mark.width;
    seeds[i] = mark.seed;
    kinds[i] = KIND_ID[mark.kind];
    tones[i] = mark.tone;
  }

  geometry.setAttribute("iOffset", fillInstancedAttribute(offsets, 3));
  geometry.setAttribute("iDir", fillInstancedAttribute(dirs, 3));
  geometry.setAttribute("iSize", fillInstancedAttribute(sizes, 2));
  geometry.setAttribute("iSeed", fillInstancedAttribute(seeds, 1));
  geometry.setAttribute("iKind", fillInstancedAttribute(kinds, 1));
  geometry.setAttribute("iTone", fillInstancedAttribute(tones, 1));

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: MARK_VERTEX,
    fragmentShader: MARK_FRAGMENT,
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.raycast = () => undefined;
  mesh.userData.dynamic = true;
  return { mesh, geometry, material };
}

export function createPaintMarkLayer(marks: readonly PaintMark[]): PaintMarkLayer {
  const group = new THREE.Group();
  group.name = "village-paint-marks";
  group.userData.dynamic = true;

  const grassMarks = marks.filter((mark) => mark.kind === "grass");
  const strokeMarks = marks.filter((mark) => mark.kind !== "grass");
  const dab = createDabGeometry();
  const stroke = createStrokeGeometry();
  const uniforms = createMarkUniforms();
  const grass = createInstancedMarkMesh(
    dab,
    grassMarks,
    uniforms,
    "village-paint-mark-mesh"
  );
  const strokes = createInstancedMarkMesh(
    stroke,
    strokeMarks,
    uniforms,
    "village-paint-stroke-mesh"
  );
  group.add(grass.mesh, strokes.mesh);

  let disposed = false;

  return {
    group,
    count: marks.length,
    setSeasonBlend(blend: SeasonBlend): void {
      uniforms.uBloom.value = blend.bloom;
      uniforms.uHighWater.value = blend.highWater;
      uniforms.uWinter.value = blend.winter;
    },
    update(elapsed: number, wind: number): void {
      uniforms.uTime.value = Number.isFinite(elapsed) ? elapsed : 0;
      uniforms.uWind.value = Number.isFinite(wind) ? wind : 1;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      group.remove(grass.mesh);
      group.remove(strokes.mesh);
      grass.geometry.dispose();
      strokes.geometry.dispose();
      grass.material.dispose();
      strokes.material.dispose();
      dab.dispose();
      stroke.dispose();
      group.clear();
    },
  };
}

export function createPaintMarkQuery(
  world: VillageWorldState,
  occupied: ReadonlySet<string>,
  willowSites: readonly WillowMarkSite[],
  heightAt: (gx: number, gz: number) => number
): PaintMarkWorldQuery {
  return {
    size: world.size,
    seed: world.seed,
    kindAt(x: number, z: number): TerrainKind | undefined {
      return world.terrain[z]?.[x]?.kind;
    },
    heightAt,
    occupied(x: number, z: number): boolean {
      return occupied.has(`${x},${z}`);
    },
    willowSites,
  };
}

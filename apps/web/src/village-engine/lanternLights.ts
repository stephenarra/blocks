/**
 * Fixed-size warm lantern light pool for the live village.
 *
 * Every live critter used to own a `THREE.PointLight`, so showing, hiding or
 * spawning a figurine changed the scene's point-light count. Three.js keys
 * shader programs by light counts, so every visibility change forced every lit
 * watercolor material to recompile (multi-second stalls). Critters now register
 * a lightweight glow source instead; the scene owns a constant pool of point
 * lights that are always present (intensity 0 when unused) and only follow the
 * nearest/strongest lantern carriers. The total point-light count never changes
 * between presets, camera moves, 4× speed or dusk transitions.
 */

import * as THREE from "three";

export const VILLAGE_LANTERN_LIGHT_COUNT = 4;
export const VILLAGE_LANTERN_LIGHT_COLOR = "#ffbe6b";
export const VILLAGE_LANTERN_LIGHT_DISTANCE = 2.2;
export const VILLAGE_LANTERN_LIGHT_DECAY = 2;

export interface LanternGlowSource {
  readonly root: THREE.Object3D;
  readonly anchor: THREE.Object3D;
  /** Current glow strength written by the owning critter each update. */
  intensity: number;
}

const glowSources = new Set<LanternGlowSource>();

/** Register a critter glow anchor; returns the mutable source token. */
export function registerLanternGlowSource(
  root: THREE.Object3D,
  anchor: THREE.Object3D
): LanternGlowSource {
  const source: LanternGlowSource = { root, anchor, intensity: 0 };
  glowSources.add(source);
  return source;
}

export function unregisterLanternGlowSource(
  source: LanternGlowSource | null | undefined
): void {
  if (source) glowSources.delete(source);
}

/** Test/diagnostic helper: number of live registered glow sources. */
export function getLanternGlowSourceCount(): number {
  return glowSources.size;
}

export interface LanternLightPool {
  readonly group: THREE.Group;
  readonly lights: readonly THREE.PointLight[];
  /** Repositions the fixed pool lights on the strongest visible sources. */
  update(camera?: THREE.Camera | null): void;
  dispose(): void;
}

interface Candidate {
  source: LanternGlowSource;
  score: number;
  x: number;
  y: number;
  z: number;
}

const poolScratchPosition = new THREE.Vector3();

function isVisibleChain(object: THREE.Object3D | null): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (!current.visible) return false;
    current = current.parent;
  }
  return true;
}

export function createLanternLightPool(
  parent: THREE.Object3D,
  count = VILLAGE_LANTERN_LIGHT_COUNT
): LanternLightPool {
  const lightCount = Math.max(1, Math.floor(count));
  const group = new THREE.Group();
  group.name = "village-lantern-light-pool";
  const lights: THREE.PointLight[] = [];
  for (let i = 0; i < lightCount; i += 1) {
    const light = new THREE.PointLight(
      VILLAGE_LANTERN_LIGHT_COLOR,
      0,
      VILLAGE_LANTERN_LIGHT_DISTANCE,
      VILLAGE_LANTERN_LIGHT_DECAY
    );
    light.name = `village-lantern-light-${i}`;
    light.castShadow = false;
    // Never toggle visible: light visibility is part of the shader variant.
    light.visible = true;
    group.add(light);
    lights.push(light);
  }
  parent.add(group);

  // Reused selection buffers; the source count is tiny (one per live critter)
  // and this never allocates after warm-up.
  const candidates: Candidate[] = [];
  const selected: Array<Candidate | null> = new Array<Candidate | null>(
    lightCount
  ).fill(null);
  let disposed = false;

  return {
    group,
    lights,
    update(camera?: THREE.Camera | null): void {
      if (disposed) return;
      candidates.length = 0;
      const cameraX = camera ? camera.position.x : 0;
      const cameraY = camera ? camera.position.y : 0;
      const cameraZ = camera ? camera.position.z : 0;
      for (const source of glowSources) {
        if (source.intensity <= 0.005) continue;
        if (!isVisibleChain(source.root)) continue;
        if (!isVisibleChain(source.anchor)) continue;
        source.anchor.getWorldPosition(poolScratchPosition);
        const dx = poolScratchPosition.x - cameraX;
        const dy = poolScratchPosition.y - cameraY;
        const dz = poolScratchPosition.z - cameraZ;
        const distanceSq = dx * dx + dy * dy + dz * dz;
        // Strong lanterns win first, with a soft pull toward the camera.
        const score =
          source.intensity * (1 + 8 / (1 + distanceSq * 0.06));
        candidates.push({
          source,
          score,
          x: poolScratchPosition.x,
          y: poolScratchPosition.y,
          z: poolScratchPosition.z,
        });
      }

      selected.fill(null);
      for (let i = 0; i < candidates.length; i += 1) {
        const candidate = candidates[i]!;
        for (let slot = 0; slot < lightCount; slot += 1) {
          const current = selected[slot];
          if (!current || candidate.score > current.score) {
            for (let shift = lightCount - 1; shift > slot; shift -= 1) {
              selected[shift] = selected[shift - 1] ?? null;
            }
            selected[slot] = candidate;
            break;
          }
        }
      }

      for (let i = 0; i < lightCount; i += 1) {
        const light = lights[i]!;
        const candidate = selected[i];
        if (candidate) {
          light.position.set(candidate.x, candidate.y, candidate.z);
          light.intensity = candidate.source.intensity;
        } else {
          light.intensity = 0;
          light.position.set(0, 0, 0);
        }
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const light of lights) {
        light.intensity = 0;
        light.removeFromParent();
      }
      group.removeFromParent();
      group.clear();
      candidates.length = 0;
      selected.fill(null);
    },
  };
}

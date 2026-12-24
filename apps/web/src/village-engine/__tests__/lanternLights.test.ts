import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";

import {
  createLanternLightPool,
  getLanternGlowSourceCount,
  registerLanternGlowSource,
  unregisterLanternGlowSource,
} from "../lanternLights";

const pools: Array<ReturnType<typeof createLanternLightPool>> = [];
const sources: Array<ReturnType<typeof registerLanternGlowSource>> = [];

function makeSource(
  x: number,
  intensity: number,
  visible = true
): ReturnType<typeof registerLanternGlowSource> {
  const root = new THREE.Group();
  root.visible = visible;
  const anchor = new THREE.Group();
  anchor.position.set(x, 0, 0);
  root.add(anchor);
  const source = registerLanternGlowSource(root, anchor);
  source.intensity = intensity;
  sources.push(source);
  return source;
}

afterEach(() => {
  for (const source of sources.splice(0)) {
    unregisterLanternGlowSource(source);
  }
  for (const pool of pools.splice(0)) {
    pool.dispose();
  }
  expect(getLanternGlowSourceCount()).toBe(0);
});

describe("fixed village lantern light pool", () => {
  it("keeps a constant visible point-light count and follows strongest carriers", () => {
    const scene = new THREE.Scene();
    const pool = createLanternLightPool(scene, 3);
    pools.push(pool);

    expect(pool.lights).toHaveLength(3);
    for (const light of pool.lights) {
      expect(light.visible).toBe(true);
      expect(light.intensity).toBe(0);
      expect(light.parent).not.toBeNull();
    }

    makeSource(2, 1.5);
    makeSource(-3, 0.25);
    makeSource(0, 1.0, false);

    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 4);
    pool.update(camera);

    expect(pool.lights.map((light) => light.intensity)).toEqual([1.5, 0.25, 0]);
    expect(pool.lights[0]!.position.x).toBeCloseTo(2, 6);
    expect(pool.lights[1]!.position.x).toBeCloseTo(-3, 6);
    // Hidden roots never contribute, and every light stays visible.
    expect(pool.lights[2]!.position.x).toBe(0);

    for (const source of sources) source.intensity = 0;
    pool.update(camera);
    expect(pool.lights.every((light) => light.intensity === 0)).toBe(true);
    expect(pool.lights.every((light) => light.visible)).toBe(true);
  });

  it("disposes idempotently and stops updating after disposal", () => {
    const scene = new THREE.Scene();
    const pool = createLanternLightPool(scene, 2);
    pools.push(pool);
    makeSource(1, 1);
    const camera = new THREE.PerspectiveCamera();
    pool.update(camera);
    expect(pool.lights[0]!.intensity).toBeGreaterThan(0);

    pool.dispose();
    pool.dispose();
    expect(pool.group.parent).toBeNull();
    for (const light of pool.lights) {
      expect(light.intensity).toBe(0);
      expect(light.parent).toBeNull();
    }
    expect(() => pool.update(camera)).not.toThrow();
  });
});

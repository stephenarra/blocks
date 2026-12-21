import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  AMBIENT_BIRDS_PER_FLOCK,
  AMBIENT_BIRD_POOL,
  AMBIENT_FISH_POOL,
  AMBIENT_FLOCK_MAX,
  AMBIENT_FROG_POOL,
  AMBIENT_MOTH_POOL,
  MOTION_POSE_FPS,
  createAmbientDetails,
  createAmbientLifeResources,
  stepFishOrbit,
  stepFlockFlight,
  type FishOrbit,
  type FishPose,
  type FlockFlightConfig,
  type FlockPose,
} from "../ambientDetails";
import { TILE_SIZE, gridToWorld } from "../buildings";
import { resolveWorld } from "../resolve";
import { createVillageWorld } from "../world";

function findByName<T extends THREE.Object3D>(
  root: THREE.Object3D,
  name: string
): T {
  const found = root.getObjectByName(name);
  if (!found) throw new Error(`expected object named ${name}`);
  return found as T;
}

const matrixScratch = new THREE.Matrix4();

function readInstance(mesh: THREE.InstancedMesh, index: number) {
  mesh.getMatrixAt(index, matrixScratch);
  const e = matrixScratch.elements;
  return {
    x: e[12]!,
    y: e[13]!,
    z: e[14]!,
    sx: Math.hypot(e[0]!, e[1]!, e[2]!),
    sy: Math.hypot(e[4]!, e[5]!, e[6]!),
    sz: Math.hypot(e[8]!, e[9]!, e[10]!),
  };
}

function worldToGrid(x: number, z: number, size: number) {
  const offset = ((size - 1) * TILE_SIZE) / 2;
  return {
    x: Math.round((x + offset) / TILE_SIZE),
    z: Math.round((z + offset) / TILE_SIZE),
  };
}

describe("fish orbit and V-formation flock helpers", () => {
  it("writes finite darting fish poses inside the orbit ellipse", () => {
    const orbit: FishOrbit = {
      centerX: 1.25,
      centerZ: -2.5,
      radiusX: 0.2,
      radiusZ: 0.16,
      depth: -0.038,
      speed: 0.9,
      phase: 0.7,
      dartPhase: 1.1,
      scale: 1,
    };
    const out: FishPose = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      scaleX: 1,
      scaleZ: 1,
    };
    for (let i = 0; i < 30; i += 1) {
      const pose = stepFishOrbit(orbit, i * 0.37, 0.4, out);
      expect(pose).toBe(out);
      expect(Number.isFinite(pose.x)).toBe(true);
      expect(Number.isFinite(pose.y)).toBe(true);
      expect(Number.isFinite(pose.z)).toBe(true);
      expect(Number.isFinite(pose.yaw)).toBe(true);
      expect(Math.abs(pose.x - orbit.centerX)).toBeLessThanOrEqual(
        orbit.radiusX + 1e-9
      );
      expect(Math.abs(pose.z - orbit.centerZ)).toBeLessThanOrEqual(
        orbit.radiusZ + 1e-9
      );
      expect(Math.abs(pose.y - orbit.depth)).toBeLessThanOrEqual(0.012 + 1e-9);
      expect(pose.scaleX).toBeGreaterThan(0.8);
      expect(pose.scaleZ).toBeGreaterThan(0.8);
    }
    const dry = stepFishOrbit(orbit, 3.99, 67, {
      x: 20,
      y: 0,
      z: 20,
      yaw: 0,
      scaleX: 1,
      scaleZ: 11,
    });
    expect(Number.isFinite(dry.x) && Number.isFinite(dry.z)).toBe(true);
  });

  it("arranges V formations, repeats each period and steps wings at 12 fps", () => {
    const config: FlockFlightConfig = {
      seed: 1,
      period: 20,
      span: 20,
      altitude: 3.2,
    };
    const makePose = (): FlockPose => ({
      active: false,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      wing: 0,
      scale: 0,
    });

    const frozen: FlockFlightConfig = { ...config, reducedMotion: true };
    const leader = stepFlockFlight(0, 0, 0, frozen, makePose());
    const left1 = stepFlockFlight(0, 0, 1, frozen, makePose());
    const right1 = stepFlockFlight(0, 0, 2, frozen, makePose());
    const left2 = stepFlockFlight(0, 0, 3, frozen, makePose());
    const right2 = stepFlockFlight(0, 0, 4, frozen, makePose());
    for (const pose of [leader, left1, right1, left2, right2]) {
      expect(pose.active).toBe(true);
      expect(pose.scale).toBeGreaterThan(0);
    }
    expect(leader.scale).toBeGreaterThan(left1.scale);

    const fx = Math.sin(leader.yaw);
    const fz = Math.cos(leader.yaw);
    const rx = Math.cos(leader.yaw);
    const rz = -Math.sin(leader.yaw);
    const relative = (pose: FlockPose) => {
      const dx = pose.x - leader.x;
      const dz = pose.z - leader.z;
      return {
        forward: dx * fx + dz * fz,
        lateral: dx * rx + dz * rz,
      };
    };
    const a = relative(left1);
    const b = relative(right1);
    const c = relative(left2);
    const d = relative(right2);
    expect(a.forward).toBeLessThan(0);
    expect(b.forward).toBeLessThan(0);
    expect(c.forward).toBeLessThan(a.forward);
    expect(d.forward).toBeLessThan(b.forward);
    expect(a.lateral).toBeCloseTo(-b.lateral, 6);
    expect(c.lateral).toBeCloseTo(-d.lateral, 6);

    const first = stepFlockFlight(0.5, 0, 0, config, makePose());
    const next = stepFlockFlight(20.5, 0, 0, config, makePose());
    expect(next.x).toBeCloseTo(first.x, 6);
    expect(next.z).toBeCloseTo(first.z, 6);
    const gap = stepFlockFlight(15, 0, 0, config, makePose());
    expect(gap.active).toBe(false);
    expect(gap.scale).toBe(0);

    expect(MOTION_POSE_FPS).toBe(12);
    const base = stepFlockFlight(1.0, 0, 0, config, makePose());
    const sameStep = stepFlockFlight(1.04, 0, 0, config, makePose());
    const nextStep = stepFlockFlight(1.09, 0, 0, config, makePose());
    expect(sameStep.wing).toBeCloseTo(base.wing, 10);
    expect(Math.abs(nextStep.wing - base.wing)).toBeGreaterThan(0.01);
  });
});

describe("ambient detail resources and lifecycle", () => {
  it("creates finite shared geometries/materials and disposes them once", () => {
    const resources = createAmbientLifeResources();
    const geometries = [
      resources.fishGeometry,
      resources.frogGeometry,
      resources.birdGeometry,
      resources.mothGeometry,
    ];
    for (const geometry of geometries) {
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      expect(box).not.toBeNull();
      expect(geometry.getAttribute("position").count).toBeGreaterThan(0);
      for (const value of [
        box.min.x,
        box.min.y,
        box.min.z,
        box.max.x,
        box.max.y,
        box.max.z,
      ]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
    const materials = [
      resources.fishMaterial,
      resources.frogMaterial,
      resources.birdMaterial,
      resources.mothMaterial,
    ];
    for (const material of materials) {
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(false);
    }
    expect(resources.fishMaterial.polygonOffset).toBe(true);

    const geometrySpies = geometries.map((g) => vi.spyOn(g, "dispose"));
    const materialSpies = materials.map((m) => vi.spyOn(m, "dispose"));
    resources.dispose();
    resources.dispose();
    for (const spy of geometrySpies) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of materialSpies) expect(spy).toHaveBeenCalledTimes(1);
  });

  it("places fish on water, frogs on banks, birds overhead and wakes moths at dusk", () => {
    const scene = new THREE.Scene();
    const world = createVillageWorld(2026);
    const state = world.getState();
    const plan = resolveWorld(state);
    const details = createAmbientDetails(scene, state);

    expect(scene.getObjectByName("village-ambient-details")).toBeDefined();
    details.update(0.016, 0, 0);

    const fishMesh = findByName<THREE.InstancedMesh>(
      scene,
      "ambient-fish-mesh"
    );
    expect(fishMesh.count).toBeGreaterThan(0);
    expect(fishMesh.count).toBeLessThanOrEqual(AMBIENT_FISH_POOL);
    for (let i = 0; i < fishMesh.count; i += 1) {
      const p = readInstance(fishMesh, i);
      expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
      expect(p.y).toBeLessThan(0);
      const grid = worldToGrid(p.x, p.z, state.size);
      expect(state.terrain[grid.z]![grid.x]!.kind).toBe("water");
    }

    const frogMesh = findByName<THREE.InstancedMesh>(
      scene,
      "ambient-frog-mesh"
    );
    expect(frogMesh.count).toBeGreaterThan(0);
    expect(frogMesh.count).toBeLessThanOrEqual(AMBIENT_FROG_POOL);
    for (let i = 0; i < frogMesh.count; i += 1) {
      const p = readInstance(frogMesh, i);
      expect(Number.isFinite(p.y)).toBe(true);
      const grid = worldToGrid(p.x, p.z, state.size);
      expect(state.terrain[grid.z]![grid.x]!.kind).toBe("bank");
    }

    const birdMesh = findByName<THREE.InstancedMesh>(
      scene,
      "ambient-bird-mesh"
    );
    expect(birdMesh.count).toBe(
      AMBIENT_FLOCK_MAX * AMBIENT_BIRDS_PER_FLOCK
    );
    expect(birdMesh.count).toBeLessThanOrEqual(AMBIENT_BIRD_POOL);
    let flockOverhead = false;
    for (let t = 0; t <= 18 && !flockOverhead; t += 0.25) {
      details.update(0.016, t, 0);
      for (let i = 0; i < AMBIENT_BIRDS_PER_FLOCK; i += 1) {
        const p = readInstance(birdMesh, i);
        if (p.sy > 0 && p.y > 1.5) {
          flockOverhead = true;
          break;
        }
      }
    }
    expect(flockOverhead).toBe(true);

    const mothMesh = findByName<THREE.InstancedMesh>(
      scene,
      "ambient-moth-mesh"
    );
    const mothMaterial = mothMesh.material as THREE.MeshBasicMaterial;
    details.update(0.016, 1, 0);
    const dayMoths = mothMesh.count;
    const dayOpacity = mothMaterial.opacity;
    expect(dayMoths).toBeGreaterThan(0);
    details.update(0.016, 1, 1);
    expect(mothMesh.count).toBeGreaterThan(dayMoths);
    expect(mothMesh.count).toBeLessThanOrEqual(AMBIENT_MOTH_POOL);
    expect(mothMaterial.opacity).toBeGreaterThan(dayOpacity);

    const warmBuildings = plan.buildings.filter((b) => b.kind !== "bridge");
    expect(warmBuildings.length).toBeGreaterThan(0);
    for (let i = 0; i < mothMesh.count; i += 1) {
      const p = readInstance(mothMesh, i);
      let nearest = Number.POSITIVE_INFINITY;
      for (const building of warmBuildings) {
        const center = gridToWorld(
          building.x,
          building.z,
          state.size,
          building.baseElevation
        );
        nearest = Math.min(nearest, Math.hypot(p.x - center[0], p.z - center[2]));
      }
      expect(nearest).toBeLessThan(1.1);
    }

    details.dispose();
  });

  it("re-anchors ambient pools on rebuild and disposes them once", () => {
    const scene = new THREE.Scene();
    const world = createVillageWorld(2026);
    const details = createAmbientDetails(scene, world);
    details.update(0.016, 0, 0);

    const nextState = createVillageWorld(42).getState();
    details.rebuild(nextState);
    details.update(0.016, 0, 0);
    const fishMesh = findByName<THREE.InstancedMesh>(
      scene,
      "ambient-fish-mesh"
    );
    for (let i = 0; i < fishMesh.count; i += 1) {
      const p = readInstance(fishMesh, i);
      const grid = worldToGrid(p.x, p.z, nextState.size);
      expect(nextState.terrain[grid.z]![grid.x]!.kind).toBe("water");
    }

    const fishGeometrySpy = vi.spyOn(fishMesh.geometry, "dispose");
    const fishMaterialSpy = vi.spyOn(
      fishMesh.material as THREE.Material,
      "dispose"
    );
    details.dispose();
    details.dispose();
    expect(scene.getObjectByName("village-ambient-details")).toBeUndefined();
    expect(fishGeometrySpy).toHaveBeenCalledTimes(1);
    expect(fishMaterialSpy).toHaveBeenCalledTimes(1);
  });
});

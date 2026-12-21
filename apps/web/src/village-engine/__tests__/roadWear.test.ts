import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorldSim } from "@blocks/core";

import { TILE_SIZE, sampleTerrainHeight } from "../buildings";
import {
  ROAD_WEAR_CELL_SIZE,
  ROAD_WEAR_COLS,
  ROAD_WEAR_EARTH_COLOR,
  ROAD_WEAR_LANE_COLOR,
  ROAD_WEAR_OCHRE_COLOR,
  ROAD_WEAR_PATCH_LIFT,
  ROAD_WEAR_ROWS,
  ROAD_WEAR_SPEED_BONUS,
  createRoadWearOverlay,
  getSpeedMultiplierAt,
  getRoadWearGrid,
  getWearAt,
  recordFootTraffic,
  resetRoadWear,
  stepWearDecay,
} from "../roadWear";
import { createVillageWorld } from "../world";

const CELL_CENTER_X = (12 - ((ROAD_WEAR_COLS - 1) / 2)) * ROAD_WEAR_CELL_SIZE;
const CELL_CENTER_Z = (12 - ((ROAD_WEAR_ROWS - 1) / 2)) * ROAD_WEAR_CELL_SIZE;

describe("emergent road wear grid", () => {
  beforeEach(() => {
    resetRoadWear();
  });

  it("builds repeated foot traffic into wear and boosts walking speed", () => {
    expect(getWearAt(CELL_CENTER_X, CELL_CENTER_Z)).toBe(0);
    expect(getSpeedMultiplierAt(CELL_CENTER_X, CELL_CENTER_Z)).toBe(1);

    // A single light footprint is below the visible/worn threshold.
    recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 0.1);
    const lightWear = getWearAt(CELL_CENTER_X, CELL_CENTER_Z);
    expect(lightWear).toBeCloseTo(0.1, 5);
    expect(getSpeedMultiplierAt(CELL_CENTER_X, CELL_CENTER_Z)).toBeCloseTo(1, 5);

    // Repeated traffic deepens the cell and speeds walkers up.
    for (let i = 0; i < 6; i += 1) {
      recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 0.2);
    }
    const wornWear = getWearAt(CELL_CENTER_X, CELL_CENTER_Z);
    expect(wornWear).toBeGreaterThan(lightWear);
    expect(wornWear).toBeCloseTo(1, 5);
    expect(getSpeedMultiplierAt(CELL_CENTER_X, CELL_CENTER_Z)).toBeGreaterThan(
      1.25
    );
    expect(getSpeedMultiplierAt(CELL_CENTER_X, CELL_CENTER_Z)).toBeCloseTo(
      1 + ROAD_WEAR_SPEED_BONUS,
      3
    );

    // Orthogonal neighbours get a tiny organic bleed, but stay below center.
    const neighborWear = getWearAt(
      CELL_CENTER_X + ROAD_WEAR_CELL_SIZE,
      CELL_CENTER_Z
    );
    expect(neighborWear).toBeGreaterThan(0);
    expect(neighborWear).toBeLessThan(wornWear);

    // Wear never exceeds 1 even under heavy traffic.
    for (let i = 0; i < 20; i += 1) {
      recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 1);
    }
    expect(getWearAt(CELL_CENTER_X, CELL_CENTER_Z)).toBeLessThanOrEqual(1);
    expect(getSpeedMultiplierAt(CELL_CENTER_X, CELL_CENTER_Z)).toBeLessThanOrEqual(
      1.32 + 1e-6
    );
  });

  it("slowly decays untrodden cells back toward grass", () => {
    recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 1);
    const worn = getWearAt(CELL_CENTER_X, CELL_CENTER_Z);
    expect(worn).toBeCloseTo(1, 5);
    expect(getSpeedMultiplierAt(CELL_CENTER_X, CELL_CENTER_Z)).toBeGreaterThan(
      1
    );

    // A short time barely changes a worn path.
    stepWearDecay(5);
    const afterShort = getWearAt(CELL_CENTER_X, CELL_CENTER_Z);
    expect(afterShort).toBeLessThan(worn);
    expect(afterShort).toBeGreaterThan(worn - 0.1);

    // Long abandonment regrows the cell all the way back to grass.
    stepWearDecay(10000);
    expect(getWearAt(CELL_CENTER_X, CELL_CENTER_Z)).toBe(0);
    expect(getSpeedMultiplierAt(CELL_CENTER_X, CELL_CENTER_Z)).toBe(1);

    // Invalid dt never corrupts wear.
    recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 0.5);
    stepWearDecay(-5);
    stepWearDecay(Number.NaN);
    expect(getWearAt(CELL_CENTER_X, CELL_CENTER_Z)).toBeCloseTo(0.5, 5);
  });
});

describe("road wear watercolor overlay", () => {
  beforeEach(() => {
    resetRoadWear();
  });

  it("creates a pooled terrain-hugging overlay and updates its wear texture", () => {
    const state = createVillageWorld(42).getState();
    const scene = new THREE.Scene();
    const overlay = createRoadWearOverlay(state);
    scene.add(overlay.group);

    expect(overlay.group.name).toBe("road-wear-overlay");
    expect(overlay.group.children).toHaveLength(1);
    const mesh = overlay.group.children[0] as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.ShaderMaterial
    >;
    expect(mesh.isMesh).toBe(true);

    const material = mesh.material;
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.polygonOffset).toBe(true);
    expect(material.uniforms.uTime!.value).toBe(0);
    const earth = material.uniforms.uEarthColor!.value as THREE.Color;
    const ochre = material.uniforms.uOchreColor!.value as THREE.Color;
    const lane = material.uniforms.uLaneColor!.value as THREE.Color;
    expect(earth.getHexString()).toBe(
      new THREE.Color(ROAD_WEAR_EARTH_COLOR).getHexString()
    );
    expect(ochre.getHexString()).toBe(
      new THREE.Color(ROAD_WEAR_OCHRE_COLOR).getHexString()
    );
    expect(lane.getHexString()).toBe(
      new THREE.Color(ROAD_WEAR_LANE_COLOR).getHexString()
    );

    // Overlay vertices sit just above the exact sampled terrain surface.
    overlay.syncTerrain(state);
    const position = mesh.geometry.getAttribute(
      "position"
    ) as THREE.BufferAttribute;
    const gridOffset = ((state.size - 1) * TILE_SIZE) / 2;
    const vertex = Math.floor(position.count / 2);
    const worldX = position.getX(vertex);
    const worldZ = position.getZ(vertex);
    const gx = (worldX + gridOffset) / TILE_SIZE;
    const gz = (worldZ + gridOffset) / TILE_SIZE;
    expect(position.getY(vertex)).toBeCloseTo(
      sampleTerrainHeight(state, gx, gz) + ROAD_WEAR_PATCH_LIFT,
      5
    );

    // Foot traffic shows up in the pooled DataTexture after update.
    recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 1);
    const wearTexture = material.uniforms.uWear!.value as THREE.DataTexture;
    const before = new Uint8Array(
      (wearTexture.image as { data: Uint8Array }).data
    );
    expect(before.every((value) => value === 0)).toBe(true);
    overlay.update(0.016);
    const after = (wearTexture.image as { data: Uint8Array }).data;
    const centerIndex = 12 * ROAD_WEAR_COLS + 12;
    expect(after[centerIndex]).toBeGreaterThan(100);
    expect(material.uniforms.uTime!.value).toBeCloseTo(0.016, 5);
    expect(getRoadWearGrid().wear.length).toBe(ROAD_WEAR_COLS * ROAD_WEAR_ROWS);

    // Updating allocates no new children/meshes.
    const childCount = overlay.group.children.length;
    for (let i = 0; i < 10; i += 1) {
      overlay.update(0.016);
    }
    expect(overlay.group.children).toHaveLength(childCount);

    overlay.dispose();
  });

  it("syncs WorldSimState tile roadWear into the rendered texture", () => {
    const state = createVillageWorld(42).getState();
    const scene = new THREE.Scene();
    const overlay = createRoadWearOverlay(state);
    scene.add(overlay.group);

    const mesh = overlay.group.children[0] as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.ShaderMaterial
    >;
    const wearTexture = mesh.material.uniforms.uWear!.value as THREE.DataTexture;
    const data = (wearTexture.image as { data: Uint8Array }).data;

    const worldSim = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const target = worldSim.tiles[worldSim.width * 2 + 3]!;
    target.roadWear = 0.8;
    overlay.syncWorldSimWear(worldSim);
    overlay.update(0.016);

    // Tile (3, 2) covers overlay cells gx 6..7 and gz 6..8 on the 24x24 grid.
    expect(data[6 * ROAD_WEAR_COLS + 6]).toBeGreaterThan(180);
    expect(data[6 * ROAD_WEAR_COLS + 7]).toBeGreaterThan(180);
    expect(data[8 * ROAD_WEAR_COLS + 7]).toBeGreaterThan(180);
    expect(data[0]).toBe(0);

    overlay.dispose();
  });

  it("keeps recorded foot traffic visible after syncWorldSimWear merges tile wear", () => {
    const state = createVillageWorld(42).getState();
    const overlay = createRoadWearOverlay(state);
    const mesh = overlay.group.children[0] as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.ShaderMaterial
    >;
    const wearTexture = mesh.material.uniforms.uWear!.value as THREE.DataTexture;
    const data = (wearTexture.image as { data: Uint8Array }).data;
    const centerIndex = 12 * ROAD_WEAR_COLS + 12;

    const worldSim = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const clearSim = {
      ...worldSim,
      tiles: worldSim.tiles.map((tile) => ({ ...tile, roadWear: 0 })),
    };

    // Foot traffic recorded before a sim sync must not be overwritten.
    recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 1);
    overlay.update(0.016);
    expect(data[centerIndex]).toBeGreaterThan(100);
    overlay.syncWorldSimWear(clearSim);
    overlay.update(0.016);
    expect(data[centerIndex]).toBeGreaterThan(100);

    // Foot traffic recorded after a sim sync must merge in as well.
    resetRoadWear();
    overlay.syncWorldSimWear(clearSim);
    overlay.update(0.016);
    expect(data[centerIndex]).toBe(0);
    recordFootTraffic(CELL_CENTER_X, CELL_CENTER_Z, 1);
    overlay.update(0.016);
    expect(data[centerIndex]).toBeGreaterThan(100);

    overlay.dispose();
  });

  it("thins and retints the wear wash by season", () => {
    const state = createVillageWorld(42).getState();
    const overlay = createRoadWearOverlay(state);
    const mesh = overlay.group.children[0] as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.ShaderMaterial
    >;
    const lanes = mesh.material.uniforms.uLaneColor!.value as THREE.Color;
    const earth = mesh.material.uniforms.uEarthColor!.value as THREE.Color;

    overlay.update(0.016, "bloom");
    expect(mesh.material.uniforms.uSeasonOpacity!.value).toBeCloseTo(1);
    const bloomLane = lanes.getHexString();
    const bloomEarth = earth.getHexString();
    expect(bloomLane).toBe(
      new THREE.Color(ROAD_WEAR_LANE_COLOR).getHexString()
    );
    expect(bloomEarth).toBe(
      new THREE.Color(ROAD_WEAR_EARTH_COLOR).getHexString()
    );

    overlay.update(2, "winter");
    expect(
      mesh.material.uniforms.uSeasonOpacity!.value as number
    ).toBeLessThan(1);
    expect(lanes.getHexString()).not.toBe(bloomLane);
    expect(earth.getHexString()).not.toBe(bloomEarth);

    overlay.dispose();
  });

  it("resamples terrain heights after edits and disposes idempotently", () => {
    const state = createVillageWorld(7).getState();
    const scene = new THREE.Scene();
    const overlay = createRoadWearOverlay(state);
    scene.add(overlay.group);

    const mesh = overlay.group.children[0] as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.ShaderMaterial
    >;
    const geometryDispose = vi.spyOn(mesh.geometry, "dispose");
    const materialDispose = vi.spyOn(mesh.material, "dispose");
    const textureDispose = vi.spyOn(
      mesh.material.uniforms.uWear!.value as THREE.DataTexture,
      "dispose"
    );

    // Paint a hill somewhere and verify the overlay hugs the new slope.
    const position = mesh.geometry.getAttribute(
      "position"
    ) as THREE.BufferAttribute;
    const gridOffset = ((state.size - 1) * TILE_SIZE) / 2;
    const vertex = Math.floor(position.count / 2);
    const worldX = position.getX(vertex);
    const worldZ = position.getZ(vertex);
    const gx = (worldX + gridOffset) / TILE_SIZE;
    const gz = (worldZ + gridOffset) / TILE_SIZE;
    const beforeY = position.getY(vertex);
    state.terrain[12]![12] = { kind: "hill", elevation: 1 };
    state.terrain[11]![12] = { kind: "hill", elevation: 1 };
    overlay.syncTerrain(state);
    const expectedY = sampleTerrainHeight(state, gx, gz) + ROAD_WEAR_PATCH_LIFT;
    expect(position.getY(vertex)).toBeCloseTo(expectedY, 5);
    expect(beforeY).not.toBe(expectedY);

    overlay.dispose();
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(textureDispose).toHaveBeenCalledTimes(1);
    expect(scene.children).not.toContain(overlay.group);
    expect(overlay.group.children).toHaveLength(0);

    // Second dispose and post-dispose calls are safe no-ops.
    expect(() => overlay.dispose()).not.toThrow();
    expect(() => overlay.update(0.016)).not.toThrow();
    expect(() => overlay.syncTerrain(state)).not.toThrow();
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(textureDispose).toHaveBeenCalledTimes(1);
  });
});

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  evaluateHighWater,
  gridToWorldXZ,
  tileKey,
  type VillageBuilding,
  type VillageTile,
  type VillageWorld,
} from "@blocks/core";

import {
  HIGH_WATER_BLEED_COLOR,
  HIGH_WATER_BLEED_POOL,
  HIGH_WATER_BLEED_RIM_COLOR,
  HIGH_WATER_BLEED_UMBER_COLOR,
  HIGH_WATER_CROSSING_COLOR,
  HIGH_WATER_CROSSING_POOL,
  createHighWaterBleedLayer,
} from "../highWaterBleed";
import {
  coordKey,
  createVillageWorld,
  type VillageWorldState,
} from "../world";

const makeTile = (overrides: Partial<VillageTile> = {}): VillageTile => ({
  terrain: "meadow",
  elevation: 1,
  hasPath: false,
  hasWall: false,
  foliage: "none",
  ...overrides,
});

const makeBuilding = (
  id: string,
  gx: number,
  gz: number,
  kind: VillageBuilding["kind"]
): VillageBuilding => ({
  id,
  gx,
  gz,
  kind,
  color: "terracotta",
  floors: 1,
  roofStyle: "gable",
  rotation: 0,
});

const meadowWorld = (
  options: {
    size?: number;
    buildings?: Record<string, VillageBuilding>;
    water?: Array<[number, number]>;
    walls?: Array<[number, number]>;
    rises?: Array<[number, number]>;
    paths?: Array<[number, number]>;
  } = {}
): VillageWorld => {
  const size = options.size ?? 12;
  const tiles: Record<string, VillageTile> = {};
  for (let gz = 0; gz < size; gz += 1) {
    for (let gx = 0; gx < size; gx += 1) {
      tiles[tileKey(gx, gz)] = makeTile();
    }
  }
  for (const [gx, gz] of options.water ?? []) {
    tiles[tileKey(gx, gz)] = makeTile({ terrain: "water", elevation: 0 });
  }
  for (const [gx, gz] of options.walls ?? []) {
    tiles[tileKey(gx, gz)] = makeTile({ hasWall: true });
  }
  for (const [gx, gz] of options.rises ?? []) {
    tiles[tileKey(gx, gz)] = makeTile({ terrain: "hill", elevation: 2 });
  }
  for (const [gx, gz] of options.paths ?? []) {
    const key = tileKey(gx, gz);
    tiles[key] = {
      ...(tiles[key] ?? makeTile()),
      hasPath: true,
      foliage: "none",
    };
  }
  return {
    version: 1,
    width: size,
    height: size,
    seed: 23,
    timeOfDay: "day",
    mode: "flow",
    tiles,
    buildings: options.buildings ?? {},
  };
};

const verticalBrook = (gx: number, size = 12): Array<[number, number]> =>
  Array.from({ length: size }, (_, gz) => [gx, gz] as [number, number]);

const visibleSlots = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((object) => {
    if (
      (object as THREE.Mesh).isMesh &&
      object.visible &&
      object.userData.used === true
    ) {
      out.push(object as THREE.Mesh);
    }
  });
  return out;
};

const findSlotsByKey = (root: THREE.Object3D, key: string): THREE.Mesh[] =>
  visibleSlots(root).filter((mesh) => mesh.userData.key === key);

describe("High Water Watercolor Pigment Bleed layer", () => {
  it("places feathered slate-blue washes on exposed low banks", () => {
    const scene = new THREE.Scene();
    const layer = createHighWaterBleedLayer(scene);
    const world = meadowWorld({
      water: verticalBrook(6),
      walls: [[8, 4]],
      rises: [[9, 4]],
    });

    // Default tide is 0.5; the bridge-free world still has damp low banks.
    layer.rebuild(world, 0.25);

    expect(layer.group.parent).toBe(scene);
    const slots = visibleSlots(layer.group);
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.length).toBeLessThanOrEqual(HIGH_WATER_BLEED_POOL);

    const bankKey = tileKey(5, 5);
    const banks = findSlotsByKey(layer.group, bankKey);
    expect(banks.length).toBeGreaterThan(0);
    const bank = banks[0]!;
    const [wx, wz] = gridToWorldXZ(5, 5, world.width, world.height);
    expect(bank.position.x).toBeCloseTo(wx, 5);
    expect(bank.position.z).toBeCloseTo(wz, 5);
    expect(bank.position.y).toBeCloseTo(0.25 + 0.012, 5);
    expect(bank.userData.lowBank).toBe(true);
    expect(bank.userData.wetBleed).toBeGreaterThan(0.12);
    expect(bank.userData.colorHex).toBe(HIGH_WATER_BLEED_COLOR);
    expect(bank.userData.rimColorHex).toBe(HIGH_WATER_BLEED_RIM_COLOR);
    expect(bank.scale.x).toBeGreaterThan(1);
    expect(bank.visible).toBe(true);

    const material = bank.material as THREE.ShaderMaterial;
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.polygonOffset).toBe(true);
    expect(material.fragmentShader).toContain("uRimColor");
    expect(material.uniforms.uOpacity!.value).toBeGreaterThan(0);
    expect(material.uniforms.uFeather!.value).toBeGreaterThan(0);

    // Walls, rises, sheltered stone work and dry ground stay crisp.
    expect(findSlotsByKey(layer.group, tileKey(8, 4))).toEqual([]);
    expect(findSlotsByKey(layer.group, tileKey(9, 4))).toEqual([]);

    // Inland bleed takes the umber tint rather than the slate-blue bank wash.
    const umberSlots = slots.filter(
      (mesh) => mesh.userData.colorHex === HIGH_WATER_BLEED_UMBER_COLOR
    );
    expect(umberSlots.length).toBeGreaterThan(0);

    // A calm dry island has no washes at all.
    layer.rebuild(meadowWorld({ water: [] }), 0.25, 1);
    expect(visibleSlots(layer.group)).toEqual([]);

    layer.dispose();
  });

  it("keeps sheltered doorsteps crisp while open low-bank doorsteps take the bleed", () => {
    const shelteredScene = new THREE.Scene();
    const shelteredLayer = createHighWaterBleedLayer(shelteredScene);
    const buildings = {
      hall: makeBuilding("hall", 4, 5, "town_center"),
      lee_cottage: makeBuilding("lee_cottage", 5, 4, "cottage"),
    };
    const shelteredWorld = meadowWorld({
      buildings,
      water: verticalBrook(6),
    });
    const reading = evaluateHighWater(shelteredWorld, 0.7);
    expect(reading.tiles[tileKey(5, 4)]!.crisp).toBe(true);
    expect(
      reading.shelteredDoorsteps.some(
        (entry) => entry.buildingId === "lee_cottage"
      )
    ).toBe(true);

    shelteredLayer.rebuild(shelteredWorld, 0.2, 0.7);
    expect(findSlotsByKey(shelteredLayer.group, tileKey(5, 4))).toEqual([]);
    expect(findSlotsByKey(shelteredLayer.group, tileKey(4, 5))).toEqual([]);

    // Remove the hall's lee: the same low-bank doorstep takes the wash.
    const openScene = new THREE.Scene();
    const openLayer = createHighWaterBleedLayer(openScene);
    const openWorld = meadowWorld({
      buildings: { lee_cottage: buildings.lee_cottage },
      water: verticalBrook(6),
    });
    openLayer.rebuild(openWorld, 0.2, 0.7);
    const openDoorstep = findSlotsByKey(
      openLayer.group,
      tileKey(5, 4)
    );
    expect(openDoorstep.length).toBeGreaterThan(0);
    expect(openDoorstep[0]!.userData.buildingId).toBe("lee_cottage");

    shelteredLayer.dispose();
    openLayer.dispose();
  });

  it("adds a subtle damp sheen to flooded crossings but not guarded bridges", () => {
    const scene = new THREE.Scene();
    const layer = createHighWaterBleedLayer(scene);
    const unguarded = meadowWorld({
      water: verticalBrook(6),
      paths: [[6, 5]],
    });
    layer.rebuild(unguarded, 0.3, 0.6);
    const bridgeKey = tileKey(6, 5);
    const sheens = findSlotsByKey(layer.group, bridgeKey);
    expect(sheens).toHaveLength(1);
    const sheen = sheens[0]!;
    expect(sheen.userData.crossing).toBe(true);
    expect(sheen.userData.colorHex).toBe(HIGH_WATER_CROSSING_COLOR);
    expect(sheen.position.y).toBeCloseTo(0.3 + 0.018, 5);
    const material = sheen.material as THREE.ShaderMaterial;
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.polygonOffset).toBe(true);
    expect(material.uniforms.uOpacity!.value).toBeGreaterThan(0);
    expect(material.uniforms.uOpacity!.value).toBeLessThanOrEqual(0.3);

    // A flooded deck gets a sheen, never a ground wash on top of itself.
    expect(
      visibleSlots(layer.group).filter(
        (mesh) =>
          mesh.userData.key === bridgeKey && mesh.userData.crossing === false
      )
    ).toEqual([]);

    const guarded = meadowWorld({
      water: verticalBrook(6),
      paths: [[6, 5]],
      walls: [
        [5, 5],
        [7, 5],
      ],
    });
    layer.rebuild(guarded, 0.3, 0.6);
    expect(findSlotsByKey(layer.group, bridgeKey)).toEqual([]);
    expect(
      visibleSlots(layer.group).filter(
        (mesh) => mesh.userData.crossing === true
      ).length
    ).toBeLessThanOrEqual(HIGH_WATER_CROSSING_POOL);

    layer.dispose();
  });

  it("reads the clean-engine world state without WebGL", () => {
    const scene = new THREE.Scene();
    const layer = createHighWaterBleedLayer(scene);
    const controller = createVillageWorld(42);
    const state: VillageWorldState = controller.getState();

    // Paint a vertical brook through a meadow tile and bridge one cell.
    for (let z = 0; z < state.size; z += 1) {
      for (let x = 0; x < state.size; x += 1) {
        const cell = state.terrain[z]?.[x];
        if (!cell) continue;
        cell.kind = x === 10 ? "water" : "meadow";
        cell.elevation = 0;
      }
    }
    state.heights.clear();
    state.heights.set(coordKey(10, 12), 1);

    layer.rebuild(state, 0.14, 0.8);
    const slots = visibleSlots(layer.group);
    expect(slots.length).toBeGreaterThan(0);
    expect(
      slots.some(
        (mesh) =>
          mesh.userData.lowBank === true &&
          mesh.userData.crossing === false
      )
    ).toBe(true);
    expect(
      slots.some(
        (mesh) =>
          mesh.userData.key === tileKey(10, 12) &&
          mesh.userData.crossing === true
      )
    ).toBe(true);

    layer.dispose();
  });

  it("updates without allocating and disposes idempotently", () => {
    const scene = new THREE.Scene();
    const layer = createHighWaterBleedLayer(scene);
    const world = meadowWorld({
      water: verticalBrook(6),
      paths: [[6, 5]],
    });
    layer.rebuild(world, 0.2, 0.8);

    const activeWash = findSlotsByKey(layer.group, tileKey(5, 5))[0]!;
    const initialScale = activeWash.scale.x;
    layer.update(0.016, 1.2);
    const material = activeWash.material as THREE.ShaderMaterial;
    expect(material.uniforms.uTime!.value).toBeCloseTo(1.2, 5);
    expect(Number.isFinite(activeWash.scale.x)).toBe(true);
    expect(activeWash.scale.x).toBeGreaterThan(0);
    expect(activeWash.scale.x).toBeLessThan(initialScale * 1.05);
    expect(activeWash.scale.x).toBeGreaterThan(initialScale * 0.95);

    let geometryDisposals = 0;
    let materialDisposals = 0;
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    layer.group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry) {
        if (!geometries.has(mesh.geometry)) {
          geometries.add(mesh.geometry);
          mesh.geometry.addEventListener("dispose", () => {
            geometryDisposals += 1;
          });
        }
      }
      const meshMaterials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const entry of meshMaterials) {
        if (!entry || materials.has(entry)) continue;
        materials.add(entry);
        entry.addEventListener("dispose", () => {
          materialDisposals += 1;
        });
      }
    });
    expect(geometries.size).toBe(1);
    expect(materials.size).toBe(
      HIGH_WATER_BLEED_POOL + HIGH_WATER_CROSSING_POOL
    );

    expect(() => layer.dispose()).not.toThrow();
    expect(() => layer.dispose()).not.toThrow();
    expect(geometryDisposals).toBe(1);
    expect(materialDisposals).toBe(
      HIGH_WATER_BLEED_POOL + HIGH_WATER_CROSSING_POOL
    );
    expect(layer.group.parent).toBeNull();
    expect(() => layer.update(0.016, 2.4)).not.toThrow();
    expect(() => layer.rebuild(world, 0.2, 0.8)).not.toThrow();
  });
});

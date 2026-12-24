/**
 * Mixed-species botanical clusters ("melanges") for the watercolor village.
 *
 * Inspired by botanical garden composition: instead of isolated props on a
 * grid, small multi-species beds of tall sedge blades, leafy herb tufts, and
 * tiny blossom heads hug meadow edges, road verges, and building foundations.
 *
 * Drawn with three instanced meshes (3 draw calls total), zero per-frame
 * allocations, and an idempotent `dispose()`.
 */

import * as THREE from "three";

import { TILE_SIZE, gridToWorld, sampleTerrainHeight } from "./buildings";
import { PAINTED_PALETTE } from "./palette";
import type { VillagePlan } from "./resolve";
import { mulberry32 } from "./rng";
import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_FLOWER_DENSITY,
  SEASON_SWAY_SCALE,
  type VillageSeason,
} from "./seasonVisuals";
import { GRID_SIZE, coordKey, type VillageWorldState } from "./world";

export const BOTANICAL_MELANGES_LAYER_NAME = "village-botanical-melanges";

interface BotanicalInstance {
  x: number;
  y: number;
  z: number;
  yaw: number;
  leanX: number;
  leanZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  phase: number;
  freq: number;
  bend: number;
}

export interface BotanicalMelangesLayer {
  group: THREE.Group;
  sync(world: VillageWorldState, plan: VillagePlan): void;
  update(
    elapsed: number,
    windX: number,
    windZ: number,
    windStrength: number,
    season?: VillageSeason
  ): void;
  getCounts(): { grasses: number; herbs: number; blossoms: number };
  dispose(): void;
}

const MAX_GRASS_INSTANCES = 680;
const MAX_HERB_INSTANCES = 360;
const MAX_BLOSSOM_INSTANCES = 340;

const GRASS_COLORS = [
  PAINTED_PALETTE.meadow.lit,
  "#96ac6a",
  "#879f62",
  PAINTED_PALETTE.meadow.shade,
] as const;

const HERB_COLORS = [
  "#6e8c52",
  "#5a7a4b",
  "#839b62",
  PAINTED_PALETTE.foliage.shade,
] as const;

const BLOSSOM_COLORS = [
  "#f4ead5",
  "#e9c6b4",
  "#d8cbe2",
  "#f1dc9a",
] as const;

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function createGrassBladeGeometry(): THREE.BufferGeometry {
  // Low, broad, gently arched tuft blade that dissolves softly into the meadow wash.
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array([
    -0.036, 0, 0,
    0.036, 0, 0,
    -0.03, 0.085, 0.014,
    0.03, 0.085, 0.014,
    -0.016, 0.165, 0.042,
    0.016, 0.165, 0.042,
    0, 0.22, 0.07,
  ]);
  const indices = [
    0, 1, 2, 1, 3, 2,
    2, 3, 4, 3, 5, 4,
    4, 5, 6,
  ];
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function cellRng(x: number, z: number, seed: number, salt: number): () => number {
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
  return mulberry32(h >>> 0);
}

function createHerbTuftGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.ConeGeometry(0.11, 0.2, 5, 1);
  geometry.translate(0, 0.08, 0);
  geometry.scale(1.25, 0.85, 0.9);
  geometry.computeVertexNormals();
  return geometry;
}

function createBlossomGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.DodecahedronGeometry(0.055, 0);
  geometry.translate(0, 0.24, 0.02);
  geometry.scale(1.15, 0.72, 1.15);
  geometry.computeVertexNormals();
  return geometry;
}

export function createBotanicalMelangesLayer(): BotanicalMelangesLayer {
  const group = new THREE.Group();
  group.name = BOTANICAL_MELANGES_LAYER_NAME;

  const grassGeometry = createGrassBladeGeometry();
  const herbGeometry = createHerbTuftGeometry();
  const blossomGeometry = createBlossomGeometry();

  const grassMaterial = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const herbMaterial = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
  });
  const blossomMaterial = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  });

  const grassMesh = new THREE.InstancedMesh(
    grassGeometry,
    grassMaterial,
    MAX_GRASS_INSTANCES
  );
  const herbMesh = new THREE.InstancedMesh(
    herbGeometry,
    herbMaterial,
    MAX_HERB_INSTANCES
  );
  const blossomMesh = new THREE.InstancedMesh(
    blossomGeometry,
    blossomMaterial,
    MAX_BLOSSOM_INSTANCES
  );
  grassMesh.name = "melange-grasses";
  herbMesh.name = "melange-herbs";
  blossomMesh.name = "melange-blossoms";
  grassMesh.count = 0;
  herbMesh.count = 0;
  blossomMesh.count = 0;
  grassMesh.receiveShadow = true;
  herbMesh.receiveShadow = true;

  group.add(grassMesh, herbMesh, blossomMesh);

  const grasses: BotanicalInstance[] = [];
  const herbs: BotanicalInstance[] = [];
  const blossoms: BotanicalInstance[] = [];
  const dummy = new THREE.Object3D();
  const tempColor = new THREE.Color();

  const sync = (world: VillageWorldState, plan: VillagePlan): void => {
    grasses.length = 0;
    herbs.length = 0;
    blossoms.length = 0;

    const occupied = new Set<string>();
    for (const building of plan.buildings) {
      occupied.add(coordKey(building.x, building.z));
    }

    const size = world.size || GRID_SIZE;

    for (let z = 0; z < size; z += 1) {
      const row = world.terrain[z];
      if (!row) continue;
      for (let x = 0; x < size; x += 1) {
        if (grasses.length >= MAX_GRASS_INSTANCES) break;
        const terrain = row[x];
        if (!terrain || (terrain.kind !== "meadow" && terrain.kind !== "bank")) continue;
        const key = coordKey(x, z);
        if (world.trees.has(key) || occupied.has(key)) continue;

        let nearEdge = false;
        for (let n = 0; n < NEIGHBORS.length; n += 1) {
          const [dx, dz] = NEIGHBORS[n]!;
          const nx = x + dx;
          const nz = z + dz;
          const nTerrain = world.terrain[nz]?.[nx];
          if (!nTerrain || nTerrain.kind === "water") {
            nearEdge = true;
            break;
          }
        }

        const rng = cellRng(x, z, world.seed, 0x5f3759df);
        // Prefer lush clusters hugging water edges while softly blooming open meadow.
        const chance = nearEdge ? 0.78 : 0.42;
        if (rng() > chance) continue;

        const [baseX, , baseZ] = gridToWorld(x, z, size);
        const centerY = sampleTerrainHeight(world, x, z);
        const bladesInCluster = nearEdge ? 5 + Math.floor(rng() * 3) : 3 + Math.floor(rng() * 2);

        for (let b = 0; b < bladesInCluster && grasses.length < MAX_GRASS_INSTANCES; b += 1) {
          const angle = rng() * Math.PI * 2;
          const radius = (0.12 + rng() * 0.34) * TILE_SIZE;
          const ox = baseX + Math.cos(angle) * radius;
          const oz = baseZ + Math.sin(angle) * radius;
          grasses.push({
            x: ox,
            y: centerY,
            z: oz,
            yaw: rng() * Math.PI * 2,
            leanX: (rng() - 0.5) * 0.28,
            leanZ: (rng() - 0.5) * 0.28,
            scaleX: 0.8 + rng() * 0.55,
            scaleY: 0.72 + rng() * 0.68,
            scaleZ: 0.8 + rng() * 0.55,
            phase: rng() * Math.PI * 2,
            freq: 1.6 + rng() * 1.1,
            bend: 0.06 + rng() * 0.08,
          });
          tempColor.set(GRASS_COLORS[Math.floor(rng() * GRASS_COLORS.length)]!);
          grassMesh.setColorAt(grasses.length - 1, tempColor);
        }

        if (herbs.length < MAX_HERB_INSTANCES && rng() < (nearEdge ? 0.86 : 0.68)) {
          const angle = rng() * Math.PI * 2;
          const radius = rng() * 0.28 * TILE_SIZE;
          herbs.push({
            x: baseX + Math.cos(angle) * radius,
            y: centerY,
            z: baseZ + Math.sin(angle) * radius,
            yaw: rng() * Math.PI * 2,
            leanX: (rng() - 0.5) * 0.14,
            leanZ: (rng() - 0.5) * 0.14,
            scaleX: 0.75 + rng() * 0.65,
            scaleY: 0.68 + rng() * 0.62,
            scaleZ: 0.75 + rng() * 0.65,
            phase: rng() * Math.PI * 2,
            freq: 1.2 + rng() * 0.8,
            bend: 0.03 + rng() * 0.04,
          });
          tempColor.set(HERB_COLORS[Math.floor(rng() * HERB_COLORS.length)]!);
          herbMesh.setColorAt(herbs.length - 1, tempColor);
        }

        const blossomCount = nearEdge && rng() < 0.82 ? 3 : rng() < 0.58 ? 2 : rng() < 0.45 ? 1 : 0;
        for (let f = 0; f < blossomCount && blossoms.length < MAX_BLOSSOM_INSTANCES; f += 1) {
          const angle = rng() * Math.PI * 2;
          const radius = (0.08 + rng() * 0.3) * TILE_SIZE;
          blossoms.push({
            x: baseX + Math.cos(angle) * radius,
            y: centerY,
            z: baseZ + Math.sin(angle) * radius,
            yaw: rng() * Math.PI * 2,
            leanX: (rng() - 0.5) * 0.18,
            leanZ: (rng() - 0.5) * 0.18,
            scaleX: 0.75 + rng() * 0.5,
            scaleY: 0.75 + rng() * 0.55,
            scaleZ: 0.75 + rng() * 0.5,
            phase: rng() * Math.PI * 2,
            freq: 1.8 + rng() * 0.9,
            bend: 0.07 + rng() * 0.06,
          });
          tempColor.set(BLOSSOM_COLORS[Math.floor(rng() * BLOSSOM_COLORS.length)]!);
          blossomMesh.setColorAt(blossoms.length - 1, tempColor);
        }
      }
    }

    grassMesh.count = grasses.length;
    herbMesh.count = herbs.length;
    blossomMesh.count = blossoms.length;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    if (herbMesh.instanceColor) herbMesh.instanceColor.needsUpdate = true;
    if (blossomMesh.instanceColor) blossomMesh.instanceColor.needsUpdate = true;
  };

  const updateList = (
    mesh: THREE.InstancedMesh,
    items: BotanicalInstance[],
    elapsed: number,
    windX: number,
    windZ: number,
    swayAmount: number,
    scaleYMultiplier: number
  ): void => {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      const wave = Math.sin(elapsed * item.freq + item.phase) * item.bend * swayAmount;
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(
        item.leanX + windZ * wave,
        item.yaw,
        item.leanZ - windX * wave
      );
      dummy.scale.set(item.scaleX, item.scaleY * scaleYMultiplier, item.scaleZ);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    if (items.length > 0) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  const update = (
    elapsed: number,
    windX: number,
    windZ: number,
    windStrength: number,
    season: VillageSeason = DEFAULT_VILLAGE_SEASON
  ): void => {
    const swayAmount = windStrength * SEASON_SWAY_SCALE[season];
    const flowerScale = SEASON_FLOWER_DENSITY[season];
    updateList(grassMesh, grasses, elapsed, windX, windZ, swayAmount, 1);
    updateList(herbMesh, herbs, elapsed, windX, windZ, swayAmount, 1);
    blossomMesh.visible = flowerScale > 0.01 && blossoms.length > 0;
    if (blossomMesh.visible) {
      updateList(blossomMesh, blossoms, elapsed, windX, windZ, swayAmount, flowerScale);
    }
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    grassGeometry.dispose();
    herbGeometry.dispose();
    blossomGeometry.dispose();
    grassMaterial.dispose();
    herbMaterial.dispose();
    blossomMaterial.dispose();
    grasses.length = 0;
    herbs.length = 0;
    blossoms.length = 0;
    group.clear();
  };

  return {
    group,
    sync,
    update,
    getCounts: () => ({
      grasses: grasses.length,
      herbs: herbs.length,
      blossoms: blossoms.length,
    }),
    dispose,
  };
}

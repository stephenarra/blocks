import { describe, expect, it } from "vitest";

import {
  TERRAIN_MESH_SEGMENTS_PER_TILE,
  TILE_SIZE,
  sampleTerrainHeight,
  sampleTerrainMeshVertexHeight,
} from "../buildings";
import { createVillageLife } from "../life";
import { resolveWorld } from "../resolve";
import {
  createVillageWorld,
  type TerrainKind,
  type VillageWorldState,
} from "../world";

const SUBDIVISIONS = TERRAIN_MESH_SEGMENTS_PER_TILE;

function gridOffset(size: number): number {
  return ((size - 1) * TILE_SIZE) / 2;
}

/** Lattice coordinate of mesh vertex index along one axis. */
function vertexGrid(index: number): number {
  return index / SUBDIVISIONS - 0.5;
}

/**
 * Independent reference for the PlaneGeometry triangulation: two triangles
 * per quad split along the (b, d) diagonal, linearly interpolated.
 */
function renderedMeshHeightAt(
  state: VillageWorldState,
  gx: number,
  gz: number
): number {
  const maxIndex = state.size * SUBDIVISIONS;
  const u = Math.min(Math.max((gx + 0.5) * SUBDIVISIONS, 0), maxIndex);
  const v = Math.min(Math.max((gz + 0.5) * SUBDIVISIONS, 0), maxIndex);
  const ix = Math.min(Math.floor(u), maxIndex - 1);
  const iz = Math.min(Math.floor(v), maxIndex - 1);
  const tx = u - ix;
  const tz = v - iz;
  const hA = sampleTerrainMeshVertexHeight(
    state,
    vertexGrid(ix),
    vertexGrid(iz)
  );
  const hB = sampleTerrainMeshVertexHeight(
    state,
    vertexGrid(ix),
    vertexGrid(iz + 1)
  );
  const hD = sampleTerrainMeshVertexHeight(
    state,
    vertexGrid(ix + 1),
    vertexGrid(iz)
  );
  if (tx + tz <= 1) {
    return hA + (hD - hA) * tx + (hB - hA) * tz;
  }
  const hC = sampleTerrainMeshVertexHeight(
    state,
    vertexGrid(ix + 1),
    vertexGrid(iz + 1)
  );
  return hC * (tx + tz - 1) + hB * (1 - tx) + hD * (1 - tz);
}

function findHillSlopeEdge(state: VillageWorldState): {
  gx: number;
  gz: number;
  dirX: number;
  dirZ: number;
  low: number;
  high: number;
} {
  const maxIndex = state.size * SUBDIVISIONS;
  for (let z = 0; z < state.size; z += 1) {
    for (let x = 0; x < state.size; x += 1) {
      if (state.terrain[z]?.[x]?.kind !== "hill") continue;
      const centerIx = Math.round((x + 0.5) * SUBDIVISIONS);
      const centerIz = Math.round((z + 0.5) * SUBDIVISIONS);
      for (let iz = centerIz - SUBDIVISIONS; iz <= centerIz + SUBDIVISIONS; iz += 1) {
        if (iz < 0 || iz >= maxIndex) continue;
        for (let ix = centerIx - SUBDIVISIONS; ix <= centerIx + SUBDIVISIONS; ix += 1) {
          if (ix < 0 || ix >= maxIndex) continue;
          const gx = vertexGrid(ix);
          const gz = vertexGrid(iz);
          const h0 = sampleTerrainMeshVertexHeight(state, gx, gz);
          if (ix + 1 < maxIndex) {
            const hRight = sampleTerrainMeshVertexHeight(
              state,
              vertexGrid(ix + 1),
              gz
            );
            if (Math.abs(hRight - h0) > 0.12) {
              return {
                gx,
                gz,
                dirX: 1,
                dirZ: 0,
                low: Math.min(h0, hRight),
                high: Math.max(h0, hRight),
              };
            }
          }
          if (iz + 1 < maxIndex) {
            const hDown = sampleTerrainMeshVertexHeight(
              state,
              gx,
              vertexGrid(iz + 1)
            );
            if (Math.abs(hDown - h0) > 0.12) {
              return {
                gx,
                gz,
                dirX: 0,
                dirZ: 1,
                low: Math.min(h0, hDown),
                high: Math.max(h0, hDown),
              };
            }
          }
        }
      }
    }
  }
  throw new Error("expected a hill slope edge in the generated island");
}

describe("terrain surface height sampling", () => {
  it("matches the rendered mesh midpoint on a hill slope (never below the surface)", () => {
    const state = createVillageWorld(2026).getState();
    const edge = findHillSlopeEdge(state);
    const step = 1 / SUBDIVISIONS;
    const midGx = edge.gx + (edge.dirX * step) / 2;
    const midGz = edge.gz + (edge.dirZ * step) / 2;
    const startH = sampleTerrainMeshVertexHeight(state, edge.gx, edge.gz);
    const endH = sampleTerrainMeshVertexHeight(
      state,
      edge.gx + edge.dirX * step,
      edge.gz + edge.dirZ * step
    );
    const expectedMid = (startH + endH) / 2;
    const surface = sampleTerrainHeight(state, midGx, midGz);

    expect(edge.high - edge.low).toBeGreaterThan(0.12);
    expect(surface).toBeCloseTo(expectedMid, 5);
    expect(surface).toBeGreaterThanOrEqual(expectedMid - 1e-6);
    expect(surface).toBeGreaterThan(edge.low);
    expect(surface).toBeLessThan(edge.high);

    // Sample across the slope triangle and verify exact agreement with the
    // rendered PlaneGeometry triangulation everywhere (never below the mesh).
    const offsets = [0.15, 0.35, 0.5, 0.7, 0.9];
    for (const t of offsets) {
      for (const s of offsets) {
        const qx = edge.gx + (edge.dirX ? step * t : step * s * 0.6);
        const qz = edge.gz + (edge.dirZ ? step * t : step * s * 0.6);
        if (qx < -0.5 || qz < -0.5) continue;
        const sample = sampleTerrainHeight(state, qx, qz);
        const reference = renderedMeshHeightAt(state, qx, qz);
        expect(sample).toBeGreaterThanOrEqual(reference - 1e-6);
        expect(sample).toBeCloseTo(reference, 5);
      }
    }
  });

  it("keeps wandering critters on top of the rendered terrain surface", () => {
    const world = createVillageWorld(2026);
    const state = world.getState();
    const plan = resolveWorld(state);
    const life = createVillageLife(state.seed);
    life.sync(state, plan);

    const roots = life.group.children.filter((child) =>
      child.name.startsWith("critter-")
    );
    expect(roots.length).toBeGreaterThan(0);

    const offset = gridOffset(state.size);
    const dt = 0.05;
    for (let step = 0; step < 240; step += 1) {
      life.update(dt, step * dt, false);
      for (const root of roots) {
        const gx = (root.position.x + offset) / TILE_SIZE;
        const gz = (root.position.z + offset) / TILE_SIZE;
        const cellX = Math.min(
          Math.max(Math.round(gx), 0),
          state.size - 1
        );
        const cellZ = Math.min(
          Math.max(Math.round(gz), 0),
          state.size - 1
        );
        const cell = state.terrain[cellZ]?.[cellX];
        const isBridge = plan.buildings.some(
          (building) =>
            building.kind === "bridge" &&
            building.x === cellX &&
            building.z === cellZ
        );
        if (isBridge || cell?.kind === "water") continue;
        const surface = sampleTerrainHeight(state, gx, gz);
        expect(root.position.y).toBeGreaterThanOrEqual(surface - 1e-6);
        expect(root.position.y).toBeLessThanOrEqual(surface + 0.08);
      }
    }
    life.dispose();
  });
});

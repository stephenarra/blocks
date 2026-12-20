import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  applyPlayerIntervention,
  createTerritorySim,
  createWorldSim,
  stepWorldSim,
  type TerritorySimState,
} from "@blocks/core";

import { TILE_SIZE, sampleTerrainHeight } from "../buildings";
import {
  EAST_WASH_COLOR,
  TERRITORY_BASE_STEP_SECONDS,
  TERRITORY_WASH_LIFT,
  WEST_WASH_COLOR,
  advanceTerritorySim,
  applyPlacementInfluence,
  createTerritoryOverlay,
  influenceForPlacement,
  isSimSpeed,
  placementInfluenceAction,
  territoryStepInterval,
  territoryTileCenterWorld,
  territoryVillagerPace,
  worldToTerritoryTile,
} from "../territoryOverlay";
import { createVillageWorld } from "../world";

const meshForTile = (
  root: THREE.Object3D,
  tx: number,
  ty: number
): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> => {
  const mesh = root.children.find(
    (child) => (child as THREE.Mesh).name === `territory-tile-${tx}-${ty}`
  ) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;
  if (!mesh) throw new Error(`missing territory tile mesh ${tx},${ty}`);
  return mesh;
};

const visibleMeshCount = (root: THREE.Object3D): number =>
  root.children.filter((child) => child.visible).length;

describe("territory speed stepping", () => {
  it("uses a clean rhythmic cadence for Pause / 1x / 2x / 4x", () => {
    expect(territoryStepInterval(0)).toBe(Number.POSITIVE_INFINITY);
    expect(territoryStepInterval(1)).toBeCloseTo(TERRITORY_BASE_STEP_SECONDS);
    expect(territoryStepInterval(1)).toBeCloseTo(2.2);
    expect(territoryStepInterval(2)).toBeCloseTo(1.1);
    expect(territoryStepInterval(4)).toBeCloseTo(0.55);
    expect(isSimSpeed(0)).toBe(true);
    expect(isSimSpeed(1)).toBe(true);
    expect(isSimSpeed(2)).toBe(true);
    expect(isSimSpeed(4)).toBe(true);
    expect(isSimSpeed(3)).toBe(false);
  });

  it("scales villager pace only gently (and not at all when paused/1x)", () => {
    expect(territoryVillagerPace(0)).toBe(1);
    expect(territoryVillagerPace(1)).toBe(1);
    expect(territoryVillagerPace(2)).toBeGreaterThan(1);
    expect(territoryVillagerPace(2)).toBeLessThanOrEqual(1.25);
    expect(territoryVillagerPace(4)).toBeGreaterThan(
      territoryVillagerPace(2)
    );
    expect(territoryVillagerPace(4)).toBeLessThanOrEqual(1.4);
  });

  it("advances simulation ticks at the configured speed and freezes when paused", () => {
    const initial = createTerritorySim({ seed: 42 });

    const partial = advanceTerritorySim(initial, 0, 2.19, 1);
    expect(partial.steps).toBe(0);
    expect(partial.state).toBe(initial);
    expect(partial.clock).toBeCloseTo(2.19);

    const ticked = advanceTerritorySim(partial.state, partial.clock, 0.02, 1);
    expect(ticked.steps).toBe(1);
    expect(ticked.state.tick).toBe(1);
    expect(ticked.clock).toBeCloseTo(0.01);

    const fast = advanceTerritorySim(initial, 0, 1.1, 2);
    expect(fast.steps).toBe(1);
    expect(fast.state.tick).toBe(1);

    const brisk = advanceTerritorySim(initial, 0, 1.1, 4);
    expect(brisk.steps).toBe(2);
    expect(brisk.state.tick).toBe(2);

    const paused = advanceTerritorySim(initial, 0, 30, 0);
    expect(paused.steps).toBe(0);
    expect(paused.state).toBe(initial);
    expect(paused.clock).toBe(0);

    // Catch-up is capped so a long frame cannot spiral into runaway ticks.
    const capped = advanceTerritorySim(initial, 0, 100, 4, 3);
    expect(capped.steps).toBe(3);
    expect(capped.state.tick).toBe(3);
    expect(capped.clock).toBeLessThan(territoryStepInterval(4));
  });
});

describe("territory player intervention mapping", () => {
  it("maps world positions to nearest territory tiles cleanly including edges", () => {
    expect(worldToTerritoryTile(-12, -12)).toEqual({ x: 0, y: 0 });
    expect(worldToTerritoryTile(11.999, 11.999)).toEqual({ x: 11, y: 7 });
    expect(worldToTerritoryTile(0, 0)).toEqual({ x: 6, y: 4 });
    expect(worldToTerritoryTile(-100, 100)).toEqual({ x: 0, y: 7 });
    expect(worldToTerritoryTile(100, -100)).toEqual({ x: 11, y: 0 });

    // Tile centers round-trip back to their own tile.
    for (const [tx, ty] of [
      [0, 0],
      [5, 4],
      [11, 7],
    ] as const) {
      const center = territoryTileCenterWorld(tx, ty);
      expect(worldToTerritoryTile(center.x, center.z)).toEqual({
        x: tx,
        y: ty,
      });
    }
  });

  it("maps placed buildings/bridges/walls/gardens/lanterns to influences", () => {
    expect(influenceForPlacement("bridge")).toBe("bridge");
    expect(influenceForPlacement("tower")).toBe("wall");
    expect(influenceForPlacement("inn")).toBe("wall");
    expect(influenceForPlacement("garden")).toBe("garden");
    expect(influenceForPlacement("lighthouse")).toBe("lantern");
    expect(influenceForPlacement("cottage")).toBe("lantern");
  });

  it("applies player strokes to the nearest tile at world position", () => {
    const initial = createTerritorySim({ seed: 42 });
    const westStarter = territoryTileCenterWorld(0, 0);

    const bridged = applyPlacementInfluence(
      initial,
      "bridge",
      westStarter.x,
      westStarter.z
    );
    expect(bridged.tiles[0]!.playerInfluence).toBe("bridge");
    expect(bridged.tick).toBe(0);
    // Pure: original simulation was not mutated.
    expect(initial.tiles[0]!.playerInfluence).toBe("none");

    const walled = applyPlacementInfluence(
      initial,
      "tower",
      westStarter.x,
      westStarter.z
    );
    expect(walled.tiles[0]!.playerInfluence).toBe("wall");
    expect(walled.tiles[0]!.owner).toBeNull();
    expect(walled.tiles[0]!.strength).toBe(0);
    expect(walled.westTileCount).toBe(initial.westTileCount - 1);

    const gardenCenter = territoryTileCenterWorld(6, 4);
    const gardened = applyPlacementInfluence(
      initial,
      "garden",
      gardenCenter.x,
      gardenCenter.z
    );
    expect(gardened.tiles[4 * initial.width + 6]!.playerInfluence).toBe(
      "garden"
    );

    // Matches a direct `applyPlayerIntervention` call on the same tile.
    const direct = applyPlayerIntervention(initial, 0, 0, "bridge");
    expect(bridged).toEqual(direct);
  });
});

describe("worldSim integration", () => {
  it("maps placements to core WorldSim place_influence actions", () => {
    const worldSim = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const dimensions = { width: worldSim.width, height: worldSim.height };
    const westCenter = territoryTileCenterWorld(0, 0, dimensions);
    const bridgeAction = placementInfluenceAction(
      "bridge",
      westCenter.x,
      westCenter.z,
      dimensions
    );
    expect(bridgeAction).toEqual({
      type: "place_influence",
      x: 0,
      y: 0,
      influence: "bridge",
    });

    const bridged = stepWorldSim(worldSim, 1, [bridgeAction]);
    expect(bridged.tiles[0]!.playerInfluence).toBe("bridge");

    const wallAction = placementInfluenceAction(
      "tower",
      westCenter.x,
      westCenter.z,
      dimensions
    );
    const walled = stepWorldSim(worldSim, 1, [wallAction]);
    expect(walled.tiles[0]!.playerInfluence).toBe("wall");
    expect(walled.tiles[0]!.owner).toBeNull();
  });

  it("renders WorldSimState tiles directly and snaps resets", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    const worldState = createVillageWorld(3).getState();
    overlay.syncTerrain(worldState);

    const worldSim = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    overlay.update(worldSim, 0.016);
    const westMesh = meshForTile(overlay.group, 0, 0);
    const eastMesh = meshForTile(overlay.group, 11, 7);
    expect(westMesh.visible).toBe(true);
    expect(westMesh.userData.owner).toBe("west");
    expect(eastMesh.visible).toBe(true);
    expect(eastMesh.userData.owner).toBe("east");

    const westCenter = territoryTileCenterWorld(0, 0, {
      width: worldSim.width,
      height: worldSim.height,
    });
    const walled = stepWorldSim(worldSim, 1, [
      placementInfluenceAction("tower", westCenter.x, westCenter.z, {
        width: worldSim.width,
        height: worldSim.height,
      }),
    ]);
    overlay.update(walled, 2);
    expect(westMesh.userData.owner).toBeNull();
    expect(westMesh.userData.playerInfluence).toBe("wall");

    expect(() => overlay.reset(walled)).not.toThrow();
    overlay.dispose();
  });
});

describe("territory watercolor overlay", () => {
  it("mounts pooled washes, hugs sampled terrain, and updates without reallocating", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    expect(scene.children).toContain(overlay.group);
    expect(overlay.group.children).toHaveLength(overlay.width * overlay.height);

    const worldState = createVillageWorld(7).getState();
    overlay.syncTerrain(worldState);

    const sim = createTerritorySim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    overlay.update(sim, 0.016);
    expect(visibleMeshCount(overlay.group)).toBeGreaterThan(0);

    const westMesh = meshForTile(overlay.group, 0, 0);
    expect(westMesh.visible).toBe(true);
    expect(westMesh.userData.owner).toBe("west");
    expect(
      (westMesh.material.uniforms.uColor!.value as THREE.Color).getHexString()
    ).toBe(new THREE.Color(WEST_WASH_COLOR).getHexString());

    const eastMesh = meshForTile(overlay.group, 11, 7);
    expect(eastMesh.visible).toBe(true);
    expect(eastMesh.userData.owner).toBe("east");
    expect(
      (eastMesh.material.uniforms.uColor!.value as THREE.Color).getHexString()
    ).toBe(new THREE.Color(EAST_WASH_COLOR).getHexString());

    // Wash vertices sit just above the sculpted terrain mesh height.
    const position = westMesh.geometry.getAttribute(
      "position"
    ) as THREE.BufferAttribute;
    const center = territoryTileCenterWorld(0, 0);
    const gridOffset = ((worldState.size - 1) * TILE_SIZE) / 2;
    const worldX = center.x + position.getX(0);
    const worldZ = center.z + position.getZ(0);
    const gx = (worldX + gridOffset) / TILE_SIZE;
    const gz = (worldZ + gridOffset) / TILE_SIZE;
    expect(position.getY(0)).toBeCloseTo(
      sampleTerrainHeight(worldState, gx, gz) + TERRITORY_WASH_LIFT,
      5
    );

    // Sketched tiles are fainter and desaturated; erased tiles fade back to blank.
    const sketchState: TerritorySimState = {
      ...sim,
      tiles: sim.tiles.map((tile) =>
        tile.x === 0 && tile.y === 0
          ? { ...tile, strength: 0.3, fogDepth: 0.55 }
          : tile
      ),
    };
    overlay.update(sketchState, 2);
    expect(westMesh.userData.sketch).toBe(true);
    expect(westMesh.material.uniforms.uSketch!.value).toBeGreaterThan(0.9);

    const erasedState = applyPlayerIntervention(sketchState, 0, 0, "wall");
    overlay.update(erasedState, 2);
    expect(westMesh.userData.owner).toBeNull();
    overlay.update(erasedState, 5);
    expect(westMesh.visible).toBe(false);

    const childCount = overlay.group.children.length;
    for (let i = 0; i < 10; i += 1) {
      overlay.update(sim, 0.016);
    }
    expect(overlay.group.children).toHaveLength(childCount);
    overlay.dispose();
  });

  it("disposes cleanly and is idempotent", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    const sim = createTerritorySim({ seed: 42 });
    overlay.update(sim, 0.016);

    const firstMesh = overlay.group.children[0] as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.ShaderMaterial
    >;
    const geometryDispose = vi.spyOn(firstMesh.geometry, "dispose");
    const materialDispose = vi.spyOn(firstMesh.material, "dispose");

    overlay.dispose();
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(scene.children).not.toContain(overlay.group);
    expect(overlay.group.children).toHaveLength(0);

    // Second dispose and post-dispose updates are safe no-ops.
    expect(() => overlay.dispose()).not.toThrow();
    expect(() => overlay.update(sim, 0.016)).not.toThrow();
    expect(() => overlay.reset(sim)).not.toThrow();
    expect(() => overlay.syncTerrain(createVillageWorld(1).getState())).not.toThrow();
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
  });
});

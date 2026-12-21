import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  applyPlayerIntervention,
  createTerritorySim,
  createWorldSim,
  stepWorldSim,
  type TerritorySimState,
  type WorldSimState,
} from "@blocks/core";

import { TILE_SIZE, sampleTerrainHeight } from "../buildings";
import {
  EAST_WASH_COLOR,
  GATE_LENS_COLOR,
  INSTITUTION_LENS_COLORS,
  MIND_LENS_BOARD_COLOR,
  MIND_LENS_FADE,
  MIND_LENS_SECRET_COLOR,
  RESOURCE_MARKER_COLORS,
  TERRITORY_BASE_STEP_SECONDS,
  TERRITORY_WASH_LIFT,
  TRUST_LENS_HIGH_COLOR,
  TRUST_LENS_LOW_COLOR,
  TRUST_LENS_NEUTRAL_COLOR,
  WALL_LENS_COLOR,
  WEST_WASH_COLOR,
  advanceTerritorySim,
  applyPlacementInfluence,
  classifyOutgroupTrust,
  createTerritoryOverlay,
  influenceForPlacement,
  isSimSpeed,
  mindLensBeliefKind,
  pickNearestWorldSimAgent,
  pickNearestWorldSimAgentAlongRay,
  placementInfluenceAction,
  territoryStepInterval,
  territoryTileCenterWorld,
  territoryVillagerPace,
  worldSimAgentWorldPosition,
  worldToTerritoryTile,
} from "../territoryOverlay";
import type {
  TerritoryOverlayState,
  TerritoryOverlayTile,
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
    expect(territoryVillagerPace(0)).toBe(0);
    expect(territoryVillagerPace(1)).toBe(1);
    expect(territoryVillagerPace(2)).toBe(2);
    expect(territoryVillagerPace(4)).toBe(4);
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

  it("thins and retints washes by season while joining owned neighbours", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    const worldState = createVillageWorld(7).getState();
    overlay.syncTerrain(worldState);
    const emptyTile: TerritoryOverlayTile = {
      owner: null,
      strength: 0,
      fogDepth: 0,
      erasedRecently: false,
      playerInfluence: "none",
    };
    const westTile: TerritoryOverlayTile = {
      ...emptyTile,
      owner: "west",
      strength: 0.8,
    };
    const tiles: TerritoryOverlayTile[] = Array.from(
      { length: overlay.width * overlay.height },
      () => emptyTile
    );
    tiles[0] = westTile;
    tiles[1] = westTile;
    const bloomState: TerritoryOverlayState = {
      width: overlay.width,
      height: overlay.height,
      tiles,
      season: "bloom",
    };

    overlay.update(bloomState, 0.016);
    const first = meshForTile(overlay.group, 0, 0);
    const bloomOpacity = first.userData.opacity as number;
    expect(bloomOpacity).toBeGreaterThan(0);
    expect(bloomOpacity).toBeLessThan(0.3);
    expect(first.material.uniforms.uNeighborX!.value.x).toBe(0);
    expect(first.material.uniforms.uNeighborX!.value.y).toBe(1);
    expect(first.material.uniforms.uColor!.value.getHexString()).toBe(
      new THREE.Color(WEST_WASH_COLOR).getHexString()
    );

    const winterState = { ...bloomState, season: "winter" as const };
    overlay.update(winterState, 2);
    expect(first.userData.opacity as number).toBeLessThan(bloomOpacity);
    expect(first.material.uniforms.uColor!.value.getHexString()).not.toBe(
      new THREE.Color(WEST_WASH_COLOR).getHexString()
    );

    overlay.dispose();
  });

  it("classifies trust stances and belief lens provenance", () => {
    expect(classifyOutgroupTrust(-0.26)).toBe("guarded");
    expect(classifyOutgroupTrust(-0.25)).toBe("cautious");
    expect(classifyOutgroupTrust(0)).toBe("cautious");
    expect(classifyOutgroupTrust(0.25)).toBe("cautious");
    expect(classifyOutgroupTrust(0.26)).toBe("cooperative");
    expect(classifyOutgroupTrust(Number.NaN)).toBe("cautious");

    expect(mindLensBeliefKind({ visibility: "secret", source: "seen" })).toBe(
      "secret"
    );
    expect(mindLensBeliefKind({ visibility: "public", source: "board" })).toBe(
      "board"
    );
    expect(mindLensBeliefKind({ visibility: "trusted", source: "gossip" })).toBe(
      "known"
    );
  });

  it("maps agent grid coords and picks the nearest agent within a radius", () => {
    const a = worldSimAgentWorldPosition(0, 0);
    expect(a.x).toBeCloseTo((((0.5 / 12) * 24 - 12) * 0.66), 5);
    expect(a.z).toBeCloseTo((((0.5 / 8) * 24 - 12) * 0.66), 5);
    const b = worldSimAgentWorldPosition(6, 4);

    const agents = [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 6, y: 4 },
    ];
    expect(
      pickNearestWorldSimAgent(agents, a.x + 0.1, a.z, { radius: 0.5 })
    ).toBe("a");
    expect(
      pickNearestWorldSimAgent(agents, b.x, b.z, { radius: 0.2 })
    ).toBe("b");
    expect(
      pickNearestWorldSimAgent(agents, a.x + 5, a.z, { radius: 0.5 })
    ).toBeNull();

    // A shallow ray aimed at an elevated agent's torso/head hits reliably
    // even though the ground-plane intersection at y=0 would be far behind it.
    const groundY = 1.5;
    const hitElevated = pickNearestWorldSimAgentAlongRay(
      agents,
      { x: a.x, y: groundY + 1.1, z: a.z + 10 },
      { x: 0, y: -0.02, z: -1 },
      {
        radius: 0.95,
        bodyHeight: 1.25,
        sampleWorldHeight: () => groundY,
      }
    );
    expect(hitElevated).toBe("a");

    const missElevated = pickNearestWorldSimAgentAlongRay(
      agents,
      { x: a.x + 3, y: groundY + 1.1, z: a.z + 10 },
      { x: 0, y: -0.02, z: -1 },
      {
        radius: 0.95,
        bodyHeight: 1.25,
        sampleWorldHeight: () => groundY,
      }
    );
    expect(missElevated).toBeNull();
  });

  it("renders the Agent Mind Lens belief tints, unknown fade, and target ink line", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    const worldState = createVillageWorld(3).getState();
    overlay.syncTerrain(worldState);

    const worldSim = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const baseAgent = worldSim.agents[0]!;
    const template = Object.values(baseAgent.beliefs)[0];
    if (!template) throw new Error("expected initial agent belief");
    const secretIndex = 0;
    const boardIndex = 1;
    const selectedAgent = {
      ...baseAgent,
      id: "mind-lens-agent",
      x: 0,
      y: 0,
      targetX: 6,
      targetY: 4,
      beliefs: {
        [secretIndex]: {
          ...template,
          tileIndex: secretIndex,
          visibility: "secret" as const,
          source: "seen" as const,
        },
        [boardIndex]: {
          ...template,
          tileIndex: boardIndex,
          visibility: "public" as const,
          source: "board" as const,
        },
      },
    };
    const lensState: WorldSimState = {
      ...worldSim,
      agents: [selectedAgent, ...worldSim.agents.slice(1)],
    };

    overlay.update(lensState, 0.016, { selectedAgentId: selectedAgent.id });

    const secretMesh = meshForTile(overlay.group, 0, 0);
    expect(secretMesh.visible).toBe(true);
    expect(secretMesh.userData.lensKnown).toBe(true);
    expect(secretMesh.userData.lensKind).toBe("secret");
    expect(secretMesh.material.uniforms.uLensTintAmount!.value).toBeGreaterThan(
      0.5
    );
    expect(
      (secretMesh.material.uniforms.uLensTint!.value as THREE.Color).getHexString()
    ).toBe(new THREE.Color(MIND_LENS_SECRET_COLOR).getHexString());

    const boardMesh = meshForTile(overlay.group, 1, 0);
    expect(boardMesh.visible).toBe(true);
    expect(boardMesh.userData.lensKind).toBe("board");
    expect(
      (boardMesh.material.uniforms.uLensTint!.value as THREE.Color).getHexString()
    ).toBe(new THREE.Color(MIND_LENS_BOARD_COLOR).getHexString());

    const unknownMesh = meshForTile(overlay.group, 11, 0);
    expect(unknownMesh.visible).toBe(true);
    expect(unknownMesh.userData.lensKnown).toBe(false);
    expect(unknownMesh.material.uniforms.uLensFade!.value).toBeCloseTo(
      MIND_LENS_FADE,
      5
    );

    const mindLine = scene.getObjectByName("territory-mind-line") as
      | THREE.Line
      | undefined;
    expect(mindLine).toBeDefined();
    expect(mindLine!.visible).toBe(true);
    const linePosition = mindLine!.geometry.getAttribute(
      "position"
    ) as THREE.BufferAttribute;
    const target = territoryTileCenterWorld(6, 4);
    expect(linePosition.getX(1)).toBeCloseTo(target.x, 5);
    expect(linePosition.getZ(1)).toBeCloseTo(target.z, 5);

    overlay.update(lensState, 0.016);
    expect(mindLine!.visible).toBe(false);
    expect(secretMesh.material.uniforms.uLensTintAmount!.value).toBe(0);
    expect(unknownMesh.material.uniforms.uLensFade!.value).toBe(0);
    overlay.dispose();
  });

  it("renders Gossip & Trust Lens institution rings and stance markers", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    const base = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const template = base.agents[0]!;
    const agents = [
      { ...template, id: "low", x: 0, y: 0, outgroupTrust: -0.8 },
      { ...template, id: "mid", x: 0, y: 1, outgroupTrust: 0.1 },
      { ...template, id: "high", x: 0, y: 2, outgroupTrust: 0.8 },
    ];
    const withInstitutions: WorldSimState = {
      ...base,
      agents,
      tiles: base.tiles.map((tile, index) => {
        if (index === 0) return { ...tile, building: "notice_board" };
        if (index === 1) return { ...tile, building: "town_hall" };
        if (index === 2) return { ...tile, building: "market" };
        return tile;
      }),
    };

    overlay.update(withInstitutions, 0.016, { trustLensEnabled: true });

    const notice = scene.getObjectByName(
      "territory-institution-marker-0"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const hall = scene.getObjectByName(
      "territory-institution-marker-1"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const market = scene.getObjectByName(
      "territory-institution-marker-2"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    expect(notice.visible).toBe(true);
    expect(notice.userData.kind).toBe("notice_board");
    expect(notice.material.color.getHexString()).toBe(
      new THREE.Color(INSTITUTION_LENS_COLORS.notice_board).getHexString()
    );
    expect(hall.userData.kind).toBe("town_hall");
    expect(hall.material.color.getHexString()).toBe(
      new THREE.Color(INSTITUTION_LENS_COLORS.town_hall).getHexString()
    );
    expect(market.userData.kind).toBe("market");
    expect(market.material.color.getHexString()).toBe(
      new THREE.Color(INSTITUTION_LENS_COLORS.market).getHexString()
    );
    expect(hall.visible).toBe(true);
    expect(market.visible).toBe(true);

    const stanceMarkers = [0, 1, 2].map(
      (index) =>
        scene.getObjectByName(
          `territory-stance-marker-${index}`
        ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
    );
    expect(stanceMarkers.map((marker) => marker.userData.stance)).toEqual([
      "guarded",
      "cautious",
      "cooperative",
    ]);
    expect(stanceMarkers.map((marker) => marker.userData.agentId)).toEqual([
      "low",
      "mid",
      "high",
    ]);
    expect(stanceMarkers[0]!.visible).toBe(true);
    expect(stanceMarkers[0]!.material.color.getHexString()).toBe(
      new THREE.Color(TRUST_LENS_LOW_COLOR).getHexString()
    );
    expect(stanceMarkers[1]!.material.color.getHexString()).toBe(
      new THREE.Color(TRUST_LENS_NEUTRAL_COLOR).getHexString()
    );
    expect(stanceMarkers[2]!.material.color.getHexString()).toBe(
      new THREE.Color(TRUST_LENS_HIGH_COLOR).getHexString()
    );

    overlay.update(withInstitutions, 0.016, { trustLensEnabled: false });
    expect(notice.visible).toBe(false);
    expect(hall.visible).toBe(false);
    expect(market.visible).toBe(false);
    expect(stanceMarkers[0]!.visible).toBe(false);

    expect(scene.getObjectByName("territory-lens-overlay")).toBeDefined();
    overlay.dispose();
    expect(scene.getObjectByName("territory-lens-overlay")).toBeUndefined();
  });

  it("renders distinct bird's-eye wall bars and gate rings", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    const base = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const withForts: WorldSimState = {
      ...base,
      tiles: base.tiles.map((tile, index) => {
        if (index === 0) return { ...tile, building: "wall" };
        if (index === 1) return { ...tile, building: "gate" };
        return tile;
      }),
    };

    overlay.update(withForts, 0.016);
    const wall = scene.getObjectByName(
      "territory-wall-marker-0"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const gate = scene.getObjectByName(
      "territory-gate-marker-0"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    expect(wall.visible).toBe(true);
    expect(wall.userData.kind).toBe("wall");
    expect(wall.material.color.getHexString()).toBe(
      new THREE.Color(WALL_LENS_COLOR).getHexString()
    );
    expect(gate.visible).toBe(true);
    expect(gate.userData.kind).toBe("gate");
    expect(gate.material.color.getHexString()).toBe(
      new THREE.Color(GATE_LENS_COLOR).getHexString()
    );

    overlay.update(base, 0.016);
    expect(wall.visible).toBe(false);
    expect(gate.visible).toBe(false);

    const wallMaterialDispose = vi.spyOn(wall.material, "dispose");
    const gateGeometryDispose = vi.spyOn(gate.geometry, "dispose");
    overlay.dispose();
    expect(wallMaterialDispose).toHaveBeenCalledTimes(1);
    expect(gateGeometryDispose).toHaveBeenCalledTimes(1);
    expect(scene.getObjectByName("territory-wall-marker-0")).toBeUndefined();
    expect(scene.getObjectByName("territory-gate-marker-0")).toBeUndefined();
  });

  it("surfaces timber, stone, and meadow deposits that fade and regrow with resourceAmount", () => {
    const scene = new THREE.Scene();
    const overlay = createTerritoryOverlay(scene);
    overlay.syncTerrain(createVillageWorld(3).getState());
    const base = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const withResources: WorldSimState = {
      ...base,
      tiles: base.tiles.map((tile, index) => {
        if (index === 0)
          return { ...tile, resource: "timber", resourceAmount: 0.9 };
        if (index === 1)
          return { ...tile, resource: "water", resourceAmount: 1 };
        if (index === 2)
          return { ...tile, resource: "stone", resourceAmount: 0.5 };
        if (index === 3)
          return { ...tile, resource: "meadow", resourceAmount: 0.75 };
        return { ...tile, resource: "none", resourceAmount: 0 };
      }),
    };

    overlay.update(withResources, 0.016);
    const timber = scene.getObjectByName(
      "territory-resource-marker-0"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const stone = scene.getObjectByName(
      "territory-resource-marker-1"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const meadow = scene.getObjectByName(
      "territory-resource-marker-2"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const unused = scene.getObjectByName(
      "territory-resource-marker-3"
    ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    expect(timber.visible).toBe(true);
    expect(timber.userData.resource).toBe("timber");
    expect(timber.material.color.getHexString()).toBe(
      new THREE.Color(RESOURCE_MARKER_COLORS.timber).getHexString()
    );
    expect(timber.scale.x).toBeGreaterThan(1);
    const richScale = timber.scale.x;
    const richOpacity = timber.material.opacity;

    // Water draws no marker, and the next available marker carries stone.
    expect(stone.visible).toBe(true);
    expect(stone.userData.resource).toBe("stone");
    expect(stone.material.color.getHexString()).toBe(
      new THREE.Color(RESOURCE_MARKER_COLORS.stone).getHexString()
    );
    expect(meadow.visible).toBe(true);
    expect(meadow.userData.resource).toBe("meadow");
    expect(meadow.material.color.getHexString()).toBe(
      new THREE.Color(RESOURCE_MARKER_COLORS.meadow).getHexString()
    );
    expect(unused.visible).toBe(false);

    const depleted: WorldSimState = {
      ...withResources,
      tiles: withResources.tiles.map((tile, index) =>
        index === 0 ? { ...tile, resourceAmount: 0.01 } : tile
      ),
    };
    overlay.update(depleted, 0.016);
    expect(timber.visible).toBe(false);
    expect(timber.userData.resourceAmount).toBeCloseTo(0.01);
    expect(timber.scale.x).toBeCloseTo(richScale);

    const regrowing: WorldSimState = {
      ...withResources,
      tiles: withResources.tiles.map((tile, index) =>
        index === 0 ? { ...tile, resourceAmount: 0.4 } : tile
      ),
    };
    overlay.update(regrowing, 0.016);
    expect(timber.visible).toBe(true);
    expect(timber.userData.resourceAmount).toBeCloseTo(0.4);
    expect(timber.scale.x).toBeLessThan(richScale);
    expect(timber.scale.x).toBeGreaterThan(0.4);
    expect(timber.material.opacity).toBeLessThan(richOpacity);
    expect(timber.material.opacity).toBeGreaterThan(0.2);

    const materialDispose = vi.spyOn(timber.material, "dispose");
    const geometryDispose = vi.spyOn(timber.geometry, "dispose");
    overlay.dispose();
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(scene.getObjectByName("territory-resource-overlay")).toBeUndefined();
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

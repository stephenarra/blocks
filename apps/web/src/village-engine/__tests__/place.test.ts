import { findVillageRoute } from "@blocks/core";
import { describe, expect, it } from "vitest";

import {
  desktopFixtureState,
} from "./testFixtures";
import { resolveWorld } from "../resolve";
import {
  createClassicIslandWorld,
  createVillageWorld,
  createVillageWorldFromState,
} from "../world";
import { compileVillagePlace, type CompiledVillagePlace } from "../place";

function adjacentToCliff(
  state: ReturnType<typeof desktopFixtureState>,
  cell: { x: number; z: number }
): boolean {
  return [
    [0, 1],
    [1, 0],
    [-1, 0],
    [0, -1],
  ].some(([dx, dz]) => {
    const x = cell.x + dx!;
    const z = cell.z + dz!;
    if (x < 0 || z < 0 || x >= state.size || z >= state.size) return false;
    return state.terrain[z]?.[x]?.kind === "cliff";
  });
}

function siteNodeId(compiled: CompiledVillagePlace, siteId: string): string {
  const site = compiled.layout.sites.find((candidate) => candidate.id === siteId);
  expect(site, `missing site ${siteId}`).toBeTruthy();
  return site!.nodeIds[0]!;
}

describe("village editable place compilation", () => {
  it("compiles the authored Cliffside Harbor place into one graph and typed sites", () => {
    const state = desktopFixtureState();
    const compiled = compileVillagePlace(state);

    expect(state.terrain).toHaveLength(24);
    expect(state.terrain[0]).toHaveLength(24);
    expect(compiled.layout.graph.nodes.length).toBeGreaterThan(100);
    expect(compiled.layout.graph.edges.length).toBeGreaterThan(200);

    const siteKinds = compiled.layout.sites.reduce<Record<string, number>>(
      (counts, site) => {
        counts[site.kind] = (counts[site.kind] ?? 0) + 1;
        return counts;
      },
      {}
    );
    expect(siteKinds.garden).toBe(3);
    expect(siteKinds.fishing).toBe(2);
    expect(siteKinds.store).toBe(1);
    expect(siteKinds.bridge).toBe(2);

    expect(compiled.storeSiteId).toBe("store:13,14");
    expect(compiled.workCells.some((cell) => cell.siteId === "store:13,14")).toBe(true);

    const bridge = compiled.bridges.find(
      (candidate) => candidate.cell.x === 10 && candidate.cell.z === 15
    );
    expect(bridge).toBeTruthy();
    expect(bridge?.open).toBe(true);
    expect(bridge?.variant).toBe("rope");
    expect(bridge?.visualAssetId).toBe("bridge-rope");
    const endpoints = [bridge?.from, bridge?.to]
      .map((cell) => cell && `${cell.x},${cell.z}`)
      .sort();
    expect(endpoints).toEqual(["11,15", "9,15"]);
    expect(bridge?.yaw).toBeCloseTo(Math.atan2(-2, 0), 9);
    expect(bridge?.span).toBeCloseTo(1.22, 9);

    const bridgeEdges = compiled.layout.graph.edges.filter(
      (edge) => edge.kind === "bridge"
    );
    expect(bridgeEdges).toHaveLength(2);
    expect(bridgeEdges.every((edge) => edge.passable)).toBe(true);
    // Every valid placed bridge is ordinary graph topology, including the
    // upper terrace crossing.
    expect(compiled.bridges.some((entry) => entry.cell.x === 10 && entry.cell.z === 6)).toBe(true);
  });

  it("damaging a bridge keeps its repair site/closed edge and completion opens it; demolition removes it", () => {
    const state = desktopFixtureState();
    const world = createVillageWorldFromState(state);
    const before = compileVillagePlace(world.getState());
    const edgeId = "edge:bridge:10,15";
    const beforeEdge = before.layout.graph.edges.find((edge) => edge.id === edgeId);
    expect(beforeEdge).toMatchObject({
      kind: "bridge",
      passable: true,
    });
    expect(
      before.layout.graph.edges.some(
        (edge) =>
          beforeEdge !== undefined &&
          edge.from === beforeEdge.from &&
          edge.to === beforeEdge.to
      )
    ).toBe(true);

    // Generic erase/place edits never damage, open or delete a placement.
    expect(world.erase(10, 15)).toBe(true);
    expect(world.place(10, 15)).toBe(true);
    expect(
      compileVillagePlace(world.getState()).bridges.find(
        (candidate) => candidate.placementId === "bridge:10,15"
      )?.status
    ).toBe("open");

    expect(world.damageBridgePlacement("bridge:10,15")).toBe(true);
    const damaged = compileVillagePlace(world.getState());
    const damagedMain = damaged.bridges.find(
      (candidate) => candidate.placementId === "bridge:10,15"
    )!;
    expect(damagedMain.status).toBe("damaged");
    expect(damagedMain.open).toBe(false);
    expect(damaged.layout.graph.edges.find((edge) => edge.id === edgeId)).toMatchObject({
      kind: "bridge",
      passable: false,
    });
    expect(
      damaged.layout.sites.some(
        (site) =>
          site.kind === "bridge" &&
          site.id === "bridge:10,15" &&
          site.rule.type === "repair_edge"
      )
    ).toBe(true);
    // Other placements remain ordinary and open.
    expect(
      damaged.layout.sites.some((site) => site.id === "bridge:10,6")
    ).toBe(true);

    expect(
      world.applyBridgeCompletion("completion:test", "bridge:10,15")
    ).toBe(true);
    // Idempotent replay of the same completion is a no-op.
    expect(
      world.applyBridgeCompletion("completion:test", "bridge:10,15")
    ).toBe(false);
    const reopened = compileVillagePlace(world.getState());
    expect(reopened.layout.graph.edges.find((edge) => edge.id === edgeId)).toMatchObject({
      kind: "bridge",
      passable: true,
    });
    expect(
      reopened.layout.sites.some(
        (site) => site.kind === "bridge" && site.id === "bridge:10,15"
      )
    ).toBe(true);

    expect(world.demolishBridgePlacement("bridge:10,15")).toBe(true);
    const demolished = compileVillagePlace(world.getState());
    expect(
      demolished.bridges.some(
        (candidate) => candidate.placementId === "bridge:10,15"
      )
    ).toBe(false);
    expect(demolished.layout.graph.edges.some((edge) => edge.id === edgeId)).toBe(false);
    expect(
      demolished.layout.sites.some(
        (site) => site.kind === "bridge" && site.id === "bridge:10,15"
      )
    ).toBe(false);
    expect(
      demolished.layout.graph.edges.some((edge) => edge.kind === "bridge")
    ).toBe(true);
  });

  it("excludes occupied building and garden footprints and anchors work/home on explicit open approaches", () => {
    for (const state of [desktopFixtureState()]) {
      const plan = resolveWorld(state);
      const compiled = compileVillagePlace(state);
      const occupied = new Set<string>([
        ...plan.buildings.map((building) => `${building.x},${building.z}`),
        ...plan.gardens.map((garden) => `${garden.x},${garden.z}`),
      ]);
      const nodeIds = new Set(
        compiled.layout.graph.nodes.map((node) => node.id)
      );

      for (const key of occupied) {
        expect(compiled.nodeCells.has(`cell:${key}`)).toBe(false);
      }
      for (const site of compiled.layout.sites) {
        if (site.kind === "bridge") continue;
        const nodeId = site.nodeIds[0]!;
        expect(nodeIds.has(nodeId)).toBe(true);
        const approach = compiled.nodeCells.get(nodeId)!;
        expect(
          occupied.has(`${approach.x},${approach.z}`)
        ).toBe(false);
        const footprint = compiled.siteCells.get(site.id);
        expect(footprint, `missing footprint for ${site.id}`).toBeTruthy();
        const approachDistance =
          Math.abs(approach.x - footprint!.x) +
          Math.abs(approach.z - footprint!.z);
        expect(approachDistance).toBeGreaterThanOrEqual(1);
        expect(approachDistance).toBeLessThanOrEqual(4);
      }
      const workNodeIds = compiled.layout.sites
        .filter((site) => site.kind !== "bridge")
        .map((site) => site.nodeIds[0]!);
      expect(new Set(workNodeIds).size).toBe(workNodeIds.length);
      expect(compiled.homes.length).toBeGreaterThan(0);
      for (const home of compiled.homes) {
        expect(nodeIds.has(home.nodeId)).toBe(true);
        expect(occupied.has(`${home.cell.x},${home.cell.z}`)).toBe(true);
        expect(
          occupied.has(`${home.approach.x},${home.approach.z}`)
        ).toBe(false);
        const homeDistance =
          Math.abs(home.approach.x - home.cell.x) +
          Math.abs(home.approach.z - home.cell.z);
        expect(homeDistance).toBeGreaterThanOrEqual(1);
        expect(homeDistance).toBeLessThanOrEqual(4);
        expect(adjacentToCliff(state, home.approach)).toBe(false);
      }
    }
  });

  it("compiles a generated classic island test fixture without playable sites", () => {
    const world = createClassicIslandWorld(1337);
    const compiled = compileVillagePlace(world.getState());
    expect(compiled.layout.graph.nodes.length).toBeGreaterThan(100);
    expect(compiled.layout.graph.edges.length).toBeGreaterThan(100);
    expect(compiled.layout.sites.filter((site) => site.kind !== "crossing")).toEqual(
      []
    );
  });
});

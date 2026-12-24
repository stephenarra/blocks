import { describe, expect, it } from "vitest";

import {
  desktopFixtureState,
} from "./testFixtures";
import {
  previewBridgePlacement,
  previewBridgeEndpoints,
  resolveVillageEnvironment,
  type VillagePlace,
} from "../environment";
import {
  VILLAGE_BRIDGE_DEFINITIONS,
  createBridgePlacement,
  createStructurePlacement,
  type BridgePlacement,
} from "../placements";
import {
  classicStarterBridgePlacement,
  starterBridgePlacementsForLayout,
} from "../starterPlacements";
import { createClassicIslandWorld, createVillageWorld } from "../world";

function placeWith(
  base: VillagePlace,
  placements: readonly BridgePlacement[],
  revision = 1
): VillagePlace {
  return {
    ...base,
    revision,
    placements,
  };
}

describe("shared village environment resolution", () => {
  it("resolves a starter and a fresh placement at the same cell to the same geometry", () => {
    const base = desktopFixtureState() as VillagePlace;
    const starter = starterBridgePlacementsForLayout("cliffside-harbor");
    expect(starter.length).toBeGreaterThanOrEqual(2);
    expect(starter.every((placement) => placement.variant === "rope")).toBe(true);

    const fromStarter = resolveVillageEnvironment(
      placeWith(base, starter)
    );
    expect(fromStarter.errors).toEqual([]);
    const mainStarter = fromStarter.bridges.find(
      (bridge) => bridge.cells[0]?.x === 10 && bridge.cells[0]?.z === 15
    );
    expect(mainStarter).toBeTruthy();
    expect(mainStarter!.variant).toBe("rope");
    expect(mainStarter!.visualAssetId).toBe(
      VILLAGE_BRIDGE_DEFINITIONS.rope.visualAssetId
    );

    // Fresh placement on the same cell with the same explicit endpoints uses
    // the same resolver and definition table.
    const freshMain = createBridgePlacement({
      cell: { x: 10, z: 15 },
      endpoints: [
        { x: 11, z: 15 },
        { x: 9, z: 15 },
      ],
      variant: "rope",
    });
    const fresh = resolveVillageEnvironment(placeWith(base, [freshMain]));
    const freshResolved = fresh.bridges[0]!;
    expect(freshResolved.edgeId).toBe(mainStarter!.edgeId);
    expect(freshResolved.visualAssetId).toBe(mainStarter!.visualAssetId);
    expect(freshResolved.yaw).toBeCloseTo(mainStarter!.yaw, 9);
    expect(freshResolved.span).toBe(mainStarter!.span);
    expect(freshResolved.endpointCells).toEqual(mainStarter!.endpointCells);
  });

  it("places a fresh bridge over new water with explicit endpoints and resolves style from the placement", () => {
    const base = desktopFixtureState() as VillagePlace;
    // Cell (10,19) is fresh water in Cliffside Harbor.
    const endpoints = previewBridgeEndpoints(base, { x: 10, z: 19 });
    expect(endpoints).not.toBeNull();
    const placement = createBridgePlacement({
      cell: { x: 10, z: 19 },
      endpoints: endpoints!,
      variant: "stone",
    });
    const resolved = resolveVillageEnvironment(
      placeWith(base, [placement])
    );
    expect(resolved.errors).toEqual([]);
    expect(resolved.bridges).toHaveLength(1);
    const bridge = resolved.bridges[0]!;
    expect(bridge.placementId).toBe("bridge:10,19");
    expect(bridge.variant).toBe("stone");
    expect(bridge.visualAssetId).toBe("bridge-stone");
    expect(bridge.status).toBe("open");
    const edge = resolved.layout.graph.edges.find(
      (candidate) => candidate.id === bridge.edgeId
    );
    expect(edge).toMatchObject({ kind: "bridge", passable: true });
    expect(edge!.from).toBe(bridge.endpointNodeIds[0]);
    expect(edge!.to).toBe(bridge.endpointNodeIds[1]);
    expect(bridge.repairSite?.kind).toBe("bridge");
    expect(bridge.repairSite?.rule.type).toBe("repair_edge");
    expect(bridge.repairSite?.rule).toMatchObject({
      workSeconds: VILLAGE_BRIDGE_DEFINITIONS.stone.defaultWorkSeconds,
      inputs: { materials: 1 },
    });
  });

  it("canonicalizes reversed endpoints and yaw into the same shared geometry", () => {
    const base = desktopFixtureState() as VillagePlace;
    const forward = createBridgePlacement({
      cell: { x: 10, z: 15 },
      endpoints: [
        { x: 9, z: 15 },
        { x: 11, z: 15 },
      ],
      variant: "rope",
    });
    const reversed = createBridgePlacement({
      cell: { x: 10, z: 15 },
      endpoints: [
        { x: 11, z: 15 },
        { x: 9, z: 15 },
      ],
      variant: "rope",
    });
    const a = resolveVillageEnvironment(placeWith(base, [forward])).bridges[0]!;
    const b = resolveVillageEnvironment(placeWith(base, [reversed])).bridges[0]!;
    expect(a.endpointNodeIds).toEqual(b.endpointNodeIds);
    expect(a.endpointCells).toEqual(b.endpointCells);
    expect(a.yaw).toBeCloseTo(b.yaw, 9);
    const dx = a.endpointCells[1].x - a.endpointCells[0].x;
    const dz = a.endpointCells[1].z - a.endpointCells[0].z;
    expect(a.yaw).toBeCloseTo(Math.atan2(dx, dz), 9);
    expect(a.span).toBe(1.22);
  });

  it("rejects invalid endpoints and placements with explicit errors and no graph edge", () => {
    const base = desktopFixtureState() as VillagePlace;

    const cases: Array<{
      placement: BridgePlacement;
      code: string;
    }> = [
      {
        placement: createBridgePlacement({
          cell: { x: 10, z: 15 },
          endpoints: [
            { x: 9, z: 15 },
            { x: 10, z: 14 },
          ],
          variant: "rope",
        }),
        code: "endpoints_not_across_span",
      },
      {
        placement: createBridgePlacement({
          cell: { x: 10, z: 15 },
          endpoints: [
            { x: 9, z: 15 },
            { x: 9, z: 15 },
          ],
          variant: "rope",
        }),
        code: "duplicate_endpoints",
      },
    ];

    for (const testCase of cases) {
      const resolved = resolveVillageEnvironment(
        placeWith(base, [testCase.placement])
      );
      expect(resolved.errors[0]?.code).toBe(testCase.code);
      expect(resolved.bridges).toHaveLength(0);
      expect(
        resolved.layout.graph.edges.some((edge) => edge.kind === "bridge")
      ).toBe(false);
      expect(
        resolved.layout.sites.some((site) => site.kind === "bridge")
      ).toBe(false);
    }

    const buildingEndpoint = createBridgePlacement({
      cell: { x: 2, z: 6 },
      endpoints: [
        { x: 3, z: 6 },
        { x: 1, z: 6 },
      ],
      variant: "rope",
    });
    const blocked = resolveVillageEnvironment(
      placeWith(base, [buildingEndpoint])
    );
    expect(blocked.errors[0]?.code).toBe("endpoint_not_walkable");
    expect(blocked.bridges).toHaveLength(0);

    const notWater = createBridgePlacement({
      cell: { x: 9, z: 15 },
      endpoints: [
        { x: 8, z: 15 },
        { x: 10, z: 15 },
      ],
      variant: "rope",
    });
    const land = resolveVillageEnvironment(placeWith(base, [notWater]));
    expect(land.errors[0]?.code).toBe("cell_not_water");
    expect(land.bridges).toHaveLength(0);
  });

  it("previews a candidate placement with the same validation as commit", () => {
    const base = desktopFixtureState() as VillagePlace;
    const valid = createBridgePlacement({
      cell: { x: 10, z: 15 },
      endpoints: [
        { x: 9, z: 15 },
        { x: 11, z: 15 },
      ],
      variant: "rope",
    });
    const preview = previewBridgePlacement(base, valid);
    expect(preview.errors).toEqual([]);
    expect(preview.placement?.placementId).toBe(valid.id);
    expect(preview.placement?.yaw).toBeCloseTo(
      resolveVillageEnvironment(placeWith(base, [valid])).bridges[0]!.yaw,
      9
    );

    const invalid = createBridgePlacement({
      cell: { x: 10, z: 15 },
      endpoints: [
        { x: 9, z: 15 },
        { x: 10, z: 14 },
      ],
      variant: "rope",
    });
    const rejected = previewBridgePlacement(base, invalid);
    expect(rejected.placement).toBeNull();
    expect(rejected.errors.map((error) => error.code)).toContain(
      "endpoints_not_across_span"
    );
  });

  it("compiles multiple bridges and keeps a damaged bridge as a closed edge plus repair site", () => {
    const base = desktopFixtureState() as VillagePlace;
    const placements: BridgePlacement[] = [
      ...starterBridgePlacementsForLayout("cliffside-harbor"),
      {
        ...createBridgePlacement({
          cell: { x: 10, z: 19 },
          endpoints: previewBridgeEndpoints(
            placeWith(base, starterBridgePlacementsForLayout("cliffside-harbor")),
            { x: 10, z: 19 }
          )!,
          variant: "stone",
        }),
      },
    ];
    const open = resolveVillageEnvironment(placeWith(base, placements));
    expect(open.errors).toEqual([]);
    expect(open.bridges).toHaveLength(3);
    expect(
      open.layout.graph.edges.filter((edge) => edge.kind === "bridge")
    ).toHaveLength(3);
    expect(open.layout.sites.filter((site) => site.kind === "bridge")).toHaveLength(3);

    const damagedPlacements = placements.map((placement) =>
      placement.cells[0]?.x === 10 && placement.cells[0]?.z === 15
        ? { ...placement, status: "damaged" as const }
        : placement
    );
    const damaged = resolveVillageEnvironment(
      placeWith(base, damagedPlacements)
    );
    const main = damaged.bridges.find(
      (bridge) => bridge.placementId === "bridge:10,15"
    )!;
    expect(main.status).toBe("damaged");
    const edge = damaged.layout.graph.edges.find(
      (candidate) => candidate.id === main.edgeId
    );
    expect(edge).toMatchObject({ kind: "bridge", passable: false });
    expect(main.repairSite?.rule.type).toBe("repair_edge");
    expect(
      damaged.bridges.filter((bridge) => bridge.status === "open")
    ).toHaveLength(2);
  });

  it("materializes the authored map and the classic island starter as explicit placements", () => {
    for (const layout of ["cliffside-harbor"] as const) {
      const placements = starterBridgePlacementsForLayout(layout);
      expect(placements.length).toBeGreaterThan(0);
      expect(
        placements.every(
          (placement) =>
            placement.kind === "bridge" &&
            placement.cells.length === 1 &&
            placement.endpoints.length === 2 &&
            placement.variant === "rope" &&
            placement.status === "open"
        )
      ).toBe(true);
      const fixture = desktopFixtureState() as VillagePlace;
      const resolved = resolveVillageEnvironment(
        placeWith(fixture, placements)
      );
      expect(resolved.errors).toEqual([]);
      expect(resolved.bridges).toHaveLength(placements.length);
    }

    const island = createClassicIslandWorld(1337).getState();
    const classic = classicStarterBridgePlacement(island);
    expect(classic).not.toBeNull();
    expect(classic!.kind).toBe("bridge");
    const resolvedClassic = resolveVillageEnvironment({
      ...island,
      revision: 1,
      placements: [classic!],
    });
    expect(resolvedClassic.errors).toEqual([]);
    expect(resolvedClassic.bridges).toHaveLength(1);
    expect(resolvedClassic.bridges[0]!.status).toBe("open");
  });

  it("reports duplicate placement ids and duplicate deck cells instead of silently dropping them", () => {
    const base = desktopFixtureState() as VillagePlace;
    const one = createBridgePlacement({
      cell: { x: 10, z: 15 },
      endpoints: [
        { x: 9, z: 15 },
        { x: 11, z: 15 },
      ],
      variant: "rope",
    });
    const duplicateId = { ...one, variant: "stone" as const };
    const dup = resolveVillageEnvironment(placeWith(base, [one, duplicateId]));
    expect(dup.errors.map((error) => error.code)).toContain("duplicate_id");
    expect(dup.bridges).toHaveLength(1);

    const duplicateCell = {
      ...createBridgePlacement({
        id: "bridge:second",
        cell: { x: 10, z: 15 },
        endpoints: [
          { x: 9, z: 15 },
          { x: 11, z: 15 },
        ],
        variant: "stone",
      }),
    };
    const dupCell = resolveVillageEnvironment(
      placeWith(base, [one, duplicateCell])
    );
    expect(dupCell.errors.map((error) => error.code)).toContain("duplicate_cell");
    expect(dupCell.bridges).toHaveLength(1);
  });

  it("allocates distinct work positions for an arbitrary edited place without map-specific rules", () => {
    const base = desktopFixtureState() as VillagePlace;
    const terrain = Array.from({ length: 6 }, () =>
      Array.from({ length: 6 }, () => ({ kind: "meadow" as const, elevation: 0 }))
    );
    const synthetic: VillagePlace = {
      ...base,
      size: 6,
      terrain,
      heights: new Map(),
      trees: new Set(),
      stairs: new Map(),
      placements: [
        createStructurePlacement({
          id: "garden:2,2",
          kind: "garden",
          cell: { x: 2, z: 2 },
          approach: { x: 2, z: 3 },
        }),
        createStructurePlacement({
          id: "garden:3,2",
          kind: "garden",
          cell: { x: 3, z: 2 },
          approach: { x: 2, z: 3 },
        }),
      ],
      revision: 1,
    };
    const plan = { buildings: [], gardens: [], paths: [] };
    const resolved = resolveVillageEnvironment(synthetic, { plan });
    expect(resolved.errors).toEqual([]);
    const gardenSites = resolved.layout.sites.filter(
      (site) => site.kind === "garden"
    );
    expect(gardenSites).toHaveLength(2);
    const nodes = gardenSites.map((site) => site.nodeIds[0]);
    expect(new Set(nodes).size).toBe(2);
    for (const nodeId of nodes) {
      expect(nodeId).toBeTruthy();
      const placement = resolved.structurePlacements.find(
        (entry) => `cell:${entry.approach.x},${entry.approach.z}` === nodeId
      );
      expect(placement).toBeTruthy();
      expect(placement!.cell.x).toBeGreaterThanOrEqual(0);
      expect(placement!.cell.x).toBeLessThan(6);
    }
    const reversed = resolveVillageEnvironment(
      {
        ...synthetic,
        placements: [...(synthetic.placements ?? [])].reverse(),
      },
      { plan }
    );
    expect(reversed.fingerprint).toBe(resolved.fingerprint);
  });

  it("fingerprints canonical layout + factors independent of placement order and revision", () => {
    const base = desktopFixtureState() as VillagePlace;
    const placements = starterBridgePlacementsForLayout("cliffside-harbor");
    const first = resolveVillageEnvironment(placeWith(base, placements, 1));
    const reordered = resolveVillageEnvironment(
      placeWith(base, [...placements].reverse(), 9)
    );
    expect(reordered.fingerprint).toBe(first.fingerprint);
    expect(reordered.revision).toBe(9);
    expect(first.revision).toBe(1);
  });
});

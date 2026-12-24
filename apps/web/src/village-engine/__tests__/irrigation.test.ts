import {
  VILLAGE_DEFAULT_EDGE_TRAVEL_SECONDS,
  findVillageRoute,
  villageRouteCost,
} from "@blocks/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  VILLAGE_ECOSYSTEM_MAX_CHANNELS,
  VILLAGE_ECOSYSTEM_WATER_MIN_SAVED_SECONDS,
} from "../ecosystem";
import {
  revalidateVillagePlaceChange,
  resolveVillageEnvironment,
  type ResolvedVillageEnvironment,
  type VillagePlace,
} from "../environment";
import {
  channelPlacementIdFor,
  createStructurePlacement,
  type GridCell,
  type StructurePlacement,
} from "../placements";
import { createVillageRuntime, VILLAGE_STORAGE_KEY } from "../runtime";
import { collectVillageChannelPlacements } from "../scenePlan";
import {
  parseVillageSave,
  villageStorageKeyFor,
} from "../save";
import { createVillageWorld } from "../world";

function cellKey(cell: GridCell): string {
  return `${cell.x},${cell.z}`;
}

function landscapePlace(layout: "cliffside-harbor"): VillagePlace {
  const state = createVillageWorld(42, layout).getState();
  return {
    ...state,
    ecosystem: true,
    landscape: true,
    revision: 1,
  } as VillagePlace;
}

function waterRuleFor(
  environment: ResolvedVillageEnvironment,
  siteId: string
): { sourceNodeIds: readonly string[]; irrigated: boolean } | undefined {
  const site = environment.layout.sites.find((entry) => entry.id === siteId);
  if (!site || site.rule.type !== "produce") return undefined;
  return site.rule.water;
}

function gardenCellFromSiteId(siteId: string): GridCell | null {
  const match = /^garden:(-?\d+),(-?\d+)$/.exec(siteId);
  if (!match) return null;
  return { x: Number(match[1]), z: Number(match[2]) };
}

function installFakeStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
  return store;
}

function findPreviewCell(
  runtime: ReturnType<typeof createVillageRuntime>,
  kind: "road" | "wall"
): GridCell {
  const size = runtime.getWorldState().size;
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const preview = runtime.previewStructure(kind, { x, z });
      if (preview.placement && preview.errors.length === 0) return { x, z };
    }
  }
  throw new Error(`no previewable ${kind} cell`);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("village landscape irrigation environment", () => {
  it("gates water rules and irrigation offers on the opt-in landscape profile", () => {
    const state = landscapePlace("cliffside-harbor");
    const baseline = resolveVillageEnvironment(
      { ...state, landscape: false } as VillagePlace,
      { ecosystem: true, landscape: false }
    );
    expect(baseline.landscape).toBe(false);
    expect(baseline.channels).toEqual([]);
    expect(
      baseline.placeChanges.some((entry) => entry.community.kind === "water")
    ).toBe(false);
    for (const site of baseline.layout.sites.filter(
      (entry) => entry.kind === "garden" && entry.rule.type === "produce"
    )) {
      expect((site.rule as { water?: unknown }).water).toBeUndefined();
    }
    expect(
      baseline.layout.sites
        .filter((site) => site.rule.type === "project")
        .every(
          (site) =>
            (site.rule as { minimumFootfall?: unknown }).minimumFootfall ===
            undefined
        )
    ).toBe(true);

    const landscape = resolveVillageEnvironment(state, {
      ecosystem: true,
      landscape: true,
    });
    expect(landscape.landscape).toBe(true);
    expect(landscape.errors).toEqual([]);
    const gardens = landscape.layout.sites.filter(
      (site) => site.kind === "garden" && site.rule.type === "produce"
    );
    expect(gardens.length).toBeGreaterThan(0);
    const nodeIds = new Set(landscape.layout.graph.nodes.map((node) => node.id));
    const nodeCells = new Map<string, GridCell>();
    for (const node of landscape.layout.graph.nodes) {
      const match = /^cell:(-?\d+),(-?\d+)$/.exec(node.id);
      if (match) {
        nodeCells.set(node.id, { x: Number(match[1]), z: Number(match[2]) });
      }
    }
    for (const garden of gardens) {
      const water = (garden.rule as { water?: { sourceNodeIds: string[]; irrigated: boolean } }).water;
      expect(water).toBeTruthy();
      expect(water!.sourceNodeIds.length).toBeGreaterThan(0);
      expect(new Set(water!.sourceNodeIds).size).toBe(water!.sourceNodeIds.length);
      expect([...water!.sourceNodeIds].sort()).toEqual(water!.sourceNodeIds);
      expect(water!.irrigated).toBe(false);
      for (const sourceNodeId of water!.sourceNodeIds) {
        expect(nodeIds.has(sourceNodeId)).toBe(true);
        const cell = nodeCells.get(sourceNodeId)!;
        const adjacentWater = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dz]) => {
          const nx = cell.x + dx!;
          const nz = cell.z + dz!;
          const terrain = state.terrain[nz]?.[nx];
          return terrain?.kind === "water";
        });
        expect(adjacentWater).toBe(true);
      }
    }
    expect(
      landscape.placeChanges.filter(
        (entry) => entry.community.kind === "water"
      ).length
    ).toBeGreaterThan(0);
    for (const entry of landscape.placeChanges) {
      const community = entry.community;
      if (community.kind !== "water") continue;
      expect(gardens.some((garden) => garden.id === community.siteId)).toBe(
        true
      );
    }
  });

  it("derives bounded short channel alternatives with real geometry and meaningful savings", () => {
    for (const layout of ["cliffside-harbor"] as const) {
      const state = landscapePlace(layout);
      const environment = resolveVillageEnvironment(state, {
        ecosystem: true,
        landscape: true,
      });
      expect(environment.errors).toEqual([]);
      const gardenSites = environment.layout.sites.filter(
        (site) => site.kind === "garden" && site.rule.type === "produce"
      );
      const nodeCells = new Map<string, GridCell>();
      for (const node of environment.layout.graph.nodes) {
        const match = /^cell:(-?\d+),(-?\d+)$/.exec(node.id);
        if (match) {
          nodeCells.set(node.id, { x: Number(match[1]), z: Number(match[2]) });
        }
      }
      const channelOffers = environment.placeChanges.filter(
        (entry) => entry.community.kind === "water" && entry.purpose === "channel"
      );
      expect(channelOffers.length).toBeGreaterThan(0);
      expect(channelOffers.length).toBeLessThanOrEqual(
        VILLAGE_ECOSYSTEM_MAX_CHANNELS
      );
      for (const offer of channelOffers) {
        expect(offer.kind).toBe("channel");
        expect(offer.completion.kind).toBe("place_change");
        expect(offer.completion).toEqual({
          kind: "place_change",
          changeId: offer.changeId,
        });
        expect(offer.plan.channel).toBeTruthy();
        expect(offer.plan.placement).toBeNull();
        const community = offer.community;
        if (community.kind !== "water") throw new Error("expected water need");
        expect(offer.plan.channel!.targetSiteId).toBe(community.siteId);
        const targetGarden = gardenSites.find(
          (site) => site.id === community.siteId
        );
        expect(targetGarden).toBeTruthy();
        const channel = offer.plan.channel!;
        expect(channel.kind).toBe("channel");
        expect(channel.cells.length).toBeGreaterThan(0);
        expect(channel.cells.length).toBeLessThanOrEqual(4);
        expect(offer.cells).toEqual(channel.cells);
        expect(offer.sourceCell).toEqual(channel.sourceCell);
        const sourceTerrain = state.terrain[channel.sourceCell.z]?.[
          channel.sourceCell.x
        ];
        expect(sourceTerrain?.kind).toBe("water");
        const sourceElevation = sourceTerrain?.elevation ?? 0;
        let previous = channel.sourceCell;
        let previousElevation = sourceElevation;
        for (const cell of channel.cells) {
          expect(
            Math.abs(cell.x - previous.x) + Math.abs(cell.z - previous.z)
          ).toBe(1);
          const terrain = state.terrain[cell.z]?.[cell.x];
          expect(terrain).toBeTruthy();
          expect(terrain!.kind).not.toBe("water");
          expect(terrain!.kind).not.toBe("cliff");
          expect(terrain!.elevation).toBeLessThanOrEqual(previousElevation + 1e-9);
          expect(terrain!.elevation).toBeLessThanOrEqual(sourceElevation + 1e-9);
          expect(state.trees.has(cellKey(cell))).toBe(false);
          expect(state.heights.get(cellKey(cell)) ?? 0).toBe(0);
          expect(nodeCells.has(`cell:${cellKey(cell)}`)).toBe(true);
          previousElevation = terrain!.elevation;
          previous = cell;
        }
        expect(
          Math.abs(channel.cells[0]!.x - channel.sourceCell.x) +
            Math.abs(channel.cells[0]!.z - channel.sourceCell.z)
        ).toBe(1);
        const bedCell = gardenCellFromSiteId(targetGarden!.id);
        expect(bedCell).toBeTruthy();
        const outlet = channel.cells[channel.cells.length - 1]!;
        expect(
          Math.abs(outlet.x - bedCell!.x) + Math.abs(outlet.z - bedCell!.z)
        ).toBe(1);
        expect(channel.id).toBe(
          channelPlacementIdFor(bedCell!, channel.sourceCell)
        );
        expect(offer.placementId).toBe(channel.id);
        expect(offer.cell).toEqual(outlet);
        expect(offer.markerCell).toEqual(outlet);

        const facts = waterRuleFor(environment, targetGarden!.id);
        expect(facts).toBeTruthy();
        const workNode = targetGarden!.nodeIds[0]!;
        let bestCost = Number.POSITIVE_INFINITY;
        for (const sourceNodeId of facts!.sourceNodeIds) {
          const route = findVillageRoute(
            environment.layout.graph,
            workNode,
            sourceNodeId
          );
          if (!route) continue;
          bestCost = Math.min(
            bestCost,
            villageRouteCost(environment.layout.graph, route)
          );
        }
        const expectedSaved = bestCost * 2 * VILLAGE_DEFAULT_EDGE_TRAVEL_SECONDS;
        expect(community.minimumSecondsSaved).toBeCloseTo(
          expectedSaved,
          6
        );
        expect(community.minimumSecondsSaved).toBeGreaterThanOrEqual(
          VILLAGE_ECOSYSTEM_WATER_MIN_SAVED_SECONDS
        );
        expect(community.minimumSecondsSaved).toBeGreaterThan(0);
        const marker = environment.markers.find(
          (entry) => entry.siteId === offer.siteId
        );
        expect(marker).toMatchObject({
          purpose: "project:channel",
          kind: "channel",
          cell: offer.markerCell,
          cells: offer.cells,
          visualAssetId: "channel-irrigation",
        });
      }

      // Road proposals carry core minimumFootfall so commitments require
      // actual completed walking legs on the candidate route in landscape.
      const roadSites = environment.layout.sites.filter(
        (site) =>
          site.rule.type === "project" &&
          site.kind === "road" &&
          site.rule.community?.kind === "haul"
      );
      expect(roadSites.length).toBeGreaterThan(0);
      const edgeIds = new Set(environment.layout.graph.edges.map((edge) => edge.id));
      for (const road of roadSites) {
        const footfall = (
          road.rule as {
            minimumFootfall?: {
              edgeIds: readonly string[];
              passages: number;
            };
          }
        ).minimumFootfall;
        expect(footfall).toBeTruthy();
        expect(footfall!.edgeIds.length).toBeGreaterThan(0);
        expect(footfall!.passages).toBeGreaterThan(0);
        for (const edgeId of footfall!.edgeIds) {
          expect(edgeIds.has(edgeId)).toBe(true);
          const edge = environment.layout.graph.edges.find(
            (entry) => entry.id === edgeId
          )!;
          expect(edge.kind).toBe("path");
          expect(edge.passable).toBe(true);
        }
      }

      // Deterministic and placement-order independent.
      const repeat = resolveVillageEnvironment(state, {
        ecosystem: true,
        landscape: true,
      });
      expect(repeat.fingerprint).toBe(environment.fingerprint);
      expect(repeat.channels.map((entry) => entry.placementId)).toEqual(
        environment.channels.map((entry) => entry.placementId)
      );
      expect(
        repeat.placeChanges
          .filter((entry) => entry.community.kind === "water")
          .map((entry) => [
            entry.siteId,
            entry.community,
            entry.cells.map(cellKey),
          ])
      ).toEqual(
        environment.placeChanges
          .filter((entry) => entry.community.kind === "water")
          .map((entry) => [
            entry.siteId,
            entry.community,
            entry.cells.map(cellKey),
          ])
      );
      const reordered = resolveVillageEnvironment(
        {
          ...state,
          placements: [...(state.placements ?? [])].reverse(),
        } as VillagePlace,
        { ecosystem: true, landscape: true }
      );
      expect(reordered.fingerprint).toBe(environment.fingerprint);
    }
  });

  it("applies tracked channels, dries/irrigates via actual inlet, and rejects stale or partial plans", () => {
    const crossLayout = landscapePlace("cliffside-harbor");
    const environment = resolveVillageEnvironment(crossLayout, {
      ecosystem: true,
      landscape: true,
    });
    const offer = environment.placeChanges.find(
      (entry) => entry.community.kind === "water" && entry.purpose === "channel"
    )!;
    const channel = offer.plan.channel!;
    expect(revalidateVillagePlaceChange(crossLayout, offer.plan)).toEqual({
      valid: true,
      alreadySatisfied: false,
      errors: [],
    });

    const withChannel: VillagePlace = {
      ...crossLayout,
      revision: 2,
      placements: [...(crossLayout.placements ?? []), channel],
    };
    const irrigated = resolveVillageEnvironment(withChannel, {
      ecosystem: true,
      landscape: true,
    });
    expect(irrigated.errors).toEqual([]);
    expect(irrigated.channels).toHaveLength(1);
    expect(irrigated.channels[0]).toMatchObject({
      kind: "channel",
      placementId: channel.id,
      targetSiteId: channel.targetSiteId,
      cells: channel.cells,
      sourceCell: channel.sourceCell,
      inletCell: channel.sourceCell,
      wet: true,
      blocked: false,
      status: "wet",
      waterState: "wet",
      visualAssetId: "channel-irrigation",
      label: "Irrigation channel",
    });
    expect(irrigated.channels[0]!.endpointCells).toEqual([
      channel.cells[0],
      channel.cells[channel.cells.length - 1],
    ]);
    expect(waterRuleFor(irrigated, channel.targetSiteId)?.irrigated).toBe(true);
    for (const site of irrigated.layout.sites.filter(
      (entry) =>
        entry.kind === "garden" &&
        entry.rule.type === "produce" &&
        entry.id !== channel.targetSiteId
    )) {
      expect(
        (site.rule as { water?: { irrigated?: boolean } }).water?.irrigated
      ).not.toBe(true);
    }
    const channelMarker = irrigated.markers.find(
      (entry) => entry.purpose === "channel"
    );
    expect(channelMarker).toMatchObject({
      kind: "channel",
      placementId: channel.id,
      cells: channel.cells,
      visualAssetId: "channel-irrigation",
    });
    const projected = collectVillageChannelPlacements(
      irrigated,
      withChannel as unknown as Parameters<
        typeof collectVillageChannelPlacements
      >[1]
    );
    const projectedChannel = projected.find(
      (entry) => entry.placementId === channel.id
    )!;
    expect(projectedChannel.wet).toBe(true);
    expect(projectedChannel.blocked).toBe(false);
    expect(projectedChannel.inletCell).toEqual(channel.sourceCell);
    expect(projectedChannel.cells.map(cellKey).sort()).toEqual(
      channel.cells.map(cellKey).sort()
    );

    // Dry inlet: placed channel becomes invalid and the garden stops irrigating.
    const dryTerrain = withChannel.terrain.map((row) =>
      row.map((cell) => ({ ...cell }))
    );
    dryTerrain[channel.sourceCell.z]![channel.sourceCell.x] = {
      kind: "meadow",
      elevation: 0,
    };
    const dryPlaced: VillagePlace = { ...withChannel, terrain: dryTerrain };
    const dryEnvironment = resolveVillageEnvironment(dryPlaced, {
      ecosystem: true,
      landscape: true,
    });
    expect(dryEnvironment.channels).toEqual([]);
    expect(dryEnvironment.errors.map((entry) => entry.code)).toContain(
      "channel_inlet_dry"
    );
    expect(waterRuleFor(dryEnvironment, channel.targetSiteId)?.irrigated).toBe(
      false
    );

    // Revalidation rejects a stale plan when the inlet dries, a tree enters
    // the strip, terrain elevates, or a structure occupies the footprint.
    const dryBase: VillagePlace = { ...crossLayout, terrain: dryTerrain };
    const dryValidation = revalidateVillagePlaceChange(dryBase, offer.plan);
    expect(dryValidation.valid).toBe(false);
    expect(dryValidation.alreadySatisfied).toBe(false);
    expect(dryValidation.errors[0]?.code).toBe("channel_inlet_dry");

    const treeBase: VillagePlace = {
      ...crossLayout,
      trees: new Set([...crossLayout.trees, cellKey(channel.cells[0]!)]),
    };
    const treeValidation = revalidateVillagePlaceChange(treeBase, offer.plan);
    expect(treeValidation.valid).toBe(false);
    expect(treeValidation.errors[0]?.code).toBe("cell_has_tree");

    const raisedTerrain = crossLayout.terrain.map((row) =>
      row.map((cell) => ({ ...cell }))
    );
    raisedTerrain[channel.cells[0]!.z]![channel.cells[0]!.x] = {
      kind: "meadow",
      elevation: 1,
    };
    const raisedValidation = revalidateVillagePlaceChange(
      { ...crossLayout, terrain: raisedTerrain },
      offer.plan
    );
    expect(raisedValidation.valid).toBe(false);
    expect(raisedValidation.errors[0]?.code).toBe("channel_uphill");

    const heightValidation = revalidateVillagePlaceChange(
      {
        ...crossLayout,
        heights: new Map([
          ...crossLayout.heights,
          [cellKey(channel.cells[0]!), 1],
        ]),
      },
      offer.plan
    );
    expect(heightValidation.valid).toBe(false);
    expect(heightValidation.errors[0]?.code).toBe("cell_occupied");

    const wallCell = channel.cells[0]!;
    let wallApproach: GridCell | null = null;
    for (const node of environment.layout.graph.nodes) {
      const match = /^cell:(-?\d+),(-?\d+)$/.exec(node.id);
      if (!match) continue;
      const cell = { x: Number(match[1]), z: Number(match[2]) };
      if (
        Math.abs(cell.x - wallCell.x) + Math.abs(cell.z - wallCell.z) === 1
      ) {
        wallApproach = cell;
        break;
      }
    }
    expect(wallApproach).toBeTruthy();
    const wallPlacement = createStructurePlacement({
      id: `wall:${cellKey(wallCell)}`,
      kind: "wall",
      cell: wallCell,
      approach: wallApproach!,
    });
    const footprintValidation = revalidateVillagePlaceChange(
      {
        ...crossLayout,
        placements: [...(crossLayout.placements ?? []), wallPlacement],
      },
      offer.plan
    );
    expect(footprintValidation.valid).toBe(false);
    expect(footprintValidation.errors[0]?.code).toBe("cell_occupied");

    // Wrong outlet (truncated strip no longer touches the bed) is rejected.
    if (channel.cells.length > 1) {
      const badOutletPlan = {
        ...offer.plan,
        channel: {
          ...channel,
          cells: channel.cells.slice(0, channel.cells.length - 1),
          id: `${channel.id}:bad`,
        },
      };
      const badOutlet = revalidateVillagePlaceChange(crossLayout, badOutletPlan);
      expect(badOutlet.valid).toBe(false);
      expect(badOutlet.errors[0]?.code).toBe("channel_outlet_not_at_bed");
    }

    // Replaying application of an already-present channel is alreadySatisfied
    // and cannot partially commit a second channel.
    const existingValidation = revalidateVillagePlaceChange(
      withChannel,
      offer.plan
    );
    expect(existingValidation.valid).toBe(false);
    expect(existingValidation.alreadySatisfied).toBe(true);
  });

  it("offers a closer garden when no gravity channel exists and marks the old garden fallow-eligible by observation", () => {
    const size = 6;
    const terrain = Array.from({ length: size }, (_, z) =>
      Array.from({ length: size }, (_, x) => {
        if (z === 0) return { kind: "water", elevation: 0 };
        const surroundedOldBed =
          ((Math.abs(x - 4) === 1 && z === 4) ||
            (Math.abs(z - 4) === 1 && x === 4));
        if (surroundedOldBed) return { kind: "hill", elevation: 1 };
        return { kind: "meadow", elevation: 0 };
      })
    );
    const oldGarden = createStructurePlacement({
      kind: "garden",
      cell: { x: 4, z: 4 },
      approach: { x: 4, z: 5 },
    });
    const place = {
      seed: 42,
      size,
      terrain,
      heights: new Map<string, number>(),
      trees: new Set<string>(),
      stairs: new Map(),
      placements: [oldGarden],
      revision: 1,
      ecosystem: true,
      landscape: true,
      version: 1,
    } as unknown as VillagePlace;
    const environment = resolveVillageEnvironment(place, {
      ecosystem: true,
      landscape: true,
    });
    expect(environment.errors).toEqual([]);
    const waterOffers = environment.placeChanges.filter(
      (entry) => entry.community.kind === "water"
    );
    expect(
      waterOffers.some((entry) => entry.purpose === "channel")
    ).toBe(false);
    const relocation = waterOffers.find((entry) => entry.purpose === "garden");
    expect(relocation).toBeTruthy();
    expect(relocation!.community).toMatchObject({
      kind: "water",
      siteId: oldGarden.id,
    });
    expect(relocation!.community.kind === "water").toBe(true);
    if (relocation!.community.kind === "water") {
      expect(relocation!.community.minimumSecondsSaved).toBeGreaterThan(0);
      expect(relocation!.community.minimumSecondsSaved).toBeGreaterThanOrEqual(
        VILLAGE_ECOSYSTEM_WATER_MIN_SAVED_SECONDS
      );
    }
    expect(relocation!.plan.placement?.kind).toBe("garden");
    expect(relocation!.plan.placement?.replacesSiteId).toBe(oldGarden.id);
    expect(relocation!.plan.targetSiteId).toBe(oldGarden.id);
    expect(relocation!.replacesSiteId).toBe(oldGarden.id);
    expect(relocation!.plan.cell).not.toEqual(oldGarden.cells[0]);
    expect(waterRuleFor(environment, oldGarden.id)?.irrigated).toBe(false);
    expect(
      environment.layout.sites.some((site) => site.id === oldGarden.id)
    ).toBe(true);
    expect(revalidateVillagePlaceChange(place, relocation!.plan)).toEqual({
      valid: true,
      alreadySatisfied: false,
      errors: [],
    });

    const placed: VillagePlace = {
      ...place,
      revision: 2,
      placements: [...(place.placements ?? []), relocation!.plan.placement!],
    };
    const after = resolveVillageEnvironment(placed, {
      ecosystem: true,
      landscape: true,
    });
    expect(after.errors).toEqual([]);
    expect(after.fallowEligibleSiteIds).toEqual([oldGarden.id]);
    expect(
      after.markers.find((marker) => marker.siteId === oldGarden.id)
    ).toMatchObject({ fallowEligible: true });
    expect(
      after.markers.find(
        (marker) => marker.siteId === relocation!.plan.placement!.id
      )?.fallowEligible
    ).toBeUndefined();
    // Both old and replacement gardens remain production boundaries; the old
    // garden is not demolished by the replacement completion.
    expect(
      after.layout.sites.some(
        (site) =>
          site.id === oldGarden.id &&
          site.kind === "garden" &&
          site.rule.type === "produce"
      )
    ).toBe(true);
    expect(
      after.layout.sites.some(
        (site) =>
          site.id === relocation!.plan.placement!.id &&
          site.kind === "garden" &&
          site.rule.type === "produce"
      )
    ).toBe(true);
    const stale = revalidateVillagePlaceChange(placed, relocation!.plan);
    expect(stale.valid).toBe(false);
    expect(stale.alreadySatisfied).toBe(true);

    // Missing outlet/target metadata is rejected in a synthetic candidate.
    const placeMissingTarget: VillagePlace = {
      ...place,
      placements: [],
      plan: undefined,
    } as unknown as VillagePlace;
    const targetValidation = revalidateVillagePlaceChange(
      placeMissingTarget,
      {
        ...relocation!.plan,
        channel: {
          id: "channel:missing",
          kind: "channel",
          cells: [{ x: 1, z: 1 }],
          targetSiteId: "garden:9,9",
          sourceCell: { x: 0, z: 0 },
        },
        placement: null,
      }
    );
    expect(targetValidation.valid).toBe(false);
    expect(targetValidation.errors[0]?.code).toBe("target_removed");
  });

  it("replays tracked irrigation channels deterministically from the canonical save slot", () => {
    const store = installFakeStorage();
    const canonicalKey = villageStorageKeyFor("cliffside-harbor");
    expect(canonicalKey).toBe(VILLAGE_STORAGE_KEY);

    const logistics = createVillageRuntime({
      seed: 42,
      layout: "cliffside-harbor",
      simProfile: "logistics-only",
    });
    const logisticsEnvironment = logistics.getEnvironment();
    expect(logisticsEnvironment.landscape).toBe(false);
    expect(logisticsEnvironment.channels).toEqual([]);
    expect(logistics.getObservation().landHistory.trails).toEqual([]);

    const runtime = createVillageRuntime({
      seed: 42,
      layout: "cliffside-harbor",
    });
    expect(runtime.getEcosystemEnabled?.()).toBe(true);
    expect(runtime.getLandscapeEnabled?.()).toBe(true);
    const initialEnvironment = runtime.getEnvironment();
    expect(initialEnvironment.landscape).toBe(true);
    expect(initialEnvironment.channels).toEqual([]);
    const coreBefore = runtime.getObservation().core as {
      landHistory?: { trails: unknown[]; fallowSiteIds: string[] };
    };
    expect(coreBefore.landHistory).toBeTruthy();
    expect(Array.isArray(coreBefore.landHistory!.fallowSiteIds)).toBe(true);
    // Runtime reuses its derivation while the authoritative place revision
    // is unchanged (no per-tick re-derivation).
    runtime.advance(0.02);
    expect(runtime.getEnvironment()).toBe(initialEnvironment);
    runtime.advance(0.02);
    expect(runtime.getEnvironment()).toBe(initialEnvironment);
    const wallCell = findPreviewCell(runtime, "wall");
    expect(runtime.placeStructure("wall", wallCell)).toBe(true);
    const editedEnvironment = runtime.getEnvironment();
    expect(editedEnvironment).not.toBe(initialEnvironment);
    expect(editedEnvironment.revision).toBeGreaterThan(
      initialEnvironment.revision
    );
    runtime.advance(0.02);
    expect(runtime.getEnvironment()).toBe(editedEnvironment);

    // Step until an actual tracked channel completion commits to the place.
    let channelPlacement: { id: string } | null = null;
    let channelFoundAt = -1;
    for (let second = 0; second < 150; second += 1) {
      runtime.advance(1);
      const placement = runtime
        .getWorldState()
        .placements?.find((entry) => entry.kind === "channel");
      if (placement) {
        channelPlacement = placement;
        channelFoundAt = second + 1;
        break;
      }
    }
    expect(channelPlacement).toBeTruthy();
    expect(channelFoundAt).toBeGreaterThan(0);
    const channelEnv = runtime.getEnvironment();
    expect(channelEnv.channels.length).toBeGreaterThan(0);
    const trackedChannel = channelEnv.channels.find(
      (entry) => entry.placementId === channelPlacement!.id
    )!;
    expect(trackedChannel.wet).toBe(true);
    expect(waterRuleFor(channelEnv, trackedChannel.targetSiteId)?.irrigated).toBe(
      true
    );
    expect(
      (runtime.getObservation().core as { landHistory?: { trails: unknown[] } })
        .landHistory?.trails.length
    ).toBeGreaterThan(0);

    expect(store.has(canonicalKey)).toBe(true);
    runtime.persist();
    const saved = parseVillageSave(store.get(canonicalKey)!);
    expect(saved?.ecosystem).toBe(true);
    expect(saved?.landscape).toBe(true);
    expect(saved?.place.landscape).toBe(true);
    expect(
      saved?.place.placements?.some((entry) => entry.kind === "channel")
    ).toBe(true);

    const beforeReload = runtime.getObservation();
    const beforeCore = beforeReload.core as {
      tick: number;
      residents: unknown;
      ledger: unknown;
      landHistory?: unknown;
    };
    const reloaded = createVillageRuntime({
      seed: 999,
      layout: "cliffside-harbor",
    });
    expect(reloaded.getLandscapeEnabled?.()).toBe(true);
    expect(reloaded.getWorldState().placements).toEqual(
      runtime.getWorldState().placements
    );
    expect(reloaded.getEnvironment().fingerprint).toBe(
      runtime.getEnvironment().fingerprint
    );
    expect(reloaded.getEnvironment().channels.map((entry) => entry.placementId)).toEqual(
      runtime.getEnvironment().channels.map((entry) => entry.placementId)
    );
    const afterCore = reloaded.getObservation().core as typeof beforeCore;
    expect(afterCore.tick).toBe(beforeCore.tick);
    expect(afterCore.residents).toEqual(beforeCore.residents);
    expect(afterCore.ledger).toEqual(beforeCore.ledger);
    expect(afterCore.landHistory).toEqual(beforeCore.landHistory);
    runtime.advance(1);
    reloaded.advance(1);
    expect(reloaded.getWorldState().placements).toEqual(
      runtime.getWorldState().placements
    );
    expect(
      (reloaded.getObservation().core as typeof beforeCore).residents
    ).toEqual((runtime.getObservation().core as typeof beforeCore).residents);

    store.delete(canonicalKey);
    const logisticsReloaded = createVillageRuntime({
      seed: 999,
      layout: "cliffside-harbor",
      simProfile: "logistics-only",
    });
    expect(logisticsReloaded.getEnvironment().landscape).toBe(false);
    expect(
      logisticsReloaded
        .getWorldState()
        .placements?.some((entry) => entry.kind === "channel")
    ).toBe(false);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStructurePlacement,
  type GridCell,
  type StructurePlacement,
} from "../placements";
import {
  createVillageRuntime,
  VILLAGE_STORAGE_KEY,
} from "../runtime";
import {
  revalidateVillagePlaceChange,
  resolveVillageEnvironment,
  type VillagePlace,
} from "../environment";
import {
  VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS,
  VILLAGE_ECOSYSTEM_MAX_COTTAGES,
  VILLAGE_ECOSYSTEM_MAX_GARDENS,
  VILLAGE_ECOSYSTEM_MAX_RETIREMENTS,
  VILLAGE_ECOSYSTEM_MAX_ROADS,
  VILLAGE_ECOSYSTEM_MAX_STORES,
  VILLAGE_ECOSYSTEM_ROAD_MAX_CELLS,
  VILLAGE_ROAD_TRAVEL_MULTIPLIER,
} from "../ecosystem";
import {
  clearVillageSave,
  loadVillageSave,
  parseVillageSave,
  serializeVillagePlaceSnapshot,
  saveVillageSave,
  serializeVillageSave,
  VILLAGE_SAVE_VERSION,
  villageStorageKeyFor,
  type VillageSaveV2,
} from "../save";
import { createVillageWorld } from "../world";
import { resolveCliffsideShoreShortage } from "../shoreSeed";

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

function cellKey(cell: GridCell): string {
  return `${cell.x},${cell.z}`;
}

function stepSeconds(
  runtime: ReturnType<typeof createVillageRuntime>,
  seconds: number
): void {
  runtime.advance(seconds);
}

const TRADE_BUILDING_KINDS = new Set(["workshop", "bakery", "boathouse"]);

function tradeOffers(
  runtime: ReturnType<typeof createVillageRuntime>
): Array<{ kind: string; tradeId: string }> {
  return runtime
    .getEnvironment()
    .placeChanges.filter(
      (opportunity) => opportunity.community.kind === "trade"
    )
    .map((opportunity) => ({
      kind: opportunity.kind,
      tradeId: (opportunity.community as { readonly tradeId: string }).tradeId,
    }));
}

interface FirstTradePlacement {
  readonly kind: string;
  readonly placementId: string;
  readonly seconds: number;
}

function firstCompletedTrade(
  runtime: ReturnType<typeof createVillageRuntime>,
  maxSeconds = 180
): FirstTradePlacement | null {
  for (let second = 1; second <= maxSeconds; second += 1) {
    runtime.advance(1);
    const placement = (runtime.getWorldState().placements ?? []).find(
      (entry) => TRADE_BUILDING_KINDS.has(entry.kind)
    );
    if (placement) {
      return {
        kind: placement.kind,
        placementId: placement.id,
        seconds: second,
      };
    }
  }
  return null;
}

function findPreviewCell(
  runtime: ReturnType<typeof createVillageRuntime>,
  kind: "road" | "wall" | "store" | "garden" | "cottage"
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

function syntheticEcosystemPlace(options: {
  stores: GridCell[];
  gardens: GridCell[];
}): VillagePlace {
  const size = 8;
  const terrain = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ kind: "meadow", elevation: 0 }))
  );
  const placements: StructurePlacement[] = [];
  const approachFor = (cell: GridCell): GridCell => ({
    x: cell.x,
    z: Math.min(size - 1, cell.z + 1),
  });
  for (const cell of options.stores) {
    placements.push(
      createStructurePlacement({
        kind: "store",
        cell,
        approach: approachFor(cell),
      })
    );
  }
  for (const cell of options.gardens) {
    placements.push(
      createStructurePlacement({
        kind: "garden",
        cell,
        approach: approachFor(cell),
      })
    );
  }
  return {
    seed: 42,
    size,
    terrain,
    heights: new Map(),
    trees: new Set(),
    stairs: new Map(),
    placements,
    revision: 0,
    ecosystem: true,
    version: 1,
  } as unknown as VillagePlace;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("village ecosystem environment and runtime", () => {
  it("compiles opt-in homes, reachable groves, bounded opportunities and stable markers deterministically", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, ecosystem: true });
    const environment = runtime.getEnvironment();
    const state = runtime.getWorldState();
    expect(runtime.getEcosystemEnabled?.()).toBe(true);
    expect(environment.ecosystem).toBe(true);
    expect(environment.errors).toEqual([]);
    expect(state.ecosystem).toBe(true);
    // Fishing approaches remain authored arrival entrances for growth.
    expect(
      environment.layout.sites
        .filter((site) => site.kind === "fishing")
        .every((site) => (site as { arrival?: boolean }).arrival === true)
    ).toBe(true);

    // Explicit home sites with positive capacity for actual cottages.
    const homeSites = environment.layout.sites.filter(
      (site) => site.rule.type === "home"
    );
    expect(homeSites.length).toBeGreaterThan(0);
    for (const site of homeSites) {
      if (site.rule.type !== "home") throw new Error("expected home rule");
      expect(site.rule.capacity).toBeGreaterThan(0);
    }

    // Renewable grove production from actual reachable tree cells.
    const groveSites = environment.layout.sites.filter(
      (site) => site.kind === "grove"
    );
    expect(groveSites.length).toBeGreaterThan(0);
    expect(groveSites.length).toBeLessThanOrEqual(12);
    const nodeIds = new Set(environment.layout.graph.nodes.map((node) => node.id));
    for (const site of groveSites) {
      expect(site.rule).toMatchObject({
        type: "produce",
        inputs: {},
        outputs: { materials: 1 },
      });
      if (site.rule.type !== "produce") throw new Error("expected produce");
      expect(site.rule.workSeconds).toBeGreaterThan(0);
      expect(site.nodeIds).toHaveLength(1);
      expect(nodeIds.has(site.nodeIds[0]!)).toBe(true);
    }
    // Groves never delete or mutate actual tree markers.
    const treesBefore = new Set(state.trees);
    stepSeconds(runtime, 1);
    expect(new Set(runtime.getWorldState().trees)).toEqual(treesBefore);
    expect(runtime.getWorldState().trees.size).toBeGreaterThan(0);

    // Bounded deterministic opportunities with community subject sites.
    const byPurpose = new Map<string, number>();
    for (const opportunity of environment.placeChanges) {
      byPurpose.set(
        opportunity.purpose,
        (byPurpose.get(opportunity.purpose) ?? 0) + 1
      );
      expect(opportunity.siteId.startsWith("project:")).toBe(true);
      expect(opportunity.completion).toEqual({
        kind: "place_change",
        changeId: opportunity.changeId,
      });
      expect(opportunity.plan.changeId).toBe(opportunity.changeId);
      const inputsTotal = Object.values(opportunity.inputs).reduce(
        (sum, quantity) => sum + quantity,
        0
      );
      expect(inputsTotal).toBeLessThanOrEqual(1);
      expect(opportunity.workSeconds).toBeGreaterThan(0);
      const site = environment.layout.sites.find(
        (entry) => entry.id === opportunity.siteId
      );
      expect(site).toBeTruthy();
      expect(site?.rule.type).toBe("project");
      if (site?.rule.type === "project") {
        expect(site.rule.completion).toEqual(opportunity.completion);
      }
      if (opportunity.community.kind === "haul") {
        const subjectSiteId = opportunity.community.siteId;
        expect(subjectSiteId).not.toBe(opportunity.siteId);
        const subject = environment.layout.sites.find(
          (entry) => entry.id === subjectSiteId
        );
        expect(subject?.rule.type).toBe("produce");
      } else if (opportunity.community.kind === "retire") {
        const subjectSiteId = opportunity.community.siteId;
        expect(subjectSiteId).not.toBe(opportunity.siteId);
        expect(
          environment.layout.sites.some((entry) => entry.id === subjectSiteId)
        ).toBe(true);
      }
    }
    expect(byPurpose.get("store")).toBeGreaterThan(0);
    expect(byPurpose.get("store")).toBeLessThanOrEqual(
      VILLAGE_ECOSYSTEM_MAX_STORES
    );
    expect(byPurpose.get("cottage")).toBeLessThanOrEqual(
      VILLAGE_ECOSYSTEM_MAX_COTTAGES
    );
    const gardenOffers =
      (byPurpose.get("garden") ?? 0) + (byPurpose.get("channel") ?? 0);
    expect(gardenOffers).toBeGreaterThan(0);
    expect(byPurpose.get("garden") ?? 0).toBeLessThanOrEqual(
      VILLAGE_ECOSYSTEM_MAX_GARDENS
    );
    const gardenOpportunities = environment.placeChanges.filter(
      (entry) => entry.purpose === "garden"
    );
    for (const garden of gardenOpportunities) {
      expect(garden.community).toEqual({ kind: "food" });
      const site = environment.layout.sites.find(
        (entry) => entry.id === garden.siteId
      );
      if (site?.rule.type === "project") {
        expect(site.rule.community).toEqual({ kind: "food" });
      }
    }
    expect(byPurpose.get("road")).toBeGreaterThan(0);
    expect(byPurpose.get("road")).toBeLessThanOrEqual(VILLAGE_ECOSYSTEM_MAX_ROADS);
    expect(byPurpose.get("wall")).toBeUndefined();
    expect(environment.placeChanges).toHaveLength(
      (byPurpose.get("store") ?? 0) +
        (byPurpose.get("cottage") ?? 0) +
        (byPurpose.get("upgrade") ?? 0) +
        (byPurpose.get("workshop") ?? 0) +
        (byPurpose.get("bakery") ?? 0) +
        (byPurpose.get("boathouse") ?? 0) +
        (byPurpose.get("garden") ?? 0) +
        (byPurpose.get("channel") ?? 0) +
        (byPurpose.get("road") ?? 0) +
        (byPurpose.get("retire") ?? 0)
    );

    // Short contiguous road segments stay bounded and prepare a single plan edit.
    for (const road of environment.placeChanges.filter(
      (entry) => entry.purpose === "road"
    )) {
      expect(road.cells.length).toBeGreaterThanOrEqual(2);
      expect(road.cells.length).toBeLessThanOrEqual(
        VILLAGE_ECOSYSTEM_ROAD_MAX_CELLS
      );
      expect(road.plan.placement?.kind).toBe("road");
      expect(road.plan.placement?.cells.map(cellKey)).toEqual(
        road.cells.map(cellKey)
      );
    }

    // Stable marker cell/purpose by site for presentation consumers.
    const homeMarkers = environment.markers.filter(
      (marker) => marker.purpose === "home"
    );
    expect(homeMarkers.length).toBe(homeSites.length);
    const homeCells = new Set(
      environment.structurePlacements
        .filter((placement) => placement.kind === "cottage")
        .map((placement) => cellKey(placement.cell))
    );
    for (const marker of homeMarkers) {
      expect(marker.purpose).toBe("home");
      expect(marker.visualAssetId).toBeTruthy();
    }
    void homeCells;
    for (const opportunity of environment.placeChanges) {
      const marker = environment.markers.find(
        (entry) => entry.siteId === opportunity.siteId
      );
      expect(marker).toMatchObject({
        purpose: `project:${opportunity.purpose}`,
        cell: opportunity.markerCell,
        changeId: opportunity.changeId,
        ownerSiteId: opportunity.ownerSiteId,
      });
    }

    // Repeat resolution from the same authoritative place is deterministic.
    const repeated = resolveVillageEnvironment(state as VillagePlace, {
      ecosystem: true,
      landscape: true,
      emergent: true,
      plan: environment.plan,
    });
    expect(repeated.fingerprint).toBe(environment.fingerprint);
    expect(repeated.placeChanges.map((entry) => entry.siteId)).toEqual(
      environment.placeChanges.map((entry) => entry.siteId)
    );
    expect(repeated.markers.map((entry) => `${entry.siteId}:${entry.purpose}:${cellKey(entry.cell)}`)).toEqual(
      environment.markers.map((entry) => `${entry.siteId}:${entry.purpose}:${cellKey(entry.cell)}`)
    );

    expect(VILLAGE_ECOSYSTEM_BUILD_WORK_SECONDS).toBeGreaterThan(0);
  });

  it("treats explicit roads as walkable accelerated surfaces and walls as blocking footprints", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, simProfile: "logistics-only" });
    const roadCell = findPreviewCell(runtime, "road");
    const roadPreview = runtime.previewStructure("road", roadCell);
    expect(roadPreview.errors).toEqual([]);
    expect(roadPreview.placement?.kind).toBe("road");
    expect(roadPreview.placement?.visualAssetId).toBe("surface-road");
    expect(runtime.placeStructure("road", roadCell)).toBe(true);

    const environmentAfterRoad = runtime.getEnvironment();
    const roadNodeId = `cell:${roadCell.x},${roadCell.z}`;
    expect(
      environmentAfterRoad.layout.graph.nodes.some(
        (node) => node.id === roadNodeId
      )
    ).toBe(true);
    const roadEdges = environmentAfterRoad.layout.graph.edges.filter(
      (edge) =>
        edge.kind === "path" &&
        edge.passable &&
        (edge.from === roadNodeId || edge.to === roadNodeId)
    );
    expect(roadEdges.length).toBeGreaterThan(0);
    expect(
      roadEdges.every(
        (edge) => edge.travelMultiplier === VILLAGE_ROAD_TRAVEL_MULTIPLIER
      )
    ).toBe(true);
    const placedRoad = runtime
      .getWorldState()
      .placements?.find((entry) => entry.id === `road:${cellKey(roadCell)}`);
    expect(placedRoad).toMatchObject({
      kind: "road",
      cells: [roadCell],
    });
    const resolvedRoad = environmentAfterRoad.placements.find(
      (entry) => entry.placementId === `road:${cellKey(roadCell)}`
    );
    expect(resolvedRoad).toMatchObject({
      kind: "road",
      cell: roadCell,
      visualAssetId: "surface-road",
      ownerSiteId: `road:${cellKey(roadCell)}`,
    });

    const wallCell = findPreviewCell(runtime, "wall");
    const wallPreview = runtime.previewStructure("wall", wallCell);
    expect(wallPreview.errors).toEqual([]);
    expect(wallPreview.placement?.kind).toBe("wall");
    expect(wallPreview.placement?.visualAssetId).toBe("boundary-wall");
    expect(runtime.placeStructure("wall", wallCell)).toBe(true);

    const environmentAfterWall = runtime.getEnvironment();
    const wallNodeId = `cell:${wallCell.x},${wallCell.z}`;
    expect(
      environmentAfterWall.layout.graph.nodes.some(
        (node) => node.id === wallNodeId
      )
    ).toBe(false);
    expect(
      environmentAfterWall.blockedCells.map(cellKey)
    ).toContain(cellKey(wallCell));
    const resolvedWall = environmentAfterWall.placements.find(
      (entry) => entry.placementId === `wall:${cellKey(wallCell)}`
    );
    expect(resolvedWall).toMatchObject({
      kind: "wall",
      cell: wallCell,
      visualAssetId: "boundary-wall",
    });
    expect(
      environmentAfterWall.markers.find(
        (marker) => marker.siteId === `wall:${cellKey(wallCell)}`
      )
    ).toMatchObject({ purpose: "wall", cell: wallCell });

    // Existing route edits survive undo/redo and reload.
    expect(runtime.undo()).toBe(true);
    expect(
      runtime
        .getEnvironment()
        .layout.graph.nodes.some((node) => node.id === wallNodeId)
    ).toBe(true);
    expect(runtime.redo()).toBe(true);
    expect(
      runtime
        .getEnvironment()
        .layout.graph.nodes.some((node) => node.id === wallNodeId)
    ).toBe(false);

    // Explicit road/wall edits persist and replay through the shared domain.
    const reloaded = createVillageRuntime({ seed: 999 });
    expect(
      reloaded.getWorldState().placements?.map((placement) => [
        placement.id,
        placement.kind,
      ])
    ).toEqual(
      runtime
        .getWorldState()
        .placements?.map((placement) => [placement.id, placement.kind])
    );
    expect(
      reloaded
        .getEnvironment()
        .layout.graph.nodes.some((node) => node.id === roadNodeId)
    ).toBe(true);
    expect(
      reloaded
        .getEnvironment()
        .layout.graph.nodes.some((node) => node.id === wallNodeId)
    ).toBe(false);
    expect(
      reloaded
        .getEnvironment()
        .layout.graph.edges.filter(
          (edge) => edge.from === roadNodeId || edge.to === roadNodeId
        )
        .some(
          (edge) =>
            edge.kind === "path" &&
            edge.travelMultiplier === VILLAGE_ROAD_TRAVEL_MULTIPLIER
        )
    ).toBe(true);
  });

  it("offers safe retirement only for redundant explicit stores/gardens and revalidates plans", () => {
    const place = syntheticEcosystemPlace({
      stores: [
        { x: 1, z: 1 },
        { x: 4, z: 1 },
      ],
      gardens: [
        { x: 2, z: 4 },
        { x: 5, z: 4 },
      ],
    });
    const environment = resolveVillageEnvironment(place, { ecosystem: true });
    expect(environment.errors).toEqual([]);
    const retire = environment.placeChanges.filter(
      (opportunity) => opportunity.purpose === "retire"
    );
    expect(retire.length).toBeGreaterThan(0);
    expect(retire.length).toBeLessThanOrEqual(
      VILLAGE_ECOSYSTEM_MAX_RETIREMENTS
    );
    for (const opportunity of retire) {
      expect(opportunity.community).toMatchObject({ kind: "retire" });
      expect(opportunity.plan.demolitionPlacementId).toBeTruthy();
      expect(opportunity.plan.placement).toBeNull();
      const targetId = opportunity.plan.demolitionPlacementId!;
      expect(
        place.placements?.some((placement) => placement.id === targetId)
      ).toBe(true);
      expect(
        environment.layout.sites.some((site) => site.id === targetId)
      ).toBe(true);
      expect(
        revalidateVillagePlaceChange(place, opportunity.plan).valid
      ).toBe(true);
    }

    // A sole remaining store or food source is protected from retirement.
    const singleFood = syntheticEcosystemPlace({
      stores: [{ x: 1, z: 1 }],
      gardens: [{ x: 2, z: 4 }],
    });
    const singleFoodResolved = resolveVillageEnvironment(singleFood, {
      ecosystem: true,
    });
    expect(
      singleFoodResolved.placeChanges.filter(
        (opportunity) => opportunity.purpose === "retire"
      )
    ).toEqual([]);

    const singleStore = syntheticEcosystemPlace({
      stores: [{ x: 1, z: 1 }],
      gardens: [
        { x: 2, z: 4 },
        { x: 5, z: 4 },
      ],
    });
    const singleStoreResolved = resolveVillageEnvironment(singleStore, {
      ecosystem: true,
    });
    expect(
      singleStoreResolved.placeChanges.some(
        (opportunity) =>
          opportunity.purpose === "retire" &&
          opportunity.plan.demolitionPlacementId === "store:1,1"
      )
    ).toBe(false);
    expect(
      singleStoreResolved.placeChanges.some(
        (opportunity) =>
          opportunity.purpose === "retire" &&
          opportunity.plan.demolitionPlacementId === "garden:2,4"
      )
    ).toBe(true);

    // A placement plan stops revalidating once the ground is occupied.
    const storePlan = environment.placeChanges.find(
      (opportunity) => opportunity.purpose === "store"
    );
    if (storePlan) {
      expect(revalidateVillagePlaceChange(place, storePlan.plan).valid).toBe(
        true
      );
      const occupied: VillagePlace = {
        ...place,
        heights: new Map([[cellKey(storePlan.cell), 1]]),
      };
      const blocked = revalidateVillagePlaceChange(occupied, storePlan.plan);
      expect(blocked.valid).toBe(false);
      expect(blocked.errors.length).toBeGreaterThan(0);
      expect(blocked.alreadySatisfied).toBe(false);
    }
  });

  it("applies plans idempotently through the placement domain and honors explicit player deletion suppression", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42, ecosystem: true });
    const environment = runtime.getEnvironment();
    const opportunity = environment.placeChanges.find(
      (entry) => entry.purpose === "road"
    );
    expect(opportunity).toBeTruthy();
    const plan = opportunity!.plan;
    const world = runtime.getWorld() as unknown as {
      getRevision(): number;
      getState(): ReturnType<typeof runtime.getWorldState>;
      applyPlaceChangeCompletion(
        completionId: string,
        change:
          | { readonly kind: "placeStructure"; readonly placement: StructurePlacement }
          | { readonly kind: "demolishStructure"; readonly placementId: string }
          | null
      ): boolean;
      demolishStructurePlacement(placementId: string): boolean;
      undo(): boolean;
      redo(): boolean;
    };
    const beforeRevision = world.getRevision();
    const completionId = "completion:test:idempotent";
    const appliedOnce = world.applyPlaceChangeCompletion(completionId, {
      kind: "placeStructure",
      placement: plan.placement!,
    });
    expect(appliedOnce).toBe(true);
    expect(world.getRevision()).toBeGreaterThan(beforeRevision);
    const appliedRevision = world.getRevision();
    expect(
      world.getState().placements?.some(
        (placement) => placement.id === plan.placementId
      )
    ).toBe(true);

    // Replaying the same completion id is a no-op with no second placement edit.
    expect(
      world.applyPlaceChangeCompletion(completionId, {
        kind: "placeStructure",
        placement: plan.placement!,
      })
    ).toBe(false);
    expect(world.getRevision()).toBe(appliedRevision);
    expect(
      world
        .getState()
        .placements?.filter((placement) => placement.id === plan.placementId)
    ).toHaveLength(1);

    // Explicit player demolition suppresses that placement from later replay.
    expect(world.demolishStructurePlacement(plan.placementId)).toBe(true);
    expect(world.getState().suppressedStructureIds).toContain(
      plan.placementId
    );
    const suppressedCompletionId = "completion:test:suppressed";
    expect(
      world.applyPlaceChangeCompletion(suppressedCompletionId, {
        kind: "placeStructure",
        placement: plan.placement!,
      })
    ).toBe(true);
    expect(world.getState().appliedCompletionIds).toContain(
      suppressedCompletionId
    );
    expect(
      world.getState().placements?.some(
        (placement) => placement.id === plan.placementId
      )
    ).toBe(false);

    // Undo/redo restore suppression and placement state together.
    expect(world.undo()).toBe(true);
    expect(world.getState().suppressedStructureIds ?? []).not.toContain(
      plan.placementId
    );
    expect(
      world.getState().placements?.some(
        (placement) => placement.id === plan.placementId
      )
    ).toBe(true);
    expect(world.redo()).toBe(true);
    expect(world.getState().suppressedStructureIds).toContain(
      plan.placementId
    );
    expect(
      world.getState().placements?.some(
        (placement) => placement.id === plan.placementId
      )
    ).toBe(false);
  });

  it("persists the living village in the canonical slot and replays completions idempotently across reload", () => {
    const store = installFakeStorage();
    expect(villageStorageKeyFor("cliffside-harbor")).toBe(
      VILLAGE_STORAGE_KEY
    );

    const logistics = createVillageRuntime({
      seed: 42,
      simProfile: "logistics-only",
    });
    const logisticsGardenCell = findPreviewCell(logistics, "garden");
    expect(logistics.placeStructure("garden", logisticsGardenCell)).toBe(true);
    logistics.persist();
    const logisticsRaw = store.get(VILLAGE_STORAGE_KEY)!;
    expect(JSON.parse(logisticsRaw).ecosystem).toBeUndefined();

    clearVillageSave("cliffside-harbor");

    const runtime = createVillageRuntime({ seed: 42 });
    expect(
      runtime
        .getWorldState()
        .placements?.some(
          (placement) =>
            placement.id === `garden:${cellKey(logisticsGardenCell)}`
        )
    ).toBe(false);
    let appliedCompletionId: string | null = null;
    let residentCount = 0;
    let hasRoad = false;
    for (
      let second = 0;
      second < 180 &&
      (appliedCompletionId === null || residentCount <= 8 || !hasRoad);
      second += 1
    ) {
      runtime.advance(1);
      const applied = runtime.getWorldState().appliedCompletionIds ?? [];
      if (applied.length > 0) appliedCompletionId = applied[0]!;
      hasRoad = runtime.getWorldState().placements?.some(
        (placement) => placement.kind === "road"
      ) ?? false;
      const core = runtime.getObservation().core as {
        residents: Array<{ id: string; travel?: unknown }>;
      };
      residentCount = core.residents.length;
    }
    expect(appliedCompletionId).toBeTruthy();
    expect(appliedCompletionId!.startsWith("completion:")).toBe(true);
    expect(residentCount).toBeGreaterThan(8);
    expect(hasRoad).toBe(true);
    expect(store.has(VILLAGE_STORAGE_KEY)).toBe(true);
    runtime.persist();
    const livingSave = parseVillageSave(store.get(VILLAGE_STORAGE_KEY)!);
    expect(livingSave?.ecosystem).toBe(true);
    expect(livingSave?.landscape).toBe(true);
    expect(livingSave?.emergent).toBe(true);
    expect(livingSave?.place.ecosystem).toBe(true);
    expect(livingSave?.place.appliedCompletionIds).toContain(
      appliedCompletionId
    );
    expect(
      livingSave?.place.placements?.some(
        (placement) => placement.kind === "road"
      )
    ).toBe(true);

    const beforeReload = runtime.getObservation();
    const beforeCore = beforeReload.core as {
      tick: number;
      residents: Array<{ id: string; travel?: unknown }>;
      ledger: {
        produced: Record<string, number>;
        [key: string]: unknown;
      };
    };
    expect(beforeCore.residents.length).toBeGreaterThan(8);
    expect(
      beforeCore.residents.some((resident) =>
        resident.id.startsWith("migrant:")
      )
    ).toBe(true);
    expect(beforeCore.ledger.produced.materials ?? 0).toBeGreaterThan(0);
    const reloaded = createVillageRuntime({ seed: 999 });
    const afterReload = reloaded.getObservation();
    expect(reloaded.getEcosystemEnabled?.()).toBe(true);
    expect(afterReload.timeSeconds).toBeCloseTo(beforeReload.timeSeconds, 6);
    expect(reloaded.getWorldState().appliedCompletionIds).toEqual(
      runtime.getWorldState().appliedCompletionIds
    );
    expect(reloaded.getWorldState().placements).toEqual(
      runtime.getWorldState().placements
    );
    expect(reloaded.getEnvironment().fingerprint).toBe(
      runtime.getEnvironment().fingerprint
    );
    const afterCore = afterReload.core as typeof beforeCore;
    expect(afterCore.tick).toBe(beforeCore.tick);
    expect(afterCore.residents).toEqual(beforeCore.residents);
    expect(afterCore.ledger).toEqual(beforeCore.ledger);

    stepSeconds(runtime, 2);
    stepSeconds(reloaded, 2);
    expect((reloaded.getObservation().core as typeof beforeCore).residents).toEqual(
      (runtime.getObservation().core as typeof beforeCore).residents
    );
    expect(reloaded.getWorldState().appliedCompletionIds).toEqual(
      runtime.getWorldState().appliedCompletionIds
    );
    expect(reloaded.getWorldState().placements).toEqual(
      runtime.getWorldState().placements
    );

    clearVillageSave("cliffside-harbor");
    store.set(VILLAGE_STORAGE_KEY, logisticsRaw);
    const logisticsReloaded = createVillageRuntime({
      seed: 999,
      simProfile: "logistics-only",
    });
    expect(
      logisticsReloaded
        .getWorldState()
        .placements?.some(
          (placement) =>
            placement.id === `garden:${cellKey(logisticsGardenCell)}`
        )
    ).toBe(true);
    expect(logisticsReloaded.getEcosystemEnabled?.()).toBe(false);
    expect(logisticsReloaded.getEnvironment().ecosystem).toBe(false);
  });

  it("grows population and housing in the default living profile", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({ seed: 42 });
    const startHomes = (
      runtime.getObservation().core as {
        sites: Array<{ id: string; rule: { type: string } }>;
      }
    ).sites.filter((site) => site.rule.type === "home" && site.id.startsWith("home:")).length;
    stepSeconds(runtime, 75);
    const observation = runtime.getObservation();
    const core = observation.core as {
      residents: unknown[];
      sites: Array<{ id: string; rule: { type: string } }>;
      stores: Array<{ cargo: { food?: number } }>;
    };
    const food = core.stores.reduce((total, store) => total + (store.cargo.food ?? 0), 0);
    const homes = core.sites.filter(
      (site) => site.rule.type === "home" && site.id.startsWith("home:")
    ).length;
    expect(core.residents.length).toBeGreaterThan(8);
    expect(
      (core as { population?: { census?: number } }).population?.census ??
        core.residents.length
    ).toBeGreaterThan(8);
    expect(
      homes > startHomes ||
        (runtime.getWorldState().placements ?? []).some(
          (placement) =>
            placement.kind === "cottage" ||
            ("upgrade" in placement && Boolean(placement.upgrade)) ||
            placement.kind === "workshop" ||
            placement.kind === "bakery" ||
            placement.kind === "boathouse" ||
            placement.kind === "road"
        )
    ).toBe(true);
    expect(
      (runtime.getWorldState().placements ?? []).some(
        (placement) => placement.kind === "cottage"
      )
    ).toBe(true);
    expect(food).toBeGreaterThan(0);
  });

  it("offers only the shortage-matching trade first for non-baseline Cliffside seeds", () => {
    const expected = [
      { seed: 3, archetype: "far-dock", label: "Far dock", kind: "boathouse", tradeId: "nets" },
      { seed: 1, archetype: "dry-beds", label: "Dry beds", kind: "bakery", tradeId: "baking" },
      { seed: 11, archetype: "far-grove", label: "Far grove", kind: "workshop", tradeId: "carpentry" },
    ] as const;
    const firstTrades = new Map<string, FirstTradePlacement>();

    for (const entry of expected) {
      installFakeStorage();
      expect(resolveCliffsideShoreShortage(entry.seed)).toMatchObject({
        archetype: entry.archetype,
        label: entry.label,
        buildingKind: entry.kind,
        tradeId: entry.tradeId,
      });
      const runtime = createVillageRuntime({
        seed: entry.seed,
        ecosystem: true,
        emergent: true,
      });
      expect(tradeOffers(runtime)).toEqual([
        { kind: entry.kind, tradeId: entry.tradeId },
      ]);

      const firstTrade = firstCompletedTrade(runtime);
      expect(firstTrade).not.toBeNull();
      expect(firstTrade!.kind).toBe(entry.kind);
      firstTrades.set(entry.label, firstTrade!);

      // Once the answering trade is built, the other trades may appear.
      const afterKinds = tradeOffers(runtime).map((offer) => offer.kind);
      expect(afterKinds).not.toContain(entry.kind);
      for (const otherKind of ["workshop", "bakery", "boathouse"]) {
        if (otherKind !== entry.kind) {
          expect(afterKinds).toContain(otherKind);
        }
      }
    }

    // Different seeds produce different first trade buildings / shortage responses.
    expect(firstTrades.get("Far dock")!.kind).toBe("boathouse");
    expect(firstTrades.get("Dry beds")!.kind).toBe("bakery");
    expect(firstTrades.get("Far grove")!.kind).toBe("workshop");
    expect(
      new Set([...firstTrades.values()].map((entry) => entry.kind)).size
    ).toBe(3);
  });

  it("keeps the all-three trade offers for baseline seed 42 and crowded shelves", () => {
    const allTrades = ["baking", "carpentry", "nets"];
    installFakeStorage();
    const baseline = createVillageRuntime({
      seed: 42,
      ecosystem: true,
      emergent: true,
    });
    expect(resolveCliffsideShoreShortage(42)).toBeNull();
    expect(
      tradeOffers(baseline)
        .map((offer) => offer.tradeId)
        .sort()
    ).toEqual(allTrades);

    installFakeStorage();
    const crowded = createVillageRuntime({
      seed: 2,
      ecosystem: true,
      emergent: true,
    });
    expect(resolveCliffsideShoreShortage(2)).toMatchObject({
      archetype: "crowded-shelf",
      label: "Crowded shelf",
      tradeId: null,
      buildingKind: null,
    });
    // Crowded shelves do not force a trade first; all three offers stay as authored.
    expect(
      tradeOffers(crowded)
        .map((offer) => offer.tradeId)
        .sort()
    ).toEqual(allTrades);
  });

  it("offers mill, smokehouse and kiln only after all first trades and census 20", () => {
    installFakeStorage();
    const runtime = createVillageRuntime({
      seed: 42,
      ecosystem: true,
      emergent: true,
    });
    const secondTradeIds = new Set(["milling", "curing", "kilning"]);
    expect(
      tradeOffers(runtime).some((offer) => secondTradeIds.has(offer.tradeId))
    ).toBe(false);

    let sawSecondTier = false;
    for (let second = 1; second <= 180; second += 1) {
      runtime.advance(1);
      const offers = tradeOffers(runtime);
      if (
        !offers.some((offer) => secondTradeIds.has(offer.tradeId))
      ) {
        continue;
      }
      const placements = runtime.getWorldState().placements ?? [];
      const built = new Set(placements.map((placement) => placement.kind));
      expect(built.has("workshop")).toBe(true);
      expect(built.has("bakery")).toBe(true);
      expect(built.has("boathouse")).toBe(true);
      const core = runtime.getObservation().core as {
        residents: unknown[];
        population?: { census?: number };
      };
      expect(core.population?.census ?? core.residents.length).toBeGreaterThanOrEqual(20);
      expect(
        offers
          .filter((offer) => secondTradeIds.has(offer.tradeId))
          .map((offer) => offer.kind)
          .sort()
      ).toEqual(["kiln", "mill", "smokehouse"]);
      for (const kind of ["mill", "smokehouse", "kiln"]) {
        expect(
          placements.filter((placement) => placement.kind === kind).length
        ).toBeLessThanOrEqual(1);
      }
      sawSecondTier = true;
      break;
    }
    expect(sawSecondTier).toBe(true);
  });

  it("repeats the same first trade response deterministically for one seed", () => {
    const run = () => {
      installFakeStorage();
      const runtime = createVillageRuntime({
        seed: 3,
        ecosystem: true,
        emergent: true,
      });
      const offers = tradeOffers(runtime);
      const firstTrade = firstCompletedTrade(runtime, 90);
      return {
        offers,
        firstTrade,
        placements: (runtime.getWorldState().placements ?? []).map((entry) => [
          entry.id,
          entry.kind,
        ]),
      };
    };
    const first = run();
    const second = run();
    expect(first).toEqual(second);
    expect(first.firstTrade).not.toBeNull();
    expect(first.firstTrade!.kind).toBe("boathouse");
  });

  it("round-trips the optional ecosystem save flag on v3 payloads", () => {
    installFakeStorage();
    const place = createVillageWorld(42, "cliffside-harbor").getState();
    const simRuntime = createVillageRuntime({ seed: 42, layout: "cliffside-harbor", simWorker: false });
    for (let i = 0; i < 4; i += 1) simRuntime.advance(0.02);
    simRuntime.persist();
    const sim = loadVillageSave("cliffside-harbor")!.sim!;
    simRuntime.dispose({ persist: false });
    const base: VillageSaveV2 = {
      v: VILLAGE_SAVE_VERSION,
      seed: 42,
      layout: "cliffside-harbor",
      tick: 4,
      pendingSeconds: 0,
      edits: [],
      place: serializeVillagePlaceSnapshot(place),
      sim,
    };
    expect(parseVillageSave(serializeVillageSave(base))).toEqual(base);
    const ecosystemSave: VillageSaveV2 = { ...base, ecosystem: true };
    const parsedEcosystem = parseVillageSave(
      serializeVillageSave(ecosystemSave)
    );
    expect(parsedEcosystem?.ecosystem).toBe(true);
    expect(parseVillageSave({ ...base, ecosystem: "yes" } as unknown)).toBeNull();
    expect(parseVillageSave({ ...base, ecosystem: true } as unknown)?.ecosystem).toBe(true);
  });
});

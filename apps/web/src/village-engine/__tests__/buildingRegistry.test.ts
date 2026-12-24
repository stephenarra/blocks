import { describe, expect, it } from "vitest";

import {
  BUILDING_DEFINITIONS,
  BUILDING_ENVIRONMENT_STYLES,
  BUILDING_KINDS,
  BUILDING_LIFECYCLE_STATES,
  BUILDING_LIVE_BUILDER_IDS,
  BUILDING_PLACEMENT_RULES,
  BUILDING_UPGRADE_RULES,
  CUMULATIVE_POLISH_SOCKETS,
  HOUSING_TIER_PATH,
  POLISH_SOCKET_STAGES,
  SHARED_BUILDING_ATTACHMENTS,
  classifyBuildingPlacement,
  composeBuilding,
  compositionHasAttachment,
  getPolishSocketsForStage,
  resolveBuildingUpgrade,
  type BuildingKind,
  type BuildingLifecycleState,
  type BuildingUpgradeContext,
} from "../buildingRegistry";
import {
  createVillageMeshLayer,
  type SimBuildingVisual,
} from "../buildings";
import { createHeroCottage } from "../heroCottage";
import { resolveWorld } from "../resolve";
import { createVillageWorld, type TerrainKind } from "../world";
import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_FROST_DENSITY,
  SEASON_TERRAIN_TINT,
  VILLAGE_SEASONS,
  seasonValue,
  type SeasonWeights,
} from "../seasonVisuals";
import {
  BUILDING_STUDIO_ASSETS,
  STUDIO_ASSET_METADATA,
  STUDIO_BUILDING_BUILDER_IDS,
} from "../studio/studioAssets";

describe("typed building registry", () => {
  it("is the single complete source of live building definitions", () => {
    expect(Object.keys(BUILDING_DEFINITIONS).sort()).toEqual(
      [...BUILDING_KINDS].sort()
    );
    expect(new Set(BUILDING_KINDS).size).toBe(BUILDING_KINDS.length);
    for (const kind of BUILDING_KINDS) {
      const definition = BUILDING_DEFINITIONS[kind];
      expect(definition.kind).toBe(kind);
      expect("studio" in definition).toBe(false);
      expect("studioBuilder" in definition).toBe(false);
      expect(definition.title.trim().length).toBeGreaterThan(0);
      expect(definition.silhouette.trim().length).toBeGreaterThan(0);
      expect(definition.role.trim().length).toBeGreaterThan(0);
      expect(definition.lifecycle.states).toEqual(BUILDING_LIFECYCLE_STATES);
      expect(definition.lifecycle.liveStates).toEqual([
        "building",
        "complete",
        "burning",
        "ruined",
      ]);
      expect(definition.lifecycle.defaultState).toBe("complete");
      expect(definition.lifecycle.blueprint).toBe("studio-only");
      expect(definition.lifecycle.batching.length).toBeGreaterThan(10);
      expect(definition.environment.seasons).toEqual(VILLAGE_SEASONS);
      expect(definition.costBudget.staticDrawBudget).toBeLessThanOrEqual(16);
      expect(definition.costBudget.textures).toBe(0);
      expect(definition.costBudget.perFrameAllocations).toBe(0);
      for (const shared of SHARED_BUILDING_ATTACHMENTS) {
        expect(
          definition.attachments.some((item) => item.id === shared.id),
          `${kind} missing ${shared.id}`
        ).toBe(true);
      }
      const ids = definition.attachments.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }

    expect(BUILDING_STUDIO_ASSETS[0]).toEqual({
      id: "cottage",
      label: "Hero Cottage",
      kind: "building",
    });
    expect(BUILDING_STUDIO_ASSETS.map((asset) => asset.id)).toEqual(
      expect.arrayContaining([
        "cottage",
        "workshop",
        "boathouse",
        "mill",
        "smokehouse",
        "kiln",
        "bakery",
        "tower",
        "inn",
        "chapel",
        "windmill",
        "lighthouse",
        "market",
      ])
    );
    expect(STUDIO_ASSET_METADATA[0]).toEqual({
      id: "cottage",
      label: "Hero Cottage",
      kind: "building",
    });
    expect(DEFAULT_VILLAGE_SEASON).toBe("bloom");
  });

  it("maps every kind to a dedicated live builder and separates Studio hero builders", () => {
    const liveBuilders = BUILDING_KINDS.map(
      (kind) => BUILDING_DEFINITIONS[kind].liveBuilder
    );
    expect(new Set(liveBuilders).size).toBe(BUILDING_KINDS.length);
    expect([...liveBuilders].sort()).toEqual(
      [...BUILDING_LIVE_BUILDER_IDS].sort()
    );
    expect(new Set(BUILDING_LIVE_BUILDER_IDS).size).toBe(
      BUILDING_LIVE_BUILDER_IDS.length
    );
    expect(BUILDING_LIVE_BUILDER_IDS as readonly string[]).not.toContain(
      "createHeroCottage"
    );
    // Live kinds never require a Studio builder; Studio metadata lives in
    // studioAssets.ts so BUILDING_DEFINITIONS stay valid without Studio.
    for (const kind of BUILDING_KINDS) {
      expect(BUILDING_DEFINITIONS[kind].liveBuilder).toBeDefined();
    }
    // Live cottage is the lightweight LOD builder; Studio uses the hero asset.
    expect(BUILDING_DEFINITIONS.cottage.liveBuilder).toBe("liveCottage");
    expect(STUDIO_BUILDING_BUILDER_IDS).toContain("createHeroCottage");
    // The live inn uses its own registry live builder id backed by the shared
    // half-timber house module (halfTimberHouse.ts).
    expect(BUILDING_DEFINITIONS.inn.liveBuilder).toBe("liveInn");
  });

  it("keeps placement and upgrade tables complete for every BuildingKind", () => {
    const placementKinds = BUILDING_PLACEMENT_RULES.map((rule) => rule.kind);
    const upgradeKinds = BUILDING_UPGRADE_RULES.map((rule) => rule.kind);
    expect(new Set(placementKinds).size).toBe(placementKinds.length);
    expect(new Set(upgradeKinds).size).toBe(upgradeKinds.length);
    const civicPlacementKinds = new Set<BuildingKind>([
      "workshop",
      "boathouse",
      "mill",
      "smokehouse",
      "kiln",
      "gatehouse",
      "greenhouse",
      "observatory",
      "townHall",
      "weaver",
      "well",
    ]);
    for (const kind of BUILDING_KINDS) {
      const definition = BUILDING_DEFINITIONS[kind];
      if (civicPlacementKinds.has(kind)) {
        // Civic trades are explicit-placement first: the placement record's
        // structureKind maps them into the registry without height rules.
        expect(definition.placement, kind).toBeNull();
        expect(definition.upgrade, kind).toBeNull();
      } else {
        expect(
          definition.placement !== null || definition.upgrade !== null,
          `${kind} must declare placement or upgrade rules`
        ).toBe(true);
      }
      expect(placementKinds.includes(kind)).toBe(definition.placement !== null);
      expect(upgradeKinds.includes(kind)).toBe(definition.upgrade !== null);
      if (definition.placement) {
        expect(definition.placement.anyOf.length).toBeGreaterThan(0);
      }
      if (definition.upgrade) {
        expect(BUILDING_KINDS).toContain(definition.upgrade.from);
        expect(definition.upgrade.from).not.toBe(kind);
        expect(definition.upgrade.anyOf.length).toBeGreaterThan(0);
      }
    }
    for (let i = 1; i < BUILDING_PLACEMENT_RULES.length; i += 1) {
      expect(BUILDING_PLACEMENT_RULES[i - 1]!.priority).toBeLessThanOrEqual(
        BUILDING_PLACEMENT_RULES[i]!.priority
      );
    }
    for (let i = 1; i < BUILDING_UPGRADE_RULES.length; i += 1) {
      expect(BUILDING_UPGRADE_RULES[i - 1]!.priority).toBeLessThanOrEqual(
        BUILDING_UPGRADE_RULES[i]!.priority
      );
    }
    const prioritiesBySource = new Map<BuildingKind, Set<number>>();
    for (const rule of BUILDING_UPGRADE_RULES) {
      const priorities = prioritiesBySource.get(rule.from) ?? new Set<number>();
      expect(priorities.has(rule.priority)).toBe(false);
      priorities.add(rule.priority);
      prioritiesBySource.set(rule.from, priorities);
    }
  });

  it("classifies base cells and resolver upgrades from registry tables", () => {
    const place = (
      overrides: Partial<Parameters<typeof classifyBuildingPlacement>[0]> = {}
    ) =>
      classifyBuildingPlacement({
        terrain: "meadow" as TerrainKind,
        height: 1,
        adjacentToWater: false,
        heightNeighbors: 0,
        ...overrides,
      });

    expect(place({ height: 0 })).toBeNull();
    expect(place({ terrain: "water" })).toBe("bridge");
    expect(place({ terrain: "bank", height: 3 })).toBe("lighthouse");
    expect(place({ height: 3, adjacentToWater: true })).toBe("lighthouse");
    expect(place({ terrain: "hill", height: 2 })).toBe("windmill");
    expect(place({ height: 3 })).toBe("windmill");
    expect(place({ height: 2 })).toBe("tower");
    expect(place({ terrain: "bank", adjacentToWater: true })).toBe("dock");
    expect(place({ heightNeighbors: 2 })).toBe("market");
    expect(place({ terrain: "hill", height: 1 })).toBe("cottage");

    const neighborhood = (
      overrides: Partial<BuildingUpgradeContext> = {}
    ): BuildingUpgradeContext => ({
      neighborKinds: new Set<BuildingKind>(),
      neighborTerrains: new Set<TerrainKind>(),
      neighborGarden: false,
      ...overrides,
    });

    expect(
      resolveBuildingUpgrade(
        "cottage",
        neighborhood({ neighborKinds: new Set<BuildingKind>(["windmill"]) })
      )
    ).toBe("bakery");
    expect(
      resolveBuildingUpgrade(
        "cottage",
        neighborhood({ neighborKinds: new Set<BuildingKind>(["market"]) })
      )
    ).toBe("bakery");
    expect(
      resolveBuildingUpgrade(
        "cottage",
        neighborhood({ neighborKinds: new Set<BuildingKind>(["bridge"]) })
      )
    ).toBe("inn");
    expect(
      resolveBuildingUpgrade(
        "tower",
        neighborhood({
          neighborKinds: new Set<BuildingKind>(["cottage"]),
          neighborTerrains: new Set<TerrainKind>(["hill"]),
        })
      )
    ).toBe("chapel");
    expect(
      resolveBuildingUpgrade(
        "tower",
        neighborhood({
          neighborKinds: new Set<BuildingKind>(["cottage"]),
          neighborGarden: true,
        })
      )
    ).toBe("chapel");
    expect(
      resolveBuildingUpgrade(
        "tower",
        neighborhood({
          neighborKinds: new Set<BuildingKind>(["market", "cottage"]),
          neighborGarden: true,
        })
      )
    ).toBe("chapel");
  });

  it("maps housing tiers to cottage sockets and composition state", () => {
    const cottage = BUILDING_DEFINITIONS.cottage;
    const baseline = composeBuilding(cottage, { state: "complete" });
    expect(baseline.housingTier).toBe("cottage");
    expect(baseline.attachmentIds).not.toContain("cottage-upper-storey");
    expect(baseline.attachmentIds).not.toContain("cottage-roof-dormer");
    expect(baseline.attachmentIds).not.toContain("cottage-chimney-smoke");
    expect(baseline.attachmentIds).not.toContain("cottage-laundry-line");
    expect(baseline.attachmentIds).not.toContain("cottage-second-chimney");

    const lodge = composeBuilding(cottage, {
      state: "complete",
      housingTier: "lodge",
    });
    expect(lodge.housingTier).toBe("lodge");
    expect(lodge.attachmentIds).toEqual(
      expect.arrayContaining([
        "cottage-upper-storey",
        "cottage-roof-dormer",
        "cottage-chimney-smoke",
        "cottage-laundry-line",
      ])
    );
    expect(lodge.attachmentIds).not.toContain("cottage-second-chimney");

    const inn = composeBuilding(cottage, {
      state: "complete",
      housingTier: "inn",
    });
    expect(inn.housingTier).toBe("inn");
    expect(inn.attachmentIds).toEqual(
      expect.arrayContaining([
        "cottage-upper-storey",
        "cottage-roof-dormer",
        "cottage-chimney-smoke",
        "cottage-laundry-line",
        "cottage-second-chimney",
      ])
    );

  });

  it("registers dedicated live builders for civic trade kinds", () => {
    const civicKinds = {
      workshop: "liveWorkshop",
      boathouse: "liveBoathouse",
      mill: "liveMill",
      smokehouse: "liveSmokehouse",
      kiln: "liveKiln",
    } as const;
    for (const [kind, builder] of Object.entries(civicKinds)) {
      const definition = BUILDING_DEFINITIONS[kind as keyof typeof civicKinds];
      expect(definition.liveBuilder).toBe(builder);
      expect(definition.placement).toBeNull();
      expect(definition.upgrade).toBeNull();
      expect(BUILDING_LIVE_BUILDER_IDS).toContain(builder);
    }
  });

  it("omits Studio-only attachments from live compositions unless Studio scope is requested", () => {
    const cottage = BUILDING_DEFINITIONS.cottage;
    expect(cottage.attachments.some((a) => a.scope === "studio")).toBe(true);
    const live = composeBuilding(cottage, { state: "complete" });
    expect(live.scope).toBe("live");
    expect(live.attachmentIds).not.toContain("courtyard-base");
    expect(compositionHasAttachment(live, "courtyard-base")).toBe(false);

    const studio = composeBuilding(cottage, {
      state: "complete",
      scope: "studio",
    });
    expect(studio.scope).toBe("studio");
    expect(studio.attachmentIds).toContain("courtyard-base");
    expect(compositionHasAttachment(studio, "courtyard-base")).toBe(true);
  });

  it("composes winter environment tokens from seasonVisuals without duplicating constants", () => {
    expect(Object.keys(BUILDING_ENVIRONMENT_STYLES)).toEqual([
      ...VILLAGE_SEASONS,
    ]);
    const winter = BUILDING_ENVIRONMENT_STYLES.winter;
    expect(winter.season).toBe("winter");
    expect(winter.dressingRoot).toBe("season-winter-dressing");
    expect(winter.dressingNodes).toEqual([
      "season-frost-drift",
      "season-bare-twigs",
    ]);
    expect(winter.tokens.terrainTint).toBe(SEASON_TERRAIN_TINT.winter);
    expect(winter.tokens.terrainTint).toBe("#dfeae7");
    expect(winter.tokens.frostDensity).toBe(SEASON_FROST_DENSITY.winter);
    expect(winter.tokens.frostDensity).toBe(1);
    expect(winter.tokens.flowerDensity).toBe(0);
    expect(winter.preservedReads).toEqual(
      expect.arrayContaining([
        "desire trails",
        "settlement structures",
        "warm windows vs fire",
        "shoreline fog",
        "lifecycle exclusivity",
        "high-water separation",
      ])
    );
    for (const season of VILLAGE_SEASONS) {
      const style = BUILDING_ENVIRONMENT_STYLES[season];
      expect(style.dressingRoot).toMatch(/^season-/);
      expect(style.preservedReads.length).toBeGreaterThan(0);
      expect(style.tokens.waterFlowSpeed).toBeGreaterThan(0);
    }
    const weights: SeasonWeights = { bloom: 0, highWater: 0, winter: 1 };
    expect(
      seasonValue(weights, {
        bloom: BUILDING_ENVIRONMENT_STYLES.bloom.tokens.frostDensity,
        high_water: BUILDING_ENVIRONMENT_STYLES.high_water.tokens.frostDensity,
        winter: BUILDING_ENVIRONMENT_STYLES.winter.tokens.frostDensity,
      })
    ).toBe(1);
  });

  it("composes cottage lifecycle tiers, overlays and attachments", () => {
    const cottage = BUILDING_DEFINITIONS.cottage;
    const expectations: Record<
      BuildingLifecycleState,
      {
        tiers: Record<"foundation" | "groundShell" | "upperTimber" | "roof" | "chimney", boolean>;
        baseVisible: boolean;
        lifecycle: string[];
        dynamic: string[];
        hasFire: boolean;
      }
    > = {
      blueprint: {
        tiers: {
          foundation: true,
          groundShell: false,
          upperTimber: false,
          roof: false,
          chimney: false,
        },
        baseVisible: true,
        lifecycle: ["blueprint-stakes"],
        dynamic: [],
        hasFire: false,
      },
      building: {
        tiers: {
          foundation: true,
          groundShell: true,
          upperTimber: true,
          roof: false,
          chimney: false,
        },
        baseVisible: true,
        lifecycle: ["scaffolding"],
        dynamic: ["cottage-chimney-smoke", "cottage-laundry-line"],
        hasFire: false,
      },
      complete: {
        tiers: {
          foundation: true,
          groundShell: true,
          upperTimber: true,
          roof: true,
          chimney: true,
        },
        baseVisible: true,
        lifecycle: [],
        dynamic: ["cottage-chimney-smoke", "cottage-laundry-line"],
        hasFire: false,
      },
      burning: {
        tiers: {
          foundation: true,
          groundShell: true,
          upperTimber: true,
          roof: true,
          chimney: true,
        },
        baseVisible: true,
        lifecycle: ["fire-overlay"],
        dynamic: [
          "fire-overlay",
          "cottage-chimney-smoke",
          "cottage-laundry-line",
        ],
        hasFire: true,
      },
      ruined: {
        tiers: {
          foundation: true,
          groundShell: true,
          upperTimber: false,
          roof: false,
          chimney: false,
        },
        baseVisible: false,
        lifecycle: ["ruin-rubble"],
        dynamic: ["cottage-chimney-smoke", "cottage-laundry-line"],
        hasFire: false,
      },
    };

    for (const state of BUILDING_LIFECYCLE_STATES) {
      const expected = expectations[state];
      const composition = composeBuilding(cottage, {
        state,
        season: "winter",
        wear: { age: 0 },
        housingTier: "lodge",
      });
      expect(composition.state).toBe(state);
      expect(composition.season).toBe("winter");
      expect(composition.tiers).toEqual(expected.tiers);
      expect(composition.baseVisible).toBe(expected.baseVisible);
      expect(composition.lifecycleAttachmentIds).toEqual(expected.lifecycle);
      expect(composition.dynamicAttachmentIds).toEqual(expected.dynamic);
      expect(
        compositionHasAttachment(composition, "fire-overlay")
      ).toBe(expected.hasFire);
      expect(compositionHasAttachment(composition, "wear-dressing")).toBe(false);
      expect(composition.environment).toBe(
        BUILDING_ENVIRONMENT_STYLES.winter
      );
      expect(composition.attachmentIds).not.toContain("courtyard-base");
      if (state === "blueprint") {
        expect(composition.attachmentIds).not.toContain(
          "cottage-leaded-windows"
        );
      } else {
        expect(composition.attachmentIds).toContain("cottage-leaded-windows");
      }
      if (state === "complete" || state === "burning") {
        expect(composition.attachmentIds).toContain("cottage-roof-dormer");
      } else {
        expect(composition.attachmentIds).not.toContain("cottage-roof-dormer");
      }
    }
  });

  it("gates wear dressing on normalized wear thresholds and restores on recovery", () => {
    const cottage = BUILDING_DEFINITIONS.cottage;
    const fresh = composeBuilding(cottage, {
      state: "complete",
      wear: { age: 0.06, scorch: 0.05, overgrowth: 0.05 },
    });
    expect(fresh.wear.active).toBe(false);
    expect(fresh.attachmentIds).not.toContain("wear-dressing");

    const worn = composeBuilding(cottage, {
      state: "complete",
      wear: { age: 0.5, scorch: 0.3, overgrowth: 0.4 },
      season: "winter",
    });
    expect(worn.wear).toEqual({
      age: 0.5,
      scorch: 0.3,
      overgrowth: 0.4,
      active: true,
    });
    expect(worn.attachmentIds).toContain("wear-dressing");

    const burning = composeBuilding(cottage, {
      state: "burning",
      wear: { scorch: 0.9 },
      season: "winter",
    });
    expect(compositionHasAttachment(burning, "fire-overlay")).toBe(true);
    expect(compositionHasAttachment(burning, "ruin-rubble")).toBe(false);

    const recovered = composeBuilding(cottage, {
      state: "complete",
      wear: { scorch: 0.9 },
      season: "winter",
    });
    expect(compositionHasAttachment(recovered, "fire-overlay")).toBe(false);
    expect(compositionHasAttachment(recovered, "ruin-rubble")).toBe(false);
    expect(compositionHasAttachment(recovered, "scaffolding")).toBe(false);
    expect(recovered.tiers).toEqual(burning.tiers);
  });
});

describe("hero cottage registry composition proof", () => {
  it("mounts lifecycle attachments, styles and dynamic FX in the real builder", () => {
    const cottage = BUILDING_DEFINITIONS.cottage;
    const expectedGroups: Record<
      BuildingLifecycleState,
      { present: string[]; absent: string[] }
    > = {
      blueprint: {
        present: ["blueprint-stakes", "lumber-pile", "foundation-plinth"],
        absent: ["roof", "upper-storey", "scaffolding", "fire-overlay"],
      },
      building: {
        present: ["scaffolding", "open-rafters", "upper-storey"],
        absent: ["roof", "fire-overlay", "rubble-overgrowth"],
      },
      complete: {
        present: ["ground-floor", "upper-storey", "roof", "courtyard-base"],
        absent: ["scaffolding", "fire-overlay", "rubble-overgrowth"],
      },
      burning: {
        present: ["roof", "fire-overlay"],
        absent: ["scaffolding", "rubble-overgrowth"],
      },
      ruined: {
        present: ["ground-floor", "rubble-overgrowth"],
        absent: ["roof", "upper-storey", "fire-overlay"],
      },
    };

    for (const state of BUILDING_LIFECYCLE_STATES) {
      const instance = createHeroCottage(11, {
        includeBase: true,
        state,
        season: "winter",
        housingTier: "lodge",
        wear: state === "complete" ? { age: 0.4, overgrowth: 0.3 } : undefined,
      });
      try {
        for (const name of expectedGroups[state].present) {
          expect(
            Boolean(instance.group.getObjectByName(name)),
            `${state} expected ${name}`
          ).toBe(true);
        }
        for (const name of expectedGroups[state].absent) {
          expect(
            Boolean(instance.group.getObjectByName(name)),
            `${state} should omit ${name}`
          ).toBe(false);
        }
        const fire = instance.group.getObjectByName("fire-overlay");
        if (state === "burning") {
          expect(fire?.userData.dynamic).toBe(true);
        }
        const smoke = instance.group.getObjectByName("chimney-smoke");
        if (state === "complete" || state === "burning") {
          expect(smoke?.userData.dynamic).toBe(true);
        }
        if (state === "complete") {
          expect(instance.group.getObjectByName("building-wear")).toBeDefined();
          expect(cottage.attachments.some((a) => a.id === "cottage-leaded-windows")).toBe(true);
        }
        // Flush a frame and ensure updates stay allocation-safe/dispose idempotent.
        instance.update(0.25, 1.5);
      } finally {
        instance.dispose();
        instance.dispose();
      }
    }
  });

  it("keeps the merged hero cottage within its static draw budget", () => {
    const cottage = BUILDING_DEFINITIONS.cottage;
    const instance = createHeroCottage(21, { includeBase: true, state: "complete" });
    try {
      let staticMeshes = 0;
      let staticLines = 0;
      instance.group.traverse((node) => {
        if (node.name === "merged-static") staticMeshes += 1;
        if (node.name === "merged-ink") staticLines += 1;
      });
      expect(staticMeshes + staticLines).toBeGreaterThan(0);
      expect(staticMeshes).toBeLessThanOrEqual(cottage.costBudget.staticDrawBudget);
      expect(staticLines).toBe(0);
    } finally {
      instance.dispose();
    }
  });

  it("defines every building kind with a stable authored silhouette", () => {
    const silhouettes: Record<BuildingKind, string> = {
      cottage: "low pitched roof",
      bakery: "oven chimney",
      inn: "tall half-timbered frontage",
      lighthouse: "lantern gallery",
      chapel: "bell tower",
      tower: "stone crown",
      windmill: "sails",
      market: "awning",
      bridge: "span",
      dock: "jetty",
      workshop: "open bay timber rack",
      boathouse: "boat slip and oars",
      mill: "squat mill wheel",
      smokehouse: "low vent shed",
      kiln: "beehive kiln stack",
      gatehouse: "arched stone gate",
      greenhouse: "pitched glass house",
      observatory: "domed star tower",
      townHall: "clocktower gable",
      weaver: "loom and dye vats",
      well: "covered stone well",
    };
    for (const kind of BUILDING_KINDS) {
      expect(BUILDING_DEFINITIONS[kind].silhouette).toBe(silhouettes[kind]);
    }
  });
});

describe("live registry builders and attachment mounting", () => {
  const mountEveryKind = () => {
    const state = createVillageWorld(42).getState();
    const template = resolveWorld(state).buildings[0]!;
    const buildings = BUILDING_KINDS.map((kind, i) => ({
      ...template,
      id: `${kind}-test`,
      kind,
      x: i % state.size,
      z: Math.floor(i / state.size),
    }));
    const layer = createVillageMeshLayer();
    const visuals = new Map<string, SimBuildingVisual>();
    for (const building of buildings) {
      visuals.set(`${building.x},${building.z}`, {
        lifecycle: "complete",
        wear: { age: 0.4, overgrowth: 0.3 },
        season: "bloom",
      });
    }
    layer.setSimBuildingVisuals(visuals);
    layer.sync(state, { buildings, paths: [], gardens: [] });
    return { layer, buildings };
  };

  it("builds every BuildingKind through its registry live builder", () => {
    const { layer, buildings } = mountEveryKind();
    try {
      for (const building of buildings) {
        const container = layer.group.getObjectByName(
          `building-${building.id}`
        );
        expect(container, building.kind).toBeDefined();
        const base = container!.children[0]!;
        let meshes = 0;
        base.traverse((node) => {
          if ((node as { isMesh?: boolean }).isMesh === true) meshes += 1;
        });
        expect(
          meshes,
          `${building.kind} builder produced no base meshes`
        ).toBeGreaterThan(0);
      }
    } finally {
      layer.dispose();
    }
  });

  it("mounts live identity and dressing sockets from active composition attachments", () => {
    const { layer, buildings } = mountEveryKind();
    try {
      for (const building of buildings) {
        const definition = BUILDING_DEFINITIONS[building.kind];
        const composition = composeBuilding(definition, {
          state: "complete",
          wear: { age: 0.4, overgrowth: 0.3 },
          season: "bloom",
        });
        const container = layer.group.getObjectByName(
          `building-${building.id}`
        );
        expect(container, building.kind).toBeDefined();
        for (const attachment of definition.attachments) {
          if (!attachment.objectNames || attachment.objectNames.length === 0) {
            continue;
          }
          const active = compositionHasAttachment(composition, attachment.id);
          const mounted = attachment.objectNames.some((name) =>
            Boolean(container!.getObjectByName(name))
          );
          expect(
            mounted,
            `${building.kind} ${attachment.id} mount mismatch (active=${active})`
          ).toBe(active);
        }
      }
    } finally {
      layer.dispose();
    }
  });

  it("rebuilds liveCottage when housingTier changes and adds tier silhouettes", () => {
    const layer = createVillageMeshLayer();
    try {
      const world = createVillageWorld(42);
      const state = world.getState();
      const cottage = resolveWorld(state).buildings.find(
        (building) => building.kind === "cottage"
      )!;
      expect(cottage).toBeDefined();
      const planForTier = (housingTier: "cottage" | "lodge" | "inn") => ({
        buildings: [{ ...cottage, housingTier }],
        paths: [],
        gardens: [],
      });

      layer.sync(state, planForTier("cottage"));
      const container = layer.group.getObjectByName(
        `building-${cottage.id}`
      )!;
      expect(container).toBeDefined();
      expect(container.getObjectByName("upper-storey")).toBeUndefined();
      expect(container.getObjectByName("roof-dormer")).toBeUndefined();
      expect(container.getObjectByName("cottage-smoke")).toBeUndefined();
      const cottageModel = container.children[0]!.children[0]!;

      layer.sync(state, planForTier("lodge"));
      const lodgeModel = container.children[0]!.children[0]!;
      expect(lodgeModel).not.toBe(cottageModel);
      expect(container.getObjectByName("upper-storey")).toBeDefined();
      expect(container.getObjectByName("roof-dormer")).toBeDefined();
      expect(container.getObjectByName("cottage-smoke")).toBeDefined();
      expect(container.getObjectByName("second-chimney")).toBeUndefined();

      layer.sync(state, planForTier("inn"));
      expect(container.children[0]!.children[0]!).not.toBe(lodgeModel);
      expect(container.getObjectByName("upper-storey")).toBeDefined();
      expect(container.getObjectByName("second-chimney")).toBeDefined();
    } finally {
      layer.dispose();
    }
  });

  it("keeps live cottage and inn on their standalone live builders", () => {
    const { layer, buildings } = mountEveryKind();
    try {
      const cottage = buildings.find((building) => building.kind === "cottage")!;
      const inn = buildings.find((building) => building.kind === "inn")!;
      const cottageRoot = layer.group.getObjectByName(
        `building-${cottage.id}`
      )!;
      const innRoot = layer.group.getObjectByName(`building-${inn.id}`)!;
      expect(cottageRoot.getObjectByName("hero-cottage")).toBeUndefined();
      expect(innRoot.getObjectByName("hero-cottage")).toBeUndefined();
      expect(innRoot.getObjectByName("live-inn")).toBeDefined();
    } finally {
      layer.dispose();
    }
  });

  it("defines a single-path housing tier progression and cumulative polish sockets", () => {
    expect(HOUSING_TIER_PATH).toEqual(["cottage", "lodge", "townhouse"]);
    expect(POLISH_SOCKET_STAGES).toEqual([
      "settled",
      "established",
      "thriving",
    ]);

    const settled = getPolishSocketsForStage("settled");
    const established = getPolishSocketsForStage("established");
    const thriving = getPolishSocketsForStage("thriving");

    expect(settled.length).toBeGreaterThan(0);
    expect(established.length).toBeGreaterThan(settled.length);
    expect(thriving.length).toBeGreaterThan(established.length);
    for (const id of settled) {
      expect(established).toContain(id);
      expect(thriving).toContain(id);
    }
    for (const id of established) {
      expect(thriving).toContain(id);
    }
    expect(CUMULATIVE_POLISH_SOCKETS.thriving).toEqual(thriving);
  });
});

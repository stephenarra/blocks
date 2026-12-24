import { describe, expect, it } from "vitest";
import { createVillageSimState } from "..";
import { normalizeCargo } from "../cargo";
import {
  createBerryGroveSiteDefinition,
  createDefaultDrives,
  createHearthSiteDefinition,
  extractAllAdvertisements,
  extractSiteAdvertisements,
} from "../smartObjects";
import {
  createHomeRule,
  createProduceRule,
  createProjectRule,
  createRepairEdgeRule,
  createStoreRule,
} from "../rules";
import {
  DEFAULT_VILLAGE_EMERGENCE_FLAGS,
  DEFAULT_VILLAGE_PACING_CONFIG,
  EMERGENT_VILLAGE_FLAGS,
  VILLAGE_FOOD_ITEM,
  type VillageConfig,
  type VillageEnvironmentFactors,
  type VillageSiteDefinition,
} from "../types";

function produceSite(): VillageSiteDefinition {
  return {
    id: "garden",
    kind: "garden",
    nodeIds: ["garden-node"],
    rule: createProduceRule({
      workSeconds: 1.5,
      inputs: { water: 1 },
      outputs: { food: 2 },
    }),
  };
}

describe("smart object advertisement auto-derivation", () => {
  it("derives a work advertisement from a produce rule with the site kind as skill", () => {
    const site = produceSite();
    const ads = extractSiteAdvertisements(site);
    expect(ads).toHaveLength(1);
    expect(ads[0]).toMatchObject({
      id: "garden:work",
      siteId: "garden",
      nodeIds: ["garden-node"],
      actionKind: "work",
      skillId: "garden",
      skillXp: 1,
      durationSeconds: 1.5,
      inputs: { water: 1 },
      outputs: { food: 2 },
      maxConcurrentUsers: 1,
    });
    expect(ads[0]!.nodeIds).not.toBe(site.nodeIds);
  });

  it("derives eat and deliver advertisements from a store rule", () => {
    const site: VillageSiteDefinition = {
      id: "store",
      kind: "storehouse",
      nodeIds: ["store-node"],
      rule: createStoreRule(),
    };
    const ads = extractSiteAdvertisements(site);
    expect(ads.map((ad) => [ad.id, ad.actionKind])).toEqual([
      ["store:eat", "eat"],
      ["store:deliver", "deliver"],
    ]);
    for (const ad of ads) {
      expect(ad.siteId).toBe("store");
      expect(ad.nodeIds).toEqual(["store-node"]);
      expect(ad.durationSeconds).toBeGreaterThan(0);
      expect(ad.maxConcurrentUsers).toBeGreaterThan(0);
    }
    expect(ads[0]!.driveEffects.hunger).toBeLessThan(0);
  });

  it("derives rest from a home rule", () => {
    const site: VillageSiteDefinition = {
      id: "cottage",
      kind: "home",
      nodeIds: ["door", "porch"],
      rule: createHomeRule(3),
    };
    const ads = extractSiteAdvertisements(site);
    expect(ads).toHaveLength(1);
    expect(ads[0]).toMatchObject({
      id: "cottage:rest",
      siteId: "cottage",
      nodeIds: ["door", "porch"],
      actionKind: "rest",
      maxConcurrentUsers: 2,
    });
    expect(ads[0]!.driveEffects.energy).toBeLessThan(0);
  });

  it("derives building project advertisements from project and repair_edge rules", () => {
    const projectSite: VillageSiteDefinition = {
      id: "hall-project",
      kind: "project",
      nodeIds: ["work-node"],
      rule: createProjectRule({
        workSeconds: 3,
        inputs: { materials: 2 },
        completion: { kind: "place_change", changeId: "hall-built" },
      }),
    };
    const repairSite: VillageSiteDefinition = {
      id: "bridge-repair",
      kind: "bridge",
      nodeIds: ["a", "b"],
      rule: createRepairEdgeRule({
        edgeId: "bridge-edge",
        workSeconds: 2,
        inputs: { materials: 1 },
      }),
    };
    const projectAds = extractSiteAdvertisements(projectSite);
    expect(projectAds).toHaveLength(1);
    expect(projectAds[0]).toMatchObject({
      id: "hall-project:project",
      actionKind: "project",
      skillId: "building",
      skillXp: 1,
      durationSeconds: 3,
      inputs: { materials: 2 },
    });
    const repairAds = extractSiteAdvertisements(repairSite);
    expect(repairAds).toHaveLength(1);
    expect(repairAds[0]).toMatchObject({
      id: "bridge-repair:project",
      nodeIds: ["a", "b"],
      actionKind: "project",
      skillId: "building",
      durationSeconds: 2,
      inputs: { materials: 1 },
    });
  });

  it("prefers explicit advertisements, including an explicit empty list", () => {
    const authored: VillageSiteDefinition = {
      ...produceSite(),
      advertisements: [
        {
          id: "custom",
          siteId: "garden",
          nodeIds: ["garden-node"],
          actionKind: "explore",
          driveEffects: { curiosity: -0.9 },
          durationSeconds: 0.5,
          maxConcurrentUsers: 1,
        },
      ],
    };
    expect(extractSiteAdvertisements(authored).map((ad) => ad.id)).toEqual([
      "custom",
    ]);
    const suppressed: VillageSiteDefinition = {
      ...produceSite(),
      advertisements: [],
    };
    expect(extractSiteAdvertisements(suppressed)).toEqual([]);
  });

  it("flattens advertisements for a site list in deterministic order", () => {
    const sites: VillageSiteDefinition[] = [
      produceSite(),
      {
        id: "store",
        kind: "storehouse",
        nodeIds: ["store-node"],
        rule: createStoreRule(),
      },
    ];
    expect(extractAllAdvertisements(sites).map((ad) => ad.id)).toEqual([
      "garden:work",
      "store:eat",
      "store:deliver",
    ]);
  });
});

describe("Hearth smart object definition", () => {
  it("is data-driven with warm/socialize advertisements and warmth/safety fields", () => {
    const nodeIds = ["hearth-node", "bench-node"];
    const site = createHearthSiteDefinition({
      id: "hearth",
      nodeIds,
      label: "Shared Hearth",
    });
    expect(site.id).toBe("hearth");
    expect(site.kind).toBe("hearth");
    expect(site.label).toBe("Shared Hearth");
    expect(site.nodeIds).toEqual(nodeIds);
    expect(site.nodeIds).not.toBe(nodeIds);
    expect(site.rule.type).toBe("home");
    expect(site.advertisements).toHaveLength(2);
    const [warm, socialize] = site.advertisements!;
    expect(warm).toMatchObject({
      id: "hearth:warm",
      siteId: "hearth",
      nodeIds: ["hearth-node", "bench-node"],
      actionKind: "warm",
      driveEffects: { warmth: -0.85, social: -0.45, energy: -0.2 },
    });
    expect(socialize).toMatchObject({
      id: "hearth:socialize",
      siteId: "hearth",
      nodeIds: ["hearth-node", "bench-node"],
      actionKind: "socialize",
      driveEffects: { social: -0.75, warmth: -0.4 },
    });
    expect(site.fieldEmissions).toEqual([
      { channel: "warmth", strength: 1.0, radius: 4 },
      { channel: "safety", strength: 0.7, radius: 4 },
    ]);
    expect(extractSiteAdvertisements(site)).toBe(site.advertisements);
  });

  it("omits an unspecified label", () => {
    const site = createHearthSiteDefinition({
      id: "hearth",
      nodeIds: ["hearth-node"],
    });
    expect("label" in site).toBe(false);
  });

  it("matches default tier 1 when tier is explicitly 1", () => {
    const defaultSite = createHearthSiteDefinition({
      id: "hearth",
      nodeIds: ["hearth-node"],
    });
    const tier1Site = createHearthSiteDefinition({
      id: "hearth",
      nodeIds: ["hearth-node"],
      tier: 1,
    });
    expect(tier1Site).toEqual(defaultSite);
    expect(tier1Site.kind).toBe("hearth");
    expect(tier1Site.advertisements![0]!.maxConcurrentUsers).toBe(4);
    expect(tier1Site.advertisements![1]!.maxConcurrentUsers).toBe(4);
  });

  it("scales capacity, emissions, and drive relief for tier 2 (firepit)", () => {
    const site = createHearthSiteDefinition({
      id: "firepit",
      nodeIds: ["pit-node"],
      tier: 2,
    });
    expect(site.kind).toBe("firepit");
    const [warm, socialize] = site.advertisements!;
    expect(warm).toMatchObject({
      id: "firepit:warm",
      actionKind: "warm",
      maxConcurrentUsers: 6,
      driveEffects: { warmth: -0.9, social: -0.55, energy: -0.25 },
    });
    expect(socialize).toMatchObject({
      id: "firepit:socialize",
      actionKind: "socialize",
      maxConcurrentUsers: 6,
      driveEffects: { social: -0.85, warmth: -0.5 },
    });
    expect(site.fieldEmissions).toEqual([
      { channel: "warmth", strength: 1.25, radius: 5 },
      { channel: "safety", strength: 0.85, radius: 5 },
    ]);
  });

  it("scales capacity, emissions, and energy recovery for tier 3 (gathering_hall)", () => {
    const site = createHearthSiteDefinition({
      id: "hall",
      nodeIds: ["hall-node"],
      tier: 3,
    });
    expect(site.kind).toBe("gathering_hall");
    const [warm, socialize] = site.advertisements!;
    expect(warm).toMatchObject({
      id: "hall:warm",
      actionKind: "warm",
      maxConcurrentUsers: 8,
      driveEffects: { warmth: -0.95, social: -0.65, energy: -0.35 },
    });
    expect(socialize).toMatchObject({
      id: "hall:socialize",
      actionKind: "socialize",
      maxConcurrentUsers: 8,
      driveEffects: { social: -0.95, warmth: -0.6, energy: -0.25 },
    });
    expect(site.fieldEmissions).toEqual([
      { channel: "warmth", strength: 1.4, radius: 6 },
      { channel: "safety", strength: 1.0, radius: 6 },
    ]);
  });
});

describe("Berry Grove smart object definition", () => {
  it("is a produce site with foraging advertisement and default regrowth", () => {
    const site = createBerryGroveSiteDefinition({
      id: "berries",
      nodeIds: ["berries-node"],
      label: "Berry Grove",
    });
    expect(site.id).toBe("berries");
    expect(site.kind).toBe("berry_grove");
    expect(site.label).toBe("Berry Grove");
    expect(site.nodeIds).toEqual(["berries-node"]);
    expect(site.rule).toEqual({
      type: "produce",
      workSeconds: 4,
      inputs: {},
      outputs: { [VILLAGE_FOOD_ITEM]: 1 },
    });
    expect(site.regrowth).toEqual({ maxStock: 4, regrowthSeconds: 25 });
    expect(site.advertisements).toHaveLength(1);
    const forage = site.advertisements![0]!;
    expect(forage).toMatchObject({
      id: "berries:work",
      siteId: "berries",
      nodeIds: ["berries-node"],
      actionKind: "work",
      skillId: "foraging",
      skillXp: 1,
      durationSeconds: 4,
      inputs: {},
      outputs: { [VILLAGE_FOOD_ITEM]: 1 },
      maxConcurrentUsers: 1,
    });
    expect(forage.driveEffects.hunger).toBeLessThan(0);
  });

  it("supports regrowth overrides and normalizes cargo", () => {
    const site = createBerryGroveSiteDefinition({
      id: "berries",
      nodeIds: ["a", "b"],
      maxStock: 7,
      regrowthSeconds: 12.5,
    });
    expect(site.regrowth).toEqual({ maxStock: 7, regrowthSeconds: 12.5 });
    expect(site.advertisements![0]!.inputs).toEqual(normalizeCargo({}));
    expect(site.advertisements![0]!.nodeIds).toEqual(["a", "b"]);
    expect("label" in site).toBe(false);
  });

  it("rejects non-positive regrowth configuration", () => {
    expect(() =>
      createBerryGroveSiteDefinition({
        id: "berries",
        nodeIds: ["a"],
        maxStock: 0,
      })
    ).toThrow(/maxStock/);
    expect(() =>
      createBerryGroveSiteDefinition({
        id: "berries",
        nodeIds: ["a"],
        regrowthSeconds: -1,
      })
    ).toThrow(/regrowthSeconds/);
  });
});

describe("default drives and emergence backward compatibility", () => {
  it("creates bounded default drives with an optional initial hunger", () => {
    const defaults = createDefaultDrives();
    expect(defaults).toEqual({
      hunger: 0.25,
      energy: 0.2,
      warmth: 0.2,
      social: 0.2,
      curiosity: 0.3,
      safety: 0.1,
    });
    expect(Object.isFrozen(defaults)).toBe(true);
    expect(createDefaultDrives(0.8)).toEqual({
      ...defaults,
      hunger: 0.8,
    });
    expect(createDefaultDrives(0)).toEqual({ ...defaults, hunger: 0 });
  });

  it("defaults all emergence flags off and the emergent preset on", () => {
    expect(DEFAULT_VILLAGE_EMERGENCE_FLAGS).toEqual({
      smartObjects: false,
      utilityAi: false,
      desirePathCost: false,
      influenceFields: false,
      skills: false,
      localMemory: false,
      microReactions: false,
      recordDecisionTraces: false,
    });
    expect(EMERGENT_VILLAGE_FLAGS).toEqual({
      smartObjects: true,
      utilityAi: true,
      desirePathCost: true,
      influenceFields: true,
      skills: true,
      localMemory: true,
      microReactions: true,
      recordDecisionTraces: true,
    });
    expect(Object.isFrozen(DEFAULT_VILLAGE_EMERGENCE_FLAGS)).toBe(true);
    expect(Object.isFrozen(EMERGENT_VILLAGE_FLAGS)).toBe(true);
  });

  it("ships the specified default pacing config", () => {
    expect(DEFAULT_VILLAGE_PACING_CONFIG).toEqual({
      desirePathWearMultipliers: [1, 0.94, 0.88, 0.82, 0.75],
      skillAffinityWeight: 0.35,
      skillXpRate: 0.45,
      diurnalCycleSeconds: 120,
      reactionDurationSeconds: 0.8,
      noveltyDecaySeconds: 20,
      sightHops: 3,
    });
  });

  it("keeps empty environment factors valid while accepting typed weather/time", () => {
    const empty: VillageEnvironmentFactors = {};
    const typed: VillageEnvironmentFactors = {
      timeOfDay: "dusk",
      weather: "rain",
    };
    expect(empty).toEqual({});
    expect(typed).toEqual({ timeOfDay: "dusk", weather: "rain" });
  });

  it("keeps optional emergence and pacing config additive for existing callers", () => {
    const legacyConfig: VillageConfig = {
      edgeTravelSeconds: 0.5,
      handoffSeconds: 0.5,
      targetStock: { food: 4 },
      hungerPerSecond: 1 / 60,
      hungerSeekThreshold: 0.55,
      initialHunger: 0.25,
      projectDemandThreshold: 2,
      communityEvaluationSeconds: 0.5,
      communityEvidenceTtlSeconds: 60,
      communityCancelCooldownSeconds: 1,
      communityHousingSustainSeconds: 1,
      communityFoodSustainSeconds: 1,
    };
    const withEmergence: VillageConfig = {
      ...legacyConfig,
      emergence: { smartObjects: true },
      pacing: { sightHops: 2 },
    };
    expect(legacyConfig.emergence).toBeUndefined();
    expect(withEmergence.emergence).toEqual({ smartObjects: true });
    expect(withEmergence.pacing).toEqual({ sightHops: 2 });

    const state = createVillageSimState({
      seed: 7,
      layout: {
        graph: {
          nodes: [{ id: "home" }, { id: "garden-node" }],
          edges: [
            {
              id: "path-home-garden",
              from: "home",
              to: "garden-node",
              kind: "path",
              passable: true,
            },
          ],
        },
        sites: [produceSite()],
      },
      residents: [
        { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
      ],
      config: withEmergence,
    });
    expect(state.environmentFactors).toEqual({});
    expect(state.config.emergence).toEqual({
      ...DEFAULT_VILLAGE_EMERGENCE_FLAGS,
      smartObjects: true,
    });
    expect(state.config.pacing).toEqual({
      ...DEFAULT_VILLAGE_PACING_CONFIG,
      sightHops: 2,
    });
    expect(state.config.edgeTravelSeconds).toBe(0.5);
  });
});

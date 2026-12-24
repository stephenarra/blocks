import { describe, expect, it } from "vitest";
import {
  VILLAGE_HOUSING_LOOKAHEAD,
  applyVillageTradeToBuildSeconds,
  applyVillageTradeToProduce,
  createHomeRule,
  createProduceRule,
  createProjectRule,
  createVillageSimState,
  createStoreRule,
  nextVillageHousingUpgrade,
  villageHousingCapacityForUpgrade,
  villageMaterialsTarget,
  villageSecondTierTradesUnlocked,
  villageSettlementLaborPressure,
  villageTradeEligibility,
  villageTradeUpgradeEligibility,
  stepVillageSim,
  type VillageLayout,
  type VillageSimState,
} from "..";
import {
  createVillagePopulationState,
  stepVillagePopulation,
} from "../population";

describe("village settlement growth", () => {
  it("keeps census growing after the visible cast is full", () => {
    const residents = Array.from({ length: 12 }, (_, index) => ({
      id: `r${index + 1}`,
      homeNodeId: "home-node",
      nodeId: "home-node",
      travel: null,
    }));
    const world = {
      elapsedSeconds: 0,
      graph: {
        nodes: [{ id: "arrival" }, { id: "home-node" }, { id: "store-node" }],
        edges: [
          {
            id: "edge:arrival~home-node",
            from: "arrival",
            to: "home-node",
            kind: "path" as const,
            passable: true,
          },
          {
            id: "edge:home-node~store-node",
            from: "home-node",
            to: "store-node",
            kind: "path" as const,
            passable: true,
          },
        ],
      },
      sites: [
        {
          id: "home-a",
          kind: "home",
          nodeIds: ["home-node"],
          rule: createHomeRule(20),
        },
        {
          id: "store",
          kind: "store",
          nodeIds: ["store-node"],
          rule: { type: "store" as const },
        },
      ],
      residents,
      stores: [{ siteId: "store", nodeId: "store-node", cargo: { food: 40 } }],
      commitments: [],
    };
    let state = createVillagePopulationState(12);
    const start = stepVillagePopulation(world, state);
    state = start.state;
    const settled = stepVillagePopulation(
      { ...world, elapsedSeconds: 1 },
      state
    );
    expect(settled.decision.kind).toBe("settled");
    expect(settled.state.census).toBe(13);
    expect(settled.state.pending).toBeNull();
  });

  it("raises housing capacity through lodge and longhouse upgrades", () => {
    expect(villageHousingCapacityForUpgrade(undefined)).toBe(2);
    expect(nextVillageHousingUpgrade(undefined)).toBe("lodge");
    expect(villageHousingCapacityForUpgrade("lodge")).toBe(6);
    expect(nextVillageHousingUpgrade("lodge")).toBe("longhouse");
    expect(villageHousingCapacityForUpgrade("longhouse")).toBe(12);
  });

  it("lets unlocked trades change food yield and build time", () => {
    expect(
      applyVillageTradeToProduce("garden", 4, { food: 1 }, ["baking"]).outputs
        .food
    ).toBe(2);
    expect(applyVillageTradeToBuildSeconds(6, ["carpentry"])).toBeCloseTo(4.2);
    expect(VILLAGE_HOUSING_LOOKAHEAD).toBe(2);
  });

  it("applies second-tier civic trade modifiers on top of first-tier effects", () => {
    expect(
      applyVillageTradeToProduce("garden", 4, { food: 1 }, [
        "baking",
        "milling",
      ]).outputs.food
    ).toBe(3);
    expect(
      applyVillageTradeToProduce("garden", 4, { food: 1 }, ["milling"])
        .outputs.food
    ).toBe(2);

    const cured = applyVillageTradeToProduce("fishing", 3, { food: 1 }, [
      "nets",
      "curing",
    ]);
    expect(cured.outputs.food).toBe(2);
    expect(cured.workSeconds).toBeCloseTo(2.1);

    expect(
      applyVillageTradeToProduce("grove", 5, { materials: 1 }, ["kilning"])
        .outputs.materials
    ).toBe(2);
    expect(
      applyVillageTradeToProduce(
        "workshop",
        30,
        { materials: 1 },
        ["kilning"]
      ).outputs.materials
    ).toBe(2);
  });

  it("gates bakery ladder upgrades on an existing trade site, census and delivered food demand", () => {
    const bakerySite = {
      id: "bakery:4,4",
      kind: "bakery",
      nodeIds: ["home"],
      rule: createProduceRule({
        workSeconds: 30,
        inputs: {},
        outputs: { materials: 1 },
      }),
    };
    const state = (
      options: {
        sites?: VillageSimState["sites"];
        census?: number;
        completed?: number;
        deliveredFood?: number;
      } = {}
    ): VillageSimState => {
      const census = options.census ?? 16;
      return {
        sites: options.sites ?? [bakerySite],
        siteStates: {
          "bakery:4,4": {
            progressSeconds: 0,
            completed: options.completed ?? 0,
          },
        },
        ledger: {
          delivered: { food: options.deliveredFood ?? census * 2 },
        },
        residents: Array.from({ length: census }, (_, index) => ({
          id: `r${index + 1}`,
        })),
        population: { census },
      } as unknown as VillageSimState;
    };

    expect(villageTradeUpgradeEligibility(state({ sites: [] }), "bakery:4,4", 2)).toEqual({
      eligible: false,
      reason: "subject_missing",
    });
    expect(
      villageTradeUpgradeEligibility(
        state({ census: 16, completed: 0, deliveredFood: 10 }),
        "bakery:4,4",
        2
      )
    ).toEqual({ eligible: false, reason: "trade_upgrade_demand_low" });
    expect(
      villageTradeUpgradeEligibility(
        state({ census: 15, completed: 1 }),
        "bakery:4,4",
        2
      )
    ).toEqual({ eligible: false, reason: "trade_upgrade_census_low" });
    expect(
      villageTradeUpgradeEligibility(
        state({ census: 16, completed: 1 }),
        "bakery:4,4",
        2
      )
    ).toEqual({ eligible: true, reason: null });

    expect(
      villageTradeUpgradeEligibility(
        state({ census: 21, completed: 3 }),
        "bakery:4,4",
        3
      )
    ).toEqual({ eligible: false, reason: "trade_upgrade_census_low" });
    expect(
      villageTradeUpgradeEligibility(
        state({ census: 22, completed: 1, deliveredFood: 38 }),
        "bakery:4,4",
        3
      )
    ).toEqual({ eligible: false, reason: "trade_upgrade_demand_low" });
    expect(
      villageTradeUpgradeEligibility(
        state({ census: 22, completed: 1, deliveredFood: 39 }),
        "bakery:4,4",
        3
      )
    ).toEqual({ eligible: true, reason: null });

    const projectSite = {
      ...bakerySite,
      rule: createProjectRule({
        workSeconds: 6,
        inputs: { materials: 1 },
        completion: { kind: "place_change", changeId: "change:trade-upgrade" },
        community: { kind: "trade-upgrade", siteId: "bakery:4,4", tier: 2 },
      }),
    };
    expect(
      villageTradeUpgradeEligibility(
        state({
          sites: [projectSite],
          census: 30,
          completed: 3,
          deliveredFood: 70,
        }),
        "bakery:4,4",
        2
      )
    ).toEqual({ eligible: false, reason: "subject_not_built" });
  });

  it("raises the materials target after carpentry and gates second-tier trades on first trades plus census 20", () => {
    const siteState = (
      sites: VillageSimState["sites"],
      census = 2
    ): VillageSimState =>
      ({
        sites,
        residents: Array.from({ length: census }, (_, index) => ({
          id: `r${index + 1}`,
        })),
        population: { census },
      }) as unknown as VillageSimState;
    const produceSite = (kind: string, id = kind) => ({
      id,
      kind,
      nodeIds: ["home"],
      rule: createProduceRule({
        workSeconds: 30,
        inputs: {},
        outputs: { materials: 1 },
      }),
    });
    expect(villageMaterialsTarget(siteState([]))).toBe(3);
    expect(
      villageMaterialsTarget(siteState([produceSite("workshop")]))
    ).toBe(6);
    const projectWorkshop = {
      id: "project:workshop",
      kind: "workshop",
      nodeIds: ["home"],
      rule: {
        type: "project" as const,
        workSeconds: 6,
        inputs: {},
        completion: { kind: "place_change" as const, changeId: "build-workshop" },
      },
    };
    expect(
      villageMaterialsTarget(siteState([projectWorkshop]))
    ).toBe(3);

    const firstTrades = [
      produceSite("workshop"),
      produceSite("bakery"),
      produceSite("boathouse"),
    ];
    expect(
      villageSecondTierTradesUnlocked(siteState(firstTrades, 19))
    ).toBe(false);
    expect(
      villageSecondTierTradesUnlocked(siteState(firstTrades, 20))
    ).toBe(true);
    expect(
      villageTradeEligibility(siteState(firstTrades, 20), "milling")
    ).toEqual({ eligible: true, reason: null });
    expect(
      villageTradeEligibility(siteState(firstTrades, 19), "milling")
    ).toEqual({ eligible: false, reason: "trade_census_low" });
    expect(
      villageTradeEligibility(
        siteState(firstTrades.slice(0, 2), 20),
        "kilning"
      )
    ).toEqual({ eligible: false, reason: "trade_prerequisites_missing" });
  });

  it("credits offstage households materials up to the live target without adding figures", () => {
    const layout = (withWorkshop: boolean): VillageLayout => ({
      graph: { nodes: [{ id: "home" }], edges: [] },
      sites: [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["home"],
          rule: createStoreRule(),
        },
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(4),
        },
        ...(withWorkshop
          ? [
              {
                id: "workshop",
                kind: "workshop",
                nodeIds: ["home"],
                rule: createProduceRule({
                  workSeconds: 30,
                  inputs: {},
                  outputs: { materials: 1 },
                }),
              },
            ]
          : []),
      ],
    });
    const run = (
      withWorkshop: boolean,
      materials: number,
      steps: number
    ): VillageSimState => {
      const state = createVillageSimState({
        seed: 5,
        populationGrowth: true,
        layout: layout(withWorkshop),
        residents: [
          { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
        ],
        storeCargo: { food: 0, materials },
        config: { hungerPerSecond: 0, targetStock: { food: 0, materials: 0 } },
      });
      state.population!.census = 4;
      let current = state;
      for (let index = 0; index < steps; index += 1) {
        current = stepVillageSim(current);
      }
      return current;
    };

    const base = run(false, 0, 1000);
    expect(base.residents).toHaveLength(1);
    expect(base.stores[0]?.cargo.materials).toBe(1);
    expect(base.ledger.produced.materials).toBe(1);

    const atTarget = run(false, 3, 4000);
    expect(atTarget.stores[0]?.cargo.materials).toBe(3);
    expect(atTarget.ledger.produced.materials ?? 0).toBe(0);

    const raised = run(true, 3, 4000);
    expect(raised.residents).toHaveLength(1);
    expect(raised.stores[0]?.cargo.materials).toBe(6);
    expect(raised.ledger.produced.materials).toBe(3);
  });

  it("derives growth-aware labor pressure from housing, materials and selected projects", () => {
    const layout = (options: {
      capacity?: number;
      carpentry?: boolean;
      project?: boolean;
    }): VillageLayout => {
      const sites: VillageLayout["sites"][number][] = [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store"],
          rule: createStoreRule(),
        },
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(options.capacity ?? 4),
        },
      ];
      if (options.carpentry) {
        sites.push({
          id: "workshop",
          kind: "workshop",
          nodeIds: ["home"],
          rule: createProduceRule({
            workSeconds: 30,
            inputs: {},
            outputs: { materials: 1 },
          }),
        });
      }
      if (options.project) {
        sites.push({
          id: "crossing-project",
          kind: "crossing",
          nodeIds: ["store", "garden"],
          rule: createProjectRule({
            edgeId: "crossing",
            workSeconds: 1,
            inputs: { materials: 1 },
          }),
        });
      }
      return {
        graph: {
          nodes: [{ id: "home" }, { id: "store" }, { id: "garden" }],
          edges: [
            {
              id: "home-store",
              from: "home",
              to: "store",
              kind: "path",
              passable: true,
            },
            {
              id: "crossing",
              from: "store",
              to: "garden",
              kind: "path",
              passable: false,
            },
          ],
        },
        sites,
      };
    };
    const make = (
      options: Parameters<typeof layout>[0],
      growth: boolean,
      materials: number
    ): VillageSimState =>
      createVillageSimState({
        seed: 5,
        populationGrowth: growth,
        layout: layout(options),
        residents: [
          { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1 },
        ],
        storeCargo: { materials },
        config: {
          hungerPerSecond: 0,
          targetStock: { food: 0, materials: 0 },
        },
      });

    expect(villageSettlementLaborPressure(make({}, false, 0))).toBe(false);
    expect(villageSettlementLaborPressure(make({}, true, 3))).toBe(false);

    const crowded = make({ capacity: 3 }, true, 3);
    expect(villageSettlementLaborPressure(crowded)).toBe(true);

    const lookahead = make({ capacity: 4 }, true, 3);
    lookahead.population!.census = 2;
    expect(villageSettlementLaborPressure(lookahead)).toBe(true);

    expect(villageSettlementLaborPressure(make({}, true, 2))).toBe(true);

    expect(villageSettlementLaborPressure(make({ carpentry: true }, true, 3))).toBe(
      true
    );
    expect(
      villageSettlementLaborPressure(make({ carpentry: true }, true, 6))
    ).toBe(false);

    const project = make({ project: true }, true, 3);
    expect(villageSettlementLaborPressure(project)).toBe(false);
    project.projects["crossing-project"]!.selected = true;
    project.projects["crossing-project"]!.phase = "selected";
    expect(villageSettlementLaborPressure(project)).toBe(true);
    project.pendingCompletions.push({
      id: "completion:test",
      siteId: "crossing-project",
      causeEventId: "event:test",
      tick: project.tick,
      elapsedSeconds: project.elapsedSeconds,
      kind: "open_edge",
      edgeId: "crossing",
    });
    expect(villageSettlementLaborPressure(project)).toBe(false);
  });

  it("keeps pressure-idle residents at their current node instead of sending them home", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: [{ id: "home" }, { id: "lane" }],
        edges: [
          {
            id: "home-lane",
            from: "home",
            to: "lane",
            kind: "path",
            passable: true,
          },
        ],
      },
      sites: [
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["lane"],
          rule: createStoreRule(),
        },
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
      ],
    };
    const stepOnce = (growth: boolean): VillageSimState =>
      stepVillageSim(
        createVillageSimState({
          seed: 5,
          populationGrowth: growth,
          layout,
          residents: [
            { id: "r1", nodeId: "lane", homeNodeId: "home", capacity: 1 },
          ],
          storeCargo: { materials: 3 },
          config: {
            edgeTravelSeconds: 0.1,
            hungerPerSecond: 0,
            targetStock: { food: 0, materials: 0 },
          },
        })
      );

    const pressured = stepOnce(true);
    expect(pressured.residents[0]).toMatchObject({
      nodeId: "lane",
      travel: null,
      task: { kind: "idle", reason: "no_reachable_work" },
    });

    const unpressured = stepOnce(false);
    expect(unpressured.residents[0]).toMatchObject({
      nodeId: "lane",
      task: { kind: "idle", reason: "store_satisfied" },
    });
    expect(unpressured.residents[0]?.travel?.targetNodeId).toBe("home");
  });
});

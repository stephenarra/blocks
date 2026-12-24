import type { VillageLayout, VillageObservation } from "@blocks/core";
import { createProduceRule, createStoreRule } from "@blocks/core";
import { describe, expect, it } from "vitest";

import type { ResolvedVillageEnvironment } from "../environment";
import type { VillageOpportunityView } from "../sceneTypes";
import {
  collectVillageChannelCells,
  collectVillageChannelPlacements,
  collectVillageChannelWorks,
  describeVillageProjectMarker,
  filterVillageTrails,
} from "../scenePlan";
import {
  classifyVillageTrail,
  projectVillageView,
} from "../view";
import type { VillageWorldState } from "../world";

const EMPTY_LEDGER = {
  initialStored: {},
  produced: {},
  delivered: {},
  withdrawn: {},
  consumed: {},
  lost: {},
};

function baseObservation(overrides: {
  layout: VillageLayout;
  sites?: unknown[];
  projects?: unknown[];
  residents?: unknown[];
  landHistory?: unknown;
}): VillageObservation {
  const observation = {
    schemaVersion: 1,
    seed: 42,
    tick: 0,
    elapsedSeconds: 0,
    fixedStepSeconds: 0.02,
    graphVersion: 1,
    environmentRevision: 0,
    environmentFactors: {},
    pendingCompletions: [],
    graph: {
      nodes: overrides.layout.graph.nodes.map((node) => node.id),
      edges: overrides.layout.graph.edges,
    },
    sites: overrides.sites ?? [],
    projects: overrides.projects ?? [],
    community: {
      evidence: [],
      completedChanges: [],
      retiredSubjects: [],
      housingSustainedSeconds: 0,
      foodGapSustainedSeconds: 0,
    },
    stores: [],
    commitments: [],
    residents: overrides.residents ?? [],
    ledger: EMPTY_LEDGER,
    totals: {
      stored: {},
      carried: {},
      committed: {},
      available: {},
    },
    events: [],
    lastEventId: null,
    ...(overrides.landHistory !== undefined
      ? { landHistory: overrides.landHistory }
      : {}),
  };
  return observation as unknown as VillageObservation;
}

function minimalLayout(): VillageLayout {
  return {
    graph: {
      nodes: [
        { id: "cell:0,0" },
        { id: "cell:1,0" },
        { id: "cell:2,0" },
        { id: "cell:3,0" },
      ],
      edges: [
        {
          id: "edge:trail",
          from: "cell:0,0",
          to: "cell:1,0",
          kind: "path",
          passable: true,
        },
        {
          id: "edge:road",
          from: "cell:1,0",
          to: "cell:2,0",
          kind: "path",
          passable: true,
          travelMultiplier: 0.72,
        },
        {
          id: "edge:bridge",
          from: "cell:2,0",
          to: "cell:3,0",
          kind: "bridge",
          passable: true,
        },
      ],
    },
    sites: [
      {
        id: "garden:0,0",
        kind: "garden",
        nodeIds: ["cell:0,0"],
        rule: createProduceRule({ workSeconds: 4 }),
      },
      {
        id: "store:3,0",
        kind: "store",
        nodeIds: ["cell:3,0"],
        rule: createStoreRule(),
      },
    ],
  };
}

const NODE_CELLS = new Map([
  ["cell:0,0", { x: 0, z: 0 }],
  ["cell:1,0", { x: 1, z: 0 }],
  ["cell:2,0", { x: 2, z: 0 }],
  ["cell:3,0", { x: 3, z: 0 }],
]);

function projectWith(
  observation: VillageObservation,
  extra: Partial<Parameters<typeof projectVillageView>[0]> = {}
) {
  return projectVillageView({
    observation,
    layout: minimalLayout(),
    nodeCells: NODE_CELLS,
    siteCells: new Map([
      ["garden:0,0", { x: 0, z: 0 }],
      ["store:3,0", { x: 3, z: 0 }],
    ]),
    bridges: [],
    edgeTravelSeconds: 0.5,
    ...extra,
  });
}

function fakeEnvironment(
  overrides: Record<string, unknown> = {}
): ResolvedVillageEnvironment {
  return {
    revision: 1,
    fingerprint: "test",
    placements: [],
    structurePlacements: [],
    bridges: [],
    opportunities: [],
    placeChanges: [],
    layout: { graph: { nodes: [], edges: [] }, sites: [] },
    factors: {},
    errors: [],
    plan: { buildings: [], gardens: [], paths: [] },
    structures: [],
    blockedCells: [],
    input: { terrain: [] },
    ...overrides,
  } as unknown as ResolvedVillageEnvironment;
}

describe("village land history view projection", () => {
  it("classifies core wear levels with monotonic fade, tier and width", () => {
    const fresh = classifyVillageTrail(0);
    const faint = classifyVillageTrail(1);
    const worn = classifyVillageTrail(2);
    const dirt = classifyVillageTrail(3);
    const deep = classifyVillageTrail(4);
    expect(fresh).toMatchObject({ wear: 0, fade: 0, tier: "trampled" });
    expect(faint.fade).toBeGreaterThan(0);
    expect(worn.fade).toBeGreaterThan(faint.fade);
    expect(dirt.fade).toBeGreaterThanOrEqual(worn.fade);
    expect(faint.tier).toBe("trampled");
    expect(worn.tier).toBe("footpath");
    expect(dirt.tier).toBe("lane");
    expect(deep.tier).toBe("lane");
    expect(deep.width).toBeGreaterThan(faint.width);
    expect(classifyVillageTrail(99).wear).toBe(4);
    expect(classifyVillageTrail(Number.NaN)).toMatchObject({
      wear: 0,
      fade: 0,
    });
  });

  it("maps authoritative edge endpoints and drops bridge/road/water trails and unresolved fallow", () => {
    const layout = minimalLayout();
    const observation = baseObservation({
      layout,
      landHistory: {
        trails: [
          {
            edgeId: "edge:trail",
            from: "cell:0,0",
            to: "cell:1,0",
            wear: 3,
            passages: 7,
          },
          {
            edgeId: "edge:road",
            from: "cell:1,0",
            to: "cell:2,0",
            wear: 4,
            passages: 12,
          },
          {
            edgeId: "edge:bridge",
            from: "cell:2,0",
            to: "cell:3,0",
            wear: 2,
            passages: 5,
          },
          {
            edgeId: "edge:ghost",
            from: "cell:unknown",
            to: "cell:3,0",
            wear: 2,
            passages: 1,
          },
          {
            edgeId: "edge:trail",
            from: "cell:0,0",
            to: "cell:1,0",
            wear: 0,
            passages: 0,
          },
        ],
        fallowSiteIds: ["garden:0,0", "garden:missing", "garden:0,0"],
      },
    });
    const before = JSON.stringify(observation);
    const view = projectWith(observation);
    expect(JSON.stringify(observation)).toBe(before);
    expect(view.landHistory.trails).toHaveLength(1);
    expect(view.landHistory.trails[0]).toMatchObject({
      edgeId: "edge:trail",
      fromNodeId: "cell:0,0",
      toNodeId: "cell:1,0",
      from: { x: 0, z: 0 },
      to: { x: 1, z: 0 },
      wear: 3,
      passages: 7,
      tier: "lane",
    });
    expect(view.landHistory.trails[0]!.fade).toBeGreaterThan(0);
    expect(view.landHistory.fallowSiteIds).toEqual([
      "garden:0,0",
      "garden:missing",
    ]);
    expect(view.landHistory.fallow).toEqual([
      { siteId: "garden:0,0", cell: { x: 0, z: 0 } },
    ]);
  });

  it("baseline without land history projects empty trails and fallow lists", () => {
    const view = projectWith(baseObservation({ layout: minimalLayout() }));
    expect(view.landHistory).toEqual({
      trails: [],
      fallowSiteIds: [],
      fallow: [],
    });
  });

  it("drops projected trails over supplied road/water cells without mutating inputs", () => {
    const layout = minimalLayout();
    const observation = baseObservation({
      layout,
      landHistory: {
        trails: [
          {
            edgeId: "edge:trail",
            from: "cell:0,0",
            to: "cell:1,0",
            wear: 2,
            passages: 4,
          },
        ],
        fallowSiteIds: [],
      },
    });
    expect(
      projectWith(observation, {
        roadCells: [{ x: 0, z: 0 }],
      }).landHistory.trails
    ).toEqual([]);
    expect(
      projectWith(observation, {
        waterCells: [{ x: 0, z: 0 }],
      }).landHistory.trails
    ).toEqual([]);
    // Still present when not blocked.
    expect(projectWith(observation).landHistory.trails).toHaveLength(1);
  });
});

describe("village trail ground filtering", () => {
  const trail = {
    edgeId: "edge:trail",
    fromNodeId: "cell:0,0",
    toNodeId: "cell:1,0",
    from: { x: 0, z: 0 },
    to: { x: 1, z: 0 },
    wear: 2,
    wearNormalized: 0.5,
    passages: 4,
    tier: "footpath" as const,
    fade: 0.5,
    width: 0.8,
  };

  function stateWithTerrain(
    kinds: ReadonlyArray<ReadonlyArray<string>>
  ): VillageWorldState {
    const terrain = kinds.map((row) =>
      row.map((kind) => ({ kind, elevation: 0 }))
    );
    return {
      v: 1,
      seed: 42,
      size: kinds.length,
      terrain,
      heights: new Map(),
      trees: new Set(),
      version: 1,
    } as unknown as VillageWorldState;
  }

  it("suppresses wear over improved road placements and water/bridge terrain", () => {
    const state = stateWithTerrain([
      ["meadow", "meadow"],
      ["meadow", "meadow"],
    ]);
    const environment = fakeEnvironment({
      placements: [
        {
          kind: "road",
          id: "road:1,0",
          placementId: "road:1,0",
          cells: [{ x: 1, z: 0 }],
        },
      ],
    });
    expect(filterVillageTrails([trail], { environment, state })).toEqual([]);
    const waterState = stateWithTerrain([
      ["water", "water"],
      ["meadow", "meadow"],
    ]);
    expect(
      filterVillageTrails([trail], {
        environment: fakeEnvironment(),
        state: waterState,
      })
    ).toEqual([]);
    expect(
      filterVillageTrails([trail], {
        environment: fakeEnvironment(),
        state,
      })
    ).toEqual([trail]);
  });
});

describe("village irrigation channels and works", () => {
  it("resolves wet, dry and explicitly blocked channel placements", () => {
    const environment = fakeEnvironment({
      placements: [
        {
          kind: "channel",
          id: "channel:wet",
          cells: [
            { x: 1, z: 1 },
            { x: 2, z: 1 },
          ],
          sourceCell: { x: 0, z: 1 },
          wet: true,
        },
        {
          kind: "channel",
          id: "channel:dry",
          cells: [{ x: 3, z: 1 }],
          sourceCell: { x: 4, z: 1 },
          status: "blocked",
        },
        {
          kind: "channel",
          id: "channel:default-dry",
          cells: [{ x: 5, z: 1 }],
          sourceCell: { x: 6, z: 1 },
        },
      ],
      placeChanges: [],
    });
    const channels = collectVillageChannelPlacements(environment);
    expect(channels).toHaveLength(3);
    expect(channels.find((entry) => entry.placementId === "channel:wet")).toMatchObject({
      wet: true,
      blocked: false,
      waterState: "wet",
      cells: [
        { x: 1, z: 1 },
        { x: 2, z: 1 },
      ],
    });
    expect(channels.find((entry) => entry.placementId === "channel:wet")?.inletCell).toEqual({
      x: 0,
      z: 1,
    });
    expect(channels.find((entry) => entry.placementId === "channel:dry")).toMatchObject({
      wet: false,
      blocked: true,
      waterState: "dry",
    });
    expect(
      channels.find((entry) => entry.placementId === "channel:default-dry")
    ).toMatchObject({ wet: false, waterState: "dry" });

    const cells = collectVillageChannelCells(environment);
    expect(cells.filter((entry) => entry.wet)).toHaveLength(2);
    expect(cells.filter((entry) => !entry.wet)).toHaveLength(2);
  });

  it("shows excavated channel works only while a real project is active and clears on cancellation/completion", () => {
    const environment = fakeEnvironment({
      placeChanges: [
        {
          kind: "channel",
          purpose: "channel",
          siteId: "project:channel:5,5",
          cells: [
            { x: 5, z: 5 },
            { x: 5, z: 6 },
          ],
          cell: { x: 5, z: 5 },
        },
      ],
    });
    const baseOpportunity: VillageOpportunityView = {
      kind: "channel",
      siteId: "project:channel:5,5",
      placementId: "channel:5,6:4,5",
      edgeId: null,
      cell: { x: 5, z: 5 },
      cells: [
        { x: 5, z: 5 },
        { x: 5, z: 6 },
      ],
      markerCell: { x: 5, z: 5 },
      markerKind: "channel",
      label: "Irrigation channel",
      inputs: { materials: 1 },
      workSeconds: 10,
      demand: 0,
      demandThreshold: 2,
      selected: true,
      selectedEventId: "evt:select",
      progress: 0,
      active: false,
      workerIds: [],
      completed: false,
      phase: "selected",
    };

    // Baseline/proposed/supported: no excavated strip before real work starts.
    expect(
      collectVillageChannelWorks(environment, [
        { ...baseOpportunity, selected: false, phase: "supported" },
      ])
    ).toEqual([]);

    // Real project works -> dirt strip along authoritative channel cells.
    const active = collectVillageChannelWorks(environment, [
      { ...baseOpportunity, active: true, progress: 0.2, workerIds: ["resident-a"] },
    ]);
    expect(active).toEqual([
      {
        siteId: "project:channel:5,5",
        cells: [
          { x: 5, z: 5 },
          { x: 5, z: 6 },
        ],
        active: true,
        progress: 0.2,
        workerIds: ["resident-a"],
      },
    ]);

    // Core project state also establishes active work without a compiled view.
    const fromCore = collectVillageChannelWorks(environment, [], [
      {
        siteId: "project:channel:5,5",
        workerId: "resident-b",
        progressSeconds: 2,
        workSeconds: 10,
        completed: 0,
        phase: "selected",
      },
    ]);
    expect(fromCore[0]).toMatchObject({
      siteId: "project:channel:5,5",
      active: true,
      progress: 0.2,
      workerIds: ["resident-b"],
    });

    // Cancellation clears the dirt work cue even if a stale selected flag remains.
    expect(
      collectVillageChannelWorks(
        environment,
        [{ ...baseOpportunity, phase: "cancelled", selected: true }],
        [
          {
            siteId: "project:channel:5,5",
            workerId: null,
            progressSeconds: 0,
            completed: 0,
            phase: "cancelled",
          },
        ]
      )
    ).toEqual([]);

    // Completion clears the project cue; the finished channel placement owns
    // the later wet/dry ribbon instead.
    expect(
      collectVillageChannelWorks(
        environment,
        [{ ...baseOpportunity, completed: true, progress: 1, active: false }],
        [
          {
            siteId: "project:channel:5,5",
            workerId: null,
            progressSeconds: 10,
            workSeconds: 10,
            completed: 1,
            phase: "selected",
          },
        ]
      )
    ).toEqual([]);

    // Project marker records channel footprint cells and disappears on cancel.
    expect(describeVillageProjectMarker(baseOpportunity)).toMatchObject({
      siteId: "project:channel:5,5",
      cell: { x: 5, z: 5 },
      cells: [
        { x: 5, z: 5 },
        { x: 5, z: 6 },
      ],
      crossing: false,
    });
    expect(
      describeVillageProjectMarker({
        ...baseOpportunity,
        phase: "cancelled",
      })
    ).toBeNull();
  });
});

describe("village watering trip projection", () => {
  function residentBase(overrides: Record<string, unknown>) {
    return {
      id: "resident-fern",
      name: "Fern",
      homeNodeId: "cell:3,0",
      nodeId: "cell:0,0",
      capacity: 1,
      carried: {},
      carriedTotal: 0,
      hunger: 0,
      task: { kind: "idle", reason: "test" },
      travel: null,
      lastEventId: null,
      activity: "resting",
      occupancy: {
        purpose: "rest",
        nodeId: "cell:3,0",
        present: true,
        isHome: true,
      },
      ...overrides,
    };
  }

  const gardenSite = {
    id: "garden:0,0",
    kind: "garden",
    nodeIds: ["cell:0,0"],
    rule: createProduceRule({
      workSeconds: 4,
      water: { sourceNodeIds: ["cell:3,0"], irrigated: false },
    }),
    progressSeconds: 0,
    completed: 0,
    workerId: null,
    passable: null,
  };

  it("projects an explicit watering trip stoop at the water source and full pail on the return leg", () => {
    const layout = minimalLayout();
    const atSource = baseObservation({
      layout,
      sites: [gardenSite],
      residents: [
        residentBase({
          task: {
            kind: "work",
            siteId: "garden:0,0",
            workNodeId: "cell:0,0",
            phase: "to_water",
            inputStoreId: null,
            inputCommitmentIds: [],
            handoffPartnerId: null,
            handoffStoreId: null,
            waterSourceNodeId: "cell:3,0",
            waterLoad: 0,
            assignedEventId: "evt:a",
            workEventId: null,
          },
          nodeId: "cell:3,0",
          activity: "waiting",
          occupancy: {
            purpose: "work",
            nodeId: "cell:3,0",
            present: true,
            isHome: false,
          },
        }),
      ],
    });
    const atSourceView = projectWith(atSource).residents[0]!;
    expect(atSourceView).toMatchObject({
      watering: true,
      wateringSiteId: "garden:0,0",
      workSiteId: "garden:0,0",
      workAction: "water",
      carryingWater: false,
      waterLoad: 0,
      waterSourceNodeId: "cell:3,0",
      pailPose: "pour",
      gesture: "water",
    });

    const returning = baseObservation({
      layout,
      sites: [gardenSite],
      residents: [
        residentBase({
          task: {
            kind: "work",
            siteId: "garden:0,0",
            workNodeId: "cell:0,0",
            phase: "to_site",
            inputStoreId: null,
            inputCommitmentIds: [],
            handoffPartnerId: null,
            handoffStoreId: null,
            waterSourceNodeId: "cell:3,0",
            waterLoad: 1,
            assignedEventId: "evt:b",
            workEventId: null,
          },
          nodeId: "cell:2,0",
          travel: {
            targetNodeId: "cell:0,0",
            path: ["cell:1,0", "cell:0,0"],
            edgeIds: ["edge:road", "edge:trail"],
            legRemainingSeconds: 0.25,
            startedEventId: "evt:c",
          },
          activity: "transit",
          occupancy: {
            purpose: "work",
            nodeId: "cell:0,0",
            present: false,
            isHome: false,
          },
        }),
      ],
    });
    const returningView = projectWith(returning).residents[0]!;
    expect(returningView).toMatchObject({
      watering: true,
      wateringSiteId: "garden:0,0",
      workAction: "water",
      carryingWater: true,
      waterLoad: 1,
      waterSourceNodeId: "cell:3,0",
      pailPose: "carry",
      gesture: "none",
      moving: true,
    });
  });

  it("returns to ordinary plant work with no watering pail after the trip ends", () => {
    const layout = minimalLayout();
    const observation = baseObservation({
      layout,
      sites: [gardenSite],
      residents: [
        residentBase({
          task: {
            kind: "work",
            siteId: "garden:0,0",
            workNodeId: "cell:0,0",
            phase: "working",
            inputStoreId: null,
            inputCommitmentIds: [],
            handoffPartnerId: null,
            handoffStoreId: null,
            waterSourceNodeId: null,
            waterLoad: 0,
            assignedEventId: "evt:d",
            workEventId: "evt:e",
          },
          nodeId: "cell:0,0",
          activity: "working",
          occupancy: {
            purpose: "work",
            nodeId: "cell:0,0",
            present: true,
            isHome: false,
          },
        }),
      ],
    });
    const view = projectWith(observation).residents[0]!;
    expect(view).toMatchObject({
      watering: false,
      carryingWater: false,
      waterLoad: 0,
      pailPose: null,
      gesture: "plant",
      harvesting: true,
      workAction: "garden",
    });
  });

  it("flags harvesting work on produce sites and leaves other work unharvested", () => {
    const layout = minimalLayout();
    const site = (id: string, kind: string) => ({
      id,
      kind,
      nodeIds: ["cell:0,0"],
      rule: createProduceRule({ workSeconds: 4 }),
      progressSeconds: 1,
      completed: 0,
      workerId: "resident-fern",
      passable: null,
    });
    const workingResident = (siteId: string) =>
      residentBase({
        task: {
          kind: "work",
          siteId,
          workNodeId: "cell:0,0",
          phase: "working",
          inputStoreId: null,
          inputCommitmentIds: [],
          handoffPartnerId: null,
          handoffStoreId: null,
          waterSourceNodeId: null,
          waterLoad: 0,
          assignedEventId: "evt:d",
          workEventId: "evt:e",
        },
        nodeId: "cell:0,0",
        activity: "working",
        occupancy: {
          purpose: "work",
          nodeId: "cell:0,0",
          present: true,
          isHome: false,
        },
      });

    const cases: Array<{
      id: string;
      kind: string;
      harvesting: boolean;
      gesture: string;
    }> = [
      { id: "garden:0,0", kind: "garden", harvesting: true, gesture: "plant" },
      { id: "grove:0,0", kind: "grove", harvesting: true, gesture: "plant" },
      {
        id: "berry-grove:0,0",
        kind: "berry_grove",
        harvesting: true,
        gesture: "plant",
      },
      { id: "fishing:0,0", kind: "fishing", harvesting: true, gesture: "tug" },
      {
        id: "bridge:0,0",
        kind: "bridge",
        harvesting: false,
        gesture: "inspect",
      },
      {
        id: "workshop:0,0",
        kind: "workshop",
        harvesting: false,
        gesture: "inspect",
      },
    ];
    for (const entry of cases) {
      const observation = baseObservation({
        layout,
        sites: [site(entry.id, entry.kind)],
        residents: [workingResident(entry.id)],
      });
      expect(projectWith(observation).residents[0], entry.id).toMatchObject({
        activity: "working",
        workAction: entry.kind,
        harvesting: entry.harvesting,
        gesture: entry.gesture,
      });
    }

    // Waiting to start work is not harvesting yet.
    const waiting = projectWith(
      baseObservation({
        layout,
        sites: [site("garden:0,0", "garden")],
        residents: [
          residentBase({
            task: {
              kind: "work",
              siteId: "garden:0,0",
              workNodeId: "cell:0,0",
              phase: "to_site",
              inputStoreId: null,
              inputCommitmentIds: [],
              handoffPartnerId: null,
              handoffStoreId: null,
              waterSourceNodeId: null,
              waterLoad: 0,
              assignedEventId: "evt:f",
              workEventId: null,
            },
            nodeId: "cell:0,0",
            activity: "waiting",
            occupancy: {
              purpose: "work",
              nodeId: "cell:0,0",
              present: true,
              isHome: false,
            },
          }),
        ],
      })
    ).residents[0]!;
    expect(waiting.harvesting).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import {
  createHearthSiteDefinition,
  createHomeRule,
  createProduceRule,
  createVillageHarness,
  createVillageSimState,
  createStoreRule,
  findVillageRoute,
  observeVillageSim,
  villageRouteOptions,
  type VillageEmergenceFlags,
  type VillageLayout,
  type VillageResidentObservation,
  type VillageSiteDefinition,
  type VillageSimState,
} from "..";
import { baseConfig, runSteps, secondsToSteps } from "./helpers";
import {
  createVillageEmergenceBranchHarness,
  runVillageEmergencePair,
  villageProofSteps,
} from "../emergenceProofs";

function pathEdge(
  id: string,
  from: string,
  to: string,
  travelMultiplier?: number
) {
  return {
    id,
    from,
    to,
    kind: "path" as const,
    passable: true,
    ...(travelMultiplier !== undefined ? { travelMultiplier } : {}),
  };
}

function nodeList(ids: readonly string[]) {
  return ids.map((id) => ({ id }));
}

function produceSite(
  id: string,
  kind: string,
  nodeId: string,
  workSeconds: number
): VillageSiteDefinition {
  return {
    id,
    kind,
    nodeIds: [nodeId],
    rule: createProduceRule({
      workSeconds,
      inputs: {},
      outputs: { food: 1 },
    }),
  };
}

function sitePassages(state: VillageSimState, edgeId: string): number {
  return state.landHistory?.trails[edgeId]?.passages ?? 0;
}

function corridorShare(
  state: VillageSimState,
  corridorEdgeIds: readonly string[]
): number {
  const trails = state.landHistory?.trails ?? {};
  let total = 0;
  for (const trail of Object.values(trails)) total += trail.passages;
  if (total === 0) return 0;
  let corridor = 0;
  for (const edgeId of corridorEdgeIds) {
    corridor += trails[edgeId]?.passages ?? 0;
  }
  return corridor / total;
}

function topSkill(
  skills: Readonly<Record<string, number>>
): readonly [string, number] | null {
  const entries = Object.entries(skills).sort(
    (left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1)
  );
  return entries[0] ?? null;
}

function hasStartedWorkAtFarGarden(
  events: readonly { readonly kind: string; readonly siteId: string | null; readonly time: number }[],
  maxTimeSeconds: number,
  minTimeSeconds = -Infinity
): boolean {
  return events.some(
    (event) =>
      event.kind === "task_assigned" &&
      event.siteId === "far-garden" &&
      event.time <= maxTimeSeconds &&
      event.time >= minTimeSeconds
  );
}

describe("emergent village paired proofs", () => {
  it("desire-path cost converges traffic onto the worn corridor", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList([
          "home",
          "northMid",
          "southMid",
          "garden",
          "store-node",
        ]),
        edges: [
          pathEdge("north-a", "home", "northMid", 0.75),
          pathEdge("north-b", "northMid", "garden", 0.75),
          pathEdge("south-a", "home", "southMid", 0.74),
          pathEdge("south-b", "southMid", "garden", 0.74),
          pathEdge("home-store", "home", "store-node", 0.1),
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home", "northMid"],
          rule: createHomeRule(2),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        {
          ...produceSite("garden-site", "garden", "garden", 0.2),
          rule: createProduceRule({
            workSeconds: 0.2,
            inputs: {},
            outputs: { materials: 2 },
          }),
        },
      ],
    };
    const residents = [
      {
        id: "r1",
        nodeId: "northMid",
        homeNodeId: "northMid",
        capacity: 1,
        hunger: 0.9,
      },
      {
        id: "r2",
        nodeId: "home",
        homeNodeId: "home",
        capacity: 2,
        hunger: 0.1,
      },
    ];
    const measuredBase = {
      seed: 23,
      layout,
      landscape: true,
      residents,
      storeCargo: { food: 1000, materials: 0 },
    };
    const measuredConfig = baseConfig({
      edgeTravelSeconds: 0.1,
      handoffSeconds: 10,
      hungerPerSecond: 0,
      hungerSeekThreshold: 0.55,
      initialHunger: 0.2,
      targetStock: { food: 0, materials: 500 },
    });

    // Identical deterministic prelude wears the north-a corridor in both
    // branches before the measured route decisions; only the flag differs.
    const preludeState = createVillageSimState({
      ...measuredBase,
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        handoffSeconds: 10,
        hungerPerSecond: 1,
        hungerSeekThreshold: 0.55,
        initialHunger: 0.2,
        targetStock: { food: 0, materials: 0 },
      }),
    });
    const prelude = runSteps(preludeState, secondsToSteps(3));
    expect(sitePassages(prelude, "north-a")).toBeGreaterThanOrEqual(6);
    expect(prelude.landHistory).toBeDefined();

    const makeBranch = (desirePathCost: boolean) => {
      const state = createVillageSimState({
        ...measuredBase,
        config: {
          ...measuredConfig,
          emergence: { desirePathCost },
        },
      });
      state.landHistory = prelude.landHistory;
      const harness = createVillageHarness({ state });
      const steps = villageProofSteps(10);
      for (let index = 0; index < steps; index += 1) harness.step();
      return { harness, state: harness.getState(), steps };
    };
    const control = makeBranch(false);
    const treatment = makeBranch(true);

    const northCorridor = ["north-a", "north-b"];
    expect(sitePassages(control.state, "north-b")).toBe(0);
    expect(sitePassages(treatment.state, "north-b")).toBeGreaterThan(0);
    expect(
      sitePassages(treatment.state, "north-a")
    ).toBeGreaterThan(sitePassages(control.state, "north-a"));
    expect(corridorShare(treatment.state, northCorridor)).toBeGreaterThan(
      corridorShare(control.state, northCorridor)
    );

    const controlRoute = findVillageRoute(
      control.state.graph,
      "home",
      "garden",
      villageRouteOptions(control.state)
    );
    const treatmentRoute = findVillageRoute(
      treatment.state.graph,
      "home",
      "garden",
      villageRouteOptions(treatment.state)
    );
    expect(controlRoute?.edgeIds).toEqual(["south-a", "south-b"]);
    expect(treatmentRoute?.edgeIds).toEqual(["north-a", "north-b"]);
    expect(villageRouteOptions(control.state)).toBeUndefined();
    expect(
      villageRouteOptions(treatment.state)?.edgeMultipliers["north-a"]
    ).toBeLessThan(1);
  });

  it("natural specialization diverges skills toward each resident's most completed site", () => {
    const workSeconds = 0.25;
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "store-node", "garden-node", "fishery-node"]),
        edges: [
          pathEdge("home-store", "home", "store-node", 0.5),
          pathEdge("home-garden", "home", "garden-node", 0.5),
          pathEdge("home-fishery", "home", "fishery-node", 0.5),
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(2),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        {
          ...produceSite("garden-site", "garden", "garden-node", workSeconds),
          advertisements: [
            {
              id: "garden-site:work",
              siteId: "garden-site",
              nodeIds: ["garden-node"],
              actionKind: "work",
              driveEffects: { hunger: -0.4, curiosity: -0.1 },
              skillId: "farming",
              skillXp: 1,
              durationSeconds: workSeconds,
              inputs: {},
              outputs: { food: 1 },
              maxConcurrentUsers: 1,
            },
          ],
        },
        {
          ...produceSite("fishery-site", "fishery", "fishery-node", workSeconds),
          advertisements: [
            {
              id: "fishery-site:work",
              siteId: "fishery-site",
              nodeIds: ["fishery-node"],
              actionKind: "work",
              driveEffects: { hunger: -0.4, curiosity: -0.1 },
              skillId: "fishing",
              skillXp: 1,
              durationSeconds: workSeconds,
              inputs: {},
              outputs: { food: 1 },
              maxConcurrentUsers: 1,
            },
          ],
        },
      ],
    };

    const sharedFlags: Partial<VillageEmergenceFlags> = {
      utilityAi: true,
      smartObjects: true,
    };
    const pair = runVillageEmergencePair({
      base: {
        seed: 31,
        layout,
        residents: [
          { id: "r1", nodeId: "home", homeNodeId: "home", capacity: 1, hunger: 0.2 },
          { id: "r2", nodeId: "home", homeNodeId: "home", capacity: 1, hunger: 0.2 },
        ],
        storeCargo: { food: 0 },
      },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        handoffSeconds: 10,
        hungerPerSecond: 0,
        initialHunger: 0.2,
        targetStock: { food: 2000 },
      }),
      pacing: { skillAffinityWeight: 0.5, skillXpRate: 1 },
      control: { emergence: { ...sharedFlags, skills: false } },
      treatment: { emergence: { ...sharedFlags, skills: true } },
      durationSeconds: 60,
    });

    const controlObservation = observeVillageSim(pair.control.state);
    const treatmentObservation = observeVillageSim(pair.treatment.state);
    expect(
      controlObservation.residents.every((resident) => resident.skills === undefined)
    ).toBe(true);
    expect(
      controlObservation.residents.every((resident) => resident.drives !== undefined)
    ).toBe(true);

    const treatmentResidents = treatmentObservation.residents;
    expect(treatmentResidents).toHaveLength(2);
    const completedByResident = new Map<string, Map<string, number>>();
    for (const event of pair.treatment.harness.getEvents()) {
      if (event.kind !== "work_completed" || event.actorId === null) continue;
      const bySite =
        completedByResident.get(event.actorId) ?? new Map<string, number>();
      const siteId = event.siteId ?? "unknown";
      bySite.set(siteId, (bySite.get(siteId) ?? 0) + 1);
      completedByResident.set(event.actorId, bySite);
    }

    const controlTopSkillCount = observeVillageSim(pair.control.state).residents
      .map((resident) => topSkill(resident.skills ?? {}))
      .filter((entry): entry is readonly [string, number] => entry !== null)
      .length;
    const treatmentTopSkills = treatmentResidents
      .map((resident) => topSkill(resident.skills ?? {}))
      .filter((entry): entry is readonly [string, number] => entry !== null);
    expect(treatmentTopSkills).toHaveLength(2);
    const treatmentDistinctTopSkills = new Set(
      treatmentTopSkills.map(([skillId]) => skillId)
    ).size;
    expect(controlTopSkillCount).toBe(0);
    expect(treatmentDistinctTopSkills).toBeGreaterThan(controlTopSkillCount);
    expect(treatmentDistinctTopSkills).toBe(2);

    const siteSkillId: Readonly<Record<string, string>> = {
      "garden-site": "farming",
      "fishery-site": "fishing",
    };
    let strictlySpecializedResidents = 0;
    for (const resident of treatmentResidents) {
      const skills = resident.skills ?? {};
      const bySite = completedByResident.get(resident.id);
      expect(bySite).toBeDefined();
      const mostCompletedSite = [...(bySite ?? new Map<string, number>()).entries()].sort(
        (left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1)
      )[0]?.[0];
      expect(mostCompletedSite).toBeDefined();
      const primarySkillId = siteSkillId[mostCompletedSite!]!;
      const otherSkillId = primarySkillId === "farming" ? "fishing" : "farming";
      if (
        (skills[primarySkillId] ?? 0) > 0 &&
        (skills[primarySkillId] ?? 0) > (skills[otherSkillId] ?? 0)
      ) {
        strictlySpecializedResidents += 1;
      }
    }
    expect(strictlySpecializedResidents).toBeGreaterThanOrEqual(1);
  });

  it("local memory filters a distant unseen food site until travel and sight discover it", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "store-node", "mid", "far-node"]),
        edges: [
          pathEdge("home-store", "home", "store-node", 0.5),
          pathEdge("home-mid", "home", "mid", 0.5),
          pathEdge("mid-far", "mid", "far-node", 0.5),
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        produceSite("far-garden", "garden", "far-node", 1),
      ],
    };

    const pair = runVillageEmergencePair({
      base: {
        seed: 41,
        layout,
        residents: [
          {
            id: "r1",
            nodeId: "home",
            homeNodeId: "home",
            capacity: 1,
            hunger: 0.9,
          },
        ],
        storeCargo: { food: 0 },
      },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        handoffSeconds: 10,
        hungerPerSecond: 0,
        initialHunger: 0.9,
        hungerSeekThreshold: 0.55,
        targetStock: { food: 5 },
      }),
      pacing: { sightHops: 1 },
      control: { emergence: { utilityAi: true, localMemory: false } },
      treatment: { emergence: { utilityAi: true, localMemory: true } },
      durationSeconds: 5,
    });

    const earlyWindowSeconds = 0.4;
    const controlEvents = pair.control.harness.getEvents();
    const treatmentEvents = pair.treatment.harness.getEvents();
    expect(pair.control.state.residents[0]?.memory).toBeUndefined();
    expect(
      hasStartedWorkAtFarGarden(controlEvents, earlyWindowSeconds)
    ).toBe(true);
    expect(
      hasStartedWorkAtFarGarden(treatmentEvents, earlyWindowSeconds)
    ).toBe(false);
    expect(
      hasStartedWorkAtFarGarden(
        treatmentEvents,
        Number.POSITIVE_INFINITY,
        earlyWindowSeconds
      )
    ).toBe(true);

    const treatmentMemory = pair.treatment.state.residents[0]?.memory;
    expect(treatmentMemory).toBeDefined();
    expect(treatmentMemory!.knownSites["far-garden"]).toBeDefined();
    expect(treatmentMemory!.knownSites["far-garden"]?.provenance).toBe(
      "direct_sight"
    );
  });

  it("hearth warmth field draws a resident to warm or stand at the hearth during night", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "hop-1", "hop-2", "hearth-node"]),
        edges: [
          pathEdge("home-hop-1", "home", "hop-1", 0.5),
          pathEdge("hop-1-hop-2", "hop-1", "hop-2", 0.5),
          pathEdge("hop-2-hearth", "hop-2", "hearth-node", 0.5),
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(1),
        },
        createHearthSiteDefinition({
          id: "hearth",
          nodeIds: ["hearth-node"],
          label: "Shared Hearth",
        }),
      ],
    };
    const shared = {
      base: {
        seed: 53,
        layout,
        residents: [
          {
            id: "r1",
            nodeId: "home",
            homeNodeId: "home",
            capacity: 1,
            hunger: 0.2,
          },
        ],
        storeCargo: { food: 0 },
      },
      config: baseConfig({
        edgeTravelSeconds: 0.1,
        hungerPerSecond: 0,
        initialHunger: 0.2,
        targetStock: { food: 0 },
      }),
      pacing: {
        diurnalCycleSeconds: 4,
        noveltyDecaySeconds: 20,
      },
    };

    const control = createVillageEmergenceBranchHarness(shared, {
      emergence: {
        utilityAi: true,
        smartObjects: true,
        influenceFields: false,
      },
    });
    const treatment = createVillageEmergenceBranchHarness(shared, {
      emergence: {
        utilityAi: true,
        smartObjects: true,
        influenceFields: true,
      },
    });

    const steps = villageProofSteps(8);
    let treatmentNightAtHearth = false;
    let treatmentNightWarmChoice = false;
    let treatmentNightFieldModifier = 0;
    let controlNightFieldModifier = 0;

    for (let step = 0; step < steps; step += 1) {
      control.step();
      treatment.step();
      const controlState = control.getState();
      const treatmentState = treatment.getState();
      const cycleSeconds = 4;
      const phase =
        ((treatmentState.elapsedSeconds % cycleSeconds) + cycleSeconds) %
        cycleSeconds /
        cycleSeconds;
      if (phase < 0.5) continue;

      const treatmentResident = observeVillageSim(treatmentState).residents[0];
      const controlResident = observeVillageSim(controlState).residents[0];
      if (!treatmentResident || !controlResident) continue;
      if (treatmentResident.nodeId === "hearth-node") {
        treatmentNightAtHearth = true;
      }
      if (
        treatmentResident.task.kind === "idle" &&
        (treatmentResident.task.reason === "warming" ||
          treatmentResident.task.reason === "socializing")
      ) {
        treatmentNightWarmChoice = true;
      }
      const treatmentChosen =
        treatmentResident.lastDecisionTrace?.chosenAdvertisementId ?? null;
      if (
        treatmentChosen === "hearth:warm" ||
        treatmentChosen === "hearth:socialize"
      ) {
        treatmentNightWarmChoice = true;
      }
      const treatmentWarmCandidate =
        treatmentResident.lastDecisionTrace?.candidates.find(
          (candidate) => candidate.advertisementId === "hearth:warm"
        );
      if (treatmentWarmCandidate) {
        treatmentNightFieldModifier = Math.max(
          treatmentNightFieldModifier,
          treatmentWarmCandidate.fieldModifier
        );
      }
      const controlWarmCandidate =
        controlResident.lastDecisionTrace?.candidates.find(
          (candidate) => candidate.advertisementId === "hearth:warm"
        );
      if (controlWarmCandidate) {
        controlNightFieldModifier = Math.max(
          controlNightFieldModifier,
          controlWarmCandidate.fieldModifier
        );
      }
    }

    expect(treatmentNightAtHearth || treatmentNightWarmChoice).toBe(true);
    expect(treatmentNightFieldModifier).toBeGreaterThan(0);
    expect(treatmentNightFieldModifier).toBeGreaterThan(controlNightFieldModifier);
  });

  it("omitted emergence flags match explicit all-off flags over a short legacy run", () => {
    const layout: VillageLayout = {
      graph: {
        nodes: nodeList(["home", "store-node", "garden-node"]),
        edges: [
          pathEdge("home-store", "home", "store-node"),
          pathEdge("home-garden", "home", "garden-node"),
        ],
      },
      sites: [
        {
          id: "home-site",
          kind: "home",
          nodeIds: ["home"],
          rule: createHomeRule(2),
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: ["store-node"],
          rule: createStoreRule(),
        },
        produceSite("garden-site", "garden", "garden-node", 0.2),
      ],
    };
    const baseOptions = {
      seed: 61,
      layout,
      residents: [
        {
          id: "r1",
          nodeId: "home",
          homeNodeId: "home",
          capacity: 1,
          hunger: 0.2,
        },
      ],
      storeCargo: { food: 0 },
    };
    const sharedConfig = baseConfig({
      edgeTravelSeconds: 0.1,
      hungerPerSecond: 0.2,
      initialHunger: 0.2,
      targetStock: { food: 4 },
    });
    const omitted = createVillageSimState({
      ...baseOptions,
      config: sharedConfig,
    });
    const explicitOff = createVillageSimState({
      ...baseOptions,
      config: {
        ...sharedConfig,
        emergence: {
          smartObjects: false,
          utilityAi: false,
          desirePathCost: false,
          influenceFields: false,
          skills: false,
          localMemory: false,
          microReactions: false,
        },
      },
    });

    const steps = secondsToSteps(3);
    const omittedEnd = runSteps(omitted, steps);
    const explicitOffEnd = runSteps(explicitOff, steps);
    const signature = (state: VillageSimState) => {
      const observation = observeVillageSim(state);
      return JSON.stringify({
        residents: observation.residents.map(
          (resident: VillageResidentObservation) => ({
            id: resident.id,
            nodeId: resident.nodeId,
            task: resident.task,
            hunger: resident.hunger,
            travel: resident.travel,
            carried: resident.carried,
          })
        ),
        ledger: observation.ledger,
        totals: observation.totals,
      });
    };
    expect(signature(explicitOffEnd)).toBe(signature(omittedEnd));
    expect(omittedEnd.ledger.produced.food ?? 0).toBeGreaterThan(0);
    expect(
      omittedEnd.events.some(
        (event) => event.kind === "work_completed"
      )
    ).toBe(true);
  });
});

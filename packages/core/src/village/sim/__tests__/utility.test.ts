import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createDefaultDrives } from "../smartObjects";
import type { VillageAdvertisement, VillageDrives } from "../types";
import {
  chooseVillageUtilityAction,
  scoreVillageAdvertisement,
  villageDeterministicJitter,
  villageSkillAffinity,
  type VillageUtilityCandidateInput,
  type VillageUtilityDecisionInput,
} from "../utility";

function drivesWith(
  overrides: Partial<Record<keyof VillageDrives, number>>
): VillageDrives {
  return { ...createDefaultDrives(), ...overrides };
}

function advertisement(
  input: Pick<
    VillageAdvertisement,
    "id" | "siteId" | "actionKind" | "driveEffects"
  > &
    Partial<VillageAdvertisement>
): VillageAdvertisement {
  return {
    nodeIds: [`node-${input.id}`],
    durationSeconds: 1,
    maxConcurrentUsers: 2,
    ...input,
  };
}

function candidate(
  ad: VillageAdvertisement,
  overrides: Partial<Omit<VillageUtilityCandidateInput, "advertisement">> = {}
): VillageUtilityCandidateInput {
  return {
    advertisement: ad,
    travelCost: 1,
    reachable: true,
    fieldWarmth: 0,
    fieldSafety: 0,
    fieldCrowding: 0,
    fieldNovelty: 0,
    currentUsers: 0,
    ...overrides,
  };
}

function decisionInput(
  overrides: Partial<VillageUtilityDecisionInput> = {}
): VillageUtilityDecisionInput {
  return {
    residentId: "resident-1",
    tick: 10,
    atSeconds: 0.2,
    seed: 42,
    drives: createDefaultDrives(),
    skills: {},
    skillsEnabled: true,
    skillAffinityWeight: 0.5,
    candidates: [],
    exploreNodeId: null,
    exploreTravelCost: 0,
    exploreNovelty: 0,
    ...overrides,
  };
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  for (const key of Object.keys(value)) {
    deepFreeze((value as unknown as Record<string, unknown>)[key]);
  }
  return Object.freeze(value);
}

describe("village utility AI scoring", () => {
  it("hungry resident prefers eat and work food advertisements over rest", () => {
    const eat = advertisement({
      id: "store:eat",
      siteId: "store",
      actionKind: "eat",
      driveEffects: { hunger: -0.85 },
    });
    const work = advertisement({
      id: "grove:work",
      siteId: "grove",
      actionKind: "work",
      driveEffects: { hunger: -0.5, curiosity: -0.1 },
      skillId: "foraging",
    });
    const rest = advertisement({
      id: "home:rest",
      siteId: "home",
      actionKind: "rest",
      driveEffects: { energy: -0.85, safety: -0.2 },
    });
    const result = chooseVillageUtilityAction(
      decisionInput({
        drives: drivesWith({
          hunger: 0.95,
          energy: 0.1,
          warmth: 0.1,
          social: 0.1,
          curiosity: 0.1,
          safety: 0.1,
        }),
        candidates: [candidate(rest), candidate(work), candidate(eat)],
      })
    );
    expect(result.intent.kind).toBe("advertisement");
    expect(result.intent.advertisementId).toBe("store:eat");
    expect(result.intent.actionKind).toBe("eat");
    expect(result.trace.candidates.map((entry) => entry.advertisementId)).toEqual([
      "store:eat",
      "grove:work",
      "home:rest",
    ]);
    expect(result.trace.candidates[0]!.driveScore).toBeGreaterThan(
      result.trace.candidates[2]!.driveScore
    );
  });

  it("cold resident prefers hearth warm advertisement when warmth drive is high", () => {
    const warm = advertisement({
      id: "hearth:warm",
      siteId: "hearth",
      nodeIds: ["hearth-node"],
      actionKind: "warm",
      driveEffects: { warmth: -0.85, social: -0.45, energy: -0.2 },
    });
    const rest = advertisement({
      id: "home:rest",
      siteId: "home",
      nodeIds: ["home-node"],
      actionKind: "rest",
      driveEffects: { energy: -0.85, safety: -0.2 },
    });
    const input = decisionInput({
      drives: drivesWith({
        hunger: 0.2,
        energy: 0.25,
        warmth: 0.95,
        social: 0.3,
        curiosity: 0.2,
        safety: 0.2,
      }),
      candidates: [
        candidate(rest),
        candidate(warm, {
          fieldWarmth: 0.8,
          fieldSafety: 0.4,
          currentUsers: 1,
        }),
      ],
    });
    const result = chooseVillageUtilityAction(input);
    expect(result.intent.advertisementId).toBe("hearth:warm");
    expect(result.intent.actionKind).toBe("warm");
    expect(result.intent.targetNodeId).toBe("hearth-node");
    const warmTrace = result.trace.candidates.find(
      (entry) => entry.advertisementId === "hearth:warm"
    )!;
    expect(warmTrace.driveScore).toBeGreaterThan(0.8);
    expect(warmTrace.fieldModifier).toBeGreaterThan(0);
    const withoutField = scoreVillageAdvertisement(
      candidate(warm, { currentUsers: 1 }),
      input
    );
    expect(warmTrace.fieldModifier).toBeGreaterThan(
      withoutField.fieldModifier
    );
  });

  it("penalizes crowded rest, warm and socialize advertisements", () => {
    const warm = advertisement({
      id: "hearth:warm",
      siteId: "hearth",
      actionKind: "warm",
      driveEffects: { warmth: -0.8 },
    });
    const context = decisionInput({ drives: drivesWith({ warmth: 0.8 }) });
    const sparse = scoreVillageAdvertisement(
      candidate(warm, { fieldCrowding: 0 }),
      context
    );
    const crowded = scoreVillageAdvertisement(
      candidate(warm, { fieldCrowding: 1 }),
      context
    );
    expect(crowded.fieldModifier).toBeLessThan(sparse.fieldModifier);
    expect(sparse.totalScore - crowded.totalScore).toBeCloseTo(0.08, 10);
  });

  it("skill affinity makes a practiced forager prefer foraging over an unskilled peer", () => {
    const forage = advertisement({
      id: "grove:forage",
      siteId: "grove",
      actionKind: "work",
      driveEffects: { hunger: -0.6, curiosity: -0.1 },
      skillId: "foraging",
    });
    const garden = advertisement({
      id: "garden:work",
      siteId: "garden",
      actionKind: "work",
      driveEffects: { hunger: -0.6, curiosity: -0.1 },
      skillId: "gardening",
    });
    const shared = {
      drives: drivesWith({ hunger: 0.8, curiosity: 0.3 }),
      skillsEnabled: true,
      skillAffinityWeight: 0.5,
      candidates: [candidate(forage), candidate(garden)],
    };
    const practiced = chooseVillageUtilityAction(
      decisionInput({
        ...shared,
        residentId: "resident-practiced",
        skills: { foraging: 6 },
      })
    );
    const novice = chooseVillageUtilityAction(
      decisionInput({
        ...shared,
        residentId: "resident-novice",
        skills: {},
      })
    );
    expect(practiced.intent.advertisementId).toBe("grove:forage");
    const practicedForage = practiced.trace.candidates.find(
      (entry) => entry.advertisementId === "grove:forage"
    )!;
    const noviceForage = novice.trace.candidates.find(
      (entry) => entry.advertisementId === "grove:forage"
    )!;
    expect(practicedForage.skillBonus).toBeCloseTo(
      0.5 * villageSkillAffinity(6),
      10
    );
    expect(noviceForage.skillBonus).toBe(0);
    expect(practicedForage.totalScore).toBeGreaterThan(noviceForage.totalScore);

    const disabled = scoreVillageAdvertisement(
      candidate(forage),
      decisionInput({
        residentId: "resident-practiced",
        drives: shared.drives,
        skills: { foraging: 6 },
        skillsEnabled: false,
        skillAffinityWeight: 0.5,
      })
    );
    expect(disabled.skillBonus).toBe(0);
  });

  it("lets a settlement duty bonus outrank an otherwise similar personal chore", () => {
    const grove = advertisement({
      id: "grove:work",
      siteId: "grove",
      actionKind: "work",
      driveEffects: { hunger: -0.4, curiosity: -0.1 },
    });
    const garden = advertisement({
      id: "garden:work",
      siteId: "garden",
      actionKind: "work",
      driveEffects: { hunger: -0.4, curiosity: -0.1 },
    });
    const result = chooseVillageUtilityAction(
      decisionInput({
        drives: drivesWith({ hunger: 0.25, curiosity: 0.2 }),
        candidates: [
          candidate(grove),
          candidate(garden, { dutyBonus: 0.5 }),
        ],
      })
    );
    expect(result.intent.advertisementId).toBe("garden:work");
    const gardenTrace = result.trace.candidates.find(
      (entry) => entry.advertisementId === "garden:work"
    )!;
    const groveTrace = scoreVillageAdvertisement(
      candidate(grove),
      decisionInput({ drives: drivesWith({ hunger: 0.25, curiosity: 0.2 }) })
    );
    expect(gardenTrace.totalScore).toBeGreaterThan(groveTrace.totalScore);
  });

  it("keeps distant civic food work viable against a nearby material chore", () => {
    const grove = advertisement({
      id: "grove:work",
      siteId: "grove",
      actionKind: "work",
      driveEffects: { hunger: -0.4 },
    });
    const fishing = advertisement({
      id: "fishing:work",
      siteId: "fishing",
      actionKind: "work",
      driveEffects: { hunger: -0.4 },
    });
    const result = chooseVillageUtilityAction(
      decisionInput({
        drives: drivesWith({ hunger: 0.25 }),
        candidates: [
          candidate(grove, { travelCost: 1, dutyBonus: 0.26 }),
          candidate(fishing, { travelCost: 10, dutyBonus: 0.52 }),
        ],
      })
    );
    expect(result.intent.advertisementId).toBe("fishing:work");
  });

  it("excludes unreachable and over-capacity advertisements", () => {
    const unreachable = advertisement({
      id: "dock:eat",
      siteId: "dock",
      actionKind: "eat",
      driveEffects: { hunger: -0.95 },
    });
    const full = advertisement({
      id: "hearth:warm",
      siteId: "hearth",
      actionKind: "warm",
      driveEffects: { hunger: -0.95 },
      maxConcurrentUsers: 1,
    });
    const modest = advertisement({
      id: "grove:work",
      siteId: "grove",
      actionKind: "work",
      driveEffects: { hunger: -0.3 },
    });
    const drives = drivesWith({ hunger: 0.9 });
    const result = chooseVillageUtilityAction(
      decisionInput({
        drives,
        candidates: [
          candidate(unreachable, { reachable: false, travelCost: Infinity }),
          candidate(full, { currentUsers: 1 }),
          candidate(modest),
        ],
      })
    );
    expect(result.intent.advertisementId).toBe("grove:work");
    expect(result.trace.candidates.map((entry) => entry.advertisementId)).toEqual(
      ["grove:work"]
    );

    const noneResult = chooseVillageUtilityAction(
      decisionInput({
        drives,
        candidates: [
          candidate(unreachable, { reachable: false, travelCost: Infinity }),
          candidate(full, { currentUsers: 1 }),
        ],
      })
    );
    expect(noneResult.intent).toEqual({
      kind: "none",
      advertisementId: null,
      siteId: null,
      actionKind: null,
      targetNodeId: null,
    });
    expect(noneResult.trace.chosenAdvertisementId).toBeNull();
    expect(noneResult.trace.candidates).toEqual([]);
  });

  it("keeps at most three candidates in the trace and records the chosen advertisement", () => {
    const ads = [0.9, 0.7, 0.5, 0.3, 0.1].map((relief, index) =>
      advertisement({
        id: `site-${index}`,
        siteId: `site-${index}`,
        actionKind: "work",
        driveEffects: { hunger: -relief },
      })
    );
    const result = chooseVillageUtilityAction(
      decisionInput({
        tick: 3,
        atSeconds: 0.06,
        drives: drivesWith({ hunger: 1 }),
        candidates: ads.map((ad) => candidate(ad, { travelCost: 2 })),
      })
    );
    expect(result.trace.candidates).toHaveLength(3);
    expect(result.trace.chosenAdvertisementId).toBe(
      result.intent.advertisementId
    );
    expect(result.trace.chosenAdvertisementId).toBe("site-0");
    expect(result.trace.candidates[0]!.advertisementId).toBe("site-0");
    expect(result.trace.residentId).toBe("resident-1");
    expect(result.trace.tick).toBe(3);
    expect(result.trace.atSeconds).toBe(0.06);
    const scores = result.trace.candidates.map((entry) => entry.totalScore);
    expect(scores[0]).toBeGreaterThan(scores[1]!);
    expect(scores[1]).toBeGreaterThan(scores[2]!);
  });

  it("chooses exploration when curiosity and frontier novelty outweigh low site scores", () => {
    const rest = advertisement({
      id: "home:rest",
      siteId: "home",
      actionKind: "rest",
      driveEffects: { energy: -0.05 },
    });
    const result = chooseVillageUtilityAction(
      decisionInput({
        drives: drivesWith({
          hunger: 0.1,
          energy: 0.1,
          warmth: 0.1,
          social: 0.1,
          curiosity: 0.95,
          safety: 0.1,
        }),
        candidates: [candidate(rest, { travelCost: 2 })],
        exploreNodeId: "frontier-node",
        exploreTravelCost: 1,
        exploreNovelty: 0.6,
      })
    );
    expect(result.intent).toEqual({
      kind: "explore",
      advertisementId: null,
      siteId: null,
      actionKind: "explore",
      targetNodeId: "frontier-node",
    });
    expect(result.trace.chosenAdvertisementId).toBeNull();
    expect(result.trace.candidates[0]!.advertisementId).toBe("home:rest");

    const idle = chooseVillageUtilityAction(
      decisionInput({
        drives: drivesWith({ energy: 0.1, curiosity: 0 }),
        candidates: [],
        exploreNodeId: "frontier-node",
        exploreTravelCost: 1,
        exploreNovelty: 0.6,
      })
    );
    expect(idle.intent.kind).toBe("none");
  });
});

describe("village utility deterministic helpers", () => {
  it("produces stable deterministic jitter that differs by resident", () => {
    const first = villageDeterministicJitter(42, "resident-a", 7, "store:eat");
    const second = villageDeterministicJitter(42, "resident-a", 7, "store:eat");
    expect(second).toBe(first);
    expect(first).toBeGreaterThanOrEqual(-0.03);
    expect(first).toBeLessThanOrEqual(0.03);
    const other = villageDeterministicJitter(42, "resident-b", 7, "store:eat");
    expect(other).not.toBe(first);
    expect(other).toBeGreaterThanOrEqual(-0.03);
    expect(other).toBeLessThanOrEqual(0.03);
    const otherTick = villageDeterministicJitter(
      42,
      "resident-a",
      8,
      "store:eat"
    );
    expect(otherTick).not.toBe(first);
    const otherId = villageDeterministicJitter(
      42,
      "resident-a",
      7,
      "store:work"
    );
    expect(otherId).not.toBe(first);
  });

  it("computes bounded exponential skill affinity", () => {
    expect(villageSkillAffinity(0)).toBe(0);
    expect(villageSkillAffinity(-3)).toBe(0);
    expect(villageSkillAffinity(Number.NaN)).toBe(0);
    expect(villageSkillAffinity(1)).toBeCloseTo(1 - Math.exp(-0.7), 10);
    expect(villageSkillAffinity(2, 1)).toBeCloseTo(1 - Math.exp(-2), 10);
    expect(villageSkillAffinity(100)).toBeLessThanOrEqual(1);
    expect(villageSkillAffinity(100)).toBeGreaterThan(0.99);
  });

  it("does not mutate inputs and does not use Math.random", () => {
    const source = readFileSync(new URL("../utility.ts", import.meta.url), "utf8");
    expect(source).not.toContain("Math.random");

    const input = deepFreeze(
      decisionInput({
        drives: drivesWith({ hunger: 0.9, curiosity: 0.5 }),
        skills: { foraging: 2 },
        candidates: [
          candidate(
            advertisement({
              id: "grove:forage",
              siteId: "grove",
              actionKind: "work",
              driveEffects: { hunger: -0.5, curiosity: -0.2 },
              skillId: "foraging",
            })
          ),
          candidate(
            advertisement({
              id: "store:eat",
              siteId: "store",
              actionKind: "eat",
              driveEffects: { hunger: -0.8 },
            })
          ),
        ],
        exploreNodeId: "frontier",
        exploreTravelCost: 1,
        exploreNovelty: 0.4,
      })
    );
    const snapshot = JSON.stringify(input);
    const first = chooseVillageUtilityAction(input);
    const second = chooseVillageUtilityAction(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(second).toEqual(first);
    expect(first.intent.kind).toBe("advertisement");
  });
});

import { describe, expect, it } from "vitest";
import {
  VILLAGER_SPECIES,
  generateVillagerCohort,
  simulatePersonalityCity,
  type AmbitionKind,
  type ProceduralVillager,
  type TemperamentVector,
  type VillageDistrict,
  type VillagerSpecies,
} from "../personalities";

const neutralTemperament = (
  overrides: Partial<TemperamentVector> = {}
): TemperamentVector => ({
  generosity: 0,
  sociability: 0,
  ambition: 0,
  rhythm: 0,
  ...overrides,
});

const makeVillager = (
  id: string,
  species: VillagerSpecies,
  district: VillageDistrict,
  options: {
    ambition?: AmbitionKind;
    temperament?: Partial<TemperamentVector>;
  } = {}
): ProceduralVillager => ({
  id,
  name: `Test ${id}`,
  species,
  temperament: neutralTemperament(options.temperament),
  ambition: options.ambition ?? "lantern_gathering",
  district,
});

describe("procedural species assignment", () => {
  it("assigns species deterministically from seed, count, and preset", () => {
    const first = generateVillagerCohort(2026, 24, "balanced_storybook");
    const second = generateVillagerCohort(2026, 24, "balanced_storybook");

    expect(first).toEqual(second);
    expect(first).toHaveLength(24);
    for (const villager of first) {
      expect(VILLAGER_SPECIES).toContain(villager.species);
    }

    const smallFirst = generateVillagerCohort(2026, 8, "quiet_hermits");
    const smallSecond = generateVillagerCohort(2026, 8, "quiet_hermits");
    expect(smallFirst).toEqual(smallSecond);
    expect(smallFirst.map((villager) => villager.species)).toEqual(
      smallSecond.map((villager) => villager.species)
    );
  });

  it("varies species across seeds while keeping affinity gentle", () => {
    const seeds = [1, 7, 42, 2026];
    const speciesSequences = seeds.map((seed) =>
      generateVillagerCohort(seed, 120, "balanced_storybook").map(
        (villager) => villager.species
      )
    );

    const uniqueSequences = new Set(
      speciesSequences.map((sequence) => sequence.join(","))
    );
    expect(uniqueSequences.size).toBeGreaterThan(1);

    const combinedCounts = new Map<VillagerSpecies, number>();
    for (const sequence of speciesSequences) {
      for (const species of sequence) {
        combinedCounts.set(species, (combinedCounts.get(species) ?? 0) + 1);
      }
    }
    for (const species of VILLAGER_SPECIES) {
      expect(combinedCounts.get(species) ?? 0).toBeGreaterThan(0);
    }
  });

  it("assigns species to every generated villager alongside existing traits", () => {
    const cohort = generateVillagerCohort(99, 16, "quiet_hermits");
    for (const villager of cohort) {
      expect(typeof villager.species).toBe("string");
      expect(VILLAGER_SPECIES).toContain(villager.species);
      expect(villager.temperament).toBeDefined();
      expect(villager.district).toBeDefined();
      expect(villager.ambition).toBeDefined();
    }
  });
});

describe("species affinity in clustering and species groups", () => {
  it("lets same-species neighbors cluster together with identical temperaments", () => {
    const cohort = [
      makeVillager("a-rabbit", "rabbit", "meadow"),
      makeVillager("b-rabbit", "rabbit", "meadow"),
      makeVillager("c-badger", "badger", "meadow"),
      makeVillager("d-badger", "badger", "meadow"),
    ];
    const result = simulatePersonalityCity(cohort, 2, 3);

    const rabbitClique = result.cliques.find((clique) =>
      clique.includes("a-rabbit")
    );
    const badgerClique = result.cliques.find((clique) =>
      clique.includes("c-badger")
    );
    expect(rabbitClique).toEqual(["a-rabbit", "b-rabbit"]);
    expect(badgerClique).toEqual(["c-badger", "d-badger"]);
  });

  it("forms species groups for same-species villagers sharing a district", () => {
    const cohort = [
      makeVillager("v1", "rabbit", "meadow", {
        ambition: "keep_quiet_hollow",
        temperament: { sociability: 0.2, generosity: 0.4 },
      }),
      makeVillager("v2", "rabbit", "meadow", {
        ambition: "keep_quiet_hollow",
        temperament: { sociability: 0.1, generosity: 0.35 },
      }),
      makeVillager("v3", "badger", "hill", {
        ambition: "build_market",
        temperament: { ambition: 0.5 },
      }),
      makeVillager("v4", "badger", "hill", {
        ambition: "enclose_meadow",
        temperament: { ambition: 0.4 },
      }),
      makeVillager("v5", "badger", "hill", {
        ambition: "build_market",
        temperament: { ambition: 0.45 },
      }),
      makeVillager("v6", "otter", "brook", {
        ambition: "claim_bridge",
        temperament: { sociability: 0.6 },
      }),
    ];

    const result = simulatePersonalityCity(cohort, 3, 17);

    expect(result.speciesGroups).toHaveLength(2);

    const rabbitGroup = result.speciesGroups.find(
      (group) => group.species === "rabbit"
    );
    expect(rabbitGroup).toBeDefined();
    expect(rabbitGroup?.district).toBe("meadow");
    expect(rabbitGroup?.memberIds).toEqual(["v1", "v2"]);
    expect(rabbitGroup?.dominantAmbition).toBe("keep_quiet_hollow");
    expect(rabbitGroup?.cohesion).toBeGreaterThanOrEqual(0);
    expect(rabbitGroup?.cohesion).toBeLessThanOrEqual(1);

    const badgerGroup = result.speciesGroups.find(
      (group) => group.species === "badger"
    );
    expect(badgerGroup).toBeDefined();
    expect(badgerGroup?.district).toBe("hill");
    expect(badgerGroup?.memberIds).toEqual(["v3", "v4", "v5"]);
    expect(badgerGroup?.dominantAmbition).toBe("build_market");
    expect(badgerGroup?.cohesion).toBeGreaterThan(rabbitGroup?.cohesion ?? 1);

    // A lone otter in the brook is not a group.
    expect(
      result.speciesGroups.some((group) => group.species === "otter")
    ).toBe(false);
  });

  it("keeps species group members consistent with the simulated cohort", () => {
    const cohort = generateVillagerCohort(314, 36, "balanced_storybook");
    const result = simulatePersonalityCity(cohort, 4, 314);
    const byId = new Map(cohort.map((villager) => [villager.id, villager]));

    for (const group of result.speciesGroups) {
      expect(group.memberIds.length).toBeGreaterThanOrEqual(2);
      const members = group.memberIds.map((id) => {
        const member = byId.get(id);
        expect(member).toBeDefined();
        return member as ProceduralVillager;
      });
      for (const member of members) {
        expect(member.species).toBe(group.species);
        expect(member.district).toBe(group.district);
      }
    }
  });
});

describe("species_enclave trend detection", () => {
  it("detects strongly clustered species in separate districts with low mixing", () => {
    const cohort = [
      makeVillager("r1", "rabbit", "meadow", {
        temperament: { sociability: 0.5, generosity: 0.4 },
      }),
      makeVillager("r2", "rabbit", "meadow", {
        temperament: { sociability: 0.45, generosity: 0.35 },
      }),
      makeVillager("b1", "badger", "hill", {
        temperament: { ambition: 0.5, generosity: -0.2 },
      }),
      makeVillager("b2", "badger", "hill", {
        temperament: { ambition: 0.45, generosity: -0.25 },
      }),
      makeVillager("o1", "otter", "brook", {
        temperament: { sociability: 0.6, rhythm: 0.3 },
      }),
      makeVillager("o2", "otter", "brook", {
        temperament: { sociability: 0.55, rhythm: 0.25 },
      }),
    ];

    const result = simulatePersonalityCity(cohort, 4, 8);
    const trend = result.trends.find(
      (candidate) => candidate.kind === "species_enclave"
    );

    expect(trend).toBeDefined();
    expect(trend?.severity).toBeGreaterThan(0);
    expect(trend?.severity).toBeLessThanOrEqual(1);
    expect(new Set(trend?.involvedIds)).toEqual(
      new Set(["r1", "r2", "b1", "b2", "o1", "o2"])
    );
    expect(trend?.description.toLowerCase()).toContain("rabbit");
    expect(trend?.description.toLowerCase()).toContain("meadow");
    expect(trend?.description.toLowerCase()).toContain("badger");
    expect(trend?.description.toLowerCase()).toContain("hill");
    expect(trend?.spatialNudge.toLowerCase()).toMatch(/garden|hearth/);
    expect(trend?.spatialNudge.toLowerCase()).toContain("between");
  });

  it("does not fire when districts mix species heavily", () => {
    const cohort = [
      makeVillager("r1", "rabbit", "meadow", {
        temperament: { sociability: 0.5, generosity: 0.4 },
      }),
      makeVillager("r2", "rabbit", "meadow", {
        temperament: { sociability: 0.45, generosity: 0.35 },
      }),
      makeVillager("b1", "badger", "meadow", {
        temperament: { ambition: 0.5, generosity: -0.2 },
      }),
      makeVillager("h1", "hedgehog", "meadow", {
        temperament: { sociability: -0.5 },
      }),
      makeVillager("b2", "badger", "hill", {
        temperament: { ambition: 0.45, generosity: -0.25 },
      }),
      makeVillager("b3", "badger", "hill", {
        temperament: { ambition: 0.5, generosity: -0.2 },
      }),
      makeVillager("r3", "rabbit", "hill", {
        temperament: { sociability: 0.4, generosity: 0.3 },
      }),
      makeVillager("f1", "fox", "hill", {
        temperament: { ambition: 0.6 },
      }),
    ];

    const result = simulatePersonalityCity(cohort, 4, 8);
    expect(
      result.trends.some((trend) => trend.kind === "species_enclave")
    ).toBe(false);
  });

  it("does not form species groups when every species is alone in its district", () => {
    const cohort = [
      makeVillager("r1", "rabbit", "meadow"),
      makeVillager("b1", "badger", "hill"),
      makeVillager("h1", "hedgehog", "meadow"),
      makeVillager("o1", "otter", "brook"),
      makeVillager("f1", "fox", "crossroads"),
    ];
    const result = simulatePersonalityCity(cohort, 2, 5);
    expect(result.speciesGroups).toEqual([]);
    expect(
      result.trends.some((trend) => trend.kind === "species_enclave")
    ).toBe(false);
  });
});

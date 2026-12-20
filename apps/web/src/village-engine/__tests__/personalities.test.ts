import { describe, expect, it } from "vitest";
import {
  COHORT_PRESETS,
  generateVillagerCohort,
  simulatePersonalityCity,
  type CohortPresetId,
  type SpeciesGroup,
} from "@blocks/core";

import { createVillageLife } from "../life";
import { resolveWorld } from "../resolve";
import { createVillageWorld } from "../world";

const COHORT_COUNT = 7;
const SIM_DAYS = 6;

function expectedRun(seed: number, preset: CohortPresetId) {
  const cohort = generateVillagerCohort(seed, COHORT_COUNT, preset);
  return simulatePersonalityCity(cohort, SIM_DAYS, seed, preset);
}

function critterRoots(life: ReturnType<typeof createVillageLife>) {
  return life.group.children.filter((child) =>
    child.name.startsWith("critter-")
  );
}

function findGroupSeed(
  preset: CohortPresetId,
  minMembers = 2
): { seed: number; group: SpeciesGroup } {
  for (let seed = 1; seed <= 400; seed += 1) {
    const simulation = expectedRun(seed, preset);
    const group = simulation.speciesGroups.find(
      (candidate) => candidate.memberIds.length >= minMembers
    );
    if (group) return { seed, group };
  }
  throw new Error(`no species group found for ${preset}`);
}

describe("village life procedural personalities", () => {
  it("binds every critter to a deterministic cohort villager profile and species", () => {
    const seed = 2026;
    const preset: CohortPresetId = "balanced_storybook";
    const expected = expectedRun(seed, preset);
    const world = createVillageWorld(seed);
    const state = world.getState();
    const plan = resolveWorld(state);
    const life = createVillageLife(seed, { preset });
    try {
      life.sync(state, plan);

      const summary = life.getPersonalitySummary();
      expect(summary.preset).toBe(preset);
      expect(summary.label).toBe(COHORT_PRESETS[preset].label);
      expect(summary.days).toBe(SIM_DAYS);
      expect(summary.seed).toBe(seed);
      expect(summary.villagers).toEqual(expected.villagers);
      expect(summary.speciesGroups).toEqual(expected.speciesGroups);
      expect(summary.trends).toEqual(expected.trends);
      expect(summary.whisper.length).toBeGreaterThan(0);
      expect(life.getVillagerProfiles()).toEqual(expected.villagers);

      const roots = critterRoots(life);
      expect(roots).toHaveLength(COHORT_COUNT);
      roots.forEach((root, index) => {
        const profile = expected.villagers[index]!;
        expect(root.name).toBe(`critter-${profile.species}-${index}`);
      });
    } finally {
      life.dispose();
    }
  });

  it("rebuilds the cohort, species rigs, and summary deterministically when the preset switches", () => {
    const seed = 2026;
    const world = createVillageWorld(seed);
    const state = world.getState();
    const plan = resolveWorld(state);
    const life = createVillageLife(seed, { preset: "balanced_storybook" });
    try {
      life.sync(state, plan);
      const initial = life.getPersonalitySummary();
      expect(initial.preset).toBe("balanced_storybook");

      const nextPreset: CohortPresetId = "ambitious_merchants";
      const next = life.setPersonalityPreset(nextPreset);
      const expectedNext = expectedRun(seed, nextPreset);
      expect(next.preset).toBe(nextPreset);
      expect(next.label).toBe(COHORT_PRESETS[nextPreset].label);
      expect(next.villagers).toEqual(expectedNext.villagers);
      expect(next.speciesGroups).toEqual(expectedNext.speciesGroups);
      expect(next.trends).toEqual(expectedNext.trends);
      expect(next.villagers).not.toEqual(initial.villagers);
      expect(life.getPersonalitySummary()).toBe(next);
      expect(life.getVillagerProfiles()).toEqual(expectedNext.villagers);

      const roots = critterRoots(life);
      roots.forEach((root, index) => {
        const profile = expectedNext.villagers[index]!;
        expect(root.name).toBe(`critter-${profile.species}-${index}`);
      });

      const hermits = life.setPersonalityPreset("quiet_hermits");
      const expectedHermits = expectedRun(seed, "quiet_hermits");
      expect(hermits.preset).toBe("quiet_hermits");
      expect(hermits.villagers).toEqual(expectedHermits.villagers);

      const avgSociability = (simulation: { villagers: { temperament: { sociability: number } }[] }) =>
        simulation.villagers.reduce(
          (sum, villager) => sum + villager.temperament.sociability,
          0
        ) / simulation.villagers.length;
      expect(avgSociability(hermits)).toBeLessThan(avgSociability(initial));

      const back = life.setPersonalityPreset("balanced_storybook");
      expect(back.villagers).toEqual(initial.villagers);
      expect(back.speciesGroups).toEqual(initial.speciesGroups);
      expect(back.trends).toEqual(initial.trends);
    } finally {
      life.dispose();
    }
  });

  it("draws species-group members together across the island", () => {
    // Find a seed/preset with a real multi-member species group.
    const found = findGroupSeed("balanced_storybook");
    const seed = found.seed;
    const world = createVillageWorld(seed);
    const state = world.getState();
    const plan = resolveWorld(state);
    const life = createVillageLife(seed, { preset: "balanced_storybook" });
    try {
      life.sync(state, plan);
      const summary = life.getPersonalitySummary();
      const groups = summary.speciesGroups.filter(
        (group) => group.memberIds.length >= 2
      );
      expect(groups.length).toBeGreaterThan(0);

      const roots = critterRoots(life);
      const indexById = new Map(
        summary.villagers.map((villager, index) => [villager.id, index])
      );
      const dt = 0.05;
      let withinSum = 0;
      let withinCount = 0;
      let crossSum = 0;
      let crossCount = 0;

      for (let step = 0; step < 1800; step += 1) {
        life.update(dt, step * dt, false);
        if (step < 200 || step % 20 !== 0) continue;
        for (const group of groups) {
          const memberIndices = group.memberIds
            .map((id) => indexById.get(id))
            .filter((index): index is number => index !== undefined);
          const memberSet = new Set(memberIndices);
          const otherIndices = roots
            .map((_, index) => index)
            .filter((index) => !memberSet.has(index));
          for (let i = 0; i < memberIndices.length; i += 1) {
            for (let j = i + 1; j < memberIndices.length; j += 1) {
              const a = roots[memberIndices[i]!]!;
              const b = roots[memberIndices[j]!]!;
              withinSum += Math.hypot(
                a.position.x - b.position.x,
                a.position.z - b.position.z
              );
              withinCount += 1;
            }
          }
          for (const memberIndex of memberIndices) {
            for (const otherIndex of otherIndices) {
              const a = roots[memberIndex]!;
              const b = roots[otherIndex]!;
              crossSum += Math.hypot(
                a.position.x - b.position.x,
                a.position.z - b.position.z
              );
              crossCount += 1;
            }
          }
        }
      }

      const withinAvg = withinSum / Math.max(1, withinCount);
      const crossAvg = crossSum / Math.max(1, crossCount);
      // Species group members stay visibly closer to one another than to the
      // rest of the village.
      expect(withinAvg).toBeLessThan(crossAvg * 0.85);
      expect(withinAvg).toBeLessThan(4);
    } finally {
      life.dispose();
    }
  });
});

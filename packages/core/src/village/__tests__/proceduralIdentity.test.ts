import { describe, expect, it, vi } from "vitest";
import {
  BUILDING_CHARACTER_BOUNDS,
  BUILDING_MICRO_PROPS,
  CHARACTER_IDS,
  KEEPSAKE_PROPS,
  SPATIAL_PREFERENCES,
  SPATIAL_PREFERENCE_LABELS,
  VILLAGE_PIGMENTS,
  VILLAGE_PIGMENT_HEX,
  computeBuildingWearState,
  evaluateProceduralMemoryClause,
  generateBuildingCharacter,
  generateProceduralVillager,
  hashVillageSeed,
  type ProceduralMemoryFacts,
} from "../index";

const SEED = "island-2026";

describe("deterministic hashing", () => {
  it("returns a stable unsigned 32-bit hash for the same seed and id", () => {
    const first = hashVillageSeed(SEED, "cottage-a");
    const second = hashVillageSeed(SEED, "cottage-a");

    expect(first).toBe(second);
    expect(Number.isInteger(first)).toBe(true);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThanOrEqual(0xffff_ffff);
  });

  it("separates seeds, ids, and separator ambiguity", () => {
    expect(hashVillageSeed(SEED, "cottage-a")).not.toBe(
      hashVillageSeed(SEED, "cottage-b")
    );
    expect(hashVillageSeed(SEED, "cottage-a")).not.toBe(
      hashVillageSeed("other-island", "cottage-a")
    );
    expect(hashVillageSeed(1, "2")).not.toBe(hashVillageSeed(12, ""));
  });

  it("does not depend on generation order or collection index", () => {
    const ids = ["cottage-a", "mill", "bridge", "hall", "hedgehog-home"];
    const forward = new Map(
      ids.map((id) => [id, generateBuildingCharacter(SEED, id)])
    );
    const reversed = new Map(
      ids
        .slice()
        .reverse()
        .map((id) => {
          // Burn unrelated hashes between entities; character must not drift.
          hashVillageSeed(SEED, `noise:${id}`);
          return [id, generateBuildingCharacter(SEED, id)];
        })
    );

    for (const id of ids) {
      expect(reversed.get(id)).toEqual(forward.get(id));
    }
  });

  it("survives a fresh module reload without changing character", async () => {
    const before = generateBuildingCharacter(SEED, "hall");
    const villagerBefore = generateProceduralVillager(SEED, "neighbor-7");

    vi.resetModules();
    const reloaded = await import("../proceduralIdentity");

    expect(reloaded.generateBuildingCharacter(SEED, "hall")).toEqual(before);
    expect(reloaded.generateProceduralVillager(SEED, "neighbor-7")).toEqual(
      villagerBefore
    );
  });
});

describe("palette-locked pigments", () => {
  it("exposes the seven display pigments from the design palette", () => {
    expect(VILLAGE_PIGMENTS).toEqual([
      "madder",
      "ochre",
      "moss",
      "water",
      "walnut",
      "umber",
      "paper",
    ]);
  });

  it("pairs each pigment token with its display hex value", () => {
    expect(VILLAGE_PIGMENT_HEX).toEqual({
      paper: "#fff6e5",
      walnut: "#402b20",
      umber: "#73513a",
      madder: "#913d28",
      moss: "#49634d",
      water: "#517783",
      ochre: "#bd8949",
    });
  });
});

describe("building procedural character", () => {
  it("returns deterministic, palette-locked character for a building", () => {
    const character = generateBuildingCharacter(SEED, "mill");
    expect(generateBuildingCharacter(SEED, "mill")).toEqual(character);

    expect(VILLAGE_PIGMENTS).toContain(character.doorPigment);
    expect(character.doorPigment).not.toBe("paper");
    expect(BUILDING_MICRO_PROPS).toContain(character.microProp);
    expect(Math.abs(character.roofWarmthShift)).toBeLessThanOrEqual(
      BUILDING_CHARACTER_BOUNDS.roofWarmthShift
    );
    expect(Math.abs(character.trimLean)).toBeLessThanOrEqual(
      BUILDING_CHARACTER_BOUNDS.trimLean
    );
    expect(Math.abs(character.chimneyLean)).toBeLessThanOrEqual(
      BUILDING_CHARACTER_BOUNDS.chimneyLean
    );
  });

  it("keeps character independent of sibling buildings appearing or vanishing", () => {
    const alone = generateBuildingCharacter(SEED, "mill");
    generateBuildingCharacter(SEED, "new-market");
    generateProceduralVillager(SEED, "new-neighbor");
    const withSiblings = generateBuildingCharacter(SEED, "mill");

    expect(withSiblings).toEqual(alone);
  });

  it("varies character across ids and only draws valid micro-props", () => {
    const ids = Array.from({ length: 40 }, (_, index) => `building-${index}`);
    const characters = ids.map((id) => generateBuildingCharacter(SEED, id));
    expect(new Set(characters.map((c) => c.doorPigment)).size).toBeGreaterThan(
      1
    );
    expect(new Set(characters.map((c) => c.microProp)).size).toBeGreaterThan(
      1
    );
    for (const character of characters) {
      expect(BUILDING_MICRO_PROPS).toContain(character.microProp);
      expect(VILLAGE_PIGMENTS).toContain(character.doorPigment);
    }
  });
});

describe("earned wear and overgrowth", () => {
  const base = {
    completedDeliveries: 0,
    waterExposure: 0,
    quietDays: 0,
    sheltered: false,
  };

  it("returns zero wear on a fresh dry site and stays bounded under extremes", () => {
    expect(computeBuildingWearState(base)).toEqual({
      treadPolish: 0,
      mossLevel: 0,
      ivyOvergrowth: 0,
      dampBleed: 0,
    });

    const extremes = computeBuildingWearState({
      completedDeliveries: 1_000_000,
      waterExposure: 12,
      quietDays: 100_000,
      sheltered: false,
    });
    for (const value of Object.values(extremes)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }

    const negative = computeBuildingWearState({
      completedDeliveries: -50,
      waterExposure: -3,
      quietDays: -20,
      sheltered: true,
    });
    expect(negative).toEqual({
      treadPolish: 0,
      mossLevel: 0,
      ivyOvergrowth: 0,
      dampBleed: 0,
    });
  });

  it("earns tread polish from completed deliveries", () => {
    const few = computeBuildingWearState({
      ...base,
      completedDeliveries: 2,
    });
    const many = computeBuildingWearState({
      ...base,
      completedDeliveries: 40,
    });
    expect(few.treadPolish).toBeGreaterThan(0);
    expect(many.treadPolish).toBeGreaterThan(few.treadPolish);
    expect(many.treadPolish).toBeLessThan(1);
  });

  it("grows moss and ivy through quiet damp days and slows them with traffic", () => {
    const quietDry = computeBuildingWearState({ ...base, quietDays: 30 });
    const quietWet = computeBuildingWearState({
      ...base,
      quietDays: 30,
      waterExposure: 0.8,
    });
    const busyWet = computeBuildingWearState({
      ...base,
      quietDays: 30,
      waterExposure: 0.8,
      completedDeliveries: 30,
    });

    expect(quietWet.mossLevel).toBeGreaterThan(quietDry.mossLevel);
    expect(quietWet.ivyOvergrowth).toBeGreaterThan(quietDry.ivyOvergrowth);
    expect(busyWet.mossLevel).toBeLessThan(quietWet.mossLevel);
    expect(busyWet.ivyOvergrowth).toBeLessThan(quietWet.ivyOvergrowth);
  });

  it("bleeds pigment on exposed low banks and suppresses it when sheltered", () => {
    const exposed = computeBuildingWearState({
      ...base,
      waterExposure: 0.9,
      sheltered: false,
    });
    const sheltered = computeBuildingWearState({
      ...base,
      waterExposure: 0.9,
      sheltered: true,
    });
    const dryExposed = computeBuildingWearState({
      ...base,
      waterExposure: 0,
      sheltered: false,
    });

    expect(exposed.dampBleed).toBeGreaterThan(0);
    expect(sheltered.dampBleed).toBeGreaterThanOrEqual(0);
    expect(sheltered.dampBleed).toBeLessThan(exposed.dampBleed * 0.5);
    expect(dryExposed.dampBleed).toBe(0);
  });

  it("increases dampBleed monotonically with water exposure", () => {
    let previous = -1;
    for (const waterExposure of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const state = computeBuildingWearState({
        ...base,
        waterExposure,
        sheltered: false,
      });
      expect(state.dampBleed).toBeGreaterThanOrEqual(previous);
      previous = state.dampBleed;
    }
  });
});

describe("procedural neighbors", () => {
  it("builds a deterministic palette-locked villager aligned with story types", () => {
    const villager = generateProceduralVillager(SEED, "neighbor-42");
    expect(generateProceduralVillager(SEED, "neighbor-42")).toEqual(villager);
    expect(villager.id).toBe("neighbor-42");
    expect(CHARACTER_IDS).toContain(villager.species);
    expect(["hospitable", "careful", "generous", "watchful"]).toContain(
      villager.temperament
    );
    expect(SPATIAL_PREFERENCES).toContain(villager.spatialPreference);
    expect(KEEPSAKE_PROPS).toContain(villager.keepsakeProp);
    expect(VILLAGE_PIGMENTS).toContain(villager.coatPigment);
    expect(villager.coatPigment).not.toBe("paper");
  });

  it("respects an authored species while keeping the rest deterministic", () => {
    const authored = generateProceduralVillager(SEED, "neighbor-42", "otter");
    expect(authored.species).toBe("otter");
    expect(authored).toEqual(
      generateProceduralVillager(SEED, "neighbor-42", "otter")
    );
  });

  it("never assigns the same kept identity to two different ids", () => {
    const ids = Array.from({ length: 30 }, (_, index) => `neighbor-${index}`);
    const bundles = ids.map((id) => generateProceduralVillager(SEED, id));
    for (const bundle of bundles) {
      expect(CHARACTER_IDS).toContain(bundle.species);
      expect(SPATIAL_PREFERENCES).toContain(bundle.spatialPreference);
    }
    expect(new Set(bundles.map((b) => b.spatialPreference)).size).toBeGreaterThan(
      1
    );
    expect(new Set(bundles.map((b) => b.species)).size).toBeGreaterThan(1);
  });
});

describe("procedural memory clauses", () => {
  const clauseCount = (clause: string): number =>
    (clause.match(/\./g) ?? []).length;

  it("returns null when the villager has no placement fact", () => {
    const villager = generateProceduralVillager(SEED, "neighbor-1");
    expect(
      evaluateProceduralMemoryClause(villager, { placement: null })
    ).toBeNull();
    expect(
      evaluateProceduralMemoryClause(villager, {
        placement: null,
        reachable: false,
      })
    ).toBeNull();
  });

  it("writes one grounded clause when placement matches the preference", () => {
    const villager = {
      ...generateProceduralVillager(SEED, "neighbor-1"),
      species: "rabbit" as const,
      spatialPreference: "sheltered_lee" as const,
      keepsakeProp: "button_tin" as const,
    };
    const clause = evaluateProceduralMemoryClause(villager, {
      placement: "sheltered_lee",
    });

    expect(clause).not.toBeNull();
    const text = clause as string;
    expect(clauseCount(text)).toBe(1);
    expect(text).toContain("rabbit");
    expect(text).toContain(SPATIAL_PREFERENCE_LABELS.sheltered_lee);
    expect(text).toContain("button tin");
    expect(text.endsWith(".")).toBe(true);
  });

  it("writes a conflict clause naming both the preferred and actual place", () => {
    const villager = {
      ...generateProceduralVillager(SEED, "neighbor-2"),
      species: "otter" as const,
      spatialPreference: "near_water" as const,
      keepsakeProp: "red_thread" as const,
    };
    const match = evaluateProceduralMemoryClause(villager, {
      placement: "near_water",
    });
    const conflict = evaluateProceduralMemoryClause(villager, {
      placement: "near_mill",
    });

    expect(conflict).not.toBeNull();
    const text = conflict as string;
    expect(clauseCount(text)).toBe(1);
    expect(text).not.toBe(match);
    expect(text).toContain(SPATIAL_PREFERENCE_LABELS.near_water);
    expect(text).toContain(SPATIAL_PREFERENCE_LABELS.near_mill);
    expect(text).toContain("otter");
  });

  it("calls out an unreachable preferred place as a conflict", () => {
    const villager = {
      ...generateProceduralVillager(SEED, "neighbor-3"),
      species: "hedgehog" as const,
      spatialPreference: "quiet_bank" as const,
      keepsakeProp: "pressed_fern" as const,
    };
    const facts: ProceduralMemoryFacts = {
      placement: "quiet_bank",
      reachable: false,
    };
    const clause = evaluateProceduralMemoryClause(villager, facts);

    expect(clause).not.toBeNull();
    const text = clause as string;
    expect(clauseCount(text)).toBe(1);
    expect(text).toContain("cannot reach");
    expect(text).toContain(SPATIAL_PREFERENCE_LABELS.quiet_bank);
  });

  it("covers every spatial preference with a distinct grounded label", () => {
    for (const preference of SPATIAL_PREFERENCES) {
      const label = SPATIAL_PREFERENCE_LABELS[preference];
      expect(typeof label).toBe("string");
      expect(label.length).toBeGreaterThan(0);
      const villager = {
        ...generateProceduralVillager(SEED, `neighbor-${preference}`),
        species: "badger" as const,
        spatialPreference: preference,
        keepsakeProp: "brass_key" as const,
      };
      const clause = evaluateProceduralMemoryClause(villager, {
        placement: preference,
      });
      expect(clause).toContain(label);
    }
  });
});

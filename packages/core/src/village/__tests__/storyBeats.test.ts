import { describe, expect, it } from "vitest";
import {
  CHARACTER_IDS,
  CHARACTER_PROFILES,
  SPATIAL_PREFERENCES,
  STORY_BEATS,
  STORY_BEAT_IDS,
  applyBeatResolution,
  createInitialRelationships,
  evaluateStoryBeats,
  relationshipPairKey,
  type CharacterId,
  type CompanyFacts,
  type ExposureFacts,
  type ReachFacts,
  type RelationshipState,
  type StoryContext,
  type TraceFacts,
} from "../index";

interface ContextOverrides {
  reach?: Partial<ReachFacts>;
  company?: Partial<CompanyFacts>;
  exposure?: Partial<ExposureFacts>;
  trace?: Partial<TraceFacts>;
}

const context = (overrides: ContextOverrides = {}): StoryContext => ({
  reach: {
    breadReachesHall: false,
    fishReachesHall: false,
    hedgehogDoorReachable: false,
    otterBankReachable: false,
    badgerMillReachable: false,
    ...overrides.reach,
  },
  company: {
    present: [...CHARACTER_IDS],
    together: [],
    ...overrides.company,
  },
  exposure: {
    hedgehogSheltered: false,
    brookCrossing: "unbridged",
    badgerMillOpenSky: true,
    ...overrides.exposure,
  },
  trace: {
    poolKnown: false,
    bridgeBuilt: false,
    wallBuilt: false,
    millBuilt: false,
    ...overrides.trace,
  },
});

const pair = (
  relationships: RelationshipState,
  a: CharacterId,
  b: CharacterId
) => {
  const found = relationships.pairs[relationshipPairKey(a, b)];
  if (!found) throw new Error(`Missing relationship ${a}:${b}`);
  return found;
};

describe("character profiles", () => {
  it("describes every resident with a species, temperament, prop, and spatial preferences", () => {
    for (const id of CHARACTER_IDS) {
      const profile = CHARACTER_PROFILES[id];
      expect(profile).toBeDefined();
      expect(profile.id).toBe(id);
      expect(profile.species).toBe(id);
      expect(profile.temperament.length).toBeGreaterThan(0);
      expect(profile.heldProp.length).toBeGreaterThan(0);
      expect(profile.spatialPreferences.length).toBeGreaterThan(0);
      expect(new Set(profile.spatialPreferences).size).toBe(
        profile.spatialPreferences.length
      );
      for (const preference of profile.spatialPreferences) {
        expect(SPATIAL_PREFERENCES).toContain(preference);
      }
    }
  });

  it("places each person in their distinct part of the glade", () => {
    expect(CHARACTER_PROFILES.rabbit.spatialPreferences).toContain(
      "sheltered_lee"
    );
    expect(CHARACTER_PROFILES.hedgehog.spatialPreferences).toContain(
      "sheltered_lee"
    );
    expect(CHARACTER_PROFILES.otter.spatialPreferences).toEqual(
      expect.arrayContaining(["near_water", "across_brook", "quiet_bank"])
    );
    expect(CHARACTER_PROFILES.badger.spatialPreferences).toContain("near_mill");
    expect(CHARACTER_PROFILES.rabbit.heldProp).not.toBe(
      CHARACTER_PROFILES.hedgehog.heldProp
    );
    expect(CHARACTER_PROFILES.otter.heldProp).not.toBe(
      CHARACTER_PROFILES.badger.heldProp
    );
  });

  it("covers the complete spatial preference vocabulary in the catalog", () => {
    const used = new Set(
      Object.values(CHARACTER_PROFILES).flatMap(
        (profile) => profile.spatialPreferences
      )
    );
    for (const preference of SPATIAL_PREFERENCES) {
      expect(used.has(preference)).toBe(true);
    }
  });
});

describe("story beat catalog", () => {
  it("keeps every beat and candidate reference valid", () => {
    expect(STORY_BEATS.map((beat) => beat.id).sort()).toEqual(
      [...STORY_BEAT_IDS].sort()
    );
    for (const beat of STORY_BEATS) {
      expect(beat.title.length).toBeGreaterThan(0);
      expect(beat.castMember in CHARACTER_PROFILES).toBe(true);
      expect(beat.prop.length).toBeGreaterThan(0);
      expect(beat.spatialFacts.length).toBeGreaterThan(0);
      expect(beat.spatialConsequence.length).toBeGreaterThan(0);
      expect(beat.spatialMemoryClause.length).toBeGreaterThan(0);
      expect(beat.resolutions.length).toBeGreaterThan(0);
      for (const candidate of beat.nextBeatCandidates) {
        expect(STORY_BEAT_IDS).toContain(candidate);
      }
    }
  });
});

describe("story beat evaluation", () => {
  it("opens on Oren and Clara at the hall with Rook in faded ink across the river", () => {
    const evaluation = evaluateStoryBeats(context());

    expect(evaluation.activeBeat?.id).toBe("rabbit-opening");
    expect(evaluation.activeOutcome).toBeNull();
    expect(evaluation.activeBeat?.title).toBe("The Washing at the hall");
    expect(evaluation.activeBeat?.spatialConsequence).toContain("The Washing");
    expect(evaluation.activeBeat?.spatialConsequence).toContain("Bramwell hares");
    expect(evaluation.activeBeat?.spatialConsequence).toContain("Harlan");
    expect(evaluation.activeBeat?.spatialConsequence).toContain("Milo and Wren");
    expect(evaluation.activeBeat?.spatialConsequence).toContain("river dock");
    expect(evaluation.activeBeat?.spatialConsequence).not.toMatch(/\bbread\b/i);
    expect(evaluation.spatialMemoryClauses[0]).toContain("Oren and Clara");
    expect(evaluation.spatialMemoryClauses[0]).toContain("faded outline");
    expect(evaluation.spatialMemoryClauses[0]).toContain("Rook");
    expect(evaluation.spatialMemoryClauses[0]).toContain("faded ink");
    expect(evaluation.spatialMemoryClauses.join(" ")).not.toMatch(
      /Rabbit|Hedgehog|Otter|red cloth|seedling|creel/i
    );
  });

  it("selects Milo's doorstep after bread reaches the hall", () => {
    const evaluation = evaluateStoryBeats(
      context({
        reach: { breadReachesHall: true, hedgehogDoorReachable: true },
        exposure: { hedgehogSheltered: false },
      })
    );

    expect(evaluation.activeBeat?.id).toBe("hedgehog-exposed-doorstep");
    expect(evaluation.resolvedBeatIds).toEqual(
      expect.arrayContaining(["rabbit-opening"])
    );
    expect(evaluation.spatialMemoryClauses).toEqual(
      expect.arrayContaining([
        expect.stringContaining("exposed"),
        expect.stringContaining("bread"),
      ])
    );
    expect(evaluation.spatialMemoryClauses).not.toEqual(
      expect.arrayContaining([expect.stringContaining("a fish")])
    );
  });

  it("selects Rook's crossing after fish reaches the hall", () => {
    const evaluation = evaluateStoryBeats(
      context({
        reach: { fishReachesHall: true },
        trace: { poolKnown: true },
        exposure: { brookCrossing: "unbridged" },
      })
    );

    expect(evaluation.activeBeat?.id).toBe("otter-crossing");
    expect(evaluation.activeOutcome).toBe("unbridged");
    expect(evaluation.resolvedBeatIds).toEqual(
      expect.arrayContaining(["rabbit-opening"])
    );
    expect(evaluation.spatialMemoryClauses).toEqual(
      expect.arrayContaining([
        expect.stringContaining("fish"),
        expect.stringContaining("across the river"),
        expect.stringContaining("Rook"),
      ])
    );
  });

  it("prefers fish when both meals reach the hall and the pool is known", () => {
    const evaluation = evaluateStoryBeats(
      context({
        reach: {
          breadReachesHall: true,
          fishReachesHall: true,
          hedgehogDoorReachable: true,
        },
        trace: { poolKnown: true },
      })
    );

    expect(evaluation.spatialMemoryClauses).toEqual(
      expect.arrayContaining([expect.stringContaining("a fish")])
    );
    expect(evaluation.spatialMemoryClauses).not.toEqual(
      expect.arrayContaining([expect.stringContaining("shares bread")])
    );
  });

  it("distinguishes Milo's exposed and sheltered doorsteps", () => {
    const exposed = evaluateStoryBeats(
      context({
        reach: { breadReachesHall: true, hedgehogDoorReachable: true },
        exposure: { hedgehogSheltered: false },
      })
    );
    expect(exposed.activeBeat?.id).toBe("hedgehog-exposed-doorstep");
    expect(exposed.activeOutcome).toBe("exposed");
    expect(exposed.resolvedBeatIds).not.toContain(
      "hedgehog-exposed-doorstep"
    );

    const sheltered = evaluateStoryBeats(
      context({
        reach: { breadReachesHall: true, hedgehogDoorReachable: true },
        exposure: { hedgehogSheltered: true },
      })
    );
    expect(sheltered.activeBeat?.id).toBe("hedgehog-sheltered-doorstep");
    expect(sheltered.activeOutcome).toBe("sheltered_seedling");
    expect(sheltered.resolvedBeatIds).toEqual(
      expect.arrayContaining([
        "rabbit-opening",
        "hedgehog-sheltered-doorstep",
      ])
    );
    expect(sheltered.spatialMemoryClauses).toEqual(
      expect.arrayContaining([expect.stringContaining("sheltered lee")])
    );
  });

  it("moves past Rook's crossing once the river is bridged", () => {
    const bridged = evaluateStoryBeats(
      context({
        reach: {
          breadReachesHall: true,
          otterBankReachable: true,
        },
        exposure: { brookCrossing: "bridged" },
        trace: { bridgeBuilt: true },
      })
    );

    expect(bridged.activeBeat).toBeNull();
    expect(bridged.resolvedBeatIds).toEqual(
      expect.arrayContaining(["rabbit-opening", "otter-crossing"])
    );
    expect(bridged.spatialMemoryClauses).toEqual(
      expect.arrayContaining([expect.stringContaining("bridged river")])
    );
  });

  it("raises Oren's mill and wall tension when the wall cuts Rook's crossing", () => {
    const evaluation = evaluateStoryBeats(
      context({
        reach: {
          breadReachesHall: true,
          badgerMillReachable: true,
        },
        exposure: {
          brookCrossing: "cut_by_wall",
          badgerMillOpenSky: true,
        },
        trace: { wallBuilt: true, millBuilt: true },
      })
    );

    expect(evaluation.activeBeat?.id).toBe("badger-mill-wall-tension");
    expect(evaluation.activeOutcome).toBe("wall_cut_crossing");
    expect(evaluation.candidateNextBeats.map((beat) => beat.id)).toContain(
      "otter-crossing"
    );
    expect(evaluation.spatialMemoryClauses).toEqual(
      expect.arrayContaining([expect.stringContaining("wall cuts")])
    );
    expect(evaluation.spatialMemoryClauses.join(" ")).toContain("Oren");
    expect(evaluation.spatialMemoryClauses.join(" ")).toContain("Rook");
  });
});

describe("relationships and memory", () => {
  it("starts every pair as strangers with no shared memories", () => {
    const relationships = createInitialRelationships();

    expect(Object.keys(relationships.pairs)).toHaveLength(6);
    for (const record of Object.values(relationships.pairs)) {
      expect(record.stance).toBe("strangers");
      expect(record.memories).toEqual([]);
    }
    expect(pair(relationships, "hedgehog", "rabbit").pair).toEqual([
      "rabbit",
      "hedgehog",
    ]);
    expect(relationshipPairKey("otter", "badger")).toBe(
      relationshipPairKey("badger", "otter")
    );
  });

  it("shares bread, then keeps the shared table and sheltered memory across beats", () => {
    const initial = createInitialRelationships();
    const afterBread = applyBeatResolution(
      initial,
      "rabbit-opening",
      "bread"
    );

    expect(pair(initial, "rabbit", "hedgehog").stance).toBe("strangers");
    expect(pair(afterBread, "rabbit", "hedgehog").stance).toBe("shared_table");
    expect(pair(afterBread, "rabbit", "hedgehog").memories).toEqual([
      "shared_bread",
    ]);

    const afterShelter = applyBeatResolution(
      afterBread,
      "hedgehog-sheltered-doorstep",
      "sheltered_seedling"
    );
    expect(pair(afterShelter, "rabbit", "hedgehog").stance).toBe(
      "shared_table"
    );
    expect(pair(afterShelter, "rabbit", "hedgehog").memories).toEqual([
      "shared_bread",
      "sheltered_seedling",
    ]);
    expect(pair(afterBread, "rabbit", "hedgehog").memories).toEqual([
      "shared_bread",
    ]);

    const repeated = applyBeatResolution(
      afterShelter,
      "hedgehog-sheltered-doorstep",
      "sheltered_seedling"
    );
    expect(pair(repeated, "rabbit", "hedgehog").memories).toEqual([
      "shared_bread",
      "sheltered_seedling",
    ]);
  });

  it("keeps the fish feast on Otter's pair without touching Hedgehog", () => {
    const relationships = applyBeatResolution(
      createInitialRelationships(),
      "rabbit-opening",
      "fish"
    );

    expect(pair(relationships, "rabbit", "otter").stance).toBe("shared_table");
    expect(pair(relationships, "rabbit", "otter").memories).toEqual([
      "shared_fish",
    ]);
    expect(pair(relationships, "rabbit", "hedgehog")).toMatchObject({
      stance: "strangers",
      memories: [],
    });
  });

  it("strains Badger and Otter when the wall cuts the crossing, then repairs while remembering", () => {
    let relationships = createInitialRelationships();
    relationships = applyBeatResolution(
      relationships,
      "badger-mill-wall-tension",
      "wall_cut_crossing"
    );

    expect(pair(relationships, "badger", "otter").stance).toBe("strained");
    expect(pair(relationships, "badger", "otter").memories).toEqual([
      "wall_cut_crossing",
    ]);

    const repaired = applyBeatResolution(
      relationships,
      "badger-mill-wall-tension",
      "bridged_brook"
    );
    expect(pair(repaired, "badger", "otter").stance).toBe("warm");
    expect(pair(repaired, "badger", "otter").memories).toEqual([
      "wall_cut_crossing",
      "bridged_brook",
    ]);
    expect(pair(relationships, "badger", "otter").stance).toBe("strained");
  });

  it("records the bridged river on Otter and Rabbit as well", () => {
    const relationships = applyBeatResolution(
      createInitialRelationships(),
      "otter-crossing",
      "bridged_brook"
    );
    expect(pair(relationships, "otter", "rabbit").stance).toBe("warm");
    expect(pair(relationships, "otter", "rabbit").memories).toEqual([
      "bridged_brook",
    ]);
  });

  it("rejects unknown beats and outcomes", () => {
    const relationships = createInitialRelationships();
    expect(() =>
      applyBeatResolution(
        relationships,
        "missing-beat" as never,
        "bread"
      )
    ).toThrow('Unknown story beat "missing-beat"');
    expect(() =>
      applyBeatResolution(
        relationships,
        "rabbit-opening",
        "bridged_brook"
      )
    ).toThrow('Unknown outcome "bridged_brook" for beat "rabbit-opening"');
  });
});

import { describe, expect, it } from "vitest";
import {
  CHARACTER_EXPRESSIONS,
  CHARACTER_INTENT_DEFINITIONS,
  CHARACTER_INTENT_IDS,
  CHARACTER_INTENT_PROFILES,
  HEARTH_FAMILY_IDS,
  INTENT_TARGET_KINDS,
  NEW_CAST_CHARACTER_IDS,
  UNPAINTED_STRANGER_IDS,
  VILLAGE_CHARACTER_IDS,
  createFoundingVillage,
  createStarterVillage,
  getCharacterIntentProfile,
  resolveCharacterReaction,
  stepCharacterIntent,
  type CharacterIntentState,
} from "../../index";

const base = (
  overrides: Record<string, unknown> = {}
): Record<string, unknown> => ({
  characterId: "oren",
  position: { gx: 6, gz: 6 },
  fogLevel: 0.2,
  ...overrides,
});

describe("autonomous cast intent profiles", () => {
  it("registers the seven locked saga cast members with unique intents and target kinds", () => {
    expect(NEW_CAST_CHARACTER_IDS).toEqual(VILLAGE_CHARACTER_IDS);
    expect(NEW_CAST_CHARACTER_IDS).toEqual([
      "oren",
      "clara",
      "finch",
      "pip",
      "milo",
      "wren",
      "rook",
    ]);
    expect(Object.keys(CHARACTER_INTENT_PROFILES)).toHaveLength(7);
    for (const id of NEW_CAST_CHARACTER_IDS) {
      const profile = CHARACTER_INTENT_PROFILES[id];
      expect(profile.id).toBe(id);
      expect(profile.name.length).toBeGreaterThan(2);
      expect(CHARACTER_INTENT_IDS).toContain(profile.defaultIntent);
      expect(profile.aliases.length).toBeGreaterThan(0);
    }
    expect(HEARTH_FAMILY_IDS).toEqual([
      "oren",
      "clara",
      "finch",
      "pip",
      "milo",
      "wren",
    ]);
    expect(UNPAINTED_STRANGER_IDS).toEqual(["rook"]);
    expect(new Set(CHARACTER_INTENT_IDS).size).toBe(CHARACTER_INTENT_IDS.length);
    for (const id of CHARACTER_INTENT_IDS) {
      const def = CHARACTER_INTENT_DEFINITIONS[id];
      expect(def.id).toBe(id);
      expect(def.label.length).toBeGreaterThan(3);
      expect(INTENT_TARGET_KINDS).toContain(def.targetKind);
    }
  });

  it("resolves new names, species nicknames and legacy runtime cast ids", () => {
    expect(getCharacterIntentProfile("Oren Hare").id).toBe("oren");
    expect(getCharacterIntentProfile(" Clara ").id).toBe("clara");
    expect(getCharacterIntentProfile("Finch Hare").id).toBe("finch");
    expect(getCharacterIntentProfile("Pip").id).toBe("pip");
    expect(getCharacterIntentProfile("Milo Otter").id).toBe("milo");
    expect(getCharacterIntentProfile(" Wren Otter ").id).toBe("wren");
    expect(getCharacterIntentProfile("Rook Fox").id).toBe("rook");
    expect(getCharacterIntentProfile("fox").id).toBe("rook");
    expect(getCharacterIntentProfile("badger").id).toBe("oren");
    expect(getCharacterIntentProfile("rabbit").id).toBe("finch");
    expect(getCharacterIntentProfile("hedgehog").id).toBe("milo");
    expect(getCharacterIntentProfile("otter").id).toBe("rook");
  });

  it("starts the hearth family discovered and keeps Rook as an unpainted Stranger", () => {
    for (const id of HEARTH_FAMILY_IDS) {
      const state = stepCharacterIntent(base({ characterId: id }));
      expect(state.discovered).toBe(true);
    }
    const rook = stepCharacterIntent(
      base({ characterId: "rook", position: { gx: 16, gz: 16 } })
    );
    expect(rook.discovered).toBe(false);
    expect(rook.mood).toBe("worried_guarded");

    expect(
      stepCharacterIntent(
        base({ characterId: "rook", spotted: true, position: { gx: 16, gz: 16 } })
      ).discovered
    ).toBe(true);
    expect(
      stepCharacterIntent(
        base({ characterId: "rook", colored: true, position: { gx: 16, gz: 16 } })
      ).discovered
    ).toBe(true);
    expect(
      stepCharacterIntent(
        base({ characterId: "rook", inkOnly: false, position: { gx: 16, gz: 16 } })
      ).discovered
    ).toBe(true);
    expect(
      stepCharacterIntent(
        base({ characterId: "rook", inkOnly: true, position: { gx: 16, gz: 16 } })
      ).discovered
    ).toBe(false);
  });

  it("blooms Rook into color when the live world already carries a bridge crossing", () => {
    const bridged = createStarterVillage("meadow_island", 7);
    const founding = createFoundingVillage(42);
    const bridgedState = stepCharacterIntent({
      characterId: "rook",
      world: bridged,
      position: { gx: 16, gz: 16 },
    });
    const foundingState = stepCharacterIntent({
      characterId: "rook",
      world: founding,
      position: { gx: 18, gz: 18 },
    });
    expect(bridgedState.discovered).toBe(true);
    expect(foundingState.discovered).toBe(false);
  });
});

describe("daily intent loop beats", () => {
  it("returns a bounded, expression-mapped state deterministically for every character", () => {
    for (const id of NEW_CAST_CHARACTER_IDS) {
      const first = stepCharacterIntent(base({ characterId: id }));
      const second = stepCharacterIntent(base({ characterId: id }));
      expect(first).toEqual(second);
      expect(CHARACTER_INTENT_IDS).toContain(first.intent);
      expect(INTENT_TARGET_KINDS).toContain(first.targetKind);
      expect(CHARACTER_EXPRESSIONS).toContain(first.mood);
      expect(first.beat.length).toBeGreaterThan(8);
      expect(first.reaction.length).toBeGreaterThan(8);
      expect(first.urgency).toBeGreaterThanOrEqual(0);
      expect(first.urgency).toBeLessThanOrEqual(1);
      expect(Number.isFinite(first.urgency)).toBe(true);
    }
  });

  it("gives Oren, Clara, Finch, Pip, Milo, Wren and Rook distinct active beats", () => {
    const oren = stepCharacterIntent(
      base({ characterId: "oren", hearths: [{ gx: 7, gz: 6 }] })
    );
    expect(oren.intent).toBe("tend_hearth");
    expect(oren.targetKind).toBe("hearth");
    expect(oren.mood).toBe("warm_soft");
    expect(oren.beat).toMatch(/valley map/i);

    const clara = stepCharacterIntent(
      base({ characterId: "clara", hearths: [{ gx: 7, gz: 6 }] })
    );
    expect(clara.intent).toBe("tend_hearth");
    expect(clara.targetKind).toBe("hearth");
    expect(clara.beat).toMatch(/hearth/i);

    const finch = stepCharacterIntent(
      base({
        characterId: "finch",
        fogLevel: 0.3,
        bridges: [{ gx: 7, gz: 6 }],
      })
    );
    expect(finch.intent).toBe("drift_to_bridge");
    expect(finch.targetKind).toBe("bridge");
    expect(finch.beat).toMatch(/bridge|river/i);

    const pip = stepCharacterIntent(
      base({
        characterId: "pip",
        fogLevel: 0.3,
        bridges: [{ gx: 7, gz: 6 }],
      })
    );
    expect(pip.intent).toBe("drift_to_bridge");
    expect(pip.targetKind).toBe("bridge");
    expect(pip.beat).toMatch(/far shore/i);

    const milo = stepCharacterIntent(
      base({
        characterId: "milo",
        workshops: [{ gx: 7, gz: 6 }],
      })
    );
    expect(milo.intent).toBe("tinker_workshop");
    expect(milo.targetKind).toBe("workshop");
    expect(milo.beat).toMatch(/faded outline/i);

    const wren = stepCharacterIntent(
      base({ characterId: "wren", paths: [{ gx: 7, gz: 6 }] })
    );
    expect(wren.intent).toBe("fetch_kin");
    expect(wren.targetKind).toBe("companion");
    expect(wren.beat).toMatch(/reeds/i);

    const rook = stepCharacterIntent(
      base({ characterId: "rook", fogLevel: 0.7, position: { gx: 16, gz: 16 } })
    );
    expect(rook.intent).toBe("pace_fog_edge");
    expect(rook.targetKind).toBe("fog_edge");
    expect(rook.beat).toMatch(/sepia mist/i);

    const gathering = stepCharacterIntent(
      base({
        characterId: "oren",
        others: [{ id: "clara", position: { gx: 7, gz: 6 } }],
      })
    );
    expect(gathering.intent).toBe("gather_shared");
    expect(gathering.targetKind).toBe("companion");
  });

  it("raises Finch's urgency near the Pale Fog and paces the fog edge when no bridge is near", () => {
    const calm = stepCharacterIntent(
      base({ characterId: "finch", fogLevel: 0.15 })
    );
    const foggy = stepCharacterIntent(
      base({ characterId: "finch", fogLevel: 0.85, nearFog: true })
    );
    expect(foggy.intent).toBe("pace_fog_edge");
    expect(foggy.targetKind).toBe("fog_edge");
    expect(foggy.urgency).toBeGreaterThan(calm.urgency);
    expect(foggy.urgency).toBeLessThanOrEqual(1);
  });

  it("turns Rook toward a lantern bordering the fog and keeps him lingering in the mist otherwise", () => {
    const pacing = stepCharacterIntent(
      base({ characterId: "rook", fogLevel: 0.7, position: { gx: 16, gz: 16 } })
    );
    expect(pacing.intent).toBe("pace_fog_edge");
    expect(pacing.targetKind).toBe("fog_edge");
    expect(pacing.beat).toMatch(/sepia mist/i);

    const lit = stepCharacterIntent(
      base({
        characterId: "rook",
        fogLevel: 0.7,
        position: { gx: 16, gz: 16 },
        lanterns: [{ gx: 17, gz: 16 }],
      })
    );
    expect(lit.intent).toBe("seek_lantern");
    expect(lit.targetKind).toBe("lantern");
    expect(lit.beat).toMatch(/lantern/i);
    expect(lit.beat).toMatch(/sepia mist/i);
  });

  it("makes Oren avoid Rook with higher urgency and react to a nearby rival position", () => {
    const calm = stepCharacterIntent(
      base({ characterId: "oren", fogLevel: 0.15, hearths: [{ gx: 5, gz: 6 }] })
    );
    const rival = stepCharacterIntent(
      base({
        characterId: "oren",
        fogLevel: 0.15,
        hearths: [{ gx: 5, gz: 6 }],
        characters: [
          { id: "oren", position: { gx: 6, gz: 6 } },
          { id: "rook", position: { gx: 7, gz: 6 } },
        ],
      })
    );
    expect(rival.intent).toBe("avoid_rival");
    expect(rival.targetKind).toBe("porch");
    expect(rival.beat).toContain("Rook");
    expect(rival.urgency).toBeGreaterThan(calm.urgency);
    expect(rival.mood).toBe("worried_guarded");
  });

  it("reacts to real grid tiles around the town hall", () => {
    const world = createFoundingVillage(42);
    const hall = world.buildings.town_center!;
    const oren = stepCharacterIntent({
      characterId: "oren",
      world,
      position: { gx: hall.gx, gz: hall.gz },
    });
    expect(oren.intent).toBe("tend_hearth");
    expect(oren.discovered).toBe(true);
    expect(oren.mood).toBe("warm_soft");
  });
});

describe("real-time paint adaptation and reaction beats", () => {
  it("shifts Finch at a new bridge and waves Clara and Oren toward a new lantern", () => {
    const before = stepCharacterIntent(
      base({ characterId: "finch", fogLevel: 0.25 })
    );
    expect(before.intent).toBe("gather_shared");

    const after = stepCharacterIntent(
      base({
        characterId: "finch",
        fogLevel: 0.25,
        bridges: [{ gx: 7, gz: 6 }],
        previousIntent: before.intent,
      })
    );
    expect(after.intent).toBe("drift_to_bridge");
    expect(after.changed).toBe(true);
    expect(after.targetKind).toBe("bridge");

    const lit = resolveCharacterReaction(before, {
      kind: "lantern",
      position: { gx: 7, gz: 6 },
      nearBridge: true,
    });
    expect(lit.intent).toBe("seek_lantern");
    expect(lit.changed).toBe(true);
    expect(lit.reaction).toContain("Finch");
    expect(lit.reaction).toContain("lantern");
    expect(lit.reaction).toContain("Clara");
    expect(lit.reaction).toContain("Oren");
  });

  it("adapts to a painted garden, path and market without a modal", () => {
    const orenBefore = stepCharacterIntent(
      base({ characterId: "oren", fogLevel: 0.15 })
    );
    const garden = stepCharacterIntent(
      base({
        characterId: "oren",
        fogLevel: 0.15,
        previousIntent: orenBefore.intent,
        painted: { kind: "garden", position: { gx: 7, gz: 6 } },
      })
    );
    expect(garden.intent).toBe("tend_garden");
    expect(garden.changed).toBe(true);
    expect(garden.targetKind).toBe("porch");
    expect(garden.reaction).toContain("garden");

    const finchBefore = stepCharacterIntent(
      base({ characterId: "finch", fogLevel: 0.2 })
    );
    const path = stepCharacterIntent(
      base({
        characterId: "finch",
        fogLevel: 0.2,
        previousIntent: finchBefore.intent,
        paths: [{ gx: 7, gz: 6 }],
      })
    );
    expect(path.intent).toBe("fetch_kin");
    expect(path.changed).toBe(true);
    expect(path.reaction).toContain("path");

    const miloBefore = stepCharacterIntent(
      base({ characterId: "milo", fogLevel: 0.2 })
    );
    expect(miloBefore.intent).toBe("tend_hearth");
    const market = stepCharacterIntent(
      base({
        characterId: "milo",
        fogLevel: 0.2,
        previousIntent: miloBefore.intent,
        painted: {
          kind: "building",
          buildingKind: "market",
          position: { gx: 7, gz: 6 },
        },
      })
    );
    expect(market.changed).toBe(true);
    expect(market.reaction).toContain("Milo");
    expect(market.reaction).toMatch(/market|workshop/i);
  });

  it("steps Rook closer when a lantern borders the fog", () => {
    const before = stepCharacterIntent(
      base({ characterId: "rook", fogLevel: 0.75, position: { gx: 16, gz: 16 } })
    );
    expect(before.intent).toBe("pace_fog_edge");
    const next = resolveCharacterReaction(before, {
      kind: "lantern",
      position: { gx: 17, gz: 16 },
    });
    expect(next.intent).toBe("seek_lantern");
    expect(next.discovered).toBe(true);
    expect(next.changed).toBe(true);
    expect(next.reaction).toContain("Rook");
    expect(next.reaction).toContain("steps closer");
    expect(next.reaction).toContain("lantern");
  });

  it("recognizes a painted feature emitted by a village command event", () => {
    const state = stepCharacterIntent(
      base({
        characterId: "pip",
        painted: {
          type: "paint_foliage",
          foliage: "flowers",
          cells: [{ gx: 7, gz: 6 }],
        },
      })
    );
    expect(state.intent).toBe("tend_garden");
    expect(state.targetKind).toBe("porch");
  });

  it("accepts a collected previous state and returns a reaction when the intent changes", () => {
    const first: CharacterIntentState = stepCharacterIntent(
      base({ characterId: "wren", fogLevel: 0.2 })
    );
    const changed = resolveCharacterReaction(
      first,
      base({
        characterId: "wren",
        fogLevel: 0.2,
        bridges: [{ gx: 7, gz: 6 }],
      })
    );
    expect(first.intent).toBe("fetch_kin");
    expect(changed.intent).toBe("drift_to_bridge");
    expect(changed.changed).toBe(true);
    expect(changed.previousIntent).toBe("fetch_kin");
    expect(changed.reaction).toContain("Wren");
  });

  it("supports positional world and character call shapes", () => {
    const world = createFoundingVillage(42);
    const state = stepCharacterIntent(world, "finch", { gx: 3, gz: 3 }, {
      fogLevel: 0.25,
    });
    expect(state.characterId).toBe("finch");
    expect(state.position).toEqual({ gx: 3, gz: 3 });
    expect(state.discovered).toBe(true);
    const fromCharacter = stepCharacterIntent("rook", {
      world,
      position: { gx: 17, gz: 17 },
      fogLevel: 0.7,
    });
    expect(fromCharacter.characterId).toBe("rook");
    expect(fromCharacter.intent).toBe("pace_fog_edge");
  });

  it("clamps invalid urgency readings and keeps input objects unmutated", () => {
    const input = base({
      characterId: "finch",
      fogLevel: Number.NaN,
      lanterns: [{ gx: 7, gz: 6 }],
    });
    const snapshot = JSON.stringify(input);
    const state = stepCharacterIntent(input);
    expect(Number.isFinite(state.urgency)).toBe(true);
    expect(state.urgency).toBeGreaterThanOrEqual(0);
    expect(state.urgency).toBeLessThanOrEqual(1);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

import { describe, expect, it } from "vitest";
import {
  CHARACTER_EXPRESSIONS,
  CHARACTER_FACE_BLINK_SLOT,
  CHARACTER_FACE_UV_REPEAT,
  CHARACTER_FACE_UV_SLOTS,
  LEGACY_CAST_IDS,
  VILLAGE_CHARACTER_REGISTRY,
  getCharacterSpec,
  getCharacterSpecByLegacyId,
  getExpressionUvOffset,
  getLegacyCastName,
  resolveCharacterExpression,
  resolveCharacterPostureOverlay,
  type CharacterSpec,
} from "../../index";

const specs = (): CharacterSpec[] => Object.values(VILLAGE_CHARACTER_REGISTRY);

describe("village character registry", () => {
  it("registers all seven locked saga cast members with unique ids and slots", () => {
    expect(specs()).toHaveLength(7);
    expect(specs().map((spec) => spec.name).sort()).toEqual(
      [
        "Clara",
        "Finch",
        "Milo",
        "Oren",
        "Pip",
        "Rook",
        "Wren",
      ].sort()
    );
    expect(new Set(specs().map((spec) => spec.id)).size).toBe(7);
    expect(new Set(specs().map((spec) => spec.glbSlot)).size).toBe(7);
    expect(new Set(specs().map((spec) => spec.propKind)).size).toBe(7);

    expect(getCharacterSpec("oren")).toMatchObject({
      name: "Oren",
      species: "hare",
      heightMeters: 0.86,
      pigmentHex: "#73513a",
      phase: "phase2",
      legacyCastId: "badger",
    });
    expect(getCharacterSpec(" Finch ")).toMatchObject({
      name: "Finch",
      species: "hare",
      heightMeters: 0.78,
      pigmentHex: "#913d28",
      phase: "phase1",
      legacyCastId: "rabbit",
    });
    expect(getCharacterSpec("milo")).toMatchObject({
      name: "Milo",
      species: "otter",
      heightMeters: 0.72,
      pigmentHex: "#bd8949",
      phase: "phase1",
      legacyCastId: "hedgehog",
    });
    expect(getCharacterSpec("rook")).toMatchObject({
      name: "Rook",
      species: "fox",
      heightMeters: 0.84,
      pigmentHex: "#517783",
      phase: "phase1",
      legacyCastId: "otter",
    });
    expect(getCharacterSpec("clara")).toMatchObject({
      name: "Clara",
      species: "hare",
      heightMeters: 0.82,
      phase: "saga",
    });
    expect(getCharacterSpec("pip")).toMatchObject({
      name: "Pip",
      species: "hare",
      heightMeters: 0.52,
      phase: "saga",
    });
    expect(getCharacterSpec("wren")).toMatchObject({
      name: "Wren",
      species: "otter",
      heightMeters: 0.62,
      phase: "saga",
    });
    expect(getCharacterSpec("unknown")).toBeUndefined();
    expect(getCharacterSpec(undefined)).toBeUndefined();
  });

  it("keeps every locked character's cadence finite and in a usable range", () => {
    for (const spec of specs()) {
      expect(spec.role.length).toBeGreaterThan(4);
      expect(spec.pigmentHex).toMatch(/^#[0-9a-f]{6}$/);
      expect(spec.heightMeters).toBeGreaterThan(0.4);
      expect(spec.heightMeters).toBeLessThanOrEqual(1);
      expect(spec.cadence.strideSpeed).toBeGreaterThan(0.7);
      expect(spec.cadence.strideSpeed).toBeLessThan(1.3);
      expect(spec.cadence.bounce).toBeGreaterThan(0.4);
      expect(spec.cadence.bounce).toBeLessThan(1.3);
      expect(spec.cadence.earDroopBias).toBeGreaterThanOrEqual(0);
      expect(spec.cadence.earDroopBias).toBeLessThan(0.5);
      expect(spec.cadence.shoulderHunchBias).toBeGreaterThanOrEqual(0);
      expect(spec.cadence.shoulderHunchBias).toBeLessThan(0.5);
      expect(spec.cadence.lookAtResponsiveness).toBeGreaterThan(0);
      expect(spec.cadence.lookAtResponsiveness).toBeLessThanOrEqual(1);
      expect(["phase1", "phase2", "saga"]).toContain(spec.phase);
    }
  });

  it("resolves every live Phase 1/2 legacy cast id to its locked character", () => {
    expect(LEGACY_CAST_IDS).toEqual(["rabbit", "hedgehog", "otter", "badger"]);
    expect(getCharacterSpecByLegacyId("rabbit")).toBe(
      getCharacterSpec("finch")
    );
    expect(getCharacterSpecByLegacyId("hedgehog")).toBe(
      getCharacterSpec("milo")
    );
    expect(getCharacterSpecByLegacyId("otter")).toBe(
      getCharacterSpec("rook")
    );
    expect(getCharacterSpecByLegacyId("badger")).toBe(
      getCharacterSpec("oren")
    );
    expect(getCharacterSpecByLegacyId(" Otter ")).toBe(
      getCharacterSpec("rook")
    );
    expect(getCharacterSpecByLegacyId("fox")).toBeUndefined();
    expect(getCharacterSpecByLegacyId(null)).toBeUndefined();
  });

  it("uses locked cast names for every internal legacy id in player-facing copy", () => {
    expect(getLegacyCastName("rabbit")).toBe("Finch");
    expect(getLegacyCastName("hedgehog")).toBe("Milo");
    expect(getLegacyCastName("otter")).toBe("Rook");
    expect(getLegacyCastName("badger")).toBe("Oren");
    expect(getLegacyCastName("unknown")).toBe("Neighbor");
    for (const id of LEGACY_CAST_IDS) {
      expect(getLegacyCastName(id)).not.toMatch(
        /Gideon|Mina|Bramble|Corbin|Alden|Tamsin|Rocco/i
      );
    }
    for (const spec of specs()) {
      expect(`${spec.name} ${spec.role}`).not.toMatch(
        /Gideon|Mina|Bramble|Corbin|Alden|Tamsin|Rocco/i
      );
    }
    expect(getCharacterSpec("pip")?.role).toContain("Rook");
  });
});

describe("watercolor character expression rules", () => {
  it("maps pigment state, pale fog and connection deterministically", () => {
    for (const pigmentState of ["crisp", "damp", "washed"] as const) {
      for (const fog of [0, 0.28, 0.4, 0.65, 0.95]) {
        for (const near of [false, true]) {
          const first = resolveCharacterExpression(pigmentState, fog, near);
          expect(CHARACTER_EXPRESSIONS).toContain(first);
          expect(resolveCharacterExpression(pigmentState, fog, near)).toBe(
            first
          );
        }
      }
    }

    // The waiting/washed stranger guards their face regardless of weather.
    expect(resolveCharacterExpression("washed", 0, true)).toBe(
      "worried_guarded"
    );
    expect(resolveCharacterExpression("washed", 0.9, false)).toBe(
      "worried_guarded"
    );
    // Heavy fog guards even a crisp character.
    expect(resolveCharacterExpression("crisp", 0.7, true)).toBe(
      "worried_guarded"
    );
    // A crisp character beside a bridge or neighbor warms; alone in clear air rests.
    expect(resolveCharacterExpression("crisp", 0.2, true)).toBe("warm_soft");
    expect(resolveCharacterExpression("crisp", 0.2, false)).toBe("neutral");
    // Damp pigment looks outward when connected, guarded when alone.
    expect(resolveCharacterExpression("damp", 0.3, true)).toBe(
      "curious_wide"
    );
    expect(resolveCharacterExpression("damp", 0.3, false)).toBe(
      "worried_guarded"
    );
    expect(resolveCharacterExpression("damp", 0.5, false)).toBe(
      "worried_guarded"
    );
    expect(resolveCharacterExpression("crisp", 0.45, false)).toBe(
      "curious_wide"
    );
  });

  it("clamps invalid fog readings instead of producing NaN", () => {
    expect(resolveCharacterExpression("crisp", Number.NaN, false)).toBe(
      "neutral"
    );
    expect(resolveCharacterExpression("crisp", -4, true)).toBe("warm_soft");
    expect(resolveCharacterExpression("crisp", 4, true)).toBe(
      "worried_guarded"
    );
  });
});

describe("procedural posture overlay", () => {
  it("layers pigment state onto each character's authored cadence", () => {
    const finch = getCharacterSpec("finch")!;
    const crisp = resolveCharacterPostureOverlay(finch, "crisp");
    const damp = resolveCharacterPostureOverlay(finch, "damp");
    const washed = resolveCharacterPostureOverlay(finch, "washed");

    expect(crisp).toEqual({
      earDroopRad: finch.cadence.earDroopBias,
      shoulderHunchRad: finch.cadence.shoulderHunchBias,
      strideScale: finch.cadence.strideSpeed,
      bounceScale: finch.cadence.bounce,
    });
    expect(damp.strideScale).toBeLessThan(crisp.strideScale);
    expect(washed.strideScale).toBeLessThan(damp.strideScale);
    expect(damp.bounceScale).toBeLessThan(crisp.bounceScale);
    expect(washed.bounceScale).toBeLessThan(damp.bounceScale);
    expect(damp.earDroopRad).toBeGreaterThan(crisp.earDroopRad);
    expect(washed.earDroopRad).toBeGreaterThan(damp.earDroopRad);
    expect(damp.shoulderHunchRad).toBeGreaterThan(crisp.shoulderHunchRad);
    expect(washed.shoulderHunchRad).toBeGreaterThan(damp.shoulderHunchRad);

    const rook = resolveCharacterPostureOverlay(
      getCharacterSpec("rook")!,
      "crisp"
    );
    const pip = resolveCharacterPostureOverlay(
      getCharacterSpec("pip")!,
      "crisp"
    );
    expect(rook.earDroopRad).toBeGreaterThan(pip.earDroopRad);
    expect(rook.shoulderHunchRad).toBeGreaterThan(pip.shoulderHunchRad);
    expect(pip.strideScale).toBeGreaterThan(rook.strideScale);
    expect(pip.bounceScale).toBeGreaterThan(rook.bounceScale);
  });

  it("is pure and deterministic across repeated readings", () => {
    const spec = getCharacterSpec("oren")!;
    const before = JSON.stringify(spec);
    const first = resolveCharacterPostureOverlay(spec, "damp");
    for (let i = 0; i < 5; i += 1) {
      expect(resolveCharacterPostureOverlay(spec, "damp")).toEqual(first);
    }
    expect(JSON.stringify(spec)).toBe(before);
    for (const value of Object.values(first)) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });
});

describe("watercolor expression UV strip", () => {
  it("assigns one horizontal slot per expression plus a blink slot", () => {
    expect(CHARACTER_FACE_UV_SLOTS).toBe(5);
    expect(CHARACTER_FACE_BLINK_SLOT).toBe(4);
    expect(CHARACTER_FACE_UV_REPEAT).toBeCloseTo(0.2, 10);

    const expressionOffsets = CHARACTER_EXPRESSIONS.map(
      (expression) => getExpressionUvOffset(expression, false)
    );
    expect(new Set(expressionOffsets.map((uv) => uv.offsetX)).size).toBe(4);
    for (const uv of expressionOffsets) {
      expect(uv.repeatX).toBeCloseTo(0.2, 10);
      expect(uv.offsetX).toBeGreaterThanOrEqual(0);
      expect(uv.offsetX).toBeLessThan(1);
      expect(uv.offsetX + uv.repeatX).toBeLessThanOrEqual(1);
    }

    const blink = getExpressionUvOffset("neutral", true);
    expect(blink.offsetX).toBeCloseTo(0.8, 10);
    expect(blink.repeatX).toBeCloseTo(0.2, 10);
    expect(blink.offsetX).toBeGreaterThan(
      Math.max(...expressionOffsets.map((uv) => uv.offsetX))
    );
    expect(getExpressionUvOffset("warm_soft", true)).toEqual(blink);
    expect(
      getExpressionUvOffset(
        "not-a-real-expression" as (typeof CHARACTER_EXPRESSIONS)[number],
        false
      )
    ).toEqual(getExpressionUvOffset("neutral", false));
  });
});

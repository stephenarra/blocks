import { describe, expect, it } from "vitest";
import {
  applyCommand,
  applyCommandToYDoc,
  BUILTIN_GAUNTLET_OPPONENTS,
  createDefaultEnvironmentField,
  createDefaultPart,
  createDefaultSceneState,
  createEmptyYDoc,
  createWireSignalState,
  decodeSceneState,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  evaluateWireMode,
  extractContraptionAssembly,
  generateDailyGauntlet,
  getDailyGauntletBracket,
  getPartDefinition,
  getPartSensorConfig,
  migrateSceneState,
  readSceneStateFromYDoc,
  resolveSmartWirePorts,
  sampleEnvironmentFieldAt,
  trialEnvironmentToField,
} from "../index";

describe("Issue #29 — Intuitive Wire, Sensor & EnvironmentField primitives", () => {
  it("registers the 5 intuitive trigger part kinds with smart ports and defaults", () => {
    const kinds = [
      "proximity_eye",
      "touch_bumper",
      "tilt_sensor",
      "timer_pulse",
      "altitude_sensor",
    ] as const;

    for (const kind of kinds) {
      const def = getPartDefinition(kind);
      expect(def.kind).toBe(kind);
      expect(def.ports?.some((p) => p.kind === "signal_out")).toBe(true);
    }

    const eyePart = createDefaultPart({
      kind: "proximity_eye",
      position: [0, 1, 0],
      color: "#38BDF8",
      layer: DEFAULT_LAYER_ID,
    });
    const cfg = getPartSensorConfig(eyePart);
    expect(cfg.target).toBe("rival");
    expect(cfg.mode).toBe("while_active");
    expect(cfg.fov).toBeLessThan(180);
    expect(cfg.range).toBeGreaterThan(2);
  });

  it("auto-binds Trigger -> Action ports with 1-drag direction normalization", () => {
    const eye = createDefaultPart({
      kind: "proximity_eye",
      position: [0, 1, 0],
      color: "#38BDF8",
      layer: DEFAULT_LAYER_ID,
      props: { target: "rival", mode: "pulse", range: 8, fov: 65 },
    });
    const thruster = createDefaultPart({
      kind: "thruster",
      position: [0, 1, 2],
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
    });

    // Forward drag: Trigger -> Action
    const fwd = resolveSmartWirePorts("p_eye", eye, "p_thr", thruster);
    expect(fwd.fromPartId).toBe("p_eye");
    expect(fwd.toPartId).toBe("p_thr");
    expect(fwd.fromPort).toBe("out");
    expect(fwd.toPort).toBe("trigger");
    expect(fwd.condition?.target).toBe("rival");
    expect(fwd.condition?.mode).toBe("pulse");

    // Reversed drag: Action -> Trigger automatically normalizes to Trigger -> Action
    const rev = resolveSmartWirePorts("p_thr", thruster, "p_eye", eye);
    expect(rev.fromPartId).toBe("p_eye");
    expect(rev.toPartId).toBe("p_thr");
    expect(rev.fromPort).toBe("out");
    expect(rev.toPort).toBe("trigger");

    // Multi-input logic gate picks first open port (in_a then in_b)
    const gate = createDefaultPart({
      kind: "and_gate",
      position: [2, 1, 0],
      color: "#94A3B8",
      layer: DEFAULT_LAYER_ID,
    });
    const first = resolveSmartWirePorts("p_eye", eye, "p_gate", gate, []);
    expect(first.toPort).toBe("in_a");
    const second = resolveSmartWirePorts("p_eye", eye, "p_gate", gate, [
      {
        id: "w1",
        fromPartId: "other",
        toPartId: "p_gate",
        toPort: "in_a",
      },
    ]);
    expect(second.toPort).toBe("in_b");
  });

  it("evaluates while_active, pulse, toggle, and invert wire modes deterministically", () => {
    // while_active
    const sWhile = createWireSignalState();
    expect(evaluateWireMode(false, "while_active", sWhile, 0.1)).toBe(false);
    expect(evaluateWireMode(true, "while_active", sWhile, 0.1)).toBe(true);
    expect(evaluateWireMode(false, "while_active", sWhile, 0.1)).toBe(false);

    // invert
    const sInv = createWireSignalState();
    expect(evaluateWireMode(false, "invert", sInv, 0.1)).toBe(true);
    expect(evaluateWireMode(true, "invert", sInv, 0.1)).toBe(false);

    // toggle
    const sTog = createWireSignalState();
    expect(evaluateWireMode(false, "toggle", sTog, 0.1)).toBe(false);
    expect(evaluateWireMode(true, "toggle", sTog, 0.1)).toBe(true);
    expect(evaluateWireMode(true, "toggle", sTog, 0.1)).toBe(true);
    expect(evaluateWireMode(false, "toggle", sTog, 0.1)).toBe(true);
    expect(evaluateWireMode(true, "toggle", sTog, 0.1)).toBe(false);

    // pulse (1.0s)
    const sPulse = createWireSignalState();
    expect(evaluateWireMode(false, "pulse", sPulse, 0.1, 1.0)).toBe(false);
    expect(evaluateWireMode(true, "pulse", sPulse, 0.1, 1.0)).toBe(true);
    expect(evaluateWireMode(false, "pulse", sPulse, 0.5, 1.0)).toBe(true);
    expect(evaluateWireMode(false, "pulse", sPulse, 0.6, 1.0)).toBe(false);
  });

  it("samples all 5 localized EnvironmentZone kinds accurately and preserves them across Yjs round-trip", () => {
    const field = createDefaultEnvironmentField({
      gravity: -10,
      wind: [1, 0, 0],
      zones: [
        {
          id: "z_wind",
          kind: "wind_tunnel",
          center: [0, 2, 0],
          halfExtents: [3, 2, 3],
          vector: [12, 0, 0],
        },
        {
          id: "z_up",
          kind: "updraft",
          center: [10, 3, 0],
          halfExtents: [2, 3, 2],
          intensity: 20,
        },
        {
          id: "z_ice",
          kind: "ice_patch",
          center: [-10, 0, 0],
          halfExtents: [3, 1, 3],
          intensity: 0.06,
        },
        {
          id: "z_water",
          kind: "water_plane",
          center: [0, 0, 10],
          halfExtents: [4, 1, 4],
          vector: [0, 0, -3],
        },
        {
          id: "z_lowg",
          kind: "low_gravity",
          center: [0, 2, -10],
          halfExtents: [3, 3, 3],
          intensity: 0.3,
        },
      ],
    });

    expect(sampleEnvironmentFieldAt(field, [0, 2, 0]).wind[0]).toBe(13);
    expect(sampleEnvironmentFieldAt(field, [10, 3, 0]).updraftLift).toBe(20);
    expect(sampleEnvironmentFieldAt(field, [-10, 0, 0]).surfaceFriction).toBeCloseTo(0.06);
    expect(sampleEnvironmentFieldAt(field, [0, 0, 10]).inWater).toBe(true);
    expect(sampleEnvironmentFieldAt(field, [0, 0, 10]).waterCurrent[2]).toBe(-3);
    expect(sampleEnvironmentFieldAt(field, [0, 2, -10]).gravity).toBeCloseTo(-3);

    // Outside all zones -> base values
    const outside = sampleEnvironmentFieldAt(field, [50, 50, 50]);
    expect(outside.gravity).toBe(-10);
    expect(outside.wind).toEqual([1, 0, 0]);
    expect(outside.inWater).toBe(false);

    // Yjs command & encode/decode round-trip + update_wire
    const ydoc = createEmptyYDoc();
    const addA = applyCommandToYDoc(ydoc, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#38BDF8",
      kind: "proximity_eye",
      layer: DEFAULT_LAYER_ID,
    });
    const addB = applyCommandToYDoc(ydoc, {
      type: "add_parts",
      positions: [[0, 0, 2]],
      color: "#F97316",
      kind: "thruster",
      layer: DEFAULT_LAYER_ID,
    });
    const wireRes = applyCommandToYDoc(ydoc, {
      type: "add_wire",
      fromPartId: addA.createdPartIds[0]!,
      toPartId: addB.createdPartIds[0]!,
      fromPort: "out",
      toPort: "trigger",
      condition: { target: "rival", mode: "while_active", range: 7, fov: 70 },
    });
    const wireId = wireRes.createdWireIds![0]!;
    applyCommandToYDoc(ydoc, {
      type: "update_wire",
      id: wireId,
      patch: { condition: { mode: "pulse", pulseDurationSec: 1.5 } },
    });
    applyCommandToYDoc(ydoc, {
      type: "set_environment_field",
      field,
    });

    const readBack = readSceneStateFromYDoc(ydoc);
    expect(readBack.environmentField?.zones).toHaveLength(5);
    expect(readBack.wires?.[wireId]?.condition?.mode).toBe("pulse");
    expect(readBack.wires?.[wireId]?.condition?.pulseDurationSec).toBe(1.5);

    const encoded = encodeSceneState(readBack);
    const decoded = decodeSceneState(encoded);
    expect(decoded.environmentField?.zones).toHaveLength(5);
    expect(decoded.wires?.[wireId]?.condition?.target).toBe("rival");
    ydoc.destroy();

    // Backward compatibility: legacy v3 scene without environmentField or wire.condition
    const legacy = migrateSceneState(createDefaultSceneState());
    expect(legacy.version).toBe(3);
    expect(legacy.environmentField).toBeUndefined();

    // TrialEnvironment conversion bridge
    const converted = trialEnvironmentToField({
      gravity: -10.5,
      wind: [8, 0, 0],
      airDensity: 1.0,
      surfaceFriction: 0.5,
      updrafts: [{ center: [0, 0, 0], radius: 3, height: 6, lift: 18 }],
    });
    expect(converted.zones).toHaveLength(1);
    expect(converted.zones[0]?.kind).toBe("updraft");
  });

  it("generates deterministic Daily Physics Gauntlet seeds, brackets, and assemblies", () => {
    const dayA1 = generateDailyGauntlet("2026-12-02");
    const dayA2 = generateDailyGauntlet("2026-12-02");
    const dayB = generateDailyGauntlet("2026-12-03");

    expect(dayA1).toEqual(dayA2);
    expect(dayA1.seed).not.toBe(dayB.seed);
    expect(dayA1.partBudget).toBeGreaterThanOrEqual(14);
    expect(dayA1.partBudget).toBeLessThanOrEqual(22);
    expect(dayA1.environmentField.zones.length).toBeGreaterThanOrEqual(1);

    const bracket1 = getDailyGauntletBracket("2026-12-02");
    const bracket2 = getDailyGauntletBracket("2026-12-02");
    expect(bracket1.map((b) => b.id)).toEqual(bracket2.map((b) => b.id));
    expect(bracket1.length).toBe(BUILTIN_GAUNTLET_OPPONENTS.length);

    // Extract assembly from SceneState centers parts around X/Z=0 and preserves valid wires
    const scene = createDefaultSceneState();
    const r1 = applyCommand(scene, {
      type: "add_parts",
      positions: [[4, 2, 6]],
      color: "#38BDF8",
      kind: "proximity_eye",
      layer: DEFAULT_LAYER_ID,
    });
    const r2 = applyCommand(scene, {
      type: "add_parts",
      positions: [[6, 2, 6]],
      color: "#F97316",
      kind: "thruster",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(scene, {
      type: "add_wire",
      fromPartId: r1.createdPartIds[0]!,
      toPartId: r2.createdPartIds[0]!,
      condition: { mode: "while_active" },
    });

    const extracted = extractContraptionAssembly(scene, "Test Bot");
    expect(Object.keys(extracted.assembly.parts)).toHaveLength(2);
    expect(Object.keys(extracted.wires)).toHaveLength(1);
    const ys = Object.values(extracted.assembly.parts).map((p) => p.position[1]);
    expect(Math.min(...ys)).toBe(0);
  });
});

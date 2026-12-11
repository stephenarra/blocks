import { describe, expect, it } from "vitest";
import {
  analyzePhysicsCoach,
  analyzeShipDiagnostics,
  applyCoachPatchToParts,
  applyCommand,
  assemblyToStampDefinition,
  buildContraptionFromPrompt,
  CommandSchema,
  createDefaultPart,
  createDefaultSceneState,
  createKitbashAssemblyFromSelection,
  createSocketStampCommand,
  CREATURE_PART_KINDS,
  DECAL_IDS,
  decodeSceneState,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  evaluateRigPose,
  getAutoRotationForNormal,
  getOpenSockets,
  getPartDefinition,
  getRigDefinition,
  MECHANICAL_PART_KINDS,
  PartSchema,
  partRegistry,
  type Part,
} from "../index";

describe("Expressive Parts, Mechanical Attachments, Decals & Rigs", () => {
  it("registers all expressive creature and mechanical parts with ports and physics", () => {
    for (const kind of [...CREATURE_PART_KINDS, ...MECHANICAL_PART_KINDS]) {
      expect(partRegistry.has(kind)).toBe(true);
      const def = getPartDefinition(kind);
      expect(def.ports && def.ports.length).toBeGreaterThan(0);
      expect(def.physics.mass).toBeGreaterThan(0);
    }

    expect(getPartDefinition("sawblade").defaultBehaviors?.[0]?.type).toBe("sawblade");
    expect(getPartDefinition("flipper_arm").defaultBehaviors?.[0]?.type).toBe("flipper");
    expect(getPartDefinition("drill_cone").defaultBehaviors?.[0]?.type).toBe("drill");
    expect(getPartDefinition("booster_xl").defaultBehaviors?.[0]?.type).toBe("thruster");
    expect(getPartDefinition("booster_xl").ship?.thrust).toBeGreaterThan(
      getPartDefinition("thruster").ship?.thrust ?? 0
    );
  });

  it("auto-orients directional creature and mechanical parts along surface normals", () => {
    expect(getAutoRotationForNormal("sawblade", [0, 0, -1])).toEqual([0, 0, 0]);
    expect(getAutoRotationForNormal("sawblade", [0, 0, 1])).toEqual([0, 2, 0]);
    expect(getAutoRotationForNormal("booster_xl", [0, 0, 1])).toEqual([0, 0, 0]);
    expect(getAutoRotationForNormal("dorsal_fin", [0, 1, 0])).toEqual([0, 0, 0]);
  });

  it("supports optional backward-compatible decals across schema, commands, and Yjs codec", () => {
    // Legacy part without decal still parses cleanly
    const legacy = PartSchema.parse({
      position: [0, 0, 0],
      color: "#3C82F6",
      layer: DEFAULT_LAYER_ID,
      kind: "cube",
      material: "matte",
      rotation: [0, 0, 0],
    });
    expect(legacy.decal).toBeUndefined();

    // All 7 decals validate and round-trip through Yjs encoding
    const scene = createDefaultSceneState();
    DECAL_IDS.forEach((decal, idx) => {
      applyCommand(scene, {
        type: "add_parts",
        positions: [[idx, 0, 0]],
        color: "#475569",
        layer: DEFAULT_LAYER_ID,
        kind: "hull",
        decal,
      });
    });

    const encoded = encodeSceneState(scene);
    const decoded = decodeSceneState(encoded);
    const decodedDecals = Object.values(decoded.parts).map((p) => p.decal);
    for (const decal of DECAL_IDS) {
      expect(decodedDecals).toContain(decal);
    }
  });

  it("registers and evaluates procedural rigs for mechanical toy parts", () => {
    for (const rigId of ["sawblade", "flipper_arm", "drill_cone", "booster_xl"]) {
      const rig = getRigDefinition(rigId);
      expect(rig).not.toBeNull();
      const pose0 = evaluateRigPose(rig!, { timeSec: 0, speed: 2 });
      const pose1 = evaluateRigPose(rig!, { timeSec: 0.5, speed: 2 });
      expect(Object.keys(pose1).length).toBeGreaterThanOrEqual(2);
      expect(pose1).not.toEqual(pose0);
    }
  });
});

describe("Kitbash Assembly ('My Parts') & Socket Stamping", () => {
  it("normalizes selected parts into a reusable Kitbash Assembly and stamps onto open sockets", () => {
    const scene = createDefaultSceneState();
    const res1 = applyCommand(scene, {
      type: "add_parts",
      positions: [[3, 2, 4]],
      color: "#475569",
      layer: DEFAULT_LAYER_ID,
      kind: "hull",
      decal: "shark_gills",
    });
    const res2 = applyCommand(scene, {
      type: "add_parts",
      positions: [[3, 3, 4]],
      color: "#334155",
      layer: DEFAULT_LAYER_ID,
      kind: "dorsal_fin",
    });

    const selectedIds = [...res1.createdPartIds, ...res2.createdPartIds];
    const assembly = createKitbashAssemblyFromSelection(
      "Shark Fin Pod",
      scene.parts,
      selectedIds
    );
    expect(assembly).not.toBeNull();
    expect(assembly!.tags).toContain("kitbash");
    const positions = Object.values(assembly!.parts).map((p) => p.position);
    expect(positions).toContainEqual([0, 0, 0]);
    expect(positions).toContainEqual([0, 1, 0]);

    const stamp = assemblyToStampDefinition(assembly!);
    expect(stamp.category).toBe("custom");
    expect(stamp.parts.some((p) => p.decal === "shark_gills")).toBe(true);

    // Stamp onto an open socket of a fresh cockpit scene
    const targetScene = createDefaultSceneState();
    applyCommand(targetScene, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#38BDF8",
      layer: DEFAULT_LAYER_ID,
      kind: "cockpit",
    });
    const sockets = getOpenSockets(targetScene.parts, "hull");
    const topSocket = sockets.find((s) => s.hostNormal[1] === 1);
    expect(topSocket).toBeDefined();

    const stampCmd = createSocketStampCommand(assembly!, topSocket!, {
      layer: DEFAULT_LAYER_ID,
    });
    expect(CommandSchema.safeParse(stampCmd).success).toBe(true);
    const stampRes = applyCommand(targetScene, stampCmd);
    expect(stampRes.changed).toBe(true);
    expect(stampRes.createdPartIds.length).toBe(2);
  });
});

describe("Prompt-to-Contraption & Closed-Loop Physics Coach", () => {
  it("builds a valid shark car with spinning sawblade and giant blue boosters that passes diagnostics", () => {
    const result = buildContraptionFromPrompt(
      "shark car with a spinning saw on the front and giant blue boosters"
    );

    expect(result.theme).toBe("shark");
    expect(result.commands.length).toBeGreaterThan(8);
    for (const cmd of result.commands) {
      expect(CommandSchema.safeParse(cmd).success).toBe(true);
    }

    const parts = Object.values(result.parts);
    expect(parts.some((p) => p.kind === "cockpit")).toBe(true);
    expect(parts.some((p) => p.kind === "sawblade")).toBe(true);
    expect(parts.some((p) => p.kind === "dorsal_fin")).toBe(true);
    expect(parts.some((p) => p.kind === "tail_fin")).toBe(true);
    expect(parts.some((p) => p.kind === "eye")).toBe(true);
    expect(parts.some((p) => p.kind === "fang")).toBe(true);
    expect(parts.some((p) => p.decal === "shark_gills")).toBe(true);
    expect(parts.some((p) => p.decal === "teeth_grille")).toBe(true);

    const boosters = parts.filter((p) => p.kind === "booster_xl");
    expect(boosters.length).toBe(2);
    for (const b of boosters) {
      expect(b.color).toBe("#2563EB");
    }

    // Must pass socket/ship diagnostics cleanly with zero warnings!
    const diag = analyzeShipDiagnostics(result.parts, "ports");
    expect(diag.hasCore).toBe(true);
    expect(diag.detachedIds).toEqual([]);
    expect(diag.blockedExhaustIds).toEqual([]);
    expect(Math.abs(diag.thrustImbalance)).toBeLessThan(0.1);
    expect(diag.readiness).toBe("ready");
  });

  it("diagnoses pitch/roll/blocked-exhaust failures and generates clickable Command patches", () => {
    // Contraption with a high rear booster and narrow base -> triggers pitch & wheelbase patches
    const parts: Record<string, Part> = {
      core: createDefaultPart({
        position: [0, 0, 0],
        color: "#38BDF8",
        layer: DEFAULT_LAYER_ID,
        kind: "cockpit",
      }),
      mast: createDefaultPart({
        position: [0, 1, 0],
        color: "#CBD5E1",
        layer: DEFAULT_LAYER_ID,
        kind: "cube",
      }),
      high_booster: createDefaultPart({
        position: [0, 1, 1],
        color: "#F97316",
        layer: DEFAULT_LAYER_ID,
        kind: "thruster",
      }),
    };

    const report = analyzePhysicsCoach(parts, {
      telemetry: {
        peakPitchTorque: 4.2,
        dominantPitchDir: 1,
        peakRollTorque: 2.1,
        comThrustMisalignmentY: 0.7,
        peakWindDrag: 15,
        outcome: "failed",
        outcomeReason: "Flipped backwards on ramp",
      },
    });

    expect(report.patches.length).toBeGreaterThanOrEqual(2);
    expect(report.patches.length).toBeLessThanOrEqual(3);
    const titles = report.patches.map((p) => p.title);
    expect(titles).toContain("Lower rear booster");
    expect(titles).toContain("Add nose weight");
    expect(report.offendingPartIds).toContain("high_booster");

    // Apply "Lower rear booster" patch and verify the booster actually moved down to y = 0
    const lowerPatch = report.patches.find((p) => p.id === "lower_rear_booster")!;
    const patchedParts = applyCoachPatchToParts(parts, lowerPatch);
    expect(patchedParts.high_booster?.position[1]).toBe(0);
  });
});

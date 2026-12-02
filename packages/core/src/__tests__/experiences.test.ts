import { describe, expect, it } from "vitest";
import {
  analyzeExperienceCompatibility,
  behaviorRegistry,
  capabilityRegistry,
  createDefaultPart,
  createDefaultSceneState,
  createTrialStarterParts,
  DEFAULT_LAYER_ID,
  experienceHasCapability,
  experienceProfileRegistry,
  getExperienceProfile,
  getPartDefinition,
  mergeProjectedPartsBack,
  projectSceneForProfile,
  resolveActiveBehaviors,
  sceneFromParts,
} from "../index";

describe("ExperienceProfile, Capabilities & Composable Behaviors", () => {
  it("registers all 9 ExperienceProfiles, workspace Capabilities, and object Behaviors cleanly", () => {
    const profiles = experienceProfileRegistry.list();
    expect(profiles.map((p) => p.id)).toEqual([
      "lite",
      "shipyard",
      "gauntlet",
      "defense",
      "party",
      "scrapyard_rumble",
      "toybox",
      "studio",
      "engineering",
    ]);

    for (const profile of profiles) {
      expect(["face", "socket", "grid"]).toContain(profile.snapMode);
      expect(["studio", "workshop", "space"]).toContain(profile.visualStyle);
    }

    const gauntlet = getExperienceProfile("gauntlet");
    expect(gauntlet.route).toBe("/gauntlet");
    expect(gauntlet.allowWires).toBe(true);
    expect(gauntlet.snapMode).toBe("socket");
    expect(gauntlet.visualStyle).toBe("workshop");
    expect(getExperienceProfile("shipyard").visualStyle).toBe("space");
    expect(getExperienceProfile("studio").snapMode).toBe("face");
    expect(getExperienceProfile("defense").snapMode).toBe("grid");

    // Workspace & engine Capabilities
    expect(capabilityRegistry.has("face_snap")).toBe(true);
    expect(capabilityRegistry.has("wire_connect")).toBe(true);
    expect(capabilityRegistry.has("environment_forces")).toBe(true);
    expect(capabilityRegistry.has("two_channel_arena")).toBe(true);

    expect(experienceHasCapability("lite", "environment_forces")).toBe(true);
    expect(experienceHasCapability("lite", "wire_connect")).toBe(false);
    expect(experienceHasCapability("shipyard", "socket_snap")).toBe(true);
    expect(experienceHasCapability("defense", "two_channel_arena")).toBe(true);
    expect(experienceHasCapability("engineering", "wire_connect")).toBe(true);
    expect(experienceHasCapability("party", "two_channel_arena")).toBe(true);

    // Attachable Unity-style object Behaviors
    expect(behaviorRegistry.has("patrol")).toBe(true);
    expect(behaviorRegistry.has("spinner")).toBe(true);
    expect(behaviorRegistry.has("thruster")).toBe(true);
    expect(behaviorRegistry.has("wheel")).toBe(true);
    expect(behaviorRegistry.has("turret")).toBe(true);
    expect(behaviorRegistry.has("path_follow")).toBe(true);

    // Default behaviors on functional parts + wheel registration
    expect(getPartDefinition("patrol_bot").defaultBehaviors?.[0]?.type).toBe(
      "patrol"
    );
    expect(getPartDefinition("motor").defaultBehaviors?.[0]?.type).toBe(
      "spinner"
    );
    expect(getPartDefinition("wheel").defaultBehaviors?.[0]?.type).toBe(
      "wheel"
    );

    // Explicit instance behaviors override part defaults and respect enabled: false
    const customCube = createDefaultPart({
      position: [0, 0, 0],
      color: "#38bdf8",
      layer: DEFAULT_LAYER_ID,
      kind: "cube",
      behaviors: [
        { type: "patrol", config: { speed: 6 } },
        { type: "spinner", enabled: false },
      ],
    });
    const active = resolveActiveBehaviors(
      customCube.behaviors,
      getPartDefinition(customCube.kind).defaultBehaviors
    );
    expect(active).toEqual([{ type: "patrol", config: { speed: 6 } }]);
  });

  it("promotes a Studio Lite contraption into a lossless v3 SceneState for Studio or Engineering Lab", () => {
    const starterParts = createTrialStarterParts("canyon_jump");
    const scene = sceneFromParts(starterParts, {
      workspaceMode: "sculpt",
      bounds: getExperienceProfile("studio").defaultBounds,
    });

    expect(scene.version).toBe(3);
    expect(Object.keys(scene.parts).length).toBe(Object.keys(starterParts).length);
    expect(scene.layers[DEFAULT_LAYER_ID]).toBeDefined();

    const studioReport = analyzeExperienceCompatibility(scene, "studio");
    expect(studioReport.fullyEditable).toBe(true);
    expect(studioReport.preservedPartCount).toBe(0);

    const engReport = analyzeExperienceCompatibility(scene, "engineering");
    expect(engReport.fullyEditable).toBe(true);
  });

  it("losslessly round-trips a rich Studio scene (micro-trim + wires + layers) through Studio Lite", () => {
    const base = createDefaultSceneState();
    const richScene = {
      ...base,
      layers: {
        ...base.layers,
        layer_trim: { name: "Micro Trim", visible: true },
      },
      layerOrder: [DEFAULT_LAYER_ID, "layer_trim"],
      parts: {
        core: createDefaultPart({
          position: [0, 0, 0],
          color: "#38bdf8",
          layer: DEFAULT_LAYER_ID,
          kind: "cockpit",
        }),
        thruster_1: createDefaultPart({
          position: [0, 0, 1],
          color: "#f97316",
          layer: DEFAULT_LAYER_ID,
          kind: "thruster",
        }),
        micro_antenna: createDefaultPart({
          position: [0, 0.75, 0],
          color: "#facc15",
          layer: "layer_trim",
          kind: "cylinder",
          scale: [0.25, 0.25, 0.25],
        }),
        stretched_wing: createDefaultPart({
          position: [2, 0, 0],
          color: "#94a3b8",
          layer: DEFAULT_LAYER_ID,
          kind: "wedge",
          scale: [3, 1, 1],
        }),
      },
      wires: {
        w1: {
          id: "w1",
          fromPartId: "core",
          toPartId: "thruster_1",
          kind: "signal" as const,
          label: "IGNITE",
        },
      },
    };

    // 1. Project down to Studio Lite
    const projected = projectSceneForProfile(richScene, "lite");
    expect(Object.keys(projected.editableParts).sort()).toEqual([
      "core",
      "thruster_1",
    ]);
    expect(Object.keys(projected.preservedParts).sort()).toEqual([
      "micro_antenna",
      "stretched_wing",
    ]);
    expect(projected.preservedWireCount).toBe(1);
    expect(projected.preservedLayerCount).toBe(1);

    const report = analyzeExperienceCompatibility(richScene, "lite");
    expect(report.fullyEditable).toBe(false);
    expect(report.preservedPartCount).toBe(2);
    expect(report.preservedWireCount).toBe(1);
    expect(report.summary).toContain("2 detail/custom parts preserved read-only");
    expect(report.summary).toContain("1 wire preserved");

    // 2. Edit inside Lite (add a wheel) and merge back up to Studio
    const editedInLite = {
      ...projected.editableParts,
      wheel_new: createDefaultPart({
        position: [-1, 0, 0],
        color: "#0f172a",
        layer: DEFAULT_LAYER_ID,
        kind: "wheel",
      }),
    };

    const merged = mergeProjectedPartsBack(richScene, editedInLite, "lite");
    expect(Object.keys(merged.parts).sort()).toEqual([
      "core",
      "micro_antenna",
      "stretched_wing",
      "thruster_1",
      "wheel_new",
    ]);
    // Micro-trim, stretched wing, wire, and extra layer all survive untouched
    expect(merged.parts.micro_antenna?.scale).toEqual([0.25, 0.25, 0.25]);
    expect(merged.parts.stretched_wing?.scale).toEqual([3, 1, 1]);
    expect(merged.wires?.w1?.label).toBe("IGNITE");
    expect(merged.layerOrder).toEqual([DEFAULT_LAYER_ID, "layer_trim"]);
  });
});

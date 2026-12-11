import { describe, expect, it } from "vitest";
import {
  behaviorRegistry,
  createDefaultPart,
  createTrialStarterParts,
  DEFAULT_LAYER_ID,
  dockPolicy,
  experienceProfileRegistry,
  getExperienceProfile,
  getExperiencesByFamily,
  getPartDefinition,
  listExperienceProfiles,
  resolveActiveBehaviors,
  sceneFromParts,
  type ExperienceProfile,
} from "../index";

describe("ExperienceProfile Registry & Composable Behaviors", () => {
  it("registers all 9 ExperienceProfiles and object Behaviors cleanly", () => {
    const profiles = listExperienceProfiles();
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
    expect(experienceProfileRegistry.list()).toHaveLength(9);

    for (const profile of profiles) {
      expect(["face", "socket", "grid"]).toContain(profile.snapMode);
      expect(["studio", "workshop", "space"]).toContain(profile.visualStyle);
      expect(["studio", "workshop", "spectator"]).toContain(profile.shell);
      expect(["edit", "test", "live"]).toContain(profile.defaultExecutionMode);
    }

    const gauntlet = getExperienceProfile("gauntlet");
    expect(gauntlet.route).toBe("/gauntlet");
    expect(gauntlet.allowWires).toBe(true);
    expect(gauntlet.snapMode).toBe("socket");
    expect(gauntlet.visualStyle).toBe("workshop");

    expect(getExperienceProfile("lite").allowSubGrid).toBe(false);
    expect(getExperienceProfile("lite").allowLayers).toBe(false);
    expect(getExperienceProfile("shipyard").visualStyle).toBe("space");
    expect(getExperienceProfile("studio").snapMode).toBe("face");
    expect(getExperienceProfile("studio").allowSubGrid).toBe(true);
    expect(getExperienceProfile("studio").allowLayers).toBe(true);
    expect(getExperienceProfile("defense").snapMode).toBe("grid");
    expect(getExperienceProfile("defense").multiplayer).toBe("two_channel_arena");
    expect(getExperienceProfile("engineering").workspaceMode).toBe("lab");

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

  it("promotes a Studio Lite contraption into a lossless v3 SceneState for Studio", () => {
    const starterParts = createTrialStarterParts("canyon_jump");
    const scene = sceneFromParts(starterParts, {
      workspaceMode: "sculpt",
      bounds: getExperienceProfile("studio").defaultBounds,
    });

    expect(scene.version).toBe(3);
    expect(Object.keys(scene.parts).length).toBe(Object.keys(starterParts).length);
    expect(scene.layers[DEFAULT_LAYER_ID]).toBeDefined();
  });

  it("groups the 9 profiles into Design, Strategy, and Learning without changing routes", () => {
    expect(getExperienceProfile("studio")).toMatchObject({
      family: "design",
      variant: "studio",
      route: "/dashboard",
    });
    expect(getExperienceProfile("toybox")).toMatchObject({
      family: "design",
      variant: "studio",
      route: "/dashboard",
    });
    expect(getExperienceProfile("lite")).toMatchObject({
      family: "strategy",
      variant: "trials",
      route: "/workshop",
    });
    expect(getExperienceProfile("shipyard")).toMatchObject({
      family: "strategy",
      variant: "ship",
      route: "/workshop?mode=shipyard",
    });
    expect(getExperienceProfile("party")).toMatchObject({
      family: "strategy",
      variant: "arena",
      route: "/games",
    });
    expect(getExperienceProfile("defense")).toMatchObject({
      family: "strategy",
      variant: "arena",
      route: "/defense",
    });
    expect(getExperienceProfile("scrapyard_rumble")).toMatchObject({
      family: "strategy",
      variant: "arena",
      route: "/games",
    });
    expect(getExperienceProfile("engineering")).toMatchObject({
      family: "learning",
      variant: "circuits",
      route: "/dashboard",
    });
    expect(getExperienceProfile("gauntlet")).toMatchObject({
      family: "learning",
      variant: "mechanics",
      route: "/gauntlet",
    });

    expect(getExperiencesByFamily("design").map((profile) => profile.id)).toEqual([
      "toybox",
      "studio",
    ]);
    expect(getExperiencesByFamily("strategy").map((profile) => profile.id)).toEqual([
      "lite",
      "shipyard",
      "defense",
      "party",
      "scrapyard_rumble",
    ]);
    expect(getExperiencesByFamily("learning").map((profile) => profile.id)).toEqual([
      "gauntlet",
      "engineering",
    ]);
  });

  it("derives dock policy from family, variant, and capability flags", () => {
    const expectPolicy = (
      id: ExperienceProfile["id"],
      policy: ReturnType<typeof dockPolicy>
    ) => {
      expect(dockPolicy(getExperienceProfile(id))).toEqual(policy);
    };

    const gestures = ["place", "pull", "erase"] as const;

    expectPolicy("studio", {
      swatches: true,
      proportion: true,
      pieceSet: "shapes",
      gestures,
      reveal: {
        layers: true,
        materials: true,
        wires: true,
        inspector: true,
        symmetry: true,
      },
    });
    expectPolicy("toybox", {
      swatches: true,
      proportion: true,
      pieceSet: "shapes",
      gestures,
      reveal: {
        layers: false,
        materials: true,
        wires: false,
        inspector: true,
        symmetry: true,
      },
    });
    expectPolicy("lite", {
      swatches: false,
      proportion: false,
      pieceSet: "trial",
      gestures,
      reveal: {
        layers: false,
        materials: false,
        wires: false,
        inspector: false,
        symmetry: true,
      },
    });
    expectPolicy("shipyard", {
      swatches: false,
      proportion: false,
      pieceSet: "ship",
      gestures,
      reveal: {
        layers: false,
        materials: false,
        wires: false,
        inspector: false,
        symmetry: true,
      },
    });
    expectPolicy("party", {
      swatches: false,
      proportion: false,
      pieceSet: "trial",
      gestures,
      reveal: {
        layers: false,
        materials: false,
        wires: false,
        inspector: false,
        symmetry: true,
      },
    });
    expectPolicy("engineering", {
      swatches: false,
      proportion: false,
      pieceSet: "circuit",
      gestures,
      reveal: {
        layers: true,
        materials: false,
        wires: true,
        inspector: true,
        symmetry: false,
      },
    });
    expectPolicy("gauntlet", {
      swatches: false,
      proportion: false,
      pieceSet: "mechanic",
      gestures,
      reveal: {
        layers: false,
        materials: false,
        wires: true,
        inspector: true,
        symmetry: false,
      },
    });

    const lite = getExperienceProfile("lite");
    expect(
      dockPolicy({
        ...lite,
        family: "design",
        variant: "studio",
        allowSubGrid: true,
        allowLayers: true,
        allowWires: true,
      })
    ).toEqual({
      swatches: true,
      proportion: true,
      pieceSet: "shapes",
      gestures,
      reveal: {
        layers: true,
        materials: true,
        wires: true,
        inspector: true,
        symmetry: true,
      },
    });
  });
});

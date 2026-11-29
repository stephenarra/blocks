import { describe, expect, it, vi } from "vitest";
import {
  applyCommand,
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  IDENTITY_TRANSFORM,
} from "@blocks/core";
import {
  createSimulationRuntime,
  partitionConnectedComponents,
  registerPartBehavior,
} from "../index";

describe("Simulation runtime (Rapier WASM)", () => {
  it("partitions disconnected grid parts into independent rigid body components", () => {
    const parts = [
      { id: "a1", ...createDefaultPart({ position: [0, 0, 0], color: "#f00", layer: DEFAULT_LAYER_ID }) },
      { id: "a2", ...createDefaultPart({ position: [0, 1, 0], color: "#f00", layer: DEFAULT_LAYER_ID }) },
      { id: "b1", ...createDefaultPart({ position: [5, 3, 5], color: "#00f", layer: DEFAULT_LAYER_ID }) },
    ];

    const groups = partitionConnectedComponents(parts);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.parts).toHaveLength(2);
    expect(groups[0]?.centroid).toEqual([0, 0.5, 0]);
    expect(groups[1]?.parts).toHaveLength(1);
    expect(groups[1]?.centroid).toEqual([5, 3, 5]);
  });

  it("simulates gravity, pokeBody, and pluggable PartBehaviors without mutating SceneState", async () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_parts",
      positions: [[3, 8, 3]],
      color: "#3b82f6",
      layer: DEFAULT_LAYER_ID,
      kind: "wedge",
    });
    applyCommand(state, {
      type: "add_assembly",
      assembly: {
        id: "static_ramp",
        name: "Static Ramp",
        parts: {
          p1: createDefaultPart({
            position: [0, 0, 0],
            color: "#94a3b8",
            layer: DEFAULT_LAYER_ID,
            kind: "wedge",
          }),
        },
        transform: { ...IDENTITY_TRANSFORM, position: [10, 0, 10] },
        physicsMode: "static",
      },
    });

    const onTick = vi.fn();
    const unregister = registerPartBehavior({
      kind: "wedge",
      onTick,
    });

    const originalSnapshot = JSON.stringify(state);
    const runtime = await createSimulationRuntime(state);

    try {
      expect(runtime.bodies).toHaveLength(2);
      const dynamicBody = runtime.bodies.find((b) => b.physicsMode === "dynamic")!;
      const startY = dynamicBody.position[1];

      for (let i = 0; i < 20; i++) {
        runtime.step(1 / 60);
      }

      // Dynamic body fell under gravity
      expect(dynamicBody.position[1]).toBeLessThan(startY - 0.3);
      // Behavior ticked for both wedge parts
      expect(onTick).toHaveBeenCalled();

      // Poking pushes it upward
      const beforePokeY = dynamicBody.position[1];
      runtime.pokeBody(dynamicBody.id, [0, 20, 0]);
      for (let i = 0; i < 10; i++) {
        runtime.step(1 / 60);
      }
      expect(dynamicBody.position[1]).toBeGreaterThan(beforePokeY);

      // Source SceneState remained 100% untouched
      expect(JSON.stringify(state)).toBe(originalSnapshot);
    } finally {
      runtime.dispose();
      unregister();
    }
  });
});

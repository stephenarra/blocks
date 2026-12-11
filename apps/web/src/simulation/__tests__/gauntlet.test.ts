import { describe, expect, it } from "vitest";
import {
  applyCommand,
  BUILTIN_GAUNTLET_OPPONENTS,
  createDefaultEnvironmentField,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  generateDailyGauntlet,
  GAUNTLET_ARENA_SPECS,
} from "@blocks/core";
import { createSimulationRuntime } from "../runtime";
import { createGauntletSimulation } from "../gauntletSim";

describe("Issue #29 — EnvironmentField zones, Wire modes & Gauntlet Rapier simulation", () => {
  it("evaluates inverted wire condition and exposes activeWires in SimulationRuntime", async () => {
    const scene = createDefaultSceneState();
    const sensorRes = applyCommand(scene, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#38BDF8",
      kind: "pressure_plate",
      layer: DEFAULT_LAYER_ID,
    });
    const lampRes = applyCommand(scene, {
      type: "add_parts",
      positions: [[3, 0, 0]],
      color: "#FACC15",
      kind: "lamp",
      layer: DEFAULT_LAYER_ID,
    });
    const wireRes = applyCommand(scene, {
      type: "add_wire",
      fromPartId: sensorRes.createdPartIds[0]!,
      toPartId: lampRes.createdPartIds[0]!,
      condition: { mode: "invert" },
    });
    const wireId = wireRes.createdWireIds![0]!;

    const runtime = await createSimulationRuntime(scene);
    runtime.step(1 / 60);
    runtime.step(1 / 60);

    // Sensor is idle (LOW), so inverted wire is HIGH and lights the lamp!
    expect(runtime.activeWires.has(wireId)).toBe(true);
    expect(runtime.activeSignals.has(lampRes.createdPartIds[0]!)).toBe(true);
    runtime.dispose();
  });

  it("applies localized wind_tunnel and updraft EnvironmentField forces in SimulationRuntime", async () => {
    const scene = createDefaultSceneState();
    applyCommand(scene, {
      type: "add_parts",
      positions: [[0, 1, 0]],
      color: "#38BDF8",
      kind: "cube",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(scene, {
      type: "set_environment_field",
      field: createDefaultEnvironmentField({
        gravity: -10,
        zones: [
          {
            id: "wind_1",
            kind: "wind_tunnel",
            center: [0, 2, 0],
            halfExtents: [6, 4, 6],
            vector: [28, 0, 0],
          },
          {
            id: "updraft_1",
            kind: "updraft",
            center: [0, 2, 0],
            halfExtents: [6, 4, 6],
            intensity: 30,
          },
        ],
      }),
    });

    const runtime = await createSimulationRuntime(scene);
    for (let i = 0; i < 40; i++) {
      runtime.step(1 / 60);
    }

    const body = runtime.bodies[0]!;
    expect(body.position[0]).toBeGreaterThan(0.2);
    expect(body.position[1]).toBeGreaterThan(1.0);
    runtime.dispose();
  });

  it("simulates a simultaneous Rapier WASM Gauntlet duel across Sumo Ring, Boulder Shove, and Tilting Deck", async () => {
    const baseChallenge = generateDailyGauntlet("2026-12-02");
    const c = BUILTIN_GAUNTLET_OPPONENTS[0]!;
    const o = BUILTIN_GAUNTLET_OPPONENTS[1]!;

    for (const arenaId of ["sumo_ring", "boulder_shove", "tilting_deck"] as const) {
      const challenge = {
        ...baseChallenge,
        arenaId,
        arena: GAUNTLET_ARENA_SPECS[arenaId],
      };

      const sim = await createGauntletSimulation(
        challenge,
        { id: c.id, name: c.name, assembly: c.assembly, wires: c.wires },
        { id: o.id, name: o.name, assembly: o.assembly, wires: o.wires }
      );

      const initialZ = sim.snapshot.challengerPose.position[2];
      // Step 1.5s in normal time + verify slowMo scaling
      for (let i = 0; i < 90; i++) {
        sim.step(1 / 60, 1.0);
      }
      const afterNormal = sim.snapshot;
      expect(afterNormal.elapsed).toBeGreaterThan(1.0);
      // Challenger drives forward (-Z) from spawn
      expect(afterNormal.challengerPose.position[2]).toBeLessThan(initialZ);
      if (arenaId === "boulder_shove") {
        expect(afterNormal.boulderPose).not.toBeNull();
      }
      if (arenaId === "tilting_deck") {
        expect(afterNormal.deckPose).not.toBeNull();
      }

      const tBeforeSlow = sim.snapshot.elapsed;
      sim.step(1 / 60, 0.35);
      const dtSlow = sim.snapshot.elapsed - tBeforeSlow;
      if (sim.snapshot.status === "fighting") {
        expect(dtSlow).toBeLessThan(1 / 60);
      }

      sim.dispose();
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  createTrialStarterParts,
  DEFAULT_LAYER_ID,
  LITE_PART_SPECS,
  type Part,
} from "@blocks/core";
import { ProvingGroundSimulation } from "../provingGroundSim";

describe("ProvingGroundSimulation (Rapier 3D)", () => {
  it("drives and boosts a contraption forward up the Canyon Jump ramp", async () => {
    const parts = createTrialStarterParts("canyon_jump");
    const sim = await ProvingGroundSimulation.create("canyon_jump", parts);
    const startZ = sim.getSnapshot().contraption.position[2];

    let snap = sim.getSnapshot();
    for (let i = 0; i < 120; i++) {
      snap = sim.step(1 / 60, true);
    }

    // Contraption should have accelerated significantly forward (-Z)
    expect(snap.contraption.position[2]).toBeLessThan(startZ - 5);
    expect(snap.thrustersFiring).toBe(true);
    sim.dispose();
  });

  it("fails Egg Drop when a bare unprotected Core hits the floor", async () => {
    const bareCore: Record<string, Part> = {
      core: {
        kind: "cockpit",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        color: LITE_PART_SPECS.cockpit.color,
        material: LITE_PART_SPECS.cockpit.material,
        layer: DEFAULT_LAYER_ID,
      },
    };
    const sim = await ProvingGroundSimulation.create("egg_drop", bareCore);
    let snap = sim.getSnapshot();
    for (let i = 0; i < 150; i++) {
      snap = sim.step(1 / 60, false);
      if (snap.status !== "running") break;
    }

    expect(snap.status).toBe("failed");
    sim.dispose();
  });

  it("physically shoves the dynamic 3D boulder in Boulder Shove", async () => {
    const parts = createTrialStarterParts("boulder_push");
    const sim = await ProvingGroundSimulation.create("boulder_push", parts);
    const boulderStartZ = sim.getSnapshot().boulder!.position[2];

    let snap = sim.getSnapshot();
    for (let i = 0; i < 160; i++) {
      snap = sim.step(1 / 60, true);
      if (snap.status !== "running") break;
    }

    expect(snap.boulder!.position[2]).toBeLessThan(boulderStartZ - 1.5);
    sim.dispose();
  });

  it("lets bottom retro-thrusters arrest fall and climb in 16m Drop Test", async () => {
    // Core + 4 bottom thrusters (exhaust -Y -> lift +Y, rotation [1, 0, 0])
    const retroRig: Record<string, Part> = {
      core: {
        kind: "cockpit",
        position: [0, 1, 0],
        rotation: [0, 0, 0],
        color: LITE_PART_SPECS.cockpit.color,
        material: LITE_PART_SPECS.cockpit.material,
        layer: DEFAULT_LAYER_ID,
      },
      t1: {
        kind: "thruster",
        position: [0, 0, 0],
        rotation: [1, 0, 0],
        color: LITE_PART_SPECS.thruster.color,
        material: LITE_PART_SPECS.thruster.material,
        layer: DEFAULT_LAYER_ID,
      },
      t2: {
        kind: "thruster",
        position: [-1, 0, 0],
        rotation: [1, 0, 0],
        color: LITE_PART_SPECS.thruster.color,
        material: LITE_PART_SPECS.thruster.material,
        layer: DEFAULT_LAYER_ID,
      },
      t3: {
        kind: "thruster",
        position: [1, 0, 0],
        rotation: [1, 0, 0],
        color: LITE_PART_SPECS.thruster.color,
        material: LITE_PART_SPECS.thruster.material,
        layer: DEFAULT_LAYER_ID,
      },
    };
    const sim = await ProvingGroundSimulation.create("egg_drop", retroRig);
    const startY = sim.getSnapshot().contraption.position[1];

    let snap = sim.getSnapshot();
    for (let i = 0; i < 60; i++) {
      snap = sim.step(1 / 60, true);
    }

    // With 3 bottom thrusters (~204N boosted vs ~48N weight), it should climb above startY!
    expect(snap.contraption.position[1]).toBeGreaterThan(startY + 1.0);
    expect(snap.thrustersFiring).toBe(true);
    sim.dispose();
  });

  it("applies real 3D crosswind drift proportional to exposed area", async () => {
    const parts = createTrialStarterParts("egg_drop");
    const sim = await ProvingGroundSimulation.create("egg_drop", parts, {
      wind: [16, 0, 0],
      airDensity: 1.5,
    });

    let snap = sim.getSnapshot();
    for (let i = 0; i < 90; i++) {
      snap = sim.step(1 / 60, false);
    }

    // Crosswind blowing +X should noticeably push the falling contraption to +X
    expect(snap.contraption.position[0]).toBeGreaterThan(1.0);
    sim.dispose();
  });
});

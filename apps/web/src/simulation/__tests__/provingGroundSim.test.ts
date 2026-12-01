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
    expect(snap.firingThrusterIds).toEqual(
      Object.keys(parts).filter((id) => parts[id]?.kind === "thruster")
    );
    sim.dispose();
  });

  it("sheds impacted wheels on a hard Canyon Jump crash and restores them on retry", async () => {
    const parts = createTrialStarterParts("canyon_jump");
    const sim = await ProvingGroundSimulation.create("canyon_jump", parts);
    let snap = sim.getSnapshot();
    for (let i = 0; i < 120; i++) snap = sim.step(1 / 60, true);
    expect(snap.debris).toEqual([]);

    for (let i = 0; i < 60 && snap.debris.length === 0; i++) {
      snap = sim.step(1 / 60, true);
    }
    expect(snap.debris.map(({ id }) => id).sort()).toEqual(["w_fl", "w_fr"]);
    expect(sim.simParts.some(({ id }) => id === "w_fl")).toBe(false);
    expect(sim.simParts.some(({ id }) => id === "core")).toBe(true);

    expect(snap.detachments.map(({ partId, cause }) => [partId, cause]).sort()).toEqual([
      ["w_fl", "impact"], ["w_fr", "impact"],
    ]);
    const detached = snap.debris[0];
    const next = sim.step(1 / 60, true);
    expect(next.debris.find(({ id }) => id === detached?.id)?.position)
      .not.toEqual(detached?.position);
    sim.dispose();

    const retry = await ProvingGroundSimulation.create("canyon_jump", parts);
    expect(next.detachments).toEqual(snap.detachments);
    expect(retry.getSnapshot().debris).toEqual([]);
    expect(retry.getSnapshot().detachments).toEqual([]);
    expect(retry.simParts.some(({ id }) => id === "w_fl")).toBe(true);
    retry.dispose();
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
    expect(snap.landing).toBeNull();
    for (let i = 0; i < 150; i++) {
      snap = sim.step(1 / 60, false);
      if (snap.status !== "running") break;
    }

    expect(snap.status).toBe("failed");
    for (let i = 0; i < 10 && !snap.landing; i++) {
      snap = sim.step(1 / 60, false);
    }
    expect(snap.landing?.impactG).toBeGreaterThan(18);
    expect(snap.landing?.position[1]).toBeCloseTo(0, 1);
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

  it("floats pontoon rigs in Harbor Crossing water and spins windmills in Windmill Gauntlet", async () => {
    const boatParts = createTrialStarterParts("harbor_crossing");
    const harborSim = await ProvingGroundSimulation.create(
      "harbor_crossing",
      boatParts
    );

    let harborSnap = harborSim.getSnapshot();
    for (let i = 0; i < 150; i++) {
      harborSnap = harborSim.step(1 / 60, { boost: true, steer: 0, pitch: 0 });
    }
    // Pontoon catamaran should launch into the harbor and stay afloat (above seafloor -4.5)
    expect(harborSnap.contraption.position[2]).toBeLessThan(8);
    expect(harborSnap.contraption.position[1]).toBeGreaterThan(-1.5);
    harborSim.dispose();

    const runnerParts = createTrialStarterParts("windmill_gauntlet");
    const wmSim = await ProvingGroundSimulation.create(
      "windmill_gauntlet",
      runnerParts
    );
    const beforeAngle = wmSim.getSnapshot().windmills[0]?.angle ?? 0;
    const afterSnap = wmSim.step(0.5, { boost: false, steer: 0, pitch: 0 });
    expect(afterSnap.windmills.length).toBe(2);
    expect(afterSnap.windmills[0]!.angle).not.toBe(beforeAngle);
    wmSim.dispose();
  });

  it("spawns an active hunting AI Rival Bot in BattleBots Arena", async () => {
    const botParts = createTrialStarterParts("battle_bots");
    const sim = await ProvingGroundSimulation.create("battle_bots", botParts);
    const startRivalZ = sim.getSnapshot().rival?.position[2] ?? -6;

    // Step 0.5s before head-on collision: Rival Bot actively charges forward toward the player (+Z)
    let snap = sim.getSnapshot();
    for (let i = 0; i < 30; i++) {
      snap = sim.step(1 / 60, { boost: false, steer: 0, pitch: 0 });
    }
    expect(snap.rival).not.toBeNull();
    expect(snap.rival!.position[2]).toBeGreaterThan(startRivalZ + 0.5);
    sim.dispose();
  });
});

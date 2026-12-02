import { describe, expect, it } from "vitest";
import type { Part, Wire, WireSignalState } from "@blocks/core";

import { loadRapier } from "../rapier";
import {
  createPartColliderDesc,
  createWorldWithGravity,
  quarterTurnToRapierRotation,
  readRigidBodyPose,
  stepWireSignalGraph,
} from "../rapierCore";
import { ShipFlightEngine } from "../shipFlight";
import type { PlayRunner } from "../scenario";
import type { InputSignalSummary } from "../types";

const makePart = (overrides: Partial<Part> = {}): Part => ({
  position: [0, 0, 0],
  color: "#3B82F6",
  layer: "layer_1",
  kind: "cube",
  material: "matte",
  rotation: [0, 0, 0],
  ...overrides,
});

describe("rapierCore", () => {
  it("converts quarter turns to Rapier quaternions", () => {
    expect(quarterTurnToRapierRotation(undefined)).toBeNull();

    const identity = quarterTurnToRapierRotation([0, 0, 0]);
    expect(identity).not.toBeNull();
    expect(identity!.x).toBeCloseTo(0, 5);
    expect(identity!.y).toBeCloseTo(0, 5);
    expect(identity!.z).toBeCloseTo(0, 5);
    expect(identity!.w).toBeCloseTo(1, 5);

    const yaw90 = quarterTurnToRapierRotation([0, 1, 0]);
    expect(yaw90).not.toBeNull();
    expect(yaw90!.y).toBeCloseTo(Math.SQRT1_2, 5);
    expect(yaw90!.w).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it("creates worlds with gravity and reads rigid body poses", async () => {
    const RAPIER = await loadRapier();
    const world = createWorldWithGravity(RAPIER, [0, -10, 0]);
    try {
      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(1, 5, -2)
      );
      const colDesc = createPartColliderDesc(RAPIER, makePart({ kind: "cube" }));
      world.createCollider(colDesc, rb);

      const before = readRigidBodyPose(rb);
      expect(before.position).toEqual([1, 5, -2]);
      expect(before.quaternion[3]).toBeCloseTo(1, 5);

      world.timestep = 1 / 60;
      for (let i = 0; i < 10; i++) {
        world.step();
      }

      const after = readRigidBodyPose(rb);
      expect(after.position[1]).toBeLessThan(before.position[1]);
    } finally {
      world.free();
    }
  });

  it("builds collider descriptors for box, sphere, cylinder, convex_hull, plate, and options", async () => {
    const RAPIER = await loadRapier();
    const world = createWorldWithGravity(RAPIER, [0, -9.81, 0]);
    try {
      const rb = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());

      const sphereCol = world.createCollider(
        createPartColliderDesc(RAPIER, makePart({ kind: "sphere" }), {
          assemblyScale: 2,
          sensor: true,
          activeEvents: true,
        }),
        rb
      );
      expect(sphereCol.isSensor()).toBe(true);
      expect(sphereCol.activeEvents()).not.toBe(0);

      const cylinderCol = world.createCollider(
        createPartColliderDesc(RAPIER, makePart({ kind: "cylinder" }), {
          mass: 3.5,
          friction: 0.25,
          restitution: 0.6,
        }),
        rb
      );
      expect(cylinderCol.friction()).toBeCloseTo(0.25, 5);
      expect(cylinderCol.restitution()).toBeCloseTo(0.6, 5);

      // wedge uses convex_hull -> falls back cleanly to cuboid without crashing
      const wedgeCol = world.createCollider(
        createPartColliderDesc(RAPIER, makePart({ kind: "wedge", rotation: [0, 1, 0] })),
        rb
      );
      expect(wedgeCol.isValid()).toBe(true);

      // plate applies half-height and -0.25 Y offset when translation is omitted
      const plateCol = world.createCollider(
        createPartColliderDesc(RAPIER, makePart({ kind: "plate", position: [0, 2, 0] })),
        rb
      );
      expect(plateCol.translation().y).toBeCloseTo(1.75, 5);
    } finally {
      world.free();
    }
  });

  it("evaluates wire signal graphs with invert/pulse modes and port stats", () => {
    const wires: Wire[] = [
      { id: "w1", fromPartId: "sw_a", toPartId: "gate", toPort: "in_a" },
      {
        id: "w2",
        fromPartId: "sw_b",
        toPartId: "gate",
        toPort: "in_b",
        condition: { mode: "invert" },
      },
      {
        id: "w3",
        fromPartId: "sw_a",
        toPartId: "lamp",
        condition: { mode: "pulse", pulseDurationSec: 0.5 },
      },
    ];

    const emittedSignals = new Set<string>(["sw_a"]);
    const wireStates = new Map<string, WireSignalState>();
    const incomingSignals = new Set<string>();
    const activeWires = new Set<string>();
    const incomingWireStats = new Map<string, InputSignalSummary>();

    stepWireSignalGraph({
      wires,
      emittedSignals,
      wireStates,
      dt: 0.1,
      incomingSignals,
      activeWires,
      incomingWireStats,
    });

    expect(activeWires.has("w1")).toBe(true);
    expect(activeWires.has("w2")).toBe(true); // inverted from LOW -> HIGH
    expect(activeWires.has("w3")).toBe(true); // rising-edge pulse active
    expect(incomingSignals.has("gate")).toBe(true);
    expect(incomingSignals.has("lamp")).toBe(true);

    const gateStats = incomingWireStats.get("gate");
    expect(gateStats).toEqual({
      total: 2,
      active: 2,
      byPort: { in_a: true, in_b: true },
    });

    // Drop sw_a LOW; w3 pulse should remain HIGH briefly, then expire
    emittedSignals.clear();
    stepWireSignalGraph({
      wires,
      emittedSignals,
      wireStates,
      dt: 0.2,
      incomingSignals,
      activeWires,
      incomingWireStats,
    });
    expect(activeWires.has("w1")).toBe(false);
    expect(activeWires.has("w3")).toBe(true);

    stepWireSignalGraph({
      wires,
      emittedSignals,
      wireStates,
      dt: 0.4,
      incomingSignals,
      activeWires,
      incomingWireStats,
    });
    expect(activeWires.has("w3")).toBe(false);
  });

  it("exposes PlayRunner contract on ShipFlightEngine", () => {
    const engine: PlayRunner<ReturnType<ShipFlightEngine["step"]>, { steer: number; boost: number; fire: boolean }> =
      new ShipFlightEngine(
        {
          core: makePart({ kind: "cockpit", position: [0, 0, 0] }),
          thr: makePart({ kind: "thruster", position: [0, 0, 1] }),
        },
        {},
        7
      );

    expect(engine.snapshot.status).toBe("flying");
    const next = engine.step(0.016, { steer: 0, boost: 1, fire: false });
    expect(next.elapsed).toBeGreaterThan(0);
    expect(next.livePartCount).toBe(2);
    engine.dispose();
  });
});

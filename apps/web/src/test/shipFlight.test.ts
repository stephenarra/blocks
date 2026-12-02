import { describe, expect, it, vi } from "vitest";
import { createBlankCoreParts, createShipSceneFromBlueprint, type Part } from "@blocks/core";
import { ShipFlightEngine } from "@/simulation/shipFlight";

describe("ShipFlightEngine (Stage 2 Space Flight)", () => {
  it("flies balanced Star Dart straight and advances distance", () => {
    const scene = createShipSceneFromBlueprint("dart");
    const engine = new ShipFlightEngine(scene.parts, {}, 42);

    for (let i = 0; i < 30; i++) {
      engine.step(1 / 60, { steer: 0, boost: 1, fire: false });
    }

    expect(engine.status).toBe("flying");
    expect(engine.distance).toBeGreaterThan(2);
    expect(Math.abs(engine.yaw)).toBeLessThan(0.05);
  });

  it("uses the build's face attachments at launch and after damage", () => {
    const core = createBlankCoreParts();
    const [cockpit] = Object.values(core);
    const frame: Part = { ...cockpit!, kind: "cube", position: [1, 0, 0] };
    const wheel: Part = { ...cockpit!, kind: "wheel", position: [0, 0, 1], rotation: [0, 0, 0] };
    const nozzle: Part = { ...frame, kind: "thruster", position: [2, 0, 0], rotation: [0, 0, 0] };
    const parts = { ...core, frame, wheel, nozzle };
    const ship = new ShipFlightEngine(parts);
    const rocket = new ShipFlightEngine(parts, {}, 1337, "faces");

    expect(ship.liveParts.has("wheel")).toBe(true);
    expect(ship.liveParts.has("nozzle")).toBe(false);
    expect(rocket.liveParts.has("wheel")).toBe(true);
    expect(rocket.liveParts.has("nozzle")).toBe(true);
    rocket.step(1 / 60, { steer: 0, boost: 1, fire: false });
    expect(rocket.distance).toBeGreaterThan(0);
    rocket.damagePart("frame", 2);
    expect(rocket.liveParts.has("nozzle")).toBe(false);
    expect(rocket.liveParts.has("wheel")).toBe(true);
    expect(parts.nozzle).toBe(nozzle);
  });

  it("shears off orphaned thruster when its supporting wing breaks and induces pull", () => {
    const scene = createShipSceneFromBlueprint("dart");
    // Star Dart parts: ship_4 = right wing [1,0,0], ship_6 = right thruster [1,0,1]
    const onPartsDetached = vi.fn();
    const engine = new ShipFlightEngine(scene.parts, { onPartsDetached }, 42);
    const initialCount = engine.liveParts.size;

    // Destroy the right wing (2 HP)
    engine.damagePart("ship_4", 2);

    // Both the right wing AND the orphaned right thruster should shear off!
    expect(engine.liveParts.has("ship_4")).toBe(false);
    expect(engine.liveParts.has("ship_6")).toBe(false);
    expect(engine.liveParts.size).toBe(initialCount - 2);
    expect(engine.partsLost).toBe(2);
    expect(onPartsDetached).toHaveBeenCalledTimes(1);
    expect(onPartsDetached).toHaveBeenCalledWith([
      expect.objectContaining({ type: "partDetached", partId: "ship_4", cause: "damage" }),
      expect.objectContaining({ type: "partDetached", partId: "ship_6", cause: "loss_of_support" }),
    ]);
    // Remaining left thruster at -X now induces negative thrust imbalance
    expect(engine.diagnostics.thrustImbalance).toBeLessThan(-0.5);
  });

  it("fires blasters and transitions to destroyed when the cockpit breaks", () => {
    const scene = createShipSceneFromBlueprint("dart");
    let lasersFired = 0;
    let destroyed = false;

    const engine = new ShipFlightEngine(
      scene.parts,
      {
        onLaser: () => {
          lasersFired += 1;
        },
        onShipDestroyed: () => {
          destroyed = true;
        },
      },
      99
    );

    engine.step(1 / 60, { steer: 0, boost: 0, fire: true });
    expect(lasersFired).toBe(1);
    expect(engine.lasers.length).toBe(1);

    // Destroy the cockpit (ship_1, 4 HP)
    engine.damagePart("ship_1", 4);
    expect(destroyed).toBe(true);
    expect(engine.status).toBe("destroyed");
    expect(engine.liveParts.size).toBe(0);
  });
});

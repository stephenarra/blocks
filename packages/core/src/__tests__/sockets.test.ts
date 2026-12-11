import { describe, expect, it } from "vitest";
import {
  analyzeShip,
  buildAssemblyTopology,
  createShipSceneFromBlueprint,
  DEFAULT_LAYER_ID,
  evaluateSocketPlacement,
  getOpenSockets,
  getWorldPortsForPart,
  rotateVectorByQuarterTurn,
  type Part,
} from "../index";

describe("@blocks/core sockets & ship diagnostics", () => {
  it("rotates cardinal vectors accurately by QuarterTurn", () => {
    expect(rotateVectorByQuarterTurn([0, 0, -1], [0, 0, 0])).toEqual([0, 0, -1]);
    expect(rotateVectorByQuarterTurn([0, 0, -1], [0, 1, 0])).toEqual([-1, 0, 0]);
    expect(rotateVectorByQuarterTurn([0, 0, -1], [0, 2, 0])).toEqual([0, 0, 1]);
    expect(rotateVectorByQuarterTurn([-1, 0, 0], [0, 0, 2])).toEqual([1, 0, 0]);
  });

  it("distinguishes grid adjacency from structural port mates", () => {
    const topology = buildAssemblyTopology({
      root: { kind: "wing", position: [0, 0, 0], rotation: [0, 0, 0] },
      tip: { kind: "wing", position: [1, 0, 0], rotation: [0, 0, 0] },
      rear: { kind: "wing", position: [0, 0, 1], rotation: [0, 0, 0] },
    });

    expect(topology.neighbor("root", [0, 0, 1])).toBe("rear");
    expect(topology.mates("root")).toEqual([{
      partId: "root", portId: "mount_right", neighborId: "tip", neighborPortId: "mount_left",
    }]);
    expect([...topology.connectedTo("root")]).toEqual(["root", "tip"]);
  });

  it("keeps opposed signal ports out of structural reachability", () => {
    const topology = buildAssemblyTopology({
      source: { kind: "and_gate", position: [0, 0, 0], rotation: [0, 0, 0] },
      receiver: { kind: "or_gate", position: [1, 0, 0], rotation: [0, 0, 0] },
    });
    expect(topology.neighbor("source", [1, 0, 0])).toBe("receiver");
    expect(topology.mates("source")).toEqual([]);
    expect([...topology.connectedTo("source")]).toEqual(["source"]);
  });

  it("discovers open sockets around a cockpit and auto-orients thrusters, wings, and dorsal blasters", () => {
    const scene = createShipSceneFromBlueprint("core");

    const thrusterSockets = getOpenSockets(scene.parts, "thruster");
    const aftSocket = thrusterSockets.find(
      (s) => s.position[0] === 0 && s.position[1] === 0 && s.position[2] === 1
    );
    expect(aftSocket).toBeDefined();
    expect(aftSocket?.autoRotation).toEqual([0, 0, 0]);

    const blasterSockets = getOpenSockets(scene.parts, "blaster");
    const dorsalSocket = blasterSockets.find(
      (s) => s.position[0] === 0 && s.position[1] === 1 && s.position[2] === 0
    );
    expect(dorsalSocket).toBeDefined();
    // Dorsal turret mounts on its bottom port while pointing forward (-Z)
    expect(dorsalSocket?.autoRotation).toEqual([0, 0, 0]);

    const wingSockets = getOpenSockets(scene.parts, "wing");
    const leftWing = wingSockets.find(
      (s) => s.position[0] === -1 && s.position[1] === 0 && s.position[2] === 0
    );
    const rightWing = wingSockets.find(
      (s) => s.position[0] === 1 && s.position[1] === 0 && s.position[2] === 0
    );
    expect(rightWing?.autoRotation).toEqual([0, 0, 0]);
    expect(leftWing?.autoRotation).toEqual([0, 0, 2]);

    const wheelSockets = getOpenSockets(scene.parts, "wheel");
    const sideWheel = wheelSockets.find(
      (s) => s.position[0] === 1 && s.position[1] === 0 && s.position[2] === 0
    );
    expect(sideWheel?.autoRotation).toEqual([0, 0, 0]);

    const shieldSockets = getOpenSockets(scene.parts, "shield");
    const roof = shieldSockets.find(
      (s) => s.position[0] === 0 && s.position[1] === 1 && s.position[2] === 0
    );
    expect(roof?.autoRotation).toEqual([1, 0, 0]);
  });

  it("snaps a wheel into the corner well under a raised cockpit", () => {
    const scene = createShipSceneFromBlueprint("core");
    const core = scene.parts[Object.keys(scene.parts)[0]!]!;
    const raised = {
      core: { ...core, position: [0, 1, 0] as [number, number, number] },
    };

    const sockets = getOpenSockets(raised, "wheel");
    const well = sockets.find(
      (socket) => socket.position[0] === 1 && socket.position[1] === 0 && socket.position[2] === -1
    );
    expect(well?.autoRotation).toEqual([0, 0, 0]);

    const placement = evaluateSocketPlacement(raised, "wheel", [1, 0, -1], [0, 0, 0]);
    expect(placement.status).not.toBe("invalid");

    const withWheel: Record<string, Part> = {
      ...raised,
      wheel: { ...core, kind: "wheel", position: [1, 0, -1] },
    };
    expect(buildAssemblyTopology(withWheel).connectedTo("core").has("wheel")).toBe(true);
    expect(analyzeShip(withWheel).detachedIds).not.toContain("wheel");

    const ahead = evaluateSocketPlacement(
      { core },
      "wheel",
      [2, 2, 2],
      [0, 0, 0]
    );
    expect(ahead.status).toBe("invalid");
  });

  it("treats a side-mounted wheel as attached through its hub", () => {
    const parts: Record<string, Part> = {
      core: {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        kind: "cockpit",
        color: "#38BDF8",
        layer: DEFAULT_LAYER_ID,
        material: "glossy",
      },
      wheel: {
        position: [1, 0, 0],
        rotation: [0, 0, 0],
        kind: "wheel",
        color: "#1E293B",
        layer: DEFAULT_LAYER_ID,
        material: "matte",
      },
    };
    const diag = analyzeShip(parts);
    expect(diag.detachedIds).not.toContain("wheel");
    expect(diag.attachedIds).toContain("wheel");
  });

  it("warns on off-center thrust without mirror, and balances cleanly with Mirror X", () => {
    const scene = createShipSceneFromBlueprint("core");
    // Attach wings left & right first
    scene.parts.wing_r = {
      position: [1, 0, 0],
      rotation: [0, 0, 0],
      kind: "wing",
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
      material: "glossy",
    };
    scene.parts.wing_l = {
      position: [-1, 0, 0],
      rotation: [0, 0, 2],
      kind: "wing",
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
      material: "glossy",
    };

    const asymmetric = evaluateSocketPlacement(
      scene.parts,
      "thruster",
      [1, 0, 1],
      [0, 0, 0],
      false
    );
    expect(asymmetric.status).toBe("warning");
    expect(asymmetric.warnings.some((w) => w.includes("Off-center thrust"))).toBe(true);

    const mirrored = evaluateSocketPlacement(
      scene.parts,
      "thruster",
      [1, 0, 1],
      [0, 0, 0],
      true
    );
    expect(mirrored.status).toBe("valid");
    expect(mirrored.mirrorPosition).toEqual([-1, 0, 1]);
  });

  it("detects blocked thruster exhaust, blocked blaster muzzle, and detached parts", () => {
    const parts: Record<string, Part> = {
      core: {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        kind: "cockpit",
        color: "#38BDF8",
        layer: DEFAULT_LAYER_ID,
        material: "glossy",
      },
      thruster: {
        position: [0, 0, 1],
        rotation: [0, 0, 0],
        kind: "thruster",
        color: "#EF4444",
        layer: DEFAULT_LAYER_ID,
        material: "metallic",
      },
      blocker: {
        position: [0, 0, 2],
        rotation: [0, 0, 0],
        kind: "hull",
        color: "#CBD5E1",
        layer: DEFAULT_LAYER_ID,
        material: "matte",
      },
      floating: {
        position: [4, 0, 0],
        rotation: [0, 0, 0],
        kind: "hull",
        color: "#CBD5E1",
        layer: DEFAULT_LAYER_ID,
        material: "matte",
      },
    };

    const diag = analyzeShip(parts);
    expect(diag.hasCore).toBe(true);
    expect(diag.blockedExhaustIds).toContain("thruster");
    // Blocker sits behind thruster exhaust (non-structural), so blocker AND floating are detached!
    expect(diag.detachedIds).toContain("blocker");
    expect(diag.detachedIds).toContain("floating");
    expect(diag.attachedIds).toEqual(["core", "thruster"]);
  });

  it("validates starter blueprints as balanced and flight-ready", () => {
    const dart = analyzeShip(createShipSceneFromBlueprint("dart").parts);
    expect(dart.readiness).toBe("ready");
    expect(dart.totalThrust).toBeGreaterThan(20);
    expect(dart.totalFirepower).toBe(1);
    expect(Math.abs(dart.thrustImbalance)).toBeLessThan(0.01);

    const gunship = analyzeShip(createShipSceneFromBlueprint("gunship").parts);
    expect(gunship.readiness).toBe("ready");
    expect(gunship.totalFirepower).toBe(2);
    expect(gunship.totalHp).toBeGreaterThan(20);
    expect(Math.abs(gunship.thrustImbalance)).toBeLessThan(0.01);
  });

  it("mates unit bricks at center + normal and thin parts flush at their surfaces", () => {
    const right = getWorldPortsForPart("brick", {
      kind: "cube",
      position: [2, 0, 0],
      rotation: [0, 0, 0],
    }).find((port) => port.port.id === "right");
    expect(right?.surface).toEqual([2.5, 0, 0]);
    expect(right?.targetPos).toEqual([3, 0, 0]);

    const top = getWorldPortsForPart("plate", {
      kind: "plate",
      position: [0, -0.375, 0],
      rotation: [0, 0, 0],
      scale: [1, 0.25, 1],
    }).find((port) => port.port.id === "top");
    expect(top?.surface).toEqual([0, -0.25, 0]);
    expect(top?.targetPos).toEqual([0, -0.125, 0]);

    const plates = buildAssemblyTopology({
      lower: {
        kind: "plate",
        position: [0, -0.375, 0],
        rotation: [0, 0, 0],
        scale: [1, 0.25, 1],
      },
      upper: {
        kind: "plate",
        position: [0, -0.125, 0],
        rotation: [0, 0, 0],
        scale: [1, 0.25, 1],
      },
    });
    expect(plates.mates("lower")).toEqual([
      {
        partId: "lower",
        portId: "top",
        neighborId: "upper",
        neighborPortId: "bottom",
      },
    ]);

    const corner = buildAssemblyTopology({
      panel: {
        kind: "cube",
        position: [-0.375, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.25, 1, 1],
      },
      post: {
        kind: "cylinder",
        position: [-0.125, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.25, 1, 0.25],
      },
    });
    expect(corner.mates("panel")).toEqual([
      {
        partId: "panel",
        portId: "right",
        neighborId: "post",
        neighborPortId: "left",
      },
    ]);
  });
});

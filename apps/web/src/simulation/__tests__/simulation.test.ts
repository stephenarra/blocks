import { describe, expect, it, vi } from "vitest";
import {
  applyCommand,
  buildAssemblyFromStamp,
  createDefaultPart,
  createDefaultSceneState,
  createScrapyardStarterParts,
  DEFAULT_LAYER_ID,
  getStampDefinition,
  IDENTITY_TRANSFORM,
  type PartDetachedEvent,
} from "@blocks/core";
import {
  attachPartToLiveAssembly,
  collectNewRemoteActions,
  createSimulationRuntime,
  electPhysicsHost,
  isLocalPhysicsHost,
  partitionConnectedComponents,
  readHostSimSnapshot,
  registerPartBehavior,
  sendRemoteSimAction,
  SIM_STATE_FIELD,
  type SimAwarenessLike,
} from "../index";

describe("Simulation runtime (Rapier WASM)", () => {
  it("replicates loose parts to a late peer and reconciles removal and reset", async () => {
    const scene = createDefaultSceneState();
    const host = await createSimulationRuntime(scene);
    const guest = await createSimulationRuntime(scene);
    try {
      const ball = createDefaultPart({
        kind: "sphere",
        position: [0, 4, 0],
        color: "#F97316",
        layer: DEFAULT_LAYER_ID,
      });
      host.spawnLoosePart("loose_first", ball);
      for (let frame = 0; frame < 30; frame++) host.step(1 / 60);
      host.spawnLoosePart("loose_second", { ...ball, kind: "cube" });
      host.syncBlueprint(scene);
      guest.applyRemoteSnapshot(host.exportSnapshot());

      expect(guest.bodies.map(({ id }) => id)).toEqual(["loose_first", "loose_second"]);
      expect(guest.bodies[0]!.position[1]).toBeLessThan(4);
      expect(guest.bodies[1]!.position).toEqual([0, 4, 0]);
      expect(guest.bodies[1]!.parts[0]?.kind).toBe("cube");
      expect(scene.parts).toEqual({});

      host.removeLoosePart("loose_first");
      guest.applyRemoteSnapshot(host.exportSnapshot());
      expect(guest.bodies.map(({ id }) => id)).toEqual(["loose_second"]);

      guest.applyRemoteSnapshot({ bodies: {}, signals: [] });
      expect(guest.bodies).toHaveLength(0);
    } finally {
      host.dispose();
      guest.dispose();
    }
  });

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

  it("drives autonomous patrol_bot motion and anchors static arena parts (bumper/turret/chute)", async () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
      kind: "patrol_bot",
    });
    applyCommand(state, {
      type: "add_parts",
      positions: [[5, 0, 5]],
      color: "#F43F5E",
      layer: DEFAULT_LAYER_ID,
      kind: "bumper",
    });

    const runtime = await createSimulationRuntime(state);
    try {
      const bot = runtime.bodies.find((b) =>
        b.parts.some((p) => p.kind === "patrol_bot")
      )!;
      const bumper = runtime.bodies.find((b) =>
        b.parts.some((p) => p.kind === "bumper")
      )!;

      expect(bot.physicsMode).toBe("dynamic");
      expect(bumper.physicsMode).toBe("static");

      const startX = bot.position[0];
      const startZ = bot.position[2];

      for (let i = 0; i < 30; i++) {
        runtime.step(1 / 60);
      }

      const movedDist = Math.hypot(
        bot.position[0] - startX,
        bot.position[2] - startZ
      );
      expect(movedDist).toBeGreaterThan(0.5);
    } finally {
      runtime.dispose();
    }
  });

  it("propagates live wire signals from a toggled switch to spawn a rolling marble", async () => {
    const state = createDefaultSceneState();
    const swRes = applyCommand(state, {
      type: "add_parts",
      positions: [[-2, 0, 0]],
      color: "#06B6D4",
      layer: DEFAULT_LAYER_ID,
      kind: "switch",
    });
    const spawnerRes = applyCommand(state, {
      type: "add_parts",
      positions: [[2, 4, 0]],
      color: "#F59E0B",
      layer: DEFAULT_LAYER_ID,
      kind: "spawner",
    });
    const switchId = swRes.createdPartIds[0]!;
    const spawnerId = spawnerRes.createdPartIds[0]!;

    applyCommand(state, {
      type: "add_wire",
      fromPartId: switchId,
      toPartId: spawnerId,
      color: "#06B6D4",
    });

    const runtime = await createSimulationRuntime(state);
    try {
      const initialCount = runtime.bodies.length;
      const switchBody = runtime.bodies.find((b) =>
        b.parts.some((p) => p.kind === "switch")
      )!;

      // Toggle the switch ON and step physics
      expect(runtime.toggleBodySwitches(switchBody.id)).toBe(true);
      runtime.step(1 / 60);
      runtime.step(1 / 60);

      // Signal propagated along the wire and spawned a new rolling sphere
      expect(runtime.activeSignals.has(switchId)).toBe(true);
      expect(runtime.activeSignals.has(spawnerId)).toBe(true);
      expect(runtime.bodies.length).toBe(initialCount + 1);
      expect(
        runtime.bodies.some((b) => b.parts.some((p) => p.kind === "sphere"))
      ).toBe(true);
    } finally {
      runtime.dispose();
    }
  });

  it("hot-syncs newly added and removed blueprint parts into a running simulation without resetting moving bodies", async () => {
    const state = createDefaultSceneState();
    const ballRes = applyCommand(state, {
      type: "add_parts",
      positions: [[0, 6, 0]],
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
      kind: "sphere",
    });
    const ballId = ballRes.createdPartIds[0]!;

    const runtime = await createSimulationRuntime(state);
    try {
      // Step so the ball falls partway
      for (let i = 0; i < 15; i++) {
        runtime.step(1 / 60);
      }
      const ballBody = runtime.bodies.find((b) =>
        b.parts.some((p) => p.id === ballId)
      )!;
      const fallenY = ballBody.position[1];
      expect(fallenY).toBeLessThan(5.6);

      // Hot-add a static bumper while simulation is live
      const bumperRes = applyCommand(state, {
        type: "add_parts",
        positions: [[3, 0, 3]],
        color: "#F43F5E",
        layer: DEFAULT_LAYER_ID,
        kind: "bumper",
      });
      const bumperId = bumperRes.createdPartIds[0]!;
      runtime.syncBlueprint(state);

      // Ball kept its fallen position; bumper is now live in Rapier
      expect(ballBody.position[1]).toBeCloseTo(fallenY, 2);
      expect(
        runtime.bodies.some((b) => b.parts.some((p) => p.id === bumperId))
      ).toBe(true);

      // Hot-remove the bumper
      applyCommand(state, { type: "remove_parts", ids: [bumperId] });
      runtime.syncBlueprint(state);
      expect(
        runtime.bodies.some((b) => b.parts.some((p) => p.id === bumperId))
      ).toBe(false);
    } finally {
      runtime.dispose();
    }
  });

  it("keeps thrusters idle until powered by a wired switch", async () => {
    const state = createDefaultSceneState();
    const swRes = applyCommand(state, {
      type: "add_parts",
      positions: [[-3, 0, 0]],
      color: "#06B6D4",
      layer: DEFAULT_LAYER_ID,
      kind: "switch",
    });
    const thrRes = applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#EF4444",
      layer: DEFAULT_LAYER_ID,
      kind: "thruster",
      props: { thrustForce: 40 },
    });
    const switchId = swRes.createdPartIds[0]!;
    const thrusterId = thrRes.createdPartIds[0]!;

    applyCommand(state, {
      type: "add_wire",
      fromPartId: switchId,
      toPartId: thrusterId,
      color: "#06B6D4",
    });

    const runtime = await createSimulationRuntime(state);
    try {
      const switchBody = runtime.bodies.find((b) =>
        b.parts.some((p) => p.id === switchId)
      )!;
      const thrusterBody = runtime.bodies.find((b) =>
        b.parts.some((p) => p.id === thrusterId)
      )!;

      // Unpowered thruster stays grounded
      for (let i = 0; i < 20; i++) runtime.step(1 / 60);
      expect(thrusterBody.position[1]).toBeLessThan(0.5);

      // Flip the switch ON -> thruster ignites and launches upward!
      runtime.toggleBodySwitches(switchBody.id);
      for (let i = 0; i < 30; i++) runtime.step(1 / 60);
      expect(thrusterBody.position[1]).toBeGreaterThan(1.0);
    } finally {
      runtime.dispose();
    }
  });

  it("syncs host physics snapshots to peers, elects lowest clientID, and captures live checkpoints", async () => {
    const state = createDefaultSceneState();
    const ballRes = applyCommand(state, {
      type: "add_parts",
      positions: [[0, 6, 0]],
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
      kind: "sphere",
    });
    const ballId = ballRes.createdPartIds[0]!;

    const hostRuntime = await createSimulationRuntime(state);
    const peerRuntime = await createSimulationRuntime(state);

    // Mock two connected Awareness clients (Host = 10, Peer = 42)
    const sharedStates = new Map<number, Record<string, unknown>>([
      [10, {}],
      [42, {}],
    ]);
    const makeAwareness = (clientID: number): SimAwarenessLike => ({
      clientID,
      getStates: () => sharedStates,
      setLocalStateField: (field, value) => {
        const cur = sharedStates.get(clientID) ?? {};
        sharedStates.set(clientID, { ...cur, [field]: value });
      },
      on: () => {},
      off: () => {},
    });

    const hostAwareness = makeAwareness(10);
    const peerAwareness = makeAwareness(42);

    try {
      expect(electPhysicsHost(hostAwareness)).toBe(10);
      expect(isLocalPhysicsHost(hostAwareness)).toBe(true);
      expect(isLocalPhysicsHost(peerAwareness)).toBe(false);

      // Step ONLY the host; ball falls under gravity
      for (let i = 0; i < 25; i++) hostRuntime.step(1 / 60);
      const hostBall = hostRuntime.bodies.find((b) =>
        b.parts.some((p) => p.id === ballId)
      )!;
      const peerBall = peerRuntime.bodies.find((b) =>
        b.parts.some((p) => p.id === ballId)
      )!;
      expect(hostBall.position[1]).toBeLessThan(5.0);
      expect(peerBall.position[1]).toBe(6);

      // Host broadcasts snapshot -> Peer applies it
      hostAwareness.setLocalStateField(SIM_STATE_FIELD, {
        hostId: 10,
        seq: 1,
        snapshot: hostRuntime.exportSnapshot(),
      });
      const remote = readHostSimSnapshot(peerAwareness);
      expect(remote).not.toBeNull();
      peerRuntime.applyRemoteSnapshot(remote!.snapshot);
      expect(peerBall.position[1]).toBeCloseTo(hostBall.position[1], 2);

      // Peer sends remote control activation -> Host collects & deduplicates it
      sendRemoteSimAction(peerAwareness, {
        type: "activate_control",
        bodyId: hostBall.id,
      });
      const seen = new Map<number, number>();
      const firstBatch = collectNewRemoteActions(hostAwareness, seen);
      expect(firstBatch).toHaveLength(1);
      expect(firstBatch[0]?.type).toBe("activate_control");
      expect(collectNewRemoteActions(hostAwareness, seen)).toHaveLength(0);

      // Capture live checkpoint records the fallen ball position
      const checkpoint = hostRuntime.captureLiveSceneState(state);
      expect(checkpoint.parts[ballId]!.position[1]).toBeLessThan(5.0);

      // Live Arena nudge moves a dynamic body immediately
      applyCommand(state, {
        type: "update_parts",
        ids: [ballId],
        patch: { position: [2, 8, 0] },
      });
      hostRuntime.syncBlueprint(state);
      expect(hostBall.position).toEqual([2, 8, 0]);
    } finally {
      hostRuntime.dispose();
      peerRuntime.dispose();
    }
  });

  it("welds Studded Brick Racer into 1 dynamic body and rockets forward when boosted", async () => {
    const state = createDefaultSceneState();
    const racer = getStampDefinition("chassis_brick_racer");
    applyCommand(state, {
      type: "stamp_parts",
      origin: [0, 0, 0],
      parts: [...racer.parts],
      wires: racer.wires ? [...racer.wires] : undefined,
      color: "#EF4444",
      layer: DEFAULT_LAYER_ID,
    });

    const runtime = await createSimulationRuntime(state);
    try {
      // All 13 parts (4 wheels, chassis, canopy, switch, thruster) weld into 1 dynamic vehicle!
      expect(runtime.bodies).toHaveLength(1);
      const car = runtime.bodies[0]!;
      expect(car.physicsMode).toBe("dynamic");
      expect(car.parts).toHaveLength(racer.parts.length);

      const startX = car.position[0];
      // Click the boost switch on top of the car -> rockets forward along +X
      expect(runtime.activateBodyControl(car.id, [0, 2, 0])).toBe(true);
      for (let i = 0; i < 40; i++) runtime.step(1 / 60);
      expect(car.position[0]).toBeGreaterThan(startX + 1.5);
    } finally {
      runtime.dispose();
    }
  });

  it("evaluates Logic Half-Adder binary truth table via independent switch clicks", async () => {
    const state = createDefaultSceneState();
    const adder = getStampDefinition("chassis_half_adder");
    applyCommand(state, {
      type: "stamp_parts",
      origin: [0, 0, 0],
      parts: [...adder.parts],
      wires: adder.wires ? [...adder.wires] : undefined,
      color: "#15803D",
      layer: DEFAULT_LAYER_ID,
    });

    const sumLampId = Object.entries(state.parts).find(
      ([, p]) => p.label === "LED_SUM"
    )![0];
    const carryLampId = Object.entries(state.parts).find(
      ([, p]) => p.label === "LED_CARRY"
    )![0];

    const runtime = await createSimulationRuntime(state);
    try {
      const board = runtime.bodies[0]!;
      // 0 + 0 = SUM 0, CARRY 0
      for (let i = 0; i < 5; i++) runtime.step(1 / 60);
      expect(runtime.activeSignals.has(sumLampId)).toBe(false);
      expect(runtime.activeSignals.has(carryLampId)).toBe(false);

      // Click SW_A at (-4, 1, -2): 1 + 0 = SUM 1, CARRY 0
      runtime.activateBodyControl(board.id, [-4, 1, -2]);
      for (let i = 0; i < 5; i++) runtime.step(1 / 60);
      expect(runtime.activeSignals.has(sumLampId)).toBe(true);
      expect(runtime.activeSignals.has(carryLampId)).toBe(false);

      // Click SW_B at (-4, 1, 2): 1 + 1 = SUM 0, CARRY 1
      runtime.activateBodyControl(board.id, [-4, 1, 2]);
      for (let i = 0; i < 5; i++) runtime.step(1 / 60);
      expect(runtime.activeSignals.has(sumLampId)).toBe(false);
      expect(runtime.activeSignals.has(carryLampId)).toBe(true);
    } finally {
      runtime.dispose();
    }
  });

  it("executes composable Behaviors attached directly to any plain Part or Assembly", async () => {
    const state = createDefaultSceneState();
    state.parts.custom_patrol_cube = {
      position: [0, 0, 0],
      color: "#38BDF8",
      layer: DEFAULT_LAYER_ID,
      kind: "cube",
      material: "matte",
      rotation: [0, 0, 0],
      behaviors: [{ type: "patrol", config: { speed: 6 } }],
    };

    const runtime = await createSimulationRuntime(state);
    try {
      const body = runtime.bodies.find((b) =>
        b.parts.some((p) => p.id === "custom_patrol_cube")
      )!;
      expect(body).toBeDefined();

      const startX = body.position[0];
      const startZ = body.position[2];
      for (let i = 0; i < 30; i++) runtime.step(1 / 60);

      const moved = Math.hypot(
        body.position[0] - startX,
        body.position[2] - startZ
      );
      expect(moved).toBeGreaterThan(1.0);
    } finally {
      runtime.dispose();
    }
  });

  it("syncs a newly added Tree Assembly via syncBlueprint as 1 static rigid body", async () => {
    const state = createDefaultSceneState();
    const runtime = await createSimulationRuntime(state);
    try {
      expect(runtime.bodies).toHaveLength(0);

      const tree = getStampDefinition("tree");
      const { assembly } = buildAssemblyFromStamp(tree, {
        id: "asm_tree_live",
        origin: [4, 0, 4],
        color: "#22C55E",
        layer: DEFAULT_LAYER_ID,
      });
      applyCommand(state, { type: "add_assembly", assembly });
      runtime.syncBlueprint(state);

      expect(runtime.bodies).toHaveLength(1);
      const treeBody = runtime.bodies[0]!;
      expect(treeBody.id).toBe("asm_tree_live");
      expect(treeBody.physicsMode).toBe("static");
      expect(treeBody.parts).toHaveLength(8);
      expect(treeBody.position).toEqual([4, 0, 4]);

      // Removing the assembly cleanly removes the rigid body
      applyCommand(state, { type: "remove_assembly", id: "asm_tree_live" });
      runtime.syncBlueprint(state);
      expect(runtime.bodies).toHaveLength(0);
    } finally {
      runtime.dispose();
    }
  });

  it("groups newly added connected grid parts in syncBlueprint into 1 connected rigid body", async () => {
    const state = createDefaultSceneState();
    const runtime = await createSimulationRuntime(state);
    try {
      expect(runtime.bodies).toHaveLength(0);

      // Add a 4-block connected L-shape while simulation is live
      applyCommand(state, {
        type: "add_parts",
        positions: [
          [0, 0, 0],
          [1, 0, 0],
          [2, 0, 0],
          [2, 1, 0],
        ],
        color: "#3B82F6",
        layer: DEFAULT_LAYER_ID,
      });
      runtime.syncBlueprint(state);

      expect(runtime.bodies).toHaveLength(1);
      expect(runtime.bodies[0]?.parts).toHaveLength(4);
      expect(runtime.bodies[0]?.physicsMode).toBe("dynamic");
    } finally {
      runtime.dispose();
    }
  });

  it("spawns live salvage from PartDetachedEvent, pulls with magnet impulse, and attaches mid-simulation with live mass/CoM and behavior updates", async () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_assembly",
      assembly: {
        id: "rig_1",
        name: "Scrap Rig",
        physicsMode: "dynamic",
        transform: { ...IDENTITY_TRANSFORM, position: [0, 2, 0] },
        parts: createScrapyardStarterParts(),
      },
    });

    const onAttachedBehaviorTick = vi.fn();
    const unregister = registerPartBehavior({
      kind: "salvage_test_gadget",
      onTick: onAttachedBehaviorTick,
    });

    const runtime = await createSimulationRuntime(state);
    try {
      const beforeProps = runtime.getBodyMassProperties("rig_1");
      expect(beforeProps).not.toBeNull();
      const beforeMass = beforeProps!.mass;

      // Give the rig some forward momentum so we verify attachPartToLiveAssembly doesn't reset motion
      runtime.applyBodyImpulse("rig_1", [0, 0, -5]);
      runtime.step(1 / 60);
      const movingVel = runtime.getBodyMassProperties("rig_1")!.linvel;
      expect(movingVel[2]).toBeLessThan(-0.1);

      // 1. Detach a part from the live assembly -> PartDetachedEvent -> Live Salvage rigid body
      const detached = runtime.detachPartFromLiveAssembly("rig_1", "blaster_nose", "damage");
      expect(detached).not.toBeNull();
      expect(detached!.event.type).toBe("partDetached");
      expect(detached!.event.cause).toBe("damage");

      const now = 10_000;
      const pickupEvent: PartDetachedEvent = {
        type: "partDetached",
        partId: "sheared_1",
        cause: "damage",
        position: [3, 2, 0],
        quaternion: [0, 0, 0, 1],
      };
      const salvagePart = createDefaultPart({
        kind: "hull",
        position: [0, 0, 0],
        color: "#F97316",
        layer: DEFAULT_LAYER_ID,
        behaviors: [{ type: "salvage_test_gadget" }],
      });
      const pickup = runtime.spawnSalvageFromDetachment(pickupEvent, salvagePart, {
        salvageId: "slv_test_1",
        ownerId: "owner_a",
        ownerCooldownMs: 1500,
        initialVelocity: [0, 0, 0],
        now,
      });

      expect(runtime.getSalvagePickups()).toHaveLength(1);

      // Owner cannot magnetically pull their own sheared part during cooldown
      const blockedByCooldown = runtime.applyMagnetPulse(
        [0, 2, 0],
        8,
        15,
        now + 500,
        "owner_a"
      );
      expect(blockedByCooldown).toHaveLength(0);

      // Rival (or owner after cooldown) pulls the salvage rigid body toward [0, 2, 0]
      const startX = runtime.getSalvagePickups()[0]!.position[0];
      const pulled = runtime.applyMagnetPulse(
        [0, 2, 0],
        8,
        18,
        now + 500,
        "rival_b"
      );
      expect(pulled).toHaveLength(1);
      for (let i = 0; i < 12; i++) runtime.step(1 / 60);
      const afterPullX = runtime.getSalvagePickups()[0]!.position[0];
      expect(afterPullX).toBeLessThan(startX);

      // 2. Claim & dynamically attach onto rig_1 at [+2, 1, 0] without resetting simulation
      const massBeforeAttach = runtime.getBodyMassProperties("rig_1")!.mass;
      const comBeforeAttach = runtime.getBodyMassProperties("rig_1")!.localCom;
      expect(runtime.removeSalvagePickup(pickup.id)).toBe(true);
      expect(runtime.getSalvagePickups()).toHaveLength(0);

      const attached = attachPartToLiveAssembly(
        runtime,
        "rig_1",
        "attached_slv_1",
        salvagePart,
        [2, 1, 0],
        [0, 0, 0]
      );
      expect(attached).not.toBeNull();
      expect(attached!.mass).toBeGreaterThan(massBeforeAttach);
      expect(attached!.localCom[0]).toBeGreaterThan(comBeforeAttach[0]);
      expect(attached!.attachedBehaviors).toContain("salvage_test_gadget");
      expect(beforeMass).toBeGreaterThan(0);

      // Newly attached PartBehavior ticks live on the very next step!
      runtime.step(1 / 60);
      expect(onAttachedBehaviorTick).toHaveBeenCalled();
    } finally {
      unregister();
      runtime.dispose();
    }
  });
});

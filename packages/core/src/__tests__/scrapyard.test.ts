import { describe, expect, it } from "vitest";
import {
  ClientMessageSchema,
  createDefaultPart,
  createInitialScrapyardSalvage,
  createScrapyardBossAssembly,
  createScrapyardStarterParts,
  DEFAULT_LAYER_ID,
  experienceProfileRegistry,
  findBestSalvageSocket,
  gameModeRegistry,
  IDENTITY_TRANSFORM,
  SalvagePickupSchema,
  SCRAPYARD_RUMBLE_MODE_ID,
  ServerMessageSchema,
  type Assembly,
} from "../index";

describe("Scrapyard Rumble core primitives", () => {
  it("registers scrapyard_rumble in gameModeRegistry and experienceProfileRegistry", () => {
    expect(gameModeRegistry.has(SCRAPYARD_RUMBLE_MODE_ID)).toBe(true);
    const mode = gameModeRegistry.get(SCRAPYARD_RUMBLE_MODE_ID);
    expect(mode.id).toBe("scrapyard_rumble");
    expect(mode.buildDurationSec).toBe(25);
    expect(mode.roundDurationSec).toBe(65);
    expect(mode.roles).toContain("player");

    const arenaScene = mode.createInitialScene();
    expect(Object.keys(arenaScene.parts).length).toBeGreaterThan(100);
    expect(arenaScene.environmentField?.zones.length).toBeGreaterThanOrEqual(2);

    expect(experienceProfileRegistry.has("scrapyard_rumble")).toBe(true);
    const profile = experienceProfileRegistry.get("scrapyard_rumble");
    expect(profile.capabilities).toContain("socket_snap");
    expect(profile.capabilities).toContain("rapier_physics");
    expect(profile.capabilities).toContain("environment_forces");
    expect(profile.capabilities).toContain("two_channel_arena");
  });

  it("provides starter core, initial perimeter scrap piles, and Boss Cannibalize assembly", () => {
    const starter = createScrapyardStarterParts();
    expect(Object.values(starter).some((p) => p.kind === "cockpit")).toBe(true);
    expect(Object.values(starter).some((p) => p.kind === "thruster")).toBe(true);

    const piles = createInitialScrapyardSalvage(1000);
    expect(piles.length).toBeGreaterThanOrEqual(6);
    for (const pickup of piles) {
      expect(SalvagePickupSchema.safeParse(pickup).success).toBe(true);
    }

    const boss = createScrapyardBossAssembly();
    expect(boss.tags).toContain("boss");
    expect(Object.keys(boss.parts).length).toBeGreaterThanOrEqual(8);
  });

  it("findBestSalvageSocket selects compatible sockets aligned with approachDir and preserves exhaust clearance", () => {
    const assembly: Assembly = {
      id: "player_1",
      name: "Starter Rig",
      physicsMode: "dynamic",
      transform: IDENTITY_TRANSFORM,
      parts: createScrapyardStarterParts(),
    };

    // Approaching from +X should prefer a +X socket
    const rightMatch = findBestSalvageSocket(
      assembly,
      createDefaultPart({ kind: "sawblade", position: [0, 0, 0], color: "#F97316", layer: DEFAULT_LAYER_ID }),
      [1, 0, 0]
    );
    expect(rightMatch).not.toBeNull();
    expect(rightMatch!.hasClearance).toBe(true);
    expect(rightMatch!.socket.position[0]).toBeGreaterThan(0);

    // Approaching from -X should prefer a -X socket
    const leftMatch = findBestSalvageSocket(
      assembly,
      createDefaultPart({ kind: "sawblade", position: [0, 0, 0], color: "#F97316", layer: DEFAULT_LAYER_ID }),
      [-1, 0, 0]
    );
    expect(leftMatch).not.toBeNull();
    expect(leftMatch!.hasClearance).toBe(true);
    expect(leftMatch!.socket.position[0]).toBeLessThan(0);

    // Approaching directly from aft (+Z behind the rear thruster at [0,0,2]) should NOT
    // block the thruster exhaust at [0,0,3] when clear sockets exist
    const aftHullMatch = findBestSalvageSocket(
      assembly,
      createDefaultPart({ kind: "hull", position: [0, 0, 0], color: "#94A3B8", layer: DEFAULT_LAYER_ID }),
      [0, 0, 1]
    );
    expect(aftHullMatch).not.toBeNull();
    expect(aftHullMatch!.hasClearance).toBe(true);
    expect(aftHullMatch!.socket.position).not.toEqual([0, 0, 3]);
  });

  it("validates salvage_spawn, salvage_claim, and magnet_pulse wire messages", () => {
    const pickup = createInitialScrapyardSalvage(2000)[0]!;

    expect(
      ClientMessageSchema.safeParse({ type: "salvage_spawn", pickup }).success
    ).toBe(true);
    expect(
      ClientMessageSchema.safeParse({
        type: "salvage_claim",
        salvageId: pickup.id,
        socketPosition: [1, 0, 0],
        rotation: [0, 0, 0],
      }).success
    ).toBe(true);
    expect(
      ClientMessageSchema.safeParse({
        type: "magnet_pulse",
        pulse: { origin: [0, 1.5, 0], radius: 8, strength: 16, ts: 2000 },
      }).success
    ).toBe(true);

    expect(
      ServerMessageSchema.safeParse({
        type: "salvage_spawn",
        actorId: "pl_1",
        pickup,
      }).success
    ).toBe(true);
    expect(
      ServerMessageSchema.safeParse({
        type: "salvage_claim",
        salvageId: pickup.id,
        claimerId: "pl_1",
        attachedPartId: "slv_part_1",
        part: pickup.part,
        socketPosition: [1, 0, 0],
        rotation: [0, 0, 0],
        assemblyPartCount: 5,
        assemblyMass: 6.5,
      }).success
    ).toBe(true);
    expect(
      ServerMessageSchema.safeParse({
        type: "magnet_pulse",
        playerId: "pl_1",
        pulse: { origin: [0, 1.5, 0], radius: 8, strength: 16, ts: 2000 },
      }).success
    ).toBe(true);
  });
});

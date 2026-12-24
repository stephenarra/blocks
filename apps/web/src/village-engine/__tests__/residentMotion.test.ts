import { describe, expect, it } from "vitest";

import {
  blendVillageGridPosition,
  extrapolateTravelGridPosition,
  interpolateTravelGridPosition,
  movingResidentGridTarget,
  villageTravelLegDurationSeconds,
  villageResidentSurfaceHeight,
  VILLAGE_BRIDGE_DECK_HEIGHT,
} from "../residentMotion";

describe("residentMotion", () => {
  it("matches core leg duration when desire-path wear shortens an edge", () => {
    const graph = {
      nodes: [{ id: "a" }, { id: "b" }],
      edges: [
        {
          id: "edge:lane",
          from: "a",
          to: "b",
          kind: "path" as const,
          passable: true,
          travelMultiplier: 1,
        },
      ],
    };
    const observation = {
      landHistory: {
        trails: [{ edgeId: "edge:lane", from: "a", to: "b", wear: 4, passages: 8 }],
        fallowSiteIds: [],
      },
    } as const;
    const duration = villageTravelLegDurationSeconds(
      graph,
      "edge:lane",
      0.5,
      observation as never
    );
    expect(duration).toBeCloseTo(0.5 * 0.75, 5);
  });

  it("extrapolates travel along a leg while worker batches are in flight", () => {
    const atStart = interpolateTravelGridPosition(
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      0.4,
      0.4
    );
    expect(atStart).toEqual({ x: 0, z: 0 });

    const mid = extrapolateTravelGridPosition(
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      0.4,
      0.4,
      0.2
    );
    expect(mid).toEqual({ x: 2, z: 0 });
  });

  it("advances in-flight legs using pending sim seconds", () => {
    const target = movingResidentGridTarget(
      {
        x: 0,
        z: 0,
        moving: true,
        travelLegRemainingSeconds: 0.4,
        travelLegDurationSeconds: 0.4,
        travelOriginX: 0,
        travelOriginZ: 0,
        travelTargetX: 4,
        travelTargetZ: 0,
      },
      0.2
    );
    expect(target).toEqual({ x: 2, z: 0 });
  });

  it("eases display grid toward targets instead of snapping", () => {
    const first = blendVillageGridPosition(
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      1 / 60
    );
    expect(first.x).toBeGreaterThan(0);
    expect(first.x).toBeLessThan(2);
    const settled = blendVillageGridPosition(first, { x: 2, z: 0 }, 0.25);
    expect(settled.x).toBeGreaterThan(1.5);
  });

  it("keeps bridge legs on the deck height", () => {
    const lowBank = villageResidentSurfaceHeight(3, 4, () => 0.05, {
      onBridge: true,
    });
    expect(lowBank).toBe(VILLAGE_BRIDGE_DECK_HEIGHT);
    const bank = villageResidentSurfaceHeight(3, 4, () => 0.05, {
      onBridge: false,
    });
    expect(bank).toBe(0.05);
  });
});
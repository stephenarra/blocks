import { describe, expect, it } from "vitest";

import {
  VILLAGE_LANE_OFFSET,
  VILLAGE_SLOT_RADIUS,
  computeVillageLaneOffset,
  computeVillageSlotOffset,
  type VillageVisualOffset,
} from "../movement";

describe("bounded village visual spacing", () => {
  it("puts opposite walkers on opposite sides of the local lane", () => {
    const eastbound: VillageVisualOffset = { x: 0, z: 0 };
    const westbound: VillageVisualOffset = { x: 0, z: 0 };
    computeVillageLaneOffset(1, 0, eastbound);
    computeVillageLaneOffset(-1, 0, westbound);
    expect(Math.hypot(eastbound.x, eastbound.z)).toBeCloseTo(
      VILLAGE_LANE_OFFSET,
      6
    );
    expect(eastbound.x).toBeCloseTo(-westbound.x, 6);
    expect(eastbound.z).toBeCloseTo(-westbound.z, 6);

    const northbound: VillageVisualOffset = { x: 0, z: 0 };
    computeVillageLaneOffset(0, -1, northbound);
    expect(Math.hypot(northbound.x, northbound.z)).toBeCloseTo(
      VILLAGE_LANE_OFFSET,
      6
    );

    const secondLane: VillageVisualOffset = { x: 0, z: 0 };
    computeVillageLaneOffset(1, 0, secondLane, 1, 0.1);
    expect(new Set([eastbound.x.toFixed(3), secondLane.x.toFixed(3)]).size).toBe(
      2
    );
    expect(
      Math.hypot(secondLane.x, secondLane.z)
    ).toBeLessThan(VILLAGE_LANE_OFFSET + 0.4);
    expect(secondLane.z).toBeLessThan(eastbound.z);
  });

  it("spaces co-located stationary residents into a bounded, deterministic ring", () => {
    const slots = Array.from({ length: 3 }, (_, index) => {
      const offset: VillageVisualOffset = { x: 0, z: 0 };
      return computeVillageSlotOffset(index, 3, offset);
    });
    for (const slot of slots) {
      expect(Math.hypot(slot.x, slot.z)).toBeCloseTo(
        VILLAGE_SLOT_RADIUS,
        6
      );
    }
    expect(slots[1]!.x).not.toBeCloseTo(slots[0]!.x, 4);

    const solo: VillageVisualOffset = { x: 0, z: 0 };
    computeVillageSlotOffset(0, 1, solo);
    expect(solo).toEqual({ x: 0, z: 0 });
    const zeroDirection: VillageVisualOffset = { x: 0, z: 0 };
    computeVillageLaneOffset(0, 0, zeroDirection);
    expect(zeroDirection).toEqual({ x: 0, z: 0 });
  });
});

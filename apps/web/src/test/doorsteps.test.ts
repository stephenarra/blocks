import { describe, expect, it } from "vitest";
import { PlaneGeometry } from "three";
import { createFoundingVillage, createStarterVillage } from "@blocks/core";
import {
  bakeDoorstepLight,
  wallExposure,
  buildingPose,
  buildDoorsteps,
} from "@/components/village/doorsteps";

const world = createStarterVillage("willow_bend");
const field = { sampleHeight: () => 0.3, sampleWaterDistance: () => 1 };

describe.each(["cottage", "market", "town_center"] as const)(
  "%s doorstep",
  (kind) => {
    const site = kind === "town_center" ? createFoundingVillage() : world;
    const building = Object.values(site.buildings).find(
      (b) => b.kind === kind
    )!;

    it("turns the approach with the building and preserves its scale", () => {
      const first = buildingPose({ ...building, rotation: 0 });
      const turn = buildingPose({ ...building, rotation: 1 });
      const [x, z] = first.project(0.42, 1);
      const [u, v] = turn.project(0.42, 1);
      expect(u - turn.x).toBeCloseTo(z - first.z);
      expect(v - turn.z).toBeCloseTo(first.x - x);
    });

    it("keeps placement deterministic, bounded and off the water", () => {
      const positions = () =>
        buildDoorsteps([building], field).getAttribute("position");
      const result = positions();
      expect(result.count).toBeGreaterThan(0);
      expect(result.count / 3).toBeLessThan(2400);
      expect(result.array).toEqual(positions().array);
      const river = buildDoorsteps([building], {
        ...field,
        sampleWaterDistance: () => -1,
      });
      expect(river.getAttribute("position").count).toBe(0);
    });

    it("clears the light when the building is removed", () => {
      const ground = new PlaneGeometry(20, 20, 192, 192).rotateX(-Math.PI / 2);
      bakeDoorstepLight(ground, [building]);
      const wash = ground.getAttribute("doorLight").array;
      expect(Math.max(...wash)).toBeGreaterThan(0.7);
      expect(wash[0]).toBe(0);
      bakeDoorstepLight(ground, []);
      expect(ground.getAttribute("doorLight").array.every((x) => x === 0)).toBe(
        true
      );
    });
  }
);

it("keeps damp on the bank-facing wall when the cottage turns", () => {
  const house = Object.values(world.buildings).find(
    (b) => b.kind === "cottage"
  )!;
  const { x } = buildingPose(house);
  const bank = { sampleWaterDistance: (wx: number) => x + 0.6 - wx };
  const first = wallExposure({ ...house, rotation: 0 }, bank);
  const turn = wallExposure({ ...house, rotation: 1 }, bank);
  expect(first.y).toBeGreaterThan(first.x);
  expect(turn.w).toBeGreaterThan(turn.z);
  expect(
    wallExposure(house, { sampleWaterDistance: () => 3 }).toArray()
  ).toEqual([0, 0, 0, 0]);
});

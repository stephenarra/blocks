import { describe, expect, it } from "vitest";

import {
  VILLAGE_WATER_PLANE_Y,
  createVillageSeaPose,
  villageSeaBob,
  villageSeaHeight,
  villageSeaPose,
} from "../sea";

describe("village drawn sea", () => {
  it("bobs the sheet on one shared clock", () => {
    expect(villageSeaBob(0)).toBe(0);
    expect(villageSeaBob(Math.PI / 2 / 1.1)).toBeCloseTo(0.012, 5);
    expect(villageSeaHeight(0, 0, 0)).toBeCloseTo(VILLAGE_WATER_PLANE_Y, 5);
  });

  it("lays a hull on the same height field the water uses", () => {
    const pose = createVillageSeaPose();
    const result = villageSeaPose(1.2, -0.4, 0.3, 0.58, 0.27, 1.4, -0.042, pose);
    expect(result).toBe(pose);
    expect(Number.isFinite(pose.y)).toBe(true);
    expect(Number.isFinite(pose.pitch)).toBe(true);
    expect(Number.isFinite(pose.roll)).toBe(true);
    expect(Math.abs(pose.pitch)).toBeLessThan(0.2);
    expect(Math.abs(pose.roll)).toBeLessThan(0.2);
    const mid = villageSeaHeight(1.2, -0.4, 1.4, -0.042);
    expect(Math.abs(pose.y - mid)).toBeLessThan(0.02);
  });
});

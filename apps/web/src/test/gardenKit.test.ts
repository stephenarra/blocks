import { gardenFootprint } from "@blocks/core";
import { expect, it } from "vitest";
import { createGardenKit } from "@/components/village/gardenKit";

it("keeps the ripe bed inside its pedestrian obstacle and triangle budget", () => {
  const kit = createGardenKit();
  const [left, back, right, front] = gardenFootprint;
  let triangles = 0;
  for (const geometry of Object.values(kit)) {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(min.x).toBeGreaterThanOrEqual(left);
    expect(min.z).toBeGreaterThanOrEqual(back);
    expect(max.x).toBeLessThanOrEqual(right);
    expect(max.z).toBeLessThanOrEqual(front);
    triangles += (geometry.index ?? geometry.getAttribute("position")).count / 3;
  }
  expect(triangles).toBeLessThan(6000);
  const frame = kit.garden;
  const outline = (frame.index ?? frame.getAttribute("position")).count / 3;
  expect(triangles + outline).toBeLessThan(9000);
});

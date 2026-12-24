import { describe, expect, it } from "vitest";

import {
  collectVillagePaintMarks,
  createPaintMarkLayer,
  createPaintMarkQuery,
} from "../paintMarks";
import { createClassicIslandWorld } from "../world";

describe("village paint marks", () => {
  it("scatters deterministic world-locked meadow, reed and willow strokes", () => {
    const world = createClassicIslandWorld(42).getState();
    const occupied = new Set<string>(["12,12"]);
    const willowSites = [{ x: 1.5, y: 0.1, z: -2.2, scale: 1 }];
    const query = createPaintMarkQuery(
      world,
      occupied,
      willowSites,
      () => 0.04
    );

    const a = collectVillagePaintMarks(query);
    const b = collectVillagePaintMarks(query);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(120);
    expect(a.some((mark) => mark.kind === "grass")).toBe(true);
    expect(a.some((mark) => mark.kind === "willow")).toBe(true);
    expect(a.some((mark) => mark.kind === "reed" || mark.kind === "cattail")).toBe(
      true
    );
    expect(a.every((mark) => Number.isFinite(mark.x + mark.y + mark.z))).toBe(
      true
    );

    // Meadow marks are broad clustered watercolor dabs, not tiny confetti dots.
    const grassMarks = a.filter((mark) => mark.kind === "grass");
    expect(grassMarks.length).toBeGreaterThan(120);
    expect(
      grassMarks.every((mark) => mark.length > 0.12 && mark.width > 0.07)
    ).toBe(true);

    // Occupied cells (paths, buildings, trees) keep their lane center clear.
    const offset = (world.size - 1) * 0.5;
    for (const mark of grassMarks) {
      const gx = Math.round(mark.x + offset);
      const gz = Math.round(mark.z + offset);
      expect(`${gx},${gz}`).not.toBe("12,12");
    }

    // Willow hang marks drape outside the crown as long visible strands.
    const willowMarks = a.filter((mark) => mark.kind === "willow");
    expect(willowMarks.length).toBeGreaterThanOrEqual(20);
    expect(
      willowMarks.some(
        (mark) => Math.hypot(mark.x - 1.5, mark.z + 2.2) > 0.28
      )
    ).toBe(true);

    const meadowKeys: string[] = [];
    for (let z = 0; z < world.size; z += 1) {
      for (let x = 0; x < world.size; x += 1) {
        if (world.terrain[z]?.[x]?.kind === "meadow") {
          meadowKeys.push(`${x},${z}`);
        }
      }
    }
    expect(meadowKeys.length).toBeGreaterThan(3);
    const occupiedMarks = collectVillagePaintMarks(
      createPaintMarkQuery(world, new Set(meadowKeys.slice(0, 3)), [], () => 0)
    );
    const openMarks = collectVillagePaintMarks(
      createPaintMarkQuery(world, new Set(), [], () => 0)
    );
    expect(occupiedMarks.length).toBeLessThan(openMarks.length);
  });

  it("creates, retints and disposes an instanced mark layer", () => {
    const world = createClassicIslandWorld(7).getState();
    const marks = collectVillagePaintMarks(
      createPaintMarkQuery(world, new Set(), [], () => 0.02)
    );
    const layer = createPaintMarkLayer(marks);
    expect(layer.count).toBe(marks.length);
    expect(layer.group.getObjectByName("village-paint-mark-mesh")).toBeDefined();

    layer.setSeasonBlend({ bloom: 0, highWater: 0, winter: 1 });
    layer.update(1.25, 0.8);
    expect(() => layer.dispose()).not.toThrow();
    expect(() => layer.dispose()).not.toThrow();
  });
});

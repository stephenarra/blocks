import { Box3, Triangle, Vector3 } from "three";
import { deck } from "@/components/village/crossing/brook";
import { millHub } from "@/components/village/millKit";
import { buildRiverBridge } from "@/components/village/riverBridge";
import { marketVendor, marketVisitor } from "@blocks/core";
import { afterAll, describe, expect, it } from "vitest";
import { createStorybook3DKit } from "@/components/village/storybook3DKit";

describe("storybook building kit", () => {
  const kit = createStorybook3DKit();
  afterAll(() => kit.dispose());

  const triangles = (mesh: typeof kit.market) =>
    (mesh.index ?? mesh.getAttribute("position")).count / 3;

  it("keeps repeated pieces within their original budgets", () => {
    expect(triangles(kit.wallPost)).toBeLessThanOrEqual(480);
    expect(triangles(kit.wallSegment)).toBeLessThanOrEqual(804);
    expect(triangles(kit.wallGate)).toBeLessThanOrEqual(1914);
    expect(triangles(kit.mill) + triangles(kit.millSails)).toBeLessThanOrEqual(
      8632
    );
    expect(triangles(kit.market)).toBeLessThanOrEqual(Math.floor(7368 * 1.15));
    expect(triangles(kit.townHall)).toBeLessThanOrEqual(8500);
    expect(triangles(kit.ruinedBuilding)).toBeLessThanOrEqual(1800);
    expect(triangles(kit.collapsedBridge)).toBeLessThanOrEqual(1200);
  });

  it("supplies merged, finite vertex paint and normals for both passes", () => {
    for (const mesh of [
      kit.wallPost,
      kit.wallSegment,
      kit.wallGate,
      kit.mill,
      kit.millSails,
      kit.market,
      kit.townHall,
      kit.ruinedBuilding,
      kit.collapsedBridge,
      kit.watchtower,
      kit.distantTower,
      kit.willowTrunk,
      kit.willowCrown,
      kit.appleTrunk,
      kit.appleCrown,
      ...kit.reeds,
    ]) {
      const vertices = mesh.getAttribute("position").count;
      expect(vertices).toBeGreaterThan(0);
      for (const name of ["position", "normal", "color"]) {
        const attr = mesh.getAttribute(name);
        expect(attr.count).toBe(vertices);
        expect(attr.array.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it("clears the mill facade through a full revolution", () => {
    // Rotation about Z preserves depth and radial distance. Test the entire
    // swept disc, allowing only the central shaft to meet the rotor.
    const [x, y, z] = millHub;
    const sails = kit.millSails.getAttribute("position");
    let radius = 0;
    let back = Infinity;
    for (let i = 0; i < sails.count; i++) {
      radius = Math.max(radius, Math.hypot(sails.getX(i), sails.getY(i)));
      back = Math.min(back, z + sails.getZ(i));
    }
    const body = kit.mill.getAttribute("position");
    expect(kit.mill.index).toBeNull();
    let front = -Infinity;
    for (let i = 0; i < body.count; i += 3) {
      const triangle = [i, i + 1, i + 2];
      if (triangle.every((j) => body.getY(j) < y - radius)) continue;
      if (
        triangle.every(
          (j) => Math.hypot(body.getX(j) - x, body.getY(j) - y) < 0.08
        )
      )
        continue;
      for (const j of triangle) front = Math.max(front, body.getZ(j));
    }
    expect(back - front).toBeGreaterThan(0.005);
  });

  it("leaves room for both market participants", () => {
    kit.market.computeBoundingBox();
    for (const [, z] of [marketVisitor, marketVendor]) {
      expect(kit.market.boundingBox!.max.z).toBeLessThan(z - 0.18);
    }
  });

  it("joins opposing half walls and keeps a clear passage under the arch", () => {
    kit.wallSegment.computeBoundingBox();
    kit.wallPost.computeBoundingBox();
    const span = kit.wallSegment.boundingBox!;
    expect(span.min.x).toBeLessThan(kit.wallPost.boundingBox!.max.x);
    expect(span.max.x).toBeGreaterThanOrEqual(0.5);
    expect(span.max.x).toBeLessThan(0.6);

    // Allow a low threshold while testing the whole triangle, including
    // surfaces that cross the passage with all three corners outside it.
    const passage = new Box3(
      new Vector3(-0.5, 0.06, -0.2),
      new Vector3(0.5, 0.74, 0.2)
    );
    const face = new Triangle();
    const p = kit.wallGate.getAttribute("position");
    expect(kit.wallGate.index).toBeNull();
    for (let i = 0; i < p.count; i += 3) {
      face.a.fromBufferAttribute(p, i);
      face.b.fromBufferAttribute(p, i + 1);
      face.c.fromBufferAttribute(p, i + 2);
      expect(passage.intersectsTriangle(face)).toBe(false);
    }
  });

  it("reduces watchtower geometry cleanly at distance and keeps distinct riverbank plant clumps", () => {
    const closeTris = triangles(kit.watchtower);
    const farTris = triangles(kit.distantTower);
    expect(farTris).toBeLessThan(closeTris * 0.45);
    expect(farTris).toBeLessThanOrEqual(5200);

    const reedCounts = kit.reeds.map((geo) => {
      geo.computeBoundingBox();
      expect(geo.boundingBox!.min.y).toBeLessThanOrEqual(0.02);
      expect(geo.boundingBox!.max.y).toBeGreaterThan(0.25);
      expect(geo.boundingBox!.max.y).toBeLessThan(0.85);
      return triangles(geo);
    });
    expect(new Set(reedCounts).size).toBe(3);
    for (const count of reedCounts) {
      expect(count).toBeLessThanOrEqual(1600);
    }
  });

  it("keeps the storybook trees grounded and within triangle budgets", () => {
    expect(triangles(kit.willowTrunk) + triangles(kit.willowCrown)).toBeLessThanOrEqual(9000);
    expect(triangles(kit.appleTrunk) + triangles(kit.appleCrown)).toBeLessThanOrEqual(7500);
    for (const trunk of [kit.willowTrunk, kit.appleTrunk]) {
      trunk.computeBoundingBox();
      expect(trunk.boundingBox!.min.y).toBeLessThanOrEqual(0.02);
      expect(trunk.boundingBox!.max.y).toBeGreaterThan(0.8);
    }
  });

  it("keeps the river bridge within budget with an unobstructed walking deck", () => {
    const bridge = buildRiverBridge();
    try {
      expect(triangles(bridge)).toBeLessThanOrEqual(9000);
      const pos = bridge.getAttribute("position");
      for (const name of ["position", "normal", "color"]) {
        const attr = bridge.getAttribute(name);
        expect(attr.count).toBe(pos.count);
        expect(attr.array.every(Number.isFinite)).toBe(true);
      }
      // Every vertex inside the walker corridor must sit at or below deck(x) + tiny flag tolerance
      const corridorZ = 0.48 / 0.79;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (Math.abs(z) < corridorZ) {
          expect(y).toBeLessThanOrEqual(deck(x) + 0.01);
        }
      }
    } finally {
      bridge.dispose();
    }
  });
});

import * as T from "three";
import { describe, expect, it } from "vitest";
import { createStorybook3DKit } from "@/components/village/storybook3DKit";
import { createDetailKit } from "@/components/village/detailKit";
import { mergeStaticPlacements } from "@/components/village/mergeStaticGeometry";
import { planVillageDetails } from "@/components/village/detailPlacement";
import { buildCritterGeometryKit } from "@/components/village/critters";
import { buildLandmarkKit } from "@/components/village/landmarkKit";
import { createStarterVillage, deriveVillageFeatures, planGardens, pedestrianSpace } from "@blocks/core";
import { buildVillageField } from "@/components/village/villageField";

function assertValidPaintedGeometry(
  geometry: T.BufferGeometry,
  label: string
): void {
  const pos = geometry.getAttribute("position");
  expect(pos, `${label} should have position attribute`).toBeDefined();
  expect(pos.count, `${label} should be non-empty`).toBeGreaterThan(0);

  const normal = geometry.getAttribute("normal");
  expect(normal, `${label} should have normal attribute`).toBeDefined();
  expect(normal.count).toBe(pos.count);

  const color = geometry.getAttribute("color");
  expect(color, `${label} should have vertex color attribute`).toBeDefined();
  expect(color.count).toBe(pos.count);

  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  expect(box, `${label} should have a bounding box`).not.toBeNull();
  if (!box) return;

  for (const v of [
    box.min.x,
    box.min.y,
    box.min.z,
    box.max.x,
    box.max.y,
    box.max.z,
  ]) {
    expect(Number.isFinite(v), `${label} bounds must be finite`).toBe(true);
  }

  const size = new T.Vector3();
  box.getSize(size);
  expect(size.length(), `${label} bounds should be non-degenerate`).toBeGreaterThan(0);
}

describe("Village 3D cached geometry kits", () => {
  it("builds valid, finite, vertex-colored geometries for Storybook3DKit and disposes cleanly", () => {
    const kit = createStorybook3DKit();
    try {
      for (const [key, value] of Object.entries(kit)) {
        if (key === "dispose") continue;
        if (Array.isArray(value)) {
          value.forEach((geom, idx) => {
            if (geom instanceof T.BufferGeometry) {
              assertValidPaintedGeometry(geom, `storybook.${key}[${idx}]`);
            }
          });
        } else if (value instanceof T.BufferGeometry) {
          assertValidPaintedGeometry(value, `storybook.${key}`);
        }
      }
    } finally {
      expect(() => kit.dispose()).not.toThrow();
    }
  });

  it("builds valid, finite, vertex-colored geometries for CritterGeometryKit and disposes cleanly", () => {
    const kit = buildCritterGeometryKit();
    try {
      for (const [species, variants] of Object.entries(kit.species)) {
        expect(variants.length).toBeGreaterThan(0);
        variants.forEach((parts, variantIdx) => {
          for (const [partName, geom] of Object.entries(parts)) {
            if (geom instanceof T.BufferGeometry) {
              assertValidPaintedGeometry(
                geom,
                `critters.${species}[${variantIdx}].${partName}`
              );
            }
          }
        });
      }

      for (const [propName, geom] of Object.entries(kit.props)) {
        if (geom instanceof T.BufferGeometry) {
          assertValidPaintedGeometry(geom, `critters.props.${propName}`);
        }
      }
    } finally {
      expect(() => kit.dispose()).not.toThrow();
    }
  });

  it("builds valid, finite, vertex-colored geometries for LandmarkGeometryKit and disposes cleanly", () => {
    const kit = buildLandmarkKit();
    try {
      for (const [kind, geom] of Object.entries(kit.byKind)) {
        assertValidPaintedGeometry(geom, `landmarks.${kind}`);
      }
    } finally {
      expect(() => kit.dispose()).not.toThrow();
    }
  });

  it("builds valid, finite, vertex-colored geometries for DetailKit and disposes cleanly", () => {
    const kit = createDetailKit();
    try {
      for (const [key, value] of Object.entries(kit)) {
        if (key === "dispose") continue;
        if (value instanceof T.BufferGeometry) {
          assertValidPaintedGeometry(value, `detail.${key}`);
        }
      }
    } finally {
      expect(() => kit.dispose()).not.toThrow();
    }
  });

  it("merges static placements into one vertex-colored geometry with finite transforms", () => {
    const kit = createDetailKit();
    try {
      const rotation = new T.Quaternion().setFromAxisAngle(
        new T.Vector3(0, 1, 0),
        Math.PI / 2
      );
      const a = new T.Matrix4().makeTranslation(1, 0.5, -2);
      const b = new T.Matrix4().compose(
        new T.Vector3(-1, 0, 2),
        rotation,
        new T.Vector3(1.5, 1.5, 1.5)
      );
      const merged = mergeStaticPlacements([
        { geometry: kit.fern, matrix: a },
        { geometry: kit.bench, matrix: b },
        { geometry: kit.fern, matrix: b },
      ]);
      expect(merged).not.toBeNull();
      assertValidPaintedGeometry(merged!, "merged.static");
      const expected =
        kit.fern.getAttribute("position").count * 2 +
        kit.bench.getAttribute("position").count;
      expect(merged!.getAttribute("position").count).toBe(expected);
      expect(merged!.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
      expect(merged!.getAttribute("color").count).toBe(expected);
      const src = kit.fern.getAttribute("position");
      const dst = merged!.getAttribute("position");
      expect(dst.getX(0)).toBeCloseTo(src.getX(0) + 1);
      expect(dst.getY(0)).toBeCloseTo(src.getY(0) + 0.5);
      expect(dst.getZ(0)).toBeCloseTo(src.getZ(0) - 2);
      merged!.dispose();
    } finally {
      kit.dispose();
    }
  });

  it("places deterministic environmental details without overlapping water or outside the island rim", () => {
    const world = createStarterVillage("willow_bend");
    const features = deriveVillageFeatures(world);
    const field = buildVillageField(world, features);
    const gardens = planGardens(world, pedestrianSpace(world));
    const input = {
      world,
      field,
      bridges: features.bridges,
      gardens,
      trees: [{ key: "willow:6:6", kind: "willow" as const, x: -2.2, z: -2.2, scale: 0.76 }],
      bankRocks: [{ key: "rock:1", x: 0.9, z: 1.5, scale: 0.9, rotY: 0.5 }],
      fishingSpots: [],
    };
    const first = planVillageDetails(input);
    const second = planVillageDetails(input);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(10);
    for (const item of first) {
      expect(Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.z)).toBe(true);
      expect(Math.hypot(item.x, item.z)).toBeLessThanOrEqual(8.6);
      expect(field.sampleWaterDistance(item.x, item.z)).toBeGreaterThanOrEqual(0.07);
    }
  });
});

import * as T from "three";
import { describe, expect, it } from "vitest";
import { createStorybook3DKit } from "@/components/village/storybook3DKit";
import { buildCritterGeometryKit } from "@/components/village/critters";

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
});

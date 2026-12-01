import { expect, it } from "vitest";
import { LITE_PLACEABLE_PARTS } from "@blocks/core";
import type { BufferGeometry } from "three";
import { getPartGeometry } from "@/components/editor/parts/geometries";
import { getLitePartGeometry } from "@/components/lite/litePartGeometries";

function triangles(geometry: BufferGeometry) {
  return (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
}

it("caches colored meshes within the original part catalog's triangle budget", () => {
  let originalTotal = 0;
  let moldedTotal = 0;
  for (const kind of ["cockpit", ...LITE_PLACEABLE_PARTS]) {
    const geometry = getLitePartGeometry(kind);
    expect(getLitePartGeometry(kind)).toBe(geometry);
    expect(geometry.getAttribute("color").count).toBe(geometry.getAttribute("position").count);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    expect(Math.max(...bounds.max.toArray(), ...bounds.min.toArray().map(Math.abs))).toBeLessThanOrEqual(0.58);
    moldedTotal += triangles(geometry);
    originalTotal += triangles(getPartGeometry(kind));
  }
  expect(moldedTotal).toBeLessThan(originalTotal);
});

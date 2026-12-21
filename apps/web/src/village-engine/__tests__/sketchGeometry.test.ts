import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  createInkEdges,
  createSketchBox,
  createSketchCylinder,
  createSketchPlank,
  createSketchRoof,
  wobbleGeometry,
} from "../sketchGeometry";

function positionsOf(geo: THREE.BufferGeometry): Float32Array {
  const attr = geo.getAttribute("position") as THREE.BufferAttribute;
  return attr.array as Float32Array;
}

function expectFiniteGeometry(geo: THREE.BufferGeometry): void {
  const position = geo.getAttribute("position") as THREE.BufferAttribute;
  const normal = geo.getAttribute("normal") as THREE.BufferAttribute;
  expect(position).toBeDefined();
  expect(position.count).toBeGreaterThan(0);
  expect(normal).toBeDefined();
  expect(normal.count).toBe(position.count);

  for (let i = 0; i < position.count; i += 1) {
    expect(Number.isFinite(position.getX(i))).toBe(true);
    expect(Number.isFinite(position.getY(i))).toBe(true);
    expect(Number.isFinite(position.getZ(i))).toBe(true);

    const nx = normal.getX(i);
    const ny = normal.getY(i);
    const nz = normal.getZ(i);
    const length = Math.hypot(nx, ny, nz);
    expect(Number.isFinite(length)).toBe(true);
    expect(length).toBeGreaterThan(0.99);
    expect(length).toBeLessThan(1.01);
  }

  expect(geo.boundingSphere).not.toBeNull();
  const sphere = geo.boundingSphere as THREE.Sphere;
  expect(Number.isFinite(sphere.radius)).toBe(true);
  expect(sphere.radius).toBeGreaterThan(0);
}

describe("sketchGeometry", () => {
  it("wobbleGeometry is deterministic for identical seeds and differs across seeds", () => {
    const a = wobbleGeometry(new THREE.BoxGeometry(2, 1, 1, 3, 2, 2), {
      amplitude: 0.05,
      frequency: 2.5,
      seed: 7,
    });
    const b = wobbleGeometry(new THREE.BoxGeometry(2, 1, 1, 3, 2, 2), {
      amplitude: 0.05,
      frequency: 2.5,
      seed: 7,
    });
    const c = wobbleGeometry(new THREE.BoxGeometry(2, 1, 1, 3, 2, 2), {
      amplitude: 0.05,
      frequency: 2.5,
      seed: 8,
    });

    expect(Array.from(positionsOf(a))).toEqual(Array.from(positionsOf(b)));
    expect(Array.from(positionsOf(a))).not.toEqual(Array.from(positionsOf(c)));

    a.dispose();
    b.dispose();
    c.dispose();
  });

  it("wobbleGeometry lockBottom keeps bottom vertices grounded in Y", () => {
    const raw = new THREE.BoxGeometry(2, 1, 2, 4, 4, 4);
    const before = positionsOf(raw).slice();
    const locked = wobbleGeometry(raw, {
      amplitude: 0.06,
      frequency: 3,
      seed: 4,
      lockBottom: true,
    });
    const after = positionsOf(locked);

    let checked = 0;
    for (let i = 0; i < after.length; i += 3) {
      if (Math.abs((before[i + 1] as number) + 0.5) < 1e-6) {
        expect(after[i + 1]).toBeCloseTo(-0.5, 6);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);

    // Top vertices should still receive some vertical wobble.
    const topMoved = Array.from({ length: after.length / 3 }).some((_, v) => {
      const yBefore = before[v * 3 + 1] as number;
      return yBefore > 0.49 && Math.abs(after[v * 3 + 1] - yBefore) > 1e-5;
    });
    expect(topMoved).toBe(true);
    locked.dispose();
  });

  it("createSketchBox batter widens the base relative to the top", () => {
    const geo = createSketchBox(2, 2, 1, {
      batter: 0.1,
      amplitude: 0,
      seed: 3,
    });
    expectFiniteGeometry(geo);

    const attr = geo.getAttribute("position") as THREE.BufferAttribute;
    let bottomWidth = 0;
    let topWidth = 0;
    for (let i = 0; i < attr.count; i += 1) {
      const x = attr.getX(i);
      const y = attr.getY(i);
      if (y < -0.9) bottomWidth = Math.max(bottomWidth, Math.abs(x));
      if (y > 0.9) topWidth = Math.max(topWidth, Math.abs(x));
    }

    expect(bottomWidth).toBeGreaterThan(1);
    expect(topWidth).toBeGreaterThan(0);
    expect(bottomWidth).toBeGreaterThan(topWidth);
    geo.dispose();
  });

  it("createSketchRoof sags at the middle of the ridge and has valid normals", () => {
    const geo = createSketchRoof(3, 1.2, 2, {
      amplitude: 0,
      sag: 0.08,
    });
    expectFiniteGeometry(geo);

    const attr = geo.getAttribute("position") as THREE.BufferAttribute;
    let endRidgeY = Number.NEGATIVE_INFINITY;
    let midRidgeY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < attr.count; i += 1) {
      const x = attr.getX(i);
      const y = attr.getY(i);
      const z = attr.getZ(i);
      if (Math.abs(z) > 0.01) continue;
      if (Math.abs(x) > 1.49) endRidgeY = Math.max(endRidgeY, y);
      if (Math.abs(x) < 0.01) midRidgeY = Math.max(midRidgeY, y);
    }

    expect(Number.isFinite(endRidgeY)).toBe(true);
    expect(Number.isFinite(midRidgeY)).toBe(true);
    expect(midRidgeY).toBeLessThan(endRidgeY);
    geo.dispose();
  });

  it("createSketchCylinder and createSketchPlank produce valid non-empty geometries", () => {
    const cylinder = createSketchCylinder(0.4, 0.55, 1.8, 12, 5, { seed: 9 });
    expectFiniteGeometry(cylinder);
    expect(positionsOf(cylinder).length).toBeGreaterThan(0);

    const cylinderAgain = createSketchCylinder(0.4, 0.55, 1.8, 12, 5, {
      seed: 9,
    });
    expect(Array.from(positionsOf(cylinder))).toEqual(
      Array.from(positionsOf(cylinderAgain))
    );

    const plank = createSketchPlank(2, 0.12, 0.4, 12);
    expectFiniteGeometry(plank);
    expect(positionsOf(plank).length).toBeGreaterThan(0);

    const plankAgain = createSketchPlank(2, 0.12, 0.4, 12);
    expect(Array.from(positionsOf(plank))).toEqual(
      Array.from(positionsOf(plankAgain))
    );

    cylinder.dispose();
    cylinderAgain.dispose();
    plank.dispose();
    plankAgain.dispose();
  });

  it("createInkEdges builds tapered ribbon meshes with deterministic wobble", () => {
    const geo = new THREE.BoxGeometry(2, 2, 2);
    const raw = new THREE.EdgesGeometry(geo, 22);
    const rawCount = (raw.getAttribute("position") as THREE.BufferAttribute)
      .count;

    const ink = createInkEdges(geo, { seed: 5 });
    expect(ink).toBeInstanceOf(THREE.Mesh);

    const inkPosition = ink.geometry.getAttribute(
      "position"
    ) as THREE.BufferAttribute;
    expect(inkPosition.count).toBeGreaterThan(rawCount);
    expect(ink.geometry.getAttribute("normal")).toBeDefined();
    expect(ink.geometry.getAttribute("uv")).toBeDefined();
    expect(ink.geometry.index).not.toBeNull();

    // Ribbon vertices carry a (-1/+1) side coordinate and 0..1 stroke parameter.
    const uv = ink.geometry.getAttribute("uv") as THREE.BufferAttribute;
    expect(uv.count).toBe(inkPosition.count);
    for (let i = 0; i < uv.count; i += 1) {
      expect(Math.abs(uv.getX(i))).toBeCloseTo(1, 5);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getY(i)).toBeLessThanOrEqual(1);
    }

    const material = ink.material as THREE.ShaderMaterial;
    expect(material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(material.uniforms.uInkColor.value.getHex()).toBe(0x2c221b);
    expect(material.uniforms.uInkOpacity.value).toBeCloseTo(0.62, 5);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);

    const again = createInkEdges(geo, { seed: 5 });
    expect(Array.from(positionsOf(ink.geometry))).toEqual(
      Array.from(positionsOf(again.geometry))
    );

    raw.dispose();
    ink.geometry.dispose();
    material.dispose();
    again.geometry.dispose();
    (again.material as THREE.Material).dispose();
    geo.dispose();
  });
});

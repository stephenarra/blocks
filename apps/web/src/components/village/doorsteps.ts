import { cottageWear } from "./cottageWear";
import * as T from "three";
export { buildingPose } from "@blocks/core";
import { buildingPose, type VillageBuilding } from "@blocks/core";
import { seeded, type Point } from "./crossing/paint";
import type { VillageField } from "./villageField";

// Local X/Z in the same units as the building. Plants flank the walkable lane.
type Layout = {
  entry: [number, number];
  beds: [number, number, number][];
  lights: [number, number, number, number][];
};

const layouts: Partial<Record<VillageBuilding["kind"], Layout>> = {
  town_center: {
    entry: [0.425, 1.02],
    beds: [
      [-0.81, 0.67, 0.22],
      [-0.49, 0.68, 0.15],
      [-0.18, 0.68, 0.16],
    ],
    lights: [
      [0.425, 1.08, 0.77, 1],
      [-0.49, 0.72, 0.56, 0.66],
      [0.37, -0.72, 0.48, 0.59],
    ],
  },
  cottage: {
    entry: [0.425, 1.02],
    beds: [
      [-0.8, 0.72, 0.24],
      [-0.48, 0.69, 0.16],
      [0.84, 0.71, 0.21],
    ],
    lights: [
      [-0.46, 0.78, 0.54, 0.78],
      [0.425, 1.08, 0.69, 1],
      [-0.4, -0.71, 0.48, 0.62],
    ],
  },
  market: {
    entry: [0, 0.76],
    beds: [
      [-0.86, 0.7, 0.19],
      [0.72, 0.63, 0.22],
    ],
    lights: [
      [-0.74, 0.73, 0.76, 1],
      [0.78, -0.22, 0.51, 0.65],
      [-0.78, -0.22, 0.51, 0.65],
      [0, -0.75, 0.46, 0.6],
    ],
  },
};

// Estimate local exposure once per placement or field change. Order matches
// the signed local wall normals in cottagePigment.
export function wallExposure(
  building: VillageBuilding,
  field: Pick<VillageField, "sampleWaterDistance">
) {
  const { project } = buildingPose(building);
  const damp = (x: number, z: number) =>
    1 -
    T.MathUtils.smoothstep(
      field.sampleWaterDistance(...project(x, z)),
      0.05,
      1.45
    );
  return new T.Vector4(
    damp(-0.9, 0),
    damp(0.9, 0),
    damp(0, -0.55),
    damp(0, 0.55)
  );
}

// Write a soft pool into nearby terrain vertices once per edit. The ground
// shader fades it in at dusk, without a dynamic light or decal per window.
export function bakeDoorstepLight(
  ground: T.PlaneGeometry,
  buildings: VillageBuilding[]
) {
  const {
    width,
    height,
    widthSegments: cols,
    heightSegments: rows,
  } = ground.parameters;
  const pos = ground.getAttribute("position");
  const wash = new Float32Array(pos.count);
  for (const b of buildings) {
    const layout = layouts[b.kind];
    if (!layout) continue;
    const { project, scale } = buildingPose(b);
    for (const [u, v, reach, power] of layout.lights) {
      const [x, z] = project(u, v);
      const r = reach * scale;
      const left = Math.max(0, Math.floor(((x - r) / width + 0.5) * cols));
      const top = Math.max(0, Math.floor(((z - r) / height + 0.5) * rows));
      const right = Math.min(cols, Math.ceil(((x + r) / width + 0.5) * cols));
      const bottom = Math.min(rows, Math.ceil(((z + r) / height + 0.5) * rows));
      for (let j = top; j <= bottom; j++)
        for (let i = left; i <= right; i++) {
          const k = j * (cols + 1) + i;
          const d = ((pos.getX(k) - x) ** 2 + (pos.getZ(k) - z) ** 2) / (r * r);
          wash[k] = Math.max(wash[k]!, power * Math.max(0, 1 - d) ** 3);
        }
    }
  }
  ground.setAttribute("doorLight", new T.BufferAttribute(wash, 1));
}

// One non-interactive mesh across the village. Folded leaves and tilted
// petals keep their shape from both sides of an orbit.
export function buildDoorsteps(
  buildings: VillageBuilding[],
  field: Pick<VillageField, "sampleHeight" | "sampleWaterDistance">
) {
  const positions: number[] = [],
    colors: number[] = [];
  const palette = new Map<string, T.Color>();
  for (const b of buildings) {
    const layout = layouts[b.kind];
    if (!layout) continue;
    const { project, scale } = buildingPose(b);
    const random = seeded(
      [...b.id].reduce((n, char) => Math.imul(n, 31) + char.charCodeAt(0), 17)
    );
    const point = (x: number, z: number, y: number): Point => {
      const [wx, wz] = project(x, z);
      return [wx, y, wz];
    };
    function triangle(a: Point, b: Point, c: Point, color: string) {
      if (!palette.has(color)) palette.set(color, new T.Color(color));
      const { r, g, b: blue } = palette.get(color)!;
      positions.push(...a, ...b, ...c);
      colors.push(r, g, blue, r, g, blue, r, g, blue);
    }
    function ground(x: number, z: number) {
      const [wx, wz] = project(x, z);
      if (field.sampleWaterDistance(wx, wz) < 0.09) return null;
      return field.sampleHeight(wx, wz);
    }
    const [x0, z0] = layout.entry;
    for (let i = 0; i < 7; i++) {
      const x = x0 + (i % 2 ? -0.12 : 0.1) - i * 0.024 + random() * 0.055;
      const z = z0 + 0.074 + i * 0.078;
      const y = ground(x, z);
      if (y === null) continue;
      const top = y + 0.012 * scale;
      const radius = 0.137 - i * 0.009;
      const tint = ["#d5bfa2", "#c9b8a1", "#e2cfac"][i % 3]!;
      const rim = Array.from({ length: 9 }, (_, k) => {
        const a = (k * 2 * Math.PI) / 9,
          r = radius * (0.8 + random() * 0.34);
        return point(
          x + r * Math.cos(a),
          z + r * 0.57 * Math.sin(a),
          top - random() * 0.004
        );
      });
      rim.forEach((a, k) => {
        const next = rim[(k + 1) % rim.length]!;
        const foot: Point = [a[0], y - 0.02, a[2]],
          end: Point = [next[0], y - 0.02, next[2]];
        triangle(point(x, z, top + 0.003), next, a, tint);
        triangle(a, next, foot, "#93785d");
        triangle(foot, next, end, "#93785d");
      });
    }
    const accent = cottageWear(b.id).flowers;
    for (const [cx, cz, r] of layout.beds) {
      const drift = random() * Math.PI * 2;
      const blooms = 6 + Math.floor(random() * 7);
      const peak = 0.17 + random() * 0.14;
      for (let i = 0; i < 19; i++) {
        const angle = drift + i * 2.4,
          spread = r * Math.sqrt(i / 19);
        const x = cx + Math.cos(angle) * spread,
          z = cz + Math.sin(angle) * spread * 0.56;
        const y = ground(x, z);
        if (y === null) continue;
        const base = point(x, z, y - 0.009);
        for (let k = 0; k < 4; k++) {
          const a = angle + k * 1.57,
            dx = Math.cos(a),
            dz = Math.sin(a);
          const h = (0.04 + random() * 0.062) * scale;
          const tip = point(x + 0.074 * dx, z + 0.074 * dz, y + h);
          const mid = point(x + 0.033 * dx, z + 0.033 * dz, y + h * 0.75);
          for (const sign of [-1, 1]) {
            const edge = point(
              x + 0.04 * dx + 0.022 * dz * sign,
              z + 0.04 * dz - 0.022 * dx * sign,
              y + h * 0.49
            );
            triangle(base, mid, edge, "#566338");
            triangle(mid, tip, edge, sign < 0 ? "#829448" : "#a6ad5d");
          }
        }
        if (i >= blooms) continue;
        const h =
          y + (peak * (1 - (0.43 * spread) / r) + 0.046 * random()) * scale;
        const fx = x + Math.sin(angle) * 0.041;
        const heart = point(fx, z, h);
        triangle(base, point(x + 0.009, z, y), heart, "#63723b");
        const tint = i % 3 === 0 ? "#fff4d6" : accent;
        const size = 0.024 + random() * 0.018;
        const tilt = 0.36 + random() * 0.89;
        function petal(t: number, length: number): Point {
          return point(
            fx + Math.cos(t) * length,
            z + Math.sin(t) * length * Math.cos(tilt),
            h + (0.006 - Math.sin(t) * length * Math.sin(tilt)) * scale
          );
        }
        const center = point(fx, z + 0.006, h + 0.011 * scale);
        for (let k = 0; k < 5; k++) {
          const a = (k * 2 * Math.PI) / 5 + angle;
          const tip = petal(a, size),
            left = petal(a - 0.4, size * 0.88),
            right = petal(a + 0.4, size * 0.88);
          triangle(heart, left, tip, tint);
          triangle(heart, tip, right, tint);
          triangle(
            center,
            petal(a, 0.011),
            petal(a + (2 * Math.PI) / 5, 0.011),
            "#e3a844"
          );
        }
      }
    }
  }
  const mesh = new T.BufferGeometry();
  mesh.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  mesh.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  mesh.computeVertexNormals();
  return mesh;
}

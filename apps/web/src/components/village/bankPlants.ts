import * as T from "three";
import { LEAF_A, LEAF_B } from "./buildingParts";
import { Paint, sheet, tau, type Point } from "./crossing/paint";

/**
 * Reusable riverbank clumps for the painted village.
 *
 * One merged, vertex-painted mesh per variant. The crown meets the ground at
 * y = 0 and the roots end just below it. Tips stay near half a unit, the same
 * scale as the procedural reed tuft, so the existing bank placement still sits
 * beside the shore boulders. Placement, variant choice, and sway belong to the parent.
 *
 * 0 — tall sedge fan combed down-river, russet seedhead held inside the leaves.
 * 1 — lower, wider sword leaves and one muted iris.
 * 2 — open stand: low herbs on one side, a single cattail on the other.
 */

type Palette = "reed" | "sword" | "herb" | "sheath" | "fall" | "standard";

interface Blade {
  at: Point;
  yaw: number;
  length: number;
  width: number;
  lean: number;
  curl: number;
  fold: number;
  twist: number;
  nx: number;
  ny: number;
  palette: Palette;
  shift: number;
}

const reedMid = new T.Color(LEAF_A);
const reedTip = new T.Color(LEAF_B);
const reedBase = new T.Color("#4e5c38");
const reedEdge = new T.Color("#5a6b3e");
const swordBase = new T.Color("#4a5c44");
const swordMid = new T.Color("#7d9460");
const swordTip = new T.Color("#a9bb78");
const herbBase = new T.Color("#5c6842");
const herbTip = new T.Color("#c3ce8a");
const sheathBase = new T.Color("#534c40");
const sheathTip = new T.Color("#6d754c");
const stemBase = new T.Color("#4a4036");
const stemTip = new T.Color("#6a7c49");
const russetDeep = new T.Color("#5c3a2c");
const russet = new T.Color("#8d5c3e");
const fallBase = new T.Color("#6e6280");
const fallTip = new T.Color("#b7aaba");
const fallSignal = new T.Color("#a07c4e");
const standardBase = new T.Color("#7d738c");
const standardTip = new T.Color("#b3a8be");
const damp = new T.Color("#4c463c");
const moss = new T.Color("#667048");
const scratch = new T.Color();

function paintSheet(
  p: Paint,
  nx: number,
  ny: number,
  point: (along: number, across: number) => Point,
  tint: (along: number, across: number) => T.Color,
) {
  const g = sheet(nx, ny, point);
  const count = g.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const along = (i % (nx + 1)) / nx;
    const across = Math.floor(i / (nx + 1)) / ny;
    tint(along, across).toArray(colors, i * 3);
  }
  g.setAttribute("color", new T.BufferAttribute(colors, 3));
  p.raw(g);
}

function bladeTint(palette: Palette, along: number, across: number, shift: number) {
  const edge = Math.abs(across - 0.5) * 2;
  if (palette === "sword") {
    scratch.copy(swordBase).lerp(swordMid, Math.min(1, along * 1.6));
    if (along > 0.45) scratch.lerp(swordTip, (along - 0.45) / 0.55);
  } else if (palette === "herb") {
    scratch.copy(herbBase).lerp(herbTip, along);
  } else if (palette === "sheath") {
    scratch.copy(sheathBase).lerp(sheathTip, along * 0.7);
  } else if (palette === "fall") {
    scratch.copy(fallBase).lerp(fallTip, along);
    if (along > 0.16 && along < 0.4 && edge < 0.22) {
      const band = (1 - edge / 0.22) * (1 - Math.abs(along - 0.27) / 0.12);
      scratch.lerp(fallSignal, Math.max(0, band) * 0.55);
    }
    scratch.lerp(fallBase, edge * 0.35);
  } else if (palette === "standard") {
    scratch.copy(standardBase).lerp(standardTip, along);
    scratch.lerp(standardBase, edge * 0.3);
  } else {
    scratch.copy(reedBase).lerp(reedMid, Math.min(1, along * 1.65));
    if (along > 0.42) scratch.lerp(reedTip, (along - 0.42) / 0.58);
    if (along < 0.16) scratch.lerp(damp, ((0.16 - along) / 0.16) * 0.5);
  }
  if (palette === "reed" || palette === "sword" || palette === "herb" || palette === "sheath") {
    scratch.lerp(reedEdge, edge * (palette === "sword" ? 0.28 : 0.38));
  }
  if (palette !== "fall" && palette !== "standard") {
    if (shift > 0) scratch.lerp(reedTip, shift * 0.16);
    else if (shift < 0) scratch.lerp(reedBase, -shift * 0.16);
  }
  return scratch;
}

function addBlade(p: Paint, b: Blade) {
  const dirX = Math.sin(b.yaw);
  const dirZ = Math.cos(b.yaw);
  const sideX = Math.cos(b.yaw);
  const sideZ = -Math.sin(b.yaw);
  paintSheet(
    p,
    b.nx,
    b.ny,
    (along, across) => {
      const side = across - 0.5;
      const taper = 0.14 + 0.86 * Math.pow(1 - along, 0.58);
      const half = side * b.width * taper;
      const crease = Math.min(1, Math.abs(side) * 2);
      const roll = (along - 0.18) * b.twist;
      const lateral = half * Math.cos(roll);
      const out = b.length * b.lean * along * along;
      const y =
        b.at[1] +
        b.length * (along - b.curl * along * along) -
        crease * b.fold * (0.62 + 0.38 * (1 - along)) +
        half * Math.sin(roll) * 0.8;
      return [
        b.at[0] + sideX * lateral + dirX * out,
        y,
        b.at[2] + sideZ * lateral + dirZ * out,
      ];
    },
    (along, across) => bladeTint(b.palette, along, across, b.shift),
  );
}

function leaf(
  at: Point,
  yaw: number,
  length: number,
  width: number,
  lean: number,
  curl: number,
  fold: number,
  palette: Palette,
  nx: number,
  ny: number,
  shift = 0,
  twist = 0.4,
): Blade {
  return {
    at,
    yaw,
    length,
    width,
    lean,
    curl,
    fold,
    twist,
    nx,
    ny,
    palette,
    shift,
  };
}

function addTube(
  p: Paint,
  from: Point,
  bend: Point,
  to: Point,
  radius: (t: number) => number,
  tint: (t: number) => T.Color,
  steps: number,
  sides: number,
) {
  const path = new T.QuadraticBezierCurve3(
    new T.Vector3(...from),
    new T.Vector3(...bend),
    new T.Vector3(...to),
  );
  const rings = steps + 1;
  const positions = new Float32Array(rings * sides * 3);
  const colors = new Float32Array(rings * sides * 3);
  const normal = new T.Vector3();
  const binormal = new T.Vector3();
  const tangent = new T.Vector3();
  tangent.copy(path.getTangent(0));
  const ref = Math.abs(tangent.y) > 0.85 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
  normal.crossVectors(ref, tangent);
  if (normal.lengthSq() < 1e-8) normal.set(1, 0, 0);
  else normal.normalize();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pos = path.getPoint(t);
    if (i > 0) {
      tangent.copy(path.getTangent(t));
      normal.addScaledVector(tangent, -normal.dot(tangent));
      if (normal.lengthSq() < 1e-8) normal.set(1, 0, 0);
      else normal.normalize();
    }
    binormal.crossVectors(tangent, normal).normalize();
    const r = radius(t);
    const col = tint(t);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * tau;
      const o = i * sides + s;
      const cx = Math.cos(a) * r;
      const cy = Math.sin(a) * r;
      positions[o * 3] = pos.x + normal.x * cx + binormal.x * cy;
      positions[o * 3 + 1] = pos.y + normal.y * cx + binormal.y * cy;
      positions[o * 3 + 2] = pos.z + normal.z * cx + binormal.z * cy;
      col.toArray(colors, o * 3);
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < steps; i++) {
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      const a = i * sides + s;
      const b = (i + 1) * sides + s;
      const c = (i + 1) * sides + s2;
      const d = i * sides + s2;
      indices.push(a, b, d, b, c, d);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(positions, 3));
  g.setAttribute("color", new T.BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  p.raw(g);
}

function addPad(p: Paint, rx: number, rz: number, ox: number, oz: number) {
  paintSheet(
    p,
    4,
    3,
    (s, t) => {
      const u = s - 0.5;
      const v = t - 0.5;
      const r = Math.hypot(u * 2, v * 2);
      const fall = Math.min(1, r);
      const pinch = r > 1 ? 1 / r : 1;
      const y = -0.02 * (1 - fall) + 0.01 * fall + 0.004 * Math.sin(s * 8 + t * 6);
      return [ox + u * pinch * rx * 2, y, oz + v * pinch * rz * 2];
    },
    (s, t) => {
      const r = Math.min(1, Math.hypot(s - 0.5, t - 0.5) * 2);
      return scratch.copy(damp).lerp(moss, 0.25 + r * 0.65);
    },
  );
}

function addRoots(p: Paint, spots: Point[]) {
  for (const [x, , z] of spots) {
    addTube(
      p,
      [x * 0.35, 0.002, z * 0.35],
      [x * 0.72, -0.016, z * 0.72],
      [x, -0.042, z],
      (t) => 0.0065 - t * 0.0025,
      (t) => scratch.copy(stemBase).lerp(damp, 0.35 + t * 0.4),
      2,
      3,
    );
  }
}

function stemTint(t: number) {
  return scratch.copy(stemBase).lerp(stemTip, Math.min(1, t * 1.15));
}

function addSeedhead(p: Paint, from: Point, bend: Point, neck: Point, tip: Point) {
  addTube(p, from, bend, neck, (t) => 0.008 - t * 0.0035, stemTint, 3, 4);
  addTube(
    p,
    neck,
    [
      neck[0] * 0.35 + tip[0] * 0.65,
      neck[1] * 0.45 + tip[1] * 0.55,
      neck[2] * 0.35 + tip[2] * 0.65,
    ],
    tip,
    (t) => 0.0048 + Math.sin(t * Math.PI) * 0.012,
    (t) => {
      scratch.copy(russetDeep).lerp(russet, Math.sin(t * Math.PI));
      if (t < 0.18) scratch.lerp(stemTip, ((0.18 - t) / 0.18) * 0.4);
      return scratch;
    },
    4,
    4,
  );
}

function combedSedge(p: Paint) {
  addPad(p, 0.09, 0.1, 0, 0.012);
  addRoots(p, [
    [0.055, 0, 0.06],
    [-0.05, 0, 0.045],
    [0.01, 0, -0.055],
  ]);
  const blades = [
    leaf([-0.018, -0.01, 0.006], -0.4, 0.5, 0.026, 0.36, 0.1, 0.012, "reed", 6, 2, 0.1),
    leaf([0.008, -0.012, -0.008], -0.1, 0.56, 0.03, 0.3, 0.08, 0.014, "reed", 6, 2, -0.15),
    leaf([0.002, -0.01, 0.014], 0.18, 0.44, 0.022, 0.48, 0.16, 0.011, "reed", 6, 2, 0.35),
    leaf([0.02, -0.01, 0.004], 0.42, 0.48, 0.024, 0.4, 0.12, 0.012, "reed", 6, 2, -0.05),
    leaf([-0.026, -0.01, 0.016], 0.7, 0.36, 0.02, 0.5, 0.18, 0.01, "reed", 5, 2, 0.2),
    leaf([0.028, -0.008, -0.018], 1.02, 0.3, 0.018, 0.52, 0.2, 0.009, "reed", 5, 2, -0.3),
    leaf([-0.03, -0.01, -0.01], -0.92, 0.33, 0.02, 0.44, 0.16, 0.01, "reed", 5, 2, 0.05),
    leaf([0.04, -0.006, 0.04], 2.35, 0.1, 0.03, 0.82, 0.36, 0.01, "herb", 3, 2, 0.2, 0.2),
    leaf([-0.02, -0.006, 0.05], 3.2, 0.085, 0.028, 0.8, 0.34, 0.01, "herb", 3, 2, -0.1, 0.18),
    leaf([0.045, -0.005, -0.02], -2.1, 0.09, 0.03, 0.78, 0.32, 0.01, "herb", 3, 2, 0.15, 0.2),
    leaf([-0.04, -0.005, 0.008], 1.7, 0.075, 0.026, 0.84, 0.38, 0.009, "herb", 3, 2, -0.2, 0.16),
    leaf([0.012, -0.006, 0.03], 0.45, 0.09, 0.04, 0.68, 0.4, 0.008, "sheath", 3, 2, 0, 0.12),
    leaf([-0.02, -0.006, -0.01], -0.8, 0.08, 0.038, 0.72, 0.42, 0.008, "sheath", 3, 2, 0, 0.1),
  ];
  for (const b of blades) addBlade(p, b);
  addSeedhead(
    p,
    [-0.016, -0.008, -0.006],
    [-0.038, 0.16, 0.02],
    [-0.05, 0.33, 0.046],
    [-0.058, 0.408, 0.058],
  );
}

function addIris(p: Paint, throat: Point) {
  addTube(
    p,
    [0.016, -0.008, 0.008],
    [0.07, 0.16, 0.03],
    throat,
    (t) => 0.0075 - t * 0.0025,
    stemTint,
    3,
    4,
  );
  const falls = [0.15, 2.25, 4.35];
  for (const yaw of falls) {
    addBlade(
      p,
      leaf(throat, yaw, 0.1, 0.042, 0.72, 1.75, 0.008, "fall", 3, 2, 0, 0.3),
    );
  }
  addBlade(p, leaf(throat, 1.15, 0.058, 0.024, 0.28, 0.18, 0.006, "standard", 3, 2, 0, 0.2));
  addBlade(p, leaf(throat, 3.5, 0.05, 0.02, 0.22, 0.14, 0.005, "standard", 3, 2, 0, 0.16));
}

function irisBank(p: Paint) {
  addPad(p, 0.12, 0.1, 0, 0);
  addRoots(p, [
    [0.07, 0, 0.04],
    [-0.065, 0, 0.03],
    [0.01, 0, -0.06],
  ]);
  const blades = [
    leaf([-0.04, -0.01, 0.01], -1.12, 0.34, 0.058, 0.58, 0.14, 0.02, "sword", 5, 3, -0.1, 0.16),
    leaf([-0.016, -0.012, -0.018], -0.42, 0.36, 0.062, 0.46, 0.1, 0.022, "sword", 5, 3, 0.05, 0.14),
    leaf([0.012, -0.01, 0.004], 0.16, 0.3, 0.05, 0.52, 0.12, 0.018, "sword", 5, 3, 0.2, 0.16),
    leaf([0.03, -0.01, 0.018], 0.72, 0.34, 0.056, 0.56, 0.12, 0.02, "sword", 5, 3, -0.15, 0.14),
    leaf([0.0, -0.008, 0.032], 1.22, 0.28, 0.046, 0.62, 0.16, 0.016, "sword", 5, 3, 0.1, 0.18),
    leaf([-0.01, -0.01, -0.012], -0.2, 0.26, 0.02, 0.34, 0.1, 0.01, "reed", 5, 2, -0.2),
    leaf([0.018, -0.01, -0.008], 0.35, 0.24, 0.018, 0.4, 0.14, 0.009, "reed", 5, 2, 0.15),
    leaf([-0.05, -0.006, 0.03], 2.6, 0.09, 0.03, 0.8, 0.34, 0.01, "herb", 3, 2, 0.1, 0.18),
    leaf([0.04, -0.005, -0.03], -1.4, 0.08, 0.028, 0.82, 0.36, 0.01, "herb", 3, 2, -0.15, 0.16),
    leaf([0.06, -0.005, 0.02], 0.9, 0.07, 0.026, 0.78, 0.32, 0.009, "herb", 3, 2, 0.2, 0.16),
    leaf([0.01, -0.006, 0.04], 0.3, 0.085, 0.042, 0.66, 0.4, 0.008, "sheath", 3, 2, 0, 0.1),
    leaf([-0.03, -0.006, -0.01], -1.5, 0.08, 0.04, 0.7, 0.42, 0.008, "sheath", 3, 2, 0, 0.1),
  ];
  for (const b of blades) addBlade(p, b);
  addIris(p, [0.12, 0.34, 0.05]);
}

function openCattail(p: Paint) {
  addPad(p, 0.11, 0.09, -0.015, 0.008);
  addRoots(p, [
    [-0.06, 0, 0.02],
    [-0.02, 0, 0.055],
    [0.045, 0, -0.03],
  ]);
  const blades = [
    leaf([-0.028, -0.01, 0.01], -2.15, 0.34, 0.024, 0.42, 0.12, 0.012, "reed", 6, 2, -0.1),
    leaf([-0.02, -0.012, -0.016], -2.55, 0.3, 0.022, 0.48, 0.14, 0.011, "reed", 6, 2, 0.2),
    leaf([-0.036, -0.01, 0.02], -1.8, 0.26, 0.02, 0.5, 0.16, 0.01, "reed", 5, 2, -0.25),
    leaf([-0.012, -0.008, 0.02], -2.95, 0.22, 0.018, 0.46, 0.18, 0.009, "reed", 5, 2, 0.1),
    leaf([-0.05, -0.006, 0.015], -2.2, 0.11, 0.032, 0.84, 0.36, 0.011, "herb", 3, 2, 0.15, 0.2),
    leaf([-0.03, -0.006, 0.04], -1.5, 0.1, 0.03, 0.8, 0.34, 0.01, "herb", 3, 2, -0.1, 0.18),
    leaf([-0.045, -0.005, -0.02], 2.7, 0.09, 0.028, 0.82, 0.38, 0.01, "herb", 3, 2, 0.25, 0.16),
    leaf([-0.01, -0.005, -0.03], 2.2, 0.08, 0.026, 0.78, 0.32, 0.009, "herb", 3, 2, -0.2, 0.16),
    leaf([0.03, -0.005, 0.03], 0.6, 0.07, 0.024, 0.8, 0.36, 0.009, "herb", 3, 2, 0.05, 0.14),
    leaf([0.02, -0.005, -0.02], -0.4, 0.065, 0.024, 0.76, 0.34, 0.008, "herb", 3, 2, -0.05, 0.14),
    leaf([-0.02, -0.006, 0.02], -2.0, 0.09, 0.04, 0.7, 0.4, 0.008, "sheath", 3, 2, 0, 0.1),
    leaf([0.01, -0.006, -0.01], 0.5, 0.075, 0.036, 0.66, 0.42, 0.008, "sheath", 3, 2, 0, 0.1),
  ];
  for (const b of blades) addBlade(p, b);
  addSeedhead(
    p,
    [0.03, -0.008, 0.004],
    [0.07, 0.2, 0.02],
    [0.09, 0.42, 0.028],
    [0.1, 0.51, 0.034],
  );
}

/** Folded reed clump. `variant` selects one of three silhouettes. */
export function buildBankPlants(variant: 0 | 1 | 2): T.BufferGeometry {
  const p = new Paint();
  if (variant === 0) combedSedge(p);
  else if (variant === 1) irisBank(p);
  else openCattail(p);
  const geometry = p.finish();
  geometry.name = `bank-plants-${variant}`;
  return geometry;
}

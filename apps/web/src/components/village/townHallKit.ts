import * as T from "three";
import {
  BLOSSOM_W,
  LEAF_A,
  LEAF_B,
  OAK,
  OAK_LIGHT,
  PLASTER,
  PLASTER_WARM,
  STONE_A,
  STONE_B,
  STONE_C,
  TILE_PALETTE,
  WINDOW_GLOW,
  addStonePlinth,
  addWindow,
} from "./buildingParts";
import { Paint, ink, seeded, sheet, tau, type Point } from "./crossing/paint";

const BRASS = "#e6b64c";
const BRASS_DEEP = "#b8883a";
const SOFFIT = "#6c523e";
const POT = "#c87d5a";
const POT_LIP = "#a86448";
const SLATE = ["#5d6e7c", "#6a7d88", "#546674", "#70828c", "#617888"] as const;
const LIME = [STONE_A, STONE_B, STONE_C, "#c8bfb0", "#a39888"] as const;
const DAMP = ["#8d8578", "#7d766c", "#9a9286", "#6e6860"] as const;
const SOOT = ["#3c342f", "#4a403a", "#2c2724", "#5a4e46"] as const;
const CHARRED = "#5c4034";

const EAVE_Y = 0.9;
const RISE = 0.92;
const ROOF_HALF_X = 0.75;
const ROOF_Z0 = -0.64;
const ROOF_Z1 = 0.7;
const WALL_HX = 0.66;
const WALL_HZ = 0.52;
const WALL_H = 1.1;
const RIDGE_Y = EAVE_Y + RISE;

const CHIMNEY_X = -0.46;
const CHIMNEY_Z = -0.18;
const CHIMNEY_TOP = 2.16;

/** Hanging brass porch lantern. PaintedVillage places its warm wash here. */
export const townHallLamp: Point = [-0.32, 0.78, 0.66];

/** Mouth of the terracotta chimney pot. Hearth-smoke wisps start here. */
export const townHallSmokeOrigin: Point = [CHIMNEY_X, CHIMNEY_TOP, CHIMNEY_Z];

function at<T>(list: readonly T[], index: number): T {
  const value = list[((index % list.length) + list.length) % list.length];
  if (value === undefined) throw new Error("empty palette");
  return value;
}

function roofPt(u: number, v: number, lift = 0): Point {
  const z = ROOF_Z0 + u * (ROOF_Z1 - ROOF_Z0);
  const x = (v - 0.5) * ROOF_HALF_X * 2;
  const nx = Math.min(1, Math.abs(x) / ROOF_HALF_X);
  const pitch = Math.pow(Math.max(0, 1 - nx), 0.9);
  const ripple =
    (0.011 * Math.sin(x * 7.4 + z * 4.1) +
      0.005 * Math.sin(x * 16 + 0.7)) *
    (0.35 + 0.65 * pitch);
  return [x, EAVE_Y + RISE * pitch + ripple + lift, z];
}

function lay(
  p: Paint,
  tint: string,
  atPoint: Point,
  size: Point,
  angles?: Point
) {
  const spin: Point = angles ?? [0, 0, 0];
  const q = new T.Quaternion().setFromEuler(
    new T.Euler(spin[0], spin[1], spin[2])
  );
  const hx = size[0] / 2;
  const hy = size[1] / 2;
  const hz = size[2] / 2;
  let dip = 0;
  for (const x of [-hx, hx]) {
    for (const y of [-hy, hy]) {
      for (const z of [-hz, hz]) {
        dip = Math.min(dip, new T.Vector3(x, y, z).applyQuaternion(q).y);
      }
    }
  }
  p.box(
    tint,
    [atPoint[0], Math.max(atPoint[1], -dip + 0.003), atPoint[2]],
    size,
    spin
  );
}

function blossom(p: Paint, atPoint: Point, tint: string, scale: number) {
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * tau + 0.4;
    p.add(
      sheet(1, 1, (s, t) => {
        const reach = scale * (0.22 + t * 0.9);
        return [
          atPoint[0] + Math.cos(a) * reach,
          atPoint[1] + Math.sin(s * Math.PI) * scale * 0.32 + t * scale * 0.12,
          atPoint[2] + Math.sin(a) * reach * 0.7,
        ];
      }),
      tint
    );
  }
  p.add(
    sheet(1, 1, (s, t) => [
      atPoint[0] + (s - 0.5) * scale * 0.38,
      atPoint[1] + (t - 0.5) * scale * 0.38,
      atPoint[2] + scale * 0.012,
    ]),
    BRASS
  );
}

function leaf(p: Paint, atPoint: Point, tint: string, yaw: number, scale: number) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  p.add(
    sheet(1, 1, (u, v) => {
      const lx = (u - 0.5) * scale;
      const ly = v * scale * 0.55;
      return [
        atPoint[0] + lx * c,
        atPoint[1] + ly,
        atPoint[2] + lx * s + v * scale * 0.15,
      ];
    }),
    tint
  );
}

function flowerBox(p: Paint, atPoint: Point, alongZ: boolean, random: () => number) {
  const size: Point = alongZ ? [0.1, 0.08, 0.26] : [0.28, 0.08, 0.1];
  p.box(OAK, atPoint, size);
  p.box(
    "#5a4030",
    [atPoint[0], atPoint[1] + 0.02, atPoint[2]],
    alongZ ? [0.07, 0.04, 0.2] : [0.22, 0.04, 0.07]
  );
  const petals = [BLOSSOM_W, "#e28876", "#f3c9c4", BLOSSOM_W];
  for (let i = 0; i < 3; i++) {
    const slide = (i - 1) * 0.07;
    const x = atPoint[0] + (alongZ ? 0.02 : slide);
    const z = atPoint[2] + (alongZ ? slide : 0.02);
    blossom(
      p,
      [x, atPoint[1] + 0.07 + random() * 0.015, z],
      at(petals, i),
      0.034
    );
    leaf(
      p,
      [x, atPoint[1] + 0.045, z],
      i % 2 === 0 ? LEAF_A : LEAF_B,
      random() * tau,
      0.05
    );
  }
}

function addHallDoor(p: Paint, zFace: number) {
  const doorW = 0.44;
  const doorH = 0.66;
  const jamb = doorW * 0.5 + 0.035;
  p.box(ink, [0, doorH * 0.5, zFace + 0.012], [doorW + 0.1, doorH, 0.05]);
  p.oval(
    ink,
    [0, doorH * 0.92, zFace + 0.012],
    [doorW * 0.54, doorW * 0.38, 0.036],
    undefined,
    8
  );
  for (let i = -2; i <= 2; i++) {
    const px = i * 0.082;
    const archH =
      doorH + Math.sqrt(Math.max(0.001, 0.21 * 0.21 - px * px)) * 0.9;
    p.box(
      i % 2 === 0 ? OAK_LIGHT : OAK,
      [px, archH * 0.5, zFace + 0.04],
      [0.076, archH, 0.034]
    );
  }
  for (const sx of [-1, 1]) {
    p.box(
      OAK,
      [sx * jamb, doorH * 0.48, zFace + 0.028],
      [0.05, doorH * 0.96, 0.048]
    );
  }
  p.box(STONE_C, [0, doorH + 0.16, zFace + 0.05], [0.09, 0.11, 0.04]);
  p.oval(BRASS, [0.14, 0.4, zFace + 0.068], [0.02, 0.02, 0.014], undefined, 6);
  for (const y of [0.28, 0.52]) {
    p.box("#6a4e3a", [-0.02, y, zFace + 0.062], [0.24, 0.02, 0.01]);
    p.rod(
      BRASS,
      [-0.12, y, zFace + 0.06],
      [-0.12, y, zFace + 0.074],
      0.011,
      0.011,
      5
    );
  }
}

function addPorch(p: Paint) {
  const [lx, ly, lz] = townHallLamp;
  for (const sx of [-1, 1]) {
    p.rod(
      OAK,
      [sx * 0.58, 0.09, 0.7],
      [sx * 0.58, 1.02, 0.7],
      0.032,
      0.026,
      6
    );
    p.rod(
      OAK_LIGHT,
      [sx * 0.58, 0.78, 0.7],
      [sx * 0.34, 1.08, 0.54],
      0.016,
      0.014,
      5
    );
  }
  p.box(OAK, [0, 1.02, 0.7], [1.26, 0.05, 0.06]);
  p.add(
    sheet(8, 3, (s, t) => {
      const x = (s - 0.5) * (1.32 - t * 0.1);
      const z = 0.5 + t * 0.26;
      const sag = Math.sin(s * Math.PI) * 0.008 * t;
      return [x, 1.16 - t * 0.14 + sag, z];
    }),
    at(TILE_PALETTE, 0)
  );
  p.add(
    sheet(6, 2, (s, t) => {
      const x = (s - 0.5) * 1.2;
      const z = 0.52 + t * 0.2;
      return [x, 1.13 - t * 0.12, z];
    }),
    SOFFIT
  );
  p.box(OAK, [0, 1.005, 0.755], [1.22, 0.035, 0.03]);

  p.rod(OAK, [lx, 1.02, 0.72], [lx, 1.02, lz], 0.012, 0.01, 5);
  p.rod(ink, [lx, 1.02, lz], [lx, ly + 0.11, lz], 0.005, 0.005, 4);
  p.box("#3e342c", [lx, ly + 0.1, lz], [0.09, 0.026, 0.09]);
  p.oval(WINDOW_GLOW, townHallLamp, [0.048, 0.064, 0.048], undefined, 8);
  p.box(BRASS, [lx, ly - 0.072, lz], [0.07, 0.02, 0.07]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.rod(
        ink,
        [lx + sx * 0.03, ly - 0.055, lz + sz * 0.03],
        [lx + sx * 0.036, ly + 0.085, lz + sz * 0.036],
        0.0045,
        0.0045,
        4
      );
    }
  }
}

function addGable(p: Paint, z: number, tint: string) {
  p.add(
    sheet(12, 3, (s, t) => {
      const v = 0.08 + s * 0.84;
      const [x, y] = roofPt(0.5, v);
      const base = 1.08;
      const crest = Math.max(base + 0.012, y - 0.012);
      return [x, base + t * (crest - base), z];
    }),
    tint
  );
}

function addBargeboards(p: Paint) {
  const pitch = Math.atan2(RISE, ROOF_HALF_X);
  const len = Math.hypot(ROOF_HALF_X, RISE) * 0.98;
  const midY = EAVE_Y + RISE * 0.5;
  for (const z of [ROOF_Z1 + 0.012, ROOF_Z0 - 0.012]) {
    p.box(OAK, [ROOF_HALF_X * 0.5, midY, z], [len, 0.038, 0.034], [0, 0, -pitch]);
    p.box(OAK, [-ROOF_HALF_X * 0.5, midY, z], [len, 0.038, 0.034], [0, 0, pitch]);
  }
}

function addRoof(p: Paint, random: () => number) {
  p.add(
    sheet(12, 8, (u, v) => roofPt(u, v, 0.004)),
    at(TILE_PALETTE, 2)
  );
  p.add(
    sheet(10, 6, (u, v) => roofPt(u, v, -0.04)),
    SOFFIT
  );
  addGable(p, WALL_HZ + 0.018, PLASTER_WARM);
  addGable(p, -(WALL_HZ + 0.018), PLASTER);

  const cols = 12;
  const rows = 8;
  for (const slope of [0, 1]) {
    for (let j = 0; j < rows; j++) {
      const stagger = (j % 2) * 0.5;
      const span = 0.5 / rows;
      for (let i = 0; i < cols; i++) {
        const u0 = Math.max(0, (i + stagger - 0.1) / cols);
        const u1 = Math.min(1, (i + stagger + 0.9) / cols);
        let v0: number;
        let v1: number;
        if (slope === 0) {
          v0 = j * span;
          v1 = Math.min(0.5, (j + 1.08) * span);
        } else {
          v0 = Math.max(0.5, 1 - (j + 1.08) * span);
          v1 = 1 - j * span;
        }
        const slate = (i + j * 3) % 7 === 0;
        const tint = slate
          ? at(SLATE, i + j)
          : at(TILE_PALETTE, i + j * 2 + Math.floor(random() * 2));
        p.add(
          sheet(1, 1, (s, t) => {
            const [x, y, z] = roofPt(u0 + s * (u1 - u0), v0 + t * (v1 - v0), 0.016);
            const eave = slope === 0 ? 1 - t : t;
            return [x, y - eave * (j === 0 ? 0.012 : 0.006), z];
          }),
          tint
        );
        if (j === 0) {
          p.add(
            sheet(1, 1, (s, t) => {
              const v = slope === 0 ? v0 : v1;
              const [x, y, z] = roofPt(u0 + s * (u1 - u0), v, 0.012);
              const out = slope === 0 ? -1 : 1;
              return [x + out * t * 0.012, y - t * 0.02, z];
            }),
            slate ? "#4e5e6a" : "#9a6248"
          );
        }
      }
    }
  }

  for (let i = 0; i < 11; i++) {
    const z = ROOF_Z0 + 0.08 + i * 0.12;
    if (Math.abs(z) < 0.24) continue;
    const tint = i % 3 === 0 ? at(SLATE, i) : i % 2 === 0 ? at(TILE_PALETTE, i) : "#b87556";
    p.add(
      sheet(1, 2, (s, t) => {
        const x = (t - 0.5) * 0.16;
        const arch = Math.sin(t * Math.PI) * 0.032;
        return [x, RIDGE_Y + 0.03 + arch, z + (s - 0.5) * 0.11];
      }),
      tint
    );
  }
  addBargeboards(p);
  for (const sx of [-1, 1]) {
    p.box(
      OAK,
      [sx * (ROOF_HALF_X - 0.01), EAVE_Y - 0.01, (ROOF_Z0 + ROOF_Z1) * 0.5],
      [0.04, 0.045, ROOF_Z1 - ROOF_Z0 - 0.12]
    );
  }
}

function addCupola(p: Paint) {
  const drumBottom = 1.6;
  const drumTop = 1.9;
  const spring = 2.02;
  const archR = 0.13;
  const plate = 2.22;
  p.box(
    OAK,
    [0, (drumBottom + drumTop) / 2, 0],
    [0.36, drumTop - drumBottom, 0.36]
  );
  p.box("#4a4540", [0, drumBottom + 0.04, 0], [0.42, 0.06, 0.42]);
  p.box(OAK_LIGHT, [0, drumTop, 0], [0.4, 0.045, 0.4]);

  const posts = [
    [-0.15, -0.15],
    [0.15, -0.15],
    [-0.15, 0.15],
    [0.15, 0.15],
  ] as const;
  for (const [x, z] of posts) {
    p.rod(OAK, [x, drumTop, z], [x, plate, z], 0.02, 0.016, 5);
  }
  p.box(OAK, [0, spring - 0.02, 0.15], [0.28, 0.028, 0.026]);
  p.box(OAK, [0, spring - 0.02, -0.15], [0.28, 0.028, 0.026]);
  p.box(OAK, [0.15, spring - 0.02, 0], [0.026, 0.028, 0.28]);
  p.box(OAK, [-0.15, spring - 0.02, 0], [0.026, 0.028, 0.28]);
  p.box(OAK_LIGHT, [0, plate, 0], [0.36, 0.04, 0.36]);

  const arch = (atPoint: Point, angles: Point) => {
    p.add(
      new T.TorusGeometry(archR, 0.013, 4, 8, Math.PI),
      OAK,
      atPoint,
      angles
    );
  };
  arch([0, spring, 0.15], [0, 0, 0]);
  arch([0, spring, -0.15], [0, 0, 0]);
  arch([0.15, spring, 0], [0, Math.PI / 2, 0]);
  arch([-0.15, spring, 0], [0, -Math.PI / 2, 0]);

  const bellY = spring + 0.045;
  p.box(OAK_LIGHT, [0, spring + archR + 0.01, 0], [0.26, 0.032, 0.04]);
  p.rod(OAK, [0, spring + archR, 0], [0, bellY + 0.06, 0], 0.01, 0.008, 5);
  p.oval(BRASS, [0, bellY, 0], [0.055, 0.07, 0.055], undefined, 8);
  p.rod(BRASS_DEEP, [0, bellY - 0.055, 0], [0, bellY - 0.03, 0], 0.062, 0.05, 8);
  p.oval("#8a6230", [0, bellY - 0.04, 0], [0.032, 0.02, 0.032], undefined, 6);
  p.rod("#6a4c28", [0, bellY - 0.07, 0], [0, bellY - 0.1, 0], 0.006, 0.012, 4);

  p.add(
    sheet(12, 4, (s, t) => {
      const a = s * tau;
      const r = 0.24 * (1 - t) + 0.012;
      return [Math.sin(a) * r, plate + 0.02 + t * 0.26, Math.cos(a) * r];
    }),
    at(TILE_PALETTE, 1)
  );
  p.add(
    sheet(10, 1, (s, t) => {
      const a = s * tau;
      const r = 0.15 - t * 0.02;
      return [Math.sin(a) * r, plate + 0.14 + t * 0.03, Math.cos(a) * r];
    }),
    at(SLATE, 1)
  );

  const vaneY = plate + 0.28;
  p.rod(BRASS, [0, vaneY, 0], [0, vaneY + 0.18, 0], 0.009, 0.004, 5);
  p.oval(BRASS, [0, vaneY + 0.08, 0], [0.02, 0.02, 0.02], undefined, 5);
  for (const horizontal of [true, false]) {
    p.add(
      sheet(1, 1, (s, t) => {
        const reach = 0.02 + s * 0.1;
        const span = (t - 0.5) * 0.026 * (1.1 - s);
        return horizontal
          ? [reach, vaneY + 0.14, span]
          : [span, vaneY + 0.14, reach];
      }),
      BRASS
    );
    p.add(
      sheet(1, 1, (s, t) => {
        const reach = -0.012 - s * 0.065;
        const span = (t - 0.5) * 0.038 * (0.45 + s);
        return horizontal
          ? [reach, vaneY + 0.14, span]
          : [span, vaneY + 0.14, reach];
      }),
      BRASS_DEEP
    );
  }
}

function addChimney(p: Paint) {
  const x = CHIMNEY_X;
  const z = CHIMNEY_Z;
  for (let j = 0; j < 6; j++) {
    const y = 1.28 + j * 0.1;
    p.box(
      j % 2 === 0 ? STONE_C : STONE_A,
      [x + (j % 2 === 0 ? 0.01 : -0.008), y, z + (j % 3 === 0 ? 0.01 : -0.006)],
      [j === 0 ? 0.3 : 0.24, 0.1, j === 0 ? 0.26 : 0.22]
    );
  }
  p.box(STONE_B, [x, 1.9, z], [0.28, 0.06, 0.26]);
  p.box("#3e3632", [x, 1.95, z], [0.2, 0.035, 0.18]);
  p.rod(POT, [x, 1.97, z], [x, 2.1, z], 0.068, 0.056, 8);
  p.rod(POT_LIP, [x, 2.1, z], [x, CHIMNEY_TOP, z], 0.086, 0.078, 8);
}

function addOculus(p: Paint, atPoint: Point, scale: number) {
  const out = Math.sign(atPoint[2]) || 1;
  p.oval(ink, atPoint, [0.11 * scale, 0.11 * scale, 0.026], undefined, 8);
  p.oval(
    WINDOW_GLOW,
    [atPoint[0], atPoint[1], atPoint[2] + out * 0.018],
    [0.072 * scale, 0.072 * scale, 0.014],
    undefined,
    8
  );
  p.box(
    OAK,
    [atPoint[0], atPoint[1], atPoint[2] + out * 0.028],
    [0.15 * scale, 0.016, 0.014]
  );
  p.box(
    OAK,
    [atPoint[0], atPoint[1], atPoint[2] + out * 0.028],
    [0.016, 0.15 * scale, 0.014]
  );
}

function addTimberAndQuoins(p: Paint) {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.box(OAK, [sx * 0.62, 0.55, sz * 0.48], [0.05, 1.04, 0.05]);
      for (let i = 0; i < 5; i++) {
        const longX = (i + (sx > 0 ? 1 : 0) + (sz > 0 ? 0 : 1)) % 2 === 0;
        p.box(
          i % 2 === 0 ? STONE_C : STONE_A,
          [sx * 0.68, 0.13 + i * 0.17, sz * 0.54],
          longX ? [0.15, 0.09, 0.07] : [0.07, 0.09, 0.16]
        );
      }
    }
    p.box(OAK, [sx * 0.685, 1.06, 0], [0.04, 0.042, 0.96]);
    p.box(OAK, [sx * 0.685, 0.26, 0], [0.03, 0.028, 0.84]);
    p.box(OAK, [sx * 0.685, 0.5, -0.02], [0.035, 0.46, 0.035]);
  }
  p.box(OAK, [0, 1.06, 0.545], [1.22, 0.042, 0.038]);
  p.box(OAK, [0, 1.06, -0.545], [1.22, 0.042, 0.038]);
  p.box(OAK, [0, 0.98, 0.55], [1.16, 0.032, 0.03]);
  p.box(OAK, [0, 1.18, 0.555], [0.7, 0.036, 0.034]);
  p.box(OAK, [0, 1.18, -0.555], [0.62, 0.032, 0.03]);
  for (const sx of [-1, 1]) {
    p.box(OAK_LIGHT, [sx * 0.32, 1.14, 0.56], [0.04, 0.06, 0.03]);
    p.box(OAK_LIGHT, [sx * 0.28, 1.14, -0.56], [0.036, 0.05, 0.028]);
  }
}

function addRose(p: Paint) {
  const points: Point[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    points.push([
      0.28 + Math.sin(t * 3.1) * 0.035,
      0.16 + t * 0.72,
      0.57,
    ]);
  }
  p.line("#4e6a3c", points, 0.007, 7);
  for (let i = 0; i < 5; i++) {
    const t = 0.12 + i * 0.18;
    const x = 0.28 + Math.sin(t * 3.1) * 0.04;
    const y = 0.18 + t * 0.72;
    blossom(p, [x, y, 0.59], i % 2 === 0 ? "#e28876" : BLOSSOM_W, 0.036);
    leaf(p, [x + 0.02, y - 0.02, 0.58], i % 2 === 0 ? LEAF_A : LEAF_B, 0.6 + i, 0.055);
  }
}

/**
 * Lake District hearth hall. Steep gable toward the lane, bell cupola on
 * the ridge, porch lantern and a side chimney. One cell, grounded at y = 0.
 */
export function buildTownHall(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(1204);

  p.box(PLASTER, [0, WALL_H / 2, 0], [WALL_HX * 2, WALL_H, WALL_HZ * 2], undefined, 0.06);
  addStonePlinth(p, WALL_HX, WALL_HZ, random);
  addTimberAndQuoins(p);
  addRoof(p, random);
  addCupola(p);
  addChimney(p);

  addHallDoor(p, WALL_HZ);
  addPorch(p);
  p.box(STONE_C, [0, 0.045, 0.64], [1.28, 0.09, 0.24], undefined, 0.016);
  p.box(STONE_A, [0, 0.115, 0.57], [0.62, 0.07, 0.12]);

  addWindow(p, [-0.44, 0.6, WALL_HZ], 0, 0.2, 0.28);
  addWindow(p, [0.44, 0.6, WALL_HZ], 0, 0.2, 0.28);
  addWindow(p, [-0.28, 0.58, -WALL_HZ], Math.PI, 0.24, 0.28);
  addWindow(p, [0.28, 0.58, -WALL_HZ], Math.PI, 0.24, 0.28);
  for (const sx of [-1, 1]) {
    const rot = sx === 1 ? Math.PI / 2 : -Math.PI / 2;
    const x = sx * WALL_HX;
    addWindow(p, [x, 0.56, 0.18], rot, 0.24, 0.28);
    addWindow(p, [x, 0.56, -0.22], rot, 0.24, 0.28);
    addWindow(p, [x, 0.86, -0.02], rot, 0.18, 0.18);
    flowerBox(p, [sx * 0.72, 0.36, 0.18], true, random);
  }
  flowerBox(p, [-0.44, 0.4, 0.64], false, random);
  flowerBox(p, [0.44, 0.4, 0.64], false, random);
  addOculus(p, [0, 1.42, 0.57], 1);
  addOculus(p, [0, 1.4, -0.57], 0.86);
  addRose(p);

  return p.finish();
}

function beam(p: Paint, a: Point, b: Point, radius: number, tint: string) {
  const lift = (y: number) => Math.max(y, radius + 0.004);
  p.rod(
    tint,
    [a[0], lift(a[1]), a[2]],
    [b[0], lift(b[1]), b[2]],
    radius,
    radius * 0.72,
    5
  );
}

/**
 * Low pile of a building the dusk has pulled down: a broken limestone
 * stub, spilled blocks, splintered rafters, and a sooty hearth scar.
 * Grounded at y = 0, about a 1.35 footprint.
 */
export function buildRuinedBuildingOverlay(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(1901);

  const courses = [
    { y: 0.08, h: 0.16, z: -0.5, xs: [-0.46, -0.18, 0.1, 0.36] },
    { y: 0.22, h: 0.12, z: -0.48, xs: [-0.42, -0.14, 0.12] },
    { y: 0.34, h: 0.11, z: -0.47, xs: [-0.4, -0.12] },
    { y: 0.45, h: 0.1, z: -0.46, xs: [-0.38] },
  ];
  for (const course of courses) {
    course.xs.forEach((x, i) => {
      lay(
        p,
        at(LIME, i + course.xs.length),
        [x, course.y, course.z + (i - 1) * 0.015],
        [0.26, course.h, 0.18],
        [0, (i - 1) * 0.04, 0]
      );
    });
  }
  lay(p, at(LIME, 3), [0.28, 0.08, -0.28], [0.22, 0.12, 0.16], [0.35, 0.4, 0.5]);
  lay(p, at(SOOT, 1), [0.48, 0.05, -0.05], [0.18, 0.1, 0.14], [0.6, 0.2, 0.8]);
  lay(p, STONE_B, [-0.6, 0.06, 0.18], [0.16, 0.1, 0.14], [0.25, 0.4, 0.35]);
  lay(p, STONE_C, [0.58, 0.05, -0.34], [0.16, 0.09, 0.14], [0.4, -0.25, 0.5]);
  lay(p, STONE_A, [0.16, 0.05, 0.58], [0.16, 0.08, 0.14], [0.45, 0.2, 0.25]);
  lay(p, at(LIME, 5), [-0.2, 0.06, -0.58], [0.18, 0.1, 0.14], [0.3, 0.45, -0.2]);

  for (let i = 0; i < 24; i++) {
    const a = random() * tau;
    const r = 0.08 + random() * 0.48;
    const w = 0.11 + random() * 0.12;
    const h = 0.06 + random() * 0.07;
    const d = 0.09 + random() * 0.1;
    const heap = random();
    lay(
      p,
      heap > 0.78 ? at(SOOT, i) : at(LIME, i + 2),
      [
        Math.max(-0.52, Math.min(0.52, Math.cos(a) * r)),
        0.02 + heap * 0.11,
        Math.max(-0.48, Math.min(0.46, Math.sin(a) * r * 0.9)),
      ],
      [w, h, d],
      [(random() - 0.5) * 0.8, random() * 2.2, (random() - 0.5) * 0.6]
    );
  }

  beam(p, [-0.58, 0.07, 0.3], [0.52, 0.2, -0.16], 0.042, OAK);
  beam(p, [-0.28, 0.12, 0.5], [0.46, 0.06, 0.04], 0.03, OAK_LIGHT);
  beam(p, [-0.6, 0.05, -0.22], [-0.12, 0.18, 0.12], 0.026, CHARRED);
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    lay(
      p,
      i % 2 === 0 ? CHARRED : OAK,
      [-0.5 + t * 0.18, 0.05 + random() * 0.06, 0.2 + (random() - 0.5) * 0.12],
      [0.08 + random() * 0.06, 0.025, 0.03],
      [random(), random() * 0.6, random()]
    );
  }

  p.add(
    sheet(3, 3, (s, t) => [-0.12 + s * 0.32, 0.008, 0.02 + t * 0.26]),
    "#2a2422"
  );
  for (let i = 0; i < 10; i++) {
    const a = random() * tau;
    const r = random() * 0.22;
    const sy = 0.028 + random() * 0.012;
    p.oval(
      at(SOOT, i),
      [-0.02 + Math.cos(a) * r, sy, 0.12 + Math.sin(a) * r * 0.7],
      [0.05 + random() * 0.03, sy, 0.045 + random() * 0.02],
      undefined,
      5
    );
  }
  for (let i = 0; i < 6; i++) {
    lay(
      p,
      at(TILE_PALETTE, i),
      [-0.2 + random() * 0.55, 0.02, -0.05 + random() * 0.3],
      [0.1, 0.02, 0.07],
      [0.4 + random(), random(), random() * 0.5]
    );
  }

  return p.finish();
}

/**
 * A packhorse arch after it has dropped into the brook: jagged abutments
 * at each bank and voussoirs lying in the water. Span about 1.2 along X.
 */
export function buildCollapsedBridgeOverlay(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(441);

  const piers: Array<{ x: number; z: number; w: number; h: number; d: number; y: number; tint: string; spin?: Point }> = [
    { x: -0.5, z: -0.1, w: 0.24, h: 0.14, d: 0.2, y: 0.07, tint: STONE_C },
    { x: -0.48, z: 0.12, w: 0.22, h: 0.14, d: 0.2, y: 0.07, tint: STONE_A },
    { x: -0.5, z: 0.0, w: 0.28, h: 0.12, d: 0.32, y: 0.2, tint: STONE_B },
    { x: -0.52, z: 0.04, w: 0.16, h: 0.1, d: 0.18, y: 0.31, tint: STONE_C, spin: [0.08, 0.12, -0.05] },
    { x: -0.4, z: -0.1, w: 0.16, h: 0.08, d: 0.12, y: 0.26, tint: "#e4d7c4", spin: [0.45, 0.3, 0.55] },
    { x: 0.5, z: -0.06, w: 0.24, h: 0.13, d: 0.22, y: 0.065, tint: STONE_B },
    { x: 0.48, z: 0.14, w: 0.2, h: 0.12, d: 0.16, y: 0.06, tint: STONE_A },
    { x: 0.47, z: 0.02, w: 0.22, h: 0.11, d: 0.2, y: 0.175, tint: STONE_C, spin: [0.06, -0.08, 0.1] },
    { x: 0.36, z: 0.12, w: 0.16, h: 0.09, d: 0.13, y: 0.08, tint: DAMP[0], spin: [0.7, 0.4, 0.5] },
  ];
  for (const stone of piers) {
    lay(p, stone.tint, [stone.x, stone.y, stone.z], [stone.w, stone.h, stone.d], stone.spin);
  }

  for (let i = 0; i < 9; i++) {
    const t = (i + 0.5) / 9;
    const x = -0.3 + t * 0.6;
    const sag = Math.sin(Math.PI * t);
    lay(
      p,
      i % 4 === 0 ? at(DAMP, i) : at(LIME, i),
      [x, 0.045 + (1 - sag) * 0.05, (i % 2 === 0 ? 0.045 : -0.03) * (0.35 + sag)],
      [0.1, 0.1, 0.15],
      [(t - 0.5) * 1.35, (i % 2 === 0 ? 0.2 : -0.15), (0.5 - t) * 0.4]
    );
  }
  lay(p, "#ddd4c6", [0.02, 0.07, 0.02], [0.16, 0.12, 0.14], [0.9, 0.4, 0.35]);
  lay(p, STONE_C, [-0.5, 0.42, 0.02], [0.14, 0.1, 0.15], [0.14, 0.2, -0.16]);
  lay(p, "#e7dcc8", [-0.34, 0.16, 0.08], [0.18, 0.07, 0.1], [0.55, 0.2, 0.4]);
  lay(p, STONE_A, [0.34, 0.14, -0.1], [0.16, 0.07, 0.1], [-0.4, 0.3, 0.6]);

  for (let i = 0; i < 7; i++) {
    const t = (i + 0.5) / 7;
    const x = -0.24 + t * 0.48;
    lay(
      p,
      at(DAMP, i + 1),
      [x, 0.035, (i % 2 === 0 ? 0.14 : -0.12)],
      [0.1, 0.08, 0.11],
      [0.55 * (t - 0.5), 0.4, 0.7 * (0.5 - t)]
    );
  }

  for (let i = 0; i < 14; i++) {
    const x = -0.34 + random() * 0.68;
    const z = (random() - 0.5) * 0.46;
    lay(
      p,
      random() > 0.55 ? at(DAMP, i) : at(LIME, i + 3),
      [x, 0.02 + random() * 0.04, z],
      [0.08 + random() * 0.08, 0.05 + random() * 0.05, 0.07 + random() * 0.08],
      [(random() - 0.5) * 1.1, random() * 1.4, (random() - 0.5) * 0.8]
    );
  }
  for (let i = 0; i < 5; i++) {
    const sy = 0.02 + random() * 0.01;
    p.oval(
      at(DAMP, i + 1),
      [-0.1 + random() * 0.2, sy, (random() - 0.5) * 0.3],
      [0.04 + random() * 0.02, sy, 0.035 + random() * 0.015],
      undefined,
      5
    );
  }
  for (const [x, y, z] of [
    [-0.5, 0.18, 0.12],
    [0.46, 0.12, -0.02],
    [-0.08, 0.06, 0.08],
  ] as const) {
    p.add(
      sheet(1, 1, (s, t) => [x + (s - 0.5) * 0.1, y + t * 0.05, z + (s - 0.5) * 0.02]),
      at(["#6b7846", "#7c8a54", "#5a683c"] as const, Math.round(x * 10))
    );
  }

  return p.finish();
}

import { type Paint, type Point, ink, tau } from "./crossing/paint";

export const PLASTER = "#f5ecd9";
export const PLASTER_WARM = "#f0e3cb";
export const STONE_A = "#bab2a2";
export const STONE_B = "#a49c8d";
export const STONE_C = "#ccc3b2";
export const OAK = "#926f51";
export const OAK_LIGHT = "#ad8764";
export const THATCH_PALETTE = [
  "#cfb07e",
  "#c3a271",
  "#dabf8f",
  "#c8a978",
  "#b9996b",
];
export const TILE_PALETTE = [
  "#cf936e",
  "#d8a07c",
  "#c48662",
  "#d39772",
  "#c88d68",
];
export const WINDOW_GLOW = "#ffd573";
export const LEAF_A = "#91a65e";
export const LEAF_B = "#a9bc71";
export const BLOSSOM_W = "#fdfaf3";
export const BLOSSOM_C = "#f5eee0";

/** Helper: add a stone plinth ring around a rectangular cottage base */
export function addStonePlinth(
  p: Paint,
  halfW: number,
  halfD: number,
  random: () => number
) {
  const stones = [STONE_A, STONE_B, STONE_C];
  // Front & back
  for (const side of [-1, 1]) {
    const count = Math.max(4, Math.round(halfW * 6));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count - 0.5;
      const x = t * halfW * 1.95;
      const h = 0.14 + random() * 0.06;
      p.box(
        stones[Math.floor(random() * stones.length)]!,
        [x, h * 0.45, side * (halfD + 0.01)],
        [((halfW * 2) / count) * 0.94, h, 0.11],
        [0, 0, (random() - 0.5) * 0.08],
        0.024
      );
    }
  }
  // Left & right
  for (const side of [-1, 1]) {
    const count = Math.max(3, Math.round(halfD * 6));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count - 0.5;
      const z = t * halfD * 1.9;
      const h = 0.14 + random() * 0.06;
      p.box(
        stones[Math.floor(random() * stones.length)]!,
        [side * (halfW + 0.01), h * 0.45, z],
        [0.11, h, ((halfD * 2) / count) * 0.94],
        [(random() - 0.5) * 0.08, 0, 0],
        0.024
      );
    }
  }
}

/** Helper: add a cozy mullioned glowing window on any wall */
export function addWindow(
  p: Paint,
  at: Point,
  rotY: number,
  w = 0.28,
  h = 0.3
) {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const offset = (lx: number, ly: number, lz: number): Point => [
    at[0] + lx * cos + lz * sin,
    at[1] + ly,
    at[2] - lx * sin + lz * cos,
  ];
  p.box(
    ink,
    offset(0, 0, 0.01),
    [w + 0.06, h + 0.06, 0.05],
    [0, rotY, 0],
    0.014
  );
  p.box(WINDOW_GLOW, offset(0, 0, 0.036), [w, h, 0.02], [0, rotY, 0]);
  // Mullion bars
  p.box(OAK, offset(0, 0, 0.048), [0.022, h + 0.02, 0.022], [0, rotY, 0]);
  p.box(OAK, offset(0, 0, 0.048), [w + 0.02, 0.022, 0.022], [0, rotY, 0]);
  // Sill
  p.box(
    OAK_LIGHT,
    offset(0, -h * 0.52, 0.055),
    [w + 0.1, 0.045, 0.09],
    [0, rotY, 0],
    0.012
  );
}

/** Helper: add an arched wooden plank doorway + stone step */
export function addArchedDoor(p: Paint, zFace: number, xCenter = 0) {
  const doorW = 0.42;
  const doorH = 0.56;
  p.box(
    ink,
    [xCenter, doorH * 0.5, zFace + 0.01],
    [doorW + 0.08, doorH, 0.07],
    undefined,
    0.02
  );
  p.oval(
    ink,
    [xCenter, doorH, zFace + 0.01],
    [doorW * 0.56, doorW * 0.48, 0.05],
    undefined,
    12
  );
  for (let i = -2; i <= 2; i++) {
    const px = xCenter + i * 0.078;
    const archH =
      doorH + Math.sqrt(Math.max(0.001, 0.21 * 0.21 - (i * 0.078) ** 2)) * 0.85;
    p.box(
      i % 2 === 0 ? OAK_LIGHT : OAK,
      [px, archH * 0.5, zFace + 0.045],
      [0.072, archH, 0.04],
      undefined,
      0.008
    );
  }
  // Brass knob & stone step
  p.oval(
    "#e6b64c",
    [xCenter + 0.12, 0.34, zFace + 0.075],
    [0.026, 0.026, 0.024],
    undefined,
    8
  );
  p.box(
    STONE_C,
    [xCenter, 0.04, zFace + 0.12],
    [0.58, 0.08, 0.2],
    undefined,
    0.024
  );
}

/** Helper: add a tiny potted flower beside a cottage door */
export function addFlowerPot(p: Paint, at: Point, random: () => number) {
  p.rod(
    "#c27b56",
    [at[0], at[1], at[2]],
    [at[0], at[1] + 0.12, at[2]],
    0.055,
    0.075,
    8
  );
  p.oval(
    LEAF_A,
    [at[0], at[1] + 0.16, at[2]],
    [0.085, 0.07, 0.085],
    undefined,
    8
  );
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * tau + random();
    p.oval(
      i % 2 === 0 ? BLOSSOM_W : "#e28876",
      [
        at[0] + Math.cos(a) * 0.045,
        at[1] + 0.2 + random() * 0.03,
        at[2] + Math.sin(a) * 0.045,
      ],
      [0.028, 0.028, 0.028],
      undefined,
      6
    );
  }
}

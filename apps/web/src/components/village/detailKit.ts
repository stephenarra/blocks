import * as T from "three";
import { Paint, seeded, sheet, tau, type Point } from "./crossing/paint";
import {
  LEAF_A,
  LEAF_B,
  OAK,
  OAK_LIGHT,
  STONE_A,
  STONE_B,
  STONE_C,
  WINDOW_GLOW,
} from "./buildingParts";

export interface DetailKit {
  // Botanicals
  fern: T.BufferGeometry;
  mushrooms: T.BufferGeometry;
  wildflowers: T.BufferGeometry;
  irisClump: T.BufferGeometry;
  // Domestic props
  woodpile: T.BufferGeometry;
  bench: T.BufferGeometry;
  wheelbarrow: T.BufferGeometry;
  wateringCan: T.BufferGeometry;
  potCluster: T.BufferGeometry;
  harvestBasket: T.BufferGeometry;
  broomAndBoots: T.BufferGeometry;
  gardenLantern: T.BufferGeometry;
  // Fences, gates & stepping stones
  splitFenceSection: T.BufferGeometry;
  gardenGate: T.BufferGeometry;
  steppingStoneA: T.BufferGeometry;
  steppingStoneB: T.BufferGeometry;
  dispose: () => void;
}

const OAK_DARK = "#6f533c";
const OAK_PALE = "#c8a982";
const BARK = "#68503c";
const LOG_END = "#ebd5b0";
const IRON = "#4f4842";
const COPPER = "#c77d52";
const COPPER_DARK = "#965838";
const TERRACOTTA = "#c4714c";
const TERRACOTTA_DARK = "#9e5336";
const WICKER = "#b98e58";
const WICKER_DARK = "#8c673b";
const STRAW = "#d9ba79";
const STRAW_DARK = "#b49154";
const BOOT_BROWN = "#6a5544";
const MUD = "#564335";
const MOSS = "#6e8147";
const FERN_DARK = "#4f6638";
const FERN_MID = "#77914c";
const FERN_TIP = "#a5b867";
const IRIS_GOLD = "#e6bc45";
const IRIS_DEEP = "#c9952b";
const CATTAIL = "#6d4630";
const CAP_TOP = "#b96a41";
const CAP_EDGE = "#d28f5b";
const STALK = "#efe4ce";
const CARROT = "#df7334";
const BLANKET_A = "#74869e";
const BLANKET_B = "#d8c5a0";
const PETAL_PINK = "#df8691";
const PETAL_CREAM = "#fbf4dc";
const PETAL_BLUE = "#8b98cb";
const PETAL_YELLOW = "#ecc24b";
const PETAL_CLOVER = "#cf7f92";

/** Arching 3D woodland fern clump with curled fiddleheads */
function buildFern(): T.BufferGeometry {
  const p = new Paint();
  const r = seeded(3101);
  const fronds = 8;

  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * tau + (r() - 0.5) * 0.34;
    const len = 0.24 + r() * 0.14;
    const width = 0.085 + r() * 0.032;
    const archH = 0.12 + r() * 0.09;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    // Tapered arching frond blade
    p.add(
      sheet(7, 2, (u, v) => {
        const s = v - 0.5;
        // Classic fern diamond-taper with subtle serration
        const env = Math.sin(Math.pow(u, 0.72) * Math.PI) * (0.85 + 0.15 * Math.sin(u * 22));
        const halfW = s * width * env;
        const along = u * len;
        const droop = archH * Math.sin(u * Math.PI * 0.78) - u * u * 0.06;
        const cup = Math.abs(s) * 0.016;
        return [
          cos * along - sin * halfW,
          Math.max(0.008, droop + cup),
          sin * along + cos * halfW,
        ];
      }),
      i % 3 === 0 ? FERN_DARK : i % 3 === 1 ? FERN_MID : FERN_TIP
    );
  }

  // Two curled central fiddleheads
  for (let k = 0; k < 2; k++) {
    const a = k * 2.5 + 0.6;
    const x = Math.cos(a) * 0.035;
    const z = Math.sin(a) * 0.035;
    p.rod(FERN_DARK, [0, 0.01, 0], [x, 0.11 + k * 0.03, z], 0.01, 0.007, 5);
    p.oval(FERN_TIP, [x * 1.15, 0.12 + k * 0.03, z * 1.15], [0.022, 0.022, 0.018], undefined, 6);
  }

  // Soft mossy root crown
  p.oval(MOSS, [0, 0.018, 0], [0.075, 0.028, 0.075], undefined, 7);
  return p.finish();
}

/** Cluster of 4 storybook woodland toadstools on a mossy patch */
function buildMushrooms(): T.BufferGeometry {
  const p = new Paint();
  const specs: Array<[number, number, number, number, number]> = [
    [0.0, 0.0, 0.145, 0.085, 0.08],
    [-0.085, 0.055, 0.105, 0.062, -0.14],
    [0.078, 0.048, 0.085, 0.05, 0.18],
    [0.025, -0.072, 0.065, 0.04, -0.09],
  ];

  // Mossy base pad
  p.oval(MOSS, [0, 0.014, 0], [0.15, 0.026, 0.13], undefined, 8);
  p.oval(FERN_MID, [-0.04, 0.02, 0.04], [0.08, 0.02, 0.07], undefined, 6);

  for (let i = 0; i < specs.length; i++) {
    const [x, z, h, capR, lean] = specs[i]!;
    const topX = x + Math.sin(lean) * h * 0.45;
    const topZ = z + Math.cos(lean) * h * 0.12;
    // Slightly curved cream stalk
    p.rod(STALK, [x, 0.01, z], [topX, h, topZ], capR * 0.28, capR * 0.2, 6);
    // Pale gill underside
    p.oval("#dfd0b2", [topX, h - 0.008, topZ], [capR * 0.92, capR * 0.24, capR * 0.92], [0, 0, -lean * 0.6], 8);
    // Warm ochre-terracotta dome cap
    p.oval(
      i % 2 === 0 ? CAP_TOP : CAP_EDGE,
      [topX, h + capR * 0.18, topZ],
      [capR, capR * 0.52, capR],
      [0, 0, -lean * 0.6],
      9
    );
    // Tiny cream cap spots
    p.oval(STALK, [topX + capR * 0.35, h + capR * 0.44, topZ + capR * 0.18], [capR * 0.16, capR * 0.08, capR * 0.16], undefined, 5);
  }
  return p.finish();
}

/** 3D wildflower, clover, and buttercup cluster for fence bases & banks */
function buildWildflowers(): T.BufferGeometry {
  const p = new Paint();
  const r = seeded(3207);

  // Broad clover & meadow leaves at base
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * tau + r() * 0.4;
    const dist = 0.05 + r() * 0.12;
    const lx = Math.cos(a) * dist;
    const lz = Math.sin(a) * dist;
    p.oval(
      i % 2 === 0 ? LEAF_A : FERN_MID,
      [lx, 0.032 + r() * 0.02, lz],
      [0.052, 0.022, 0.038],
      [0.25, a, 0.15],
      6
    );
  }

  // Slender grass blades framing the flowers
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * tau + r() * 0.35;
    const dist = 0.03 + r() * 0.11;
    const x0 = Math.cos(a) * dist;
    const z0 = Math.sin(a) * dist;
    const h = 0.11 + r() * 0.09;
    p.rod(
      i % 2 === 0 ? LEAF_B : FERN_DARK,
      [x0, 0.005, z0],
      [x0 + Math.cos(a) * 0.055, h, z0 + Math.sin(a) * 0.055],
      0.008,
      0.002,
      4
    );
  }

  // Cheerful blooms: daisies, buttercups, clover heads & bluebells with organic tilted petals
  const palette = [PETAL_CREAM, PETAL_YELLOW, PETAL_CLOVER, PETAL_BLUE, PETAL_CREAM];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * tau + r() * 0.5;
    const dist = 0.04 + r() * 0.14;
    const bx = Math.cos(a) * dist;
    const bz = Math.sin(a) * dist;
    const bh = 0.095 + r() * 0.095;
    const tx = bx + Math.cos(a) * 0.042;
    const tz = bz + Math.sin(a) * 0.042;
    p.rod(FERN_DARK, [bx, 0.01, bz], [tx, bh, tz], 0.006, 0.004, 4);
    const col = palette[i % palette.length]!;
    const tilt = 0.25 + r() * 0.28;
    // Crossed delicate petal discs for a natural star-like silhouette
    p.oval(col, [tx, bh + 0.009, tz], [0.036, 0.01, 0.016], [tilt, a, 0], 6);
    p.oval(col, [tx, bh + 0.009, tz], [0.016, 0.01, 0.036], [tilt, a + 0.65, 0], 6);
    p.oval(PETAL_YELLOW, [tx, bh + 0.016, tz], [0.012, 0.009, 0.012], undefined, 5);
  }
  return p.finish();
}

/** Riverbank yellow flag iris & bulrush/cattail stand */
function buildIrisClump(): T.BufferGeometry {
  const p = new Paint();
  const r = seeded(3319);

  // Mossy shore stone nestled at the roots
  p.oval(STONE_B, [-0.07, 0.04, 0.05], [0.11, 0.055, 0.09], [0, 0.4, 0], 7);
  p.oval(MOSS, [-0.06, 0.072, 0.04], [0.08, 0.024, 0.07], undefined, 6);

  // Tall sword leaves & sedge blades
  for (let i = 0; i < 11; i++) {
    const yaw = (i / 11) * tau + (r() - 0.5) * 0.3;
    const h = 0.3 + r() * 0.24;
    const lean = 0.14 + r() * 0.16;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const ox = cos * (0.02 + r() * 0.06);
    const oz = sin * (0.02 + r() * 0.06);
    p.add(
      sheet(5, 1, (u, v) => {
        const w = (v - 0.5) * 0.042 * (1 - u * 0.85);
        const out = lean * u * u * h;
        const y = u * h * (1 - 0.12 * u);
        return [ox + cos * out - sin * w, y, oz + sin * out + cos * w];
      }),
      i % 2 === 0 ? FERN_MID : LEAF_A
    );
  }

  // Two velvety russet cattails / bulrushes
  for (const [cx, cz, ch, tiltX, tiltZ] of [
    [0.06, -0.04, 0.56, 0.07, -0.04],
    [0.11, 0.02, 0.48, 0.09, 0.03],
  ] as const) {
    p.rod(FERN_DARK, [cx, 0, cz], [cx + tiltX, ch, cz + tiltZ], 0.009, 0.006, 5);
    p.rod(
      CATTAIL,
      [cx + tiltX * 0.68, ch * 0.68, cz + tiltZ * 0.68],
      [cx + tiltX * 0.9, ch * 0.9, cz + tiltZ * 0.9],
      0.021,
      0.019,
      6
    );
  }

  // Two golden yellow flag irises
  for (const [ix, iz, ih, leanX, leanZ] of [
    [-0.03, 0.03, 0.42, -0.05, 0.04],
    [-0.08, -0.03, 0.36, -0.07, -0.03],
  ] as const) {
    const tx = ix + leanX;
    const tz = iz + leanZ;
    p.rod(FERN_MID, [ix, 0.01, iz], [tx, ih, tz], 0.009, 0.007, 5);
    // Three drooping iris falls + upright standard
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * tau + 0.4;
      p.oval(
        k === 0 ? IRIS_GOLD : IRIS_DEEP,
        [tx + Math.cos(a) * 0.034, ih - 0.006, tz + Math.sin(a) * 0.034],
        [0.036, 0.016, 0.022],
        [0.4, a, 0.35],
        6
      );
    }
    p.oval(IRIS_GOLD, [tx, ih + 0.026, tz], [0.024, 0.034, 0.024], undefined, 6);
  }

  return p.finish();
}

/** Sheltered firewood lean-to rack with stacked logs and chopping stump */
function buildWoodpile(): T.BufferGeometry {
  const p = new Paint();
  const r = seeded(3411);

  // Four weathered timber posts
  const w = 0.56;
  const d = 0.28;
  p.rod(OAK_DARK, [-w / 2, 0, -d / 2], [-w / 2, 0.46, -d / 2], 0.028, 0.025, 6);
  p.rod(OAK_DARK, [w / 2, 0, -d / 2], [w / 2, 0.45, -d / 2], 0.028, 0.025, 6);
  p.rod(OAK, [-w / 2, 0, d / 2], [-w / 2, 0.52, d / 2], 0.028, 0.025, 6);
  p.rod(OAK, [w / 2, 0, d / 2], [w / 2, 0.51, d / 2], 0.028, 0.025, 6);

  // Sloped plank lean-to roof + tiny moss accent
  p.box(OAK_LIGHT, [0, 0.5, 0], [w + 0.14, 0.036, d + 0.14], [-0.2, 0, 0.02], 0.01);
  p.box(OAK_DARK, [0, 0.515, -0.04], [w + 0.12, 0.022, 0.08], [-0.2, 0, 0.02], 0.006);
  p.oval(MOSS, [-0.14, 0.53, -0.06], [0.1, 0.022, 0.07], undefined, 6);

  // Stacked split logs (3 rows)
  const rows = 4;
  for (let row = 0; row < rows; row++) {
    const cols = 6 - (row === rows - 1 ? 1 : 0);
    const y = 0.065 + row * 0.09;
    for (let col = 0; col < cols; col++) {
      const t = (col + 0.5) / cols - 0.5;
      const lx = t * (w - 0.09) + (r() - 0.5) * 0.015;
      const rad = 0.038 + r() * 0.01;
      const zOff = (r() - 0.5) * 0.03;
      // Bark cylinder
      p.rod(
        (row + col) % 2 === 0 ? BARK : OAK_DARK,
        [lx, y, -d * 0.45 + zOff],
        [lx, y, d * 0.45 + zOff],
        rad,
        rad * 0.94,
        6
      );
      // Warm cut-wood end faces
      p.oval(LOG_END, [lx, y, d * 0.46 + zOff], [rad * 0.86, rad * 0.86, 0.01], undefined, 6);
      p.oval(LOG_END, [lx, y, -d * 0.46 + zOff], [rad * 0.86, rad * 0.86, 0.01], undefined, 6);
    }
  }

  // Companion chopping stump + two split billets on the ground
  p.rod(BARK, [0.43, 0, 0.1], [0.44, 0.22, 0.1], 0.105, 0.088, 8);
  p.oval(LOG_END, [0.44, 0.224, 0.1], [0.085, 0.014, 0.085], undefined, 8);
  p.box(LOG_END, [0.32, 0.025, 0.23], [0.11, 0.036, 0.042], [0, 0.45, 0.1], 0.008);
  p.box(OAK_PALE, [0.47, 0.024, 0.25], [0.09, 0.032, 0.038], [0, -0.6, 0], 0.008);

  return p.finish();
}

/** Weathered wooden garden bench with a draped woven blanket */
function buildBench(): T.BufferGeometry {
  const p = new Paint();

  // Plank seat (two thick uneven boards)
  p.box(OAK_LIGHT, [0, 0.24, -0.055], [0.68, 0.044, 0.1], [0, 0, 0.01], 0.012);
  p.box(OAK, [0, 0.238, 0.055], [0.67, 0.044, 0.1], [0, 0.01, -0.01], 0.012);

  // Splayed sturdy legs + stretcher bar
  for (const side of [-1, 1]) {
    const x = side * 0.24;
    p.box(OAK_DARK, [x, 0.115, -0.06], [0.055, 0.23, 0.055], [0.08, 0, side * 0.08], 0.01);
    p.box(OAK_DARK, [x, 0.115, 0.06], [0.055, 0.23, 0.055], [-0.08, 0, side * 0.08], 0.01);
    p.box(OAK, [x, 0.15, 0], [0.04, 0.04, 0.17], undefined, 0.008);
  }
  p.box(OAK_DARK, [0, 0.12, 0], [0.48, 0.036, 0.036], undefined, 0.008);

  // Folded woven blanket draped over the right side of the bench
  p.box(BLANKET_A, [0.14, 0.275, 0], [0.22, 0.032, 0.23], [0, 0.08, 0], 0.014);
  p.box(BLANKET_B, [0.14, 0.285, 0], [0.225, 0.012, 0.06], [0, 0.08, 0], 0.005);
  // Draped front & back flaps
  p.box(BLANKET_A, [0.14, 0.19, 0.115], [0.21, 0.15, 0.026], [0.14, 0.08, 0], 0.01);
  p.box(BLANKET_B, [0.14, 0.135, 0.125], [0.21, 0.028, 0.026], [0.14, 0.08, 0], 0.006);
  p.box(BLANKET_A, [0.14, 0.2, -0.115], [0.21, 0.12, 0.024], [-0.12, 0.08, 0], 0.01);

  return p.finish();
}

/** Wooden garden wheelbarrow filled with soil, pastel blooms & draped cloth */
function buildWheelbarrow(): T.BufferGeometry {
  const p = new Paint();

  // Long handles running along X (front wheel at +X, handles at -X)
  for (const side of [-1, 1]) {
    p.rod(OAK_DARK, [-0.36, 0.23, side * 0.12], [0.32, 0.17, side * 0.08], 0.019, 0.017, 5);
    // Support legs
    p.rod(OAK_DARK, [-0.14, 0.2, side * 0.11], [-0.16, 0.0, side * 0.13], 0.018, 0.015, 5);
  }

  // Angled wooden tray box
  p.box(OAK_LIGHT, [0.02, 0.27, 0], [0.38, 0.16, 0.28], [0, 0, -0.1], 0.014);
  p.box(OAK, [0.02, 0.34, 0], [0.42, 0.032, 0.31], [0, 0, -0.1], 0.008);

  // Spoked front wheel
  const wx = 0.33;
  const wy = 0.135;
  const wr = 0.13;
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * tau;
    const a1 = ((i + 1) / segs) * tau;
    p.rod(
      IRON,
      [wx + Math.cos(a0) * wr, wy + Math.sin(a0) * wr, 0],
      [wx + Math.cos(a1) * wr, wy + Math.sin(a1) * wr, 0],
      0.017,
      0.017,
      5
    );
    if (i % 2 === 0) {
      p.rod(OAK_DARK, [wx, wy, 0], [wx + Math.cos(a0) * wr, wy + Math.sin(a0) * wr, 0], 0.01, 0.009, 4);
    }
  }
  p.oval(IRON, [wx, wy, 0], [0.03, 0.03, 0.04], undefined, 6);

  // Mound of rich soil + spring blossoms inside the tray
  p.oval("#6d5540", [0.03, 0.35, 0], [0.16, 0.065, 0.12], undefined, 7);
  for (const [bx, by, bz, col] of [
    [-0.04, 0.39, 0.04, LEAF_A],
    [0.06, 0.4, -0.03, LEAF_B],
    [0.01, 0.41, 0.02, LEAF_A],
    [-0.02, 0.44, 0.05, PETAL_PINK],
    [0.05, 0.44, -0.02, PETAL_CREAM],
    [0.09, 0.42, 0.04, PETAL_YELLOW],
    [-0.07, 0.42, -0.04, PETAL_BLUE],
  ] as const) {
    p.oval(col, [bx, by, bz], [0.048, 0.034, 0.048], undefined, 6);
  }

  return p.finish();
}

/** Aged copper watering can with long spout and rose */
function buildWateringCan(): T.BufferGeometry {
  const p = new Paint();

  // Body cylinder
  p.rod(COPPER, [0, 0.0, 0], [0, 0.21, 0], 0.095, 0.082, 9);
  p.oval(COPPER_DARK, [0, 0.212, 0], [0.082, 0.014, 0.082], undefined, 8);
  // Half-lid on back
  p.box(COPPER, [-0.03, 0.216, 0], [0.075, 0.014, 0.13], undefined, 0.005);

  // Long spout + rose sprinkler head
  p.rod(COPPER_DARK, [0.07, 0.055, 0], [0.24, 0.22, 0], 0.022, 0.013, 6);
  p.oval(COPPER, [0.25, 0.23, 0], [0.036, 0.022, 0.036], [0, 0, -0.6], 7);

  // Curved top & rear handle
  p.line(
    COPPER_DARK,
    [
      [-0.08, 0.06, 0],
      [-0.14, 0.14, 0],
      [-0.08, 0.25, 0],
      [0.0, 0.29, 0],
      [0.06, 0.22, 0],
    ],
    0.013,
    12
  );

  // Tiny violet flower tucked beside the base
  p.oval(LEAF_A, [-0.11, 0.024, 0.06], [0.04, 0.02, 0.04], undefined, 5);
  p.oval(PETAL_BLUE, [-0.12, 0.052, 0.065], [0.024, 0.016, 0.024], undefined, 5);

  return p.finish();
}

/** Trio of terracotta flowerpots with geraniums & pansies */
function buildPotCluster(): T.BufferGeometry {
  const p = new Paint();
  const pots: Array<[number, number, number, number, string]> = [
    [0.0, 0.0, 0.16, 0.085, PETAL_PINK],
    [-0.14, 0.07, 0.115, 0.062, PETAL_BLUE],
    [0.125, 0.06, 0.095, 0.052, PETAL_CREAM],
  ];

  for (let i = 0; i < pots.length; i++) {
    const [x, z, h, r, bloomCol] = pots[i]!;
    // Tapered terracotta pot + rolled rim
    p.rod(i === 1 ? TERRACOTTA_DARK : TERRACOTTA, [x, 0, z], [x, h, z], r * 0.72, r, 8);
    p.rod(TERRACOTTA, [x, h - 0.028, z], [x, h + 0.008, z], r * 1.1, r * 1.1, 8);
    p.oval("#5c4433", [x, h + 0.004, z], [r * 0.9, 0.012, r * 0.9], undefined, 7);

    // Leafy crown
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * tau + i * 0.8;
      p.oval(
        k % 2 === 0 ? LEAF_A : LEAF_B,
        [x + Math.cos(a) * r * 0.55, h + 0.048, z + Math.sin(a) * r * 0.55],
        [r * 0.62, r * 0.45, r * 0.62],
        undefined,
        6
      );
    }
    // Blooms peeking above
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * tau + i * 1.1;
      p.oval(
        bloomCol,
        [x + Math.cos(a) * r * 0.42, h + 0.088 + (k % 2) * 0.022, z + Math.sin(a) * r * 0.42],
        [r * 0.4, r * 0.3, r * 0.4],
        undefined,
        6
      );
    }
  }
  return p.finish();
}

/** Woven wicker harvest basket brimming with carrots & greens */
function buildHarvestBasket(): T.BufferGeometry {
  const p = new Paint();

  // Woven basket body + braided rim
  p.rod(WICKER, [0, 0, 0], [0, 0.16, 0], 0.1, 0.135, 9);
  p.rod(WICKER_DARK, [0, 0.055, 0], [0, 0.08, 0], 0.118, 0.122, 9);
  p.rod(WICKER_DARK, [0, 0.145, 0], [0, 0.172, 0], 0.142, 0.142, 9);

  // Arched handle
  p.line(
    WICKER_DARK,
    [
      [-0.13, 0.16, 0],
      [-0.1, 0.28, 0],
      [0.0, 0.32, 0],
      [0.1, 0.28, 0],
      [0.13, 0.16, 0],
    ],
    0.015,
    12
  );

  // Carrots nestled across the top with feathery green tops
  const carrots: Array<[Point, Point]> = [
    [[-0.08, 0.17, 0.04], [0.09, 0.19, -0.02]],
    [[-0.06, 0.18, -0.05], [0.08, 0.21, 0.03]],
    [[-0.03, 0.195, 0.01], [0.1, 0.175, 0.06]],
  ];
  for (const [head, tip] of carrots) {
    p.rod(CARROT, head, tip, 0.026, 0.008, 6);
    p.oval(LEAF_A, [head[0] - 0.03, head[1] + 0.02, head[2]], [0.045, 0.03, 0.04], undefined, 6);
  }
  // Two rosy apples tucked on the other side
  p.oval("#c85746", [0.05, 0.18, -0.04], [0.036, 0.034, 0.036], undefined, 6);
  p.oval("#d98b44", [-0.02, 0.185, 0.06], [0.034, 0.032, 0.034], undefined, 6);

  return p.finish();
}

/** Leaning straw broom beside a pair of muddy garden boots */
function buildBroomAndBoots(): T.BufferGeometry {
  const p = new Paint();

  // Slightly leaning ash handle + bound straw broom head
  p.rod(OAK_LIGHT, [-0.06, 0.14, 0], [-0.14, 0.62, -0.08], 0.013, 0.011, 5);
  p.rod(STRAW, [-0.06, 0.16, 0], [-0.04, 0.0, 0.02], 0.024, 0.072, 7);
  p.rod(STRAW_DARK, [-0.055, 0.115, 0.005], [-0.052, 0.138, 0.007], 0.036, 0.034, 7);
  // Twine binding
  p.rod(OAK_DARK, [-0.058, 0.145, 0.002], [-0.056, 0.162, 0.004], 0.029, 0.029, 7);

  // Pair of muddy garden boots standing neatly beside the broom
  for (const [bx, bz, yaw] of [
    [0.09, 0.04, 0.18],
    [0.175, 0.015, -0.14],
  ] as const) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    // Boot shaft
    p.rod(BOOT_BROWN, [bx, 0.03, bz], [bx, 0.165, bz], 0.031, 0.033, 7);
    // Muddy lower foot + toe
    p.box(MUD, [bx + sin * 0.02, 0.025, bz + cos * 0.02], [0.056, 0.046, 0.095], [0, yaw, 0], 0.016);
    p.oval(BOOT_BROWN, [bx + sin * 0.04, 0.032, bz + cos * 0.04], [0.029, 0.024, 0.036], [0, yaw, 0], 6);
  }

  return p.finish();
}

/** Low oak lantern post with brass-framed amber storybook lantern */
function buildGardenLantern(): T.BufferGeometry {
  const p = new Paint();

  // Mossy stone collar at post base
  p.oval(STONE_B, [0, 0.035, 0], [0.095, 0.045, 0.095], undefined, 7);
  p.oval(MOSS, [0.03, 0.055, 0.02], [0.055, 0.02, 0.055], undefined, 6);

  // Slightly crooked oak post + bracket arm
  p.rod(OAK_DARK, [0, 0.02, 0], [0.015, 0.62, 0], 0.036, 0.028, 6);
  p.box(OAK, [0.015, 0.635, 0], [0.09, 0.026, 0.09], undefined, 0.008);
  p.rod(OAK_DARK, [0.015, 0.56, 0], [0.15, 0.6, 0], 0.018, 0.015, 5);
  p.rod(OAK, [0.015, 0.45, 0], [0.1, 0.58, 0], 0.013, 0.012, 5);

  // Hanging brass lantern
  const lx = 0.145;
  const ly = 0.49;
  p.rod(IRON, [lx, 0.595, 0], [lx, 0.555, 0], 0.008, 0.008, 4);
  // Warm amber glowing glass body
  p.box(WINDOW_GLOW, [lx, ly, 0], [0.088, 0.11, 0.088], undefined, 0.016);
  // Brass cap & base
  p.oval("#8f7443", [lx, ly + 0.068, 0], [0.068, 0.034, 0.068], undefined, 7);
  p.box("#7b6238", [lx, ly - 0.06, 0], [0.096, 0.02, 0.096], undefined, 0.006);

  return p.finish();
}

/**
 * Hand-crafted rustic split-rail fence bay (~0.84u wide along X, centered at x = 0).
 * Slightly crooked oak posts, uneven hand-split rails with a pale repaired splice,
 * and mossy stones + wildflower tufts grounding the posts.
 */
function buildSplitFenceSection(): T.BufferGeometry {
  const p = new Paint();

  // Two slightly crooked weathered posts
  p.rod(OAK_DARK, [-0.41, -0.02, 0], [-0.4, 0.36, 0.015], 0.038, 0.03, 6);
  p.rod(OAK, [0.41, -0.02, 0], [0.425, 0.345, -0.012], 0.037, 0.029, 6);
  // Sunlit edge highlight along post shoulders
  p.rod(OAK_PALE, [-0.39, 0.02, 0.026], [-0.382, 0.34, 0.034], 0.012, 0.009, 4);
  p.rod(OAK_PALE, [0.42, 0.02, 0.024], [0.432, 0.33, 0.012], 0.012, 0.009, 4);

  // Two uneven hand-split horizontal rails (slight bow & repaired board splice)
  p.line(
    OAK_LIGHT,
    [
      [-0.44, 0.275, 0.012],
      [-0.14, 0.288, 0.018],
      [0.16, 0.268, 0.006],
      [0.45, 0.272, -0.008],
    ],
    0.021,
    10
  );
  // Lower rail with a paler repaired splice on the right half
  p.line(
    OAK,
    [
      [-0.44, 0.135, 0.01],
      [-0.1, 0.144, 0.014],
      [0.06, 0.138, 0.008],
    ],
    0.02,
    7
  );
  p.line(
    OAK_PALE,
    [
      [0.02, 0.136, 0.018],
      [0.24, 0.148, 0.01],
      [0.45, 0.132, -0.006],
    ],
    0.019,
    7
  );

  // Grounding stones & clover/wildflower tufts at the fence base
  p.oval(STONE_B, [-0.37, 0.022, 0.055], [0.065, 0.03, 0.05], undefined, 6);
  p.oval(STONE_C, [0.36, 0.02, -0.05], [0.058, 0.028, 0.048], undefined, 6);
  p.oval(LEAF_A, [-0.18, 0.032, 0.04], [0.075, 0.035, 0.055], undefined, 6);
  p.oval(PETAL_CREAM, [-0.19, 0.068, 0.045], [0.024, 0.016, 0.024], undefined, 5);
  p.oval(LEAF_B, [0.22, 0.03, -0.03], [0.068, 0.032, 0.05], undefined, 6);
  p.oval(PETAL_YELLOW, [0.23, 0.064, -0.028], [0.022, 0.015, 0.022], undefined, 5);

  return p.finish();
}

/** Rustic cross-braced wooden cottage garden gate flanked by low mossy stone piers */
function buildGardenGate(): T.BufferGeometry {
  const p = new Paint();

  // Stubby dry-stone flanking piers at ±0.46 X
  for (const side of [-1, 1]) {
    const px = side * 0.45;
    p.box(STONE_B, [px, 0.1, 0], [0.18, 0.2, 0.18], [0, side * 0.08, 0], 0.024);
    p.box(STONE_C, [px, 0.27, 0], [0.165, 0.16, 0.165], [0, -side * 0.06, 0], 0.022);
    p.box(STONE_A, [px, 0.37, 0], [0.19, 0.055, 0.19], undefined, 0.016);
    p.oval(MOSS, [px - side * 0.04, 0.39, 0.03], [0.06, 0.022, 0.055], undefined, 6);
    // Gate hanging posts tucked inside the piers
    p.rod(OAK_DARK, [side * 0.33, 0, 0], [side * 0.33, 0.41, 0], 0.032, 0.028, 6);
  }

  // Slightly ajar cross-braced timber gate leaf
  const gAngle = 0.22;
  const cos = Math.cos(gAngle);
  const sin = Math.sin(gAngle);
  const gx = (u: number): Point => [-0.31 + u * cos, 0, u * sin];

  // Top, middle, bottom horizontal rails
  for (const y of [0.1, 0.23, 0.35]) {
    const a = gx(0.02);
    const b = gx(0.58);
    p.rod(OAK_LIGHT, [a[0], y, a[2]], [b[0], y, b[2]], 0.02, 0.02, 5);
  }
  // Vertical stiles + diagonal brace
  const left = gx(0.03);
  const right = gx(0.57);
  p.rod(OAK, [left[0], 0.06, left[2]], [left[0], 0.39, left[2]], 0.022, 0.022, 5);
  p.rod(OAK, [right[0], 0.06, right[2]], [right[0], 0.39, right[2]], 0.022, 0.022, 5);
  p.rod(OAK_PALE, [left[0], 0.1, left[2]], [right[0], 0.35, right[2]], 0.018, 0.018, 5);
  // Iron strap hinges & latch ring
  const hinge = gx(0.11);
  p.rod(IRON, [left[0], 0.34, left[2]], [hinge[0], 0.34, hinge[2]], 0.011, 0.011, 4);
  p.rod(IRON, [left[0], 0.11, left[2]], [hinge[0], 0.11, hinge[2]], 0.011, 0.011, 4);
  p.oval(IRON, [right[0], 0.28, right[2]], [0.022, 0.022, 0.015], undefined, 5);

  return p.finish();
}

/** Irregular flat weathered limestone stepping stone (2 organic silhouettes) */
function buildSteppingStone(seed: number, rx: number, rz: number, tint: string): T.BufferGeometry {
  const p = new Paint();
  const r = seeded(seed);
  const sides = 9;
  const h = 0.028;

  // Build beveled flat stone disc via vertex-colored Paint
  const ring: Array<[number, number]> = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * tau;
    const rad = 0.84 + r() * 0.28;
    ring.push([Math.cos(a) * rx * rad, Math.sin(a) * rz * rad]);
  }

  const pos: number[] = [];
  const col: number[] = [];
  const topC = new T.Color(tint);
  const edgeC = new T.Color("#9e8f7b");
  const pushTri = (a: Point, b: Point, c: Point, color: T.Color) => {
    pos.push(...a, ...b, ...c);
    col.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
  };

  const center: Point = [0, h + 0.006, 0];
  for (let i = 0; i < sides; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % sides]!;
    const t0: Point = [x0 * 0.92, h, z0 * 0.92];
    const t1: Point = [x1 * 0.92, h, z1 * 0.92];
    const b0: Point = [x0, -0.012, z0];
    const b1: Point = [x1, -0.012, z1];
    // Top face (CCW upward)
    pushTri(center, t1, t0, topC);
    // Beveled side skirt
    pushTri(t0, t1, b0, edgeC);
    pushTri(b0, t1, b1, edgeC);
  }

  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  p.raw(g);

  // Subtle moss tuck on one edge
  p.oval(MOSS, [rx * 0.65, 0.016, rz * 0.3], [rx * 0.26, 0.014, rz * 0.22], undefined, 5);
  return p.finish();
}

/** Build and cache all reusable environmental detail geometries once per scene */
export function createDetailKit(): DetailKit {
  const kit: DetailKit = {
    fern: buildFern(),
    mushrooms: buildMushrooms(),
    wildflowers: buildWildflowers(),
    irisClump: buildIrisClump(),
    woodpile: buildWoodpile(),
    bench: buildBench(),
    wheelbarrow: buildWheelbarrow(),
    wateringCan: buildWateringCan(),
    potCluster: buildPotCluster(),
    harvestBasket: buildHarvestBasket(),
    broomAndBoots: buildBroomAndBoots(),
    gardenLantern: buildGardenLantern(),
    splitFenceSection: buildSplitFenceSection(),
    gardenGate: buildGardenGate(),
    steppingStoneA: buildSteppingStone(3501, 0.18, 0.135, "#dfd3be"),
    steppingStoneB: buildSteppingStone(3509, 0.155, 0.125, "#d2c4ae"),
    dispose() {
      this.fern.dispose();
      this.mushrooms.dispose();
      this.wildflowers.dispose();
      this.irisClump.dispose();
      this.woodpile.dispose();
      this.bench.dispose();
      this.wheelbarrow.dispose();
      this.wateringCan.dispose();
      this.potCluster.dispose();
      this.harvestBasket.dispose();
      this.broomAndBoots.dispose();
      this.gardenLantern.dispose();
      this.splitFenceSection.dispose();
      this.gardenGate.dispose();
      this.steppingStoneA.dispose();
      this.steppingStoneB.dispose();
    },
  };
  return kit;
}

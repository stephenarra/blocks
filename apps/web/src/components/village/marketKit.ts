import * as T from "three";
import { Paint, ink, seeded, sheet, type Point } from "./crossing/paint";
import {
  OAK,
  OAK_LIGHT,
  PLASTER,
  PLASTER_WARM,
  STONE_C,
  TILE_PALETTE,
  WINDOW_GLOW,
  addFlowerPot,
  addStonePlinth,
  addWindow,
} from "./buildingParts";

/** Hanging brass lantern. Same point the painted village uses for its lamp wash. */
export const marketLamp: Point = [-0.74, 0.82, 0.66];

const STRIPE = ["#8da5c4", "#f7f1e4"] as const;
const BLEACH = ["#d5e2f0", "#fffdf8"] as const;
const UNDER = ["#6a819c", "#ddd2c0"] as const;
const THREAD = "#f3ecdf";
const AWNING_W = 1.28;
const STRIPES = 8;
const STRIPE_W = AWNING_W / STRIPES;

// Cloth over the stall. Broad sag between the posts, a smaller belly in each
// stitched panel, and a lift where the front corners rest on the posts.
function cloth(x: number, t: number, lift = 0): Point {
  const broad = 1 - (x / (AWNING_W * 0.5)) ** 2;
  const along = (x + AWNING_W * 0.5) / STRIPE_W;
  const panel = Math.sin(Math.PI * (along - Math.floor(along)));
  const belly = Math.sin(Math.PI * t);
  const nearPost = Math.exp(-((Math.abs(x) - 0.58) ** 2) / 0.014);
  return [
    x,
    0.88 -
      t * 0.24 -
      belly * (0.08 * broad + 0.014 * panel) +
      0.012 * nearPost * t * t +
      lift,
    0.22 + t * 0.54,
  ];
}

/**
 * Market stall. One merged, vertex-colored mesh: settled tile eaves, a sagging
 * striped awning with a bleached fold and a stitched repair, a worn handoff
 * counter, and a small sign of the day's trade. Footprint, lamp, crop-crate
 * air and both standing spots stay clear.
 */
export function buildMarket(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(617);

  p.box(PLASTER, [0, 0.48, -0.22], [1.42, 0.94, 0.88], undefined, 0.09);
  addStonePlinth(p, 0.71, 0.44, random);

  const roofPt = (u: number, v: number): Point => {
    const x = (u - 0.5) * 1.72;
    const z = -0.22 + (v - 0.5) * 1.24;
    const slope = Math.pow(Math.max(0, 1 - Math.abs((v - 0.5) * 2)), 1.15);
    return [x, 0.92 + 0.62 * slope + 0.02 * Math.sin(x * 3.5), z];
  };
  for (const side of [-1, 1]) {
    const uSide = side === 1 ? 0.91 : 0.09;
    p.add(
      sheet(4, 12, (s, t) => {
        const [x, y, z] = roofPt(uSide, t);
        return [x, 0.9 + s * Math.max(0.02, y - 0.9), -0.22 + (z + 0.22) * 0.72];
      }),
      PLASTER_WARM
    );
  }
  p.add(sheet(18, 12, roofPt), TILE_PALETTE[0]!);
  const cols = 16;
  const rows = 11;
  for (let j = 0; j < rows; j++) {
    const stagger = (j % 2) * 0.5;
    const course = j - (rows - 3);
    for (let i = 0; i < cols; i++) {
      const col =
        TILE_PALETTE[(i + j * 2 + Math.floor(random() * 2)) % TILE_PALETTE.length]!;
      const u0 = Math.max(0, (i + stagger - 0.1) / cols);
      const u1 = Math.min(1, (i + stagger + 0.94) / cols);
      const v0 = j / rows;
      const v1 = Math.min(1, (j + 1.04) / rows);
      const wave = 0.5 + 0.5 * Math.sin(i * 1.63 + j * 0.7);
      const lip = j === rows - 1;
      const tile = (s: number, t: number): Point => {
        const [x, y, z] = roofPt(u0 + s * (u1 - u0), v0 + t * (v1 - v0));
        const drop =
          course >= 0 ? t * (0.008 + 0.01 * course) * (0.45 + wave) : 0;
        const overhang = course > 0 ? t * (0.004 + 0.018 * wave) * (course / 2) : 0;
        const curl = lip ? 0.012 * t * t : 0;
        return [
          x,
          y + 0.012 + (j < rows / 2 ? 1 - t : t) * 0.014 - drop - curl,
          z + overhang,
        ];
      };
      p.add(sheet(1, lip ? 2 : 1, tile), col);
      if (lip) {
        p.add(
          sheet(1, 1, (s, t) => {
            const [x, y, z] = tile(s, 1);
            return [x, y - t * 0.016, z + t * 0.004];
          }),
          wave > 0.5 ? "#9a6248" : "#b07858"
        );
      }
    }
  }
  p.line(
    OAK,
    Array.from({ length: 10 }, (_, k) => roofPt(k / 9, 0.5)),
    0.044,
    14
  );

  p.box(OAK, [0, 0.915, 0.385], [1.73, 0.056, 0.065]);
  for (let i = -4; i <= 4; i++)
    p.box(OAK_LIGHT, [i * 0.18, 0.875, 0.316], [0.044, 0.052, 0.19], [0.18, 0, 0]);
  p.box(STONE_C, [-0.46, 1.68, -0.34], [0.225, 0.05, 0.22]);
  p.rod("#a35234", [-0.46, 1.69, -0.34], [-0.46, 1.81, -0.34], 0.059, 0.052, 12);
  p.box(STONE_C, [-0.46, 1.48, -0.34], [0.18, 0.4, 0.18], undefined, 0.02);

  const stitchOnCloth = (x: number, t: number, alongX: number, alongT: number) => {
    p.add(
      sheet(1, 1, (s, u) =>
        cloth(x + (s - 0.5) * alongX, t + (u - 0.5) * alongT, 0.01)
      ),
      THREAD
    );
  };

  for (let i = 0; i < STRIPES; i++) {
    const x0 = -AWNING_W * 0.5 + i * STRIPE_W;
    const x1 = x0 + STRIPE_W;
    const blue = i % 2 === 0;
    const col = STRIPE[blue ? 0 : 1]!;
    const under = UNDER[blue ? 0 : 1]!;
    const mended = i === 3;
    p.add(
      sheet(2, 5, (s, t) => cloth(x0 + s * STRIPE_W, t)),
      col
    );
    p.add(
      sheet(2, 4, (s, t) => cloth(x1 - s * STRIPE_W, t, -0.014)),
      under
    );
    p.add(
      sheet(2, 1, (s, t) => cloth(x0 + s * STRIPE_W, 1, -0.014 * t)),
      col
    );
    // Sun-bleached roll tucked back under the eave, meeting the cloth at its front.
    p.add(
      sheet(2, 4, (s, a) => {
        const x = x0 + s * STRIPE_W;
        const ang = a * Math.PI;
        const radius = 0.018;
        return [
          x,
          0.88 + Math.sin(ang) * radius,
          0.22 - (1 - Math.cos(ang)) * radius,
        ];
      }),
      BLEACH[blue ? 0 : 1]!
    );
    const scallop = (s: number, t: number): Point => {
      const x = x0 + s * STRIPE_W;
      const hem = cloth(x, 1);
      const bite = mended ? Math.exp(-((s - 0.7) ** 2) / 0.02) : 0;
      const drop = (0.06 + 0.048 * Math.sin(Math.PI * s)) * (1 - 0.7 * bite);
      return [x, hem[1] - t * drop, hem[2] + 0.012 * t * Math.sin(Math.PI * s)];
    };
    p.add(sheet(10, 2, scallop), col);
    p.add(
      sheet(8, 2, (s, t) => {
        const [x, y, z] = scallop(1 - s, t);
        return [x, y, z - 0.01];
      }),
      under
    );
    p.add(
      sheet(6, 1, (s, t) => {
        const [x, y, z] = scallop(s, 1);
        return [x, y, z - 0.01 * t];
      }),
      col
    );
    p.line(
      "#f2dcae",
      Array.from({ length: 9 }, (_, k) => scallop(k / 8, 1)),
      0.006,
      8
    );
    if (mended) {
      p.add(
        sheet(5, 3, (s, t) => {
          const [x, y, z] = scallop(0.48 + s * 0.4, 0.18 + t * 0.62);
          return [x, y + 0.005, z + 0.008];
        }),
        "#9eb6d2"
      );
      const border = [0.48, 0.68, 0.88];
      for (const s of border) {
        for (const t of [0.18, 0.5, 0.8]) {
          if (s !== 0.68 && t === 0.5) continue;
          const [x, y, z] = scallop(s, t);
          p.add(
            sheet(1, 1, (u, v) => [
              x + (u - 0.5) * 0.012,
              y + (v - 0.5) * 0.012 + 0.006,
              z + 0.008,
            ]),
            THREAD
          );
        }
      }
      for (const t of [0.32, 0.55, 0.76]) {
        stitchOnCloth((x0 + x1) * 0.5, t, 0.028, 0.01);
        stitchOnCloth((x0 + x1) * 0.5, t, 0.01, 0.03);
      }
    }
  }

  for (let i = 1; i < STRIPES; i++) {
    const x = -AWNING_W * 0.5 + i * STRIPE_W;
    for (const t of [0.18, 0.38, 0.58, 0.78]) stitchOnCloth(x, t, 0.008, 0.034);
  }

  for (const sx of [-0.6, 0.6]) {
    p.rod(OAK, [sx, 0, 0.73], [sx, 0.66, 0.73], 0.034, 0.032, 7);
  }

  const crateXs = [-0.36, 0.0, 0.36];
  const fruitCols = ["#d8624d", "#e8a545", "#8fb359"];
  crateXs.forEach((cx, idx) => {
    p.box(OAK_LIGHT, [cx, 0.15, 0.54], [0.3, 0.26, 0.28], [0.14, 0, 0], 0.018);
    for (const y of [0.07, 0.146, 0.222]) {
      p.box(OAK_LIGHT, [cx, y, 0.693 - y * 0.14], [0.302, 0.058, 0.02], [0.14, 0, 0]);
    }
    for (const side of [-1, 1]) {
      p.box(OAK, [cx + side * 0.132, 0.154, 0.69], [0.026, 0.263, 0.018], [0.14, 0, 0]);
    }
    for (let k = 0; k < 6; k++) {
      const fx = cx + ((k % 3) - 1) * 0.072;
      const fz = 0.48 + Math.floor(k / 3) * 0.095;
      p.oval(
        fruitCols[(idx + (k % 2 === 0 ? 0 : 1)) % fruitCols.length]!,
        [fx, 0.29 + (k % 2) * 0.02, fz],
        [0.044, 0.04, 0.044],
        undefined,
        7
      );
    }
  });

  // Worn rail just clear of the crate uprights. Stops short of the crop
  // pile on the right and stays inside the existing stall front.
  p.box(OAK, [-0.17, 0.21, 0.75], [0.7, 0.08, 0.04]);
  p.box("#6d4e39", [-0.17, 0.205, 0.772], [0.7, 0.07, 0.01]);
  for (const [x, color, w] of [
    [-0.4, "#5b4030", 0.05],
    [-0.26, "#efd8b4", 0.1],
    [-0.1, "#624736", 0.042],
    [0.04, "#6a4c38", 0.036],
  ] as const) {
    p.box(color, [x, 0.256, 0.752], [w, 0.012, 0.028]);
  }

  p.rod(OAK, [-0.94, 0, 0.66], [-0.92, 1.06, 0.66], 0.04, 0.032, 7);
  p.rod(OAK, [-0.92, 1.02, 0.66], [-0.72, 1.02, 0.66], 0.026, 0.022, 6);
  p.box(ink, [-0.74, 0.92, 0.66], [0.095, 0.032, 0.095]);
  p.oval(WINDOW_GLOW, marketLamp, [0.072, 0.092, 0.072], undefined, 9);
  p.box(ink, [-0.74, 0.72, 0.66], [0.085, 0.026, 0.085]);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      p.rod(
        ink,
        [-0.74 + sx * 0.042, 0.722, 0.66 + sz * 0.042],
        [-0.74 + sx * 0.05, 0.918, 0.66 + sz * 0.05],
        0.006
      );
    }
  p.rod(ink, [-0.74, 0.936, 0.66], [-0.74, 1.022, 0.66], 0.009);

  addWindow(p, [0.71, 0.5, -0.22], Math.PI / 2, 0.24, 0.25);
  addWindow(p, [-0.71, 0.5, -0.22], -Math.PI / 2, 0.24, 0.25);
  addWindow(p, [0, 0.5, -0.66], Math.PI, 0.3, 0.25);
  addFlowerPot(p, [0.76, 0.02, 0.32], random);

  // Hang the day's tally beyond the hem so the awning cannot hide it.
  const signX = 0.755;
  const signZ = 0.73;
  const bracketY = 0.62;
  p.box(OAK, [0.715, bracketY, signZ], [0.25, 0.03, 0.032]);
  const boardY = bracketY - 0.15;
  for (const side of [-1, 1]) {
    p.rod(
      THREAD,
      [signX + side * 0.05, bracketY, signZ],
      [signX + side * 0.042, boardY + 0.085, signZ + 0.016],
      0.004,
      0.003,
      4
    );
  }
  p.box(OAK, [signX, boardY, signZ + 0.016], [0.15, 0.17, 0.014]);
  p.box("#f6f0e4", [signX, boardY, signZ + 0.024], [0.12, 0.138, 0.006]);
  p.oval(
    "#c84c31",
    [signX - 0.028, boardY - 0.012, signZ + 0.034],
    [0.024, 0.026, 0.012],
    undefined,
    6
  );
  p.add(
    sheet(1, 1, (s, t) => [
      signX - 0.02 + s * 0.02,
      boardY + 0.012 + t * 0.012,
      signZ + 0.034,
    ]),
    "#6f8f45"
  );
  p.oval(
    "#e2b15a",
    [signX + 0.03, boardY + 0.01, signZ + 0.034],
    [0.022, 0.022, 0.008],
    undefined,
    6
  );
  for (let n = 0; n < 3; n++) {
    p.add(
      sheet(1, 1, (s, t) => [
        signX + 0.008 + n * 0.012,
        boardY - 0.042 + s * 0.028,
        signZ + 0.032 + t * 0.004,
      ]),
      "#5c4636"
    );
  }

  return p.finish();
}

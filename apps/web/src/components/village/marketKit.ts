import * as T from "three";
import { Paint, ink, seeded, sheet, type Point } from "./crossing/paint";
import { OAK, OAK_LIGHT, WINDOW_GLOW, addFlowerPot } from "./buildingParts";

/** Hanging brass lantern. Same point the painted village uses for its lamp wash. */
export const marketLamp: Point = [-0.74, 0.82, 0.66];

const STRIPE = ["#df9377", "#f7f1e4"] as const;
const BLEACH = ["#f6c2a2", "#fffdf8"] as const;
const UNDER = ["#ad6650", "#ddd2c0"] as const;
const THREAD = "#f3ecdf";
const AWNING_W = 1.58;
const STRIPES = 9;
const STRIPE_W = AWNING_W / STRIPES;

// Cloth over the stall. Broad sag between the posts, a smaller belly in each
// stitched panel, and a lift where the front corners rest on the posts.
function cloth(x: number, t: number, lift = 0, side = 1): Point {
  const broad = 1 - (x / (AWNING_W * 0.5)) ** 2;
  const along = (x + AWNING_W * 0.5) / STRIPE_W;
  const panel = Math.sin(Math.PI * (along - Math.floor(along)));
  const belly = Math.sin(Math.PI * t);
  const nearPost = Math.exp(-((Math.abs(x) - 0.6) ** 2) / 0.014);
  return [
    x,
    1.32 -
      t * 0.39 -
      belly * (0.08 * broad + 0.014 * panel) +
      0.012 * nearPost * t * t +
      lift,
    side * t * 0.76,
  ];
}

/** Open market. Leave the path in front of the stock clear for both actors. */
export function buildMarket(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(617);

  // Four corner uprights with braced end trusses. The canvas hangs over
  // the rails on both sides, leaving an open sightline across the counter.
  for (const side of [-1, 1]) {
    const x = side * 0.6;
    p.box(OAK, [x, 0.885, 0], [0.056, 0.058, 1.52]);
    p.box(OAK_LIGHT, [x, 1.079, 0], [0.05, 0.39, 0.05]);
    p.box(OAK, [0, 0.89, side * 0.71], [1.52, 0.055, 0.048]);
    for (const z of [-0.71, 0.71]) {
      p.box(OAK, [x, 0.451, z], [0.073, 0.902, 0.072]);
      p.box("#b8a281", [x, 0.061, z], [0.107, 0.122, 0.11]);
      p.rod(
        OAK_LIGHT,
        [x, 0.664, z],
        [x - side * 0.22, 0.88, z],
        0.025,
        0.019,
        5
      );
      p.rod(OAK, [x, 0.864, z], [x, 1.235, 0], 0.028, 0.024, 5);
      for (const y of [0.81, 0.843]) {
        p.box("#b58d55", [x, y, z], [0.086, 0.014, 0.087]);
      }
    }
  }
  p.box(OAK, [0, 1.289, 0], [1.66, 0.053, 0.06]);
  // Slatted rear shelf and banded produce baskets.
  for (let slat = 0; slat < 4; slat++) {
    p.box(OAK_LIGHT, [0, 0.288, -0.64 + slat * 0.083], [1.29, 0.039, 0.078]);
  }
  for (const x of [-0.53, 0.53]) {
    p.box(OAK, [x, 0.14, -0.395], [0.051, 0.28, 0.055]);
    p.box(OAK, [x, 0.255, -0.52], [0.055, 0.052, 0.44]);
  }
  for (const x of [-0.35, 0.015, 0.36]) {
    p.rod("#ba8750", [x, 0.3, -0.515], [x, 0.448, -0.515], 0.093, 0.139, 9);
    for (const y of [0.34, 0.388, 0.445]) {
      p.rod(
        "#81532d",
        [x, y, -0.515],
        [x, y + 0.012, -0.515],
        0.114 + (y - 0.34) * 0.3,
        undefined,
        9
      );
    }
    for (let j = 0; j < 5; j++) {
      const angle = j * Math.PI * 0.4;
      p.oval(
        x < 0 ? "#b74933" : "#a8ac56",
        [
          x + 0.069 * Math.cos(angle),
          0.458 + random() * 0.024,
          -0.515 + 0.069 * Math.sin(angle),
        ],
        [0.044, 0.046, 0.041],
        undefined,
        5
      );
    }
  }

  const stitchOnCloth = (
    x: number,
    t: number,
    alongX: number,
    alongT: number
  ) => {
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
    const peach = i % 2 === 0;
    const col = STRIPE[peach ? 0 : 1]!;
    const under = UNDER[peach ? 0 : 1]!;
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
    // A second fall of canvas wraps over the ridge to the rear rail.
    p.add(
      sheet(2, 5, (s, t) => cloth(x1 - s * STRIPE_W, t, 0, -1)),
      col
    );
    p.add(
      sheet(2, 4, (s, t) => cloth(x0 + s * STRIPE_W, t, -0.014, -1)),
      under
    );
    p.add(
      sheet(6, 1, (s, t) => {
        const [x, y, z] = cloth(x0 + s * STRIPE_W, 1, 0, -1);
        return [
          x,
          y - t * (0.053 + 0.043 * Math.sin(s * Math.PI)),
          z - 0.009 * t,
        ];
      }),
      col
    );
    // Sun-bleached roll tucked back under the eave, meeting the cloth at its front.
    p.add(
      sheet(2, 4, (s, a) => {
        const x = x0 + s * STRIPE_W;
        const ang = a * Math.PI;
        const radius = 0.018;
        return [x, 1.32 + Math.sin(ang) * radius, Math.cos(ang) * radius];
      }),
      BLEACH[peach ? 0 : 1]!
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
        "#ce8166"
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

  const crateXs = [-0.36, 0.0, 0.36];
  const fruitCols = ["#d8624d", "#e8a545", "#8fb359"];
  crateXs.forEach((cx, idx) => {
    p.box(OAK_LIGHT, [cx, 0.15, 0.54], [0.3, 0.26, 0.28], [0.14, 0, 0], 0.018);
    for (const y of [0.07, 0.146, 0.222]) {
      p.box(
        OAK_LIGHT,
        [cx, y, 0.693 - y * 0.14],
        [0.302, 0.058, 0.02],
        [0.14, 0, 0]
      );
    }
    for (const side of [-1, 1]) {
      p.box(
        OAK,
        [cx + side * 0.132, 0.154, 0.69],
        [0.026, 0.263, 0.018],
        [0.14, 0, 0]
      );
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

  addFlowerPot(p, [0.76, 0.02, 0.32], random);

  // Hang the day's tally beyond the hem so the awning cannot hide it.
  const signX = 0.755;
  const signZ = 0.73;
  const bracketY = 0.779;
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

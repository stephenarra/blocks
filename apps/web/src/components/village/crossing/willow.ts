import * as T from "three";
import { Paint, type Point, cream, ink, seeded, sheet, tau } from "./paint";

export function cottage() {
  const p = new Paint();
  const oak = "#936241";
  const random = seeded(236);
  p.box("#fbdfac", [0, 0.65, 0], [2.25, 1.34, 1.68], undefined, 0.12);
  for (let i = -5; i <= 5; i++) {
    p.box(
      i % 2 ? "#bca281" : "#998570",
      [i * 0.201, 0.108, 0.819],
      [0.194, 0.216 + random() * 0.055, 0.175],
      [0, 0, (random() - 0.5) * 0.14],
      0.034
    );
  }
  // A continuous bowed roof with uneven rows of overlapping clay tiles.
  const roof = (u: number, v: number): Point => {
    const x = (u - 0.5) * 2.91;
    const z = (v - 0.5) * 2.37;
    return [
      x,
      1.31 +
        0.91 * Math.pow(1 - Math.abs(x / 1.46), 1.55) +
        z * z * 0.095 +
        0.08 * Math.sin(2 * z + 1.3 * x),
      z,
    ];
  };
  for (const side of [-1, 1]) {
    p.add(
      sheet(24, 5, (s, t) => {
        const [x, y, z] = roof(s, side === 1 ? 0.85 : 0.15);
        return [x, 1.28 + t * (y - 1.29), z];
      }),
      "#ffe1ae"
    );
  }
  p.add(sheet(36, 28, roof), ink);
  for (let i = 0; i < 18; i++) {
    for (let j = 0; j < 12; j++) {
      const color = ["#af5b40", "#c47554", "#ae6249", "#c7825e", "#a85442"][
        Math.floor(random() * 5)
      ]!;
      p.add(
        sheet(3, 3, (s, t) => {
          const [x, y, z] = roof((i + s) / 18, (j + t) / 12);
          return [
            x,
            y +
              0.021 +
              0.024 * Math.sin(t * Math.PI) +
              0.023 * (i < 9 ? 1 - s : s),
            z,
          ];
        }),
        color
      );
    }
  }
  for (const v of [0.005, 0.995]) {
    const points = Array.from({ length: 17 }, (_, i) => roof(i / 16, v));
    p.line(oak, points, 0.073, 32);
    p.line(
      ink,
      points.map(([x, y, z]) => [x, y - 0.046, z + 0.048]),
      0.012,
      32
    );
  }
  p.box(
    "#bd9379",
    [-0.66, 1.94, -0.45],
    [0.29, 0.94, 0.31],
    [0, 0, 0.066],
    0.025
  );
  p.box("#85543f", [-0.69, 2.44, -0.45], [0.39, 0.136, 0.42], undefined, 0.025);
  for (const d of [-1, 1]) {
    const x = d * 0.776;
    p.box(ink, [x, 0.76, 0.84], [0.477, 0.582, 0.094], undefined, 0.024);
    p.box("#ffcc72", [x, 0.76, 0.894], [0.409, 0.503, 0.021]);
    for (const s of [-1, 0, 1]) {
      p.box(oak, [x + s * 0.198, 0.76, 0.912], [0.025, 0.53, 0.026]);
      p.box(oak, [x, 0.76 + s * 0.24, 0.912], [0.44, 0.026, 0.027]);
    }
    p.box(oak, [x, 0.459, 0.904], [0.579, 0.08, 0.185], undefined, 0.015);
    p.rod(oak, [d * 0.993, 0.12, 0.786], [d * 1.065, 1.49, 0.78], 0.065, 0.086);
  }
  p.box(ink, [0, 0.417, 0.867], [0.722, 0.874, 0.126]);
  p.oval(ink, [0, 0.853, 0.858], [0.36, 0.36, 0.068]);
  for (let i = -3; i <= 3; i++) {
    const h = 0.839 + Math.sqrt(0.31 ** 2 - (i * 0.085) ** 2);
    p.box(
      i % 2 ? "#9b6945" : "#b68254",
      [i * 0.085, h / 2, 0.938],
      [0.078, h, 0.058],
      undefined,
      0.007
    );
  }
  p.oval("#f5b543", [0.192, 0.53, 0.99], [0.04, 0.04, 0.04]);
  p.box("#cfb596", [0, 0.046, 1.011], [0.93, 0.11, 0.294], undefined, 0.03);
  p.oval(ink, [0, 1.594, 0.864], [0.235, 0.235, 0.055]);
  p.oval("#ffcd71", [0, 1.594, 0.907], [0.192, 0.192, 0.045]);
  p.box(oak, [0, 1.594, 0.96], [0.39, 0.025, 0.024]);
  p.box(oak, [0, 1.594, 0.96], [0.025, 0.39, 0.024]);
  for (let i = 0; i < 23; i++) {
    const s = i % 2 === 0 ? 1 : -1;
    const x = (0.54 + random() * 0.65) * s;
    p.oval(
      i % 3 ? "#788542" : "#96a153",
      [x, 0.31, 0.996],
      [0.095, 0.15, 0.11],
      undefined,
      7
    );
    p.oval(
      i % 3 ? "#cb5e46" : cream,
      [x, 0.42 + random() * 0.08, 1.03],
      [0.048, 0.05, 0.046],
      undefined,
      6
    );
  }
  return p.finish();
}

export function willow() {
  const wood = new Paint();
  const leaves = new Paint();
  const random = seeded(311);
  const bark = "#80583e";
  wood.line(
    bark,
    [
      [0, -0.15, 0],
      [0.13, 1.1, 0],
      [-0.13, 2.2, 0.16],
      [0, 2.96, 0.1],
    ],
    0.265
  );
  for (let i = 0; i < 11; i++) {
    const a = (tau * i) / 11;
    const x = Math.cos(a),
      z = Math.sin(a);
    const h = 2.8 + random() * 0.8;
    wood.rod(bark, [x * 0.8, 0.015, z * 0.8], [0, 0.64, 0], 0.049, 0.208);
    wood.line(
      bark,
      [
        [0, 1.45, 0.06],
        [x * 0.4, 2.18, z * 0.4],
        [x * 0.99, h - 0.36, z * 0.99],
        [x * 1.68, h - 0.28, z * 1.68],
      ],
      0.093
    );
    wood.line(
      "#543a32",
      [
        [0.265 * x, 0.06, 0.26 * z],
        [0.135 + 0.26 * x, 1.1, 0.25 * z],
        [0.34 * x, 1.9, 0.34 * z],
      ],
      0.012
    );
    leaves.oval(
      i % 2 ? "#9aab54" : "#7c954d",
      [x * 1.09, h - 0.1, z * 1.09],
      [1, 0.55, 0.97],
      [0, a, -0.18],
      9
    );
    for (let j = 0; j < 11; j++) {
      const angle = a + random() * 0.59;
      const r = 1.4 + random() * 0.53;
      const dx = Math.cos(angle) * r,
        dz = Math.sin(angle) * r;
      const length = 0.62 + random() * 1.57;
      const color = ["#a3ad4e", "#7f9943", "#bec05e", "#9da54d"][j % 4]!;
      const spot = (t: number): Point => [
        dx * (0.81 + 0.23 * Math.sin(t * 2)) + 0.14 * t,
        h - 0.14 - length * t,
        dz * (0.8 + 0.24 * Math.sin(t * 2)),
      ];
      leaves.line("#71783e", [spot(0), spot(0.45), spot(1)], 0.009, 7);
      for (let k = 0; k < 13; k++) {
        const t = k / 13;
        const [xx, yy, zz] = spot(t);
        const s = k % 2 === 0 ? 1 : -1;
        leaves.rod(
          color,
          [xx, yy, zz],
          [xx + 0.068 * s, yy - 0.218, zz + 0.046 * s],
          0.043,
          0.002,
          4
        );
      }
    }
  }
  return { trunk: wood.finish(), crown: leaves.finish() };
}

export function fence() {
  const p = new Paint();
  for (let i = 0; i < 7; i++) {
    const x = -5.22 + 0.57 * i;
    const y = 0.12 + Math.sin(i * 0.98) * 0.064;
    const z = -1.68 - 0.19 * i;
    p.box(
      "#a8794e",
      [x, y, z],
      [0.105, 0.86, 0.129],
      [0.04, 0, 0.087 * Math.sin(3 * i)],
      0.019
    );
    if (i < 6)
      for (const h of [0.08, 0.32])
        p.rod(
          "#986d46",
          [x, y + h, z],
          [x + 0.57, 0.12 + Math.sin((i + 1) * 0.98) * 0.064 + h, z - 0.19],
          0.042,
          0.055
        );
  }
  return p.finish();
}

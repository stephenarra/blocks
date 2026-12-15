import * as T from "three";
import { Paint, seeded, sheet, tau, type Point } from "./crossing/paint";
import { OAK, OAK_LIGHT } from "./buildingParts";

const timber = "#634332",
  shadow = "#473532",
  brass = "#ba8240";
const slate = [
  "#536779",
  "#697d88",
  "#506475",
  "#70818a",
  "#627485",
  "#4c6272",
  "#637376",
];
const stone = ["#ae9980", "#b5a797", "#cabcac", "#948b7e", "#bcab96"];
const radial = (a: number, r: number, y: number): Point => [
  r * Math.sin(a),
  y,
  r * Math.cos(a),
];
export const beacon: Point = [0, 1.866, 0];

function spire(p: Paint, detail: boolean) {
  const rand = seeded(407);
  // The skirt kicks out over the rafters. Courses follow the same dips
  // in the eaves, tapering to a slightly off-centre copper cap.
  const roof = (a: number, t: number, lip = 0): Point => {
    const r = 0.6 * Math.pow(1 - t, 1.36) + 0.024 + lip;
    const y =
      2.038 +
      0.714 * t +
      (0.018 * Math.sin(a * 3 + 0.5) + 0.012 * Math.cos(a * 5)) * (1 - t);
    return [Math.sin(a) * r + 0.032 * t * t, y, Math.cos(a) * r];
  };
  p.add(
    sheet(40, 10, (s, t) => roof(tau * s, t)),
    detail ? "#353b40" : "#586e80"
  );
  p.add(
    sheet(40, 1, (s, t) => {
      const v = roof(tau * s, 0);
      v[1] -= 0.046 * t;
      return v;
    }),
    timber
  );
  p.add(
    sheet(40, 1, (s, t) => {
      const v = roof(tau * s, 0);
      return [
        v[0] * (1 - 0.8 * t),
        v[1] - 0.046 + 0.04 * t,
        v[2] * (1 - 0.8 * t),
      ];
    }),
    OAK
  );
  if (detail) {
    const counts = [32, 29, 26, 23, 20, 17, 14, 11, 8, 6];
    counts.forEach((count, j) => {
      for (let i = 0; i < count; i++) {
        const start = i + (j % 2) * 0.49 + 0.12 * j,
          tilt = (rand() - 0.5) * 0.023;
        const loss = rand() < 0.07 ? 0.028 : 0;
        const foot = j * 0.093 - 0.008 + rand() * 0.012;
        const tile = (u: number, v: number, depth = 0): Point => {
          const t =
            foot +
            v * 0.118 +
            (1 - v) *
              (0.017 * Math.pow(Math.abs(2 * u - 1), 4) +
                tilt * (u - 0.5) +
                loss * Math.max(0, 1 - 4 * u));
          return roof(
            (tau * (start + u * 0.987)) / count,
            t,
            (0.028 - 0.021 * v + 0.004 * Math.sin(u * Math.PI)) *
              (1 - 0.46 * t) -
              depth
          );
        };
        p.add(
          sheet(4, 2, (u, v) => tile(u, v)),
          slate[Math.floor(rand() * slate.length)]!
        );
        p.add(
          sheet(4, 1, (u, v) => tile(u, 0, 0.017 * v)),
          "#363c41"
        );
        if (rand() < 0.22 && j < 6)
          p.add(
            sheet(2, 1, (u, v) =>
              tile(0.15 + 0.42 * u, 0.025 + 0.038 * v, -0.001)
            ),
            rand() < 0.55 ? "#a3a89b" : "#8c966c"
          );
      }
    });
  }
  p.rod("#688477", [0.029, 2.666, 0], [0.032, 2.768, 0], 0.089, 0.022, 12);
  p.rod(brass, [0.032, 2.753, 0], [0.032, 3.06, 0], 0.018, 0.006, 8);
  p.oval("#d4a44e", [0.032, 2.81, 0], [0.047, 0.05, 0.047], undefined, 8);
  // Fluttering crimson-and-ochre warden pennant for instant Plan & Play silhouette readability
  const pennant = (u: number, v: number): Point => {
    const len = 0.34;
    const h = 0.14 * (1 - u * 0.72);
    const wave = Math.sin(u * Math.PI * 1.8) * 0.036 * u;
    return [0.038 + u * len, 2.94 + (v - 0.5) * h - u * 0.022, wave];
  };
  p.add(sheet(detail ? 6 : 2, detail ? 2 : 1, pennant), "#b5493a");
  if (detail) {
    p.add(
      sheet(5, 1, (u, v) => {
        const q = pennant(u * 0.85, 0.42 + v * 0.16);
        q[2] += 0.004;
        return q;
      }),
      "#e6be6a"
    );
  }
  // Brass weathervane crossbar
  if (detail) {
    p.rod(brass, [-0.12, 2.845, 0], [0.18, 2.845, 0], 0.008, 0.007, 4);
  }
}

function gallery(p: Paint, detail: boolean) {
  p.rod(timber, [0, 1.48, 0], [0, 1.57, 0], 0.36, 0.513, 24);
  p.rod(OAK_LIGHT, [0, 1.57, 0], [0, 1.61, 0], 0.522, 0.522, 24);
  p.rod(shadow, [0, 1.608, 0], [0, 1.62, 0], 0.514, 0.514, 24);
  const step = tau / 8;
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * step;
    p.box(OAK, radial(a, 0.466, 1.82), [0.058, 0.46, 0.063], [0, a, 0]);
    p.rod(
      timber,
      radial(a, 0.33, 1.31),
      radial(a, 0.48, 1.555),
      0.032,
      0.034,
      5
    );
    p.rod(
      OAK,
      radial(a, 0.412, 1.952),
      radial(a, 0.597, 2.015),
      0.028,
      0.03,
      5
    );
    for (const y of [1.655, 1.785])
      p.box(
        y > 1.7 ? OAK_LIGHT : timber,
        radial(a + step / 2, 0.435, y),
        [0.363, 0.028, 0.04],
        [0, a + step / 2, 0]
      );
    for (const side of [-1, 1]) {
      const b = a + side * 0.23;
      p.rod(
        OAK,
        radial(a, 0.466, 1.882),
        radial(b, 0.44, 2.016),
        0.016,
        0.021,
        5
      );
      if (detail)
        p.rod(
          OAK,
          radial(a + step / 2 + 0.126 * side, 0.435, 1.65),
          radial(a + step / 2 + 0.126 * side, 0.435, 1.79),
          0.013,
          0.013,
          5
        );
    }
    if (detail) {
      p.box(
        "#ab8257",
        radial(a, 0.467, 1.974),
        [0.087, 0.03, 0.085],
        [0, a, 0]
      );
      p.box(
        "#554239",
        radial(a, 0.502, 1.59),
        [0.021, 0.019, 0.018],
        [0, a, 0]
      );
    }
  }
  // A faceted oil lantern with a dark ventilator, brass hoops and stays.
  p.rod(timber, [0, 1.61, 0], [0, 1.731, 0], 0.115, 0.081, 10);
  p.rod("#ffdf87", [0, 1.74, 0], [0, 1.965, 0], 0.139, 0.153, 10);
  for (const y of [1.742, 1.961])
    p.rod(brass, [0, y - 0.015, 0], [0, y + 0.015, 0], 0.17, 0.17, 12);
  p.rod("#654a38", [0, 1.97, 0], [0, 2.057, 0], 0.185, 0.06, 12);
  for (let i = 0; i < 6; i++)
    p.rod(
      timber,
      radial(((i + 0.5) * tau) / 6, 0.14, 1.74),
      radial(((i + 0.5) * tau) / 6, 0.155, 1.965),
      0.007,
      0.009,
      4
    );
  // Fold the keeper's striped wool over the rail, including its return.
  const scarf = (s: number, t: number): Point => [
    0.195 + s * 0.123 + 0.024 * t,
    1.805 - 0.255 * t + 0.012 * s,
    0.388 - 0.044 * s + 0.037 * Math.sin(3 * t) + 0.008 * Math.sin(s * 15),
  ];
  p.add(sheet(9, 6, scarf), "#a34935");
  for (const t of [0.74, 0.84])
    p.add(
      sheet(9, 1, (u, v) => {
        const q = scarf(u, t + 0.036 * v);
        q[2] += 0.003;
        return q;
      }),
      "#f1c996"
    );
  if (detail)
    for (let i = 0; i < 8; i++) {
      const q = scarf((i + 0.5) / 8, 1);
      p.rod(
        i % 2 ? "#c87751" : "#913d31",
        q,
        [q[0] - 0.005, q[1] - 0.027 - (i % 3) * 0.006, q[2] + 0.01],
        0.005,
        0.003,
        4
      );
    }
}

function entry(p: Paint, detail: boolean) {
  const rand = seeded(89);
  p.box(
    "#948371",
    [0.008, 0.05, 0.538],
    [0.51, 0.104, 0.23],
    [0, 0.025, 0],
    0.019
  );
  p.box(
    "#c6b49c",
    [-0.009, 0.116, 0.497],
    [0.453, 0.069, 0.174],
    [0, -0.034, 0],
    0.018
  );
  p.box(shadow, [0, 0.378, 0.42], [0.378, 0.5, 0.074]);
  p.oval(shadow, [0, 0.608, 0.42], [0.19, 0.19, 0.04], undefined, 12);
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 0.047;
    const h = 0.439 + Math.sqrt(0.169 ** 2 - x * x);
    p.box(
      i % 3 === 0 ? "#40574a" : "#4f6855",
      [x, 0.15 + h / 2, 0.459],
      [0.0455, h, 0.016]
    );
    if (detail)
      for (let j = 0; j < 3; j++) {
        const y = 0.18 + rand() * 0.34;
        p.box(
          "#938759",
          [x + 0.024 * (rand() - 0.5), y, 0.468],
          [0.003, 0.023 + rand() * 0.059, 0.004]
        );
      }
  }
  for (const sign of [-1, 1]) {
    p.box(timber, [sign * 0.189, 0.374, 0.437], [0.044, 0.504, 0.068]);
    for (let j = 0; j < 4; j++)
      p.box(
        stone[(j + (sign + 1)) % 5]!,
        [sign * 0.245, 0.197 + 0.12 * j, 0.38],
        [0.087, 0.117, 0.124],
        [0, sign * 0.16, 0.038 * (rand() - 0.5)]
      );
  }
  for (let i = 0; i < 11; i++) {
    const a = Math.PI * ((i + 0.5) / 11 - 0.5);
    p.box(
      i === 5 ? "#e1cfb2" : stone[i % 5]!,
      [Math.sin(a) * 0.24, 0.605 + 0.24 * Math.cos(a), 0.387],
      [0.066, i === 5 ? 0.113 : 0.084, 0.131],
      [0, 0, -a]
    );
  }
  for (const y of [0.248, 0.542]) {
    p.box("#473b32", [-0.112, y, 0.475], [0.137, 0.021, 0.014]);
    p.box("#312e2b", [-0.172, y, 0.479], [0.023, 0.054, 0.022]);
    if (detail)
      for (const x of [-0.135, -0.068])
        p.oval(brass, [x, y, 0.484], [0.006, 0.006, 0.004], undefined, 5);
  }
  p.box("#d8a562", [0, 0.54, 0.475], [0.078, 0.026, 0.011]);
  p.add(new T.TorusGeometry(0.025, 0.005, 5, 14), brass, [0.103, 0.403, 0.491]);
  p.oval(brass, [0.103, 0.426, 0.48], [0.014, 0.014, 0.017], undefined, 6);
  // A hooded doorstep lamp, set to one side of the door.
  p.rod(
    timber,
    [-0.306, 0.847, 0.205],
    [-0.306, 0.847, 0.435],
    0.017,
    0.019,
    6
  );
  p.rod(
    shadow,
    [-0.306, 0.847, 0.423],
    [-0.306, 0.782, 0.423],
    0.007,
    0.007,
    5
  );
  p.rod(
    timber,
    [-0.306, 0.755, 0.423],
    [-0.306, 0.795, 0.423],
    0.069,
    0.014,
    6
  );
  p.rod(
    "#ffe197",
    [-0.306, 0.65, 0.423],
    [-0.306, 0.754, 0.423],
    0.041,
    0.052,
    6
  );
  p.rod(
    timber,
    [-0.306, 0.634, 0.423],
    [-0.306, 0.653, 0.423],
    0.052,
    0.056,
    6
  );
  for (let i = 0; i < 4; i++) {
    const x = -0.306 + 0.036 * (i % 2 ? 1 : -1),
      z = 0.423 + 0.029 * (i < 2 ? 1 : -1);
    p.rod(shadow, [x, 0.647, z], [x, 0.76, z], 0.004, 0.005, 4);
  }
}

function ivy(p: Paint) {
  const rand = seeded(372);
  for (const [a, h] of [
    [0.9, 1.21],
    [1.16, 0.73],
    [-1.05, 0.45],
    [3.4, 0.93],
  ] as const) {
    const at = (t: number, r = 0) =>
      radial(
        a + 0.087 * Math.sin(9 * t) + t * 0.21,
        0.476 - 0.065 * h * t + r,
        0.08 + h * t
      );
    p.line(
      "#666336",
      Array.from({ length: 9 }, (_, i) => at(i / 8)),
      0.009,
      12
    );
    for (let j = 0; j < h * 28; j++) {
      const t = j / (h * 28),
        side = j % 2 ? 1 : -1;
      const q = at(t, 0.009 + rand() * 0.02);
      const size = 0.048 + rand() * 0.04;
      p.add(
        sheet(2, 2, (u, v) => {
          const x =
            side * size * (v + 0.65 * (u - 0.5) * Math.sin(v * Math.PI));
          const z = size * (0.42 * v + 0.24 * Math.sin(u * Math.PI));
          return [
            q[0] + Math.cos(a) * x + Math.sin(a) * z,
            q[1] + size * (u - 0.5 - v * 0.5),
            q[2] - Math.sin(a) * x + Math.cos(a) * z,
          ];
        }),
        ["#536339", "#79803f", "#87984e", "#435b34"][j % 4]!
      );
    }
  }
}

export function buildWatchtower(detail = true) {
  const p = new Paint(),
    rand = seeded(1307);
  p.rod("#f6e6c7", [0, 0, 0], [0, 1.55, 0], 0.445, 0.34, 36);
  for (let row = 0; row < 4; row++)
    for (let i = 0; i < 18; i++) {
      const a = (tau * (i + (row % 2) * 0.5)) / 18;
      if (
        Math.cos(a) > 0.8 ||
        (row > 1 && Math.sin(a * 3 + 0.7) < row - 2 + 0.28)
      )
        continue;
      const y = 0.053 + row * 0.099;
      p.box(
        stone[Math.floor(rand() * 5)]!,
        radial(a, 0.446 - y * 0.083, y),
        [0.155, 0.097 + rand() * 0.01, 0.06 + rand() * 0.044],
        [0, a, (rand() - 0.5) * 0.07]
      );
    }
  // Four battered dry-stone corner buttresses anchoring the tower base (clear of the +Z entry)
  const bevel = detail ? 0.02 : 0;
  for (const a of [Math.PI * 0.28, -Math.PI * 0.28, Math.PI * 0.78, -Math.PI * 0.78]) {
    p.box(stone[1]!, radial(a, 0.48, 0.16), [0.16, 0.32, 0.16], [0, a, 0], bevel);
    p.box(stone[2]!, radial(a, 0.445, 0.42), [0.135, 0.24, 0.13], [0, a, 0], detail ? 0.018 : 0);
    p.box("#d8cab4", radial(a, 0.42, 0.56), [0.15, 0.055, 0.145], [0.18, a, 0], detail ? 0.014 : 0);
  }
  entry(p, detail);
  for (let i = 0; i < 4; i++) {
    const a = (i * tau) / 4;
    const pane = (
      c: string,
      x: number,
      y: number,
      r: number,
      w: number,
      h: number,
      d: number
    ) => {
      const q = radial(a, r, y);
      q[0] += x * Math.cos(a);
      q[2] -= x * Math.sin(a);
      p.box(c, q, [w, h, d], [0, a, 0]);
    };
    pane(shadow, 0, 1.126, 0.373, 0.234, 0.35, 0.044);
    pane("#ffdc85", 0, 1.126, 0.399, 0.167, 0.276, 0.018);
    for (const side of [-1, 1]) {
      pane(OAK, side * 0.098, 1.126, 0.408, 0.027, 0.313, 0.034);
      pane(OAK_LIGHT, 0, 1.126 + 0.16 * side, 0.41, 0.25, 0.029, 0.059);
    }
    pane(timber, 0, 1.126, 0.415, 0.013, 0.283, 0.012);
    for (const y of [1.081, 1.177])
      pane(timber, 0, y, 0.415, 0.18, 0.013, 0.012);
    pane("#bda381", 0, 0.945, 0.402, 0.29, 0.036, 0.122);
    if (detail)
      for (const side of [-1, 1])
        pane("#d8a572", side * 0.073, 1.13, 0.411, 0.017, 0.266, 0.006);
  }
  if (detail) ivy(p);
  gallery(p, detail);
  spire(p, detail);
  return p.finish();
}

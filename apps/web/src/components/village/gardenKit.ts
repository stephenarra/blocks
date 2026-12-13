import { IcosahedronGeometry } from "three";
import { Paint, seeded, sheet, tau, type Point } from "./crossing/paint";

// A folded leaf has a raised midrib and drooping tip. Its outline and the
// underside remain visible through a full orbit, even in the small bed.
function leaf(p: Paint, at: Point, angle: number, size: number, color: string) {
  const s = Math.sin(angle),
    c = Math.cos(angle);
  p.add(
    sheet(3, 2, (t, v) => {
      const w = (v - 0.5) * size * 0.71 * Math.sin(Math.PI * t);
      const lift =
        size * (0.39 * Math.sin(t * 2.6) - 0.18 * t * t) - 0.37 * Math.abs(w);
      return [
        at[0] + size * t * c - w * s,
        at[1] + lift,
        at[2] + size * t * s + w * c,
      ];
    }),
    color
  );
}

// A single twenty-face dab for small petals, moss and pebbles.
function dab(p: Paint, tint: string, at: Point, size: Point) {
  p.add(new IcosahedronGeometry(1, 0).scale(...size), tint, at);
}

export function createGardenKit() {
  const frame = new Paint(),
    soil = new Paint(),
    crop = new Paint();
  const random = seeded(731),
    oak = "#8f603e",
    dark = "#583f32",
    moss = "#737b40";
  const greens = ["#516d40", "#799049", "#8b9a50", "#4c704a"];
  // Two courses of split oak. End plates sit behind the uprights.
  for (const sign of [-1, 1]) {
    for (const course of [0, 1]) {
      const y = 0.047 + course * 0.089;
      frame.box(
        course ? "#b28458" : oak,
        [0.035, y, 0.307 * sign],
        [0.989, 0.085, 0.042],
        [0.012 * sign, 0, 0.013 * sign],
        0.007
      );
      frame.box(
        course ? "#a7764b" : "#755037",
        [0.035 + sign * 0.464, y, 0],
        [0.042, 0.085, 0.575],
        [0, 0.014, 0]
      );
      for (const x of [-0.383, 0.445]) {
        if (!course)
          frame.box(
            "#815133",
            [x, 0.103, sign * 0.341],
            [0.058, 0.225, 0.05],
            [0, 0.035, 0.05 * sign]
          );
        frame.rod(
          dark,
          [x, y, sign * 0.362],
          [x, y, sign * 0.374],
          0.011,
          0.009,
          6
        );
      }
      const z = sign * 0.33;
      frame.line(
        "#6c492f",
        [
          [-0.29, y, z],
          [-0.16, y + 0.012, z],
          [-0.06, y + 0.004, z],
          [0.12, y + 0.017, z],
        ],
        0.0028,
        5
      );
    }
    for (let i = 0; i < 4; i++) {
      const x = (random() - 0.5) * 0.76;
      dab(
        frame,
        moss,
        [x, 0.032, 0.329 * sign],
        [0.038 + random() * 0.05, 0.018, 0.017]
      );
    }
  }
  // A dark narrow apron tucks under the boards where the ground falls away.
  frame.box("#573f2f", [0.035, -0.048, 0], [0.95, 0.11, 0.605]);
  // Bent hazel, tied crossbars and a climbing rose along the back edge.
  for (const side of [-1, 1]) {
    const x = 0.08 + 0.371 * side;
    frame.rod(
      oak,
      [x, 0.1, -0.34],
      [x - 0.022 * side, 0.66, -0.35],
      0.022,
      0.014,
      7
    );
    for (const y of [0.36, 0.53])
      frame.rod(
        "#cfad79",
        [x - 0.012 * side, y - 0.015, -0.34],
        [x - 0.012 * side, y + 0.014, -0.34],
        0.026,
        0.024,
        7
      );
  }
  for (const y of [0.36, 0.53]) {
    frame.line(
      "#a4784f",
      [
        [-0.33, y - 0.014, -0.326],
        [0.06, y + 0.009, -0.324],
        [0.5, y, -0.328],
      ],
      0.012,
      6
    );
  }
  const arch: Point[] = [
    [-0.28, 0.54, -0.35],
    [-0.22, 0.74, -0.35],
    [0.074, 0.82, -0.32],
    [0.36, 0.745, -0.33],
    [0.43, 0.54, -0.35],
  ];
  frame.line(oak, arch, 0.015, 13);
  for (let i = 0; i < 3; i++) {
    const x = -0.15 + i * 0.219;
    frame.rod(
      "#95704d",
      [x, 0.13, -0.33],
      [x + 0.028, 0.78, -0.33],
      0.009,
      0.007,
      6
    );
  }
  const vine: Point[] = [];
  for (let i = 0; i <= 21; i++) {
    const a = (Math.PI * i) / 21;
    const at: Point = [
      0.08 + 0.37 * Math.cos(a),
      0.33 + 0.49 * Math.sin(a) + 0.02 * Math.sin(8 * a),
      -0.31 + 0.03 * Math.cos(9 * a),
    ];
    vine.push(at);
    leaf(frame, at, i * 2.34, 0.07 + random() * 0.052, greens[i % 4]!);
    if (i % 4 === 1) {
      for (let k = 0; k < 5; k++) {
        const t = (tau * k) / 5;
        dab(
          frame,
          k % 2 ? "#d9867b" : "#f0b0a1",
          [
            at[0] + 0.023 * Math.cos(t),
            at[1] + 0.023 * Math.sin(t),
            at[2] + 0.027,
          ],
          [0.018, 0.018, 0.012]
        );
      }
      dab(
        frame,
        "#d59b46",
        [at[0], at[1], at[2] + 0.039],
        [0.013, 0.013, 0.011]
      );
    }
  }
  frame.line("#526d38", vine, 0.007, 22);
  // Raised furrows are part of the same wettable surface.
  soil.add(
    sheet(14, 9, (s, t) => [
      (s - 0.5) * 0.897 + 0.035,
      0.007 * Math.sin(13 * s + t) +
        0.009 * Math.sin(19 * t) +
        0.004 * Math.cos(44 * s),
      0.574 * (0.5 - t),
    ]),
    "#8a6046"
  );
  for (let i = 0; i < 14; i++)
    dab(
      soil,
      i % 2 ? "#73503b" : "#b18a62",
      [-0.37 + 0.81 * random(), 0.006, random() * 0.48 - 0.24],
      [0.018, 0.009, 0.013]
    );
  for (let i = 0; i < 3; i++) {
    const x = -0.235 + 0.268 * i,
      z = -0.083 + 0.035 * Math.sin(i * 4),
      h = 0.28 + random() * 0.12;
    crop.line(
      "#506233",
      [
        [x, 0, z],
        [x - 0.03, h * 0.61, z],
        [x + 0.014, h, z - 0.036],
      ],
      0.011,
      5
    );
    for (let n = 0; n < 7; n++)
      leaf(
        crop,
        [x - 0.014, 0.056 + n * h * 0.135, z],
        n * 2.36 + i,
        0.095 + 0.06 * random(),
        greens[(n + i) % 4]!
      );
    for (let j = 0; j < 3; j++) {
      const y = 0.102 + 0.065 * j + 0.021 * Math.sin(i * 13 + j * 2);
      const at: Point = [x + (j % 2 ? 0.061 : -0.056), y, z + 0.064];
      crop.rod(
        "#486139",
        [x - 0.018, y + 0.074, z],
        [at[0], y + 0.046, at[2]],
        0.007,
        0.004,
        5
      );
      crop.oval(
        ["#be4930", "#d66739", "#e19949"][(i + j) % 3]!,
        at,
        [0.047 + 0.011 * random(), 0.048, 0.051],
        undefined,
        8
      );
      for (let k = 0; k < 3; k++)
        leaf(crop, [at[0], y + 0.048, at[2]], (tau * k) / 3, 0.033, "#546538");
    }
  }
  for (let i = 0; i < 5; i++) {
    const at: Point = [
      -0.275 + 0.158 * i,
      0.014,
      0.162 + 0.025 * Math.sin(i * 9),
    ];
    for (let k = 0; k < 8; k++)
      leaf(crop, at, k * 2.4, 0.072 + random() * 0.049, greens[(i + k) % 4]!);
  }
  return {
    garden: frame.finish(),
    gardenCrop: crop.finish(),
    gardenSoil: soil.finish(),
  };
}

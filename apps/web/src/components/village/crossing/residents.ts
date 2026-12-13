import { Paint, cream, ink, type Point } from "./paint";
import * as T from "three";

const fur = "#c68d58";
const mouseFur = "#a57c60";
const gold = "#e1ad59";

function coat(rabbit: boolean) {
  const p = new Paint();
  const wool = rabbit ? "#bc4932" : "#486d91";
  const trim = rabbit ? "#852f28" : "#304661";
  const skin = rabbit ? fur : mouseFur;
  p.rod(wool, [0, 0.15, 0], [0, 0.49, 0], 0.178, 0.104, 22);
  p.rod(trim, [0, 0.148, 0], [0, 0.164, 0], 0.179, 0.177, 22);
  p.rod(cream, [0, 0.165, 0], [0, 0.169, 0], 0.177, 0.176, 22);
  p.oval(wool, [0, 0.456, 0], [0.117, 0.07, 0.11]);
  p.oval(
    rabbit ? cream : "#f3b2a1",
    [0, 0.227, -0.167],
    rabbit ? [0.076, 0.076, 0.076] : [0.02, 0.018, 0.018]
  );
  if (!rabbit)
    p.line(
      "#d68e88",
      [
        [0, 0.22, -0.15],
        [0, 0.1, -0.29],
        [-0.06, 0.06, -0.51],
        [0.03, 0.125, -0.65],
      ],
      0.012
    );
  p.line(
    trim,
    [
      [0, 0.473, 0.11],
      [0.016, 0.32, 0.139],
      [0.009, 0.151, 0.178],
    ],
    0.007
  );
  for (let i = 0; i < 3; i++)
    p.oval(
      gold,
      [0.022, 0.39 - i * 0.08, 0.13 + i * 0.018],
      [0.014, 0.014, 0.008]
    );
  for (const d of [-1, 1]) {
    p.line(
      trim,
      [
        [d * 0.07, 0.29, 0.132],
        [d * 0.104, 0.226, 0.123],
        [d * 0.14, 0.27, 0.083],
      ],
      0.006
    );
    if (!rabbit || d === -1) {
      const hand: Point = rabbit
        ? [d * 0.17, 0.265, 0.076]
        : [d * 0.132, 0.356, 0.224];
      p.rod(wool, [d * 0.088, 0.461, 0], hand, 0.065, 0.049, 12);
      p.oval(skin, hand, [0.047, 0.052, 0.048]);
    }
  }
  // Knitted collar and trailing scarf.
  p.oval("#d69b44", [0, 0.488, 0], [0.143, 0.049, 0.139]);
  p.oval("#f2c869", [0, 0.505, 0], [0.144, 0.027, 0.14]);
  p.line(
    "#d69b44",
    [
      [-0.063, 0.49, -0.085],
      [-0.091, 0.395, -0.134],
      [-0.07, 0.326, -0.199],
    ],
    0.034
  );
  return p.finish();
}

function face(rabbit: boolean) {
  const p = new Paint();
  const skin = rabbit ? fur : mouseFur;
  p.oval(skin, [0, 0, 0], [0.153, 0.15, 0.155], undefined, 22);
  p.oval(
    rabbit ? "#e5b47a" : "#d3ad8e",
    [0, -0.031, 0.088],
    [0.139, 0.103, 0.119]
  );
  for (const d of [-1, 1]) {
    p.oval("#ffe5ba", [d * 0.039, -0.046, 0.165], [0.067, 0.052, 0.059]);
    p.oval("#392823", [d * 0.108, 0.019, 0.118], [0.022, 0.029, 0.023]);
    p.oval("#fffbea", [d * 0.117, 0.028, 0.134], [0.008, 0.008, 0.007]);
    p.oval("#d88d73", [d * 0.121, -0.037, 0.127], [0.016, 0.015, 0.023]);
    for (let i = 0; i < 3; i++) {
      p.line(
        "#694934",
        [
          [d * 0.069, -0.042 + i * 0.009, 0.201],
          [d * 0.143, -0.04 + i * 0.02, 0.228],
          [d * 0.211, -0.069 + i * 0.033, 0.222],
        ],
        0.0018,
        5
      );
    }
  }
  p.oval(
    rabbit ? "#703b31" : "#ac5e5a",
    [0, -0.014, 0.222],
    [0.025, 0.019, 0.019]
  );
  p.line(
    ink,
    [
      [0, -0.028, 0.222],
      [0, -0.055, 0.214],
      [0.03, -0.064, 0.219],
    ],
    0.0027
  );
  return p.finish();
}

function ear(rabbit: boolean, bent: boolean) {
  const p = new Paint();
  if (!rabbit) {
    p.oval(mouseFur, [0, 0, 0], [0.133, 0.137, 0.051]);
    p.oval("#edab98", [0, 0, 0.026], [0.105, 0.107, 0.034]);
    p.oval("#d58479", [0, -0.022, 0.044], [0.07, 0.073, 0.021]);
  } else if (bent) {
    p.oval(fur, [0, 0.097, -0.022], [0.055, 0.15, 0.042], [-0.28, 0, 0]);
    p.oval("#e99b88", [0, 0.108, 0.003], [0.036, 0.119, 0.024], [-0.28, 0, 0]);
    p.oval(fur, [0, 0.2, -0.125], [0.055, 0.045, 0.119], [-0.35, 0, 0]);
    p.oval("#e39d89", [0, 0.187, -0.138], [0.031, 0.033, 0.089], [-0.35, 0, 0]);
  } else {
    p.oval(fur, [0, 0.151, 0], [0.059, 0.2, 0.047]);
    p.oval("#f2ac94", [0, 0.155, 0.028], [0.038, 0.157, 0.025]);
    p.oval("#d98672", [0, 0.135, 0.046], [0.018, 0.104, 0.009]);
  }
  return p.finish();
}

function lamp() {
  const p = new Paint();
  p.add(
    new T.TorusGeometry(0.038, 0.005, 6, 16),
    ink,
    [0, -0.04, 0],
    [0, Math.PI / 2, 0]
  );
  p.rod(ink, [0, -0.107, 0], [0, -0.069, 0], 0.079, 0.018);
  p.rod(gold, [0, -0.116, 0], [0, -0.105, 0], 0.064, 0.071);
  p.rod("#ffda74", [0, -0.219, 0], [0, -0.115, 0], 0.053, 0.061);
  p.rod(ink, [0, -0.236, 0], [0, -0.218, 0], 0.068, 0.061);
  for (const d of [-1, 1])
    for (const s of [-1, 1]) {
      p.rod(
        ink,
        [s * 0.04, -0.22, d * 0.04],
        [s * 0.046, -0.11, d * 0.046],
        0.005
      );
    }
  return p.finish();
}

export function parcelGeometry() {
  const p = new Paint();
  p.box("#dda868", [0, 0, 0], [0.22, 0.147, 0.182], undefined, 0.018);
  p.box("#95552c", [0, 0, 0], [0.224, 0.151, 0.013]);
  p.box("#95552c", [0, 0, 0], [0.014, 0.151, 0.186]);
  for (const s of [-1, 1])
    p.line(
      "#704428",
      [
        [0, 0.079, 0],
        [0, 0.126, s * 0.061],
        [0, 0.092, s * 0.075],
        [0, 0.079, 0],
      ],
      0.005
    );
  return p.finish();
}

export function resident(rabbit: boolean, material: T.Material) {
  const root = new T.Group();
  const piece = (geometry: T.BufferGeometry, parent: T.Object3D, at: Point) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const body = piece(coat(rabbit), root, [0, 0, 0]);
  const head = piece(face(rabbit), body, [0, 0.627, 0.026]);
  const ears = [-1, 1].map((s) => {
    const m = piece(ear(rabbit, s === 1), head, [
      s * (rabbit ? 0.067 : 0.13),
      0.099,
      -0.048,
    ]);
    m.rotation.z = -s * (rabbit ? 0.19 : 0.32);
    m.rotation.y = s * 0.37;
    return m;
  });
  const feet = [-1, 1].map((s) => {
    const p = new Paint();
    p.rod(rabbit ? fur : mouseFur, [0, 0.044, 0], [0, 0.19, 0], 0.036, 0.044);
    p.oval(
      rabbit ? fur : "#765246",
      [0, 0.039, 0.034],
      [0.051, 0.041, rabbit ? 0.105 : 0.082]
    );
    p.oval("#684029", [0, 0.017, 0.034], [0.05, 0.015, rabbit ? 0.105 : 0.082]);
    return piece(p.finish(), root, [s * 0.076, 0, 0]);
  });

  let sleeve: T.Mesh | null = null;
  if (rabbit) {
    const arm = new Paint();
    arm.rod("#bd4834", [0, 0, 0], [0.031, 0, 0.235], 0.063, 0.045);
    arm.rod("#803227", [0.031, 0, 0.217], [0.031, 0, 0.233], 0.048, 0.048);
    arm.oval(fur, [0.031, 0, 0.253], [0.04, 0.041, 0.048]);
    sleeve = piece(arm.finish(), body, [0.108, 0.444, 0.019]);
  }
  const lantern = sleeve ? piece(lamp(), sleeve, [0.036, -0.002, 0.281]) : null;
  const parcel = rabbit
    ? null
    : piece(parcelGeometry(), body, [0, 0.36, 0.228]);
  if (lantern) {
    const light = new T.PointLight("#ffb641", 0.52, 1.55, 1.7);
    light.position.y = -0.167;
    lantern.add(light);
    const glass = new T.Mesh(
      new T.CylinderGeometry(0.062, 0.055, 0.102, 12),
      new T.MeshBasicMaterial({ color: "#fff4ad" })
    );
    glass.position.y = -0.166;
    lantern.add(glass);
  }
  const scale = rabbit ? 1 : 0.68;
  root.scale.setScalar(scale);
  function pose(
    time: number,
    distance: number,
    moving: boolean,
    dip: number,
    reduced: boolean,
    slope: number
  ) {
    const stepLength = rabbit ? 0.225 : 0.153;
    const stride = (distance / stepLength) * Math.PI;
    const breathe = reduced ? 0 : Math.sin(time * 2.4 + (rabbit ? 0 : 1.8));
    const weight = reduced || !moving ? 0 : 1;
    feet.forEach((foot, i) => {
      const phase = stride + i * Math.PI;
      // The planted foot travels backward at the same speed as the root.
      const phase01 = T.MathUtils.euclideanModulo(phase, 2 * Math.PI) / Math.PI;
      const reach =
        phase01 < 1 ? 0.5 - phase01 : -0.5 * Math.cos((phase01 - 1) * Math.PI);
      foot.position.z = ((reach * stepLength) / scale) * weight;
      foot.position.y =
        slope * foot.position.z +
        Math.max(0, -Math.sin(phase)) * 0.071 * weight;
      foot.rotation.x =
        -Math.atan(slope) + Math.min(0, Math.sin(phase)) * 0.21 * weight;
    });
    body.position.y =
      0.004 * breathe + Math.abs(Math.sin(stride)) * 0.016 * weight;
    body.rotation.x = (rabbit ? 0.088 : 0) * dip + 0.037 * weight;
    head.rotation.x = (rabbit ? 0.22 : -0.24) * dip + 0.035 * breathe;
    ears.forEach(
      (m, i) =>
        (m.rotation.x =
          -0.16 -
          0.08 * i +
          0.046 * breathe +
          Math.cos(stride - i * 0.6) * 0.082 * weight)
    );
    if (sleeve && lantern) {
      sleeve.rotation.x = -0.36 + 0.42 * dip;
      lantern.rotation.x =
        -sleeve.rotation.x -
        body.rotation.x +
        Math.sin(stride - 0.5) * 0.13 * weight;
    }
  }
  return { root, pose, parcel, lantern };
}

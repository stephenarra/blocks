import * as T from "three";
import {
  LEAF_A,
  OAK,
  OAK_LIGHT,
  PLASTER,
  STONE_A,
  STONE_B,
  STONE_C,
  TILE_PALETTE,
  addArchedDoor,
  addWindow,
} from "./buildingParts";
import { Paint, seeded, sheet, tau, type Point } from "./crossing/paint";

// Keep the spinning rails forward of the door and its projecting lintel.
export const millHub: Point = [0, 1.32, 0.64];

const CAP = "#d49074";
const CAP_SHADE = "#c88166";
const CAP_WASH = "#dca084";
const SOFFIT = "#6c523e";
const JOINT = "#5c4032";
const IRON = "#3e3832";
const FLOUR = "#efe6d2";
const CANVAS = "#f5eedf";
const OLD_CLOTH = "#e6d5c2";
const PATCH = "#f7f1e4";
const STITCH = "#4a342c";
const SACK = "#b08960";

function towerRadius(y: number) {
  const t = Math.min(1, Math.max(0, (y - 0.04) / 1.4));
  return 0.48 + (0.32 - 0.48) * t;
}

function wallPoint(a: number, y: number, lift = 0): Point {
  const r = towerRadius(y) + lift;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

function onWall(a: number, y: number, lx: number, ly: number, lz: number): Point {
  const [x, , z] = wallPoint(a, y + ly, 0.025 + lz);
  return [x - lx * Math.sin(a), y + ly, z + lx * Math.cos(a)];
}

function angleDiff(a: number, b: number) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function capPoint(u: number, v: number, lift = 0, swell = 0): Point {
  const a = u * tau;
  // Expressive ogee / storybook onion-curved windmill cap with generous eaves
  const ogee = Math.sin(v * Math.PI) * 0.065 * (1 - v * 0.45);
  const r = (0.47 + swell + ogee) * Math.pow(1 - v, 0.88);
  const y = 1.38 + v * 0.58 + 0.03 * Math.sin(v * Math.PI) + lift;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

function dab(p: Paint, tint: string, at: Point, size: Point) {
  p.add(new T.IcosahedronGeometry(1, 0).scale(...size), tint, at);
}

/**
 * Storybook hill windmill.
 * Same tower, axle, door, terrace and stepping-stone footprint as the
 * painted kit. The cap is a shell, the timbers are pegged and tapered,
 * and flour has spilled from the sack hatch onto the step.
 * Sails are a separate mesh, pivoted at the axle end.
 */
export function buildWindmill(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(821);

  p.rod(PLASTER, [0, 0.04, 0], [0, 1.44, 0], 0.48, 0.32, 18);

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * tau;
    const h = 0.09 + (i % 3) * 0.025;
    const footing = i % 5 === 0
      ? TILE_PALETTE[i % TILE_PALETTE.length]!
      : i % 3 === 0
        ? STONE_B
        : i % 2 === 0
          ? STONE_A
          : STONE_C;
    p.box(
      footing,
      [Math.cos(a) * 0.47, h * 0.5, Math.sin(a) * 0.47],
      [0.18, h, 0.1],
      [(random() - 0.5) * 0.08, -a + Math.PI / 2, (random() - 0.5) * 0.05],
      0.02
    );
  }

  p.add(sheet(16, 5, (u, v) => capPoint(u, v)), CAP);
  p.add(
    sheet(14, 2, (u, t) => capPoint(u, t * 0.34, -0.046)),
    SOFFIT
  );
  p.add(
    sheet(16, 1, (u, t) => {
      const [x, y, z] = capPoint(u, 0, -t * 0.046);
      const s = 1 - t * 0.015;
      return [x * s, y, z * s];
    }),
    CAP_SHADE
  );
  for (const [v0, tint] of [
    [0.2, CAP_SHADE],
    [0.55, CAP_WASH],
  ] as Array<[number, string]>) {
    p.add(
      sheet(14, 1, (u, t) => capPoint(u, v0 + t * 0.1, 0.008, 0.012)),
      tint
    );
  }
  p.oval("#c79348", [0, 1.98, 0], [0.055, 0.075, 0.055], undefined, 6);

  // Iconic rear timber tailpole & spoked turning wheel (unmistakable windmill silhouette from Plan view, strictly -Z)
  p.rod(OAK, [0, 1.46, -0.34], [0, 0.34, -1.08], 0.036, 0.028, 5);
  p.rod(OAK_LIGHT, [-0.18, 1.36, -0.3], [0, 0.72, -0.82], 0.022, 0.018, 4);
  p.rod(OAK_LIGHT, [0.18, 1.36, -0.3], [0, 0.72, -0.82], 0.022, 0.018, 4);
  // Spoked fantail turning wheel at the tailpole foot
  const wx = 0, wy = 0.34, wz = -1.1;
  const wr = 0.16;
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * tau;
    const a1 = ((i + 1) / 6) * tau;
    p.rod(
      OAK_LIGHT,
      [wx + Math.cos(a0) * wr, wy + Math.sin(a0) * wr, wz],
      [wx + Math.cos(a1) * wr, wy + Math.sin(a1) * wr, wz],
      0.015,
      0.015,
      4
    );
    if (i % 2 === 0) {
      p.rod(OAK, [wx, wy, wz], [wx + Math.cos(a0) * wr, wy + Math.sin(a0) * wr, wz], 0.011, 0.01, 4);
    }
  }
  p.oval(IRON, [wx, wy, wz], [0.034, 0.034, 0.038], undefined, 5);

  // Wrap-around timber miller's gallery along the rear & flanks (stays strictly clear of front sails)
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.9 + (i / 4) * Math.PI * 0.8;
    const gx = Math.cos(a) * 0.54;
    const gz = Math.sin(a) * 0.54;
    p.box(OAK_LIGHT, [gx, 0.82, gz], [0.3, 0.036, 0.18], [0, Math.PI / 2 - a, 0]);
    p.rod(OAK, wallPoint(a, 0.62, 0.01), [Math.cos(a) * 0.58, 0.81, Math.sin(a) * 0.58], 0.02, 0.016, 4);
    p.rod(OAK, [Math.cos(a) * 0.6, 0.82, Math.sin(a) * 0.6], [Math.cos(a) * 0.6, 1.02, Math.sin(a) * 0.6], 0.017, 0.015, 4);
    if (i < 4) {
      const aNext = -Math.PI * 0.9 + ((i + 1) / 4) * Math.PI * 0.8;
      p.rod(
        OAK_LIGHT,
        [Math.cos(a) * 0.6, 1.0, Math.sin(a) * 0.6],
        [Math.cos(aNext) * 0.6, 1.0, Math.sin(aNext) * 0.6],
        0.015,
        0.015,
        4
      );
    }
  }

  const posts = [Math.PI / 2 - 1.2, Math.PI / 2 + 1.2, Math.PI / 2 - 2.25, Math.PI / 2 + 2.25];
  posts.forEach((a, i) => {
    const foot = wallPoint(a, 0.05, 0.02);
    const head = wallPoint(a, 1.3, 0.025);
    p.rod(i % 2 === 0 ? OAK : "#8d684c", foot, head, 0.038, 0.022, 6);
    p.box(
      "#6a5040",
      [foot[0], 0.06, foot[2]],
      [0.07, 0.09, 0.055],
      [0, Math.PI / 2 - a, 0]
    );
    const peg = wallPoint(a, 1.34, 0.04);
    p.box(JOINT, peg, [0.046, 0.04, 0.05], [0.15, Math.PI / 2 - a, 0.35]);
  });
  // One long check in the sunlit post.
  {
    const a = posts[0]!;
    p.rod("#5c4336", wallPoint(a, 0.22, 0.05), wallPoint(a, 0.78, 0.055), 0.007, 0.005, 4);
  }

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * tau + 0.15;
    if (Math.abs(angleDiff(a, Math.PI / 2)) < 0.42) continue;
    const at = wallPoint(a, 1.35, 0.04);
    p.box(i % 2 === 0 ? OAK : OAK_LIGHT, at, [0.2, 0.046, 0.055], [0, Math.PI / 2 - a, 0]);
    const joint = wallPoint(a + tau / 16, 1.35, 0.055);
    p.box(JOINT, joint, [0.032, 0.036, 0.04], [0, Math.PI / 2 - a, 0]);
  }

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * tau + 0.35;
    if (Math.abs(angleDiff(a, Math.PI / 2)) < 0.5) continue;
    const inner = wallPoint(a, 1.34, 0.01);
    p.rod(
      OAK,
      inner,
      [Math.cos(a) * 0.45, 1.3, Math.sin(a) * 0.45],
      0.02,
      0.012,
      5
    );
  }

  p.rod(OAK, [0, 1.32, 0.28], millHub, 0.07, 0.058, 10);
  p.box(OAK, [0, 1.32, 0.37], [0.16, 0.1, 0.09]);
  p.rod(IRON, [0, 1.32, 0.42], [0, 1.32, 0.455], 0.078, 0.078, 8);

  addArchedDoor(p, 0.45, 0);
  p.rod(OAK, [-0.3, 0.03, 0.51], [-0.3, 0.74, 0.51], 0.03, 0.022, 5);
  p.rod(OAK, [0.3, 0.03, 0.51], [0.3, 0.74, 0.5], 0.032, 0.02, 5);
  p.box(OAK_LIGHT, [0, 0.78, 0.52], [0.66, 0.05, 0.06]);
  p.rod(OAK, [0.3, 0.7, 0.51], [0.1, 1.26, 0.42], 0.02, 0.014, 5);
  p.box(JOINT, [0.11, 1.24, 0.43], [0.05, 0.04, 0.04], [0.4, 0.3, 0.5]);

  addWindow(p, [0, 0.92, 0.37], 0, 0.16, 0.18);

  const hatchA = Math.PI / 2 - 0.8;
  const hatchY = 1.06;
  const hatchRot: Point = [0, Math.PI / 2 - hatchA, 0];
  p.box(OAK, onWall(hatchA, hatchY, -0.085, 0, 0), [0.028, 0.18, 0.036], hatchRot);
  p.box(OAK, onWall(hatchA, hatchY, 0.085, 0, 0), [0.028, 0.18, 0.036], hatchRot);
  p.box(OAK, onWall(hatchA, hatchY, 0, 0.09, 0), [0.2, 0.028, 0.036], hatchRot);
  p.box(OAK_LIGHT, onWall(hatchA, hatchY, 0, -0.09, 0.01), [0.2, 0.032, 0.048], hatchRot);
  p.box("#8d6848", onWall(hatchA, hatchY, -0.03, 0.012, 0.02), [0.048, 0.13, 0.018], hatchRot);
  p.box(OAK_LIGHT, onWall(hatchA, hatchY, 0.03, 0.012, 0.02), [0.048, 0.13, 0.018], hatchRot);

  const sill = onWall(hatchA, hatchY, 0.02, -0.1, 0.05);
  const mouth: Point = [sill[0] + 0.05, sill[1] - 0.2, sill[2] + 0.14];
  p.rod(OAK, sill, mouth, 0.04, 0.026, 5);
  dab(p, FLOUR, [sill[0], sill[1] + 0.02, sill[2]], [0.04, 0.012, 0.025]);
  dab(p, FLOUR, [mouth[0] + 0.02, 0.045, mouth[2] + 0.04], [0.07, 0.032, 0.055]);
  dab(p, FLOUR, [0.08, 0.095, 0.58], [0.11, 0.02, 0.07]);
  dab(p, FLOUR, [0.16, 0.055, 0.7], [0.05, 0.016, 0.04]);

  p.rod(SACK, [-0.4, 0.09, 0.46], [-0.31, 0.22, 0.58], 0.068, 0.042, 6);
  p.rod("#7a5a3c", [-0.318, 0.2, 0.56], [-0.29, 0.25, 0.6], 0.02, 0.014, 5);
  dab(p, FLOUR, [-0.34, 0.15, 0.52], [0.03, 0.016, 0.026]);

  const moss = wallPoint(-Math.PI / 2, 0.07, 0.05);
  dab(p, LEAF_A, moss, [0.05, 0.025, 0.04]);

  const wallR = 0.88;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * tau;
    if (Math.abs(a - Math.PI / 2) < 0.38) continue;
    p.box(
      i % 2 === 0 ? STONE_C : STONE_A,
      [Math.cos(a) * wallR, 0.09, Math.sin(a) * wallR],
      [0.24, 0.18 + (i % 3) * 0.02, 0.14],
      [0, -a + Math.PI / 2, 0],
      0.024
    );
  }
  for (let s = 0; s < 3; s++) {
    p.box(
      STONE_C,
      [s % 2 === 0 ? -0.04 : 0.05, 0.02, 0.72 + s * 0.24],
      [0.34, 0.05, 0.18],
      undefined,
      0.016
    );
  }

  return p.finish();
}

/**
 * Four canvas sails on a wooden lattice. Centered at the origin so the
 * mesh can spin on Z around the axle. One sail is patched and dog-eared.
 */
export function buildMillSails(): T.BufferGeometry {
  const p = new Paint();
  p.oval(OAK, [0, 0, 0], [0.095, 0.095, 0.072], undefined, 8);
  p.oval("#c79348", [0, 0, 0.052], [0.055, 0.055, 0.026], undefined, 6);

  for (let arm = 0; arm < 4; arm++) {
    const a = (arm * Math.PI) / 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const rot = (x: number, y: number, z: number): Point => [
      x * cos - y * sin,
      x * sin + y * cos,
      z,
    ];
    const mended = arm === 2;
    p.rod(mended ? "#7d6248" : OAK, rot(0.06, 0, 0), rot(1.03, 0, 0), 0.028, 0.02, 5);
    p.rod(
      OAK_LIGHT,
      rot(0.22, 0.27, 0.01),
      rot(mended ? 0.8 : 0.99, 0.27, 0.01),
      0.015,
      0.014,
      4
    );
    p.rod(OAK_LIGHT, rot(0.22, -0.04, 0.01), rot(0.99, -0.04, 0.01), 0.015, 0.014, 4);

    for (let k = 0; k < 5; k++) {
      const r = 0.24 + k * 0.175;
      const spliced = mended && k === 2;
      p.rod(
        spliced ? "#b9976c" : OAK_LIGHT,
        rot(r, -0.04, 0.01),
        rot(r, 0.27, 0.01),
        spliced ? 0.017 : 0.014,
        spliced ? 0.016 : 0.014,
        4
      );
      if (spliced) p.box(JOINT, rot(r, 0.06, 0.022), [0.024, 0.044, 0.016], [0, 0, a]);
    }

    p.add(
      sheet(7, 4, (u, v) => {
        let x = 0.25 + u * 0.72;
        let y = -0.02 + v * 0.28;
        let z = 0.018 + Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * 0.032;
        if (mended && u > 0.68 && v > 0.55) {
          const fold = ((u - 0.68) / 0.32) * ((v - 0.55) / 0.45);
          x -= fold * 0.07;
          y -= fold * 0.048;
          z += fold * 0.01;
        }
        return rot(x, y, Math.min(z, 0.06));
      }),
      mended ? OLD_CLOTH : CANVAS
    );
    p.rod(
      OAK_LIGHT,
      rot(0.28, 0.25, 0.022),
      rot(mended ? 0.76 : 0.93, 0.25, 0.03),
      0.008,
      0.005,
      4
    );

    if (!mended) continue;

    p.add(
      sheet(4, 3, (u, v) =>
        rot(
          0.42 + u * 0.32,
          0.03 + v * 0.11,
          0.042 + Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * 0.008
        )
      ),
      PATCH
    );
    const stitches: Array<[number, number, number, number]> = [
      [0.42, 0.06, 0, 0.03],
      [0.42, 0.11, 0, 0.03],
      [0.74, 0.05, 0, 0.03],
      [0.74, 0.11, 0, 0.03],
      [0.52, 0.03, 0.032, 0],
      [0.64, 0.14, 0.032, 0],
    ];
    for (const [x, y, dx, dy] of stitches) {
      p.rod(STITCH, rot(x, y, 0.048), rot(x + dx, y + dy, 0.052), 0.0055, 0.0055, 4);
    }
  }

  return p.finish();
}

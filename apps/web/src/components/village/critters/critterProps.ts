import type * as T from "three";
import { Paint, tau, type Point } from "../crossing/paint";
import type { CritterPropGeometries } from "./types";

// The rigs and the painted wood share these contact points.
export const BARROW_RADIUS = 0.16;
export const barrowGrip = (side: number): Point => [side * 0.17, 0.447, -0.225];
export const STAFF_GRIP: Point = [0.004, 0, 0.014];
export const BASKET_RADIUS = 0.142;

const OAK = "#8d6a4d";
const OAK_LIGHT = "#b38c67";
const OAK_DARK = "#624632";
const WICKER_A = "#c89c63";
const WICKER_B = "#ad7e4a";
const WICKER_RIM = "#6f4931";
const BREAD_CRUST = "#d79850";
const BREAD_SCORE = "#f0cb8b";
const WHEAT = "#dfb962";
const BERRY = "#c44b42";
const APPLE_GREEN = "#9db052";
const BRASS = "#c79a4c";
const BRASS_DARK = "#7d5b2b";
const LANTERN_GLOW = "#ffe596";
const LEATHER = "#7d5539";
const LEATHER_DARK = "#593b27";
const BUCKLE = "#e0be72";
const COPPER = "#c77850";
const COPPER_DARK = "#8c4e32";

/** Wicker basket overflowing with warm crusty bread loaves, apples & red berries. */
function buildBasketGeometry(): T.BufferGeometry {
  const p = new Paint();
  p.rod(WICKER_RIM, [0, -0.09, 0], [0, 0.015, 0], 0.095, 0.138, 10);
  for (let i = 0; i < 4; i++) {
    const y = -0.074 + i * 0.027;
    const r = 0.104 + 0.011 * i;
    p.rod(i % 2 ? WICKER_B : WICKER_A, [0, y, 0], [0, y + 0.012, 0], r, r + 0.004, 10);
  }
  p.rod(WICKER_RIM, [0, 0.014, 0], [0, 0.028, 0], 0.145, BASKET_RADIUS, 10);

  // Two crusty hearth loaves + bright garden carrots with leafy tops (residents.png)
  p.oval(BREAD_CRUST, [0.048, 0.068, -0.01], [0.036, 0.072, 0.034], [0.18, 0.12, -0.34], 9);
  p.oval(BREAD_SCORE, [0.056, 0.082, 0.012], [0.016, 0.012, 0.008], [0, 0, -0.35], 5);
  // Three bright orange carrots poking out with feathery green tops
  for (const [cx, cz, tiltZ, tiltX] of [
    [-0.042, 0.028, 0.28, 0.14],
    [-0.006, 0.044, 0.1, 0.26],
    [-0.064, -0.015, 0.42, -0.1],
  ] as Array<[number, number, number, number]>) {
    p.rod("#dc7838", [cx, 0.018, cz], [cx - tiltZ * 0.08, 0.082, cz + tiltX * 0.08], 0.016, 0.025, 6);
    p.rod("#648848", [cx - tiltZ * 0.08, 0.08, cz + tiltX * 0.08], [cx - tiltZ * 0.14, 0.135, cz + tiltX * 0.14], 0.008, 0.003, 4);
    p.rod("#7ca058", [cx - tiltZ * 0.08, 0.08, cz + tiltX * 0.08], [cx - tiltZ * 0.12 + 0.02, 0.128, cz + tiltX * 0.12 - 0.016], 0.007, 0.003, 4);
  }
  p.oval(APPLE_GREEN, [0.012, 0.036, -0.045], [0.034, 0.03, 0.034], undefined, 7);
  for (const spot of [
    [-0.01, 0.045, 0.01],
    [0.016, 0.042, 0.042],
  ] as Point[]) {
    p.oval(BERRY, spot, [0.018, 0.018, 0.018], undefined, 5);
  }

  // Woven arched handle
  p.line(
    WICKER_RIM,
    [
      [-0.105, 0.015, 0],
      [-0.075, 0.115, 0],
      [0.075, 0.115, 0],
      [0.105, 0.015, 0],
    ],
    0.008,
    7
  );
  return p.finish();
}

/** Banded oak produce crate for market stall handoffs. */
function buildProduceCrateGeometry(): T.BufferGeometry {
  const p = new Paint();
  p.box(OAK_LIGHT, [0, -0.03, 0], [0.21, 0.105, 0.155], undefined, 0.008);
  for (const y of [-0.065, -0.004]) {
    p.box(OAK_DARK, [0, y, 0.077], [0.216, 0.014, 0.012]);
    p.box(OAK_DARK, [0, y, -0.077], [0.216, 0.014, 0.012]);
    p.box(OAK, [0.104, y, 0], [0.012, 0.014, 0.156]);
    p.box(OAK, [-0.104, y, 0], [0.012, 0.014, 0.156]);
  }
  const produce: Array<[string, Point]> = [
    [BERRY, [-0.055, 0.032, 0.02]],
    [BREAD_CRUST, [0.042, 0.036, -0.018]],
    [APPLE_GREEN, [-0.005, 0.046, 0.035]],
    ["#e6a84c", [-0.025, 0.028, -0.04]],
    [BERRY, [0.055, 0.025, 0.032]],
  ];
  for (const [col, at] of produce) {
    p.oval(col, at, [0.032, 0.028, 0.032], undefined, 6);
  }
  return p.finish();
}

/** Wooden harvest wheelbarrow loaded with wheat sheaves & warm bread loaves (Vignette #2). */
function buildWheelbarrowBedGeometry(): T.BufferGeometry {
  const p = new Paint();
  // Twin handles reaching back toward the critter's paws
  for (const s of [-1, 1]) {
    p.line(OAK, [
      [s * 0.17, 0.45, -0.26],
      barrowGrip(s),
      [s * 0.17, 0.44, -0.16],
      [s * 0.115, 0.21, -0.02],
      [s * 0.095, BARROW_RADIUS, 0.42],
    ], 0.016, 12);
    p.rod(OAK_DARK, [s * 0.17, 0.45, -0.26], [s * 0.17, 0.44, -0.17], 0.019, 0.018, 7);
    // Support leg
    p.rod(OAK_DARK, [s * 0.115, 0.21, -0.02], [s * 0.115, 0.03, -0.04], 0.013, 0.011, 5);
  }
  p.rod(OAK_DARK, [-0.11, BARROW_RADIUS, 0.42], [0.11, BARROW_RADIUS, 0.42], 0.012, 0.012, 6);
  // Tapered wooden tray walls
  p.box(OAK_LIGHT, [0, 0.22, 0.14], [0.28, 0.026, 0.34], [0.08, 0, 0], 0.006);
  p.box(OAK, [0, 0.3, 0.31], [0.3, 0.15, 0.024], [0.28, 0, 0], 0.005);
  p.box(OAK, [0, 0.29, -0.02], [0.26, 0.13, 0.024], [-0.18, 0, 0], 0.005);
  for (const s of [-1, 1]) {
    p.box(OAK_LIGHT, [s * 0.145, 0.295, 0.14], [0.022, 0.14, 0.34], [0.08, 0, s * -0.18], 0.005);
  }
  // Golden wheat sheaves spilling out the back + crusty loaves in front
  for (let i = -2; i <= 2; i++) {
    p.rod(
      i % 2 ? WHEAT : "#cba14d",
      [i * 0.042, 0.28, 0.08],
      [i * 0.068, 0.43, -0.08],
      0.014,
      0.022,
      5
    );
  }
  p.oval(BREAD_CRUST, [0.04, 0.36, 0.2], [0.075, 0.048, 0.055], [0.1, 0.25, 0], 8);
  p.oval(BREAD_CRUST, [-0.045, 0.35, 0.19], [0.068, 0.044, 0.05], [0.12, -0.2, 0], 8);
  p.oval(BREAD_SCORE, [0.04, 0.398, 0.21], [0.042, 0.012, 0.016], [0, 0.25, 0], 5);
  return p.finish();
}

/** Spoked wooden wheelbarrow wheel centered at origin for spinning on X. */
function buildWheelbarrowWheelGeometry(): T.BufferGeometry {
  const p = new Paint();
  const r = BARROW_RADIUS - 0.015;
  const segs = 12;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * tau;
    const a1 = ((i + 1) / segs) * tau;
    p.rod(
      OAK_DARK,
      [0, Math.cos(a0) * r, Math.sin(a0) * r],
      [0, Math.cos(a1) * r, Math.sin(a1) * r],
      0.016,
      0.016,
      5
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * tau;
    p.rod(
      OAK_LIGHT,
      [0, 0, 0],
      [0, Math.cos(a) * (r - 0.01), Math.sin(a) * (r - 0.01)],
      0.008,
      0.007,
      4
    );
  }
  p.rod(OAK_DARK, [-0.032, 0, 0], [0.032, 0, 0], 0.026, 0.026, 8);
  return p.finish();
}

/** Turned wooden carpenter mallet held by Rabbits (Turnaround #1 & Vignette #1). */
function buildMalletGeometry(): T.BufferGeometry {
  const p = new Paint();
  p.rod(OAK_LIGHT, [0, -0.04, 0], [0, 0.16, 0.03], 0.013, 0.011, 6);
  p.rod(OAK, [0, 0.16, -0.025], [0, 0.175, 0.085], 0.038, 0.036, 8);
  p.rod(OAK_DARK, [0, 0.16, -0.032], [0, 0.16, -0.02], 0.036, 0.038, 8);
  p.rod(OAK_DARK, [0, 0.175, 0.08], [0, 0.177, 0.092], 0.036, 0.034, 8);
  return p.finish();
}

/** Crooked oak warden staff with hanging glowing brass storm-lantern (Turnaround #2 & Vignette #4). */
function buildLanternStaffGeometry(): T.BufferGeometry {
  const p = new Paint();
  // Gnarled shepherd's staff rising from ground to crooked hook above head
  p.line(
    OAK_DARK,
    [
      [0, -0.34, 0.01],
      [0.008, -0.08, 0.016],
      STAFF_GRIP,
      [-0.006, 0.18, 0.01],
      [0.012, 0.44, 0.028],
      [0.026, 0.56, 0.085],
      [0.02, 0.52, 0.145],
    ],
    0.019,
    12
  );
  // Hanging brass storm lantern suspended from the crook at [0.02, 0.51, 0.145]
  const lx = 0.02;
  const lz = 0.145;
  p.rod(BRASS_DARK, [lx, 0.515, lz], [lx, 0.465, lz], 0.007, 0.007, 5);
  p.rod(BRASS, [lx, 0.465, lz], [lx, 0.43, lz], 0.022, 0.056, 8);
  // Warm glowing amber lantern panes
  p.rod(LANTERN_GLOW, [lx, 0.43, lz], [lx, 0.315, lz], 0.048, 0.042, 8);
  // Brass cage bars & base
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * tau + Math.PI / 4;
    p.rod(
      BRASS_DARK,
      [lx + Math.cos(a) * 0.049, 0.43, lz + Math.sin(a) * 0.049],
      [lx + Math.cos(a) * 0.044, 0.315, lz + Math.sin(a) * 0.044],
      0.005,
      0.005,
      4
    );
  }
  p.rod(BRASS, [lx, 0.318, lz], [lx, 0.292, lz], 0.054, 0.046, 8);
  return p.finish();
}

/** Hammered copper watering can for kitchen gardens. */
function buildWateringCanGeometry(): T.BufferGeometry {
  const p = new Paint();
  p.rod(COPPER, [0, -0.075, 0], [0, 0.065, 0], 0.072, 0.062, 10);
  p.rod(COPPER_DARK, [0, 0.06, 0], [0, 0.076, 0], 0.064, 0.066, 10);
  p.rod(COPPER, [0, -0.025, 0.055], [0, 0.095, 0.22], 0.02, 0.012, 7);
  p.rod(BRASS, [0, 0.092, 0.212], [0, 0.115, 0.245], 0.015, 0.032, 8);
  p.line(
    COPPER_DARK,
    [
      [0, 0.055, -0.05],
      [0, 0.125, -0.01],
      [0, 0.06, 0.04],
    ],
    0.008,
    6
  );
  return p.finish();
}

/** Soft watercolor water stream for watering can. */
function buildWaterStreamGeometry(): T.BufferGeometry {
  const p = new Paint();
  for (const dx of [-0.014, 0, 0.014]) {
    p.line(
      "#9bc4d8",
      [
        [dx, 0, 0],
        [dx * 1.4, -0.14, 0.04],
        [dx * 1.8, -0.32, 0.07],
      ],
      0.006,
      6
    );
  }
  return p.finish();
}

/** Leather postman / courier satchel with wax-sealed cream letter peeking out (residents.png). */
function buildSatchelGeometry(): T.BufferGeometry {
  const p = new Paint();
  p.box(LEATHER, [0, 0, 0], [0.068, 0.098, 0.094], undefined, 0.014);
  // Cream parchment envelope peeking from the satchel pocket with crimson wax seal
  p.box("#f7f0df", [0.012, 0.042, 0.008], [0.022, 0.068, 0.072], [0, 0, -0.14], 0.003);
  p.oval("#b8473c", [0.025, 0.046, 0.012], [0.008, 0.013, 0.013], undefined, 5);
  p.box(LEATHER_DARK, [0.006, 0.018, 0], [0.066, 0.044, 0.096], [0, 0, -0.12], 0.01);
  p.box(BUCKLE, [0.038, 0.002, 0], [0.01, 0.02, 0.022], undefined, 0.002);
  return p.finish();
}

/** Woven reed fishing creel slung at the Otter's hip (Turnaround #4). */
function buildCreelGeometry(): T.BufferGeometry {
  const p = new Paint();
  p.box(WICKER_A, [0, 0, 0], [0.085, 0.105, 0.12], undefined, 0.022);
  for (const y of [-0.025, 0.01, 0.04]) {
    p.box(WICKER_B, [0, y, 0], [0.09, 0.012, 0.124], undefined, 0.004);
  }
  p.box(WICKER_RIM, [0, 0.056, 0], [0.09, 0.022, 0.124], undefined, 0.008);
  p.box(LEATHER_DARK, [0.044, 0.028, 0], [0.01, 0.034, 0.024]);
  return p.finish();
}

export function buildCritterPropGeometries(): CritterPropGeometries {
  return {
    basket: buildBasketGeometry(),
    crate: buildProduceCrateGeometry(),
    wheelbarrowBed: buildWheelbarrowBedGeometry(),
    wheelbarrowWheel: buildWheelbarrowWheelGeometry(),
    mallet: buildMalletGeometry(),
    lanternStaff: buildLanternStaffGeometry(),
    wateringCan: buildWateringCanGeometry(),
    waterStream: buildWaterStreamGeometry(),
    satchel: buildSatchelGeometry(),
    creel: buildCreelGeometry(),
  };
}

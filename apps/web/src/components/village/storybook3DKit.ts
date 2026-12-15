import { buildWillowBoughs, buildWeepingWillow, buildBlossomTree } from "./treeKit";
import { buildWatchtower } from "./towerKit";
import { buildBankPlants } from "./bankPlants";
import { buildWallPost, buildWallSegment, buildWallGate } from "./wallKit";
import { buildWindmill, buildMillSails } from "./millKit";
import { buildMarket } from "./marketKit";
export { marketLamp } from "./marketKit";
import {
  buildTownHall,
  buildRuinedBuildingOverlay,
  buildCollapsedBridgeOverlay,
} from "./townHallKit";
export { townHallLamp, townHallSmokeOrigin } from "./townHallKit";
import {
  PLASTER,
  PLASTER_WARM,
  STONE_A,
  STONE_C,
  OAK,
  THATCH_PALETTE,
  LEAF_A,
  LEAF_B,
  BLOSSOM_W,
  BLOSSOM_C,
  addStonePlinth,
  addWindow,
  addArchedDoor,
  addFlowerPot,
} from "./buildingParts";
import {createGardenKit} from "./gardenKit";
import * as T from "three";
import { Paint, type Point, ink, seeded, sheet, tau } from "./crossing/paint";
import { buildSculptedRockGeometry } from "./storybookRock";

export interface Storybook3DKit {
  hearth: T.BufferGeometry;
  gable: T.BufferGeometry;
  /** Hinged hero-cottage door leaf, pivoted at its left edge. */
  cottageDoor: T.BufferGeometry;
  /** Dark doorway recess revealed when the hero-cottage door swings open. */
  cottageDoorway: T.BufferGeometry;
  townHall: T.BufferGeometry;
  ruinedBuilding: T.BufferGeometry;
  collapsedBridge: T.BufferGeometry;
  market: T.BufferGeometry;
  garden: T.BufferGeometry;
  gardenCrop: T.BufferGeometry;
  gardenSoil: T.BufferGeometry;
  mill: T.BufferGeometry;
  millSails: T.BufferGeometry;
  watchtower: T.BufferGeometry;
  distantTower: T.BufferGeometry;
  wallPost: T.BufferGeometry;
  wallSegment: T.BufferGeometry;
  wallGate: T.BufferGeometry;
  willowBoughs: T.BufferGeometry;
  willowTrunk: T.BufferGeometry;
  willowCrown: T.BufferGeometry;
  appleTrunk: T.BufferGeometry;
  appleCrown: T.BufferGeometry;
  boulder: T.BufferGeometry;
  boulderB: T.BufferGeometry;
  boulderC: T.BufferGeometry;
  pebbles: readonly [T.BufferGeometry,T.BufferGeometry,T.BufferGeometry];
  reeds: readonly [T.BufferGeometry,T.BufferGeometry,T.BufferGeometry];
  daisies: T.BufferGeometry;
  dispose: () => void;
}

/**
 * Cozy storybook hearth cottage (like the foreground cottage in meadow-overview.png):
 * Rounded cream plaster walls, thick bowed thatched roof with arched doorway brow,
 * stone plinth, warm paned windows, chunky chimney, and potted door flowers.
 */
function buildHearthCottage(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(411);

  // Softly rounded cream-plaster body (cozy low storybook eaves)
  p.box(PLASTER, [0, 0.39, 0], [1.46, 0.78, 1.12], undefined, 0.12);
  addStonePlinth(p, 0.72, 0.55, random);

  // Bowed storybook thatched roof curving gently over front & back eaves
  const roofPt = (u: number, v: number): Point => {
    const x = (u - 0.5) * 2.02;
    const z = (v - 0.5) * 1.6;
    const rx = Math.abs(x / 1.01);
    const rz = Math.abs(z / 0.8);
    // Soft dome-like arch along X, gentle saddle along Z, cozy brow lift above front door
    const arch = 0.66 * Math.pow(Math.max(0, 1 - rx * rx * 0.92), 0.78);
    const eaveDroop = -0.15 * rz * rz;
    const doorBrow = z > 0.3 ? 0.14 * Math.exp(-x * x * 5.8) * Math.min(1, (z - 0.3) * 2.4) : 0;
    const ripple = 0.028 * Math.sin(x * 4.5 + z * 3.1);
    return [x, 0.72 + arch + eaveDroop + doorBrow + ripple, z];
  };

  // Gable end fills
  for (const side of [-1, 1]) {
    const vSide = side === 1 ? 0.84 : 0.16;
    p.add(
      sheet(16, 4, (s, t) => {
        const [x, y, z] = roofPt(s, vSide);
        return [x * 0.73, 0.72 + t * Math.max(0.02, y - 0.72), z * 0.86];
      }),
      PLASTER_WARM
    );
  }

  // Dark underside of eaves
  p.add(sheet(22, 16, (u, v) => {
    const [x, y, z] = roofPt(u, v);
    return [x, y - 0.055, z];
  }), "#6c523e");

  // Smooth continuous thatched roof base + fine organic shaggy thatch courses
  p.add(sheet(24, 18, roofPt), THATCH_PALETTE[0]!);
  const rows = 14;
  const cols = 20;
  for (let j = 0; j < rows; j++) {
    const stagger = (j % 2) * 0.5;
    for (let i = 0; i < cols; i++) {
      const col = THATCH_PALETTE[(i + j * 3 + Math.floor(random() * 2)) % THATCH_PALETTE.length]!;
      const u0 = Math.max(0, (i + stagger - 0.15) / cols);
      const u1 = Math.min(1, (i + stagger + 0.95) / cols);
      const v0 = j / rows;
      const v1 = Math.min(1, (j + 1.08) / rows);
      p.add(
        sheet(2, 1, (s, t) => {
          const [x, y, z] = roofPt(u0 + s * (u1 - u0), v0 + t * (v1 - v0));
          const thatchLift = 0.014 + t * 0.018 + Math.sin(s * Math.PI) * 0.01;
          return [x, y + thatchLift, z];
        }),
        col
      );
    }
  }

  // Curved timber bargeboards along front & back eaves
  for (const vEdge of [0.02, 0.98]) {
    const pts = Array.from({ length: 15 }, (_, k) => roofPt(k / 14, vEdge));
    p.line(OAK, pts, 0.042, 22);
  }

  // Subtle plaster stone flecks & timber lintel accents on walls
  for (let i = 0; i < 8; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    p.box(
      STONE_C,
      [(random() - 0.5) * 1.1, 0.3 + random() * 0.4, side * 0.565],
      [0.1 + random() * 0.06, 0.055, 0.02],
      undefined,
      0.008
    );
  }

  // Chunky stone-and-plaster chimney with terracotta pot peeking above the thatched ridge
  p.box(STONE_C, [0.32, 1.46, -0.1], [0.24, 0.68, 0.24], [0, 0, -0.05], 0.028);
  p.box(OAK, [0.33, 1.8, -0.1], [0.3, 0.075, 0.3], undefined, 0.02);
  p.rod("#c87d5a", [0.33, 1.82, -0.1], [0.33, 1.98, -0.1], 0.068, 0.058, 8);

  // Door, windows, flowerpots, and foundation blooms
  addArchedDoor(p, 0.56, 0);
  addWindow(p, [-0.46, 0.48, 0.56], 0, 0.25, 0.26);
  addWindow(p, [0.46, 0.48, 0.56], 0, 0.25, 0.26);
  addWindow(p, [-0.73, 0.48, 0], -Math.PI / 2, 0.26, 0.26);
  addWindow(p, [0.73, 0.48, 0], Math.PI / 2, 0.26, 0.26);
  addWindow(p, [0, 0.5, -0.56], Math.PI, 0.28, 0.26);

  addFlowerPot(p, [-0.36, 0.02, 0.68], random);
  addFlowerPot(p, [0.36, 0.02, 0.68], random);

  // Small flowering shrub tucked by the left corner + climbing blossom vine beside the porch
  for (let i = 0; i < 6; i++) {
    const a = random() * tau;
    p.oval(
      i % 2 === 0 ? LEAF_A : LEAF_B,
      [-0.76 + Math.cos(a) * 0.14, 0.16 + random() * 0.12, 0.42 + Math.sin(a) * 0.14],
      [0.13, 0.12, 0.13],
      undefined,
      7
    );
  }
  for (let i = 0; i < 7; i++) {
    p.oval(
      BLOSSOM_W,
      [-0.78 + (random() - 0.5) * 0.24, 0.26 + random() * 0.12, 0.44 + (random() - 0.5) * 0.24],
      [0.045, 0.032, 0.045],
      undefined,
      6
    );
  }
  // Climbing vine hugging the right side of the cottage doorway up to the thatch brow
  for (let v = 0; v < 7; v++) {
    const t = v / 6;
    const vx = 0.28 + Math.sin(t * 4.5) * 0.06;
    const vy = 0.14 + t * 0.62;
    p.oval(v % 2 === 0 ? LEAF_A : LEAF_B, [vx, vy, 0.58], [0.07, 0.055, 0.045], undefined, 6);
    if (v % 2 === 1) {
      p.oval(BLOSSOM_W, [vx + 0.03, vy + 0.03, 0.61], [0.038, 0.025, 0.038], undefined, 6);
    }
  }

  return p.finish();
}

/**
 * Second storybook cottage variant (companion cottage in meadow-overview.png):
 * Softly bowed rounded thatched roof, cozy cream-plaster walls with stone plinth,
 * glowing amber paned windows, stone chimney, and blooming climbing shrubs.
 */
function buildGableCottage(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(523);

  p.box(PLASTER_WARM, [0, 0.46, 0], [1.34, 0.9, 1.06], undefined, 0.12);
  addStonePlinth(p, 0.66, 0.52, random);

  // Softly bowed storybook thatched roof (cozy rounded arch, matching hearth cottage)
  const roofPt = (u: number, v: number): Point => {
    const x = (u - 0.5) * 1.82;
    const z = (v - 0.5) * 1.5;
    const rz = Math.abs(z / 0.75);
    const rx = Math.abs(x / 0.91);
    const arch = 0.72 * Math.pow(Math.max(0, 1 - rz * rz * 0.92), 0.8);
    const sway = -0.1 * rx * rx + 0.03 * Math.sin(x * 3.8 + z * 2.9);
    return [x, 0.84 + arch + sway, z];
  };

  // Gable walls on left & right ends
  for (const side of [-1, 1]) {
    const uSide = side === 1 ? 0.87 : 0.13;
    p.add(
      sheet(4, 14, (s, t) => {
        const [x, y, z] = roofPt(uSide, t);
        return [x, 0.82 + s * Math.max(0.02, y - 0.82), z * 0.72];
      }),
      PLASTER
    );
  }

  p.add(sheet(18, 16, (u, v) => {
    const [x, y, z] = roofPt(u, v);
    return [x, y - 0.048, z];
  }), "#735a46");

  // Continuous thatch base + fine organic shaggy thatch courses
  p.add(sheet(20, 16, roofPt), THATCH_PALETTE[1]!);
  const cols = 18;
  const rows = 13;
  for (let j = 0; j < rows; j++) {
    const stagger = (j % 2) * 0.5;
    for (let i = 0; i < cols; i++) {
      const col = THATCH_PALETTE[(i * 2 + j + Math.floor(random() * 2)) % THATCH_PALETTE.length]!;
      const u0 = Math.max(0, (i + stagger - 0.1) / cols);
      const u1 = Math.min(1, (i + stagger + 0.94) / cols);
      const v0 = j / rows;
      const v1 = Math.min(1, (j + 1.06) / rows);
      p.add(
        sheet(1, 1, (s, t) => {
          const [x, y, z] = roofPt(u0 + s * (u1 - u0), v0 + t * (v1 - v0));
          return [x, y + 0.014 + (j < rows / 2 ? 1 - t : t) * 0.016, z];
        }),
        col
      );
    }
  }

  // Soft curved bargeboards on both ends
  for (const uEdge of [0.02, 0.98]) {
    const pts = Array.from({ length: 13 }, (_, k) => roofPt(uEdge, k / 12));
    p.line(OAK, pts, 0.04, 18);
  }

  // Chunky stone chimney on the left ridge
  p.box(STONE_C, [-0.42, 1.48, -0.1], [0.22, 0.54, 0.22], [0, 0, 0.04], 0.025);
  p.box(OAK, [-0.43, 1.76, -0.1], [0.28, 0.07, 0.28], undefined, 0.018);

  // Side windows + upper gable windows + corner stone quoins on BOTH ends so every rotation feels rich
  addArchedDoor(p, 0.53, 0.14);
  addWindow(p, [-0.36, 0.46, 0.53], 0, 0.28, 0.28);
  for (const sx of [-1, 1]) {
    const rot = sx === 1 ? Math.PI / 2 : -Math.PI / 2;
    addWindow(p, [sx * 0.67, 0.44, 0.14], rot, 0.28, 0.26);
    addWindow(p, [sx * 0.67, 0.9, -0.02], rot, 0.21, 0.21);
    addFlowerPot(p, [sx * 0.76, 0.02, -0.24], random);
    // Corner stone quoins
    for (let i = 0; i < 6; i++) {
      p.box(
        i % 2 === 0 ? STONE_C : STONE_A,
        [sx * 0.67, 0.24 + i * 0.11, (i % 2 === 0 ? 1 : -1) * 0.46],
        [0.04, 0.068, 0.12],
        undefined,
        0.01
      );
    }
  }
  addWindow(p, [0, 0.48, -0.53], Math.PI, 0.3, 0.26);
  addFlowerPot(p, [-0.14, 0.02, 0.64], random);

  // Small flowering shrub tucked against the corner
  for (let i = 0; i < 5; i++) {
    const a = random() * tau;
    p.oval(LEAF_B, [0.72 + Math.cos(a) * 0.12, 0.16 + random() * 0.1, 0.36 + Math.sin(a) * 0.12], [0.12, 0.11, 0.12], undefined, 7);
    p.oval(BLOSSOM_W, [0.74 + Math.cos(a) * 0.14, 0.26 + random() * 0.1, 0.38 + Math.sin(a) * 0.14], [0.04, 0.03, 0.04], undefined, 6);
  }

  return p.finish();
}

/** Clustered mossy riverbank boulders (variant A: broad mossy limestone + pebbles) */
function buildBoulderVariant(variant: 0 | 1 | 2): T.BufferGeometry {
  const p = new Paint();

  if (variant === 0) {
    const main = buildSculptedRockGeometry(0.24, 0.155, 0.19, 17, { mossTop: true });
    main.rotateY(0.35);
    main.translate(0, 0.085, 0);
    p.raw(main);

    const sideA = buildSculptedRockGeometry(0.15, 0.105, 0.13, 41);
    sideA.rotateY(1.1);
    sideA.translate(0.19, 0.055, 0.08);
    p.raw(sideA);

    const sideB = buildSculptedRockGeometry(0.115, 0.082, 0.105, 73);
    sideB.rotateY(-0.6);
    sideB.translate(-0.16, 0.045, 0.11);
    p.raw(sideB);

    const pebble = buildSculptedRockGeometry(0.068, 0.042, 0.058, 99, { detail: 1 });
    pebble.translate(0.04, 0.025, 0.18);
    p.raw(pebble);
  } else if (variant === 1) {
    // Variant B: taller angular Lake District limestone outcrop + nestled river cobble
    const tall = buildSculptedRockGeometry(0.19, 0.21, 0.17, 131, { mossTop: true });
    tall.rotateY(0.85);
    tall.translate(-0.04, 0.11, -0.02);
    p.raw(tall);

    const shelf = buildSculptedRockGeometry(0.18, 0.095, 0.15, 167);
    shelf.rotateY(-0.4);
    shelf.translate(0.15, 0.05, 0.09);
    p.raw(shelf);

    const cobble = buildSculptedRockGeometry(0.085, 0.055, 0.075, 211, { detail: 1 });
    cobble.translate(-0.16, 0.032, 0.14);
    p.raw(cobble);
  } else {
    // Variant C: low flat weathered stepping stones + mossy bank pebble cluster
    const flat = buildSculptedRockGeometry(0.26, 0.11, 0.22, 251, { mossTop: true });
    flat.rotateY(-0.25);
    flat.translate(0, 0.06, 0);
    p.raw(flat);

    const partner = buildSculptedRockGeometry(0.14, 0.125, 0.13, 283);
    partner.rotateY(0.95);
    partner.translate(-0.19, 0.068, -0.06);
    p.raw(partner);

    const pebbleA = buildSculptedRockGeometry(0.082, 0.048, 0.072, 317, { detail: 1 });
    pebbleA.translate(0.21, 0.028, 0.11);
    p.raw(pebbleA);

    const pebbleB = buildSculptedRockGeometry(0.058, 0.036, 0.052, 353, { detail: 1 });
    pebbleB.translate(0.09, 0.02, 0.2);
    p.raw(pebbleB);
  }

  return p.finish();
}

/** Low-poly riverbank pebble variant (80 tris) for instancing around bank boulders. */
function buildPebbleVariant(seed: number, mossTop: boolean): T.BufferGeometry {
  const geo = buildSculptedRockGeometry(0.34, 0.22, 0.29, seed, {
    detail: 1,
    mossTop,
  });
  geo.computeBoundingBox();
  const minY = geo.boundingBox?.min.y ?? 0;
  geo.translate(0, -minY, 0);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Lush 3D meadow daisy rosette tuft (green leaf base + crisp white-and-gold daisies) */
function buildDaisies(): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(1217);
  // Soft sage leaf rosette hugging the grass
  for (let l = 0; l < 6; l++) {
    const la = (l / 6) * tau + random() * 0.3;
    p.rod(
      l % 2 === 0 ? LEAF_A : LEAF_B,
      [0, 0.015, 0],
      [Math.cos(la) * 0.2, 0.05, Math.sin(la) * 0.2],
      0.036,
      0.008,
      4
    );
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * tau + random() * 0.45;
    const r = 0.04 + random() * 0.19;
    const h = 0.11 + random() * 0.1;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    p.rod(LEAF_A, [x * 0.45, 0, z * 0.45], [x, h, z], 0.009, 0.006, 4);
    p.oval(BLOSSOM_W, [x, h + 0.012, z], [0.062, 0.018, 0.062], undefined, 6);
    p.oval("#ecc04c", [x, h + 0.024, z], [0.024, 0.016, 0.024], undefined, 5);
  }
  return p.finish();
}

function buildCottageDoorLeaf(): T.BufferGeometry {
  const p = new Paint();
  const width = 0.32;
  const height = 0.565;
  const boards = 7;
  const boardWidth = width / boards;
  const random = seeded(7403);
  for (let i = 0; i < boards; i += 1) {
    const tint = i % 2 === 0 ? "#7c9877" : "#88a181";
    const x = i * boardWidth + boardWidth / 2;
    p.box(tint, [x, 0, 0], [boardWidth - 0.004, height, 0.022], undefined, 0);
    for (let k = 0; k < 3; k += 1) {
      const grain = 0.011 + random() * 0.018;
      p.box(
        i % 2 === 0 ? "#748f6f" : "#7f9a7a",
        [x + (random() - 0.5) * 0.02, (random() - 0.5) * height * 0.72, 0.0125],
        [grain, 0.08 + random() * 0.17, 0.002]
      );
    }
  }
  // Ledges and iron strap hinges on the outer face.
  for (const y of [-height * 0.3, height * 0.3]) {
    p.box("#6d8568", [width / 2, y, 0.018], [width * 0.93, 0.046, 0.018]);
  }
  for (const y of [height * 0.23, -height * 0.23]) {
    p.box("#403934", [width * 0.24, y, 0.029], [width * 0.46, 0.023, 0.009]);
    for (const x of [0.05, 0.13, 0.21]) {
      p.box("#8c775a", [x, y, 0.035], [0.01, 0.01, 0.005]);
    }
  }
  // Escutcheon, ring pull and latch.
  p.box("#4b3a2c", [width * 0.8, -0.02, 0.024], [0.044, 0.068, 0.012]);
  p.oval("#e0b054", [width * 0.8, -0.046, 0.038], [0.02, 0.02, 0.012], undefined, 10);
  p.box("#d3a04a", [width * 0.8, 0.055, 0.028], [0.03, 0.034, 0.018]);
  return p.finish();
}

function buildCottageDoorway(): T.BufferGeometry {
  const p = new Paint();
  p.box("#231915", [0, 0, 0], [0.318, 0.566, 0.012]);
  // A slightly warmer inner floor keeps the recess from reading as a black hole.
  p.box("#3a2a20", [0, -0.245, 0.004], [0.29, 0.07, 0.008]);
  return p.finish();
}

export function createStorybook3DKit(): Storybook3DKit {
  const hearth = buildHearthCottage();
  const gable = buildGableCottage();
  const cottageDoor = buildCottageDoorLeaf();
  const cottageDoorway = buildCottageDoorway();
  const townHall = buildTownHall();
  const ruinedBuilding = buildRuinedBuildingOverlay();
  const collapsedBridge = buildCollapsedBridgeOverlay();
  const market = buildMarket();
  const {garden,gardenCrop,gardenSoil} = createGardenKit();
  const mill = buildWindmill();
  const millSails = buildMillSails();
  const watchtower = buildWatchtower();
  const distantTower = buildWatchtower(false);
  const wallPost = buildWallPost();
  const wallSegment = buildWallSegment();
  const wallGate = buildWallGate();
  const willow = buildWeepingWillow();
  const willowBoughs = buildWillowBoughs();
  const apple = buildBlossomTree();
  const boulder = buildBoulderVariant(0);
  const boulderB = buildBoulderVariant(1);
  const boulderC = buildBoulderVariant(2);
  const pebbles = [
    buildPebbleVariant(4101, true),
    buildPebbleVariant(4111, false),
    buildPebbleVariant(4127, true),
  ] as const;
  const reeds = [buildBankPlants(0),buildBankPlants(1),buildBankPlants(2)] as const;
  const daisies = buildDaisies();

  return {
    hearth,
    gable,
    cottageDoor,
    cottageDoorway,
    townHall,
    ruinedBuilding,
    collapsedBridge,
    market,
    garden, gardenCrop, gardenSoil,
    mill,
    millSails,
    watchtower,
    distantTower,
    wallPost,
    wallSegment,
    wallGate,
    willowBoughs,
    willowTrunk: willow.trunk,
    willowCrown: willow.crown,
    appleTrunk: apple.trunk,
    appleCrown: apple.crown,
    boulder,
    boulderB,
    boulderC,
    pebbles,
    reeds,
    daisies,
    dispose() {
      hearth.dispose();
      gable.dispose();
      cottageDoor.dispose();
      cottageDoorway.dispose();
      townHall.dispose();
      ruinedBuilding.dispose();
      collapsedBridge.dispose();
      market.dispose();
      garden.dispose();
      gardenCrop.dispose();
      gardenSoil.dispose();
      mill.dispose();
      millSails.dispose();
      watchtower.dispose();
      distantTower.dispose();
      wallPost.dispose();
      wallSegment.dispose();
      wallGate.dispose();
      willowBoughs.dispose();
      willow.trunk.dispose();
      willow.crown.dispose();
      apple.trunk.dispose();
      apple.crown.dispose();
      boulder.dispose();
      boulderB.dispose();
      boulderC.dispose();
      pebbles.forEach(g => g.dispose());
      reeds.forEach(g => g.dispose());
      daisies.dispose();
    },
  };
}

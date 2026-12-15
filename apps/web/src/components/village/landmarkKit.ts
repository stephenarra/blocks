import * as T from "three";
import { Paint, seeded, type Point } from "./crossing/paint";
import {
  LEAF_A,
  LEAF_B,
  OAK,
  OAK_LIGHT,
  STONE_A,
  STONE_B,
  STONE_C,
  THATCH_PALETTE,
} from "./buildingParts";
import type { VillageLandmarkKind } from "@blocks/core";

export interface LandmarkGeometryKit {
  byKind: Record<VillageLandmarkKind, T.BufferGeometry>;
  dispose: () => void;
}

function buildWaystoneGeometry(): T.BufferGeometry {
  const p = new Paint();
  const rnd = seeded(701);
  const stones = [STONE_A, STONE_B, STONE_C];

  // Stepped mossy plinth
  p.box(STONE_B, [0, 0.05, 0], [0.56, 0.1, 0.56], undefined, 0.02);
  p.box(STONE_A, [0, 0.13, 0], [0.42, 0.08, 0.42], undefined, 0.015);

  // Perimeter cobbles seated into meadow
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const r = 0.27 + rnd() * 0.04;
    p.oval(
      stones[i % stones.length]!,
      [Math.cos(a) * r, 0.035, Math.sin(a) * r],
      [0.09, 0.045, 0.08],
      [0, a, 0],
      10
    );
  }

  // Tall weathered standing monolith
  p.box(STONE_C, [0, 0.5, 0], [0.24, 0.68, 0.2], [0.02, 0.05, -0.02], 0.02);
  // Tapered keystone crown
  p.box(STONE_A, [0, 0.87, 0], [0.2, 0.14, 0.17], [0.02, 0.05, -0.02], 0.015);
  // Carved lintel hood over the lantern niche
  p.box(STONE_B, [0, 0.66, 0.09], [0.21, 0.045, 0.12], undefined, 0.01);
  // Dark recessed lantern alcove
  p.box("#5e544b", [0, 0.55, 0.095], [0.11, 0.15, 0.05]);

  // Moss cushions & ivy clusters climbing the monolith
  const mossSpots: Array<[Point, Point]> = [
    [[-0.11, 0.26, 0.08], [0.09, 0.07, 0.08]],
    [[0.1, 0.42, -0.07], [0.09, 0.08, 0.09]],
    [[-0.08, 0.72, -0.06], [0.1, 0.06, 0.08]],
    [[0.07, 0.89, 0.03], [0.09, 0.05, 0.08]],
    [[0.16, 0.14, 0.14], [0.08, 0.05, 0.08]],
  ];
  mossSpots.forEach(([pos, rad], idx) => {
    p.oval(idx % 2 === 0 ? LEAF_A : LEAF_B, pos, rad, undefined, 10);
  });

  return p.finish();
}

function buildHollowOakGeometry(): T.BufferGeometry {
  const p = new Paint();
  const rnd = seeded(733);
  const barkDark = "#5e4431";
  const barkMid = "#7c5b41";
  const barkWarm = OAK;
  const mossDeep = "#5c7344";
  const mossMid = "#798f50";
  const leafSun = "#a5b566";
  const leafTip = "#c1c982";
  const doorWood = "#a66c44";
  const doorDark = "#6e462b";

  // Mossy earth mound seating the ancient oak
  p.oval(mossDeep, [0, 0.03, 0], [0.44, 0.06, 0.42], undefined, 10);
  p.oval(mossMid, [0.06, 0.045, -0.05], [0.32, 0.05, 0.3], undefined, 8);

  // Gnarled, twisted buttress roots gripping the earth
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2 + 0.25 + (rnd() - 0.5) * 0.18;
    // Leave clear doorway approach in front (+Z)
    if (Math.sin(a) > 0.72 && Math.abs(Math.cos(a)) < 0.45) continue;
    const midR = 0.22 + rnd() * 0.04;
    const endR = 0.42 + rnd() * 0.09;
    const bend = (rnd() - 0.5) * 0.28;
    p.line(
      i % 2 === 0 ? barkDark : barkMid,
      [
        [Math.cos(a) * 0.12, 0.28 + rnd() * 0.06, Math.sin(a) * 0.12],
        [Math.cos(a + bend * 0.5) * midR, 0.13, Math.sin(a + bend * 0.5) * midR],
        [Math.cos(a + bend) * endR, 0.015, Math.sin(a + bend) * endR],
      ],
      0.055,
      6
    );
    // Moss cushion tucked in root crook
    p.oval(
      i % 2 === 0 ? mossMid : LEAF_B,
      [Math.cos(a) * (midR + 0.04), 0.09, Math.sin(a) * (midR + 0.04)],
      [0.08, 0.035, 0.07],
      [0, a, 0],
      6
    );
  }

  // Sculpted gnarled ancient trunk with bark ribs & slight organic lean
  p.rod(barkMid, [0, 0.04, 0], [0.03, 0.46, -0.02], 0.255, 0.215, 10);
  p.rod(barkWarm, [0.03, 0.42, -0.02], [-0.02, 0.84, -0.01], 0.21, 0.155, 9);
  // Subtle bark flutes wrapping trunk for sculpted silhouette
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + 0.55;
    if (Math.sin(a) > 0.6 && Math.abs(Math.cos(a)) < 0.5) continue;
    p.rod(
      i % 2 === 0 ? barkDark : barkMid,
      [Math.cos(a) * 0.17, 0.08, Math.sin(a) * 0.17],
      [Math.cos(a + 0.25) * 0.13, 0.72, Math.sin(a + 0.25) * 0.13],
      0.068,
      0.042,
      6
    );
  }

  // Five crooked spreading oak boughs supporting asymmetric canopy
  const boughs: Array<{ pts: Point[]; r: number; end: Point; spread: number }> = [
    {
      pts: [[-0.01, 0.68, -0.01], [0.22, 0.84, 0.08], [0.42, 0.96, 0.15]],
      r: 0.052,
      end: [0.42, 0.96, 0.15],
      spread: 0.27,
    },
    {
      pts: [[-0.02, 0.72, -0.01], [-0.24, 0.89, -0.08], [-0.42, 0.99, -0.14]],
      r: 0.05,
      end: [-0.42, 0.99, -0.14],
      spread: 0.28,
    },
    {
      pts: [[0, 0.76, -0.02], [0.08, 0.95, -0.22], [0.16, 1.08, -0.34]],
      r: 0.044,
      end: [0.16, 1.08, -0.34],
      spread: 0.24,
    },
    {
      pts: [[0, 0.74, 0.02], [-0.14, 0.92, 0.2], [-0.24, 1.02, 0.3]],
      r: 0.042,
      end: [-0.24, 1.02, 0.3],
      spread: 0.22,
    },
    {
      pts: [[-0.01, 0.78, -0.01], [0.02, 1.02, 0.02], [0.04, 1.18, 0.0]],
      r: 0.046,
      end: [0.04, 1.18, 0.0],
      spread: 0.3,
    },
  ];
  for (const b of boughs) {
    p.line(barkDark, b.pts, b.r, 6);
  }

  // Tiny Redwall arched door nestled in the trunk with timber frame & iron straps
  p.box(barkDark, [0, 0.22, 0.2], [0.23, 0.29, 0.06], undefined, 0.012);
  p.oval(barkDark, [0, 0.35, 0.2], [0.115, 0.08, 0.04], undefined, 9);
  p.box(doorWood, [0, 0.21, 0.226], [0.165, 0.25, 0.032], undefined, 0.008);
  p.oval(doorWood, [0, 0.33, 0.226], [0.082, 0.058, 0.024], undefined, 9);
  // Plank seams & wrought-iron strap hinges
  p.box(doorDark, [0, 0.22, 0.244], [0.012, 0.24, 0.008]);
  p.box("#4a3f38", [-0.04, 0.27, 0.245], [0.08, 0.016, 0.009]);
  p.box("#4a3f38", [-0.04, 0.14, 0.245], [0.08, 0.016, 0.009]);
  // Brass doorknob & tiny warm upper round window
  p.oval("#e3be68", [0.048, 0.205, 0.248], [0.016, 0.016, 0.014], undefined, 7);
  p.oval(barkDark, [0.02, 0.56, 0.19], [0.064, 0.068, 0.03], undefined, 8);
  p.oval("#f7dc96", [0.02, 0.56, 0.206], [0.046, 0.048, 0.016], undefined, 8);
  p.box(barkDark, [0.02, 0.56, 0.218], [0.092, 0.01, 0.008]);
  p.box(barkDark, [0.02, 0.56, 0.218], [0.01, 0.096, 0.008]);
  // Weathered stone doorstep
  p.box(STONE_B, [0, 0.035, 0.295], [0.25, 0.06, 0.14], undefined, 0.014);
  p.oval(STONE_A, [0.09, 0.024, 0.4], [0.075, 0.022, 0.055], [0, 0.25, 0], 7);

  // Painterly lacy oak foliage clusters (layered leaf-sprigs over mossy inner cores — matches treeKit silhouette)
  const leafPalette = [mossDeep, LEAF_A, mossMid, LEAF_B, leafSun, leafTip];
  for (let bi = 0; bi < boughs.length; bi += 1) {
    const b = boughs[bi]!;
    const [cx, cy, cz] = b.end;
    // Soft deep-moss inner volume tucked around the bough tip so the crown isn't hollow
    p.oval(mossDeep, [cx, cy + 0.02, cz], [b.spread * 0.52, 0.09, b.spread * 0.48], undefined, 7);
    // Frothy crossed leaf-sprigs radiating organically around each bough
    const sprigs = bi === 4 ? 28 : 20;
    for (let i = 0; i < sprigs; i += 1) {
      const a = (i / sprigs) * Math.PI * 2 + bi * 1.17 + (rnd() - 0.5) * 0.4;
      const rDist = (0.18 + Math.pow(rnd(), 0.72) * 0.92) * b.spread;
      const ly = cy + (rnd() - 0.34) * 0.28 + (bi === 4 ? 0.08 : 0);
      const lx = cx + Math.cos(a) * rDist;
      const lz = cz + Math.sin(a) * rDist;
      const heightFactor = Math.max(0, Math.min(1, (ly - 0.84) / 0.5));
      const colIdx = Math.min(
        leafPalette.length - 1,
        Math.floor(heightFactor * (leafPalette.length - 1.4) + rnd() * 1.9)
      );
      const col = leafPalette[colIdx]!;
      const len = 0.052 + rnd() * 0.044;
      const wid = 0.024 + rnd() * 0.016;
      const pitch = (rnd() - 0.45) * 1.1;
      const roll = (rnd() - 0.5) * 0.9;
      p.oval(col, [lx, ly, lz], [len, 0.011, wid], [pitch, a, roll], 5);
      // Companion angled leaf in the sprig for lacy 360° silhouette
      p.oval(
        leafPalette[Math.min(leafPalette.length - 1, colIdx + (i % 2))]!,
        [lx + Math.cos(a + 0.8) * 0.024, ly + 0.012, lz + Math.sin(a + 0.8) * 0.024],
        [len * 0.82, 0.01, wid * 0.88],
        [pitch + 0.35, a + 0.95, -roll],
        5
      );
    }
  }

  // Clustered golden-ochre shelf mushrooms & trailing moss on the trunk
  for (let i = 0; i < 4; i += 1) {
    const a = 2.0 + i * 0.62 + rnd() * 0.18;
    p.oval(
      i % 2 === 0 ? "#e6cfa4" : "#d49a6a",
      [Math.cos(a) * 0.21, 0.3 + i * 0.095, Math.sin(a) * 0.21],
      [0.062, 0.022, 0.048],
      [0, a, 0.12],
      7
    );
  }

  return p.finish();
}

function buildApiaryGeometry(): T.BufferGeometry {
  const p = new Paint();
  const rnd = seeded(761);
  const strawA = THATCH_PALETTE[0]!;
  const strawB = THATCH_PALETTE[2]!;
  const strawC = THATCH_PALETTE[4]!;

  // Low dry-stone garden plinth & timber bench
  p.box(STONE_A, [0, 0.06, 0], [0.64, 0.12, 0.36], undefined, 0.016);
  p.box(OAK_LIGHT, [0, 0.15, 0], [0.68, 0.04, 0.4], undefined, 0.008);

  // Four oak posts supporting a pitched shingle shelter roof
  for (const sx of [-0.28, 0.28]) {
    for (const sz of [-0.14, 0.14]) {
      p.rod(OAK, [sx, 0.16, sz], [sx, 0.56, sz], 0.022, 0.022, 6);
    }
  }
  // Pitched shelter roof slopes
  p.box("#b87a58", [0, 0.62, -0.1], [0.74, 0.04, 0.28], [0.36, 0, 0], 0.008);
  p.box("#c68864", [0, 0.62, 0.1], [0.74, 0.04, 0.28], [-0.36, 0, 0], 0.008);
  // Ridge beam
  p.box(OAK, [0, 0.68, 0], [0.75, 0.035, 0.05]);

  // Three woven golden-straw beehive skeps on the bench
  const skepXs = [-0.19, 0, 0.19];
  skepXs.forEach((sx, idx) => {
    const scale = idx === 1 ? 1.08 : 0.92;
    p.oval(strawC, [sx, 0.22, 0.01], [0.085 * scale, 0.055 * scale, 0.085 * scale], undefined, 10);
    p.oval(strawA, [sx, 0.29, 0.01], [0.075 * scale, 0.055 * scale, 0.075 * scale], undefined, 10);
    p.oval(strawB, [sx, 0.35, 0.01], [0.055 * scale, 0.045 * scale, 0.055 * scale], undefined, 10);
    // Tiny arched bee entrance
    p.oval("#3b281c", [sx, 0.21, 0.085 * scale], [0.022, 0.024, 0.015], undefined, 8);
  });

  // Clover & lavender tufts around the bench
  const blossomHex = ["#b89ad4", "#f4de8c", "#d8b2e2", "#e9c968"];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const rx = 0.34 + rnd() * 0.08;
    const rz = 0.24 + rnd() * 0.06;
    p.oval(LEAF_B, [Math.cos(a) * rx, 0.05, Math.sin(a) * rz], [0.06, 0.045, 0.06], undefined, 8);
    p.oval(
      blossomHex[i % blossomHex.length]!,
      [Math.cos(a) * rx, 0.09, Math.sin(a) * rz],
      [0.032, 0.032, 0.032],
      undefined,
      8
    );
  }

  return p.finish();
}

export function buildLandmarkKit(): LandmarkGeometryKit {
  const byKind: Record<VillageLandmarkKind, T.BufferGeometry> = {
    mossy_waystone: buildWaystoneGeometry(),
    hollow_oak: buildHollowOakGeometry(),
    old_apiary: buildApiaryGeometry(),
  };

  return {
    byKind,
    dispose: () => {
      for (const geo of Object.values(byKind)) {
        geo.dispose();
      }
    },
  };
}

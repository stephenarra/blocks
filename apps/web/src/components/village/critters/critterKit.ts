import type { CritterSpecies } from "@blocks/core";
import * as T from "three";
import { Paint, tau, type Point } from "../crossing/paint";
import { buildCritterPropGeometries } from "./critterProps";
import type { CritterGeometryKit, SpeciesPartGeometries } from "./types";

const EYE = "#241914";
const CATCHLIGHT = "#fff9eb";
const NOSE_DARK = "#2d211c";
const NOSE_PINK = "#d49288";
const CREAM = "#f6eedc";
const SHIRT_CREAM = "#f2e6cf";
const BELT = "#5c4030";
const BUCKLE = "#e0bc6f";
const BRASS = "#cca254";

interface RabbitPalette {
  fur: string;
  furDeep: string;
  waistcoat: string;
  waistcoatTrim: string;
  trousers: string;
  neckerchief: string;
}

const RABBIT_PALETTES: readonly RabbitPalette[] = [
  {
    fur: "#c79b72",
    furDeep: "#9f734f",
    waistcoat: "#8fa680", // Storybook sage pinafore (residents.png)
    waistcoatTrim: "#6f8762",
    trousers: "#7f9671",
    neckerchief: "#d49a52",
  },
  {
    fur: "#be926c",
    furDeep: "#986d4c",
    waistcoat: "#7498b4", // Peter Rabbit sky-blue pinafore
    waistcoatTrim: "#577a96",
    trousers: "#6789a4",
    neckerchief: "#c96f55",
  },
  {
    fur: "#cca680",
    furDeep: "#a47d5a",
    waistcoat: "#c27a66", // Warm dusty rose-terracotta pinafore
    waistcoatTrim: "#9b5d4c",
    trousers: "#ae6c59",
    neckerchief: "#7c946e",
  },
];

interface BadgerPalette {
  cloak: string;
  cloakDeep: string;
  tunic: string;
  neckerchief: string;
}

const BADGER_PALETTES: readonly BadgerPalette[] = [
  {
    cloak: "#5b6f85", // Slate-blue buttoned waistcoat (residents.png)
    cloakDeep: "#425366",
    tunic: "#f3ead6",
    neckerchief: "#839775", // Sage neckerchief
  },
  {
    cloak: "#758258", // Mossy olive Redwall waistcoat
    cloakDeep: "#586441",
    tunic: "#f2e7d2",
    neckerchief: "#c28e50",
  },
  {
    cloak: "#806652", // Warm peat-brown waistcoat
    cloakDeep: "#614c3c",
    tunic: "#f4ebd8",
    neckerchief: "#6f889e",
  },
];

interface HedgehogPalette {
  quillLight: string;
  quillDark: string;
  vest: string;
  apron: string;
  skirt: string;
  neckerchief: string;
}

const HEDGEHOG_PALETTES: readonly HedgehogPalette[] = [
  {
    quillLight: "#b89976",
    quillDark: "#644a36",
    vest: "#efe4ce", // Cream buttoned jacket (residents.png)
    apron: "#e2d4ba",
    skirt: "#9f8266",
    neckerchief: "#c4684d", // Cozy knitted terracotta scarf
  },
  {
    quillLight: "#ad8d6b",
    quillDark: "#5b4230",
    vest: "#e8d6b4", // Warm oatmeal knit cardigan
    apron: "#f4ecdb",
    skirt: "#8d7660",
    neckerchief: "#7a936e", // Moss-sage knitted scarf
  },
  {
    quillLight: "#bea07d",
    quillDark: "#6a4f3a",
    vest: "#e4d9c4", // Flaxen linen jacket
    apron: "#f3ead7",
    skirt: "#947a60",
    neckerchief: "#cf964a", // Golden ochre knitted scarf
  },
];

interface OtterPalette {
  fur: string;
  furDeep: string;
  belly: string;
  vest: string;
  vestTrim: string;
  cap: string;
  neckerchief: string;
}

const OTTER_PALETTES: readonly OtterPalette[] = [
  {
    fur: "#9c724e",
    furDeep: "#765337",
    belly: "#e6d2b6",
    vest: "#d2a858", // Patched honey-ochre overalls (residents.png)
    vestTrim: "#8797a2", // Stitched slate knee patch
    cap: "#9d7e54",
    neckerchief: "#c76c52",
  },
  {
    fur: "#926a49",
    furDeep: "#6e4d33",
    belly: "#e2ccb0",
    vest: "#869a78", // Sage river overalls
    vestTrim: "#c89d58", // Ochre stitched patch
    cap: "#7a8d6d",
    neckerchief: "#c97454",
  },
  {
    fur: "#a27854",
    furDeep: "#7c5a3e",
    belly: "#ead8be",
    vest: "#6e889e", // Harbor slate overalls
    vestTrim: "#c79a58", // Warm canvas patch
    cap: "#5e7588",
    neckerchief: "#d49b4e",
  },
];

function addEyesAndWhiskers(
  p: Paint,
  eyeAt: Point,
  noseAt: Point,
  noseColor: string,
  whiskerWidth = 0.095
) {
  const [ex, ey, ez] = eyeAt;
  for (const s of [-1, 1]) {
    p.oval(EYE, [s * ex, ey, ez], [0.018, 0.02, 0.014], undefined, 7);
    p.oval(
      CATCHLIGHT,
      [s * (ex + 0.004), ey + 0.006, ez + 0.011],
      [0.006, 0.006, 0.004],
      undefined,
      4
    );
    // Delicate sepia whisker lines
    p.rod(
      "#5b4334",
      [s * (noseAt[0] + 0.032), noseAt[1] - 0.006, noseAt[2] - 0.012],
      [s * whiskerWidth, noseAt[1] - 0.002, noseAt[2] - 0.026],
      0.0026,
      0.0014,
      3
    );
    p.rod(
      "#5b4334",
      [s * (noseAt[0] + 0.03), noseAt[1] - 0.016, noseAt[2] - 0.015],
      [s * (whiskerWidth * 0.94), noseAt[1] - 0.024, noseAt[2] - 0.028],
      0.0024,
      0.0012,
      3
    );
  }
  p.oval(noseColor, noseAt, [0.022, 0.016, 0.016], undefined, 7);
}

function buildNeckerchiefGeometry(color: string): T.BufferGeometry {
  const p = new Paint();
  p.oval(color, [0, 0, 0.04], [0.095, 0.032, 0.088], [0.14, 0, 0], 9);
  p.oval(color, [0, -0.026, 0.115], [0.034, 0.036, 0.024], [0.22, 0, 0], 6);
  p.rod(color, [-0.01, -0.025, 0.115], [-0.038, -0.1, 0.14], 0.014, 0.006, 4);
  p.rod(color, [0.01, -0.025, 0.115], [0.032, -0.09, 0.142], 0.013, 0.005, 4);
  return p.finish();
}

// ---------------------------------------------------------------------------
// 1. RABBIT (Cottage Builder & Runner — Turnaround #1)
// ---------------------------------------------------------------------------

function buildRabbitVariant(pal: RabbitPalette): SpeciesPartGeometries {
  // Head (origin at neck pivot)
  const head = new Paint();
  head.oval(pal.fur, [0, 0.03, 0], [0.12, 0.118, 0.125], [0.05, 0, 0], 12);
  head.oval(pal.furDeep, [0, 0.045, -0.045], [0.105, 0.098, 0.095], undefined, 10);
  // Plump cheeks + cream muzzle
  for (const s of [-1, 1]) {
    head.oval(pal.fur, [s * 0.068, -0.006, 0.052], [0.054, 0.046, 0.055], undefined, 8);
  }
  head.oval(CREAM, [0, -0.016, 0.106], [0.054, 0.042, 0.048], undefined, 9);
  head.oval(CREAM, [0, -0.046, 0.072], [0.044, 0.028, 0.04], undefined, 7);
  addEyesAndWhiskers(head, [0.064, 0.036, 0.092], [0, -0.004, 0.148], NOSE_PINK, 0.115);

  // Articulated tall cupped rabbit ears (origin at skull attachment)
  const buildEar = (side: -1 | 1) => {
    const e = new Paint();
    e.oval(pal.fur, [0, 0.095, 0], [0.034, 0.105, 0.028], [0, side * 0.15, 0], 9);
    e.oval(pal.furDeep, [0, 0.185, -0.006], [0.024, 0.072, 0.02], [-0.14, side * 0.15, 0], 8);
    e.oval("#e5bfb5", [0, 0.108, 0.015], [0.018, 0.088, 0.01], [0, side * 0.15, 0], 7);
    return e.finish();
  };

  // Torso (origin at hip pivot ~y=0.22; spans up to neck ~y=0.56)
  // Cream linen blouse beneath a storybook pinafore apron with back bow & herb pocket (residents.png)
  const torso = new Paint();
  torso.oval(SHIRT_CREAM, [0, 0.23, 0.004], [0.132, 0.145, 0.118], undefined, 11);
  // Gathered pinafore bib & flared skirt
  torso.box(pal.waistcoat, [0, 0.215, 0.088], [0.132, 0.145, 0.052], undefined, 0.014);
  torso.oval(pal.waistcoat, [0, 0.038, 0.004], [0.156, 0.138, 0.142], undefined, 12);
  torso.oval(pal.waistcoatTrim, [0, -0.025, 0.004], [0.162, 0.042, 0.148], undefined, 11);
  // Crossed pinafore shoulder straps
  for (const s of [-1, 1]) {
    torso.rod(pal.waistcoatTrim, [s * 0.056, 0.275, 0.082], [s * 0.068, 0.31, -0.015], 0.016, 0.015, 5);
    torso.rod(pal.waistcoatTrim, [s * 0.068, 0.31, -0.015], [s * -0.025, 0.145, -0.118], 0.015, 0.014, 5);
  }
  // Apron waist tie + charming rear tied bow
  torso.rod(pal.waistcoatTrim, [0, 0.118, 0], [0, 0.144, 0], 0.148, 0.146, 10);
  torso.oval(SHIRT_CREAM, [0, 0.132, -0.145], [0.024, 0.022, 0.02], undefined, 6);
  for (const s of [-1, 1]) {
    torso.oval(SHIRT_CREAM, [s * 0.045, 0.138, -0.152], [0.04, 0.024, 0.018], [0, 0, s * 0.28], 6);
    torso.rod(SHIRT_CREAM, [s * 0.018, 0.125, -0.148], [s * 0.052, 0.042, -0.158], 0.014, 0.009, 4);
  }
  // Front apron pocket with tiny tucked garden herbs & cream blossoms
  torso.box(pal.waistcoatTrim, [0.054, 0.058, 0.138], [0.058, 0.056, 0.018], [0.1, 0.24, 0], 0.006);
  torso.rod("#5c7848", [0.05, 0.08, 0.142], [0.042, 0.126, 0.148], 0.006, 0.004, 4);
  torso.rod("#6d8c54", [0.062, 0.08, 0.14], [0.072, 0.12, 0.144], 0.006, 0.004, 4);
  torso.oval("#f5e396", [0.042, 0.13, 0.149], [0.013, 0.013, 0.01], undefined, 5);

  // Articulated arm (origin at shoulder)
  const buildArm = (side: -1 | 1) => {
    const a = new Paint();
    // Puffy rolled cream linen sleeve + furred forearm + paw
    a.oval(SHIRT_CREAM, [side * 0.015, -0.04, 0], [0.052, 0.072, 0.05], undefined, 8);
    a.rod(SHIRT_CREAM, [side * 0.015, -0.07, 0], [side * 0.02, -0.115, 0.015], 0.046, 0.042, 7);
    a.rod(pal.fur, [side * 0.02, -0.11, 0.015], [side * 0.018, -0.195, 0.038], 0.032, 0.026, 7);
    a.oval(pal.furDeep, [side * 0.018, -0.215, 0.045], [0.028, 0.026, 0.034], undefined, 6);
    return a.finish();
  };

  // Articulated leg (origin at hip y=0.22; foot rests at y=-0.22)
  const buildLeg = () => {
    const l = new Paint();
    l.oval(pal.trousers, [0, -0.06, 0], [0.058, 0.078, 0.06], undefined, 8);
    l.rod(pal.fur, [0, -0.11, 0], [0, -0.195, 0.008], 0.034, 0.028, 7);
    // Elongated rabbit foot
    l.oval(pal.furDeep, [0, -0.2, 0.036], [0.036, 0.024, 0.072], undefined, 8);
    return l.finish();
  };

  // Fluffy cottontail (origin at rear hip)
  const tail = new Paint();
  tail.oval("#faf6ec", [0, 0, -0.032], [0.052, 0.054, 0.052], undefined, 9);
  tail.oval(CREAM, [0.018, -0.012, -0.022], [0.03, 0.03, 0.03], undefined, 6);
  tail.oval(CREAM, [-0.018, -0.012, -0.022], [0.03, 0.03, 0.03], undefined, 6);

  // Optional woven straw sunhat (perched between ears)
  const hat = new Paint();
  hat.rod("#dec182", [0, 0.095, -0.02], [0, 0.145, -0.025], 0.078, 0.062, 10);
  hat.rod("#c46c52", [0, 0.098, -0.02], [0, 0.114, -0.022], 0.08, 0.076, 10);
  hat.rod("#e4cb90", [0, 0.088, -0.02], [0, 0.098, -0.02], 0.142, 0.14, 12);

  return {
    head: head.finish(),
    leftEar: buildEar(-1),
    rightEar: buildEar(1),
    torso: torso.finish(),
    leftArm: buildArm(-1),
    rightArm: buildArm(1),
    leftLeg: buildLeg(),
    rightLeg: buildLeg(),
    tail: tail.finish(),
    hat: hat.finish(),
    neckerchief: buildNeckerchiefGeometry(pal.neckerchief),
  };
}

// ---------------------------------------------------------------------------
// 2. BADGER (Town Hall Elder & Watchtower Warden — Turnaround #2)
// ---------------------------------------------------------------------------

function buildBadgerVariant(pal: BadgerPalette): SpeciesPartGeometries {
  const CHARCOAL = "#35312e";
  const FUR_GREY = "#59544e";

  const head = new Paint();
  // Broad sturdy head + elongated badger wedge muzzle
  head.oval(CREAM, [0, 0.028, 0.01], [0.138, 0.122, 0.145], [0.06, 0, 0], 12);
  head.oval(CREAM, [0, -0.008, 0.122], [0.068, 0.056, 0.082], [0.08, 0, 0], 10);
  // Signature twin charcoal facial stripes sweeping from muzzle past eyes to crown
  for (const s of [-1, 1]) {
    head.oval(
      CHARCOAL,
      [s * 0.058, 0.038, 0.066],
      [0.038, 0.054, 0.11],
      [0.18, s * 0.22, s * -0.12],
      9
    );
    head.oval(
      CHARCOAL,
      [s * 0.078, 0.068, -0.03],
      [0.05, 0.058, 0.072],
      undefined,
      8
    );
    // Warm cream lower cheek fur
    head.oval(CREAM, [s * 0.086, -0.02, 0.03], [0.052, 0.044, 0.064], undefined, 8);
  }
  // Crisp cream center blaze
  head.oval("#faf5e8", [0, 0.055, 0.072], [0.028, 0.036, 0.095], [-0.15, 0, 0], 8);
  // Dark snout & eyes
  addEyesAndWhiskers(head, [0.058, 0.026, 0.118], [0, -0.004, 0.195], NOSE_DARK, 0.105);

  // Small rounded badger ears (charcoal with pale rim)
  const buildEar = () => {
    const e = new Paint();
    e.oval(CHARCOAL, [0, 0.025, 0], [0.032, 0.034, 0.022], undefined, 7);
    e.oval(CREAM, [0, 0.044, 0.004], [0.022, 0.014, 0.016], undefined, 6);
    return e.finish();
  };

  // Broad stout badger torso with cream shirt, buttoned waistcoat, watch chain & rear cinch (residents.png)
  const torso = new Paint();
  // Furry lower belly/hips beneath the waistcoat
  torso.oval(FUR_GREY, [0, 0.025, 0.0], [0.182, 0.125, 0.155], undefined, 12);
  // Cream shirt collar/chest & buttoned waistcoat
  torso.oval(pal.tunic, [0, 0.245, 0.032], [0.148, 0.115, 0.125], undefined, 10);
  torso.oval(pal.cloak, [0, 0.195, -0.004], [0.182, 0.17, 0.156], undefined, 12);
  // Waistcoat lapels & brass buttons
  for (const s of [-1, 1]) {
    torso.box(pal.cloakDeep, [s * 0.044, 0.24, 0.144], [0.034, 0.125, 0.016], [0, 0, s * -0.16], 0.004);
  }
  for (const by of [0.105, 0.155, 0.205, 0.255]) {
    torso.oval(BRASS, [0, by, 0.155], [0.012, 0.012, 0.008], undefined, 5);
  }
  // Curved brass pocket-watch chain across front waistcoat
  torso.line(
    BUCKLE,
    [
      [0.01, 0.175, 0.158],
      [0.055, 0.138, 0.158],
      [0.105, 0.155, 0.142],
    ],
    0.006,
    6
  );
  // Rear waistcoat cinch strap & brass buckle
  torso.box(pal.cloakDeep, [0, 0.13, -0.155], [0.14, 0.026, 0.016], undefined, 0.004);
  torso.box(BUCKLE, [0, 0.13, -0.164], [0.028, 0.028, 0.01], undefined, 0.002);

  const buildArm = (side: -1 | 1) => {
    const a = new Paint();
    // Rolled cream shirt sleeve + stout charcoal forearm & paw
    a.oval(pal.tunic, [side * 0.02, -0.048, 0], [0.068, 0.088, 0.066], undefined, 8);
    a.rod(pal.tunic, [side * 0.02, -0.085, 0.005], [side * 0.022, -0.125, 0.016], 0.056, 0.052, 8);
    a.rod(FUR_GREY, [side * 0.022, -0.12, 0.016], [side * 0.024, -0.185, 0.032], 0.046, 0.04, 7);
    a.oval(CHARCOAL, [side * 0.022, -0.21, 0.042], [0.042, 0.038, 0.046], undefined, 7);
    return a.finish();
  };

  const buildLeg = () => {
    const l = new Paint();
    l.oval(FUR_GREY, [0, -0.06, 0], [0.072, 0.082, 0.072], undefined, 8);
    l.rod(CHARCOAL, [0, -0.11, 0], [0, -0.19, 0.005], 0.052, 0.046, 8);
    l.oval(CHARCOAL, [0, -0.2, 0.026], [0.052, 0.028, 0.066], undefined, 8);
    return l.finish();
  };

  const tail = new Paint();
  tail.oval(FUR_GREY, [0, -0.01, -0.055], [0.05, 0.042, 0.075], [-0.35, 0, 0], 8);
  tail.oval(CREAM, [0, -0.026, -0.105], [0.036, 0.03, 0.042], [-0.35, 0, 0], 6);

  return {
    head: head.finish(),
    leftEar: buildEar(),
    rightEar: buildEar(),
    torso: torso.finish(),
    leftArm: buildArm(-1),
    rightArm: buildArm(1),
    leftLeg: buildLeg(),
    rightLeg: buildLeg(),
    tail: tail.finish(),
    hat: null,
    neckerchief: buildNeckerchiefGeometry(pal.neckerchief),
  };
}

// ---------------------------------------------------------------------------
// 3. HEDGEHOG (Market Baker, Miller & Gardener — Turnaround #3)
// ---------------------------------------------------------------------------

function buildHedgehogVariant(pal: HedgehogPalette): SpeciesPartGeometries {
  const FACE = "#e5cfa9";
  const FACE_WARM = "#d4b68c";

  const head = new Paint();
  // Round cozy face + tapered hedgehog snout
  head.oval(FACE, [0, 0.02, 0.012], [0.125, 0.114, 0.122], undefined, 12);
  head.oval(FACE_WARM, [0, -0.006, 0.108], [0.056, 0.046, 0.068], [0.14, 0, 0], 9);
  // Expressive warm quill crown framing the forehead & cheeks
  head.oval(pal.quillDark, [0, 0.05, -0.042], [0.145, 0.125, 0.115], undefined, 10);
  for (let i = 0; i < 9; i++) {
    const a = -1.25 + (i / 8) * 2.5;
    head.rod(
      i % 2 ? pal.quillLight : pal.quillDark,
      [Math.sin(a) * 0.105, 0.05 + Math.cos(a) * 0.055, -0.03],
      [Math.sin(a) * 0.168, 0.07 + Math.cos(a) * 0.092, -0.115],
      0.022,
      0.006,
      5
    );
  }
  addEyesAndWhiskers(head, [0.056, 0.024, 0.102], [0, -0.004, 0.172], NOSE_DARK, 0.095);

  const buildEar = () => {
    const e = new Paint();
    e.oval(FACE_WARM, [0, 0.02, 0], [0.028, 0.032, 0.018], undefined, 6);
    return e.finish();
  };

  // Cozy storybook hedgehog silhouette: cream buttoned cardigan, warm knitted scarf, dense layered quill mantle (residents.png)
  const torso = new Paint();
  torso.oval(pal.skirt, [0, 0.048, 0.008], [0.158, 0.125, 0.148], undefined, 11);
  torso.oval(pal.vest, [0, 0.175, 0.024], [0.152, 0.148, 0.136], undefined, 12);
  // Cardigan buttons & front pockets
  for (const by of [0.115, 0.165, 0.215]) {
    torso.oval("#7c5d42", [0, by, 0.156], [0.011, 0.011, 0.008], undefined, 5);
  }
  for (const s of [-1, 1]) {
    torso.box(pal.apron, [s * 0.064, 0.115, 0.135], [0.044, 0.042, 0.016], [0, s * 0.25, 0], 0.005);
  }
  // Snug knitted scarf wrapped around the collar with trailing fringed ends!
  torso.oval(pal.neckerchief, [0, 0.295, 0.018], [0.154, 0.056, 0.144], [0.08, 0, 0], 11);
  torso.oval("#a9553d", [0, 0.275, 0.042], [0.138, 0.032, 0.126], [0.1, 0, 0], 9);
  torso.rod(pal.neckerchief, [0.068, 0.275, 0.115], [0.105, 0.115, 0.138], 0.028, 0.022, 6);
  torso.rod(pal.neckerchief, [-0.055, 0.275, 0.118], [-0.082, 0.155, 0.142], 0.024, 0.019, 6);
  // Dense layered sepia & cream-tipped quill mantle down the back (unmistakable in 3/4 & rear views)
  torso.oval(pal.quillDark, [0, 0.145, -0.072], [0.184, 0.195, 0.124], [0.1, 0, 0], 12);
  for (let row = 0; row < 4; row++) {
    const y = 0.275 - row * 0.072;
    const cols = row === 0 || row === 3 ? 4 : 5;
    for (let i = 0; i < cols; i++) {
      const frac = i / (cols - 1) - 0.5;
      const sx = frac * 0.25;
      torso.rod(
        (row + i) % 2 === 0 ? pal.quillLight : pal.quillDark,
        [sx, y, -0.105],
        [sx * 1.24, y - 0.048, -0.205],
        0.023,
        0.006,
        5
      );
    }
  }

  const buildArm = (side: -1 | 1) => {
    const a = new Paint();
    a.oval(SHIRT_CREAM, [side * 0.014, -0.04, 0], [0.055, 0.068, 0.054], undefined, 8);
    a.rod(SHIRT_CREAM, [side * 0.014, -0.07, 0.005], [side * 0.016, -0.13, 0.025], 0.048, 0.04, 7);
    a.oval(FACE_WARM, [side * 0.016, -0.165, 0.036], [0.032, 0.03, 0.036], undefined, 6);
    return a.finish();
  };

  const buildLeg = () => {
    const l = new Paint();
    l.rod(FACE_WARM, [0, -0.09, 0], [0, -0.185, 0.006], 0.036, 0.03, 7);
    l.oval("#8f6f52", [0, -0.195, 0.028], [0.04, 0.024, 0.058], undefined, 7);
    return l.finish();
  };

  // Tiny tucked tail under quill mantle
  const tail = new Paint();
  tail.oval(pal.quillDark, [0, 0, -0.025], [0.034, 0.03, 0.04], undefined, 6);

  // Cream ruffled headscarf / mobcap (Turnaround #3)
  const hat = new Paint();
  hat.oval("#f5edd8", [0, 0.075, -0.022], [0.155, 0.115, 0.148], [-0.18, 0, 0], 11);
  hat.oval("#e5d7be", [0, 0.045, -0.145], [0.068, 0.052, 0.054], [0.25, 0, 0], 8);
  hat.rod("#f5edd8", [-0.03, 0.03, -0.16], [-0.065, -0.05, -0.175], 0.024, 0.012, 5);
  hat.rod("#f5edd8", [0.03, 0.03, -0.16], [0.065, -0.05, -0.175], 0.024, 0.012, 5);

  return {
    head: head.finish(),
    leftEar: buildEar(),
    rightEar: buildEar(),
    torso: torso.finish(),
    leftArm: buildArm(-1),
    rightArm: buildArm(1),
    leftLeg: buildLeg(),
    rightLeg: buildLeg(),
    tail: tail.finish(),
    hat: hat.finish(),
    neckerchief: buildNeckerchiefGeometry(pal.neckerchief),
  };
}

// ---------------------------------------------------------------------------
// 4. OTTER (Riverside Fisher & Bridge-Tender — Turnaround #4)
// ---------------------------------------------------------------------------

function buildOtterVariant(pal: OtterPalette): SpeciesPartGeometries {
  const head = new Paint();
  // Sleek wide river-otter head + plump cream whisker pads
  head.oval(pal.fur, [0, 0.026, 0], [0.132, 0.104, 0.128], undefined, 12);
  head.oval(pal.belly, [0, -0.014, 0.095], [0.082, 0.048, 0.062], undefined, 10);
  for (const s of [-1, 1]) {
    head.oval(pal.belly, [s * 0.038, -0.016, 0.118], [0.036, 0.028, 0.034], undefined, 7);
  }
  addEyesAndWhiskers(head, [0.062, 0.034, 0.096], [0, 0.002, 0.152], NOSE_DARK, 0.125);

  const buildEar = () => {
    const e = new Paint();
    e.oval(pal.furDeep, [0, 0.012, 0], [0.024, 0.026, 0.018], undefined, 6);
    return e.finish();
  };

  // Lithe river-otter torso: cream rolled-sleeve shirt + patched honey-ochre overalls with suspenders (residents.png)
  const torso = new Paint();
  torso.oval(SHIRT_CREAM, [0, 0.225, 0.004], [0.136, 0.138, 0.122], undefined, 11);
  // Honey-ochre trousers / overalls bib & hips
  torso.oval(pal.vest, [0, 0.068, 0.002], [0.152, 0.122, 0.136], undefined, 12);
  torso.box(pal.vest, [0, 0.165, 0.082], [0.126, 0.102, 0.052], undefined, 0.012);
  // Stitched fabric patch on front hip & rear pocket
  torso.box(pal.vestTrim, [-0.075, 0.048, 0.126], [0.052, 0.048, 0.014], [0, -0.42, 0.08], 0.004);
  torso.box(pal.vestTrim, [0.052, 0.068, -0.128], [0.052, 0.046, 0.014], [0, 0.28, 0], 0.004);
  // Crossed suspenders & brass buttons
  for (const s of [-1, 1]) {
    torso.rod(BELT, [s * 0.052, 0.205, 0.105], [s * 0.064, 0.31, 0.012], 0.013, 0.013, 5);
    torso.rod(BELT, [s * 0.064, 0.31, 0.012], [s * -0.024, 0.128, -0.125], 0.013, 0.012, 5);
    torso.oval(BRASS, [s * 0.052, 0.198, 0.114], [0.011, 0.011, 0.008], undefined, 5);
  }
  // Waistband seam
  torso.rod("#a88142", [0, 0.126, 0], [0, 0.146, 0], 0.148, 0.146, 10);

  const buildArm = (side: -1 | 1) => {
    const a = new Paint();
    // Rolled cream shirt sleeve + warm chestnut otter forearm & paw
    a.oval(SHIRT_CREAM, [side * 0.016, -0.04, 0], [0.054, 0.068, 0.052], undefined, 8);
    a.rod(SHIRT_CREAM, [side * 0.016, -0.065, 0.004], [side * 0.018, -0.105, 0.014], 0.046, 0.042, 7);
    a.rod(pal.fur, [side * 0.018, -0.1, 0.014], [side * 0.02, -0.18, 0.034], 0.036, 0.03, 7);
    a.oval(pal.furDeep, [side * 0.02, -0.2, 0.042], [0.034, 0.026, 0.04], undefined, 7);
    return a.finish();
  };

  const buildLeg = () => {
    const l = new Paint();
    // Rolled ochre trouser leg + webbed river paw
    l.oval(pal.vest, [0, -0.068, 0], [0.064, 0.092, 0.064], undefined, 8);
    l.rod(pal.furDeep, [0, -0.135, 0], [0, -0.19, 0.006], 0.038, 0.034, 7);
    // Broad webbed river paw
    l.oval(pal.furDeep, [0, -0.2, 0.035], [0.048, 0.022, 0.072], undefined, 8);
    return l.finish();
  };

  // Signature long tapered otter rudder tail extending back
  const tail = new Paint();
  tail.rod(pal.fur, [0, 0.01, 0], [0, -0.055, -0.16], 0.058, 0.038, 9);
  tail.rod(pal.furDeep, [0, -0.055, -0.155], [0, -0.125, -0.34], 0.038, 0.014, 8);

  // Classic English flat tweed cap (Turnaround #4)
  const hat = new Paint();
  hat.oval(pal.cap, [0, 0.092, 0.008], [0.132, 0.046, 0.135], [-0.08, 0, 0], 11);
  hat.oval(pal.vestTrim, [0, 0.072, 0.112], [0.095, 0.016, 0.065], [0.12, 0, 0], 8);
  hat.oval(pal.vestTrim, [0, 0.132, 0.005], [0.014, 0.008, 0.014], undefined, 5);

  return {
    head: head.finish(),
    leftEar: buildEar(),
    rightEar: buildEar(),
    torso: torso.finish(),
    leftArm: buildArm(-1),
    rightArm: buildArm(1),
    leftLeg: buildLeg(),
    rightLeg: buildLeg(),
    tail: tail.finish(),
    hat: hat.finish(),
    neckerchief: buildNeckerchiefGeometry(pal.neckerchief),
  };
}

/**
 * Build and cache all woodland critter species geometries (4 species × 3 watercolor
 * outfit variants) plus shared props. Created once per village scene and shared by
 * every walking & stationed critter.
 */
export function buildCritterGeometryKit(): CritterGeometryKit {
  const species: Record<CritterSpecies, readonly SpeciesPartGeometries[]> = {
    rabbit: RABBIT_PALETTES.map(buildRabbitVariant),
    badger: BADGER_PALETTES.map(buildBadgerVariant),
    hedgehog: HEDGEHOG_PALETTES.map(buildHedgehogVariant),
    otter: OTTER_PALETTES.map(buildOtterVariant),
  };
  const props = buildCritterPropGeometries();
  const shadowGeo = new T.CircleGeometry(0.25, 14).rotateX(-Math.PI / 2);
  const shadowMat = new T.MeshBasicMaterial({
    color: "#5b678a",
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });

  const disposeSpecies = (parts: SpeciesPartGeometries) => {
    parts.head.dispose();
    parts.leftEar.dispose();
    parts.rightEar.dispose();
    parts.torso.dispose();
    parts.leftArm.dispose();
    parts.rightArm.dispose();
    parts.leftLeg.dispose();
    parts.rightLeg.dispose();
    parts.tail.dispose();
    parts.hat?.dispose();
    parts.neckerchief.dispose();
  };

  return {
    species,
    props,
    shadowGeo,
    shadowMat,
    dispose() {
      for (const variants of Object.values(species)) {
        for (const v of variants) disposeSpecies(v);
      }
      for (const geo of Object.values(props)) {
        geo.dispose();
      }
      shadowGeo.dispose();
      shadowMat.dispose();
    },
  };
}

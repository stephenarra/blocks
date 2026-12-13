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
    fur: "#be926c",
    furDeep: "#9b704e",
    waistcoat: "#6c92b0", // Peter Rabbit sky-blue
    waistcoatTrim: "#547692",
    trousers: "#9a7652",
    neckerchief: "#c96f55",
  },
  {
    fur: "#caa47e",
    furDeep: "#a6805c",
    waistcoat: "#7a956f", // Lake District sage
    waistcoatTrim: "#5f7856",
    trousers: "#8c6e50",
    neckerchief: "#d6a452",
  },
  {
    fur: "#b38360",
    furDeep: "#8d6144",
    waistcoat: "#b86b52", // Warm terracotta
    waistcoatTrim: "#94523d",
    trousers: "#7d6b56",
    neckerchief: "#6e8fa6",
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
    cloak: "#758258", // Mossy olive Redwall warden
    cloakDeep: "#586441",
    tunic: "#9b9676",
    neckerchief: "#b58b4e",
  },
  {
    cloak: "#586d80", // Twilight slate-blue cloak
    cloakDeep: "#405263",
    tunic: "#958d78",
    neckerchief: "#c79a52",
  },
  {
    cloak: "#7c6550", // Warm peat-brown cloak
    cloakDeep: "#5e4a39",
    tunic: "#a19479",
    neckerchief: "#7a8f63",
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
    quillLight: "#9d7b5c",
    quillDark: "#5e4532",
    vest: "#cf994d", // Warm ochre knit (Turnaround #3)
    apron: "#f3ead6",
    skirt: "#9f8468",
    neckerchief: "#c46b54",
  },
  {
    quillLight: "#947459",
    quillDark: "#584030",
    vest: "#be6f5c", // Terracotta cardigan
    apron: "#f5eddc",
    skirt: "#857664",
    neckerchief: "#d4a657",
  },
  {
    quillLight: "#a38364",
    quillDark: "#634a36",
    vest: "#7b936f", // Sage shawl vest
    apron: "#f2e8d4",
    skirt: "#967d62",
    neckerchief: "#c47d50",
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
    fur: "#966d4b",
    furDeep: "#735136",
    belly: "#d7bfa0",
    vest: "#7f9472", // Sage tweed (Turnaround #4)
    vestTrim: "#637758",
    cap: "#7a8d6d",
    neckerchief: "#c76c52",
  },
  {
    fur: "#8c6546",
    furDeep: "#6a4b32",
    belly: "#d5bd9e",
    vest: "#c39652", // Ochre oilskin
    vestTrim: "#9e763c",
    cap: "#9d7d52",
    neckerchief: "#5f829c",
  },
  {
    fur: "#9d7452",
    furDeep: "#7a583c",
    belly: "#dcc6a8",
    vest: "#648096", // Harbor slate tweed
    vestTrim: "#4d6578",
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
  const torso = new Paint();
  // Tailored waistcoat over cream shirt front
  torso.oval(SHIRT_CREAM, [0, 0.21, 0.038], [0.11, 0.145, 0.096], undefined, 10);
  torso.oval(pal.waistcoat, [0, 0.185, -0.005], [0.138, 0.165, 0.125], undefined, 12);
  // Waistcoat lapels & brass buttons
  for (const s of [-1, 1]) {
    torso.box(
      pal.waistcoatTrim,
      [s * 0.032, 0.23, 0.115],
      [0.032, 0.12, 0.016],
      [0, 0, s * -0.14],
      0.004
    );
  }
  for (const by of [0.125, 0.18, 0.235]) {
    torso.oval(BRASS, [0, by, 0.124], [0.01, 0.01, 0.007], undefined, 5);
  }
  // Belt + gathered breeches hip
  torso.rod(BELT, [0, 0.055, 0], [0, 0.085, 0], 0.136, 0.134, 10);
  torso.box(BUCKLE, [0, 0.07, 0.134], [0.034, 0.026, 0.012], undefined, 0.003);
  torso.oval(pal.trousers, [0, 0.015, 0], [0.142, 0.095, 0.128], undefined, 11);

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

  // Broad Redwall warden torso with hooded wool cloak & draped cowl
  const torso = new Paint();
  torso.oval(pal.tunic, [0, 0.175, 0.025], [0.168, 0.185, 0.145], undefined, 12);
  // Draped cloak back & shoulders
  torso.oval(pal.cloak, [0, 0.16, -0.055], [0.192, 0.215, 0.122], [0.08, 0, 0], 12);
  torso.oval(pal.cloakDeep, [0, 0.04, -0.085], [0.185, 0.11, 0.095], [0.16, 0, 0], 10);
  // Layered hood cowl around the shoulders
  torso.oval(pal.cloak, [0, 0.305, -0.022], [0.182, 0.078, 0.16], [0.12, 0, 0], 11);
  torso.oval(pal.cloakDeep, [0, 0.295, 0.095], [0.068, 0.048, 0.042], undefined, 7);
  // Cloak clasp + heavy leather belt + diagonal baldric strap
  torso.oval(BRASS, [0, 0.275, 0.142], [0.022, 0.022, 0.012], undefined, 6);
  torso.rod(BELT, [0, 0.065, 0.01], [0, 0.105, 0.01], 0.17, 0.168, 10);
  torso.box(BUCKLE, [0, 0.085, 0.172], [0.042, 0.032, 0.014], undefined, 0.004);
  torso.rod(BELT, [-0.11, 0.27, 0.11], [0.11, 0.09, 0.13], 0.015, 0.015, 5);

  const buildArm = (side: -1 | 1) => {
    const a = new Paint();
    a.oval(pal.cloak, [side * 0.02, -0.05, 0], [0.066, 0.09, 0.066], undefined, 8);
    a.rod(pal.tunic, [side * 0.02, -0.09, 0.005], [side * 0.024, -0.175, 0.03], 0.052, 0.044, 8);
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

  // Plump Mrs. Tiggy-Winkle silhouette: knitted vest, flour-dusted apron, layered quill back!
  const torso = new Paint();
  torso.oval(pal.skirt, [0, 0.055, 0.008], [0.165, 0.145, 0.155], undefined, 12);
  torso.oval(pal.vest, [0, 0.205, 0.024], [0.142, 0.135, 0.132], undefined, 11);
  // Flour-dusted front apron + waist tie + back bow
  torso.oval(pal.apron, [0, 0.082, 0.092], [0.122, 0.132, 0.072], undefined, 10);
  torso.rod(pal.apron, [0, 0.132, 0.01], [0, 0.156, 0.01], 0.16, 0.156, 10);
  // Dense layered sepia quill mantle down the back (unmistakable in rear/3-4 views!)
  torso.oval(pal.quillDark, [0, 0.155, -0.072], [0.178, 0.195, 0.118], [0.1, 0, 0], 11);
  for (let row = 0; row < 3; row++) {
    const y = 0.25 - row * 0.085;
    for (let i = -2; i <= 2; i++) {
      const sx = i * 0.058;
      torso.rod(
        (row + i) % 2 === 0 ? pal.quillLight : pal.quillDark,
        [sx, y, -0.11],
        [sx * 1.25, y - 0.055, -0.205],
        0.024,
        0.007,
        5
      );
    }
  }
  // Tied apron bow at rear waist
  torso.oval(pal.apron, [0, 0.138, -0.185], [0.048, 0.024, 0.022], undefined, 6);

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

  // Lithe sturdy otter torso with tweed vest & pale belly
  const torso = new Paint();
  torso.oval(pal.fur, [0, 0.16, 0], [0.136, 0.188, 0.124], undefined, 12);
  torso.oval(pal.belly, [0, 0.165, 0.072], [0.086, 0.152, 0.068], undefined, 10);
  // Tailored tweed vest with button placket & cross-strap
  torso.oval(pal.vest, [0, 0.2, -0.006], [0.145, 0.142, 0.132], undefined, 11);
  for (const s of [-1, 1]) {
    torso.box(
      pal.vestTrim,
      [s * 0.034, 0.21, 0.118],
      [0.028, 0.11, 0.016],
      [0, 0, s * -0.1],
      0.004
    );
  }
  for (const by of [0.14, 0.195, 0.25]) {
    torso.oval(BRASS, [0, by, 0.128], [0.009, 0.009, 0.006], undefined, 5);
  }
  torso.rod(BELT, [-0.1, 0.3, 0.09], [0.11, 0.1, 0.11], 0.013, 0.013, 5);

  const buildArm = (side: -1 | 1) => {
    const a = new Paint();
    a.rod(pal.fur, [side * 0.016, -0.02, 0], [side * 0.02, -0.175, 0.032], 0.044, 0.032, 8);
    a.oval(pal.furDeep, [side * 0.02, -0.2, 0.042], [0.034, 0.026, 0.04], undefined, 7);
    return a.finish();
  };

  const buildLeg = () => {
    const l = new Paint();
    l.oval(pal.fur, [0, -0.06, 0], [0.056, 0.078, 0.058], undefined, 8);
    l.rod(pal.furDeep, [0, -0.11, 0], [0, -0.19, 0.006], 0.04, 0.034, 7);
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

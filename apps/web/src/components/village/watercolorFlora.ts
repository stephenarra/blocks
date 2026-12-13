import * as T from "three";
import { seeded } from "./crossing/paint";

const CARD_SIZE = 512;

let daisyTexture: T.CanvasTexture | null | undefined;
let reedTexture: T.CanvasTexture | null | undefined;
let grassTuftTexture: T.CanvasTexture | null | undefined;
let shadowTexture: T.CanvasTexture | null | undefined;
let rippleTexture: T.CanvasTexture | null | undefined;
let cloudTexture: T.CanvasTexture | null | undefined;
let butterflyTextures: Array<T.CanvasTexture | null> | undefined;
let fallbackWhiteTexture: T.DataTexture | null = null;

function getFallbackTexture(): T.DataTexture {
  if (fallbackWhiteTexture) return fallbackWhiteTexture;
  fallbackWhiteTexture = new T.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1);
  fallbackWhiteTexture.needsUpdate = true;
  return fallbackWhiteTexture;
}

function makeCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = CARD_SIZE;
    canvas.height = CARD_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, CARD_SIZE, CARD_SIZE);
    return { canvas, ctx };
  } catch {
    return null;
  }
}

function finalizeTexture(canvas: HTMLCanvasElement, name: string): T.CanvasTexture {
  const tex = new T.CanvasTexture(canvas);
  tex.name = name;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Draw a tapered, gently curved Beatrix Potter botanical blade with watercolor fill + sepia ink edge */
function drawTaperedBlade(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  baseHalfW: number,
  fillA: string,
  fillB: string,
  inkColor = "rgba(62, 44, 31, 0.78)"
) {
  const dx = cx - x0;
  const dy = cy - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  grad.addColorStop(0, fillA);
  grad.addColorStop(0.65, fillB);
  grad.addColorStop(1, fillB);

  ctx.beginPath();
  ctx.moveTo(x0 - nx * baseHalfW, y0 - ny * baseHalfW);
  ctx.quadraticCurveTo(cx - nx * baseHalfW * 0.45, cy - ny * baseHalfW * 0.45, x1, y1);
  ctx.quadraticCurveTo(cx + nx * baseHalfW * 0.45, cy + ny * baseHalfW * 0.45, x0 + nx * baseHalfW, y0 + ny * baseHalfW);
  ctx.closePath();

  ctx.fillStyle = grad;
  ctx.fill();

  // Delicate dip-pen sepia outline + subtle center vein
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = Math.max(1.3, baseHalfW * 0.16);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x0 * 0.2 + x1 * 0.8, y0 * 0.2 + y1 * 0.8);
  ctx.strokeStyle = "rgba(74, 56, 38, 0.32)";
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

/** Draw a hand-painted Beatrix Potter daisy bloom with individual inked petals and stippled gold center */
function drawPaintedDaisy(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  tiltY: number,
  petalCount: number,
  random: () => number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, tiltY);

  // Subtle watercolor drop shadow behind petals
  for (let i = 0; i < petalCount; i++) {
    const a = (i / petalCount) * Math.PI * 2 + (random() - 0.5) * 0.18;
    const pLen = radius * (0.86 + random() * 0.22);
    const pWid = radius * (0.24 + random() * 0.06);

    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(pLen * 0.35, -pWid, pLen * 0.92, -pWid * 0.72, pLen, 0);
    ctx.bezierCurveTo(pLen * 0.92, pWid * 0.72, pLen * 0.35, pWid, 0, 0);
    ctx.closePath();

    // Warm cream-to-paper-white watercolor petal wash
    const grad = ctx.createRadialGradient(0, 0, radius * 0.1, pLen * 0.6, 0, pLen);
    grad.addColorStop(0, "#ede4cf");
    grad.addColorStop(0.55, "#faf7ef");
    grad.addColorStop(1, "#fffdf8");
    ctx.fillStyle = grad;
    ctx.fill();

    // Fine sepia dip-pen petal outline
    ctx.strokeStyle = "rgba(74, 54, 38, 0.72)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // Warm golden-ochre center with watercolor shading + sepia stipples
  const cRad = radius * 0.33;
  const cGrad = ctx.createRadialGradient(-cRad * 0.25, -cRad * 0.25, cRad * 0.1, 0, 0, cRad);
  cGrad.addColorStop(0, "#f8db7a");
  cGrad.addColorStop(0.65, "#e2ad42");
  cGrad.addColorStop(1, "#b87f2d");

  ctx.beginPath();
  ctx.arc(0, 0, cRad, 0, Math.PI * 2);
  ctx.fillStyle = cGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(82, 54, 28, 0.82)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Tiny ink stipple dots on center
  ctx.fillStyle = "rgba(88, 56, 26, 0.55)";
  for (let d = 0; d < 8; d++) {
    const da = (d / 8) * Math.PI * 2 + random() * 0.5;
    const dr = cRad * (0.25 + random() * 0.5);
    ctx.beginPath();
    ctx.arc(Math.cos(da) * dr, Math.sin(da) * dr, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** Hand-painted watercolor + sepia-ink meadow daisy & wildflower cluster card */
export function getDaisyCardTexture(): T.CanvasTexture | null {
  if (daisyTexture !== undefined) return daisyTexture;
  const made = makeCanvas();
  if (!made) {
    daisyTexture = null;
    return null;
  }
  const { canvas, ctx } = made;
  const random = seeded(4021);
  const cx = CARD_SIZE * 0.5;
  const baseY = CARD_SIZE - 16;

  // 1. Basal rosette leaves & slender grass blades hugging the meadow
  for (let i = 0; i < 11; i++) {
    const t = i / 10 - 0.5;
    const spread = t * 230 + (random() - 0.5) * 28;
    const h = 115 + (1 - Math.abs(t * 1.4)) * 95 + random() * 45;
    drawTaperedBlade(
      ctx,
      cx + t * 56,
      baseY,
      cx + spread * 0.58,
      baseY - h * 0.58,
      cx + spread,
      baseY - h,
      8 + random() * 5,
      i % 2 === 0 ? "#6f8648" : "#809853",
      i % 2 === 0 ? "#9eb369" : "#b5c57a",
      "rgba(60, 44, 30, 0.72)"
    );
  }

  // 2. Delicate curved flower stems
  const blooms = [
    { x: cx - 108, y: baseY - 215, r: 44, tilt: 0.78, petals: 10 },
    { x: cx - 42, y: baseY - 295, r: 52, tilt: 0.82, petals: 11 },
    { x: cx + 28, y: baseY - 262, r: 46, tilt: 0.76, petals: 10 },
    { x: cx + 104, y: baseY - 208, r: 42, tilt: 0.74, petals: 9 },
    { x: cx - 6, y: baseY - 190, r: 38, tilt: 0.85, petals: 9 },
    { x: cx + 62, y: baseY - 160, r: 34, tilt: 0.8, petals: 9 },
  ];

  for (const b of blooms) {
    const sx = cx + (b.x - cx) * 0.24;
    const ctrlX = (sx + b.x) * 0.5 + (b.x - cx) * 0.14;
    const ctrlY = (baseY + b.y) * 0.52;
    drawTaperedBlade(
      ctx,
      sx,
      baseY,
      ctrlX,
      ctrlY,
      b.x,
      b.y + b.r * 0.2,
      4.8,
      "#6b8245",
      "#96ab62",
      "rgba(60, 44, 30, 0.74)"
    );
  }

  // 3. A couple of tiny golden buttercup accents
  const buttercups = [
    { x: cx - 78, y: baseY - 155, r: 16 },
    { x: cx + 88, y: baseY - 142, r: 14 },
  ];
  for (const bc of buttercups) {
    drawTaperedBlade(
      ctx,
      cx + (bc.x - cx) * 0.3,
      baseY,
      (cx + bc.x) * 0.55,
      (baseY + bc.y) * 0.55,
      bc.x,
      bc.y,
      3.4,
      "#6f8648",
      "#99ad63"
    );
    ctx.save();
    ctx.translate(bc.x, bc.y);
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(
        Math.cos(a) * bc.r * 0.55,
        Math.sin(a) * bc.r * 0.55,
        bc.r * 0.55,
        bc.r * 0.42,
        a,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = "#f4d268";
      ctx.fill();
      ctx.strokeStyle = "rgba(86, 58, 28, 0.75)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Painted daisy blooms
  for (const b of blooms) {
    drawPaintedDaisy(ctx, b.x, b.y, b.r, b.tilt, b.petals, random);
  }

  daisyTexture = finalizeTexture(canvas, "storybook-daisy-card");
  return daisyTexture;
}

/** Hand-painted watercolor + sepia-ink riverbank reed, sedge & cattail tuft card */
export function getReedCardTexture(): T.CanvasTexture | null {
  if (reedTexture !== undefined) return reedTexture;
  const made = makeCanvas();
  if (!made) {
    reedTexture = null;
    return null;
  }
  const { canvas, ctx } = made;
  const random = seeded(5107);
  const cx = CARD_SIZE * 0.5;
  const baseY = CARD_SIZE - 12;

  // Back tall arching sedge blades
  for (let i = 0; i < 15; i++) {
    const t = i / 14 - 0.5;
    const arch = t * 235 + (random() - 0.5) * 42;
    const h = 230 + (1 - Math.abs(t * 1.15)) * 185 + random() * 65;
    const ctrlX = cx + t * 85 + arch * 0.34;
    const ctrlY = baseY - h * 0.62;
    drawTaperedBlade(
      ctx,
      cx + t * 92,
      baseY,
      ctrlX,
      ctrlY,
      cx + arch,
      baseY - h,
      8.5 + random() * 4.5,
      i % 3 === 0 ? "#5c7340" : i % 3 === 1 ? "#6e8549" : "#7e9252",
      i % 3 === 0 ? "#8da35b" : i % 3 === 1 ? "#a3b56c" : "#b8c47a",
      "rgba(56, 42, 28, 0.8)"
    );
  }

  // 2–3 velvety Beatrix Potter cattail reeds
  const cattails = [
    { bx: cx - 26, tx: cx - 64, ty: baseY - 385, tilt: -0.14 },
    { bx: cx + 18, tx: cx + 44, ty: baseY - 418, tilt: 0.1 },
    { bx: cx + 52, tx: cx + 102, ty: baseY - 320, tilt: 0.22 },
  ];
  for (const c of cattails) {
    // Slender reed stem
    drawTaperedBlade(
      ctx,
      c.bx,
      baseY,
      (c.bx + c.tx) * 0.5,
      (baseY + c.ty) * 0.5,
      c.tx,
      c.ty - 38,
      5.2,
      "#697d44",
      "#96a861",
      "rgba(56, 42, 28, 0.82)"
    );
    // Velvety umber cattail head
    ctx.save();
    ctx.translate(c.tx, c.ty + 18);
    ctx.rotate(c.tilt);
    const cg = ctx.createLinearGradient(-12, 0, 12, 0);
    cg.addColorStop(0, "#5c3f2b");
    cg.addColorStop(0.45, "#875f42");
    cg.addColorStop(1, "#4b3322");
    ctx.beginPath();
    ctx.roundRect(-10, -40, 20, 74, 10);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = "rgba(48, 33, 22, 0.88)";
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // Subtle ink cross-hatching on shaded side of cattail
    ctx.strokeStyle = "rgba(44, 29, 19, 0.42)";
    ctx.lineWidth = 1.2;
    for (let h = -30; h <= 24; h += 7) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(9, h + 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Shorter foreground bank-grass tufts grounding the base
  for (let i = 0; i < 9; i++) {
    const t = i / 8 - 0.5;
    const arch = t * 210 + (random() - 0.5) * 30;
    const h = 115 + random() * 80;
    drawTaperedBlade(
      ctx,
      cx + t * 88,
      baseY,
      cx + t * 105 + arch * 0.25,
      baseY - h * 0.6,
      cx + arch,
      baseY - h,
      7.5 + random() * 3.5,
      "#6c8347",
      "#aebf74",
      "rgba(58, 42, 28, 0.78)"
    );
  }

  reedTexture = finalizeTexture(canvas, "storybook-reed-card");
  return reedTexture;
}

/** Hand-painted watercolor + sepia-ink meadow & overhanging riverbank grass tuft card */
export function getGrassTuftCardTexture(): T.CanvasTexture | null {
  if (grassTuftTexture !== undefined) return grassTuftTexture;
  const made = makeCanvas();
  if (!made) {
    grassTuftTexture = null;
    return null;
  }
  const { canvas, ctx } = made;
  const random = seeded(6311);
  const cx = CARD_SIZE * 0.5;
  const baseY = CARD_SIZE - 16;

  // Fan of delicate calligraphic grass blades
  for (let i = 0; i < 16; i++) {
    const t = i / 15 - 0.5;
    const spread = t * 290 + (random() - 0.5) * 35;
    const h = 125 + (1 - Math.abs(t * 1.1)) * 135 + random() * 60;
    drawTaperedBlade(
      ctx,
      cx + t * 120,
      baseY,
      cx + t * 135 + spread * 0.25,
      baseY - h * 0.58,
      cx + spread,
      baseY - h,
      6.5 + random() * 3.5,
      i % 2 === 0 ? "#6f8648" : "#829855",
      i % 2 === 0 ? "#a9bc70" : "#c4cf83",
      "rgba(62, 46, 30, 0.72)"
    );
  }

  // Two tiny meadow clover/wildflower flecks
  const flecks = [
    { x: cx - 54, y: baseY - 165, r: 12 },
    { x: cx + 68, y: baseY - 148, r: 10 },
  ];
  for (const f of flecks) {
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = "#fbf7ec";
    ctx.fill();
    ctx.strokeStyle = "rgba(72, 54, 38, 0.65)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = "#e6b84c";
    ctx.fill();
  }

  grassTuftTexture = finalizeTexture(canvas, "storybook-grass-tuft-card");
  return grassTuftTexture;
}

/** Soft organic watercolor contact shadow wash for boulders, villagers, flora & wildlife */
export function getContactShadowTexture(): T.CanvasTexture | null {
  if (shadowTexture !== undefined) return shadowTexture;
  const made = makeCanvas();
  if (!made) {
    shadowTexture = null;
    return null;
  }
  const { canvas, ctx } = made;
  const half = CARD_SIZE * 0.5;

  // Layered soft periwinkle-sepia watercolor shadow puddle
  const grad = ctx.createRadialGradient(half, half, 12, half, half, half * 0.88);
  grad.addColorStop(0, "rgba(62, 54, 68, 0.52)");
  grad.addColorStop(0.45, "rgba(78, 72, 92, 0.28)");
  grad.addColorStop(0.78, "rgba(92, 86, 108, 0.08)");
  grad.addColorStop(1, "rgba(92, 86, 108, 0.0)");

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.9, 0, Math.PI * 2);
  ctx.fill();

  shadowTexture = finalizeTexture(canvas, "storybook-contact-shadow");
  return shadowTexture;
}

/** Delicate hand-painted watercolor + sepia-indigo concentric water ripple for duck wakes */
export function getWaterRippleTexture(): T.CanvasTexture | null {
  if (rippleTexture !== undefined) return rippleTexture;
  const made = makeCanvas();
  if (!made) {
    rippleTexture = null;
    return null;
  }
  const { canvas, ctx } = made;
  const half = CARD_SIZE * 0.5;

  // Soft outer white paper-highlight wake ring
  ctx.strokeStyle = "rgba(252, 250, 244, 0.72)";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.76, 0, Math.PI * 2);
  ctx.stroke();

  // Broken delicate sepia-indigo dip-pen ripple arcs
  ctx.strokeStyle = "rgba(74, 92, 118, 0.45)";
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  const arcs: Array<[number, number, number]> = [
    [half * 0.82, 0.15, 1.45],
    [half * 0.82, 2.05, 3.65],
    [half * 0.82, 4.15, 5.75],
    [half * 0.56, 0.55, 2.35],
    [half * 0.56, 3.25, 5.15],
  ];
  for (const [r, a0, a1] of arcs) {
    ctx.beginPath();
    ctx.arc(half, half, r, a0, a1);
    ctx.stroke();
  }

  // Inner soft cream highlight arc
  ctx.strokeStyle = "rgba(255, 253, 248, 0.55)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.52, 0.3, 2.6);
  ctx.stroke();

  rippleTexture = finalizeTexture(canvas, "storybook-water-ripple");
  return rippleTexture;
}

/** Soft layered Beatrix Potter watercolor cloud / waterfall mist puff texture */
export function getWatercolorCloudTexture(): T.CanvasTexture | null {
  if (cloudTexture !== undefined) return cloudTexture;
  const made = makeCanvas();
  if (!made) {
    cloudTexture = null;
    return null;
  }
  const { canvas, ctx } = made;
  const s = CARD_SIZE;

  // Soft warm-cream sunlit cloud puffs with faint lavender-ochre lower wash
  const puffs: Array<{ x: number; y: number; r: number; colA: string; colB: string }> = [
    { x: s * 0.32, y: s * 0.56, r: s * 0.24, colA: "rgba(246, 238, 228, 0.55)", colB: "rgba(232, 224, 222, 0)" },
    { x: s * 0.68, y: s * 0.58, r: s * 0.23, colA: "rgba(244, 236, 226, 0.52)", colB: "rgba(232, 224, 222, 0)" },
    { x: s * 0.48, y: s * 0.44, r: s * 0.29, colA: "rgba(255, 252, 246, 0.78)", colB: "rgba(250, 244, 236, 0)" },
    { x: s * 0.58, y: s * 0.50, r: s * 0.25, colA: "rgba(255, 251, 244, 0.68)", colB: "rgba(248, 242, 234, 0)" },
    { x: s * 0.40, y: s * 0.52, r: s * 0.24, colA: "rgba(254, 250, 243, 0.66)", colB: "rgba(248, 242, 234, 0)" },
  ];

  for (const pf of puffs) {
    const g = ctx.createRadialGradient(pf.x, pf.y - pf.r * 0.12, pf.r * 0.08, pf.x, pf.y, pf.r);
    g.addColorStop(0, pf.colA);
    g.addColorStop(0.62, pf.colA.replace(/[\d.]+\)$/, "0.26)"));
    g.addColorStop(1, pf.colB);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pf.x, pf.y, pf.r, 0, Math.PI * 2);
    ctx.fill();
  }

  cloudTexture = finalizeTexture(canvas, "storybook-watercolor-cloud");
  return cloudTexture;
}

const BUTTERFLY_PALETTES = [
  { name: "brimstone", fillA: "#fdf3c6", fillB: "#f2d67c", spot: "#c98b44", tip: "#7d6442" },
  { name: "cabbage", fillA: "#fcfaf2", fillB: "#eee8d5", spot: "#8b7962", tip: "#5a4938" },
  { name: "tortoiseshell", fillA: "#f7cfa8", fillB: "#df9664", spot: "#6b4730", tip: "#4e3525" },
  { name: "meadowblue", fillA: "#dce8f4", fillB: "#a9c4dc", spot: "#687f9a", tip: "#4a5a70" },
] as const;

/**
 * Hand-painted Beatrix Potter butterfly single-side wing card (hinged along x = 0).
 * Draws scalloped forewing + hindwing, transparent watercolor wash, eyespots & sepia veins.
 */
export function getButterflyWingTextures(): Array<T.CanvasTexture | null> {
  if (butterflyTextures !== undefined) return butterflyTextures;
  butterflyTextures = BUTTERFLY_PALETTES.map((pal) => {
    const made = makeCanvas();
    if (!made) return null;
    const { canvas, ctx } = made;
    const s = CARD_SIZE;

    // Forewing (upper right, hinged at left edge x = 22)
    ctx.beginPath();
    ctx.moveTo(24, s * 0.52);
    ctx.bezierCurveTo(s * 0.25, s * 0.10, s * 0.78, s * 0.06, s * 0.92, s * 0.28);
    ctx.bezierCurveTo(s * 0.96, s * 0.44, s * 0.72, s * 0.56, 24, s * 0.56);
    ctx.closePath();

    const fg = ctx.createRadialGradient(s * 0.22, s * 0.45, 20, s * 0.58, s * 0.32, s * 0.65);
    fg.addColorStop(0, pal.fillA);
    fg.addColorStop(0.7, pal.fillB);
    fg.addColorStop(1, pal.tip);
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = "rgba(62, 44, 30, 0.84)";
    ctx.lineWidth = 6;
    ctx.stroke();

    // Hindwing (lower right, gently scalloped)
    ctx.beginPath();
    ctx.moveTo(24, s * 0.55);
    ctx.bezierCurveTo(s * 0.52, s * 0.54, s * 0.78, s * 0.68, s * 0.66, s * 0.84);
    ctx.bezierCurveTo(s * 0.50, s * 0.94, s * 0.16, s * 0.86, 24, s * 0.62);
    ctx.closePath();

    const hg = ctx.createRadialGradient(s * 0.22, s * 0.65, 16, s * 0.46, s * 0.74, s * 0.48);
    hg.addColorStop(0, pal.fillA);
    hg.addColorStop(0.8, pal.fillB);
    hg.addColorStop(1, pal.spot);
    ctx.fillStyle = hg;
    ctx.fill();
    ctx.strokeStyle = "rgba(62, 44, 30, 0.80)";
    ctx.lineWidth = 5.5;
    ctx.stroke();

    // Delicate sepia wing veins
    ctx.strokeStyle = "rgba(68, 48, 34, 0.46)";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    const veins: Array<[number, number, number, number]> = [
      [34, s * 0.50, s * 0.76, s * 0.24],
      [34, s * 0.52, s * 0.82, s * 0.39],
      [34, s * 0.54, s * 0.66, s * 0.50],
      [34, s * 0.58, s * 0.60, s * 0.73],
      [34, s * 0.60, s * 0.44, s * 0.82],
    ];
    for (const [x0, y0, x1, y1] of veins) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.48, x1, y1);
      ctx.stroke();
    }

    // Soft watercolor wing spots
    ctx.fillStyle = pal.spot;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.arc(s * 0.62, s * 0.34, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s * 0.48, s * 0.72, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    return finalizeTexture(canvas, `storybook-butterfly-${pal.name}`);
  });
  return butterflyTextures;
}

/**
 * Builds a 3-plane crossed botanical card fan (0°, 60°, 120°) with a subtle
 * organic bow so painted watercolor flora reads richly from any 360° camera angle.
 */
export function createCrossedCardGeometry(
  width: number,
  height: number,
  planes = 3
): T.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let p = 0; p < planes; p++) {
    const angle = (p / planes) * Math.PI + (p % 2 === 0 ? 0.08 : -0.06);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const baseIdx = p * 6;

    // 3 rows (bottom, mid, top) x 2 cols so cards can gently curve outward
    const rows = [
      { v: 0, y: 0, bow: 0, wScale: 0.92 },
      { v: 0.5, y: height * 0.5, bow: width * 0.055, wScale: 1.0 },
      { v: 1, y: height, bow: width * 0.09, wScale: 1.04 },
    ];

    for (const row of rows) {
      for (const side of [-1, 1]) {
        const lx = side * width * 0.5 * row.wScale;
        const lz = row.bow * (p % 2 === 0 ? 1 : -1);
        const wx = lx * cos - lz * sin;
        const wz = lx * sin + lz * cos;
        positions.push(wx, row.y, wz);
        // Upward-biased normal for soft, painterly skylight shading
        normals.push(-sin * 0.25, 0.94, cos * 0.25);
        uvs.push(side < 0 ? 0 : 1, row.v);
      }
    }

    // Bottom quad
    indices.push(baseIdx + 0, baseIdx + 1, baseIdx + 3);
    indices.push(baseIdx + 0, baseIdx + 3, baseIdx + 2);
    // Top quad
    indices.push(baseIdx + 2, baseIdx + 3, baseIdx + 5);
    indices.push(baseIdx + 2, baseIdx + 5, baseIdx + 4);
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export interface WatercolorCardUniforms {
  [uniform: string]: T.IUniform;
  uMap: { value: T.Texture };
  uDusk: { value: number };
  uTime: { value: number };
  uSway: { value: number };
}

/**
 * Alpha-tested Beatrix Potter watercolor card material with unified screen-space
 * cold-press paper tooth, warm sunlit / periwinkle dusk grading, and gentle wind sway.
 */
export function createWatercolorCardMaterial(options: {
  map: T.Texture | null;
  dusk?: boolean;
  sway?: number;
}): {
  material: T.ShaderMaterial;
  uniforms: WatercolorCardUniforms;
} {
  const uniforms: WatercolorCardUniforms = {
    uMap: { value: options.map ?? getFallbackTexture() },
    uDusk: { value: options.dusk ? 1 : 0 },
    uTime: { value: 0 },
    uSway: { value: options.sway ?? 0.04 },
  };

  const material = new T.ShaderMaterial({
    uniforms,
    side: T.DoubleSide,
    transparent: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSway;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec3 pos = position;
        vec4 worldBase = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          worldBase = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif
        float phase = worldBase.x * 0.65 + worldBase.z * 0.51;
        float bend = (sin(uTime * 1.85 + phase) * 0.65 + sin(uTime * 3.1 + phase * 1.7) * 0.35) * uSway;
        float h = uv.y * uv.y;
        pos.x += bend * h;
        pos.z += bend * 0.45 * h;

        vec4 worldPos = vec4(pos, 1.0);
        #ifdef USE_INSTANCING
          worldPos = instanceMatrix * worldPos;
        #endif
        worldPos = modelMatrix * worldPos;
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uDusk;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.38) discard;

        // Unified screen-space cold-press cotton paper tooth
        vec2 paperPx = gl_FragCoord.xy * 0.24;
        float paperGrain = vnoise(paperPx) * 0.65 + vnoise(paperPx * 2.7 + vec2(5.1, 8.3)) * 0.35;
        float tooth = (paperGrain - 0.5) * 0.10;

        // Subtle warm-to-cool vertical watercolor shading (slightly grounded near soil)
        float rootShade = mix(0.86, 1.04, smoothstep(0.0, 0.55, vUv.y));
        vec3 col = tex.rgb * rootShade * (1.0 + tooth);

        // Dusk periwinkle glaze matching watercolor3D.ts
        col *= mix(vec3(1.01, 1.0, 0.97), vec3(0.56, 0.59, 0.78), uDusk);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  return { material, uniforms };
}

const standeeTextureCache = new Map<string, T.Texture>();
const standeeTexturePromises = new Map<string, Promise<T.Texture | null>>();

/** Non-suspending texture loader for Nano Banana watercolor cutouts (SSR/jsdom safe). */
export function loadStandeeTexture(url: string): Promise<T.Texture | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const cached = standeeTextureCache.get(url);
  if (cached) return Promise.resolve(cached);
  const pending = standeeTexturePromises.get(url);
  if (pending) return pending;

  const loader = new T.TextureLoader();
  const promise = new Promise<T.Texture | null>((resolve) => {
    try {
      loader.load(
        url,
        (tex) => {
          tex.colorSpace = T.SRGBColorSpace;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          standeeTextureCache.set(url, tex);
          standeeTexturePromises.delete(url);
          resolve(tex);
        },
        undefined,
        () => {
          standeeTexturePromises.delete(url);
          resolve(null);
        }
      );
    } catch {
      standeeTexturePromises.delete(url);
      resolve(null);
    }
  });
  standeeTexturePromises.set(url, promise);
  return promise;
}

export function getCachedStandeeTexture(url: string): T.Texture | null {
  return standeeTextureCache.get(url) ?? null;
}

export interface StandeeUniforms {
  [uniform: string]: T.IUniform;
  uMap: { value: T.Texture };
  uDusk: { value: number };
  uFlip: { value: number };
}

/**
 * 2.5D Beatrix Potter watercolor cutout standee material.
 * Renders crisp alpha-tested Nano Banana illustrations with unified screen-space
 * cold-press cotton paper tooth, warm sunlit/dusk grading, and horizontal flip.
 */
export function createStandeeMaterial(options: {
  map: T.Texture | null;
  dusk?: boolean;
  flip?: number;
}): {
  material: T.ShaderMaterial;
  uniforms: StandeeUniforms;
} {
  const uniforms: StandeeUniforms = {
    uMap: { value: options.map ?? getFallbackTexture() },
    uDusk: { value: options.dusk ? 1 : 0 },
    uFlip: { value: options.flip ?? 1 },
  };

  const material = new T.ShaderMaterial({
    uniforms,
    side: T.DoubleSide,
    transparent: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uDusk;
      uniform float uFlip;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 uv = vec2(uFlip < 0.0 ? 1.0 - vUv.x : vUv.x, vUv.y);
        vec4 tex = texture2D(uMap, uv);
        if (tex.a < 0.32) discard;

        // Unified screen-space cold-press cotton paper tooth matching meadow & 3D models
        vec2 paperPx = gl_FragCoord.xy * 0.24;
        float paperGrain = vnoise(paperPx) * 0.65 + vnoise(paperPx * 2.7 + vec2(5.1, 8.3)) * 0.35;
        float tooth = (paperGrain - 0.5) * 0.08;

        vec3 col = tex.rgb * (1.0 + tooth);
        col *= mix(vec3(1.01, 1.0, 0.97), vec3(0.56, 0.59, 0.78), uDusk);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  return { material, uniforms };
}


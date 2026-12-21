/**
 * Procedural hand-inked watercolor surface textures for the village engine.
 *
 * Zero external dependencies: each texture is painted at startup with the 2D
 * Canvas API using a deterministic seeded PRNG, so every run yields the exact
 * same coastal storybook pigment washes, walnut dip-pen lines, and moss dabs.
 *
 * Fully SSR / Node / headless-safe — if there is no DOM or no 2D context, each
 * texture falls back to a 1x1 `THREE.DataTexture` with the same wrap/color
 * settings so tests and server rendering never crash.
 */

import * as THREE from "three";

type Rng = () => number;
type Rgb = readonly [number, number, number];
type Point = readonly [number, number];

/** Dark walnut / sepia dip-pen ink. */
const INK: Rgb = [44, 34, 27];
/** Deep walnut mortar & seam ink. */
const WALNUT: Rgb = [52, 39, 30];

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Deterministic PRNG & small utilities
// ---------------------------------------------------------------------------

/** Mulberry32 — fast, deterministic 32-bit seeded PRNG. */
function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function range(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng();
}

function randInt(rng: Rng, min: number, max: number): number {
  return Math.floor(range(rng, min, max + 0.999999));
}

function pick<T>(rng: Rng, values: readonly T[]): T {
  return values[Math.floor(rng() * values.length) % values.length] as T;
}

function css(color: Rgb, alpha = 1): string {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

function mixColor(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

// ---------------------------------------------------------------------------
// Canvas path & wash helpers
// ---------------------------------------------------------------------------

/**
 * Draw `draw` at every wrapped offset needed so a shape straddling an edge
 * repeats cleanly on the opposite edge for tileable textures.
 */
function forWrapped(
  ctx: CanvasRenderingContext2D,
  size: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  draw: () => void
): void {
  const offsetsX = [0];
  if (minX < 0) offsetsX.push(size);
  if (maxX > size) offsetsX.push(-size);
  const offsetsY = [0];
  if (minY < 0) offsetsY.push(size);
  if (maxY > size) offsetsY.push(-size);

  for (const ox of offsetsX) {
    for (const oy of offsetsY) {
      ctx.save();
      ctx.translate(ox, oy);
      draw();
      ctx.restore();
    }
  }
}

/** Soft translucent radial watercolor bloom. */
function paintBloom(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: Rgb,
  alpha: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / Math.max(rx, 0.001));
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  gradient.addColorStop(0, css(color, alpha));
  gradient.addColorStop(0.5, css(color, alpha * 0.58));
  gradient.addColorStop(1, css(color, 0));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Scatter wrapped translucent blooms across a tileable canvas. */
function paintWrappedBlooms(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng,
  palette: readonly Rgb[],
  count: number,
  minRadius: number,
  maxRadius: number,
  minAlpha: number,
  maxAlpha: number
): void {
  for (let i = 0; i < count; i += 1) {
    const color = pick(rng, palette);
    const x = range(rng, 0, size);
    const y = range(rng, 0, size);
    const rx = range(rng, minRadius, maxRadius);
    const ry = rx * range(rng, 0.55, 1.15);
    const alpha = range(rng, minAlpha, maxAlpha);
    forWrapped(ctx, size, x - rx, y - ry, x + rx, y + ry, () => {
      paintBloom(ctx, x, y, rx, ry, color, alpha);
    });
  }
}

/** Tiny cold-press paper speckles. */
function paintStipple(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng,
  count: number,
  dark: Rgb,
  light: Rgb,
  maxAlpha: number
): void {
  for (let i = 0; i < count; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 0, size);
    const s = rng() < 0.82 ? 1 : 2;
    ctx.fillStyle = css(rng() < 0.55 ? dark : light, range(rng, 0.02, maxAlpha));
    ctx.fillRect(x, y, s, s);
  }
}

/** Trace a closed smooth curve through a ring of points. */
function closedSmoothPath(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[]
): void {
  const count = points.length;
  if (count < 3) return;
  const last = points[count - 1] as Point;
  const first = points[0] as Point;
  ctx.beginPath();
  ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
  for (let i = 0; i < count; i += 1) {
    const point = points[i] as Point;
    const next = points[(i + 1) % count] as Point;
    ctx.quadraticCurveTo(
      point[0],
      point[1],
      (point[0] + next[0]) * 0.5,
      (point[1] + next[1]) * 0.5
    );
  }
  ctx.closePath();
}

/** Trace an open polyline. */
function tracePolyline(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[]
): void {
  const first = points[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i] as Point;
    ctx.lineTo(point[0], point[1]);
  }
}

/**
 * Generate a wobbly rounded-rectangle ring of points using a superellipse.
 * Higher `cornerPower` means squarer corners; `wobble` adds organic jitter.
 */
function blobPoints(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  rng: Rng,
  count: number,
  cornerPower: number,
  wobble: number
): Point[] {
  const points: Point[] = [];
  const phase = range(rng, 0, TAU);
  const exponent = 2 / cornerPower;
  for (let i = 0; i < count; i += 1) {
    const angle = phase + (i / count) * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const sx = Math.sign(cos) * Math.pow(Math.abs(cos), exponent);
    const sy = Math.sign(sin) * Math.pow(Math.abs(sin), exponent);
    const jitter = 1 + range(rng, -wobble, wobble);
    points.push([cx + sx * halfW * jitter, cy + sy * halfH * jitter]);
  }
  return points;
}

/**
 * A smooth periodic wave (integer harmonics) for seams, grain and thatch
 * bands, guaranteeing the left and right edges of a texture match.
 */
function makePeriodicWave(
  rng: Rng,
  size: number,
  amplitude: number,
  harmonics: number
): (x: number) => number {
  const terms: Array<{ k: number; a: number; phase: number }> = [];
  for (let k = 1; k <= harmonics; k += 1) {
    terms.push({
      k,
      a: (amplitude / k) * range(rng, 0.55, 1.25),
      phase: range(rng, 0, TAU),
    });
  }
  return (x: number) => {
    let value = 0;
    for (const term of terms) {
      value +=
        Math.sin((x / size) * TAU * term.k + term.phase) * term.a;
    }
    return value;
  };
}

/** Sample a periodic wave as a polyline spanning the full tile width. */
function samplePeriodicWave(
  size: number,
  baseY: number,
  wave: (x: number) => number,
  steps: number
): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const x = (i / steps) * size;
    points.push([x, baseY + wave(x)]);
  }
  return points;
}

/**
 * Jagged rock boundary across the tile width: random offsets at evenly spaced
 * vertices with the first and last vertices identical for horizontal wrap.
 */
function jaggedBoundary(
  rng: Rng,
  size: number,
  baseY: number,
  amplitude: number,
  segments: number
): Point[] {
  const offsets: number[] = [];
  for (let i = 0; i < segments; i += 1) {
    offsets.push(baseY + range(rng, -amplitude, amplitude));
  }
  const points: Point[] = [[0, offsets[0] as number]];
  for (let i = 1; i <= segments; i += 1) {
    points.push([
      (i / segments) * size,
      offsets[i % segments] as number,
    ]);
  }
  return points;
}

// ---------------------------------------------------------------------------
// 1. Stone — warm limestone courses with walnut mortar and moss
// ---------------------------------------------------------------------------

const STONE_BASE: Rgb = [223, 207, 176];
const STONE_WASHES: readonly Rgb[] = [
  [212, 199, 176],
  [203, 188, 162],
  [220, 202, 167],
  [196, 177, 148],
  [211, 184, 139],
  [207, 194, 170],
  [189, 173, 152],
  [217, 201, 172],
  [201, 181, 150],
];
const SAGE: Rgb = [124, 141, 96];
const OLIVE: Rgb = [110, 126, 82];
const MOSS_LIGHT: Rgb = [144, 155, 106];
const MOSS_PALETTE: readonly Rgb[] = [SAGE, OLIVE, MOSS_LIGHT];

function paintStone(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.fillStyle = css(STONE_BASE);
  ctx.fillRect(0, 0, size, size);

  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [238, 223, 192],
      [204, 178, 134],
      [226, 207, 170],
      [183, 164, 137],
      [214, 191, 154],
    ],
    34,
    36,
    130,
    0.07,
    0.2
  );
  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [96, 79, 60],
      [131, 111, 84],
    ],
    14,
    26,
    86,
    0.04,
    0.1
  );

  const rows = 8;
  const rowH = size / rows;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (let row = 0; row < rows; row += 1) {
    const widths: number[] = [];
    let total = 0;
    while (total < size) {
      const w = range(rng, 50, 108);
      widths.push(w);
      total += w;
    }
    const widthScale = size / total;
    let x = range(rng, 0, size);

    for (const rawWidth of widths) {
      const w = rawWidth * widthScale;
      const gap = range(rng, 3.5, 7);
      const y = row * rowH + gap * 0.5 + range(rng, -2.2, 2.2);
      const h = rowH - gap + range(rng, -1.8, 1.8);
      const cx = x + w * 0.5;
      const cy = y + h * 0.5;
      const points = blobPoints(
        cx,
        cy,
        Math.max(8, w * 0.5 - 2.6),
        Math.max(7, h * 0.5 - 1.5),
        rng,
        randInt(rng, 12, 16),
        range(rng, 3, 4.4),
        0.075
      );

      const wash = pick(rng, STONE_WASHES);
      const inkWidth = range(rng, 2.3, 4);
      const inkAlpha = range(rng, 0.64, 0.86);
      const mottleColor = pick<Rgb>(rng, [
        [168, 142, 106],
        [239, 226, 196],
        [152, 133, 110],
        [228, 196, 146],
      ]);
      const mottleX = cx + range(rng, -w * 0.22, w * 0.22);
      const mottleY = cy + range(rng, -h * 0.18, h * 0.18);
      const mottleR = range(rng, w * 0.18, w * 0.42);
      const mottleAlpha = range(rng, 0.14, 0.3);
      const outlineBounds = [
        x - w * 0.25,
        row * rowH - 8,
        x + w * 1.25,
        row * rowH + rowH + 8,
      ] as const;

      forWrapped(
        ctx,
        size,
        outlineBounds[0],
        outlineBounds[1],
        outlineBounds[2],
        outlineBounds[3],
        () => {
          closedSmoothPath(ctx, points);
          ctx.fillStyle = css(wash);
          ctx.fill();

          // Soft directional watercolor shading inside the stone.
          const gradient = ctx.createLinearGradient(
            cx - w * 0.5,
            cy - h * 0.5,
            cx + w * 0.5,
            cy + h * 0.5
          );
          gradient.addColorStop(0, css([255, 247, 228], 0.2));
          gradient.addColorStop(0.52, css([255, 255, 255], 0));
          gradient.addColorStop(1, css([82, 64, 46], 0.17));
          closedSmoothPath(ctx, points);
          ctx.fillStyle = gradient;
          ctx.fill();

          // Pigment mottling clipped to the stone.
          ctx.save();
          closedSmoothPath(ctx, points);
          ctx.clip();
          paintBloom(
            ctx,
            mottleX,
            mottleY,
            mottleR,
            mottleR * 0.72,
            mottleColor,
            mottleAlpha
          );
          ctx.restore();

          // Hand-inked walnut mortar outline, double pass for line weight.
          closedSmoothPath(ctx, points);
          ctx.strokeStyle = css(WALNUT, inkAlpha);
          ctx.lineWidth = inkWidth;
          ctx.stroke();
          ctx.strokeStyle = css(INK, inkAlpha * 0.32);
          ctx.lineWidth = inkWidth * 0.55;
          ctx.stroke();
        }
      );

      // Occasional sage-moss dabs tucked into the mortar crevice.
      if (rng() < 0.44) {
        const onLeft = rng() < 0.5;
        const mossBaseX = onLeft
          ? x + range(rng, 1, 11)
          : x + w - range(rng, 1, 11);
        const mossBaseY = row * rowH + rowH - range(rng, 0, 5);
        const dabCount = randInt(rng, 2, 4);
        const dabs = Array.from({ length: dabCount }, () => ({
          dx: range(rng, -5, 5),
          dy: range(rng, -3.5, 3),
          r: range(rng, 1.6, 4.2),
          color: pick(rng, MOSS_PALETTE),
          alpha: range(rng, 0.32, 0.56),
        }));
        forWrapped(
          ctx,
          size,
          mossBaseX - 10,
          mossBaseY - 8,
          mossBaseX + 10,
          mossBaseY + 8,
          () => {
            for (const dab of dabs) {
              ctx.fillStyle = css(dab.color, dab.alpha);
              ctx.beginPath();
              ctx.ellipse(
                mossBaseX + dab.dx,
                mossBaseY + dab.dy,
                dab.r,
                dab.r * 0.72,
                0,
                0,
                TAU
              );
              ctx.fill();
            }
          }
        );
      }

      // Fine hairline crack across some stones.
      if (rng() < 0.3) {
        const crack: Point[] = [];
        let px = cx + range(rng, -w * 0.28, w * 0.24);
        let py = cy - h * 0.24 + range(rng, -h * 0.08, h * 0.12);
        crack.push([px, py]);
        const steps = randInt(rng, 3, 5);
        for (let s = 0; s < steps; s += 1) {
          px += range(rng, -w * 0.11, w * 0.14);
          py += range(rng, h * 0.05, h * 0.14);
          crack.push([
            Math.min(cx + w * 0.42, Math.max(cx - w * 0.42, px)),
            Math.min(cy + h * 0.36, Math.max(cy - h * 0.36, py)),
          ]);
        }
        const crackAlpha = range(rng, 0.24, 0.46);
        const crackWidth = range(rng, 0.9, 1.5);
        forWrapped(
          ctx,
          size,
          cx - w * 0.5,
          cy - h * 0.45,
          cx + w * 0.5,
          cy + h * 0.45,
          () => {
            tracePolyline(ctx, crack);
            ctx.strokeStyle = css([74, 56, 41], crackAlpha);
            ctx.lineWidth = crackWidth;
            ctx.stroke();
          }
        );
      }

      x += w;
    }
  }

  paintStipple(ctx, size, rng, 2800, [72, 56, 40], [255, 245, 222], 0.09);
}

// ---------------------------------------------------------------------------
// 2. Plaster — cream cotton plaster with translucent blooms and stipple
// ---------------------------------------------------------------------------

function paintPlaster(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.fillStyle = css([243, 232, 210]);
  ctx.fillRect(0, 0, size, size);

  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [250, 243, 227],
      [236, 222, 195],
      [245, 229, 200],
      [231, 214, 186],
      [247, 236, 214],
      [229, 219, 204],
    ],
    32,
    24,
    104,
    0.07,
    0.2
  );

  // Layered translucent pigment blooms and subtle rose/sage undertones.
  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [214, 188, 144],
      [204, 179, 142],
      [199, 183, 155],
      [225, 197, 171],
    ],
    16,
    18,
    72,
    0.05,
    0.13
  );

  // Ochre damp-staining streaks hanging downward.
  for (let i = 0; i < 14; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 0, size);
    const rx = range(rng, 12, 40);
    const ry = range(rng, 30, 82);
    const alpha = range(rng, 0.05, 0.13);
    const color = pick<Rgb>(rng, [
      [184, 144, 92],
      [197, 162, 108],
      [158, 141, 102],
      [171, 128, 94],
    ]);
    forWrapped(ctx, size, x - rx, y - ry, x + rx, y + ry, () => {
      paintBloom(ctx, x, y, rx, ry, color, alpha);
    });
  }

  // Soft tide rings where a wash pooled and dried.
  for (let i = 0; i < 9; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 0, size);
    const r = range(rng, 10, 30);
    const alpha = range(rng, 0.04, 0.09);
    const color = pick<Rgb>(rng, [
      [178, 150, 110],
      [198, 177, 142],
      [150, 139, 116],
    ]);
    const startAngle = range(rng, 0, TAU);
    const endAngle = startAngle + range(rng, 1.2, TAU);
    const ringWidth = range(rng, 1, 2.4);
    forWrapped(ctx, size, x - r - 2, y - r - 2, x + r + 2, y + r + 2, () => {
      ctx.beginPath();
      ctx.arc(x, y, r, startAngle, endAngle);
      ctx.strokeStyle = css(color, alpha);
      ctx.lineWidth = ringWidth;
      ctx.stroke();
    });
  }

  // Tiny hand-inked hairlines and plaster crazing.
  for (let i = 0; i < 16; i += 1) {
    const points: Point[] = [];
    let px = range(rng, 0, size);
    let py = range(rng, 0, size);
    points.push([px, py]);
    const steps = randInt(rng, 2, 4);
    for (let s = 0; s < steps; s += 1) {
      px += range(rng, -16, 16);
      py += range(rng, -14, 14);
      points.push([px, py]);
    }
    const alpha = range(rng, 0.14, 0.28);
    const width = range(rng, 0.7, 1.2);
    const minX = Math.min(...points.map((p) => p[0])) - 2;
    const maxX = Math.max(...points.map((p) => p[0])) + 2;
    const minY = Math.min(...points.map((p) => p[1])) - 2;
    const maxY = Math.max(...points.map((p) => p[1])) + 2;
    forWrapped(ctx, size, minX, minY, maxX, maxY, () => {
      tracePolyline(ctx, points);
      ctx.strokeStyle = css([96, 79, 59], alpha);
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.stroke();
    });
  }

  paintStipple(ctx, size, rng, 3800, [132, 111, 82], [255, 250, 236], 0.09);
}

// ---------------------------------------------------------------------------
// 3. Thatch — honey straw tufts over shadowed courses
// ---------------------------------------------------------------------------

const STRAW_COLORS: readonly Rgb[] = [
  [224, 185, 104],
  [200, 146, 63],
  [237, 209, 141],
  [184, 140, 72],
  [212, 164, 80],
  [138, 100, 47],
  [244, 221, 158],
];

function paintThatch(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.fillStyle = css([214, 172, 94]);
  ctx.fillRect(0, 0, size, size);

  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [232, 198, 126],
      [201, 153, 72],
      [241, 214, 152],
      [184, 137, 62],
      [206, 164, 84],
    ],
    28,
    22,
    96,
    0.08,
    0.2
  );

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Soft shadow bands between thatch layers.
  const layers = 5;
  const layerH = size / layers;
  for (let layer = 0; layer < layers; layer += 1) {
    const baseY = (layer + range(rng, 0.28, 0.74)) * layerH;
    const wave = makePeriodicWave(rng, size, range(rng, 4, 8), 2);
    const shadowPoints = samplePeriodicWave(size, baseY, wave, 28);
    const highlightPoints: Point[] = shadowPoints.map(([px, py]) => [
      px,
      py + range(rng, 4, 7),
    ]);
    const shadowWidth = range(rng, 10, 17);
    const highlightWidth = range(rng, 3, 6);
    forWrapped(
      ctx,
      size,
      0,
      baseY - 22,
      size,
      baseY + 24,
      () => {
        tracePolyline(ctx, shadowPoints);
        ctx.strokeStyle = css([98, 69, 32], 0.17);
        ctx.lineWidth = shadowWidth;
        ctx.stroke();
        tracePolyline(ctx, highlightPoints);
        ctx.strokeStyle = css([250, 226, 160], 0.15);
        ctx.lineWidth = highlightWidth;
        ctx.stroke();
      }
    );
  }

  // Overlapping downward-sweeping hand-inked straw tufts.
  const tuftLayers = 6;
  for (let layer = 0; layer < tuftLayers; layer += 1) {
    const count = 34 + layer * 3;
    for (let i = 0; i < count; i += 1) {
      const x = range(rng, 0, size);
      const y = range(rng, -8, size + 8);
      const length = range(rng, 19, 44);
      const sway = range(rng, -12, 12);
      const lean = range(rng, -8, 8);
      const controlX = x + sway * 0.45;
      const controlY = y + length * 0.48;
      const endX = x + lean;
      const endY = y + length;
      const inkTuft = rng() < 0.2;
      const color: Rgb = inkTuft
        ? pick<Rgb>(rng, [
            [68, 49, 30],
            [86, 61, 34],
            [54, 40, 27],
          ])
        : pick(rng, STRAW_COLORS);
      const alpha = inkTuft
        ? range(rng, 0.3, 0.55)
        : range(rng, 0.42, 0.84);
      const width = range(rng, 1.1, 2.3);
      const minX = Math.min(x, controlX, endX) - 4;
      const maxX = Math.max(x, controlX, endX) + 4;
      forWrapped(
        ctx,
        size,
        minX,
        y - 4,
        maxX,
        endY + 4,
        () => {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(controlX, controlY, endX, endY);
          ctx.strokeStyle = css(color, alpha);
          ctx.lineWidth = width;
          ctx.stroke();
        }
      );

      // Forked secondary straw blade on some tufts.
      if (rng() < 0.4) {
        const forkAngle = range(rng, -0.6, 0.6);
        const forkX = endX + Math.sin(forkAngle) * range(rng, 6, 14);
        const forkY = endY + Math.cos(forkAngle) * range(rng, 6, 14);
        const forkAlpha = alpha * 0.8;
        const forkWidth = width * 0.8;
        forWrapped(
          ctx,
          size,
          Math.min(endX, forkX) - 4,
          endY - 4,
          Math.max(endX, forkX) + 4,
          forkY + 4,
          () => {
            ctx.beginPath();
            ctx.moveTo(endX, endY);
            ctx.quadraticCurveTo(
              endX + (forkX - endX) * 0.3,
              endY + (forkY - endY) * 0.65,
              forkX,
              forkY
            );
            ctx.strokeStyle = css(color, forkAlpha);
            ctx.lineWidth = forkWidth;
            ctx.stroke();
          }
        );
      }
    }
  }

  // Mossy-olive weathering streaks.
  for (let i = 0; i < 18; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 0, size);
    const length = range(rng, 22, 58);
    const bend = range(rng, -8, 8);
    const color = pick<Rgb>(rng, [SAGE, OLIVE, [146, 148, 90], [120, 133, 78]]);
    const alpha = range(rng, 0.1, 0.22);
    const width = range(rng, 3.5, 8);
    forWrapped(
      ctx,
      size,
      Math.min(x, x + bend) - 8,
      y - 8,
      Math.max(x, x + bend) + 8,
      y + length + 8,
      () => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + bend * 0.2, y + length * 0.5, x + bend, y + length);
        ctx.strokeStyle = css(color, alpha);
        ctx.lineWidth = width;
        ctx.stroke();
      }
    );
  }

  paintStipple(ctx, size, rng, 1800, [105, 76, 36], [252, 230, 168], 0.08);
}

// ---------------------------------------------------------------------------
// 3b. Meadow — pooled watercolor grass wash with painterly blades & flowers
// ---------------------------------------------------------------------------

const MEADOW_BASE: Rgb = [184, 198, 128];
const MEADOW_BLADE_COLORS: readonly Rgb[] = [
  [112, 130, 68],
  [148, 162, 86],
  [238, 234, 174],
  [98, 116, 60],
  [192, 198, 122],
  [168, 178, 98],
];
const MEADOW_BLOOM_COLORS: readonly Rgb[] = [
  [252, 248, 224],
  [244, 228, 142],
  [238, 208, 198],
];

function paintMeadow(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.fillStyle = css(MEADOW_BASE);
  ctx.fillRect(0, 0, size, size);

  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [214, 220, 160],
      [144, 168, 94],
      [232, 232, 186],
      [116, 142, 78],
      [190, 204, 132],
      [96, 124, 70],
    ],
    46,
    42,
    220,
    0.16,
    0.34
  );

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Loose brush-stroke grass blades clustered in wind-swept tufts.
  const tuftCount = 38;
  for (let tuft = 0; tuft < tuftCount; tuft += 1) {
    const cx = range(rng, 0, size);
    const cy = range(rng, 0, size);
    const bladesInTuft = randInt(rng, 8, 15);
    const tuftColor = pick(rng, MEADOW_BLADE_COLORS);
    for (let b = 0; b < bladesInTuft; b += 1) {
      const x = cx + range(rng, -8, 8);
      const y = cy + range(rng, -5, 5);
      const length = range(rng, 13, 38);
      const lean = range(rng, -13, 13);
      const width = range(rng, 1.2, 3.2);
      const alpha = range(rng, 0.22, 0.48);
      const color = rng() < 0.7 ? tuftColor : pick(rng, MEADOW_BLADE_COLORS);
      const minX = x + Math.min(0, lean) - 3;
      const maxX = x + Math.max(0, lean) + 3;
      const minY = y - length - 3;
      const maxY = y + 3;
      forWrapped(ctx, size, minX, minY, maxX, maxY, () => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(
          x + lean * 0.45,
          y - length * 0.55,
          x + lean,
          y - length
        );
        ctx.strokeStyle = css(color, alpha);
        ctx.lineWidth = width;
        ctx.stroke();
      });
    }
  }

  // Tiny clover washes and scattered meadow wildflower dots.
  for (let i = 0; i < 44; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 0, size);
    const r = range(rng, 5, 16);
    const color = pick(rng, [
      [120, 142, 72] as Rgb,
      [150, 168, 88] as Rgb,
      [230, 224, 160] as Rgb,
    ]);
    const alpha = range(rng, 0.12, 0.24);
    forWrapped(ctx, size, x - r - 2, y - r * 0.8 - 2, x + r + 2, y + r * 0.8 + 2, () => {
      paintBloom(ctx, x, y, r, r * 0.72, color, alpha);
    });
  }
  for (let i = 0; i < 48; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 0, size);
    const petalCount = randInt(rng, 3, 5);
    const color = pick(rng, MEADOW_BLOOM_COLORS);
    const petalR = range(rng, 2, 3.8);
    const alpha = range(rng, 0.65, 0.9);
    const spread = range(rng, 2.5, 6.5);
    forWrapped(
      ctx,
      size,
      x - spread - petalR - 1,
      y - spread - petalR - 1,
      x + spread + petalR + 1,
      y + spread + petalR + 1,
      () => {
        for (let p = 0; p < petalCount; p += 1) {
          const angle = (p / petalCount) * TAU + i;
          ctx.fillStyle = css(color, alpha);
          ctx.beginPath();
          ctx.arc(
            x + Math.cos(angle) * spread,
            y + Math.sin(angle) * spread * 0.7,
            petalR,
            0,
            TAU
          );
          ctx.fill();
        }
      }
    );
  }

  paintStipple(ctx, size, rng, 2600, [76, 94, 48], [255, 250, 228], 0.09);
}

// ---------------------------------------------------------------------------
// 4. Shingle — scalloped terracotta & weathered slate roof tiles
// ---------------------------------------------------------------------------

const SHINGLE_WASHES: readonly Rgb[] = [
  [178, 102, 74],
  [166, 89, 68],
  [190, 118, 84],
  [152, 82, 64],
  [196, 130, 94],
  [171, 108, 84],
  [116, 121, 118],
  [104, 111, 110],
  [124, 124, 112],
  [140, 110, 92],
];

const LICHEN_PALETTE: readonly Rgb[] = [
  [166, 176, 132],
  [140, 152, 104],
  [181, 182, 134],
  [154, 163, 112],
];

function shinglePath(
  ctx: CanvasRenderingContext2D,
  x0: number,
  top: number,
  x1: number,
  bottom: number,
  corner: number,
  bulge: number
): void {
  ctx.beginPath();
  ctx.moveTo(x0, top);
  ctx.lineTo(x1, top);
  ctx.lineTo(x1, bottom - corner);
  ctx.quadraticCurveTo(x1, bottom, x1 - corner, bottom);
  ctx.quadraticCurveTo((x0 + x1) * 0.5, bottom + bulge, x0 + corner, bottom);
  ctx.quadraticCurveTo(x0, bottom, x0, bottom - corner);
  ctx.closePath();
}

function shingleBottomEdge(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  bottom: number,
  corner: number,
  bulge: number
): void {
  ctx.beginPath();
  ctx.moveTo(x1, bottom - corner);
  ctx.quadraticCurveTo(x1, bottom, x1 - corner, bottom);
  ctx.quadraticCurveTo((x0 + x1) * 0.5, bottom + bulge, x0 + corner, bottom);
  ctx.quadraticCurveTo(x0, bottom, x0, bottom - corner);
}

function paintShingle(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.fillStyle = css([168, 104, 76]);
  ctx.fillRect(0, 0, size, size);
  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [196, 128, 92],
      [142, 84, 64],
      [208, 142, 102],
      [154, 96, 74],
    ],
    14,
    28,
    80,
    0.1,
    0.2
  );

  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const rows = 6;
  const rowH = size / rows;

  // Draw bottom rows first so upper rows overlap their top edges.
  for (let row = rows - 1; row >= 0; row -= 1) {
    const widths: number[] = [];
    let total = 0;
    while (total < size) {
      const w = range(rng, 30, 48);
      widths.push(w);
      total += w;
    }
    const widthScale = size / total;
    let x = range(rng, 0, size);

    for (const rawWidth of widths) {
      const w = rawWidth * widthScale;
      const tileHeight = rowH + range(rng, 2, 10);
      const top = row * rowH - 4 + range(rng, -1.5, 1.5);
      const bottom = row * rowH + tileHeight;
      const x0 = x + 1.5 + range(rng, -1.5, 1.5);
      const x1 = x + w - 1.5 + range(rng, -1.5, 1.5);
      const corner = Math.min(w * 0.24, 10);
      const bulge = range(rng, 1.5, 5);
      const wash = mixColor(pick(rng, SHINGLE_WASHES), [190, 120, 88], 0.58);
      const inkWidth = range(rng, 1.4, 2.4);
      const inkAlpha = range(rng, 0.07, 0.16);
      const dashGap = range(rng, 12, 28);
      const shadeAlpha = range(rng, 0.04, 0.1);
      const blotchX = (x0 + x1) * 0.5 + range(rng, -w * 0.15, w * 0.15);

      const blockMinX = Math.min(x0, x1) - 6;
      const blockMaxX = Math.max(x0, x1) + 6;
      const blockMinY = top - 4;
      const blockMaxY = bottom + bulge + 8;

      forWrapped(
        ctx,
        size,
        blockMinX,
        blockMinY,
        blockMaxX,
        blockMaxY,
        () => {
          shinglePath(ctx, x0, top, x1, bottom, corner, bulge);
          ctx.fillStyle = css(wash, 0.72);
          ctx.fill();

          const gradient = ctx.createLinearGradient(x0, top, x0, bottom);
          gradient.addColorStop(0, css([70, 44, 32], shadeAlpha));
          gradient.addColorStop(0.42, css([255, 244, 224], 0.04));
          gradient.addColorStop(0.84, css([255, 246, 230], 0.07));
          gradient.addColorStop(1, css([62, 40, 28], shadeAlpha * 0.7));
          shinglePath(ctx, x0, top, x1, bottom, corner, bulge);
          ctx.fillStyle = gradient;
          ctx.fill();

          // Soft pigment blotch clipped to the tile.
          ctx.save();
          shinglePath(ctx, x0, top, x1, bottom, corner, bulge);
          ctx.clip();
          paintBloom(
            ctx,
            blotchX,
            top + tileHeight * 0.55,
            w * 0.54,
            rowH * 0.38,
            wash,
            0.14
          );
          ctx.restore();

          // Painted wash roof: no per-tile outline box. Only a soft broken
          // dry-brush scallop shadow hints at overlapping clay tiles.
          ctx.save();
          ctx.setLineDash([range(rng, 10, 28), dashGap]);
          shingleBottomEdge(ctx, x0, x1, bottom, corner, bulge);
          ctx.strokeStyle = css(WALNUT, inkAlpha);
          ctx.lineWidth = inkWidth;
          ctx.stroke();
          ctx.restore();
        }
      );

      // Occasional lichen / moss flecks clustered on a tile.
      if (rng() < 0.34) {
        const fleckCount = randInt(rng, 2, 4);
        const flecks = Array.from({ length: fleckCount }, () => ({
          dx: range(rng, corner + 3, Math.max(corner + 4, w - corner - 3)),
          dy: range(rng, 7, Math.max(8, tileHeight - 6)),
          r: range(rng, 1.3, 3.4),
          rotation: range(rng, 0, TAU),
          color: pick(rng, LICHEN_PALETTE),
          alpha: range(rng, 0.22, 0.4),
        }));
        forWrapped(
          ctx,
          size,
          x - 4,
          top,
          x + w + 4,
          bottom + 6,
          () => {
            for (const fleck of flecks) {
              ctx.fillStyle = css(fleck.color, fleck.alpha);
              ctx.beginPath();
              ctx.ellipse(
                x + fleck.dx,
                top + fleck.dy,
                fleck.r,
                fleck.r * 0.78,
                fleck.rotation,
                0,
                TAU
              );
              ctx.fill();
            }
          }
        );
      }

      x += w;
    }
  }

  // Broad unifying warm and mossy washes over the tile rows so the roof reads
  // as a pooled watercolor wash rather than a patchwork of individual tiles.
  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [230, 164, 120],
      [192, 118, 86],
      [240, 186, 142],
      [168, 100, 78],
      [246, 202, 162],
    ],
    24,
    54,
    160,
    0.08,
    0.18
  );
  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [160, 172, 128],
      [142, 156, 108],
    ],
    8,
    34,
    96,
    0.05,
    0.1
  );
  paintStipple(ctx, size, rng, 1600, [56, 41, 32], [246, 230, 202], 0.08);
}

// ---------------------------------------------------------------------------
// 5. Timber — weathered walnut-oak planks with wavy grain and knots
// ---------------------------------------------------------------------------

const WOOD_WASHES: readonly Rgb[] = [
  [126, 91, 60],
  [111, 78, 54],
  [142, 104, 68],
  [98, 82, 68],
  [118, 88, 64],
  [134, 101, 74],
  [106, 86, 68],
];

function paintTimber(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.fillStyle = css([112, 82, 58]);
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const planks = 4;
  const plankH = size / planks;

  for (let plank = 0; plank < planks; plank += 1) {
    const y0 = plank * plankH;
    const wash = pick(rng, WOOD_WASHES);

    ctx.fillStyle = css(wash);
    ctx.fillRect(0, y0, size, plankH);

    // Warm top highlight and cool lower shadow on each board.
    const shade = ctx.createLinearGradient(0, y0, 0, y0 + plankH);
    shade.addColorStop(0, css([40, 29, 21], 0.2));
    shade.addColorStop(0.18, css([255, 236, 204], 0.09));
    shade.addColorStop(0.78, css([255, 230, 196], 0.04));
    shade.addColorStop(1, css([30, 23, 18], 0.22));
    ctx.fillStyle = shade;
    ctx.fillRect(0, y0, size, plankH);

    // Clipped pigment blooms for warm-to-cool board variation.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y0, size, plankH);
    ctx.clip();
    for (let i = 0; i < 5; i += 1) {
      const bx = range(rng, 0, size);
      const by = y0 + range(rng, 8, plankH - 8);
      const rx = range(rng, 28, 72);
      const ry = range(rng, 10, 26);
      const bloomColor = pick<Rgb>(rng, [
        [164, 126, 86],
        [74, 56, 43],
        [148, 114, 82],
        [92, 84, 74],
        [178, 142, 100],
      ]);
      paintBloom(ctx, bx, by, rx, ry, bloomColor, range(rng, 0.1, 0.24));
    }
    ctx.restore();

    // Wavy periodic woodgrain lines.
    const grainCount = 10 + randInt(rng, 0, 4);
    for (let i = 0; i < grainCount; i += 1) {
      const gy = y0 + range(rng, 8, plankH - 8);
      const wave = makePeriodicWave(rng, size, range(rng, 1.4, 4.6), randInt(rng, 2, 4));
      const points = samplePeriodicWave(size, gy, wave, 38);
      const isDark = rng() < 0.68;
      ctx.strokeStyle = isDark
        ? css(pick(rng, [
            [54, 39, 28],
            [70, 50, 34],
            [45, 35, 28],
          ]), range(rng, 0.16, 0.42))
        : css([224, 190, 146], range(rng, 0.12, 0.26));
      ctx.lineWidth = range(rng, 0.8, 2);
      tracePolyline(ctx, points);
      ctx.stroke();
    }
  }

  // Hand-inked plank seams with a faint lit edge below.
  for (let plank = 0; plank < planks; plank += 1) {
    const baseY = plank * plankH;
    const wave = makePeriodicWave(rng, size, range(rng, 1.2, 2.2), 2);
    const seam = samplePeriodicWave(size, baseY, wave, 42);
    const highlight: Point[] = seam.map(([px, py]) => [px, py + 3]);
    const seamWidth = range(rng, 2.6, 3.7);
    const minY = Math.min(...seam.map((point) => point[1])) - 6;
    const maxY = Math.max(...seam.map((point) => point[1])) + 12;
    forWrapped(ctx, size, 0, minY, size, maxY, () => {
      tracePolyline(ctx, highlight);
      ctx.strokeStyle = css([240, 214, 174], 0.15);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      tracePolyline(ctx, seam);
      ctx.strokeStyle = css(WALNUT, 0.78);
      ctx.lineWidth = seamWidth;
      ctx.stroke();
    });
  }

  // Knots with concentric hand-drawn rings.
  for (let i = 0; i < 3; i += 1) {
    const kx = range(rng, 34, size - 34);
    const ky = (randInt(rng, 0, planks - 1) + range(rng, 0.32, 0.68)) * plankH;
    const rx = range(rng, 8, 16);
    const ry = range(rng, 5, 10);
    const rotation = range(rng, -0.35, 0.35);
    const rings = randInt(rng, 3, 5);
    forWrapped(
      ctx,
      size,
      kx - rx * 2.2,
      ky - ry * 2.2,
      kx + rx * 2.2,
      ky + ry * 2.2,
      () => {
        ctx.save();
        ctx.translate(kx, ky);
        ctx.rotate(rotation);
        for (let ring = rings; ring >= 1; ring -= 1) {
          const factor = ring / rings;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx * factor, ry * factor, 0, 0, TAU);
          ctx.strokeStyle = css([48, 34, 25], 0.2 + 0.13 * (1 - factor));
          ctx.lineWidth = 1.1 + (1 - factor) * 1.3;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.18, ry * 0.22, 0, 0, TAU);
        ctx.fillStyle = css([40, 28, 20], 0.74);
        ctx.fill();
        ctx.restore();
      }
    );
  }

  // Short ink checks and weathered scratches.
  for (let i = 0; i < 26; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 4, size - 4);
    const length = range(rng, 5, 18);
    const angle = range(rng, -0.35, 0.35);
    const alpha = range(rng, 0.16, 0.36);
    const width = range(rng, 0.8, 1.5);
    forWrapped(
      ctx,
      size,
      x - length - 2,
      y - length - 2,
      x + length + 2,
      y + length + 2,
      () => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
        ctx.strokeStyle = css([44, 32, 23], alpha);
        ctx.lineWidth = width;
        ctx.stroke();
      }
    );
  }

  paintStipple(ctx, size, rng, 2000, [40, 30, 22], [240, 208, 166], 0.09);
}

// ---------------------------------------------------------------------------
// 6. Cliff — ochre sandstone strata, ink ledges, fissures & moss
// ---------------------------------------------------------------------------

const STRATA_WASHES: readonly Rgb[] = [
  [207, 166, 106],
  [191, 152, 102],
  [222, 196, 148],
  [156, 120, 86],
  [178, 134, 92],
  [132, 104, 78],
  [214, 182, 126],
  [168, 138, 104],
  [198, 158, 112],
];

function paintCliff(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.fillStyle = css([196, 156, 106]);
  ctx.fillRect(0, 0, size, size);

  paintWrappedBlooms(
    ctx,
    size,
    rng,
    [
      [226, 196, 146],
      [170, 130, 88],
      [214, 174, 114],
      [146, 114, 82],
      [236, 214, 172],
    ],
    32,
    40,
    140,
    0.07,
    0.2
  );

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Sedimentary strata bands with shared jagged boundaries.
  const bandCount = 9;
  const bandHeights: number[] = [];
  let heightTotal = 0;
  for (let i = 0; i < bandCount; i += 1) {
    const h = range(rng, 34, 76);
    bandHeights.push(h);
    heightTotal += h;
  }
  const heightScale = size / heightTotal;
  const boundaryY: number[] = [0];
  for (const h of bandHeights) {
    boundaryY.push((boundaryY[boundaryY.length - 1] as number) + h * heightScale);
  }
  boundaryY[bandCount] = size;

  const boundaries: Point[][] = [];
  boundaries.push([
    [0, 0],
    [size, 0],
  ]);
  for (let i = 1; i < bandCount; i += 1) {
    boundaries.push(
      jaggedBoundary(
        rng,
        size,
        boundaryY[i] as number,
        range(rng, 5, 10),
        randInt(rng, 14, 20)
      )
    );
  }
  boundaries.push([
    [0, size],
    [size, size],
  ]);

  const bandPalette = STRATA_WASHES.slice();
  for (let band = 0; band < bandCount; band += 1) {
    const top = boundaries[band] as Point[];
    const bottom = boundaries[band + 1] as Point[];
    const wash = pick(rng, bandPalette);
    ctx.beginPath();
    const topFirst = top[0] as Point;
    ctx.moveTo(topFirst[0], topFirst[1]);
    for (let i = 1; i < top.length; i += 1) {
      const point = top[i] as Point;
      ctx.lineTo(point[0], point[1]);
    }
    for (let i = bottom.length - 1; i >= 0; i -= 1) {
      const point = bottom[i] as Point;
      ctx.lineTo(point[0], point[1]);
    }
    ctx.closePath();
    ctx.fillStyle = css(wash);
    ctx.fill();

    // Top-to-bottom wash shading plus soft streaks inside the band.
    const bandTop = boundaryY[band] as number;
    const bandBottom = boundaryY[band + 1] as number;
    ctx.save();
    ctx.beginPath();
    const tf = top[0] as Point;
    ctx.moveTo(tf[0], tf[1]);
    for (let i = 1; i < top.length; i += 1) {
      const point = top[i] as Point;
      ctx.lineTo(point[0], point[1]);
    }
    for (let i = bottom.length - 1; i >= 0; i -= 1) {
      const point = bottom[i] as Point;
      ctx.lineTo(point[0], point[1]);
    }
    ctx.closePath();
    ctx.clip();

    const gradient = ctx.createLinearGradient(0, bandTop, 0, bandBottom);
    gradient.addColorStop(0, css([255, 238, 206], 0.14));
    gradient.addColorStop(0.5, css([255, 255, 255], 0));
    gradient.addColorStop(1, css([64, 45, 32], 0.18));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, Math.max(0, bandTop - 24), size, bandBottom - bandTop + 48);

    for (let i = 0; i < 7; i += 1) {
      const sx = range(rng, 0, size);
      const sy = range(rng, bandTop + 4, bandBottom - 2);
      const sr = range(rng, 30, 90);
      const srY = range(rng, 4, 12);
      const streakColor = pick<Rgb>(rng, [
        [242, 220, 176],
        [108, 82, 62],
        [190, 146, 94],
        [136, 106, 80],
      ]);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(1, srY / sr);
      const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, sr);
      sg.addColorStop(0, css(streakColor, range(rng, 0.08, 0.18)));
      sg.addColorStop(1, css(streakColor, 0));
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, sr, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // Jagged hand-inked horizontal / diagonal rock ledges.
  for (let i = 1; i < bandCount; i += 1) {
    const ledge = boundaries[i] as Point[];
    const inkAlpha = range(rng, 0.58, 0.82);
    const inkWidth = range(rng, 2.2, 3.6);
    const shadowOffset = range(rng, 2.5, 5);
    const shadowPts: Point[] = ledge.map(([px, py]) => [
      px + range(rng, -3, 3),
      py + shadowOffset + range(rng, -1.5, 1.5),
    ]);
    const highlightPts: Point[] = ledge.map(([px, py]) => [
      px,
      py - range(rng, 2, 4),
    ]);
    const minY = Math.min(
      ...ledge.map((point) => point[1]),
      ...shadowPts.map((point) => point[1]),
      ...highlightPts.map((point) => point[1])
    ) - 8;
    const maxY = Math.max(
      ...ledge.map((point) => point[1]),
      ...shadowPts.map((point) => point[1]),
      ...highlightPts.map((point) => point[1])
    ) + 8;
    forWrapped(ctx, size, 0, minY, size, maxY, () => {
      tracePolyline(ctx, shadowPts);
      ctx.strokeStyle = css(WALNUT, inkAlpha * 0.28);
      ctx.lineWidth = inkWidth * 1.7;
      ctx.stroke();
      // Highlight chalk-line riding above the ledge.
      tracePolyline(ctx, highlightPts);
      ctx.strokeStyle = css([248, 228, 188], 0.14);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      tracePolyline(ctx, ledge);
      ctx.strokeStyle = css(INK, inkAlpha);
      ctx.lineWidth = inkWidth;
      ctx.stroke();
    });

    // Diagonal ledge spurs dropping from the boundary.
    const spurCount = randInt(rng, 3, 5);
    for (let s = 0; s < spurCount; s += 1) {
      const index = randInt(rng, 0, ledge.length - 3);
      const start = ledge[index] as Point;
      const endX = start[0] + range(rng, 14, 44);
      const endY = start[1] + range(rng, 12, 40);
      const midX = (start[0] + endX) * 0.5 + range(rng, -6, 6);
      const midY = (start[1] + endY) * 0.5;
      const spurAlpha = range(rng, 0.22, 0.42);
      const spurWidth = range(rng, 1, 1.8);
      forWrapped(
        ctx,
        size,
        start[0] - 4,
        start[1] - 4,
        endX + 6,
        endY + 6,
        () => {
          ctx.beginPath();
          ctx.moveTo(start[0], start[1]);
          ctx.lineTo(midX, midY);
          ctx.lineTo(endX, endY);
          ctx.strokeStyle = css(WALNUT, spurAlpha);
          ctx.lineWidth = spurWidth;
          ctx.stroke();
        }
      );
    }
  }

  // Dark vertical fissure cracks, some with small branches.
  for (let i = 0; i < 16; i += 1) {
    let px = range(rng, 0, size);
    let py = range(rng, 0, size);
    const length = range(rng, 64, 168);
    const steps = randInt(rng, 5, 9);
    const main: Point[] = [[px, py]];
    let minX = px;
    let maxX = px;
    let minY = py;
    let maxY = py;
    for (let s = 0; s < steps; s += 1) {
      px += range(rng, -11, 11);
      py += (length / steps) * range(rng, 0.72, 1.25);
      main.push([px, py]);
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    }
    const branches: Point[][] = [];
    if (rng() < 0.55) {
      const origin = main[randInt(rng, 1, main.length - 2)] as Point;
      const branchDir = rng() < 0.5 ? -1 : 1;
      let bx = origin[0];
      let by = origin[1];
      const branch: Point[] = [[bx, by]];
      const branchSteps = randInt(rng, 2, 4);
      for (let s = 0; s < branchSteps; s += 1) {
        bx += branchDir * range(rng, 6, 15);
        by += range(rng, 5, 13);
        branch.push([bx, by]);
        minX = Math.min(minX, bx);
        maxX = Math.max(maxX, bx);
        minY = Math.min(minY, by);
        maxY = Math.max(maxY, by);
      }
      branches.push(branch);
    }
    const alpha = range(rng, 0.42, 0.72);
    const width = range(rng, 1.4, 3);
    forWrapped(
      ctx,
      size,
      minX - 6,
      minY - 6,
      maxX + 6,
      maxY + 6,
      () => {
        tracePolyline(ctx, main);
        ctx.strokeStyle = css(WALNUT, alpha);
        ctx.lineWidth = width;
        ctx.stroke();
        for (const branch of branches) {
          tracePolyline(ctx, branch);
          ctx.strokeStyle = css(WALNUT, alpha * 0.8);
          ctx.lineWidth = width * 0.7;
          ctx.stroke();
        }
      }
    );
  }

  // Cross-hatched shadow pockets.
  for (let i = 0; i < 18; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 20, size - 20);
    const w = range(rng, 24, 52);
    const h = range(rng, 13, 26);
    const dir = rng() < 0.5 ? 1 : -1;
    const lineCount = randInt(rng, 5, 8);
    const strokes: Array<[Point, Point]> = [];
    for (let l = 0; l < lineCount; l += 1) {
      const offset = (l / (lineCount - 1)) * w;
      strokes.push([
        [x + offset, y],
        [x + offset - dir * h * 0.72, y + h],
      ]);
    }
    if (rng() < 0.5) {
      const crossCount = randInt(rng, 3, 5);
      for (let l = 0; l < crossCount; l += 1) {
        const offset = (l / (crossCount - 1)) * w;
        strokes.push([
          [x + offset, y],
          [x + offset + dir * h * 0.6, y + h],
        ]);
      }
    }
    const alpha = range(rng, 0.16, 0.34);
    const width = range(rng, 0.9, 1.7);
    forWrapped(
      ctx,
      size,
      x - w - h,
      y - 4,
      x + w + h,
      y + h + 4,
      () => {
        for (const [a, b] of strokes) {
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = css([52, 38, 28], alpha);
          ctx.lineWidth = width;
          ctx.stroke();
        }
      }
    );
  }

  // Sage-moss tufts clinging to crevices.
  for (let i = 0; i < 22; i += 1) {
    const x = range(rng, 0, size);
    const y = range(rng, 16, size - 16);
    const dabCount = randInt(rng, 4, 7);
    const dabs = Array.from({ length: dabCount }, () => ({
      dx: range(rng, -9, 9),
      dy: range(rng, -6, 4),
      r: range(rng, 1.8, 4.8),
      color: pick(rng, MOSS_PALETTE),
      alpha: range(rng, 0.36, 0.62),
    }));
    const blades = Array.from({ length: randInt(rng, 2, 4) }, () => ({
      dx: range(rng, -6, 6),
      dy: range(rng, -12, -5),
    }));
    forWrapped(
      ctx,
      size,
      x - 16,
      y - 20,
      x + 16,
      y + 12,
      () => {
        for (const dab of dabs) {
          ctx.fillStyle = css(dab.color, dab.alpha);
          ctx.beginPath();
          ctx.ellipse(
            x + dab.dx,
            y + dab.dy,
            dab.r,
            dab.r * 0.7,
            0,
            0,
            TAU
          );
          ctx.fill();
        }
        for (const blade of blades) {
          ctx.beginPath();
          ctx.moveTo(x + blade.dx, y + 2);
          ctx.quadraticCurveTo(
            x + blade.dx * 1.4,
            y + blade.dy * 0.5,
            x + blade.dx * 1.9,
            y + blade.dy
          );
          ctx.strokeStyle = css(OLIVE, 0.48);
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
      }
    );
  }

  paintStipple(ctx, size, rng, 2400, [64, 47, 34], [250, 228, 184], 0.09);
}

// ---------------------------------------------------------------------------
// 7. Foliage — RGBA alpha-cutout hand-painted watercolor leaf cluster
// ---------------------------------------------------------------------------

interface FoliageLeaf {
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  bend: number;
  colorBase: Rgb;
  colorMid: Rgb;
  colorTip: Rgb;
  highlight: Rgb;
  alpha: number;
  ink: boolean;
  inkSide: number;
  inkAlpha: number;
  inkWidth: number;
  vein: boolean;
}

const LEAF_BACK_COLORS: readonly Rgb[] = [
  [74, 90, 58],
  [90, 106, 66],
  [66, 84, 56],
  [106, 118, 76],
  [82, 98, 62],
];

const LEAF_MID_COLORS: readonly Rgb[] = [
  [120, 138, 84],
  [136, 150, 90],
  [102, 122, 72],
  [148, 156, 94],
  [112, 132, 80],
];

const LEAF_FRONT_COLORS: readonly Rgb[] = [
  [172, 186, 110],
  [188, 198, 122],
  [158, 174, 98],
  [196, 202, 132],
  [178, 190, 118],
];

function buildFoliageLeaves(
  size: number,
  rng: Rng
): { leaves: FoliageLeaf[]; twigs: Point[][] } {
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Irregular lobed silhouette clusters (not a circle).
  const lobeCount = 6;
  const lobes = Array.from({ length: lobeCount }, (_, i) => ({
    angle: (i / lobeCount) * TAU + range(rng, -0.42, 0.42),
    dist: range(rng, 64, 124),
    radius: range(rng, 38, 68),
  }));

  const leaves: FoliageLeaf[] = [];
  const tiers: Array<{ count: number; palette: readonly Rgb[]; seed: boolean }> = [
    { count: 16, palette: LEAF_BACK_COLORS, seed: false },
    { count: 18, palette: LEAF_MID_COLORS, seed: false },
    { count: 12, palette: LEAF_FRONT_COLORS, seed: true },
  ];

  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i += 1) {
      const lobe = pick(rng, lobes);
      const localAngle = range(rng, 0, TAU);
      const localR = Math.sqrt(rng()) * lobe.radius;
      let bx =
        cx +
        Math.cos(lobe.angle) * lobe.dist +
        Math.cos(localAngle) * localR * 0.86;
      let by =
        cy +
        Math.sin(lobe.angle) * lobe.dist +
        Math.sin(localAngle) * localR * 0.86;

      // Keep leaf bases inside safe bounds so tips never clip the canvas.
      const baseDx = bx - cx;
      const baseDy = by - cy;
      const baseDist = Math.hypot(baseDx, baseDy);
      const maxBaseDist = 154;
      if (baseDist > maxBaseDist) {
        const scale = maxBaseDist / baseDist;
        bx = cx + baseDx * scale;
        by = cy + baseDy * scale;
      }

      const outward = Math.atan2(by - cy, bx - cx);
      const angle = outward + range(rng, -0.62, 0.62);
      const currentDist = Math.hypot(bx - cx, by - cy);
      const maxLength = Math.max(28, 236 - currentDist);
      const length = Math.min(range(rng, 42, 80), maxLength);
      const width = length * range(rng, 0.3, 0.46);
      const color = pick(rng, tier.palette);

      leaves.push({
        x: bx,
        y: by,
        angle,
        length,
        width,
        bend: range(rng, -width * 0.28, width * 0.28),
        colorBase: mixColor(color, [42, 52, 34], 0.26),
        colorMid: color,
        colorTip: mixColor(color, [224, 218, 148], 0.28),
        highlight: mixColor(color, [250, 238, 176], 0.55),
        alpha: 1,
        ink: rng() < (tier.seed ? 0.42 : 0.62),
        inkSide: rng() < 0.5 ? -1 : 1,
        inkAlpha: range(rng, 0.42, 0.72),
        inkWidth: range(rng, 1.3, 2.2),
        vein: rng() < 0.82,
      });
    }
  }

  // Twig hints radiating from the stem.
  const twigs: Point[][] = [];
  const twigCount = 7;
  for (let i = 0; i < twigCount; i += 1) {
    const angle = (i / twigCount) * TAU + range(rng, -0.38, 0.38);
    const reach = range(rng, 46, 106);
    const start = range(rng, 0, 12);
    const curve = range(rng, -0.28, 0.28);
    const points: Point[] = [];
    const segments = 4;
    for (let s = 0; s <= segments; s += 1) {
      const t = s / segments;
      const a = angle + curve * t;
      const r = start + reach * t;
      points.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    twigs.push(points);
  }

  return { leaves, twigs };
}

function paintFoliage(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const { leaves, twigs } = buildFoliageLeaves(size, rng);

  // Twig skeleton behind the leaves.
  for (const twig of twigs) {
    tracePolyline(ctx, twig);
    ctx.strokeStyle = css([72, 51, 36], range(rng, 0.46, 0.68));
    ctx.lineWidth = range(rng, 2.2, 4.6);
    ctx.stroke();
    tracePolyline(ctx, twig);
    ctx.strokeStyle = css(INK, 0.22);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  for (const leaf of leaves) {
    const { length: L, width: W, bend } = leaf;
    ctx.save();
    ctx.translate(leaf.x, leaf.y);
    ctx.rotate(leaf.angle);

    // Pointed painterly leaf silhouette.
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(L * 0.22, -W + bend, L * 0.68, -W * 0.92 + bend, L, bend * 0.4);
    ctx.bezierCurveTo(L * 0.68, W * 0.92 + bend, L * 0.22, W + bend, 0, 0);
    ctx.closePath();

    const gradient = ctx.createLinearGradient(0, 0, L, 0);
    gradient.addColorStop(0, css(leaf.colorBase, leaf.alpha));
    gradient.addColorStop(0.55, css(leaf.colorMid, leaf.alpha));
    gradient.addColorStop(1, css(leaf.colorTip, leaf.alpha));
    ctx.fillStyle = gradient;
    ctx.fill();

    // Translucent sunlit highlight wash clipped inside the leaf.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(L * 0.22, -W + bend, L * 0.68, -W * 0.92 + bend, L, bend * 0.4);
    ctx.bezierCurveTo(L * 0.68, W * 0.92 + bend, L * 0.22, W + bend, 0, 0);
    ctx.closePath();
    ctx.clip();
    paintBloom(
      ctx,
      L * 0.48,
      bend * 0.4,
      L * 0.48,
      W * 0.86,
      leaf.highlight,
      0.28
    );
    paintBloom(ctx, L * 0.1, bend, L * 0.22, W * 0.7, leaf.colorBase, 0.22);
    ctx.restore();

    // Soft pigment edge.
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(L * 0.22, -W + bend, L * 0.68, -W * 0.92 + bend, L, bend * 0.4);
    ctx.bezierCurveTo(L * 0.68, W * 0.92 + bend, L * 0.22, W + bend, 0, 0);
    ctx.closePath();
    ctx.strokeStyle = css(leaf.colorBase, 0.2);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Central vein and delicate side veins.
    if (leaf.vein) {
      ctx.beginPath();
      ctx.moveTo(L * 0.07, 0);
      ctx.quadraticCurveTo(L * 0.5, bend * 0.7, L * 0.92, bend * 0.35);
      ctx.strokeStyle = css(leaf.ink ? INK : [58, 46, 32], leaf.ink ? 0.42 : 0.28);
      ctx.lineWidth = L > 62 ? 1.5 : 1.1;
      ctx.stroke();

      for (let v = 1; v <= 4; v += 1) {
        const t = v / 5;
        const vx = L * t;
        const vy = bend * 0.65 * t;
        const spread = W * (0.62 - t * 0.3);
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(vx, vy);
          ctx.quadraticCurveTo(
            vx + L * 0.07,
            vy + side * spread * 0.45,
            vx + L * 0.14,
            vy + side * spread * 0.82
          );
          ctx.strokeStyle = css([54, 43, 30], 0.24);
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
      }
    }

    // Dip-pen walnut ink accent along a leaf edge.
    if (leaf.ink) {
      ctx.beginPath();
      if (leaf.inkSide < 0) {
        ctx.moveTo(L * 0.03, 0);
        ctx.bezierCurveTo(
          L * 0.22,
          -W + bend,
          L * 0.68,
          -W * 0.92 + bend,
          L * 0.98,
          bend * 0.4
        );
      } else {
        ctx.moveTo(L * 0.03, 0);
        ctx.bezierCurveTo(
          L * 0.22,
          W + bend,
          L * 0.68,
          W * 0.92 + bend,
          L * 0.98,
          bend * 0.4
        );
      }
      ctx.strokeStyle = css(INK, leaf.inkAlpha);
      ctx.lineWidth = leaf.inkWidth;
      ctx.stroke();
    }

    ctx.restore();
  }

  // A few tiny twig tips and buds peeking through the front leaves.
  for (let i = 0; i < 5; i += 1) {
    const angle = range(rng, 0, TAU);
    const r0 = range(rng, 40, 78);
    const r1 = r0 + range(rng, 12, 28);
    const bend = range(rng, -0.25, 0.25);
    const cx = size * 0.5;
    const cy = size * 0.5;
    const start: Point = [cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0];
    const end: Point = [
      cx + Math.cos(angle + bend) * r1,
      cy + Math.sin(angle + bend) * r1,
    ];
    const mid: Point = [
      cx + Math.cos(angle + bend * 0.4) * (r0 + r1) * 0.5,
      cy + Math.sin(angle + bend * 0.4) * (r0 + r1) * 0.5,
    ];
    ctx.beginPath();
    ctx.moveTo(start[0], start[1]);
    ctx.quadraticCurveTo(mid[0], mid[1], end[0], end[1]);
    ctx.strokeStyle = css([70, 50, 35], range(rng, 0.42, 0.62));
    ctx.lineWidth = range(rng, 1.4, 2.4);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// Texture construction & fallback
// ---------------------------------------------------------------------------

interface TextureSpec {
  size: number;
  wrap: THREE.Wrapping;
  seed: number;
  fallback: readonly [number, number, number, number];
  paint: (ctx: CanvasRenderingContext2D, size: number, rng: Rng) => void;
}

function createFallbackTexture(
  wrap: THREE.Wrapping,
  rgba: readonly [number, number, number, number]
): THREE.DataTexture {
  const data = new Uint8Array(rgba);
  const texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = wrap;
  texture.wrapT = wrap;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function createProceduralTexture(spec: TextureSpec): THREE.Texture {
  if (typeof document === "undefined") {
    return createFallbackTexture(spec.wrap, spec.fallback);
  }

  const canvas = document.createElement("canvas");
  canvas.width = spec.size;
  canvas.height = spec.size;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  if (!ctx) {
    return createFallbackTexture(spec.wrap, spec.fallback);
  }

  spec.paint(ctx, spec.size, createRng(spec.seed));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = spec.wrap;
  texture.wrapT = spec.wrap;
  texture.needsUpdate = true;
  return texture;
}

export interface VillageTextureSet {
  stone: THREE.Texture;
  plaster: THREE.Texture;
  thatch: THREE.Texture;
  shingle: THREE.Texture;
  meadow: THREE.Texture;
  timber: THREE.Texture;
  cliff: THREE.Texture;
  foliage: THREE.Texture; // RGBA alpha-cutout hand-painted leaf cluster!
  dispose(): void;
}

/**
 * Paint the full deterministic set of hand-inked watercolor village textures.
 * Reuses no global state; safe to call once per scene and dispose on unmount.
 */
export function createVillageTextures(): VillageTextureSet {
  const surfaceWrap = THREE.RepeatWrapping;
  const clampWrap = THREE.ClampToEdgeWrapping;

  const stone = createProceduralTexture({
    size: 512,
    wrap: surfaceWrap,
    seed: 0x51a7e1,
    fallback: [214, 199, 171, 255],
    paint: paintStone,
  });
  const plaster = createProceduralTexture({
    size: 256,
    wrap: surfaceWrap,
    seed: 0x9a5e2b,
    fallback: [243, 232, 210, 255],
    paint: paintPlaster,
  });
  const thatch = createProceduralTexture({
    size: 256,
    wrap: surfaceWrap,
    seed: 0x7b12c4,
    fallback: [214, 172, 94, 255],
    paint: paintThatch,
  });
  const shingle = createProceduralTexture({
    size: 256,
    wrap: surfaceWrap,
    seed: 0x2f86d3,
    fallback: [172, 102, 76, 255],
    paint: paintShingle,
  });
  const meadow = createProceduralTexture({
    size: 512,
    wrap: surfaceWrap,
    seed: 0x5eac12,
    fallback: [184, 198, 128, 255],
    paint: paintMeadow,
  });
  const timber = createProceduralTexture({
    size: 256,
    wrap: surfaceWrap,
    seed: 0xc4a190,
    fallback: [118, 88, 62, 255],
    paint: paintTimber,
  });
  const cliff = createProceduralTexture({
    size: 512,
    wrap: surfaceWrap,
    seed: 0xee3170,
    fallback: [196, 156, 106, 255],
    paint: paintCliff,
  });
  const foliage = createProceduralTexture({
    size: 512,
    wrap: clampWrap,
    seed: 0x6e65f0,
    fallback: [140, 156, 92, 255],
    paint: paintFoliage,
  });

  const all: THREE.Texture[] = [
    stone,
    plaster,
    thatch,
    shingle,
    meadow,
    timber,
    cliff,
    foliage,
  ];

  return {
    stone,
    plaster,
    thatch,
    shingle,
    meadow,
    timber,
    cliff,
    foliage,
    dispose() {
      for (const texture of all) {
        texture.dispose();
      }
    },
  };
}

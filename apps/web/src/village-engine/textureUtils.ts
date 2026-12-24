/**
 * Deterministic PRNG, color, path, and watercolor wash helpers shared by
 * procedural village surface textures (`textures.ts`).
 *
 * Pure 2D Canvas + math utilities with zero Three.js or DOM dependencies.
 */

export type Rng = () => number;
export type Rgb = readonly [number, number, number];
export type Point = readonly [number, number];

/** Dark walnut / sepia dip-pen ink. */
export const INK: Rgb = [44, 34, 27];
/** Deep walnut mortar & seam ink. */
export const WALNUT: Rgb = [52, 39, 30];

export const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Deterministic PRNG & small utilities
// ---------------------------------------------------------------------------

/** Mulberry32 — fast, deterministic 32-bit seeded PRNG. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function range(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng();
}

export function randInt(rng: Rng, min: number, max: number): number {
  return Math.floor(range(rng, min, max + 0.999999));
}

export function pick<T>(rng: Rng, values: readonly T[]): T {
  return values[Math.floor(rng() * values.length) % values.length] as T;
}

export function css(color: Rgb, alpha = 1): string {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

export function mixColor(a: Rgb, b: Rgb, t: number): Rgb {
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
export function forWrapped(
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
export function paintBloom(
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
export function paintWrappedBlooms(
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
export function paintStipple(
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
export function closedSmoothPath(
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
export function tracePolyline(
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
export function blobPoints(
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
export function makePeriodicWave(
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
export function samplePeriodicWave(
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
export function jaggedBoundary(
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

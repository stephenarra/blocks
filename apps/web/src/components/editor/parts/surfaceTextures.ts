import * as THREE from "three";
import type { SurfaceFinishId } from "@blocks/core";

const SIZE = 128;

const cache = new Map<SurfaceFinishId, THREE.CanvasTexture | null>();

const wrap = (value: number, period: number): number => {
  const mod = value % period;
  return mod < 0 ? mod + period : mod;
};

const hash2 = (ix: number, iy: number): number => {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

/** Value noise that tiles every `period` cells. */
const valueNoise = (x: number, y: number, period: number): number => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x1 = wrap(x0, period);
  const y1 = wrap(y0, period);
  const x2 = wrap(x0 + 1, period);
  const y2 = wrap(y0 + 1, period);
  const v00 = hash2(x1, y1);
  const v10 = hash2(x2, y1);
  const v01 = hash2(x1, y2);
  const v11 = hash2(x2, y2);
  const ix0 = v00 + (v10 - v00) * sx;
  const ix1 = v01 + (v11 - v01) * sx;
  return ix0 + (ix1 - ix0) * sy;
};

const clampByte = (value: number): number =>
  Math.max(228, Math.min(255, Math.round(value)));

const sampleFinish = (finish: SurfaceFinishId, u: number, v: number): number => {
  switch (finish) {
    case "grain": {
      const fine = valueNoise(u * 48, v * 48, 48);
      const streak = valueNoise(u * 8, v * 24, 24);
      return 246 + (fine - 0.5) * 14 + (streak - 0.5) * 8;
    }
    case "plaster": {
      const blot = valueNoise(u * 6, v * 6, 6);
      const grit = valueNoise(u * 18, v * 18, 18);
      return 244 + (blot - 0.5) * 18 + (grit - 0.5) * 8;
    }
    case "stone": {
      const mass = valueNoise(u * 10, v * 10, 10);
      const grit = valueNoise(u * 36, v * 36, 36);
      const pit = grit > 0.84 ? -16 : 0;
      return 240 + (mass - 0.5) * 16 + (grit - 0.5) * 10 + pit;
    }
    case "wood": {
      const warp = valueNoise(u * 4, v * 8, 8);
      const rings = Math.sin((u * 8 + warp * 0.35) * Math.PI * 2);
      const fiber = valueNoise(u * 28, v * 10, 10);
      return 244 + rings * 8 + (fiber - 0.5) * 6;
    }
    case "terracotta": {
      const clay = valueNoise(u * 8, v * 8, 8);
      const pores = valueNoise(u * 22, v * 22, 22);
      const pit = pores > 0.8 ? -14 : 0;
      return 238 + (clay - 0.5) * 16 + pit;
    }
    default:
      return 246;
  }
};

const paintFinish = (
  ctx: CanvasRenderingContext2D,
  finish: SurfaceFinishId,
  size: number
) => {
  const image = ctx.createImageData(size, size);
  const data = image.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const shade = clampByte(sampleFinish(finish, x / size, y / size));
      const offset = (y * size + x) * 4;
      data[offset] = shade;
      data[offset + 1] = shade;
      data[offset + 2] = shade;
      data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
};

const createFinishTexture = (
  finish: SurfaceFinishId
): THREE.CanvasTexture | null => {
  if (typeof document === "undefined") return null;
  // jsdom logs and throws on getContext unless the optional canvas package is installed.
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) {
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    paintFinish(ctx, finish, SIZE);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  } catch {
    return null;
  }
};

/**
 * Shared 128² finish map. Grayscale so `instanceColor` supplies the hue.
 * Returns null during SSR or when canvas is unavailable.
 */
export const getSurfaceTexture = (
  finish: SurfaceFinishId
): THREE.CanvasTexture | null => {
  const cached = cache.get(finish);
  if (cached !== undefined) return cached;
  const texture = createFinishTexture(finish);
  cache.set(finish, texture);
  return texture;
};

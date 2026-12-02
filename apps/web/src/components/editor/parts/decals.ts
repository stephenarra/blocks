import * as THREE from "three";
import type { DecalId } from "@blocks/core";

const decalTextureCache = new Map<DecalId, THREE.CanvasTexture>();

const drawStar = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number
) => {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fill();
};

const paintDecalCanvas = (
  ctx: CanvasRenderingContext2D,
  decalId: DecalId,
  size: number
) => {
  ctx.clearRect(0, 0, size, size);

  switch (decalId) {
    case "shark_gills": {
      ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) {
        const x = size * (0.3 + i * 0.2);
        // Subtle cyan highlight
        ctx.strokeStyle = "#38BDF8";
        ctx.lineWidth = size * 0.085;
        ctx.beginPath();
        ctx.moveTo(x + 2, size * 0.24);
        ctx.quadraticCurveTo(x - size * 0.06 + 2, size * 0.5, x + 2, size * 0.76);
        ctx.stroke();

        // Deep gill slit
        ctx.strokeStyle = "#0F172A";
        ctx.lineWidth = size * 0.07;
        ctx.beginPath();
        ctx.moveTo(x, size * 0.24);
        ctx.quadraticCurveTo(x - size * 0.06, size * 0.5, x, size * 0.76);
        ctx.stroke();
      }
      break;
    }

    case "teeth_grille": {
      // Dark mouth band
      ctx.fillStyle = "#0F172A";
      ctx.fillRect(size * 0.08, size * 0.28, size * 0.84, size * 0.44);

      // Upper & lower jagged white shark teeth
      ctx.fillStyle = "#F8FAFC";
      const count = 5;
      const toothW = (size * 0.84) / count;
      for (let i = 0; i < count; i++) {
        const left = size * 0.08 + i * toothW;
        // Top tooth
        ctx.beginPath();
        ctx.moveTo(left, size * 0.28);
        ctx.lineTo(left + toothW, size * 0.28);
        ctx.lineTo(left + toothW * 0.5, size * 0.54);
        ctx.closePath();
        ctx.fill();
        // Bottom tooth
        ctx.beginPath();
        ctx.moveTo(left + toothW * 0.15, size * 0.72);
        ctx.lineTo(left + toothW * 0.85, size * 0.72);
        ctx.lineTo(left + toothW * 0.5, size * 0.48);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case "racing_stripe": {
      ctx.fillStyle = "#F8FAFC";
      ctx.fillRect(size * 0.34, 0, size * 0.13, size);
      ctx.fillRect(size * 0.53, 0, size * 0.13, size);
      ctx.fillStyle = "#EF4444";
      ctx.fillRect(size * 0.29, 0, size * 0.03, size);
      ctx.fillRect(size * 0.68, 0, size * 0.03, size);
      break;
    }

    case "hazard_chevron": {
      ctx.fillStyle = "#FACC15";
      ctx.fillRect(0, size * 0.2, size, size * 0.6);
      ctx.fillStyle = "#0F172A";
      const stripeW = size * 0.22;
      for (let x = -size; x < size * 2; x += stripeW * 2) {
        ctx.beginPath();
        ctx.moveTo(x, size * 0.2);
        ctx.lineTo(x + stripeW, size * 0.2);
        ctx.lineTo(x + stripeW - size * 0.35, size * 0.8);
        ctx.lineTo(x - size * 0.35, size * 0.8);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case "flames": {
      ctx.fillStyle = "#F97316";
      ctx.beginPath();
      ctx.moveTo(0, size * 0.88);
      ctx.quadraticCurveTo(size * 0.22, size * 0.22, size * 0.45, size * 0.42);
      ctx.quadraticCurveTo(size * 0.62, size * 0.12, size * 0.92, size * 0.36);
      ctx.quadraticCurveTo(size * 0.72, size * 0.55, size * 0.85, size * 0.68);
      ctx.quadraticCurveTo(size * 0.5, size * 0.75, 0, size * 0.88);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#FACC15";
      ctx.beginPath();
      ctx.moveTo(0, size * 0.86);
      ctx.quadraticCurveTo(size * 0.2, size * 0.45, size * 0.44, size * 0.58);
      ctx.quadraticCurveTo(size * 0.58, size * 0.4, size * 0.74, size * 0.54);
      ctx.quadraticCurveTo(size * 0.42, size * 0.74, 0, size * 0.86);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "eyes": {
      const centers = [size * 0.32, size * 0.68];
      for (const cx of centers) {
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(cx, size * 0.5, size * 0.17, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#0F172A";
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.fillStyle = "#0F172A";
        ctx.beginPath();
        ctx.arc(cx, size * 0.5, size * 0.085, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(cx - size * 0.03, size * 0.46, size * 0.03, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "stars": {
      ctx.fillStyle = "#FDE047";
      drawStar(ctx, size * 0.5, size * 0.5, 5, size * 0.3, size * 0.13);
      ctx.fillStyle = "#38BDF8";
      drawStar(ctx, size * 0.22, size * 0.26, 4, size * 0.1, size * 0.04);
      drawStar(ctx, size * 0.8, size * 0.74, 4, size * 0.11, size * 0.045);
      break;
    }
  }
};

/**
 * Returns a cached procedural CanvasTexture for a registered `DecalId`.
 * Returns `null` safely in non-DOM / headless test environments.
 */
export const getDecalTexture = (
  decalId?: DecalId | null
): THREE.CanvasTexture | null => {
  if (!decalId || typeof document === "undefined") return null;
  const cached = decalTextureCache.get(decalId);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  paintDecalCanvas(ctx, decalId, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  decalTextureCache.set(decalId, texture);
  return texture;
};

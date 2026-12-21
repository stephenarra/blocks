/**
 * Shared painted palette for the watercolor storybook village (Look C).
 *
 * Every surface is painted from one picture: each material owns a sunlit
 * "lit" pigment and a cooler / deeper "shade" pigment mixed as it should look
 * on paper rather than simply multiplied darker. Terrain vertex colors,
 * building wash materials, foliage clumps and critter cel tones all read from
 * these pairs so the island never drifts into unrelated greens.
 */

export interface PaintedPair {
  lit: string;
  shade: string;
}

export interface PaintedFoliageTone extends PaintedPair {
  deep: string;
}

export interface PaintedCritterTone {
  /** Warm sunlit tint mixed into character albedo. */
  lit: string;
  /** Cool periwinkle shade pigment characters turn into. */
  shade: string;
  /** Deep plum-indigo fold pigment for the darkest creases. */
  deep: string;
  ink: string;
}

export const PAINTED_PALETTE = {
  meadow: { lit: "#c5c56a", shade: "#6d7a3e" },
  bank: { lit: "#e4d5b0", shade: "#b39c79" },
  hill: { lit: "#b7b86a", shade: "#6f7c46" },
  plaster: { lit: "#fbf4e4", shade: "#d6c5a5" },
  timber: { lit: "#e0b888", shade: "#8a5c40" },
  thatch: { lit: "#e8c878", shade: "#a07838" },
  stone: { lit: "#efe6d3", shade: "#b3a58b" },
  tile: { lit: "#e08a62", shade: "#9a4a38" },
  slate: { lit: "#c2ccd1", shade: "#81909a" },
  shutter: { lit: "#b4c0b0", shade: "#6e7f79" },
  foliage: { lit: "#afbf60", shade: "#53713e", deep: "#2f4633" },
  water: { lit: "#6eafb8", shade: "#3d7386" },
  critter: {
    lit: "#fff7e8",
    shade: "#8a86b4",
    deep: "#4c466e",
    ink: "#2a1f18",
  },
} as const satisfies Record<string, PaintedPair | PaintedFoliageTone | PaintedCritterTone>;

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const value = Number.parseInt(clean, 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/** Mix two palette hex strings into a tuned intermediate hex color. */
export function mixPaintedHex(a: string, b: string, t: number): string {
  const k = Math.min(1, Math.max(0, t));
  const ca = parseHex(a);
  const cb = parseHex(b);
  const channels = [0, 1, 2].map((index) =>
    Math.round(ca[index]! + (cb[index]! - ca[index]!) * k)
      .toString(16)
      .padStart(2, "0")
  );
  return `#${channels.join("")}`;
}

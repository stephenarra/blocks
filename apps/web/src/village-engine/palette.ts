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
  meadow: { lit: "#bcc682", shade: "#6b7e54" },
  bank: { lit: "#e8dac0", shade: "#bca686" },
  hill: { lit: "#b1ba82", shade: "#6d7d57" },
  plaster: { lit: "#fcf5e8", shade: "#dbd0b6" },
  timber: { lit: "#e2be94", shade: "#946a4e" },
  thatch: { lit: "#ebcf86", shade: "#aa8448" },
  stone: { lit: "#f1e9d8", shade: "#bbb098" },
  tile: { lit: "#df916d", shade: "#9f5946" },
  slate: { lit: "#c7d1d4", shade: "#8998a1" },
  shutter: { lit: "#adc0ae", shade: "#6b8173" },
  foliage: { lit: "#a4b874", shade: "#587456", deep: "#3c5440" },
  water: { lit: "#7fbcb9", shade: "#4d828d" },
  critter: {
    lit: "#fff8ec",
    shade: "#9191b4",
    deep: "#585478",
    ink: "#31261f",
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

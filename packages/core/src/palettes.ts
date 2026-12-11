import type { MaterialId } from "./materials";

export const SURFACE_FINISH_IDS = [
  "grain",
  "plaster",
  "stone",
  "wood",
  "terracotta",
] as const;

export type SurfaceFinishId = (typeof SURFACE_FINISH_IDS)[number];

export const PALETTE_FAMILY_IDS = [
  "toy",
  "plaster",
  "harbor",
  "night",
] as const;

export type PaletteFamilyId = (typeof PALETTE_FAMILY_IDS)[number];

export interface PaletteSwatch {
  hex: string;
  name: string;
  finish: SurfaceFinishId;
  material: MaterialId;
}

export interface PaletteFamily {
  id: PaletteFamilyId;
  label: string;
  description: string;
  swatches: readonly PaletteSwatch[];
}

export const DEFAULT_PALETTE_FAMILY_ID: PaletteFamilyId = "toy";

export const CURATED_PALETTES: readonly PaletteFamily[] = [
  {
    id: "toy",
    label: "Toy",
    description:
      "Warm, slightly dulled colors for tactile wooden blocks and figures.",
    swatches: [
      { hex: "#c46a58", name: "Coral Red", finish: "grain", material: "matte" },
      {
        hex: "#c8963e",
        name: "Warm Ochre",
        finish: "grain",
        material: "matte",
      },
      {
        hex: "#7e9474",
        name: "Sage Green",
        finish: "grain",
        material: "matte",
      },
      { hex: "#6e8ca3", name: "Sky Slate", finish: "grain", material: "matte" },
      {
        hex: "#f3e6d0",
        name: "Cream White",
        finish: "grain",
        material: "matte",
      },
      { hex: "#3c3935", name: "Charcoal", finish: "grain", material: "matte" },
      { hex: "#e2b15a", name: "Honey", finish: "grain", material: "glossy" },
    ],
  },
  {
    id: "plaster",
    label: "Plaster",
    description:
      "Sun-faded Mediterranean walls, clay roofs, and painted shutters.",
    swatches: [
      {
        hex: "#f4efe4",
        name: "Warm Whitewash",
        finish: "plaster",
        material: "matte",
      },
      { hex: "#e6d0a2", name: "Sand", finish: "plaster", material: "matte" },
      {
        hex: "#e8c8b4",
        name: "Blush Plaster",
        finish: "plaster",
        material: "matte",
      },
      {
        hex: "#c15a3c",
        name: "Terracotta Roof",
        finish: "terracotta",
        material: "matte",
      },
      {
        hex: "#c88858",
        name: "Sunbaked Clay",
        finish: "terracotta",
        material: "matte",
      },
      {
        hex: "#5e6b42",
        name: "Olive Shutter",
        finish: "wood",
        material: "matte",
      },
      {
        hex: "#5c7184",
        name: "Slate Blue",
        finish: "wood",
        material: "matte",
      },
      { hex: "#7d5e3c", name: "Cypress", finish: "wood", material: "matte" },
    ],
  },
  {
    id: "harbor",
    label: "Harbor",
    description: "Limestone, driftwood, and sailcloth for coastal stone towns.",
    swatches: [
      {
        hex: "#e3d9c8",
        name: "Limestone",
        finish: "stone",
        material: "matte",
      },
      {
        hex: "#a39888",
        name: "Weathered Stone",
        finish: "stone",
        material: "matte",
      },
      { hex: "#8f7354", name: "Driftwood", finish: "wood", material: "matte" },
      {
        hex: "#3a4650",
        name: "Deep Slate",
        finish: "stone",
        material: "matte",
      },
      {
        hex: "#e8e6dc",
        name: "Sailcloth",
        finish: "plaster",
        material: "matte",
      },
      {
        hex: "#6fa39a",
        name: "Sea Glass",
        finish: "stone",
        material: "glossy",
      },
      { hex: "#c4a57a", name: "Hemp Rope", finish: "wood", material: "matte" },
    ],
  },
  {
    id: "night",
    label: "Night",
    description: "Dark hulls with a few lantern-like neon accents.",
    swatches: [
      {
        hex: "#15132a",
        name: "Midnight Indigo",
        finish: "stone",
        material: "matte",
      },
      {
        hex: "#2b343e",
        name: "Slate Hull",
        finish: "stone",
        material: "metallic",
      },
      {
        hex: "#3cbfb4",
        name: "Cyan Glow",
        finish: "stone",
        material: "emissive",
      },
      {
        hex: "#d64b86",
        name: "Magenta Glow",
        finish: "stone",
        material: "emissive",
      },
      {
        hex: "#e09440",
        name: "Amber Glow",
        finish: "stone",
        material: "emissive",
      },
      {
        hex: "#d4e3ee",
        name: "Soft Ice",
        finish: "plaster",
        material: "matte",
      },
    ],
  },
];

const FAMILY_BY_ID = new Map<PaletteFamilyId, PaletteFamily>(
  CURATED_PALETTES.map((family) => [family.id, family])
);

const normalizeHex = (hex: string): string => {
  const trimmed = hex.trim().toLowerCase();
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
};

const SWATCH_BY_HEX = new Map<string, PaletteSwatch>();
for (const family of CURATED_PALETTES) {
  for (const swatch of family.swatches) {
    SWATCH_BY_HEX.set(normalizeHex(swatch.hex), swatch);
  }
}

export const getPaletteFamily = (id: PaletteFamilyId): PaletteFamily => {
  const family = FAMILY_BY_ID.get(id);
  if (!family) {
    throw new Error(`Unknown palette family: ${id}`);
  }
  return family;
};

export const DEFAULT_BRUSH_COLOR = getPaletteFamily(DEFAULT_PALETTE_FAMILY_ID)
  .swatches[0]!.hex;

export const findPaletteSwatch = (hex: string): PaletteSwatch | undefined =>
  SWATCH_BY_HEX.get(normalizeHex(hex));

export const getFinishForHex = (hex: string): SurfaceFinishId =>
  findPaletteSwatch(hex)?.finish ?? "grain";

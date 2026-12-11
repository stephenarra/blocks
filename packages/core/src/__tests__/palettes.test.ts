import { describe, expect, it } from "vitest";
import { MATERIAL_IDS } from "../materials";
import {
  CURATED_PALETTES,
  DEFAULT_BRUSH_COLOR,
  DEFAULT_PALETTE_FAMILY_ID,
  PALETTE_FAMILY_IDS,
  SURFACE_FINISH_IDS,
  findPaletteSwatch,
  getFinishForHex,
  getPaletteFamily,
  type PaletteFamilyId,
  type SurfaceFinishId,
} from "../palettes";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

describe("curated palettes", () => {
  it("defines four families of valid, unique swatches", () => {
    expect(CURATED_PALETTES.map((family) => family.id)).toEqual([
      ...PALETTE_FAMILY_IDS,
    ]);
    expect(DEFAULT_PALETTE_FAMILY_ID).toBe("toy");

    const allHexes: string[] = [];

    for (const family of CURATED_PALETTES) {
      expect(family.swatches.length).toBeGreaterThanOrEqual(6);
      expect(family.swatches.length).toBeLessThanOrEqual(8);
      expect(family.label.length).toBeGreaterThan(0);
      expect(family.description.length).toBeGreaterThan(0);

      const familyHexes = family.swatches.map((swatch) =>
        swatch.hex.toLowerCase()
      );
      expect(new Set(familyHexes).size).toBe(familyHexes.length);
      allHexes.push(...familyHexes);

      for (const swatch of family.swatches) {
        expect(swatch.hex).toMatch(HEX_COLOR);
        expect(swatch.name.length).toBeGreaterThan(0);
        expect(SURFACE_FINISH_IDS).toContain(swatch.finish);
        expect(MATERIAL_IDS).toContain(swatch.material);
      }
    }

    expect(new Set(allHexes).size).toBe(allHexes.length);

    const toy = getPaletteFamily("toy");
    expect(DEFAULT_BRUSH_COLOR).toBe(toy.swatches[0]?.hex);
  });

  it("keeps each family on its finish and material contract", () => {
    const finishesOf = (id: PaletteFamilyId): SurfaceFinishId[] =>
      getPaletteFamily(id).swatches.map((swatch) => swatch.finish);
    const materialsOf = (id: PaletteFamilyId) =>
      getPaletteFamily(id).swatches.map((swatch) => swatch.material);

    expect(new Set(finishesOf("toy"))).toEqual(new Set(["grain"]));
    expect(
      materialsOf("toy").filter((material) => material === "glossy")
    ).toHaveLength(1);
    expect(
      materialsOf("toy").every(
        (material) => material === "matte" || material === "glossy"
      )
    ).toBe(true);

    expect(new Set(finishesOf("plaster"))).toEqual(
      new Set(["plaster", "terracotta", "wood"])
    );
    expect(new Set(finishesOf("harbor"))).toEqual(
      new Set(["stone", "wood", "plaster"])
    );

    const nightMaterials = new Set(materialsOf("night"));
    expect(nightMaterials.has("emissive")).toBe(true);
    expect(nightMaterials.has("matte")).toBe(true);
    expect(nightMaterials.has("metallic")).toBe(true);
  });

  it("resolves swatches case-insensitively and falls back to grain", () => {
    const coral = getPaletteFamily("toy").swatches.find(
      (swatch) => swatch.name === "Coral Red"
    );
    expect(coral).toBeDefined();

    expect(findPaletteSwatch(coral!.hex.toUpperCase())).toMatchObject({
      name: "Coral Red",
      hex: coral!.hex,
    });
    expect(findPaletteSwatch(coral!.hex.toLowerCase())?.finish).toBe("grain");
    expect(
      findPaletteSwatch(`  ${coral!.hex.slice(1).toUpperCase()}  `)?.name
    ).toBe("Coral Red");

    expect(getFinishForHex(coral!.hex.toUpperCase())).toBe("grain");
    expect(getFinishForHex("#123456")).toBe("grain");
    expect(findPaletteSwatch("#123456")).toBeUndefined();
  });
});

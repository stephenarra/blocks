import { describe, expect, it } from "vitest";

import {
  canPlaceDetail,
  createMassingGrid,
  HARBOR_WORKSHOP_RECIPE,
  massingBox,
  massingFootprint,
  PROCEDURAL_CIVIC_RECIPES,
  ROOF_PRIMITIVE_IDS,
  validateBuildingRecipe,
} from "../buildings/procedural/proceduralRecipe";

describe("proceduralRecipe", () => {
  it("validates every civic trade recipe", () => {
    for (const recipe of PROCEDURAL_CIVIC_RECIPES) {
      expect(validateBuildingRecipe(recipe)).toEqual([]);
    }
  });

  it("types roof primitives across harbor recipes", () => {
    for (const recipe of [
      HARBOR_WORKSHOP_RECIPE,
      ...PROCEDURAL_CIVIC_RECIPES,
    ]) {
      expect(ROOF_PRIMITIVE_IDS).toContain(recipe.roofPrimitive);
    }
    const invalid = validateBuildingRecipe({
      ...HARBOR_WORKSHOP_RECIPE,
      roofPrimitive: "hipped" as never,
    });
    expect(invalid.some((line) => line.includes("roof primitive"))).toBe(true);
  });

  it("computes footprint from massing boxes", () => {
    const footprint = massingFootprint(HARBOR_WORKSHOP_RECIPE.boxes);
    expect(footprint.width).toBeCloseTo(0.86, 2);
    expect(footprint.depth).toBeCloseTo(0.76, 2);
    expect(footprint.height).toBeCloseTo(0.76, 2);
  });

  it("rejects detail that overlaps a door reservation", () => {
    const grid = createMassingGrid(HARBOR_WORKSHOP_RECIPE);
    const blocked = massingBox(-0.05, 0.2, -0.33, 0.05, 0.5, -0.28);
    expect(canPlaceDetail(grid, blocked)).toBe(false);
    const free = massingBox(0.2, 0.78, 0.0, 0.28, 1, 0.1);
    expect(canPlaceDetail(grid, free)).toBe(true);
  });

  it("surfaces validation errors for empty recipes", () => {
    const errors = validateBuildingRecipe({
      id: "",
      style: "harbor-cottage",
      boxes: [],
      sockets: [],
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((line) => line.includes("massing"))).toBe(true);
  });
});

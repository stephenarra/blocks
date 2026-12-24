import { describe, expect, it } from "vitest";

import {
  BUILDING_DEFINITIONS,
  BUILDING_ENVIRONMENT_STYLES,
  composeBuilding,
} from "../buildingRegistry";
import { createVillageMeshLayer } from "../buildings";
import { washUniforms } from "../paint";
import { resolveWorld } from "../resolve";
import {
  SEASON_FROST_DENSITY,
  SEASON_OVERGROWTH_BIAS,
  SEASON_TERRAIN_TINT,
  SEASON_WATER_FLOW_SPEED,
  SEASON_WATER_TINT,
  VILLAGE_SEASONS,
  createSeasonBlend,
  seasonValue,
  stepSeasonBlend,
  type VillageSeason,
} from "../seasonVisuals";
import { createVillageWorld } from "../world";

describe("winter authoring proof", () => {
  it("extends the existing VillageSeason enum without adding a duplicate style", () => {
    expect([...VILLAGE_SEASONS]).toEqual(["bloom", "high_water", "winter"]);
    expect(Object.keys(BUILDING_ENVIRONMENT_STYLES).sort()).toEqual(
      ["bloom", "high_water", "winter"]
    );
    expect(SEASON_TERRAIN_TINT.winter).toBe("#dfeae7");
    expect(SEASON_WATER_TINT.winter).toBe("#8aadc0");
    expect(SEASON_WATER_FLOW_SPEED.winter).toBe(0.78);
    expect(SEASON_FROST_DENSITY.winter).toBe(1);
    expect(SEASON_OVERGROWTH_BIAS.winter).toBeLessThan(
      SEASON_OVERGROWTH_BIAS.high_water
    );
  });

  it("normalizes every season transition including winter", () => {
    const seasons = [...VILLAGE_SEASONS] as VillageSeason[];
    for (const from of seasons) {
      for (const to of seasons) {
        const blend = createSeasonBlend();
        stepSeasonBlend(blend, from, 30);
        stepSeasonBlend(blend, to, 0.25);
        expect(blend.bloom + blend.highWater + blend.winter).toBeCloseTo(1, 5);
        stepSeasonBlend(blend, to, 30);
        expect(
          seasonValue(blend, {
            bloom: to === "bloom" ? 1 : 0,
            high_water: to === "high_water" ? 1 : 0,
            winter: to === "winter" ? 1 : 0,
          })
        ).toBeCloseTo(1, 3);
        expect(blend[to === "high_water" ? "highWater" : to]).toBeCloseTo(1, 3);
      }
    }
  });

  it("composes winter onto the cottage definition with preserved reads and frost dressing", () => {
    const cottage = BUILDING_DEFINITIONS.cottage;
    const composition = composeBuilding(cottage, {
      state: "complete",
      season: "winter",
      wear: { age: 0.3, overgrowth: 0.25 },
      housingTier: "lodge",
    });
    expect(composition.environment).toBe(
      BUILDING_ENVIRONMENT_STYLES.winter
    );
    expect(composition.environment.dressingRoot).toBe(
      "season-winter-dressing"
    );
    expect(composition.environment.dressingNodes).toContain(
      "season-frost-drift"
    );
    expect(composition.environment.dressingNodes).toContain(
      "season-bare-twigs"
    );
    expect(composition.environment.preservedReads).toEqual(
      expect.arrayContaining([
        "desire trails",
        "settlement structures",
        "warm windows vs fire",
        "shoreline fog",
        "lifecycle exclusivity",
        "high-water separation",
      ])
    );
    expect(composition.attachmentIds).toEqual(
      expect.arrayContaining([
        "cottage-leaded-windows",
        "cottage-side-lean-to",
        "cottage-roof-dormer",
        "cottage-chimney-smoke",
        "cottage-laundry-line",
        "wear-dressing",
      ])
    );
    expect(composition.dynamicAttachmentIds).toEqual(
      expect.arrayContaining([
        "cottage-chimney-smoke",
        "cottage-laundry-line",
      ])
    );
    expect(composition.tiers.roof).toBe(true);
    expect(composition.tiers.upperTimber).toBe(true);
  });

  it("renders winter dressing and living-paint frost in the live mesh layer", () => {
    const layer = createVillageMeshLayer();
    const previousFrost = washUniforms.uLiveFrost.value;
    const previousSaturation = washUniforms.uLiveSaturation.value;
    try {
      const world = createVillageWorld(42);
      const state = world.getState();
      const plan = resolveWorld(state);
      const cottage = plan.buildings.find((b) => b.kind === "cottage")!;
      const key = `${cottage.x},${cottage.z}`;
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "complete",
              wear: { age: 0.15, scorch: 0, overgrowth: 0.1 },
              season: "winter",
            },
          ],
        ])
      );
      const lodgePlan = {
        ...plan,
        buildings: plan.buildings.map((building) =>
          building.kind === "cottage"
            ? { ...building, housingTier: "lodge" as const }
            : building
        ),
      };
      layer.setSeason("winter");
      layer.sync(state, lodgePlan);
      for (let i = 0; i < 80; i += 1) {
        layer.update(0.1, (i + 1) * 0.1, false);
      }

      const winterDressing = layer.group.getObjectByName(
        "season-winter-dressing"
      );
      expect(winterDressing).toBeDefined();
      expect(winterDressing!.userData.dynamic).toBe(true);
      expect(winterDressing!.children.length).toBeGreaterThan(0);

      const live = layer.getLiveVisualState();
      expect(live.season).toBe("winter");
      expect(live.livingPaintInput.cold).toBeCloseTo(1, 2);
      expect(live.livingPaint.frostAmount).toBeGreaterThan(0.5);
      expect(live.effects.frost).toBeGreaterThan(0.4);
      expect(washUniforms.uLiveFrost.value).toBeCloseTo(live.effects.frost, 6);
      expect(washUniforms.uLiveSaturation.value).toBeCloseTo(
        live.effects.saturationScale,
        6
      );
      expect(live.coverage.total).toBeGreaterThanOrEqual(13);
      expect(live.activeSignalIds).toEqual(
        expect.arrayContaining(["season", "lifecycle", "wear"])
      );

      const container = layer.group.getObjectByName(
        `building-${cottage.id}`
      )!;
      const smoke = container.getObjectByName("cottage-smoke");
      expect(smoke).toBeDefined();
      expect(smoke!.userData.dynamic).toBe(true);

      // Seasonal recovery eases frost back out without rebuilding the layer.
      layer.setSeason("bloom");
      for (let i = 0; i < 120; i += 1) {
        layer.update(0.1, 10 + i * 0.1, false);
      }
      expect(layer.getLiveVisualState().effects.frost).toBeLessThan(0.02);
      expect(washUniforms.uLiveFrost.value).toBeLessThan(0.02);
    } finally {
      washUniforms.uLiveFrost.value = previousFrost;
      washUniforms.uLiveSaturation.value = previousSaturation;
      layer.dispose();
    }
  });
});

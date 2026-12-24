import { describe, expect, it } from "vitest";

import {
  BUILDING_DEFINITIONS,
  BUILDING_KINDS,
} from "../buildingRegistry";
import { createVillageMeshLayer, type SimBuildingVisual } from "../buildings";
import { type BuildingKind, resolveWorld } from "../resolve";
import { SIM_VISUAL_SIGNALS } from "../visualContract";
import {
  createSeasonBlend,
  stepSeasonBlend,
  seasonValue,
  SEASON_TERRAIN_TINT,
  type VillageSeason,
} from "../seasonVisuals";
import { createVillageWorld } from "../world";

// Keep the identifying feature explicit for visual review. Typechecking forces
// a new building to join the same live transition checks as existing buildings.
const silhouettes = {
  cottage: "low pitched roof",
  bakery: "oven chimney",
  inn: "tall half-timbered frontage",
  lighthouse: "lantern gallery",
  chapel: "bell tower",
  tower: "stone crown",
  windmill: "sails",
  market: "awning",
  bridge: "span",
  dock: "jetty",
  workshop: "open bay timber rack",
  boathouse: "boat slip and oars",
  mill: "squat mill wheel",
  smokehouse: "low vent shed",
  kiln: "beehive kiln stack",
  gatehouse: "arched stone gate",
  greenhouse: "pitched glass house",
  observatory: "domed star tower",
  townHall: "clocktower gable",
  weaver: "loom and dye vats",
  well: "covered stone well",
} satisfies Record<BuildingKind, string>;

const overlays = {
  building: "state-scaffolding",
  burning: "fire-overlay",
  ruined: "state-ruin",
} as const;

const seasons = Object.keys(SEASON_TERRAIN_TINT) as VillageSeason[];

describe("village authoring matrix", () => {
  it("keeps matrix silhouettes and live kinds in lockstep with the typed registry", () => {
    expect(Object.keys(silhouettes).sort()).toEqual([...BUILDING_KINDS].sort());
    for (const kind of BUILDING_KINDS) {
      expect(BUILDING_DEFINITIONS[kind].silhouette).toBe(silhouettes[kind]);
    }
  });

  it("blends every season into every other season without dropping pigment weights", () => {
    for (const from of seasons) {
      for (const to of seasons) {
        const blend = createSeasonBlend();
        stepSeasonBlend(blend, from, 30);
        const target = { bloom: 0, high_water: 0, winter: 0 } satisfies Record<
          VillageSeason,
          number
        >;
        target[to] = 1;
        expect(seasonValue(blend, target)).toBeCloseTo(from === to ? 1 : 0);
        expect(stepSeasonBlend(blend, to, 0.25)).toBe(blend);
        expect(Object.values(blend).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
        if (from !== to) {
          expect(seasonValue(blend, target)).toBeGreaterThan(0);
          expect(seasonValue(blend, target)).toBeLessThan(1);
        }
        stepSeasonBlend(blend, to, 30);
        expect(seasonValue(blend, target)).toBeCloseTo(1);
      }
    }
  });

  it("keeps lifecycle layers exclusive and restores each silhouette across seasons", () => {
    const state = createVillageWorld(42).getState();
    const template = resolveWorld(state).buildings[0]!;
    const buildings = (Object.keys(silhouettes) as BuildingKind[]).map(
      (kind, i) => ({
        ...template,
        id: kind,
        kind,
        x: i % state.size,
        z: Math.floor(i / state.size),
        ...(kind === "cottage" ? { housingTier: "lodge" as const } : {}),
      })
    );
    const layer = createVillageMeshLayer();
    try {
      layer.sync(state, { buildings, paths: [], gardens: [] });
      const entries = buildings.map(({ id, kind }) => {
        const root = layer.group.getObjectByName(`building-${id}`)!;
        return { root, base: root.children[0]!, kind };
      });
      let elapsed = 0;
      for (const season of seasons) {
        layer.setSeason(season);
        for (const lifecycle of [
          "building",
          "complete",
          "burning",
          "ruined",
          "complete",
        ] as const) {
          const visuals = new Map<string, SimBuildingVisual>();
          for (const { x, z } of buildings) {
            visuals.set(`${x},${z}`, { lifecycle, season, wear: { age: 0.4 } });
          }
          layer.setSimBuildingVisuals(visuals);
          for (const dusk of [false, true]) {
            elapsed += 0.25;
            layer.update(0.25, elapsed, dusk);
            const live = layer.getLiveVisualState();
            expect(live.season).toBe(season);
            expect(live.coverage.total).toBe(SIM_VISUAL_SIGNALS.length);
            expect(live.signals.find((s) => s.id === "lifecycle")?.active).toBe(
              true
            );
            for (const { root, base, kind } of entries) {
              const context = `${kind} (${silhouettes[kind]}) / ${season} / ${lifecycle} / dusk=${dusk}`;
              expect(base.visible, context).toBe(lifecycle !== "ruined");
              for (const [stage, name] of Object.entries(overlays)) {
                expect(Boolean(root.getObjectByName(name)), context).toBe(
                  stage === lifecycle
                );
              }
              if (kind === "cottage") {
                const smoke = root.getObjectByName("cottage-smoke");
                expect(smoke, context).toBeDefined();
                expect(smoke!.userData.dynamic, context).toBe(true);
              }
            }
          }
        }
      }
    } finally {
      layer.dispose();
    }
  });
});

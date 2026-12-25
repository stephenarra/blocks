import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  VILLAGE_AREAS,
  VILLAGE_LAYOUTS,
  getVillageAreaDefinition,
  isVillageLayoutId,
  normalizeVillageLayout,
  villageLayoutLabel,
  type VillageLayoutId,
} from "../layouts";
import {
  classifyBuildingPlacement,
} from "../buildingRegistry";
import {
  CLASSIC_PLACE_BACKDROP,
  clonePlaceBackdrop,
  deriveBackdropCapabilities,
  resolvePlaceBackdrop,
  villageBackdropSignature,
  type VillagePlaceBackdrop,
} from "../villageEnvironment";
import { compileVillagePlace } from "../place";
import {
  createClassicIslandWorld,
  createVillageWorld,
} from "../world";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../.."
);

function readFile(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

function sourceFiles(dirRelative: string): string[] {
  const root = path.join(REPO_ROOT, dirRelative);
  const files: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".tsx")) continue;
    files.push(path.join(dirRelative, entry.name));
  }
  return files;
}

describe("single village area registry and place backdrop", () => {
  it("registers the live areas through one registry with picker metadata", () => {
    const ids = Object.keys(VILLAGE_AREAS) as VillageLayoutId[];
    expect(ids).toEqual(["cliffside-harbor", "open-water"]);
    expect(DEFAULT_VILLAGE_LAYOUT_ID).toBe("cliffside-harbor");
    expect(isVillageLayoutId(DEFAULT_VILLAGE_LAYOUT_ID)).toBe(true);
    expect(isVillageLayoutId("island")).toBe(false);
    expect(normalizeVillageLayout("island")).toBe("cliffside-harbor");
    expect(normalizeVillageLayout("atlantis")).toBe("cliffside-harbor");
    expect(VILLAGE_LAYOUTS).toBe(VILLAGE_AREAS);

    for (const id of ids) {
      const area = VILLAGE_AREAS[id];
      expect(area.id).toBe(id);
      expect(area.label.length).toBeGreaterThan(0);
      expect(area.description.length).toBeGreaterThan(0);
      expect(area.starter.create).toBeTypeOf("function");
      expect(area.backdrop.waterPresentation).toBe("open-sea");
      expect(getVillageAreaDefinition(id)).toBe(area);
      expect(getVillageAreaDefinition("atlantis").id).toBe(
        DEFAULT_VILLAGE_LAYOUT_ID
      );
      expect(villageLayoutLabel(id)).toBe(area.label);
    }
  });

  it("derives backdrop capabilities from stored place backdrop only", () => {
    const cliffside = VILLAGE_AREAS["cliffside-harbor"].backdrop;
    expect(deriveBackdropCapabilities(cliffside)).toEqual({
      openSeaBackdrop: true,
      coastalAtmosphere: true,
      authoredCoastFeatures: true,
      authoredWaterfalls: true,
      craftedCliffTerrain: true,
    });
    expect(deriveBackdropCapabilities(CLASSIC_PLACE_BACKDROP)).toEqual({
      openSeaBackdrop: false,
      coastalAtmosphere: false,
      authoredCoastFeatures: false,
      authoredWaterfalls: false,
      craftedCliffTerrain: false,
    });

    const custom: VillagePlaceBackdrop = {
      ...CLASSIC_PLACE_BACKDROP,
      shoreSpray: true,
      surfZones: [
        { id: "zone", x: 1, z: 1, radius: 1, strength: 1, label: "Zone" },
      ],
    };
    expect(deriveBackdropCapabilities(custom)).toMatchObject({
      openSeaBackdrop: false,
      coastalAtmosphere: true,
      authoredCoastFeatures: true,
      authoredWaterfalls: false,
      craftedCliffTerrain: false,
    });

    const state = createVillageWorld(42, "cliffside-harbor").getState();
    expect(resolvePlaceBackdrop(state)).toEqual(
      VILLAGE_AREAS["cliffside-harbor"].backdrop
    );
    expect(resolvePlaceBackdrop({})).toEqual(CLASSIC_PLACE_BACKDROP);
    expect(villageBackdropSignature(state.backdrop!)).toBe(
      villageBackdropSignature(VILLAGE_AREAS["cliffside-harbor"].backdrop)
    );

    const clone = clonePlaceBackdrop(cliffside);
    expect(clone).not.toBe(cliffside);
    clone.cliffFaces[0]!.label = "changed";
    expect(cliffside.cliffFaces[0]!.label).not.toBe("changed");

    const classic = createClassicIslandWorld(42).getState();
    expect(classic.preset).toBeUndefined();
    expect(resolvePlaceBackdrop(classic)).toEqual(CLASSIC_PLACE_BACKDROP);
  });

  it("materializes complete editable starter placements without consulting live registries in the compiler", () => {
    for (const layout of ["cliffside-harbor"] as const) {
      const world = createVillageWorld(42, layout);
      const state = world.getState();
      const kinds = (state.placements ?? []).map((placement) => placement.kind);
      expect(kinds).toEqual(
        expect.arrayContaining([
          "bridge",
          "cottage",
          "garden",
          "store",
          "dock",
        ])
      );
      const compiled = compileVillagePlace(state);
      expect(compiled.errors).toEqual([]);
      const siteIds = compiled.layout.sites
        .filter((site) => site.kind !== "crossing")
        .map((site) => `${site.kind}:${site.id}`)
        .sort();
      if (layout === "cliffside-harbor") {
        expect(siteIds).toEqual(
          expect.arrayContaining([
            "garden:garden:6,16",
            "garden:garden:7,16",
            "garden:garden:8,16",
            "fishing:fishing:18,14",
            "fishing:fishing:17,17",
            "store:store:13,14",
            "bridge:bridge:10,15",
            "bridge:bridge:10,6",
          ])
        );
      } else {
        expect(siteIds).toEqual(
          expect.arrayContaining([
            "garden:garden:9,11",
            "garden:garden:9,12",
            "fishing:fishing:13,14",
            "store:store:15,11",
            "bridge:bridge:12,12",
          ])
        );
      }
      expect(compiled.storeSiteId).toBe(
        layout === "cliffside-harbor" ? "store:13,14" : "store:15,11"
      );
    }
  });

  it("removes the retired map registry and keeps compiler/resolution/presentation off starter lookups", () => {
    expect(
      fs.existsSync(
        path.join(REPO_ROOT, "apps/web/src/village-engine/mapRegistry.ts")
      )
    ).toBe(false);

    const engineRoot = "apps/web/src/village-engine";
    const guardedFiles = [
      "resolve.ts",
      "environment.ts",
      "place.ts",
      "placeLayout.ts",
      "workSiteLayout.ts",
      "scene.ts",
      "scenePlan.ts",
      "atmosphere.ts",
      "coastBackdrop.ts",
      "cliffsideFeatures.ts",
      "buildings.ts",
      "view.ts",
    ];
    for (const file of guardedFiles) {
      const source = readFile(`${engineRoot}/${file}`);
      expect(source, `${file} must not import mapRegistry`).not.toMatch(
        /from\s+["']\.\/mapRegistry["']/
      );
      expect(
        source,
        `${file} must not call starter shore helpers`
      ).not.toMatch(
        /\b(deriveCliffsideShore|resolveCliffsideShoreShortage|resolveCliffsideShoreAnchors|authoredGardenCellKeys|ropeBridgeCellKeys)\b/
      );
      expect(source, `${file} must not read workAnchors`).not.toMatch(
        /\.workAnchors\b/
      );
    }
    for (const file of sourceFiles(engineRoot)) {
      if (file.includes("__tests__")) continue;
      const source = readFile(file);
      expect(source, `${file} must not import mapRegistry`).not.toMatch(
        /from\s+["']\.\/mapRegistry["']/
      );
      for (const id of ["cliffside-harbor"] as const) {
        expect(
          source,
          `${file} must not branch on area id ${id}`
        ).not.toMatch(
          new RegExp(`preset\\s*[!=]==?\\s*["']${id}["']`)
        );
      }
    }
  });

  it("keeps core simulation map/environment-agnostic", () => {
    const coreFiles = sourceFiles("packages/core/src/village").filter(
      (file) => !file.includes("__tests__")
    );
    const areaIds = Object.keys(VILLAGE_AREAS);
    for (const file of coreFiles) {
      const source = readFile(file);
      expect(source, `${file} must not import the web engine`).not.toMatch(
        /from\s+["'][^"']*village-engine/
      );
      expect(source, `${file} must not read world.preset`).not.toMatch(
        /\bworld\.preset\b/
      );
      for (const id of areaIds) {
        expect(source, `${file} must not name area ${id}`).not.toMatch(
          new RegExp(`["'\`]${id}["'\`]`)
        );
      }
    }
  });

  it("keeps persist and save validation off starter world materialization", () => {
    const storage = readFile("apps/web/src/village-engine/storage.ts");
    const save = readFile("apps/web/src/village-engine/save.ts");
    const runtime = readFile("apps/web/src/village-engine/runtime.ts");
    expect(storage).not.toMatch(/\bcreateVillageWorld\b/);
    expect(storage).toMatch(/\bstarterTerrainBaseline\b/);
    expect(storage).toMatch(/\bparseSerializedVillage\b/);
    expect(save).toMatch(/\bparseSerializedVillage\b/);
    const parseStart = save.indexOf("export function parseVillageSave");
    const parseEnd = save.indexOf("export function serializeVillageSave");
    expect(parseStart).toBeGreaterThanOrEqual(0);
    expect(parseEnd).toBeGreaterThan(parseStart);
    expect(save.slice(parseStart, parseEnd)).not.toMatch(
      /\bdeserializeVillageState\b/
    );
    expect(runtime).toMatch(/\brestoreVillagePlaceSnapshot\b/);
    expect(runtime).toMatch(/world\.loadState\(/);
  });

  it("classifies only height-derived presentation kinds and accepts a dock placement", () => {
    expect(
      classifyBuildingPlacement({
        terrain: "bank",
        height: 1,
        adjacentToWater: true,
        heightNeighbors: 0,
      })
    ).toBe("dock");
    expect(
      classifyBuildingPlacement({
        terrain: "hill",
        height: 2,
        adjacentToWater: false,
        heightNeighbors: 0,
      })
    ).toBe("windmill");
  });
});

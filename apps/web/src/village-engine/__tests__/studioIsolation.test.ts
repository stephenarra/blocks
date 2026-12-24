import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { BUILDING_DEFINITIONS, BUILDING_KINDS, composeBuilding } from "../buildingRegistry";
import { createVillageMeshLayer, type SimBuildingVisual } from "../buildings";
import { resolveWorld } from "../resolve";
import { STUDIO_ASSETS } from "../studio/studio";
import { readStudioQueryRequest } from "../studioQuery";
import { createVillageWorld } from "../world";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../.."
);

function readVillageEngineSource(file: string): string {
  return fs.readFileSync(
    path.join(REPO_ROOT, "apps/web/src/village-engine", file),
    "utf8"
  );
}

const STUDIO_MODULES = [
  "./studio",
  "./studioAssets",
  "./studioParams",
  "./studioCraftContext",
  "./studioProceduralBuilding",
  "./studioSkylineBuildings",
  "./studioProceduralKinds",
  "./StudioWorkshopPanel",
  "./studioCrateExercise",
  "./studioCrateProp",
  "./studioCritterStage",
  "./StudioShell",
] as const;

const LIVE_FORBIDDEN_MODULES = [
  ...STUDIO_MODULES,
  "./heroCritter",
] as const;

function readAppSource(file: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
}

/** Matches any import specifier, including type-only and dynamic imports. */
function findAnyImports(source: string, targets: readonly string[]): string[] {
  const found: string[] = [];
  const fromRe = /\bfrom\s+["']([^"']+)["']/g;
  for (const match of source.matchAll(fromRe)) {
    if (targets.includes(match[1]!)) found.push(match[1]!);
  }
  const dynamicRe = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of source.matchAll(dynamicRe)) {
    if (targets.includes(match[1]!)) found.push(match[1]!);
  }
  const sideEffectRe = /\bimport\s+["']([^"']+)["']/g;
  for (const match of source.matchAll(sideEffectRe)) {
    if (targets.includes(match[1]!)) found.push(match[1]!);
  }
  return found;
}

function findRuntimeStaticImports(
  source: string,
  targets: readonly string[]
): string[] {
  const found: string[] = [];
  const importRe = /(?:^|\n)\s*import\s+(?!\()([^;]*?)\s+from\s+["']([^"']+)["']/g;
  for (const match of source.matchAll(importRe)) {
    const clause = match[1]!.trim();
    const specifier = match[2]!;
    if (!targets.includes(specifier)) continue;
    if (/^type\b/.test(clause)) continue;
    const braced = /^\{([\s\S]*)\}$/.exec(clause);
    if (braced) {
      const named = braced[1]!
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (named.length > 0 && named.every((part) => /^type\s+/.test(part))) {
        continue;
      }
    }
    found.push(specifier);
  }
  const sideEffectRe = /(?:^|\n)\s*import\s+["']([^"']+)["']/g;
  for (const match of source.matchAll(sideEffectRe)) {
    if (targets.includes(match[1]!)) found.push(match[1]!);
  }
  return found;
}

function collectFiles(dir: string): string[] {
  const full = path.join(REPO_ROOT, dir);
  const results: string[] = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectFiles(rel));
    else if (/\.(ts|tsx)$/.test(entry.name)) results.push(rel);
  }
  return results;
}

describe("live village / Hero Studio isolation", () => {
  it("keeps live scene, buildings, session, registry and core free of Studio module imports", () => {
    const liveFiles = [
      "scene.ts",
      "buildings.ts",
      "session.ts",
      "buildingRegistry.ts",
      "halfTimberHouse.ts",
      "resolve.ts",
      "world.ts",
    ];
    for (const file of liveFiles) {
      const source = readVillageEngineSource(file);
      expect(
        findAnyImports(source, LIVE_FORBIDDEN_MODULES),
        `${file} must not import heroCritter or Studio modules`
      ).toEqual([]);
    }
    // The live village and the shared half-timber house builder never import
    // the Studio hero wrapper; Studio ?studio=cottage keeps createHeroCottage
    // through Studio metadata while live cottage/inn use halfTimberHouse.ts.
    expect(readVillageEngineSource("buildings.ts")).not.toMatch(
      /from\s+["']\.\/heroCottage["']/
    );
    expect(readVillageEngineSource("halfTimberHouse.ts")).not.toMatch(
      /from\s+["']\.\/heroCottage["']/
    );

    const coreFiles = collectFiles("packages/core/src/village");
    for (const rel of coreFiles) {
      const source = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
      expect(source, `${rel} must not import Studio modules`).not.toMatch(
        /village-engine\/(?:studio|studioAssets|studioParams|StudioWorkshopPanel)/
      );
    }
  });

  it("keeps live critter and garden modules off heroCritter and Studio", () => {
    const liveCritterAndGardenFiles = [
      "critters/critterContract.ts",
      "critters/critterWorkshop.ts",
      "critters/critterMicro.ts",
      "critters/critters.ts",
      "critters/figurineCritter.ts",
      "critters/glbCritter.ts",
      "scene.ts",
      "session.ts",
      "villageChrome.tsx",
    ];
    for (const file of liveCritterAndGardenFiles) {
      const source = readVillageEngineSource(file);
      expect(
        findAnyImports(source, LIVE_FORBIDDEN_MODULES),
        `${file} must not import heroCritter or Studio modules (including type-only imports)`
      ).toEqual([]);
    }
    // The procedural hero critter may re-export live contracts for Studio,
    // while live modules keep their own contract module as the source of truth.
    expect(readVillageEngineSource("critters/heroCritter.ts")).toMatch(
      /from\s+["']\.\/critterContract["']/
    );
  });

  it("keeps the live VillageSandbox entry free of static Studio imports", () => {
    const source = readVillageEngineSource("VillageSandbox.tsx");
    expect(findRuntimeStaticImports(source, STUDIO_MODULES)).toEqual([]);
    expect(findAnyImports(source, ["./critters/heroCritter"])).toEqual([]);
    expect(findAnyImports(source, ["./studio/StudioShell"])).toEqual([
      "./studio/StudioShell",
    ]);
    // Studio UI is loaded only through a lazy dynamic import for `?studio=`.
    expect(source).toMatch(/lazy\(\(\)\s*=>\s*import\(\s*["']\.\/studio\/StudioShell["']\s*\)\)/);
    expect(source).not.toMatch(/from\s+["']\.\/studio\/StudioShell["']/);

    const pageSource = readAppSource("apps/web/src/pages/village/index.tsx");
    expect(
      findAnyImports(pageSource, LIVE_FORBIDDEN_MODULES),
      "the /village page entry must not import heroCritter or Studio modules"
    ).toEqual([]);
    expect(pageSource).toMatch(
      /import\(\s*["']@\/village-engine\/VillageSandbox["']\s*\)/
    );
  });

  it("keeps Studio lazy-loaded from StudioShell and still supports ?studio=", () => {
    const shellSource = readVillageEngineSource("studio/StudioShell.tsx");
    expect(findRuntimeStaticImports(shellSource, STUDIO_MODULES)).toEqual([]);
    expect(shellSource).toMatch(/import\(\s*["']\.\/studio["']\s*\)/);
    expect(shellSource).toMatch(/import\(\s*["']\.\/studioParams["']\s*\)/);
    expect(shellSource).toMatch(
      /import\(\s*["']\.\/StudioWorkshopPanel["']\s*\)/
    );
  });

  it("detects ?studio= through the live-safe query helper without Studio imports", () => {
    const source = readVillageEngineSource("studioQuery.ts");
    expect(findRuntimeStaticImports(source, STUDIO_MODULES)).toEqual([]);
    expect(readStudioQueryRequest("").requested).toBe(false);
    expect(readStudioQueryRequest("?foo=bar").requested).toBe(false);
    expect(readStudioQueryRequest("?studio=").requested).toBe(false);
    expect(readStudioQueryRequest("?studio=cottage&dusk=1").requested).toBe(true);
    expect(readStudioQueryRequest("?studio=cottage&dusk=1").search).toBe(
      "?studio=cottage&dusk=1"
    );
  });

  it("builds every live BuildingKind from live scope without Studio sockets", () => {
    const state = createVillageWorld(42).getState();
    const template = resolveWorld(state).buildings[0]!;
    const buildings = BUILDING_KINDS.map((kind, i) => ({
      ...template,
      id: `${kind}-isolation-test`,
      kind,
      x: i % state.size,
      z: Math.floor(i / state.size),
    }));
    const layer = createVillageMeshLayer();
    try {
      const visuals = new Map<string, SimBuildingVisual>();
      for (const building of buildings) {
        visuals.set(`${building.x},${building.z}`, {
          lifecycle: "complete",
          wear: { age: 0.4, overgrowth: 0.3 },
          season: "winter",
        });
      }
      layer.setSimBuildingVisuals(visuals);
      layer.sync(state, { buildings, paths: [], gardens: [] });
      for (const building of buildings) {
        const container = layer.group.getObjectByName(`building-${building.id}`);
        expect(container, building.kind).toBeDefined();
        expect(
          container!.getObjectByName("courtyard-base"),
          `${building.kind} must not mount Studio vignette`
        ).toBeUndefined();
        let meshes = 0;
        container!.traverse((node) => {
          if ((node as { isMesh?: boolean }).isMesh === true) meshes += 1;
        });
        expect(meshes, `${building.kind} produced live meshes`).toBeGreaterThan(0);
      }
    } finally {
      layer.dispose();
    }
  });

  it("rebuilds live base meshes on discrete lifecycle changes but not on wear ticks", () => {
    const world = createVillageWorld(42);
    const state = world.getState();
    const plan = resolveWorld(state);
    const cottage = plan.buildings.find((b) => b.kind === "cottage")!;
    const key = `${cottage.x},${cottage.z}`;
    const layer = createVillageMeshLayer();
    try {
      const lodgePlan = {
        ...plan,
        buildings: plan.buildings.map((building) =>
          building.kind === "cottage"
            ? { ...building, housingTier: "lodge" as const }
            : building
        ),
      };
      layer.sync(state, lodgePlan);
      const container = layer.group.getObjectByName(`building-${cottage.id}`)!;
      const baseBefore = container.children[0]!;
      const modelBefore = baseBefore.children[0]!;
      expect(container.getObjectByName("roof-dormer")).toBeDefined();

      // Continuous wear stays on overlays; it must not rebuild the base mesh.
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "complete",
              wear: { age: 0.5, scorch: 0.1, overgrowth: 0.3 },
              season: "bloom",
            },
          ],
        ])
      );
      expect(container.children[0]).toBe(baseBefore);
      expect(baseBefore.children[0]).toBe(modelBefore);

      // Discrete lifecycle transition composes the actual state and rebuilds.
      const buildingComposition = composeBuilding(BUILDING_DEFINITIONS.cottage, {
        state: "building",
        scope: "live",
        housingTier: "lodge",
      });
      expect(buildingComposition.attachmentIds).not.toContain(
        "cottage-roof-dormer"
      );
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "building",
              wear: { age: 0.5, scorch: 0.1, overgrowth: 0.3 },
              season: "bloom",
            },
          ],
        ])
      );
      expect(container.children[0]).toBe(baseBefore);
      expect(baseBefore.children[0]).not.toBe(modelBefore);
      expect(container.getObjectByName("roof-dormer")).toBeUndefined();
      expect(container.getObjectByName("scaffolding")).toBeDefined();

      // Recovery restores the complete silhouette.
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "complete",
              wear: { age: 0.5, scorch: 0.1, overgrowth: 0.3 },
              season: "bloom",
            },
          ],
        ])
      );
      expect(container.getObjectByName("roof-dormer")).toBeDefined();
      expect(container.getObjectByName("scaffolding")).toBeUndefined();
    } finally {
      layer.dispose();
    }
  });

  it("still mounts the Studio hero cottage with its studio-only vignette", () => {
    const instance = STUDIO_ASSETS.cottage.create(42, "complete");
    try {
      expect(instance.group.getObjectByName("hero-cottage")).toBeDefined();
      expect(instance.group.getObjectByName("courtyard-base")).toBeDefined();
      expect(instance.group.getObjectByName("roof")).toBeDefined();
    } finally {
      instance.dispose();
    }
  });
});

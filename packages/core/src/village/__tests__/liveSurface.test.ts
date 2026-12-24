import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import * as barrel from "../index";
import * as live from "../live";

const STORYBOOK_SYMBOLS = [
  "encodeVillageWorld",
  "decodeVillageWorld",
  "encodeSceneState",
  "composeStorybookEntry",
  "recordStorybookDay",
  "createStarterVillage",
  "advanceGardens",
  "evaluateLivingFabric",
  "evaluatePaleFog",
  "buildVillagePathGraph",
] as const;

const RETIRED_WORLDSIM_SYMBOLS = [
  "createWorldSim",
  "stepWorldSim",
  "applyWorldSimActions",
  "inspectWorldSim",
  "stepWorkCapability",
  "resolveWorkSiteAvailability",
  "createGardenState",
  "stepCliffsideGarden",
  "CLIFFSIDE_GARDEN_WORK_CAPABILITIES",
  "createCliffsideHarborState",
  "cloneCliffsideHarborState",
  "stepCliffsideHarbor",
  "inspectCliffsideHarbor",
  "createHarborWorkState",
  "stepCliffsideHarborWork",
  "CLIFFSIDE_HARBOR_WORK_CAPABILITIES",
  "createSocialState",
  "stepCliffsideSocial",
  "SETTLEMENT_TRADES",
  "cloneSettlementEvolutionState",
  "createCommunityRepairState",
  "startOrRallyCommunityRepair",
  "stepCommunityRepair",
  "inspectCommunityRepair",
  "repairParticipantIds",
  "STRUCTURE_AFFORDANCES",
  "INVENTION_DEFINITIONS",
  "WATCH_SCENARIOS",
  "runWatchPair",
  "COHORT_PRESETS",
  "VILLAGER_SPECIES",
  "SPECIES_TERRITORY_PROFILES",
  "CANONICAL_SIM_SCENARIOS",
  "runSimBenchmarkSuite",
  "HIGH_WATER_DEFAULT_TIDE",
  "evaluateLiveHighWater",
  "createMillMachineryState",
  "stepMillMachinery",
  "millMachineryEquilibrium",
] as const;

const RETIRED_ROOT_MODULES = [
  "worldSim.ts",
  "residentWork.ts",
  "workCapability.ts",
  "workExperience.ts",
  "cliffsideGarden.ts",
  "cliffsideHarbor.ts",
  "cliffsideHarborWork.ts",
  "cliffsideHarborShared.ts",
  "cliffsideSocial.ts",
  "settlementEvolution.ts",
  "communityRepair.ts",
  "affordances.ts",
  "inspectWorldSim.ts",
  "watchScenarios.ts",
  "personalities.ts",
  "territory.ts",
  "simBench.ts",
  "dockConstruction.ts",
  "stairConstruction.ts",
  "constructionProject.ts",
  "projectLabor.ts",
  "equipment.ts",
  "trace.ts",
  "highWater.ts",
  "machinery.ts",
] as const;

const STORYBOOK_MODULES = new Set([
  "simulation.ts",
  "yjs.ts",
  "rules.ts",
  "schema.ts",
  "ai.ts",
  "cards.ts",
  "catalog.ts",
  "fishing.ts",
  "pathfinding.ts",
  "places.ts",
  "visits.ts",
  "gardens.ts",
  "ecosystem.ts",
  "landmarks.ts",
  "cast.ts",
  "discoveries.ts",
  "day.ts",
  "timber.ts",
  "storyBeats.ts",
  "proceduralIdentity.ts",
  "paintedCanvas.ts",
  "foraging.ts",
  "livingFabric.ts",
  "errandBoard.ts",
  "lifeScenes.ts",
  "storybookJournal.ts",
  "pigmentRules.ts",
  "characterRegistry.ts",
  "paleFog.ts",
  "characterIntents.ts",
  "bookRun.ts",
  "adjacencyEvolution.ts",
  "chapterActs.ts",
  "pentimento.ts",
  "placementRead.ts",
  "economy.ts",
  "combat.ts",
  "production.ts",
  "critterIdentity.ts",
  "exploration.ts",
  "hallDeliveries.ts",
  "timberHaul.ts",
]);

function relativeImports(filePath: string): string[] {
  const source = readFileSync(filePath, "utf8");
  const imports: string[] = [];
  const pattern = /(?:from|import)\s+["'](\.\/[^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    imports.push(match[1]!);
  }
  return imports;
}

function resolveModule(fromFile: string, specifier: string): string {
  const base = resolve(dirname(fromFile), specifier);
  if (existsSync(base) && base.endsWith(".ts")) return base;
  if (existsSync(`${base}.ts`)) return `${base}.ts`;
  if (existsSync(resolve(base, "index.ts"))) return resolve(base, "index.ts");
  throw new Error(`Could not resolve ${specifier} from ${fromFile}`);
}

function collectImportGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const current = queue.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const specifier of relativeImports(current)) {
      queue.push(resolveModule(current, specifier));
    }
  }
  return seen;
}

describe("live village core surface", () => {
  it("exports the live village simulation surface", () => {
    const expected = [
      "createVillageSimState",
      "cloneVillageSimState",
      "applyVillageSimCommand",
      "applyVillageSimCommands",
      "applyVillageEnvironment",
      "stepVillageSim",
      "observeVillageSim",
      "inspectVillageSim",
      "createVillageHarness",
      "runVillagePair",
      "benchmarkVillageChunks",
      "normalizeVillageLayout",
      "findVillageRoute",
      "villageReachableNodes",
      "deriveVillageLayout",
      "createProduceRule",
      "createStoreRule",
      "createProjectRule",
      "VILLAGE_FIXED_STEP_SECONDS",
    ] as const;
    for (const name of expected) {
      expect(live, name).toHaveProperty(name);
    }
  });

  it("exports the village surface from the village barrel and villageLive namespace", () => {
    for (const name of [
      "createVillageSimState",
      "stepVillageSim",
      "observeVillageSim",
      "findVillageRoute",
      "VILLAGE_FIXED_STEP_SECONDS",
    ] as const) {
      expect(barrel, name).toHaveProperty(name);
      expect(barrel.villageLive, name).toHaveProperty(name);
      expect((barrel.villageLive as Record<string, unknown>)[name]).toBe(
        (live as Record<string, unknown>)[name]
      );
      expect((live as Record<string, unknown>)[name]).toBeDefined();
    }
  });

  it("does not expose retired WorldSim or storybook-era modules on the live surface or barrel", () => {
    const liveExports = live as Record<string, unknown>;
    const barrelExports = barrel as Record<string, unknown>;
    const namespaceExports = barrel.villageLive as Record<string, unknown>;
    for (const name of [...RETIRED_WORLDSIM_SYMBOLS, ...STORYBOOK_SYMBOLS]) {
      expect(liveExports[name], `live.${name}`).toBeUndefined();
      expect(barrelExports[name], `barrel.${name}`).toBeUndefined();
      expect(namespaceExports[name], `villageLive.${name}`).toBeUndefined();
    }
  });

  it("steps a live village state using only live surface exports", () => {
    const layout = live.normalizeVillageLayout({
      graph: {
        nodes: [{ id: "home" }, { id: "field" }],
        edges: [
          {
            id: "edge:1",
            from: "home",
            to: "field",
            kind: "path",
            passable: true,
          },
        ],
      },
      sites: [
        {
          id: "garden:field",
          kind: "garden",
          nodeIds: ["field"],
          rule: live.createProduceRule({ outputs: { food: 1 } }),
        },
        {
          id: "store:home",
          kind: "store",
          nodeIds: ["home"],
          rule: live.createStoreRule(),
        },
      ],
    });
    const host = live.createVillageSimState({ seed: 42, layout });
    const stepped = live.stepVillageSim(host, live.VILLAGE_FIXED_STEP_SECONDS);
    const observed = live.observeVillageSim(stepped);
    expect(observed.tick).toBe(1);
    expect(observed.graph.nodes).toEqual(
      expect.arrayContaining(["home", "field"])
    );
  });

  it("keeps the live import graph inside the village folder", () => {
    const liveEntry = fileURLToPath(new URL("../live.ts", import.meta.url));
    const graph = collectImportGraph(liveEntry);
    const paths = [...graph].map((path) => resolve(path));
    for (const path of paths) {
      expect(
        path === resolve(liveEntry) || path.includes("/village/sim/"),
        path
      ).toBe(true);
    }
    const basenames = new Set(paths.map((path) => path.split("/").pop()!));
    for (const moduleName of RETIRED_ROOT_MODULES) {
      expect(basenames.has(moduleName), moduleName).toBe(false);
    }
    // The village slice keeps its own module names (including
    // `sim/simulation.ts`); only retired root storybook modules are
    // forbidden here.
    const rootBasenames = new Set(
      paths
        .filter((path) => !path.includes("/village/sim/"))
        .map((path) => path.split("/").pop()!)
    );
    for (const moduleName of STORYBOOK_MODULES) {
      expect(rootBasenames.has(moduleName), moduleName).toBe(false);
    }
  });
});

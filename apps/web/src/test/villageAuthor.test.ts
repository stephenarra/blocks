import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  parseAuthorArgv,
  runVillageAuthor,
  type AuthoringPlan,
} from "../../../../scripts/village-author";
import {
  BUILDING_KINDS,
  BUILDING_ENVIRONMENT_STYLES,
  BUILDING_LIFECYCLE_STATES,
} from "../village-engine/buildingRegistry";
import { VILLAGE_SEASONS } from "../village-engine/seasonVisuals";
import { STUDIO_ASSET_METADATA } from "../village-engine/studio/studioAssets";
import { SIM_VISUAL_SIGNALS } from "../village-engine/visualContract";

const REPO_ROOT = fileURLToPath(new URL("../../../..", import.meta.url));

function runAuthor(args: string[], options: { cwd?: string } = {}) {
  let stdout = "";
  let stderr = "";
  const code = runVillageAuthor(args, {
    repoRoot: REPO_ROOT,
    cwd: options.cwd ?? REPO_ROOT,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
  return { code, stdout, stderr };
}

function runPlanJson(args: string[], options: { cwd?: string } = {}): AuthoringPlan {
  const result = runAuthor([...args, "--json"], options);
  expect(result.code, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as AuthoringPlan;
}

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "village-author-test-"));
}

describe("village:author request parsing", () => {
  it("parses building and style requests with optional style modifier", () => {
    expect(parseAuthorArgv(["building", "church"])).toMatchObject({
      kind: "building",
      subject: "church",
      styleModifier: null,
    });
    expect(
      parseAuthorArgv(["building", "church", "style", "winter", "--json"])
    ).toMatchObject({
      kind: "building",
      subject: "church",
      styleModifier: "winter",
      json: true,
    });
    expect(parseAuthorArgv(["style", "winter"])).toMatchObject({
      kind: "style",
      subject: "winter",
      styleModifier: null,
    });
  });

  it("accepts --flag=value forms and rejects malformed requests", () => {
    expect(parseAuthorArgv(["style", "winter", "--seed=42"]).seed).toBe(42);
    expect(() => parseAuthorArgv([])).toThrow(/missing request/);
    expect(() => parseAuthorArgv(["paint", "church"])).toThrow(/unsupported request kind/);
    expect(() => parseAuthorArgv(["building"])).toThrow(/missing building id/);
    expect(() => parseAuthorArgv(["style"])).toThrow(/missing style id/);
    expect(() => parseAuthorArgv(["building", "../church"])).toThrow(/must be a lowercase identifier/);
    expect(() => parseAuthorArgv(["building", "church", "--unknown"])).toThrow(/unknown flag/);
    expect(() => parseAuthorArgv(["building", "church", "--scaffold"])).toThrow(/requires a value/);
    expect(() => parseAuthorArgv(["building", "church", "--seed", "abc"])).toThrow(/--seed/);
    expect(() =>
      parseAuthorArgv(["building", "church", "style", "winter", "style", "frost"])
    ).toThrow(/style modifier specified more than once/);
    expect(() => parseAuthorArgv(["style", "winter", "--style", "frost"])).toThrow(
      /--style is only valid/
    );
  });

  it("returns usage on --help and errors on CLI misuse", () => {
    const help = runAuthor(["--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("Usage: npm run village:author");

    const missing = runAuthor(["paint", "church"]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("village-author: unsupported request kind");
  });
});

describe("village:author building church plan", () => {
  it("detects the existing chapel equivalent instead of planning a duplicate", () => {
    const plan = runPlanJson(["building", "church"]);
    expect(plan.generator).toBe("village:author");
    expect(plan.classification).toBe("existing-building-equivalent");
    expect(plan.target).toMatchObject({
      kind: "building",
      id: "chapel",
      requestedId: "church",
      existing: true,
      exact: false,
      integrationStrategy: "extend-existing",
    });
    expect(plan.existingContent.exactMatches).toEqual([]);
    expect(plan.existingContent.closestMatches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "chapel", category: "building-kind" }),
      ])
    );
    expect(plan.existingContent.scans.equivalent?.files.map((f) => f.file)).toEqual(
      expect.arrayContaining([
        "apps/web/src/village-engine/resolve.ts",
        "apps/web/src/village-engine/buildings.ts",
        "docs/village/HERO_CRAFT.md",
      ])
    );
    const requestedScanFiles = plan.existingContent.scans.requested.files.map(
      (f: { file: string }) => f.file
    );
    expect(requestedScanFiles.length).toBeLessThanOrEqual(1);
    if (requestedScanFiles.length === 1) {
      expect(requestedScanFiles[0]).toBe(
        "apps/web/src/village-engine/buildings.ts"
      );
    }
    expect(plan.summary).toContain("church -> chapel");
  });

  it("produces actionable, deterministic integration and coverage for the live village", () => {
    const first = runAuthor(["building", "church", "--json"]);
    const second = runAuthor(["building", "church", "--json"]);
    expect(first.code).toBe(0);
    expect(first.stdout).toBe(second.stdout);
    const plan = JSON.parse(first.stdout) as AuthoringPlan;

    const files = plan.integration.map((item) => item.file);
    expect(files).toEqual(
      expect.arrayContaining([
        "apps/web/src/village-engine/heroChapel.ts",
        "apps/web/src/village-engine/resolve.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/studio/studioAssets.ts",
        "apps/web/src/village-engine/studio/studio.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/buildingRegistry.ts",
        "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
        "fixtures/village/cliffside-harbor-seed-42.json",
      ])
    );
    for (const item of plan.integration) {
      expect(item.changes.length, item.file).toBeGreaterThan(0);
      if (item.action === "create") {
        expect(item.exists).toBe(false);
      } else {
        expect(item.exists, item.file).toBe(true);
        expect(fs.existsSync(path.join(REPO_ROOT, item.file)), item.file).toBe(true);
      }
    }

    expect(plan.validation.commands).toEqual(
      expect.arrayContaining([
        "npm run check:village",
        "npm run check",
        "npm run village -- inspect --seed 42 --json",
      ])
    );
    expect(
      plan.validation.commands.some((command) =>
        command.includes("fixtures/village/actions-seed-42.json")
      )
    ).toBe(true);
    expect(
      plan.validation.commands.some((command) =>
        command.includes("--seconds 49")
      )
    ).toBe(true);

    const stateIds = plan.stateCoverage.map((row) => row.id);
    expect(stateIds).toEqual(
      expect.arrayContaining([
        "lifecycle/blueprint",
        "lifecycle/building",
        "lifecycle/complete",
        "lifecycle/burning",
        "lifecycle/ruined",
        "lifecycle/recovery",
        "wear/age",
        "wear/scorch",
        "wear/overgrowth",
        "season/bloom",
        "season/high_water",
        "season/winter",
      ])
    );
    const layerIds = plan.layerCoverage.map((row) => row.id);
    expect(layerIds).toEqual(
      expect.arrayContaining([
        "identity",
        "lifecycle",
        "wear",
        "weather-ground",
        "visibility",
        "lighting-motion",
        "runtime-budget",
        "studio-live",
        "persistence",
      ])
    );
    expect(plan.exclusions.some((item) => /Blueprint/i.test(item.topic))).toBe(true);
    expect(JSON.stringify(plan.artisticDecisions)).toMatch(/bell gable/i);
    expect(JSON.stringify(plan.artisticDecisions)).toMatch(/dusk/i);
    expect(JSON.stringify(plan.artisticDecisions)).toContain("#fbf4e4");
    expect(JSON.stringify(plan.artisticDecisions)).toMatch(/mergeStaticGroup/);
  });

  it("distinguishes an existing building from a new building plan", () => {
    const existing = runPlanJson(["building", "chapel"]);
    expect(existing.classification).toBe("existing-building");
    expect(existing.target.exact).toBe(true);

    const newBuilding = runPlanJson(["building", "spire"]);
    expect(newBuilding.classification).toBe("new-building");
    expect(newBuilding.target).toMatchObject({
      id: "spire",
      existing: false,
      exact: false,
      integrationStrategy: "create-new",
    });
    const files = newBuilding.integration.map((item) => item.file);
    expect(files).toEqual(
      expect.arrayContaining([
        "apps/web/src/village-engine/resolve.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/heroSpire.ts",
        "apps/web/src/village-engine/studio/studioAssets.ts",
        "apps/web/src/village-engine/studio/studio.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      ])
    );
    const resolveStep = newBuilding.integration.find(
      (item) => item.file === "apps/web/src/village-engine/resolve.ts"
    );
    expect(resolveStep?.action).toBe("edit");
    const matrixStep = newBuilding.integration.find(
      (item) =>
        item.file === "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts"
    );
    expect(matrixStep?.action).toBe("edit");
  });
});

describe("village:author style winter plan", () => {
  it("recognizes winter as an existing style and preserves the simulation calendar", () => {
    const plan = runPlanJson(["style", "winter"]);
    expect(plan.classification).toBe("existing-style");
    expect(plan.target).toMatchObject({
      kind: "style",
      id: "winter",
      existing: true,
      exact: true,
      integrationStrategy: "extend-existing",
    });
    expect(plan.existingContent.targetExisting).toBe(true);
    expect(plan.existingContent.style).toMatchObject({
      requested: "winter",
      existing: true,
      matchedId: "winter",
      existingStyleIds: ["bloom", "high_water", "winter"],
    });
    const exactFiles = plan.existingContent.exactMatches[0]?.files ?? [];
    expect(exactFiles).toEqual(
      expect.arrayContaining([
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/buildingRegistry.ts",
      ])
    );
    expect(exactFiles.some((file) => /WORKFLOW\.md$/.test(file))).toBe(false);
    expect(exactFiles.some((file) => /AUTHORING\.md$/.test(file))).toBe(false);

    expect(plan.summary).toMatch(/distinctly NOT a new style/);
    const decisions = JSON.stringify(plan.artisticDecisions);
    expect(decisions).toMatch(/do not add a duplicate winter enum value/);
    expect(decisions).toContain("#dfeae7");
    expect(decisions).toMatch(/frost on exposed edges/i);
    expect(decisions).toMatch(/desire trails/i);
    expect(decisions).toMatch(/warm windows/i);

    expect(plan.integration.map((item) => item.file)).toEqual(
      expect.arrayContaining([
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/buildings.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/atmosphere.ts",
        "apps/web/src/village-engine/buildingRegistry.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
        "apps/web/src/village-engine/__tests__/seasonVisuals.test.ts",
        "apps/web/src/village-engine/__tests__/authoringMatrix.test.ts",
      ])
    );
    expect(
      plan.integration.some(
        (item) =>
          item.file === "apps/web/src/village-engine/seasonVisuals.ts" &&
          item.action === "edit"
      )
    ).toBe(true);
    expect(plan.validation.commands).toEqual(
      expect.arrayContaining([
        "npm run check:village",
        "npm run check",
        "npm run village -- step --seed 42 --seconds 49 --json",
      ])
    );
    expect(plan.stateCoverage.map((row) => row.id)).toEqual(
      expect.arrayContaining([
        "lifecycle/building",
        "lifecycle/complete",
        "lifecycle/burning",
        "lifecycle/ruined",
        "season/bloom",
        "season/high_water",
        "season/winter",
        "state/fog-visibility",
        "state/dusk-lighting",
      ])
    );
    expect(plan.exclusions.some((item) => /No new style/.test(item.topic))).toBe(true);
    expect(plan.exclusions.some((item) => /Simulation calendar/.test(item.topic))).toBe(true);
    expect(plan.validation.checks.some((check) => check.kind === "url")).toBe(true);
  });

  it("distinguishes a new style from existing winter and preserves the season enum", () => {
    const existing = runPlanJson(["style", "winter"]);
    const fresh = runPlanJson(["style", "gothic"]);
    expect(fresh.classification).toBe("new-style");
    expect(fresh.classification).not.toBe(existing.classification);
    expect(fresh.target).toMatchObject({
      kind: "style",
      id: "gothic",
      existing: false,
      exact: false,
      integrationStrategy: "create-new",
    });
    expect(fresh.existingContent.style).toMatchObject({
      requested: "gothic",
      existing: false,
      matchedId: null,
      existingStyleIds: ["bloom", "high_water", "winter"],
    });
    expect(JSON.stringify(fresh.artisticDecisions)).toMatch(/new cross-cutting style contract/);
    expect(fresh.integration.map((item) => item.file)).toEqual(
      expect.arrayContaining([
        "apps/web/src/village-engine/gothicStyle.ts",
        "apps/web/src/village-engine/visualContract.ts",
        "docs/village/VISUAL_READ_CONTRACT.md",
        "apps/web/src/village-engine/palette.ts",
        "apps/web/src/village-engine/kit.ts",
        "apps/web/src/village-engine/scene.ts",
        "apps/web/src/village-engine/seasonVisuals.ts",
      ])
    );
    const seasonStep = fresh.integration.find(
      (item) => item.file === "apps/web/src/village-engine/seasonVisuals.ts"
    );
    expect(seasonStep?.action).toBe("verify");
  });
});

describe("village:author scaffold output", () => {
  it("writes deterministic exclusive-create building scaffold files without touching the repo", () => {
    const repoModule = path.join(
      REPO_ROOT,
      "apps/web/src/village-engine/heroChapel.ts"
    );
    expect(fs.existsSync(repoModule)).toBe(false);

    const dir = makeTempDir();
    const plan = runPlanJson(["building", "church", "--scaffold", dir]);
    expect(plan.scaffold.requested).toBe(true);
    expect(plan.scaffold.strategy).toBe("exclusive-create-no-overwrite");
    expect(plan.scaffold.written).toEqual([
      "apps/web/src/village-engine/heroChapel.ts",
      "apps/web/src/village-engine/__tests__/heroChapel.test.ts",
    ]);
    expect(plan.scaffold.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "apps/web/src/village-engine/heroChapel.ts",
          bytes: expect.any(Number),
        }),
      ])
    );
    for (const rel of plan.scaffold.written) {
      const file = path.join(dir, rel);
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.statSync(file).size).toBeGreaterThan(200);
    }
    const moduleText = fs.readFileSync(
      path.join(dir, "apps/web/src/village-engine/heroChapel.ts"),
      "utf8"
    );
    expect(moduleText).toContain("export function createHeroChapel");
    expect(moduleText).toContain("CHAPEL_LIFECYCLE_STATES");
    expect(moduleText).toContain("mergeStaticGroup");
    expect(moduleText).toContain("addBlueprintStakes");
    expect(moduleText).toContain("createFireOverlay");
    expect(moduleText).toMatch(/Bell gable/i);
    expect(moduleText).toMatch(/dusk/i);
    expect(fs.existsSync(repoModule)).toBe(false);

    // Repeat against the same destination: fails and never overwrites.
    const sentinel = moduleText + "\n// user edit\n";
    fs.writeFileSync(
      path.join(dir, "apps/web/src/village-engine/heroChapel.ts"),
      sentinel
    );
    const second = runAuthor(["building", "church", "--json", "--scaffold", dir]);
    expect(second.code).toBe(1);
    expect(second.stdout).toBe("");
    expect(second.stderr).toContain("refusing to overwrite existing scaffold destination");
    expect(
      fs.readFileSync(
        path.join(dir, "apps/web/src/village-engine/heroChapel.ts"),
        "utf8"
      )
    ).toBe(sentinel);
  });

  it("preflights all scaffold files so a collision writes nothing", () => {
    const dir = makeTempDir();
    const existing = path.join(dir, "apps/web/src/village-engine/heroChapel.ts");
    fs.mkdirSync(path.dirname(existing), { recursive: true });
    fs.writeFileSync(existing, "keep me\n");
    const result = runAuthor([
      "building",
      "church",
      "--json",
      "--scaffold",
      dir,
    ]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("refusing to overwrite");
    expect(fs.readFileSync(existing, "utf8")).toBe("keep me\n");
    expect(
      fs.existsSync(
        path.join(dir, "apps/web/src/village-engine/__tests__/heroChapel.test.ts")
      )
    ).toBe(false);
  });

  it("writes existing-style winter test scaffold and new-style module scaffold", () => {
    const winterDir = makeTempDir();
    const winterPlan = runPlanJson([
      "style",
      "winter",
      "--scaffold",
      winterDir,
    ]);
    expect(winterPlan.scaffold.written).toEqual([
      "apps/web/src/village-engine/__tests__/winterAuthoring.test.ts",
    ]);
    expect(
      fs.existsSync(path.join(winterDir, "apps/web/src/village-engine/winterStyle.ts"))
    ).toBe(false);
    const winterTest = fs.readFileSync(
      path.join(winterDir, "apps/web/src/village-engine/__tests__/winterAuthoring.test.ts"),
      "utf8"
    );
    expect(winterTest).toContain("extends the existing VillageSeason enum");
    expect(winterTest).toContain("stepSeasonBlend");

    const styleDir = makeTempDir();
    const stylePlan = runPlanJson(["style", "gothic", "--scaffold", styleDir]);
    expect(stylePlan.scaffold.written).toEqual([
      "apps/web/src/village-engine/gothicStyle.ts",
      "apps/web/src/village-engine/__tests__/gothicStyle.test.ts",
    ]);
    const styleModule = fs.readFileSync(
      path.join(styleDir, "apps/web/src/village-engine/gothicStyle.ts"),
      "utf8"
    );
    expect(styleModule).toContain('GOTHIC_STYLE_ID = "gothic"');
    expect(styleModule).toContain("costBudget");
    expect(styleModule).toContain("preservedReads");
  });

  it("rejects a scaffold destination that is an existing file", () => {
    const dir = makeTempDir();
    const fileDest = path.join(dir, "not-a-directory");
    fs.writeFileSync(fileDest, "x");
    const result = runAuthor(["style", "winter", "--scaffold", fileDest]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("not a directory");
  });
});

describe("village:author typed registry consumption", () => {
  it("reports inventory directly from typed registry and contract modules", () => {
    const plan = runPlanJson(["building", "cottage"]);
    expect(plan.existingContent.inventory.buildingKinds).toEqual([
      ...BUILDING_KINDS,
    ]);
    expect(plan.existingContent.inventory.seasons).toEqual([...VILLAGE_SEASONS]);
    expect(plan.existingContent.inventory.lifecycleStates).toEqual([
      ...BUILDING_LIFECYCLE_STATES,
    ]);
    expect(plan.existingContent.inventory.visualSignals).toEqual(
      SIM_VISUAL_SIGNALS.map((signal) => signal.id)
    );
    expect(plan.existingContent.inventory.studioAssets).toEqual(
      STUDIO_ASSET_METADATA.map((asset) => ({ ...asset }))
    );
    const composition = plan.artisticDecisions.find(
      (decision) => decision.id === "registry-composition"
    );
    expect(composition?.guidance).toContain("cottage-chimney-smoke");
    expect(composition?.guidance).toContain("cottage-side-lean-to");
    expect(composition?.guidance).toContain(
      BUILDING_ENVIRONMENT_STYLES.winter.dressingRoot
    );
    expect(composition?.guidance).toContain("season-frost-drift");
  });

  it("reads winter environment tokens from the registry rather than duplicating them", () => {
    const plan = runPlanJson(["style", "winter"]);
    const winter = plan.integration.find(
      (item) => item.file === "apps/web/src/village-engine/buildingRegistry.ts"
    );
    expect(winter?.action).toBe("verify");
    expect(winter?.changes.join(" ")).toContain(
      BUILDING_ENVIRONMENT_STYLES.winter.tokens.terrainTint
    );
    expect(winter?.changes.join(" ")).toContain("season-frost-drift");
    expect(plan.existingContent.inventory.seasons).toEqual([...VILLAGE_SEASONS]);
  });
});

describe("village:author alternate root fallback", () => {
  it("keeps source-scan fallback working for --root checkouts without the typed modules", () => {
    const dir = makeTempDir();
    const write = (rel: string, contents: string) => {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, contents);
    };
    write("apps/web/src/village-engine/buildingRegistry.ts", `
export const BUILDING_KINDS = ["cottage", "chapel"] as const;
export const BUILDING_LIFECYCLE_STATES = ["blueprint", "building", "complete", "burning", "ruined"] as const;
export const BUILDING_DEFINITIONS = {
  cottage: {
    studio: { assetId: "cottage", label: "Hero Cottage", cameraPos: [0, 0, 0], target: [0, 0, 0], includeBase: true },
  },
};
`);
    write(
      "apps/web/src/village-engine/resolve.ts",
      'export type { BuildingKind } from "./buildingRegistry";'
    );
    write(
      "apps/web/src/village-engine/seasonVisuals.ts",
      'export const VILLAGE_SEASONS = ["bloom", "high_water", "winter"] as const;'
    );
    write("apps/web/src/village-engine/stateParts.ts", "export {};");
    write("apps/web/src/village-engine/buildings.ts", "export {};");
    write(
      "apps/web/src/village-engine/studio/studioAssets.ts",
      `export const STUDIO_ASSET_METADATA = [{ id: "rabbit", label: "Hero Rabbit", kind: "critter" }];
export const STUDIO_ASSET_IDS = ["rabbit"];`
    );
    write(
      "apps/web/src/village-engine/visualContract.ts",
      'export const SIM_VISUAL_SIGNALS = [{ id: "season" }];'
    );
    write("packages/core/src/village/sim/index.ts", "export {};");
    write("package.json", JSON.stringify({ scripts: {} }));
    const plan = runPlanJson(["building", "chapel", "--root", dir]);
    expect(plan.existingContent.inventory.buildingKinds).toEqual([
      "cottage",
      "chapel",
    ]);
    expect(plan.existingContent.inventory.seasons).toEqual([
      "bloom",
      "high_water",
      "winter",
    ]);
    expect(plan.existingContent.inventory.lifecycleStates).toEqual([
      "blueprint",
      "building",
      "complete",
      "burning",
      "ruined",
    ]);
    expect(plan.existingContent.inventory.visualSignals).toEqual(["season"]);
    expect(plan.existingContent.inventory.studioAssets).toEqual([
      { id: "cottage", label: "Hero Cottage", kind: "building" },
      { id: "rabbit", label: "Hero Rabbit", kind: "critter" },
    ]);
  });
});

describe("village:author error cases", () => {
  it("rejects an invalid repository root", () => {
    const dir = makeTempDir();
    const result = runAuthor(["building", "church", "--root", dir]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("not a Blocks village checkout");
  });

  it("accepts the optional style modifier on building requests and reports style status", () => {
    const plan = runPlanJson(["building", "church", "style", "winter"]);
    expect(plan.classification).toBe("existing-building-equivalent");
    expect(plan.request.styleModifier).toBe("winter");
    expect(plan.existingContent.style).toMatchObject({
      requested: "winter",
      existing: true,
      matchedId: "winter",
    });
    expect(
      plan.artisticDecisions.some((decision) => decision.id === "style-modifier")
    ).toBe(true);
  });
});

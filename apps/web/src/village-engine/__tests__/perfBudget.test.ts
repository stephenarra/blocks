import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_VILLAGE_PERF_BUDGET,
  evaluateVillagePerfBudget,
  parseVillagePerfBudget,
  resolveScenarioBudget,
  type VillagePerfBudgetConfig,
  type VillagePerfBudgetResultInput,
} from "../perfBudget";

function baseScenario(name: string) {
  return {
    name,
    summary: {
      fps: 60,
      frameMs: { p50: 16.7, p95: 16.8, max: 33.3 },
      longFrames: { count: 0, maxMs: 0 },
      stalls: { count: 0, maxMs: 0 },
      renderer: {
        calls: 500,
        triangles: 250_000,
        geometries: 600,
        textures: 56,
        programs: 60,
      },
      rendererPeak: {
        calls: 500,
        triangles: 250_000,
        lines: 100,
        points: 0,
        geometries: 600,
        textures: 56,
        programs: 60,
      },
      simulation: { droppedSimSeconds: 0 },
      timings: {
        scene: { p95: 4 },
        post: { p95: 1 },
        update: { p95: 2 },
      },
    },
  };
}

function resultFor(
  names: readonly string[] = DEFAULT_VILLAGE_PERF_BUDGET.requiredScenarios
): VillagePerfBudgetResultInput {
  return { scenarios: names.map(baseScenario) };
}

describe("village perf budget config", () => {
  it("parses the tracked default budget file and matches the typed default", () => {
    const root = path.resolve(
      fileURLToPath(new URL("../../../../../", import.meta.url))
    );
    const raw = JSON.parse(
      fs.readFileSync(path.join(root, "scripts/village-perf.budgets.json"), "utf8")
    ) as unknown;
    const parsed = parseVillagePerfBudget(raw);
    expect(parsed.errors).toEqual([]);
    expect(parsed.config).toEqual(DEFAULT_VILLAGE_PERF_BUDGET);
  });

  it("rejects malformed configs and unknown or invalid limits", () => {
    expect(parseVillagePerfBudget(null).config).toBeNull();
    expect(parseVillagePerfBudget({ version: 2, defaults: {} }).errors)
      .toContain("budget.version: expected 1");
    const parsed = parseVillagePerfBudget({
      version: 1,
      requiredScenarios: ["gameplay"],
      defaults: {
        minSteadyFps: -1,
        maxDrawCalls: "100",
        mysteryLimit: 5,
      },
      scenarios: { "Bad Name": { maxDrawCalls: 1 } },
    });
    expect(parsed.config).toBeNull();
    expect(parsed.errors.join("\n")).toContain("minSteadyFps");
    expect(parsed.errors.join("\n")).toContain("maxDrawCalls");
    expect(parsed.errors.join("\n")).toContain("mysteryLimit");
    expect(parsed.errors.join("\n")).toContain("invalid scenario name");
  });

  it("merges scenario overrides over defaults", () => {
    const config: VillagePerfBudgetConfig = {
      version: 1,
      requiredScenarios: ["gameplay", "overview"],
      defaults: { maxDrawCalls: 1600, minSteadyFps: 28 },
      scenarios: { gameplay: { maxDrawCalls: 900 } },
    };
    expect(resolveScenarioBudget(config, "gameplay")).toEqual({
      maxDrawCalls: 900,
      minSteadyFps: 28,
    });
    expect(resolveScenarioBudget(config, "overview")).toEqual({
      maxDrawCalls: 1600,
      minSteadyFps: 28,
    });
    expect(resolveScenarioBudget(config, "unknown")).toEqual({
      maxDrawCalls: 1600,
      minSteadyFps: 28,
    });
  });
});

describe("village perf budget evaluation", () => {
  it("passes when every required scenario is within budget", () => {
    const evaluation = evaluateVillagePerfBudget(
      resultFor(),
      DEFAULT_VILLAGE_PERF_BUDGET
    );
    expect(evaluation.passed).toBe(true);
    expect(evaluation.violations).toEqual([]);
    expect(evaluation.evaluatedScenarios).toEqual([
      ...DEFAULT_VILLAGE_PERF_BUDGET.requiredScenarios,
    ]);
    expect(JSON.parse(JSON.stringify(evaluation))).toEqual(evaluation);
  });

  it("reports min fps, max frame, draw-call and phase budget violations", () => {
    const config: VillagePerfBudgetConfig = {
      version: 1,
      requiredScenarios: ["gameplay"],
      defaults: {
        minSteadyFps: 30,
        maxFrameP95Ms: 20,
        maxLongFrameCount: 1,
        maxStallCount: 0,
        maxDrawCalls: 400,
        maxTriangles: 500_000,
        maxPrograms: 50,
        maxSceneP95Ms: 5,
        maxUpdateP95Ms: 1,
      },
    };
    const input = resultFor(["gameplay"]);
    input.scenarios[0]!.summary = {
      ...input.scenarios[0]!.summary,
      fps: 22,
      frameMs: { p95: 42, max: 300 },
      longFrames: { count: 3 },
      stalls: { count: 1 },
      renderer: { calls: 300, triangles: 100_000, programs: 50 },
      rendererPeak: { calls: 800, triangles: 900_000, programs: 70 },
      timings: {
        scene: { p95: 12 },
        update: { p95: 4 },
      },
    };
    const evaluation = evaluateVillagePerfBudget(input, config);
    expect(evaluation.passed).toBe(false);
    const metrics = evaluation.violations.map((entry) => entry.metric);
    expect(metrics).toEqual(
      expect.arrayContaining([
        "minSteadyFps",
        "maxFrameP95Ms",
        "maxLongFrameCount",
        "maxStallCount",
        "maxDrawCalls",
        "maxTriangles",
        "maxPrograms",
        "maxSceneP95Ms",
        "maxUpdateP95Ms",
      ])
    );
    expect(evaluation.violations.find((v) => v.metric === "minSteadyFps"))
      .toMatchObject({ scenario: "gameplay", actual: 22, limit: 30, mode: "min" });
  });

  it("fails on missing required scenarios and missing metrics instead of treating them as zero", () => {
    const config: VillagePerfBudgetConfig = {
      version: 1,
      requiredScenarios: ["gameplay", "overview"],
      defaults: { minSteadyFps: 30, maxDrawCalls: 500 },
    };
    const missingScenario = evaluateVillagePerfBudget(
      resultFor(["gameplay"]),
      config
    );
    expect(missingScenario.passed).toBe(false);
    expect(missingScenario.violations).toContainEqual(
      expect.objectContaining({
        scenario: "overview",
        metric: "scenario",
        mode: "required",
        actual: null,
        limit: "present",
      })
    );

    const missingMetric = evaluateVillagePerfBudget(
      {
        scenarios: [
          {
            name: "gameplay",
            summary: { frameMs: { p95: 16 } },
          },
        ],
      },
      config
    );
    expect(missingMetric.passed).toBe(false);
    expect(missingMetric.violations.map((entry) => entry.metric)).toEqual(
      expect.arrayContaining(["minSteadyFps", "maxDrawCalls"])
    );
    expect(
      missingMetric.violations.every((entry) => entry.actual === null)
    ).toBe(true);
  });

  it("evaluates draw calls, triangles and memory budgets against peak renderer stats, not the last frame", () => {
    const input = resultFor(["overview"]);
    const summary = input.scenarios[0]!.summary;
    // Last frame looks cheap; a shadow-refresh frame earlier in the sample peaked.
    summary.renderer = {
      calls: 600,
      triangles: 300_000,
      geometries: 500,
      textures: 40,
      programs: 60,
    };
    summary.rendererPeak = {
      calls: 1700,
      triangles: 900_000,
      lines: 100,
      points: 0,
      geometries: 520,
      textures: 42,
      programs: 60,
    };
    const overviewBudget: VillagePerfBudgetConfig = {
      ...DEFAULT_VILLAGE_PERF_BUDGET,
      requiredScenarios: ["overview"],
    };
    const evaluation = evaluateVillagePerfBudget(input, overviewBudget);
    expect(evaluation.passed).toBe(false);
    expect(evaluation.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scenario: "overview",
          metric: "maxDrawCalls",
          actual: 1700,
          limit: 1600,
        }),
        expect.objectContaining({
          scenario: "overview",
          metric: "maxTriangles",
          actual: 900_000,
          limit: 850_000,
        }),
      ])
    );
    expect(evaluation.violations).toHaveLength(2);
  });

  it("fails when peak renderer stats are missing even if last-frame stats are present", () => {
    const input = resultFor(["overview"]);
    delete input.scenarios[0]!.summary.rendererPeak;
    const overviewBudget: VillagePerfBudgetConfig = {
      ...DEFAULT_VILLAGE_PERF_BUDGET,
      requiredScenarios: ["overview"],
    };
    const evaluation = evaluateVillagePerfBudget(input, overviewBudget);
    expect(evaluation.passed).toBe(false);
    expect(
      evaluation.violations.filter((v) => v.actual === null).map((v) => v.metric)
    ).toEqual(
      expect.arrayContaining([
        "maxDrawCalls",
        "maxTriangles",
        "maxGeometries",
        "maxTextures",
        "maxPrograms",
      ])
    );
  });

  it("fails when peak programs are missing even if last-frame programs are present", () => {
    const input = resultFor(["overview"]);
    delete input.scenarios[0]!.summary.rendererPeak!.programs;
    input.scenarios[0]!.summary.renderer!.programs = 60;
    input.scenarios[0]!.summary.programs = { after: 60 };
    const evaluation = evaluateVillagePerfBudget(
      input,
      DEFAULT_VILLAGE_PERF_BUDGET
    );
    expect(evaluation.passed).toBe(false);
    expect(evaluation.violations).toContainEqual(
      expect.objectContaining({
        scenario: "overview",
        metric: "maxPrograms",
        actual: null,
        limit: 90,
      })
    );
  });

  it("applies per-scenario overrides from the active budget config", () => {
    const input = resultFor(["gameplay"]);
    input.scenarios[0]!.summary.renderer!.calls = 400;
    input.scenarios[0]!.summary.rendererPeak!.calls = 1200;
    const config: VillagePerfBudgetConfig = {
      ...DEFAULT_VILLAGE_PERF_BUDGET,
      scenarios: { gameplay: { maxDrawCalls: 900 } },
    };
    const evaluation = evaluateVillagePerfBudget(input, config);
    expect(evaluation.passed).toBe(false);
    expect(evaluation.violations).toContainEqual(
      expect.objectContaining({
        scenario: "gameplay",
        metric: "maxDrawCalls",
        actual: 1200,
        limit: 900,
      })
    );
  });
});

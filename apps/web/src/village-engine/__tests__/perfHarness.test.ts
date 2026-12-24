import { describe, expect, it } from "vitest";

import {
  VILLAGE_PERF_VISUAL_SCENARIOS,
  evaluateVillagePerfVisual,
  resolveVillagePerfModes,
  type VillagePerfVisualCapture,
  type VillagePerfVisualEvaluationInput,
  type VillagePerfVisualMode,
} from "../perfHarness";

function captures(
  overrides: Partial<VillagePerfVisualCapture> = {}
): VillagePerfVisualCapture[] {
  return VILLAGE_PERF_VISUAL_SCENARIOS.map((scenario) => ({
    scenario,
    currentExists: true,
    currentBytes: 1000,
    baselineExists: true,
    baselineBytes: 1000,
    comparison: {
      passed: true,
      meanAbsDiff: 1,
      changedFraction: 0.01,
      maxPixelDelta: 32,
      width: 1280,
      height: 800,
    },
    ...overrides,
  }));
}

function input(
  overrides: Partial<VillagePerfVisualEvaluationInput> = {}
): VillagePerfVisualEvaluationInput {
  return {
    mode: "strict",
    captures: captures(),
    baselineDirExists: true,
    baselineDirHasFiles: true,
    dependencyError: null,
    pageErrors: [],
    meanThreshold: 4,
    changedThreshold: 0.12,
    ...overrides,
  };
}

describe("village perf harness modes", () => {
  it("defaults to strict regression and rejects conflicting visual flags", () => {
    expect(
      resolveVillagePerfModes({
        skipVisual: false,
        createVisualBaseline: false,
        updateVisualBaseline: false,
        allowSkip: false,
      })
    ).toEqual({ mode: "strict", allowSkip: false, errors: [] });

    expect(
      resolveVillagePerfModes({
        skipVisual: false,
        createVisualBaseline: true,
        updateVisualBaseline: true,
        allowSkip: false,
      }).errors
    ).toHaveLength(1);
    expect(
      resolveVillagePerfModes({
        skipVisual: true,
        createVisualBaseline: true,
        updateVisualBaseline: false,
        allowSkip: true,
      }).errors
    ).toHaveLength(1);
  });

  it("maps explicit baseline flags to distinct modes", () => {
    expect(
      resolveVillagePerfModes({
        skipVisual: false,
        createVisualBaseline: true,
        updateVisualBaseline: false,
        allowSkip: false,
      }).mode
    ).toBe("create-baseline");
    expect(
      resolveVillagePerfModes({
        skipVisual: false,
        createVisualBaseline: false,
        updateVisualBaseline: true,
        allowSkip: true,
      })
    ).toEqual({ mode: "update-baseline", allowSkip: true, errors: [] });
    expect(
      resolveVillagePerfModes({
        skipVisual: true,
        createVisualBaseline: false,
        updateVisualBaseline: false,
        allowSkip: false,
      }).mode
    ).toBe("skip-visual");
  });
});

describe("village perf strict visual regression", () => {
  it("passes only when every capture and baseline is present and matches", () => {
    const result = evaluateVillagePerfVisual(input());
    expect(result.passed).toBe(true);
    expect(result.action).toBe("compare");
    expect(result.writeBaseline).toBe(false);
    expect(result.failures).toEqual([]);
    expect(result.checked).toHaveLength(VILLAGE_PERF_VISUAL_SCENARIOS.length);
    expect(result.checked.every((check) => check.status === "match")).toBe(true);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it("fails on a missing baseline directory and never creates one implicitly", () => {
    const result = evaluateVillagePerfVisual(
      input({ baselineDirExists: false, baselineDirHasFiles: false })
    );
    expect(result.passed).toBe(false);
    expect(result.action).toBe("blocked");
    expect(result.writeBaseline).toBe(false);
    expect(result.failures.join("\n")).toContain("baseline directory is missing");
    expect(result.failures.join("\n")).toContain("--create-visual-baseline");
  });

  it("fails on a missing or empty capture image", () => {
    const missing = captures();
    missing[0] = { ...missing[0]!, currentExists: false, currentBytes: 0 };
    const missingResult = evaluateVillagePerfVisual(input({ captures: missing }));
    expect(missingResult.passed).toBe(false);
    expect(missingResult.failures).toContain("missing capture: gameplay");
    expect(missingResult.checked[0]).toMatchObject({
      scenario: "gameplay",
      status: "missing-capture",
      passed: false,
    });

    const empty = captures();
    empty[1] = { ...empty[1]!, currentBytes: 0 };
    const emptyResult = evaluateVillagePerfVisual(input({ captures: empty }));
    expect(emptyResult.passed).toBe(false);
    expect(emptyResult.failures).toContain("empty capture: overview");
    expect(emptyResult.checked[1]?.status).toBe("empty-capture");
  });

  it("fails on missing or empty baseline images", () => {
    const missing = captures();
    missing[0] = {
      ...missing[0]!,
      baselineExists: false,
      baselineBytes: 0,
      comparison: null,
    };
    const missingResult = evaluateVillagePerfVisual(input({ captures: missing }));
    expect(missingResult.passed).toBe(false);
    expect(missingResult.failures).toContain("missing baseline image: gameplay");
    expect(missingResult.checked[0]?.status).toBe("missing-baseline");

    const empty = captures();
    empty[1] = { ...empty[1]!, baselineBytes: 0 };
    const emptyResult = evaluateVillagePerfVisual(input({ captures: empty }));
    expect(emptyResult.passed).toBe(false);
    expect(emptyResult.failures).toContain("empty baseline image: overview");
    expect(emptyResult.checked[1]?.status).toBe("empty-baseline");
  });

  it("fails on regressions and compare errors", () => {
    const regression = captures();
    regression[1] = {
      ...regression[1]!,
      comparison: {
        passed: false,
        meanAbsDiff: 22,
        changedFraction: 0.6,
        maxPixelDelta: 200,
        width: 1280,
        height: 800,
      },
    };
    const regressionResult = evaluateVillagePerfVisual(
      input({ captures: regression })
    );
    expect(regressionResult.passed).toBe(false);
    expect(regressionResult.failures).toContain("visual regression: overview");
    expect(regressionResult.checked[1]).toMatchObject({
      scenario: "overview",
      status: "regression",
      passed: false,
      meanAbsDiff: 22,
    });

    const error = captures();
    error[0] = {
      ...error[0]!,
      comparison: null,
      compareError: "boom",
    };
    const errorResult = evaluateVillagePerfVisual(input({ captures: error }));
    expect(errorResult.passed).toBe(false);
    expect(errorResult.failures).toContain("compare error (gameplay): boom");
    expect(errorResult.checked[0]?.status).toBe("compare-error");
  });

  it("fails on page errors and dependency errors even when images match", () => {
    const page = evaluateVillagePerfVisual(
      input({ pageErrors: ["WebGL context lost"] })
    );
    expect(page.passed).toBe(false);
    expect(page.writeBaseline).toBe(false);
    expect(page.failures).toContain("page error: WebGL context lost");

    const dependency = evaluateVillagePerfVisual(
      input({ dependencyError: "sharp is not installed" })
    );
    expect(dependency.passed).toBe(false);
    expect(dependency.failures).toContain(
      "dependency unavailable: sharp is not installed"
    );
    expect(dependency.checked).toEqual([]);
  });
});

describe("village perf explicit baseline creation and updates", () => {
  it("creates a baseline only in explicit create mode and only when absent", () => {
    const created = evaluateVillagePerfVisual(
      input({
        mode: "create-baseline",
        baselineDirExists: false,
        baselineDirHasFiles: false,
      })
    );
    expect(created.passed).toBe(true);
    expect(created.action).toBe("create-baseline");
    expect(created.writeBaseline).toBe(true);
    expect(created.checked.every((c) => c.status === "baseline-created")).toBe(
      true
    );

    const exists = evaluateVillagePerfVisual(
      input({ mode: "create-baseline", baselineDirHasFiles: true })
    );
    expect(exists.passed).toBe(false);
    expect(exists.writeBaseline).toBe(false);
    expect(exists.failures.join("\n")).toContain("already exists");
  });

  it("updates an existing baseline explicitly and refuses when none exists", () => {
    const updated = evaluateVillagePerfVisual(input({ mode: "update-baseline" }));
    expect(updated.passed).toBe(true);
    expect(updated.action).toBe("update-baseline");
    expect(updated.writeBaseline).toBe(true);
    expect(updated.checked.every((c) => c.status === "baseline-updated")).toBe(
      true
    );

    const absent = evaluateVillagePerfVisual(
      input({
        mode: "update-baseline",
        baselineDirExists: false,
        baselineDirHasFiles: false,
      })
    );
    expect(absent.passed).toBe(false);
    expect(absent.writeBaseline).toBe(false);
    expect(absent.failures.join("\n")).toContain("--create-visual-baseline");
  });

  it("never writes a baseline when captures are missing or the page errored", () => {
    const missing = captures();
    missing[VILLAGE_PERF_VISUAL_SCENARIOS.length - 1] = {
      ...missing[VILLAGE_PERF_VISUAL_SCENARIOS.length - 1]!,
      currentExists: false,
      currentBytes: 0,
    };
    for (const mode of [
      "create-baseline",
      "update-baseline",
    ] as VillagePerfVisualMode[]) {
      const result = evaluateVillagePerfVisual(
        input({
          mode,
          captures: missing,
          baselineDirExists: true,
          baselineDirHasFiles: mode === "update-baseline",
        })
      );
      expect(result.passed).toBe(false);
      expect(result.writeBaseline).toBe(false);
    }

    const pageError = evaluateVillagePerfVisual(
      input({
        mode: "create-baseline",
        baselineDirExists: false,
        baselineDirHasFiles: false,
        pageErrors: ["uncaught exception"],
      })
    );
    expect(pageError.passed).toBe(false);
    expect(pageError.writeBaseline).toBe(false);
  });

  it("allows an explicit no-visual skip without treating it as a failed comparison", () => {
    const skipped = evaluateVillagePerfVisual(
      input({
        mode: "skip-visual",
        captures: [],
        baselineDirExists: false,
        baselineDirHasFiles: false,
      })
    );
    expect(skipped.enabled).toBe(false);
    expect(skipped.passed).toBe(true);
    expect(skipped.action).toBe("skip");
    expect(skipped.writeBaseline).toBe(false);
    expect(skipped.skippedReason).toBe("explicit --no-visual");
  });
});

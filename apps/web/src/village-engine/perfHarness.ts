/**
 * Pure decision logic for the `/village` performance + visual regression
 * harness (`scripts/village-perf.mjs`).
 *
 * Default mode is strict: a missing baseline directory/image, missing or empty
 * capture, missing dependency (Playwright/Sharp) or page error fails the run.
 * Baseline creation/updates happen only through explicit flags and never on a
 * missing baseline, so a regression cannot silently rewrite references.
 */

export const VILLAGE_PERF_VISUAL_SCENARIOS = [
  "gameplay",
  "overview",
] as const;

export type VillagePerfVisualScenario =
  (typeof VILLAGE_PERF_VISUAL_SCENARIOS)[number];

export type VillagePerfVisualMode =
  | "strict"
  | "create-baseline"
  | "update-baseline"
  | "skip-visual";

export interface VillagePerfModeFlags {
  skipVisual: boolean;
  createVisualBaseline: boolean;
  updateVisualBaseline: boolean;
  allowSkip: boolean;
}

export interface VillagePerfModeResolution {
  mode: VillagePerfVisualMode;
  allowSkip: boolean;
  errors: string[];
}

/** Validates mutually exclusive visual baseline flags. */
export function resolveVillagePerfModes(
  flags: VillagePerfModeFlags
): VillagePerfModeResolution {
  const errors: string[] = [];
  if (
    flags.skipVisual &&
    (flags.createVisualBaseline || flags.updateVisualBaseline)
  ) {
    errors.push(
      "--no-visual cannot be combined with --create-visual-baseline or --update-visual-baseline"
    );
  }
  if (flags.createVisualBaseline && flags.updateVisualBaseline) {
    errors.push(
      "--create-visual-baseline and --update-visual-baseline are mutually exclusive"
    );
  }
  const mode: VillagePerfVisualMode = flags.skipVisual
    ? "skip-visual"
    : flags.createVisualBaseline
      ? "create-baseline"
      : flags.updateVisualBaseline
        ? "update-baseline"
        : "strict";
  return { mode, allowSkip: flags.allowSkip, errors };
}

export interface VillagePerfImageComparison {
  passed: boolean;
  reason?: string;
  meanAbsDiff?: number;
  changedFraction?: number;
  maxPixelDelta?: number;
  width?: number;
  height?: number;
  current?: unknown;
  baseline?: unknown;
}

export interface VillagePerfVisualCapture {
  scenario: string;
  currentExists: boolean;
  currentBytes: number;
  baselineExists?: boolean;
  baselineBytes?: number;
  comparison?: VillagePerfImageComparison | null;
  compareError?: string | null;
}

export type VillagePerfVisualCheckStatus =
  | "match"
  | "regression"
  | "missing-capture"
  | "empty-capture"
  | "missing-baseline"
  | "empty-baseline"
  | "baseline-created"
  | "baseline-updated"
  | "compare-error"
  | "not-checked";

export interface VillagePerfVisualCheck {
  scenario: string;
  status: VillagePerfVisualCheckStatus;
  passed: boolean;
  meanAbsDiff?: number;
  changedFraction?: number;
  maxPixelDelta?: number;
  width?: number;
  height?: number;
  reason?: string;
  current?: unknown;
  baseline?: unknown;
  error?: string;
}

export interface VillagePerfVisualEvaluationInput {
  mode: VillagePerfVisualMode;
  expectedScenarios?: readonly string[];
  captures: readonly VillagePerfVisualCapture[];
  baselineDirExists: boolean;
  baselineDirHasFiles: boolean;
  dependencyError?: string | null;
  pageErrors?: readonly string[];
  meanThreshold: number;
  changedThreshold: number;
}

export interface VillagePerfVisualEvaluation {
  enabled: boolean;
  mode: VillagePerfVisualMode;
  passed: boolean;
  action:
    | "skip"
    | "compare"
    | "create-baseline"
    | "update-baseline"
    | "blocked";
  writeBaseline: boolean;
  skippedReason: string | null;
  failures: string[];
  checked: VillagePerfVisualCheck[];
  thresholds: {
    meanThreshold: number;
    changedThreshold: number;
  };
}

function copyComparison(
  check: VillagePerfVisualCheck,
  comparison: VillagePerfImageComparison | null | undefined
): VillagePerfVisualCheck {
  if (!comparison) return check;
  if (comparison.reason !== undefined) check.reason = comparison.reason;
  if (comparison.meanAbsDiff !== undefined) {
    check.meanAbsDiff = comparison.meanAbsDiff;
  }
  if (comparison.changedFraction !== undefined) {
    check.changedFraction = comparison.changedFraction;
  }
  if (comparison.maxPixelDelta !== undefined) {
    check.maxPixelDelta = comparison.maxPixelDelta;
  }
  if (comparison.width !== undefined) check.width = comparison.width;
  if (comparison.height !== undefined) check.height = comparison.height;
  if (comparison.current !== undefined) check.current = comparison.current;
  if (comparison.baseline !== undefined) check.baseline = comparison.baseline;
  return check;
}

/**
 * Evaluates visual regression state from already-performed filesystem/image
 * reads. No I/O or sharp calls live here so the failure modes are hermetic.
 */
export function evaluateVillagePerfVisual(
  input: VillagePerfVisualEvaluationInput
): VillagePerfVisualEvaluation {
  const thresholds = {
    meanThreshold: input.meanThreshold,
    changedThreshold: input.changedThreshold,
  };
  if (input.mode === "skip-visual") {
    return {
      enabled: false,
      mode: input.mode,
      passed: true,
      action: "skip",
      writeBaseline: false,
      skippedReason: "explicit --no-visual",
      failures: [],
      checked: [],
      thresholds,
    };
  }

  const failures: string[] = [];
  if (input.dependencyError) {
    failures.push(`dependency unavailable: ${input.dependencyError}`);
  }
  for (const error of input.pageErrors ?? []) {
    failures.push(`page error: ${error}`);
  }
  if (failures.length > 0) {
    return {
      enabled: true,
      mode: input.mode,
      passed: false,
      action: "blocked",
      writeBaseline: false,
      skippedReason: null,
      failures,
      checked: [],
      thresholds,
    };
  }

  const expected = input.expectedScenarios ?? VILLAGE_PERF_VISUAL_SCENARIOS;
  const byScenario = new Map<string, VillagePerfVisualCapture>();
  for (const capture of input.captures) {
    if (byScenario.has(capture.scenario)) {
      failures.push(`duplicate capture for scenario: ${capture.scenario}`);
    }
    byScenario.set(capture.scenario, capture);
  }

  const invalidChecks = new Map<string, VillagePerfVisualCheck>();
  const finalizeChecks = (
    generated: Map<string, VillagePerfVisualCheck>
  ): VillagePerfVisualCheck[] => {
    const ordered: VillagePerfVisualCheck[] = [];
    for (const scenario of expected) {
      const check = invalidChecks.get(scenario) ?? generated.get(scenario);
      if (check) ordered.push(check);
    }
    return ordered;
  };
  const validCaptures: VillagePerfVisualCapture[] = [];
  for (const scenario of expected) {
    const capture = byScenario.get(scenario);
    if (!capture || !capture.currentExists) {
      failures.push(`missing capture: ${scenario}`);
      invalidChecks.set(scenario, {
        scenario,
        status: "missing-capture",
        passed: false,
      });
      continue;
    }
    if (!(capture.currentBytes > 0)) {
      failures.push(`empty capture: ${scenario}`);
      invalidChecks.set(scenario, {
        scenario,
        status: "empty-capture",
        passed: false,
      });
      continue;
    }
    validCaptures.push(capture);
  }

  if (input.mode === "create-baseline") {
    if (input.baselineDirHasFiles) {
      failures.push(
        "visual baseline already exists; use --update-visual-baseline to refresh it explicitly"
      );
    }
    if (failures.length > 0) {
      return {
        enabled: true,
        mode: input.mode,
        passed: false,
        action: "blocked",
        writeBaseline: false,
        skippedReason: null,
        failures,
        checked: finalizeChecks(new Map()),
        thresholds,
      };
    }
    const generated = new Map<string, VillagePerfVisualCheck>();
    for (const capture of validCaptures) {
      generated.set(capture.scenario, {
        scenario: capture.scenario,
        status: "baseline-created",
        passed: true,
      });
    }
    return {
      enabled: true,
      mode: input.mode,
      passed: true,
      action: "create-baseline",
      writeBaseline: true,
      skippedReason: null,
      failures: [],
      checked: finalizeChecks(generated),
      thresholds,
    };
  }

  if (input.mode === "update-baseline") {
    if (!input.baselineDirExists || !input.baselineDirHasFiles) {
      failures.push(
        "visual baseline does not exist; use --create-visual-baseline to create it explicitly"
      );
    }
    if (failures.length > 0) {
      return {
        enabled: true,
        mode: input.mode,
        passed: false,
        action: "blocked",
        writeBaseline: false,
        skippedReason: null,
        failures,
        checked: finalizeChecks(new Map()),
        thresholds,
      };
    }
    const generated = new Map<string, VillagePerfVisualCheck>();
    for (const capture of validCaptures) {
      generated.set(capture.scenario, {
        scenario: capture.scenario,
        status: "baseline-updated",
        passed: true,
      });
    }
    return {
      enabled: true,
      mode: input.mode,
      passed: true,
      action: "update-baseline",
      writeBaseline: true,
      skippedReason: null,
      failures: [],
      checked: finalizeChecks(generated),
      thresholds,
    };
  }

  // Strict regression mode: never writes baselines.
  const generated = new Map<string, VillagePerfVisualCheck>();
  if (!input.baselineDirExists || !input.baselineDirHasFiles) {
    failures.push(
      "visual baseline directory is missing; pass --create-visual-baseline to create it explicitly"
    );
  }
  for (const capture of validCaptures) {
    const scenario = capture.scenario;
    if (!capture.baselineExists) {
      failures.push(`missing baseline image: ${scenario}`);
      generated.set(scenario, {
        scenario,
        status: "missing-baseline",
        passed: false,
      });
      continue;
    }
    if (!(capture.baselineBytes && capture.baselineBytes > 0)) {
      failures.push(`empty baseline image: ${scenario}`);
      generated.set(scenario, {
        scenario,
        status: "empty-baseline",
        passed: false,
      });
      continue;
    }
    if (capture.compareError) {
      failures.push(`compare error (${scenario}): ${capture.compareError}`);
      generated.set(scenario, {
        scenario,
        status: "compare-error",
        passed: false,
        error: capture.compareError,
      });
      continue;
    }
    if (!capture.comparison) {
      failures.push(`comparison missing for scenario: ${scenario}`);
      generated.set(scenario, {
        scenario,
        status: "compare-error",
        passed: false,
        error: "comparison missing",
      });
      continue;
    }
    const passed = capture.comparison.passed === true;
    if (!passed) {
      failures.push(`visual regression: ${scenario}`);
    }
    generated.set(
      scenario,
      copyComparison(
        {
          scenario,
          status: passed ? "match" : "regression",
          passed,
        },
        capture.comparison
      )
    );
  }
  const checks = finalizeChecks(generated);

  const passed = failures.length === 0 && checks.every((check) => check.passed);
  return {
    enabled: true,
    mode: input.mode,
    passed,
    action: passed ? "compare" : "blocked",
    writeBaseline: false,
    skippedReason: null,
    failures,
    checked: checks,
    thresholds,
  };
}

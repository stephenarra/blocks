/**
 * Pure, browser-free performance budget parsing and evaluation for
 * `scripts/village-perf.mjs` (and hermetic tests).
 *
 * Budgets live in `scripts/village-perf.budgets.json` and can be swapped with
 * `--budget-file` / `VILLAGE_PERF_BUDGET_FILE`. Missing metrics or required
 * scenarios are violations; nothing is silently treated as zero and passing.
 */

export const VILLAGE_PERF_BUDGET_FILE = "scripts/village-perf.budgets.json";

export interface VillagePerfBudgetLimits {
  minSteadyFps?: number;
  maxFrameP95Ms?: number;
  maxSteadyFrameMaxMs?: number;
  maxLongFrameCount?: number;
  maxStallCount?: number;
  maxDrawCalls?: number;
  maxTriangles?: number;
  maxGeometries?: number;
  maxTextures?: number;
  maxPrograms?: number;
  maxSceneP95Ms?: number;
  maxPostP95Ms?: number;
  maxUpdateP95Ms?: number;
}

export interface VillagePerfBudgetConfig {
  version: 1;
  requiredScenarios: string[];
  defaults: VillagePerfBudgetLimits;
  scenarios?: Record<string, VillagePerfBudgetLimits>;
}

export type VillagePerfBudgetLimitKey = keyof VillagePerfBudgetLimits;

export const VILLAGE_PERF_BUDGET_LIMIT_KEYS: readonly VillagePerfBudgetLimitKey[] =
  [
    "minSteadyFps",
    "maxFrameP95Ms",
    "maxSteadyFrameMaxMs",
    "maxLongFrameCount",
    "maxStallCount",
    "maxDrawCalls",
    "maxTriangles",
    "maxGeometries",
    "maxTextures",
    "maxPrograms",
    "maxSceneP95Ms",
    "maxPostP95Ms",
    "maxUpdateP95Ms",
  ];

export const DEFAULT_VILLAGE_PERF_BUDGET: VillagePerfBudgetConfig = {
  version: 1,
  requiredScenarios: [
    "gameplay",
    "orbit",
    "overview",
    "speed_4x",
    "pause",
  ],
  defaults: {
    minSteadyFps: 28,
    maxFrameP95Ms: 35,
    maxSteadyFrameMaxMs: 250,
    maxLongFrameCount: 2,
    maxStallCount: 0,
    maxDrawCalls: 1600,
    maxTriangles: 850_000,
    maxGeometries: 1500,
    maxTextures: 120,
    maxPrograms: 90,
    maxSceneP95Ms: 16,
    maxPostP95Ms: 8,
    maxUpdateP95Ms: 8,
  },
};

export interface VillagePerfBudgetViolation {
  scenario: string;
  metric: string;
  mode: "min" | "max" | "required";
  actual: number | null;
  limit: number | "present";
  message: string;
}

export interface VillagePerfBudgetEvaluation {
  passed: boolean;
  violations: VillagePerfBudgetViolation[];
  evaluatedScenarios: string[];
}

export interface VillagePerfBudgetScenarioSummary {
  fps?: number;
  frameMs?: { p50?: number; p95?: number; max?: number };
  longFrames?: { count?: number; maxMs?: number };
  stalls?: { count?: number; maxMs?: number };
  renderer?: {
    calls?: number;
    triangles?: number;
    geometries?: number;
    textures?: number;
    programs?: number;
  };
  rendererPeak?: {
    calls?: number;
    triangles?: number;
    lines?: number;
    points?: number;
    geometries?: number;
    textures?: number;
    programs?: number;
  };
  programs?: { before?: number; after?: number; delta?: number; maxObserved?: number };
  simulation?: { droppedSimSeconds?: number };
  timings?: Record<string, { p95?: number } | undefined>;
}

export interface VillagePerfBudgetScenarioResult {
  name: string;
  summary: VillagePerfBudgetScenarioSummary;
}

export interface VillagePerfBudgetResultInput {
  scenarios: readonly VillagePerfBudgetScenarioResult[];
}

export interface ParseVillagePerfBudgetResult {
  config: VillagePerfBudgetConfig | null;
  errors: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateLimits(
  raw: unknown,
  path: string,
  errors: string[]
): VillagePerfBudgetLimits | null {
  if (!isRecord(raw)) {
    errors.push(`${path}: expected an object of numeric limits`);
    return null;
  }
  const allowed = new Set<string>(VILLAGE_PERF_BUDGET_LIMIT_KEYS);
  const limits: VillagePerfBudgetLimits = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.has(key)) {
      errors.push(`${path}.${key}: unknown budget metric`);
      continue;
    }
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      errors.push(`${path}.${key}: expected a non-negative finite number`);
      continue;
    }
    limits[key as VillagePerfBudgetLimitKey] = value;
  }
  return limits;
}

/** Validates untrusted JSON (file or test fixture) into a strict config. */
export function parseVillagePerfBudget(
  raw: unknown
): ParseVillagePerfBudgetResult {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return {
      config: null,
      errors: ["budget: expected a JSON object"],
    };
  }
  if (raw.version !== 1) errors.push("budget.version: expected 1");
  let requiredScenarios: string[] = [];
  if (raw.requiredScenarios !== undefined) {
    if (
      !Array.isArray(raw.requiredScenarios) ||
      raw.requiredScenarios.some(
        (name) => typeof name !== "string" || name.length === 0
      )
    ) {
      errors.push("budget.requiredScenarios: expected an array of scenario names");
    } else {
      requiredScenarios = [...new Set(raw.requiredScenarios as string[])];
    }
  }
  const defaults = validateLimits(raw.defaults, "budget.defaults", errors);
  let scenarios: Record<string, VillagePerfBudgetLimits> | undefined;
  if (raw.scenarios !== undefined) {
    if (!isRecord(raw.scenarios)) {
      errors.push("budget.scenarios: expected an object keyed by scenario name");
    } else {
      scenarios = {};
      for (const [name, value] of Object.entries(raw.scenarios)) {
        if (!/^[a-z0-9_-]+$/.test(name)) {
          errors.push(`budget.scenarios.${name}: invalid scenario name`);
          continue;
        }
        const limits = validateLimits(
          value,
          `budget.scenarios.${name}`,
          errors
        );
        if (limits) scenarios[name] = limits;
      }
    }
  }
  if (errors.length > 0 || !defaults) {
    return { config: null, errors };
  }
  return {
    config: {
      version: 1,
      requiredScenarios,
      defaults,
      ...(scenarios ? { scenarios } : {}),
    },
    errors,
  };
}

export function resolveScenarioBudget(
  config: VillagePerfBudgetConfig,
  scenarioName: string
): VillagePerfBudgetLimits {
  return {
    ...config.defaults,
    ...(config.scenarios?.[scenarioName] ?? {}),
  };
}

function readBudgetMetrics(
  scenario: VillagePerfBudgetScenarioResult
): Record<VillagePerfBudgetLimitKey, number | null> {
  const summary = scenario.summary ?? {};
  const timing = (name: string): number | null => {
    const value = summary.timings?.[name]?.p95;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const numberOrNull = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) ? value : null;
  return {
    minSteadyFps: numberOrNull(summary.fps),
    maxFrameP95Ms: numberOrNull(summary.frameMs?.p95),
    maxSteadyFrameMaxMs: numberOrNull(summary.frameMs?.max),
    maxLongFrameCount: numberOrNull(summary.longFrames?.count),
    maxStallCount: numberOrNull(summary.stalls?.count),
    // Draw calls and triangles vary with the shadow-map refresh cadence, so
    // budgets evaluate the peak across sampled frames, never a single last frame.
    maxDrawCalls: numberOrNull(summary.rendererPeak?.calls),
    maxTriangles: numberOrNull(summary.rendererPeak?.triangles),
    maxGeometries: numberOrNull(summary.rendererPeak?.geometries),
    maxTextures: numberOrNull(summary.rendererPeak?.textures),
    maxPrograms: numberOrNull(summary.rendererPeak?.programs),
    maxSceneP95Ms: timing("scene"),
    maxPostP95Ms: timing("post"),
    maxUpdateP95Ms: timing("update"),
  };
}

/** Evaluates every required/observed scenario against its merged budget. */
export function evaluateVillagePerfBudget(
  result: VillagePerfBudgetResultInput,
  config: VillagePerfBudgetConfig
): VillagePerfBudgetEvaluation {
  const violations: VillagePerfBudgetViolation[] = [];
  const byName = new Map<string, VillagePerfBudgetScenarioResult>();
  for (const scenario of result.scenarios ?? []) {
    byName.set(scenario.name, scenario);
  }
  for (const name of config.requiredScenarios) {
    if (!byName.has(name)) {
      violations.push({
        scenario: name,
        metric: "scenario",
        mode: "required",
        actual: null,
        limit: "present",
        message: `${name}: required scenario missing from perf result`,
      });
    }
  }
  const evaluatedScenarios: string[] = [];
  for (const scenario of result.scenarios ?? []) {
    const limits = resolveScenarioBudget(config, scenario.name);
    const metrics = readBudgetMetrics(scenario);
    evaluatedScenarios.push(scenario.name);
    for (const key of VILLAGE_PERF_BUDGET_LIMIT_KEYS) {
      const limit = limits[key];
      if (limit === undefined) continue;
      const actual = metrics[key];
      if (actual === null) {
        violations.push({
          scenario: scenario.name,
          metric: key,
          mode: key === "minSteadyFps" ? "min" : "max",
          actual: null,
          limit,
          message: `${scenario.name}: ${key} missing from result`,
        });
        continue;
      }
      const failed =
        key === "minSteadyFps" ? actual < limit : actual > limit;
      if (failed) {
        violations.push({
          scenario: scenario.name,
          metric: key,
          mode: key === "minSteadyFps" ? "min" : "max",
          actual,
          limit,
          message: `${scenario.name}: ${key}=${actual} ${
            key === "minSteadyFps" ? "<" : ">"
          } budget ${limit}`,
        });
      }
    }
  }
  return {
    passed: violations.length === 0,
    violations,
    evaluatedScenarios,
  };
}

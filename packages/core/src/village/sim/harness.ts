/**
 * Opt-in village harness: full event trace collection plus effect summaries.
 *
 * The core reducer keeps only a small bounded event window (`state.events`) so
 * a 0.02 s step never copies unbounded history. Causal IDs remain deterministic
 * even after an event leaves that window. Harness collection is opt-in and
 * wraps synchronous step/command calls to capture the complete trace, which is
 * what tests, paired experiments and long-run benchmarks should use.
 */

import { EMPTY_CARGO, cargoAdd, normalizeCargo } from "./cargo";
import { findVillageRoute, normalizeVillageLayout } from "./graph";
import { deriveVillageLayout } from "./place";
import {
  applyVillageSimCommand,
  applyVillageSimCommands,
  createVillageSimState,
  observeVillageSim,
  stepVillageSim,
  withVillageEventCollector,
} from "./simulation";
import {
  VILLAGE_FIXED_STEP_SECONDS,
  type Cargo,
  type CreateVillageSimStateOptions,
  type VillageCargoLedger,
  type VillageCommand,
  type VillageEvent,
  type VillageEventKind,
  type VillageLayout,
  type VillageObservation,
  type VillagePlaceInput,
  type VillageResidentInit,
  type VillageSimState,
} from "./types";

export type VillageEffectCategory =
  | "decision"
  | "travel"
  | "work"
  | "delivered"
  | "settlement";

export function villageEventCategory(
  kind: VillageEventKind
): VillageEffectCategory {
  switch (kind) {
    case "task_assigned":
    case "task_canceled":
    case "task_completed":
    case "resident_idle":
    case "resident_hungry":
    case "resident_seeking_food":
    case "commitment_reserved":
    case "commitment_released":
    case "project_demand":
    case "project_proposed":
    case "project_supported":
    case "project_selected":
    case "project_canceled":
    case "population_admitted":
    case "population_paused":
    case "population_resumed":
    case "handoff_offered":
    case "handoff_started":
      return "decision";
    case "travel_started":
    case "travel_arrived":
    case "route_invalidated":
    case "route_changed":
    case "resident_relocated":
      return "travel";
    case "work_started":
    case "work_completed":
    case "water_collected":
    case "garden_watered":
    case "cargo_produced":
    case "bridge_repaired":
    case "project_completed":
      return "work";
    case "cargo_delivered":
    case "commitment_fulfilled":
    case "resident_ate":
    case "handoff_completed":
      return "delivered";
    case "graph_replaced":
    case "site_removed":
    case "store_removed":
    case "population_joined":
    case "population_canceled":
      return "settlement";
  }
}

export interface VillageDecisionEffects {
  readonly taskAssigned: number;
  readonly taskCanceled: number;
  readonly taskCompleted: number;
  readonly residentIdle: number;
  readonly residentHungry: number;
  readonly residentSeekingFood: number;
  readonly commitmentsReserved: number;
  readonly commitmentsReleased: number;
  readonly projectDemand: number;
  readonly projectSelected: number;
  readonly handoffsOffered: number;
  readonly handoffsStarted: number;
}

export interface VillageTravelEffects {
  readonly started: number;
  readonly arrived: number;
  readonly routeInvalidated: number;
  readonly routeChanged: number;
  readonly residentRelocated: number;
}

export interface VillageWorkEffects {
  readonly started: number;
  readonly completed: number;
  readonly bridgesRepaired: number;
  readonly projectsCompleted: number;
  readonly sitesCompleted: number;
  readonly progressSeconds: number;
}

export interface VillageDeliveredEffects {
  readonly deliveries: number;
  readonly cargo: Cargo;
  readonly mealsEaten: number;
  readonly commitmentsFulfilled: number;
  readonly handoffsCompleted: number;
}

export interface VillageSettlementEffects {
  readonly graphVersion: number;
  readonly graphReplaced: number;
  readonly storeRemoved: number;
  readonly siteRemoved: number;
  readonly ledger: VillageCargoLedger;
  readonly totals: VillageObservation["totals"];
}

export interface VillageEnvironmentEffects {
  readonly revision: number;
  readonly graphVersion: number;
  readonly pendingCompletions: number;
}

export interface VillageCompletionEffects {
  readonly repairedEvents: number;
  readonly pending: number;
}

export interface VillageEffectSummary {
  readonly eventCount: number;
  readonly retainedEventCount: number;
  readonly byCategory: Readonly<Record<VillageEffectCategory, number>>;
  readonly byKind: Readonly<Record<string, number>>;
  readonly decision: VillageDecisionEffects;
  readonly travel: VillageTravelEffects;
  readonly work: VillageWorkEffects;
  readonly delivered: VillageDeliveredEffects;
  readonly settlement: VillageSettlementEffects;
  readonly environment: VillageEnvironmentEffects;
  readonly completions: VillageCompletionEffects;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * Splits a full trace (or a slice of one) into decision, travel, work,
 * delivered and settlement effects plus the current settlement snapshot.
 */
export function summarizeVillageEffects(
  state: VillageSimState,
  events: readonly VillageEvent[]
): VillageEffectSummary {
  const byCategory: Record<VillageEffectCategory, number> = {
    decision: 0,
    travel: 0,
    work: 0,
    delivered: 0,
    settlement: 0,
  };
  const byKindRaw: Record<string, number> = {};
  let taskAssigned = 0;
  let taskCanceled = 0;
  let taskCompleted = 0;
  let residentIdle = 0;
  let residentHungry = 0;
  let residentSeekingFood = 0;
  let commitmentsReserved = 0;
  let commitmentsReleased = 0;
  let projectDemand = 0;
  let projectSelected = 0;
  let handoffsOffered = 0;
  let handoffsStarted = 0;
  let handoffsCompleted = 0;
  let travelStarted = 0;
  let travelArrived = 0;
  let routeInvalidated = 0;
  let routeChanged = 0;
  let residentRelocated = 0;
  let workStarted = 0;
  let workCompleted = 0;
  let bridgesRepaired = 0;
  let projectsCompleted = 0;
  let deliveries = 0;
  let deliveredCargo: Cargo = EMPTY_CARGO;
  let mealsEaten = 0;
  let commitmentsFulfilled = 0;
  let graphReplaced = 0;
  let storeRemoved = 0;
  let siteRemoved = 0;

  for (const event of events) {
    byKindRaw[event.kind] = (byKindRaw[event.kind] ?? 0) + 1;
    byCategory[villageEventCategory(event.kind)] += 1;
    switch (event.kind) {
      case "task_assigned":
        taskAssigned += 1;
        break;
      case "task_canceled":
        taskCanceled += 1;
        break;
      case "task_completed":
        taskCompleted += 1;
        break;
      case "resident_idle":
        residentIdle += 1;
        break;
      case "resident_hungry":
        residentHungry += 1;
        break;
      case "resident_seeking_food":
        residentSeekingFood += 1;
        break;
      case "commitment_reserved":
        commitmentsReserved += 1;
        break;
      case "commitment_released":
        commitmentsReleased += 1;
        break;
      case "project_demand":
        projectDemand += 1;
        break;
      case "project_selected":
        projectSelected += 1;
        break;
      case "handoff_offered":
        handoffsOffered += 1;
        break;
      case "handoff_started":
        handoffsStarted += 1;
        break;
      case "handoff_completed":
        handoffsCompleted += 1;
        break;
      case "travel_started":
        travelStarted += 1;
        break;
      case "travel_arrived":
        travelArrived += 1;
        break;
      case "route_invalidated":
        routeInvalidated += 1;
        break;
      case "route_changed":
        routeChanged += 1;
        break;
      case "resident_relocated":
        residentRelocated += 1;
        break;
      case "work_started":
        workStarted += 1;
        break;
      case "work_completed":
        workCompleted += 1;
        break;
      case "bridge_repaired":
        bridgesRepaired += 1;
        break;
      case "project_completed":
        projectsCompleted += 1;
        break;
      case "cargo_delivered":
        deliveries += 1;
        deliveredCargo = cargoAdd(deliveredCargo, normalizeCargo(event.cargo));
        break;
      case "resident_ate":
        mealsEaten += 1;
        break;
      case "commitment_fulfilled":
        commitmentsFulfilled += 1;
        break;
      case "graph_replaced":
        graphReplaced += 1;
        break;
      case "store_removed":
        storeRemoved += 1;
        break;
      case "site_removed":
        siteRemoved += 1;
        break;
    }
  }

  const byKind: Record<string, number> = {};
  for (const key of Object.keys(byKindRaw).sort(compareText)) {
    byKind[key] = byKindRaw[key]!;
  }
  const observation = observeVillageSim(state);
  let sitesCompleted = 0;
  let progressSeconds = 0;
  for (const site of observation.sites) {
    sitesCompleted += site.completed;
    progressSeconds += site.progressSeconds;
  }

  return {
    eventCount: events.length,
    retainedEventCount: state.events.length,
    byCategory,
    byKind,
    decision: {
      taskAssigned,
      taskCanceled,
      taskCompleted,
      residentIdle,
      residentHungry,
      residentSeekingFood,
      commitmentsReserved,
      commitmentsReleased,
      projectDemand,
      projectSelected,
      handoffsOffered,
      handoffsStarted,
    },
    travel: {
      started: travelStarted,
      arrived: travelArrived,
      routeInvalidated,
      routeChanged,
      residentRelocated,
    },
    work: {
      started: workStarted,
      completed: workCompleted,
      bridgesRepaired,
      projectsCompleted,
      sitesCompleted,
      progressSeconds,
    },
    delivered: {
      deliveries,
      cargo: deliveredCargo,
      mealsEaten,
      commitmentsFulfilled,
      handoffsCompleted,
    },
    settlement: {
      graphVersion: state.graphVersion,
      graphReplaced,
      storeRemoved,
      siteRemoved,
      ledger: observation.ledger,
      totals: observation.totals,
    },
    environment: {
      revision: state.environmentRevision,
      graphVersion: state.graphVersion,
      pendingCompletions: state.pendingCompletions.length,
    },
    completions: {
      repairedEvents: bridgesRepaired,
      pending: state.pendingCompletions.length,
    },
  };
}

export type VillageHarnessOptions =
  | CreateVillageSimStateOptions
  | { readonly state: VillageSimState };

/** Stateful opt-in harness around the pure village reducers. */
export class VillageHarness {
  private current: VillageSimState;
  private readonly trace: VillageEvent[];

  constructor(options: VillageHarnessOptions) {
    if ("state" in options) {
      this.current = options.state;
      this.trace = [...options.state.events];
    } else {
      this.current = createVillageSimState(options);
      this.trace = [];
    }
  }

  getState(): VillageSimState {
    return this.current;
  }

  /** Complete trace collected since the harness started. */
  getEvents(): readonly VillageEvent[] {
    return this.trace;
  }

  getRetainedEventCount(): number {
    return this.current.events.length;
  }

  step(dt: number = VILLAGE_FIXED_STEP_SECONDS): VillageSimState {
    const next = withVillageEventCollector(
      (event) => {
        this.trace.push(event);
      },
      () => stepVillageSim(this.current, dt)
    );
    this.current = next;
    return next;
  }

  applyCommand(command: VillageCommand): VillageSimState {
    const next = withVillageEventCollector(
      (event) => {
        this.trace.push(event);
      },
      () => applyVillageSimCommand(this.current, command)
    );
    this.current = next;
    return next;
  }

  applyCommands(commands: readonly VillageCommand[]): VillageSimState {
    const next = withVillageEventCollector(
      (event) => {
        this.trace.push(event);
      },
      () => applyVillageSimCommands(this.current, commands)
    );
    this.current = next;
    return next;
  }

  /** Observation with the full collected trace substituted for the window. */
  observe(): VillageObservation {
    return {
      ...observeVillageSim(this.current),
      events: this.trace.slice(),
    };
  }

  /** Observation exactly as core exposes it (bounded recent events). */
  observeRetained(): VillageObservation {
    return observeVillageSim(this.current);
  }

  /** Summarize effects over the full collected trace. */
  metrics(): VillageEffectSummary {
    return summarizeVillageEffects(this.current, this.trace);
  }

  /** Summarize effects over trace events from `eventIndex` onward. */
  metricsSince(eventIndex: number): VillageEffectSummary {
    return summarizeVillageEffects(
      this.current,
      this.trace.slice(Math.max(0, eventIndex))
    );
  }
}

export function createVillageHarness(
  options: VillageHarnessOptions
): VillageHarness {
  return new VillageHarness(options);
}

// ---------------------------------------------------------------------------
// Deterministic long-run chunk benchmark
// ---------------------------------------------------------------------------

export const VILLAGE_BENCHMARK_SEEDS: readonly number[] = [42, 7, 1337];
export const VILLAGE_BENCHMARK_CHUNK_SECONDS = 20;
export const VILLAGE_BENCHMARK_CHUNKS = 6;

export const VILLAGE_BENCHMARK_PLACE: VillagePlaceInput = {
  terrain: [
    ["meadow", "meadow", "water", "meadow", "meadow"],
    ["meadow", "bank", "water", "bank", "meadow"],
    ["meadow", "meadow", "water", "meadow", "meadow"],
  ],
  structures: [
    { id: "store", kind: "storehouse", x: 0, z: 1 },
    { id: "garden", kind: "garden", x: 4, z: 1 },
    { id: "fishing", kind: "fishing", x: 1, z: 2 },
    {
      id: "garden-bridge",
      kind: "bridge",
      x: 2,
      z: 1,
      endpoints: [
        { x: 1, z: 1 },
        { x: 3, z: 1 },
      ],
      state: "open",
    },
  ],
};

const BENCHMARK_NODES = [
  "cell:0,1",
  "cell:1,1",
  "cell:0,0",
  "cell:1,0",
  "cell:3,1",
  "cell:4,1",
  "cell:3,0",
  "cell:4,0",
];

export const VILLAGE_BENCHMARK_RESIDENTS: readonly VillageResidentInit[] =
  BENCHMARK_NODES.map((nodeId, index) => ({
    id: `r${index + 1}`,
    nodeId,
    homeNodeId: nodeId,
    capacity: 1,
  }));

export function createVillageBenchmarkState(seed: number): VillageSimState {
  return createVillageSimState({
    seed,
    place: VILLAGE_BENCHMARK_PLACE,
    residents: VILLAGE_BENCHMARK_RESIDENTS,
    storeCargo: { food: 0, materials: 0 },
  });
}

export interface VillageChunkBenchmark {
  readonly chunk: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly wallMs: number;
  readonly eventCount: number;
  readonly retainedEvents: number;
  readonly effects: VillageEffectSummary;
}

export interface VillageSeedBenchmark {
  readonly seed: number;
  readonly chunks: readonly VillageChunkBenchmark[];
  readonly totalWallMs: number;
  readonly fullTraceEvents: number;
  readonly retainedEvents: number;
  readonly finalEffects: VillageEffectSummary;
  readonly outcomeSignature: string;
}

export interface VillageBenchmarkOptions {
  readonly seeds?: readonly number[];
  readonly chunkSeconds?: number;
  readonly chunks?: number;
  /** Override the scenario while keeping the same rules for every seed. */
  readonly createState?: (seed: number) => VillageSimState;
}

export interface VillageBenchmarkResult {
  readonly seeds: readonly number[];
  readonly chunkSeconds: number;
  readonly chunks: number;
  readonly totalWallMs: number;
  readonly results: readonly VillageSeedBenchmark[];
}

function nowMs(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Deterministic digest of observable state plus the complete event trace. */
export function villageOutcomeSignature(
  state: VillageSimState,
  events: readonly VillageEvent[] = state.events
): string {
  const observation = observeVillageSim(state);
  const payload = {
    observation: { ...observation, events: [] },
    events,
  };
  return hashText(JSON.stringify(payload));
}

export function benchmarkVillageChunks(
  options: VillageBenchmarkOptions = {}
): VillageBenchmarkResult {
  const seeds = options.seeds ?? VILLAGE_BENCHMARK_SEEDS;
  const chunkSeconds =
    options.chunkSeconds ?? VILLAGE_BENCHMARK_CHUNK_SECONDS;
  const chunks = options.chunks ?? VILLAGE_BENCHMARK_CHUNKS;
  if (!Number.isFinite(chunkSeconds) || chunkSeconds <= 0) {
    throw new Error("village benchmark chunkSeconds must be positive");
  }
  if (!Number.isInteger(chunks) || chunks <= 0) {
    throw new Error("village benchmark chunks must be a positive integer");
  }
  const stepsPerChunk = Math.max(
    1,
    Math.round(chunkSeconds / VILLAGE_FIXED_STEP_SECONDS)
  );
  const createState = options.createState ?? createVillageBenchmarkState;
  const results: VillageSeedBenchmark[] = [];
  const totalStart = nowMs();

  for (const seed of seeds) {
    const seedStart = nowMs();
    const harness = createVillageHarness({ state: createState(seed) });
    const chunkResults: VillageChunkBenchmark[] = [];
    for (let chunk = 0; chunk < chunks; chunk += 1) {
      const stateBefore = harness.getState();
      const startTick = stateBefore.tick;
      const startSeconds = stateBefore.elapsedSeconds;
      const eventStart = harness.getEvents().length;
      const chunkStart = nowMs();
      for (let step = 0; step < stepsPerChunk; step += 1) {
        harness.step();
      }
      const wallMs = roundMs(nowMs() - chunkStart);
      const stateAfter = harness.getState();
      const chunkEvents = harness.getEvents().slice(eventStart);
      chunkResults.push({
        chunk,
        startTick,
        endTick: stateAfter.tick,
        startSeconds,
        endSeconds: stateAfter.elapsedSeconds,
        wallMs,
        eventCount: chunkEvents.length,
        retainedEvents: stateAfter.events.length,
        effects: summarizeVillageEffects(stateAfter, chunkEvents),
      });
    }
    const state = harness.getState();
    const events = harness.getEvents();
    results.push({
      seed,
      chunks: chunkResults,
      totalWallMs: roundMs(nowMs() - seedStart),
      fullTraceEvents: events.length,
      retainedEvents: state.events.length,
      finalEffects: summarizeVillageEffects(state, events),
      outcomeSignature: villageOutcomeSignature(state, events),
    });
  }

  return {
    seeds,
    chunkSeconds,
    chunks,
    totalWallMs: roundMs(nowMs() - totalStart),
    results,
  };
}

// ---------------------------------------------------------------------------
// Paired experiments and separate evidence metrics
// ---------------------------------------------------------------------------

/**
 * Repeated idle/hunger notices are trace churn, not visible activity. Paired
 * metrics exclude them explicitly and report how many were filtered so a
 * quiet simulation cannot look busy just from repeated idle re-evaluation.
 */
export const VILLAGE_IDLE_TRACE_EVENT_KINDS: readonly VillageEventKind[] =
  Object.freeze(["resident_idle", "resident_hungry"]);

export function isVillageIdleTraceEvent(event: VillageEvent): boolean {
  return VILLAGE_IDLE_TRACE_EVENT_KINDS.includes(event.kind);
}

export interface VillageMetricValue {
  readonly value: number | null;
  readonly unit: string;
  readonly numerator?: number;
  readonly denominator?: number;
  readonly unavailableReason?: string;
}

export interface VillageMetricDifference {
  readonly value: number | null;
  readonly treatment: number | null;
  readonly control: number | null;
  readonly unit: string;
  readonly unavailableReason?: string;
}

function roundMetric(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Builds one metric with explicit missing/zero semantics:
 * a finite value (including 0) was observed; null always carries a reason.
 */
export function createVillageMetricValue(
  value: number | null,
  unit: string,
  options: {
    readonly numerator?: number;
    readonly denominator?: number;
    readonly unavailableReason?: string;
  } = {}
): VillageMetricValue {
  const numerator =
    options.numerator === undefined ? undefined : roundMetric(options.numerator);
  const denominator =
    options.denominator === undefined
      ? undefined
      : roundMetric(options.denominator);
  if (value === null || !Number.isFinite(value)) {
    return {
      value: null,
      unit,
      ...(numerator !== undefined ? { numerator } : {}),
      ...(denominator !== undefined ? { denominator } : {}),
      unavailableReason: options.unavailableReason ?? "not_observed",
    };
  }
  return {
    value: roundMetric(value),
    unit,
    ...(numerator !== undefined ? { numerator } : {}),
    ...(denominator !== undefined ? { denominator } : {}),
  };
}

export function shareVillageMetric(
  count: number,
  total: number,
  unavailableReason = "no_denominator"
): VillageMetricValue {
  if (!(total > 0)) {
    return createVillageMetricValue(null, "share", {
      numerator: count,
      denominator: total,
      unavailableReason,
    });
  }
  return createVillageMetricValue(count / total, "share", {
    numerator: count,
    denominator: total,
  });
}

export function differenceVillageMetric(
  treatment: VillageMetricValue,
  control: VillageMetricValue,
  unit: string
): VillageMetricDifference {
  if (treatment.value === null || control.value === null) {
    return {
      value: null,
      treatment: treatment.value,
      control: control.value,
      unit,
      unavailableReason:
        treatment.unavailableReason ??
        control.unavailableReason ??
        "comparison_metric_unavailable",
    };
  }
  return {
    value: roundMetric(treatment.value - control.value),
    treatment: treatment.value,
    control: control.value,
    unit,
  };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(",")}}`;
}

/** Stable layout identity used to compare paired runs across seeds/edits. */
export function villageLayoutFingerprint(layout: VillageLayout): string {
  const normalized = normalizeVillageLayout(layout);
  const canonical = canonicalJson(normalized);
  let hash = 0x811c9dc5;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= canonical.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16).padStart(8, "0")}-${normalized.graph.nodes.length}n-${normalized.graph.edges.length}e-${normalized.sites.length}s`;
}

interface MicroEventWindow {
  readonly startSim?: number;
  readonly endSim?: number;
  readonly includeStart?: boolean;
  readonly includeEnd?: boolean;
}

const WINDOW_EPSILON = 1e-9;

function eventWithinWindow(
  event: VillageEvent,
  options: MicroEventWindow
): boolean {
  const start = options.startSim ?? -Infinity;
  const end = options.endSim ?? Infinity;
  const includeStart = options.includeStart ?? true;
  const includeEnd = options.includeEnd ?? true;
  if (includeStart ? event.time < start - WINDOW_EPSILON : event.time <= start + WINDOW_EPSILON) {
    return false;
  }
  if (includeEnd ? event.time > end + WINDOW_EPSILON : event.time >= end - WINDOW_EPSILON) {
    return false;
  }
  return true;
}

export interface VillageActivityMetrics {
  readonly startSim: number | null;
  readonly endSim: number | null;
  readonly eventCount: VillageMetricValue;
  readonly excludedIdleEvents: VillageMetricValue;
  readonly taskAssigned: VillageMetricValue;
  readonly taskCanceled: VillageMetricValue;
  readonly taskCompleted: VillageMetricValue;
  readonly routeInvalidated: VillageMetricValue;
  readonly routeChanged: VillageMetricValue;
  readonly travelStarted: VillageMetricValue;
  readonly travelArrived: VillageMetricValue;
  readonly workStarted: VillageMetricValue;
  readonly workCompleted: VillageMetricValue;
  readonly cargoDelivered: VillageMetricValue;
  readonly handoffsOffered: VillageMetricValue;
  readonly handoffsStarted: VillageMetricValue;
  readonly handoffsCompleted: VillageMetricValue;
  readonly graphReplaced: VillageMetricValue;
  readonly routeEvents: readonly {
    readonly id: string;
    readonly kind: VillageEventKind;
    readonly time: number;
    readonly actorId: string | null;
    readonly nodeId: string | null;
    readonly edgeId: string | null;
    readonly summary: string;
  }[];
}

/**
 * Separates real state-changing events from idle trace churn. Counts are
 * observed values including zero; idle events are counted only in
 * `excludedIdleEvents`, never folded into activity totals.
 */
export function summarizeVillageActivityMetrics(
  events: readonly VillageEvent[],
  options: MicroEventWindow = {}
): VillageActivityMetrics {
  const selected: VillageEvent[] = [];
  let excludedIdleEvents = 0;
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    if (!eventWithinWindow(event, options)) continue;
    if (isVillageIdleTraceEvent(event)) {
      excludedIdleEvents += 1;
      continue;
    }
    selected.push(event);
  }
  const count = (kind: VillageEventKind): number =>
    selected.filter((event) => event.kind === kind).length;
  const routeEvents = selected
    .filter(
      (event) =>
        event.kind === "route_invalidated" || event.kind === "route_changed"
    )
    .map((event) => ({
      id: event.id,
      kind: event.kind,
      time: event.time,
      actorId: event.actorId,
      nodeId: event.nodeId,
      edgeId: event.edgeId,
      summary: event.summary,
    }));
  return {
    startSim:
      options.startSim === undefined || !Number.isFinite(options.startSim)
        ? null
        : roundMetric(options.startSim),
    endSim:
      options.endSim === undefined || !Number.isFinite(options.endSim)
        ? null
        : roundMetric(options.endSim),
    eventCount: createVillageMetricValue(selected.length, "events"),
    excludedIdleEvents: createVillageMetricValue(
      excludedIdleEvents,
      "events"
    ),
    taskAssigned: createVillageMetricValue(count("task_assigned"), "events"),
    taskCanceled: createVillageMetricValue(count("task_canceled"), "events"),
    taskCompleted: createVillageMetricValue(count("task_completed"), "events"),
    routeInvalidated: createVillageMetricValue(
      count("route_invalidated"),
      "events"
    ),
    routeChanged: createVillageMetricValue(count("route_changed"), "events"),
    travelStarted: createVillageMetricValue(count("travel_started"), "events"),
    travelArrived: createVillageMetricValue(count("travel_arrived"), "events"),
    workStarted: createVillageMetricValue(count("work_started"), "events"),
    workCompleted: createVillageMetricValue(count("work_completed"), "events"),
    cargoDelivered: createVillageMetricValue(
      count("cargo_delivered"),
      "events"
    ),
    handoffsOffered: createVillageMetricValue(
      count("handoff_offered"),
      "events"
    ),
    handoffsStarted: createVillageMetricValue(
      count("handoff_started"),
      "events"
    ),
    handoffsCompleted: createVillageMetricValue(
      count("handoff_completed"),
      "events"
    ),
    graphReplaced: createVillageMetricValue(count("graph_replaced"), "events"),
    routeEvents,
  };
}

export interface VillageSiteShare {
  readonly siteId: string;
  readonly siteKind: string;
  readonly count: VillageMetricValue;
  readonly share: VillageMetricValue;
}

export interface VillageSiteShareSummary {
  readonly metric: "work" | "delivery";
  readonly total: VillageMetricValue;
  readonly sites: readonly VillageSiteShare[];
  readonly topSiteShare: VillageMetricValue;
  readonly excludedIdleEvents: VillageMetricValue;
}

/**
 * Groups actual `work_completed` or `cargo_delivered` events by site. Shares
 * are null with a reason when no qualifying event was observed; zero total
 * isn't used to smuggle a share value.
 */
export function summarizeVillageSiteShares(
  events: readonly VillageEvent[],
  layout: VillageLayout | null,
  options: MicroEventWindow & { readonly metric?: "work" | "delivery" } = {}
): VillageSiteShareSummary {
  const metric = options.metric ?? "work";
  const eventKind: VillageEventKind =
    metric === "work" ? "work_completed" : "cargo_delivered";
  const siteKinds = new Map<string, string>();
  if (layout) {
    for (const site of layout.sites) siteKinds.set(site.id, site.kind);
  }
  const counts = new Map<string, number>();
  let total = 0;
  let excludedIdleEvents = 0;
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    if (!eventWithinWindow(event, options)) continue;
    if (isVillageIdleTraceEvent(event)) {
      excludedIdleEvents += 1;
      continue;
    }
    if (event.kind !== eventKind) continue;
    const siteId = event.siteId ?? "unknown";
    counts.set(siteId, (counts.get(siteId) ?? 0) + 1);
    total += 1;
  }
  const sites: VillageSiteShare[] = [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([siteId, count]) => ({
      siteId,
      siteKind: siteKinds.get(siteId) ?? "unknown",
      count: createVillageMetricValue(count, "events"),
      share: shareVillageMetric(
        count,
        total,
        metric === "work"
          ? "no_work_completed_events"
          : "no_delivery_events"
      ),
    }));
  const top = sites[0] ?? null;
  return {
    metric,
    total: createVillageMetricValue(total, "events"),
    sites,
    topSiteShare: top
      ? shareVillageMetric(
          top.count.value ?? 0,
          total,
          metric === "work"
            ? "no_work_completed_events"
            : "no_delivery_events"
        )
      : createVillageMetricValue(null, "share", {
          numerator: 0,
          denominator: 0,
          unavailableReason:
            metric === "work"
              ? "no_work_completed_events"
              : "no_delivery_events",
        }),
    excludedIdleEvents: createVillageMetricValue(
      excludedIdleEvents,
      "events"
    ),
  };
}

export interface VillagePairedCommand {
  readonly atSeconds: number;
  readonly branch: "control" | "treatment" | "both";
  readonly command: VillageCommand;
  readonly label?: string;
}

export interface VillagePairedWindow {
  readonly startSeconds: number;
  readonly endSeconds: number;
}

export interface VillagePairedRunOptions extends CreateVillageSimStateOptions {
  readonly durationSeconds: number;
  readonly sampleSeconds?: number;
  readonly commands?: readonly VillagePairedCommand[];
  readonly windows?: {
    readonly early: VillagePairedWindow;
    readonly late: VillagePairedWindow;
  };
  readonly controlLabel?: string;
  readonly treatmentLabel?: string;
}

export interface VillagePairResidentSnapshot {
  readonly id: string;
  readonly nodeId: string;
  readonly taskKind: string;
  readonly taskPhase: string | null;
  readonly taskSiteId: string | null;
  readonly moving: boolean;
  readonly travelTargetNodeId: string | null;
  readonly travelEdgeCount: number | null;
  readonly travelEdgeIds: readonly string[];
  readonly carried: Cargo;
  readonly hunger: number;
}

export interface VillagePairSiteSnapshot {
  readonly id: string;
  readonly kind: string;
  readonly progressSeconds: number;
  readonly completed: number;
  readonly workerId: string | null;
}

export interface VillagePairStoreSnapshot {
  readonly siteId: string;
  readonly nodeId: string;
  readonly cargo: Cargo;
  readonly committed: Cargo;
  readonly available: Cargo;
}

export interface VillagePairSnapshot {
  readonly atSeconds: number;
  readonly tick: number;
  readonly graphVersion: number;
  readonly environmentRevision: number;
  readonly pendingCompletionIds: readonly string[];
  readonly residents: readonly VillagePairResidentSnapshot[];
  readonly workSites: readonly VillagePairSiteSnapshot[];
  readonly stores: readonly VillagePairStoreSnapshot[];
  readonly totals: {
    readonly stored: Cargo;
    readonly carried: Cargo;
    readonly committed: Cargo;
    readonly available: Cargo;
  };
  readonly ledger: {
    readonly initialStored: Cargo;
    readonly produced: Cargo;
    readonly delivered: Cargo;
    readonly withdrawn: Cargo;
    readonly consumed: Cargo;
    readonly lost: Cargo;
  };
  readonly availability: {
    readonly connected: boolean;
    readonly passableEdges: number;
    readonly totalEdges: number;
    readonly reachableProduceSites: number;
    readonly totalProduceSites: number;
  };
}

function snapshotState(state: VillageSimState): VillagePairSnapshot {
  const observation = observeVillageSim(state);
  const produceSites = state.sites.filter(
    (site) => site.rule.type === "produce"
  );
  let reachableProduceSites = 0;
  for (const site of produceSites) {
    const target = site.nodeIds[0];
    if (!target) continue;
    if (
      state.stores.some(
        (store) =>
          store.nodeId === target ||
          findVillageRoute(state.graph, store.nodeId, target) !== null
      )
    ) {
      reachableProduceSites += 1;
    }
  }
  const totalEdges = state.graph.edges.length;
  const passableEdges = state.graph.edges.filter((edge) => edge.passable).length;
  const availability = {
    connected:
      produceSites.length === 0 || reachableProduceSites === produceSites.length,
    passableEdges,
    totalEdges,
    reachableProduceSites,
    totalProduceSites: produceSites.length,
  };
  return {
    atSeconds: observation.elapsedSeconds,
    tick: observation.tick,
    graphVersion: observation.graphVersion,
    environmentRevision: observation.environmentRevision,
    pendingCompletionIds: observation.pendingCompletions.map(
      (completion) => completion.id
    ),
    residents: observation.residents.map((resident) => ({
      id: resident.id,
      nodeId: resident.nodeId,
      taskKind: resident.task.kind,
      taskPhase:
        resident.task.kind === "work" ||
        resident.task.kind === "eat" ||
        resident.task.kind === "deliver"
          ? resident.task.phase
          : null,
      taskSiteId:
        resident.task.kind === "work"
          ? resident.task.siteId
          : resident.task.kind === "deliver"
            ? resident.task.storeId
            : null,
      moving: resident.travel !== null,
      travelTargetNodeId: resident.travel?.targetNodeId ?? null,
      travelEdgeCount: resident.travel?.edgeIds.length ?? null,
      travelEdgeIds: resident.travel ? [...resident.travel.edgeIds] : [],
      carried: normalizeCargo(resident.carried),
      hunger: resident.hunger,
    })),
    workSites: observation.sites.map((site) => ({
      id: site.id,
      kind: site.kind,
      progressSeconds: site.progressSeconds,
      completed: site.completed,
      workerId: site.workerId,
    })),
    stores: observation.stores.map((store) => ({
      siteId: store.siteId,
      nodeId: store.nodeId,
      cargo: normalizeCargo(store.cargo),
      committed: normalizeCargo(store.committed),
      available: normalizeCargo(store.available),
    })),
    totals: {
      stored: normalizeCargo(observation.totals.stored),
      carried: normalizeCargo(observation.totals.carried),
      committed: normalizeCargo(observation.totals.committed),
      available: normalizeCargo(observation.totals.available),
    },
    ledger: {
      initialStored: normalizeCargo(observation.ledger.initialStored),
      produced: normalizeCargo(observation.ledger.produced),
      delivered: normalizeCargo(observation.ledger.delivered),
      withdrawn: normalizeCargo(observation.ledger.withdrawn),
      consumed: normalizeCargo(observation.ledger.consumed),
      lost: normalizeCargo(observation.ledger.lost),
    },
    availability,
  };
}

function totalCargo(cargo: Cargo): number {
  let total = 0;
  for (const quantity of Object.values(cargo)) {
    if (Number.isFinite(quantity)) total += quantity;
  }
  return roundMetric(total);
}

function cargoDelta(
  before: Cargo | null,
  after: Cargo | null
): Cargo | null {
  if (!before || !after) return null;
  const items = new Set([...Object.keys(before), ...Object.keys(after)]);
  const delta: Record<string, number> = {};
  for (const item of [...items].sort()) {
    const difference = (after[item] ?? 0) - (before[item] ?? 0);
    if (Math.abs(difference) > WINDOW_EPSILON) {
      delta[item] = roundMetric(difference);
    }
  }
  return delta;
}

export interface VillageMacroWindow {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly durationSeconds: number;
  readonly activity: VillageActivityMetrics;
  readonly work: VillageSiteShareSummary;
  readonly deliveries: VillageSiteShareSummary;
  readonly availability: {
    readonly connected: boolean | null;
    readonly passableEdges: VillageMetricValue;
    readonly totalEdges: VillageMetricValue;
    readonly reachableProduceSites: VillageMetricValue;
    readonly totalProduceSites: VillageMetricValue;
  };
  readonly actualJourneys: {
    readonly travelStarted: VillageMetricValue;
    readonly travelArrived: VillageMetricValue;
    readonly routeChanged: VillageMetricValue;
    readonly routeInvalidated: VillageMetricValue;
    readonly workCompleted: VillageMetricValue;
    readonly cargoDelivered: VillageMetricValue;
  };
  readonly availabilityNote: string;
  readonly stock: {
    readonly stored: Cargo | null;
    readonly carried: Cargo | null;
    readonly committed: Cargo | null;
    readonly available: Cargo | null;
    readonly storedTotal: VillageMetricValue;
    readonly stores: readonly VillagePairStoreSnapshot[];
  };
  readonly ledgerDelta: {
    readonly produced: Cargo | null;
    readonly delivered: Cargo | null;
    readonly withdrawn: Cargo | null;
    readonly consumed: Cargo | null;
    readonly lost: Cargo | null;
  };
  readonly sampling: {
    readonly startSnapshotTick: number | null;
    readonly endSnapshotTick: number | null;
  };
}

function buildMacroWindow(
  events: readonly VillageEvent[],
  layout: VillageLayout | null,
  startTick: number,
  endTick: number,
  snapshotAt: (tick: number) => VillagePairSnapshot | null,
  fixedStepSeconds: number
): VillageMacroWindow {
  const startSeconds = roundMetric(startTick * fixedStepSeconds);
  const endSeconds = roundMetric(endTick * fixedStepSeconds);
  const startSnapshot = snapshotAt(startTick);
  const endSnapshot = snapshotAt(endTick);
  const windowOptions: MicroEventWindow = {
    startSim: startSeconds,
    endSim: endSeconds,
    includeStart: true,
    includeEnd: true,
  };
  const stockUnavailable = (reason: string) =>
    createVillageMetricValue(null, "units", { unavailableReason: reason });
  return {
    startSeconds,
    endSeconds,
    durationSeconds: roundMetric(Math.max(0, endSeconds - startSeconds)),
    activity: summarizeVillageActivityMetrics(events, windowOptions),
    work: summarizeVillageSiteShares(events, layout, {
      ...windowOptions,
      metric: "work",
    }),
    deliveries: summarizeVillageSiteShares(events, layout, {
      ...windowOptions,
      metric: "delivery",
    }),
    availability: {
      connected: endSnapshot ? endSnapshot.availability.connected : null,
      passableEdges: endSnapshot
        ? createVillageMetricValue(
            endSnapshot.availability.passableEdges,
            "edges"
          )
        : createVillageMetricValue(null, "edges", {
            unavailableReason: "window_end_snapshot_missing",
          }),
      totalEdges: endSnapshot
        ? createVillageMetricValue(endSnapshot.availability.totalEdges, "edges")
        : createVillageMetricValue(null, "edges", {
            unavailableReason: "window_end_snapshot_missing",
          }),
      reachableProduceSites: endSnapshot
        ? createVillageMetricValue(
            endSnapshot.availability.reachableProduceSites,
            "sites"
          )
        : createVillageMetricValue(null, "sites", {
            unavailableReason: "window_end_snapshot_missing",
          }),
      totalProduceSites: endSnapshot
        ? createVillageMetricValue(
            endSnapshot.availability.totalProduceSites,
            "sites"
          )
        : createVillageMetricValue(null, "sites", {
            unavailableReason: "window_end_snapshot_missing",
          }),
    },
    actualJourneys: {
      travelStarted: createVillageMetricValue(
        events.filter(
          (event) =>
            eventWithinWindow(event, windowOptions) &&
            event.kind === "travel_started"
        ).length,
        "events"
      ),
      travelArrived: createVillageMetricValue(
        events.filter(
          (event) =>
            eventWithinWindow(event, windowOptions) &&
            event.kind === "travel_arrived"
        ).length,
        "events"
      ),
      routeChanged: createVillageMetricValue(
        events.filter(
          (event) =>
            eventWithinWindow(event, windowOptions) &&
            event.kind === "route_changed"
        ).length,
        "events"
      ),
      routeInvalidated: createVillageMetricValue(
        events.filter(
          (event) =>
            eventWithinWindow(event, windowOptions) &&
            event.kind === "route_invalidated"
        ).length,
        "events"
      ),
      workCompleted: createVillageMetricValue(
        events.filter(
          (event) =>
            eventWithinWindow(event, windowOptions) &&
            event.kind === "work_completed"
        ).length,
        "events"
      ),
      cargoDelivered: createVillageMetricValue(
        events.filter(
          (event) =>
            eventWithinWindow(event, windowOptions) &&
            event.kind === "cargo_delivered"
        ).length,
        "events"
      ),
    },
    availabilityNote:
      "Availability is the observed graph path from a store to produce sites; actualJourneys counts observed travel and reroute events. An available path does not assert a resident took it.",
    stock: {
      stored: endSnapshot ? endSnapshot.totals.stored : null,
      carried: endSnapshot ? endSnapshot.totals.carried : null,
      committed: endSnapshot ? endSnapshot.totals.committed : null,
      available: endSnapshot ? endSnapshot.totals.available : null,
      storedTotal: endSnapshot
        ? createVillageMetricValue(totalCargo(endSnapshot.totals.stored), "units")
        : stockUnavailable("window_end_snapshot_missing"),
      stores: endSnapshot ? endSnapshot.stores : [],
    },
    ledgerDelta: {
      produced: cargoDelta(
        startSnapshot?.ledger.produced ?? null,
        endSnapshot?.ledger.produced ?? null
      ),
      delivered: cargoDelta(
        startSnapshot?.ledger.delivered ?? null,
        endSnapshot?.ledger.delivered ?? null
      ),
      withdrawn: cargoDelta(
        startSnapshot?.ledger.withdrawn ?? null,
        endSnapshot?.ledger.withdrawn ?? null
      ),
      consumed: cargoDelta(
        startSnapshot?.ledger.consumed ?? null,
        endSnapshot?.ledger.consumed ?? null
      ),
      lost: cargoDelta(
        startSnapshot?.ledger.lost ?? null,
        endSnapshot?.ledger.lost ?? null
      ),
    },
    sampling: {
      startSnapshotTick: startSnapshot?.tick ?? null,
      endSnapshotTick: endSnapshot?.tick ?? null,
    },
  };
}

function diffSiteShares(
  treatment: VillageSiteShareSummary,
  control: VillageSiteShareSummary
): readonly {
  readonly siteId: string;
  readonly siteKind: string;
  readonly treatment: VillageMetricValue;
  readonly control: VillageMetricValue;
  readonly countDifference: VillageMetricDifference;
  readonly treatmentShare: VillageMetricValue;
  readonly controlShare: VillageMetricValue;
  readonly shareDifference: VillageMetricDifference;
}[] {
  const treatmentById = new Map(
    treatment.sites.map((site) => [site.siteId, site] as const)
  );
  const controlById = new Map(
    control.sites.map((site) => [site.siteId, site] as const)
  );
  const siteIds = [
    ...new Set([...treatmentById.keys(), ...controlById.keys()]),
  ].sort();
  const missing = (reason: string) =>
    createVillageMetricValue(null, "events", { unavailableReason: reason });
  const missingShare = (reason: string) =>
    createVillageMetricValue(null, "share", { unavailableReason: reason });
  return siteIds.map((siteId) => {
    const left = treatmentById.get(siteId) ?? null;
    const right = controlById.get(siteId) ?? null;
    const leftCount = left?.count ?? missing("site_not_present_in_branch");
    const rightCount = right?.count ?? missing("site_not_present_in_branch");
    const leftShare =
      left?.share ?? missingShare("site_not_present_in_branch");
    const rightShare =
      right?.share ?? missingShare("site_not_present_in_branch");
    return {
      siteId,
      siteKind: left?.siteKind ?? right?.siteKind ?? "unknown",
      treatment: leftCount,
      control: rightCount,
      countDifference: differenceVillageMetric(leftCount, rightCount, "events"),
      treatmentShare: leftShare,
      controlShare: rightShare,
      shareDifference: differenceVillageMetric(leftShare, rightShare, "share"),
    };
  });
}

export interface VillageMacroWindowPair {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly durationSeconds: number;
  readonly treatment: VillageMacroWindow;
  readonly control: VillageMacroWindow;
  readonly difference: {
    readonly workCompleted: VillageMetricDifference;
    readonly deliveries: VillageMetricDifference;
    readonly stockStoredTotal: VillageMetricDifference;
    readonly workBySite: ReturnType<typeof diffSiteShares>;
    readonly deliveriesBySite: ReturnType<typeof diffSiteShares>;
  };
}

export interface VillagePairedAdaptationMetrics {
  readonly routeEvents: VillageActivityMetrics["routeEvents"];
  readonly routeChangedActors: VillageMetricValue;
  readonly changedActorIds: readonly string[];
  readonly observedTravelMaxEdges: VillageMetricValue;
  readonly observedTravelActors: readonly string[];
  readonly routeInvalidated: VillageMetricValue;
  readonly routeChanged: VillageMetricValue;
  readonly taskAssigned: VillageMetricValue;
  readonly taskCanceled: VillageMetricValue;
  readonly travelStarted: VillageMetricValue;
  readonly travelArrived: VillageMetricValue;
  readonly workCompleted: VillageMetricValue;
  readonly cargoDelivered: VillageMetricValue;
  readonly eventCount: VillageMetricValue;
  readonly excludedIdleEvents: VillageMetricValue;
  readonly workSiteShares: VillageSiteShareSummary;
  readonly deliverySiteShares: VillageSiteShareSummary;
}

export interface VillagePairedBranchReport {
  readonly label: string;
  readonly events: readonly VillageEvent[];
  readonly samples: readonly VillagePairSnapshot[];
  readonly finalSnapshot: VillagePairSnapshot;
  readonly metrics: {
    readonly activity: VillageActivityMetrics;
    readonly workSiteShares: VillageSiteShareSummary;
    readonly deliverySiteShares: VillageSiteShareSummary;
    readonly adaptation: {
      readonly routeEvents: VillageActivityMetrics["routeEvents"];
      readonly routeChangedActors: VillageMetricValue;
      readonly changedActorIds: readonly string[];
      readonly observedTravelMaxEdges: VillageMetricValue;
      readonly observedTravelActors: readonly string[];
    };
  };
}

export interface VillagePairedRunResult {
  readonly kind: "village-paired-run";
  readonly version: 1;
  readonly inputs: {
    readonly seed: number;
    readonly durationSeconds: number;
    readonly sampleSeconds: number;
    readonly fixedStepSeconds: number;
    readonly layoutFingerprint: string;
    readonly layout: {
      readonly fingerprint: string;
      readonly nodes: number;
      readonly edges: number;
      readonly sites: readonly {
        readonly id: string;
        readonly kind: string;
        readonly ruleType: string;
      }[];
    };
    readonly commands: readonly {
      readonly atSeconds: number;
      readonly branch: "control" | "treatment" | "both";
      readonly command: VillageCommand;
      readonly commandId: string | null;
      readonly layoutFingerprint: string | null;
      readonly label: string | null;
    }[];
  };
  readonly clock: {
    readonly fixedStepSeconds: number;
    readonly durationSeconds: number;
    readonly sampleSeconds: number;
  };
  readonly excluded: {
    readonly idleTraceKinds: readonly VillageEventKind[];
    readonly description: string;
  };
  readonly branches: {
    readonly control: VillagePairedBranchReport;
    readonly treatment: VillagePairedBranchReport;
  };
  readonly metrics: {
    readonly adaptation: {
      readonly treatment: VillagePairedAdaptationMetrics;
      readonly control: VillagePairedAdaptationMetrics;
      readonly differences: {
        readonly routeInvalidated: VillageMetricDifference;
        readonly routeChanged: VillageMetricDifference;
        readonly workCompleted: VillageMetricDifference;
        readonly cargoDelivered: VillageMetricDifference;
        readonly workSiteShares: ReturnType<typeof diffSiteShares>;
        readonly deliverySiteShares: ReturnType<typeof diffSiteShares>;
      };
    };
    readonly macro: {
      readonly windows: {
        readonly early: VillageMacroWindowPair;
        readonly late: VillageMacroWindowPair;
      };
      readonly note: string;
    };
    readonly subjectFraming: {
      readonly status: "unavailable";
      readonly unavailableReason: string;
      readonly liveEvidenceRequired: true;
      readonly metrics: {
        readonly trackedCaptureCount: VillageMetricValue;
        readonly clearSubjectShare: VillageMetricValue;
        readonly actionCaptureShare: VillageMetricValue;
        readonly consequenceCaptureShare: VillageMetricValue;
      };
    };
  };
  readonly note: string;
}

function normalizePairedLayout(options: VillagePairedRunOptions): VillageLayout {
  if (options.environment) return normalizeVillageLayout(options.environment.layout);
  if (options.layout) return normalizeVillageLayout(options.layout);
  if (options.place) return normalizeVillageLayout(deriveVillageLayout(options.place));
  throw new Error("paired village harness requires an environment snapshot, layout or place");
}

function pairedCommandId(command: VillageCommand): string | null {
  const delta = command.delta;
  return typeof delta.commandId === "string" ? delta.commandId : null;
}

function pairedCommandLayoutFingerprint(command: VillageCommand): string | null {
  const delta = command.delta;
  return delta.layout
    ? villageLayoutFingerprint(delta.layout)
    : null;
}

function finitePositive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`village paired harness ${label} must be positive`);
  }
  return value;
}

function normalizeWindow(
  name: string,
  window: VillagePairedWindow,
  durationSeconds: number
): { startTick: number; endTick: number } {
  if (
    !window ||
    !Number.isFinite(window.startSeconds) ||
    !Number.isFinite(window.endSeconds) ||
    window.startSeconds < 0 ||
    window.endSeconds > durationSeconds + WINDOW_EPSILON ||
    !(window.endSeconds > window.startSeconds)
  ) {
    throw new Error(
      `village paired harness ${name} window must satisfy 0 <= start < end <= duration`
    );
  }
  const startTick = Math.round(window.startSeconds / VILLAGE_FIXED_STEP_SECONDS);
  const endTick = Math.round(window.endSeconds / VILLAGE_FIXED_STEP_SECONDS);
  if (!(endTick > startTick)) {
    throw new Error(`village paired harness ${name} window is shorter than one fixed step`);
  }
  return { startTick, endTick };
}

/**
 * Runs a same-seed/same-initial-environment control and treatment on one fixed
 * clock. Treatment differences enter only through the recorded command
 * schedule (for example a real map edit's `apply_environment` delta). The
 * result reports presentation framing, adaptation and matched-window macro
 * metrics separately; there is no composite score.
 */
export function runVillagePair(
  options: VillagePairedRunOptions
): VillagePairedRunResult {
  if (!options || typeof options !== "object") {
    throw new Error("village paired harness requires options");
  }
  const durationSeconds = finitePositive(
    options.durationSeconds,
    "durationSeconds"
  );
  const requestedSample = finitePositive(
    options.sampleSeconds ?? 0.5,
    "sampleSeconds"
  );
  const fixedStepSeconds = VILLAGE_FIXED_STEP_SECONDS;
  const totalTicks = Math.max(1, Math.round(durationSeconds / fixedStepSeconds));
  const sampleEveryTicks = Math.max(
    1,
    Math.round(requestedSample / fixedStepSeconds)
  );
  const actualSampleSeconds = roundMetric(sampleEveryTicks * fixedStepSeconds);
  const initialLayout = normalizePairedLayout(options);
  const layoutFingerprint = villageLayoutFingerprint(initialLayout);
  const earlyRequested =
    options.windows?.early ?? { startSeconds: 0, endSeconds: durationSeconds / 2 };
  const lateRequested =
    options.windows?.late ?? {
      startSeconds: durationSeconds / 2,
      endSeconds: durationSeconds,
    };
  const earlyTicks = normalizeWindow("early", earlyRequested, durationSeconds);
  const lateTicks = normalizeWindow("late", lateRequested, durationSeconds);
  const boundaryTicks = new Set<number>([
    0,
    totalTicks,
    earlyTicks.startTick,
    earlyTicks.endTick,
    lateTicks.startTick,
    lateTicks.endTick,
  ]);

  const normalizedCommands = (options.commands ?? [])
    .map((entry, index) => {
      if (
        !entry ||
        !Number.isFinite(entry.atSeconds) ||
        entry.atSeconds < 0 ||
        entry.atSeconds > durationSeconds + WINDOW_EPSILON
      ) {
        throw new Error(
          `village paired harness command ${index} atSeconds must be within [0, duration]`
        );
      }
      if (
        entry.branch !== "control" &&
        entry.branch !== "treatment" &&
        entry.branch !== "both"
      ) {
        throw new Error(
          `village paired harness command ${index} has unknown branch ${String(entry.branch)}`
        );
      }
      if (!entry.command || typeof entry.command !== "object") {
        throw new Error(`village paired harness command ${index} is missing`);
      }
      const commandTick = Math.round(entry.atSeconds / fixedStepSeconds);
      return {
        index,
        atSeconds: roundMetric(entry.atSeconds),
        commandTick,
        branch: entry.branch,
        command: entry.command,
        commandId: pairedCommandId(entry.command),
        layoutFingerprint: pairedCommandLayoutFingerprint(entry.command),
        label: typeof entry.label === "string" ? entry.label : null,
      };
    })
    .sort(
      (left, right) =>
        left.atSeconds - right.atSeconds || left.index - right.index
    );

  const createOptions: CreateVillageSimStateOptions = {
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    environment: options.environment ?? {
      revision: 0,
      layout: initialLayout,
      factors: {},
    },
    ...(options.residents !== undefined ? { residents: options.residents } : {}),
    ...(options.storeCargo !== undefined
      ? { storeCargo: options.storeCargo }
      : {}),
    ...(options.initialStores !== undefined
      ? { initialStores: options.initialStores }
      : {}),
    ...(options.config !== undefined ? { config: options.config } : {}),
  };

  const runBranch = (
    branch: "control" | "treatment",
    label: string
  ): VillagePairedBranchReport => {
    const harness = createVillageHarness(createOptions);
    const branchCommands = normalizedCommands.filter(
      (entry) => entry.branch === branch || entry.branch === "both"
    );
    let nextCommand = 0;
    const snapshotsByTick = new Map<number, VillagePairSnapshot>();
    const recordSnapshot = (tick: number, _forceSample: boolean): void => {
      const snapshot = snapshotState(harness.getState());
      snapshotsByTick.set(tick, snapshot);
    };
    const applyCommandsDueAt = (tick: number): void => {
      while (
        nextCommand < branchCommands.length &&
        branchCommands[nextCommand]!.commandTick <= tick
      ) {
        const entry = branchCommands[nextCommand]!;
        harness.applyCommand(entry.command);
        nextCommand += 1;
      }
    };
    recordSnapshot(0, true);
    for (let tick = 0; tick < totalTicks; tick += 1) {
      applyCommandsDueAt(tick);
      if (boundaryTicks.has(tick)) {
        snapshotsByTick.set(tick, snapshotState(harness.getState()));
      }
      harness.step();
      const nextTick = tick + 1;
      const cadence = nextTick % sampleEveryTicks === 0 || nextTick === totalTicks;
      if (boundaryTicks.has(nextTick) || cadence) {
        recordSnapshot(nextTick, cadence);
      }
    }
    applyCommandsDueAt(totalTicks);
    if (boundaryTicks.has(totalTicks)) {
      snapshotsByTick.set(totalTicks, snapshotState(harness.getState()));
    }
    const finalSnapshot = snapshotState(harness.getState());
    snapshotsByTick.set(finalSnapshot.tick, finalSnapshot);
    const samples = [...snapshotsByTick.values()].sort(
      (left, right) => left.tick - right.tick
    );
    const events = [...harness.getEvents()];
    const activity = summarizeVillageActivityMetrics(events);
    const workSiteShares = summarizeVillageSiteShares(events, initialLayout, {
      metric: "work",
    });
    const deliverySiteShares = summarizeVillageSiteShares(events, initialLayout, {
      metric: "delivery",
    });
    const routeChangedActors = [
      ...new Set(
        activity.routeEvents
          .map((event) => event.actorId)
          .filter((actorId): actorId is string => typeof actorId === "string")
      ),
    ].sort();
    const travelSamples = samples.flatMap((sample) =>
      sample.residents
        .filter((resident) => resident.travelEdgeCount !== null)
        .map((resident) => ({
          actorId: resident.id,
          edges: resident.travelEdgeCount ?? 0,
        }))
    );
    const observedTravelActors = [
      ...new Set(travelSamples.map((entry) => entry.actorId)),
    ].sort();
    const observedTravelMaxEdges =
      travelSamples.length === 0
        ? createVillageMetricValue(null, "edges", {
            unavailableReason: "no_travel_samples_observed",
          })
        : createVillageMetricValue(
            Math.max(...travelSamples.map((entry) => entry.edges)),
            "edges"
          );
    return {
      label,
      events,
      samples,
      finalSnapshot,
      metrics: {
        activity,
        workSiteShares,
        deliverySiteShares,
        adaptation: {
          routeEvents: activity.routeEvents,
          routeChangedActors: createVillageMetricValue(
            routeChangedActors.length,
            "actors"
          ),
          changedActorIds: routeChangedActors,
          observedTravelMaxEdges,
          observedTravelActors,
        },
      },
    };
  };

  const control = runBranch("control", options.controlLabel ?? "control");
  const treatment = runBranch("treatment", options.treatmentLabel ?? "treatment");

  const snapshotLookup = (
    branch: VillagePairedBranchReport
  ): ((tick: number) => VillagePairSnapshot | null) => {
    const byTick = new Map(
      branch.samples.map((sample) => [sample.tick, sample] as const)
    );
    return (tick: number) => byTick.get(tick) ?? null;
  };

  const buildWindowPair = (
    ticks: { startTick: number; endTick: number }
  ): VillageMacroWindowPair => {
    const treatmentWindow = buildMacroWindow(
      treatment.events,
      initialLayout,
      ticks.startTick,
      ticks.endTick,
      snapshotLookup(treatment),
      fixedStepSeconds
    );
    const controlWindow = buildMacroWindow(
      control.events,
      initialLayout,
      ticks.startTick,
      ticks.endTick,
      snapshotLookup(control),
      fixedStepSeconds
    );
    const startSeconds = roundMetric(ticks.startTick * fixedStepSeconds);
    const endSeconds = roundMetric(ticks.endTick * fixedStepSeconds);
    return {
      startSeconds,
      endSeconds,
      durationSeconds: roundMetric(Math.max(0, endSeconds - startSeconds)),
      treatment: treatmentWindow,
      control: controlWindow,
      difference: {
        workCompleted: differenceVillageMetric(
          treatmentWindow.work.total,
          controlWindow.work.total,
          "events"
        ),
        deliveries: differenceVillageMetric(
          treatmentWindow.deliveries.total,
          controlWindow.deliveries.total,
          "events"
        ),
        stockStoredTotal: differenceVillageMetric(
          treatmentWindow.stock.storedTotal,
          controlWindow.stock.storedTotal,
          "units"
        ),
        workBySite: diffSiteShares(treatmentWindow.work, controlWindow.work),
        deliveriesBySite: diffSiteShares(
          treatmentWindow.deliveries,
          controlWindow.deliveries
        ),
      },
    };
  };

  const early = buildWindowPair(earlyTicks);
  const late = buildWindowPair(lateTicks);
  const adaptationSummary = (
    branch: VillagePairedBranchReport
  ): VillagePairedAdaptationMetrics => ({
    ...branch.metrics.adaptation,
    routeInvalidated: branch.metrics.activity.routeInvalidated,
    routeChanged: branch.metrics.activity.routeChanged,
    taskAssigned: branch.metrics.activity.taskAssigned,
    taskCanceled: branch.metrics.activity.taskCanceled,
    travelStarted: branch.metrics.activity.travelStarted,
    travelArrived: branch.metrics.activity.travelArrived,
    workCompleted: branch.metrics.activity.workCompleted,
    cargoDelivered: branch.metrics.activity.cargoDelivered,
    eventCount: branch.metrics.activity.eventCount,
    excludedIdleEvents: branch.metrics.activity.excludedIdleEvents,
    workSiteShares: branch.metrics.workSiteShares,
    deliverySiteShares: branch.metrics.deliverySiteShares,
  });
  const unavailableFraming = (
    reason: string,
    unit = "captures"
  ): VillageMetricValue =>
    createVillageMetricValue(null, unit, { unavailableReason: reason });
  const framingReason =
    "headless_paired_harness_has_no_renderer_camera_or_hud";

  const seed = options.seed ?? 0;
  const layoutSummary = {
    fingerprint: layoutFingerprint,
    nodes: initialLayout.graph.nodes.length,
    edges: initialLayout.graph.edges.length,
    sites: initialLayout.sites.map((site) => ({
      id: site.id,
      kind: site.kind,
      ruleType: site.rule.type,
    })),
  };
  return {
    kind: "village-paired-run",
    version: 1,
    inputs: {
      seed,
      durationSeconds: roundMetric(totalTicks * fixedStepSeconds),
      sampleSeconds: actualSampleSeconds,
      fixedStepSeconds,
      layoutFingerprint,
      layout: layoutSummary,
      commands: normalizedCommands.map((entry) => ({
        atSeconds: entry.atSeconds,
        branch: entry.branch,
        command: entry.command,
        commandId: entry.commandId,
        layoutFingerprint: entry.layoutFingerprint,
        label: entry.label,
      })),
    },
    clock: {
      fixedStepSeconds,
      durationSeconds: roundMetric(totalTicks * fixedStepSeconds),
      sampleSeconds: actualSampleSeconds,
    },
    excluded: {
      idleTraceKinds: [...VILLAGE_IDLE_TRACE_EVENT_KINDS],
      description:
        "resident_idle and resident_hungry notices are counted only in excludedIdleEvents and never in activity, adaptation or macro metrics.",
    },
    branches: { control, treatment },
    metrics: {
      adaptation: {
        treatment: adaptationSummary(treatment),
        control: adaptationSummary(control),
        differences: {
          routeInvalidated: differenceVillageMetric(
            treatment.metrics.activity.routeInvalidated,
            control.metrics.activity.routeInvalidated,
            "events"
          ),
          routeChanged: differenceVillageMetric(
            treatment.metrics.activity.routeChanged,
            control.metrics.activity.routeChanged,
            "events"
          ),
          workCompleted: differenceVillageMetric(
            treatment.metrics.activity.workCompleted,
            control.metrics.activity.workCompleted,
            "events"
          ),
          cargoDelivered: differenceVillageMetric(
            treatment.metrics.activity.cargoDelivered,
            control.metrics.activity.cargoDelivered,
            "events"
          ),
          workSiteShares: diffSiteShares(
            treatment.metrics.workSiteShares,
            control.metrics.workSiteShares
          ),
          deliverySiteShares: diffSiteShares(
            treatment.metrics.deliverySiteShares,
            control.metrics.deliverySiteShares
          ),
        },
      },
      macro: {
        windows: { early, late },
        note:
          "Early and late windows use identical simulation-time boundaries for both branches. Values are actual event counts, observed stock and explicit inability-to-observe nulls; no composite score is computed.",
      },
      subjectFraming: {
        status: "unavailable",
        unavailableReason: framingReason,
        liveEvidenceRequired: true,
        metrics: {
          trackedCaptureCount: unavailableFraming(framingReason),
          clearSubjectShare: unavailableFraming(framingReason, "share"),
          actionCaptureShare: unavailableFraming(framingReason, "share"),
          consequenceCaptureShare: unavailableFraming(framingReason, "share"),
        },
      },
    },
    note:
      "Paired same-seed/same-initial-layout runs separate adaptation, matched-window macro, and subject-framing metrics. Availability is separated from observed journeys; headless framing is explicitly unavailable; use live HUD-hidden captures plus viewer protocol for comprehension.",
  };
}

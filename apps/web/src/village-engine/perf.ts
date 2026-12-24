/**
 * Pure, zero-React frame-phase and renderer-statistics recorder for the village
 * scene controller.
 *
 * Recording uses fixed-size ring buffers so the per-frame hot path performs no
 * allocations after the first sample for each phase name. `snapshot()` builds a
 * plain JSON-serializable summary on demand.
 */

export const DEFAULT_VILLAGE_PERF_CAPACITY = 120;

export interface VillagePerfPhaseStats {
  avg: number;
  p50: number;
  p95: number;
  max: number;
  last: number;
}

export interface VillagePerfRendererStats {
  calls: number;
  triangles: number;
  lines: number;
  points: number;
  geometries: number;
  textures: number;
  programs: number;
}

export interface VillagePerfSnapshot {
  /** Rolling average frame interval in milliseconds. */
  frameMs: number;
  /** Frames per second derived from the rolling average frame interval. */
  fps: number;
  phases: Record<string, VillagePerfPhaseStats>;
  /** Renderer statistics from the most recent frame. */
  renderer: VillagePerfRendererStats;
  /** Per-metric maximum renderer statistics across frames since reset/peak reset. */
  rendererPeak: VillagePerfRendererStats;
}

/** Structural subset of `THREE.WebGLInfo` consumed by `recordRenderer`. */
export interface VillagePerfRendererInfoSource {
  render?: {
    calls?: number;
    triangles?: number;
    lines?: number;
    points?: number;
  };
  memory?: {
    geometries?: number;
    textures?: number;
  };
  programs?: number | readonly unknown[] | null;
}

export interface VillagePerfRecorderOptions {
  /** Samples retained per phase and for the frame-interval ring. */
  capacity?: number;
  /** Injectable clock used by `begin`/`end` (defaults to `performance.now`). */
  now?: () => number;
}

export interface VillagePerfRecorder {
  begin(name: string): void;
  end(name: string): void;
  record(name: string, ms: number): void;
  recordFrame(frameMs: number): void;
  recordRenderer(source: VillagePerfRendererInfoSource): void;
  /** Clears accumulated renderer peaks without touching the last-frame stats. */
  resetRendererPeak(): void;
  snapshot(): VillagePerfSnapshot;
  reset(): void;
}

interface PhaseRing {
  samples: Float64Array;
  cursor: number;
  count: number;
  last: number;
}

function createRing(capacity: number): PhaseRing {
  return {
    samples: new Float64Array(capacity),
    cursor: 0,
    count: 0,
    last: 0,
  };
}

function sanitizeMs(ms: number): number {
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function pushSample(ring: PhaseRing, capacity: number, ms: number): void {
  const value = sanitizeMs(ms);
  ring.samples[ring.cursor] = value;
  ring.cursor = (ring.cursor + 1) % capacity;
  if (ring.count < capacity) ring.count += 1;
  ring.last = value;
}

function sortedSamples(ring: PhaseRing): number[] {
  const values = new Array<number>(ring.count);
  for (let i = 0; i < ring.count; i += 1) {
    values[i] = ring.samples[i]!;
  }
  values.sort((a, b) => a - b);
  return values;
}

function percentile(sorted: readonly number[], fraction: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0]!;
  const position = (n - 1) * fraction;
  const lo = Math.floor(position);
  const hi = Math.ceil(position);
  if (lo === hi) return sorted[lo]!;
  const weight = position - lo;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * weight;
}

function phaseStats(ring: PhaseRing): VillagePerfPhaseStats {
  if (ring.count === 0) {
    return { avg: 0, p50: 0, p95: 0, max: 0, last: 0 };
  }
  const sorted = sortedSamples(ring);
  let sum = 0;
  for (let i = 0; i < sorted.length; i += 1) sum += sorted[i]!;
  return {
    avg: sum / sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1]!,
    last: ring.last,
  };
}

function readCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

export function createVillagePerfRecorder(
  options: VillagePerfRecorderOptions = {}
): VillagePerfRecorder {
  const requestedCapacity = options.capacity;
  const capacity =
    typeof requestedCapacity === "number" &&
    Number.isFinite(requestedCapacity) &&
    requestedCapacity >= 1
      ? Math.floor(requestedCapacity)
      : DEFAULT_VILLAGE_PERF_CAPACITY;
  const now = options.now ?? (() => performance.now());

  const phases = new Map<string, PhaseRing>();
  const activeStarts = new Map<string, number>();
  const frameRing = createRing(capacity);
  const createRendererStats = (): VillagePerfRendererStats => ({
    calls: 0,
    triangles: 0,
    lines: 0,
    points: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
  });
  const rendererStats = createRendererStats();
  const rendererPeak = createRendererStats();

  const getRing = (name: string): PhaseRing => {
    let ring = phases.get(name);
    if (!ring) {
      ring = createRing(capacity);
      phases.set(name, ring);
    }
    return ring;
  };

  return {
    begin(name: string): void {
      activeStarts.set(name, now());
    },

    end(name: string): void {
      const startedAt = activeStarts.get(name);
      if (startedAt === undefined) return;
      activeStarts.delete(name);
      pushSample(getRing(name), capacity, now() - startedAt);
    },

    record(name: string, ms: number): void {
      pushSample(getRing(name), capacity, ms);
    },

    recordFrame(frameMs: number): void {
      pushSample(frameRing, capacity, frameMs);
    },

    recordRenderer(source: VillagePerfRendererInfoSource): void {
      if (!source) return;
      const render = source.render;
      const memory = source.memory;
      const programs = source.programs;
      rendererStats.calls = readCount(render?.calls);
      rendererStats.triangles = readCount(render?.triangles);
      rendererStats.lines = readCount(render?.lines);
      rendererStats.points = readCount(render?.points);
      rendererStats.geometries = readCount(memory?.geometries);
      rendererStats.textures = readCount(memory?.textures);
      rendererStats.programs =
        typeof programs === "number"
          ? readCount(programs)
          : Array.isArray(programs)
            ? programs.length
            : 0;
      if (rendererStats.calls > rendererPeak.calls) {
        rendererPeak.calls = rendererStats.calls;
      }
      if (rendererStats.triangles > rendererPeak.triangles) {
        rendererPeak.triangles = rendererStats.triangles;
      }
      if (rendererStats.lines > rendererPeak.lines) {
        rendererPeak.lines = rendererStats.lines;
      }
      if (rendererStats.points > rendererPeak.points) {
        rendererPeak.points = rendererStats.points;
      }
      if (rendererStats.geometries > rendererPeak.geometries) {
        rendererPeak.geometries = rendererStats.geometries;
      }
      if (rendererStats.textures > rendererPeak.textures) {
        rendererPeak.textures = rendererStats.textures;
      }
      if (rendererStats.programs > rendererPeak.programs) {
        rendererPeak.programs = rendererStats.programs;
      }
    },

    resetRendererPeak(): void {
      Object.assign(rendererPeak, createRendererStats());
    },

    snapshot(): VillagePerfSnapshot {
      const phaseSnapshot: Record<string, VillagePerfPhaseStats> = {};
      for (const [name, ring] of phases) {
        phaseSnapshot[name] = phaseStats(ring);
      }
      const frames = sortedSamples(frameRing);
      let frameMs = 0;
      if (frames.length > 0) {
        let sum = 0;
        for (let i = 0; i < frames.length; i += 1) sum += frames[i]!;
        frameMs = sum / frames.length;
      }
      return {
        frameMs,
        fps: frameMs > 0 ? 1000 / frameMs : 0,
        phases: phaseSnapshot,
        renderer: { ...rendererStats },
        rendererPeak: { ...rendererPeak },
      };
    },

    reset(): void {
      phases.clear();
      activeStarts.clear();
      frameRing.samples.fill(0);
      frameRing.cursor = 0;
      frameRing.count = 0;
      frameRing.last = 0;
      Object.assign(rendererStats, createRendererStats());
      Object.assign(rendererPeak, createRendererStats());
    },
  };
}

import { describe, expect, it } from "vitest";

import {
  DEFAULT_VILLAGE_PERF_CAPACITY,
  createVillagePerfRecorder,
} from "../perf";

describe("createVillagePerfRecorder", () => {
  it("records named phases and computes avg, p50, p95, max and last", () => {
    const perf = createVillagePerfRecorder();
    perf.record("territory", 1);
    perf.record("territory", 2);
    perf.record("territory", 3);
    perf.record("territory", 4);

    const stats = perf.snapshot().phases.territory!;
    expect(stats.avg).toBeCloseTo(2.5, 6);
    expect(stats.p50).toBeCloseTo(2.5, 6);
    expect(stats.p95).toBeCloseTo(3.85, 6);
    expect(stats.max).toBe(4);
    expect(stats.last).toBe(4);
  });

  it("measures begin/end phases with the configured clock", () => {
    let clock = 100;
    const perf = createVillagePerfRecorder({ now: () => clock });

    perf.begin("mesh");
    clock += 12.5;
    perf.end("mesh");

    expect(perf.snapshot().phases.mesh).toEqual({
      avg: 12.5,
      p50: 12.5,
      p95: 12.5,
      max: 12.5,
      last: 12.5,
    });
  });

  it("ignores end() for a phase that was never begun", () => {
    const perf = createVillagePerfRecorder();
    perf.end("unknown");
    expect(perf.snapshot().phases).toEqual({});
  });

  it("keeps only the most recent samples when the ring buffer wraps", () => {
    const perf = createVillagePerfRecorder({ capacity: 4 });
    for (const value of [1, 2, 3, 4, 5]) perf.record("phase", value);

    const stats = perf.snapshot().phases.phase!;
    expect(stats.avg).toBeCloseTo(3.5, 6);
    expect(stats.p50).toBeCloseTo(3.5, 6);
    expect(stats.p95).toBeCloseTo(4.85, 6);
    expect(stats.max).toBe(5);
    expect(stats.last).toBe(5);
  });

  it("defaults to a 120-sample ring buffer", () => {
    const perf = createVillagePerfRecorder();
    expect(DEFAULT_VILLAGE_PERF_CAPACITY).toBe(120);

    for (let i = 0; i < 100; i += 1) perf.record("territory", 100);
    for (let i = 0; i < DEFAULT_VILLAGE_PERF_CAPACITY; i += 1) {
      perf.record("territory", 1);
    }

    expect(perf.snapshot().phases.territory).toEqual({
      avg: 1,
      p50: 1,
      p95: 1,
      max: 1,
      last: 1,
    });
  });

  it("tracks frame interval, fps and renderer totals", () => {
    const perf = createVillagePerfRecorder();
    perf.recordFrame(16);
    perf.recordFrame(24);
    perf.recordRenderer({
      render: { calls: 42, triangles: 1234, lines: 5, points: 6 },
      memory: { geometries: 7, textures: 8 },
      programs: [1, 2, 3],
    });

    const snapshot = perf.snapshot();
    expect(snapshot.frameMs).toBe(20);
    expect(snapshot.fps).toBe(50);
    expect(snapshot.renderer).toEqual({
      calls: 42,
      triangles: 1234,
      lines: 5,
      points: 6,
      geometries: 7,
      textures: 8,
      programs: 3,
    });
    expect(snapshot.rendererPeak).toEqual(snapshot.renderer);
  });

  it("tracks peak renderer stats across frames while keeping the last frame snapshot", () => {
    const perf = createVillagePerfRecorder();
    perf.recordRenderer({
      render: { calls: 700, triangles: 500_000, lines: 2, points: 1 },
      memory: { geometries: 100, textures: 20 },
      programs: 40,
    });
    // Non-shadow frame: much cheaper than the shadow-refresh frame above.
    perf.recordRenderer({
      render: { calls: 500, triangles: 320_000, lines: 1, points: 1 },
      memory: { geometries: 100, textures: 20 },
      programs: 40,
    });
    perf.recordRenderer({
      render: { calls: 760, triangles: 790_000, lines: 3, points: 2 },
      memory: { geometries: 101, textures: 21 },
      programs: 42,
    });
    perf.recordRenderer({
      render: { calls: 480, triangles: 300_000, lines: 0, points: 0 },
      memory: { geometries: 99, textures: 19 },
      programs: 41,
    });

    const snapshot = perf.snapshot();
    expect(snapshot.renderer).toEqual({
      calls: 480,
      triangles: 300_000,
      lines: 0,
      points: 0,
      geometries: 99,
      textures: 19,
      programs: 41,
    });
    expect(snapshot.rendererPeak).toEqual({
      calls: 760,
      triangles: 790_000,
      lines: 3,
      points: 2,
      geometries: 101,
      textures: 21,
      programs: 42,
    });
  });

  it("clears only renderer peaks on resetRendererPeak()", () => {
    const perf = createVillagePerfRecorder();
    perf.recordRenderer({
      render: { calls: 800, triangles: 700_000 },
      programs: 20,
    });
    perf.recordRenderer({
      render: { calls: 400, triangles: 300_000 },
      programs: 20,
    });

    perf.resetRendererPeak();
    expect(perf.snapshot().rendererPeak).toEqual({
      calls: 0,
      triangles: 0,
      lines: 0,
      points: 0,
      geometries: 0,
      textures: 0,
      programs: 0,
    });
    expect(perf.snapshot().renderer.calls).toBe(400);

    perf.recordRenderer({
      render: { calls: 450, triangles: 350_000 },
      programs: 21,
    });
    const snapshot = perf.snapshot();
    expect(snapshot.rendererPeak.calls).toBe(450);
    expect(snapshot.rendererPeak.triangles).toBe(350_000);
    expect(snapshot.rendererPeak.programs).toBe(21);
  });

  it("accepts numeric renderer program counts and missing fields", () => {
    const perf = createVillagePerfRecorder();
    perf.recordRenderer({
      render: { calls: 2 },
      memory: {},
      programs: 4,
    });

    expect(perf.snapshot().renderer).toEqual({
      calls: 2,
      triangles: 0,
      lines: 0,
      points: 0,
      geometries: 0,
      textures: 0,
      programs: 4,
    });
    expect(perf.snapshot().rendererPeak).toEqual(perf.snapshot().renderer);
  });

  it("returns a JSON-serializable snapshot", () => {
    const perf = createVillagePerfRecorder();
    perf.record("postprocess", 7.5);
    perf.recordFrame(16.67);
    perf.recordRenderer({
      render: { calls: 10, triangles: 20, lines: 0, points: 0 },
      memory: { geometries: 1, textures: 2 },
      programs: 1,
    });

    const snapshot = perf.snapshot();
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  it("clears every buffer and counter on reset()", () => {
    const perf = createVillagePerfRecorder();
    perf.record("life", 3);
    perf.recordFrame(16);
    perf.recordRenderer({
      render: { calls: 9, triangles: 99, lines: 1, points: 2 },
      memory: { geometries: 3, textures: 4 },
      programs: 5,
    });

    perf.reset();

    const zeroRenderer = {
      calls: 0,
      triangles: 0,
      lines: 0,
      points: 0,
      geometries: 0,
      textures: 0,
      programs: 0,
    };
    expect(perf.snapshot()).toEqual({
      frameMs: 0,
      fps: 0,
      phases: {},
      renderer: zeroRenderer,
      rendererPeak: zeroRenderer,
    });

    perf.record("ambient", 2);
    const after = perf.snapshot();
    expect(Object.keys(after.phases)).toEqual(["ambient"]);
    expect(after.phases.ambient?.last).toBe(2);
  });
});

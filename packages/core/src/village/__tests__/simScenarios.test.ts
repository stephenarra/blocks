import { describe, expect, it } from "vitest";
import {
  CANONICAL_SIM_SCENARIOS,
  formatSimBenchmarkTable,
  runSimBenchmarkSuite,
  runSimScenario,
} from "../simBench";

describe("WorldSim canonical scenario invariants", () => {
  it("runs deterministically for identical scenario + seed", () => {
    const classic = CANONICAL_SIM_SCENARIOS[0]!;
    const a = runSimScenario(classic, 42);
    const b = runSimScenario(classic, 42);
    expect(a).toEqual(b);
  });

  it("forms desire paths, expands both sides, and avoids fog camping in the classic matchup", () => {
    const classic = CANONICAL_SIM_SCENARIOS.find(
      (s) => s.id === "otter_vs_badger_classic"
    )!;
    const m = runSimScenario(classic, 42);

    expect(m.population).toBeGreaterThanOrEqual(8);
    expect(m.population).toBeLessThanOrEqual(24);
    expect(m.westTiles).toBeGreaterThan(8);
    expect(m.eastTiles).toBeGreaterThan(8);
    expect(m.wornRoads).toBeGreaterThanOrEqual(4);
    expect(m.gossipExchanges).toBeGreaterThan(0);
    // Agents should not spend most of the simulation lingering in deep fog.
    expect(m.avgFogExposureRatio).toBeLessThan(0.35);
  });

  it("shows measurable resource contention in a mirror matchup vs a complementary matchup", () => {
    const classic = CANONICAL_SIM_SCENARIOS.find(
      (s) => s.id === "otter_vs_badger_classic"
    )!;
    const mirror = CANONICAL_SIM_SCENARIOS.find(
      (s) => s.id === "mirror_badger_contention"
    )!;
    const [classicSummary, mirrorSummary] = runSimBenchmarkSuite([
      classic,
      mirror,
    ]);

    expect(mirrorSummary!.peakTension).toBeGreaterThanOrEqual(
      classicSummary!.peakTension
    );
  });

  it("survives a full 120s seasonal cycle (bloom -> high_water -> winter) without collapsing", () => {
    const seasonal = CANONICAL_SIM_SCENARIOS.find(
      (s) => s.id === "winter_scarcity_survival"
    )!;
    const m = runSimScenario(seasonal, 42);

    expect(m.population).toBeGreaterThanOrEqual(8);
    expect(m.westTiles + m.eastTiles).toBeGreaterThan(20);
  });

  it("formats a readable benchmark table across all canonical scenarios", () => {
    const summaries = runSimBenchmarkSuite();
    expect(summaries).toHaveLength(CANONICAL_SIM_SCENARIOS.length);
    const table = formatSimBenchmarkTable(summaries);
    expect(table).toContain("Otter vs Badger (Classic)");
    expect(table).toContain("Badger vs Badger (Mirror)");
    expect(table).toContain("Live%");
    expect(table).toContain("Stuck");
    expect(table).toContain("Ruins");
  });

  it("keeps agents lively and unstuck across canonical scenarios", () => {
    for (const scenario of CANONICAL_SIM_SCENARIOS) {
      for (const seed of scenario.seeds) {
        const metrics = runSimScenario(scenario, seed);
        expect(
          metrics.lateActivityRatio,
          `${scenario.id} seed ${seed} lateActivityRatio`
        ).toBeGreaterThanOrEqual(0.45);
        expect(
          metrics.stuckAgentCount,
          `${scenario.id} seed ${seed} stuckAgentCount`
        ).toBe(0);
      }
    }
  });

  it("produces varied outcomes across a 10-seed sweep", () => {
    const classic = CANONICAL_SIM_SCENARIOS.find(
      (s) => s.id === "otter_vs_badger_classic"
    )!;
    const sweepScenario = { ...classic, durationSeconds: 60 };
    const runs = Array.from({ length: 10 }, (_, index) =>
      runSimScenario(sweepScenario, index + 1)
    );
    const balances = runs.map((m) => m.westTiles - m.eastTiles);
    const trades = runs.map((m) => m.tradeExchanges);
    const raids = runs.map((m) => m.raidCount);

    expect(new Set(balances).size).toBeGreaterThan(1);
    expect(new Set(trades).size).toBeGreaterThan(1);
    expect(new Set(raids).size).toBeGreaterThan(1);
  });

  it("stays alive through a 300s seasonal soak without NaN drift", () => {
    const seasonal = CANONICAL_SIM_SCENARIOS.find(
      (s) => s.id === "winter_scarcity_survival"
    )!;
    const soakScenario = { ...seasonal, durationSeconds: 300 };
    const m = runSimScenario(soakScenario, 42);

    expect(m.lateActivityRatio).toBeGreaterThanOrEqual(0.45);
    expect(m.population).toBeGreaterThanOrEqual(6);
    expect(m.population).toBeLessThanOrEqual(24);
    expect(m.westTiles + m.eastTiles).toBeGreaterThanOrEqual(20);
    for (const [key, value] of Object.entries(m)) {
      if (typeof value === "number") {
        expect(Number.isFinite(value), `metric ${key} is finite`).toBe(true);
      }
    }
  });
});

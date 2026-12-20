/**
 * Headless simulation benchmark & canonical scenario runner for WorldSim.
 *
 * Pure, deterministic, zero-UI: runs multi-minute WorldSim scenarios in
 * milliseconds and collects emergent health metrics (territory, population,
 * tension, desire paths, fog exposure, perimeter camping, trades, raids).
 */

import { TERRITORY_FOG_THRESHOLD, type TerritoryPhase, type TerritoryWinner } from "./territory";
import {
  createWorldSim,
  stepWorldSim,
  type CreateWorldSimOptions,
  type WorldSimAction,
  type WorldSimIntent,
} from "./worldSim";

export interface ScheduledSimAction {
  atSecond: number;
  action: WorldSimAction;
}

export interface CanonicalSimScenario {
  id: string;
  label: string;
  description: string;
  durationSeconds: number;
  dt: number;
  seeds: readonly number[];
  options: Omit<CreateWorldSimOptions, "seed">;
  scheduledActions?: readonly ScheduledSimAction[];
}

export interface SimScenarioMetrics {
  scenarioId: string;
  seed: number;
  durationSeconds: number;
  population: number;
  buildings: number;
  ruinsCount: number;
  immigrants: number;
  emigrants: number;
  westTiles: number;
  eastTiles: number;
  wornRoads: number;
  peakTension: number;
  endTension: number;
  gossipExchanges: number;
  tradeExchanges: number;
  raidCount: number;
  erasedCount: number;
  avgFogExposureRatio: number;
  perimeterCampingRatio: number;
  lateActivityRatio: number;
  stuckAgentCount: number;
  westResources: number;
  eastResources: number;
  phase: TerritoryPhase;
  winner: TerritoryWinner;
}

export interface SimScenarioSummary {
  scenarioId: string;
  label: string;
  runs: number;
  durationSeconds: number;
  population: number;
  buildings: number;
  ruinsCount: number;
  immigrants: number;
  emigrants: number;
  westTiles: number;
  eastTiles: number;
  wornRoads: number;
  peakTension: number;
  endTension: number;
  gossipExchanges: number;
  tradeExchanges: number;
  raidCount: number;
  erasedCount: number;
  avgFogExposureRatio: number;
  perimeterCampingRatio: number;
  lateActivityRatio: number;
  stuckAgentCount: number;
  westResources: number;
  eastResources: number;
}

export interface SimBaselineFile {
  generatedAt: string;
  scenarios: Record<string, SimScenarioSummary>;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

export const CANONICAL_SIM_SCENARIOS: readonly CanonicalSimScenario[] = [
  {
    id: "otter_vs_badger_classic",
    label: "Otter vs Badger (Classic)",
    description: "Default complementary matchup over a full 90s run.",
    durationSeconds: 90,
    dt: 0.5,
    seeds: [42, 101, 202, 303, 404],
    options: {
      westSpecies: "otter",
      eastSpecies: "badger",
      agentsPerFaction: 4,
    },
  },
  {
    id: "mirror_badger_contention",
    label: "Badger vs Badger (Mirror)",
    description: "Identical niche matchup testing resource contention and tension.",
    durationSeconds: 90,
    dt: 0.5,
    seeds: [42, 101, 202, 303, 404],
    options: {
      westSpecies: "badger",
      eastSpecies: "badger",
      agentsPerFaction: 4,
    },
  },
  {
    id: "rabbit_vs_fox_asymmetry",
    label: "Rabbit vs Fox (Asymmetry)",
    description: "Fast meadow expander vs edge-slipping solitary fox.",
    durationSeconds: 90,
    dt: 0.5,
    seeds: [42, 101, 202, 303, 404],
    options: {
      westSpecies: "rabbit",
      eastSpecies: "fox",
      agentsPerFaction: 4,
    },
  },
  {
    id: "winter_scarcity_survival",
    label: "Full Seasonal Cycle (120s)",
    description: "Runs through bloom, high_water, and winter upkeep/starvation pressure.",
    durationSeconds: 120,
    dt: 0.5,
    seeds: [42, 101, 202],
    options: {
      westSpecies: "otter",
      eastSpecies: "hedgehog",
      agentsPerFaction: 4,
    },
  },
  {
    id: "garden_bridge_intervention",
    label: "Player Garden & Bridge",
    description: "Player places a center garden and bridge at t=12s to calm tension.",
    durationSeconds: 90,
    dt: 0.5,
    seeds: [42, 101, 202],
    options: {
      westSpecies: "badger",
      eastSpecies: "badger",
      agentsPerFaction: 4,
    },
    scheduledActions: [
      {
        atSecond: 12,
        action: { type: "place_influence", x: 6, y: 4, influence: "garden" },
      },
      {
        atSecond: 12,
        action: { type: "place_influence", x: 5, y: 4, influence: "bridge" },
      },
    ],
  },
];

export function runSimScenario(
  scenario: CanonicalSimScenario,
  seed: number = scenario.seeds[0] ?? 42
): SimScenarioMetrics {
  let state = createWorldSim({ ...scenario.options, seed });
  const steps = Math.max(1, Math.round(scenario.durationSeconds / scenario.dt));
  const pending = (scenario.scheduledActions ?? []).map((entry) => ({
    ...entry,
    fired: false,
  }));

  let peakTension = state.tension;
  let totalAgentSamples = 0;
  let deepFogSamples = 0;
  let perimeterSamples = 0;
  let lateActivitySamples = 0;
  let lateActiveSamples = 0;

  const finalWindowStart = Math.max(0, scenario.durationSeconds - 30);
  const prevAgents = new Map<
    string,
    { x: number; y: number; intent: WorldSimIntent }
  >();
  const stuckTracks = new Map<
    string,
    { tileKey: string; intent: WorldSimIntent; since: number }
  >();
  const stuckAgentIds = new Set<string>();
  for (const agent of state.agents) {
    prevAgents.set(agent.id, {
      x: agent.x,
      y: agent.y,
      intent: agent.intent,
    });
    stuckTracks.set(agent.id, {
      tileKey: `${Math.round(agent.x)},${Math.round(agent.y)}`,
      intent: agent.intent,
      since: 0,
    });
  }

  for (let i = 0; i < steps; i += 1) {
    const nextElapsed = (i + 1) * scenario.dt;
    const actions: WorldSimAction[] = [];
    for (const item of pending) {
      if (!item.fired && nextElapsed >= item.atSecond) {
        item.fired = true;
        actions.push(item.action);
      }
    }

    state = stepWorldSim(state, scenario.dt, actions);
    if (state.tension > peakTension) peakTension = state.tension;

    for (const agent of state.agents) {
      totalAgentSamples += 1;
      const gx = Math.max(0, Math.min(state.width - 1, Math.round(agent.x)));
      const gy = Math.max(0, Math.min(state.height - 1, Math.round(agent.y)));
      const tile = state.tiles[gy * state.width + gx];
      if (tile && tile.fogDepth > TERRITORY_FOG_THRESHOLD) {
        deepFogSamples += 1;
      }
      if (gx === 0 || gx === state.width - 1) {
        perimeterSamples += 1;
      }

      const prev = prevAgents.get(agent.id);
      const moved = prev
        ? Math.hypot(agent.x - prev.x, agent.y - prev.y) > 0.02
        : true;
      const changedIntent = prev ? agent.intent !== prev.intent : true;
      if (state.elapsedSeconds >= finalWindowStart) {
        lateActivitySamples += 1;
        if (moved || changedIntent) lateActiveSamples += 1;
      }
      prevAgents.set(agent.id, {
        x: agent.x,
        y: agent.y,
        intent: agent.intent,
      });

      const tileKey = `${gx},${gy}`;
      let track = stuckTracks.get(agent.id);
      if (
        !track ||
        track.tileKey !== tileKey ||
        track.intent !== agent.intent
      ) {
        track = { tileKey, intent: agent.intent, since: state.elapsedSeconds };
        stuckTracks.set(agent.id, track);
      }
      if (state.elapsedSeconds - track.since >= 15 - 1e-9) {
        stuckAgentIds.add(agent.id);
      }
    }
  }

  return {
    scenarioId: scenario.id,
    seed,
    durationSeconds: scenario.durationSeconds,
    population: state.agents.length,
    buildings: state.westBuildings + state.eastBuildings,
    ruinsCount: state.ruinsCount,
    immigrants: state.immigrantsCount,
    emigrants: state.emigrantsCount,
    westTiles: state.westTileCount,
    eastTiles: state.eastTileCount,
    wornRoads: state.wornRoadCount,
    peakTension: round3(peakTension),
    endTension: round3(state.tension),
    gossipExchanges: state.gossipExchanges,
    tradeExchanges: state.tradeExchanges,
    raidCount: state.raidCount,
    erasedCount: state.erasedCount,
    avgFogExposureRatio:
      totalAgentSamples > 0 ? round3(deepFogSamples / totalAgentSamples) : 0,
    perimeterCampingRatio:
      totalAgentSamples > 0 ? round3(perimeterSamples / totalAgentSamples) : 0,
    lateActivityRatio:
      lateActivitySamples > 0
        ? round3(lateActiveSamples / lateActivitySamples)
        : 0,
    stuckAgentCount: stuckAgentIds.size,
    westResources: round2(state.westResources),
    eastResources: round2(state.eastResources),
    phase: state.phase,
    winner: state.winner,
  };
}

export function summarizeScenarioRuns(
  scenario: CanonicalSimScenario,
  runs: readonly SimScenarioMetrics[]
): SimScenarioSummary {
  const n = Math.max(1, runs.length);
  const avg = (pick: (m: SimScenarioMetrics) => number, decimals: 2 | 3 = 2): number => {
    let sum = 0;
    for (const m of runs) sum += pick(m);
    const value = sum / n;
    return decimals === 3 ? round3(value) : round2(value);
  };

  return {
    scenarioId: scenario.id,
    label: scenario.label,
    runs: runs.length,
    durationSeconds: scenario.durationSeconds,
    population: avg((m) => m.population),
    buildings: avg((m) => m.buildings),
    ruinsCount: avg((m) => m.ruinsCount),
    immigrants: avg((m) => m.immigrants),
    emigrants: avg((m) => m.emigrants),
    westTiles: avg((m) => m.westTiles),
    eastTiles: avg((m) => m.eastTiles),
    wornRoads: avg((m) => m.wornRoads),
    peakTension: avg((m) => m.peakTension, 3),
    endTension: avg((m) => m.endTension, 3),
    gossipExchanges: avg((m) => m.gossipExchanges),
    tradeExchanges: avg((m) => m.tradeExchanges),
    raidCount: avg((m) => m.raidCount),
    erasedCount: avg((m) => m.erasedCount),
    avgFogExposureRatio: avg((m) => m.avgFogExposureRatio, 3),
    perimeterCampingRatio: avg((m) => m.perimeterCampingRatio, 3),
    lateActivityRatio: avg((m) => m.lateActivityRatio, 3),
    stuckAgentCount: avg((m) => m.stuckAgentCount),
    westResources: avg((m) => m.westResources),
    eastResources: avg((m) => m.eastResources),
  };
}

export function runSimBenchmarkSuite(
  scenarios: readonly CanonicalSimScenario[] = CANONICAL_SIM_SCENARIOS
): SimScenarioSummary[] {
  return scenarios.map((scenario) => {
    const runs = scenario.seeds.map((seed) => runSimScenario(scenario, seed));
    return summarizeScenarioRuns(scenario, runs);
  });
}

function fmtDelta(current: number, prev: number | undefined, decimals = 2): string {
  const base = current.toFixed(decimals);
  if (prev === undefined) return base;
  const diff = current - prev;
  if (Math.abs(diff) < Math.pow(10, -decimals) * 0.5) return base;
  const sign = diff > 0 ? "+" : "";
  return `${base} (${sign}${diff.toFixed(decimals)})`;
}

export function formatSimBenchmarkTable(
  summaries: readonly SimScenarioSummary[],
  baseline?: SimBaselineFile | null
): string {
  const headers = [
    "Scenario",
    "Pop",
    "Bldgs",
    "W/E Tiles",
    "Roads",
    "PeakTens",
    "Trades",
    "Raids",
    "Live%",
    "Stuck",
    "Ruins",
    "Fog%",
    "Edge%",
  ];
  const rows = summaries.map((s) => {
    const prev = baseline?.scenarios[s.scenarioId];
    return [
      s.label,
      fmtDelta(s.population, prev?.population, 1),
      fmtDelta(s.buildings, prev?.buildings, 1),
      `${s.westTiles.toFixed(1)}/${s.eastTiles.toFixed(1)}`,
      fmtDelta(s.wornRoads, prev?.wornRoads, 1),
      fmtDelta(s.peakTension, prev?.peakTension, 2),
      fmtDelta(s.tradeExchanges, prev?.tradeExchanges, 1),
      fmtDelta(s.raidCount, prev?.raidCount, 1),
      `${(s.lateActivityRatio * 100).toFixed(0)}%`,
      fmtDelta(s.stuckAgentCount, prev?.stuckAgentCount, 1),
      fmtDelta(s.ruinsCount, prev?.ruinsCount, 1),
      `${(s.avgFogExposureRatio * 100).toFixed(0)}%`,
      `${(s.perimeterCampingRatio * 100).toFixed(0)}%`,
    ];
  });

  const widths = headers.map((h, col) =>
    Math.max(h.length, ...rows.map((r) => r[col]!.length))
  );
  const pad = (text: string, width: number, right = false): string =>
    right ? text.padStart(width) : text.padEnd(width);

  const line = (cells: string[]): string =>
    "| " + cells.map((c, i) => pad(c, widths[i]!, i > 0)).join(" | ") + " |";
  const sep =
    "|-" + widths.map((w) => "-".repeat(w)).join("-|-") + "-|";

  return [line(headers), sep, ...rows.map(line)].join("\n");
}

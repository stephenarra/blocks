import { describe, expect, it } from "vitest";

import {
  DEFAULT_VILLAGE_PLAYTEST_SECONDS,
  evaluateVillagePlaytestGoal,
  parseVillagePlaytestGoalSelection,
  parseVillagePlaytestReplayEnvelope,
  runVillagePlaytestOnSession,
  sampleFromInspection,
  VILLAGE_PLAYTEST_GOALS,
  VILLAGE_PLAYTEST_REPLAY_VERSION,
} from "../playtest";
import { createVillageSession, type VillageSessionInspection } from "../session";
import {
  ensureHeadlessVillageStorage,
  loadVillageSessionFromFile,
} from "../../../../../scripts/village-save-file";
import {
  readVillagePlaytestReplayFile,
  runVillagePlaytestCli,
  writeVillagePlaytestReplay,
} from "../../../../../scripts/village-playtest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

describe("village playtest goals", () => {
  it("parses goal selection and rejects unknown ids", () => {
    expect(parseVillagePlaytestGoalSelection(null)).toEqual([
      "settlement-fed",
      "homes-occupied",
      "community-active",
      "crossings-open",
      "ecosystem-projects",
    ]);
    expect(parseVillagePlaytestGoalSelection("all")).toHaveLength(5);
    expect(parseVillagePlaytestGoalSelection("crossings-open")).toEqual([
      "crossings-open",
    ]);
    const bad = parseVillagePlaytestGoalSelection("residents-moving");
    expect(bad).toHaveProperty("error");
  });

  it("evaluates settlement-fed pass and fail from fixture inspections", () => {
    const baseInspection: VillageSessionInspection = {
      seed: 42,
      layout: "cliffside-harbor",
      ecosystem: true,
      landscape: true,
      emergent: true,
      timeSeconds: 0,
      tick: 0,
      census: {
        population: 8,
        residents: 8,
        walking: 0,
        waiting: 0,
        working: 0,
        resting: 8,
      },
      residents: [],
      homes: [],
      sites: [],
      stores: [],
      cargo: {
        ledger: {
          initialStored: { food: 2 },
          produced: {},
          delivered: {},
          withdrawn: {},
          consumed: {},
          lost: {},
        },
        totals: {
          stored: { food: 2 },
          carried: {},
          committed: {},
          available: { food: 2 },
        },
      },
      deliveries: 0,
      placements: [],
      opportunities: [],
      projects: [],
      graph: {
        summary: "test",
        bridgeOpen: true,
        bridges: [],
        nodes: 1,
        edges: 0,
        connected: true,
      },
      lastEventId: null,
      legibility: {
        maxTrailWearLevel: 0,
        decisionTraceResidents: 0,
        noticeEditReactions: 0,
        routeComparableTraces: 0,
      },
    };
    const start = sampleFromInspection(baseInspection);
    const passEnd = sampleFromInspection({
      ...baseInspection,
      timeSeconds: 60,
      tick: 3000,
      deliveries: 12,
      cargo: {
        ...baseInspection.cargo,
        ledger: {
          ...baseInspection.cargo.ledger,
          delivered: { food: 4 },
        },
        totals: {
          ...baseInspection.cargo.totals,
          available: { food: 1 },
        },
      },
    });
    const pass = evaluateVillagePlaytestGoal("settlement-fed", {
      ecosystem: true,
      start,
      end: passEnd,
      samples: [start, passEnd],
      endInspection: {
        ...baseInspection,
        timeSeconds: 60,
        tick: 3000,
        deliveries: 12,
      },
    });
    expect(pass.ok).toBe(true);

    const fail = evaluateVillagePlaytestGoal("settlement-fed", {
      ecosystem: true,
      start,
      end: sampleFromInspection({
        ...baseInspection,
        deliveries: 0,
        cargo: {
          ...baseInspection.cargo,
          totals: {
            ...baseInspection.cargo.totals,
            available: {},
          },
        },
      }),
      samples: [start],
      endInspection: baseInspection,
    });
    expect(fail.ok).toBe(false);
  });

  it("passes baseline goals on default seed within the default window", () => {
    ensureHeadlessVillageStorage();
    const session = createVillageSession({ seed: 42 });
    const summary = runVillagePlaytestOnSession(session, {
      seconds: DEFAULT_VILLAGE_PLAYTEST_SECONDS,
    });
    for (const result of summary.results) {
      if (result.goal.id === "ecosystem-projects") {
        expect(result.status).toBe("pass");
      }
    }
    expect(summary.allOk).toBe(true);
  }, 120_000);

  it("skips ecosystem-projects when ecosystem is off", () => {
    ensureHeadlessVillageStorage();
    const session = createVillageSession({
      seed: 42,
      simProfile: "logistics-only",
      ecosystem: false,
      landscape: false,
      emergent: false,
    });
    const summary = runVillagePlaytestOnSession(session, {
      seconds: 10,
      goalIds: ["ecosystem-projects"],
    });
    expect(summary.results[0]?.status).toBe("skip");
    expect(summary.results[0]?.ok).toBe(true);
  });

  it("evaluates legibility playtest goals from legibility snapshots", () => {
    const baseInspection: VillageSessionInspection = {
      seed: 42,
      layout: "cliffside-harbor",
      ecosystem: true,
      landscape: true,
      emergent: true,
      timeSeconds: 60,
      tick: 3000,
      census: {
        population: 8,
        residents: 8,
        walking: 2,
        waiting: 0,
        working: 2,
        resting: 4,
      },
      residents: [],
      homes: [],
      sites: [],
      stores: [],
      cargo: {
        ledger: {
          initialStored: {},
          produced: {},
          delivered: {},
          withdrawn: {},
          consumed: {},
          lost: {},
        },
        totals: {
          stored: {},
          carried: {},
          committed: {},
          available: { food: 1 },
        },
      },
      deliveries: 1,
      placements: [],
      opportunities: [],
      projects: [],
      graph: {
        summary: "test",
        bridgeOpen: true,
        bridges: [],
        nodes: 1,
        edges: 0,
        connected: true,
      },
      lastEventId: null,
      legibility: {
        maxTrailWearLevel: 2,
        decisionTraceResidents: 3,
        noticeEditReactions: 1,
        routeComparableTraces: 1,
      },
    };
    const start = sampleFromInspection({
      ...baseInspection,
      timeSeconds: 0,
      legibility: {
        maxTrailWearLevel: 0,
        decisionTraceResidents: 0,
        noticeEditReactions: 0,
        routeComparableTraces: 0,
      },
    });
    const end = sampleFromInspection(baseInspection);
    const context = {
      ecosystem: true,
      start,
      end,
      samples: [start, end],
      endInspection: baseInspection,
    };
    expect(
      evaluateVillagePlaytestGoal("legibility-decision-trace", context).ok
    ).toBe(true);
    expect(evaluateVillagePlaytestGoal("legibility-desire-path", context).ok).toBe(
      true
    );
    expect(evaluateVillagePlaytestGoal("legibility-notice-edit", context).ok).toBe(
      true
    );
  });

  it("does not pass ecosystem-projects from starter opportunities alone", () => {
    ensureHeadlessVillageStorage();
    const session = createVillageSession({ seed: 42 });
    const summary = runVillagePlaytestOnSession(session, {
      seconds: 0,
      goalIds: ["ecosystem-projects"],
    });
    expect(summary.results[0]?.ok).toBe(false);
    expect(summary.results[0]?.status).toBe("fail");
  });

  it("parses legibility-bridge-route as a known playtest goal", () => {
    expect(parseVillagePlaytestGoalSelection("legibility-bridge-route")).toEqual(
      ["legibility-bridge-route"]
    );
  });

  it("parses legibility as all legibility playtest goals", () => {
    expect(parseVillagePlaytestGoalSelection("legibility")).toEqual(
      parseVillagePlaytestGoalSelection("legibility-all")
    );
    expect(parseVillagePlaytestGoalSelection("legibility")).toHaveLength(4);
  });

  it("legibility-bridge-route damages the crossing then certifies reopen + route traces", () => {
    ensureHeadlessVillageStorage();
    const session = createVillageSession({ seed: 42 });
    const summary = runVillagePlaytestOnSession(session, {
      seconds: 120,
      goalIds: ["legibility-bridge-route"],
      sampleIntervalSeconds: 20,
    });
    const result = summary.results[0];
    expect(result?.status).not.toBe("skip");
    expect(result?.ok).toBe(true);
    expect(result?.evidence.bridgeReopened).toBe(true);
    expect(result?.evidence.routeComparableTracesPeak).toBeGreaterThan(0);
  }, 180_000);
});

describe("village playtest replay", () => {
  it("round-trips replay envelope and reload agrees for crossings-open", () => {
    ensureHeadlessVillageStorage();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "village-playtest-"));
    const session = createVillageSession({ seed: 42 });
    const startSample = sampleFromInspection(session.inspect());
    session.step(30);
    const saveJson = session.serialize();
    expect(saveJson).not.toBeNull();
    const endInspection = session.inspect();
    const result = evaluateVillagePlaytestGoal("crossings-open", {
      ecosystem: session.getEcosystemEnabled(),
      start: startSample,
      end: sampleFromInspection(endInspection),
      samples: [startSample, sampleFromInspection(endInspection)],
      endInspection,
    });
    const written = writeVillagePlaytestReplay({
      outDir: dir,
      session,
      stepSeconds: 30,
      result: {
        ...result,
        evidence: {
          ...result.evidence,
          startTick: 0,
          startTimeSeconds: 0,
        },
      },
      saveJson: saveJson!,
      embedSave: true,
      startSample,
      samples: [startSample, sampleFromInspection(endInspection)],
    });
    const read = readVillagePlaytestReplayFile(written.file);
    expect(read.version).toBe(VILLAGE_PLAYTEST_REPLAY_VERSION);
    expect(parseVillagePlaytestReplayEnvelope(read)).toEqual(read);

    const savePath = path.join(dir, "reload-save.json");
    fs.writeFileSync(savePath, read.saveJson! + "\n");
    const reloaded = loadVillageSessionFromFile(savePath);
    const reinspect = reloaded.inspect();
    const verify = evaluateVillagePlaytestGoal("crossings-open", {
      ecosystem: read.ecosystem,
      start: startSample,
      end: sampleFromInspection(reinspect),
      samples: [startSample, sampleFromInspection(reinspect)],
      endInspection: reinspect,
    });
    expect(verify.ok).toBe(result.ok);
    expect(verify.status).toBe(result.status);
  });

  it("writes CLI playtest replays with embedded saves", () => {
    ensureHeadlessVillageStorage();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "village-playtest-cli-"));
    const session = createVillageSession({ seed: 42 });
    const result = runVillagePlaytestCli({
      session,
      options: {
        goalRaw: "crossings-open",
        seconds: 20,
        outDir: dir,
        embedSave: true,
        replayPath: null,
      },
      repoRoot: process.cwd(),
    });
    expect(result.replays).toHaveLength(1);
    expect(fs.existsSync(result.replays[0]!.file)).toBe(true);
    const envelope = readVillagePlaytestReplayFile(result.replays[0]!.file);
    expect(envelope.saveJson).toBeTruthy();
    expect(envelope.goalId).toBe("crossings-open");
    expect(VILLAGE_PLAYTEST_GOALS["crossings-open"].spectatorSentence).toContain(
      "Crossings"
    );
  }, 60_000);
});
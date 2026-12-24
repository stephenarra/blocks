/**
 * CLI and MCP helpers for village community playtests.
 */

import fs from "node:fs";
import path from "node:path";

import {
  DEFAULT_VILLAGE_PLAYTEST_SECONDS,
  parseVillagePlaytestGoalSelection,
  parseVillagePlaytestReplayEnvelope,
  runVillagePlaytestOnSession,
  type VillagePlaytestGoalResult,
  type VillagePlaytestReplayEnvelope,
  type VillagePlaytestWindowSample,
  verifyPlaytestReplayGoal,
  VILLAGE_PLAYTEST_REPLAY_VERSION,
} from "../apps/web/src/village-engine/playtest";
import type { VillageSession } from "../apps/web/src/village-engine/session";
import { loadVillageSessionFromFile } from "./village-save-file";
import type { VillageLayoutId } from "../apps/web/src/village-engine/layouts";

export interface VillagePlaytestCliOptions {
  readonly goalRaw: string | null;
  readonly seconds: number | null;
  readonly outDir: string;
  readonly embedSave: boolean;
  readonly replayPath: string | null;
}

export interface VillagePlaytestCliResult {
  readonly summary: ReturnType<typeof runVillagePlaytestOnSession>;
  readonly replays: readonly VillagePlaytestReplayWritten[];
  readonly seconds: number;
  readonly goalIds: readonly string[];
}

export interface VillagePlaytestReplayWritten {
  readonly file: string;
  readonly envelope: VillagePlaytestReplayEnvelope;
}

export function defaultVillagePlaytestOutDir(repoRoot: string): string {
  return path.join(repoRoot, ".village-proof", "playtests");
}

export function parseVillagePlaytestCliFlags(flags: {
  goal?: string | boolean;
  seconds?: string | boolean;
  out?: string | boolean;
  replay?: string | boolean;
}): VillagePlaytestCliOptions | { error: string } {
  const goalRaw =
    typeof flags.goal === "string"
      ? flags.goal
      : flags.goal === true
        ? null
        : null;
  const parsedGoals = parseVillagePlaytestGoalSelection(goalRaw);
  if ("error" in parsedGoals) {
    return parsedGoals;
  }
  let seconds: number | null = null;
  if (typeof flags.seconds === "string") {
    const parsed = Number(flags.seconds);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { error: `--seconds expects a finite number >= 0` };
    }
    seconds = parsed;
  }
  const outDir =
    typeof flags.out === "string" && flags.out.trim()
      ? flags.out.trim()
      : defaultVillagePlaytestOutDir(process.cwd());
  if (flags.replay === true) {
    return { error: "--replay requires a playtest replay JSON path" };
  }
  const replayPath =
    typeof flags.replay === "string" && flags.replay.trim()
      ? flags.replay.trim()
      : null;
  return {
    goalRaw,
    seconds,
    outDir,
    embedSave: true,
    replayPath,
  };
}

function sanitizeFileToken(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

function buildReplayFilename(input: {
  goalId: string;
  seed: number;
  layout: string;
  endTick: number;
  ok: boolean;
  status?: string;
}): string {
  const status =
    input.status === "skip" ? "skip" : input.ok ? "pass" : "fail";
  return [
    sanitizeFileToken(input.goalId),
    `seed${input.seed}`,
    sanitizeFileToken(input.layout),
    `tick${input.endTick}`,
    status,
  ].join("-") + ".json";
}

export function writeVillagePlaytestReplay(input: {
  outDir: string;
  session: VillageSession;
  stepSeconds: number;
  result: VillagePlaytestGoalResult;
  saveJson: string;
  embedSave: boolean;
  startSample: VillagePlaytestWindowSample;
  samples: readonly VillagePlaytestWindowSample[];
}): VillagePlaytestReplayWritten {
  const inspection = input.session.inspect();
  const savePath = input.embedSave
    ? undefined
    : path.join(
        input.outDir,
        `save-${inspection.seed}-${inspection.layout}-tick${inspection.tick}.json`
      );
  if (savePath) {
    fs.mkdirSync(path.dirname(savePath), { recursive: true });
    fs.writeFileSync(savePath, input.saveJson + "\n");
  }
  const envelope: VillagePlaytestReplayEnvelope = {
    version: VILLAGE_PLAYTEST_REPLAY_VERSION,
    goalId: input.result.goal.id,
    spectatorSentence: input.result.goal.spectatorSentence,
    ok: input.result.ok,
    status: input.result.status,
    failureReason: input.result.failureReason,
    seed: inspection.seed,
    layout: inspection.layout as VillageLayoutId,
    ecosystem: inspection.ecosystem,
    landscape: inspection.landscape,
    emergent: inspection.emergent,
    startTick: (input.result.evidence.startTick as number | undefined) ?? 0,
    endTick: inspection.tick,
    startTimeSeconds:
      (input.result.evidence.startTimeSeconds as number | undefined) ?? 0,
    endTimeSeconds: inspection.timeSeconds,
    stepSeconds: input.stepSeconds,
    startSample: input.startSample,
    samples: input.samples,
    ...(input.embedSave ? { saveJson: input.saveJson } : { savePath }),
    evidence: input.result.evidence,
  };
  fs.mkdirSync(input.outDir, { recursive: true });
  const file = path.join(
    input.outDir,
    buildReplayFilename({
      goalId: envelope.goalId,
      seed: envelope.seed,
      layout: envelope.layout,
      endTick: envelope.endTick,
      ok: envelope.ok,
      status: envelope.status,
    })
  );
  fs.writeFileSync(file, JSON.stringify(envelope, null, 2) + "\n");
  return { file, envelope };
}

export function runVillagePlaytestCli(input: {
  session: VillageSession;
  options: VillagePlaytestCliOptions;
  repoRoot: string;
}): VillagePlaytestCliResult {
  const goalIds = parseVillagePlaytestGoalSelection(input.options.goalRaw);
  if ("error" in goalIds) {
    throw new Error(goalIds.error);
  }
  const seconds =
    input.options.seconds ?? DEFAULT_VILLAGE_PLAYTEST_SECONDS;
  const resolvedOutDir = path.isAbsolute(input.options.outDir)
    ? input.options.outDir
    : path.join(input.repoRoot, input.options.outDir);
  const summary = runVillagePlaytestOnSession(input.session, {
    goalIds,
    seconds,
  });
  const saveJson = input.session.serialize();
  if (saveJson === null) {
    throw new Error(
      "could not serialize village session for playtest replay"
    );
  }
  const start = summary.start;
  const replays = summary.results.map((result) => {
    const enriched: VillagePlaytestGoalResult = {
      ...result,
      evidence: {
        ...result.evidence,
        startTick: start.tick,
        startTimeSeconds: start.timeSeconds,
      },
    };
    return writeVillagePlaytestReplay({
      outDir: resolvedOutDir,
      session: input.session,
      stepSeconds: seconds,
      result: enriched,
      saveJson,
      embedSave: input.options.embedSave,
      startSample: start,
      samples: summary.samples,
    });
  });
  return {
    summary,
    replays,
    seconds,
    goalIds,
  };
}

export function readVillagePlaytestReplayFile(
  filePath: string
): VillagePlaytestReplayEnvelope {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`replay file not found: ${filePath}`);
  }
  let raw: string;
  try {
    raw = fs.readFileSync(resolved, "utf8");
  } catch (error) {
    throw new Error(
      `could not read replay ${filePath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `invalid replay JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const envelope = parseVillagePlaytestReplayEnvelope(parsed);
  if (!envelope) {
    throw new Error(`unsupported village playtest replay in ${filePath}`);
  }
  return envelope;
}

export function verifyVillagePlaytestReplayFile(filePath: string): {
  envelope: VillagePlaytestReplayEnvelope;
  result: ReturnType<typeof verifyPlaytestReplayGoal>;
  inspectionTick: number;
} {
  const envelope = readVillagePlaytestReplayFile(filePath);
  let saveJson = envelope.saveJson ?? null;
  if (saveJson === null && envelope.savePath) {
    const savePath = path.resolve(process.cwd(), envelope.savePath);
    saveJson = fs.readFileSync(savePath, "utf8");
  }
  if (saveJson === null) {
    throw new Error(`replay ${filePath} has no village save to reload`);
  }
  const dir = fs.mkdtempSync(path.join(path.dirname(path.resolve(filePath)), "replay-"));
  const savePath = path.join(dir, "save.json");
  fs.writeFileSync(savePath, saveJson.endsWith("\n") ? saveJson : `${saveJson}\n`);
  const session = loadVillageSessionFromFile(savePath);
  const inspection = session.inspect();
  const result = verifyPlaytestReplayGoal(envelope, inspection);
  session.dispose();
  return {
    envelope,
    result,
    inspectionTick: inspection.tick,
  };
}

export function parseVillagePlaytestMcpArgs(args: Record<string, unknown>): {
  goalRaw: string | null;
  seconds: number | null;
  outDir: string | null;
} | { error: string } {
  const goalRaw =
    typeof args.goal === "string"
      ? args.goal
      : typeof args.goal_id === "string"
        ? args.goal_id
        : null;
  if (goalRaw !== null) {
    const parsed = parseVillagePlaytestGoalSelection(goalRaw);
    if ("error" in parsed) return parsed;
  }
  let seconds: number | null = null;
  if (args.seconds !== undefined) {
    if (typeof args.seconds !== "number" || !Number.isFinite(args.seconds)) {
      return { error: "`seconds` must be a finite number" };
    }
    if (args.seconds < 0) {
      return { error: "`seconds` must be >= 0" };
    }
    seconds = args.seconds;
  }
  const outDir =
    typeof args.out === "string" && args.out.trim() ? args.out.trim() : null;
  return { goalRaw, seconds, outDir };
}
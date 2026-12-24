#!/usr/bin/env tsx
/**
 * Headless `/village` CLI for agents and local proof loops.
 *
 * Usage:
 *   npm run village -- inspect [--seed N] [--layout id] [--ecosystem 0|1] [--file path] [--json]
 *   npm run village -- apply --file actions.json [--seed N] [--out path] [--json]
 *   npm run village -- step --seconds N [--seed N] [--file path] [--json]
 *   npm run village -- reset [--seed N] [--out path] [--json]
 *   npm run village -- studio-list [--json]
 *   npm run village -- screenshot [--views gameplay,overview] [--seed N] [--layout id] [--file save.json] [--json]
 *   npm run village -- playtest [--goal ID|all] [--seconds N] [--seed N] [--layout id] [--file save.json] [--out dir] [--json]
 *
 * Drives the village runtime (default seed 42, layout cliffside-harbor,
 * living profile). `--ecosystem 0` selects logistics-only. `--file`/`--out`
 * read and write the v2 village save JSON
 * produced by this runtime.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  formatVillageSessionInspection,
  parseVillageSessionActions,
  type VillageSession,
  type VillageSessionInspection,
  type VillageSessionOptions,
} from "../apps/web/src/village-engine/session";
import {
  VILLAGE_LAYOUT_IDS,
  isVillageLayoutId,
  type VillageLayoutId,
} from "../apps/web/src/village-engine/layouts";
import {
  createFreshVillageSession,
  loadVillageSessionFromFile,
  writeVillageSessionFile,
} from "./village-save-file";
import {
  VillageScreenshotError,
  captureVillageScreenshots,
  parseVillageScreenshotFlags,
} from "./village-screenshot";
import {
  runVillagePlaytestCli,
  parseVillagePlaytestCliFlags,
  verifyVillagePlaytestReplayFile,
} from "./village-playtest";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

const VILLAGE_MANIFEST_PATH =
  "apps/web/public/models/village/hero/manifest.json";

interface ParsedArgs {
  flags: Record<string, string | boolean>;
  positionals: string[];
}

function parseArgs(argv: string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const name = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[name] = next;
      i += 1;
    } else {
      flags[name] = true;
    }
  }
  return { flags, positionals };
}

function flagString(flags: ParsedArgs["flags"], name: string): string | null {
  const value = flags[name];
  return typeof value === "string" ? value : null;
}

function flagNumber(flags: ParsedArgs["flags"], name: string): number | null {
  const raw = flagString(flags, name);
  if (raw === null) return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    fail(`--${name} expects a finite number, got "${raw}"`);
  }
  return parsed;
}

function flagBool(flags: ParsedArgs["flags"], name: string): boolean | null {
  if (flags[name] === undefined) return null;
  if (typeof flags[name] === "boolean") return flags[name] as boolean;
  const raw = String(flags[name]).trim().toLowerCase();
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") {
    return true;
  }
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") {
    return false;
  }
  fail(`--${name} expects 0 or 1, got "${String(flags[name])}"`);
}

function flagLayout(
  flags: ParsedArgs["flags"]
): VillageLayoutId | undefined {
  const raw = flagString(flags, "layout");
  if (raw === null) {
    if (flags.layout === true) {
      fail(`--layout requires ${VILLAGE_LAYOUT_IDS.join(" or ")}`);
    }
    return undefined;
  }
  if (!isVillageLayoutId(raw)) {
    fail(`--layout expects ${VILLAGE_LAYOUT_IDS.join(" or ")}, got "${raw}"`);
  }
  return raw;
}

function fail(message: string): never {
  console.error(`village: ${message}`);
  process.exit(1);
}

function readTextFile(filePath: string): string {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    fail(`file not found: ${filePath}`);
  }
  return fs.readFileSync(resolved, "utf8");
}

function sessionOptionsFromFlags(
  flags: ParsedArgs["flags"]
): Omit<VillageSessionOptions, "resume"> {
  const seed = flagNumber(flags, "seed");
  const layout = flagLayout(flags);
  const ecosystem = flagBool(flags, "ecosystem");
  const simProfile =
    ecosystem === false ? ("logistics-only" as const) : undefined;
  return {
    ...(seed !== null ? { seed: Math.floor(seed) } : {}),
    ...(layout !== undefined ? { layout } : {}),
    ...(simProfile ? { simProfile } : {}),
  };
}

function createSessionFromFlags(flags: ParsedArgs["flags"]): VillageSession {
  const file = flagString(flags, "file");
  if (file) {
    try {
      return loadVillageSessionFromFile(
        file,
        sessionOptionsFromFlags(flags)
      );
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }
  return createFreshVillageSession(sessionOptionsFromFlags(flags));
}

function printInspection(
  inspection: VillageSessionInspection,
  json: boolean
): void {
  if (json) {
    console.log(JSON.stringify(inspection, null, 2));
  } else {
    console.log(formatVillageSessionInspection(inspection));
  }
}

function commandInspect(flags: ParsedArgs["flags"]): void {
  const session = createSessionFromFlags(flags);
  printInspection(session.inspect(), flags.json === true);
}

function commandApply(flags: ParsedArgs["flags"]): void {
  const actionsFile = flagString(flags, "file");
  if (!actionsFile) fail("apply requires --file actions.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readTextFile(actionsFile));
  } catch (error) {
    fail(
      `could not parse ${actionsFile}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const actions = parseVillageSessionActions(parsed);
  if (!actions) {
    fail(
      `${actionsFile} must be a JSON array of valid village actions (place_structure, place_bridge, demolish, damage_bridge, paint_terrain, undo, redo, step)`
    );
  }

  const outPath = flagString(flags, "out");
  const options = sessionOptionsFromFlags(flags);
  let session: VillageSession;
  if (
    outPath &&
    fs.existsSync(path.resolve(process.cwd(), outPath)) &&
    Object.keys(options).length === 0
  ) {
    try {
      session = loadVillageSessionFromFile(outPath);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  } else {
    session = createFreshVillageSession(options);
  }

  const result = session.applyActions(actions);
  if (outPath) {
    try {
      writeVillageSessionFile(outPath, session);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }
  const inspection = session.inspect();
  if (flags.json === true) {
    console.log(
      JSON.stringify(
        {
          applied: result.applied,
          results: result.results,
          out: outPath,
          inspection,
        },
        null,
        2
      )
    );
  } else {
    console.log(
      `Applied ${result.applied}/${actions.length} actions${outPath ? ` -> ${outPath}` : ""}\n`
    );
    console.log(formatVillageSessionInspection(inspection));
  }
}

function commandStep(flags: ParsedArgs["flags"]): void {
  const seconds = flagNumber(flags, "seconds");
  if (seconds === null) fail("step requires --seconds N");
  if (seconds < 0) fail("--seconds must be >= 0");
  const session = createSessionFromFlags(flags);
  session.step(seconds);
  printInspection(session.inspect(), flags.json === true);
}

function commandReset(flags: ParsedArgs["flags"]): void {
  const session = createFreshVillageSession(
    sessionOptionsFromFlags(flags)
  );
  const outPath = flagString(flags, "out");
  if (outPath) {
    try {
      writeVillageSessionFile(outPath, session);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }
  printInspection(session.inspect(), flags.json === true);
}

async function commandScreenshot(flags: ParsedArgs["flags"]): Promise<void> {
  const parsed = parseVillageScreenshotFlags(flags, REPO_ROOT);
  if ("error" in parsed) {
    fail(parsed.error);
  }
  try {
    const result = await captureVillageScreenshots(parsed);
    if (flags.json === true) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    for (const capture of result.captures) {
      console.log(
        `village screenshot: ${capture.view} -> ${capture.file} (seed=${capture.inspect.seed}, layout=${capture.inspect.layout})`
      );
    }
  } catch (error) {
    if (error instanceof VillageScreenshotError) {
      fail(error.message);
    }
    fail(error instanceof Error ? error.message : String(error));
  }
}

function commandPlaytest(flags: ParsedArgs["flags"]): void {
  const parsed = parseVillagePlaytestCliFlags(flags);
  if ("error" in parsed) {
    fail(parsed.error);
  }
  if (parsed.replayPath) {
    try {
      const verified = verifyVillagePlaytestReplayFile(parsed.replayPath);
      const payload = {
        ok: verified.result.ok && verified.result.status === verified.envelope.status,
        replay: parsed.replayPath,
        goalId: verified.envelope.goalId,
        recordedStatus: verified.envelope.status,
        recordedOk: verified.envelope.ok,
        reloadStatus: verified.result.status,
        reloadOk: verified.result.ok,
        tick: verified.inspectionTick,
        failureReason: verified.result.failureReason,
        evidence: verified.result.evidence,
      };
      if (flags.json === true) {
        console.log(JSON.stringify(payload, null, 2));
      } else {
        console.log(
          `${payload.ok ? "PASS" : "FAIL"} replay ${verified.envelope.goalId} tick ${verified.inspectionTick}`
        );
      }
      if (!payload.ok) process.exit(1);
      return;
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }
  const session = createSessionFromFlags(flags);
  const result = runVillagePlaytestCli({
    session,
    options: parsed,
    repoRoot: REPO_ROOT,
  });
  const payload = {
    ok: result.summary.allOk,
    seconds: result.seconds,
    goals: result.goalIds,
    results: result.summary.results.map((goalResult, index) => ({
      goalId: goalResult.goal.id,
      spectatorSentence: goalResult.goal.spectatorSentence,
      status: goalResult.status,
      ok: goalResult.ok,
      failureReason: goalResult.failureReason,
      evidence: goalResult.evidence,
      replay: result.replays[index]?.file ?? null,
    })),
    start: result.summary.start,
    end: result.summary.end,
    replays: result.replays.map((replay) => replay.file),
  };
  if (flags.json === true) {
    console.log(JSON.stringify(payload, null, 2));
    if (!payload.ok) process.exit(1);
    return;
  }
  for (const entry of payload.results) {
    const mark =
      entry.status === "skip" ? "SKIP" : entry.ok ? "PASS" : "FAIL";
    console.log(
      `${mark} ${entry.goalId}: ${entry.spectatorSentence}${entry.failureReason ? ` (${entry.failureReason})` : ""}`
    );
    if (entry.replay) {
      console.log(`  replay -> ${entry.replay}`);
    }
  }
  console.log(
    `Playtest ${payload.ok ? "passed" : "failed"} after ${result.seconds}s (tick ${result.summary.end.tick})`
  );
  if (!payload.ok) {
    process.exit(1);
  }
}

async function commandStudioList(
  flags: ParsedArgs["flags"]
): Promise<void> {
  // Studio metadata is optional close-up inspection content; keep it out of
  // the live inspect/apply/step/reset module graph.
  const { STUDIO_ASSET_METADATA } = await import(
    "../apps/web/src/village-engine/studioAssets"
  );
  const entries = STUDIO_ASSET_METADATA.map((entry) => ({ ...entry }));
  if (flags.json === true) {
    console.log(
      JSON.stringify({ assets: entries, manifest: VILLAGE_MANIFEST_PATH }, null, 2)
    );
    return;
  }
  for (const entry of entries) {
    console.log(`${entry.id}\t${entry.kind}\t${entry.label}`);
  }
  console.log(`Hero asset manifest: ${VILLAGE_MANIFEST_PATH}`);
}

function printUsage(): void {
  console.error(
    [
      "Usage: npm run village -- <command>",
      `  inspect [--seed N] [--layout ${VILLAGE_LAYOUT_IDS.join("|")}] [--ecosystem 0|1] [--file path] [--json]`,
      "  apply --file actions.json [--seed N] [--layout ...] [--ecosystem 0|1] [--out path] [--json]",
      "  step --seconds N [--seed N] [--layout ...] [--ecosystem 0|1] [--file path] [--json]",
      "  reset [--seed N] [--layout ...] [--ecosystem 0|1] [--out path] [--json]",
      "  studio-list [--json]",
      "  screenshot [--views gameplay,overview] [--seed N] [--layout cliffside-harbor] [--ecosystem 0|1] [--file save.json] [--base-url url] [--out dir] [--width N] [--height N] [--json]",
      "  playtest [--goal ID|all|baseline|legibility] [--seconds N] [--seed N] [--layout cliffside-harbor] [--ecosystem 0|1] [--file save.json] [--replay path] [--out dir] [--json]",
      "",
      "Commands inspect/apply/step/reset drive the village runtime (default seed 42, layout cliffside-harbor, living profile). --ecosystem 0 selects logistics-only.",
      "screenshot captures HUD-hidden live /village PNGs under .village-proof/live-screenshots (requires dev server + Playwright).",
      "playtest evaluates inspect goals and writes replay JSON under .village-proof/playtests by default.",
      "Baseline goals: settlement-fed, homes-occupied, community-active, crossings-open, ecosystem-projects.",
      "Legibility goals: use --goal legibility for all four, or one id (legibility-decision-trace, legibility-desire-path, legibility-notice-edit, legibility-bridge-route damages primary crossing at run start).",
      "Actions: place_structure {kind,x,z} (cottage|garden|store|dock|road|wall|workshop|bakery|boathouse|mill|smokehouse|kiln), place_bridge {x,z}, demolish {x,z}, damage_bridge {x,z}, paint_terrain {x,z,kind}, undo, redo, step {seconds}.",
      "--file/--out read and write village v2 save JSON (not legacy SerializedVillage v1 fixtures).",
    ].join("\n")
  );
}

async function main(): Promise<void> {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const command = positionals[0];
  switch (command) {
    case "inspect":
      commandInspect(flags);
      break;
    case "apply":
      commandApply(flags);
      break;
    case "step":
      commandStep(flags);
      break;
    case "reset":
      commandReset(flags);
      break;
    case "studio-list":
      await commandStudioList(flags);
      break;
    case "screenshot":
      await commandScreenshot(flags);
      break;
    case "playtest":
      commandPlaytest(flags);
      break;
    default:
      printUsage();
      process.exit(1);
  }
}

void main();

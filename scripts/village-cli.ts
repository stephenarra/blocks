#!/usr/bin/env tsx
/**
 * Headless `/village` CLI for agents and local proof loops.
 *
 * Usage:
 *   npm run village -- inspect [--seed N] [--file path] [--json]
 *   npm run village -- apply --file actions.json [--seed N] [--out path] [--json]
 *   npm run village -- step --seconds N [--seed N] [--file path] [--json]
 *   npm run village -- reset [--seed N] [--json]
 *   npm run village -- studio-list [--json]
 *
 * Reads and writes the same SerializedVillage v1 JSON as localStorage
 * `blocks.village.v1`, but uses files instead of browser storage.
 */

import fs from "node:fs";
import path from "node:path";

import {
  DEFAULT_VILLAGE_WORLD_SEED,
  VILLAGE_MANIFEST_PATH,
  createVillageSession,
  parseVillageSessionActions,
  parseVillageSimSidecar,
  villageSimSidecarPath,
  type VillageSession,
  type VillageSessionInspection,
} from "../apps/web/src/village-engine/session";
import {
  deserializeVillageState,
  type SerializedVillage,
} from "../apps/web/src/village-engine/storage";
import { STUDIO_ASSET_METADATA } from "../apps/web/src/village-engine/studioAssets";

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

function loadStateFromFile(filePath: string): ReturnType<typeof deserializeVillageState> {
  const raw = readTextFile(filePath);
  const state = deserializeVillageState(raw);
  if (!state) {
    fail(`invalid SerializedVillage JSON in ${filePath}`);
  }
  return state;
}

function restoreSidecarIfPresent(session: VillageSession, filePath: string): void {
  const sidecarFile = villageSimSidecarPath(path.resolve(process.cwd(), filePath));
  if (!fs.existsSync(sidecarFile)) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(sidecarFile, "utf8"));
  } catch (error) {
    fail(
      `could not parse ${sidecarFile}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const sidecar = parseVillageSimSidecar(parsed);
  if (!sidecar) {
    fail(`invalid WorldSim sidecar JSON in ${sidecarFile}`);
  }
  if (!session.restoreSimSidecar(sidecar)) {
    fail(`could not restore WorldSim sidecar ${sidecarFile}`);
  }
}

function createSessionFromArgs(flags: ParsedArgs["flags"]): VillageSession {
  const seed = flagNumber(flags, "seed");
  const file = flagString(flags, "file");
  if (file) {
    const state = loadStateFromFile(file);
    const simSeed = seed !== null ? Math.floor(seed) : state.seed;
    const session = createVillageSession({
      worldState: state,
      seed: seed !== null ? Math.floor(seed) : undefined,
      simSeed,
    });
    restoreSidecarIfPresent(session, file);
    return session;
  }
  return createVillageSession({
    seed: seed !== null ? Math.floor(seed) : undefined,
  });
}

function writeSerialized(outPath: string, session: VillageSession): void {
  const resolved = path.resolve(process.cwd(), outPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const raw = session.serialize();
  const payload = JSON.parse(raw) as SerializedVillage;
  if (payload.v !== 1) {
    fail("internal error: serialized payload is not v1");
  }
  fs.writeFileSync(resolved, raw + "\n");
  fs.writeFileSync(
    villageSimSidecarPath(resolved),
    JSON.stringify(session.captureSimSidecar(), null, 2) + "\n"
  );
}

function kindCounts(inspection: VillageSessionInspection): string {
  const counts = new Map<string, number>();
  for (const building of inspection.resolved.buildings) {
    counts.set(building.kind, (counts.get(building.kind) ?? 0) + 1);
  }
  if (counts.size === 0) return "none";
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kind, count]) => `${kind} ${count}`)
    .join(", ");
}

function formatInspectionText(inspection: VillageSessionInspection): string {
  const sim = inspection.sim;
  const lines: string[] = [];
  lines.push(
    `Village seed ${inspection.seed} · ${inspection.size}x${inspection.size} · cohort ${inspection.cohort}`
  );
  lines.push(
    `Terrain: water ${inspection.terrainCounts.water} · bank ${inspection.terrainCounts.bank} · meadow ${inspection.terrainCounts.meadow} · hill ${inspection.terrainCounts.hill}`
  );
  lines.push(
    `Trees: ${inspection.treeCount} · heights: ${inspection.heightStacks.cells} stacks / ${inspection.heightStacks.blocks} blocks / max ${inspection.heightStacks.maxHeight}`
  );
  lines.push(
    `Resolved: ${inspection.resolved.buildings.length} buildings (${kindCounts(inspection)}) · ${inspection.resolved.gardens} gardens · ${inspection.resolved.paths} paths`
  );
  lines.push(
    `WorldSim: seed ${sim.seed} · tick ${sim.tick} · ${sim.elapsedSeconds}s · ${sim.season} · ${sim.phase} · winner ${sim.winner ?? "none"}`
  );
  lines.push(
    `  West ${sim.west.species}: tiles ${sim.west.tiles} · bldgs ${sim.west.buildings} · res ${sim.west.resources} · food ${sim.west.food} · mats ${sim.west.materials}`
  );
  lines.push(
    `  East ${sim.east.species}: tiles ${sim.east.tiles} · bldgs ${sim.east.buildings} · res ${sim.east.resources} · food ${sim.east.food} · mats ${sim.east.materials}`
  );
  lines.push(
    `  Pop ${sim.population} · ruins ${sim.ruinsCount} · worn roads ${sim.wornRoadCount} · tension ${sim.tension} · complementarity ${sim.complementarity}`
  );
  lines.push(
    `  Counts: gossip ${sim.counts.gossipExchanges} · trade ${sim.counts.tradeExchanges} · raids ${sim.counts.raids} · immigrants ${sim.counts.immigrants} · emigrants ${sim.counts.emigrants} · erased ${sim.counts.erased}`
  );
  lines.push(`  Whisper: ${sim.topWhisper}`);
  if (sim.buildings.length > 0) {
    lines.push(`  Buildings (${sim.buildings.length}):`);
    for (const building of sim.buildings) {
      const extras = [
        building.owner ?? "unowned",
        building.burning ? "burning" : null,
        building.scorch !== undefined ? `scorch ${building.scorch}` : null,
      ].filter(Boolean);
      lines.push(
        `    (${building.x},${building.y}) ${building.kind} · ${extras.join(" · ")}`
      );
    }
  }
  lines.push(`  Agents (${sim.agents.length}):`);
  for (const agent of sim.agents) {
    const carry =
      agent.carriedResource && agent.carriedAmount > 0
        ? `carrying ${agent.carriedResource} ${agent.carriedAmount}`
        : "empty";
    lines.push(
      `    ${agent.id} ${agent.name} (${agent.species}/${agent.faction}) @ (${agent.x.toFixed(2)},${agent.y.toFixed(2)}) -> (${agent.targetX.toFixed(2)},${agent.targetY.toFixed(2)}) ${agent.intent} · energy ${agent.energy} · ${carry} · trust ${agent.outgroupTrust}${agent.stuck ? " · STUCK" : ""}`
    );
    lines.push(`      why: ${agent.trace.reason}`);
  }
  lines.push(`Hero manifest: ${inspection.manifest}`);
  return lines.join("\n");
}

function printInspection(inspection: VillageSessionInspection, json: boolean): void {
  if (json) {
    console.log(JSON.stringify(inspection, null, 2));
  } else {
    console.log(formatInspectionText(inspection));
  }
}

function commandInspect(flags: ParsedArgs["flags"]): void {
  const session = createSessionFromArgs(flags);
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
    fail(`${actionsFile} must be a JSON array of valid village actions`);
  }

  const outPath = flagString(flags, "out");
  const seed = flagNumber(flags, "seed");
  let session: VillageSession;
  if (outPath) {
    const resolvedOut = path.resolve(process.cwd(), outPath);
    if (fs.existsSync(resolvedOut) && seed === null) {
      const state = loadStateFromFile(outPath);
      session = createVillageSession({ worldState: state, simSeed: state.seed });
      restoreSidecarIfPresent(session, outPath);
    } else {
      session = createVillageSession({
        seed: seed !== null ? Math.floor(seed) : undefined,
      });
    }
  } else {
    session = createVillageSession({
      seed: seed !== null ? Math.floor(seed) : undefined,
    });
  }

  const result = session.applyActions(actions);
  if (outPath) writeSerialized(outPath, session);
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
    console.log(formatInspectionText(inspection));
  }
}

function commandStep(flags: ParsedArgs["flags"]): void {
  const seconds = flagNumber(flags, "seconds");
  if (seconds === null) fail("step requires --seconds N");
  if (seconds < 0) fail("--seconds must be >= 0");
  const session = createSessionFromArgs(flags);
  session.stepSim(seconds);
  printInspection(session.inspect(), flags.json === true);
}

function commandReset(flags: ParsedArgs["flags"]): void {
  const seed = flagNumber(flags, "seed");
  const session = createVillageSession({
    seed: seed !== null ? Math.floor(seed) : DEFAULT_VILLAGE_WORLD_SEED,
  });
  const outPath = flagString(flags, "out");
  if (outPath) writeSerialized(outPath, session);
  printInspection(session.inspect(), flags.json === true);
}

function commandStudioList(flags: ParsedArgs["flags"]): void {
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
      "  inspect [--seed N] [--file path] [--json]",
      "  apply --file actions.json [--seed N] [--out path] [--json]",
      "  step --seconds N [--seed N] [--file path] [--json]",
      "  reset [--seed N] [--out path] [--json]",
      "  studio-list [--json]",
    ].join("\n")
  );
}

function main(): void {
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
      commandStudioList(flags);
      break;
    default:
      printUsage();
      process.exit(1);
  }
}

main();

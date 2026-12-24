/**
 * Local stdio MCP server for the Blocks `/village` village simulation.
 *
 * Speaks JSON-RPC 2.0 over MCP stdio framing (Content-Length) and also accepts
 * newline-delimited JSON for manual probes. Keeps one in-memory village
 * session so inspect/apply/step/reset share simulation progress.
 *
 * Tools:
 *   - village_inspect
 *   - village_apply
 *   - village_step
 *   - village_reset
 *   - studio_list
 *   - village_screenshot
 *   - village_playtest
 *
 * Run: node scripts/village-mcp.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseVillageSessionActions,
  type VillageSession,
  type VillageSessionOptions,
} from "../apps/web/src/village-engine/session";
import {
  VILLAGE_LAYOUT_IDS,
  isVillageLayoutId,
} from "../apps/web/src/village-engine/layouts";
import {
  createFreshVillageSession,
  loadVillageSessionFromFile,
  writeVillageSessionFile,
} from "./village-save-file";
import { parseVillageSave } from "../apps/web/src/village-engine/save";
import {
  VillageScreenshotError,
  applyVillageScreenshotSave,
  assembleVillageScreenshotMcpContent,
  captureVillageScreenshots,
  parseVillageScreenshotMcpArgs,
} from "./village-screenshot";
import {
  defaultVillagePlaytestOutDir,
  parseVillagePlaytestMcpArgs,
  runVillagePlaytestCli,
} from "./village-playtest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const VILLAGE_MANIFEST_PATH =
  "apps/web/public/models/village/hero/manifest.json";

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

type Framing = "content-length" | "newline";

let framing: Framing = "content-length";
let session: VillageSession = createFreshVillageSession();
let sessionFile: string | null = null;

const textResult = (payload: unknown, isError = false) => ({
  content: [
    {
      type: "text",
      text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2),
    },
  ],
  ...(isError ? { isError: true } : {}),
});

const SESSION_ARG_PROPERTIES = {
  seed: {
    type: "number",
    description: "Deterministic seed (default 42 for a fresh session).",
  },
  layout: {
    type: "string",
    enum: [...VILLAGE_LAYOUT_IDS],
    description: "Starter village layout (default cliffside-harbor).",
  },
  ecosystem: {
    type: "boolean",
    description: "Settlement growth / ecosystem rules (default true).",
  },
  landscape: {
    type: "boolean",
    description: "Land-history and irrigation layer.",
  },
  emergent: {
    type: "boolean",
    description: "Smart-object and utility-AI emergence layer.",
  },
  file: {
    type: "string",
    description:
      "Optional village v2 save JSON path written by the CLI --out. Reads resume from it; writes save updates when supplied.",
  },
} as const;

const TOOLS = [
  {
    name: "village_inspect",
    description:
      "Inspect the live local /village simulation: seed, layout, layers, time/tick, census and walking residents, resident summaries, homes/sites, stores/cargo, deliveries, placements, pending opportunities/projects and graph summary.",
    inputSchema: {
      type: "object",
      properties: { ...SESSION_ARG_PROPERTIES },
      additionalProperties: false,
    },
  },
  {
    name: "village_apply",
    description:
      "Apply a JSON array of village actions (place_structure, place_bridge, demolish, damage_bridge, paint_terrain, undo, redo, step) to the local /village runtime.",
    inputSchema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          description:
            "Village actions, e.g. [{type:'place_structure',kind:'garden',x:12,z:10},{type:'place_structure',kind:'dock',x:17,z:14},{type:'step',seconds:4}]. place_structure kinds: cottage, garden, store, dock, road, wall, workshop, bakery, boathouse, mill, smokehouse, kiln.",
          items: { type: "object", additionalProperties: true },
        },
        ...SESSION_ARG_PROPERTIES,
      },
      required: ["actions"],
      additionalProperties: false,
    },
  },
  {
    name: "village_step",
    description:
      "Step the local /village simulation by N seconds and return the resulting inspection JSON.",
    inputSchema: {
      type: "object",
      properties: {
        seconds: {
          type: "number",
          minimum: 0,
          description: "Simulation seconds to advance.",
        },
        ...SESSION_ARG_PROPERTIES,
      },
      required: ["seconds"],
      additionalProperties: false,
    },
  },
  {
    name: "village_reset",
    description:
      "Reset the local /village runtime to a fresh seeded island.",
    inputSchema: {
      type: "object",
      properties: { ...SESSION_ARG_PROPERTIES },
      additionalProperties: false,
    },
  },
  {
    name: "studio_list",
    description:
      "List Hero Studio assets (id, kind, label) and point at apps/web/public/models/village/hero/manifest.json.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "village_playtest",
    description:
      "Run headless community playtest goals on the current village session: step the runtime, evaluate settlement-level inspect goals, write replay JSON under .village-proof/playtests, and return pass/fail evidence.",
    inputSchema: {
      type: "object",
      properties: {
        goal: {
          type: "string",
          description:
            "Goal id, all or baseline (default baseline macro goals), or legibility (all four legibility-decision-trace, legibility-desire-path, legibility-notice-edit, legibility-bridge-route goals).",
        },
        seconds: {
          type: "number",
          minimum: 0,
          description:
            "Simulation seconds to advance before checking goals (default 90).",
        },
        out: {
          type: "string",
          description:
            "Replay output directory relative to repo root (default .village-proof/playtests).",
        },
        ...SESSION_ARG_PROPERTIES,
      },
      additionalProperties: false,
    },
  },
  {
    name: "village_screenshot",
    description:
      "Capture HUD-hidden live /village PNGs of the current MCP village session (default views gameplay and overview). Returns image content for each view plus paths and inspect metadata. Requires localhost dev server and Playwright.",
    inputSchema: {
      type: "object",
      properties: {
        views: {
          type: "string",
          description:
            "Comma-separated views to capture (default gameplay,overview).",
        },
        "base-url": {
          type: "string",
          description: "Dev server base URL (default http://localhost:3000).",
        },
        out: {
          type: "string",
          description:
            "Output directory relative to repo root (default .village-proof/live-screenshots).",
        },
        prefix: {
          type: "string",
          description: "Optional filename prefix for PNGs.",
        },
        width: { type: "number", description: "Viewport width (default 1280)." },
        height: {
          type: "number",
          description: "Viewport height (default 800).",
        },
        "timeout-ms": {
          type: "number",
          description: "Per-step browser timeout in ms (default 120000).",
        },
        ...SESSION_ARG_PROPERTIES,
      },
      additionalProperties: false,
    },
  },
];

function resolveFile(file: unknown): string | null {
  return typeof file === "string" && file.trim()
    ? path.resolve(repoRoot, file)
    : null;
}

function resolveOptions(
  args: Record<string, unknown>
): { options: Omit<VillageSessionOptions, "resume">; error: null } | { options: null; error: string } {
  const options: Omit<VillageSessionOptions, "resume"> = {};
  if (args.seed !== undefined) {
    if (typeof args.seed !== "number" || !Number.isFinite(args.seed)) {
      return { options: null, error: "`seed` must be a finite number" };
    }
    options.seed = Math.floor(args.seed);
  }
  if (args.layout !== undefined) {
    if (!isVillageLayoutId(args.layout)) {
      return {
        options: null,
        error: `\`layout\` must be ${VILLAGE_LAYOUT_IDS.join(" or ")}`,
      };
    }
    options.layout = args.layout;
  }
  for (const key of ["ecosystem", "landscape", "emergent"] as const) {
    if (args[key] !== undefined) {
      if (typeof args[key] !== "boolean") {
        return { options: null, error: `\`${key}\` must be a boolean` };
      }
      options[key] = args[key];
    }
  }
  return { options, error: null };
}

function persistSession(filePath: string | null): string | null {
  if (!filePath) return null;
  try {
    writeVillageSessionFile(filePath, session);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function ensureSession(
  args: Record<string, unknown>,
  resetIfSeed: boolean
): string | null {
  const resolved = resolveOptions(args);
  if (resolved.error) return resolved.error;
  const options = resolved.options;
  const filePath = resolveFile(args.file);
  if (filePath && filePath !== sessionFile) {
    if (fs.existsSync(filePath)) {
      try {
        session = loadVillageSessionFromFile(filePath, options);
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
      sessionFile = filePath;
      return null;
    }
    session = createFreshVillageSession(options);
    sessionFile = filePath;
    return null;
  }
  if (resetIfSeed && options.seed !== undefined) {
    session = createFreshVillageSession(options);
    sessionFile = filePath;
    return null;
  }
  if (!filePath && Object.keys(options).length > 0) {
    const current = session;
    const currentInspect = current.inspect();
    const configMismatch =
      (options.layout !== undefined &&
        options.layout !== current.getLayout()) ||
      (options.ecosystem !== undefined &&
        options.ecosystem !== current.getEcosystemEnabled()) ||
      (options.landscape !== undefined &&
        options.landscape !== current.getLandscapeEnabled()) ||
      (options.emergent !== undefined &&
        options.emergent !== current.getEmergentEnabled());
    const seedMismatch =
      options.seed !== undefined &&
      currentInspect.timeSeconds === 0 &&
      options.seed !== current.getSeed();
    if (configMismatch || seedMismatch) {
      session = createFreshVillageSession(options);
    }
  }
  return null;
}

async function handleToolCall(
  name: string,
  args: Record<string, unknown>
) {
  switch (name) {
    case "studio_list": {
      // Studio metadata is optional inspection content; load it only for the
      // explicit studio_list tool call.
      const { STUDIO_ASSET_METADATA } = await import(
        "../apps/web/src/village-engine/studioAssets"
      );
      return textResult({
        assets: STUDIO_ASSET_METADATA.map((entry) => ({ ...entry })),
        manifest: VILLAGE_MANIFEST_PATH,
      });
    }
    case "village_inspect": {
      const error = ensureSession(args, false);
      if (error) return textResult(error, true);
      if (resolveFile(args.file) === null && args.seed !== undefined) {
        const currentInspect = session.inspect();
        if (currentInspect.timeSeconds === 0) {
          const resolved = resolveOptions(args);
          if (!resolved.error) {
            session = createFreshVillageSession(resolved.options);
          }
        }
      }
      return textResult(session.inspect());
    }
    case "village_step": {
      if (typeof args.seconds !== "number" || !Number.isFinite(args.seconds)) {
        return textResult("village_step requires numeric `seconds`", true);
      }
      if (args.seconds < 0) {
        return textResult("village_step `seconds` must be >= 0", true);
      }
      const error = ensureSession(args, false);
      if (error) return textResult(error, true);
      session.step(args.seconds);
      const persistError = persistSession(resolveFile(args.file) ?? sessionFile);
      if (persistError) return textResult(persistError, true);
      return textResult(session.inspect());
    }
    case "village_reset": {
      const resolved = resolveOptions(args);
      if (resolved.error) return textResult(resolved.error, true);
      session = createFreshVillageSession(resolved.options);
      sessionFile = resolveFile(args.file);
      const persistError = persistSession(sessionFile);
      if (persistError) return textResult(persistError, true);
      return textResult(session.inspect());
    }
    case "village_playtest": {
      const sessionError = ensureSession(args, false);
      if (sessionError) return textResult(sessionError, true);
      const parsed = parseVillagePlaytestMcpArgs(args);
      if ("error" in parsed) return textResult(parsed.error, true);
      try {
        const result = runVillagePlaytestCli({
          session,
          options: {
            goalRaw: parsed.goalRaw,
            seconds: parsed.seconds,
            outDir: parsed.outDir ?? defaultVillagePlaytestOutDir(repoRoot),
            embedSave: true,
            replayPath: null,
          },
          repoRoot,
        });
        const persistError = persistSession(resolveFile(args.file) ?? sessionFile);
        if (persistError) return textResult(persistError, true);
        return textResult({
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
        });
      } catch (error) {
        return textResult(
          error instanceof Error ? error.message : String(error),
          true
        );
      }
    }
    case "village_screenshot": {
      const sessionError = ensureSession(args, false);
      if (sessionError) return textResult(sessionError, true);
      const parsed = parseVillageScreenshotMcpArgs(args, repoRoot);
      if ("error" in parsed) return textResult(parsed.error, true);
      const saveJson = session.serialize();
      if (saveJson === null) {
        return textResult(
          "could not serialize the current village session for screenshot",
          true
        );
      }
      const save = parseVillageSave(saveJson);
      if (!save) {
        return textResult(
          "current village session did not serialize to a v2 save",
          true
        );
      }
      const request = applyVillageScreenshotSave(parsed, save, {});
      if ("error" in request) return textResult(request.error, true);
      try {
        const result = await captureVillageScreenshots(request);
        return assembleVillageScreenshotMcpContent(result);
      } catch (error) {
        const message =
          error instanceof VillageScreenshotError
            ? error.message
            : error instanceof Error
              ? error.message
              : String(error);
        return textResult(message, true);
      }
    }
    case "village_apply": {
      const actions = parseVillageSessionActions(args.actions);
      if (!actions) {
        return textResult(
          "village_apply requires a valid `actions` array of village actions",
          true
        );
      }
      const error = ensureSession(args, true);
      if (error) return textResult(error, true);
      const result = session.applyActions(actions);
      const persistError = persistSession(resolveFile(args.file) ?? sessionFile);
      if (persistError) return textResult(persistError, true);
      return textResult({
        applied: result.applied,
        results: result.results,
        inspection: session.inspect(),
      });
    }
    default:
      return null;
  }
}

async function handleMessage(message: unknown) {
  if (
    typeof message !== "object" ||
    message === null ||
    (message as { jsonrpc?: unknown }).jsonrpc !== "2.0" ||
    typeof (message as { method?: unknown }).method !== "string"
  ) {
    return {
      jsonrpc: "2.0",
      id:
        message && typeof message === "object"
          ? ((message as { id?: unknown }).id ?? null)
          : null,
      error: { code: -32600, message: "Invalid Request" },
    };
  }

  const request = message as {
    id?: string | number | null;
    method: string;
    params?: unknown;
  };
  const hasId = Object.prototype.hasOwnProperty.call(request, "id") && request.id !== null;
  const id = hasId ? request.id ?? null : null;
  const params =
    request.params && typeof request.params === "object"
      ? (request.params as Record<string, unknown>)
      : {};

  if (!hasId) {
    return null;
  }

  const result = (value: unknown) => ({ jsonrpc: "2.0", id, result: value });
  const error = (code: number, msg: string) => ({
    jsonrpc: "2.0",
    id,
    error: { code, message: msg },
  });

  switch (request.method) {
    case "initialize": {
      const requested =
        typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;
      return result({
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "blocks-village-mcp", version: "0.1.0" },
        instructions:
          "Local Blocks /village MCP (24x24, no shared rooms). Use village_inspect to read the village simulation (census, residents, homes/sites, stores, deliveries, placements, opportunities/projects, graph), village_apply to mutate with village action JSON, village_step to advance the simulation, village_reset to reseed, village_playtest for headless community goal checks with replay files, village_screenshot for HUD-hidden live /village PNG captures, and studio_list to list Hero Studio assets. Same logic as `npm run village`.",
      });
    }
    case "ping":
      return result({});
    case "tools/list":
      return result({ tools: TOOLS });
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      if (!name) return error(-32602, "Missing tool name");
      const args =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};
      const toolResult = await handleToolCall(name, args);
      if (toolResult === null) {
        return error(-32602, `Unknown tool: ${name}`);
      }
      return result(toolResult);
    }
    default:
      return error(-32601, `Method not found: ${request.method}`);
  }
}

function writeMessage(payload: unknown): void {
  const json = JSON.stringify(payload);
  if (framing === "newline") {
    process.stdout.write(`${json}\n`);
    return;
  }
  const body = Buffer.from(json, "utf8");
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

async function dispatchRaw(raw: string): Promise<void> {
  const trimmed = raw.trim();
  if (!trimmed) return;
  let message: unknown;
  try {
    message = JSON.parse(trimmed);
  } catch {
    writeMessage({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    return;
  }
  const response = await handleMessage(message);
  if (response) writeMessage(response);
}

let buffer = Buffer.alloc(0);

async function consumeBuffer(): Promise<void> {
  while (buffer.length > 0) {
    const asText = buffer.toString("utf8");
    if (asText.startsWith("Content-Length:") || asText.startsWith("content-length:")) {
      framing = "content-length";
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const header = buffer.slice(0, headerEnd).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        buffer = buffer.slice(headerEnd + 4);
        writeMessage({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        });
        continue;
      }
      const length = Number(match[1]);
      const bodyStart = headerEnd + 4;
      if (buffer.length < bodyStart + length) return;
      const body = buffer.slice(bodyStart, bodyStart + length).toString("utf8");
      buffer = buffer.slice(bodyStart + length);
      await dispatchRaw(body);
      continue;
    }

    const newline = buffer.indexOf("\n");
    if (newline === -1) return;
    framing = "newline";
    const line = buffer.slice(0, newline).toString("utf8");
    buffer = buffer.slice(newline + 1);
    await dispatchRaw(line);
  }
}

process.stdin.on("data", (chunk: Buffer | string) => {
  buffer = Buffer.concat([
    buffer,
    typeof chunk === "string" ? Buffer.from(chunk) : chunk,
  ]);
  void consumeBuffer();
});
process.stdin.on("end", () => {
  void consumeBuffer();
});

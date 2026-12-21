/**
 * Local stdio MCP server for the Blocks `/village` sandbox.
 *
 * Speaks JSON-RPC 2.0 over MCP stdio framing (Content-Length) and also accepts
 * newline-delimited JSON for manual probes. Keeps one in-memory VillageSession
 * so inspect/apply/step/reset share WorldSim progress.
 *
 * Tools:
 *   - village_inspect
 *   - village_apply
 *   - village_step
 *   - village_reset
 *   - studio_list
 *
 * Run: node scripts/village-mcp.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  VILLAGE_MANIFEST_PATH,
  createVillageSession,
  parseVillageSessionActions,
  parseVillageSimSidecar,
  villageSimSidecarPath,
  type VillageSession,
} from "../apps/web/src/village-engine/session";
import { deserializeVillageState } from "../apps/web/src/village-engine/storage";
import { STUDIO_ASSET_METADATA } from "../apps/web/src/village-engine/studioAssets";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

type Framing = "content-length" | "newline";

let framing: Framing = "content-length";
let session: VillageSession = createVillageSession();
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

const TOOLS = [
  {
    name: "village_inspect",
    description:
      "Inspect the live local /village sandbox world + WorldSim: seed, terrain counts, trees, heights, resolved buildings/gardens/paths, sim readouts, agents (with decision traces), and buildings.",
    inputSchema: {
      type: "object",
      properties: {
        seed: { type: "number", description: "Seed for a fresh session when no state file is loaded." },
        file: {
          type: "string",
          description:
            "Optional SerializedVillage JSON path to inspect. Also loads `${file}.sim.json` when present.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "village_apply",
    description:
      "Apply a JSON array of village actions (paint_terrain, place, erase, toggle_tree, undo, redo, reset, set_cohort, set_species, step_sim) to the local /village sandbox.",
    inputSchema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          description:
            "Village actions, e.g. [{type:'place',x:12,z:10},{type:'step_sim',seconds:4}].",
          items: { type: "object", additionalProperties: true },
        },
        seed: { type: "number", description: "Optional seed (starts fresh when supplied)." },
        file: {
          type: "string",
          description:
            "Optional SerializedVillage JSON state path. Writes the world file and `${file}.sim.json` sidecar.",
        },
      },
      required: ["actions"],
      additionalProperties: false,
    },
  },
  {
    name: "village_step",
    description:
      "Step the local /village WorldSim by N seconds and return the resulting inspection JSON.",
    inputSchema: {
      type: "object",
      properties: {
        seconds: { type: "number", minimum: 0, description: "Simulation seconds to step." },
        seed: { type: "number", description: "Seed for a fresh session when no state is loaded." },
        file: {
          type: "string",
          description:
            "Optional SerializedVillage JSON path. Also loads/writes `${file}.sim.json`.",
        },
      },
      required: ["seconds"],
      additionalProperties: false,
    },
  },
  {
    name: "village_reset",
    description:
      "Reset the local /village sandbox to a fresh seeded island.",
    inputSchema: {
      type: "object",
      properties: {
        seed: { type: "number", description: "Optional seed (default 1337)." },
        file: {
          type: "string",
          description:
            "Optional SerializedVillage JSON state path to write after reset.",
        },
      },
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
];

function resolveFile(file: unknown): string | null {
  return typeof file === "string" && file.trim()
    ? path.resolve(repoRoot, file)
    : null;
}

function persistSession(filePath: string | null): void {
  if (!filePath) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, session.serialize() + "\n");
  fs.writeFileSync(
    villageSimSidecarPath(filePath),
    JSON.stringify(session.captureSimSidecar(), null, 2) + "\n"
  );
}

function loadSessionFromFile(filePath: string): string | null {
  if (!fs.existsSync(filePath)) {
    session = createVillageSession();
    sessionFile = filePath;
    return null;
  }
  const state = deserializeVillageState(fs.readFileSync(filePath, "utf8"));
  if (!state) return `invalid SerializedVillage JSON in ${filePath}`;
  session = createVillageSession({ worldState: state, simSeed: state.seed });
  const sidecarPath = villageSimSidecarPath(filePath);
  if (fs.existsSync(sidecarPath)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(sidecarPath, "utf8"));
    } catch (error) {
      return `could not parse ${sidecarPath}: ${error instanceof Error ? error.message : String(error)}`;
    }
    const sidecar = parseVillageSimSidecar(parsed);
    if (!sidecar) return `invalid WorldSim sidecar JSON in ${sidecarPath}`;
    if (!session.restoreSimSidecar(sidecar)) {
      return `could not restore WorldSim sidecar ${sidecarPath}`;
    }
  }
  sessionFile = filePath;
  return null;
}

function ensureSession(args: Record<string, unknown>, resetIfSeed: boolean): string | null {
  const filePath = resolveFile(args.file);
  if (filePath && filePath !== sessionFile) {
    const error = loadSessionFromFile(filePath);
    if (error) return error;
  }
  if (resetIfSeed && typeof args.seed === "number" && Number.isFinite(args.seed)) {
    session = createVillageSession({ seed: Math.floor(args.seed) });
    sessionFile = filePath;
  } else if (
    !filePath &&
    typeof args.seed === "number" &&
    Number.isFinite(args.seed) &&
    session.inspect().sim.elapsedSeconds === 0 &&
    session.getSeed() !== Math.floor(args.seed)
  ) {
    session = createVillageSession({ seed: Math.floor(args.seed) });
  }
  return null;
}

function handleToolCall(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "studio_list":
      return textResult({
        assets: STUDIO_ASSET_METADATA.map((entry) => ({ ...entry })),
        manifest: VILLAGE_MANIFEST_PATH,
      });
    case "village_inspect": {
      const error = ensureSession(args, false);
      if (error) return textResult(error, true);
      if (
        !resolveFile(args.file) &&
        typeof args.seed === "number" &&
        Number.isFinite(args.seed) &&
        session.inspect().sim.tick === 0
      ) {
        session = createVillageSession({ seed: Math.floor(args.seed) });
      }
      return textResult(session.inspect());
    }
    case "village_step": {
      if (typeof args.seconds !== "number" || !Number.isFinite(args.seconds)) {
        return textResult("village_step requires numeric `seconds`", true);
      }
      const error = ensureSession(args, false);
      if (error) return textResult(error, true);
      session.stepSim(args.seconds);
      persistSession(resolveFile(args.file) ?? sessionFile);
      return textResult(session.inspect());
    }
    case "village_reset": {
      const seed =
        typeof args.seed === "number" && Number.isFinite(args.seed)
          ? Math.floor(args.seed)
          : undefined;
      session = createVillageSession({ seed });
      sessionFile = resolveFile(args.file);
      persistSession(sessionFile);
      return textResult(session.inspect());
    }
    case "village_apply": {
      const actions = parseVillageSessionActions(args.actions);
      if (!actions) {
        return textResult("village_apply requires a valid `actions` array", true);
      }
      const error = ensureSession(args, true);
      if (error) return textResult(error, true);
      const result = session.applyActions(actions);
      const filePath = resolveFile(args.file) ?? sessionFile;
      persistSession(filePath);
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

function handleMessage(message: unknown) {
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
          "Local Blocks /village sandbox MCP (24x24, no shared rooms). Use village_inspect to read the world + WorldSim, village_apply to mutate with action JSON, village_step to advance the sim, village_reset to reseed, and studio_list to list Hero Studio assets. Same logic as `npm run village`.",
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
      const toolResult = handleToolCall(name, args);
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

function dispatchRaw(raw: string): void {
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
  const response = handleMessage(message);
  if (response) writeMessage(response);
}

let buffer = Buffer.alloc(0);

function consumeBuffer(): void {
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
      dispatchRaw(body);
      continue;
    }

    const newline = buffer.indexOf("\n");
    if (newline === -1) return;
    framing = "newline";
    const line = buffer.slice(0, newline).toString("utf8");
    buffer = buffer.slice(newline + 1);
    dispatchRaw(line);
  }
}

process.stdin.on("data", (chunk: Buffer | string) => {
  buffer = Buffer.concat([
    buffer,
    typeof chunk === "string" ? Buffer.from(chunk) : chunk,
  ]);
  consumeBuffer();
});
process.stdin.on("end", () => {
  consumeBuffer();
});

#!/usr/bin/env node
/**
 * Blocks stack diagnostic CLI for agents and developers.
 *
 * Usage:
 *   npm run doctor                         # Diagnose local dev (localhost:3000 + localhost:4444)
 *   npm run doctor -- --prod               # Diagnose production (Vercel + Cloudflare Worker)
 *   npm run doctor -- --prod --model <id>  # Also compare Postgres vs Durable Object state for a model
 *   npm run doctor -- --skip-sync          # Skip live two-client WebSocket sync test
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(name);
const getArg = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
};

const isProd = hasFlag("--prod");
const skipSync = hasFlag("--skip-sync");
const modelId = getArg("--model");

const webUrl = (
  getArg("--web-url") ||
  (isProd ? "https://block-art.vercel.app" : "http://localhost:3000")
).replace(/\/$/, "");

const wsUrl = (
  getArg("--ws-url") ||
  (isProd
    ? "wss://blocks-ws-server.arraworld.workers.dev"
    : "ws://localhost:4444")
).replace(/\/$/, "");

const wsHttpUrl = wsUrl.replace(/^wss:/, "https:").replace(/^ws:/, "http:");

let failures = 0;
const pass = (label, detail = "") =>
  console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ""}`);
const warn = (label, detail = "") =>
  console.log(`  [WARN] ${label}${detail ? ` — ${detail}` : ""}`);
const fail = (label, detail = "") => {
  failures += 1;
  console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
};

function checkLocalEnvFiles() {
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf8");
    for (const line of content.split("\n")) {
      const match = line.match(
        /^(DATABASE_URL|DATABASE_URL_UNPOOLED|NEXT_PUBLIC_WS_SERVER)=(.*)$/
      );
      if (!match) continue;
      const [, key, rawVal] = match;
      const val = rawVal.replace(/^"|"$/g, "");
      if (val.includes("onrender.com") || val.includes("render.com")) {
        warn(
          `${filename} ${key}`,
          `points to legacy Render host (${new URL(val).host})`
        );
      }
    }
  }
}

async function checkWebHealth() {
  try {
    const res = await fetch(`${webUrl}/api/health`);
    const body = await res.json().catch(() => null);
    if (res.ok && body?.ok) {
      pass(
        "Web /api/health",
        `db=${body.db?.host ?? "ok"} (${body.db?.source ?? "?"}), ws=${
          body.wsServerHost ?? "unset"
        }, syncApi=${body.syncApiConfigured ? "configured" : "MISSING"}`
      );
      if (!body.syncApiConfigured) {
        fail("Web SYNC_API_SECRET", "not configured; snapshot flushes will fail");
      }
      if (body.wsServerHost && body.wsServerHost.includes("render.com")) {
        fail("Web NEXT_PUBLIC_WS_SERVER", `points to legacy Render host: ${body.wsServerHost}`);
      }
    } else if (res.status === 404) {
      warn("Web /api/health", "HTTP 404 (endpoint not deployed yet)");
    } else {
      fail("Web /api/health", `HTTP ${res.status} ${JSON.stringify(body)}`);
    }
  } catch (err) {
    fail("Web /api/health", err instanceof Error ? err.message : String(err));
  }
}

async function checkVillagePage() {
  if (isProd) {
    warn("Web /village", "skipped on --prod");
    return;
  }
  try {
    const res = await fetch(`${webUrl}/village`);
    if (res.ok) {
      pass("Web /village", `HTTP ${res.status}`);
    } else {
      fail("Web /village", `HTTP ${res.status}`);
    }
  } catch (err) {
    warn(
      "Web /village",
      `web server not reachable (${err instanceof Error ? err.message : String(err)})`
    );
  }
}

async function checkWsHealth() {
  try {
    const res = await fetch(`${wsHttpUrl}/health`);
    const body = await res.json().catch(() => null);
    if (res.ok && body?.status === "ok") {
      pass("WS /health", wsHttpUrl);
    } else {
      fail("WS /health", `HTTP ${res.status} ${JSON.stringify(body)}`);
    }
  } catch (err) {
    fail("WS /health", err instanceof Error ? err.message : String(err));
  }
}

function loadCoreAndYjs() {
  const corePath = path.resolve(process.cwd(), "packages/core/dist/index.js");
  if (!fs.existsSync(corePath)) {
    throw new Error(
      "packages/core/dist/index.js not built. Run `npm run build` or `npm --workspace=@blocks/core run build` first."
    );
  }
  const core = require(corePath);
  const Y = require("yjs");
  const { WebsocketProvider } = require("y-websocket");
  const syncProtocol = require("y-protocols/sync");
  const encoding = require("lib0/encoding");
  const decoding = require("lib0/decoding");
  return { core, Y, WebsocketProvider, syncProtocol, encoding, decoding };
}

async function checkTwoClientSync() {
  const { core, WebsocketProvider } = loadCoreAndYjs();
  const room = `doctor-sync-${Date.now()}`;
  const initial = core.createEmptyEncodedDocument();
  const doc1 = core.decodeYDoc(initial);
  const doc2 = core.decodeYDoc(initial);

  const p1 = new WebsocketProvider(wsUrl, room, doc1, {
    WebSocketPolyfill: globalThis.WebSocket,
  });
  const p2 = new WebsocketProvider(wsUrl, room, doc2, {
    WebSocketPolyfill: globalThis.WebSocket,
  });

  try {
    await Promise.race([
      Promise.all([
        new Promise((r) => p1.once("sync", r)),
        new Promise((r) => p2.once("sync", r)),
      ]),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error("Timed out waiting for WS sync")), 6000)
      ),
    ]);

    core.applyCommandToYDoc(doc1, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#3b82f6",
      layer: "layer_1",
    });

    await new Promise((r) => setTimeout(r, 700));
    const p1Count = Object.keys(core.readSceneStateFromYDoc(doc1).parts).length;
    const p2Count = Object.keys(core.readSceneStateFromYDoc(doc2).parts).length;
    if (p1Count === 1 && p2Count === 1) {
      pass("Live two-client Yjs sync", `room=${room}, parts synced 1 -> 1`);
    } else {
      fail("Live two-client Yjs sync", `doc1=${p1Count} parts, doc2=${p2Count} parts`);
    }

    // Check /status endpoint on the throwaway room
    const statusRes = await fetch(`${wsHttpUrl}/${encodeURIComponent(room)}/status`);
    if (statusRes.ok) {
      const statusJson = await statusRes.json();
      pass(
        "WS /:room/status",
        `sockets=${statusJson.connectedSockets}, dirty=${statusJson.dirty}, bytes=${statusJson.byteLength}`
      );
    } else if (statusRes.status === 404 || statusRes.status === 426) {
      warn("WS /:room/status", `HTTP ${statusRes.status} (endpoint not deployed yet)`);
    } else {
      fail("WS /:room/status", `HTTP ${statusRes.status}`);
    }
  } catch (err) {
    fail("Live two-client Yjs sync", err instanceof Error ? err.message : String(err));
  } finally {
    p1.destroy();
    p2.destroy();
    doc1.destroy();
    doc2.destroy();
  }
}

async function checkModel(id) {
  const { core, Y, syncProtocol, encoding, decoding } = loadCoreAndYjs();

  let pgCubes = null;
  try {
    const input = encodeURIComponent(JSON.stringify({ "0": { json: { id } } }));
    const res = await fetch(`${webUrl}/api/trpc/model.get?batch=1&input=${input}`);
    const json = await res.json();
    const model = json?.[0]?.result?.data?.json;
    if (!model) {
      fail(`Model ${id} (Postgres)`, "not found");
    } else {
      const state = core.decodeSceneState(model.data);
      pgCubes = Object.keys(state.parts).length;
      pass(
        `Model ${id} (Postgres)`,
        `parts=${pgCubes}, assemblies=${Object.keys(state.assemblies).length}, layers=${Object.keys(state.layers).length}, payload=${model.data.length}B, updatedAt=${model.updatedAt}`
      );
    }
  } catch (err) {
    fail(`Model ${id} (Postgres)`, err instanceof Error ? err.message : String(err));
  }

  try {
    const statusRes = await fetch(`${wsHttpUrl}/${encodeURIComponent(id)}/status`);
    if (statusRes.ok) {
      const s = await statusRes.json();
      pass(
        `Model ${id} (DO /status)`,
        `sockets=${s.connectedSockets}, dirty=${s.dirty}, bytes=${s.byteLength}, lastFlush=${s.lastFlushStatus ?? "none"}@${s.lastFlushAt ?? "never"}`
      );
    }
  } catch {
    // Non-fatal if /status isn't deployed yet
  }

  // Read-only SyncStep1 to inspect Durable Object state without mutating it
  try {
    const doc = new Y.Doc();
    const ws = new WebSocket(`${wsUrl}/${encodeURIComponent(id)}`);
    ws.binaryType = "arraybuffer";
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out reading DO state"));
      }, 5000);
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("WebSocket error"));
      };
      ws.onopen = () => {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, 0);
        syncProtocol.writeSyncStep1(enc, doc);
        ws.send(encoding.toUint8Array(enc));
      };
      ws.onmessage = (event) => {
        const dec = decoding.createDecoder(new Uint8Array(event.data));
        const msgType = decoding.readVarUint(dec);
        if (msgType === 0) {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, 0);
          const syncType = syncProtocol.readSyncMessage(dec, enc, doc, "remote");
          if (syncType === 1) {
            clearTimeout(timer);
            ws.close();
            resolve();
          }
        }
      };
    });

    const doState = core.readSceneStateFromYDoc(doc);
    const doParts = Object.keys(doState.parts).length;
    if (pgCubes !== null && pgCubes !== doParts) {
      warn(
        `Model ${id} (DO vs Postgres)`,
        `DO has ${doParts} parts, Postgres has ${pgCubes} parts (flush may be pending)`
      );
    } else {
      pass(`Model ${id} (DO state)`, `parts=${doParts} (matches Postgres)`);
    }
    doc.destroy();
  } catch (err) {
    fail(`Model ${id} (DO state)`, err instanceof Error ? err.message : String(err));
  }
}

console.log(`Blocks Doctor (${isProd ? "PRODUCTION" : "LOCAL"})`);
console.log(`  web: ${webUrl}`);
console.log(`  ws:  ${wsUrl}\n`);

if (!isProd) {
  checkLocalEnvFiles();
}

await checkWebHealth();
await checkVillagePage();
await checkWsHealth();
if (!skipSync) {
  await checkTwoClientSync();
}
if (modelId) {
  await checkModel(modelId);
}

console.log("");
if (failures > 0) {
  console.error(`Doctor finished with ${failures} failure(s).`);
  process.exit(1);
}
console.log("All checks passed.");
process.exit(0);

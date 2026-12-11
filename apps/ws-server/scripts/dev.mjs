#!/usr/bin/env node
/**
 * Local dev launcher for apps/ws-server.
 *
 * Reads root `.env.local` and `.env` (same single source of truth as apps/web
 * and packages/database) and passes WEB_APP_URL + SYNC_API_SECRET to `wrangler dev`
 * so local Durable Objects flush snapshots to the local Next.js server instead
 * of wrangler.toml's production WEB_APP_URL.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../..");

function loadEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

// Precedence: shell env > root .env.local > root .env
const mergedEnv = {
  ...loadEnvFile(path.join(rootDir, ".env")),
  ...loadEnvFile(path.join(rootDir, ".env.local")),
  ...process.env,
};

const webPort = mergedEnv.PORT || "3000";
const webAppUrl = mergedEnv.WEB_APP_URL || `http://localhost:${webPort}`;
const syncApiSecret = mergedEnv.SYNC_API_SECRET || "dev-sync-secret";
const mcpApiToken = mergedEnv.MCP_API_TOKEN;

const wranglerVars = [
  "--var",
  `WEB_APP_URL:${webAppUrl}`,
  "--var",
  `SYNC_API_SECRET:${syncApiSecret}`,
];
if (mcpApiToken) {
  wranglerVars.push("--var", `MCP_API_TOKEN:${mcpApiToken}`);
}

const extraArgs = process.argv.slice(2);
const wranglerBin = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawn(
  wranglerBin,
  ["wrangler", "dev", ...wranglerVars, ...extraArgs],
  {
    cwd: path.resolve(__dirname, ".."),
    stdio: "inherit",
    env: process.env,
  }
);

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});

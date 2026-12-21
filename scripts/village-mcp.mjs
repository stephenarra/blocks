#!/usr/bin/env node
/**
 * Launcher for the local `/village` stdio MCP server.
 *
 * Run: node scripts/village-mcp.mjs
 * Register in .cursor/mcp.json (or any stdio MCP client).
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsxCli = path.join(repoRoot, "node_modules/tsx/dist/cli.mjs");
const tsconfigPath = path.join(repoRoot, "tsconfig.village.json");
const server = path.join(repoRoot, "scripts/village-mcp.ts");

const child = spawn(
  process.execPath,
  [tsxCli, "--tsconfig", tsconfigPath, server],
  {
    cwd: repoRoot,
    stdio: "inherit",
    env: process.env,
  }
);

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

child.on("error", (error) => {
  console.error(`village-mcp: failed to start — ${error.message}`);
  process.exit(1);
});

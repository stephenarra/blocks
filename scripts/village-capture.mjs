#!/usr/bin/env node
/**
 * Optional Hero Studio capture helper for the local `/village` dev server.
 *
 * - If localhost:3000 is not running, exits 0 with a skip message.
 * - If Playwright is not installed, exits 0 with a skip message.
 * - Otherwise writes screenshots into .village-proof/.
 *
 * This script is intentionally NOT part of the hermetic `npm run check` loop.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const getArg = (name) => {
  const index = args.indexOf(name);
  return index !== -1 && index + 1 < args.length ? args[index + 1] : null;
};
const baseUrl = (getArg("--base-url") || "http://localhost:3000").replace(/\/$/, "");
const outDir = path.resolve(repoRoot, getArg("--out") || ".village-proof");

async function isServerReachable() {
  try {
    const res = await fetch(`${baseUrl}/village`, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

const reachable = await isServerReachable();
if (!reachable) {
  console.log(
    `village-capture: skipped — dev server not reachable at ${baseUrl} (start it with \`npm run dev\`)`
  );
  process.exit(0);
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.log(
    "village-capture: skipped — Playwright is not installed in this workspace"
  );
  process.exit(0);
}

fs.mkdirSync(outDir, { recursive: true });

const shots = [
  { name: "studio-cottage.png", query: "?studio=cottage" },
  {
    name: "studio-cottage-dusk-burning.png",
    query: "?studio=cottage&dusk=1&state=burning",
  },
];

let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  for (const shot of shots) {
    const url = `${baseUrl}/village${shot.query}`;
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForSelector("canvas", { timeout: 15000 });
    // Let the first studio frames + watercolor composer settle.
    await page.waitForTimeout(1200);
    const outPath = path.join(outDir, shot.name);
    await page.screenshot({ path: outPath });
    console.log(`village-capture: wrote ${path.relative(repoRoot, outPath)}`);
  }
} catch (error) {
  console.error(
    `village-capture: failed — ${error instanceof Error ? error.message : String(error)}`
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
}

#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CANONICAL_SIM_SCENARIOS,
  formatSimBenchmarkTable,
  runSimBenchmarkSuite,
} from "../dist/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const baselinePath = path.resolve(
  __dirname,
  "../src/village/__tests__/sim-baseline.json"
);
const update = process.argv.includes("--update");

const t0 = performance.now();
const summaries = runSimBenchmarkSuite(CANONICAL_SIM_SCENARIOS);
const elapsedMs = (performance.now() - t0).toFixed(1);

let baseline = null;
if (!update && fs.existsSync(baselinePath)) {
  try {
    baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  } catch {
    baseline = null;
  }
}

console.log(
  `\nWorldSim Benchmark (${summaries.length} canonical scenarios, ${elapsedMs}ms)\n`
);
console.log(formatSimBenchmarkTable(summaries, baseline));
console.log("");

if (update) {
  const nextBaseline = {
    generatedAt: new Date().toISOString(),
    scenarios: Object.fromEntries(summaries.map((s) => [s.scenarioId, s])),
  };
  fs.writeFileSync(baselinePath, JSON.stringify(nextBaseline, null, 2) + "\n");
  console.log(`Updated baseline: ${baselinePath}`);
} else if (!baseline) {
  console.log(
    `No baseline found at ${baselinePath}. Run with --update to save one.`
  );
}

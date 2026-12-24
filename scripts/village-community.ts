import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import {
  VILLAGE_LAYOUT_IDS,
  isVillageLayoutId,
} from "../apps/web/src/village-engine/layouts";
import {
  VILLAGE_COMMUNITY_DEFAULT_DURATION_SECONDS,
  VILLAGE_COMMUNITY_DEFAULT_MID_RUN_SECONDS,
  VILLAGE_COMMUNITY_DEFAULT_SAMPLE_SECONDS,
  formatVillageCommunityReport,
  runVillageCommunityExperiment,
} from "../apps/web/src/village-engine/communityExperiment";

const { values } = parseArgs({
  options: {
    seed: { type: "string", default: "42" },
    layout: { type: "string", default: "all" },
    duration: { type: "string", default: String(VILLAGE_COMMUNITY_DEFAULT_DURATION_SECONDS) },
    "mid-run": { type: "string", default: String(VILLAGE_COMMUNITY_DEFAULT_MID_RUN_SECONDS) },
    sample: { type: "string", default: String(VILLAGE_COMMUNITY_DEFAULT_SAMPLE_SECONDS) },
    out: { type: "string" },
    events: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

function usage(): string {
  return [
    "Usage: npm run village:community -- [options]",
    "",
    "Options:",
    "  --seed N          deterministic seed (default 42)",
    `  --layout ID       ${VILLAGE_LAYOUT_IDS.join(" | ")} | all (default all)`,
    "  --duration N      simulation seconds at 1x fixed 0.02s step (default 120)",
    "  --mid-run N       public-equivalent bridge damage time (default 60)",
    "  --sample N        reporting/sample metadata seconds (default 0.5)",
    "  --events          include the full collected event trace in JSON",
    "  --out PATH        also write the full JSON report to PATH",
    "  --json            print the full JSON report instead of text",
    "  --help            show this help",
  ].join("\n");
}

if (values.help) {
  console.log(usage());
  process.exit(0);
}

const rawSeed = Number(values.seed);
const rawDuration = Number(values.duration);
const rawMidRun = Number(values["mid-run"]);
const rawSample = Number(values.sample);
if (!Number.isFinite(rawSeed) || rawSeed < 0) {
  throw new Error(`Expected --seed to be a non-negative number, got "${values.seed}"`);
}
if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
  throw new Error(`Expected --duration to be positive, got "${values.duration}"`);
}
if (!Number.isFinite(rawMidRun) || rawMidRun <= 0) {
  throw new Error(`Expected --mid-run to be positive, got "${values["mid-run"]}"`);
}
if (!Number.isFinite(rawSample) || rawSample <= 0) {
  throw new Error(`Expected --sample to be positive, got "${values.sample}"`);
}
if (
  values.layout !== "all" &&
  !isVillageLayoutId(values.layout)
) {
  throw new Error(
    `Expected --layout to be ${VILLAGE_LAYOUT_IDS.join(", ")} or all, got "${values.layout}"`
  );
}
const layouts =
  values.layout === "all"
    ? [...VILLAGE_LAYOUT_IDS]
    : [values.layout];

const result = runVillageCommunityExperiment({
  seed: rawSeed,
  layouts,
  durationSeconds: rawDuration,
  midRunSeconds: rawMidRun,
  sampleSeconds: rawSample,
  includeEvents: values.events,
});

const json = JSON.stringify(result, null, 2);
if (values.out) {
  const resolved = path.resolve(process.cwd(), values.out);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${json}\n`);
}
console.log(values.json ? json : formatVillageCommunityReport(result));

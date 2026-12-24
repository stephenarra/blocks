import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";

import { parseVillagePlaytestCliFlags } from "./village-playtest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

test("parseVillagePlaytestCliFlags validates goals", () => {
  const ok = parseVillagePlaytestCliFlags({ goal: "all", seconds: "30" });
  assert.ok(!("error" in ok));
  const legibility = parseVillagePlaytestCliFlags({ goal: "legibility" });
  assert.ok(!("error" in legibility));
  const bad = parseVillagePlaytestCliFlags({ goal: "delivery" });
  assert.ok("error" in bad);
});

test("village CLI playtest --json exits non-zero when a goal fails", () => {
  const run = spawnSync(
    "npx",
    [
      "tsx",
      "--tsconfig",
      "tsconfig.village.json",
      "scripts/village-cli.ts",
      "playtest",
      "--goal",
      "ecosystem-projects",
      "--seconds",
      "0",
      "--json",
      "--out",
      ".village-proof/playtests-fail-exit",
    ],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
    }
  );
  assert.notEqual(run.status, 0);
  assert.match(run.stdout, /"ok": false/);
});

test("village CLI rejects unknown playtest goal", () => {
  const run = spawnSync(
    "npx",
    [
      "tsx",
      "--tsconfig",
      "tsconfig.village.json",
      "scripts/village-cli.ts",
      "playtest",
      "--goal",
      "one-resident-moving",
      "--seconds",
      "1",
    ],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
    }
  );
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /unknown playtest goal/i);
});
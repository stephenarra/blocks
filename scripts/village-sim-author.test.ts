import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";

function brief(...args: string[]) {
  return spawnSync(
    process.execPath,
    [
      "node_modules/tsx/dist/cli.mjs",
      "--tsconfig",
      "tsconfig.village.json",
      "scripts/village-sim-author.ts",
      ...args,
      "--json",
    ],
    { encoding: "utf8" }
  );
}

for (const [kind, id] of [
  ["environment", "drought"],
  ["technology", "waterwheel"],
  ["rule", "rationing"],
  ["social", "reciprocity"],
  ["social", "shared-meals"],
] as const) {
  test(`${kind} ${id} produces a complete, grounded authoring brief`, () => {
    const result = brief(kind, id);
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(result.stdout);
    assert.equal(plan.kind, kind);
    assert.equal(plan.id, id);
    for (const beat of ["cause", "response", "consequence", "recovery"]) {
      assert.ok(plan.beats[beat].trim().length > 0);
    }
    for (const list of [plan.steps, plan.files, plan.checks]) {
      assert.ok(Array.isArray(list) && list.length > 0);
      for (const item of list)
        assert.ok(typeof item === "string" && item.trim());
    }
    for (const path of plan.files) assert.ok(existsSync(path), path);
    const checks = plan.checks.join(" ");
    assert.match(checks, /npm run village -- inspect/);
    assert.match(checks, /village:trace/);
    assert.match(checks, /village:ecosystem/);
    assert.equal(brief(kind, id).stdout, result.stdout);
  });
}

test("rejects malformed requests", () => {
  for (const args of [
    ["unknown", "drought"],
    ["rule", "../escape"],
    ["social"],
  ]) {
    assert.notEqual(brief(...args).status, 0);
  }
});

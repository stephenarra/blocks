import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";

import {
  applyVillageScreenshotSave,
  assembleVillageScreenshotMcpContent,
  buildVillageScreenshotPath,
  captureVillageScreenshots,
  parseVillageScreenshotFlags,
  parseVillageScreenshotMcpArgs,
  parseVillageScreenshotViews,
  type VillageScreenshotResult,
} from "./village-screenshot";
import type { VillageSaveV2 } from "../apps/web/src/village-engine/save";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

test("parseVillageScreenshotViews defaults and validates", () => {
  assert.deepEqual(parseVillageScreenshotViews(null), ["gameplay", "overview"]);
  assert.deepEqual(parseVillageScreenshotViews("overview"), ["overview"]);
  const bad = parseVillageScreenshotViews("studio");
  assert.ok("error" in bad);
});

test("parseVillageScreenshotFlags maps CLI flags", () => {
  const parsed = parseVillageScreenshotFlags(
    {
      views: "gameplay",
      seed: "99",
      layout: "cliffside-harbor",
      ecosystem: "0",
      landscape: "1",
      width: "390",
      height: "844",
      out: ".village-proof/test-shots",
    },
    REPO_ROOT
  );
  assert.ok(!("error" in parsed));
  if ("error" in parsed) return;
  assert.equal(parsed.views.join(","), "gameplay");
  assert.equal(parsed.seed, 99);
  assert.equal(parsed.layout, "cliffside-harbor");
  assert.equal(parsed.ecosystem, false);
  assert.equal(parsed.landscape, true);
  assert.equal(parsed.width, 390);
  assert.equal(parsed.height, 844);
  assert.equal(
    parsed.outDir,
    path.join(REPO_ROOT, ".village-proof/test-shots")
  );
});

test("parseVillageScreenshotMcpArgs accepts snake-friendly keys", () => {
  const parsed = parseVillageScreenshotMcpArgs(
    {
      views: "overview",
      seed: 42,
      layout: "cliffside-harbor",
      ecosystem: true,
      baseUrl: "http://127.0.0.1:3000",
    },
    REPO_ROOT
  );
  assert.ok(!("error" in parsed));
  if ("error" in parsed) return;
  assert.deepEqual(parsed.views, ["overview"]);
  assert.equal(parsed.baseUrl, "http://127.0.0.1:3000");
});

test("buildVillageScreenshotPath encodes layout and seed", () => {
  const url = buildVillageScreenshotPath({
    repoRoot: REPO_ROOT,
    baseUrl: "http://localhost:3000",
    seed: 99,
    layout: "cliffside-harbor",
    ecosystem: false,
    landscape: true,
    emergent: false,
  });
  assert.doesNotMatch(url, /layout=/);
  assert.match(url, /seed=99/);
  assert.doesNotMatch(url, /ecosystem=1/);
});

test("assembleVillageScreenshotMcpContent includes text and image blocks", () => {
  const result: VillageScreenshotResult = {
    generatedAt: "2026-01-01T00:00:00.000Z",
    url: "http://localhost:3000/village",
    viewport: { width: 1280, height: 800 },
    outDir: "/tmp/out",
    captures: [
      {
        view: "gameplay",
        file: "/tmp/out/gameplay.png",
        relativeFile: "out/gameplay.png",
        bytes: 4,
        hudHidden: true,
        hudHiddenVerified: true,
        inspect: {
          seed: 42,
          layout: "cliffside-harbor",
          preset: "cliffside-harbor",
          simTime: 1.2,
          simSpeed: 0,
          cameraFocus: "gameplay",
        },
      },
    ],
  };
  const payload = assembleVillageScreenshotMcpContent(
    result,
    () => "ZmFrZQ=="
  );
  assert.equal(payload.content[0]?.type, "text");
  assert.match(payload.content[0]?.text ?? "", /gameplay: \/tmp\/out\/gameplay.png/);
  assert.equal(payload.content[1]?.type, "image");
  if (payload.content[1]?.type === "image") {
    assert.equal(payload.content[1].mimeType, "image/png");
    assert.equal(payload.content[1].data, "ZmFrZQ==");
  }
});

test("captureVillageScreenshots fails when dev server is unreachable", async () => {
  const parsed = parseVillageScreenshotFlags({ views: "gameplay" }, REPO_ROOT);
  assert.ok(!("error" in parsed));
  if ("error" in parsed) return;
  await assert.rejects(
    () =>
      captureVillageScreenshots(parsed, {
        isServerReachable: async () => false,
        launchBrowser: async () => ({
          newPage: async () => {
            throw new Error("browser should not launch");
          },
          close: async () => {},
        }),
      }),
    /dev server not reachable/
  );
});

test("applyVillageScreenshotSave resumes seed and layout from a v2 save", () => {
  const parsed = parseVillageScreenshotFlags({ views: "gameplay" }, REPO_ROOT);
  assert.ok(!("error" in parsed));
  if ("error" in parsed) return;
  const save = {
    v: 2,
    seed: 99,
    layout: "cliffside-harbor",
    tick: 12,
    pendingSeconds: 0,
    edits: [],
    place: { v: 1, seed: 99, preset: "cliffside-harbor" },
    ecosystem: true,
  } as unknown as VillageSaveV2;
  const applied = applyVillageScreenshotSave(parsed, save, {});
  assert.ok(!("error" in applied));
  if ("error" in applied) return;
  assert.equal(applied.seed, 99);
  assert.equal(applied.layout, "cliffside-harbor");
  assert.equal(applied.storageKey, "blocks.village.v2");
  assert.match(applied.saveJson ?? "", /"seed":99/);
});

test("parseVillageScreenshotFlags rejects a missing --file", () => {
  const parsed = parseVillageScreenshotFlags(
    { file: ".village-proof/missing-save.json" },
    REPO_ROOT
  );
  assert.ok("error" in parsed);
});

test("village CLI screenshot rejects unknown views without browser", () => {
  const result = spawnSync(
    process.execPath,
    [
      "node_modules/tsx/dist/cli.mjs",
      "--tsconfig",
      "tsconfig.village.json",
      "scripts/village-cli.ts",
      "screenshot",
      "--views",
      "studio",
    ],
    { cwd: REPO_ROOT, encoding: "utf8" }
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unknown view/);
});
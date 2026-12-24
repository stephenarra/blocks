#!/usr/bin/env node
/**
 * Live integrated village visual proof at normal 1× playback.
 *
 * Target: the live `/village?seed=42` village settlement (fresh deterministic
 * cliffside-harbor world created by the village runtime; plain `/village` opens the live village and nothing is injected into the world or
 * simulation).
 *
 * Evidence:
 * - Opens isolated browser contexts with the isolated village save cleared
 *   and legacy village keys seeded with non-world sentinel strings (to prove the
 *   fresh runtime neither reads nor overwrites legacy saves). No fixture place
 *   or simulation state is injected; the fixture file is only compared against
 *   the live fresh world for baseline parity.
 * - Hides the HUD via CSS for canvas-only captures, starts the real 1× clock,
 *   tracks an actual resident doing ordinary garden work, then performs a real
 *   public Build-tool right-click damage (not Shift+right-click demolition) on
 *   the primary crossing cell.
 * - Tracks an actual resident assigned to the retained repair site: decision,
 *   travel to pickup materials, travel to the crossing, timed 6s repair work
 *   consuming 1 materials, and `bridge_repaired` opening the crossing. Counts
 *   decisions, travel, work and delivery separately and preserves causal chains.
 * - Waits for ordinary garden/fishing work and delivery to resume after repair,
 *   then performs a public Cottage-tool placement edit on an unoccupied
 *   non-crossing cell while briefly paused for an exact state comparison,
 *   intentionally reloads the page against the isolated save, verifies
 *   crossing/repair/typed placement/edit state equality and continued
 *   work/delivery after reload.
 * - Runs a separate fresh same-seed/same-layout no-edit control (HUD-hidden
 *   1×) and a separate fresh Shift+right-click demolition branch proving the
 *   crossing repair site and edge are permanently removed with no
 *   repair/material use, reachable-side work continues, and reload preserves
 *   demolition.
 * - Derives layout-dependent cells (store, crossing, unrelated edit cell)
 *   from live inspection so another layout can be proven with `--fixture` and
 *   `--url-path` once its layout contract is available.
 * - Reports separate metric families with no composite score: subject
 *   visibility/continuity/action-and-consequence framing, emergent adaptation
 *   from actual route/work/delivery events (excluding idle trace churn), and
 *   durable macro differences in matched early/late windows. Human
 *   comprehension stays `unknown` unless viewers are recorded separately; the
 *   report carries the short unlabeled clip protocol.
 * - Strict by default. `--allow-skip` only skips unavailable server/Playwright.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  collectLiveEvidenceIdentities,
  summarizeLiveVisibility,
} from "../apps/web/src/village-engine/liveEvidence.ts";
import {
  LEGACY_PLACE_STORAGE_KEY,
  LEGACY_SIM_STORAGE_KEY,
  VILLAGE_PROOF_KIND,
  VILLAGE_PROOF_VERSION,
  VILLAGE_STORAGE_KEY,
  bridgeDiagnostics,
  buildCreditSnapshot,
  cellHeight,
  classifyCreditDeltas,
  diffCredit,
  formatVillageProofText,
  gridCellWorld,
  normalizeSample,
  placementAtCell,
  projectWorldToScreen,
  resolveBridgeCell,
  resolveBridgeSiteId,
  UNLABELED_CLIP_PROTOCOL,
  buildMatchedMacroWindows,
  collectSiteKinds,
  compareSiteShareGroups,
  createUnmeasuredViewerComprehension,
  differenceMetricValue,
  layoutFingerprintFromSample,
  round,
  selectRepairWorker,
  selectResumedWorker,
  selectStoreCell,
  selectTrackedVisibility,
  selectTrackedWorker,
  selectUnrelatedPlaceCells,
  villageStorageKeyForLayout,
  summarizeAdaptationEvents,
  summarizeEventSiteActivity,
  summarizeEventWindow,
  summarizeRepairTrace,
  summarizeVillageTrace,
  summarizeSubjectFraming,
  timelineRow,
  updateTrackedWorker,
  validateVillageProofReport,
  workerResponseFor,
  workerWorkingState,
} from "./village-proof-lib.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const args = process.argv.slice(2);
const getArg = (name) => {
  const index = args.indexOf(name);
  return index !== -1 && index + 1 < args.length ? args[index + 1] : null;
};
const hasFlag = (name) => args.includes(name);

const baseUrl = (
  getArg("--base-url") ||
  process.env.VILLAGE_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");
const outDir = path.resolve(
  repoRoot,
  getArg("--out") || ".village-proof/village-loop"
);
const fixtureArg =
  getArg("--fixture") || "fixtures/village/cliffside-harbor-seed-42.json";
const fixturePath = path.resolve(repoRoot, fixtureArg);
const fixtureSidecarPath = `${fixturePath}.sim.json`;
const seedArg = getArg("--seed");
const seed = seedArg !== null ? Number.parseInt(seedArg, 10) : null;
const urlPathArg = getArg("--url-path");
const rawTimeout = Number.parseInt(getArg("--timeout-ms") || "900000", 10);
const timeoutMs =
  Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 900000;
const rawAttempts = Number.parseInt(getArg("--attempts") || "1", 10);
const maxAttempts =
  Number.isFinite(rawAttempts) && rawAttempts > 0
    ? Math.min(3, rawAttempts)
    : 1;
const rawWidth = Number.parseInt(getArg("--width") || "1280", 10);
const rawHeight = Number.parseInt(getArg("--height") || "800", 10);
const width = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 1280;
const height = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : 800;
const prefix = getArg("--prefix") || "";
const allowSkip = hasFlag("--allow-skip");
const headed = hasFlag("--headed");
const noVideo = hasFlag("--no-video");
const skipControl = hasFlag("--no-control") || hasFlag("--skip-control");
const launchChannel =
  getArg("--channel") ||
  process.env.VILLAGE_VILLAGE_PROOF_CHANNEL ||
  null;
const useGpu =
  hasFlag("--gpu") ||
  process.env.VILLAGE_VILLAGE_PROOF_GPU === "1" ||
  Boolean(launchChannel);

const UNRELATED_CELL = Object.freeze({ x: 16, z: 6 });
const BRIDGE_TARGET_BY_LAYOUT = Object.freeze({
  "cliffside-harbor": Object.freeze({ x: 10, z: 15 }),
});
const LEGACY_PLACE_SENTINEL = "proof-legacy-place-sentinel";
const LEGACY_SIM_SENTINEL = "proof-legacy-sim-sentinel";
const videoTmpDir = path.join(outDir, "_video-tmp");
const filePath = (name) => path.join(outDir, `${prefix}${name}`);
const HUD_HIDDEN_CSS =
  "body *:not(canvas){visibility:hidden !important;} " +
  "canvas{visibility:visible !important;} " +
  "html,body{background:#f6eedb !important;}";
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function loadFixture() {
  if (!fs.existsSync(fixturePath)) {
    throw new Error(`fixture not found: ${path.relative(repoRoot, fixturePath)}`);
  }
  const raw = fs.readFileSync(fixturePath, "utf8");
  const parsed = JSON.parse(raw);
  if (parsed?.v !== 1 || !Number.isInteger(parsed?.seed)) {
    throw new Error(
      `fixture ${fixtureArg} must be a SerializedVillage v1 JSON object`
    );
  }
  if (fs.existsSync(fixtureSidecarPath)) {
    throw new Error(
      `${fixtureArg} unexpectedly has a sim sidecar; village proof fixtures start at t=0`
    );
  }
  const expectedHeights = {};
  for (const entry of parsed.heights ?? []) {
    if (Array.isArray(entry) && typeof entry[0] === "string") {
      expectedHeights[entry[0]] = entry[1];
    }
  }
  return {
    path: path.relative(repoRoot, fixturePath),
    seed: parsed.seed,
    preset: parsed.preset ?? "island",
    heights: Object.keys(expectedHeights).length,
    expectedHeights,
    expectedTreeCount: Array.isArray(parsed.trees) ? parsed.trees.length : 0,
    disclosure:
      "Fresh deterministic seed 42 cliffside-harbor world created by the live village runtime at /village?seed=42 . The SerializedVillage v1 fixture is not written into localStorage; it is only used as an expected baseline parity reference. Legacy village keys hold non-world sentinel strings to verify isolation; no residents, routes, cargo, repairs, edits or outcomes are injected.",
  };
}

function compareBaselineToFixture(sample, fixtureData) {
  const liveHeights = sample?.place?.heights ?? {};
  const liveEntries = Object.entries(liveHeights);
  const expectedEntries = Object.entries(fixtureData.expectedHeights);
  let heightsMatch =
    liveEntries.length === expectedEntries.length &&
    expectedEntries.every(
      ([key, value]) => Math.abs((liveHeights[key] ?? NaN) - value) < 1e-9
    );
  const liveTreeCount = sample?.place?.trees ?? null;
  const treesMatch = liveTreeCount === fixtureData.expectedTreeCount;
  const seedMatch = sample?.place?.seed === fixtureData.seed;
  const presetMatch = sample?.place?.preset === fixtureData.preset;
  return {
    ok: heightsMatch && treesMatch && seedMatch && presetMatch,
    seedMatch,
    presetMatch,
    heightsMatch,
    treesMatch,
    liveHeightsCount: liveEntries.length,
    expectedHeightsCount: expectedEntries.length,
    liveTreeCount,
    expectedTreeCount: fixtureData.expectedTreeCount,
  };
}

async function isServerReachable() {
  try {
    const res = await fetch(`${baseUrl}/village`, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

let fixture;
try {
  fixture = loadFixture();
} catch (error) {
  console.error(
    `village-proof: failed — ${
      error instanceof Error ? error.message : String(error)
    }`
  );
  process.exit(1);
}
if (seed !== null && seed !== fixture.seed) {
  console.error(
    `village-proof: failed — --seed ${seed} does not match fixture seed ${fixture.seed}`
  );
  process.exit(1);
}
const proofSeed = fixture.seed;
const layoutId = getArg("--layout") || fixture.preset;
const storageKey = villageStorageKeyForLayout(layoutId);
const targetBridgeCell = BRIDGE_TARGET_BY_LAYOUT[layoutId] ?? null;
const UNRELATED_CELL_BY_LAYOUT = Object.freeze({
  "cliffside-harbor": UNRELATED_CELL,
});
function parseCellOption(raw) {
  if (typeof raw !== "string") return null;
  const match = /^(-?\d+),(-?\d+)$/.exec(raw.trim());
  if (!match) return null;
  const x = Number(match[1]);
  const z = Number(match[2]);
  return Number.isInteger(x) && Number.isInteger(z) ? { x, z } : null;
}
const unrelatedCellOverride = parseCellOption(getArg("--unrelated-cell"));
const preferredUnrelatedCell =
  unrelatedCellOverride ??
  UNRELATED_CELL_BY_LAYOUT[layoutId] ??
  UNRELATED_CELL;
const urlPath =
  urlPathArg ||
  `/village?seed=${proofSeed}&layout=${encodeURIComponent(layoutId)}`;
const targetUrl = `${baseUrl}${urlPath}`;

if (!(await isServerReachable())) {
  const message = `dev server not reachable at ${baseUrl} (start it with \`npm run dev\`)`;
  if (allowSkip) {
    console.log(`village-proof: ${message} — skipped with --allow-skip`);
    process.exit(0);
  }
  console.error(
    `village-proof: failed — ${message}; pass --allow-skip to opt out explicitly`
  );
  process.exit(1);
}
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  const message = "Playwright is not installed in this workspace";
  if (allowSkip) {
    console.log(`village-proof: ${message} — skipped with --allow-skip`);
    process.exit(0);
  }
  console.error(
    `village-proof: failed — ${message}; pass --allow-skip to opt out explicitly`
  );
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------------------
// Public UI helpers
// ---------------------------------------------------------------------------

async function clickButton(page, label) {
  const result = await page.evaluate(async (targetLabel) => {
    const menuLabels = new Set([
      "Focus camera: Overview",
      "Hide HUD",
      "New game",
    ]);
    const matches = (button) =>
      button.getAttribute("aria-label") === targetLabel ||
      button.textContent?.trim() === targetLabel;
    if (menuLabels.has(targetLabel)) {
      const menuButton = Array.from(document.querySelectorAll("button")).find(
        (button) => button.getAttribute("aria-label") === "Village menu"
      );
      if (!menuButton) return { ok: false, reason: "missing-menu" };
      menuButton.click();
      let target = null;
      for (let attempt = 0; attempt < 25 && !target; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        target =
          Array.from(document.querySelectorAll("button")).find(matches) ?? null;
      }
      if (!target) return { ok: false, reason: "missing-menu-item" };
      target.click();
      return { ok: true, via: "menu" };
    }
    const toolCategories = {
      Clear: "Tools",
      Cottage: "Build",
      Garden: "Build",
      Store: "Build",
      Dock: "Build",
      Workshop: "Build",
      Bakery: "Build",
      Boathouse: "Build",
      Mill: "Build",
      Smokehouse: "Build",
      Kiln: "Build",
      Road: "Ground",
      Wall: "Ground",
      Crossing: "Ground",
      Meadow: "Nature",
      Hill: "Nature",
      Water: "Nature",
    };
    const findToolButton = () => {
      const toolbar = document.querySelector(
        '[role="toolbar"][aria-label="Village tools"]'
      );
      return toolbar
        ? Array.from(toolbar.querySelectorAll("button")).find(matches) ?? null
        : null;
    };
    const toolCategory = toolCategories[targetLabel];
    if (toolCategory) {
      let target = findToolButton();
      if (!target) {
        const categoryButton = Array.from(
          document.querySelectorAll("button")
        ).find((button) => button.textContent?.trim() === toolCategory);
        if (!categoryButton) return { ok: false, reason: "missing-category" };
        categoryButton.click();
        for (let attempt = 0; attempt < 25 && !target; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          target = findToolButton();
        }
      }
      if (!target) return { ok: false, reason: "missing-tool" };
      target.click();
      return {
        ok: true,
        label: targetLabel,
        ariaLabel: target.getAttribute("aria-label"),
      };
    }
    const target = Array.from(document.querySelectorAll("button")).find(matches);
    if (!target) return { ok: false };
    target.click();
    return {
      ok: true,
      label: targetLabel,
      ariaLabel: target.getAttribute("aria-label"),
    };
  }, label);
  if (!result.ok) throw new Error(`Missing button: ${label}`);
  return result;
}

async function hasButton(page, label) {
  return page.evaluate(
    (targetLabel) =>
      Array.from(document.querySelectorAll("button")).some(
        (button) =>
          button.getAttribute("aria-label") === targetLabel ||
          button.textContent?.trim() === targetLabel
      ),
    label
  );
}

async function waitForSimSpeed(page, speed) {
  await page.waitForFunction(
    (expected) => {
      const inspect = window.__villageInspect;
      return inspect?.()?.simSpeed === expected;
    },
    speed,
    { timeout: Math.min(timeoutMs, 30000) }
  );
}

async function pauseSimulation(page) {
  const speed = await page.evaluate(() => {
    const inspect = window.__villageInspect;
    return inspect?.()?.simSpeed ?? null;
  });
  if (speed === 1) {
    await clickButton(page, "Pause");
    await waitForSimSpeed(page, 0);
  }
}

async function resumeSimulation(page) {
  const speed = await page.evaluate(() => {
    const inspect = window.__villageInspect;
    return inspect?.()?.simSpeed ?? null;
  });
  if (speed === 0) {
    await clickButton(page, "1×");
    await waitForSimSpeed(page, 1);
  }
}

async function setHudHidden(page, hidden) {
  await page.evaluate(
    ({ hidden: shouldHide, css }) => {
      const id = "__village-proof-hud-style";
      let style = document.getElementById(id);
      if (shouldHide) {
        if (!style) {
          style = document.createElement("style");
          style.id = id;
          document.head.appendChild(style);
        }
        style.textContent = css;
      } else if (style) {
        style.textContent = "";
      }
    },
    { hidden, css: HUD_HIDDEN_CSS }
  );
}

async function readHudState(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector(
      'canvas[aria-label="Village building sandbox"]'
    );
    const canvasVisible = canvas
      ? getComputedStyle(canvas).visibility === "visible"
      : false;
    const uiNodes = Array.from(
      document.querySelectorAll(
        'button, [role="button"], input, select, a, aside, header, nav, [role="status"]'
      )
    );
    const visibleUi = uiNodes
      .filter((node) => getComputedStyle(node).visibility !== "hidden")
      .map(
        (node) =>
          node.getAttribute("aria-label") ||
          node.textContent?.trim().slice(0, 40) ||
          node.tagName
      );
    return {
      canvasVisible,
      uiNodeCount: uiNodes.length,
      visibleUi,
      verified:
        canvasVisible && (uiNodes.length === 0 || visibleUi.length === 0),
    };
  });
}

async function assertNoUnexpectedReload(page, stage) {
  const status = await page
    .evaluate(() => ({
      unexpected: window.__shoreProofUnexpectedReload === true,
      authorized: window.__shoreProofAuthorizedReloadSeen === true,
      token: window.__shoreProofToken ?? null,
    }))
    .catch(() => ({ unexpected: true, authorized: false, token: null }));
  if (status.unexpected) {
    throw new Error(`page reloaded unexpectedly during ${stage}`);
  }
  return status;
}

// ---------------------------------------------------------------------------
// Camera helpers
// ---------------------------------------------------------------------------

async function readCamera(page) {
  return page.evaluate(() => {
    const inspect = window.__villageInspect;
    const info = inspect?.();
    return info?.camera ?? info?.visibility?.camera ?? null;
  });
}

async function waitAnimationFrames(page, count = 2) {
  await page.evaluate(
    (frames) =>
      new Promise((resolve) => {
        let remaining = Math.max(1, frames);
        const step = () => {
          remaining -= 1;
          if (remaining <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count
  );
}

async function waitForCameraSettled(page, timeout = 45000) {
  const deadline = Date.now() + timeout;
  let previous = null;
  let stableReads = 0;
  for (;;) {
    await waitAnimationFrames(page, 2);
    const camera = await readCamera(page);
    if (!camera) throw new Error("camera evidence unavailable");
    if (previous) {
      const delta = Math.max(
        Math.abs(camera.position.x - previous.position.x),
        Math.abs(camera.position.y - previous.position.y),
        Math.abs(camera.position.z - previous.position.z),
        Math.abs(camera.target.x - previous.target.x),
        Math.abs(camera.target.y - previous.target.y),
        Math.abs(camera.target.z - previous.target.z),
        Math.abs(camera.yaw - previous.yaw),
        Math.abs(camera.pitch - previous.pitch),
        Math.abs(camera.distance - previous.distance)
      );
      if (delta < 0.004) {
        stableReads += 1;
        if (stableReads >= 2) return camera;
      } else {
        stableReads = 0;
      }
    }
    if (Date.now() > deadline) throw new Error("camera did not settle");
    previous = camera;
  }
}

async function findCanvasPoint(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector(
      'canvas[aria-label="Village building sandbox"]'
    );
    if (!canvas) throw new Error("village canvas missing");
    const rect = canvas.getBoundingClientRect();
    const candidates = [
      [0.5, 0.5],
      [0.5, 0.42],
      [0.56, 0.52],
      [0.44, 0.52],
      [0.58, 0.44],
      [0.42, 0.44],
      [0.5, 0.6],
    ];
    for (const [fx, fy] of candidates) {
      const x = rect.left + rect.width * fx;
      const y = rect.top + rect.height * fy;
      if (document.elementFromPoint(x, y) === canvas) return { x, y };
    }
    throw new Error("no uncovered canvas point for camera input");
  });
}

async function orbitCamera(page, deltaYaw, deltaPitch = 0) {
  const dragX = -deltaYaw / 0.0055;
  const dragY = deltaPitch / (0.0055 * 0.85);
  const maxStroke = Math.max(80, Math.min(width, height) * 0.55);
  const strokes = Math.max(
    1,
    Math.ceil(Math.max(Math.abs(dragX), Math.abs(dragY)) / maxStroke)
  );
  let camera = await waitForCameraSettled(page);
  for (let stroke = 0; stroke < strokes; stroke += 1) {
    const point = await findCanvasPoint(page);
    const remaining = strokes - stroke;
    const stepX = dragX / remaining;
    const stepY = dragY / remaining;
    const endX = Math.max(4, Math.min(width - 4, point.x + stepX));
    const endY = Math.max(4, Math.min(height - 4, point.y + stepY));
    await page.mouse.move(point.x, point.y);
    await page.mouse.down({ button: "left" });
    await page.mouse.move(endX, endY, { steps: 10 });
    await page.mouse.up({ button: "left" });
    camera = await waitForCameraSettled(page);
  }
  return camera;
}

async function zoomCameraTo(page, targetDistance) {
  const point = await findCanvasPoint(page);
  let camera = await readCamera(page);
  if (!camera) throw new Error("camera unavailable before zoom");
  const wheelDelta =
    Math.log(targetDistance / Math.max(0.5, camera.distance)) / 0.0012;
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, wheelDelta);
  camera = await waitForCameraSettled(page);
  if (Math.abs(camera.distance - targetDistance) > 0.12) {
    const correction =
      Math.log(targetDistance / Math.max(0.5, camera.distance)) / 0.0012;
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, correction);
    camera = await waitForCameraSettled(page);
  }
  return camera;
}

async function panCameraTo(page, targetX, targetZ) {
  let camera = await readCamera(page);
  if (!camera) throw new Error("camera unavailable before pan");
  for (let pass = 0; pass < 12; pass += 1) {
    const dxTarget = targetX - camera.target.x;
    const dzTarget = targetZ - camera.target.z;
    if (Math.hypot(dxTarget, dzTarget) < 0.12) break;
    const forward = { x: -Math.sin(camera.yaw), z: -Math.cos(camera.yaw) };
    const right = { x: Math.cos(camera.yaw), z: -Math.sin(camera.yaw) };
    const a = dxTarget * right.x + dzTarget * right.z;
    const b = dxTarget * forward.x + dzTarget * forward.z;
    const scale = Math.max(0.0001, camera.distance * 0.0016);
    const dragX = -a / scale;
    const dragY = b / (scale * 0.7);
    const stepX =
      dragX / Math.max(1, Math.ceil(Math.abs(dragX) / (width * 0.45)));
    const stepY =
      dragY / Math.max(1, Math.ceil(Math.abs(dragY) / (height * 0.45)));
    const strokePoint = await findCanvasPoint(page);
    const startX = strokePoint.x;
    const startY = strokePoint.y;
    const endX = Math.max(4, Math.min(width - 4, startX + stepX));
    const endY = Math.max(4, Math.min(height - 4, startY + stepY));
    await page.mouse.move(startX, startY);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(endX, endY, { steps: 10 });
    await page.mouse.up({ button: "middle" });
    camera = await waitForCameraSettled(page);
  }
  if (Math.hypot(targetX - camera.target.x, targetZ - camera.target.z) > 0.45) {
    throw new Error(
      `camera did not pan to target (${round(targetX)},${round(targetZ)}) ` +
        `(actual ${round(camera.target.x)},${round(camera.target.z)})`
    );
  }
  return camera;
}

async function frameOverview(page) {
  if (await hasButton(page, "Focus camera: Overview")) {
    await clickButton(page, "Focus camera: Overview");
  } else if (await hasButton(page, "Overview")) {
    await clickButton(page, "Overview");
  }
  return waitForCameraSettled(page);
}

async function frameOnWorldTarget(page, targetX, targetZ, targetDistance) {
  await frameOverview(page);
  await zoomCameraTo(page, targetDistance);
  await panCameraTo(page, targetX, targetZ);
  return readCamera(page);
}

async function readVisibilitySubjects(page) {
  return page.evaluate(() => {
    const inspect = window.__villageInspect;
    const info = inspect?.({ visibility: true });
    if (!info) return null;
    return {
      subjects: info.visibility?.subjects ?? [],
      camera: info.camera ?? info.visibility?.camera ?? null,
    };
  });
}

async function tryClearTrackedVisibility(page, tracked) {
  const orbitOffsets = [
    [0, 0],
    [0.45, 0.18],
    [-0.45, 0.18],
    [0.45, 0],
    [-0.45, 0],
    [0.9, 0.28],
    [-0.9, 0.28],
    [0.9, 0],
    [-0.9, 0],
    [1.4, 0.3],
    [-1.4, 0.3],
    [Math.PI, 0.25],
    [0.55, -0.22],
    [-0.55, -0.22],
    [0, 0.72],
    [0.55, 0.72],
    [-0.55, 0.72],
    [0, -0.48],
  ];
  const attempts = [];
  const base = await readCamera(page);
  if (!base) return { clear: false, attempts, subject: null, camera: null, summary: null };
  let currentYaw = base.yaw;
  let currentPitch = base.pitch;
  for (const [offsetYaw, offsetPitch] of orbitOffsets) {
    if (offsetYaw !== 0 || offsetPitch !== 0) {
      const camera = await orbitCamera(
        page,
        base.yaw + offsetYaw - currentYaw,
        base.pitch + offsetPitch - currentPitch
      );
      currentYaw = camera.yaw;
      currentPitch = camera.pitch;
    }
    const view = await readVisibilitySubjects(page);
    const subjects = view?.subjects ?? [];
    const match = selectTrackedVisibility(subjects, tracked);
    const summary = summarizeLiveVisibility(subjects);
    const attempt = {
      yawOffset: round(offsetYaw),
      pitchOffset: round(offsetPitch),
      subject: match.subject,
      visibility: match.subject?.visibility ?? "missing",
      summary,
    };
    attempts.push(attempt);
    if (match.subject?.visibility === "clear") {
      return {
        clear: true,
        attempts,
        subject: match.subject,
        camera: view?.camera ?? null,
        summary,
      };
    }
  }
  // If every nearby orbit is blocked by static scenery, try farther and
  // higher framing before declaring a genuine framing gap.
  for (const distance of [6.5, 9]) {
    let distantCamera = null;
    try {
      distantCamera = await frameOnWorldTarget(
        page,
        base.target.x,
        base.target.z,
        distance
      );
    } catch {
      continue;
    }
    let distantYaw = distantCamera.yaw;
    let distantPitch = distantCamera.pitch;
    for (const [offsetYaw, offsetPitch] of [
      [0, 0.72],
      [0.45, 0.55],
      [-0.45, 0.55],
      [Math.PI, 0.35],
      [0, 0.25],
    ]) {
      let camera = null;
      try {
        camera = await orbitCamera(
          page,
          base.yaw + offsetYaw - distantYaw,
          base.pitch + offsetPitch - distantPitch
        );
      } catch {
        break;
      }
      distantYaw = camera.yaw;
      distantPitch = camera.pitch;
      const view = await readVisibilitySubjects(page);
      const subjects = view?.subjects ?? [];
      const match = selectTrackedVisibility(subjects, tracked);
      const summary = summarizeLiveVisibility(subjects);
      const attempt = {
        distance,
        yawOffset: round(offsetYaw),
        pitchOffset: round(offsetPitch),
        subject: match.subject,
        visibility: match.subject?.visibility ?? "missing",
        summary,
      };
      attempts.push(attempt);
      if (match.subject?.visibility === "clear") {
        return {
          clear: true,
          attempts,
          subject: match.subject,
          camera: view?.camera ?? null,
          summary,
        };
      }
    }
  }
  let restoredCamera = null;
  try {
    restoredCamera = await frameOnWorldTarget(
      page,
      base.target.x,
      base.target.z,
      base.distance
    );
    if (
      restoredCamera &&
      (Math.abs(restoredCamera.yaw - base.yaw) > 1e-4 ||
        Math.abs(restoredCamera.pitch - base.pitch) > 1e-4)
    ) {
      await orbitCamera(
        page,
        base.yaw - restoredCamera.yaw,
        base.pitch - restoredCamera.pitch
      );
    }
  } catch {
    if (
      Math.abs(currentYaw - base.yaw) > 1e-4 ||
      Math.abs(currentPitch - base.pitch) > 1e-4
    ) {
      await orbitCamera(page, base.yaw - currentYaw, base.pitch - currentPitch).catch(
        () => {}
      );
    }
  }
  const finalView = await readVisibilitySubjects(page);
  const finalSubjects = finalView?.subjects ?? [];
  return {
    clear: false,
    attempts,
    subject: selectTrackedVisibility(finalSubjects, tracked).subject,
    camera: finalView?.camera ?? null,
    summary: summarizeLiveVisibility(finalSubjects),
  };
}

// ---------------------------------------------------------------------------
// Observation / storage readers
// ---------------------------------------------------------------------------

function createObservationReader(page) {
  let lastEventId = null;
  const eventsById = new Map();
  async function readSample() {
    const raw = await page.evaluate((previousEventId) => {
      const inspect = window.__villageInspect;
      const info = inspect?.();
      if (!info) return null;
      const core = info.core ?? info.observation?.core ?? null;
      let newEvents = null;
      const coreEvents = core && Array.isArray(core.events) ? core.events : null;
      if (coreEvents) {
        const last =
          coreEvents.length > 0 ? coreEvents[coreEvents.length - 1].id : null;
        if (last !== previousEventId) newEvents = coreEvents;
      }
      const rawCore = core
        ? {
            schemaVersion: core.schemaVersion ?? null,
            seed: core.seed ?? null,
            tick: core.tick ?? null,
            elapsedSeconds: core.elapsedSeconds ?? null,
            fixedStepSeconds: core.fixedStepSeconds ?? null,
            graphVersion: core.graphVersion ?? null,
            environmentRevision: core.environmentRevision ?? null,
            pendingCompletions: Array.isArray(core.pendingCompletions)
              ? core.pendingCompletions.map((completion) => ({
                  id: completion?.id ?? null,
                  kind: completion?.kind ?? null,
                  siteId: completion?.siteId ?? null,
                  edgeId: completion?.edgeId ?? null,
                  causeEventId: completion?.causeEventId ?? null,
                }))
              : [],
            sites: core.sites ?? [],
            stores: core.stores ?? [],
            residents: core.residents ?? [],
            commitments: core.commitments ?? [],
            commitmentsCount: Array.isArray(core.commitments)
              ? core.commitments.length
              : null,
            ledger: core.ledger ?? null,
            totals: core.totals ?? null,
            lastEventId: core.lastEventId ?? null,
            bridgeEdges: Array.isArray(core.graph?.edges)
              ? core.graph.edges
                  .filter(
                    (edge) =>
                      edge &&
                      (edge.kind === "bridge" ||
                        String(edge.id ?? "").startsWith("edge:bridge"))
                  )
                  .map((edge) => ({
                    id: edge.id,
                    kind: edge.kind,
                    from: edge.from,
                    to: edge.to,
                    passable: edge.passable === true,
                  }))
              : [],
            edgeCount: Array.isArray(core.graph?.edges)
              ? core.graph.edges.length
              : null,
            graphNodes: Array.isArray(core.graph?.nodes)
              ? core.graph.nodes.filter(
                  (nodeId) => typeof nodeId === "string" && nodeId.length > 0
                )
              : null,
          }
        : null;
      return {
        wallMs: Date.now(),
        mode: info.mode ?? "village",
        size: info.canvas?.width ? 24 : 24,
        simTime: info.simTime ?? core?.elapsedSeconds ?? null,
        simSpeed: info.simSpeed ?? null,
        seed: info.seed ?? null,
        preset: info.preset ?? null,
        tool: info.tool ?? null,
        hudHidden: info.hudHidden === true,
        bridgeOpen: info.bridgeOpen === true,
        bridgeCell: info.bridgeCell ?? null,
        bridges: info.bridges ?? info.graph?.bridges ?? [],
        graph: info.graph ?? null,
        residents: info.residents ?? info.observation?.residents ?? [],
        workSites: info.workSites ?? info.observation?.workSites ?? [],
        production: info.production ?? info.observation?.production ?? {},
        deliveries: info.deliveries ?? info.observation?.deliveries ?? 0,
        cargo: info.observation?.cargo ?? null,
        renderedResidents: info.renderedResidents ?? [],
        place: info.place
          ? {
              v: info.place.v,
              seed: info.place.seed,
              preset: info.place.preset,
              heights: { ...(info.place.heights ?? {}) },
              trees: info.place.trees ?? [],
              bridges: info.place.bridges ?? [],
              placements: info.place.placements ?? [],
              revision: info.place.revision ?? 0,
              appliedCompletionIds: info.place.appliedCompletionIds ?? [],
            }
          : null,
        core: rawCore,
        events: newEvents,
        eventsCount: coreEvents?.length ?? null,
        lastEventId: core?.lastEventId ?? null,
      };
    }, lastEventId);
    if (!raw) return null;
    if (Array.isArray(raw.events)) {
      for (const event of raw.events) {
        if (event && typeof event.id === "string") {
          eventsById.set(event.id, event);
        }
      }
      const last = raw.events[raw.events.length - 1];
      if (last?.id) lastEventId = last.id;
    } else if (raw.lastEventId && raw.lastEventId !== lastEventId) {
      lastEventId = raw.lastEventId;
    }
    delete raw.events;
    return normalizeSample(raw);
  }
  return {
    readSample,
    getEvents: () =>
      [...eventsById.values()].sort(
        (left, right) =>
          (left.time ?? 0) - (right.time ?? 0) ||
          String(left.id).localeCompare(String(right.id))
      ),
    mergeEvents(events) {
      if (!Array.isArray(events)) return;
      for (const event of events) {
        if (event && typeof event.id === "string") {
          eventsById.set(event.id, event);
        }
      }
    },
  };
}

async function readFullInspection(page) {
  return page.evaluate(() => {
    const inspect = window.__villageInspect;
    const info = inspect?.({ visibility: true });
    if (!info) return null;
    const core = info.core ?? info.observation?.core ?? null;
    return {
      mode: info.mode,
      simTime: info.simTime ?? core?.elapsedSeconds ?? null,
      simSpeed: info.simSpeed ?? null,
      camera: info.camera ?? info.visibility?.camera ?? null,
      visibility: info.visibility ?? null,
      renderedResidents: info.renderedResidents ?? [],
      coreEvents:
        core && Array.isArray(core.events) ? core.events : null,
    };
  });
}

async function readStorageState(page, villageKey = VILLAGE_STORAGE_KEY) {
  return page.evaluate(
    ({ villageKey, legacyPlaceKey, legacySimKey, placeSentinel, simSentinel }) => {
      const rawVillage = window.localStorage.getItem(villageKey);
      let villageSave = null;
      if (rawVillage !== null) {
        try {
          const parsed = JSON.parse(rawVillage);
          const placeRecord =
            parsed.place && typeof parsed.place === "object"
              ? parsed.place
              : null;
          villageSave = {
            v: parsed.v ?? null,
            seed: parsed.seed ?? null,
            tick: parsed.tick ?? null,
            layout: parsed.layout ?? null,
            pendingSeconds: parsed.pendingSeconds ?? null,
            placeRevision: placeRecord?.revision ?? null,
            placementStatuses:
              Array.isArray(placeRecord?.placements)
                ? placeRecord.placements.map(
                    (placement) =>
                      `${placement?.id ?? "unknown"}:${
                        placement?.status ?? "unknown"
                      }`
                  )
                : [],
            appliedCompletionIds: Array.isArray(
              placeRecord?.appliedCompletionIds
            )
              ? placeRecord.appliedCompletionIds
              : [],
            placements: Array.isArray(placeRecord?.placements)
              ? placeRecord.placements.map((placement) => ({
                  id: placement?.id ?? null,
                  kind: placement?.kind ?? null,
                  cells: Array.isArray(placement?.cells)
                    ? placement.cells.map((cell) => ({
                        x: cell?.x ?? null,
                        z: cell?.z ?? null,
                      }))
                    : [],
                  endpoints: Array.isArray(placement?.endpoints)
                    ? placement.endpoints.map((cell) => ({
                        x: cell?.x ?? null,
                        z: cell?.z ?? null,
                      }))
                    : null,
                  approach:
                    placement?.approach &&
                    typeof placement.approach === "object"
                      ? {
                          x: placement.approach.x ?? null,
                          z: placement.approach.z ?? null,
                        }
                      : null,
                  facing:
                    typeof placement?.facing === "number" &&
                    Number.isFinite(placement.facing)
                      ? Math.round(placement.facing * 1e6) / 1e6
                      : null,
                  variant: placement?.variant ?? null,
                  status: placement?.status ?? null,
                }))
              : [],
            editTypes: Array.isArray(parsed.edits)
              ? parsed.edits.map((entry) => entry?.type ?? null)
              : null,
            editCount: Array.isArray(parsed.edits) ? parsed.edits.length : 0,
            edits: Array.isArray(parsed.edits) ? parsed.edits : [],
          };
        } catch {
          villageSave = { parseError: true };
        }
      }
      const legacyPlace = window.localStorage.getItem(legacyPlaceKey);
      const legacySim = window.localStorage.getItem(legacySimKey);
      return {
        keys: Object.keys(window.localStorage).sort(),
        villageKeyPresent: rawVillage !== null,
        villageSave,
        villageRawLength: rawVillage?.length ?? 0,
        legacyPlace,
        legacySim,
        legacyPlaceUntouched: legacyPlace === placeSentinel,
        legacySimUntouched: legacySim === simSentinel,
        legacyUntouched:
          legacyPlace === placeSentinel && legacySim === simSentinel,
      };
    },
    {
      villageKey,
      legacyPlaceKey: LEGACY_PLACE_STORAGE_KEY,
      legacySimKey: LEGACY_SIM_STORAGE_KEY,
      placeSentinel: LEGACY_PLACE_SENTINEL,
      simSentinel: LEGACY_SIM_SENTINEL,
    }
  );
}

function compactStorage(storage) {
  if (!storage) return null;
  return {
    keys: storage.keys,
    villageKeyPresent: storage.villageKeyPresent,
    villageSave: storage.villageSave,
    legacyPlace: storage.legacyPlace,
    legacySim: storage.legacySim,
    legacyPlaceUntouched: storage.legacyPlaceUntouched,
    legacySimUntouched: storage.legacySimUntouched,
    legacyUntouched: storage.legacyUntouched,
  };
}

// ---------------------------------------------------------------------------
// Polling / timeline
// ---------------------------------------------------------------------------

async function pollFor(page, reader, options) {
  const {
    label,
    predicate,
    onSample = null,
    timeoutMs: wallTimeout = Math.min(timeoutMs, 120000),
    simStart = null,
    simTimeout = null,
    pollMs = 100,
  } = options;
  const deadline = Date.now() + wallTimeout;
  let last = null;
  let lastError = null;
  for (;;) {
    try {
      const sample = await reader.readSample();
      if (sample) {
        last = sample;
        if (onSample) onSample(sample);
        if (predicate(sample)) {
          return { sample, matched: true, timedOut: false };
        }
        if (
          Number.isFinite(simStart) &&
          Number.isFinite(simTimeout) &&
          Number.isFinite(sample.simTime) &&
          sample.simTime - simStart >= simTimeout
        ) {
          return { sample, matched: false, timedOut: true };
        }
      }
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > deadline) {
      return { sample: last, matched: false, timedOut: true, error: lastError };
    }
    await page.waitForTimeout(pollMs);
  }
}

async function pollUntil(page, reader, options) {
  const result = await pollFor(page, reader, options);
  if (!result.matched) {
    const sample = result.sample;
    throw new Error(
      `timeout waiting for ${options.label}` +
        (sample
          ? ` (sim=${sample.simTime}s, speed=${sample.simSpeed}, bridgeOpen=${sample.bridgeOpen})`
          : "") +
        (result.error ? `: ${result.error.message}` : "")
    );
  }
  return result.sample;
}

function makeTimelineRecorder(trackedRef) {
  const rows = [];
  let lastRow = null;
  let lastSig = "";
  return {
    rows,
    record(sample) {
      if (!sample) return;
      if (trackedRef.current) {
        const updated = updateTrackedWorker(trackedRef.current, sample);
        Object.assign(trackedRef.current, updated);
      }
      const row = timelineRow(sample, trackedRef.current);
      if (!row) return;
      const sig = JSON.stringify({
        bridgeOpen: row.bridgeOpen,
        bridges: row.bridges,
        bridgeCell: row.bridges?.[0]?.cell ?? null,
        repairSitePresent: row.bridge?.repairSitePresent,
        edgePassable: row.bridge?.coreBridgeEdgePassable,
        workerActivity: row.worker?.activity,
        workerWaiting: row.worker?.waiting,
        workerWorkSite: row.worker?.workSiteId,
        workerWorkAction: row.worker?.workAction,
        workerTaskKind: row.worker?.task?.kind,
        workerTaskSite: row.worker?.task?.siteId,
        workerTaskPhase: row.worker?.task?.phase,
        deliveries: row.credits?.deliveries,
        produced: row.credits?.ledgerProducedTotal,
        delivered: row.credits?.ledgerDeliveredTotal,
        consumed: row.credits?.consumed,
        withdrawn: row.credits?.withdrawn,
        siteWaiting: row.workSites?.map(
          (site) => `${site.id}:${site.active}:${site.waiting}:${site.blockedReason ?? ""}`
        ),
      });
      const enoughTime =
        lastRow &&
        Number.isFinite(lastRow.simTime) &&
        Number.isFinite(row.simTime) &&
        row.simTime - lastRow.simTime >= 0.24;
      if (!lastRow || enoughTime || sig !== lastSig) {
        rows.push(row);
        lastRow = row;
        lastSig = sig;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Capture / public edits
// ---------------------------------------------------------------------------

async function captureEvidence(page, def, state) {
  const { id, label } = def;
  const { reader, startedAt, runToken } = state;
  await state.assertNoUnexpectedReload(`capture ${id}`);
  const beforeSpeed = await page.evaluate(() => {
    const inspect = window.__villageInspect;
    return inspect?.()?.simSpeed ?? null;
  });
  const wasRunning = beforeSpeed === 1;
  if (wasRunning) await pauseSimulation(page);
  const pausedAt = Date.now();
  const activeTracked = def.tracked ?? null;
  try {
    let sample = await reader.readSample();
    if (!sample) throw new Error(`inspection unavailable before ${id}`);
    if (activeTracked) {
      const updated = updateTrackedWorker(activeTracked, sample);
      Object.assign(activeTracked, updated);
    }
    let framing = null;
    if (def.view === "overview") {
      await frameOverview(page);
      framing = { mode: "overview", allClear: null, orbitAttempts: [] };
    } else {
      let targetX;
      let targetZ;
      let source = "fallback";
      if (activeTracked) {
        const rendered = sample.renderedResidents?.find(
          (resident) => resident.id === activeTracked.id
        );
        const view = sample.residents?.find(
          (resident) => resident.id === activeTracked.id
        );
        const working = workerWorkingState(sample, activeTracked);
        if (
          rendered &&
          Number.isFinite(rendered.x) &&
          Number.isFinite(rendered.z)
        ) {
          targetX = rendered.x;
          targetZ = rendered.z;
          source = "tracked-rendered-resident";
        } else if (view && Number.isFinite(view.x)) {
          const world = gridCellWorld(
            { x: Math.round(view.x), z: Math.round(view.z) },
            sample.size ?? 24
          );
          targetX = world.x;
          targetZ = world.z;
          source = "tracked-grid-position";
        } else if (working?.site?.cell) {
          const world = gridCellWorld(working.site.cell, sample.size ?? 24);
          targetX = world.x;
          targetZ = world.z;
          source = "tracked-work-site";
        } else {
          targetX = 0;
          targetZ = 0;
        }
      } else if (def.targetCell) {
        const world = gridCellWorld(def.targetCell, sample.size ?? 24);
        targetX = world.x;
        targetZ = world.z;
        source = "target-cell";
      } else {
        targetX = 0;
        targetZ = 0;
      }
      const distance = def.distance ?? 4.2;
      await frameOnWorldTarget(page, targetX, targetZ, distance);
      let clearResult = null;
      if (def.requireTrackedVisibility !== false && activeTracked) {
        clearResult = await tryClearTrackedVisibility(page, activeTracked);
      }
      framing = {
        mode: "focused",
        target: { x: round(targetX), z: round(targetZ), distance, source },
        camera: clearResult?.camera ?? (await readCamera(page)),
        allClear: clearResult ? clearResult.clear : null,
        orbitAttempts: clearResult?.attempts ?? [],
      };
    }
    sample = await reader.readSample();
    const hudState = await readHudState(page);
    const imageName = `${id}.png`;
    const imagePath = filePath(imageName);
    const screenshotBuffer = await page.screenshot({
      path: imagePath,
      timeout: Math.min(timeoutMs, 120000),
    });
    const stat = fs.statSync(imagePath);
    const pngSignatureOk =
      screenshotBuffer.length >= PNG_SIGNATURE.length &&
      screenshotBuffer
        .subarray(0, PNG_SIGNATURE.length)
        .equals(PNG_SIGNATURE);
    const full = await readFullInspection(page);
    if (!full) throw new Error(`visibility inspection unavailable for ${id}`);
    if (Array.isArray(full.coreEvents)) reader.mergeEvents(full.coreEvents);
    const subjects = full.visibility?.subjects ?? [];
    const trackedMatch = selectTrackedVisibility(subjects, activeTracked);
    const visibilitySummary = summarizeLiveVisibility(subjects);
    const identities = collectLiveEvidenceIdentities({
      visibility: full.visibility,
    });
    const workerIdentity = activeTracked
      ? identities.filter(
          (entry) =>
            entry.simAgentId === activeTracked.id ||
            entry.key === `resident:${activeTracked.id}`
        )
      : [];
    if (state.timeline && sample) state.timeline.record(sample);
    const capture = {
      id,
      label,
      file: imageName,
      simTime: sample.simTime,
      wallMs: pausedAt - startedAt,
      runSpeed: 1,
      pausedForCapture: wasRunning,
      capturePauseWallMs: null,
      tool: sample.tool,
      bridgeOpen: sample.bridgeOpen,
      bridges: sample.bridges,
      graph: sample.graph,
      bridge: bridgeDiagnostics(sample, state.bridgeSiteId),
      camera: full.camera ?? full.visibility?.camera ?? null,
      framing,
      visibilitySummary,
      subject: activeTracked
        ? {
            id: activeTracked.id,
            name: activeTracked.name,
            identityKey: activeTracked.identityKey,
            siteId: activeTracked.workSiteId ?? activeTracked.siteId ?? null,
            siteKind: activeTracked.siteKind ?? null,
          }
        : null,
      trackedVisibility: {
        workerId: activeTracked?.id ?? null,
        subject: trackedMatch.subject ?? null,
        allMatches: trackedMatch.allMatches ?? [],
      },
      humanReadability: "unknown",
      identities: workerIdentity,
      allIdentityKeys: identities.map((entry) => entry.key),
      trackedWorker: activeTracked ? timelineRow(sample, activeTracked) : null,
      workSites: sample.workSites,
      screenshot: {
        file: path.relative(repoRoot, imagePath),
        bytes: stat.size,
        exists: stat.size > 0,
        width,
        height,
        hudHidden: true,
        hudHiddenVerified: hudState.verified,
        visibleUi: hudState.visibleUi,
        pngSignatureOk,
      },
      pageErrors: [...state.pageErrors],
      consoleErrors: [...state.consoleErrors],
      token: runToken,
    };
    if (wasRunning) await resumeSimulation(page);
    capture.capturePauseWallMs = Date.now() - pausedAt;
    state.captures.push(capture);
    console.log(
      `village-proof: ${id} -> ${imageName} ` +
        `(sim=${round(capture.simTime, 2)}s, subject=${
          activeTracked?.name ?? "overview"
        }, visibility=${
          capture.trackedVisibility.subject?.visibility ?? "n/a"
        }, bridgeOpen=${capture.bridgeOpen}, hudHidden=${hudState.verified})`
    );
    return capture;
  } catch (error) {
    if (wasRunning) await resumeSimulation(page).catch(() => {});
    throw error;
  }
}

async function performPointerEdit(page, options) {
  const { kind, cell, state, stepId } = options;
  const reader = state.reader;
  const beforeSample = await reader.readSample();
  if (!beforeSample) throw new Error(`inspection unavailable before ${kind} edit`);
  const expectedTool =
    options.tool ?? (kind === "place" ? "cottage" : "crossing");
  const structureKind =
    kind === "place" ? options.structureKind ?? "cottage" : null;
  const toolButtonLabel =
    expectedTool === "crossing"
      ? "Crossing"
      : expectedTool === "cottage"
        ? "Cottage"
        : expectedTool.charAt(0).toUpperCase() + expectedTool.slice(1);
  if (beforeSample.tool !== expectedTool) {
    await clickButton(page, toolButtonLabel);
    await pollUntil(page, reader, {
      label: `${toolButtonLabel} tool active`,
      predicate: (sample) => sample.tool === expectedTool,
      timeoutMs: 15000,
    });
  }
  const toolSample = (await reader.readSample()) ?? beforeSample;
  const camera = await readCamera(page);
  const worldPoint = gridCellWorld(cell, toolSample.size ?? 24);
  const rect = await page.evaluate(() => {
    const canvas = document.querySelector(
      'canvas[aria-label="Village building sandbox"]'
    );
    const bounds = canvas.getBoundingClientRect();
    return {
      left: bounds.left,
      top: bounds.top,
      width: bounds.width,
      height: bounds.height,
    };
  });
  const storageBefore = await readStorageState(page, storageKey);
  const beforeDiag = bridgeDiagnostics(beforeSample, state.bridgeSiteId);
  const beforePlaceHeight = cellHeight(beforeSample, cell);
  const beforePlacement = placementAtCell(beforeSample, cell);
  const button = kind === "place" ? 0 : 2;
  const shift = kind === "demolish";
  const action =
    kind === "place" ? "left-click" : shift ? "shift-right-click" : "right-click";
  const offsets = [
    [0, 0],
    [0.22, 0.22],
    [-0.22, 0.22],
    [0.22, -0.22],
    [-0.22, -0.22],
  ];
  const pointerAttempts = [];
  let chosenInput = null;
  let afterSample = null;
  const expected = (sample) => {
    const diag = bridgeDiagnostics(sample, state.bridgeSiteId);
    if (kind === "damage") {
      return (
        diag.bridgeOpen === false &&
        diag.graphBridgeOpen === false &&
        diag.placeHeightAtBridge === 0 &&
        diag.repairSitePresent === true &&
        diag.coreBridgeEdgePresent === true &&
        diag.coreBridgeEdgePassable === false
      );
    }
    if (kind === "demolish") {
      return (
        diag.bridgeOpen === false &&
        diag.graphBridgeOpen === false &&
        diag.placeHeightAtBridge === 0 &&
        diag.repairSitePresent === false &&
        diag.coreBridgeEdgePresent === false
      );
    }
    if (kind === "place") {
      const placement = placementAtCell(sample, cell);
      return (
        diag.bridgeOpen === true &&
        diag.connected === true &&
        diag.repairSitePresent === true &&
        diag.coreBridgeEdgePassable === true &&
        placement?.kind === structureKind &&
        placement.id === `${structureKind}:${cell.x},${cell.z}`
      );
    }
    return (
      diag.bridgeOpen === true &&
      diag.connected === true &&
      diag.repairSitePresent === true &&
      diag.coreBridgeEdgePassable === true &&
      cellHeight(sample, cell) === 1
    );
  };
  for (const [offsetX, offsetZ] of offsets) {
    const attemptWorld = {
      x: worldPoint.x + offsetX,
      y: worldPoint.y,
      z: worldPoint.z + offsetZ,
    };
    const projected = projectWorldToScreen(camera, attemptWorld);
    if (!projected) continue;
    const x =
      rect.left + (projected.x / camera.viewport.width) * rect.width;
    const y =
      rect.top + (projected.y / camera.viewport.height) * rect.height;
    const elementAtPoint = await page.evaluate(
      ({ px, py }) => {
        const element = document.elementFromPoint(px, py);
        return element
          ? {
              tag: element.tagName,
              ariaLabel: element.getAttribute("aria-label"),
              className:
                typeof element.className === "string"
                  ? element.className.slice(0, 80)
                  : null,
            }
          : null;
      },
      { px: x, py: y }
    );
    const attemptInput = {
      id: action,
      action,
      button,
      modifiers: shift ? ["Shift"] : [],
      client: { x: round(x, 2), y: round(y, 2) },
      projected: {
        x: round(projected.x, 2),
        y: round(projected.y, 2),
        ndcX: round(projected.ndcX, 5),
        ndcY: round(projected.ndcY, 5),
      },
      cell: { x: cell.x, z: cell.z },
      worldPoint: { x: round(attemptWorld.x), z: round(attemptWorld.z) },
      offset: { x: offsetX, z: offsetZ },
      camera,
      elementAtPoint,
      toolBefore: beforeSample.tool,
      toolAfter: toolSample?.tool ?? null,
      atWallMs: Date.now() - state.startedAt,
    };
    await page.mouse.move(x, y);
    await page.waitForTimeout(90);
    const preClickStatus = await page.evaluate(() => {
      const inspect = window.__villageInspect;
      const info = inspect?.();
      return {
        simTime: info?.simTime ?? null,
        tool: info?.tool ?? null,
        statusText:
          document.querySelector('[role="status"]')?.textContent?.slice(0, 160) ??
          null,
        hintText: Array.from(document.querySelectorAll("div"))
          .map((node) => node.textContent ?? "")
          .find((text) => text.includes("Right-click a bridge"))?.slice(0, 160) ??
          null,
      };
    });
    if (shift) await page.keyboard.down("Shift");
    try {
      await page.mouse.click(x, y, { button: button === 0 ? "left" : "right" });
    } finally {
      if (shift) await page.keyboard.up("Shift");
    }
    const result = await pollFor(page, reader, {
      label: `${kind} public pointer edit`,
      predicate: expected,
      onSample: state.recordTimeline,
      timeoutMs: 3500,
      pollMs: 50,
    });
    if (result.matched && result.sample) {
      pointerAttempts.push({ ...attemptInput, preClickStatus, hit: true });
      chosenInput = attemptInput;
      afterSample = result.sample;
      break;
    }
    pointerAttempts.push({
      ...attemptInput,
      preClickStatus,
      hit: false,
      observed: result.sample
        ? {
            simTime: result.sample.simTime,
            bridge: bridgeDiagnostics(result.sample, state.bridgeSiteId),
            placeAtCell: cellHeight(result.sample, cell),
            placementAtCell: placementAtCell(result.sample, cell),
          }
        : null,
    });
  }
  if (!afterSample || !chosenInput) {
    throw new Error(
      `${kind} public pointer edit did not produce expected state ` +
        `(attempts=${JSON.stringify(
          pointerAttempts.map((entry) => ({
            offset: entry.offset,
            element: entry.elementAtPoint,
            hit: entry.hit,
            camera: entry.camera,
            preClickStatus: entry.preClickStatus,
            observed: entry.observed
              ? {
                  simTime: entry.observed.simTime,
                  bridgeOpen: entry.observed.bridge.bridgeOpen,
                  placeAtCell: entry.observed.placeAtCell,
                }
              : null,
          }))
        )})`
    );
  }
  chosenInput.pointerAttempts = pointerAttempts;
  const storageAfter = await readStorageState(page, storageKey);
  const afterDiag = bridgeDiagnostics(afterSample, state.bridgeSiteId);
  const afterPlaceHeight = cellHeight(afterSample, cell);
  const afterPlacement = placementAtCell(afterSample, cell);
  const beforeEditTypes = storageBefore.villageSave?.editTypes ?? [];
  const afterEditTypes = storageAfter.villageSave?.editTypes ?? [];
  const expectedEditType =
    kind === "damage"
      ? "damageBridge"
      : kind === "demolish"
        ? "demolishBridge"
        : "placeStructure";
  const expectedPlacementId =
    kind === "place" ? `${structureKind}:${cell.x},${cell.z}` : null;
  const cellMatches = (entry) =>
    entry && entry.x === cell.x && entry.z === cell.z;
  const lastStorageEdit =
    storageAfter.villageSave?.edits?.at(-1) ?? null;
  const typedEditPersisted =
    kind !== "place"
      ? null
      : lastStorageEdit?.type === "placeStructure" &&
        lastStorageEdit?.placement?.kind === structureKind &&
        lastStorageEdit?.placement?.id === expectedPlacementId &&
        Array.isArray(lastStorageEdit?.placement?.cells) &&
        lastStorageEdit.placement.cells.some(cellMatches);
  const savedPlacePlacement =
    kind === "place"
      ? (storageAfter.villageSave?.placements ?? []).find(
          (entry) => entry?.id === expectedPlacementId
        ) ?? null
      : null;
  const authoritativePlacementPersisted =
    kind !== "place"
      ? null
      : savedPlacePlacement?.kind === structureKind &&
        Array.isArray(savedPlacePlacement?.cells) &&
        savedPlacePlacement.cells.some(cellMatches) &&
        savedPlacePlacement?.approach !== null &&
        typeof savedPlacePlacement?.approach?.x === "number" &&
        typeof savedPlacePlacement?.approach?.z === "number" &&
        typeof savedPlacePlacement?.facing === "number";
  const changed =
    kind === "damage"
      ? beforeDiag.bridgeOpen === true &&
        beforeDiag.placeHeightAtBridge === 1 &&
        afterDiag.bridgeOpen === false &&
        afterDiag.placeHeightAtBridge === 0 &&
        afterDiag.repairSitePresent === true &&
        afterDiag.coreBridgeEdgePresent === true &&
        afterDiag.coreBridgeEdgePassable === false
      : kind === "demolish"
        ? beforeDiag.bridgeOpen === true &&
          beforeDiag.placeHeightAtBridge === 1 &&
          afterDiag.bridgeOpen === false &&
          afterDiag.placeHeightAtBridge === 0 &&
          afterDiag.repairSitePresent === false &&
          afterDiag.coreBridgeEdgePresent === false
        : beforePlacement === null &&
          beforePlaceHeight === 0 &&
          afterPlaceHeight === 0 &&
          afterPlacement?.kind === structureKind &&
          afterPlacement.id === expectedPlacementId &&
          afterDiag.bridgeOpen === true &&
          afterDiag.connected === true &&
          afterDiag.repairSitePresent === true &&
          afterDiag.coreBridgeEdgePassable === true;
  const storagePersisted =
    afterEditTypes.length > beforeEditTypes.length &&
    afterEditTypes[afterEditTypes.length - 1] === expectedEditType &&
    (kind !== "place" ||
      (typedEditPersisted === true &&
        authoritativePlacementPersisted === true));
  return {
    id: stepId ?? kind,
    kind,
    structureKind,
    action,
    method: "public-ui-canvas-pointer",
    tool: toolSample?.tool ?? beforeSample.tool,
    modifiers: shift ? ["Shift"] : [],
    button,
    cell: { x: cell.x, z: cell.z },
    input: chosenInput,
    before: beforeDiag,
    after: afterDiag,
    beforePlaceHeight,
    afterPlaceHeight,
    beforePlacement,
    afterPlacement,
    changed,
    placeChanged:
      kind === "place"
        ? beforePlacement === null &&
          afterPlacement?.kind === structureKind
        : beforePlaceHeight !== afterPlaceHeight,
    bridgeStillOpen: afterDiag.bridgeOpen === true,
    connectedAfter: afterDiag.connected === true,
    repairSitePreserved:
      afterDiag.repairSitePresent === true &&
      afterDiag.bridgeSitePassable === true,
    typedEditPersisted,
    authoritativePlacementPersisted,
    storagePersisted,
    storage: {
      villageSave: storageAfter.villageSave,
      before: compactStorage(storageBefore),
      after: compactStorage(storageAfter),
      legacyUntouched:
        storageBefore.legacyUntouched === true &&
        storageAfter.legacyUntouched === true,
      editTypesBefore: beforeEditTypes,
      editTypesAfter: afterEditTypes,
    },
    beforeAtSim: beforeSample.simTime,
    afterAtSim: afterSample.simTime,
    beforeSample,
    afterSample,
  };
}

function persistSnapshot(storage) {
  const save = storage?.villageSave;
  if (!save) return null;
  return {
    v: save.v ?? null,
    seed: save.seed ?? null,
    layout: save.layout ?? null,
    tick: save.tick ?? null,
    pendingSeconds: save.pendingSeconds ?? null,
    placeRevision: save.placeRevision ?? null,
    placementStatuses: save.placementStatuses ?? [],
    appliedCompletionIds: save.appliedCompletionIds ?? [],
    editTypes: save.editTypes ?? [],
    editCount: save.editCount ?? 0,
    edits: save.edits ?? [],
    placements: save.placements ?? [],
  };
}

function persistedStructurePlacement(storage, expectedId, kind, cell) {
  const placements = Array.isArray(storage?.villageSave?.placements)
    ? storage.villageSave.placements
    : [];
  const match = placements.find(
    (placement) =>
      placement?.id === expectedId && placement?.kind === kind
  );
  if (!match) return null;
  const cells = Array.isArray(match.cells) ? match.cells : [];
  if (
    !cells.some(
      (entry) => entry?.x === cell.x && entry?.z === cell.z
    )
  ) {
    return null;
  }
  return match;
}

function stripEditStep(step) {
  if (!step) return null;
  const {
    beforeSample: _before,
    afterSample: _after,
    ...rest
  } = step;
  return rest;
}

// ---------------------------------------------------------------------------
// Isolated browser page / intentional reload
// ---------------------------------------------------------------------------

async function openIsolatedPage(browser, options) {
  const { runToken, recordVideo, villageKey = VILLAGE_STORAGE_KEY } = options;
  const contextOptions = {
    viewport: { width, height },
    deviceScaleFactor: 1,
  };
  if (recordVideo) {
    contextOptions.recordVideo = {
      dir: videoTmpDir,
      size: { width, height },
    };
  }
  const context = await browser.newContext(contextOptions);
  await context.addInitScript(
    ({
      token,
      villageKey,
      legacyPlaceKey,
      legacySimKey,
      placeSentinel,
      simSentinel,
    }) => {
      try {
        if (!window.sessionStorage.getItem("__shoreProofStorageInit")) {
          window.localStorage.removeItem(villageKey);
          window.localStorage.setItem(legacyPlaceKey, placeSentinel);
          window.localStorage.setItem(legacySimKey, simSentinel);
          window.sessionStorage.setItem("__shoreProofStorageInit", "1");
        }
        const authorized =
          window.sessionStorage.getItem("__shoreProofAuthorizedReload") === "1";
        if (authorized) {
          window.sessionStorage.removeItem("__shoreProofAuthorizedReload");
        } else if (
          window.sessionStorage.getItem("__shoreProofLoadedOnce") === "1"
        ) {
          window.__shoreProofUnexpectedReload = true;
        }
        window.sessionStorage.setItem("__shoreProofLoadedOnce", "1");
        window.__shoreProofAuthorizedReloadSeen = authorized;
        window.__shoreProofToken =
          window.sessionStorage.getItem("__shoreProofToken") || token;
      } catch {
        window.__shoreProofToken = token;
      }
      const NativeWebSocket = window.WebSocket;
      class ProofSilentWebSocket extends EventTarget {
        constructor(url, protocols) {
          super();
          if (!String(url).includes("webpack-hmr")) {
            return new NativeWebSocket(url, protocols);
          }
          this.url = String(url);
          this.readyState = 0;
          this.protocol = "";
          this.extensions = "";
          this.bufferedAmount = 0;
          this.binaryType = "blob";
          this.onopen = null;
          this.onmessage = null;
          this.onerror = null;
          this.onclose = null;
        }
        send() {}
        close() {
          this.readyState = 3;
        }
      }
      window.WebSocket = ProofSilentWebSocket;
      let inspectValue;
      let pauseQueued = false;
      const schedulePause = () => {
        if (pauseQueued) return;
        pauseQueued = true;
        queueMicrotask(() => {
          pauseQueued = false;
          const pauseButton = Array.from(
            document.querySelectorAll("button")
          ).find(
            (button) =>
              button.getAttribute("aria-label") === "Pause" ||
              button.textContent?.trim() === "Pause"
          );
          if (
            pauseButton &&
            pauseButton.getAttribute("aria-pressed") !== "true"
          ) {
            pauseButton.click();
          }
        });
      };
      Object.defineProperty(window, "__villageInspect", {
        configurable: true,
        get() {
          return inspectValue;
        },
        set(value) {
          inspectValue = value;
          schedulePause();
        },
      });
    },
    {
      token: runToken,
      villageKey,
      legacyPlaceKey: LEGACY_PLACE_STORAGE_KEY,
      legacySimKey: LEGACY_SIM_STORAGE_KEY,
      placeSentinel: LEGACY_PLACE_SENTINEL,
      simSentinel: LEGACY_SIM_SENTINEL,
    }
  );
  const page = await context.newPage();
  page.setDefaultTimeout(Math.min(timeoutMs, 120000));
  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text().slice(0, 500);
    if (/style property during rerender|Removing borderColor border/.test(text)) {
      consoleWarnings.push(text);
      return;
    }
    consoleErrors.push(text);
  });
  page.on("pageerror", (error) => {
    pageErrors.push(`pageerror: ${error.message}`.slice(0, 500));
  });
  await page.goto(targetUrl, {
    waitUntil: "domcontentloaded",
    timeout: 120000,
  });
  await page.waitForSelector('canvas[aria-label="Village building sandbox"]', {
    timeout: 120000,
  });
  await page.waitForFunction(
    () => {
      const inspect = window.__villageInspect;
      return typeof inspect === "function";
    },
    null,
    { timeout: timeoutMs }
  );
  await page.waitForFunction(
    () => {
      const inspect = window.__villageInspect;
      return inspect?.()?.simSpeed === 0;
    },
    null,
    { timeout: timeoutMs }
  );
  await page.evaluate((token) => {
    window.sessionStorage.setItem("__shoreProofToken", token);
  }, runToken);
  await setHudHidden(page, true);
  await page.waitForTimeout(160);
  return { context, page, consoleErrors, consoleWarnings, pageErrors };
}

async function intentionalReloadPage(page) {
  await page.evaluate(() => {
    window.sessionStorage.setItem("__shoreProofAuthorizedReload", "1");
  });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForSelector('canvas[aria-label="Village building sandbox"]', {
    timeout: 120000,
  });
  await page.waitForFunction(
    () => {
      const inspect = window.__villageInspect;
      return typeof inspect === "function";
    },
    null,
    { timeout: timeoutMs }
  );
  await page.waitForFunction(
    () => {
      const inspect = window.__villageInspect;
      return inspect?.()?.simSpeed === 0;
    },
    null,
    { timeout: timeoutMs }
  );
  await setHudHidden(page, true);
  await page.waitForTimeout(160);
  const reloadInfo = await page.evaluate(() => ({
    authorizedSeen: window.__shoreProofAuthorizedReloadSeen === true,
    unexpected: window.__shoreProofUnexpectedReload === true,
    token: window.__shoreProofToken ?? null,
  }));
  if (!reloadInfo.authorizedSeen || reloadInfo.unexpected) {
    throw new Error(
      `reload was not recognized as the single intentional reload (${JSON.stringify(reloadInfo)})`
    );
  }
  const hud = await readHudState(page);
  if (!hud.verified) {
    throw new Error(
      `HUD-hidden verification failed after reload (${hud.visibleUi.join(", ")})`
    );
  }
  await waitForCameraSettled(page);
  return { reloadInfo, hud };
}

// ---------------------------------------------------------------------------
// Snapshot comparison
// ---------------------------------------------------------------------------

function snapshotForCompare(sample) {
  return {
    simTime: sample.simTime,
    tick: sample.core?.tick ?? null,
    graph: sample.graph,
    place: sample.place,
    ledger: sample.ledger,
    stores: sample.stores,
    residents: sample.core?.residents ?? [],
    workSites: sample.workSites,
    production: sample.production,
    deliveries: sample.deliveries,
    coreSites: sample.sites,
    coreBridgeEdges: sample.core?.bridgeEdges ?? [],
    coreGraphVersion: sample.core?.graphVersion ?? null,
  };
}

function deepEqualWithin(left, right, tolerance = 1e-4) {
  if (left === right) return true;
  if (
    typeof left === "number" &&
    typeof right === "number" &&
    Number.isFinite(left) &&
    Number.isFinite(right)
  ) {
    return Math.abs(left - right) <= tolerance;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((entry, index) =>
      deepEqualWithin(entry, right[index], tolerance)
    );
  }
  if (
    left &&
    right &&
    typeof left === "object" &&
    typeof right === "object"
  ) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    if (leftKeys.length !== rightKeys.length) return false;
    if (!leftKeys.every((key, index) => key === rightKeys[index])) return false;
    return leftKeys.every((key) =>
      deepEqualWithin(left[key], right[key], tolerance)
    );
  }
  return false;
}

function compareReloadSnapshots(pre, post) {
  return {
    simTime: deepEqualWithin(pre.simTime, post.simTime, 1e-4),
    tick: pre.tick === post.tick,
    graph: deepEqualWithin(pre.graph, post.graph, 1e-6),
    place: deepEqualWithin(pre.place, post.place, 1e-6),
    ledger: deepEqualWithin(pre.ledger, post.ledger, 1e-6),
    stores: deepEqualWithin(pre.stores, post.stores, 1e-6),
    residents: deepEqualWithin(pre.residents, post.residents, 1e-4),
    workSites: deepEqualWithin(pre.workSites, post.workSites, 1e-6),
    production: deepEqualWithin(pre.production, post.production, 1e-6),
    deliveries: pre.deliveries === post.deliveries,
  };
}

// ---------------------------------------------------------------------------
// Credit window helpers (shared with paired control)
// ---------------------------------------------------------------------------

function flattenCreditObject(input, out = {}, prefix = "") {
  if (!input || typeof input !== "object") return out;
  for (const [key, value] of Object.entries(input)) {
    const nextKey = prefix ? `${prefix}:${key}` : key;
    if (typeof value === "number" && Number.isFinite(value)) {
      out[nextKey] = round(value, 4);
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      flattenCreditObject(value, out, nextKey);
    }
  }
  return out;
}

function creditAtTime(rows, simTime) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const target = Number.isFinite(simTime) ? simTime : 0;
  let best = rows[0];
  let bestDistance = Math.abs((best.simTime ?? 0) - target);
  for (const row of rows) {
    const distance = Math.abs((row.simTime ?? 0) - target);
    if (distance < bestDistance) {
      best = row;
      bestDistance = distance;
    }
  }
  return flattenCreditObject(best?.credits ?? {});
}

function windowCreditDelta(rows, startSim, endSim) {
  const before = creditAtTime(rows, startSim);
  const after = creditAtTime(rows, endSim);
  if (!before || !after) return {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const delta = {};
  for (const key of keys) {
    if (
      key === "trackedSiteProgress" ||
      key.startsWith("storeCommitted") ||
      key.startsWith("storeAvailable")
    ) {
      continue;
    }
    const a = before[key] ?? 0;
    const b = after[key] ?? 0;
    if (Math.abs(b - a) > 1e-9) delta[key] = round(b - a, 4);
  }
  return delta;
}

function summarizeWindowDelta(delta) {
  if (!delta) return null;
  return {
    deliveries: delta.deliveries ?? 0,
    cargoDelivered: delta.cargoDelivered ?? 0,
    cargoProduced: delta.ledgerProducedTotal ?? 0,
    cargoWaiting: delta.cargoWaiting ?? 0,
    ledgerProducedTotal: delta.ledgerProducedTotal ?? 0,
    ledgerDeliveredTotal: delta.ledgerDeliveredTotal ?? 0,
    ledgerWithdrawnTotal: delta.ledgerWithdrawnTotal ?? 0,
    ledgerConsumedTotal: delta.ledgerConsumedTotal ?? 0,
    trackedSiteCompleted: delta.trackedSiteCompleted ?? 0,
    trackedSiteProgress: delta.trackedSiteProgress ?? 0,
    storeCargoTotal: delta.storeCargoTotal ?? 0,
    producedDetail: Object.fromEntries(
      Object.entries(delta).filter(([key]) => key.startsWith("produced:"))
    ),
    deliveredDetail: Object.fromEntries(
      Object.entries(delta).filter(([key]) => key.startsWith("delivered:"))
    ),
    withdrawnDetail: Object.fromEntries(
      Object.entries(delta).filter(([key]) => key.startsWith("withdrawn:"))
    ),
    consumedDetail: Object.fromEntries(
      Object.entries(delta).filter(([key]) => key.startsWith("consumed:"))
    ),
  };
}

// ---------------------------------------------------------------------------
// Treatment run
// ---------------------------------------------------------------------------

async function runTreatment(browser, attempt) {
  const runToken = `treatment:${attempt}:${Date.now()}`;
  fs.mkdirSync(videoTmpDir, { recursive: true });
  if (!noVideo) {
    for (const entry of fs.readdirSync(videoTmpDir)) {
      if (entry.endsWith(".webm")) {
        fs.rmSync(path.join(videoTmpDir, entry), { force: true });
      }
    }
  }
  const { context, page, consoleErrors, consoleWarnings, pageErrors } =
    await openIsolatedPage(browser, {
      runToken,
      recordVideo: !noVideo,
      villageKey: storageKey,
    });
  const video = !noVideo ? page.video() : null;
  const gaps = [];
  const captures = [];
  const startedAt = Date.now();
  const reader = createObservationReader(page);
  const trackedRef = { current: null };
  const repairRef = { current: null };
  const resumedRef = { current: null };
  const recorder = makeTimelineRecorder(trackedRef);
  const state = {
    captures,
    consoleErrors,
    consoleWarnings,
    pageErrors,
    startedAt,
    runToken,
    reader,
    trackedRef,
    repairRef,
    resumedRef,
    timeline: recorder,
    recordTimeline: recorder.record,
    assertNoUnexpectedReload: (stage) => assertNoUnexpectedReload(page, stage),
    bridgeCell: null,
    bridgeSiteId: null,
  };
  let videoInfo = { enabled: !noVideo, file: null, bytes: null };
  try {
    const hudInitial = await readHudState(page);
    if (!hudInitial.verified) {
      throw new Error(
        `HUD-hidden mode did not verify at setup (visible UI: ${hudInitial.visibleUi.join(", ")})`
      );
    }
    const setupSample = await reader.readSample();
    if (!setupSample) throw new Error("initial village inspection unavailable");
    const initialStorage = await readStorageState(page, storageKey);
    const baselineMatch = compareBaselineToFixture(setupSample, fixture);
    const bridgeCell = resolveBridgeCell(setupSample, targetBridgeCell);
    if (!bridgeCell) {
      throw new Error("could not resolve a village bridge cell from live inspection");
    }
    const bridgeSiteId = resolveBridgeSiteId(setupSample, bridgeCell);
    state.bridgeCell = bridgeCell;
    state.bridgeSiteId = bridgeSiteId;
    const setup = {
      mode: setupSample.mode,
      preset: setupSample.preset,
      seed: setupSample.seed,
      elapsedSeconds: setupSample.simTime,
      simSpeed: setupSample.simSpeed,
      tool: setupSample.tool,
      layoutFingerprint: layoutFingerprintFromSample(setupSample),
      bridgeOpen: setupSample.bridgeOpen,
      bridgeCell,
      bridgeSiteId,
      graph: setupSample.graph,
      residents: setupSample.residents.map((resident) => ({
        id: resident.id,
        name: resident.name,
        species: resident.species,
      })),
      workSites: setupSample.workSites,
      baselineMatchesFixture: baselineMatch,
      initialStorage: compactStorage(initialStorage),
      initialHudHiddenVerified: hudInitial.verified,
      fixtureHeightsCount: fixture.heights,
      fixtureTreeCount: fixture.expectedTreeCount,
    };
    if (
      setup.mode !== "village" ||
      setup.seed !== proofSeed ||
      setup.preset !== fixture.preset ||
      setup.simSpeed !== 0 ||
      Math.abs(setup.elapsedSeconds ?? 1) > 0.251
    ) {
      throw new Error(
        `village setup did not load cleanly at paused t=0 (${JSON.stringify(setup)})`
      );
    }
    if (!baselineMatch.ok) {
      throw new Error(
        `fresh village world did not match fixture baseline: ${JSON.stringify(
          baselineMatch
        )}`
      );
    }
    if (!initialStorage.legacyUntouched) {
      throw new Error(
        `legacy village storage sentinels were modified at setup (${initialStorage.legacyPlace}, ${initialStorage.legacySim})`
      );
    }
    if (
      initialStorage.villageKeyPresent &&
      (initialStorage.villageSave?.editTypes?.length ?? 0) > 0
    ) {
      throw new Error("village isolated save was not empty at fresh setup");
    }

    // Initial HUD-hidden overview frame while paused at t=0.
    await captureEvidence(
      page,
      {
        id: "bridge-open",
        label: "Fresh village island with crossing open at t=0 (HUD hidden)",
        view: "overview",
      },
      state
    );

    // Start the real live 1× clock through the public button.
    await resumeSimulation(page);
    const baselineStartSample = await reader.readSample();
    const baselineStartSim = baselineStartSample?.simTime ?? 0;

    // Track an actual resident doing ordinary garden work.
    const baselineWorkSample = await pollUntil(page, reader, {
      label: "ordinary village baseline work",
      predicate: (sample) => {
        if (!trackedRef.current) {
          const found = selectTrackedWorker(sample);
          if (found) trackedRef.current = found;
        }
        if (!trackedRef.current) return false;
        const updated = updateTrackedWorker(trackedRef.current, sample);
        Object.assign(trackedRef.current, updated);
        const ws = workerWorkingState(sample, trackedRef.current);
        if (!ws || ws.site?.kind === "bridge" || ws.site?.kind === "store") {
          return false;
        }
        const progress =
          ws.progressSeconds ??
          ((ws.fraction ?? 0) * (ws.workSeconds ?? 0));
        return ws.working && progress >= 0.12;
      },
      timeoutMs: 90000,
      onSample: recorder.record,
      pollMs: 80,
    });
    const baselineTracked = { ...trackedRef.current };
    await captureEvidence(
      page,
      {
        id: "normal-work",
        label: "Tracked village resident performing ordinary garden work (HUD hidden)",
        tracked: trackedRef.current,
        distance: 4.4,
      },
      state
    );

    // Return to Overview for the public right-click damage edit while 1× runs.
    await frameOverview(page);
    await waitForSimSpeed(page, 1);
    const damageStep = await performPointerEdit(page, {
      kind: "damage",
      cell: bridgeCell,
      state,
      stepId: "damage",
    });
    if (!damageStep.changed) {
      throw new Error("public right-click damage edit did not damage the crossing");
    }
    const damageEvents = reader.getEvents();
    const graphReplacedEvent =
      [...damageEvents]
        .reverse()
        .find(
          (event) =>
            event.kind === "graph_replaced" &&
            event.actorId === "player" &&
            (event.time ?? 0) >= (damageStep.beforeAtSim ?? 0) - 1e-6
        ) ?? null;
    const damageAtSim = graphReplacedEvent?.time ?? damageStep.beforeAtSim ?? 0;
    const baselineEndCredit = buildCreditSnapshot(damageStep.beforeSample, baselineTracked);
    const baselineStartCredit = buildCreditSnapshot(baselineStartSample, baselineTracked);
    const baselineCreditDelta = diffCredit(baselineStartCredit, baselineEndCredit);
    const baselineEventSummary = summarizeEventWindow(
      reader.getEvents(),
      baselineStartSim,
      damageAtSim,
      { includeStart: true, includeEnd: false }
    );
    const baselineTrackedSummary = summarizeEventWindow(
      reader.getEvents(),
      baselineStartSim,
      damageAtSim,
      { includeStart: true, includeEnd: false, actorId: baselineTracked.id }
    );
    const damageAfterDiag = bridgeDiagnostics(damageStep.afterSample, bridgeSiteId);
    const damageWindowResponseEvents = summarizeEventWindow(
      reader.getEvents(),
      damageAtSim,
      damageStep.afterSample.simTime,
      { includeStart: true, includeEnd: true }
    );
    const baselineResponse = workerResponseFor(damageStep.afterSample, baselineTracked);
    const damageAfterSample = damageStep.afterSample;
    const canceledTaskCount =
      damageWindowResponseEvents.taskCanceled +
      (baselineEventSummary.taskCanceled ?? 0) * 0;
    const siteWaitingCount = damageAfterSample.workSites.filter(
      (site) => site.waiting === true
    ).length;
    const blockedReasons = [
      ...new Set(
        damageAfterSample.workSites
          .map((site) => site.blockedReason)
          .filter((reason) => typeof reason === "string" && reason.length > 0)
      ),
    ];
    const baselinePhase = {
      startSim: baselineStartSim,
      endSim: damageAtSim,
      wallMs: Date.now() - startedAt,
      workObserved:
        Boolean(baselineWorkSample) &&
        (baselineEventSummary.workStarted ?? 0) > 0,
      trackedWorker: {
        id: baselineTracked.id,
        name: baselineTracked.name,
        species: baselineTracked.species,
        siteId: baselineTracked.workSiteId ?? baselineTracked.siteId ?? null,
        siteKind: baselineTracked.siteKind ?? null,
        role: baselineTracked.role,
        identityKey: baselineTracked.identityKey,
      },
      trackedWorkerAtCapture: captures.find((c) => c.id === "normal-work")
        ?.trackedWorker ?? null,
      events: baselineEventSummary,
      trackedEvents: baselineTrackedSummary,
      creditDelta: baselineCreditDelta,
      creditAfter: baselineEndCredit,
      damageResponse: {
        canceledTaskCount,
        baselineWorkerCanceled: reader
          .getEvents()
          .some(
            (event) =>
              event.kind === "task_canceled" &&
              event.actorId === baselineTracked.id &&
              event.time >= damageAtSim - 1e-6
          ),
        workerResponse: baselineResponse,
        siteWaitingCount,
        routeChangedCount: damageWindowResponseEvents.routeChanged ?? 0,
        routeInvalidatedCount:
          damageWindowResponseEvents.routeInvalidated ?? 0,
        siteWaitingIds: damageAfterSample.workSites
          .filter((site) => site.waiting === true)
          .map((site) => site.id),
        blockedReasons,
        repairSitePresent: damageAfterDiag.repairSitePresent,
        repairSiteBlockedReason: damageAfterDiag.bridgeSiteBlockedReason,
        events: damageWindowResponseEvents,
      },
    };

    // Focused resident response frames are captured after the repair poll
    // below; first capture the island state with the crossing visibly damaged.
    await captureEvidence(
      page,
      {
        id: "bridge-damaged",
        label: "Crossing damaged by public right-click; repair site retained (Overview, HUD hidden)",
        view: "overview",
      },
      state
    );

    // Track the actual repair resident chosen by the simulation.
    const repairDecisionSample = await pollUntil(page, reader, {
      label: "repair resident assigned to damaged crossing",
      predicate: (sample) => {
        if (!repairRef.current) {
          const found = selectRepairWorker(sample, bridgeSiteId);
          if (found) repairRef.current = found;
        }
        if (!repairRef.current) return false;
        const updated = updateTrackedWorker(repairRef.current, sample);
        Object.assign(repairRef.current, updated);
        return true;
      },
      timeoutMs: 240000,
      onSample: recorder.record,
      pollMs: 60,
    });
    const responseAfterDamageEvents = summarizeEventWindow(
      reader.getEvents(),
      damageAtSim,
      repairDecisionSample.simTime,
      { includeStart: true, includeEnd: true }
    );
    const responseSiteWaitingCount = repairDecisionSample.workSites.filter(
      (site) => site.waiting === true
    ).length;
    baselinePhase.damageResponse = {
      ...baselinePhase.damageResponse,
      observationEndSim: round(repairDecisionSample.simTime),
      events: responseAfterDamageEvents,
      canceledTaskCount: Math.max(
        baselinePhase.damageResponse.canceledTaskCount,
        responseAfterDamageEvents.taskCanceled ?? 0
      ),
      siteWaitingCount: Math.max(
        baselinePhase.damageResponse.siteWaitingCount,
        responseSiteWaitingCount
      ),
      routeChangedCount: responseAfterDamageEvents.routeChanged ?? 0,
      routeInvalidatedCount:
        responseAfterDamageEvents.routeInvalidated ?? 0,
      alternatePathAvailable: damageAfterSample.graph?.connected === true,
    };
    const repairWorker = { ...repairRef.current };
    const repairDecisionState = workerWorkingState(repairDecisionSample, repairWorker);
    const repairStoreCell = selectStoreCell(repairDecisionSample);

    // Capture the repair resident traveling with materials toward the crossing.
    const repairTravelSample = await pollUntil(page, reader, {
      label: "repair resident carrying materials toward crossing",
      predicate: (sample) => {
        if (!repairRef.current) return false;
        const coreResident = sample.core?.residents?.find(
          (resident) => resident.id === repairRef.current.id
        );
        const carried = coreResident?.carried?.materials ?? 0;
        const travel = coreResident?.travel ?? null;
        const view = sample.residents?.find(
          (resident) => resident.id === repairRef.current.id
        );
        const movedFromStore =
          view && Number.isFinite(view.x) && Number.isFinite(view.z)
            ? Math.hypot(view.x - repairStoreCell.x, view.z - repairStoreCell.z)
            : 0;
        return (
          carried >= 1 &&
          travel !== null &&
          Boolean(view?.moving || travel) &&
          movedFromStore >= 0.45
        );
      },
      timeoutMs: 120000,
      onSample: recorder.record,
      pollMs: 40,
    });
    await captureEvidence(
      page,
      {
        id: "repair-travel",
        label: "Repair resident carrying materials along a reachable route to the damaged crossing (HUD hidden)",
        tracked: repairRef.current,
        distance: 4.2,
      },
      state
    );
    const repairTravelState = workerWorkingState(
      repairTravelSample,
      repairRef.current
    );

    // Capture the repair resident performing the real timed repair work.
    const repairWorkSample = await pollUntil(page, reader, {
      label: "repair resident performing timed repair work",
      predicate: (sample) => {
        if (!repairRef.current) return false;
        const ws = workerWorkingState(sample, repairRef.current);
        if (!ws || ws.site?.kind !== "bridge") return false;
        const progress =
          ws.progressSeconds ??
          ((ws.fraction ?? 0) * (ws.workSeconds ?? 0));
        return ws.working && progress >= 0.12;
      },
      timeoutMs: 120000,
      onSample: recorder.record,
      pollMs: 60,
    });
    await captureEvidence(
      page,
      {
        id: "repair-work",
        label: "Resident performing real repair work at the crossing with materials (HUD hidden)",
        tracked: repairRef.current,
        distance: 4.2,
      },
      state
    );
    const repairWorkState = workerWorkingState(repairWorkSample, repairRef.current);

    // Wait for the autonomous repair completion and crossing reopening.
    const repairedSample = await pollUntil(page, reader, {
      label: "autonomous crossing repair completion",
      predicate: (sample) => {
        const diag = bridgeDiagnostics(sample, bridgeSiteId);
        return (
          diag.bridgeOpen === true &&
          diag.graphBridgeOpen === true &&
          diag.connected === true &&
          diag.coreBridgeEdgePassable === true &&
          (diag.bridgeSiteCompleted ?? 0) >= 1
        );
      },
      timeoutMs: 120000,
      onSample: recorder.record,
      pollMs: 60,
    });
    const fullTraceAfterRepair = reader.getEvents();
    const bridgeRepairedEvent =
      fullTraceAfterRepair.find(
        (event) =>
          event.kind === "bridge_repaired" &&
          event.actorId === repairWorker.id &&
          (event.time ?? 0) >= damageAtSim - 1e-6
      ) ?? null;
    const repairedAtSim = bridgeRepairedEvent?.time ?? repairedSample.simTime;
    const repairedDiag = bridgeDiagnostics(repairedSample, bridgeSiteId);
    await captureEvidence(
      page,
      {
        id: "bridge-repaired",
        label: "Crossing repaired and reopened by resident work (Overview, HUD hidden)",
        view: "overview",
      },
      state
    );
    const repairTrace = summarizeRepairTrace(
      reader.getEvents(),
      repairWorker,
      bridgeSiteId
    );
    const repairEvents = summarizeEventWindow(
      reader.getEvents(),
      damageAtSim,
      repairedAtSim,
      { includeStart: true, includeEnd: true }
    );
    const repairWorkerEvents = summarizeEventWindow(
      reader.getEvents(),
      damageAtSim,
      repairedAtSim,
      { includeStart: true, includeEnd: true, actorId: repairWorker.id }
    );
    const damageCreditBefore = buildCreditSnapshot(damageStep.beforeSample, null);
    const repairedCredit = buildCreditSnapshot(repairedSample, null);
    const materialsDelta = diffCredit(damageCreditBefore, repairedCredit);
    const storeMaterials = (sample) => {
      let total = 0;
      for (const store of sample?.stores ?? []) {
        total += store.cargo?.materials ?? 0;
      }
      return round(total, 4);
    };
    const repairDurationSeconds = round(repairedAtSim - damageAtSim);
    const damageRepairPhase = {
      damageAtSim: round(damageAtSim),
      assignedAtSim: repairTrace.assignmentAtSim,
      pickupAtSim: repairTrace.pickupAtSim,
      workStartedAtSim: repairTrace.workStartedAtSim,
      repairedAtSim: round(repairedAtSim),
      durationSeconds: repairDurationSeconds,
      wallMs: Date.now() - startedAt,
      repairWorker: {
        id: repairWorker.id,
        name: repairWorker.name,
        species: repairWorker.species,
        siteId: repairSiteIdOf(bridgeSiteId, repairWorker),
        siteKind: "bridge",
        role: "bridge:repair",
        identityKey: repairWorker.identityKey,
      },
      repairSiteId: bridgeSiteId,
      responseDelaySeconds:
        repairTrace.assignmentAtSim !== null
          ? round(repairTrace.assignmentAtSim - damageAtSim)
          : null,
      repairWorkSeconds: repairTrace.repairWorkSeconds,
      decisionStateAtAssignment: repairDecisionState
        ? {
            activity: repairDecisionState.activity,
            task: repairDecisionState.task,
            carried: repairDecisionState.worker?.carried,
            progressSeconds: repairDecisionState.progressSeconds,
          }
        : null,
      travelStateAtCapture: repairTravelState
        ? {
            activity: repairTravelState.activity,
            carried: repairTravelState.worker?.carried,
            carriedTotal: repairTravelState.worker?.carriedTotal,
            travel: repairTravelState.worker?.travel,
            task: repairTravelState.task,
          }
        : null,
      workStateAtCapture: repairWorkState
        ? {
            working: repairWorkState.working,
            progressSeconds: repairWorkState.progressSeconds,
            workSeconds: repairWorkState.workSeconds,
            fraction: repairWorkState.fraction,
            carried: repairWorkState.worker?.carried,
            task: repairWorkState.task,
          }
        : null,
      repairTrace,
      metrics: {
        decisions: repairEvents.decisions,
        travel: repairEvents.travel,
        work: repairEvents.work,
        delivery: repairEvents.delivery,
        eventCount: repairEvents.eventCount,
        overall: repairEvents,
        repairWorker: repairWorkerEvents,
      },
      materials: {
        withdrawnDelta: materialsDelta.withdrawn ?? {},
        consumedDelta: materialsDelta.consumed ?? {},
        withdrawnDeltaMaterials: round(materialsDelta.withdrawn?.materials ?? 0),
        consumedDeltaMaterials: round(materialsDelta.consumed?.materials ?? 0),
        storeMaterialsBefore: storeMaterials(damageStep.beforeSample),
        storeMaterialsAfter: storeMaterials(repairedSample),
        storeStoresAfter: repairedSample.stores,
        ledgerAfter: repairedSample.ledger,
      },
      creditDelta: diffCredit(damageCreditBefore, repairedCredit),
      before: damageAfterDiag,
      after: repairedDiag,
      repairEventsDuringWindow: reader
        .getEvents()
        .filter(
          (event) =>
            (event.time ?? 0) >= damageAtSim - 1e-6 &&
            (event.time ?? 0) <= repairedAtSim + 1e-6
        ),
    };

    // Wait for ordinary work and delivery to resume after repair.
    const resumedWorkSample = await pollUntil(page, reader, {
      label: "ordinary work resuming after crossing repair",
      predicate: (sample) => {
        if (!Number.isFinite(sample.simTime) || sample.simTime <= repairedAtSim + 0.05) {
          return false;
        }
        const workStartedAfterRepair = (actorId) =>
          reader
            .getEvents()
            .some(
              (event) =>
                event.kind === "work_started" &&
                event.actorId === actorId &&
                (event.time ?? 0) > repairedAtSim + 1e-6
            );
        if (resumedRef.current) {
          const ws = workerWorkingState(sample, resumedRef.current);
          if (
            ws &&
            ws.working &&
            ws.site?.kind !== "bridge" &&
            (ws.site?.kind === "garden" || ws.site?.kind === "fishing") &&
            (ws.fraction ?? 0) >= 0.12 &&
            workStartedAfterRepair(resumedRef.current.id)
          ) {
            return true;
          }
        }
        const found = selectResumedWorker(sample, bridgeSiteId);
        if (!found) return false;
        const view = sample.residents?.find(
          (resident) => resident.id === found.id
        );
        if (!view || (view.workProgress ?? 0) < 0.12) return false;
        if (!workStartedAfterRepair(found.id)) return false;
        resumedRef.current = found;
        return true;
      },
      timeoutMs: 120000,
      onSample: recorder.record,
      pollMs: 60,
    });
    const resumedWorker = { ...resumedRef.current };
    const resumedWorkState = workerWorkingState(resumedWorkSample, resumedWorker);
    await captureEvidence(
      page,
      {
        id: "resumed-work",
        label: "Ordinary garden work resuming after the crossing was repaired (HUD hidden)",
        tracked: resumedRef.current,
        distance: 4.3,
      },
      state
    );

    const deliverySample = await pollUntil(page, reader, {
      label: "ordinary delivery continuing after repair",
      predicate: (sample) => {
        if (!Number.isFinite(sample.simTime)) return false;
        return (
          sample.simTime > repairedAtSim + 1e-6 &&
          reader
            .getEvents()
            .some(
              (event) =>
                event.kind === "cargo_delivered" &&
                (event.time ?? 0) > repairedAtSim + 1e-6 &&
                (event.time ?? 0) <= sample.simTime + 0.05
            )
        );
      },
      timeoutMs: 150000,
      onSample: recorder.record,
      pollMs: 60,
    });
    const resumedDeliveryEvent =
      reader
        .getEvents()
        .find(
          (event) =>
            event.kind === "cargo_delivered" &&
            (event.time ?? 0) > repairedAtSim + 1e-6
        ) ?? null;
    const resumedEndSim = Math.max(
      resumedDeliveryEvent?.time ?? deliverySample.simTime,
      resumedWorkSample.simTime
    );
    const resumedSample = (await reader.readSample()) ?? deliverySample;
    const resumedEvents = summarizeEventWindow(
      reader.getEvents(),
      repairedAtSim,
      resumedEndSim,
      { includeStart: false, includeEnd: true }
    );
    const resumedWorkerEvents = summarizeEventWindow(
      reader.getEvents(),
      repairedAtSim,
      resumedEndSim,
      {
        includeStart: false,
        includeEnd: true,
        actorId: resumedWorker.id,
      }
    );
    const resumedPhase = {
      startSim: round(repairedAtSim),
      endSim: round(resumedEndSim),
      wallMs: Date.now() - startedAt,
      resumedWorker: {
        id: resumedWorker.id,
        name: resumedWorker.name,
        species: resumedWorker.species,
        siteId: resumedWorker.workSiteId ?? resumedWorker.siteId ?? null,
        siteKind: resumedWorker.siteKind ?? null,
        role: resumedWorker.role,
        identityKey: resumedWorker.identityKey,
      },
      workObserved: resumedEvents.work > 0 && resumedWorkerEvents.workStarted > 0,
      deliveryObserved:
        resumedEvents.cargoDelivered > 0 && resumedEvents.delivery > 0,
      workStateAtCapture: resumedWorkState
        ? {
            activity: resumedWorkState.activity,
            working: resumedWorkState.working,
            progressSeconds: resumedWorkState.progressSeconds,
            fraction: resumedWorkState.fraction,
            workSiteId: resumedWorkState.worker?.workSiteId,
            workAction: resumedWorkState.worker?.workAction,
          }
        : null,
      metrics: {
        decisions: resumedEvents.decisions,
        travel: resumedEvents.travel,
        work: resumedEvents.work,
        delivery: resumedEvents.delivery,
        eventCount: resumedEvents.eventCount,
        overall: resumedEvents,
        resumedWorker: resumedWorkerEvents,
      },
      creditDelta: diffCredit(
        buildCreditSnapshot(repairedSample, null),
        buildCreditSnapshot(deliverySample, null)
      ),
      deliveryEvent: resumedDeliveryEvent,
      resumedSampleSim: resumedSample.simTime,
    };

    // Pause for an exact-state public Cottage placement edit and reload test.
    await pauseSimulation(page);
    const pausedBeforeEditSample = await reader.readSample();
    const unrelatedCandidates = selectUnrelatedPlaceCells(
      pausedBeforeEditSample,
      bridgeCell,
      preferredUnrelatedCell
    ).slice(0, 6);
    if (unrelatedCandidates.length === 0) {
      throw new Error(
        "no unoccupied walkable Cottage candidate cell was found from live inspection"
      );
    }
    let unrelatedCell = null;
    let unrelatedStep = null;
    const unrelatedCandidateFailures = [];
    for (const candidate of unrelatedCandidates) {
      state.unrelatedCell = candidate;
      const unrelatedWorld = gridCellWorld(
        candidate,
        pausedBeforeEditSample.size ?? 24
      );
      await frameOnWorldTarget(page, unrelatedWorld.x, unrelatedWorld.z, 5.5);
      try {
        const step = await performPointerEdit(page, {
          kind: "place",
          tool: "cottage",
          structureKind: "cottage",
          cell: candidate,
          state,
          stepId: "unrelated-place",
        });
        if (step.changed) {
          unrelatedCell = candidate;
          unrelatedStep = step;
          break;
        }
        unrelatedCandidateFailures.push({
          cell: candidate,
          error: "public Cottage placement did not create the typed placement",
        });
      } catch (error) {
        unrelatedCandidateFailures.push({
          cell: candidate,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (!unrelatedStep || !unrelatedCell) {
      throw new Error(
        `public left-click unrelated Cottage placement did not change any candidate cell (${JSON.stringify(
          unrelatedCandidateFailures
        )})`
      );
    }
    state.unrelatedCell = unrelatedCell;
    const unrelatedExpectedId = `cottage:${unrelatedCell.x},${unrelatedCell.z}`;
    if (
      !(await readHudState(page)).verified
    ) {
      throw new Error("HUD-hidden verification failed before unrelated capture");
    }
    await captureEvidence(
      page,
      {
        id: "unrelated-edit",
        label: "Unrelated public Cottage placement edit while repaired crossing stays open (Overview, HUD hidden)",
        view: "overview",
      },
      state
    );
    const preReloadSample = await reader.readSample();
    const preReloadStorage = await readStorageState(page, storageKey);
    const preReloadSnapshot = snapshotForCompare(preReloadSample);
    const preReloadDiag = bridgeDiagnostics(preReloadSample, bridgeSiteId);
    const preReloadUnrelatedPlacement = placementAtCell(
      preReloadSample,
      unrelatedCell
    );
    if (
      preReloadStorage.villageSave?.tick !== preReloadSample.core?.tick &&
      preReloadStorage.villageSave?.tick !== preReloadSample.core?.tick - 0
    ) {
      gaps.push(
        `isolated save tick ${preReloadStorage.villageSave?.tick} did not exactly match paused pre-reload tick ${preReloadSample.core?.tick}`
      );
    }

    // Intentional reload from the isolated village save.
    await intentionalReloadPage(page);
    const reloadReader = createObservationReader(page);
    const postReloadSample = await reloadReader.readSample();
    if (!postReloadSample) throw new Error("inspection unavailable after reload");
    const postReloadStorage = await readStorageState(page, storageKey);
    const postReloadDiag = bridgeDiagnostics(postReloadSample, bridgeSiteId);
    const postReloadSnapshot = snapshotForCompare(postReloadSample);
    const stateEqual = compareReloadSnapshots(preReloadSnapshot, postReloadSnapshot);
    const reloadSavedEditTypes = postReloadStorage.villageSave?.editTypes ?? [];
    const reloadSavedEdits = postReloadStorage.villageSave?.edits ?? [];
    const reloadLastEdit = reloadSavedEdits.at(-1) ?? null;
    const reloadTypedEditMatches =
      reloadLastEdit?.type === "placeStructure" &&
      reloadLastEdit?.placement?.kind === "cottage" &&
      reloadLastEdit?.placement?.id === unrelatedExpectedId &&
      Array.isArray(reloadLastEdit?.placement?.cells) &&
      reloadLastEdit.placement.cells.some(
        (entry) =>
          entry?.x === unrelatedCell.x && entry?.z === unrelatedCell.z
      );
    const savedPlaceStructure = persistedStructurePlacement(
      postReloadStorage,
      unrelatedExpectedId,
      "cottage",
      unrelatedCell
    );
    const storageRoundTripEqual = deepEqualWithin(
      persistSnapshot(preReloadStorage),
      persistSnapshot(postReloadStorage),
      1e-6
    );
    const crossingPreserved =
      postReloadDiag.bridgeOpen === true &&
      postReloadDiag.graphBridgeOpen === true &&
      postReloadDiag.connected === true &&
      postReloadDiag.coreBridgeEdgePassable === true &&
      postReloadDiag.placementId === preReloadDiag.placementId &&
      postReloadDiag.placementStatus === "open" &&
      postReloadDiag.environmentRevision ===
        preReloadDiag.environmentRevision;
    const repairPreserved =
      postReloadDiag.repairSitePresent === true &&
      (postReloadDiag.bridgeSiteCompleted ?? 0) >= 1 &&
      postReloadDiag.placeHeightAtBridge === 1;
    const postReloadUnrelatedPlacement = placementAtCell(
      postReloadSample,
      unrelatedCell
    );
    const unrelatedPlacementEqual = deepEqualWithin(
      preReloadUnrelatedPlacement,
      postReloadUnrelatedPlacement,
      1e-6
    );
    const unrelatedEditPreserved =
      preReloadUnrelatedPlacement?.kind === "cottage" &&
      preReloadUnrelatedPlacement.id === unrelatedExpectedId &&
      postReloadUnrelatedPlacement?.kind === "cottage" &&
      postReloadUnrelatedPlacement.id === unrelatedExpectedId &&
      unrelatedPlacementEqual;
    const reloadIsolatedSaveUsed =
      postReloadStorage.villageKeyPresent === true &&
      reloadSavedEditTypes.join(",") === "damageBridge,placeStructure" &&
      reloadTypedEditMatches &&
      savedPlaceStructure !== null &&
      postReloadStorage.villageSave?.seed === proofSeed &&
      postReloadStorage.villageSave?.tick === postReloadSample.core?.tick;
    await captureEvidence(
      page,
      {
        id: "reloaded",
        label: "After intentional reload: crossing repaired, typed Cottage placement, and simulation state preserved (Overview, HUD hidden)",
        view: "overview",
      },
      state
    );

    // Continue at 1× after reload to prove ordinary work/delivery persists.
    await resumeSimulation(page);
    const continuedStartSim = postReloadSample.simTime;
    let reloadWorker = null;
    const continuedWorkSample = await pollUntil(page, reloadReader, {
      label: "ordinary work/delivery continuing after reload",
      predicate: (sample) => {
        const newEvents = reloadReader
          .getEvents()
          .filter(
            (event) =>
              (event.time ?? 0) > continuedStartSim + 1e-6 &&
              (event.kind === "work_completed" ||
                event.kind === "cargo_delivered")
          );
        if (newEvents.length === 0) return false;
        const workerView = sample.residents.find(
          (resident) =>
            resident.activity === "working" &&
            (resident.workProgress ?? 0) >= 0.12 &&
            resident.workSiteId &&
            !String(resident.workSiteId).startsWith("bridge:") &&
            !String(resident.workSiteId).startsWith("store:")
        );
        if (!workerView) return false;
        const site = sample.workSites?.find(
          (entry) => entry.id === workerView.workSiteId
        );
        reloadWorker = {
          id: workerView.id,
          name: workerView.name,
          species: workerView.species,
          siteId: workerView.workSiteId,
          siteKind: site?.kind ?? null,
          workSiteId: workerView.workSiteId,
          role: `${site?.kind ?? "work"}:${workerView.workAction ?? "working"}`,
          identityKey: `resident:${workerView.id}`,
        };
        resumedRef.current = reloadWorker;
        return true;
      },
      timeoutMs: 150000,
      onSample: recorder.record,
      pollMs: 60,
    });
    await captureEvidence(
      page,
      {
        id: "reloaded-resumed",
        label: "Ordinary work continuing after reload with crossing still repaired (HUD hidden)",
        tracked: reloadWorker,
        distance: 4.3,
      },
      state
    );
    await pauseSimulation(page);
    const finalSample = await reloadReader.readSample();
    const finalStorage = await readStorageState(page, storageKey);
    const reloadTraceEvents = reloadReader.getEvents();
    const continuedEventsAfter = reloadTraceEvents.filter(
      (event) => (event.time ?? 0) > continuedStartSim + 1e-6
    );
    const continuedSummary = summarizeEventWindow(
      reloadTraceEvents,
      continuedStartSim,
      finalSample.simTime,
      { includeStart: false, includeEnd: true }
    );
    const continuedWorkEvents = continuedEventsAfter.filter(
      (event) =>
        event.kind === "work_completed" || event.kind === "cargo_delivered"
    );
    const finalDiag = bridgeDiagnostics(finalSample, bridgeSiteId);
    const reloadEditLogWiped =
      (preReloadStorage.villageSave?.editTypes?.length ?? 0) > 0 &&
      (postReloadStorage.villageSave?.editTypes?.length ?? 0) === 0 &&
      postReloadStorage.villageSave?.tick ===
        preReloadStorage.villageSave?.tick;
    if (reloadEditLogWiped) {
      gaps.push(
        `Isolated reload lost the recorded edit log: the save held [${
          (preReloadStorage.villageSave?.editTypes ?? []).join(",")
        }] before reload, but after reload the same saved tick held an empty edit list and the world reset to a fresh state stepped to that tick. The restored runtime replays saved edits without repopulating its edit log, so the React StrictMode effect cleanup / dispose persist overwrites the save with an empty edit list. This is a runtime/storage restore defect; the proof does not synthesize state or edit production code to hide it.`
      );
    }
    const reloadPhase = {
      performed: true,
      intentional: true,
      savedEditTypes: reloadSavedEditTypes,
      savedPlaceStructure,
      savedTick: postReloadStorage.villageSave?.tick ?? null,
      savedSeed: postReloadStorage.villageSave?.seed ?? null,
      savedPlaceRevision:
        postReloadStorage.villageSave?.placeRevision ?? null,
      savedAppliedCompletionIds:
        postReloadStorage.villageSave?.appliedCompletionIds ?? [],
      savedPlacementStatuses:
        postReloadStorage.villageSave?.placementStatuses ?? [],
      saveEditLogWipedOnReload: reloadEditLogWiped,
      preReload: {
        simTime: preReloadSample.simTime,
        tick: preReloadSample.core?.tick ?? null,
        bridge: preReloadDiagSnapshot(preReloadSample, bridgeSiteId, unrelatedCell),
        storage: compactStorage(preReloadStorage),
      },
      postReload: {
        simTime: postReloadSample.simTime,
        tick: postReloadSample.core?.tick ?? null,
        bridge: preReloadDiagSnapshot(postReloadSample, bridgeSiteId, unrelatedCell),
        storage: compactStorage(postReloadStorage),
        hudHiddenVerified: (await readHudState(page)).verified,
      },
      stateEqual,
      storageRoundTripEqual,
      crossingPreserved,
      repairPreserved,
      unrelatedEditPreserved,
      unrelatedPlacement: postReloadUnrelatedPlacement,
      unrelatedPlacementEqual,
      isolatedSaveUsed: reloadIsolatedSaveUsed,
      legacyUntouched:
        preReloadStorage.legacyUntouched === true &&
        postReloadStorage.legacyUntouched === true &&
        finalStorage.legacyUntouched === true,
      continued: {
        startSim: round(continuedStartSim),
        endSim: round(finalSample.simTime),
        recoveredWorkAfterReload: continuedWorkEvents.length > 0,
        workCompletionOrDeliveryEvents: continuedWorkEvents.length,
        eventSummary: continuedSummary,
        creditDelta: diffCredit(
          buildCreditSnapshot(postReloadSample, null),
          buildCreditSnapshot(finalSample, null)
        ),
        bridgeStillOpen:
          finalDiag.bridgeOpen === true &&
          finalDiag.graphBridgeOpen === true &&
          finalDiag.connected === true &&
          finalDiag.coreBridgeEdgePassable === true,
        repairSiteStillPresent: finalDiag.repairSitePresent === true,
        unrelatedEditStillPresent:
          placementAtCell(finalSample, unrelatedCell)?.kind === "cottage" &&
          placementAtCell(finalSample, unrelatedCell)?.id ===
            unrelatedExpectedId,
        deliveryCountAfterReload: continuedSummary.cargoDelivered,
        eventsAfterReload: continuedEventsAfter,
      },
      finalStorage: compactStorage(finalStorage),
    };

    const mainTraceEvents = reader.getEvents();
    const resumedTrace = resumedRef.current
      ? summarizeVillageTrace(mainTraceEvents, {
          ...resumedWorker,
          workSiteId: resumedWorker.siteId,
        })
      : null;
    const baselineTrace = summarizeVillageTrace(mainTraceEvents, baselineTracked);
    const initialCredit = buildCreditSnapshot(setupSample, null);
    const finalCredit = buildCreditSnapshot(finalSample, null);
    const durableChanges = [];
    if ((finalCredit.ledgerProducedTotal ?? 0) > (initialCredit.ledgerProducedTotal ?? 0)) {
      durableChanges.push(
        `ledger produced ${initialCredit.ledgerProducedTotal} -> ${finalCredit.ledgerProducedTotal}`
      );
    }
    if ((finalCredit.ledgerDeliveredTotal ?? 0) > (initialCredit.ledgerDeliveredTotal ?? 0)) {
      durableChanges.push(
        `ledger delivered ${initialCredit.ledgerDeliveredTotal} -> ${finalCredit.ledgerDeliveredTotal}`
      );
    }
    if ((finalCredit.deliveries ?? 0) > (initialCredit.deliveries ?? 0)) {
      durableChanges.push(
        `deliveries ${initialCredit.deliveries} -> ${finalCredit.deliveries}`
      );
    }
    if ((finalCredit.withdrawn?.materials ?? 0) > 0) {
      durableChanges.push(
        `materials withdrawn ${finalCredit.withdrawn.materials} (repair cost)`
      );
    }
    if ((finalCredit.consumed?.materials ?? 0) > 0) {
      durableChanges.push(
        `materials consumed ${finalCredit.consumed.materials} (repair work)`
      );
    }
    if (consoleWarnings.length > 0) {
      gaps.push(`non-fatal dev console warning(s) observed: ${consoleWarnings[0]}`);
    }
    gaps.push(
      "Human readability/understanding was not measured (always unknown); automated camera projection/occlusion probes certify geometric visibility only, not spectator comprehension."
    );
    const durabilityEvents = mainTraceEvents.filter(
      (event) =>
        (event.time ?? 0) >= damageAtSim - 1e-6
    );
    const report = {
      kind: VILLAGE_PROOF_KIND,
      version: VILLAGE_PROOF_VERSION,
      generatedAt: new Date().toISOString(),
      attempt,
      mode: "village",
      baseUrl,
      url: targetUrl,
      viewport: { width, height, deviceScaleFactor: 1 },
      launch: {
        headless: !headed,
        channel: launchChannel ?? "bundled-chromium",
        gpu: useGpu,
      },
      fixture: {
        path: fixture.path,
        seed: fixture.seed,
        preset: fixture.preset,
        layout: layoutId,
        expectedHeights: fixture.heights,
        expectedTrees: fixture.expectedTreeCount,
        disclosure: fixture.disclosure,
      },
      clock: {
        playback: "1x-live",
        simSpeed: 1,
        fixedStepSeconds: finalSample?.core?.fixedStepSeconds ?? 0.02,
        pausedOnlyForCaptures: true,
        pausedForUnrelatedEditAndReloadComparison: true,
        fastForwardUsed: false,
        simulationInterventionUsed: false,
        teleportUsed: false,
        disclosure:
          "The live village runtime runs on its fixed 0.02s clock at normal 1× playback (`1×` public button). Short public Pause moments are used for HUD-hidden captures, for the exact-state unrelated Cottage placement comparison, and for demolition reload comparison. The damage and demolition edits are real public Crossing-tool canvas pointer actions, and the unrelated edit is a real public Cottage-tool canvas pointer action; no core command, scenario setter, fixture state, teleport or synthetic time step is injected into the simulation.",
      },
      isolation: {
        storageKey,
        legacyKeys: [LEGACY_PLACE_STORAGE_KEY, LEGACY_SIM_STORAGE_KEY],
        legacySentinels: {
          place: LEGACY_PLACE_SENTINEL,
          sim: LEGACY_SIM_SENTINEL,
        },
        legacyUntouchedThroughout:
          setup.initialStorage.legacyUntouched === true &&
          damageStep.storage.legacyUntouched === true &&
          unrelatedStep.storage.legacyUntouched === true &&
          reloadPhase.legacyUntouched === true &&
          finalStorage.legacyUntouched === true,
        finalStorage: compactStorage(finalStorage),
      },
      reproducibility: {
        seed: proofSeed,
        preset: fixture.preset,
        layout: {
          id: layoutId,
          fixturePath: fixture.path,
          fingerprint: setup.layoutFingerprint,
          placementId: setup.bridgeSiteId ?? null,
          bridgeCell: { x: bridgeCell.x, z: bridgeCell.z },
          unrelatedCell: { x: unrelatedCell.x, z: unrelatedCell.z },
          heightsCount: fixture.heights,
          treeCount: fixture.expectedTreeCount,
        },
        clock: {
          playback: "1x-live",
          fixedStepSeconds: finalSample?.core?.fixedStepSeconds ?? 0.02,
          durationSim: round(finalSample.simTime),
        },
        commands: [
          {
            branch: "treatment",
            atSim: round(damageAtSim),
            kind: "map-edit",
            method: "public-ui-canvas-pointer",
            tool: "crossing",
            action: "right-click",
            cell: { x: bridgeCell.x, z: bridgeCell.z },
            expectedEffect: "damage crossing while retaining repair site",
          },
          {
            branch: "treatment",
            atSim: round(unrelatedStep.beforeAtSim),
            kind: "map-edit",
            method: "public-ui-canvas-pointer",
            tool: unrelatedStep.tool,
            structureKind: "cottage",
            action: "left-click",
            cell: { x: unrelatedCell.x, z: unrelatedCell.z },
            expectedEffect:
              "place a typed Cottage through the public Cottage tool while preserving the repaired crossing",
          },
          {
            branch: "treatment",
            atSim: round(preReloadSample.simTime),
            kind: "reload",
            method: "intentional-isolated-save-reload",
            action: "reload",
            expectedEffect:
              "preserve repaired crossing, typed Cottage placement and simulation state",
          },
        ],
        control: {
          branch: "control",
          commands: [],
        },
      },
      setup,
      trackedWorker: {
        id: baselineTracked.id,
        name: baselineTracked.name,
        species: baselineTracked.species,
        siteId: baselineTracked.workSiteId ?? baselineTracked.siteId ?? null,
        siteKind: baselineTracked.siteKind ?? null,
        role: baselineTracked.role,
        identityKey: baselineTracked.identityKey,
        finalSiteId: resumedRef.current?.workSiteId ?? null,
        finalSiteKind: resumedRef.current?.siteKind ?? null,
      },
      mapEdits: {
        damage: {
          ...stripEditStep(damageStep),
          target: {
            x: bridgeCell.x,
            z: bridgeCell.z,
            world: gridCellWorld(bridgeCell, 24),
            bridgeId: bridgeCell.bridgeId ?? bridgeSiteId,
            source: bridgeCell.source,
          },
        },
        unrelatedPlace: {
          ...stripEditStep(unrelatedStep),
          cell: { x: unrelatedCell.x, z: unrelatedCell.z },
          world: gridCellWorld(unrelatedCell, 24),
          bridgeStillOpen:
            unrelatedStep.after.bridgeOpen === true &&
            (repairedDiag.bridgeOpen === true),
          connectedAfter: unrelatedStep.after.connected === true,
          repairSitePreserved:
            unrelatedStep.after.repairSitePresent === true &&
            unrelatedStep.after.bridgeSitePassable === true,
          storage: unrelatedStep.storage,
          storagePersisted: unrelatedStep.storagePersisted,
        },
      },
      phases: {
        baseline: baselinePhase,
        damageRepair: damageRepairPhase,
        resumed: resumedPhase,
        reload: reloadPhase,
      },
      captures,
      timeline: recorder.rows,
      trace: mainTraceEvents,
      traceAfterDamageCount: durabilityEvents.length,
      reloadTrace: reloadPhase.continued.eventsAfterReload,
      workerTrace: baselineTrace,
      repairTrace,
      resumedTrace,
      visibilityVsReadability: {
        automatedVisibility: [],
        humanReadability: "unknown",
        caveat:
          "The harness certifies camera projection, raycast occlusion probes, identity continuity, separate decision/travel/work/delivery event counts, frame ordering and HUD-hidden PNGs. It cannot certify human readability, recognition, or understanding of why events changed; inspect saved frames without captions.",
      },
      video: videoInfo,
      pageErrors,
      consoleErrors,
      consoleWarnings,
      wallMs: Date.now() - startedAt,
      durableChanges,
      initialCredit,
      finalCredit,
      finalStores: finalSample.stores,
      finalLedger: finalSample.ledger,
      finalBridge: finalDiag,
      finalPlaceHeights: finalSample.place?.heights ?? {},
      failures: [],
      gaps,
      reportSamples: {
        timelineCount: recorder.rows.length,
        eventCount: mainTraceEvents.length,
        reloadEventCount: reloadTraceEvents.length,
      },
    };
    await state.assertNoUnexpectedReload("end of treatment");
    return {
      report,
      context,
      page,
      video,
      videoInfo,
    };
  } catch (error) {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
    throw error;
  }
}

function repairSiteIdOf(bridgeSiteId) {
  return bridgeSiteId;
}

function preReloadDiagSnapshot(sample, bridgeSiteId, unrelatedCell = UNRELATED_CELL) {
  const diag = bridgeDiagnostics(sample, bridgeSiteId);
  const unrelatedPlacement = placementAtCell(sample, unrelatedCell);
  return {
    bridgeOpen: diag.bridgeOpen,
    graphBridgeOpen: diag.graphBridgeOpen,
    connected: diag.connected,
    placementId: diag.placementId,
    placementStatus: diag.placementStatus,
    environmentRevision: diag.environmentRevision,
    appliedCompletionIds: diag.appliedCompletionIds,
    pendingCompletionIds: diag.pendingCompletionIds,
    repairSitePresent: diag.repairSitePresent,
    coreBridgeEdgePresent: diag.coreBridgeEdgePresent,
    coreBridgeEdgePassable: diag.coreBridgeEdgePassable,
    bridgeSiteCompleted: diag.bridgeSiteCompleted,
    placeHeightAtBridge: diag.placeHeightAtBridge,
    placeHeightAtUnrelatedCell: cellHeight(sample, unrelatedCell),
    unrelatedPlacement,
    unrelatedPlacementKind: unrelatedPlacement?.kind ?? null,
    unrelatedPlacementId: unrelatedPlacement?.id ?? null,
  };
}

// ---------------------------------------------------------------------------
// Demolition branch
// ---------------------------------------------------------------------------

async function runDemolition(browser, attempt, treatmentReport) {
  const runToken = `demolition:${attempt}:${Date.now()}`;
  const { context, page, consoleErrors, consoleWarnings, pageErrors } =
    await openIsolatedPage(browser, {
      runToken,
      recordVideo: false,
      villageKey: storageKey,
    });
  const startedAt = Date.now();
  const captures = [];
  const gaps = [];
  const reader = createObservationReader(page);
  const trackedRef = { current: null };
  const recorder = makeTimelineRecorder(trackedRef);
  const state = {
    captures,
    consoleErrors,
    consoleWarnings,
    pageErrors,
    startedAt,
    runToken,
    reader,
    trackedRef,
    timeline: recorder,
    recordTimeline: recorder.record,
    assertNoUnexpectedReload: (stage) => assertNoUnexpectedReload(page, stage),
    bridgeCell: null,
    bridgeSiteId: null,
  };
  try {
    const hudInitial = await readHudState(page);
    if (!hudInitial.verified) {
      throw new Error("HUD-hidden mode did not verify in demolition branch");
    }
    const setupSample = await reader.readSample();
    if (!setupSample) throw new Error("demolition initial inspection unavailable");
    const initialStorage = await readStorageState(page, storageKey);
    const bridgeCell = resolveBridgeCell(setupSample, targetBridgeCell);
    if (!bridgeCell) throw new Error("demolition could not resolve bridge cell");
    const bridgeSiteId = resolveBridgeSiteId(setupSample, bridgeCell);
    const initialDemolitionDiag = bridgeDiagnostics(setupSample, bridgeSiteId);
    const targetProjectSiteId = `project:${bridgeSiteId}`;
    const targetEdgeId =
      initialDemolitionDiag?.coreBridgeEdgeId ?? `edge:${bridgeSiteId}`;
    state.bridgeCell = bridgeCell;
    state.bridgeSiteId = bridgeSiteId;
    const targetSiteRef = (event) => {
      if (!event) return false;
      const siteId = String(event.siteId ?? "");
      const edgeId = String(event.edgeId ?? "");
      return (
        siteId === bridgeSiteId ||
        siteId === targetProjectSiteId ||
        edgeId === targetEdgeId ||
        edgeId === bridgeSiteId
      );
    };
    const targetProjectSitePresent = (sample) => {
      const workSites = sample?.workSites ?? [];
      if (workSites.some((site) => site?.id === targetProjectSiteId)) {
        return true;
      }
      const coreSites = sample?.core?.sites ?? sample?.sites ?? [];
      return coreSites.some((site) => site?.id === targetProjectSiteId);
    };
    const DEMOLITION_TARGET_ACTIVITY_KINDS = new Set([
      "task_assigned",
      "task_completed",
      "work_started",
      "work_completed",
      "project_demand",
      "project_selected",
      "project_completed",
      "bridge_repaired",
      "commitment_reserved",
      "commitment_fulfilled",
    ]);
    if (
      setupSample.mode !== "village" ||
      setupSample.seed !== proofSeed ||
      setupSample.preset !== fixture.preset ||
      setupSample.simSpeed !== 0
    ) {
      throw new Error("demolition setup mismatch");
    }
    if (!initialStorage.legacyUntouched) {
      throw new Error("demolition branch legacy sentinels were modified at setup");
    }
    const setup = {
      mode: setupSample.mode,
      seed: setupSample.seed,
      preset: setupSample.preset,
      simSpeed: setupSample.simSpeed,
      elapsedSeconds: setupSample.simTime,
      bridgeCell,
      bridgeSiteId,
      bridgeOpen: setupSample.bridgeOpen,
      graph: setupSample.graph,
      layoutFingerprint: layoutFingerprintFromSample(setupSample),
      initialStorage: compactStorage(initialStorage),
      initialHudHiddenVerified: hudInitial.verified,
    };
    await resumeSimulation(page);
    // Let ordinary 1× work start so the shift+right-click edit happens live.
    await pollUntil(page, reader, {
      label: "demolition baseline ordinary work",
      predicate: (sample) => {
        if (!trackedRef.current) {
          const found = selectTrackedWorker(sample);
          if (found) trackedRef.current = found;
        }
        if (!trackedRef.current) return false;
        Object.assign(
          trackedRef.current,
          updateTrackedWorker(trackedRef.current, sample)
        );
        const ws = workerWorkingState(sample, trackedRef.current);
        return Boolean(ws?.working || (sample.simTime ?? 0) >= 1.2);
      },
      timeoutMs: 90000,
      onSample: recorder.record,
      pollMs: 80,
    });
    await frameOverview(page);
    await waitForSimSpeed(page, 1);
    const demolitionStep = await performPointerEdit(page, {
      kind: "demolish",
      cell: bridgeCell,
      state,
      stepId: "demolish",
    });
    const demoEvents = reader.getEvents();
    const demoGraphReplaced =
      [...demoEvents]
        .reverse()
        .find(
          (event) =>
            event.kind === "graph_replaced" &&
            event.actorId === "player" &&
            (event.time ?? 0) >= (demolitionStep.beforeAtSim ?? 0) - 1e-6
        ) ?? null;
    const demoAtSim =
      demoGraphReplaced?.time ?? demolitionStep.beforeAtSim ?? 0;
    if (!demolitionStep.changed) {
      throw new Error("public Shift+right-click demolition did not remove the crossing");
    }
    if (demolitionStep.after.repairSitePresent !== false) {
      throw new Error("demolition unexpectedly retained a repair site");
    }
    if (demolitionStep.after.coreBridgeEdgePresent !== false) {
      throw new Error("demolition unexpectedly retained a bridge edge");
    }
    await captureEvidence(
      page,
      {
        id: "demolition-removed",
        label: "Demolished crossing after public Shift+right-click: no repair site retained (Overview, HUD hidden)",
        view: "overview",
      },
      state
    );
    const windowStartSample =
      (await reader.readSample()) ?? demolitionStep.afterSample;
    const windowStartCredit = buildCreditSnapshot(demolitionStep.beforeSample, null);
    let repairSiteSeen = false;
    let targetProjectSiteSeen = false;
    let bridgeOpenSeen = false;
    const watch = await pollFor(page, reader, {
      label: "demolition observation window (no repair)",
      predicate: (sample) => {
        const diag = bridgeDiagnostics(sample, bridgeSiteId);
        if (diag.repairSitePresent === true) repairSiteSeen = true;
        if (targetProjectSitePresent(sample)) targetProjectSiteSeen = true;
        if (diag.bridgeOpen === true) bridgeOpenSeen = true;
        return (
          Number.isFinite(sample.simTime) &&
          sample.simTime - demoAtSim >= 14
        );
      },
      onSample: (sample) => {
        recorder.record(sample);
        const diag = bridgeDiagnostics(sample, bridgeSiteId);
        if (diag.repairSitePresent === true) repairSiteSeen = true;
        if (targetProjectSitePresent(sample)) targetProjectSiteSeen = true;
        if (diag.bridgeOpen === true) bridgeOpenSeen = true;
      },
      timeoutMs: 180000,
      pollMs: 80,
    });
    const windowEndSample =
      watch.sample ?? (await reader.readSample()) ?? windowStartSample;
    const windowEndSim = windowEndSample.simTime;
    const windowEvents = summarizeEventWindow(
      reader.getEvents(),
      demoAtSim,
      windowEndSim,
      { includeStart: true, includeEnd: true }
    );
    const windowEndDiag = bridgeDiagnostics(windowEndSample, bridgeSiteId);
    const demoCreditDelta = diffCredit(
      windowStartCredit,
      buildCreditSnapshot(windowEndSample, null)
    );
    const materialsWithdrawnDelta = round(
      demoCreditDelta.withdrawn?.materials ?? 0
    );
    const materialsConsumedDelta = round(
      demoCreditDelta.consumed?.materials ?? 0
    );
    const windowEventList = reader
      .getEvents()
      .filter(
        (event) =>
          (event.time ?? 0) >= demoAtSim - 1e-6 &&
          (event.time ?? 0) <= windowEndSim + 1e-6
      );
    const targetActivityEvents = windowEventList.filter(
      (event) =>
        targetSiteRef(event) &&
        DEMOLITION_TARGET_ACTIVITY_KINDS.has(event.kind)
    );
    const targetMaterialEvents = targetActivityEvents.filter(
      (event) => Number(event.cargo?.materials ?? 0) > 0
    );
    const nonTargetProjectEvents = windowEventList.filter(
      (event) =>
        String(event.siteId ?? "").startsWith("project:") &&
        !targetSiteRef(event)
    );
    const nonTargetProjectMaterialEvents = nonTargetProjectEvents.filter(
      (event) => Number(event.cargo?.materials ?? 0) > 0
    );
    const nonTargetProjectMaterialSiteIds = [
      ...new Set(nonTargetProjectMaterialEvents.map((event) => event.siteId)),
    ].sort();
    const repairWorkStartedEvents = windowEventList.filter(
      (event) =>
        event.kind === "work_started" &&
        (targetSiteRef(event) ||
          String(event.siteId ?? "").startsWith("bridge:") ||
          /repair_edge/i.test(event.summary ?? ""))
    ).length;
    const bridgeRepairedEvents = windowEventList.filter(
      (event) => event.kind === "bridge_repaired"
    ).length;
    await pauseSimulation(page);
    const preDemoReloadSample = await reader.readSample();
    const preDemoReloadStorage = await readStorageState(page, storageKey);
    await captureEvidence(
      page,
      {
        id: "demolition-later",
        label: "Demolished crossing remains permanently removed while reachable-side work continues (HUD hidden)",
        view: "overview",
      },
      state
    );
    await intentionalReloadPage(page);
    const reloadReader = createObservationReader(page);
    const postDemoReloadSample = await reloadReader.readSample();
    const postDemoReloadStorage = await readStorageState(page, storageKey);
    const postDemoDiag = bridgeDiagnostics(postDemoReloadSample, bridgeSiteId);
    const reloadEditTypes = postDemoReloadStorage.villageSave?.editTypes ?? [];
    await captureEvidence(
      page,
      {
        id: "demolition-reloaded",
        label: "After reload: demolished crossing and absent repair site preserved (Overview, HUD hidden)",
        view: "overview",
      },
      state
    );
    const demoReloadEditLogWiped =
      (preDemoReloadStorage.villageSave?.editTypes?.length ?? 0) > 0 &&
      (postDemoReloadStorage.villageSave?.editTypes?.length ?? 0) === 0 &&
      postDemoReloadStorage.villageSave?.tick ===
        preDemoReloadStorage.villageSave?.tick;
    if (demoReloadEditLogWiped) {
      gaps.push(
        "Demolition reload hit the same isolated-save edit-log wipe: the demolish record was present before reload but after reload the same saved tick held an empty edit list and a fresh open crossing. Reported as a real runtime storage restore defect; no production edits were made."
      );
    }
    const demolitionReload = {
      performed: true,
      savedEditTypes: reloadEditTypes,
      savedTick: postDemoReloadStorage.villageSave?.tick ?? null,
      restoredTick: postDemoReloadSample.core?.tick ?? null,
      preReloadSim: preDemoReloadSample.simTime,
      postReloadSim: postDemoReloadSample.simTime,
      saveEditLogWipedOnReload: demoReloadEditLogWiped,
      crossingRemainsClosed:
        postDemoDiag.bridgeOpen === false &&
        postDemoDiag.graphBridgeOpen === false,
      repairSiteRemainsAbsent:
        postDemoDiag.repairSitePresent === false &&
        postDemoDiag.coreBridgeEdgePresent === false &&
        postDemoDiag.coreBridgeEdgePassable === false,
      targetProjectSiteRemainsAbsent:
        targetProjectSitePresent(postDemoReloadSample) === false,
      placeHeightAtBridge: postDemoDiag.placeHeightAtBridge,
      legacyUntouched:
        initialStorage.legacyUntouched === true &&
        demolitionStep.storage.legacyUntouched === true &&
        preDemoReloadStorage.legacyUntouched === true &&
        postDemoReloadStorage.legacyUntouched === true,
      storage: compactStorage(postDemoReloadStorage),
    };
    const distinctFromDamage =
      treatmentReport?.mapEdits?.damage?.after?.repairSitePresent === true &&
      treatmentReport?.mapEdits?.damage?.after?.coreBridgeEdgePresent === true &&
      demolitionStep.after.repairSitePresent === false &&
      demolitionStep.after.coreBridgeEdgePresent === false;
    if (consoleWarnings.length > 0) {
      gaps.push(`demolition console warning: ${consoleWarnings[0]}`);
    }
    return {
      performed: true,
      setup,
      trackedWorker: trackedRef.current
        ? {
            id: trackedRef.current.id,
            name: trackedRef.current.name,
            species: trackedRef.current.species,
            siteId: trackedRef.current.workSiteId ?? trackedRef.current.siteId ?? null,
            siteKind: trackedRef.current.siteKind ?? null,
            identityKey: trackedRef.current.identityKey,
          }
        : null,
      edit: {
        ...stripEditStep(demolitionStep),
        target: {
          x: bridgeCell.x,
          z: bridgeCell.z,
          world: gridCellWorld(bridgeCell, 24),
          bridgeId: bridgeCell.bridgeId ?? bridgeSiteId,
          source: bridgeCell.source,
        },
      },
      distinctFromDamage,
      window: {
        startSim: round(demoAtSim),
        endSim: round(windowEndSim),
        durationSeconds: round(windowEndSim - demoAtSim),
        bridgeRepairedEvents,
        repairWorkStartedEvents,
        repairSiteSeenDuringWindow: repairSiteSeen || windowEndDiag.repairSitePresent === true,
        targetProjectSiteSeenDuringWindow:
          targetProjectSiteSeen ||
          targetProjectSitePresent(windowEndSample) ||
          targetProjectSitePresent(windowStartSample),
        targetSiteActivityEvents: targetActivityEvents.length,
        targetMaterialEventCount: targetMaterialEvents.length,
        targetProjectSiteId,
        targetEdgeId,
        nonTargetProjectMaterialEvents:
          nonTargetProjectMaterialEvents.length,
        nonTargetProjectMaterialSiteIds,
        nonTargetProjectSiteIds: [
          ...new Set(
            nonTargetProjectEvents
              .map((event) => event.siteId)
              .filter(Boolean)
          ),
        ].sort(),
        bridgeOpenSeenDuringWindow: bridgeOpenSeen,
        bridgeOpenAtEnd: windowEndDiag.bridgeOpen === true,
        materialsWithdrawnDelta,
        materialsConsumedDelta,
        creditDelta: demoCreditDelta,
        workEvents: windowEvents.work,
        deliveryEvents: windowEvents.delivery,
        eventSummary: windowEvents,
        reachableSideEvents: windowEventList.filter(
          (event) =>
            event.kind === "work_completed" ||
            event.kind === "cargo_delivered"
        ),
        endBridge: preReloadDiagSnapshot(windowEndSample, bridgeSiteId),
      },
      reload: demolitionReload,
      captures,
      pageErrors,
      consoleErrors,
      consoleWarnings,
      timeline: recorder.rows,
      trace: reader.getEvents(),
      gaps,
      wallMs: Date.now() - startedAt,
    };
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Paired no-edit control
// ---------------------------------------------------------------------------

async function runControl(browser, treatmentReport, attempt) {
  const runToken = `control:${attempt}:${Date.now()}`;
  const { context, page, consoleErrors, consoleWarnings, pageErrors } =
    await openIsolatedPage(browser, {
      runToken,
      recordVideo: false,
      villageKey: storageKey,
    });
  const reader = createObservationReader(page);
  const trackedRef = { current: null };
  const recorder = makeTimelineRecorder(trackedRef);
  const captures = [];
  const gaps = [];
  const state = {
    captures,
    consoleErrors,
    consoleWarnings,
    pageErrors,
    startedAt: Date.now(),
    runToken,
    reader,
    trackedRef,
    timeline: recorder,
    recordTimeline: recorder.record,
    assertNoUnexpectedReload: (stage) => assertNoUnexpectedReload(page, stage),
    bridgeCell: null,
    bridgeSiteId: null,
  };
  try {
    const hud = await readHudState(page);
    if (!hud.verified) throw new Error("control HUD-hidden did not verify");
    const setupSample = await reader.readSample();
    if (!setupSample) throw new Error("control village inspection unavailable");
    const initialStorage = await readStorageState(page, storageKey);
    const bridgeCell = resolveBridgeCell(setupSample, targetBridgeCell);
    const bridgeSiteId = resolveBridgeSiteId(setupSample, bridgeCell);
    state.bridgeCell = bridgeCell;
    state.bridgeSiteId = bridgeSiteId;
    const setup = {
      mode: setupSample.mode,
      seed: setupSample.seed,
      preset: setupSample.preset,
      elapsedSeconds: setupSample.simTime,
      simSpeed: setupSample.simSpeed,
      bridgeOpen: setupSample.bridgeOpen,
      layoutFingerprint: layoutFingerprintFromSample(setupSample),
      initialStorage: compactStorage(initialStorage),
      initialHudHiddenVerified: hud.verified,
    };
    if (
      setup.mode !== "village" ||
      setup.seed !== proofSeed ||
      setup.preset !== fixture.preset ||
      setup.simSpeed !== 0
    ) {
      throw new Error(`control setup mismatch (${JSON.stringify(setup)})`);
    }
    await resumeSimulation(page);
    await pollUntil(page, reader, {
      label: "control tracked ordinary worker",
      predicate: (sample) => {
        if (!trackedRef.current) {
          const found = selectTrackedWorker(sample);
          if (found) trackedRef.current = found;
        }
        if (!trackedRef.current) return false;
        Object.assign(
          trackedRef.current,
          updateTrackedWorker(trackedRef.current, sample)
        );
        const ws = workerWorkingState(sample, trackedRef.current);
        return Boolean(ws?.working && (ws.progressSeconds ?? 0) >= 0.12);
      },
      timeoutMs: 90000,
      onSample: recorder.record,
      pollMs: 80,
    });
    await captureEvidence(
      page,
      {
        id: "control-normal-work",
        label: "Same-seed no-edit control: resident performing ordinary work at 1× (HUD hidden)",
        tracked: trackedRef.current,
        distance: 4.4,
      },
      state
    );
    const durationSim = Math.max(
      1,
      treatmentReport?.phases?.reload?.continued?.endSim ??
        treatmentReport?.phases?.resumed?.endSim ??
        1
    );
    const finalWait = await pollFor(page, reader, {
      label: `paired no-edit control through ${round(durationSim, 2)}s`,
      predicate: (sample) =>
        Number.isFinite(sample.simTime) && sample.simTime >= durationSim - 0.02,
      onSample: recorder.record,
      timeoutMs: Math.min(timeoutMs, 480000),
      pollMs: 80,
    });
    await pauseSimulation(page);
    const finalSample = (await reader.readSample()) ?? finalWait.sample;
    const finalStorage = await readStorageState(page, storageKey);
    const traceEvents = reader.getEvents();
    const controlTracked = trackedRef.current;
    const workerTrace = summarizeVillageTrace(traceEvents, controlTracked);
    const controlSnapshot = {
      performed: true,
      mode: "village",
      fixturePath: fixture.path,
      fixtureSeed: proofSeed,
      fixturePreset: fixture.preset,
      seed: setup.seed,
      preset: setup.preset,
      clock: "1x-live",
      setup,
      durationSim: round(finalSample?.simTime ?? durationSim),
      timedOut: finalWait.timedOut,
      trackedWorker: controlTracked
        ? {
            id: controlTracked.id,
            name: controlTracked.name,
            species: controlTracked.species,
            siteId: controlTracked.workSiteId ?? controlTracked.siteId ?? null,
            siteKind: controlTracked.siteKind ?? null,
            role: controlTracked.role,
            identityKey: controlTracked.identityKey,
          }
        : null,
      capture: captures.find((entry) => entry.id === "control-normal-work") ?? null,
      timeline: recorder.rows,
      events: traceEvents,
      finalCredit: buildCreditSnapshot(finalSample, controlTracked),
      finalStores: finalSample?.stores ?? [],
      finalLedger: finalSample?.ledger ?? null,
      finalBridgeOpen: finalSample?.bridgeOpen === true,
      finalBridge: bridgeDiagnostics(finalSample, bridgeSiteId),
      finalPlaceHeightsAtBridge: finalSample?.place?.heights ?? null,
      workerTrace,
      eventCount: traceEvents.length,
      persistent: {
        villageSavePresent: finalStorage.villageKeyPresent,
        villageSave: finalStorage.villageSave,
        legacyUntouched:
          initialStorage.legacyUntouched === true &&
          finalStorage.legacyUntouched === true,
        legacyPlaceUntouched: finalStorage.legacyPlaceUntouched,
        legacySimUntouched: finalStorage.legacySimUntouched,
        storage: compactStorage(finalStorage),
      },
      pageErrors,
      consoleErrors,
      consoleWarnings,
      gaps,
    };
    return controlSnapshot;
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

function buildPairedComparison(report, control) {
  const phases = report.phases;
  const boundaries = {
    baseline: {
      startSim: 0,
      endSim: phases.baseline.endSim,
      endInclusive: false,
    },
    repairResponse: {
      startSim: phases.baseline.endSim,
      endSim: phases.damageRepair.repairedAtSim,
      endInclusive: true,
    },
    resumed: {
      startSim: phases.damageRepair.repairedAtSim,
      endSim: phases.resumed.endSim,
      endInclusive: true,
    },
    afterEdit: {
      startSim: phases.resumed.endSim,
      endSim: phases.reload.continued.endSim,
      endInclusive: true,
    },
  };
  const treatmentCreditByWindow = {
    baseline: phases.baseline.creditDelta,
    repairResponse: phases.damageRepair.creditDelta,
    resumed: phases.resumed.creditDelta,
    afterEdit: phases.reload.continued.creditDelta,
  };
  const treatmentAllEvents = mergeTraceEvents(
    report.trace ?? [],
    report.reloadTrace ?? []
  );
  const windows = {};
  for (const [name, boundary] of Object.entries(boundaries)) {
    const treatmentEvents = summarizeEventWindow(
      treatmentAllEvents,
      boundary.startSim,
      boundary.endSim,
      {
        includeStart: true,
        includeEnd: boundary.endInclusive,
        excludeIdleTrace: true,
      }
    );
    const controlEvents = summarizeEventWindow(
      control.events,
      boundary.startSim,
      boundary.endSim,
      {
        includeStart: true,
        includeEnd: boundary.endInclusive,
        excludeIdleTrace: true,
      }
    );
    windows[name] = {
      startSim: round(boundary.startSim),
      endSim: round(boundary.endSim),
      durationSeconds: round(boundary.endSim - boundary.startSim),
      treatment: {
        credit: summarizeWindowDelta(
          flattenCreditObject(treatmentCreditByWindow[name] ?? {})
        ),
        events: treatmentEvents,
      },
      control: {
        credit: summarizeWindowDelta(
          windowCreditDelta(control.timeline, boundary.startSim, boundary.endSim)
        ),
        events: controlEvents,
      },
    };
  }
  const baselineTreatment = windows.baseline.treatment;
  const baselineControl = windows.baseline.control;
  const controlRepairedBridgeEvents = (control.events ?? []).filter(
    (event) => event.kind === "bridge_repaired"
  ).length;
  const controlGraphReplaced = (control.events ?? []).filter(
    (event) => event.kind === "graph_replaced"
  ).length;
  const treatmentRepairObserved =
    phases.damageRepair.repairTrace?.repairedByResident === true &&
    phases.damageRepair.materials?.withdrawnDeltaMaterials === 1 &&
    phases.damageRepair.materials?.consumedDeltaMaterials === 1;
  return {
    performed: true,
    mode: "village",
    fixturePath: control.fixturePath,
    fixtureSeed: control.fixtureSeed,
    fixturePreset: control.fixturePreset,
    seed: control.seed,
    fixtureSeedMatches: control.fixtureSeed === report.fixture?.seed,
    clock: control.clock,
    setup: control.setup,
    durationSim: control.durationSim,
    timedOut: control.timedOut,
    trackedWorker: control.trackedWorker,
    capture: control.capture,
    layoutFingerprint: control.setup?.layoutFingerprint ?? null,
    reproducibility: {
      seed: control.seed,
      layoutFingerprint: control.setup?.layoutFingerprint ?? null,
      clock: "1x-live",
      commands: [],
    },
    trace: control.events,
    windows,
    characterization: {
      sameSeedAndLiveClock:
        control.fixtureSeed === report.fixture?.seed &&
        control.seed === report.fixture?.seed &&
        control.clock === "1x-live",
      baselineMatchesControl: Boolean(
        baselineTreatment &&
          baselineControl &&
          Math.abs(
            (baselineTreatment.credit?.ledgerProducedTotal ?? 0) -
              (baselineControl.credit?.ledgerProducedTotal ?? 0)
          ) <= 1.5 &&
          baselineTreatment.events?.decisions > 0
      ),
      treatmentRepairObserved,
      controlRepairedBridgeEvents,
      controlGraphReplacedEvents: controlGraphReplaced,
      controlOrdinaryActivityDuringRepairWindow:
        (windows.repairResponse.control.events?.work ?? 0) > 0 ||
        (windows.repairResponse.control.events?.delivery ?? 0) > 0,
      treatmentRepairWorkEvents:
        windows.repairResponse.treatment.events?.repairWorkCompleted ?? 0,
      controlRepairWorkEvents:
        windows.repairResponse.control.events?.repairWorkCompleted ?? 0,
      note:
        "Same seed/layout fresh village world on the same live 1× clock with no map edit, no reload, and a single HUD-hidden ordinary-work reference capture. Window deltas are sampled from the control timeline at the treatment branch's sim-time boundaries; event categories are counted separately and idle trace churn is excluded.",
    },
    timeline: control.timeline,
    finalCredit: control.finalCredit,
    finalStores: control.finalStores,
    finalLedger: control.finalLedger,
    finalBridgeOpen: control.finalBridgeOpen,
    finalBridge: control.finalBridge,
    workerTrace: control.workerTrace,
    eventCount: control.eventCount,
    persistent: control.persistent,
    pageErrors: control.pageErrors,
    consoleErrors: control.consoleErrors,
  };
}

function buildAutomatedVisibility(report) {
  const allCaptures = [
    ...(report.captures ?? []),
    ...(report.demolition?.captures ?? []),
    ...(report.pairedControl?.capture ? [report.pairedControl.capture] : []),
  ];
  return allCaptures.map((capture) => ({
    id: capture.id,
    label: capture.label ?? null,
    screenshotHudHiddenVerified: capture.screenshot?.hudHiddenVerified === true,
    subjectId: capture.subject?.id ?? null,
    trackedVisibility: {
      workerId: capture.trackedVisibility?.workerId ?? null,
      subjectVisibility:
        capture.trackedVisibility?.subject?.visibility ?? "n/a",
      occlusion: capture.trackedVisibility?.subject?.occlusion ?? "n/a",
      onScreen: capture.trackedVisibility?.subject?.onScreen ?? null,
      subjectVisible: capture.trackedVisibility?.subject?.subjectVisible ?? null,
      reason: capture.trackedVisibility?.subject?.reason ?? null,
      framingAllClear: capture.framing?.allClear ?? null,
      visibilitySummary: capture.visibilitySummary ?? null,
    },
    humanReadability: "unknown",
  }));
}

function mergeTraceEvents(...lists) {
  const byId = new Map();
  for (const list of lists) {
    for (const event of Array.isArray(list) ? list : []) {
      if (!event) continue;
      const key =
        typeof event.id === "string" && event.id.length > 0
          ? event.id
          : `${event.time ?? 0}:${event.kind ?? "unknown"}:${event.summary ?? ""}`;
      if (!byId.has(key)) byId.set(key, event);
    }
  }
  return [...byId.values()].sort(
    (left, right) =>
      (left.time ?? 0) - (right.time ?? 0) ||
      String(left.id ?? "").localeCompare(String(right.id ?? ""))
  );
}

// ---------------------------------------------------------------------------
// Attempt orchestration
// ---------------------------------------------------------------------------

async function runAttempt(browser, attempt) {
  const started = Date.now();
  const treatment = await runTreatment(browser, attempt);
  const { report, context, page, video, videoInfo } = treatment;
  await page.close().catch(() => {});
  await context.close().catch(() => {});
  if (video && !noVideo) {
    try {
      const videoName = `${prefix}village-loop.webm`;
      const destination = path.join(outDir, videoName);
      await video.saveAs(destination);
      const stat = fs.statSync(destination);
      videoInfo.file = path.relative(repoRoot, destination);
      videoInfo.bytes = stat.size;
    } catch (error) {
      report.gaps.push(
        `video clip could not be finalized: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }
  try {
    fs.rmSync(videoTmpDir, { recursive: true, force: true });
  } catch {
    // ignore temp cleanup failure
  }
  report.video = videoInfo;

  try {
    const demolition = await runDemolition(browser, attempt, report);
    report.demolition = demolition;
    if (demolition.pageErrors?.length) {
      report.pageErrors.push(...demolition.pageErrors);
    }
    if (demolition.consoleErrors?.length) {
      report.consoleErrors.push(...demolition.consoleErrors);
    }
    if (demolition.gaps?.length) {
      report.gaps.push(...demolition.gaps);
    }
  } catch (error) {
    report.demolition = {
      performed: false,
      error: error instanceof Error ? error.message : String(error),
      captures: [],
      edit: null,
      window: null,
      reload: null,
      distinctFromDamage: false,
    };
    report.gaps.push(
      `demolition branch could not complete: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  if (!skipControl) {
    try {
      const control = await runControl(browser, report, attempt);
      report.pairedControl = buildPairedComparison(report, control);
      if (control.pageErrors?.length) {
        report.pageErrors.push(...control.pageErrors);
      }
      if (control.consoleErrors?.length) {
        report.consoleErrors.push(...control.consoleErrors);
      }
      if (control.consoleWarnings?.length) {
        report.consoleWarnings = [
          ...(report.consoleWarnings ?? []),
          ...control.consoleWarnings,
        ];
      }
    } catch (error) {
      report.pairedControl = {
        performed: false,
        error: error instanceof Error ? error.message : String(error),
      };
      report.gaps.push(
        `paired no-edit control could not complete: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  } else {
    report.pairedControl = { performed: false, skipped: true };
  }
  const siteKinds = collectSiteKinds([
    report.setup,
    ...(report.captures ?? []),
    ...(report.demolition?.captures ?? []),
    ...(report.pairedControl?.capture ? [report.pairedControl.capture] : []),
  ]);
  if (report.pairedControl?.performed) {
    const treatmentEvents = mergeTraceEvents(
      report.trace ?? [],
      report.reloadTrace ?? []
    );
    const controlEvents = mergeTraceEvents(
      report.pairedControl?.trace ?? [],
      report.pairedControl?.events ?? []
    );
    const treatmentAdaptation = summarizeAdaptationEvents(treatmentEvents);
    const controlAdaptation = summarizeAdaptationEvents(controlEvents);
    const treatmentSiteActivity = summarizeEventSiteActivity(treatmentEvents, {
      siteKinds,
    });
    const controlSiteActivity = summarizeEventSiteActivity(controlEvents, {
      siteKinds,
    });
    report.adaptation = {
      treatment: {
        ...treatmentAdaptation,
        siteActivity: treatmentSiteActivity,
      },
      control: {
        ...controlAdaptation,
        siteActivity: controlSiteActivity,
      },
      differences: {
        taskAssigned: differenceMetricValue(
          treatmentAdaptation.taskAssigned,
          controlAdaptation.taskAssigned,
          "events"
        ),
        taskCanceled: differenceMetricValue(
          treatmentAdaptation.taskCanceled,
          controlAdaptation.taskCanceled,
          "events"
        ),
        routeInvalidated: differenceMetricValue(
          treatmentAdaptation.routeInvalidated,
          controlAdaptation.routeInvalidated,
          "events"
        ),
        routeChanged: differenceMetricValue(
          treatmentAdaptation.routeChanged,
          controlAdaptation.routeChanged,
          "events"
        ),
        workCompleted: differenceMetricValue(
          treatmentAdaptation.workCompleted,
          controlAdaptation.workCompleted,
          "events"
        ),
        cargoDelivered: differenceMetricValue(
          treatmentAdaptation.cargoDelivered,
          controlAdaptation.cargoDelivered,
          "events"
        ),
        workBySite: compareSiteShareGroups(
          treatmentSiteActivity.work,
          controlSiteActivity.work
        ),
        deliveriesBySite: compareSiteShareGroups(
          treatmentSiteActivity.deliveries,
          controlSiteActivity.deliveries
        ),
      },
      note:
        "Actual simulated events excluding idle trace churn; no detour or success is inferred when no event was observed.",
    };
    const treatmentEndSim =
      report.phases?.reload?.continued?.endSim ??
      report.phases?.resumed?.endSim ??
      report.phases?.baseline?.endSim ??
      report.setup?.elapsedSeconds ??
      0;
    const matchedWindowSeconds = round(
      Math.min(15, Math.max(1, treatmentEndSim / 3)),
      4
    );
    const early = { startSim: 0, endSim: matchedWindowSeconds };
    const late = {
      startSim: round(Math.max(0, treatmentEndSim - matchedWindowSeconds), 4),
      endSim: round(treatmentEndSim, 4),
    };
    report.macro = {
      matchedWindowSeconds,
      windows: buildMatchedMacroWindows({
        treatmentEvents,
        controlEvents,
        treatmentTimeline: report.timeline ?? [],
        controlTimeline: report.pairedControl?.timeline ?? [],
        early,
        late,
        siteKinds,
        toleranceSeconds: 1,
      }),
    };
    report.reproducibility = {
      ...(report.reproducibility ?? {}),
      control: {
        branch: "control",
        seed: report.fixture?.seed ?? null,
        layoutFingerprint:
          report.pairedControl?.layoutFingerprint ??
          report.setup?.layoutFingerprint ??
          null,
        commands: [],
      },
    };
  } else {
    report.adaptation = {
      status: "unavailable",
      unavailableReason: "paired_control_not_performed",
    };
    report.macro = {
      status: "unavailable",
      unavailableReason: "paired_control_not_performed",
    };
  }
  report.subjectFraming = summarizeSubjectFraming(report);
  report.viewerComprehension = createUnmeasuredViewerComprehension();
  report.unlabeledClipProtocol = UNLABELED_CLIP_PROTOCOL;
  report.visibilityVsReadability = {
    automatedVisibility: buildAutomatedVisibility(report),
    humanReadability: "unknown",
    caveat:
      "The harness certifies camera projection, raycast occlusion probes, identity continuity, separate decision/travel/work/delivery event counts, frame ordering and HUD-hidden PNGs. It cannot certify human readability, recognition, or understanding of why events changed; inspect saved frames without captions and use the viewer protocol.",
  };
  if (
    report.pairedControl?.performed &&
    !report.isolation.legacyUntouchedThroughout &&
    !report.gaps.some((gap) => gap.includes("legacy"))
  ) {
    report.gaps.push("legacy village storage keys were not preserved untouched");
  }
  report.wallMs = Date.now() - started;
  return report;
}

let finalReport = null;
let lastError = null;
for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  const browser = await chromium.launch({
    headless: !headed,
    ...(launchChannel ? { channel: launchChannel } : {}),
    args: useGpu
      ? ["--use-angle=metal", "--enable-gpu"]
      : [
          "--use-gl=angle",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
          "--ignore-gpu-blocklist",
          "--disable-dev-shm-usage",
        ],
  });
  try {
    const report = await runAttempt(browser, attempt);
    finalReport = report;
    break;
  } catch (error) {
    lastError = error;
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `village-proof: attempt ${attempt} technical failure — ${message}`
    );
    if (process.env.DEBUG && error instanceof Error && error.stack) {
      console.error(error.stack);
    }
  } finally {
    await browser.close().catch(() => {});
  }
}
if (!finalReport) {
  console.error(
    `village-proof: failed — ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`
  );
  process.exit(1);
}
const validation = validateVillageProofReport(finalReport);
finalReport.validatedAt = new Date().toISOString();
finalReport.ok = validation.ok;
finalReport.failures = validation.failures;
finalReport.gaps = [...new Set([...(finalReport.gaps ?? []), ...validation.gaps])];
if (!finalReport.ok) {
  finalReport.gaps.push(
    ...validation.failures.map((failure) => `validation: ${failure}`)
  );
}
const reportPath = filePath("report.json");
fs.writeFileSync(reportPath, `${JSON.stringify(finalReport, null, 2)}\n`, "utf8");
console.log("");
console.log(formatVillageProofText(finalReport));
console.log(
  `village-proof: report -> ${path.relative(repoRoot, reportPath)}`
);
if (!finalReport.ok) process.exit(1);

#!/usr/bin/env node
/**
 * Optional `/village` browser performance + visual regression harness.
 *
 * - Missing prerequisites (unreachable dev server, missing Playwright/Sharp)
 *   fail by default; pass `--allow-skip` to opt into an explicit skip.
 * - Drives the live village scene through the live HUD matrix: default
 *   Cliffside Harbor gameplay view, orbit drag, Overview focus, 4× speed and
 *   Pause, recording steady frame pacing, long frames, stalls, renderer
 *   programs, draw calls and scene/post/update phase timings from
 *   `window.__villageInspect().perf`.
 * - Enforces configurable performance budgets (`scripts/village-perf.budgets.json`,
 *   override with `--budget-file <path>` or `VILLAGE_PERF_BUDGET_FILE`).
 * - Captures HUD-free screenshots and strictly compares them against a saved
 *   visual baseline (downscaled pixel diff). Default mode never writes the
 *   baseline: use `--create-visual-baseline` only for an explicit new baseline,
 *   or `--update-visual-baseline` for an explicit refresh. Missing captures,
 *   missing/empty baseline images, missing dependencies and page errors fail.
 *
 * Hardware Chrome (for comparable benchmarks on macOS):
 *   npm run village:perf -- --channel chrome --gpu \
 *     --out .village-proof/perf-repeat.json
 *
 * This script is intentionally NOT part of the hermetic `npm run check` loop.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  evaluateVillagePerfBudget,
  parseVillagePerfBudget,
  VILLAGE_PERF_BUDGET_FILE,
} from "../apps/web/src/village-engine/perfBudget.ts";
import {
  VILLAGE_PERF_VISUAL_SCENARIOS,
  evaluateVillagePerfVisual,
  resolveVillagePerfModes,
} from "../apps/web/src/village-engine/perfHarness.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const getArg = (name) => {
  const index = args.indexOf(name);
  return index !== -1 && index + 1 < args.length ? args[index + 1] : null;
};
const hasFlag = (name) => args.includes(name);

const baseUrl = (getArg("--base-url") || process.env.VILLAGE_URL || "http://localhost:3000").replace(
  /\/$/,
  ""
);
const rawFrames = Number.parseInt(getArg("--frames") || "150", 10);
const frames =
  Number.isFinite(rawFrames) && rawFrames > 0 ? Math.floor(rawFrames) : 150;
const label = getArg("--label");
const rawOut = getArg("--out") || ".village-proof/perf-latest.json";
const outPath = path.resolve(repoRoot, rawOut);
const outDir = path.dirname(outPath);

const visualDir = path.resolve(
  repoRoot,
  getArg("--visual-dir") || ".village-proof/perf-visual"
);
const baselineDir = getArg("--visual-baseline")
  ? path.resolve(repoRoot, getArg("--visual-baseline"))
  : path.join(visualDir, "baseline");
const latestVisualDir = getArg("--visual-out")
  ? path.resolve(repoRoot, getArg("--visual-out"))
  : path.join(visualDir, "latest");
const modeResolution = resolveVillagePerfModes({
  skipVisual: hasFlag("--no-visual"),
  createVisualBaseline: hasFlag("--create-visual-baseline"),
  updateVisualBaseline: hasFlag("--update-visual-baseline"),
  allowSkip: hasFlag("--allow-skip"),
});
if (modeResolution.errors.length > 0) {
  console.error(
    `village-perf: failed — ${modeResolution.errors.join("; ")}`
  );
  process.exit(1);
}
const visualMode = modeResolution.mode;
const skipVisual = visualMode === "skip-visual";
const allowSkip = modeResolution.allowSkip;
const visualMeanThreshold = Number.parseFloat(
  getArg("--visual-mean-threshold") || "4"
);
const visualChangedThreshold = Number.parseFloat(
  getArg("--visual-changed-threshold") || "0.12"
);
const budgetArg =
  getArg("--budget-file") ||
  process.env.VILLAGE_PERF_BUDGET_FILE ||
  VILLAGE_PERF_BUDGET_FILE;
const budgetFilePath = path.resolve(repoRoot, budgetArg);
const launchChannel = getArg("--channel") || process.env.VILLAGE_PERF_CHANNEL || null;
const useGpu =
  hasFlag("--gpu") ||
  process.env.VILLAGE_PERF_GPU === "1" ||
  Boolean(launchChannel);
const headed = hasFlag("--headed");

function loadBudgetConfig() {
  let rawText;
  try {
    rawText = fs.readFileSync(budgetFilePath, "utf8");
  } catch (error) {
    throw new Error(
      `could not read budget file ${path.relative(repoRoot, budgetFilePath)}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error(
      `invalid JSON in budget file ${path.relative(repoRoot, budgetFilePath)}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const result = parseVillagePerfBudget(parsed);
  if (!result.config) {
    throw new Error(
      `invalid budget file ${path.relative(repoRoot, budgetFilePath)}: ${result.errors.join("; ")}`
    );
  }
  return result.config;
}

let budgetConfig;
try {
  budgetConfig = loadBudgetConfig();
} catch (error) {
  console.error(
    `village-perf: failed — ${error instanceof Error ? error.message : String(error)}`
  );
  process.exit(1);
}

const LONG_FRAME_THRESHOLD_MS = 250;
const STALL_THRESHOLD_MS = 2500;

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

function percentile(sorted, fraction) {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const position = (n - 1) * fraction;
  const lo = Math.floor(position);
  const hi = Math.ceil(position);
  if (lo === hi) return sorted[lo];
  const weight = position - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * weight;
}

function summarizeFrames(samples) {
  const valid = samples.filter((value) => Number.isFinite(value) && value > 0);
  if (valid.length === 0) {
    return {
      steady: { avg: 0, p50: 0, p95: 0, max: 0 },
      all: { avg: 0, p50: 0, p95: 0, max: 0 },
      stalls: { thresholdMs: STALL_THRESHOLD_MS, count: 0, totalMs: 0, maxMs: 0 },
    };
  }
  const stalls = valid.filter((value) => value > STALL_THRESHOLD_MS);
  const steady = valid.filter((value) => value <= STALL_THRESHOLD_MS);
  const summarize = (values) => {
    if (values.length === 0) return { avg: 0, p50: 0, p95: 0, max: 0 };
    const sorted = [...values].sort((a, b) => a - b);
    const sum = sorted.reduce((total, value) => total + value, 0);
    return {
      avg: sum / sorted.length,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      max: sorted[sorted.length - 1],
    };
  };
  return {
    steady: summarize(steady),
    all: summarize(valid),
    stalls: {
      thresholdMs: STALL_THRESHOLD_MS,
      count: stalls.length,
      totalMs: stalls.reduce((total, value) => total + value, 0),
      maxMs: stalls.length > 0 ? Math.max(...stalls) : 0,
    },
  };
}

const round = (value, digits = 2) => {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function summarizePhase(stats) {
  if (!stats) return { avg: 0, p50: 0, p95: 0, max: 0, last: 0 };
  return {
    avg: round(stats.avg, 3),
    p50: round(stats.p50, 3),
    p95: round(stats.p95, 3),
    max: round(stats.max, 3),
    last: round(stats.last, 3),
  };
}

function summarizePerf(perf, deltaSamples, sampling = null) {
  const frameStats = summarizeFrames(deltaSamples);
  const phases = {};
  for (const [name, stats] of Object.entries(perf?.phases || {})) {
    phases[name] = {
      p50: round(stats.p50, 3),
      p95: round(stats.p95, 3),
      max: round(stats.max, 3),
    };
  }
  const before = sampling?.timingBefore ?? null;
  const after = sampling?.timingAfter ?? null;
  const wallSeconds = sampling?.wallSeconds ?? 0;
  const steadyWallSeconds =
    (deltaSamples || [])
      .filter(
        (value) =>
          Number.isFinite(value) && value > 0 && value <= STALL_THRESHOLD_MS
      )
      .reduce((total, value) => total + value, 0) / 1000;
  const simDelta =
    before && after ? after.simTime - before.simTime : 0;
  const longFrames = sampling?.longFrames ?? [];
  const rendererPrograms =
    perf?.renderer?.programs ?? sampling?.programsAfter ?? 0;
  return {
    fps: frameStats.steady.avg > 0 ? round(1000 / frameStats.steady.avg, 2) : 0,
    frameMs: {
      avg: round(frameStats.steady.avg, 2),
      p50: round(frameStats.steady.p50, 2),
      p95: round(frameStats.steady.p95, 2),
      max: round(frameStats.steady.max, 2),
    },
    allFrames: {
      avg: round(frameStats.all.avg, 2),
      p50: round(frameStats.all.p50, 2),
      p95: round(frameStats.all.p95, 2),
      max: round(frameStats.all.max, 2),
      observedFps: frameStats.all.avg > 0 ? round(1000 / frameStats.all.avg, 2) : 0,
    },
    stalls: {
      thresholdMs: frameStats.stalls.thresholdMs,
      count: frameStats.stalls.count,
      totalMs: round(frameStats.stalls.totalMs, 2),
      maxMs: round(frameStats.stalls.maxMs, 2),
    },
    longFrames: {
      thresholdMs: LONG_FRAME_THRESHOLD_MS,
      count: longFrames.length,
      maxMs:
        longFrames.length > 0
          ? round(Math.max(...longFrames.map((entry) => entry.ms)), 2)
          : 0,
      totalMs: round(
        longFrames.reduce((total, entry) => total + entry.ms, 0),
        2
      ),
      values: longFrames.slice(0, 40).map((entry) => ({
        frame: entry.frame,
        ms: round(entry.ms, 2),
        atSeconds: round(entry.atSeconds, 3),
      })),
    },
    programs: {
      before: sampling?.programsBefore ?? 0,
      after: sampling?.programsAfter ?? 0,
      delta:
        (sampling?.programsAfter ?? 0) - (sampling?.programsBefore ?? 0),
      maxObserved: Math.max(
        sampling?.programsBefore ?? 0,
        sampling?.programsAfter ?? 0,
        rendererPrograms
      ),
    },
    simulation: {
      wallSeconds: round(wallSeconds, 3),
      steadyWallSeconds: round(steadyWallSeconds, 3),
      simSeconds: round(simDelta, 3),
      simRate: wallSeconds > 0 ? round(simDelta / wallSeconds, 3) : 0,
      steadySimRate:
        steadyWallSeconds > 0 ? round(simDelta / steadyWallSeconds, 3) : 0,
      simSpeedBefore: before?.simSpeed ?? null,
      simSpeedAfter: after?.simSpeed ?? null,
      layout: after?.layout ?? null,
      preset: after?.preset ?? null,
      residents: after?.residents ?? null,
      movingResidents: after?.movingResidents ?? null,
      deliveries: after?.deliveries ?? null,
      bridgeOpen: after?.bridgeOpen ?? null,
    },
    frameTiming: after,
    renderer: {
      calls: perf?.renderer?.calls ?? 0,
      triangles: perf?.renderer?.triangles ?? 0,
      geometries: perf?.renderer?.geometries ?? 0,
      textures: perf?.renderer?.textures ?? 0,
      programs: rendererPrograms,
    },
    rendererPeak: perf?.rendererPeak
      ? {
          calls: perf.rendererPeak.calls ?? 0,
          triangles: perf.rendererPeak.triangles ?? 0,
          lines: perf.rendererPeak.lines ?? 0,
          points: perf.rendererPeak.points ?? 0,
          geometries: perf.rendererPeak.geometries ?? 0,
          textures: perf.rendererPeak.textures ?? 0,
          programs: perf.rendererPeak.programs ?? 0,
        }
      : null,
    timings: {
      scene: summarizePhase(perf?.phases?.scene),
      post: summarizePhase(perf?.phases?.post),
      update: summarizePhase(perf?.phases?.update),
    },
    phases,
  };
}

async function setHudHidden(targetPage, hidden) {
  await targetPage.evaluate((hide) => {
    const id = "__village-perf-hud-hidden";
    let style = document.getElementById(id);
    if (hide) {
      if (!style) {
        style = document.createElement("style");
        style.id = id;
        style.textContent =
          "body *:not(canvas){visibility:hidden !important;} " +
          "canvas{visibility:visible !important;} " +
          "html,body{background:#f6eedb !important;}";
        document.head.appendChild(style);
      }
    } else if (style) {
      style.remove();
    }
  }, hidden);
}

async function compareImages(currentPath, baselinePath) {
  const sharpModule = await import("sharp");
  const sharp = sharpModule.default ?? sharpModule;
  const metaCurrent = await sharp(currentPath).metadata();
  const metaBaseline = await sharp(baselinePath).metadata();
  if (
    metaCurrent.width !== metaBaseline.width ||
    metaCurrent.height !== metaBaseline.height
  ) {
    return {
      passed: false,
      reason: "dimension-mismatch",
      current: [metaCurrent.width, metaCurrent.height],
      baseline: [metaBaseline.width, metaBaseline.height],
      meanAbsDiff: 255,
      changedFraction: 1,
    };
  }
  const width = 80;
  const height = 50;
  const currentRaw = await sharp(currentPath)
    .removeAlpha()
    .resize(width, height, { fit: "fill", kernel: "linear" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const baselineRaw = await sharp(baselinePath)
    .removeAlpha()
    .resize(width, height, { fit: "fill", kernel: "linear" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = Math.min(currentRaw.info.channels, baselineRaw.info.channels);
  const pixels = width * height;
  let diffSum = 0;
  let changedPixels = 0;
  let maxPixelDelta = 0;
  for (let p = 0; p < pixels; p += 1) {
    let pixelDelta = 0;
    for (let c = 0; c < channels; c += 1) {
      const index = p * currentRaw.info.channels + c;
      const baseIndex = p * baselineRaw.info.channels + c;
      const delta = Math.abs(
        currentRaw.data[index] - baselineRaw.data[baseIndex]
      );
      diffSum += delta;
      if (delta > pixelDelta) pixelDelta = delta;
    }
    if (pixelDelta > maxPixelDelta) maxPixelDelta = pixelDelta;
    if (pixelDelta > 16) changedPixels += 1;
  }
  const meanAbsDiff = diffSum / (pixels * channels);
  const changedFraction = changedPixels / pixels;
  return {
    passed:
      meanAbsDiff <= visualMeanThreshold &&
      changedFraction <= visualChangedThreshold,
    width: metaCurrent.width,
    height: metaCurrent.height,
    meanAbsDiff: round(meanAbsDiff, 3),
    changedFraction: round(changedFraction, 4),
    maxPixelDelta,
  };
}

function requirePrerequisite(message) {
  if (allowSkip) {
    console.log(`village-perf: skipped — ${message} (explicit --allow-skip)`);
    process.exit(0);
  }
  console.error(
    `village-perf: failed — ${message}; pass --allow-skip to skip this run explicitly`
  );
  process.exit(1);
}

const reachable = await isServerReachable();
if (!reachable) {
  requirePrerequisite(
    `dev server not reachable at ${baseUrl} (start it with \`npm run dev\`)`
  );
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  requirePrerequisite("Playwright is not installed in this workspace");
}

if (!skipVisual) {
  try {
    await import("sharp");
  } catch {
    requirePrerequisite("Sharp is not installed in this workspace");
  }
}

fs.mkdirSync(outDir, { recursive: true });
if (!skipVisual) fs.mkdirSync(latestVisualDir, { recursive: true });

const viewport = { width: 1280, height: 800 };
const visualCaptures = [];
let visualRegression = {
  enabled: !skipVisual,
  mode: visualMode,
  action: skipVisual ? "skip" : "pending",
  baselineDir: path.relative(repoRoot, baselineDir),
  latestDir: path.relative(repoRoot, latestVisualDir),
  thresholds: {
    meanThreshold: visualMeanThreshold,
    changedThreshold: visualChangedThreshold,
  },
  checked: [],
  passed: true,
  failures: [],
  skippedReason: skipVisual ? "explicit --no-visual" : null,
};

let browser;
try {
  const launchOptions = { headless: !headed };
  if (launchChannel) launchOptions.channel = launchChannel;
  if (useGpu) launchOptions.args = ["--use-angle=metal", "--enable-gpu"];
  browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({ viewport });
  // Ignore Next.js dev-server HMR reloads during a benchmark run so concurrent
  // source edits cannot remount the scene mid-sample.
  if (typeof context.routeWebSocket === "function") {
    await context
      .routeWebSocket(/webpack-hmr/, (socket) => {
        void socket.close();
      })
      .catch(() => {});
  }
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message.slice(0, 240)));
  await page.goto(`${baseUrl}/village`, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await page.waitForFunction(
    () =>
      typeof window.__villageInspect === "function" &&
      window.__villageInspect()?.mode === "village" &&
      Boolean(window.__villageInspect()?.perf),
    { timeout: 60000 }
  );
  await page
    .waitForFunction(
      () => (window.__villageInspect()?.renderer?.drawCalls ?? 0) > 0,
      { timeout: 60000 }
    )
    .catch(() => {});

  const scenarios = [];
  const clickButton = async (name) => {
    const menuLabels = new Set([
      "Focus camera: Overview",
      "Hide HUD",
      "New game",
    ]);
    if (menuLabels.has(name)) {
      const menu = page.getByRole("button", {
        name: "Village menu",
        exact: true,
      });
      if ((await menu.count()) === 0) return false;
      await menu.click();
    }
    const button = page.getByRole("button", { name, exact: true }).first();
    if ((await button.count()) === 0) return false;
    await button.dispatchEvent("click");
    return true;
  };

  const startSampling = async () => {
    await page.evaluate(
      ({ count, longThreshold }) => {
        window.__villagePerfSample = new Promise((resolve) => {
          const inspect = window.__villageInspect;
          if (typeof inspect !== "function") {
            throw new Error("window.__villageInspect is not available");
          }
          const readTiming = () => {
            const info = inspect();
            const residents = Array.isArray(info?.residents)
              ? info.residents
              : null;
            return {
              simTime:
                typeof info?.simTime === "number" ? info.simTime : 0,
              simSpeed: info?.simSpeed ?? null,
              layout: info?.layout ?? null,
              preset: info?.preset ?? null,
              residents: residents ? residents.length : null,
              movingResidents: residents
                ? residents.filter((resident) => resident?.moving === true)
                    .length
                : null,
              deliveries:
                typeof info?.deliveries === "number" ? info.deliveries : null,
              bridgeOpen: info?.bridgeOpen === true,
            };
          };
          requestAnimationFrame((start) => {
            // Start each scenario with clean renderer peaks so shadow-map
            // refresh frames from one scenario cannot mask another's peak.
            window.__villagePerfResetPeaks?.();
            let previous = start;
            const deltas = [];
            const longFrames = [];
            const timingBefore = readTiming();
            const infoBefore = inspect();
            const programsBefore =
              infoBefore?.perf?.renderer?.programs ??
              infoBefore?.renderer?.programs ??
              0;
            let remaining = count;
            let frameIndex = 0;
            const tick = (now) => {
              const delta = now - previous;
              previous = now;
              frameIndex += 1;
              if (delta > 0) {
                deltas.push(delta);
                if (delta > longThreshold) {
                  longFrames.push({
                    frame: frameIndex,
                    ms: delta,
                    atSeconds: (now - start) / 1000,
                  });
                }
              }
              remaining -= 1;
              if (remaining > 0) {
                requestAnimationFrame(tick);
              } else {
                const info = inspect();
                resolve({
                  deltas,
                  longFrames,
                  perf: info?.perf ?? null,
                  renderer: info?.renderer ?? null,
                  wallSeconds: (previous - start) / 1000,
                  timingBefore,
                  timingAfter: readTiming(),
                  programsBefore,
                  programsAfter:
                    info?.perf?.renderer?.programs ??
                    info?.renderer?.programs ??
                    0,
                });
              }
            };
            requestAnimationFrame(tick);
          });
        });
      },
      { count: frames, longThreshold: LONG_FRAME_THRESHOLD_MS }
    );
  };

  const finishSampling = async (name, applied) => {
    const sample = await page.evaluate(async () => {
      const result = await window.__villagePerfSample;
      delete window.__villagePerfSample;
      return result;
    });
    scenarios.push({
      name,
      applied,
      perf: sample.perf,
      summary: summarizePerf(sample.perf, sample.deltas, sample),
    });
  };

  const runScenario = async (name, { before, during } = {}) => {
    const applied = {};
    if (before) await before(applied);
    await startSampling();
    if (during) await during(applied);
    await finishSampling(name, applied);
  };

  // Warm up shaders, textures, GLB loads and sim ticks before the first sample.
  await page.waitForTimeout(2000);

  // Default Cliffside Harbor village view at 1×.
  await runScenario("gameplay");

  await runScenario("orbit", {
    during: async (applied) => {
      const box = await page.locator("canvas").boundingBox();
      if (!box) {
        applied.orbit = false;
        return;
      }
      const startX = box.x + box.width * 0.45;
      const startY = box.y + box.height * 0.45;
      const endX = box.x + box.width * 0.62;
      const endY = box.y + box.height * 0.52;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      const steps = 24;
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        await page.mouse.move(
          startX + (endX - startX) * t,
          startY + (endY - startY) * t
        );
        await page.waitForTimeout(50);
      }
      await page.mouse.up();
      applied.orbit = true;
    },
  });

  await runScenario("overview", {
    before: async (applied) => {
      applied.focus = await clickButton("Focus camera: Overview");
      await page.waitForTimeout(1400);
    },
  });

  await runScenario("speed_4x", {
    before: async (applied) => {
      applied.speed4x = await clickButton("4×");
      await page
        .waitForFunction(() => window.__villageInspect?.()?.simSpeed === 4, {
          timeout: 10000,
        })
        .catch(() => {});
      await page.waitForTimeout(500);
    },
  });

  await runScenario("pause", {
    before: async (applied) => {
      applied.pause = await clickButton("Pause");
      await page
        .waitForFunction(() => window.__villageInspect?.()?.simSpeed === 0, {
          timeout: 10000,
        })
        .catch(() => {});
      await page.waitForTimeout(500);
    },
  });

  // Deterministic HUD-free visual captures: clear village saves so the
  // default seed 42 / cliffside-harbor place loads, pause simulation
  // immediately, and let the camera settle so moving actors don't make the
  // regression diff depend on wall-clock timing.
  if (!skipVisual) {
    const clearVillageStorage = async (targetPage) => {
      await targetPage.evaluate(() => {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith("blocks.village")) {
            localStorage.removeItem(key);
          }
        }
      });
    };

    await page.close();
    const visualPage = await context.newPage();
    visualPage.on("pageerror", (error) =>
      pageErrors.push(`visual: ${error.message.slice(0, 240)}`)
    );
    await visualPage.setViewportSize(viewport);
    await visualPage.goto(`${baseUrl}/village`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await visualPage.waitForFunction(
      () =>
        typeof window.__villageInspect === "function" &&
        window.__villageInspect()?.mode === "village" &&
        Boolean(window.__villageInspect()?.renderer) &&
        Boolean(window.__villageInspect()?.perf),
      { timeout: 60000 }
    );
    await visualPage.waitForTimeout(700);

    const capturePausedVisual = async (name) => {
      await setHudHidden(visualPage, true);
      await visualPage.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          )
      );
      const filePath = path.join(latestVisualDir, `${name}.png`);
      await visualPage.screenshot({ path: filePath, timeout: 60000 });
      await setHudHidden(visualPage, false);
      visualCaptures.push({ name, filePath });
    };
    const pauseVisualPage = async () => {
      const pauseButton = visualPage
        .getByRole("button", { name: "Pause", exact: true })
        .first();
      if ((await pauseButton.count()) > 0) {
        await pauseButton.dispatchEvent("click");
        await visualPage
          .waitForFunction(() => window.__villageInspect?.()?.simSpeed === 0, {
            timeout: 10000,
          })
          .catch(() => {});
      }
    };

    // Fresh default seed 42 cliffside-harbor village place.
    await clearVillageStorage(visualPage);
    await visualPage.reload({ waitUntil: "domcontentloaded" });
    await visualPage.waitForFunction(
      () => {
        const info = window.__villageInspect?.();
        return Boolean(
          info &&
            info.mode === "village" &&
            info.seed === 42 &&
            info.layout === "cliffside-harbor" &&
            info.renderer &&
            info.perf
        );
      },
      { timeout: 60000 }
    );
    await visualPage.waitForTimeout(500);
    await pauseVisualPage();
    await visualPage.waitForTimeout(900);
    await capturePausedVisual("gameplay");

    const clickVisualButton = async (name) => {
      const button = visualPage
        .getByRole("button", { name, exact: true })
        .first();
      if ((await button.count()) === 0) return false;
      await button.dispatchEvent("click");
      return true;
    };

    if (!(await clickVisualButton("Focus camera: Overview"))) {
      throw new Error("Overview button unavailable for visual capture");
    }
    await visualPage.waitForTimeout(1600);
    await capturePausedVisual("overview");
    await visualPage.close();
  }

  // Visual regression evaluation happens after all captures exist. Only an
  // explicit create/update mode writes baseline files; strict mode fails on
  // missing captures, missing/empty baselines, compare errors or page errors.
  if (!skipVisual) {
    const baselineDirExists =
      fs.existsSync(baselineDir) && fs.statSync(baselineDir).isDirectory();
    const baselineDirHasFiles =
      baselineDirExists &&
      fs.readdirSync(baselineDir).some((name) => !name.startsWith("."));
    const captureByName = new Map(
      visualCaptures.map((capture) => [capture.name, capture])
    );
    const captureRecords = [];
    for (const scenario of VILLAGE_PERF_VISUAL_SCENARIOS) {
      const capture = captureByName.get(scenario);
      const currentPath =
        capture?.filePath ?? path.join(latestVisualDir, `${scenario}.png`);
      const currentExists =
        fs.existsSync(currentPath) && fs.statSync(currentPath).isFile();
      const currentBytes = currentExists ? fs.statSync(currentPath).size : 0;
      const baselinePath = path.join(baselineDir, `${scenario}.png`);
      const baselineExists =
        fs.existsSync(baselinePath) && fs.statSync(baselinePath).isFile();
      const baselineBytes = baselineExists ? fs.statSync(baselinePath).size : 0;
      let comparison = null;
      let compareError = null;
      if (
        visualMode === "strict" &&
        currentExists &&
        currentBytes > 0 &&
        baselineExists &&
        baselineBytes > 0
      ) {
        try {
          comparison = await compareImages(currentPath, baselinePath);
        } catch (error) {
          compareError = error instanceof Error ? error.message : String(error);
        }
      }
      captureRecords.push({
        scenario,
        currentExists,
        currentBytes,
        baselineExists,
        baselineBytes,
        comparison,
        compareError,
      });
    }
    const visualEvaluation = evaluateVillagePerfVisual({
      mode: visualMode,
      captures: captureRecords,
      baselineDirExists,
      baselineDirHasFiles,
      dependencyError: null,
      pageErrors,
      meanThreshold: visualMeanThreshold,
      changedThreshold: visualChangedThreshold,
    });
    if (visualEvaluation.writeBaseline) {
      fs.mkdirSync(baselineDir, { recursive: true });
      for (const capture of visualCaptures) {
        const destination = path.join(baselineDir, `${capture.name}.png`);
        fs.copyFileSync(capture.filePath, destination);
      }
      if (visualMode === "create-baseline") {
        visualRegression.baselineCreated = true;
      } else if (visualMode === "update-baseline") {
        visualRegression.baselineUpdated = true;
      }
    }
    visualRegression = {
      ...visualRegression,
      enabled: visualEvaluation.enabled,
      mode: visualEvaluation.mode,
      action: visualEvaluation.action,
      passed: visualEvaluation.passed,
      checked: visualEvaluation.checked,
      failures: visualEvaluation.failures,
      skippedReason: visualEvaluation.skippedReason,
      thresholds: visualEvaluation.thresholds,
    };
  }

  const budgetEvaluation = evaluateVillagePerfBudget({ scenarios }, budgetConfig);
  const result = {
    generatedAt: new Date().toISOString(),
    label: label || null,
    url: `${baseUrl}/village`,
    browser: {
      channel: launchChannel,
      gpu: useGpu,
      headless: !headed,
    },
    frames,
    viewport,
    pageErrors,
    longFrameThresholdMs: LONG_FRAME_THRESHOLD_MS,
    stallThresholdMs: STALL_THRESHOLD_MS,
    budget: {
      file: path.relative(repoRoot, budgetFilePath),
      passed: budgetEvaluation.passed,
      violations: budgetEvaluation.violations,
      evaluatedScenarios: budgetEvaluation.evaluatedScenarios,
    },
    scenarios,
    visualRegression,
  };
  fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`village-perf: wrote ${path.relative(repoRoot, outPath)}`);

  console.log("");
  console.log(
    "| scenario | steady fps | p50 (ms) | p95 (ms) | long >250ms (n/max) | stalls >2500ms (n/max) | programs b→a | scene p50 | post p50 | update p50 | calls peak/last | triangles peak/last | geo | tex |"
  );
  console.log(
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
  );
  for (const scenario of scenarios) {
    const { summary } = scenario;
    const peakCalls = summary.rendererPeak?.calls ?? "missing";
    const peakTriangles = summary.rendererPeak?.triangles ?? "missing";
    console.log(
      `| ${scenario.name} | ${summary.fps} | ${summary.frameMs.p50} | ${summary.frameMs.p95} | ${summary.longFrames.count}/${summary.longFrames.maxMs} | ${summary.stalls.count}/${summary.stalls.maxMs} | ${summary.programs.before}→${summary.programs.after} | ${summary.timings.scene.p50} | ${summary.timings.post.p50} | ${summary.timings.update.p50} | ${peakCalls}/${summary.renderer.calls} | ${peakTriangles}/${summary.renderer.triangles} | ${summary.renderer.geometries} | ${summary.renderer.textures} |`
    );
  }
  if (!visualRegression.enabled) {
    console.log(`\nvisual regression: skipped (${visualRegression.skippedReason})`);
  } else if (visualRegression.skippedReason) {
    console.log(`\nvisual regression: skipped (${visualRegression.skippedReason})`);
  } else {
    console.log(
      `\nvisual regression: ${visualRegression.passed ? "PASS" : "FAIL"} — mode ${visualRegression.mode} — baseline ${visualRegression.baselineDir}`
    );
    if (visualRegression.action === "create-baseline") {
      console.log("  baseline created explicitly (--create-visual-baseline)");
    } else if (visualRegression.action === "update-baseline") {
      console.log("  baseline updated explicitly (--update-visual-baseline)");
    }
    for (const entry of visualRegression.checked) {
      const detail =
        entry.meanAbsDiff !== undefined
          ? `meanDiff=${entry.meanAbsDiff} changed=${entry.changedFraction} max=${entry.maxPixelDelta}`
          : entry.error || entry.reason || "";
      console.log(`  ${entry.scenario}: ${entry.status} ${detail}`.trim());
    }
    for (const failure of visualRegression.failures ?? []) {
      console.log(`  FAIL: ${failure}`);
    }
  }
  console.log(
    `\nperformance budgets: ${budgetEvaluation.passed ? "PASS" : "FAIL"} — ${path.relative(repoRoot, budgetFilePath)} (${budgetEvaluation.evaluatedScenarios.length} scenarios)`
  );
  for (const violation of budgetEvaluation.violations) {
    console.log(
      `  FAIL: ${violation.message} (actual=${violation.actual}, limit=${violation.limit})`
    );
  }
  if (pageErrors.length > 0) {
    console.log(`\npage errors (${pageErrors.length}):`);
    for (const error of pageErrors.slice(0, 5)) console.log(`  ${error}`);
  }
  const failedChecks = [];
  if (!budgetEvaluation.passed) failedChecks.push("performance budget");
  if (visualRegression.enabled && !visualRegression.passed) {
    failedChecks.push("visual regression");
  }
  if (pageErrors.length > 0) failedChecks.push("page errors");
  if (failedChecks.length > 0) {
    console.error(`village-perf: failed — ${failedChecks.join(", ")}`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(
    `village-perf: failed — ${error instanceof Error ? error.message : String(error)}`
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
}

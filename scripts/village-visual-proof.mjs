#!/usr/bin/env node
/**
 * Reusable live village visual-evidence proof for `/village`.
 *
 * - Strict by default: missing dev server/Playwright, missing screenshots,
 *   missing HUD-hidden proof, missing camera visibility/occlusion evidence,
 *   missing village inspect fields (seed/layout/preset, residents,
 *   deliveries, bridgeOpen, renderer, perf, visibility), expected milestones,
 *   page/console errors or invalid captures fail with a non-zero exit.
 *   `--allow-skip` is the only explicit opt-out for an unavailable
 *   server/Playwright prerequisite.
 * - Opens an isolated browser context with village storage keys cleared,
 *   uses the live default seed 42 cliffside-harbor place and Pause/1× controls,
 *   captures HUD-hidden canvas-only screenshots and pauses on milestones.
 * - Captures gameplay (default camera) and Overview framing together with
 *   actual camera projection/occlusion evidence, resident identities, village
 *   observation fields (seed, layout, preset, residents, deliveries,
 *   bridgeOpen), perf/renderer snapshots and HUD-hidden PNGs.
 *
 * Usage:
 *   node scripts/village-visual-proof.mjs
 *   node scripts/village-visual-proof.mjs --views gameplay,overview --milestones residents-moving,delivery,crossing-open
 *   node scripts/village-visual-proof.mjs --out .village-proof/visual-proof --allow-skip
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  collectLiveEvidenceIdentities,
  summarizeLiveVisibility,
  validateLiveVisualProofReport,
} from "../apps/web/src/village-engine/liveEvidence.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
  getArg("--out") || ".village-proof/visual-proof"
);
const rawTimeout = Number.parseInt(getArg("--timeout-ms") || "900000", 10);
const timeoutMs =
  Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 900000;
const rawAttempts = Number.parseInt(getArg("--attempts") || "3", 10);
const maxAttempts =
  Number.isFinite(rawAttempts) && rawAttempts > 0
    ? Math.min(5, rawAttempts)
    : 3;
const rawWidth = Number.parseInt(getArg("--width") || "1280", 10);
const rawHeight = Number.parseInt(getArg("--height") || "800", 10);
const width = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 1280;
const height = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : 800;
const prefix = getArg("--prefix") || "";
const allowSkip = hasFlag("--allow-skip");
const headed = hasFlag("--headed");
const launchChannel =
  getArg("--channel") || process.env.VILLAGE_VISUAL_PROOF_CHANNEL || null;
const useGpu =
  hasFlag("--gpu") ||
  process.env.VILLAGE_VISUAL_PROOF_GPU === "1" ||
  Boolean(launchChannel);

const DEFAULT_VIEWS = ["gameplay", "overview"];

const VIEWS = {
  gameplay: { focusLabel: null, expectedFocus: null },
  overview: {
    focusLabel: "Focus camera: Overview",
    expectedFocus: "overview",
  },
};

const REQUIRED_VILLAGE_FIELDS = [
  "mode",
  "seed",
  "layout",
  "preset",
  "simTime",
  "simSpeed",
  "residents",
  "renderedResidents",
  "deliveries",
  "bridgeOpen",
  "bridges",
  "renderer",
  "visibility",
  "perf",
];

/**
 * Milestone predicates are passed verbatim to the browser inspector, so each
 * `match` must stay self-contained (only reads the `info` argument).
 */
const ALL_MILESTONES = [
  {
    id: "residents-moving",
    label: "Residents walking the village",
    view: "gameplay",
    match: (info) =>
      Array.isArray(info?.residents) &&
      info.residents.some((resident) => resident?.moving === true),
  },
  {
    id: "delivery",
    label: "Village cargo delivery",
    view: "gameplay",
    match: (info) =>
      typeof info?.deliveries === "number" && info.deliveries > 0,
  },
  {
    id: "crossing-open",
    label: "Open village crossing",
    view: "overview",
    match: (info) =>
      info?.bridgeOpen === true &&
      Array.isArray(info?.bridges) &&
      info.bridges.some(
        (bridge) =>
          bridge && (bridge.open === true || bridge.status === "open")
      ),
  },
];

const viewsArg = getArg("--views");
const explicitViews = Boolean(viewsArg);
const requestedViews = (viewsArg ? viewsArg.split(",") : DEFAULT_VIEWS)
  .map((value) => value.trim())
  .filter(Boolean);
if (requestedViews.length === 0) {
  console.error("village-visual-proof: --views must list at least one view");
  process.exit(1);
}
for (const view of requestedViews) {
  if (!Object.prototype.hasOwnProperty.call(VIEWS, view)) {
    console.error(
      `village-visual-proof: unknown view "${view}" (expected ${Object.keys(VIEWS).join("|")})`
    );
    process.exit(1);
  }
}

const milestonesArg = getArg("--milestones");
const requestedMilestoneIds = milestonesArg
  ? milestonesArg
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
  : null;
if (requestedMilestoneIds) {
  if (requestedMilestoneIds.length === 0) {
    console.error("village-visual-proof: --milestones must list at least one milestone");
    process.exit(1);
  }
  for (const id of requestedMilestoneIds) {
    if (!ALL_MILESTONES.some((milestone) => milestone.id === id)) {
      console.error(
        `village-visual-proof: unknown milestone "${id}" (expected ${ALL_MILESTONES.map((m) => m.id).join("|")})`
      );
      process.exit(1);
    }
  }
}
const requestedMilestones = requestedMilestoneIds
  ? requestedMilestoneIds.map((id) =>
      ALL_MILESTONES.find((milestone) => milestone.id === id)
    )
  : [];
// Explicit --views apply each requested milestone to every requested view
// (e.g. --views gameplay,overview --milestones delivery,crossing-open captures
// both camera framings at the same milestone). Without --views, milestones keep
// their default camera view; without --milestones, each requested view selects
// its own default milestone.
const selectedCaptures = requestedMilestoneIds
  ? explicitViews
    ? requestedViews.flatMap((view) =>
        requestedMilestones.map((milestone) => ({ view, milestone }))
      )
    : requestedMilestones.map((milestone) => ({
        view: milestone.view,
        milestone,
      }))
  : requestedViews.flatMap((view) =>
      ALL_MILESTONES.filter((milestone) => milestone.view === view).map(
        (milestone) => ({ view, milestone })
      )
    );
if (selectedCaptures.length === 0) {
  console.error("village-visual-proof: no milestones selected for the requested views");
  process.exit(1);
}
const activeViews = [...new Set(selectedCaptures.map(({ view }) => view))];
const captureIdFor = (view, milestoneId) => `${view}:${milestoneId}`;
const expectedCaptureIds = selectedCaptures.map(({ view, milestone }) =>
  captureIdFor(view, milestone.id)
);

const HUD_HIDDEN_CSS =
  "body *:not(canvas){visibility:hidden !important;} " +
  "canvas{visibility:visible !important;} " +
  "html,body{background:#f6eedb !important;}";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function filePath(name) {
  return path.join(outDir, `${prefix}${name}`);
}

const round = (value, digits = 4) => {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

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

const reachable = await isServerReachable();
if (!reachable) {
  const message = `dev server not reachable at ${baseUrl} (start it with \`npm run dev\`)`;
  if (allowSkip) {
    console.log(`village-visual-proof: ${message} — skipped with --allow-skip`);
    process.exit(0);
  }
  console.error(
    `village-visual-proof: failed — ${message}; pass --allow-skip to opt out explicitly`
  );
  process.exit(1);
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  const message = "Playwright is not installed in this workspace";
  if (allowSkip) {
    console.log(`village-visual-proof: ${message} — skipped with --allow-skip`);
    process.exit(0);
  }
  console.error(
    `village-visual-proof: failed — ${message}; pass --allow-skip to opt out explicitly`
  );
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

async function clickButton(page, label) {
  await page.evaluate((targetLabel) => {
    const target = Array.from(document.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-label") === targetLabel ||
        button.textContent?.trim() === targetLabel
    );
    if (!target) throw new Error(`Missing button: ${targetLabel}`);
    target.click();
  }, label);
}

async function setHudHidden(page, hidden) {
  await page.evaluate(
    ({ hidden: shouldHide, css }) => {
      const id = "__village-visual-proof-hud-style";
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
        'button, [role="button"], input, select, a, aside, header, nav'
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
      verified: canvasVisible && uiNodes.length > 0 && visibleUi.length === 0,
    };
  });
}

async function readVillageReadiness(page) {
  return page.evaluate((requiredFields) => {
    const inspectFn =
      window.__villageInspect;
    if (typeof inspectFn !== "function") {
      return {
        ok: false,
        reason: "window.__villageInspect is unavailable",
      };
    }
    let info;
    try {
      info = inspectFn();
    } catch (error) {
      return {
        ok: false,
        reason: `inspect() threw: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
    if (!info || typeof info !== "object") {
      return { ok: false, reason: "inspect() returned no village snapshot" };
    }
    if (info.mode !== "village") {
      return {
        ok: false,
        reason: `inspect().mode is ${String(info.mode)}, expected "village"`,
      };
    }
    const missing = requiredFields.filter((field) => !(field in info));
    if (missing.length > 0) {
      return {
        ok: false,
        reason: `missing village inspect fields: ${missing.join(", ")}`,
      };
    }
    if (!Number.isFinite(info.seed)) {
      return { ok: false, reason: "inspect().seed is not a finite number" };
    }
    if (typeof info.layout !== "string" || info.layout.length === 0) {
      return { ok: false, reason: "inspect().layout is missing" };
    }
    if (typeof info.preset !== "string" || info.preset.length === 0) {
      return { ok: false, reason: "inspect().preset is missing" };
    }
    if (!Number.isFinite(info.simTime)) {
      return { ok: false, reason: "inspect().simTime is not a finite number" };
    }
    if (!Array.isArray(info.residents)) {
      return { ok: false, reason: "inspect().residents is not an array" };
    }
    if (!Array.isArray(info.renderedResidents)) {
      return {
        ok: false,
        reason: "inspect().renderedResidents is not an array",
      };
    }
    if (!Number.isFinite(info.deliveries)) {
      return { ok: false, reason: "inspect().deliveries is not a finite number" };
    }
    if (typeof info.bridgeOpen !== "boolean") {
      return { ok: false, reason: "inspect().bridgeOpen is not a boolean" };
    }
    if (!Array.isArray(info.bridges)) {
      return { ok: false, reason: "inspect().bridges is not an array" };
    }
    if (!info.renderer || typeof info.renderer !== "object") {
      return { ok: false, reason: "inspect().renderer is missing" };
    }
    if (!info.perf || typeof info.perf !== "object") {
      return { ok: false, reason: "inspect().perf snapshot is missing" };
    }
    if (!info.visibility || typeof info.visibility !== "object") {
      return { ok: false, reason: "inspect().visibility is missing" };
    }
    return {
      ok: true,
      seed: info.seed,
      layout: info.layout,
      preset: info.preset,
      simTime: info.simTime,
      simSpeed: info.simSpeed,
      residents: info.residents.length,
      deliveries: info.deliveries,
      bridgeOpen: info.bridgeOpen,
    };
  }, REQUIRED_VILLAGE_FIELDS);
}

async function waitForCameraSettled(page, view) {
  const spec = VIEWS[view];
  const deadline = Date.now() + Math.min(timeoutMs, 45000);
  let previous = null;
  await page.waitForTimeout(500);
  for (;;) {
    const camera = await page.evaluate(() => {
      const inspectFn =
        window.__villageInspect;
      return inspectFn?.()?.visibility?.camera ?? null;
    });
    if (!camera) {
      throw new Error(`camera visibility evidence unavailable for view ${view}`);
    }
    const focusReady =
      !spec.expectedFocus || camera.focus === spec.expectedFocus;
    if (focusReady && previous) {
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
      if (delta < 0.004) return camera;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `camera did not settle for view ${view} (focus=${camera.focus}, expected=${spec.expectedFocus ?? "any"})`
      );
    }
    previous = camera;
    await page.waitForTimeout(250);
  }
}

async function waitForMilestoneAndPause(page, milestone) {
  const source = milestone.match.toString();
  const result = await page.evaluate(
    async ({ conditionSource, timeout, label }) => {
      const predicate = new Function(
        "info",
        `return (${conditionSource})(info);`
      );
      const deadline = performance.now() + timeout;
      for (;;) {
        const inspectFn =
          window.__villageInspect;
        const info = inspectFn?.();
        if (!info || info.mode !== "village") {
          throw new Error(
            `village inspection unavailable while waiting for milestone ${label}`
          );
        }
        if (!Array.isArray(info.residents)) {
          throw new Error(
            `village inspect().residents missing while waiting for milestone ${label}`
          );
        }
        if (predicate(info)) {
          if (info.simSpeed !== 0) {
            const pauseButton = Array.from(
              document.querySelectorAll("button")
            ).find(
              (button) =>
                button.getAttribute("aria-label") === "Pause" ||
                button.textContent?.trim() === "Pause"
            );
            if (!pauseButton) {
              throw new Error(`Pause button missing for milestone ${label}`);
            }
            pauseButton.click();
          }
          return {
            matched: true,
            simSpeed: info.simSpeed,
            simTime: Number.isFinite(info.simTime) ? info.simTime : null,
          };
        }
        if (performance.now() > deadline) {
          const lastSimTime =
            Math.round((Number.isFinite(info.simTime) ? info.simTime : 0) * 100) / 100;
          throw new Error(
            `timeout waiting for milestone ${label} (last simTime=${lastSimTime}s, residents=${info.residents.length}, deliveries=${info.deliveries}, bridgeOpen=${info.bridgeOpen})`
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
    { conditionSource: source, timeout: timeoutMs, label: milestone.id }
  );
  if (!result.matched) {
    throw new Error(`milestone ${milestone.id} did not match`);
  }
  await page.waitForFunction(
    () => {
      const inspectFn =
        window.__villageInspect;
      return inspectFn?.()?.simSpeed === 0;
    },
    null,
    { timeout: timeoutMs }
  );
}

async function runViewAttempt(view, milestones, attempt) {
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
  let page;
  try {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    await context.addInitScript(() => {
      try {
        for (const key of Object.keys(window.localStorage)) {
          if (key.startsWith("blocks.village")) {
            window.localStorage.removeItem(key);
          }
        }
      } catch {
        // localStorage can be unavailable in opaque origins.
      }
    });
    page = await context.newPage();
    page.setDefaultTimeout(Math.min(timeoutMs, 120000));
    const consoleErrors = [];
    const pageErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text().slice(0, 400));
      }
    });
    page.on("pageerror", (error) => {
      pageErrors.push(`pageerror: ${error.message}`.slice(0, 400));
    });

    await page.goto(`${baseUrl}/village`, {
      waitUntil: "domcontentloaded",
      timeout: 120000,
    });
    await page.waitForSelector('canvas[aria-label="Village building sandbox"]', {
      timeout: 120000,
    });
    await page.waitForFunction(
      () =>
        typeof window.__villageInspect ===
        "function",
      null,
      { timeout: timeoutMs }
    );
    const readiness = await readVillageReadiness(page);
    if (!readiness.ok) {
      throw new Error(
        `village inspect unusable for ${view}: ${readiness.reason}`
      );
    }
    const attemptToken = `${view}:${attempt}:${Date.now()}`;
    await page.evaluate((token) => {
      window.__villageVisualProofToken = token;
    }, attemptToken);
    const assertNoReload = async (stage) => {
      const currentToken = await page
        .evaluate(() => window.__villageVisualProofToken ?? null)
        .catch(() => null);
      if (currentToken !== attemptToken) {
        throw new Error(
          `dev server reloaded the page during ${stage} (HMR/fast refresh)`
        );
      }
    };

    // Fresh default seed 42 cliffside-harbor village place, paused on setup.
    await clickButton(page, "Pause");
    await page.waitForFunction(
      () => {
        const inspectFn =
          window.__villageInspect;
        return inspectFn?.()?.simSpeed === 0;
      },
      null,
      { timeout: timeoutMs }
    );
    const viewSpec = VIEWS[view];
    if (viewSpec.focusLabel) {
      await clickButton(page, viewSpec.focusLabel);
      await page.waitForTimeout(400);
    }
    await assertNoReload(`${view} setup`);
    await waitForCameraSettled(page, view);
    const settled = await page.evaluate(() => {
      const inspectFn =
        window.__villageInspect;
      const inspect = inspectFn?.();
      return {
        mode: inspect?.mode ?? null,
        seed: inspect?.seed ?? null,
        layout: inspect?.layout ?? null,
        preset: inspect?.preset ?? null,
        simSpeed: inspect?.simSpeed ?? null,
        simTime: inspect?.simTime ?? null,
        cameraFocus: inspect?.visibility?.camera?.focus ?? null,
        residents: Array.isArray(inspect?.residents)
          ? inspect.residents.length
          : null,
        deliveries: inspect?.deliveries ?? null,
        bridgeOpen: inspect?.bridgeOpen ?? null,
        hasRenderer: Boolean(inspect?.renderer),
        hasPerf: Boolean(inspect?.perf),
      };
    });
    if (
      settled.mode !== "village" ||
      settled.seed !== 42 ||
      settled.layout !== "cliffside-harbor" ||
      settled.preset !== "cliffside-harbor" ||
      settled.simSpeed !== 0 ||
      !Number.isFinite(settled.simTime) ||
      settled.simTime < 0 ||
      settled.residents === null ||
      settled.deliveries === null ||
      typeof settled.bridgeOpen !== "boolean" ||
      !settled.hasRenderer ||
      !settled.hasPerf ||
      (viewSpec.expectedFocus &&
        settled.cameraFocus !== viewSpec.expectedFocus)
    ) {
      throw new Error(
        `${view} setup did not settle on the fresh village place (${JSON.stringify(settled)})`
      );
    }

    // Start the live clock.
    await clickButton(page, "1×");
    await page.waitForFunction(
      () => {
        const inspectFn =
          window.__villageInspect;
        return inspectFn?.()?.simSpeed === 1;
      },
      null,
      { timeout: timeoutMs }
    );
    const viewStartedAt = Date.now();
    const captures = [];

    for (let index = 0; index < milestones.length; index += 1) {
      const milestone = milestones[index];
      await waitForMilestoneAndPause(page, milestone);
      await assertNoReload(`${view}:${milestone.id}`);
      const before = await page.evaluate(() => {
        const inspectFn =
          window.__villageInspect;
        return inspectFn?.() ?? null;
      });
      if (!before || before.simSpeed !== 0 || !milestone.match(before)) {
        throw new Error(
          `milestone ${milestone.id} was not held after pausing (${JSON.stringify({
            simSpeed: before?.simSpeed ?? null,
            simTime: before?.simTime ?? null,
          })})`
        );
      }

      const imageName = `${view}-${milestone.id}.png`;
      const imagePath = filePath(imageName);
      await setHudHidden(page, true);
      await page.waitForTimeout(120);
      const hudState = await readHudState(page);
      let screenshotBuffer;
      try {
        screenshotBuffer = await page.screenshot({
          path: imagePath,
          timeout: Math.min(timeoutMs, 120000),
        });
      } finally {
        await setHudHidden(page, false);
      }
      const stat = fs.statSync(imagePath);
      const pngSignatureOk =
        screenshotBuffer.length >= PNG_SIGNATURE.length &&
        screenshotBuffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
      const inspection = await page.evaluate(() => {
        const inspectFn =
          window.__villageInspect;
        return inspectFn?.({ visibility: true }) ?? null;
      });
      if (!inspection) {
        throw new Error(`inspection unavailable for ${view}:${milestone.id}`);
      }
      if (!milestone.match(inspection)) {
        throw new Error(
          `milestone ${milestone.id} no longer matches the captured frame`
        );
      }
      const residents = Array.isArray(inspection.residents)
        ? inspection.residents
        : [];
      const renderedResidents = Array.isArray(inspection.renderedResidents)
        ? inspection.renderedResidents
        : [];
      const visibility = Array.isArray(inspection.visibility?.subjects)
        ? inspection.visibility.subjects
        : [];
      const observation = {
        mode: inspection.mode,
        seed: inspection.seed,
        layout: inspection.layout,
        preset: inspection.preset,
        simTime: inspection.simTime,
        simSpeed: inspection.simSpeed,
        tool: inspection.tool,
        ecosystem: inspection.ecosystem,
        landscape: inspection.landscape,
        emergent: inspection.emergent,
        residents: residents.length,
        renderedResidents: renderedResidents.length,
        movingResidents: residents.filter(
          (resident) => resident?.moving === true
        ).length,
        deliveries: inspection.deliveries,
        bridgeOpen: inspection.bridgeOpen,
        bridges: Array.isArray(inspection.bridges)
          ? inspection.bridges.map((bridge) => ({
              id: bridge?.id ?? null,
              open: bridge?.open === true,
              status: bridge?.status ?? null,
            }))
          : [],
        graphSummary: inspection.graph?.summary ?? null,
        workLabel: inspection.workLabel ?? null,
      };
      const evidence = {
        id: captureIdFor(view, milestone.id),
        label: milestone.label,
        view,
        milestone: milestone.id,
        simTime: Number.isFinite(inspection.simTime) ? inspection.simTime : 0,
        wallMs: Date.now() - viewStartedAt,
        seed: inspection.seed ?? null,
        layout: inspection.layout ?? null,
        preset: inspection.preset ?? null,
        simSpeed: inspection.simSpeed ?? null,
        deliveries: inspection.deliveries ?? null,
        bridgeOpen: inspection.bridgeOpen === true,
        camera: inspection.visibility?.camera ?? inspection.camera ?? null,
        identities: collectLiveEvidenceIdentities(inspection),
        visibility,
        visibilitySummary: summarizeLiveVisibility(visibility),
        observation,
        performance: {
          perf: inspection.perf ?? null,
          renderer: inspection.renderer ?? null,
        },
        screenshot: {
          file: path.relative(repoRoot, imagePath),
          bytes: stat.size,
          exists: stat.size > 0,
          width,
          height,
          hudHidden: true,
          hudHiddenVerified: hudState.verified,
          pngSignatureOk,
        },
      };
      captures.push(evidence);
      const summary = evidence.visibilitySummary;
      console.log(
        `village-visual-proof: ${view}/${milestone.id} -> ${imageName} ` +
          `(simTime=${round(evidence.simTime, 2)}s, ` +
          `seed=${evidence.seed}, layout=${evidence.layout}, ` +
          `residents=${observation.residents}, moving=${observation.movingResidents}, ` +
          `deliveries=${observation.deliveries}, bridgeOpen=${observation.bridgeOpen}, ` +
          `visible=${summary.clear}/${summary.total} clear, ` +
          `occluded=${summary.occluded}, off=${summary.offCamera}, ` +
          `hidden=${summary.hidden}, unknown=${summary.unknown}, ` +
          `identities=${evidence.identities.length}, ` +
          `wall=${round(evidence.wallMs / 1000, 1)}s)`
      );

      if (index < milestones.length - 1) {
        await clickButton(page, "1×");
        await page.waitForFunction(
          () => {
            const inspectFn =
              window.__villageInspect;
            return inspectFn?.()?.simSpeed === 1;
          },
          null,
          { timeout: timeoutMs }
        );
      }
    }

    await assertNoReload(`${view} story`);
    return { captures, consoleErrors, pageErrors };
  } finally {
    await browser.close().catch(() => {});
  }
}

const allCaptures = [];
const allConsoleErrors = [];
const allPageErrors = [];
let fatalError;

for (const view of activeViews) {
  const milestones = selectedCaptures
    .filter((entry) => entry.view === view)
    .map((entry) => entry.milestone);
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await runViewAttempt(view, milestones, attempt);
      allCaptures.push(...result.captures);
      allConsoleErrors.push(...result.consoleErrors);
      allPageErrors.push(...result.pageErrors);
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (attempt < maxAttempts) {
        console.warn(
          `village-visual-proof: ${view} attempt ${attempt} failed (${message}); retrying from a fresh isolated page`
        );
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }
  if (lastError) {
    fatalError = lastError;
    break;
  }
}
if (fatalError) {
  console.error(
    `village-visual-proof: failed — ${
      fatalError instanceof Error ? fatalError.message : String(fatalError)
    }`
  );
  if (
    process.env.DEBUG &&
    fatalError instanceof Error &&
    fatalError.stack
  ) {
    console.error(fatalError.stack);
  }
  process.exit(1);
}

const lastCapture = allCaptures[allCaptures.length - 1];
const report = {
  generatedAt: new Date().toISOString(),
  url: `${baseUrl}/village`,
  viewport: { width, height },
  seed: lastCapture?.seed ?? null,
  layout: lastCapture?.layout ?? null,
  preset: lastCapture?.preset ?? null,
  renderer: lastCapture?.performance?.renderer ?? null,
  captures: allCaptures,
  consoleErrors: allConsoleErrors,
  pageErrors: allPageErrors,
};
const reportPath = filePath("visual-proof.json");
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

const validation = validateLiveVisualProofReport(report, {
  expectedCaptureIds,
  requireTrace: false,
  requireFrameTiming: false,
  requireQuality: false,
  requireZeroErrors: true,
});
if (!validation.ok) {
  console.error("village-visual-proof: strict evidence validation failed:");
  for (const failure of validation.failures) {
    console.error(`  - ${failure}`);
  }
  console.error(
    `village-visual-proof: wrote report for inspection: ${path.relative(
      repoRoot,
      reportPath
    )}`
  );
  process.exit(1);
}

console.log("");
console.log(
  "| view | milestone | sim time | seed/layout | residents (moving) | deliveries | bridge open | visibility clear/occ/off/hidden/unknown | identities | image |"
);
console.log("| --- | --- | ---: | --- | ---: | ---: | --- | --- | ---: | --- |");
for (const capture of allCaptures) {
  const summary = capture.visibilitySummary;
  console.log(
    `| ${capture.view} | ${capture.milestone} | ${round(
      capture.simTime,
      2
    )}s | ${capture.seed}/${capture.layout} | ${
      capture.observation.residents
    } (${capture.observation.movingResidents}) | ${
      capture.observation.deliveries
    } | ${capture.observation.bridgeOpen} | ${summary.clear}/${
      summary.occluded
    }/${summary.offCamera}/${summary.hidden}/${summary.unknown} | ${
      capture.identities.length
    } | ${capture.screenshot?.file ?? "missing"} |`
  );
}
console.log(
  `village-visual-proof: wrote ${path.relative(repoRoot, reportPath)} (${allCaptures.length} milestone captures)`
);

#!/usr/bin/env node
/**
 * Live browser visual proof for the village environment/placement contract.
 *
 * Runs against the live `/village` village settlement at 1× and HUD hidden,
 * exercising real pointer edits through the scene:
 * - fresh bridge placement over new water (validated preview/commit),
 * - multiple bridge placements in the same environment,
 * - right-click damage (closed edge + repair site), autonomous 1× repair
 *   completion applied once and acknowledged back to core,
 * - Shift+right-click demolition and re-adding a fresh bridge at the old cell
 *   with matching asset family/span/yaw,
 * - isolated v2 save/reload preserving placements, revision, completion ids
 *   and exact resolved geometry.
 *
 * Outputs screenshots and report.json under `.village-proof/village-environment`.
 * Strict by default; `--allow-skip` only skips an unavailable server/Playwright.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  gridCellWorld,
  projectWorldToScreen,
  round,
  VILLAGE_STORAGE_KEY,
  villageStorageKeyForLayout,
} from "./village-proof-lib.mjs";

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
  getArg("--out") || ".village-proof/village-environment"
);
const allowSkip = hasFlag("--allow-skip");
const width = Number.parseInt(getArg("--width") || "1280", 10) || 1280;
const height = Number.parseInt(getArg("--height") || "800", 10) || 800;
const timeoutMs = Number.parseInt(getArg("--timeout-ms") || "180000", 10) || 180000;
const launchChannel =
  getArg("--channel") ||
  process.env.VILLAGE_VILLAGE_PROOF_CHANNEL ||
  "chrome";
const HUD_HIDDEN_CSS =
  "body *:not(canvas){visibility:hidden !important;} " +
  "canvas{visibility:visible !important;} " +
  "html,body{background:#f6eedb !important;}";
const LEGACY_PLACE_KEY = "blocks.village.v1";
const LEGACY_SIM_KEY = "blocks.village.v1.sim";

fs.mkdirSync(outDir, { recursive: true });

async function serverReachable() {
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

function fail(message) {
  throw new Error(message);
}

async function waitInspection(page) {
  await page.waitForFunction(
    () =>
      typeof window.__villageInspect ===
      "function",
    null,
    { timeout: timeoutMs }
  );
  await page.waitForFunction(() => {
    const inspect = window.__villageInspect;
    const info = inspect?.();
    return Boolean(info && info.mode === "village");
  }, null, { timeout: timeoutMs });
  await page.waitForTimeout(350);
}

async function inspect(page) {
  return page.evaluate(() => {
    const inspectFn = window.__villageInspect;
    return inspectFn?.() ?? null;
  });
}

async function readStorage(page, key) {
  return page.evaluate(
    ({ key, legacyPlaceKey, legacySimKey }) => {
      const raw = window.localStorage.getItem(key);
      let parsed = null;
      if (raw !== null) {
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = { parseError: true };
        }
      }
      return {
        keys: Object.keys(window.localStorage).sort(),
        raw: parsed,
        legacyPlace: window.localStorage.getItem(legacyPlaceKey),
        legacySim: window.localStorage.getItem(legacySimKey),
      };
    },
    { key, legacyPlaceKey: LEGACY_PLACE_KEY, legacySimKey: LEGACY_SIM_KEY }
  );
}

async function clickButton(page, label) {
  return page.evaluate(async (targetLabel) => {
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
      if (!menuButton) return false;
      menuButton.click();
      let target = null;
      for (let attempt = 0; attempt < 25 && !target; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        target =
          Array.from(document.querySelectorAll("button")).find(matches) ?? null;
      }
      if (!target) return false;
      target.click();
      return true;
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
        if (!categoryButton) return false;
        categoryButton.click();
        for (let attempt = 0; attempt < 25 && !target; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          target = findToolButton();
        }
      }
      if (!target) return false;
      target.click();
      return true;
    }
    const target = Array.from(document.querySelectorAll("button")).find(matches);
    if (!target) return false;
    target.click();
    return true;
  }, label);
}

async function setPaused(page, paused) {
  const info = await inspect(page);
  if (!info) return;
  if (paused && info.simSpeed !== 0) {
    const clicked = await clickButton(page, "Pause");
    if (!clicked) fail("Pause button unavailable");
    await page.waitForFunction(() => {
      const fn = window.__villageInspect;
      return fn?.()?.simSpeed === 0;
    }, null, { timeout: 10000 });
  } else if (!paused && info.simSpeed !== 1) {
    const clicked = await clickButton(page, "1×");
    if (!clicked) fail("1x button unavailable");
    await page.waitForFunction(() => {
      const fn = window.__villageInspect;
      return fn?.()?.simSpeed === 1;
    }, null, { timeout: 10000 });
  }
}

async function setHudHidden(page, hidden) {
  await page.evaluate(
    ({ hidden: shouldHide, css }) => {
      const id = "__shore_env_proof_hud";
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
  await page.waitForTimeout(80);
}

async function hudHiddenState(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector(
      'canvas[aria-label="Village building sandbox"]'
    );
    const visibleUi = Array.from(
      document.querySelectorAll(
        'button, [role="button"], input, select, a, aside, header, nav, [role="status"]'
      )
    )
      .filter((node) => getComputedStyle(node).visibility !== "hidden")
      .map((node) => node.getAttribute("aria-label") || node.textContent?.trim());
    return {
      canvasVisible: canvas
        ? getComputedStyle(canvas).visibility === "visible"
        : false,
      visibleUiCount: visibleUi.length,
      verified: Boolean(canvas) && visibleUi.length === 0,
    };
  });
}

async function capture(page, name, label) {
  await setPaused(page, true);
  await setHudHidden(page, true);
  const hud = await hudHiddenState(page);
  if (!hud.verified || !hud.canvasVisible) {
    fail(`HUD-hidden verification failed for ${name}: ${JSON.stringify(hud)}`);
  }
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, timeout: timeoutMs });
  const bytes = fs.statSync(file).size;
  if (bytes <= 0) fail(`empty screenshot ${name}`);
  await setHudHidden(page, false);
  console.log(`village-environment-proof: captured ${name} (${bytes} bytes)`);
  return { name, label, file: path.relative(repoRoot, file), bytes, hud };
}

async function clickCell(page, cell, options = {}) {
  await setPaused(page, true);
  if (options.tool === "crossing" || options.tool === undefined) {
    await clickButton(page, "Crossing");
  }
  const info = await inspect(page);
  if (!info) fail("inspection unavailable before pointer edit");
  const camera = info.camera ?? info.visibility?.camera;
  const worldPoint = gridCellWorld(cell, 24);
  const screen = projectWorldToScreen(camera, worldPoint);
  if (!screen) fail(`could not project cell ${cell.x},${cell.z}`);
  if (
    screen.x < 4 ||
    screen.y < 4 ||
    screen.x > width - 4 ||
    screen.y > height - 4
  ) {
    fail(
      `cell ${cell.x},${cell.z} projected offscreen at ${round(screen.x)},${round(screen.y)}`
    );
  }
  const before = info.place?.revision ?? 0;
  const beforeWorld = info.simTime;
  if (options.shift) await page.keyboard.down("Shift");
  await page.mouse.move(screen.x, screen.y);
  await page.mouse.click(screen.x, screen.y, {
    button: options.button === "right" ? "right" : "left",
  });
  if (options.shift) await page.keyboard.up("Shift");
  await page.waitForFunction(
    (previousRevision) => {
      const fn = window.__villageInspect;
      const current = fn?.();
      return current && (current.place?.revision ?? 0) > previousRevision;
    },
    before,
    { timeout: 10000 }
  ).catch(async () => {
    // Re-read state for a clearer error message.
    const after = await inspect(page);
    fail(
      `pointer edit at ${cell.x},${cell.z} did not advance revision (was ${before}, now ${after?.place?.revision}, sim ${beforeWorld})`
    );
  });
  await page.waitForTimeout(150);
  return inspect(page);
}

function bridgeById(info, id) {
  return (info?.graph?.bridges ?? []).find((bridge) => bridge.id === id) ?? null;
}

function placementById(info, id) {
  return (
    (info?.place?.placements ?? []).find((placement) => placement.id === id) ??
    null
  );
}

function assertBridgeGeometry(info, id, expected = {}) {
  const bridge = bridgeById(info, id);
  if (!bridge) fail(`missing resolved bridge ${id}`);
  if (expected.variant && bridge.variant !== expected.variant) {
    fail(`bridge ${id} variant ${bridge.variant} != ${expected.variant}`);
  }
  if (expected.visualAssetId && bridge.visualAssetId !== expected.visualAssetId) {
    fail(
      `bridge ${id} asset ${bridge.visualAssetId} != ${expected.visualAssetId}`
    );
  }
  if (expected.open !== undefined && bridge.open !== expected.open) {
    fail(`bridge ${id} open ${bridge.open} != ${expected.open}`);
  }
  if (expected.yaw !== undefined && Math.abs(bridge.yaw - expected.yaw) > 1e-6) {
    fail(`bridge ${id} yaw ${bridge.yaw} != ${expected.yaw}`);
  }
  if (expected.span !== undefined && Math.abs(bridge.span - expected.span) > 1e-6) {
    fail(`bridge ${id} span ${bridge.span} != ${expected.span}`);
  }
  if (
    expected.endpointCells &&
    JSON.stringify(bridge.endpointCells) !== JSON.stringify(expected.endpointCells)
  ) {
    fail(
      `bridge ${id} endpoints ${JSON.stringify(bridge.endpointCells)} != ${JSON.stringify(expected.endpointCells)}`
    );
  }
  return bridge;
}

function snapshotGeometry(info) {
  return (info.graph?.bridges ?? []).map((bridge) => ({
    id: bridge.id,
    placementId: bridge.placementId,
    cells: bridge.cells,
    endpointCells: bridge.endpointCells,
    yaw: round(bridge.yaw, 6),
    span: round(bridge.span, 6),
    variant: bridge.variant,
    visualAssetId: bridge.visualAssetId,
    status: bridge.status,
    open: bridge.open,
  }));
}

async function runCliffside(browser) {
  const key = villageStorageKeyForLayout("cliffside-harbor");
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  await page.goto(`${baseUrl}/village?seed=42`, {
    waitUntil: "domcontentloaded",
    timeout: timeoutMs,
  });
  await waitInspection(page);
  await page.evaluate(
    ({ key, legacyPlaceKey, legacySimKey }) => {
      window.localStorage.removeItem(key);
      window.localStorage.setItem(legacyPlaceKey, "proof-legacy-place");
      window.localStorage.setItem(legacySimKey, "proof-legacy-sim");
    },
    {
      key: VILLAGE_STORAGE_KEY,
      legacyPlaceKey: LEGACY_PLACE_KEY,
      legacySimKey: LEGACY_SIM_KEY,
    }
  );
  await page.reload({ waitUntil: "domcontentloaded", timeout: timeoutMs });
  await waitInspection(page);
  await clickButton(page, "Focus camera: Overview").catch(() => {});
  const checks = [];
  const check = (name, condition, detail = "") => {
    if (!condition) fail(`check failed: ${name}${detail ? ` (${detail})` : ""}`);
    checks.push({ name, ok: true, detail });
    console.log(`  ok - ${name}${detail ? `: ${detail}` : ""}`);
  };

  const initial = await inspect(page);
  check(
    "fresh game materializes two explicit starter rope placements",
    initial.place?.placements?.length === 2 &&
      initial.graph?.bridges?.length === 2,
    `${initial.place?.placements?.length} placements`
  );
  const mainGeometry = assertBridgeGeometry(initial, "bridge:10,15", {
    variant: "rope",
    visualAssetId: "bridge-rope",
    open: true,
    span: 1.22,
  });
  const upperGeometry = assertBridgeGeometry(initial, "bridge:10,6", {
    variant: "rope",
    visualAssetId: "bridge-rope",
    open: true,
    span: 1.22,
  });
  check(
    "starter placements carry canonical endpoints/yaw/span",
    mainGeometry.endpointCells.length === 2 && Number.isFinite(mainGeometry.yaw),
    `main yaw=${round(mainGeometry.yaw, 4)}, upper yaw=${round(upperGeometry.yaw, 4)}`
  );
  const captures = [];
  captures.push(
    await capture(page, "01-initial-two-placements", "Fresh game with explicit rope placements")
  );

  // Fresh placement over fresh water at (10,19), then multiple bridges.
  const afterFresh = await clickCell(page, { x: 10, z: 19 });
  const freshGeometry = assertBridgeGeometry(afterFresh, "bridge:10,19", {
    variant: "rope",
    visualAssetId: "bridge-rope",
    open: true,
    span: 1.22,
  });
  check(
    "fresh placement over new water resolves open rope bridge and adds graph edge",
    Boolean(freshGeometry) &&
      afterFresh.graph.bridges.length === 3 &&
      Boolean(placementById(afterFresh, "bridge:10,19")),
    `revision ${afterFresh.place.revision}`
  );
  check(
    "multiple bridges are ordinary simultaneous placements",
    afterFresh.graph.bridges.every((bridge) => bridge.open === true),
    afterFresh.graph.bridges.map((bridge) => bridge.id).join(", ")
  );
  captures.push(
    await capture(page, "02-fresh-placement-multiple-bridges", "Fresh water bridge added beside two starter bridges")
  );

  // Damage main crossing with real right-click.
  const afterDamage = await clickCell(
    page,
    { x: 10, z: 15 },
    { button: "right" }
  );
  const damagedMain = assertBridgeGeometry(afterDamage, "bridge:10,15", {
    open: false,
  });
  check(
    "right-click damage closes edge and keeps repair site/placement identity",
    damagedMain.status === "damaged" &&
      placementById(afterDamage, "bridge:10,15")?.status === "damaged" &&
      afterDamage.graph.bridgeOpen === false &&
      (afterDamage.core?.sites ?? []).some(
        (site) => site.id === "bridge:10,15" && site.kind === "bridge"
      ),
    `revision ${afterDamage.place.revision}`
  );
  captures.push(
    await capture(page, "03-damage-retains-repair-site", "Main crossing damaged; fresh and upper bridges stay open")
  );

  // Resume 1x and wait for autonomous repair completion + environment ack.
  await setPaused(page, false);
  let repaired = null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const info = await inspect(page);
    if (placementById(info, "bridge:10,15")?.status === "open") {
      repaired = info;
      break;
    }
    await page.waitForTimeout(250);
  }
  if (!repaired) {
    const timedOut = await inspect(page);
    fail(
      `autonomous 1x bridge repair did not complete in time (sim=${timedOut?.simTime}, placements=${(timedOut?.place?.placements ?? [])
        .map((placement) => `${placement.id}:${placement.status}`)
        .join(",")})`
    );
  }
  const repairedMain = assertBridgeGeometry(repaired, "bridge:10,15", {
    open: true,
  });
  const appliedIds = repaired.place?.appliedCompletionIds ?? [];
  check(
    "1x autonomous repair completion opens placement and acknowledges once",
    repairedMain.status === "open" &&
      appliedIds.length === 1 &&
      appliedIds[0].startsWith("completion:") &&
      repaired.place.revision > afterFresh.place.revision,
    `completion ${appliedIds[0]}, revision ${repaired.place.revision}`
  );
  captures.push(
    await capture(page, "04-repaired-completion-ack", "Autonomous 1x repair opened the damaged crossing")
  );

  // Demolish upper crossing and re-add at old cell; geometry matches starter.
  const afterDemolish = await clickCell(
    page,
    { x: 10, z: 6 },
    { button: "right", shift: true }
  );
  check(
    "Shift+right-click demolition removes placement, site and edge",
    !placementById(afterDemolish, "bridge:10,6") &&
      !bridgeById(afterDemolish, "bridge:10,6") &&
      !(afterDemolish.core?.sites ?? []).some(
        (site) => site.id === "bridge:10,6"
      ),
    `remaining ${afterDemolish.graph.bridges.map((bridge) => bridge.id).join(", ")}`
  );
  const afterRebuild = await clickCell(page, { x: 10, z: 6 });
  const rebuilt = assertBridgeGeometry(afterRebuild, "bridge:10,6", {
    variant: upperGeometry.variant,
    visualAssetId: upperGeometry.visualAssetId,
    open: true,
    span: upperGeometry.span,
    yaw: upperGeometry.yaw,
  });
  check(
    "re-adding at old cell resolves the same authored geometry/asset family",
    JSON.stringify(rebuilt.endpointCells) ===
      JSON.stringify(upperGeometry.endpointCells) &&
      rebuilt.variant === upperGeometry.variant &&
      rebuilt.visualAssetId === upperGeometry.visualAssetId,
    `asset=${rebuilt.visualAssetId} yaw=${round(rebuilt.yaw, 4)} span=${rebuilt.span}`
  );
  captures.push(
    await capture(page, "05-rebuild-old-cell", "Demolished upper crossing rebuilt with matching geometry")
  );

  const beforeReload = await inspect(page);
  const beforeStorage = await readStorage(page, key);
  check(
    "v2 save persists authoritative place snapshot, revision and completion ids",
    beforeStorage.raw?.v === 2 &&
      beforeStorage.raw.place?.revision === beforeReload.place.revision &&
      JSON.stringify(beforeStorage.raw.place?.appliedCompletionIds) ===
        JSON.stringify(beforeReload.place.appliedCompletionIds) &&
      (beforeStorage.raw.place?.placements?.length ?? 0) === 3 &&
      beforeStorage.legacyPlace === "proof-legacy-place" &&
      beforeStorage.legacySim === "proof-legacy-sim",
    `placements=${beforeStorage.raw?.place?.placements?.length}`
  );
  await page.reload({ waitUntil: "domcontentloaded", timeout: timeoutMs });
  await waitInspection(page);
  await setPaused(page, true);
  const afterReload = await inspect(page);
  const geometryEqual =
    JSON.stringify(snapshotGeometry(afterReload)) ===
    JSON.stringify(snapshotGeometry(beforeReload));
  const revisionEqual =
    afterReload.place.revision === beforeReload.place.revision;
  const completionIdsEqual =
    JSON.stringify(afterReload.place.appliedCompletionIds) ===
    JSON.stringify(beforeReload.place.appliedCompletionIds);
  const timeDelta = afterReload.simTime - beforeReload.simTime;
  check(
    "reload reproduces placements, geometry, revision and applied completion ids",
    geometryEqual && revisionEqual && completionIdsEqual && timeDelta >= 0 && timeDelta < 2,
    `revision ${afterReload.place.revision}, tick ${afterReload.core?.tick}, timeDelta=${round(timeDelta, 3)}`
  );
  captures.push(
    await capture(page, "06-reload-restored", "Reloaded isolated save with all three bridges and revision intact")
  );
  check(
    "live browser page had no uncaught errors",
    pageErrors.length === 0,
    pageErrors.join("; ")
  );
  await context.close();
  return { checks, captures, geometry: snapshotGeometry(afterReload), pageErrors };
}

async function main() {
  if (!(await serverReachable())) {
    if (allowSkip) {
      console.log("village-environment-proof: skipped (server unavailable)");
      process.exit(0);
    }
    fail(`dev server unavailable at ${baseUrl} (use --allow-skip to opt out)`);
  }
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch (error) {
    if (allowSkip) {
      console.log("village-environment-proof: skipped (playwright unavailable)");
      process.exit(0);
    }
    throw error;
  }
  const launchArgs = [
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
  ];
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      channel: launchChannel,
      args: launchArgs,
    });
  } catch {
    browser = await chromium.launch({ headless: true, args: launchArgs });
  }
  try {
    console.log("village-environment-proof: Cliffside Harbor");
    const cliffside = await runCliffside(browser);
    const report = {
      kind: "village-environment-proof",
      version: 1,
      url: `${baseUrl}/village`,
      seed: 42,
      hudHidden: true,
      speed: 1,
      cliffside,
      ok: true,
    };
    const reportPath = path.join(outDir, "report.json");
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`village-environment-proof: PASS -> ${path.relative(repoRoot, reportPath)}`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(
    `village-environment-proof: FAILED — ${
      error instanceof Error ? error.message : String(error)
    }`
  );
  process.exit(1);
});

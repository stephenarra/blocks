/**
 * Live `/village` HUD-hidden screenshots for agent proof loops.
 *
 * Strict: missing dev server or Playwright throws `VillageScreenshotError`.
 * Hermetic tests cover parsing and MCP assembly; browser capture is documented
 * for `npm run village -- screenshot`.
 */

import fs from "node:fs";
import path from "node:path";

import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  VILLAGE_LAYOUT_IDS,
  isVillageLayoutId,
  normalizeVillageLayout,
  type VillageLayoutId,
} from "../apps/web/src/village-engine/layouts";
import {
  parseVillageSave,
  villageStorageKeyFor,
  type VillageSaveV2,
} from "../apps/web/src/village-engine/save";
import { formatVillageSearch } from "../apps/web/src/village-engine/villageHudSession";

export const VILLAGE_SCREENSHOT_VIEW_IDS = [
  "gameplay",
  "overview",
] as const;

export type VillageScreenshotViewId =
  (typeof VILLAGE_SCREENSHOT_VIEW_IDS)[number];

const VIEW_SPECS: Record<
  VillageScreenshotViewId,
  { focusLabel: string | null; expectedFocus: string | null }
> = {
  gameplay: { focusLabel: null, expectedFocus: null },
  overview: {
    focusLabel: "Focus camera: Overview",
    expectedFocus: "overview",
  },
};

export const HUD_HIDDEN_CSS =
  "body *:not(canvas){visibility:hidden !important;} " +
  "canvas{visibility:visible !important;} " +
  "html,body{background:#f6eedb !important;}";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export interface VillageScreenshotInspectSnapshot {
  seed: number | null;
  layout: string | null;
  preset: string | null;
  simTime: number | null;
  simSpeed: number | null;
  cameraFocus: string | null;
}

export interface VillageScreenshotCapture {
  view: VillageScreenshotViewId;
  file: string;
  relativeFile: string;
  bytes: number;
  hudHidden: boolean;
  hudHiddenVerified: boolean;
  inspect: VillageScreenshotInspectSnapshot;
}

export interface VillageScreenshotResult {
  generatedAt: string;
  url: string;
  viewport: { width: number; height: number };
  outDir: string;
  captures: VillageScreenshotCapture[];
}

export interface VillageScreenshotRequest {
  repoRoot: string;
  baseUrl: string;
  outDir: string;
  views: VillageScreenshotViewId[];
  width: number;
  height: number;
  seed: number;
  layout: VillageLayoutId;
  ecosystem: boolean;
  landscape: boolean;
  emergent: boolean;
  timeoutMs: number;
  prefix: string;
  saveJson: string | null;
  storageKey: string | null;
}

export class VillageScreenshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VillageScreenshotError";
  }
}

type FlagMap = Record<string, string | boolean>;

function flagString(flags: FlagMap, name: string): string | null {
  const value = flags[name];
  return typeof value === "string" ? value : null;
}

function flagNumber(flags: FlagMap, name: string): number | null {
  const raw = flagString(flags, name);
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function flagBool(flags: FlagMap, name: string): boolean | null {
  if (flags[name] === undefined) return null;
  if (typeof flags[name] === "boolean") return flags[name];
  const raw = String(flags[name]).trim().toLowerCase();
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") {
    return true;
  }
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") {
    return false;
  }
  return null;
}

export function parseVillageScreenshotViews(
  raw: string | null | undefined
): VillageScreenshotViewId[] | { error: string } {
  const requested = (raw ? raw.split(",") : [...VILLAGE_SCREENSHOT_VIEW_IDS])
    .map((value) => value.trim())
    .filter(Boolean);
  if (requested.length === 0) {
    return { error: "at least one view is required" };
  }
  for (const view of requested) {
    if (
      !VILLAGE_SCREENSHOT_VIEW_IDS.includes(view as VillageScreenshotViewId)
    ) {
      return {
        error: `unknown view "${view}" (expected ${VILLAGE_SCREENSHOT_VIEW_IDS.join("|")})`,
      };
    }
  }
  return requested as VillageScreenshotViewId[];
}

export function villageScreenshotDefaults(
  repoRoot: string
): Omit<VillageScreenshotRequest, "views"> {
  return {
    repoRoot,
    baseUrl: (
      process.env.VILLAGE_URL || "http://localhost:3000"
    ).replace(/\/$/, ""),
    outDir: path.join(repoRoot, ".village-proof", "live-screenshots"),
    width: 1280,
    height: 800,
    seed: 42,
    layout: "cliffside-harbor",
    ecosystem: true,
    landscape: false,
    emergent: false,
    timeoutMs: 120_000,
    prefix: "",
    saveJson: null,
    storageKey: null,
  };
}

export function villageScreenshotSaveFromJson(
  raw: string,
  source: string
): VillageSaveV2 | { error: string } {
  const save = parseVillageSave(raw);
  if (!save) {
    return {
      error: `invalid village v2 save JSON in ${source} (write one with --out)`,
    };
  }
  return save;
}

export function applyVillageScreenshotSave(
  request: VillageScreenshotRequest,
  save: VillageSaveV2,
  flags: FlagMap
): VillageScreenshotRequest | { error: string } {
  const layout = normalizeVillageLayout(
    save.layout ?? DEFAULT_VILLAGE_LAYOUT_ID
  );
  const ecosystem = save.ecosystem === true;
  const landscape = save.landscape === true;
  const emergent = save.emergent === true;
  const seedFlag = flagNumber(flags, "seed");
  if (seedFlag !== null && Math.floor(seedFlag) !== save.seed) {
    return {
      error: `saved village uses seed ${save.seed}, layout ${layout}`,
    };
  }
  const layoutRaw = flagString(flags, "layout");
  if (layoutRaw !== null && layoutRaw !== layout) {
    return {
      error: `saved village uses seed ${save.seed}, layout ${layout}`,
    };
  }
  for (const [flag, value] of [
    ["ecosystem", ecosystem],
    ["landscape", landscape],
    ["emergent", emergent],
  ] as const) {
    const requested = flagBool(flags, flag);
    if (requested !== null && requested !== value) {
      return {
        error: `saved village uses seed ${save.seed}, layout ${layout}, ecosystem ${ecosystem}, landscape ${landscape}, emergent ${emergent}`,
      };
    }
  }
  return {
    ...request,
    seed: save.seed,
    layout,
    ecosystem,
    landscape,
    emergent,
    saveJson: JSON.stringify(save),
    storageKey: villageStorageKeyFor(layout),
  };
}

export function parseVillageScreenshotFlags(
  flags: FlagMap,
  repoRoot: string
): VillageScreenshotRequest | { error: string } {
  const defaults = villageScreenshotDefaults(repoRoot);
  const views = parseVillageScreenshotViews(flagString(flags, "views"));
  if ("error" in views) return views;

  const layoutRaw = flagString(flags, "layout");
  let layout = defaults.layout;
  if (layoutRaw !== null) {
    if (!isVillageLayoutId(layoutRaw)) {
      return {
        error: `--layout expects ${VILLAGE_LAYOUT_IDS.join(" or ")}, got "${layoutRaw}"`,
      };
    }
    layout = layoutRaw;
  } else if (flags.layout === true) {
    return { error: `--layout requires ${VILLAGE_LAYOUT_IDS.join(" or ")}` };
  }

  const seedFlag = flagNumber(flags, "seed");
  const seed = seedFlag !== null ? Math.floor(seedFlag) : defaults.seed;
  if (seed <= 0) {
    return { error: "--seed must be a positive integer" };
  }

  const ecosystem = flagBool(flags, "ecosystem") ?? defaults.ecosystem;
  const landscape = flagBool(flags, "landscape") ?? defaults.landscape;
  const emergent = flagBool(flags, "emergent") ?? defaults.emergent;

  const baseUrl = (
    flagString(flags, "base-url") || defaults.baseUrl
  ).replace(/\/$/, "");
  const outRaw = flagString(flags, "out");
  const outDir = path.resolve(repoRoot, outRaw || defaults.outDir);
  const prefix = flagString(flags, "prefix") ?? defaults.prefix;

  const width = flagNumber(flags, "width") ?? defaults.width;
  const height = flagNumber(flags, "height") ?? defaults.height;
  if (width <= 0 || height <= 0) {
    return { error: "--width and --height must be positive" };
  }

  const timeoutMs = flagNumber(flags, "timeout-ms") ?? defaults.timeoutMs;
  if (timeoutMs <= 0) {
    return { error: "--timeout-ms must be positive" };
  }

  const request: VillageScreenshotRequest = {
    repoRoot,
    baseUrl,
    outDir,
    views,
    width,
    height,
    seed,
    layout,
    ecosystem,
    landscape,
    emergent,
    timeoutMs,
    prefix,
    saveJson: null,
    storageKey: null,
  };

  if (flags.file === true) {
    return { error: "--file requires a village v2 save JSON path" };
  }
  const fileRaw = flagString(flags, "file");
  if (fileRaw === null) return request;

  const filePath = path.resolve(repoRoot, fileRaw);
  if (!fs.existsSync(filePath)) {
    return { error: `file not found: ${fileRaw}` };
  }
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    return {
      error: `could not read ${fileRaw}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const save = villageScreenshotSaveFromJson(raw, fileRaw);
  if ("error" in save) return save;
  return applyVillageScreenshotSave(request, save, flags);
}

export function parseVillageScreenshotMcpArgs(
  args: Record<string, unknown>,
  repoRoot: string
): VillageScreenshotRequest | { error: string } {
  const flags: FlagMap = {};
  if (args.views !== undefined) {
    if (typeof args.views !== "string") {
      return { error: "`views` must be a comma-separated string" };
    }
    flags.views = args.views;
  }
  for (const key of [
    "base-url",
    "out",
    "prefix",
    "layout",
    "seed",
    "width",
    "height",
    "timeout-ms",
    "file",
  ] as const) {
    const camel = key.replace(/-([a-z])/g, (_, letter: string) =>
      letter.toUpperCase()
    );
    const value = args[camel] ?? args[key];
    if (value !== undefined) {
      if (typeof value === "number" && key !== "seed") {
        flags[key] = String(value);
      } else if (typeof value === "string" || typeof value === "number") {
        flags[key] = String(value);
      } else {
        return { error: `\`${key}\` must be a string or number` };
      }
    }
  }
  for (const key of ["ecosystem", "landscape", "emergent"] as const) {
    if (args[key] !== undefined) {
      if (typeof args[key] !== "boolean") {
        return { error: `\`${key}\` must be a boolean` };
      }
      flags[key] = args[key];
    }
  }
  return parseVillageScreenshotFlags(flags, repoRoot);
}

export function buildVillageScreenshotPath(
  request: Pick<VillageScreenshotRequest, "repoRoot" | "baseUrl" | "seed" | "layout" | "ecosystem" | "landscape" | "emergent">
): string {
  const search = formatVillageSearch({
    layout: request.layout,
    seed: request.seed,
    ecosystem: request.ecosystem,
    landscape: request.landscape,
    emergent: request.emergent,
    hudHidden: false,
  });
  return `${request.baseUrl}/village${search}`;
}

export interface McpScreenshotContent {
  content: Array<
    | { type: "text"; text: string }
    | { type: "image"; data: string; mimeType: "image/png" }
  >;
  isError?: boolean;
}

export function assembleVillageScreenshotMcpContent(
  result: VillageScreenshotResult,
  readFileBase64: (filePath: string) => string = (filePath) =>
    fs.readFileSync(filePath).toString("base64")
): McpScreenshotContent {
  const summaryLines = [
    `Live /village screenshots (${result.captures.length} view${result.captures.length === 1 ? "" : "s"})`,
    `URL: ${result.url}`,
    `Viewport: ${result.viewport.width}×${result.viewport.height}`,
    "",
  ];
  for (const capture of result.captures) {
    summaryLines.push(
      `${capture.view}: ${capture.file} (${capture.bytes} bytes, seed=${capture.inspect.seed}, layout=${capture.inspect.layout}, camera=${capture.inspect.cameraFocus ?? "default"})`
    );
  }
  summaryLines.push("", "Inspect JSON:", JSON.stringify(result, null, 2));

  const content: McpScreenshotContent["content"] = [
    { type: "text", text: summaryLines.join("\n") },
  ];
  for (const capture of result.captures) {
    content.push({
      type: "image",
      data: readFileBase64(capture.file),
      mimeType: "image/png",
    });
  }
  return { content };
}

export interface VillageScreenshotRuntime {
  isServerReachable(baseUrl: string): Promise<boolean>;
  launchBrowser(): Promise<{
    newPage(
      viewport: { width: number; height: number },
      init?: { storageKey: string; saveJson: string }
    ): Promise<VillageScreenshotPage>;
    close(): Promise<void>;
  }>;
}

export interface VillageScreenshotPage {
  goto(url: string, options: { timeout: number }): Promise<void>;
  waitForSelector(selector: string, options: { timeout: number }): Promise<void>;
  waitForFunction(
    pageFunction: (...args: unknown[]) => boolean,
    arg: unknown,
    options: { timeout: number }
  ): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(pageFunction: (...args: unknown[]) => T, ...args: unknown[]): Promise<T>;
  screenshot(options: { path: string; timeout: number }): Promise<Buffer>;
}

async function defaultIsServerReachable(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/village`, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

async function defaultLaunchBrowser(): Promise<
  VillageScreenshotRuntime["launchBrowser"] extends () => Promise<infer R>
    ? R
    : never
> {
  let chromium: { launch(options: { headless: boolean; args: string[] }): Promise<{
    newContext(options: {
      viewport: { width: number; height: number };
      deviceScaleFactor: number;
    }): Promise<{
      addInitScript(
        fn: (
          injected: { storageKey: string; saveJson: string } | null
        ) => void,
        arg: { storageKey: string; saveJson: string } | null
      ): Promise<void>;
      newPage(): Promise<VillageScreenshotPage>;
      close(): Promise<void>;
    }>;
    close(): Promise<void>;
  }> };
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    throw new VillageScreenshotError(
      "Playwright is not installed in this workspace"
    );
  }

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--disable-dev-shm-usage",
    ],
  });

  return {
    async newPage(viewport, init) {
      const context = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
      });
      await context.addInitScript(
        (injected: { storageKey: string; saveJson: string } | null) => {
          try {
            for (const key of Object.keys(window.localStorage)) {
              if (key.startsWith("blocks.village")) {
                window.localStorage.removeItem(key);
              }
            }
            if (injected) {
              window.localStorage.setItem(injected.storageKey, injected.saveJson);
            }
          } catch {
            // Ignore opaque-origin storage failures.
          }
        },
        init ?? null
      );
      const rawPage = await context.newPage();
      const page: VillageScreenshotPage = {
        goto: (targetUrl, options) =>
          rawPage.goto(targetUrl, {
            waitUntil: "domcontentloaded",
            timeout: options.timeout,
          }),
        waitForSelector: (selector, options) =>
          rawPage.waitForSelector(selector, options),
        waitForFunction: (pageFunction, arg, options) =>
          rawPage.waitForFunction(pageFunction, arg, options),
        waitForTimeout: (ms) => rawPage.waitForTimeout(ms),
        evaluate: (pageFunction, ...args) =>
          rawPage.evaluate(
            pageFunction as (...innerArgs: unknown[]) => unknown,
            ...args
          ) as Promise<never>,
        screenshot: (options) => rawPage.screenshot(options),
      };
      return page;
    },
    async close() {
      await browser.close();
    },
  };
}

async function clickButton(page: VillageScreenshotPage, label: string) {
  await page.evaluate((targetLabel: string) => {
    const target = Array.from(document.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-label") === targetLabel ||
        button.textContent?.trim() === targetLabel
    );
    if (!target) throw new Error(`Missing button: ${targetLabel}`);
    target.click();
  }, label);
}

async function setHudHidden(page: VillageScreenshotPage, hidden: boolean) {
  await page.evaluate(
    ({ hidden: shouldHide, css }: { hidden: boolean; css: string }) => {
      const id = "__village-screenshot-hud-style";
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

async function readHudHiddenVerified(page: VillageScreenshotPage) {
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
    const visibleUi = uiNodes.filter(
      (node) => getComputedStyle(node).visibility !== "hidden"
    );
    return canvasVisible && uiNodes.length > 0 && visibleUi.length === 0;
  });
}

async function waitForViewFraming(
  page: VillageScreenshotPage,
  view: VillageScreenshotViewId,
  timeoutMs: number
) {
  const spec = VIEW_SPECS[view];
  await page.waitForTimeout(view === "overview" ? 1600 : 900);
  if (!spec.expectedFocus) return;
  await page.waitForFunction(
    (expectedFocus: string) =>
      window.__villageInspect?.({ visibility: true })?.visibility?.camera
        ?.focus === expectedFocus,
    spec.expectedFocus,
    { timeout: Math.min(timeoutMs, 30_000) }
  );
  await page.waitForTimeout(400);
}

async function readInspectSnapshot(
  page: VillageScreenshotPage
): Promise<VillageScreenshotInspectSnapshot> {
  return page.evaluate(() => {
    const info = window.__villageInspect?.() ?? null;
    return {
      seed: typeof info?.seed === "number" ? info.seed : null,
      layout: typeof info?.layout === "string" ? info.layout : null,
      preset: typeof info?.preset === "string" ? info.preset : null,
      simTime: typeof info?.simTime === "number" ? info.simTime : null,
      simSpeed: typeof info?.simSpeed === "number" ? info.simSpeed : null,
      cameraFocus: info?.visibility?.camera?.focus ?? null,
    };
  });
}

export async function captureVillageScreenshots(
  request: VillageScreenshotRequest,
  runtime: VillageScreenshotRuntime = {
    isServerReachable: defaultIsServerReachable,
    launchBrowser: defaultLaunchBrowser,
  }
): Promise<VillageScreenshotResult> {
  const url = buildVillageScreenshotPath(request);
  if (!(await runtime.isServerReachable(request.baseUrl))) {
    throw new VillageScreenshotError(
      `dev server not reachable at ${request.baseUrl} (start it with \`npm run dev\`)`
    );
  }

  fs.mkdirSync(request.outDir, { recursive: true });
  const browser = await runtime.launchBrowser();
  const captures: VillageScreenshotCapture[] = [];

  try {
    const page = await browser.newPage(
      {
        width: request.width,
        height: request.height,
      },
      request.saveJson && request.storageKey
        ? { storageKey: request.storageKey, saveJson: request.saveJson }
        : undefined
    );
    await page.goto(url, { timeout: request.timeoutMs });
    await page.waitForSelector(
      'canvas[aria-label="Village building sandbox"]',
      { timeout: request.timeoutMs }
    );
    await page.waitForFunction(
      () => typeof window.__villageInspect === "function",
      undefined,
      { timeout: request.timeoutMs }
    );
    await page.waitForTimeout(800);
    await clickButton(page, "Pause");
    await page.waitForFunction(
      () => window.__villageInspect?.()?.simSpeed === 0,
      undefined,
      { timeout: request.timeoutMs }
    );
    await page.waitForTimeout(600);

    for (const view of request.views) {
      const spec = VIEW_SPECS[view];
      if (view === "overview") {
        await clickButton(page, "Village menu");
        await page.waitForTimeout(300);
        await clickButton(page, "Focus camera: Overview");
      }
      await waitForViewFraming(page, view, request.timeoutMs);

      const imageName = `${request.prefix}${view}.png`;
      const imagePath = path.join(request.outDir, imageName);
      await setHudHidden(page, true);
      await page.waitForTimeout(120);
      const hudHiddenVerified = await readHudHiddenVerified(page);
      const screenshotBuffer = await page.screenshot({
        path: imagePath,
        timeout: request.timeoutMs,
      });
      await setHudHidden(page, false);

      const stat = fs.statSync(imagePath);
      const pngSignatureOk =
        screenshotBuffer.length >= PNG_SIGNATURE.length &&
        screenshotBuffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
      if (!stat.size || !pngSignatureOk) {
        throw new VillageScreenshotError(
          `screenshot for ${view} is missing or not a PNG`
        );
      }
      if (!hudHiddenVerified) {
        throw new VillageScreenshotError(
          `HUD-hidden capture for ${view} was not verified`
        );
      }

      const inspect = await readInspectSnapshot(page);
      captures.push({
        view,
        file: imagePath,
        relativeFile: path.relative(request.repoRoot, imagePath),
        bytes: stat.size,
        hudHidden: true,
        hudHiddenVerified,
        inspect,
      });
    }
  } finally {
    await browser.close();
  }

  return {
    generatedAt: new Date().toISOString(),
    url,
    viewport: { width: request.width, height: request.height },
    outDir: request.outDir,
    captures,
  };
}
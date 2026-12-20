#!/usr/bin/env node
/**
 * Batch-admit the locked seven-character saga cast sculpts into review-pending
 * studies for /village.
 *
 * For each `<id>.glb` found in --input-dir, runs admit_character_sculpt.py in
 * headless Blender, parses its ADMIT_SUMMARY JSON, checks the 1.2 MiB hero
 * budget and prints a summary table.
 *
 * Usage (from the repository root):
 *   node scripts/blender/batch_admit_cast.mjs [options]
 *
 * Options:
 *   --input-dir <dir>    raw sculpt folder (default scripts/blender/raw-sculpts)
 *   --output-dir <dir>   study GLB folder (default apps/web/public/models/village/studies)
 *   --preview-dir <dir>  preview root (default /tmp/village-cast-previews)
 *   --only <comma-list>  limit to manifest ids, e.g. corbin,alden
 *   --target-tris <n>    override the per-character triangle budget (default 9000)
 *   --dry-run            print the plan without invoking Blender
 *   --help               show this help
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ADMIT_SCRIPT = path.join(SCRIPT_DIR, "admit_character_sculpt.py");

const DEFAULT_INPUT_DIR = "scripts/blender/raw-sculpts";
const DEFAULT_OUTPUT_DIR = "apps/web/public/models/village/studies";
const DEFAULT_PREVIEW_DIR = "/tmp/village-cast-previews";
const MAX_BYTES = Math.round(1.2 * 1024 * 1024);
const MAC_BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender";

/** Locked seven-character cast manifest: id, exact --height and --target-tris. */
const CAST = [
  { id: "gideon", name: "Gideon", species: "Bear", height: 0.96, targetTris: 9000 },
  { id: "mina", name: "Mina", species: "Mouse", height: 0.48, targetTris: 9000 },
  { id: "bramble", name: "Bramble", species: "Sheep", height: 0.78, targetTris: 9000 },
  { id: "corbin", name: "Corbin", species: "Wolf", height: 0.78, targetTris: 9000 },
  { id: "rocco", name: "Rocco", species: "Raccoon", height: 0.62, targetTris: 9000 },
  { id: "alden", name: "Alden", species: "Lion", height: 0.98, targetTris: 9000 },
  { id: "tamsin", name: "Tamsin", species: "Squirrel", height: 0.60, targetTris: 9000 },
];

const CAST_IDS = new Set(CAST.map((entry) => entry.id));

function usage() {
  return `Usage: node scripts/blender/batch_admit_cast.mjs [options]

Admit the seven-character cast raw sculpts into review-pending studies.

Options:
  --input-dir <dir>    Raw sculpt folder (default ${DEFAULT_INPUT_DIR})
  --output-dir <dir>   Study GLB folder (default ${DEFAULT_OUTPUT_DIR})
  --preview-dir <dir>  Preview root (default ${DEFAULT_PREVIEW_DIR})
  --only <comma-list>  Limit to manifest ids (${CAST.map((entry) => entry.id).join(", ")})
  --target-tris <n>    Override per-character triangle budget (default 9000)
  --dry-run            Print the plan without invoking Blender
  --help               Show this help

Blender detection order: BLENDER_BIN, "blender" in PATH, ${MAC_BLENDER}.`;
}

function formatHeight(height) {
  return height.toFixed(2);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "-";
  const mib = bytes / (1024 * 1024);
  if (mib >= 1) return `${mib.toFixed(2)} MiB`;
  return `${Math.round(bytes / 1024)} KiB`;
}

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isExecutable(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function findInPath(command) {
  const pathValue = process.env.PATH || "";
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, command);
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

function detectBlender() {
  const envBin = (process.env.BLENDER_BIN || "").trim();
  if (envBin) {
    const resolved = path.resolve(envBin);
    if (isExecutable(resolved)) {
      return { path: resolved, source: "BLENDER_BIN" };
    }
  }
  const fromPath = findInPath("blender");
  if (fromPath) return { path: fromPath, source: "PATH" };
  if (isExecutable(MAC_BLENDER)) {
    return { path: MAC_BLENDER, source: "macOS app" };
  }
  return null;
}

function parseArgs(argv) {
  const options = {
    inputDir: DEFAULT_INPUT_DIR,
    outputDir: DEFAULT_OUTPUT_DIR,
    previewDir: DEFAULT_PREVIEW_DIR,
    only: null,
    targetTris: null,
    dryRun: false,
    help: false,
  };

  const takeValue = (flag, inlineValue, index) => {
    if (inlineValue !== undefined) return { value: inlineValue, nextIndex: index };
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new Error(`${flag} requires a value`);
    }
    return { value: next, nextIndex: index + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const eq = arg.indexOf("=");
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);

    if (flag === "--input-dir") {
      const { value, nextIndex } = takeValue(flag, inlineValue, i);
      options.inputDir = value;
      i = nextIndex;
    } else if (flag === "--output-dir") {
      const { value, nextIndex } = takeValue(flag, inlineValue, i);
      options.outputDir = value;
      i = nextIndex;
    } else if (flag === "--preview-dir") {
      const { value, nextIndex } = takeValue(flag, inlineValue, i);
      options.previewDir = value;
      i = nextIndex;
    } else if (flag === "--only") {
      const { value, nextIndex } = takeValue(flag, inlineValue, i);
      const ids = value
        .split(",")
        .map((id) => id.trim().toLowerCase())
        .filter(Boolean);
      if (ids.length === 0) {
        throw new Error("--only requires at least one character id");
      }
      for (const id of ids) {
        if (!CAST_IDS.has(id)) {
          throw new Error(
            `Unknown character id "${id}" in --only (valid: ${CAST.map((entry) => entry.id).join(", ")})`,
          );
        }
      }
      options.only = options.only ? new Set([...options.only, ...ids]) : new Set(ids);
      i = nextIndex;
    } else if (flag === "--target-tris") {
      const { value, nextIndex } = takeValue(flag, inlineValue, i);
      const parsed = Number.parseInt(value, 10);
      if (!Number.isFinite(parsed) || String(parsed) !== value.trim() || parsed < 100) {
        throw new Error("--target-tris must be an integer of at least 100");
      }
      options.targetTris = parsed;
      i = nextIndex;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

function renderTable(headers, rows) {
  const widths = headers.map((header, column) =>
    Math.max(
      header.length,
      ...rows.map((row) => String(row[column] ?? "").length),
    ),
  );
  const format = (cells) =>
    cells
      .map((cell, column) => String(cell ?? "").padEnd(widths[column]))
      .join("  ")
      .trimEnd();
  const divider = widths.map((width) => "-".repeat(width)).join("  ");
  return [format(headers), divider, ...rows.map(format)].join("\n");
}

function parseAdmitSummary(output) {
  if (!output) return null;
  const lines = output.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (!line.startsWith("ADMIT_SUMMARY ")) continue;
    try {
      return JSON.parse(line.slice("ADMIT_SUMMARY ".length).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function tailLines(text, count = 12) {
  if (!text) return "";
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(-count)
    .join("\n");
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${error.message}\n`);
    console.error(usage());
    process.exit(2);
  }
  if (options.help) {
    console.log(usage());
    return;
  }

  const selected = CAST.filter(
    (entry) => options.only === null || options.only.has(entry.id),
  );
  const inputDirAbs = path.resolve(options.inputDir);
  const outputDirAbs = path.resolve(options.outputDir);
  const previewDirAbs = path.resolve(options.previewDir);
  const blender = detectBlender();

  const inputDisplay = (entry) =>
    path.join(options.inputDir, `${entry.id}.glb`);
  const outputDisplay = (entry) =>
    path.join(options.outputDir, `${entry.id}_study.glb`);
  const previewDisplay = (entry) => path.join(options.previewDir, entry.id);
  const targetTrisFor = (entry) => options.targetTris ?? entry.targetTris;

  const blenderLabel = blender
    ? `${blender.path} (${blender.source})`
    : "not found (dry run only)";

  console.log(`Blender: ${blenderLabel}`);
  console.log(`Input:   ${options.inputDir}`);
  console.log(`Output:  ${options.outputDir}`);
  console.log(`Preview: ${options.previewDir}/${"<id>"}/`);
  console.log(
    `Mode:    ${options.dryRun ? "dry run" : "admit"} (${selected.length} character${selected.length === 1 ? "" : "s"})`,
  );
  console.log("");

  if (options.dryRun) {
    console.log(`Plan for ${selected.length} character${selected.length === 1 ? "" : "s"}:`);
    for (const entry of selected) {
      const inputAbs = path.join(inputDirAbs, `${entry.id}.glb`);
      const sculptState = isFile(inputAbs) ? "found" : "missing — pending generation";
      console.log(
        `  ${entry.id.padEnd(8)} ${entry.name} (${entry.species})  ${formatHeight(entry.height)} m  ${targetTrisFor(entry)} tris`,
      );
      console.log(`           raw:     ${inputDisplay(entry)} [${sculptState}]`);
      console.log(`           study:   ${outputDisplay(entry)}`);
      console.log(`           preview: ${previewDisplay(entry)}/{front,three-quarter,back}.png`);
    }
    console.log("");
    const rows = selected.map((entry) => [
      entry.name,
      entry.species,
      `${formatHeight(entry.height)} m`,
      String(targetTrisFor(entry)),
      isFile(path.join(inputDirAbs, `${entry.id}.glb`)) ? "ready" : "pending",
    ]);
    console.log(
      renderTable(
        ["Character", "Species", "Height", "Target tris", "Raw sculpt"],
        rows,
      ),
    );
    return;
  }

  const found = selected.filter((entry) =>
    isFile(path.join(inputDirAbs, `${entry.id}.glb`)),
  );
  if (found.length === 0) {
    const dirExists = fs.existsSync(inputDirAbs);
    console.log(
      `No raw character sculpts found in ${options.inputDir}${dirExists ? "" : " (folder does not exist yet)"}.`,
    );
    console.log("");
    console.log(
      `Expected ${selected.length === 1 ? "file" : "files"} named <id>.glb:`,
    );
    for (const entry of selected) {
      console.log(`  ${inputDisplay(entry)}`);
    }
    console.log("");
    console.log("Once the raw sculpts arrive, run:");
    console.log("  node scripts/blender/batch_admit_cast.mjs");
    console.log("Preview the full plan without Blender at any time:");
    console.log("  node scripts/blender/batch_admit_cast.mjs --dry-run");
    return;
  }

  if (!blender) {
    console.error("Error: Blender was not found.");
    console.error(
      `Set BLENDER_BIN, add "blender" to PATH, or install ${MAC_BLENDER}.`,
    );
    process.exit(1);
  }
  if (!isFile(ADMIT_SCRIPT)) {
    console.error(`Error: admission script not found: ${ADMIT_SCRIPT}`);
    process.exit(1);
  }

  const rows = [];
  let admitted = 0;
  let failed = 0;
  let pending = 0;

  for (const entry of selected) {
    const inputAbs = path.join(inputDirAbs, `${entry.id}.glb`);
    if (!isFile(inputAbs)) {
      pending += 1;
      rows.push([
        entry.name,
        entry.species,
        `${formatHeight(entry.height)} m`,
        "-",
        "-",
        "-",
        "-",
        "pending (no raw sculpt)",
      ]);
      continue;
    }

    const outputAbs = path.join(outputDirAbs, `${entry.id}_study.glb`);
    const previewAbs = path.join(previewDirAbs, entry.id);
    const trisBudget = targetTrisFor(entry);
    console.log(
      `Admitting ${entry.name} (${entry.species}) — ${formatHeight(entry.height)} m, target ${trisBudget} tris`,
    );
    console.log(`  raw: ${inputDisplay(entry)}`);
    console.log(`  out: ${outputDisplay(entry)}`);

    const args = [
      "--background",
      "--factory-startup",
      "--python-exit-code",
      "1",
      "--python",
      ADMIT_SCRIPT,
      "--",
      "--input",
      inputAbs,
      "--output",
      outputAbs,
      "--height",
      formatHeight(entry.height),
      "--target-tris",
      String(trisBudget),
      "--render-preview",
      previewAbs,
    ];
    const result = spawnSync(blender.path, args, {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });

    if (result.error) {
      failed += 1;
      console.error(`  failed: ${result.error.message}`);
      rows.push([
        entry.name,
        entry.species,
        `${formatHeight(entry.height)} m`,
        "-",
        "-",
        "-",
        "-",
        "failed (spawn error)",
      ]);
      continue;
    }

    const summary =
      parseAdmitSummary(result.stdout) || parseAdmitSummary(result.stderr);
    if (result.status !== 0 || !summary) {
      failed += 1;
      const reason =
        result.status !== 0
          ? `exit ${result.status}`
          : "missing ADMIT_SUMMARY";
      console.error(`  failed: ${reason}`);
      const excerpt = tailLines(result.stderr) || tailLines(result.stdout);
      if (excerpt) {
        console.error(
          excerpt
            .split("\n")
            .map((line) => `    ${line}`)
            .join("\n"),
        );
      }
      rows.push([
        entry.name,
        entry.species,
        `${formatHeight(entry.height)} m`,
        "-",
        "-",
        "-",
        "-",
        `failed (${reason})`,
      ]);
      continue;
    }

    const bytes = Number(summary.bytes);
    const budgetBytes = Number.isFinite(Number(summary.budget_bytes))
      ? Number(summary.budget_bytes)
      : MAX_BYTES;
    const budgetOk = Number.isFinite(bytes) && bytes <= budgetBytes;
    const previewPaths = summary.previews ? Object.values(summary.previews) : [];
    const previewsOk =
      previewPaths.length > 0 && previewPaths.every((filePath) => isFile(filePath));
    const tris = summary.triangles ?? summary.blend_triangles ?? "-";
    const status =
      !budgetOk || !previewsOk
        ? budgetOk
          ? "failed (missing previews)"
          : "failed (over budget)"
        : "admitted";

    if (status === "admitted") {
      admitted += 1;
    } else {
      failed += 1;
    }

    console.log(
      `  ${status}: ${tris} tris, ${formatBytes(bytes)} / ${formatBytes(budgetBytes)}, previews ${previewsOk ? "ok" : "missing"}`,
    );
    console.log("");

    rows.push([
      entry.name,
      entry.species,
      `${formatHeight(entry.height)} m`,
      String(tris),
      formatBytes(bytes),
      budgetOk ? "ok" : "OVER",
      previewsOk ? "ok" : "missing",
      status,
    ]);
  }

  console.log("Summary");
  console.log(
    renderTable(
      ["Character", "Species", "Height", "Tris", "Size", "Budget", "Preview", "Status"],
      rows,
    ),
  );
  console.log("");
  console.log(
    `Admitted ${admitted}, failed ${failed}, pending ${pending} of ${selected.length}.`,
  );

  if (failed > 0) process.exitCode = 1;
}

main();

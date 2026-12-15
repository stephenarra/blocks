// Run from the repository root. Each sheet is local and uses the game's shaders.
import { build } from "esbuild";
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

async function main() {
  const [, , name, dir, baseline] = process.argv;
  if (!name || !dir)
    throw Error(
      "Expected asset name and directory containing raw, near and far GLBs"
    );
  const { yaw } = JSON.parse(
    await readFile(join(dir, "finish.json"), "utf8")
  ) as { yaw: number };
  const paths = [
    "raw",
    "near.runtime",
    "far.runtime",
    "tiny.runtime",
    "near",
    "far",
    "tiny",
  ].map((level) => join(dir, level + ".glb"));
  const existing: Record<string, string> = {
    badger: "apps/web/public/models/village/badger_hero.glb",
    rock: "apps/web/public/models/village/boulder_a.glb",
    rock_b: "apps/web/public/models/village/boulder_b.glb",
    rock_c: "apps/web/public/models/village/boulder_c.glb",
    rabbit: "apps/web/public/models/village/rabbit_villager_hero.glb",
    oak_trunk: "apps/web/public/models/village/oak.glb",
    blossom_trunk: "apps/web/public/models/village/blossom_trunk.glb",
  };
  const comparison = baseline || existing[name];
  if (comparison) paths.unshift(comparison);
  paths.push("apps/web/public/models/village/hero/cottage.glb");
  const manifest = JSON.parse(
    await readFile("scripts/image-to-3d/batch.json", "utf8")
  );
  const { profile, anchors } = manifest.assets.find(
    (asset: { name: string }) => asset.name === name
  );
  const files = await Promise.all(
    paths.map(async (path) => (await readFile(path)).toString("base64"))
  );
  const bundle = await build({
    entryPoints: ["scripts/blender/render-review.ts"],
    bundle: true,
    write: false,
    platform: "browser",
  });
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    const { png, metrics, porch, missing } = await page.evaluate(
      async (input) => window.reviewVillage(input),
      { name, files, yaw, profile, anchors }
    );
    if (errors.length) throw Error(errors.join("\n"));
    await writeFile(
      join(dir, "metrics.json"),
      JSON.stringify({ metrics, missing }, null, 2) + "\n"
    );
    await writeFile(
      join(dir, "porch.png"),
      Buffer.from(porch.split(",")[1]!, "base64")
    );
    await writeFile(
      join(dir, "review.png"),
      Buffer.from(png.split(",")[1]!, "base64")
    );
  } finally {
    await browser.close();
  }
}
void main();

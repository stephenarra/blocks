// From repo root: tsx scripts/blender/capture-kit.ts /tmp/kit.png
import { build } from "esbuild";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

async function capture() {
  const bundle = await build({
    entryPoints: ["scripts/blender/render-kit.ts"],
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
    const png = await page.evaluate(() =>
      document.querySelector("canvas")?.toDataURL()
    );
    if (!png || errors.length)
      throw new Error(errors.join("\n") || "Missing render");
    await writeFile(
      process.argv[2] ?? "/tmp/kit.png",
      Buffer.from(png.split(",")[1]!, "base64")
    );
  } finally {
    await browser.close();
  }
}
void capture();

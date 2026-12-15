// Render live runtime GLB critters with their role animation layers in a clean studio.
import sharp from "sharp";
import { build } from "esbuild";
import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import type { CritterRole } from "../../apps/web/src/components/village/critters/types";
import type { CritterPersonality, CritterSpecies } from "@blocks/core";

type CritterRoleAlias = CritterRole;
type CritterPersonalityAlias = CritterPersonality;
type CritterSpeciesAlias = CritterSpecies;

const candidate =
  process.argv[2] === "--candidate" ? process.argv[3] : undefined;
const OUT =
  candidate ??
  process.env.CRITTER_OUT ??
  "scripts/image-to-3d/out/runtime-critters";

const common = {
  personality: "curious" as CritterPersonalityAlias,
  traitSeed: 41,
};
const scenarios: Array<Record<string, unknown>> = [
  {
    ...common,
    key: "fisher",
    species: "otter" as CritterSpeciesAlias,
    role: "fisher" as CritterRoleAlias,
    scale: 0.52,
    waterDrop: 0.31,
    activity: "fish",
    frames: [0.8, 3.05, 3.55, 4.12],
    camera: [0.85, 0.62, 1.72],
    look: [0.0, 0.33, 0.15],
    fov: 28,
  },
  {
    ...common,
    key: "watchtower-day",
    species: "badger" as CritterSpeciesAlias,
    role: "watchtower" as CritterRoleAlias,
    scale: 0.42,
    activity: "ward",
    frames: [1.0, 2.4, 3.8, 5.2],
    camera: [0.75, 0.72, 1.65],
    look: [0, 0.46, 0.04],
    fov: 28,
  },
  {
    ...common,
    key: "watchtower-dusk",
    species: "badger" as CritterSpeciesAlias,
    role: "watchtower" as CritterRoleAlias,
    scale: 0.42,
    dusk: true,
    activity: "ward",
    frames: [1.0, 2.4, 3.8, 5.2],
    camera: [0.75, 0.72, 1.65],
    look: [0, 0.46, 0.04],
    fov: 28,
  },
  {
    ...common,
    key: "badger-walk",
    species: "badger" as CritterSpeciesAlias,
    role: "warden" as CritterRoleAlias,
    scale: 0.52,
    moving: true,
    frames: [0.3, 0.55, 0.8, 1.05],
    camera: [0.85, 0.66, 1.65],
    look: [0, 0.4, 0.05],
    fov: 28,
  },
  {
    ...common,
    key: "hedgehog-carter",
    species: "hedgehog" as CritterSpeciesAlias,
    role: "carter" as CritterRoleAlias,
    scale: 0.52,
    moving: true,
    personality: "jolly" as CritterPersonalityAlias,
    traitSeed: 29,
    frames: [0.3, 0.55, 0.8, 1.05],
    camera: [0.95, 0.68, 1.75],
    look: [0, 0.34, 0.22],
    fov: 28,
  },
  {
    ...common,
    key: "hedgehog-walk",
    species: "hedgehog" as CritterSpeciesAlias,
    role: "miller" as CritterRoleAlias,
    scale: 0.52,
    moving: true,
    frames: [0.3, 0.55, 0.8, 1.05],
    camera: [0.75, 0.64, 1.6],
    look: [0, 0.37, 0.05],
    fov: 28,
  },
  {
    ...common,
    key: "rabbit-carry",
    species: "rabbit" as CritterSpeciesAlias,
    role: "courier" as CritterRoleAlias,
    scale: 0.52,
    moving: true,
    loaded: true,
    activity: "carry" as const,
    frames: [0.3, 0.55, 0.8, 1.05],
    camera: [0.75, 0.66, 1.6],
    look: [0, 0.38, 0.08],
    fov: 28,
  },
  {
    ...common,
    key: "hedgehog-vendor-wave",
    species: "hedgehog" as CritterSpeciesAlias,
    role: "vendor" as CritterRoleAlias,
    scale: 0.52,
    personality: "jolly" as CritterPersonalityAlias,
    traitSeed: 17,
    activity: "idle",
    frames: [0.6, 1.15, 1.45, 1.75, 2.1],
    camera: [0.8, 0.64, 1.65],
    look: [0, 0.4, 0.05],
    fov: 28,
  },
  {
    ...common,
    key: "hedgehog-vendor-handoff",
    species: "hedgehog" as CritterSpeciesAlias,
    role: "vendor" as CritterRoleAlias,
    scale: 0.52,
    personality: "jolly" as CritterPersonalityAlias,
    traitSeed: 17,
    activity: "handoff",
    exchange: 0.5,
    frames: [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 1.0, 1.2],
    camera: [0.8, 0.64, 1.65],
    look: [0, 0.4, 0.05],
    fov: 28,
  },
  {
    ...common,
    key: "otter-walk",
    species: "otter" as CritterSpeciesAlias,
    role: "miller" as CritterRoleAlias,
    scale: 0.52,
    moving: true,
    frames: [0.3, 0.55, 0.8, 1.05],
    camera: [0.75, 0.64, 1.6],
    look: [0, 0.37, 0.05],
    fov: 28,
  },
  {
    ...common,
    key: "badger-walk-carry",
    species: "badger" as CritterSpeciesAlias,
    role: "courier" as CritterRoleAlias,
    scale: 0.52,
    moving: true,
    loaded: true,
    activity: "carry" as const,
    frames: [0.3, 0.55, 0.8, 1.05],
    camera: [0.85, 0.68, 1.65],
    look: [0, 0.4, 0.06],
    fov: 28,
  },
];

for (const species of ["rabbit", "hedgehog", "badger", "otter"]) {
  scenarios.push({
    ...common,
    key: species + "-rest",
    species,
    role: "courier",
    frames: [0.2, 1.25, 2.45, 4.1],
    scale: 0.52,
    camera: [0.22, 0.44, 1.62],
    look: [0, 0.4, 0.04],
    fov: 26,
  });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const bundle = await build({
    entryPoints: ["scripts/blender/render-runtime-critters.ts"],
    bundle: true,
    write: false,
    platform: "browser",
  });
  const files: Record<string, string> = {};
  const manifest = JSON.parse(
    await readFile("scripts/image-to-3d/batch.json", "utf8")
  );
  const subject =
    candidate &&
    JSON.parse(await readFile(`${candidate}/finish.json`, "utf8")).name;
  for (const row of manifest.assets) {
    if (!row.rig || (subject && row.name !== subject)) continue;
    const path = candidate ? `${candidate}/near.runtime.glb` : row.gamePath;
    files[row.name] = (await readFile(path)).toString("base64");
  }
  const selected = scenarios.filter((s) => !subject || s.species === subject);
  if (!selected.length) throw Error("No performance study for " + subject);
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
    const result = await page.evaluate(
      async (input) => window.captureRuntimeCritters(input),
      {
        files,
        scenarios: selected,
        motion: Boolean(candidate) || process.argv.includes("--motion"),
      }
    );
    if (errors.length) throw Error(errors.join("\n"));
    for (const [key, url] of Object.entries(result.sheets)) {
      await writeFile(
        `${OUT}/${key}.png`,
        Buffer.from(url.split(",")[1]!, "base64")
      );
    }
    const report = JSON.stringify(result.debug, null, 2);
    await writeFile(`${OUT}/contacts.json`, report);
    console.log(report);
    const reels = Object.values(result.reels);
    if (candidate && reels.length !== 1)
      throw Error("Expected one contact sequence for " + subject);
    if (reels.length) {
      await writeFile(
        `${OUT}/acting.json`,
        JSON.stringify(result.acting, null, 2)
      );
      for (const [name, sequences] of [
        ["motion", reels],
        ["faces", Object.values(result.portraits)],
      ] as const) {
        const width = reels.length === 1 ? 420 : 840;
        const height = Math.ceil(reels.length / 2) * 420;
        const frames: Buffer[] = [];
        for (let i = 0; i < reels[0]!.length; i++) {
          const tiles = sequences.map((reel, j) => ({
            input: Buffer.from(reel[i]!.split(",")[1]!, "base64"),
            left: (j % 2) * 420,
            top: Math.floor(j / 2) * 420,
          }));
          frames.push(
            await sharp({
              create: { width, height, channels: 3, background: "#f4efdf" },
            })
              .composite(tiles)
              .removeAlpha()
              .raw()
              .toBuffer()
          );
        }
        await sharp(Buffer.concat(frames), {
          raw: {
            width,
            height: height * frames.length,
            channels: 3,
            pageHeight: height,
          },
        })
          .webp({ delay: 50, loop: 0, quality: 86 })
          .toFile(`${OUT}/${name}.webp`);
      }
    }
    console.log("saved to", OUT);
  } finally {
    await browser.close();
  }
}
void main();

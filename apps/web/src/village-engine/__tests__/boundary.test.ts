import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { isVillageSimSpeed } from "../sceneTypes";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../.."
);

function readEngineFile(file: string): string {
  return fs.readFileSync(
    path.join(REPO_ROOT, "apps/web/src/village-engine", file),
    "utf8"
  );
}

describe("live village boundary", () => {
  it("keeps simulation stepping and production out of the presentation scene", () => {
    const sceneSource = readEngineFile("scene.ts");
    const sandboxSource = readEngineFile("VillageHud.tsx");
    expect(sceneSource).not.toMatch(/\bstepVillageSim\b/);
    expect(sceneSource).not.toMatch(/\bapplyVillageSimCommand\b/);
    expect(sceneSource).not.toMatch(/\bcreateVillageSimState\b/);
    expect(sceneSource).not.toMatch(/\bfrom "@blocks\/core"/);
    expect(sandboxSource).not.toMatch(/\bstepVillageSim\b/);
    expect(sandboxSource).not.toMatch(/\bfrom "@blocks\/core"/);

    const runtimeSource = readEngineFile("runtime.ts");
    expect(runtimeSource).toMatch(/\bstepVillageSim\b/);
    expect(runtimeSource).toMatch(/\bapplyVillageSimCommand\b/);
    expect(runtimeSource).toMatch(/\bobserveVillageSim\b/);
    expect(runtimeSource).toMatch(/\bcompileVillagePlace\b/);
  });

  it("keeps Studio lazy and mounts VillageHud on the live /village path", () => {
    const sandboxSource = readEngineFile("VillageSandbox.tsx");
    expect(sandboxSource).toMatch(
      /lazy\(\(\) => import\("\.\/VillageHud"\)\)/
    );
    expect(sandboxSource).toMatch(
      /lazy\(\(\) => import\("\.\/studio\/StudioShell"\)\)/
    );
    expect(sandboxSource).toMatch(/return\s*\(\s*<Suspense[\s\S]*?<VillageHud search=\{villageSearch\} \/>/);
    expect(sandboxSource).not.toMatch(/<LiveVillageSandbox\s*\/>/);
    expect(sandboxSource).toMatch(/if \(studioSearch !== null\)/);
  });

  it("selects the layout identity through runtime and scene options", () => {
    const runtimeSource = readEngineFile("runtime.ts");
    const sceneSource = readEngineFile("scene.ts");
    const sandboxSource = readEngineFile("VillageHud.tsx");
    expect(runtimeSource).toMatch(/createVillageWorld\(simSeed, layout\)/);
    expect(runtimeSource).toMatch(/getLayout\(\)/);
    expect(sceneSource).toMatch(/layout:\s*options\.layout/);
    expect(sceneSource).toMatch(/layout:\s*runtime\.getLayout\(\)/);
    expect(sandboxSource).toMatch(/layout:\s*resolvedLayout/);
  });

  it("mounts the living village profile through the scene runtime adapter", () => {
    const sceneSource = readEngineFile("scene.ts");
    const runtimeSource = readEngineFile("runtime.ts");
    const sandboxSource = readEngineFile("VillageHud.tsx");
    expect(runtimeSource).toMatch(/resolveVillageSimProfileFlags/);
    expect(sceneSource).toMatch(/createVillageRuntime\(/);
    expect(sceneSource).toMatch(/getLandscapeEnabled/);
    expect(sandboxSource).not.toMatch(/query\.landscape/);
    expect(sandboxSource).not.toMatch(/query\.ecosystem/);
  });

  it("exposes pause, 1×, 2× and 4× village watch speeds", () => {
    const sceneSource = readEngineFile("scene.ts");
    const sandboxSource = readEngineFile("VillageHud.tsx");
    expect(sandboxSource).toMatch(/speed: 2, label: "2×"/);
    expect(sandboxSource).toMatch(/speed: 4, label: "4×"/);
    expect(sceneSource).toMatch(/runtime\.advance\(dt \* simSpeed\)/);
    expect(isVillageSimSpeed(0)).toBe(true);
    expect(isVillageSimSpeed(1)).toBe(true);
    expect(isVillageSimSpeed(2)).toBe(true);
    expect(isVillageSimSpeed(4)).toBe(true);
    expect(isVillageSimSpeed(3)).toBe(false);
  });

  it("does not run the legacy simulator from village web modules", () => {
    for (const file of [
      "runtime.ts",
      "scene.ts",
      "place.ts",
      "VillageHud.tsx",
      "sceneTypes.ts",
    ]) {
      const source = readEngineFile(file);
      expect(source, `${file} must not import legacy simulator`).not.toMatch(
        /\bcreateVillageSimulator\b|\bWorldSimState\b|\bstepWorldSim\b/
      );
    }
  });
});

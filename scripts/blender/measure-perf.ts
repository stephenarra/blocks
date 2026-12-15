/** Report real renderer cost of the populated Willow Bend game. Run from the repo root. */
import { chromium } from "playwright";
import type { WebGLRenderer, Scene, Texture, Mesh } from "three";

type W = Window & {
  __THREE_DEVTOOLS__?: EventTarget;
  __perf?: { renderer: WebGLRenderer; scene?: Scene };
};

async function main() {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    await page.addInitScript(() => {
      const w = window as W;
      const bus = (w.__THREE_DEVTOOLS__ = new EventTarget());
      bus.addEventListener("observe", (event) => {
        const obj = (event as CustomEvent).detail;
        if ("isWebGLRenderer" in obj) {
          const renderer = obj as WebGLRenderer;
          w.__perf = { renderer };
          const render = renderer.render.bind(renderer);
          renderer.render = (scene, camera) => {
            if ("isPerspectiveCamera" in camera && scene.getObjectByName("painted-meadow"))
              w.__perf!.scene = scene;
            render(scene, camera);
          };
        }
      });
    });
    await page.goto(process.env.VILLAGE_URL ?? "http://localhost:3000/village", {
      waitUntil: "domcontentloaded",
    });
    await page.getByRole("button", { name: "Islands", exact: true }).click();
    await page.getByRole("menuitem", { name: "Willow Bend" }).click();
    await page.getByRole("radio", { name: "Play", exact: true }).click();
    await page.waitForFunction(
      () => !!(window as W).__perf?.scene?.getObjectByName("PorchCottage"),
      undefined,
      { timeout: 120_000 }
    );
    await page.waitForTimeout(6000);
    const result = await page.evaluate(async () => {
      const { renderer, scene } = (window as W).__perf!;
      // Frame cost per view: info is reset per render call unless autoReset is on.
      const samples: number[] = [];
      let last = performance.now();
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        samples.push(now - last);
        last = now;
      }
      samples.sort((a, b) => a - b);
      const info = renderer.info;
      let meshes = 0, skinned = 0, instanced = 0, instances = 0, visibleTris = 0;
      const textures = new Map<string, number>();
      const materials = new Set<unknown>();
      scene!.traverse((o) => {
        const m = o as Mesh & { isInstancedMesh?: boolean; count?: number };
        if (!m.isMesh) return;
        meshes++;
        materials.add(m.material);
        if ((m as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) skinned++;
        if (m.isInstancedMesh) { instanced++; instances += m.count ?? 0; }
        const idx = m.geometry.index?.count ?? m.geometry.attributes.position!.count;
        visibleTris += (idx / 3) * (m.isInstancedMesh ? (m.count ?? 1) : 1);
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) for (const v of Object.values(mat)) {
          const t = v as Texture;
          if (t && (t as Texture).isTexture && t.image) {
            const w = (t.image as { width?: number }).width ?? 0;
            const h = (t.image as { height?: number }).height ?? 0;
            textures.set(t.uuid, w * h * 4 * (t.generateMipmaps ? 1.33 : 1));
          }
        }
      });
      // Visible draw cost grouped by the first two named ancestors.
      const groups = new Map<string, { calls: number; tris: number }>();
      scene!.traverse((o) => {
        const m = o as Mesh & { isInstancedMesh?: boolean; count?: number };
        if (!m.isMesh) return;
        let v: typeof o | null = o;
        while (v) {
          if (v.visible === false) return;
          v = v.parent;
        }
        const names: string[] = [];
        for (let p: typeof o | null = o; p; p = p.parent)
          if (p.name && p.type !== "Scene") names.unshift(p.name.replace(/[-_]?\d+$/, ""));
        const key = names.slice(0, 2).join(" > ") ||
          `(unnamed) ${m.geometry.attributes.position!.count}v ${(Array.isArray(m.material) ? m.material[0]! : m.material).type}${(Array.isArray(m.material) ? m.material[0]! : m.material).side === 1 ? " back" : ""}`;
        const idx = m.geometry.index?.count ?? m.geometry.attributes.position!.count;
        const g = groups.get(key) ?? { calls: 0, tris: 0 };
        const mats = Array.isArray(m.material) ? m.material.length : 1;
        g.calls += mats;
        g.tris += (idx / 3) * (m.isInstancedMesh ? (m.count ?? 1) : 1);
        groups.set(key, g);
      });
      const top = [...groups.entries()]
        .sort((a, b) => b[1].tris - a[1].tris)
        .slice(0, 24)
        .map(([k, v]) => `${k}: ${v.calls} calls, ${Math.round(v.tris / 1000)}k tris`);
      const texMB = [...textures.values()].reduce((a, b) => a + b, 0) / 1048576;
      return {
        frameMs: { median: samples[60], p95: samples[114], max: samples[119] },
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        textureMBEstimate: Math.round(texMB),
        sceneMeshes: meshes,
        skinned,
        instancedMeshes: instanced,
        instances,
        uniqueMaterials: materials.size,
        sceneTrianglesAll: Math.round(visibleTris),
        topByTriangles: top,
        renderer: renderer.getContext().getParameter(
          renderer.getContext().RENDERER
        ),
      };
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await browser.close();
  }
}
void main();

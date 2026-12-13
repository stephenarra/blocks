/** Run from the repository root against the local village dev server. */
import { chromium } from "playwright";

import type { Mesh, WebGLRenderer } from "three";
type ReviewWindow = Window & {
  __THREE_DEVTOOLS__?: EventTarget;
  cottage?: { near: boolean; triangles: number; meshes: number };
};

async function capture() {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1140, height: 680 },
    });
    const failures: string[] = [];
    page.on("pageerror", (e) => failures.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && /webgl|shader/i.test(msg.text()))
        failures.push(msg.text());
    });
    // Count only visible house meshes, including outline geometry. These are
    // geometry submissions, not a hardware timing or the whole scene budget.
    await page.addInitScript(() => {
      const review = window as ReviewWindow;
      const bus = (review.__THREE_DEVTOOLS__ = new EventTarget());
      bus.addEventListener("observe", (event) => {
        const renderer = (event as CustomEvent<WebGLRenderer>).detail;
        if (!("isWebGLRenderer" in renderer)) return;
        const render = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => {
          render(scene, camera);
          const house = scene.getObjectByName("hero-glb-cottage");
          if (!house) return;
          const near = house.getObjectByName("PorchCottage");
          const far = house.getObjectByName("PorchDistance");
          if (!near || !far) return;
          if (near.visible === far.visible)
            throw Error("Expected exactly one cottage level");
          let triangles = 0,
            meshes = 0;
          house.traverseVisible((node) => {
            const mesh = node as Mesh;
            if (!mesh.isMesh) return;
            triangles +=
              (mesh.geometry.index?.count ??
                mesh.geometry.getAttribute("position").count) / 3;
            meshes++;
          });
          review.cottage = { near: near.visible, triangles, meshes };
        };
      });
    });
    await page.goto(
      process.env.VILLAGE_URL ?? "http://localhost:3000/village",
      { waitUntil: "domcontentloaded" }
    );
    const book = page.getByRole("button", { name: "Story view" });
    const back = page.getByRole("button", { name: "Return to village" });
    const measure = async (near: boolean) => {
      const result = await page.waitForFunction((expected) => {
        const house = (window as ReviewWindow).cottage;
        return house?.near === expected ? house : null;
      }, near);
      console.log(await result.jsonValue());
    };
    await measure(false);
    for (const frame of ["day", "portrait", "dusk"]) {
      await page.setViewportSize(
        frame === "portrait"
          ? { width: 390, height: 844 }
          : { width: 1140, height: 680 }
      );
      if (frame === "dusk")
        await page.getByRole("button", { name: "Start Dusk now" }).click();
      await book.click();
      await back.waitFor();
      await measure(true);
      // Allow the GLB and shader to settle. Keep the real camera and game controls.
      await page.waitForTimeout(1800);
      await page.screenshot({
        path: "docs/village/story-" + frame + ".png",
        style: "nextjs-portal {visibility:hidden}",
      });
      if (frame === "day") await page.keyboard.press("Escape");
      else await back.click();
      await book.waitFor();
    }
    if (failures.length) throw Error(failures.join("\n"));
  } finally {
    await browser.close();
  }
}
void capture();

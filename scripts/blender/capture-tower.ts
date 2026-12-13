/** Run with tsx against the local /village app. Use the live simulation, with a close review camera. */
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import type { WebGLRenderer, PerspectiveCamera, Mesh, Scene } from "three";

type ReviewWindow = Window & {
  __THREE_DEVTOOLS__?: EventTarget;
  towerFrames?: Record<string, string>;
};
async function capture() {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 960, height: 600 },
    });
    const failures: string[] = [];
    page.on("pageerror", (e) => {
      console.error(e.message);
      failures.push(e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error" && /webgl|shader/i.test(m.text()))
        failures.push(m.text());
    });
    await page.addInitScript(() => {
      const w = window as ReviewWindow;
      const bus = (w.__THREE_DEVTOOLS__ = new EventTarget());
      const towerFrames: Record<string, string> = {};
      w.towerFrames = towerFrames;
      bus.addEventListener("observe", (event) => {
        const renderer = (event as CustomEvent<WebGLRenderer>).detail;
        if (!("isWebGLRenderer" in renderer)) return;
        const render = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => {
          render(scene, camera);
          if (!("isPerspectiveCamera" in camera)) return;
          const tower = scene.getObjectByName("village-tower");
          const cottage = scene.getObjectByName("village-cottage");
          if (!tower || !cottage?.getObjectByName("PorchCottage") || towerFrames.entry) return;
          // Stage copies, preserving the live materials and relative building scales.
          const stage = scene.clone(false) as Scene;
          stage.background = renderer.getClearColor((tower.children[0] as Mesh<any,any>).material.uniforms.uTint.value.clone()).set("#f1ecdc");
          const house = cottage.clone();
          const keep = tower.clone();
          house.position.set(-.77,0,0);
          keep.position.set(.63,0,0);
          house.rotation.y = .18;
          keep.rotation.y = -.22;
          house.getObjectByName("PorchCottage")!.visible = true;
          house.getObjectByName("PorchDistance")!.visible = false;
          const [body,hull] = keep.children as Mesh[];
          body!.geometry=hull!.geometry;
          hull!.visible=true;
          stage.add(house,keep);
          const eye = (camera as PerspectiveCamera).clone();
          eye.fov=32;
          eye.updateProjectionMatrix();
          eye.position.set(.2,1.82,4.5);
          eye.lookAt(0,1.04,0);
          render(stage,eye);
          towerFrames.pair=renderer.domElement.toDataURL();
          house.visible=false;
          eye.position.set(.38,1.04,1.82);
          eye.lookAt(.63,.54,0);
          render(stage,eye);
          towerFrames.entry=renderer.domElement.toDataURL();
        };
      });
    });
    await page.goto(
      process.env.VILLAGE_URL ?? "http://localhost:3000/village",
      { waitUntil: "domcontentloaded" }
    );
    await page.getByRole("button", { name: "Islands", exact: true }).click();
    await page.getByRole("menuitem", { name: "Hilltop Keep" }).click();
    
    
    for (const phase of ["pair", "entry"]) {
      const frame = await page.waitForFunction(
        (key) => (window as ReviewWindow).towerFrames?.[key],
        phase,
        { timeout: 25000 }
      );
      const data = await frame.jsonValue();
      if (!data) throw Error("Missing " + phase);
      await writeFile(
        "docs/village/tower-" + phase + ".png",
        Buffer.from(data.split(",")[1]!, "base64")
      );
      console.log(phase);
    }

    if (failures.length) throw Error(failures.join("\n"));
  } finally {
    await browser.close();
  }
}
void capture();

/** Run with tsx against the local /village app. Use the live simulation, with a close review camera. */
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import type { WebGLRenderer, Mesh, PerspectiveCamera, Scene } from "three";

type ReviewWindow = Window & {
  __THREE_DEVTOOLS__?: EventTarget;
  gardenFrames?: Record<string, string>;
  cost?: { meshes: number; triangles: number };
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
      const gardenFrames: Record<string, string> = {};
      w.gardenFrames = gardenFrames;
      bus.addEventListener("observe", (event) => {
        const renderer = (event as CustomEvent<WebGLRenderer>).detail;
        if (!("isWebGLRenderer" in renderer)) return;
        const render = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => {
          render(scene, camera);
          if (!("isPerspectiveCamera" in camera)) return;
          const garden = scene.getObjectByName("kitchen-garden:orchard_market");
          const worker = scene.getObjectByName("villager-gardener");
          const vendor = scene.getObjectByName("villager-vendor");
          if (!garden || !worker || !vendor || !worker.visible) return;
          const crop = garden.getObjectByName("garden-crop") as
            | Mesh
            | undefined;
          const pouring =
            worker.getObjectByName("copper-can")?.visible &&
            worker.getObjectByName("watering")?.visible;
          const carrying = worker.getObjectByName("delivery-basket")?.visible;
          const stocked = scene.getObjectByName("garden-produce")?.visible;
          const phase = pouring
            ? "watering"
            : crop?.visible && crop.scale.y > 0.92
            ? "ripe"
            : carrying
            ? "basket"
            : stocked
            ? "stocked"
            : null;
          if (!phase || gardenFrames[phase]) return;
          if (phase === "ripe" && !crop?.geometry.getAttribute("position"))
            return;
          const eye = (camera as PerspectiveCamera).clone();
          const center = garden.getWorldPosition(garden.position.clone());
          center.y += 0.34;
          if (phase === "basket") {
            const person = worker.getWorldPosition(center.clone());
            if (Math.hypot(person.x - center.x, person.z - center.z) < 1.1)
              return;
            center.copy(person);
            center.y += 0.25;
            eye.position.copy(center);
            eye.position.x -= 0.84;
            eye.position.y += 0.46;
            eye.position.z += 1.15;
          } else if (phase === "stocked") {
            vendor.getWorldPosition(center);
            center.y += 0.3;
            center.x += 0.32;
            eye.position.copy(center);
            eye.position.x -= 0.69;
            eye.position.y += 0.69;
            eye.position.z += 1.91;
          } else {
            center.x -= 0.15;
            eye.position.copy(center);
            eye.position.x -= 0.94;
            eye.position.z += 1.88;
            eye.position.y += 0.82;
          }
          if (phase === "ripe") {
            let triangles = 0,
              meshes = 0;
            garden.traverseVisible((obj) => {
              const mesh = obj as Mesh;
              if (mesh.isMesh) {
                triangles +=
                  (mesh.geometry.index?.count ??
                    mesh.geometry.getAttribute("position")?.count ??
                    0) / 3;
                meshes++;
              }
            });
            w.cost = { triangles, meshes };
          }
          eye.lookAt(center);
          eye.fov = 34;
          eye.updateProjectionMatrix();
          render(scene as Scene, eye);
          gardenFrames[phase] = renderer.domElement.toDataURL();
        };
      });
    });
    await page.goto(
      process.env.VILLAGE_URL ?? "http://localhost:3000/village",
      { waitUntil: "domcontentloaded" }
    );
    await page.getByRole("button", { name: "Islands", exact: true }).click();
    await page.getByRole("menuitem", { name: "Willow Bend" }).click();
    await page.getByRole("radio", { name: "Play", exact: true }).click();
    await page.getByRole("radio", { name: "2×", exact: true }).click();
    for (const phase of ["watering", "ripe", "basket", "stocked"]) {
      const frame = await page.waitForFunction(
        (key) => (window as ReviewWindow).gardenFrames?.[key],
        phase,
        { timeout: 90000 }
      );
      const data = await frame.jsonValue();
      if (!data) throw Error("Missing " + phase);
      await writeFile(
        "docs/village/garden-" + phase + ".png",
        Buffer.from(data.split(",")[1]!, "base64")
      );
      console.log(phase);
    }
    console.log(await page.evaluate(() => (window as ReviewWindow).cost));
    if (failures.length) throw Error(failures.join("\n"));
  } finally {
    await browser.close();
  }
}
void capture();

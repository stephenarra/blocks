/** Run with tsx against the local /village app. Use the live simulation, with a close review camera. */
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import type { WebGLRenderer, PerspectiveCamera } from "three";

type ReviewWindow = Window & {
  __THREE_DEVTOOLS__?: EventTarget;
  riverFrames?: Record<string, string>;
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
      const riverFrames: Record<string, string> = {};
      w.riverFrames = riverFrames;
      bus.addEventListener("observe", (event) => {
        const renderer = (event as CustomEvent<WebGLRenderer>).detail;
        if (!("isWebGLRenderer" in renderer)) return;
        const render = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => {
          render(scene, camera);
          if (!("isPerspectiveCamera" in camera)) return;
          const bridge = scene.getObjectByName("brook-bridge");
          const fisher = scene.getObjectByName("villager-fisher");
          const ripple = fisher?.getObjectByName("float-ripple");
          if (
            !bridge ||
            !fisher ||
            !ripple ||
            !ripple.visible ||
            ripple.scale.x < 0.19
          )
            return;
          const phase = !riverFrames.street ? "street" : "float";
          if (riverFrames[phase]) return;
          const eye = (camera as PerspectiveCamera).clone();
          const center = fisher.getWorldPosition(fisher.position.clone());
          if (phase === "street") {
            center.lerp(bridge.getWorldPosition(center.clone()), 0.53);
            center.y += 0.1;
            eye.position.copy(center);
            eye.position.x += 2.8;
            eye.position.z -= 3.7;
            eye.position.y += 2.1;
          } else {
            center.x += 0.43;
            center.y += 0.05;
            eye.position.copy(center);
            eye.position.x += 0.47;
            eye.position.z -= 2.12;
            eye.position.y += 0.88;
          }
          eye.lookAt(center);
          eye.fov = 34;
          eye.updateProjectionMatrix();
          render(scene, eye);
          riverFrames[phase] = renderer.domElement.toDataURL();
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
    for (const phase of ["street", "float"]) {
      const frame = await page.waitForFunction(
        (key) => (window as ReviewWindow).riverFrames?.[key],
        phase,
        { timeout: 90000 }
      );
      const data = await frame.jsonValue();
      if (!data) throw Error("Missing " + phase);
      await writeFile(
        "docs/village/river-" + phase + ".png",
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

import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const out = "/private/var/folders/74/p0zbsrkj2y77ryl0d3m61t7h0000gn/T/opencode";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL ?? "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log("CONSOLE", m.text());
  });
  await page.addInitScript(() => {
    const bus = (window.__THREE_DEVTOOLS__ = new EventTarget());
    window.__critterFrames = {};
    window.__critterInfo = {};
    bus.addEventListener("observe", (event) => {
      const renderer = event.detail;
      if (!("isWebGLRenderer" in renderer)) return;
      const render = renderer.render.bind(renderer);
      let tick = 0;
      const plans = [
        { key: "fisher", name: "critter-glb-otter-fisher", target: [0.02, 0.33, 0.16], eye: [0.7, 0.68, 1.75], fov: 28, frames: 4, gap: 20 },
        { key: "fisherSide", name: "critter-glb-otter-fisher", target: [0.02, 0.33, 0.16], eye: [1.75, 0.62, 0.55], fov: 28, frames: 2, gap: 30 },
        { key: "vendor", name: "critter-glb-hedgehog-vendor", target: [0, 0.38, 0.05], eye: [0.6, 0.62, 1.5], fov: 28, frames: 3, gap: 20 },
        { key: "watchtower", name: "critter-glb-badger-watchtower", target: [0, 0.44, 0.02], eye: [0.7, 0.72, 1.55], fov: 28, frames: 2, gap: 25 },
        { key: "carter", name: "critter-glb-hedgehog-carter", target: [0, 0.35, 0.25], eye: [0.95, 0.66, 1.9], fov: 28, frames: 3, gap: 18 },
        { key: "otterWalker", name: "critter-glb-otter-miller", target: [0, 0.36, 0.12], eye: [0.65, 0.58, 1.65], fov: 28, frames: 3, gap: 12 },
        { key: "badgerWalker", name: "critter-glb-badger-warden", target: [0, 0.42, 0.08], eye: [0.65, 0.62, 1.65], fov: 28, frames: 2, gap: 12 },
        { key: "rabbitWalker", name: "critter-glb-rabbit-miller", target: [0, 0.36, 0.1], eye: [0.7, 0.6, 1.65], fov: 28, frames: 3, gap: 12 },
        { key: "hedgehogWalker", name: "critter-glb-hedgehog-miller", target: [0, 0.36, 0.1], eye: [0.7, 0.6, 1.65], fov: 28, frames: 3, gap: 12 },
      ];
      const lastCapture = {};
      renderer.render = (scene, camera) => {
        render(scene, camera);
        if (!camera?.isPerspectiveCamera) return;
        tick++;
        const names = new Set();
        scene.traverse((o) => {
          if (typeof o.name === "string" && o.name.startsWith("critter-glb-")) names.add(o.name);
        });
        window.__critterInfo.names = [...names];
        for (const plan of plans) {
          const arr = (window.__critterFrames[plan.key] ||= []);
          if (arr.length >= plan.frames) continue;
          if (tick - (lastCapture[plan.key] ?? -1000) < plan.gap) continue;
          let root = null;
          scene.traverse((o) => {
            if (!root && o.name === plan.name && o.visible) {
              let vis = true;
              for (let p = o; p; p = p.parent) if (!p.visible) vis = false;
              if (vis) root = o;
            }
          });
          if (!root) continue;
          lastCapture[plan.key] = tick;
          const center = root.localToWorld(root.position.clone().set(...plan.target));
          const eye = root.localToWorld(root.position.clone().set(...plan.eye));
          const cam = camera.clone();
          cam.position.copy(eye);
          cam.lookAt(center);
          cam.fov = plan.fov;
          cam.updateProjectionMatrix();
          render(scene, cam);
          arr.push({ url: renderer.domElement.toDataURL(), root: root.name, tick });
        }
      };
    });
  });
  await page.goto(process.env.VILLAGE_URL ?? "http://localhost:3000/village", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Islands", exact: true }).click();
  await page.getByRole("menuitem", { name: "Willow Bend" }).click();
  await page.getByRole("radio", { name: "Play", exact: true }).click();
  await page.getByRole("radio", { name: "2×", exact: true }).click();
  const wanted = ["fisher", "fisherSide", "vendor", "carter", "badgerWalker", "rabbitWalker", "hedgehogWalker", "otterWalker", "watchtower"];
  const deadline = Date.now() + 95000;
  while (Date.now() < deadline) {
    const state = await page.evaluate((keys) => {
      const out = {};
      for (const k of keys) out[k] = window.__critterFrames[k]?.length ?? 0;
      return out;
    }, wanted);
    console.log("progress", JSON.stringify(state));
    if (Object.values(state).every((n) => n >= 1) && state.fisher >= 4) break;
    await page.waitForTimeout(4000);
  }
  const data = await page.evaluate(() => ({ frames: window.__critterFrames, info: window.__critterInfo }));
  console.log(JSON.stringify(data.info));
  for (const [key, frames] of Object.entries(data.frames)) {
    for (let i = 0; i < frames.length; i++) {
      await writeFile(`${out}/critter-${key}-${i}.png`, Buffer.from(frames[i].url.split(",")[1], "base64"));
    }
  }
  console.log("saved");
} finally {
  await browser.close();
}

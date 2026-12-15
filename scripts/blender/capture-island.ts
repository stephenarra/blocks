/** Capture the real Willow Bend game in a clean session. Run from the repo root. */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import type {
  WebGLRenderer,
  PerspectiveCamera,
  Mesh,
  BufferGeometry,
  ShaderMaterial,
} from "three";

type ReviewWindow = Window & {
  __THREE_DEVTOOLS__?: EventTarget;
  requestFrame?:
    | "hall"
    | "rear"
    | "lamplight"
    | "founding"
    | "dusk"
    | "play"
    | "cliff"
    | "island"
    | "bridge";
  capture?: string;
  cameraPose?: number[];
  planning?: boolean;
  pads?: boolean;
  water?: { frame: number; times: number[] };
};

async function capture() {
  const output = process.argv[2] ?? "docs/village";
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" && /webgl|shader/i.test(msg.text())) {
        console.error(msg.text());
        errors.push(msg.text());
      }
    });
    const baseline = process.argv.includes("--baseline");
    if (baseline) {
      await page.route(
        "**/models/village/hero/manifest.json",
        async (route) => {
          const response = await route.fetch();
          const manifest = await response.json();
          await route.fulfill({
            response,
            json: {
              ...manifest,
              available: manifest.available.filter(
                (slot: string) => slot !== "hall"
              ),
            },
          });
        }
      );
    }
    await page.addInitScript((baseline) => {
      const w = window as ReviewWindow;
      const bus = (w.__THREE_DEVTOOLS__ = new EventTarget());
      bus.addEventListener("observe", (event) => {
        const renderer = (event as CustomEvent<WebGLRenderer>).detail;
        if (!("isWebGLRenderer" in renderer)) return;
        const render = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => {
          render(scene, camera);
          if (
            "isPerspectiveCamera" in camera &&
            scene.getObjectByName("painted-meadow")
          ) {
            const times = ["painted-meadow", "brook-fall", "brook-spray"].map(
              (name) => {
                const mesh = scene.getObjectByName(name) as
                  | Mesh<BufferGeometry, ShaderMaterial>
                  | undefined;
                return mesh?.material.uniforms.seconds?.value ?? -1;
              }
            );
            w.water = { frame: (w.water?.frame ?? 0) + 1, times };
            w.cameraPose = camera.position.toArray();
            w.planning =
              Math.abs(camera.matrixWorld.elements[9] - Math.cos(0.43)) <
              0.000001;
            w.pads = !!scene.getObjectByName("village-card-pads");
          }
          const view = w.requestFrame;
          if (!view || !("isPerspectiveCamera" in camera)) return;
          const bridge = scene.getObjectByName("brook-bridge");
          // Wait for decoded textures and all study meshes, including the two
          // distant levels. Network idle can precede React mounting the assets.
          if (
            !(
              scene.getObjectByName("painted-meadow") as Mesh<
                BufferGeometry,
                ShaderMaterial
              >
            )?.material.uniforms.meadowStrength?.value ||
            !scene.getObjectByName("floating-island-rim-overhang") ||
            scene.getObjectByName("study-bark")?.children.length !== 3 ||
            scene.getObjectByName("study-stone")?.children.length !== 3
          )
            return;
          const founding = ["founding", "hall", "rear", "lamplight"].includes(
            view
          );
          const hall = scene.getObjectByName("village-town_center");
          if (
            founding &&
            (!hall || (!baseline && !hall.getObjectByName("BellHall")))
          )
            return;
          if (!founding && !scene.getObjectByName("PorchCottage")) return;
          if (view === "dusk" || view === "lamplight") {
            const meadow = scene.getObjectByName("painted-meadow") as Mesh<
              BufferGeometry,
              ShaderMaterial
            >;
            if (!meadow?.material.uniforms.dusk?.value) return;
          }
          if (
            ["bridge", "cliff", "island", "hall", "rear", "lamplight"].includes(
              view
            )
          ) {
            const eye = (camera as PerspectiveCamera).clone();
            if (founding && hall) {
              const target = hall.getWorldPosition(hall.position.clone());
              target.y += 0.92;
              if (view === "rear") {
                eye.position.set(
                  target.x - 1.66,
                  target.y + 0.4,
                  target.z - 1.23
                );
              } else {
                eye.position.set(
                  target.x + 1.95,
                  target.y + 1.02,
                  target.z + 3.58
                );
              }
              eye.lookAt(target);
              eye.fov = view === "rear" ? 63 : 37;
            } else if (view === "cliff") {
              eye.position.set(4, 2.5, 17);
              eye.lookAt(1, -0.65, 8.4);
              eye.fov = 32;
            } else if (view === "island") {
              eye.position.set(0, 20, 45);
              eye.lookAt(0, -1, 0);
              eye.fov = 16;
            } else {
              if (!bridge) return;
              const target = bridge.getWorldPosition(bridge.position.clone());
              eye.position.copy(target);
              eye.position.x += 4;
              eye.position.y += 2.4;
              eye.position.z += 5;
              eye.lookAt(target);
              eye.fov = 32;
            }
            eye.updateProjectionMatrix();
            render(scene, eye);
          }
          w.capture = renderer.domElement.toDataURL("image/jpeg", 0.94);
          delete w.requestFrame;
        };
      });
    }, baseline);
    await page.goto(
      process.env.VILLAGE_URL ?? "http://localhost:3000/village",
      { waitUntil: "domcontentloaded" }
    );
    async function checkPlan(name: string) {
      await page.getByRole("button", { name: "Planning view" }).click();
      await page.waitForFunction(() => {
        return (window as ReviewWindow).planning;
      });
      await page.screenshot({ path: output + "/" + name + ".png" });
      const cottage = page.getByRole("button", { name: /^Cottage/ }).first();
      await cottage.click();
      await page.waitForFunction(() => (window as ReviewWindow).pads);
      await page.screenshot({ path: output + "/" + name + "-sites.png" });
      await page.getByRole("button", { name: "Recenter camera" }).click();
      await page.waitForFunction(() => {
        const pose = (window as ReviewWindow).cameraPose;
        return (
          pose &&
          Math.abs(pose[0]! - 10) < 0.001 &&
          Math.abs(pose[2]! - 44) < 0.001
        );
      });
      if ((await cottage.getAttribute("aria-pressed")) !== "true")
        throw Error("Lost selection on recenter");
      await cottage.click();
    }
    for (const view of [
      "founding",
      "hall",
      "rear",
      "lamplight",
      "play",
      "island",
      "cliff",
      "bridge",
      "dusk",
    ] as const) {
      if (view === "play") {
        if (process.argv.includes("--hall-only")) break;
        await page.reload({ waitUntil: "domcontentloaded" });
        await page
          .getByRole("button", { name: "Islands", exact: true })
          .click();
        await page.getByRole("menuitem", { name: "Willow Bend" }).click();
        await page.getByRole("radio", { name: "Play", exact: true }).click();
      }
      if (view === "play") {
        await page.waitForFunction(() => {
          const water = (window as ReviewWindow).water;
          return (
            water && water.times.every((t) => t > 0.8 && t === water.times[0])
          );
        });
      }
      if (view === "founding" || view === "play") {
        await page.getByRole("radio", { name: "Pause", exact: true }).click();
      }
      if (view === "dusk" || view === "lamplight") {
        await page.getByRole("button", { name: "Start Dusk now" }).click();
      }
      await page.evaluate((key) => {
        const w = window as ReviewWindow;
        delete w.capture;
        w.requestFrame = key;
      }, view);
      const frame = await page.waitForFunction(
        () => (window as ReviewWindow).capture
      );
      const data = await frame.jsonValue();
      if (!data) throw Error("Missing " + view);
      await writeFile(
        output + "/willow-" + view + ".jpg",
        Buffer.from(data.split(",")[1]!, "base64")
      );
      console.log(view);
      if (view === "play") {
        const paused = await page.evaluate(
          () => (window as ReviewWindow).water!
        );
        await page.waitForFunction(
          ({ frame }) => (window as ReviewWindow).water!.frame >= frame + 6,
          paused
        );
        const after = await page.evaluate(
          () => (window as ReviewWindow).water!
        );
        if (!after.times.every((t) => t === paused.times[0]))
          throw Error("Water moved while paused");
        console.log("Brook, waterfall and spray paused together", after.times);
        // The Next development badge covers the leftmost card at phone width.
        await page.addStyleTag({ content: "nextjs-portal { display: none }" });
        await checkPlan("willow-plan");
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForFunction(
          () => document.querySelector("canvas")?.width === 390
        );
        await page.screenshot({ path: output + "/willow-phone.png" });
        await checkPlan("willow-plan-phone");
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.waitForFunction(
          () => document.querySelector("canvas")?.width === 1280
        );
      }
    }
    if (errors.length) throw Error(errors.join("\n"));
  } finally {
    await browser.close();
  }
}
void capture();

/** Run with tsx against a local web dev server. Capture the game's WebGL canvas only. */
import { chromium } from "playwright";
import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { writeFile } from "node:fs/promises";

type ReviewWindow = Window & {
  __THREE_DEVTOOLS__?: EventTarget;
  variants?: () => string | null;
  porchCapture?: (dusk: boolean) => string | null;
};

async function capture() {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 880, height: 680 },
    });
    const failures: string[] = [];
    page.on("pageerror", (error) => {
      console.error(error.message);
      failures.push(error.message);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" && /shader|WebGL/i.test(msg.text()))
        failures.push(msg.text());
    });

    // Observe Three in this isolated page. Use a cloned camera so the review
    // framing never changes gameplay controls or the player's saved view.
    const market = process.argv.includes("--market");
    await page.addInitScript((market: boolean) => {
      const review = window as ReviewWindow;
      const bus = (review.__THREE_DEVTOOLS__ = new EventTarget());
      bus.addEventListener("observe", (event) => {
        const renderer = (event as CustomEvent<WebGLRenderer>).detail;
        if (!("isWebGLRenderer" in renderer)) return;
        const render = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => {
          render(scene, camera);
          const model = scene.getObjectByName(
            market ? "village-market" : "hero-glb-cottage"
          );
          if (!model || !("isPerspectiveCamera" in camera)) return;
          // Studio cameras bypass the game frame loop. Use the close mesh for
          // these portraits and restore gameplay visibility immediately.
          const studio = {
            portrait(eye: PerspectiveCamera, home: import("three").Object3D) {
              const near = home.getObjectByName("PorchCottage");
              const far = home.getObjectByName("PorchDistance");
              if (!near || !far) return render(scene as Scene, eye);
              const previous = near.visible;
              near.visible = true;
              far.visible = false;
              try {
                render(scene as Scene, eye);
              } finally {
                near.visible = previous;
                far.visible = !previous;
              }
            },
          };
          review.variants = () => {
            const homes = scene.getObjectsByProperty(
              "name",
              "hero-glb-cottage"
            );
            if (homes.length !== 3) return null;
            const swatches = homes.map((home) => {
              let wash:
                | import("three").Mesh<
                    import("three").BufferGeometry,
                    import("three").ShaderMaterial
                  >
                | undefined;
              home.getObjectByName("PorchCottage")!.traverse((node) => {
                const mesh = node as typeof wash;
                if (mesh?.material?.defines?.COTTAGE_WEAR) wash = mesh;
              });
              if (!wash) throw new Error("Missing wear material");
              return wash;
            });
            if (
              new Set(swatches.map((m) => m.geometry)).size !== 1 ||
              new Set(swatches.map((m) => m.material.uniforms.uMap?.value))
                .size !== 1 ||
              new Set(swatches.map((m) => m.material.uniforms.uPhase?.value))
                .size !== 3
            )
              throw new Error(
                "Cottages must share resources and have distinct wear"
              );
            const sheet = document.createElement("canvas");
            sheet.width = 1800;
            sheet.height = 610;
            const ctx = sheet.getContext("2d")!;
            homes.forEach((home, i) => {
              const eye = (camera as PerspectiveCamera).clone();
              eye.position.set(-0.44, 1.07, 2.69);
              home.localToWorld(eye.position);
              eye.lookAt(
                home.localToWorld(home.position.clone().set(0, 0.56, 0.54))
              );
              eye.fov = 38;
              eye.updateProjectionMatrix();
              studio.portrait(eye, home);
              const source = renderer.domElement;
              const w = (source.height * 600) / 610;
              ctx.drawImage(
                source,
                (source.width - w) / 2,
                0,
                w,
                source.height,
                i * 600,
                0,
                600,
                610
              );
            });
            return sheet.toDataURL();
          };
          review.porchCapture = (dusk) => {
            const glass = model.getObjectByName("Lamp");
            if (!market && !glass) throw new Error("Missing porch lantern");
            let ready = false;
            model.traverse((node) => {
              if ("material" in node) {
                const material =
                  node.material as import("three").ShaderMaterial;
                if (
                  (market || material.defines?.LIT_GLASS) &&
                  material.uniforms?.uDusk?.value === Number(dusk)
                )
                  ready = true;
              }
            });
            if (!ready) return null;
            const eye = (camera as PerspectiveCamera).clone();
            const target = model.localToWorld(
              model.position.clone().set(0, 0.84, 0.12)
            );
            eye.position.set(
              3.95 * Math.sin(-0.44),
              1.72,
              3.95 * Math.cos(-0.44)
            );
            model.localToWorld(eye.position);
            eye.lookAt(target);
            eye.fov = 38;
            eye.updateProjectionMatrix();
            studio.portrait(eye, model);
            return renderer.domElement.toDataURL();
          };
        };
      });
    }, market);
    await page.goto("http://localhost:3000/village", {
      waitUntil: "domcontentloaded",
    });
    if (process.argv.includes("--variants")) {
      await page.getByRole("button", { name: "Islands", exact: true }).click();
      await page.getByRole("menuitem", { name: "Harbor Cove" }).click();
      const result = await page.waitForFunction(
        () => (window as ReviewWindow).variants?.(),
        undefined,
        { timeout: 45000 }
      );
      const url = await result.jsonValue();
      if (!url || failures.length)
        throw new Error(failures.join("\n") || "Missing variants");
      await writeFile(
        "docs/village/cottage-variants.png",
        Buffer.from(url.split(",")[1]!, "base64")
      );
      return;
    }
    if (market) {
      await page.getByRole("button", { name: "Islands", exact: true }).click();
      await page.getByRole("menuitem", { name: "Willow Bend" }).click();
    }
    for (const time of ["day", "dusk"]) {
      if (time === "dusk") {
        await page
          .locator('[title="Start Dusk now"],[aria-label="Switch to dusk"]')
          .first()
          .click();
      }
      const result = await page.waitForFunction(
        (dusk) => (window as ReviewWindow).porchCapture?.(dusk),
        time === "dusk",
        { timeout: 45000 }
      );
      const url = await result.jsonValue();
      if (!url) throw new Error("No canvas capture");
      await writeFile(
        `docs/village/${market ? "market" : "porch"}-game-${time}.png`,
        Buffer.from(url.split(",")[1]!, "base64")
      );
    }
    if (failures.length) throw new Error(failures.join("\n"));
  } finally {
    await browser.close();
  }
}

void capture();

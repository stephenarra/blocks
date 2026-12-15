import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { buildCritterGeometryKit } from "../../apps/web/src/components/village/critters/critterKit";
import { createCritterFromGLB } from "../../apps/web/src/components/village/critters/critterGlbRig";
import type { CritterRole } from "../../apps/web/src/components/village/critters/types";
import type { CritterPersonality, CritterSpecies } from "@blocks/core";
import {
  createInkHullMaterial,
  createWatercolorMaterial,
} from "../../apps/web/src/components/village/watercolor3D";

interface Scenario {
  key: string;
  species: CritterSpecies;
  role: CritterRole;
  personality: CritterPersonality;
  traitSeed: number;
  scale: number;
  dusk?: boolean;
  moving?: boolean;
  loaded?: boolean;
  activity?: "idle" | "carry" | "chat" | "handoff" | "ward" | "fish" | "walk";
  exchange?: number;
  waterDrop?: number;
  frames: number[];
  camera: [number, number, number];
  look: [number, number, number];
  fov?: number;
}

interface Input {
  files: Record<string, string>;
  scenarios: Scenario[];
  motion?: boolean;
}

interface Output {
  sheets: Record<string, string>;
  reels: Record<string, string[]>;
  portraits: Record<string, string[]>;
  acting: Record<
    string,
    {
      peak: number;
      time: number;
      blink: number;
      gaze: number;
      sniff: number;
      blinkPixels: number[];
    }
  >;
  debug: Record<string, unknown>;
}

declare global {
  interface Window {
    captureRuntimeCritters: (input: Input) => Promise<Output>;
  }
}

const PANEL = 420;

window.captureRuntimeCritters = async ({ files, scenarios, motion }) => {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(PANEL, PANEL);
  renderer.setPixelRatio(1);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const models: Record<
    string,
    { scene: T.Group; animations: T.AnimationClip[] }
  > = {};
  for (const [key, b64] of Object.entries(files)) {
    const gltf = await loader.parseAsync(
      Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer,
      ""
    );
    models[key] = { scene: gltf.scene, animations: gltf.animations ?? [] };
  }
  const kit = buildCritterGeometryKit();
  const sheets: Record<string, string> = {};
  const reels: Record<string, string[]> = {};
  const portraits: Output["portraits"] = {};
  const acting: Output["acting"] = {};
  const debug: Record<string, unknown> = {};

  for (const scenario of scenarios) {
    const dusk = scenario.dusk ?? false;
    const material = createWatercolorMaterial({
      dusk,
      edgeInk: 0.74,
      creaseInk: 0.48,
      hatchStrength: 0.22,
    }).material;
    const ink = createInkHullMaterial({ dusk, thickness: 1.22 }).material;
    const glb = models[scenario.species]!;
    const critter = createCritterFromGLB({
      glb: glb.scene,
      animations: glb.animations,
      kit,
      species: scenario.species,
      role: scenario.role,
      traitSeed: scenario.traitSeed,
      personality: scenario.personality,
      dusk,
      material,
      inkMaterial: ink,
      waterDrop: scenario.waterDrop,
    });
    critter.root.scale.setScalar(scenario.scale);
    const scene = new T.Scene();
    scene.background = new T.Color(dusk ? "#676680" : "#f4efdf");
    scene.add(critter.root);
    const floor = new T.Mesh(
      new T.CircleGeometry(2.4, 48).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ color: dusk ? "#55566a" : "#d8d3ad" })
    );
    floor.position.y = -0.002;
    scene.add(floor);

    const camera = new T.PerspectiveCamera(scenario.fov ?? 30, 1, 0.01, 50);
    const look = new T.Vector3(...scenario.look);
    if (scenario.role === "fisher") look.z += 0.095;
    look.y = scenario.scale * (scenario.role === "fisher" ? 0.32 : 0.42);
    camera.position
      .set(...scenario.camera)
      .sub(look)
      .multiplyScalar(scenario.role === "fisher" ? 1.04 : 0.78)
      .add(look);
    camera.lookAt(look);

    const sheet = document.createElement("canvas");
    sheet.width = PANEL * scenario.frames.length;
    sheet.height = PANEL;
    const ctx = sheet.getContext("2d")!;
    ctx.fillStyle = "#2e2723";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.font = "15px sans-serif";
    ctx.fillStyle = "#fff5df";

    const step = 1 / 30;
    let simTime = 0;
    let distance = 0;
    const reel =
      motion &&
      ["rabbit-carry", "hedgehog-carter", "badger-walk", "fisher"].includes(
        scenario.key
      );
    const frames: string[] = [];
    const head = critter.root.getObjectByName("Head");
    let base: T.Quaternion | undefined;
    const excursion = {
      peak: 0,
      time: 0,
      blink: 0,
      gaze: 0,
      sniff: 0,
      blinkPixels: [0, 0],
    };
    const portrait = new T.PerspectiveCamera(25, 1, 0.01, 5);
    const skin = critter.root.getObjectByProperty(
      "isSkinnedMesh",
      true
    ) as T.SkinnedMesh;
    const paint = skin?.material as T.ShaderMaterial;
    const expression = paint?.uniforms?.uExpression?.value as T.Vector4;
    if (reel) portraits[scenario.key] = [];
    const targetTimes = reel
      ? Array.from({ length: 120 }, (_, i) => (i + 1) / 20)
      : scenario.frames;
    const info: Record<string, { residual: number; time: number }> = {};
    const contacts: Record<string, string> = {
      "rod-grip-lower": "GripRight",
      "rod-grip-upper": "GripLeft",
      "staff-grip": "GripRight",
      "basket-grip-left": "GripLeft",
      "basket-grip-right": "GripRight",
      "barrow-grip-left": "GripLeft",
      "barrow-grip-right": "GripRight",
    };
    for (let i = 0; i < targetTimes.length; i += 1) {
      const targetTime = targetTimes[i]!;
      // Step smoothly from the previous sample so mixer crossfades and clip
      // time advance exactly as in the live game.
      for (
        let guard = 0;
        simTime < targetTime - 1e-6 && guard < 4000;
        guard += 1
      ) {
        const dt = Math.min(step, targetTime - simTime);
        simTime += dt;
        const moving = Boolean(
          scenario.moving && (!reel || (simTime > 0.55 && simTime < 4.65))
        );
        if (moving) distance += 0.64 * dt;
        critter.pose({
          time: simTime,
          distance,
          moving,
          slope: 0,
          dusk,
          activity: scenario.activity ?? (moving ? "walk" : "idle"),
          exchange: scenario.exchange,
          loaded: scenario.loaded,
        });
        const root = critter.root;
        root.updateMatrixWorld(true);
        if (reel) {
          if (!head) throw Error(scenario.key + " missing Head");
          base ??= head.quaternion.clone();
          const angle = base.angleTo(head.quaternion);
          if (!Number.isFinite(angle))
            throw Error(scenario.key + " invalid head pose");
          if (angle > excursion.peak) {
            excursion.peak = angle;
            excursion.time = simTime;
          }
        }
        for (const [marker, grip] of Object.entries(contacts)) {
          const obj = root.getObjectByName(marker);
          if (!obj || !obj.parent?.visible) continue;
          const paw = root.getObjectByName(grip);
          if (!paw) throw Error(scenario.key + " missing " + grip);
          const local = (node: T.Object3D) =>
            root.worldToLocal(node.getWorldPosition(new T.Vector3()));
          const residual = local(paw).distanceTo(local(obj));
          if (!Number.isFinite(residual) || residual > 0.008)
            throw Error(
              `${scenario.key} ${marker} misses by ${residual} at ${simTime}s`
            );
          if (!info[marker] || residual > info[marker].residual)
            info[marker] = { residual, time: simTime };
        }
      }
      if (scenario.key.endsWith("-rest")) {
        const local = (name: string) => {
          const node = critter.root.getObjectByName(name);
          if (!node) throw Error(scenario.key + " missing " + name);
          return critter.root.worldToLocal(
            node.getWorldPosition(new T.Vector3())
          );
        };
        for (const side of ["L", "R"]) {
          const shoulder = local("UpperArm_" + side);
          const elbow = local("Forearm_" + side).sub(shoulder);
          const paw = local(side === "L" ? "GripLeft" : "GripRight").sub(
            shoulder
          );
          // At the standard 0.76 m height, allow for padded sleeves and the creel.
          if (
            !(
              elbow.y < -0.05 &&
              Math.abs(elbow.x) < 0.05 &&
              paw.y < -0.1 &&
              Math.abs(paw.x) < 0.075 &&
              paw.z > 0
            )
          ) {
            throw Error(
              `${
                scenario.key
              } ${side} at ${simTime}s: elbow ${elbow.toArray()}, paw ${paw.toArray()}`
            );
          }
        }
      }
      renderer.render(scene, camera);
      if (reel) {
        frames.push(renderer.domElement.toDataURL("image/webp", 0.94));
        if (!expression || !head)
          throw Error(scenario.key + " missing face shader or head");
        excursion.blink = Math.max(excursion.blink, expression.z);
        excursion.gaze = Math.max(
          excursion.gaze,
          Math.hypot(expression.x, expression.y)
        );
        excursion.sniff = Math.max(excursion.sniff, expression.w);
        const eye = paint.uniforms.uEye!.value as T.Vector3;
        const index = skin.skeleton.bones.indexOf(head as T.Bone);
        const focus = new T.Vector3(0, eye.y, eye.z)
          .multiplyScalar(0.001)
          .applyMatrix4(skin.bindMatrix)
          .applyMatrix4(skin.skeleton.boneInverses[index]!)
          .applyMatrix4(head.matrixWorld);
        portrait.position
          .copy(focus)
          .addScaledVector(new T.Vector3(0.06, 0.045, 0.63), scenario.scale);
        portrait.lookAt(focus);
        if (i === 0) {
          // Hold camera, bones, gaze and lighting fixed. Read the actual shaded
          // pixels on each side so a dead material cannot pass on uniforms alone.
          const saved = expression.z;
          const pixels = (blink: number) => {
            expression.z = blink;
            renderer.render(scene, portrait);
            ctx.drawImage(renderer.domElement, 0, 0);
            return ctx.getImageData(0, 0, PANEL, PANEL).data;
          };
          const open = pixels(0);
          const closed = pixels(1);
          expression.z = saved;
          for (let x = 0; x < PANEL; x++) {
            for (let y = 140; y < 280; y++) {
              const offset = 4 * (y * PANEL + x);
              if (Math.abs(open[offset]! - closed[offset]!) > 10)
                excursion.blinkPixels[Number(x >= PANEL / 2)]!++;
            }
          }
          if (Math.min(...excursion.blinkPixels) < 30)
            throw Error(
              scenario.key + " invisible blink " + excursion.blinkPixels
            );
        }
        renderer.render(scene, portrait);
        portraits[scenario.key]!.push(
          renderer.domElement.toDataURL("image/webp", 0.94)
        );
      } else {
        ctx.drawImage(renderer.domElement, i * PANEL, 0);
        ctx.fillText(
          `${scenario.key} · t=${targetTime.toFixed(2)}`,
          i * PANEL + 12,
          22
        );
      }
    }
    const required =
      scenario.role === "fisher"
        ? ["rod-grip-lower", "rod-grip-upper"]
        : scenario.role === "carter"
        ? ["barrow-grip-left", "barrow-grip-right"]
        : scenario.loaded
        ? ["basket-grip-left", "basket-grip-right"]
        : scenario.species === "badger" && scenario.role !== "courier"
        ? ["staff-grip"]
        : [];
    for (const marker of required) {
      if (!info[marker])
        throw Error(scenario.key + " missing visible " + marker);
    }
    debug[scenario.key] = info;
    if (reel) {
      if (excursion.peak < 0.1)
        throw Error(scenario.key + " head barely moves");
      if (
        !(
          excursion.blink > 0.9 &&
          excursion.gaze > 0.1 &&
          excursion.sniff > 0.8
        )
      )
        throw Error(
          scenario.key +
            " incomplete face performance " +
            JSON.stringify(excursion)
        );
      acting[scenario.key] = excursion;
      reels[scenario.key] = frames;
    } else sheets[scenario.key] = sheet.toDataURL("image/png");
    critter.dispose();
    material.dispose();
    ink.dispose();
  }
  kit.dispose();
  renderer.dispose();
  return { sheets, reels, debug, acting, portraits };
};

import { porchReview } from "./porch-review";
import type { PigmentProfile } from "../../apps/web/src/components/village/importedPaint";
import * as T from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import {
  attachImportedInk,
  importedPaint,
} from "../../apps/web/src/components/village/importedPaint";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  createStorybook3DKit,
  marketLamp,
} from "../../apps/web/src/components/village/storybook3DKit";
import { buildCritterPropGeometries } from "../../apps/web/src/components/village/critters/critterProps";
import { cottageWear } from "../../apps/web/src/components/village/cottageWear";
import {
  createInkHullMaterial,
  createWatercolorMaterial,
} from "../../apps/web/src/components/village/watercolor3D";

type Input = {
  name: string;
  yaw: number;
  files: string[];
  profile: PigmentProfile;
  anchors: string[];
};
interface Measurement {
  level: string;
  size: number[];
  drawCalls: number;
  triangles: number;
  meanPixelError: number;
}
interface Review {
  png: string;
  porch: string;
  missing: string[];
  metrics: Measurement[];
}
declare global {
  interface Window {
    reviewVillage: (input: Input) => Promise<Review>;
  }
}
const size = 320;
function original(name: string) {
  const group = new T.Group();
  if (name === "handcart") {
    const props = buildCritterPropGeometries();
    const wheel = new T.Mesh(props.wheelbarrowWheel);
    wheel.position.set(0, 0.145, 0.42);
    group.add(new T.Mesh(props.wheelbarrowBed), wheel);
  } else {
    const kit = createStorybook3DKit();
    const geometry =
      name === "market"
        ? kit.market
        : name === "willow"
        ? kit.willowTrunk
        : null;
    if (!geometry) throw Error("Supply a baseline GLB for " + name);
    group.add(new T.Mesh(geometry));
  }
  return { scene: group, animations: [] as T.AnimationClip[] };
}

window.reviewVillage = async ({ name, files, yaw, profile, anchors }) => {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(size, size);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const rows = await Promise.all(
    files.map((file) =>
      loader.parseAsync(
        Uint8Array.from(atob(file), (c) => c.charCodeAt(0)).buffer,
        ""
      )
    )
  );
  const house = rows.pop()!.scene;
  // Rows arrive as baseline?, raw, near.runtime, far.runtime, tiny.runtime,
  // near, far, tiny. Some new assets have no existing baseline; keep the
  // pipeline usable by labeling them against the raw study instead.
  const hasBaselineFile = rows.length === 8;
  const hasSyntheticBaseline =
    !hasBaselineFile && ["handcart", "market", "willow"].includes(name);
  const hasBaseline = hasBaselineFile || hasSyntheticBaseline;
  const models = hasSyntheticBaseline ? [original(name), ...rows] : rows;
  const rawRow = hasBaseline ? 1 : 0;
  const finalStart = rawRow + 4;
  const sheet = document.createElement("canvas");
  sheet.width = 9 * size;
  sheet.height = finalStart * (size + 28);
  const ctx = sheet.getContext("2d")!;
  ctx.fillStyle = "#362c26";
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = "#fff8e6";
  ctx.font = "16px sans-serif";
  const metrics: Measurement[] = [];
  const frames = new Map<string, Uint8ClampedArray>();
  const pixels = document.createElement("canvas");
  pixels.width = pixels.height = size;
  const read = pixels.getContext("2d", { willReadFrequently: true })!;
  // Frame the game-scale model: the baseline if one exists, otherwise the
  // near runtime LOD. Runtime LODs render at their authored world size so
  // size and grounding drift against the baseline stays visible. Only the
  // raw study is fit to that reference height for shape comparison.
  const referenceRow = hasBaseline ? 0 : rawRow + 1;
  const referenceBounds = new T.Box3().setFromObject(
    models[referenceRow]!.scene,
    true
  );
  const referenceSize = referenceBounds.getSize(new T.Vector3());
  const referenceHeight = referenceSize.y;
  const referenceRadius = referenceSize.length() * 0.58;
  const levels = hasBaseline
    ? ["Baseline", "Raw", "Near", "Far", "Tiny"]
    : ["Raw", "Near", "Far", "Tiny"];

  for (const [row, { scene: root, animations }] of models.entries()) {
    const scene = new T.Scene();
    if (row === rawRow) root.rotation.y = T.MathUtils.degToRad(yaw);
    scene.add(root);
    const bounds = new T.Box3().setFromObject(root, true);
    const levelIndex = row < finalStart ? row : row - 3;
    const level = levels[levelIndex]!;
    const dims = bounds.getSize(new T.Vector3());
    // Baseline and runtime rows keep their true relative world size. The raw
    // study is normalized to the reference height so its silhouette can be
    // compared against the game-scale asset.
    const factor = row === rawRow ? referenceHeight / Math.max(dims.y, 1e-6) : 1;
    const center = bounds.getCenter(new T.Vector3());
    root.scale.multiplyScalar(factor);
    root.position.multiplyScalar(factor);
    if (row <= rawRow)
      root.position.sub(
        new T.Vector3(center.x, bounds.min.y, center.z).multiplyScalar(factor)
      );
    center.set(0, referenceHeight / 2, 0);
    const radius = referenceRadius;
    const measurement = {
      level,
      size: dims.multiplyScalar(factor).toArray(),
      drawCalls: 0,
      triangles: 0,
      meanPixelError: 0,
    };
    if (row < finalStart) metrics.push(measurement);
    if (!Number.isFinite(radius) || !radius)
      throw Error("Invalid model bounds");
    const meshes: T.Mesh[] = [];
    root.traverse((o) => {
      if (o instanceof T.Mesh) meshes.push(o);
    });
    const mixer = new T.AnimationMixer(root);
    for (let col = 0; col < 9; col++) {
      if (row >= finalStart && ![0, 2, 8].includes(col)) continue;
      const yaw = col === 8 ? -0.65 : (col * Math.PI) / 4;
      const dusk = col === 8;
      const distant = levelIndex >= 3;
      const clip = animations.find((c) => c.name === (dusk ? "Work" : "Walk"));
      mixer.stopAllAction();
      if (clip && (dusk || col === 2)) {
        mixer.clipAction(clip).play();
        mixer.update(clip.duration * 0.3);
      }
      const camera = new T.OrthographicCamera(
        -radius,
        radius,
        radius,
        -radius,
        0.01,
        100 * radius
      );
      camera.position
        .set(Math.sin(yaw), 0.24, Math.cos(yaw))
        .multiplyScalar(radius * 4)
        .add(center);
      camera.lookAt(center);
      scene.background = new T.Color(dusk ? "#676680" : "#f4efdf");
      const ink = createInkHullMaterial({ dusk, thickness: 1.05 });
      ink.uniforms.uPixel.value.set(2 / size, 2 / size);
      const cleanup: (() => void)[] = [];
      const pigment = importedPaint(dusk, "#ffffff", distant);
      for (const mesh of meshes) {
        const src = mesh.material;
        const wrap = (mat: T.Material) => {
          const map = mat instanceof T.MeshStandardMaterial ? mat.map : null;
          if (!map && !mesh.geometry.hasAttribute("color"))
            throw Error("Missing pigment in " + mesh.name);
          if (map) return pigment.wrap(mat, mesh);
          const paint = createWatercolorMaterial({
            dusk,
            ...(name === "market"
              ? {
                  lamp: new T.Vector3(...marketLamp),
                  oak: {
                    ...cottageWear("orchard_market"),
                    surface: "market" as const,
                  },
                }
              : {}),
          });
          cleanup.push(() => paint.material.dispose());
          return paint.material;
        };
        mesh.material = Array.isArray(src) ? src.map(wrap) : wrap(src);
        cleanup.push(() => {
          mesh.material = src;
        });
        if (!distant) {
          const hull = attachImportedInk(mesh, ink.material);
          cleanup.push(() => mesh.remove(hull));
        }
      }
      renderer.render(scene, camera);
      const { calls, triangles } = renderer.info.render;
      measurement.drawCalls = Math.max(measurement.drawCalls, calls);
      measurement.triangles = Math.max(measurement.triangles, triangles);
      if (!triangles) throw Error("Empty render " + level);
      if (row < finalStart) {
        const y = row * (size + 28);
        ctx.drawImage(renderer.domElement, col * size, y + 28);
        ctx.fillText(
          level +
            "  /  " +
            (dusk ? "Dusk" : col * 45 + "°") +
            (clip && (dusk || col === 2) ? " · " + clip.name : ""),
          col * size + 12,
          y + 20
        );
      }
      if (row >= rawRow + 1 && [0, 2, 8].includes(col)) {
        read.drawImage(renderer.domElement, 0, 0);
        const data = read.getImageData(0, 0, size, size).data;
        const key = level + col;
        if (row < finalStart) frames.set(key, data);
        else {
          const packed = frames.get(key)!;
          let sum = 0,
            count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (
              [0, 1, 2].every(
                (k) => data[i + k] === data[k] && packed[i + k] === data[k]
              )
            )
              continue;
            for (let k = 0; k < 3; k++)
              sum += Math.abs(data[i + k]! - packed[i + k]!);
            count += 3;
          }
          const error = sum / count;
          if (!Number.isFinite(error) || error > 5)
            throw Error(level + " visible pixel error " + error);
          const result = metrics[levelIndex]!;
          result.meanPixelError = Math.max(result.meanPixelError, error);
        }
      }
      pigment.dispose();
      cleanup.forEach((fn) => fn());
      ink.material.dispose();
    }
  }
  const subject = models[rawRow + 1]!.scene;
  const missing = anchors.filter((anchor) => !subject.getObjectByName(anchor));
  const porch = porchReview(renderer, house, subject, profile);
  renderer.dispose();
  return { png: sheet.toDataURL(), metrics, porch, missing };
};

import * as T from "three";
import {
  attachImportedInk,
  importedPaint,
  surfaceFinish,
  type PigmentProfile,
} from "../../apps/web/src/components/village/importedPaint";
import {
  createInkHullMaterial,
  createTexturedWatercolorMaterial,
} from "../../apps/web/src/components/village/watercolor3D";
import { cottageWear } from "../../apps/web/src/components/village/cottageWear";

export function porchReview(
  renderer: T.WebGLRenderer,
  house: T.Group,
  subject: T.Group,
  profile: PigmentProfile
) {
  const scene = new T.Scene();
  scene.add(house, subject);
  const far = house.getObjectByName("PorchDistance");
  if (far) far.visible = false;
  house.position.x = -1.38;
  subject.position.x = 1.12;
  const camera = new T.OrthographicCamera(-2.85, 2.85, 1.9, -1.9, 0.1, 30);
  camera.position.set(1.4, 3.35, 9);
  camera.lookAt(0, 1.31, 0);
  const sheet = document.createElement("canvas");
  const w = 510,
    h = 340;
  sheet.width = w * 3;
  sheet.height = (h + 28) * 3;
  const ctx = sheet.getContext("2d")!;
  ctx.font = "15px sans-serif";
  renderer.setSize(w, h);
  const meshes: T.Mesh[] = [];
  scene.traverseVisible((o) => {
    if (o instanceof T.Mesh) meshes.push(o);
  });
  const lamp = house.getObjectByName("Lamp")?.getWorldPosition(new T.Vector3());
  const ground = new T.Mesh(
    new T.PlaneGeometry(32, 7),
    new T.MeshBasicMaterial()
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.025;
  scene.add(ground);
  // Keep both subjects on the same plane and at the same camera distance.
  const contact = (x: number, width: number, depth: number) => {
    const pad = new T.Mesh(
      new T.CircleGeometry(1, 40),
      new T.MeshBasicMaterial({
        color: "#453d38",
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.scale.set(width, depth, 1);
    pad.position.set(x, -0.018, 0);
    scene.add(pad);
    return pad;
  };
  const dims = new T.Box3()
    .setFromObject(subject, true)
    .getSize(new T.Vector3());
  const shadows = [
    contact(house.position.x, 1.2, 0.91),
    contact(subject.position.x, dims.x * 0.51, dims.z * 0.51),
  ];

  for (const [row, label] of ["Day", "Dusk", "Wet surfaces"].entries()) {
    const dusk = row === 1,
      wet = row === 2;
    scene.background = new T.Color(
      dusk ? "#56576e" : wet ? "#cad4d8" : "#e7eced"
    );
    ground.material.color.set(dusk ? "#64665e" : wet ? "#a7af8d" : "#d9d8ad");
    const ink = createInkHullMaterial({ dusk, thickness: 1.03 });
    ink.uniforms.uPixel.value.set(2 / w, 2 / h);
    for (let col = 0; col < 3; col++) {
      const finish = surfaceFinish(profile, "study-" + col, wet);
      const paint = importedPaint(dusk, "#ffffff", false, finish);
      const cleanup: (() => void)[] = [];
      for (const mesh of meshes) {
        const src = mesh.material;
        const wrap = (mat: T.Material) => {
          if (!house.getObjectById(mesh.id)) return paint.wrap(mat, mesh);
          if (!(mat instanceof T.MeshStandardMaterial && mat.map)) return mat;
          const { material } = createTexturedWatercolorMaterial({
            map: mat.map,
            dusk,
            vertexColors: mesh.geometry.hasAttribute("color"),
            wear: mesh.geometry.hasAttribute("_patina")
              ? cottageWear("porch")
              : undefined,
            thatch: mat.name === "Thatch",
            litGlass: mat.name === "LitGlass",
            lamp: lamp && mesh.worldToLocal(lamp.clone()),
            exposure: new T.Vector4(),
          });
          cleanup.push(() => material.dispose());
          return material;
        };
        mesh.material = Array.isArray(src) ? src.map(wrap) : wrap(src);
        const hull = attachImportedInk(mesh, ink.material);
        cleanup.push(() => {
          mesh.remove(hull);
          mesh.material = src;
        });
      }
      renderer.render(scene, camera);
      const y = (h + 28) * row;
      ctx.fillStyle = "#362c26";
      ctx.fillRect(col * w, y, w, 28);
      ctx.fillStyle = "#fff8e6";
      ctx.fillText(
        label + "   /   " + profile + " " + (col + 1),
        col * w + 12,
        y + 19
      );
      ctx.drawImage(renderer.domElement, col * w, y + 28);
      cleanup.forEach((fn) => fn());
      paint.dispose();
    }
    ink.material.dispose();
  }
  shadows.forEach((p) => {
    p.geometry.dispose();
    p.material.dispose();
  });
  ground.geometry.dispose();
  ground.material.dispose();
  return sheet.toDataURL();
}

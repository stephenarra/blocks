import { beacon } from "../../apps/web/src/components/village/towerKit";
// Matched views of isolated assets. Excludes terrain, post effects and gameplay.
import { millHub } from "../../apps/web/src/components/village/millKit";
import * as T from "three";
import {
  createStorybook3DKit,
  marketLamp,
} from "../../apps/web/src/components/village/storybook3DKit";
import { cottageWear } from "../../apps/web/src/components/village/cottageWear";
import {
  createInkHullMaterial,
  createWatercolorMaterial,
} from "../../apps/web/src/components/village/watercolor3D";

const renderer = new T.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
const side = 480;
renderer.setSize(4 * side, 2 * side);
document.body.appendChild(renderer.domElement);
renderer.setScissorTest(true);
const kit = createStorybook3DKit();
for (const dusk of [false, true]) {
  const ink = createInkHullMaterial({ dusk, thickness: 1.22 });
  ink.uniforms.uPixel.value.set(2 / side, 2 / side);
  const paint = createWatercolorMaterial({ dusk }).material;
  const tower = createWatercolorMaterial({dusk, tower:cottageWear("watchtower"),lamp:new T.Vector3(...beacon)}).material;
  const stall = createWatercolorMaterial({
    dusk,
    lamp: new T.Vector3(...marketLamp),
    oak: { ...cottageWear("orchard_market"), surface: "market" },
  }).material;
  for (const [column, asset] of (
    ["market", "mill", "gate","tower"] as const
  ).entries()) {
    const scene = new T.Scene();
    scene.background = new T.Color(dusk ? "#676680" : "#f4efdf");
    const add = (geometry: T.BufferGeometry, x = 0, y = 0, z = 0) => {
      const mesh = new T.Mesh(geometry, asset === "market" ? stall : asset==="tower" ? tower : paint);
      mesh.add(new T.Mesh(geometry, ink.material));
      mesh.position.set(x, y, z);
      scene.add(mesh);
      return mesh;
    };
    if (asset === "tower") add(kit.watchtower);
    if (asset === "market") add(kit.market);
    if (asset === "mill") {
      add(kit.mill);
      add(kit.millSails, ...millHub).rotation.z = dusk ? 0.34 : 0.78;
    }
    if (asset === "gate") {
      add(kit.wallGate).rotation.y = Math.PI / 2;
      for (const sign of [-1, 1]) {
        add(kit.wallPost, sign);
        add(kit.wallSegment, sign).rotation.y = sign === 1 ? Math.PI : 0;
        add(kit.wallSegment, sign).rotation.y = sign === 1 ? 0 : Math.PI;
      }
    }
    const camera = new T.PerspectiveCamera(32, 1, 0.05, 20);
    const height = asset==="tower"?1.44:asset === "market" ? 0.86 : asset === "mill" ? 1.15 : 0.43;
    const distance = asset==="tower"?5.85:asset === "mill" ? 6.2 : 4.95;
    camera.position.set(
      (dusk ? 0.41 : -0.38) * distance,
      height + distance * 0.28,
      distance * 0.88
    );
    camera.lookAt(0, height, 0);
    renderer.setViewport(column * side, dusk ? 0 : side, side, side);
    renderer.setScissor(column * side, dusk ? 0 : side, side, side);
    renderer.render(scene, camera);
  }
  paint.dispose();
  tower.dispose();
  stall.dispose();
  ink.material.dispose();
}
kit.dispose();

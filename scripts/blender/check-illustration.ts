/** Check a candidate GLB before replacing a hero. No Blender, browser or server. */
import { NodeIO, getBounds, type Node } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";

const contracts = {
  hall: {
    meshes: ["BellHall"],
    anchors: ["Threshold", "Flue", "Lamp"],
    materials: ["HallInk", "HallWash", "LitGlass"],
  },
  cottage: {
    meshes: ["PorchCottage", "PorchDistance"],
    anchors: ["Threshold", "Flue", "Lamp", "Seat", "WindowFront", "WindowBack"],
    materials: ["LitGlass", "Thatch", "Wash"],
  },
  "brook-willow": {
    meshes: ["Pollard", "WillowSprays"],
    anchors: [],
    materials: [],
  },
};

async function check(slot: string, path = `apps/web/public/models/village/hero/${slot}.glb`) {
  assert(Object.hasOwn(contracts, slot), "Expected hall, cottage or brook-willow");
  const contract = contracts[slot as keyof typeof contracts];
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const root = (await io.read(path)).getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  assert(scene, path);
  const nodes = new Set<Node>();
  scene.traverse((node) => nodes.add(node));
  function named(name: string) {
    const matches = [...nodes].filter((node) => node.getName() === name);
    assert.equal(matches.length, 1, `${path}: expected one ${name} in scene`);
    return matches[0]!;
  }
  const anchors = contract.anchors.map((name) => {
    const position = named(name).getWorldTranslation();
    assert(position.every(Number.isFinite), name);
    return { name, position };
  });
  const meshes = contract.meshes.map((name) => {
    const node = named(name);
    const parts = node.getMesh()?.listPrimitives();
    assert(parts?.length, name);
    const bounds = getBounds(node);
    assert([...bounds.min, ...bounds.max].every(Number.isFinite), name);
    if (name === "WillowSprays") assert(bounds.min[1] > .9, "Canopy obstructs lane");
    if (name === "Pollard") assert(bounds.min[1] < 0, "Pollard above ground");
    const willow = slot === "brook-willow";
    const materials = parts.map((p) => p.getMaterial()?.getName()).sort();
    assert.deepEqual(materials, willow ? [undefined] : contract.materials, name);
    let triangles = 0;
    let vertices = 0;
    for (const part of parts) {
      const position = part.getAttribute("POSITION");
      assert(position && part.getMode() === 4, name);
      const count = position.getCount();
      const attrs = ["POSITION", "NORMAL", "COLOR_0"];
      if (!willow) attrs.push("TEXCOORD_0");
      if (slot === "cottage") attrs.push("_PATINA");
      for (const key of attrs) {
        const attr = part.getAttribute(key);
        assert(attr && attr.getCount() === count && attr.getArray()?.every(Number.isFinite),
          `${name}: missing, mismatched or nonfinite ${key}`);
      }
      if (slot === "cottage") {
        // Catch slimmed assets whose vertex pigment was written as raw 0..1
        // bytes (normalized twice), which turns the cottage almost black.
        const color = part.getAttribute("COLOR_0")!;
        const rgba: number[] = [];
        let sum = 0;
        let max = 0;
        for (let i = 0; i < count; i++) {
          color.getElement(i, rgba);
          for (let k = 0; k < 3; k++) {
            sum += rgba[k]!;
            max = Math.max(max, rgba[k]!);
          }
        }
        assert(
          max > 0.5 && sum / (count * 3) > 0.1,
          `${name}: vertex pigment collapsed (max ${max.toFixed(3)}, mean ${(sum / (count * 3)).toFixed(3)})`
        );
      }
      const indices = part.getIndices()?.getArray();
      assert(indices && indices.length % 3 === 0 && indices.length > 0 && indices.every((i: number) => i >= 0 && i < count), name);
      triangles += indices.length / 3;
      vertices += count;
      if (willow) {
        const color = part.getAttribute("COLOR_0")!;
        const rgb: number[] = [];
        for (let i = 0; i < count; i++) {
          color.getElement(i, rgb);
          // Keep in sync with TREE_WASH in watercolor3D.ts.
          const leaf = rgb[1]! > rgb[2]! && rgb[1]! > .85 * rgb[0]!;
          assert.equal(leaf, name === "WillowSprays", `${name} vertex ${i}: TREE_WASH classification`);
        }
      }
    }
    return { name, triangles, vertices, bounds };
  });
  console.log(JSON.stringify({ slot, path, bytes: (await stat(path)).size, anchors, meshes }));
}

async function main() {
  await MeshoptDecoder.ready;
  const [slot, path] = process.argv.slice(2);
  if (slot) return check(slot, path);
  for (const key of Object.keys(contracts)) await check(key);
}
void main();

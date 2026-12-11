import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
} from "@blocks/core";
import {
  exportSceneToObj,
  findMissingGltfBuffers,
  importObjToScene,
  smoothVoxelsWithWedges,
  voxelizeThreeObject,
} from "../sceneIO";

describe("sceneIO — OBJ export & mesh voxelizer", () => {
  it("exports a Blocks scene to Wavefront OBJ and re-voxelizes it", () => {
    const scene = createDefaultSceneState();
    scene.parts["p1"] = createDefaultPart({
      position: [0, 0, 0],
      color: "#38BDF8",
      layer: DEFAULT_LAYER_ID,
      kind: "cube",
    });
    scene.parts["p2"] = createDefaultPart({
      position: [1, 0, 0],
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
      kind: "wedge",
    });

    const obj = exportSceneToObj(scene);
    expect(obj).toContain("v ");
    expect(obj).toContain("f ");

    const reimported = importObjToScene(obj, { resolution: 8 });
    expect(Object.keys(reimported.parts).length).toBeGreaterThan(4);
  });

  it("voxelizes a Three.js mesh while preserving color and material hints", () => {
    const group = new THREE.Group();
    const boxMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color("#22C55E"),
        metalness: 0.9,
        roughness: 0.2,
      })
    );
    group.add(boxMesh);

    const scene = voxelizeThreeObject(group, { resolution: 8 });
    const parts = Object.values(scene.parts);
    expect(parts.length).toBeGreaterThan(20);
    expect(parts[0]?.color).toBe("#22C55E");
    expect(parts[0]?.material).toBe("metallic");
  });

  it("detects missing external .bin buffers in multi-file .gltf bundles", () => {
    const gltf = JSON.stringify({
      buffers: [{ uri: "scene.bin", byteLength: 1024 }],
    });
    expect(findMissingGltfBuffers(gltf, [])).toEqual(["scene.bin"]);
    const binFile = new File([new Uint8Array(16)], "scene.bin");
    expect(findMissingGltfBuffers(gltf, [binFile])).toEqual([]);
  });

  it("upgrades clean 45-degree voxel stair steps into oriented wedge slopes", () => {
    const scene = createDefaultSceneState();
    // Base row at y=0, step at x=0 y=1, and upper step at x=-1 y=2 -> (0,1,0) becomes a wedge sloping +X
    const coords: Array<[number, number, number]> = [
      [-1, 0, 0],
      [0, 0, 0],
      [-1, 1, 0],
      [0, 1, 0],
      [-1, 2, 0],
    ];
    coords.forEach((pos, i) => {
      scene.parts[`c${i}`] = createDefaultPart({
        position: pos,
        color: "#EF4444",
        layer: DEFAULT_LAYER_ID,
      });
    });

    smoothVoxelsWithWedges(scene);
    expect(scene.parts["c3"]?.kind).toBe("wedge");
    expect(scene.parts["c3"]?.rotation).toEqual([0, 0, 0]);
  });
});

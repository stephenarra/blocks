/**
 * Real slatted wooden crate prop for Hero Studio's replayable carry exercise.
 *
 * Built from individual hand-wobbled slats (open top, slatted sides and
 * bottom, proud corner posts, diagonal side braces and iron nails) rather than
 * a solid box so the crate reads clearly against the watercolor critters.
 * Origin sits at the bottom centre so y = 0 is a grounded crate.
 */

import * as THREE from "three";

import { createWashMaterial } from "../paint";
import { CRATE_DIMENSIONS } from "./studioCrateExercise";
import { createSketchBox } from "../sketchGeometry";

export interface SlattedCrate {
  group: THREE.Group;
  width: number;
  height: number;
  depth: number;
  dispose(): void;
}

export function createSlattedCrate(): SlattedCrate {
  const { width, height, depth } = CRATE_DIMENSIONS;
  const group = new THREE.Group();
  group.name = "StudioSlattedCrate";
  group.userData.slattedCrate = true;

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  const slatMaterial = createWashMaterial("#d3a56f", undefined, {
    roughness: 0.94,
    metalness: 0.02,
    surfaceStyle: "timber",
    hatchStrength: 0.2,
    shadeColor: "#8a5c40",
  });
  const frameMaterial = createWashMaterial("#a3754c", undefined, {
    roughness: 0.95,
    metalness: 0.02,
    surfaceStyle: "timber",
    hatchStrength: 0.22,
    shadeColor: "#7d5238",
  });
  const ironMaterial = createWashMaterial("#57483c", undefined, {
    roughness: 0.7,
    metalness: 0.04,
    hatchStrength: 0.12,
  });
  slatMaterial.name = "CrateSlatPine";
  frameMaterial.name = "CrateFrameOak";
  ironMaterial.name = "CrateIronNails";
  ownedMats.push(slatMaterial, frameMaterial, ironMaterial);

  let seed = 31;
  const addSlat = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    rotation?: { x?: number; y?: number; z?: number }
  ): THREE.Mesh => {
    const geometry = createSketchBox(w, h, d, {
      amplitude: 0.0022,
      frequency: 12,
      seed: seed++,
      lockBottom: false,
      widthSegments: 2,
      heightSegments: 1,
      depthSegments: 1,
      yWeight: 0.65,
    });
    ownedGeos.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (rotation) {
      mesh.rotation.set(
        rotation.x ?? 0,
        rotation.y ?? 0,
        rotation.z ?? 0
      );
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // --- Bottom slats (along depth) ------------------------------------------
  const bottomGap = 0.014;
  const bottomUsable = width - 0.018;
  const bottomSlatWidth = (bottomUsable - bottomGap * 3) / 4;
  const bottomStart = -bottomUsable / 2 + bottomSlatWidth / 2;
  for (let i = 0; i < 4; i += 1) {
    addSlat(
      bottomSlatWidth,
      0.016,
      depth - 0.022,
      bottomStart + i * (bottomSlatWidth + bottomGap),
      0.008,
      0,
      i % 2 === 0 ? slatMaterial : frameMaterial
    );
  }

  // --- Front / back slatted walls (three horizontal boards each) -----------
  const sideSlatHeight = 0.056;
  const sideRows = [0.036, 0.112, 0.188];
  const wallZ = depth / 2 - 0.007;
  for (const z of [-wallZ, wallZ]) {
    for (let row = 0; row < sideRows.length; row += 1) {
      const y = sideRows[row]!;
      addSlat(
        width - 0.03,
        sideSlatHeight,
        0.014,
        0,
        y,
        z,
        row === 1 ? frameMaterial : slatMaterial
      );
    }
  }

  // --- Left / right slatted walls ------------------------------------------
  const wallX = width / 2 - 0.007;
  for (const x of [-wallX, wallX]) {
    for (let row = 0; row < sideRows.length; row += 1) {
      const y = sideRows[row]!;
      addSlat(
        0.014,
        sideSlatHeight,
        depth - 0.03,
        x,
        y,
        0,
        row === 1 ? frameMaterial : slatMaterial
      );
    }
  }

  // --- Proud corner posts ---------------------------------------------------
  const postX = width / 2 - 0.006;
  const postZ = depth / 2 - 0.006;
  const postHeight = height - 0.004;
  for (const x of [-postX, postX]) {
    for (const z of [-postZ, postZ]) {
      addSlat(
        0.028,
        postHeight,
        0.028,
        x,
        postHeight / 2,
        z,
        frameMaterial
      );
    }
  }

  // --- Diagonal side braces (adds a hand-built shipping-crate silhouette) ---
  addSlat(
    0.012,
    0.034,
    depth - 0.012,
    width / 2 + 0.0015,
    height * 0.5,
    0,
    frameMaterial,
    { x: 0.62 }
  );
  addSlat(
    0.012,
    0.034,
    depth - 0.012,
    -width / 2 - 0.0015,
    height * 0.5,
    0,
    frameMaterial,
    { x: -0.62 }
  );

  // --- Iron nail heads on the corner posts (single instanced draw) ----------
  const nailGeometry = new THREE.BoxGeometry(0.011, 0.011, 0.007);
  ownedGeos.push(nailGeometry);
  const nailCount = 4 * 3 * 2;
  const nails = new THREE.InstancedMesh(
    nailGeometry,
    ironMaterial,
    nailCount
  );
  nails.name = "CrateIronNails";
  nails.castShadow = false;
  nails.receiveShadow = false;
  const dummy = new THREE.Object3D();
  let nailIndex = 0;
  for (const x of [-postX, postX]) {
    for (const z of [-postZ, postZ]) {
      for (const y of sideRows) {
        // Front/back faces
        dummy.position.set(x, y, z + Math.sign(z) * 0.0165);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        nails.setMatrixAt(nailIndex++, dummy.matrix);
        // Side faces
        dummy.position.set(x + Math.sign(x) * 0.0165, y, z);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.updateMatrix();
        nails.setMatrixAt(nailIndex++, dummy.matrix);
      }
    }
  }
  nails.count = nailIndex;
  nails.instanceMatrix.needsUpdate = true;
  group.add(nails);

  return {
    group,
    width,
    height,
    depth,
    dispose(): void {
      group.clear();
      group.removeFromParent();
      for (const geometry of ownedGeos) geometry.dispose();
      ownedGeos.length = 0;
      for (const material of ownedMats) material.dispose();
      ownedMats.length = 0;
    },
  };
}

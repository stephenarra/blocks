import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  calls: [] as string[],
  scene: null as THREE.Group | null,
}));

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => {
  class MockGLTFLoader {
    load(
      url: string,
      onLoad: (gltf: { scene: THREE.Group; animations: [] }) => void,
      _onProgress?: unknown,
      onError?: (error: unknown) => void,
    ): void {
      mock.calls.push(url);
      if (mock.scene) {
        const scene = mock.scene;
        onLoad({ scene, animations: [] });
      } else {
        onError?.(new Error("404"));
      }
    }
  }
  return { GLTFLoader: MockGLTFLoader };
});

import { CRITTER_GLB_URLS, loadGlbCritter } from "../critters/glbCritter";
import type { CritterAnimState } from "../critters/heroCritter";

function makeSyntheticCritterScene(withSockets: boolean): THREE.Group {
  const scene = new THREE.Group();
  scene.name = "CritterRig";

  const hips = new THREE.Bone();
  hips.name = "mixamorigHips";
  hips.position.set(0, 1, 0);
  scene.add(hips);

  const spine = new THREE.Bone();
  spine.name = "mixamorigSpine";
  spine.position.set(0, 0.5, 0);
  hips.add(spine);

  const head = new THREE.Bone();
  head.name = "mixamorigHead";
  head.position.set(0, 0.5, 0);
  spine.add(head);

  const earL = new THREE.Bone();
  earL.name = "Ear_L";
  earL.position.set(-0.1, 0.25, 0);
  head.add(earL);

  const earR = new THREE.Bone();
  earR.name = "Ear_R";
  earR.position.set(0.1, 0.25, 0);
  head.add(earR);

  const armL = new THREE.Bone();
  armL.name = "mixamorigLeftArm";
  armL.position.set(0.3, 0.35, 0);
  spine.add(armL);

  const armR = new THREE.Bone();
  armR.name = "mixamorigRightArm";
  armR.position.set(-0.3, 0.35, 0);
  spine.add(armR);

  const handR = new THREE.Bone();
  handR.name = "mixamorigRightHand";
  handR.position.set(-0.3, 0, 0);
  armR.add(handR);

  const legL = new THREE.Bone();
  legL.name = "mixamorigLeftUpLeg";
  legL.position.set(0.15, 0, 0);
  hips.add(legL);

  const legR = new THREE.Bone();
  legR.name = "mixamorigRightUpLeg";
  legR.position.set(-0.15, 0, 0);
  hips.add(legR);

  const geometry = new THREE.BoxGeometry(0.8, 2, 0.5);
  geometry.translate(0.2, 0.4, 0.25);
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const material = new THREE.MeshStandardMaterial({ map: texture });
  const body = new THREE.Mesh(geometry, material);
  body.name = "Critter_Mesh";
  scene.add(body);

  if (withSockets) {
    const names = [
      "Socket_Hat",
      "Socket_Face",
      "Socket_Carry",
      "Socket_Hand_R",
      "Socket_Back",
    ];
    for (const name of names) {
      const socket = new THREE.Object3D();
      socket.name = name;
      scene.add(socket);
    }
  }

  return scene;
}

const originalWindow = globalThis.window;

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    globalThis.window = originalWindow;
  }
  mock.scene = null;
});

describe("glbCritter", () => {
  it("exposes the expected critter GLB URLs", () => {
    expect(CRITTER_GLB_URLS).toEqual({
      rabbit: "/models/village/critters/rabbit.glb",
      badger: "/models/village/critters/badger.glb",
      hedgehog: "/models/village/critters/hedgehog.glb",
      otter: "/models/village/critters/otter.glb",
    });
  });

  it("returns null cleanly in headless environments", async () => {
    delete (globalThis as { window?: unknown }).window;
    const errorSpy = vi.spyOn(console, "error");
    await expect(loadGlbCritter("rabbit", 42, 0.68)).resolves.toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("returns null cleanly when a GLB is missing", async () => {
    vi.stubGlobal("window", {});
    mock.scene = null;
    const errorSpy = vi.spyOn(console, "error");
    await expect(loadGlbCritter("rabbit", 42, 0.68)).resolves.toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("converts materials, normalizes height, relaxes bones, and creates sockets", async () => {
    vi.stubGlobal("window", {});
    mock.scene = makeSyntheticCritterScene(false);

    const first = await loadGlbCritter("badger", 42, 0.68);
    expect(first).not.toBeNull();
    const loaded = first!;
    loaded.root.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(loaded.root);
    expect(box.min.y).toBeCloseTo(0, 4);
    expect(box.max.y - box.min.y).toBeCloseTo(0.68, 4);
    expect((box.min.x + box.max.x) * 0.5).toBeCloseTo(0, 4);
    expect((box.min.z + box.max.z) * 0.5).toBeCloseTo(0, 4);

    const mesh = loaded.root.getObjectByName("Critter_Mesh") as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(material.roughness).toBe(0.94);
    expect(material.metalness).toBe(0.01);
    expect(material.map).toBeInstanceOf(THREE.Texture);
    expect(material.color.getHexString()).toBe("ffffff");

    const armL = loaded.root.getObjectByName("mixamorigLeftArm")!;
    const armR = loaded.root.getObjectByName("mixamorigRightArm")!;
    expect(armL.quaternion.equals(new THREE.Quaternion())).toBe(false);
    expect(armR.quaternion.equals(new THREE.Quaternion())).toBe(false);

    for (const key of ["hat", "face", "carry", "handR", "back"] as const) {
      expect(loaded.sockets[key]).toBeDefined();
    }
    expect(loaded.sockets.hat?.parent?.name).toBe("mixamorigHead");
    expect(loaded.sockets.face?.parent?.name).toBe("mixamorigHead");
    expect(loaded.sockets.carry?.parent?.name).toBe("mixamorigSpine");
    expect(loaded.sockets.handR?.parent?.name).toBe("mixamorigRightHand");
    expect(loaded.sockets.back?.parent?.name).toBe("mixamorigSpine");

    // Second instance is cloned and cached under the same URL.
    const second = await loadGlbCritter("badger", 7, 0.68);
    expect(second).not.toBeNull();
    expect(second!.root).not.toBe(loaded.root);
    expect(mock.calls.filter((url) => url === CRITTER_GLB_URLS.badger)).toHaveLength(1);
    const secondMaterial = (second!.root.getObjectByName("Critter_Mesh") as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    expect(secondMaterial).not.toBe(material);
    expect(secondMaterial.color.getHexString()).not.toBe("ffffff");

    const animations: CritterAnimState[] = [
      "idle",
      "walk",
      "carry",
      "chat",
      "celebrate",
      "harvest",
    ];
    for (const anim of animations) {
      for (const prop of ["none", "basket", "lantern", "timber"] as const) {
        for (let step = 0; step < 3; step += 1) {
          expect(() =>
            loaded.updatePose(anim, prop, step * 0.4, 0.3),
          ).not.toThrow();
        }
      }
    }
    loaded.root.updateMatrixWorld(true);
    loaded.root.traverse((obj) => {
      expect(Number.isFinite(obj.position.x)).toBe(true);
      expect(Number.isFinite(obj.position.y)).toBe(true);
      expect(Number.isFinite(obj.position.z)).toBe(true);
      expect(Number.isFinite(obj.quaternion.x)).toBe(true);
      expect(Number.isFinite(obj.quaternion.y)).toBe(true);
      expect(Number.isFinite(obj.quaternion.z)).toBe(true);
      expect(Number.isFinite(obj.quaternion.w)).toBe(true);
    });

    expect(() => {
      loaded.dispose();
      loaded.dispose();
      second!.dispose();
    }).not.toThrow();
  });

  it("discovers authored Socket_ empties when present", async () => {
    vi.stubGlobal("window", {});
    mock.scene = makeSyntheticCritterScene(true);

    const loaded = await loadGlbCritter("hedgehog", 3, 0.68);
    expect(loaded).not.toBeNull();
    const authored = loaded!.root.getObjectByName("Socket_Hat");
    expect(loaded!.sockets.hat).toBe(authored);
    expect(loaded!.sockets.face?.name).toBe("Socket_Face");
    expect(loaded!.sockets.carry?.name).toBe("Socket_Carry");
    expect(loaded!.sockets.handR?.name).toBe("Socket_Hand_R");
    expect(loaded!.sockets.back?.name).toBe("Socket_Back");
    loaded!.dispose();
  });
});

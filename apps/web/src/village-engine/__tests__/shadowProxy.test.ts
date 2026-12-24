import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  VILLAGE_SHADOW_PROXY_LAYER,
  enableVillageShadowProxyLayer,
  markVillageShadowProxy,
} from "../shadowProxy";

describe("village shadow proxy layer", () => {
  it("enables the proxy layer on the sun shadow camera without touching the main camera", () => {
    const sun = new THREE.DirectionalLight();
    expect(sun.shadow.camera.layers.mask).toBe(1 << 0);
    enableVillageShadowProxyLayer(sun);
    const proxyLayers = new THREE.Layers();
    proxyLayers.set(VILLAGE_SHADOW_PROXY_LAYER);
    expect(sun.shadow.camera.layers.test(proxyLayers)).toBe(true);

    const mainCamera = new THREE.PerspectiveCamera();
    const proxy = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    markVillageShadowProxy(proxy);
    expect(proxy.layers.test(mainCamera.layers)).toBe(false);
    expect(proxy.layers.test(sun.shadow.camera.layers)).toBe(true);
  });
});

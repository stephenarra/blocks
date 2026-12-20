import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createWatercolorComposer } from "../postprocess";

describe("village engine watercolor postprocess", () => {
  it("creates, sizes, renders and disposes headlessly", () => {
    const renderer = {
      setRenderTarget: vi.fn(),
      render: vi.fn(),
    } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    const composer = createWatercolorComposer(renderer, scene, camera);

    expect(() => composer.setSize(320, 180, 2)).not.toThrow();
    expect(() => composer.render(0.25, 12.5)).not.toThrow();
    expect(renderer.setRenderTarget).toHaveBeenCalledTimes(2);
    expect(renderer.render).toHaveBeenCalledTimes(2);

    expect(() => composer.dispose()).not.toThrow();
    expect(() => composer.dispose()).not.toThrow();
    expect(() => composer.render(0, 0)).not.toThrow();
    expect(renderer.render).toHaveBeenCalledTimes(2);
  });
});

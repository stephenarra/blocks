import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createVillageTextures } from "../textures";

const SURFACE_KEYS = [
  "stone",
  "plaster",
  "thatch",
  "shingle",
  "meadow",
  "timber",
  "cliff",
] as const;
const ALL_KEYS = [...SURFACE_KEYS, "foliage"] as const;

describe("village engine textures", () => {
  it("creates all village textures headlessly and disposes cleanly", () => {
    const textures = createVillageTextures();

    for (const key of ALL_KEYS) {
      const texture = textures[key];
      expect(texture).toBeInstanceOf(THREE.Texture);
      expect(texture).toBeInstanceOf(THREE.DataTexture);
      expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
      const image = texture.image as { width: number; height: number };
      expect(image.width).toBe(1);
      expect(image.height).toBe(1);
    }

    for (const key of SURFACE_KEYS) {
      const texture = textures[key];
      expect(texture.wrapS).toBe(THREE.RepeatWrapping);
      expect(texture.wrapT).toBe(THREE.RepeatWrapping);
    }

    expect(textures.foliage.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(textures.foliage.wrapT).toBe(THREE.ClampToEdgeWrapping);

    const disposeSpies = ALL_KEYS.map((key) =>
      vi.spyOn(textures[key], "dispose")
    );
    expect(() => textures.dispose()).not.toThrow();
    for (const spy of disposeSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });

  it("falls back to DataTextures when a DOM exists but 2D context is null", () => {
    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => null,
      }),
    });

    try {
      const textures = createVillageTextures();
      for (const key of ALL_KEYS) {
        expect(textures[key]).toBeInstanceOf(THREE.DataTexture);
        expect(textures[key].colorSpace).toBe(THREE.SRGBColorSpace);
      }
      expect(() => textures.dispose()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

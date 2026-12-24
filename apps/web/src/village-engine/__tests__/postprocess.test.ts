import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { washUniforms } from "../paint";
import {
  VILLAGE_RIM_END,
  VILLAGE_RIM_START,
  WATERCOLOR_FRAGMENT_SHADERS,
  configureWatercolorRim,
  createWatercolorComposer,
} from "../postprocess";

describe("watercolor border fade configuration", () => {
  it("restores the live-island rim unless an explicit override is active", () => {
    expect(VILLAGE_RIM_START).toBeGreaterThan(0);
    expect(VILLAGE_RIM_END).toBeGreaterThan(VILLAGE_RIM_START);
    const previousStart = washUniforms.uRimStart.value;
    const previousEnd = washUniforms.uRimEnd.value;
    try {
      washUniforms.uRimStart.value = 0;
      washUniforms.uRimEnd.value = 0;
      configureWatercolorRim(washUniforms);
      expect(washUniforms.uRimStart.value).toBe(VILLAGE_RIM_START);
      expect(washUniforms.uRimEnd.value).toBe(VILLAGE_RIM_END);
      // Hero Studio sets 999/1000 to disable the rim; configuration preserves it.
      washUniforms.uRimStart.value = 999;
      washUniforms.uRimEnd.value = 1000;
      configureWatercolorRim(washUniforms);
      expect(washUniforms.uRimStart.value).toBe(999);
      expect(washUniforms.uRimEnd.value).toBe(1000);
    } finally {
      washUniforms.uRimStart.value = previousStart;
      washUniforms.uRimEnd.value = previousEnd;
    }
  });
});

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

    composer.setCoastBackdrop(true);
    composer.setCoastBackdrop(false);
    expect(() => composer.render(0.25, 1, "cheap")).not.toThrow();
    expect(() => composer.dispose()).not.toThrow();
    expect(() => composer.dispose()).not.toThrow();
    expect(() => composer.setCoastBackdrop(true)).not.toThrow();
    expect(() => composer.render(0, 0)).not.toThrow();
    // One additional scene + composite pass while coast toggles are active;
    // post-dispose calls stay no-ops.
    expect(renderer.render).toHaveBeenCalledTimes(4);
  });

  it("reports separate scene and post phase timings through the optional phase sink", () => {
    const renderer = {
      setRenderTarget: vi.fn(),
      render: vi.fn(),
    } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    const composer = createWatercolorComposer(renderer, scene, camera);
    const events: string[] = [];
    const phases = {
      begin: (name: string) => events.push(`begin:${name}`),
      end: (name: string) => events.push(`end:${name}`),
    };
    composer.render(0, 1, "full", phases);
    expect(events).toEqual(["begin:scene", "end:scene", "begin:post", "end:post"]);
    expect(() => composer.dispose()).not.toThrow();
  });

  it("switches between full and cheap composites without extra passes", () => {
    const renderer = {
      setRenderTarget: vi.fn(),
      render: vi.fn(),
    } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    const composer = createWatercolorComposer(renderer, scene, camera);
    composer.setSize(320, 180, 1);

    expect(() => composer.render(0.25, 1, "full")).not.toThrow();
    expect(() => composer.render(0.25, 1, "cheap")).not.toThrow();
    expect(() => composer.render(0.25, 1, "cheap")).not.toThrow();
    expect(() => composer.render(0.25, 1, "full")).not.toThrow();
    // Always one scene pass + one composite pass, never extra redraws.
    expect(renderer.render).toHaveBeenCalledTimes(8);
    expect(renderer.setRenderTarget).toHaveBeenCalledTimes(8);
    expect(() => composer.dispose()).not.toThrow();
  });

  it("keeps the cheap fallback free of the full pass's heavy loops and taps", () => {
    const full = WATERCOLOR_FRAGMENT_SHADERS.full;
    const cheap = WATERCOLOR_FRAGMENT_SHADERS.cheap;
    expect(cheap).not.toBe(full);
    expect(cheap.length).toBeLessThan(full.length);
    expect(cheap).not.toMatch(/for\s*\(/);
    expect(cheap).not.toContain("sectorWash");
    expect(cheap).not.toContain("cloudField");
    expect(cheap).not.toContain("tremorSeed");
    // Fewer static texture fetches and only a quarter of the Sobel taps.
    const countTexture = (source: string) =>
      (source.match(/texture2D\(/g) ?? []).length;
    expect(countTexture(cheap)).toBeLessThan(countTexture(full));
    // The fallback still preserves pigment grade, dip-pen ink, paper tooth,
    // sheet edge fade, silhouette pooling and vignette.
    expect(cheap).toContain("linearToSrgb");
    expect(cheap).toContain("inkColor");
    expect(cheap).toContain("paperTooth");
    expect(cheap).toContain("paperEdgeFade");
    expect(cheap).toContain("innerPool");
    expect(cheap).toContain("parchment");
  });

  it("fades sheets into the exact sRGB background paper in both composites", () => {
    for (const source of [
      WATERCOLOR_FRAGMENT_SHADERS.full,
      WATERCOLOR_FRAGMENT_SHADERS.cheap,
    ]) {
      expect(source).toContain("uniform float uCoastBackdrop;");
      expect(source).toContain("uCoastBackdrop < 0.5");
      expect(source).toContain("vec3 paperSrgb = linearToSrgb(uPaperColor);");
      expect(source).toContain("creamPaper = max(creamPaper, paperEdgeFade);");
      expect(source).toMatch(
        /=(?:\s*)mix\((?:color|centerColor), paperSrgb, paperEdgeFade\);/
      );
      expect(source).not.toContain(
        "color = mix(color, uPaperColor, paperEdgeFade);"
      );
    }
    expect(WATERCOLOR_FRAGMENT_SHADERS.full).toContain(
      "float cloudStrength = cloudRange * mix(0.34, 0.18, dusk)\n      * (1.0 - creamPaper);"
    );
  });
});

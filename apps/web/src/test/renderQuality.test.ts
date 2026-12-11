import { describe, expect, it } from "vitest";
import {
  qualityOverrideFromSearch,
  resolveRenderQuality,
} from "@/components/editor/renderQuality";

describe("resolveRenderQuality", () => {
  it("starts a 2x display at full sharpness and a 2048 shadow map", () => {
    expect(resolveRenderQuality(2, null, 1)).toEqual({
      adaptive: true,
      factor: 1,
      dpr: 2,
      shadowSize: 2048,
      bloom: true,
      contactAo: true,
    });
  });

  it("eases pixel ratio before it drops the shadow map", () => {
    expect(resolveRenderQuality(2, null, 0.8)).toMatchObject({
      dpr: 1.9,
      shadowSize: 2048,
      bloom: true,
      contactAo: true,
    });
    expect(resolveRenderQuality(2, null, 0.7)).toMatchObject({
      bloom: true,
      contactAo: false,
    });
    expect(resolveRenderQuality(2, null, 0.4)).toMatchObject({
      dpr: 1.65,
      shadowSize: 1024,
      bloom: false,
      contactAo: false,
    });
    expect(resolveRenderQuality(2, null, 0)).toMatchObject({
      dpr: 1.4,
      shadowSize: 1024,
      bloom: false,
      contactAo: false,
    });
  });

  it("caps a 3x phone at 2x and still scales that cap down", () => {
    expect(resolveRenderQuality(3, null, 1).dpr).toBe(2);
    expect(resolveRenderQuality(3, null, 0).dpr).toBe(1.4);
  });

  it("lets full and low lock the factor", () => {
    expect(resolveRenderQuality(2, "full", 0)).toMatchObject({
      adaptive: false,
      factor: 1,
      dpr: 2,
      shadowSize: 2048,
      bloom: true,
      contactAo: true,
    });
    expect(resolveRenderQuality(2, "low", 1)).toMatchObject({
      adaptive: false,
      factor: 0,
      dpr: 1.4,
      shadowSize: 1024,
      bloom: false,
      contactAo: false,
    });
  });
});

describe("qualityOverrideFromSearch", () => {
  it("treats a missing or adaptive param as live quality", () => {
    expect(qualityOverrideFromSearch("")).toBeNull();
    expect(qualityOverrideFromSearch("?perfQuality=adaptive")).toBeNull();
    expect(qualityOverrideFromSearch("?perfQuality=full")).toBe("full");
    expect(qualityOverrideFromSearch("?perf=1&perfQuality=low")).toBe("low");
  });
});

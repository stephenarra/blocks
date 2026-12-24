import { describe, expect, it } from "vitest";

import {
  FRAGMENT_PRELUDE,
  WASH_GRADE,
  createWashMaterial,
  washUniforms,
} from "../paint";

describe("village wash rock strokes", () => {
  it("paints natural rock as mottled pebbles and limestone beds, and keeps masonry on stone", () => {
    expect(FRAGMENT_PRELUDE).toContain("washPaintRock");
    expect(FRAGMENT_PRELUDE).toContain("Pebble mottling");
    expect(FRAGMENT_PRELUDE).toContain("mineralCrack");
    expect(FRAGMENT_PRELUDE).toContain("Wet-edge pooling");
    expect(FRAGMENT_PRELUDE).toContain("waterline");
    expect(FRAGMENT_PRELUDE).toContain("limestone beds stay");
    expect(WASH_GRADE).toContain("Broken rock: painted strokes follow the form");
    expect(WASH_GRADE).toContain("Limestone beds");
    expect(WASH_GRADE).toContain("Cliff walls keep");
    expect(WASH_GRADE).toContain("diagonal dip-pen hatch reads as wood grain");
    expect(WASH_GRADE).not.toContain(
      "washColor = washPaintRock(washColor, washInk, cliffMask, uWashStrokeScale);"
    );
    expect(WASH_GRADE).toContain(
      "washColor = washPaintRock(washColor, washInk, 1.0, uWashStrokeScale);"
    );
    expect(WASH_GRADE).toContain("Stone: irregular hand-inked masonry courses");

    const rock = createWashMaterial("#cbc3b4", washUniforms, {
      surfaceStyle: "rock",
    });
    const stone = createWashMaterial("#efe6d3", washUniforms, {
      surfaceStyle: "stone",
    });
    expect(rock.customProgramCacheKey()).toBe("village-pen-wash-v24");
    expect(stone.customProgramCacheKey()).toBe("village-pen-wash-v24");
    expect(FRAGMENT_PRELUDE).toContain("Brush dabs stay locked to the resting surface");
    expect(WASH_GRADE).toContain("Contact shade is a cool pigment, not black");
    expect(WASH_GRADE).toContain("Water throws a little teal back onto undersides");
    rock.dispose();
    stone.dispose();
  });
});

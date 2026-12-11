import { describe, expect, it } from "vitest";
import { planMaterialBatch } from "@/components/editor/batchPlan";

describe("planMaterialBatch", () => {
  it("does not batch a scene made of one shape", () => {
    const plan = planMaterialBatch([
      {
        key: "0,0,0",
        parts: [
          { kind: "cube", material: "matte" },
          { kind: "cube", material: "matte" },
        ],
      },
    ]);

    expect(plan.chunkKey).toBeNull();
    expect(plan.prototypeSaves).toBe(0);
    expect(plan.shapeSplitDraws).toBe(0);
    expect(plan.shapeDraws).toBe(1);
  });

  it("targets the chunk where shared-material shapes create the most draws", () => {
    const plan = planMaterialBatch([
      {
        key: "quiet",
        parts: [
          { kind: "cube", material: "matte" },
          { kind: "sphere", material: "matte" },
        ],
      },
      {
        key: "busy",
        parts: [
          { kind: "cube", material: "matte" },
          { kind: "sphere", material: "matte" },
          { kind: "wedge", material: "matte" },
          { kind: "arch", material: "matte" },
        ],
      },
    ]);

    expect(plan.chunkKey).toBe("busy");
    expect(plan.prototypeSaves).toBe(3);
    expect(plan.shapeDraws).toBe(6);
    expect(plan.materialDraws).toBe(2);
    expect(plan.shapeSplitDraws).toBe(4);
  });

  it("ignores rigged parts and shapes that do not share a material", () => {
    const plan = planMaterialBatch([
      {
        key: "a",
        parts: [
          { kind: "cube", material: "matte" },
          { kind: "sphere", material: "glossy" },
          { kind: "patrol_bot", material: "matte" },
        ],
      },
    ]);

    expect(plan.shapeDraws).toBe(2);
    expect(plan.shapeSplitDraws).toBe(0);
    expect(plan.chunkKey).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { createFace } from "../components/village/critters/critterFace";
import { resolveCritterTraits } from "../components/village/critters/critterTraits";

const pose = (time: number) => ({
  time,
  moving: false,
  activity: "idle" as const,
  slope: 0,
  distance: 0,
  dusk: false,
});

describe("Facial acting", () => {
  it.each(["otter", "badger", "hedgehog", "rabbit"] as const)(
    "gives %s repeatable, independent expressions",
    (species) => {
      const role = species === "otter" ? "fisher" : "courier";
      const traits = resolveCritterTraits(species, 41, "curious", role);
      const face = createFace(traits, role);
      const neighbor = createFace(traits, role);
      const frames = Array.from({ length: 600 }, (_, i) =>
        face.update(pose(i / 100)).clone()
      );
      expect(Math.max(...frames.map((f) => f.z))).toBe(1);
      expect(Math.max(...frames.map((f) => f.w))).toBeGreaterThan(1);
      expect(frames.filter((f) => f.z > 0.9).length).toBeLessThan(30);
      expect(face.update(pose(1.5))).toEqual(frames[150]);
      expect(neighbor.uniforms.uExpression.value.toArray()).toEqual([
        0, 0, 0, 0,
      ]);
      if (species === "otter")
        expect(frames.slice(275, 455).every((f) => !f.z)).toBe(true);
    }
  );

  it("looks toward the sound before the rabbit turns", () => {
    const traits = resolveCritterTraits("rabbit", 41, "curious", "courier");
    const face = createFace({ ...traits, phaseOffset: 0 }, "courier");
    expect(face.update(pose(1)).x).toBeGreaterThan(0.1);
  });
});

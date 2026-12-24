import { describe, expect, it } from "vitest";
import {
  createRuntimeBlockageTracker,
  observeRuntimeAdaptability,
} from "../runtime";

describe("runtime adaptability observer", () => {
  it("createRuntimeBlockageTracker returns an empty tracker", () => {
    const tracker = createRuntimeBlockageTracker();
    expect(tracker).toEqual({ records: {} });
  });

  it("produces a non-null Almanac summary for a detour_path plan", () => {
    const result = observeRuntimeAdaptability({
      fromId: "cottage-1",
      toId: "store-1",
      directCost: 10,
      detourCost: 14,
      count: 4,
      blockers: [{ id: "crate-1", kind: "structure", playerTouched: false }],
    });

    expect(result.plan.kind).toBe("detour_path");
    expect(result.almanacSummary).not.toBeNull();
    expect(result.almanacSummary).toContain("detour path");
    expect(result.almanacSummary).toContain("cottage-1->store-1");
  });

  it("produces a clear_blocker plan and non-null summary for unprotected blockers", () => {
    const result = observeRuntimeAdaptability({
      fromId: "cottage-1",
      toId: "dock-1",
      directCost: 10,
      detourCost: null,
      count: 5,
      blockers: [
        {
          id: "shed-1",
          kind: "structure",
          playerTouched: false,
          buildCostMaterials: 6,
        },
      ],
    });

    expect(result.plan.kind).toBe("clear_blocker");
    if (result.plan.kind === "clear_blocker") {
      expect(result.plan.blockerId).toBe("shed-1");
    }
    expect(result.almanacSummary).not.toBeNull();
    expect(result.almanacSummary).toContain("Cleared");
    expect(result.almanacSummary).toContain("shed-1");
  });

  it("respects playerTouched === true and never clears protected blockers", () => {
    const allProtected = observeRuntimeAdaptability({
      fromId: "cottage-1",
      toId: "dock-1",
      directCost: 10,
      detourCost: null,
      count: 5,
      blockers: [
        {
          id: "home-1",
          kind: "structure",
          playerTouched: true,
          buildCostMaterials: 6,
        },
      ],
    });

    expect(allProtected.plan.kind).toBe("none");
    expect(allProtected.almanacSummary).toBeNull();

    const mixed = observeRuntimeAdaptability({
      fromId: "cottage-1",
      toId: "dock-1",
      directCost: 10,
      detourCost: null,
      count: 5,
      blockers: [
        {
          id: "home-1",
          kind: "structure",
          playerTouched: true,
        },
        {
          id: "crate-2",
          kind: "structure",
          playerTouched: false,
        },
      ],
    });

    expect(mixed.plan.kind).toBe("clear_blocker");
    if (mixed.plan.kind === "clear_blocker") {
      expect(mixed.plan.blockerId).toBe("crate-2");
    }
    expect(mixed.almanacSummary).toContain("crate-2");
    expect(mixed.almanacSummary).not.toContain("home-1");
  });

  it("returns almanacSummary: null when plan kind is none", () => {
    const result = observeRuntimeAdaptability({
      fromId: "cottage-1",
      toId: "store-1",
      directCost: 10,
      detourCost: 12,
      count: 1,
      blockers: [{ id: "crate-1", kind: "structure" }],
    });

    expect(result.plan.kind).toBe("none");
    expect(result.almanacSummary).toBeNull();
  });
});

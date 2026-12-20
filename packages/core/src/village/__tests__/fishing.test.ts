import { describe, expect, it } from "vitest";
import {
  createFoundingVillage,
  createStarterVillage,
  getBuildingCritters,
  getBuildingSellRefund,
  planCottageFishingBanks,
} from "../../index";

describe("cottage fishers", () => {
  it("ties each fisher to a waterside cottage", () => {
    const world = createStarterVillage("willow_bend");
    const banks = planCottageFishingBanks(world);
    expect(banks).toHaveLength(1);
    const cottage = world.buildings[banks[0]!.buildingId]!;
    expect(cottage.kind).toBe("cottage");
    const critters = getBuildingCritters(world, cottage);
    expect(critters.some((entry) => entry.roleLabel === "Fisher")).toBe(true);
    expect(
      critters.find((entry) => entry.roleLabel === "Fisher")?.id
    ).toBe(`fisher:${cottage.id}`);
  });

  it("does not invent fishers without a cottage", () => {
    const world = createFoundingVillage();
    expect(planCottageFishingBanks(world)).toHaveLength(0);
    for (const building of Object.values(world.buildings)) {
      expect(
        getBuildingCritters(world, building).some(
          (entry) => entry.roleLabel === "Fisher"
        )
      ).toBe(false);
    }
  });

  it("adds a fisher when a cottage is placed beside a quiet bank", () => {
    const world = createFoundingVillage();
    const cottage = {
      id: "bank_cottage",
      gx: 7,
      gz: 3,
      kind: "cottage" as const,
      color: "terracotta" as const,
      floors: 1 as const,
      roofStyle: "gable" as const,
      rotation: 0 as const,
    };
    const next = {
      ...world,
      buildings: { ...world.buildings, bank_cottage: cottage },
    };
    const banks = planCottageFishingBanks(next);
    expect(banks.map((bank) => bank.buildingId)).toEqual(["bank_cottage"]);
    expect(
      getBuildingCritters(next, cottage).some(
        (entry) => entry.id === "fisher:bank_cottage" && entry.roleLabel === "Fisher"
      )
    ).toBe(true);
  });
});

describe("selling buildings", () => {
  it("refuses the Town Hall and refunds half of the building's investment", () => {
    expect(getBuildingSellRefund({ kind: "town_center", floors: 1 })).toBe(0);
    expect(getBuildingSellRefund({ kind: "cottage", floors: 1 })).toBe(2);
    expect(getBuildingSellRefund({ kind: "cottage", floors: 2 })).toBe(4);
    expect(getBuildingSellRefund({ kind: "market", floors: 1 })).toBe(2);
    expect(getBuildingSellRefund({ kind: "mill", floors: 1 })).toBe(3);
    expect(getBuildingSellRefund({ kind: "tower", floors: 1 })).toBe(3);
  });
});

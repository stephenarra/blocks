import { describe, expect, it } from "vitest";
import { createWorldSim, type WorldSimBuildingKind } from "@blocks/core";

import {
  SIM_BUILDING_RENDER_KIND,
  SIM_BUILDING_SKETCH_STRENGTH,
  SIM_SPECIAL_STRUCTURE_KINDS,
  deriveDefaultBuildingWear,
  deriveSimTileWear,
  isSimSpecialStructure,
  simBuildingRenderKind,
  tileLifecycleState,
} from "../simBuildingState";

const tileView = (
  overrides: Partial<Parameters<typeof tileLifecycleState>[0]> = {}
) => ({
  building: "cottage" as const,
  strength: 0.8,
  burningUntilElapsed: 0,
  ...overrides,
});

describe("sim building lifecycle mapping", () => {
  it("maps active, sketchy, ruined and raided tiles to visual states", () => {
    expect(tileLifecycleState(tileView(), 0)).toBe("complete");
    expect(
      tileLifecycleState(
        tileView({ strength: SIM_BUILDING_SKETCH_STRENGTH - 0.01 }),
        0
      )
    ).toBe("building");
    expect(
      tileLifecycleState(
        tileView({ building: "depot", strength: 0.46 }),
        0
      )
    ).toBe("complete");
    expect(
      tileLifecycleState(tileView({ building: "ruin" }), 10)
    ).toBe("ruined");
    expect(
      tileLifecycleState(
        tileView({ building: "ruin", burningUntilElapsed: 12 }),
        10
      )
    ).toBe("burning");
    expect(
      tileLifecycleState(
        tileView({ building: "ruin", burningUntilElapsed: 10 }),
        10
      )
    ).toBe("ruined");
  });
});

describe("sim building kind mapping", () => {
  it("maps special WorldSim structures onto existing render building kinds", () => {
    const expected = {
      notice_board: "cottage",
      town_hall: "chapel",
      market: "market",
      wall: "tower",
      gate: "bridge",
    } as const;

    const allowedRenderKinds = new Set([
      "cottage",
      "bakery",
      "inn",
      "lighthouse",
      "chapel",
      "tower",
      "windmill",
      "market",
      "bridge",
      "dock",
    ]);

    for (const kind of SIM_SPECIAL_STRUCTURE_KINDS) {
      expect(isSimSpecialStructure(kind)).toBe(true);
      expect(simBuildingRenderKind(kind)).toBe(expected[kind]);
      expect(SIM_BUILDING_RENDER_KIND[kind]).toBe(expected[kind]);
      expect(allowedRenderKinds.has(simBuildingRenderKind(kind)!)).toBe(true);
    }

    expect(simBuildingRenderKind("cottage")).toBe("cottage");
    expect(simBuildingRenderKind("depot")).not.toBeNull();
    expect(simBuildingRenderKind("ruin")).toBeNull();
    expect(simBuildingRenderKind(null)).toBeNull();
    expect(isSimSpecialStructure("cottage")).toBe(false);
    expect(isSimSpecialStructure("ruin")).toBe(false);
    expect(isSimSpecialStructure(null)).toBe(false);
  });

  it("covers every WorldSim building kind without dropping any active structure", () => {
    const kinds: WorldSimBuildingKind[] = [
      "cottage",
      "depot",
      "notice_board",
      "town_hall",
      "market",
      "wall",
      "gate",
      "ruin",
    ];
    for (const kind of kinds) {
      expect(SIM_BUILDING_RENDER_KIND).toHaveProperty(kind);
      if (kind === "ruin") {
        expect(simBuildingRenderKind(kind)).toBeNull();
      } else {
        expect(simBuildingRenderKind(kind)).not.toBeNull();
        expect(tileLifecycleState(tileView({ building: kind }), 0)).toBe(
          "complete"
        );
        expect(
          tileLifecycleState(
            tileView({
              building: kind,
              strength: SIM_BUILDING_SKETCH_STRENGTH - 0.01,
            }),
            0
          )
        ).toBe("building");
      }
    }
  });
});

describe("sim-driven building wear", () => {
  it("is deterministic per tile and reacts to road wear, fog, season and scorch", () => {
    const sim = createWorldSim({ seed: 42 });
    const index = 5 * sim.width + 4;
    const tile = sim.tiles[index]!;
    tile.roadWear = 0.1;
    tile.fogDepth = 0.2;
    tile.scorch = 0;

    sim.season = "bloom";
    const bloomA = deriveSimTileWear(sim, index, "complete");
    const bloomB = deriveSimTileWear(sim, index, "complete");
    expect(bloomA).toEqual(bloomB);

    sim.season = "high_water";
    const highWater = deriveSimTileWear(sim, index, "complete");
    sim.season = "winter";
    const winter = deriveSimTileWear(sim, index, "complete");
    expect(highWater.overgrowth!).toBeGreaterThan(winter.overgrowth!);
    expect(winter.overgrowth!).toBeLessThan(highWater.overgrowth!);

    // Soaked foggy ruin grows mossier and older than a dry complete cottage.
    sim.season = "high_water";
    const complete = deriveSimTileWear(sim, index, "complete");
    tile.fogDepth = 0.85;
    const foggyRuin = deriveSimTileWear(sim, index, "ruined");
    expect(foggyRuin.age!).toBeGreaterThan(complete.age!);
    expect(foggyRuin.overgrowth!).toBeGreaterThan(complete.overgrowth!);

    // Neighbor road wear drives age; scorch leaves soot.
    tile.roadWear = 0;
    tile.fogDepth = 0;
    const quiet = deriveSimTileWear(sim, index, "complete");
    tile.scorch = 0.8;
    const burned = deriveSimTileWear(sim, index, "ruined");
    expect(burned.scorch!).toBeGreaterThan(quiet.scorch!);
    expect(burned.scorch!).toBeGreaterThan(0.6);
  });

  it("gives unbound buildings stable seasonal wear without island-wide drift", () => {
    const a = deriveDefaultBuildingWear(7, 3, 5, "bloom", 0.2);
    const b = deriveDefaultBuildingWear(7, 3, 5, "bloom", 0.2);
    expect(a).toEqual(b);
    const highWater = deriveDefaultBuildingWear(7, 3, 5, "high_water", 0.2);
    const winter = deriveDefaultBuildingWear(7, 3, 5, "winter", 0.2);
    expect(highWater.overgrowth!).toBeGreaterThan(winter.overgrowth!);
    // Neighboring cells use independent hashes rather than a shared sequence.
    const neighbor = deriveDefaultBuildingWear(7, 4, 5, "bloom", 0.2);
    expect(neighbor).not.toEqual(a);
  });
});

import { describe, expect, it } from "vitest";
import {
  SPECIES_TERRITORY_PROFILES,
  applyPlayerIntervention,
  computeSpeciesComplementarity,
  createTerritorySim,
  stepTerritorySim,
  type TerritorySimState,
} from "../territory";

const tileAt = (state: TerritorySimState, x: number, y: number) =>
  state.tiles[y * state.width + x]!;

describe("territory simulation", () => {
  it("initializes deterministically on opposite sides of a 12x8 grid", () => {
    const a = createTerritorySim({ seed: 42 });
    const b = createTerritorySim({ seed: 42 });

    expect(a).toEqual(b);
    expect(a.width).toBe(12);
    expect(a.height).toBe(8);
    expect(a.tiles).toHaveLength(96);
    expect(a.westSpecies).toBe("otter");
    expect(a.eastSpecies).toBe("badger");
    expect(a.tick).toBe(0);
    expect(a.winner).toBeNull();
    expect(a.phase).toBe("expanding");
    expect(a.westTileCount).toBeGreaterThan(0);
    expect(a.eastTileCount).toBeGreaterThan(0);

    // West starts on the left edge, east on the right edge.
    expect(tileAt(a, 0, 4).owner).toBe("west");
    expect(tileAt(a, 11, 4).owner).toBe("east");
    expect(tileAt(a, 5, 4).owner).toBeNull();

    // Starter territory is colored watercolor with low fog.
    expect(tileAt(a, 0, 4).strength).toBeGreaterThanOrEqual(0.45);
    expect(tileAt(a, 0, 4).fogDepth).toBeLessThan(0.2);
    // Uncolored center sits in deep fog.
    expect(tileAt(a, 5, 4).fogDepth).toBeGreaterThan(0.4);

    // Center has richer resources than the far corners.
    const richCenter = a.tiles.filter(
      (tile) =>
        Math.abs(tile.x - 5.5) <= 2 &&
        Math.abs(tile.y - 3.5) <= 1.5 &&
        tile.resource !== "none"
    );
    expect(richCenter.length).toBeGreaterThan(0);
  });

  it("steps deterministically and matches step-by-step execution", () => {
    const initial = createTerritorySim({ seed: 99 });
    const bulk = stepTerritorySim(initial, 7);
    let stepped = initial;
    for (let i = 0; i < 7; i += 1) stepped = stepTerritorySim(stepped);

    expect(stepped).toEqual(bulk);
    expect(bulk.tick).toBe(7);
    // Pure functions do not mutate the original state.
    expect(initial.tick).toBe(0);
    expect(tileAt(initial, 5, 4).owner).toBeNull();
  });

  it("expands from opposite sides, meets in the center, builds tension, and resolves", () => {
    const initial = createTerritorySim({ seed: 7 });
    let state = initial;
    let metTick = -1;
    for (let i = 0; i < 120; i += 1) {
      state = stepTerritorySim(state);
      if (metTick < 0 && state.tension > 0) metTick = state.tick;
    }

    expect(metTick).toBeGreaterThan(0);
    expect(state.westTileCount + state.eastTileCount).toBeGreaterThan(
      initial.westTileCount + initial.eastTileCount
    );
    // Both factions reach into the middle columns.
    expect(state.tiles.some((tile) => tile.owner === "west" && tile.x >= 4)).toBe(
      true
    );
    expect(state.tiles.some((tile) => tile.owner === "east" && tile.x <= 7)).toBe(
      true
    );
    expect(state.tension).toBeGreaterThan(0);
    expect(state.tension).toBeLessThanOrEqual(1);
    expect(state.frontierTileIndices.length).toBeGreaterThan(0);
    expect(state.westResources).toBeGreaterThan(0);
    expect(state.eastResources).toBeGreaterThan(0);
    expect(state.winner).not.toBeNull();
    expect(
      ["dominant_west", "dominant_east", "truce"].includes(state.phase)
    ).toBe(true);
  });

  it("erases a sketched tile left in fog for 4 ticks, while a lantern protects it", () => {
    const base = createTerritorySim({ seed: 11 });
    const exposed = base.tiles.map((tile) => ({ ...tile }));
    const targetIndex = 4 * base.width + 5;
    Object.assign(exposed[targetIndex]!, {
      owner: "west",
      strength: 0.3,
      fogDepth: 0.85,
      fogExposureTicks: 0,
      erasedRecently: false,
      playerInfluence: "none",
    });
    const exposedState: TerritorySimState = {
      ...base,
      tiles: exposed,
      tension: 0,
      winner: null,
      phase: "expanding",
    };

    // After only 3 ticks it is still a sketch (though in deep fog).
    const afterThree = stepTerritorySim(exposedState, 3);
    expect(afterThree.tiles[targetIndex]!.owner).toBe("west");
    expect(afterThree.erasedCount).toBe(0);
    expect(afterThree.tiles[targetIndex]!.fogExposureTicks).toBe(3);

    // On the 4th tick the fog erases the neglected drawing to blank paper.
    const afterFour = stepTerritorySim(exposedState, 4);
    const erasedTile = afterFour.tiles[targetIndex]!;
    expect(erasedTile.owner).toBeNull();
    expect(erasedTile.strength).toBe(0);
    expect(erasedTile.fogExposureTicks).toBe(0);
    expect(erasedTile.erasedRecently).toBe(true);
    expect(afterFour.erasedCount).toBeGreaterThan(0);

    // A lantern nearby clears fog and keeps a sketch safe indefinitely.
    const lanternState = applyPlayerIntervention(
      exposedState,
      5,
      4,
      "lantern"
    );
    expect(lanternState.tiles[targetIndex]!.fogDepth).toBeLessThanOrEqual(0.4);
    const protectedState = stepTerritorySim(lanternState, 10);
    const protectedTile = protectedState.tiles[targetIndex]!;
    expect(protectedTile.owner).toBe("west");
    expect(protectedTile.erasedRecently).toBe(false);
    expect(protectedTile.fogExposureTicks).toBe(0);
    expect(protectedTile.strength).toBeGreaterThan(0);
  });

  it("lets a wall block a flank and a garden calm tension toward truce", () => {
    // Wall off the entire middle column: neither faction should cross it.
    let walled = createTerritorySim({ seed: 3 });
    for (let y = 0; y < walled.height; y += 1) {
      walled = applyPlayerIntervention(walled, 6, y, "wall");
    }
    walled = stepTerritorySim(walled, 30);
    for (const tile of walled.tiles.filter((t) => t.x === 6)) {
      expect(tile.owner).toBeNull();
      expect(tile.playerInfluence).toBe("wall");
    }
    expect(
      walled.tiles.some((tile) => tile.owner === "west" && tile.x > 6)
    ).toBe(false);
    expect(
      walled.tiles.some((tile) => tile.owner === "east" && tile.x < 6)
    ).toBe(false);

    // Garden intervention drains tension and resolves into a truce.
    let contested = createTerritorySim({ seed: 21 });
    contested = stepTerritorySim(contested, 18);
    expect(contested.tension).toBeGreaterThan(0);
    const beforeGarden = contested.tension;
    let gardened = applyPlayerIntervention(contested, 5, 4, "garden");
    expect(gardened.tension).toBeLessThan(beforeGarden);
    gardened = stepTerritorySim(gardened, 12);
    expect(gardened.tension).toBeLessThan(beforeGarden);
    expect(gardened.phase).toBe("truce");
    expect(gardened.winner).toBe("truce");
  });

  it("accumulates resources from owned tiles then depletes them into scarcity", () => {
    let state = createTerritorySim({ seed: 7 });
    const initial = state;
    let peakTotal = state.westResources + state.eastResources;
    for (let i = 0; i < 25; i += 1) {
      state = stepTerritorySim(state);
      peakTotal = Math.max(
        peakTotal,
        state.westResources + state.eastResources
      );
    }
    const mid = state;
    const late = stepTerritorySim(state, 15);

    expect(peakTotal).toBeGreaterThan(
      initial.westResources + initial.eastResources
    );
    expect(late.westTileCount + late.eastTileCount).toBeGreaterThan(
      initial.westTileCount + initial.eastTileCount
    );
    expect(late.westResources + late.eastResources).toBeLessThan(peakTotal);
    expect(late.tension).toBeGreaterThan(mid.tension * 0.5);
    expect(late.tension).toBeGreaterThan(0);
  });

  it("starves connected water downstream of a closed sluice", () => {
    const base = createTerritorySim({ seed: 1 });
    const waterIndex = base.tiles.findIndex(
      (tile) => tile.resource === "water" && tile.x >= 5 && tile.x <= 6
    );
    expect(waterIndex).toBeGreaterThanOrEqual(0);
    const waterTile = base.tiles[waterIndex]!;
    const sluiced = applyPlayerIntervention(
      base,
      waterTile.x,
      waterTile.y,
      "sluice_closed"
    );
    const baseLate = stepTerritorySim(base, 25);
    const sluicedLate = stepTerritorySim(sluiced, 25);

    expect(sluicedLate.tiles[waterIndex]!.playerInfluence).toBe(
      "sluice_closed"
    );
    expect(sluicedLate.tiles[waterIndex]!.strength).toBeLessThanOrEqual(
      baseLate.tiles[waterIndex]!.strength
    );
    expect(sluicedLate.westResources + sluicedLate.eastResources).toBeLessThanOrEqual(
      baseLate.westResources + baseLate.eastResources
    );
  });

  it("defines asymmetric species profiles and derives order-independent trait complementarity", () => {
    expect(Object.keys(SPECIES_TERRITORY_PROFILES).sort()).toEqual([
      "badger",
      "fox",
      "hedgehog",
      "otter",
      "rabbit",
    ]);
    const profiles = SPECIES_TERRITORY_PROFILES;
    const rabbit = profiles.rabbit;
    const badger = profiles.badger;
    expect(rabbit.expansionRate).toBeGreaterThan(badger.expansionRate);
    expect(badger.holdStrength).toBeGreaterThan(rabbit.holdStrength);
    expect(profiles.hedgehog.fogResilience).toBeGreaterThan(
      profiles.otter.fogResilience
    );

    // Complementary specializations score higher than identical or same-niche traits.
    const otterHedgehog = computeSpeciesComplementarity(
      profiles.otter,
      profiles.hedgehog
    );
    const rabbitBadger = computeSpeciesComplementarity(
      profiles.rabbit,
      profiles.badger
    );
    const identical = computeSpeciesComplementarity(
      profiles.otter,
      profiles.otter
    );
    const sameNiche = computeSpeciesComplementarity(
      profiles.rabbit,
      profiles.hedgehog
    );
    expect(otterHedgehog).toBeGreaterThan(sameNiche);
    expect(otterHedgehog).toBeGreaterThan(identical);
    expect(rabbitBadger).toBeGreaterThan(sameNiche);
    expect(rabbitBadger).toBeGreaterThan(identical);
    expect(identical).toBe(0);
    expect(otterHedgehog).toBeLessThanOrEqual(1);
    expect(rabbitBadger).toBeLessThanOrEqual(1);

    // Symmetric in argument order.
    expect(
      computeSpeciesComplementarity(profiles.hedgehog, profiles.otter)
    ).toBe(otterHedgehog);

    // Creation seeds the derived complementarity from the two profiles.
    const sim = createTerritorySim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "hedgehog",
    });
    expect(sim.complementarity).toBe(otterHedgehog);
  });

  it("lets rabbits expand faster early while badgers hold contested tiles more firmly", () => {
    const initial = createTerritorySim({
      seed: 42,
      westSpecies: "rabbit",
      eastSpecies: "badger",
    });
    const early = stepTerritorySim(initial, 4);
    expect(early.westTileCount - initial.westTileCount).toBeGreaterThan(
      early.eastTileCount - initial.eastTileCount
    );

    const held = stepTerritorySim(
      createTerritorySim({
        seed: 42,
        westSpecies: "rabbit",
        eastSpecies: "badger",
      }),
      20
    );
    const touchesEnemy = (tile: TerritorySimState["tiles"][number]): boolean => {
      if (tile.owner === null) return false;
      const offsets: readonly [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      return offsets.some(([dx, dy]) => {
        const nx = tile.x + dx;
        const ny = tile.y + dy;
        if (nx < 0 || ny < 0 || nx >= held.width || ny >= held.height) {
          return false;
        }
        const neighbor = held.tiles[ny * held.width + nx]!;
        return neighbor.owner !== null && neighbor.owner !== tile.owner;
      });
    };
    const contested = held.tiles.filter(touchesEnemy);
    const averageContestedStrength = (
      faction: "west" | "east"
    ): number => {
      const strengths = contested
        .filter((tile) => tile.owner === faction)
        .map((tile) => tile.strength);
      return strengths.reduce((sum, value) => sum + value, 0) / strengths.length;
    };

    expect(contested.some((tile) => tile.owner === "west")).toBe(true);
    expect(contested.some((tile) => tile.owner === "east")).toBe(true);
    expect(averageContestedStrength("east")).toBeGreaterThan(
      averageContestedStrength("west")
    );
  });

  it("lets complementary species naturally calm tension and reach truce sooner than identical species", () => {
    const run = (westSpecies: "otter", eastSpecies: "hedgehog" | "otter") => {
      let state = createTerritorySim({
        seed: 21,
        westSpecies,
        eastSpecies,
      });
      state = stepTerritorySim(state, 18);
      const met = state;
      const beforeGarden = state.tension;
      let current = applyPlayerIntervention(state, 5, 4, "garden");
      let truceTick = -1;
      for (let i = 0; i < 30; i += 1) {
        current = stepTerritorySim(current);
        if (current.winner === "truce") {
          truceTick = current.tick;
          break;
        }
      }
      return { met, beforeGarden, truceTick, current };
    };

    const complementary = run("otter", "hedgehog");
    const identical = run("otter", "otter");

    expect(complementary.met.complementarity).toBe(
      computeSpeciesComplementarity(
        SPECIES_TERRITORY_PROFILES.otter,
        SPECIES_TERRITORY_PROFILES.hedgehog
      )
    );
    expect(identical.met.complementarity).toBe(0);
    expect(complementary.met.complementarity).toBeGreaterThan(
      identical.met.complementarity
    );
    expect(complementary.beforeGarden).toBeLessThan(identical.beforeGarden);
    expect(complementary.current.phase).toBe("truce");
    expect(identical.current.phase).toBe("truce");
    expect(complementary.truceTick).toBeGreaterThan(-1);
    expect(identical.truceTick).toBeGreaterThan(-1);
    expect(complementary.truceTick).toBeLessThan(identical.truceTick);
  });
});

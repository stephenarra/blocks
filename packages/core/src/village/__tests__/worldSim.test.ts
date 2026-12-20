import { describe, expect, it } from "vitest";
import {
  SPECIES_TERRITORY_PROFILES,
  computeSpeciesComplementarity,
} from "../territory";
import {
  WORLD_SIM_MAX_BELIEFS,
  createWorldSim,
  getRoadSpeedMultiplier,
  stepWorldSim,
  type AgentTileBelief,
  type WorldSimState,
} from "../worldSim";

const tileAt = (state: WorldSimState, x: number, y: number) =>
  state.tiles[y * state.width + x]!;

const isolateAgents = (state: WorldSimState): void => {
  for (const agent of state.agents) {
    agent.energy = 0.1;
    agent.intent = "rest";
    agent.targetX = Math.round(agent.x);
    agent.targetY = Math.round(agent.y);
  }
};

const beliefFor = (
  tileIndex: number,
  overrides: Partial<AgentTileBelief> = {}
): AgentTileBelief => ({
  tileIndex,
  seenAtTick: 0,
  perceivedResource: "timber",
  perceivedAmount: 1,
  perceivedBlocked: false,
  perceivedOwner: null,
  perceivedFog: 0,
  learnedValue: 0.5,
  ...overrides,
});

describe("agent-based world simulator kernel", () => {
  it("initializes and steps deterministically on opposite banks", () => {
    const a = createWorldSim({ seed: 42 });
    const b = createWorldSim({ seed: 42 });

    expect(a).toEqual(b);
    expect(a.width).toBe(12);
    expect(a.height).toBe(8);
    expect(a.tiles).toHaveLength(96);
    expect(a.westSpecies).toBe("otter");
    expect(a.eastSpecies).toBe("badger");
    expect(a.tick).toBe(0);
    expect(a.elapsedSeconds).toBe(0);
    expect(a.winner).toBeNull();
    expect(a.phase).toBe("expanding");
    expect(a.gossipExchanges).toBe(0);
    expect(a.complementarity).toBeCloseTo(
      computeSpeciesComplementarity(
        SPECIES_TERRITORY_PROFILES.otter,
        SPECIES_TERRITORY_PROFILES.badger
      )
    );

    // Opposite-side agents exist for both factions.
    expect(a.agents.some((agent) => agent.faction === "west")).toBe(true);
    expect(a.agents.some((agent) => agent.faction === "east")).toBe(true);
    for (const agent of a.agents) {
      expect(agent.x === 0 || agent.x === 11).toBe(true);
      expect(agent.species).toBe(
        agent.faction === "west" ? a.westSpecies : a.eastSpecies
      );
    }

    const steppedA = stepWorldSim(a, 1);
    const steppedB = stepWorldSim(b, 1);
    expect(steppedA).toEqual(steppedB);
    expect(steppedA.tick).toBe(1);
    expect(steppedA.elapsedSeconds).toBe(1);
    // Pure functions do not mutate the input state.
    expect(a.tick).toBe(0);
    expect(a.elapsedSeconds).toBe(0);
  });

  it("gives agents bounded local perception only, never the whole map", () => {
    const state = createWorldSim({ seed: 7 });
    for (const agent of state.agents) {
      const entries = Object.values(agent.beliefs);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.length).toBeLessThanOrEqual(WORLD_SIM_MAX_BELIEFS);
      expect(entries.length).toBeLessThan(state.tiles.length);
      const farSideX = agent.faction === "west" ? state.width - 1 : 0;
      for (const belief of entries) {
        const x = belief.tileIndex % state.width;
        const y = Math.floor(belief.tileIndex / state.width);
        expect(Math.hypot(x - agent.x, y - agent.y)).toBeLessThanOrEqual(2);
        expect(x).not.toBe(farSideX);
      }
    }
  });

  it("shares fresher beliefs through physical proximity gossip", () => {
    const base = createWorldSim({ seed: 5 });
    const a = base.agents.find((agent) => agent.faction === "west")!;
    const b = base.agents.find((agent) => agent.faction === "east")!;
    const westTiles = base.agents.filter((agent) => agent.faction === "west");
    const eastTiles = base.agents.filter((agent) => agent.faction === "east");
    expect(westTiles.length).toBeGreaterThan(0);
    expect(eastTiles.length).toBeGreaterThan(0);

    // Place the two agents next to each other and give them distinct memories.
    a.x = 1;
    a.y = 1;
    b.x = 1.6;
    b.y = 1;
    a.temperament.sociability = 0.6;
    b.temperament.sociability = 0.6;
    const remoteIndex = 7 * base.width + 6;
    a.beliefs = {
      [remoteIndex]: beliefFor(remoteIndex, {
        seenAtTick: 5,
        perceivedResource: "stone",
        perceivedAmount: 0.8,
        perceivedOwner: "west",
        learnedValue: 0.9,
      }),
    };
    b.beliefs = {
      [remoteIndex]: beliefFor(remoteIndex, {
        seenAtTick: 2,
        perceivedResource: "stone",
        perceivedAmount: 0.3,
        perceivedOwner: "west",
        learnedValue: 0.1,
      }),
    };

    const next = stepWorldSim(base, 1);
    const nextA = next.agents.find((agent) => agent.id === a.id)!;
    const nextB = next.agents.find((agent) => agent.id === b.id)!;

    expect(next.gossipExchanges).toBeGreaterThan(0);
    expect(nextA.lastGossipTick).toBe(1);
    expect(nextB.lastGossipTick).toBe(1);
    // Newer seenAtTick overwrote the stale belief.
    expect(nextB.beliefs[remoteIndex]?.seenAtTick).toBe(5);
    expect(nextB.beliefs[remoteIndex]?.learnedValue).toBe(0.9);
    expect(nextB.beliefs[remoteIndex]?.perceivedAmount).toBe(0.8);
  });

  it("is not omniscient after stepping: beliefs stay local unless gossip reaches them", () => {
    let state = createWorldSim({ seed: 13 });
    for (let i = 0; i < 3; i += 1) state = stepWorldSim(state, 1);
    for (const agent of state.agents) {
      expect(Object.keys(agent.beliefs).length).toBeLessThanOrEqual(
        WORLD_SIM_MAX_BELIEFS
      );
      expect(Object.keys(agent.beliefs).length).toBeLessThan(
        state.tiles.length
      );
    }
  });

  it("learns online: depleted tiles lose learnedValue and harvests raise it", () => {
    // Depleted / blocked tile learning.
    const depletedBase = createWorldSim({ seed: 9 });
    isolateAgents(depletedBase);
    const depletedIndex = depletedBase.tiles.findIndex(
      (tile) =>
        tile.resource !== "none" &&
        tile.x > 0 &&
        tile.x < depletedBase.width - 1
    );
    expect(depletedIndex).toBeGreaterThanOrEqual(0);
    const depletedTile = depletedBase.tiles[depletedIndex]!;
    depletedTile.resourceAmount = 0;
    depletedTile.playerInfluence = "none";
    const depletedAgent = depletedBase.agents[0]!;
    depletedAgent.energy = 1;
    depletedAgent.intent = "harvest";
    depletedAgent.x = depletedTile.x;
    depletedAgent.y = depletedTile.y;
    depletedAgent.targetX = depletedTile.x;
    depletedAgent.targetY = depletedTile.y;
    depletedAgent.carriedAmount = 0;
    depletedAgent.carriedResource = null;
    depletedAgent.beliefs[depletedIndex] = beliefFor(depletedIndex, {
      seenAtTick: 0,
      perceivedResource: depletedTile.resource,
      perceivedAmount: 0,
      learnedValue: 0.8,
    });
    const afterDepleted = stepWorldSim(depletedBase, 1);
    const depletedResult =
      afterDepleted.agents.find((agent) => agent.id === depletedAgent.id)!;
    expect(depletedResult.beliefs[depletedIndex]?.learnedValue).toBeLessThan(
      0.8
    );
    expect(depletedResult.carriedAmount).toBe(0);

    // Successful harvest raises learnedValue.
    const harvestBase = createWorldSim({ seed: 9 });
    isolateAgents(harvestBase);
    const harvestIndex = harvestBase.tiles.findIndex(
      (tile) =>
        tile.resource !== "none" &&
        tile.x > 0 &&
        tile.x < harvestBase.width - 1
    );
    const harvestTile = harvestBase.tiles[harvestIndex]!;
    harvestTile.resourceAmount = 0.9;
    harvestTile.playerInfluence = "none";
    const harvestAgent = harvestBase.agents[0]!;
    harvestAgent.energy = 1;
    harvestAgent.intent = "harvest";
    harvestAgent.x = harvestTile.x;
    harvestAgent.y = harvestTile.y;
    harvestAgent.targetX = harvestTile.x;
    harvestAgent.targetY = harvestTile.y;
    harvestAgent.carriedAmount = 0;
    harvestAgent.carriedResource = null;
    harvestAgent.beliefs[harvestIndex] = beliefFor(harvestIndex, {
      seenAtTick: 0,
      perceivedResource: harvestTile.resource,
      perceivedAmount: 0.9,
      learnedValue: 0.4,
    });
    const afterHarvest = stepWorldSim(harvestBase, 1);
    const harvestResult = afterHarvest.agents.find(
      (agent) => agent.id === harvestAgent.id
    )!;
    expect(harvestResult.beliefs[harvestIndex]?.learnedValue).toBeGreaterThan(
      0.4
    );
    expect(harvestResult.carriedAmount).toBeGreaterThan(0);
    expect(afterHarvest.tiles[harvestIndex]!.resourceAmount).toBeLessThan(0.9);
  });

  it("boosts movement on worn roads and deposits wear while walking", () => {
    expect(getRoadSpeedMultiplier(0)).toBe(1);
    expect(getRoadSpeedMultiplier(1)).toBeCloseTo(1.32, 5);
    expect(getRoadSpeedMultiplier(0.5)).toBeCloseTo(1.16, 5);
    expect(getRoadSpeedMultiplier(-2)).toBe(1);
    expect(getRoadSpeedMultiplier(5)).toBeCloseTo(1.32, 5);

    const roaded = createWorldSim({ seed: 21 });
    const plain = createWorldSim({ seed: 21 });
    for (const state of [roaded, plain]) {
      isolateAgents(state);
      const agent = state.agents[0]!;
      agent.energy = 1;
      agent.intent = "explore";
      agent.x = 1;
      agent.y = 3;
      agent.targetX = state.width - 1;
      agent.targetY = 3;
      agent.carriedAmount = 0;
      agent.carriedResource = null;
    }
    tileAt(roaded, 1, 3).roadWear = 1;
    tileAt(plain, 1, 3).roadWear = 0;

    const nextRoaded = stepWorldSim(roaded, 1);
    const nextPlain = stepWorldSim(plain, 1);
    const movedRoad = nextRoaded.agents[0]!.x - 1;
    const movedPlain = nextPlain.agents[0]!.x - 1;
    expect(movedRoad).toBeGreaterThan(movedPlain);
    expect(movedRoad).toBeGreaterThan(0);
    // Walking deposits road wear on the tiles the agent leaves/passes.
    expect(tileAt(nextPlain, 1, 3).roadWear).toBeGreaterThan(0);

    let expanded = createWorldSim({ seed: 21 });
    for (let i = 0; i < 20; i += 1) expanded = stepWorldSim(expanded, 1);
    expect(expanded.wornRoadCount).toBeGreaterThan(0);
  });

  it("expands territory from both sides as agents explore and claim", () => {
    const initial = createWorldSim({ seed: 7 });
    let state = initial;
    for (let i = 0; i < 50; i += 1) state = stepWorldSim(state, 1);

    expect(state.westTileCount + state.eastTileCount).toBeGreaterThan(
      initial.westTileCount + initial.eastTileCount
    );
    expect(state.tiles.some((tile) => tile.owner === "west" && tile.x >= 2)).toBe(
      true
    );
    expect(
      state.tiles.some((tile) => tile.owner === "east" && tile.x <= state.width - 3)
    ).toBe(true);
    expect(state.agents.some((agent) => Math.abs(agent.x - (agent.faction === "west" ? 0 : state.width - 1)) > 1)).toBe(true);
    expect(state.tension).toBeGreaterThanOrEqual(0);
    expect(state.tension).toBeLessThanOrEqual(1);
    expect(state.topWhisper.length).toBeGreaterThan(0);
  });

  it("erases neglected sketches after 4 foggy ticks and lets lanterns/gardens protect them", () => {
    const targetX = 5;
    const targetY = 4;

    const exposed = createWorldSim({ seed: 11 });
    isolateAgents(exposed);
    const exposedTile = tileAt(exposed, targetX, targetY);
    exposedTile.owner = "west";
    exposedTile.strength = 0.3;
    exposedTile.fogDepth = 0.85;
    exposedTile.fogExposureTicks = 0;
    exposedTile.erasedRecently = false;
    exposedTile.playerInfluence = "none";

    let state = exposed;
    for (let i = 0; i < 3; i += 1) state = stepWorldSim(state, 1);
    expect(tileAt(state, targetX, targetY).owner).toBe("west");
    expect(state.erasedCount).toBe(0);
    expect(tileAt(state, targetX, targetY).fogExposureTicks).toBe(3);

    state = stepWorldSim(state, 1);
    expect(state.erasedCount).toBeGreaterThanOrEqual(1);
    expect(tileAt(state, targetX, targetY).owner).toBeNull();
    expect(tileAt(state, targetX, targetY).strength).toBe(0);
    expect(tileAt(state, targetX, targetY).erasedRecently).toBe(true);

    const lantern = createWorldSim({ seed: 11 });
    isolateAgents(lantern);
    const lanternTile = tileAt(lantern, targetX, targetY);
    lanternTile.owner = "west";
    lanternTile.strength = 0.3;
    lanternTile.fogDepth = 0.85;
    lanternTile.playerInfluence = "none";
    let lanternState = stepWorldSim(lantern, 1, [
      { type: "place_influence", x: targetX, y: targetY, influence: "lantern" },
    ]);
    for (let i = 0; i < 6; i += 1) {
      lanternState = stepWorldSim(lanternState, 1);
    }
    expect(lanternState.erasedCount).toBe(0);
    expect(tileAt(lanternState, targetX, targetY).owner).toBe("west");
    expect(tileAt(lanternState, targetX, targetY).fogDepth).toBeLessThan(0.4);

    const garden = createWorldSim({ seed: 11 });
    isolateAgents(garden);
    const gardenTile = tileAt(garden, targetX, targetY);
    gardenTile.owner = "west";
    gardenTile.strength = 0.3;
    gardenTile.fogDepth = 0.85;
    gardenTile.playerInfluence = "none";
    let gardenState = stepWorldSim(garden, 1, [
      { type: "place_influence", x: targetX, y: targetY, influence: "garden" },
    ]);
    for (let i = 0; i < 6; i += 1) gardenState = stepWorldSim(gardenState, 1);
    expect(gardenState.erasedCount).toBe(0);
    expect(tileAt(gardenState, targetX, targetY).owner).toBe("west");
    expect(tileAt(gardenState, targetX, targetY).fogDepth).toBeLessThan(0.4);
    // Gardens also clear fog around their neighborhood.
    expect(tileAt(gardenState, targetX + 1, targetY).fogDepth).toBeLessThan(0.4);
  });

  it("applies player interventions: wall, garden fog clearing, and matchup reset", () => {
    const base = createWorldSim({ seed: 17 });
    isolateAgents(base);
    const wallTarget = tileAt(base, 5, 4);
    wallTarget.owner = "west";
    wallTarget.strength = 0.7;
    wallTarget.fogDepth = 0.1;

    const walled = stepWorldSim(base, 1, [
      { type: "place_influence", x: 5, y: 4, influence: "wall" },
    ]);
    const wallTile = tileAt(walled, 5, 4);
    expect(wallTile.playerInfluence).toBe("wall");
    expect(wallTile.owner).toBeNull();
    expect(wallTile.strength).toBe(0);
    expect(wallTile.fogDepth).toBeGreaterThanOrEqual(0.5);

    const reset = stepWorldSim(createWorldSim({ seed: 3 }), 1, [
      {
        type: "reset_matchup",
        westSpecies: "fox",
        eastSpecies: "rabbit",
        seed: 44,
      },
    ]);
    expect(reset.seed).toBe(44);
    expect(reset.westSpecies).toBe("fox");
    expect(reset.eastSpecies).toBe("rabbit");
    expect(
      reset.agents
        .filter((agent) => agent.faction === "west")
        .every((agent) => agent.species === "fox")
    ).toBe(true);
    expect(
      reset.agents
        .filter((agent) => agent.faction === "east")
        .every((agent) => agent.species === "rabbit")
    ).toBe(true);
    expect(reset.complementarity).toBeCloseTo(
      computeSpeciesComplementarity(
        SPECIES_TERRITORY_PROFILES.fox,
        SPECIES_TERRITORY_PROFILES.rabbit
      )
    );
  });

  it("starves water connected to a closed sluice", () => {
    const state = createWorldSim({ seed: 19 });
    isolateAgents(state);
    const a = tileAt(state, 4, 3);
    const b = tileAt(state, 5, 3);
    a.resource = "water";
    a.resourceAmount = 0.8;
    a.playerInfluence = "sluice_closed";
    b.resource = "water";
    b.resourceAmount = 0.8;
    b.playerInfluence = "none";

    const next = stepWorldSim(state, 1);
    expect(tileAt(next, 4, 3).resourceAmount).toBeLessThan(0.8);
    expect(tileAt(next, 5, 3).resourceAmount).toBeLessThan(0.8);
  });

  it("starves furthest frontier tiles and caps agent energy when stockpile hits zero", () => {
    const state = createWorldSim({ seed: 23 });
    isolateAgents(state);
    state.westResources = 0;

    // Give West an over-extended frontier tile far from home.
    const frontier = tileAt(state, 6, 3);
    frontier.owner = "west";
    frontier.strength = 0.6;
    frontier.fogDepth = 0.1;

    let next = state;
    for (let i = 0; i < 6; i += 1) {
      next = stepWorldSim(next, 1);
    }

    // Furthest frontier tile faded below colored threshold or back to blank paper.
    expect(tileAt(next, 6, 3).strength).toBeLessThan(0.45);
    // Starving West agents have capped energy.
    const westAgents = next.agents.filter((a) => a.faction === "west");
    expect(westAgents.every((a) => a.energy <= 0.5201)).toBe(true);
  });

  it("spawns a new villager when surplus resources exceed spawn threshold", () => {
    const state = createWorldSim({ seed: 29, agentsPerFaction: 3 });
    state.westResources = 6.0;
    const beforeCount = state.agents.filter((a) => a.faction === "west").length;

    const next = stepWorldSim(state, 1);
    const afterCount = next.agents.filter((a) => a.faction === "west").length;

    expect(afterCount).toBe(beforeCount + 1);
    expect(next.westResources).toBeLessThan(3.5);
  });

  it("causes a walled-off faction to drain resources and shrink compared to an open supply line", () => {
    const openSim = createWorldSim({ seed: 37 });
    const walledSim = createWorldSim({ seed: 37 });

    // Strip resources from West's home column so both must reach the center to survive.
    for (const sim of [openSim, walledSim]) {
      for (let y = 0; y < sim.height; y += 1) {
        tileAt(sim, 0, y).resource = "none";
        tileAt(sim, 0, y).resourceAmount = 0;
      }
      // Give both an initial frontier tile at x=3 to hold.
      const f = tileAt(sim, 3, 3);
      f.owner = "west";
      f.strength = 0.55;
      f.fogDepth = 0.1;
    }

    // Wall off column x=1 on walledSim so West cannot reach the center.
    const wallActions = Array.from({ length: walledSim.height }, (_, y) => ({
      type: "place_influence" as const,
      x: 1,
      y,
      influence: "wall" as const,
    }));

    let open = openSim;
    let walled = stepWorldSim(walledSim, 1, wallActions);
    open = stepWorldSim(open, 1);

    for (let i = 0; i < 40; i += 1) {
      open = stepWorldSim(open, 1);
      walled = stepWorldSim(walled, 1);
    }

    expect(walled.westResources).toBeLessThan(0.5);
    expect(walled.westResources).toBeLessThan(open.westResources);
    expect(open.westTileCount).toBeGreaterThan(walled.westTileCount);
  });

  it("cycles through bloom, high_water, and winter with real regrowth and upkeep effects", () => {
    const state = createWorldSim({ seed: 41 });
    isolateAgents(state);
    const meadow = tileAt(state, 5, 4);
    meadow.resource = "meadow";
    meadow.resourceAmount = 0.4;

    // Bloom: regrows normally
    const afterBloom = stepWorldSim(state, 1);
    expect(afterBloom.season).toBe("bloom");
    expect(tileAt(afterBloom, 5, 4).resourceAmount).toBeGreaterThan(0.4);

    // Jump into winter (elapsedSeconds = 48)
    const winterStart = createWorldSim({ seed: 41 });
    isolateAgents(winterStart);
    winterStart.elapsedSeconds = 48;
    const winterMeadow = tileAt(winterStart, 5, 4);
    winterMeadow.resource = "meadow";
    winterMeadow.resourceAmount = 0.4;

    const afterWinter = stepWorldSim(winterStart, 1);
    expect(afterWinter.season).toBe("winter");
    // Regrowth pauses in winter
    expect(tileAt(afterWinter, 5, 4).resourceAmount).toBe(0.4);
    // Upkeep is higher in winter than in bloom
    expect(afterWinter.westResources).toBeLessThan(afterBloom.westResources);
  });

  it("triggers emergent border trade when fed opposite-faction carriers meet with different resources", () => {
    const state = createWorldSim({ seed: 43 });
    const westAgent = state.agents.find((a) => a.faction === "west")!;
    const eastAgent = state.agents.find((a) => a.faction === "east")!;
    westAgent.x = 5;
    westAgent.y = 4;
    eastAgent.x = 5.4;
    eastAgent.y = 4;
    westAgent.carriedResource = "water";
    westAgent.carriedAmount = 0.3;
    eastAgent.carriedResource = "stone";
    eastAgent.carriedAmount = 0.3;
    state.westResources = 2.0;
    state.eastResources = 2.0;

    const next = stepWorldSim(state, 0.1);
    expect(next.tradeExchanges).toBeGreaterThanOrEqual(1);
    expect(next.raidCount).toBe(0);
    const nextWest = next.agents.find((a) => a.id === westAgent.id)!;
    const nextEast = next.agents.find((a) => a.id === eastAgent.id)!;
    expect(nextWest.carriedResource).toBe("stone");
    expect(nextEast.carriedResource).toBe("water");
  });

  it("drifts a deterministic fog front across the map and lets lanterns/gardens hold it back", () => {
    const prepareBlankWorld = (elapsedSeconds: number): WorldSimState => {
      const state = createWorldSim({ seed: 7 });
      isolateAgents(state);
      state.elapsedSeconds = elapsedSeconds;
      for (const tile of state.tiles) {
        tile.owner = null;
        tile.strength = 0;
        tile.building = null;
        tile.playerInfluence = "none";
        tile.fogDepth = 0;
        tile.fogExposureTicks = 0;
      }
      return state;
    };
    const frontProbe = (initialElapsed: number) => {
      const next = stepWorldSim(prepareBlankWorld(initialElapsed), 1);
      const baseGain = 0.015 * (next.season === "winter" ? 1.5 : 1);
      const gains = next.tiles.map((tile) => ({
        x: tile.x,
        y: tile.y,
        index: tile.y * next.width + tile.x,
        gain: Math.max(0, tile.fogDepth - baseGain),
      }));
      const total = gains.reduce((sum, entry) => sum + entry.gain, 0);
      const centerX =
        gains.reduce((sum, entry) => sum + entry.gain * entry.x, 0) /
        Math.max(1e-6, total);
      const centerY =
        gains.reduce((sum, entry) => sum + entry.gain * entry.y, 0) /
        Math.max(1e-6, total);
      const peak = gains.reduce((best, entry) =>
        entry.gain > best.gain ? entry : best
      );
      return { next, gains, centerX, centerY, peak, season: next.season };
    };

    const early = frontProbe(0);
    const later = frontProbe(10);
    expect(early.season).toBe("bloom");
    expect(later.season).toBe("bloom");
    expect(early.peak.gain).toBeGreaterThan(0);
    expect(later.peak.gain).toBeGreaterThan(0);

    // The band center travels across the map as elapsedSeconds advances.
    const shift = Math.hypot(
      later.centerX - early.centerX,
      later.centerY - early.centerY
    );
    expect(shift).toBeGreaterThan(1.5);
    // Fog gain is spatially uneven (a front, not uniform mist).
    const earlyGains = early.gains.map((entry) => entry.gain);
    expect(Math.max(...earlyGains)).toBeGreaterThan(
      Math.min(...earlyGains) + 0.01
    );

    // Winter mist fronts are stronger than bloom fronts.
    const winter = frontProbe(47);
    expect(winter.season).toBe("winter");
    expect(winter.peak.gain).toBeGreaterThan(early.peak.gain * 1.4);

    // Lanterns and gardens protect tiles under the front.
    const control = prepareBlankWorld(0);
    for (const tile of control.tiles) tile.fogDepth = 0.65;
    const controlNext = stepWorldSim(control, 1);
    const controlTile = tileAt(
      controlNext,
      early.peak.x,
      early.peak.y
    );
    expect(controlTile.fogDepth).toBeGreaterThan(0.65);

    for (const influence of ["lantern", "garden"] as const) {
      const protectedState = prepareBlankWorld(0);
      for (const tile of protectedState.tiles) tile.fogDepth = 0.65;
      const protectedNext = stepWorldSim(protectedState, 1, [
        {
          type: "place_influence",
          x: early.peak.x,
          y: early.peak.y,
          influence,
        },
      ]);
      const protectedTile = tileAt(
        protectedNext,
        early.peak.x,
        early.peak.y
      );
      expect(protectedTile.fogDepth).toBeLessThan(0.2);
      expect(protectedTile.fogExposureTicks).toBe(0);
    }
  });

  it("triggers an emergent raid when a starving agent meets a fed opposite-faction carrier", () => {
    const state = createWorldSim({ seed: 47 });
    const westAgent = state.agents.find((a) => a.faction === "west")!;
    const eastAgent = state.agents.find((a) => a.faction === "east")!;
    westAgent.x = 5;
    westAgent.y = 4;
    eastAgent.x = 5.4;
    eastAgent.y = 4;
    westAgent.carriedResource = null;
    westAgent.carriedAmount = 0;
    eastAgent.carriedResource = "timber";
    eastAgent.carriedAmount = 0.4;
    state.westResources = 0;
    state.eastResources = 2.0;

    const next = stepWorldSim(state, 0.1);
    expect(next.raidCount).toBeGreaterThanOrEqual(1);
    const nextWest = next.agents.find((a) => a.id === westAgent.id)!;
    const nextEast = next.agents.find((a) => a.id === eastAgent.id)!;
    expect(nextWest.carriedAmount).toBeGreaterThan(0);
    expect(nextEast.carriedAmount).toBeLessThan(0.4);
  });

  it("degrades abandoned and starved buildings to ruins and counts them", () => {
    const starved = createWorldSim({ seed: 23 });
    isolateAgents(starved);
    starved.westResources = 0;
    starved.westFood = 0;
    starved.westMaterials = 0;
    const frontier = tileAt(starved, 6, 3);
    frontier.owner = "west";
    frontier.strength = 0.01;
    frontier.fogDepth = 0.1;
    frontier.building = "depot";
    starved.westBuildings = 1;

    const afterStarvation = stepWorldSim(starved, 1);
    expect(tileAt(afterStarvation, 6, 3).building).toBe("ruin");
    expect(tileAt(afterStarvation, 6, 3).owner).toBeNull();
    expect(afterStarvation.ruinsCount).toBe(1);
    expect(afterStarvation.westBuildings).toBe(0);

    const fogged = createWorldSim({ seed: 11 });
    isolateAgents(fogged);
    const cottage = tileAt(fogged, 5, 4);
    cottage.owner = "west";
    cottage.strength = 0.3;
    cottage.fogDepth = 0.85;
    cottage.fogExposureTicks = 0;
    cottage.building = "cottage";
    fogged.westBuildings = 1;

    let state = fogged;
    for (let i = 0; i < 4; i += 1) state = stepWorldSim(state, 1);
    const ruined = tileAt(state, 5, 4);
    expect(ruined.owner).toBeNull();
    expect(ruined.building).toBe("ruin");
    expect(state.ruinsCount).toBeGreaterThanOrEqual(1);
    expect(state.westBuildings).toBe(0);
  });
});

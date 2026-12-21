import { describe, expect, it } from "vitest";
import {
  INVENTION_DEFINITIONS,
  STRUCTURE_AFFORDANCES,
  getAgentInventionModifiers,
} from "../affordances";
import {
  SPECIES_TERRITORY_PROFILES,
  computeSpeciesComplementarity,
} from "../territory";
import {
  WORLD_SIM_BURNING_SECONDS,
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
  source: "seen",
  visibility: "public",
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
    // Spending on institutions can leave either stockpile at zero, so compare
    // overall standing: open supply lines hold at least as much and expand more.
    expect(open.westResources).toBeGreaterThanOrEqual(walled.westResources);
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
    // Abandonment/starving collapse is a quiet ruin, not a burning raid.
    expect(tileAt(afterStarvation, 6, 3).burningUntilElapsed).toBe(0);
    expect(tileAt(afterStarvation, 6, 3).scorch).toBeLessThanOrEqual(0.1);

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

  it("sets a raided enemy building briefly alight, then leaves a scorched ruin", () => {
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

    const raided = tileAt(state, 6, 4);
    raided.owner = "east";
    raided.strength = 0.8;
    raided.fogDepth = 0.1;
    raided.roadWear = 0.2;
    raided.building = "cottage";
    state.eastBuildings = 1;

    const burning = stepWorldSim(state, 0.5);
    expect(burning.raidCount).toBeGreaterThanOrEqual(1);
    const burningTile = tileAt(burning, 6, 4);
    expect(burningTile.building).toBe("ruin");
    expect(burningTile.burningUntilElapsed).toBeGreaterThan(
      burning.elapsedSeconds
    );
    expect(burningTile.burningUntilElapsed).toBeCloseTo(
      burning.elapsedSeconds + WORLD_SIM_BURNING_SECONDS,
      3
    );
    expect(burningTile.scorch).toBeGreaterThanOrEqual(0.78);
    expect(burning.ruinsCount).toBeGreaterThanOrEqual(1);
    expect(burning.eastBuildings).toBe(0);

    // Deterministic: the same setup yields identical burn fields.
    const twin = stepWorldSim(
      structuredClone(state),
      0.5
    );
    expect(tileAt(twin, 6, 4).burningUntilElapsed).toBe(
      burningTile.burningUntilElapsed
    );
    expect(tileAt(twin, 6, 4).scorch).toBe(burningTile.scorch);

    // After the short beat the fire is out; the soot scar remains.
    // Abandon the ruined plot so it is not rebuilt during the wait.
    tileAt(burning, 6, 4).owner = null;
    burning.eastResources = 0;
    burning.eastFood = 0;
    burning.eastMaterials = 0;
    let after = burning;
    while (after.elapsedSeconds <= burningTile.burningUntilElapsed + 0.5) {
      after = stepWorldSim(after, 0.5);
    }
    const settled = tileAt(after, 6, 4);
    expect(settled.building).toBe("ruin");
    expect(settled.burningUntilElapsed).toBe(0);
    expect(settled.scorch).toBe(burningTile.scorch);
  });

  it("keeps guarded agents' high-value tiles secret and withholds them from gossip", () => {
    const state = createWorldSim({ seed: 5 });
    isolateAgents(state);
    const westAgents = state.agents.filter((agent) => agent.faction === "west");
    const guarded = westAgents[0]!;
    const listener = westAgents[1]!;
    guarded.x = 1;
    guarded.y = 1;
    guarded.energy = 1;
    guarded.intent = "explore";
    guarded.temperament.generosity = -0.9;
    guarded.trace = {
      ...guarded.trace,
      secretCount: 0,
    };
    listener.x = 1.5;
    listener.y = 1;
    listener.outgroupTrust = 0.9;
    listener.beliefs = {};
    listener.rumors = [];

    const remoteIndex = (state.height - 1) * state.width + (state.width - 2);
    guarded.beliefs = {
      [remoteIndex]: beliefFor(remoteIndex, {
        seenAtTick: 10,
        perceivedResource: "stone",
        perceivedAmount: 0.9,
        learnedValue: 0.9,
        source: "seen",
        visibility: "public",
      }),
    };

    const next = stepWorldSim(state, 0.1);
    const nextGuarded = next.agents.find((agent) => agent.id === guarded.id)!;
    const nextListener = next.agents.find((agent) => agent.id === listener.id)!;

    expect(nextGuarded.beliefs[remoteIndex]?.visibility).toBe("secret");
    expect(nextListener.beliefs[remoteIndex]).toBeUndefined();
    expect(nextGuarded.trace.secretCount).toBeGreaterThanOrEqual(1);
    for (const belief of Object.values(nextListener.beliefs)) {
      expect(belief.source).not.toBe("board");
    }
    // Moderate/generous recipients never receive a secret source tile.
    expect(
      Object.values(nextListener.beliefs).some(
        (belief) => belief.tileIndex === remoteIndex
      )
    ).toBe(false);
  });

  it("propagates raid rumors with negativity bias and raises trust through trade stories", () => {
    // Trade: both traders gain trust and carry a trade rumor that spreads.
    const tradeBase = createWorldSim({ seed: 43 });
    const tradeWest = tradeBase.agents.find((agent) => agent.faction === "west")!;
    const tradeEast = tradeBase.agents.find((agent) => agent.faction === "east")!;
    tradeWest.x = 5;
    tradeWest.y = 4;
    tradeEast.x = 5.4;
    tradeEast.y = 4;
    tradeWest.carriedResource = "water";
    tradeWest.carriedAmount = 0.3;
    tradeEast.carriedResource = "stone";
    tradeEast.carriedAmount = 0.3;
    tradeBase.westResources = 2.0;
    tradeBase.eastResources = 2.0;
    const afterTrade = stepWorldSim(tradeBase, 0.1);
    const tradeWestNext = afterTrade.agents.find((a) => a.id === tradeWest.id)!;
    const tradeEastNext = afterTrade.agents.find((a) => a.id === tradeEast.id)!;
    expect(afterTrade.tradeExchanges).toBeGreaterThanOrEqual(1);
    expect(tradeWestNext.outgroupTrust).toBeGreaterThan(0);
    expect(tradeEastNext.outgroupTrust).toBeGreaterThan(0);
    expect(tradeWestNext.rumors.some((rumor) => rumor.kind === "trade")).toBe(
      true
    );
    expect(tradeEastNext.rumors.some((rumor) => rumor.kind === "trade")).toBe(
      true
    );

    // Trade rumor spreads to a same-faction neighbor and raises their trust.
    const tradeListener = afterTrade.agents.find(
      (agent) =>
        agent.faction === "west" &&
        agent.id !== tradeWest.id &&
        agent.id !== tradeEast.id
    )!;
    tradeListener.x = tradeWestNext.x + 0.5;
    tradeListener.y = tradeWestNext.y;
    tradeListener.outgroupTrust = 0;
    tradeListener.rumors = [];
    const afterTradeGossip = stepWorldSim(afterTrade, 0.1);
    const tradeListenerNext = afterTradeGossip.agents.find(
      (agent) => agent.id === tradeListener.id
    )!;
    expect(
      tradeListenerNext.rumors.some((rumor) => rumor.kind === "trade")
    ).toBe(true);
    expect(tradeListenerNext.outgroupTrust).toBeGreaterThan(0);

    // Raid: victim fears raiders, raider resents hoarding, both lose trust.
    const raidBase = createWorldSim({ seed: 47 });
    const raidWest = raidBase.agents.find((agent) => agent.faction === "west")!;
    const raidEast = raidBase.agents.find((agent) => agent.faction === "east")!;
    raidWest.x = 5;
    raidWest.y = 4;
    raidEast.x = 5.4;
    raidEast.y = 4;
    raidWest.carriedResource = null;
    raidWest.carriedAmount = 0;
    raidEast.carriedResource = "timber";
    raidEast.carriedAmount = 0.4;
    raidBase.westResources = 0;
    raidBase.eastResources = 2.0;
    const afterRaid = stepWorldSim(raidBase, 0.1);
    const raidWestNext = afterRaid.agents.find((a) => a.id === raidWest.id)!;
    const raidEastNext = afterRaid.agents.find((a) => a.id === raidEast.id)!;
    expect(afterRaid.raidCount).toBeGreaterThanOrEqual(1);
    expect(raidEastNext.rumors.some((rumor) => rumor.kind === "raid")).toBe(
      true
    );
    expect(raidWestNext.rumors.some((rumor) => rumor.kind === "hoard")).toBe(
      true
    );
    expect(raidEastNext.outgroupTrust).toBeLessThan(0);
    expect(raidWestNext.outgroupTrust).toBeLessThan(0);

    // Raid rumor propagates to a same-faction neighbor and sours their trust.
    afterRaid.westResources = 2.0;
    afterRaid.eastResources = 2.0;
    const raidListener = afterRaid.agents.find(
      (agent) =>
        agent.faction === "east" &&
        agent.id !== raidEast.id &&
        agent.id !== raidWest.id
    )!;
    raidListener.x = raidEastNext.x + 0.5;
    raidListener.y = raidEastNext.y;
    raidListener.outgroupTrust = 0;
    raidListener.rumors = [];
    const hostileTrust = raidListener.outgroupTrust;
    const afterRaidGossip = stepWorldSim(afterRaid, 0.1);
    const raidListenerNext = afterRaidGossip.agents.find(
      (agent) => agent.id === raidListener.id
    )!;
    expect(
      raidListenerNext.rumors.some((rumor) => rumor.kind === "raid")
    ).toBe(true);
    expect(raidListenerNext.outgroupTrust).toBeLessThan(hostileTrust);
    // Fear spreads harder than trade's positive shift.
    expect(
      hostileTrust - raidListenerNext.outgroupTrust
    ).toBeGreaterThan(tradeListenerNext.outgroupTrust);
  });

  it("increments staleInfoTrips when arriving at a believed resource tile that is depleted", () => {
    const base = createWorldSim({ seed: 9 });
    isolateAgents(base);
    const agent = base.agents[0]!;
    const targetX = 2;
    const targetY = 1;
    const targetTile = tileAt(base, targetX, targetY);
    targetTile.resource = "timber";
    targetTile.resourceAmount = 0;
    targetTile.playerInfluence = "none";
    const targetIndex = targetY * base.width + targetX;

    agent.energy = 1;
    agent.intent = "harvest";
    agent.x = 0;
    agent.y = 1;
    agent.targetX = targetX;
    agent.targetY = targetY;
    agent.carriedAmount = 0;
    agent.carriedResource = null;
    agent.friction = { staleInfoTrips: 0, longHaulTrips: 0, soloBlocks: 0 };
    agent.beliefs = {
      [targetIndex]: beliefFor(targetIndex, {
        seenAtTick: 0,
        perceivedResource: "timber",
        perceivedAmount: 0.9,
        learnedValue: 0.85,
      }),
    };

    const next = stepWorldSim(base, 1);
    const nextAgent = next.agents.find((candidate) => candidate.id === agent.id)!;
    expect(nextAgent.friction.staleInfoTrips).toBe(1);
  });

  it("raises a notice board organically when stale-info friction accumulates", () => {
    const state = createWorldSim({ seed: 9, agentsPerFaction: 2 });
    isolateAgents(state);
    state.westResources = 4;
    state.westFood = 2;
    state.westMaterials = 2;
    const westAgents = state.agents.filter((agent) => agent.faction === "west");
    westAgents[0]!.friction.staleInfoTrips = 3;

    const buildTile = tileAt(state, 2, 3);
    buildTile.owner = "west";
    buildTile.strength = 0.72;
    buildTile.fogDepth = 0.1;
    buildTile.roadWear = 0.6;
    buildTile.building = null;
    buildTile.resource = "meadow";
    buildTile.resourceAmount = 0.6;

    const next = stepWorldSim(state, 1);
    const boardTile = next.tiles.find(
      (candidate) =>
        candidate.building === "notice_board" && candidate.owner === "west"
    );
    expect(boardTile).toBeDefined();
    expect(
      next.boards[boardTile!.y * next.width + boardTile!.x]
    ).toBeDefined();
    expect(next.westBuildings).toBeGreaterThanOrEqual(1);
    expect(next.westMaterials).toBeLessThan(2);
  });

  it("posts public beliefs on a nearby notice board, never secrets, and reads them as board beliefs", () => {
    const state = createWorldSim({ seed: 5, agentsPerFaction: 2 });
    isolateAgents(state);
    const boardX = 5;
    const boardY = 4;
    const boardTile = tileAt(state, boardX, boardY);
    boardTile.owner = "west";
    boardTile.strength = 0.8;
    boardTile.fogDepth = 0.1;
    boardTile.building = "notice_board";
    boardTile.resource = "meadow";
    const boardIndex = boardY * state.width + boardX;
    state.boards[boardIndex] = {
      tileIndex: boardIndex,
      posts: [],
      lastUpdatedTick: 0,
    };
    state.westBuildings = 1;

    const westAgents = state.agents.filter((agent) => agent.faction === "west");
    const poster = westAgents[0]!;
    const reader = westAgents[1]!;
    poster.x = 4;
    poster.y = 4;
    poster.temperament.generosity = 0.8;
    reader.x = 6;
    reader.y = 4;

    const public1 = 1 * state.width + 1;
    const public2 = 1 * state.width + 2;
    const public3 = 1 * state.width + 3;
    const secret = 1 * state.width + 4;
    poster.beliefs = {
      [public1]: beliefFor(public1, {
        seenAtTick: 10,
        perceivedResource: "stone",
        perceivedAmount: 0.9,
        learnedValue: 0.85,
        source: "seen",
        visibility: "public",
      }),
      [public2]: beliefFor(public2, {
        seenAtTick: 9,
        perceivedResource: "timber",
        perceivedAmount: 0.8,
        learnedValue: 0.7,
        source: "seen",
        visibility: "public",
      }),
      [public3]: beliefFor(public3, {
        seenAtTick: 8,
        perceivedResource: "meadow",
        perceivedAmount: 0.7,
        learnedValue: 0.6,
        source: "seen",
        visibility: "public",
      }),
      [secret]: beliefFor(secret, {
        seenAtTick: 12,
        perceivedResource: "stone",
        perceivedAmount: 0.95,
        learnedValue: 0.95,
        source: "seen",
        visibility: "secret",
      }),
    };
    reader.beliefs = {};

    const next = stepWorldSim(state, 1);
    const board = next.boards[boardIndex]!;
    const posterPosts = board.posts.filter(
      (post) => post.authorId === poster.id
    );
    expect(posterPosts).toHaveLength(2);
    expect(posterPosts.map((post) => post.tileIndex).sort((a, b) => a - b)).toEqual(
      [public1, public2].sort((a, b) => a - b)
    );
    expect(board.posts.some((post) => post.tileIndex === secret)).toBe(false);
    for (const post of board.posts) {
      expect(post.tileIndex).not.toBe(secret);
    }
    expect(next.boardPostsCount).toBeGreaterThan(0);
    expect(next.boardReadsCount).toBeGreaterThan(0);

    const readerAfter = next.agents.find(
      (agent) => agent.id === reader.id
    )!;
    expect(readerAfter.beliefs[public1]?.source).toBe("board");
    expect(readerAfter.beliefs[public2]?.source).toBe("board");
    expect(readerAfter.beliefs[public3]).toBeUndefined();
  });

  it("lets a town hall propose a market project, accumulate contributions, and complete it", () => {
    const state = createWorldSim({ seed: 31, agentsPerFaction: 2 });
    isolateAgents(state);
    state.westResources = 2;
    state.westFood = 1.2;
    state.westMaterials = 0.8;

    const hall = tileAt(state, 4, 4);
    hall.owner = "west";
    hall.strength = 0.8;
    hall.fogDepth = 0.1;
    hall.building = "town_hall";
    hall.resource = "meadow";

    const seam = tileAt(state, 5, 4);
    seam.owner = "west";
    seam.strength = 0.75;
    seam.fogDepth = 0.1;
    seam.building = null;
    seam.resource = "meadow";
    seam.playerInfluence = "none";

    const enemy = tileAt(state, 6, 4);
    enemy.owner = "east";
    enemy.strength = 0.75;
    enemy.fogDepth = 0.1;
    enemy.building = null;
    enemy.resource = "meadow";
    state.westBuildings = 1;

    const proposer = state.agents.find(
      (agent) => agent.faction === "west"
    )!;
    proposer.x = 4.2;
    proposer.y = 4;
    proposer.outgroupTrust = 0.6;
    proposer.carriedResource = "timber";
    proposer.carriedAmount = 0.4;
    proposer.friction = {
      staleInfoTrips: 0,
      longHaulTrips: 0,
      soloBlocks: 0,
    };

    const afterFirst = stepWorldSim(state, 1);
    const proposal = afterFirst.proposals.find(
      (entry) => entry.kind === "market"
    );
    expect(proposal).toBeDefined();
    expect(proposal!.completed).toBe(false);
    expect(proposal!.progress).toBeCloseTo(0.4, 5);
    expect(proposal!.supporters).toContain(proposer.id);
    expect(proposal!.x).toBe(5);
    expect(proposal!.y).toBe(4);

    const carrier = afterFirst.agents.find(
      (agent) => agent.id === proposer.id
    )!;
    carrier.carriedResource = "stone";
    carrier.carriedAmount = 0.6;
    const afterSecond = stepWorldSim(afterFirst, 1);
    const completed = afterSecond.proposals.find(
      (entry) => entry.kind === "market"
    )!;
    expect(completed.completed).toBe(true);
    expect(completed.progress).toBeCloseTo(completed.cost, 5);
    expect(tileAt(afterSecond, 5, 4).building).toBe("market");
    expect(afterSecond.westBuildings).toBeGreaterThanOrEqual(2);
  });

  it("keeps agent.trace populated with an accurate secretCount on every decision", () => {
    const assertTraces = (state: WorldSimState): void => {
      for (const agent of state.agents) {
        expect(agent.trace).toBeDefined();
        expect(agent.trace.reason.trim().length).toBeGreaterThan(0);
        expect(agent.trace.intent).toBe(agent.intent);
        for (const score of Object.values(agent.trace.motiveScores)) {
          expect(Number.isFinite(score)).toBe(true);
          expect(score).toBeGreaterThanOrEqual(0);
          expect(score).toBeLessThanOrEqual(1);
        }
        const secrets = Object.values(agent.beliefs).filter(
          (belief) => belief.visibility === "secret"
        ).length;
        expect(agent.trace.secretCount).toBe(secrets);
        expect(agent.trace.tick).toBeLessThanOrEqual(state.tick);
        expect(agent.rumors.length).toBeLessThanOrEqual(8);
        expect(agent.outgroupTrust).toBeGreaterThanOrEqual(-1);
        expect(agent.outgroupTrust).toBeLessThanOrEqual(1);
      }
    };

    let state = createWorldSim({ seed: 12 });
    assertTraces(state);
    for (let i = 0; i < 12; i += 1) {
      state = stepWorldSim(state, 1);
      assertTraces(state);
    }
  });

  it("discovers wayfinding organically from stale-info friction and widens perception", () => {
    const base = createWorldSim({ seed: 9, agentsPerFaction: 2 });
    isolateAgents(base);
    const agent = base.agents.find((candidate) => candidate.faction === "west")!;
    agent.x = 5;
    agent.y = 4;
    agent.targetX = 5;
    agent.targetY = 4;
    agent.temperament.generosity = 0;
    agent.friction = { staleInfoTrips: 2, longHaulTrips: 0, soloBlocks: 0 };
    tileAt(base, 5, 4).roadWear = 0.5;

    const next = stepWorldSim(base, 1);
    const nextAgent = next.agents.find((candidate) => candidate.id === agent.id)!;
    const knowledge = nextAgent.inventions.wayfinding;
    expect(knowledge).toBeDefined();
    expect(knowledge!.kind).toBe("wayfinding");
    expect(knowledge!.source).toBe("invented");
    expect(knowledge!.visibility).toBe("trusted");
    expect(knowledge!.inventorId).toBe(agent.id);
    expect(knowledge!.discoveredAtTick).toBe(1);
    expect(next.inventionsDiscoveredCount).toBeGreaterThanOrEqual(1);
    expect(next.chronicle.some((entry) => entry.kind === "invention")).toBe(
      true
    );

    // Mechanical effect: wayfinding extends perception radius by 35%.
    const perceptionState = (withWayfinding: boolean): WorldSimState => {
      const state = createWorldSim({ seed: 9, agentsPerFaction: 1 });
      isolateAgents(state);
      const scout = state.agents.find(
        (candidate) => candidate.faction === "west"
      )!;
      scout.x = 5;
      scout.y = 4;
      scout.targetX = 5;
      scout.targetY = 4;
      if (withWayfinding) {
        scout.inventions.wayfinding = {
          kind: "wayfinding",
          discoveredAtTick: 0,
          source: "invented",
          visibility: "trusted",
          inventorId: scout.id,
        };
      }
      return state;
    };

    const withWayfinding = stepWorldSim(perceptionState(true), 1);
    const withoutWayfinding = stepWorldSim(perceptionState(false), 1);
    const distantIndex = 5 * withWayfinding.width + 7; // (7,5): dist ~2.24 from (5,4)
    const scoutWith = withWayfinding.agents.find(
      (candidate) => candidate.faction === "west"
    )!;
    const scoutWithout = withoutWayfinding.agents.find(
      (candidate) => candidate.faction === "west"
    )!;
    expect(scoutWith.beliefs[distantIndex]).toBeDefined();
    expect(scoutWithout.beliefs[distantIndex]).toBeUndefined();
  });

  it("keeps guarded inventors' inventions secret and withholds them from gossip", () => {
    const state = createWorldSim({ seed: 5, agentsPerFaction: 2 });
    isolateAgents(state);
    const westAgents = state.agents.filter((agent) => agent.faction === "west");
    const guarded = westAgents[0]!;
    const listener = westAgents[1]!;
    guarded.x = 1;
    guarded.y = 1;
    guarded.targetX = 1;
    guarded.targetY = 1;
    guarded.temperament.generosity = -0.9;
    guarded.friction = { staleInfoTrips: 2, longHaulTrips: 0, soloBlocks: 0 };
    tileAt(state, 1, 1).roadWear = 0.5;
    listener.x = 1.6;
    listener.y = 1;
    listener.temperament.generosity = 0;
    listener.friction = { staleInfoTrips: 0, longHaulTrips: 0, soloBlocks: 0 };
    listener.inventions = {};

    const next = stepWorldSim(state, 1);
    const nextGuarded = next.agents.find((agent) => agent.id === guarded.id)!;
    const nextListener = next.agents.find((agent) => agent.id === listener.id)!;
    expect(nextGuarded.inventions.wayfinding?.visibility).toBe("secret");
    expect(nextListener.inventions.wayfinding).toBeUndefined();
  });

  it("blocks cross-species invention adoption under cultural resistance unless trust or crisis allows it", () => {
    const makePair = (outgroupTrust: number) => {
      const state = createWorldSim({ seed: 5, agentsPerFaction: 1 });
      isolateAgents(state);
      const sender = state.agents.find((agent) => agent.faction === "west")!;
      const receiver = state.agents.find((agent) => agent.faction === "east")!;
      sender.x = 5;
      sender.y = 4;
      sender.targetX = 5;
      sender.targetY = 4;
      receiver.x = 5.4;
      receiver.y = 4;
      receiver.targetX = 5;
      receiver.targetY = 4;
      sender.temperament.sociability = 0.6;
      receiver.temperament.sociability = 0.6;
      sender.friction = { staleInfoTrips: 0, longHaulTrips: 0, soloBlocks: 0 };
      receiver.friction = { staleInfoTrips: 0, longHaulTrips: 0, soloBlocks: 0 };
      sender.inventions = {
        wayfinding: {
          kind: "wayfinding",
          discoveredAtTick: 0,
          source: "invented",
          visibility: "public",
          inventorId: sender.id,
        },
      };
      receiver.inventions = {};
      receiver.outgroupTrust = outgroupTrust;
      return { state, sender, receiver };
    };

    const blocked = makePair(0.1);
    const blockedNext = stepWorldSim(blocked.state, 1);
    const blockedReceiver = blockedNext.agents.find(
      (agent) => agent.id === blocked.receiver.id
    )!;
    expect(blockedReceiver.inventions.wayfinding).toBeUndefined();
    expect(
      blockedNext.chronicle.some((entry) => entry.kind === "adoption")
    ).toBe(false);

    const allowed = makePair(0.6);
    const allowedNext = stepWorldSim(allowed.state, 1);
    const allowedReceiver = allowedNext.agents.find(
      (agent) => agent.id === allowed.receiver.id
    )!;
    expect(allowedReceiver.inventions.wayfinding).toBeDefined();
    expect(allowedReceiver.inventions.wayfinding!.source).toBe("gossip");
    expect(allowedReceiver.inventions.wayfinding!.inventorId).toBe(
      allowed.sender.id
    );
    expect(
      allowedNext.chronicle.some((entry) => entry.kind === "adoption")
    ).toBe(true);

    // Survival crunch in high_water unlocks adoption even with low trust.
    const crisis = makePair(0.1);
    crisis.state.elapsedSeconds = 24;
    crisis.receiver.energy = 0.2;
    const crisisNext = stepWorldSim(crisis.state, 1);
    const crisisReceiver = crisisNext.agents.find(
      (agent) => agent.id === crisis.receiver.id
    )!;
    expect(crisisReceiver.inventions.wayfinding).toBeDefined();
  });

  it("triggers deterministic what-if shocks that reshape the map and log a shock chronicle entry", () => {
    const runShock = (
      shock: "early_winter" | "flash_flood" | "seam_bounty",
      prepare: (state: WorldSimState) => void
    ) => {
      const base = createWorldSim({ seed: 17, agentsPerFaction: 2 });
      isolateAgents(base);
      prepare(base);
      const next = stepWorldSim(base, 1, [{ type: "trigger_shock", shock }]);
      const twin = stepWorldSim(structuredClone(base), 1, [
        { type: "trigger_shock", shock },
      ]);
      const control = stepWorldSim(structuredClone(base), 1);
      expect(next).toEqual(twin);
      expect(next.chronicle.some((entry) => entry.kind === "shock")).toBe(true);
      expect(next.chronicle.length).toBeLessThanOrEqual(24);
      expect(next.tiles).not.toEqual(control.tiles);
      return { next, control };
    };

    const winter = runShock("early_winter", (state) => {
      const target = tileAt(state, 5, 3);
      target.owner = null;
      target.strength = 0;
      target.building = null;
      target.playerInfluence = "none";
      target.fogDepth = 0.1;
    });
    expect(tileAt(winter.next, 5, 3).fogDepth).toBeGreaterThan(
      tileAt(winter.control, 5, 3).fogDepth
    );

    const flood = runShock("flash_flood", (state) => {
      const target = tileAt(state, 5, 3);
      target.owner = null;
      target.strength = 0;
      target.building = null;
      target.playerInfluence = "none";
      target.resource = "meadow";
      target.resourceAmount = 0.5;
    });
    expect(tileAt(flood.next, 5, 3).resource).toBe("water");
    expect(tileAt(flood.next, 5, 3).resourceAmount).toBeGreaterThanOrEqual(
      0.78
    );

    const bounty = runShock("seam_bounty", (state) => {
      const target = tileAt(state, 5, 3);
      target.owner = null;
      target.strength = 0;
      target.building = null;
      target.playerInfluence = "none";
      target.resource = "none";
      target.resourceAmount = 0;
    });
    const bountyTile = tileAt(bounty.next, 5, 3);
    expect(bountyTile.resource).not.toBe("none");
    expect(bountyTile.resourceAmount).toBeGreaterThanOrEqual(0.82);
  });

  it("declares structure affordances and invention modifiers in pure registries", () => {
    expect(Object.keys(STRUCTURE_AFFORDANCES).sort()).toEqual(
      ["cottage", "depot", "gate", "market", "notice_board", "town_hall", "wall"]
    );
    for (const affordance of Object.values(STRUCTURE_AFFORDANCES)) {
      expect(typeof affordance.blocksOutgroup).toBe("boolean");
      expect(typeof affordance.isDropoff).toBe("boolean");
      expect(typeof affordance.infoHub).toBe("boolean");
      expect(affordance.warmthRadius).toBeGreaterThanOrEqual(0);
      expect(affordance.tradeBonus).toBeGreaterThanOrEqual(0);
    }
    expect(STRUCTURE_AFFORDANCES.wall.blocksOutgroup).toBe(true);
    expect(STRUCTURE_AFFORDANCES.gate.blocksOutgroup).toBe(false);
    expect(STRUCTURE_AFFORDANCES.cottage.isDropoff).toBe(true);
    expect(STRUCTURE_AFFORDANCES.depot.isDropoff).toBe(true);
    expect(STRUCTURE_AFFORDANCES.notice_board.infoHub).toBe(true);
    expect(STRUCTURE_AFFORDANCES.town_hall.infoHub).toBe(true);
    expect(STRUCTURE_AFFORDANCES.market.tradeBonus).toBeGreaterThan(0);

    expect(Object.keys(INVENTION_DEFINITIONS).sort()).toEqual(
      ["handcart", "lantern_post", "sluice_craft", "wayfinding"]
    );
    for (const definition of Object.values(INVENTION_DEFINITIONS)) {
      expect(definition.label.length).toBeGreaterThan(0);
      expect(definition.carryMultiplier).toBeGreaterThan(0);
      expect(definition.roadSpeedBonus).toBeGreaterThanOrEqual(0);
      expect(definition.fogDrainMultiplier).toBeGreaterThan(0);
      expect(definition.perceptionMultiplier).toBeGreaterThan(0);
      expect(definition.projectContributionMultiplier).toBeGreaterThan(0);
    }
    expect(INVENTION_DEFINITIONS.handcart).toMatchObject({
      carryMultiplier: 1.5,
      roadSpeedBonus: 0.18,
    });
    expect(INVENTION_DEFINITIONS.lantern_post.fogDrainMultiplier).toBe(0.5);
    expect(INVENTION_DEFINITIONS.wayfinding.perceptionMultiplier).toBe(1.35);
    expect(
      INVENTION_DEFINITIONS.sluice_craft.projectContributionMultiplier
    ).toBe(1.5);

    const state = createWorldSim({ seed: 42, agentsPerFaction: 1 });
    const agent = state.agents[0]!;
    expect(getAgentInventionModifiers(agent)).toEqual({
      carryMultiplier: 1,
      roadSpeedBonus: 0,
      fogDrainMultiplier: 1,
      perceptionMultiplier: 1,
      projectContributionMultiplier: 1,
    });
    expect(getAgentInventionModifiers(null)).toEqual(
      getAgentInventionModifiers(agent)
    );

    agent.inventions = {
      handcart: {
        kind: "handcart",
        discoveredAtTick: 0,
        source: "invented",
        visibility: "public",
        inventorId: agent.id,
      },
      lantern_post: {
        kind: "lantern_post",
        discoveredAtTick: 0,
        source: "invented",
        visibility: "public",
        inventorId: agent.id,
      },
      wayfinding: {
        kind: "wayfinding",
        discoveredAtTick: 0,
        source: "invented",
        visibility: "public",
        inventorId: agent.id,
      },
      sluice_craft: {
        kind: "sluice_craft",
        discoveredAtTick: 0,
        source: "invented",
        visibility: "public",
        inventorId: agent.id,
      },
    };
    expect(getAgentInventionModifiers(agent)).toMatchObject({
      carryMultiplier: 1.5,
      roadSpeedBonus: 0.18,
      fogDrainMultiplier: 0.5,
      perceptionMultiplier: 1.35,
      projectContributionMultiplier: 1.5,
    });
  });

  it("raises a border wall under low faction trust and blocks out-group movement", () => {
    const base = createWorldSim({ seed: 9, agentsPerFaction: 2 });
    isolateAgents(base);
    base.westResources = 2;
    base.westFood = 1.2;
    base.westMaterials = 0.8;
    for (const agent of base.agents.filter((a) => a.faction === "west")) {
      agent.outgroupTrust = -0.6;
    }
    const border = tileAt(base, 5, 3);
    border.owner = "west";
    border.strength = 0.7;
    border.fogDepth = 0.1;
    border.building = null;
    border.resource = "meadow";
    border.playerInfluence = "none";
    const enemyTile = tileAt(base, 6, 3);
    enemyTile.owner = "east";
    enemyTile.strength = 0.7;
    enemyTile.fogDepth = 0.1;
    enemyTile.building = null;
    enemyTile.resource = "meadow";
    enemyTile.playerInfluence = "none";

    const next = stepWorldSim(base, 1);
    const wallTile = tileAt(next, 5, 3);
    expect(wallTile.building).toBe("wall");
    expect(wallTile.owner).toBe("west");
    expect(
      next.chronicle.some(
        (entry) => entry.kind === "institution" && /wall/i.test(entry.headline)
      )
    ).toBe(true);
    expect(next.westMaterials).toBeLessThan(0.8);

    const eastAgent = next.agents.find((agent) => agent.faction === "east")!;
    eastAgent.x = 4;
    eastAgent.y = 3;
    eastAgent.targetX = 6;
    eastAgent.targetY = 3;
    eastAgent.energy = 1;
    eastAgent.intent = "explore";
    eastAgent.beliefs = {};
    const afterMove = stepWorldSim(next, 0.5);
    const eastAfter = afterMove.agents.find(
      (agent) => agent.id === eastAgent.id
    )!;
    expect(eastAfter.x).toBeLessThan(5);
    expect(tileAt(afterMove, 5, 3).building).toBe("wall");
    const wallIndex = 3 * afterMove.width + 5;
    expect(eastAfter.beliefs[wallIndex]?.perceivedBlocked).toBe(true);

    // An active raid rumor also raises a wall even while average trust is neutral.
    const rumorBase = createWorldSim({ seed: 13, agentsPerFaction: 1 });
    isolateAgents(rumorBase);
    rumorBase.westResources = 1;
    rumorBase.westFood = 0.2;
    rumorBase.westMaterials = 0.8;
    const westListener = rumorBase.agents.find(
      (agent) => agent.faction === "west"
    )!;
    westListener.rumors = [
      {
        id: "raid:test",
        kind: "raid",
        x: 6,
        y: 3,
        faction: "east",
        tick: 0,
        strength: 1,
        source: "east-1",
      },
    ];
    const rumorBorder = tileAt(rumorBase, 5, 3);
    rumorBorder.owner = "west";
    rumorBorder.strength = 0.65;
    rumorBorder.fogDepth = 0.1;
    rumorBorder.building = null;
    rumorBorder.resource = "meadow";
    rumorBorder.playerInfluence = "none";
    const rumorEnemy = tileAt(rumorBase, 6, 3);
    rumorEnemy.owner = "east";
    rumorEnemy.strength = 0.65;
    rumorEnemy.fogDepth = 0.1;
    rumorEnemy.building = null;
    rumorEnemy.resource = "meadow";
    rumorEnemy.playerInfluence = "none";
    const rumorNext = stepWorldSim(rumorBase, 1);
    expect(tileAt(rumorNext, 5, 3).building).toBe("wall");
  });

  it("reconciles an owned wall into a gate when a trusting agent comes near", () => {
    const base = createWorldSim({ seed: 31, agentsPerFaction: 2 });
    isolateAgents(base);
    base.westResources = 0;
    base.westFood = 0;
    base.westMaterials = 0;
    base.eastResources = 0;
    base.eastFood = 0;
    base.eastMaterials = 0;
    const wallTile = tileAt(base, 5, 3);
    wallTile.owner = "west";
    wallTile.strength = 0.75;
    wallTile.fogDepth = 0.1;
    wallTile.building = "wall";
    wallTile.resource = "meadow";
    wallTile.playerInfluence = "none";
    const westAgent = base.agents.find(
      (agent) => agent.faction === "west"
    )!;
    westAgent.outgroupTrust = 0.6;
    westAgent.x = 4.2;
    westAgent.y = 3;
    westAgent.targetX = 4;
    westAgent.targetY = 3;

    const next = stepWorldSim(base, 1);
    expect(tileAt(next, 5, 3).building).toBe("gate");
    expect(
      next.chronicle.some(
        (entry) => entry.kind === "cooperation" && /gate/i.test(entry.headline)
      )
    ).toBe(true);

    const eastAgent = next.agents.find((agent) => agent.faction === "east")!;
    eastAgent.x = 4.2;
    eastAgent.y = 3;
    eastAgent.targetX = 6;
    eastAgent.targetY = 3;
    eastAgent.energy = 1;
    eastAgent.intent = "explore";
    eastAgent.carriedResource = null;
    eastAgent.carriedAmount = 0;
    const afterCross = stepWorldSim(next, 1);
    const eastAfter = afterCross.agents.find(
      (agent) => agent.id === eastAgent.id
    )!;
    expect(eastAfter.x).toBeGreaterThan(5);
  });
});

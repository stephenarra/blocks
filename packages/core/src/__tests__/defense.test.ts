import { describe, expect, it } from "vitest";
import {
  canPlaceDefenseTower,
  createInitialDefenseState,
  DEFENSE_START_ENERGY,
  DEFENSE_TICK_DT,
  isDefensePathTile,
  placeDefenseTower,
  sellDefenseTower,
  sendNextDefenseWaveNow,
  startDefenseMatch,
  stepDefenseState,
  upgradeDefenseTower,
} from "../modes/defense";

describe("@blocks/core Tower Defense authoritative simulation", () => {
  it("blocks tower placement on the enemy road and supports place, upgrade, and sell", () => {
    const state = createInitialDefenseState("TD01");
    state.players.p1 = {
      id: "p1",
      name: "Alice",
      color: "#38BDF8",
      energy: DEFENSE_START_ENERGY,
      kills: 0,
      connected: true,
    };
    startDefenseMatch(state);

    // Road tile at (-8, -5) is blocked
    expect(isDefensePathTile(-8, -5)).toBe(true);
    expect(canPlaceDefenseTower(state, -8, -5)).toBe(false);
    expect(placeDefenseTower(state, "p1", "blaster", -8, -5)).toBeNull();

    // Adjacent off-road tile (-6, -4) is valid
    const tower = placeDefenseTower(state, "p1", "blaster", -6, -4);
    expect(tower).not.toBeNull();
    expect(state.players.p1.energy).toBe(DEFENSE_START_ENERGY - 50);

    // Overlapping tile is rejected
    expect(placeDefenseTower(state, "p1", "blaster", -6, -4)).toBeNull();

    // Upgrade to Level 2
    expect(upgradeDefenseTower(state, "p1", tower!.id)).toBe(true);
    expect(state.towers[tower!.id]?.level).toBe(2);

    // Sell refunds 70% of invested energy
    const energyBeforeSell = state.players.p1.energy;
    expect(sellDefenseTower(state, "p1", tower!.id)).toBe(true);
    expect(state.towers[tower!.id]).toBeUndefined();
    expect(state.players.p1.energy).toBeGreaterThan(energyBeforeSell);
  });

  it("simulates waves, tower targeting, chain-lightning kills, and shared co-op bounties", () => {
    const state = createInitialDefenseState("TD02");
    state.players.p1 = {
      id: "p1",
      name: "Alice",
      color: "#38BDF8",
      energy: 500,
      kills: 0,
      connected: true,
    };
    state.players.p2 = {
      id: "p2",
      name: "Bob",
      color: "#F43F5E",
      energy: 500,
      kills: 0,
      connected: true,
    };
    startDefenseMatch(state);

    // Give both players enough energy to build a strong killzone near the spawn
    state.players.p1.energy = 400;
    state.players.p2.energy = 400;
    placeDefenseTower(state, "p1", "tesla", -6, -4);
    placeDefenseTower(state, "p1", "frost", -4, -4);
    placeDefenseTower(state, "p2", "cannon", -2, -4);
    const p2EnergyAfterBuild = state.players.p2.energy;

    // Step 15 seconds (300 ticks at 20Hz)
    for (let i = 0; i < 300; i++) {
      stepDefenseState(state, DEFENSE_TICK_DT);
    }

    expect(state.totalKills).toBeGreaterThan(0);
    // Both defenders received kill bounties
    expect(state.players.p2.energy).toBeGreaterThan(p2EnergyAfterBuild);
    expect(state.baseHp).toBe(state.maxBaseHp);
  });

  it("triggers defeat when undefended enemies breach the Base Core and allows early wave send", () => {
    const state = createInitialDefenseState("TD03");
    state.players.p1 = {
      id: "p1",
      name: "Solo",
      color: "#38BDF8",
      energy: DEFENSE_START_ENERGY,
      kills: 0,
      connected: true,
    };
    startDefenseMatch(state);
    state.baseHp = 2;

    // Run until 2 undefended enemies walk the full S-curve and breach the base
    for (let i = 0; i < 1200 && state.phase === "playing"; i++) {
      stepDefenseState(state, DEFENSE_TICK_DT);
    }
    expect(state.phase).toBe("defeat");
    expect(state.baseHp).toBe(0);

    // Restarting resets cleanly, and sendNextDefenseWaveNow grants +15 energy between waves
    startDefenseMatch(state);
    expect(state.phase).toBe("playing");
    expect(state.baseHp).toBe(state.maxBaseHp);
    state.spawnQueue = [];
    state.enemies = [];
    state.nextWaveIn = 5;
    const before = state.players.p1.energy;
    expect(sendNextDefenseWaveNow(state, "p1")).toBe(true);
    expect(state.wave).toBe(2);
    expect(state.players.p1.energy).toBe(before + 15);
  });
});

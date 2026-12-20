import { describe, expect, it } from "vitest";
import { createWorldSim, stepWorldSim } from "@blocks/core";

import { villageTerritoryStatusFromWorldSim } from "../scene";

describe("scene WorldSim status projection", () => {
  it("exposes gossip, worn roads, topWhisper, and complementarity from WorldSimState", () => {
    const initial = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const status = villageTerritoryStatusFromWorldSim(initial);

    expect(status).toMatchObject({
      westSpecies: "otter",
      eastSpecies: "badger",
      westTiles: initial.westTileCount,
      eastTiles: initial.eastTileCount,
      tension: initial.tension,
      phase: initial.phase,
      winner: initial.winner,
      erasedCount: initial.erasedCount,
      gossipExchanges: initial.gossipExchanges,
      wornRoadCount: initial.wornRoadCount,
      topWhisper: initial.topWhisper,
      complementarity: initial.complementarity,
    });
    expect(status.topWhisper.length).toBeGreaterThan(0);

    let stepped = initial;
    for (let i = 0; i < 24; i += 1) {
      stepped = stepWorldSim(stepped, 1);
    }
    const next = villageTerritoryStatusFromWorldSim(stepped);
    expect(next.westTiles).toBe(stepped.westTileCount);
    expect(next.eastTiles).toBe(stepped.eastTileCount);
    expect(next.westTiles + next.eastTiles).toBeGreaterThan(
      initial.westTileCount + initial.eastTileCount
    );
    expect(next.gossipExchanges).toBe(stepped.gossipExchanges);
    expect(next.wornRoadCount).toBe(stepped.wornRoadCount);
    expect(next.topWhisper).toBe(stepped.topWhisper);
    expect(next.complementarity).toBe(stepped.complementarity);
  });
});

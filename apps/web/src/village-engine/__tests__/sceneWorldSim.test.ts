import { describe, expect, it } from "vitest";
import {
  createWorldSim,
  stepWorldSim,
  type ProjectProposal,
  type WorldSimState,
} from "@blocks/core";

import {
  cloneWorldSimAgent,
  villageTerritoryStatusFromWorldSim,
} from "../scene";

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
      noticeBoards: 0,
      townHalls: 0,
      markets: 0,
      walls: 0,
      gates: 0,
      boardPostsCount: initial.boardPostsCount,
      boardReadsCount: initial.boardReadsCount,
      activeProposals: 0,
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

  it("projects cloned chronicle entries and discovered invention counts", () => {
    const base = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const withChronicle: WorldSimState = {
      ...base,
      chronicle: [
        {
          id: "chronicle:12:invention:0",
          tick: 12,
          season: "bloom",
          kind: "invention",
          headline: "Pip invented a handcart after hauling loads along a worn road.",
        },
        {
          id: "chronicle:9:shock:0",
          tick: 9,
          season: "high_water",
          kind: "shock",
          headline: "A flash flood spills across the seam.",
        },
      ],
      inventionsDiscoveredCount: 3,
    };

    const status = villageTerritoryStatusFromWorldSim(withChronicle);
    expect(status.inventionsDiscoveredCount).toBe(3);
    expect(status.chronicle).toEqual(withChronicle.chronicle);
    expect(status.chronicle).not.toBe(withChronicle.chronicle);
    expect(status.chronicle[0]).not.toBe(withChronicle.chronicle[0]);
    withChronicle.chronicle[0]!.headline = "mutated";
    expect(status.chronicle[0]!.headline).toBe(
      "Pip invented a handcart after hauling loads along a worn road."
    );

    const shocked = stepWorldSim(base, 1, [
      { type: "trigger_shock", shock: "seam_bounty" },
    ]);
    const shockedStatus = villageTerritoryStatusFromWorldSim(shocked);
    expect(shockedStatus.chronicle.length).toBeGreaterThan(0);
    expect(shockedStatus.chronicle[0]?.kind).toBe("shock");
    expect(shockedStatus.chronicle.length).toBeLessThanOrEqual(24);
  });

  it("projects emergent institution and board readouts from WorldSimState", () => {
    const base = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const proposalBase: Omit<ProjectProposal, "id" | "kind" | "completed"> = {
      x: 6,
      y: 4,
      faction: "west",
      proposerId: base.agents[0]!.id,
      progress: 1,
      cost: 4,
      supporters: [base.agents[0]!.id],
      createdAtTick: 3,
    };
    const withInstitutions: WorldSimState = {
      ...base,
      tiles: base.tiles.map((tile, index) => {
        if (index === 0) return { ...tile, building: "notice_board" };
        if (index === 1) return { ...tile, building: "town_hall" };
        if (index === 2) return { ...tile, building: "market" };
        if (index === 3) return { ...tile, building: "wall" };
        if (index === 4) return { ...tile, building: "gate" };
        return tile;
      }),
      proposals: [
        { ...proposalBase, id: "p1", kind: "market", completed: false },
        { ...proposalBase, id: "p2", kind: "bridge", completed: true },
      ],
      boardPostsCount: 5,
      boardReadsCount: 9,
    };

    const status = villageTerritoryStatusFromWorldSim(withInstitutions);
    expect(status).toMatchObject({
      noticeBoards: 1,
      townHalls: 1,
      markets: 1,
      walls: 1,
      gates: 1,
      boardPostsCount: 5,
      boardReadsCount: 9,
      activeProposals: 1,
    });
  });

  it("clones selected agents into immutable snapshots", () => {
    const sim = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const source = sim.agents[0]!;
    const originalTrust = source.outgroupTrust;
    const originalReason = source.trace.reason;
    source.inventions = {
      handcart: {
        kind: "handcart",
        discoveredAtTick: 4,
        source: "invented",
        visibility: "secret",
        inventorId: source.id,
      },
      wayfinding: {
        kind: "wayfinding",
        discoveredAtTick: 7,
        source: "gossip",
        visibility: "trusted",
        inventorId: "other-agent",
      },
    };
    const snapshot = cloneWorldSimAgent(source);
    expect(snapshot).toEqual(source);
    expect(snapshot).not.toBe(source);
    expect(snapshot.beliefs).not.toBe(source.beliefs);
    expect(snapshot.rumors).not.toBe(source.rumors);
    expect(snapshot.inventions).not.toBe(source.inventions);
    expect(snapshot.inventions.handcart).not.toBe(source.inventions.handcart);
    expect(snapshot.inventions.wayfinding).not.toBe(source.inventions.wayfinding);
    expect(snapshot.friction).not.toBe(source.friction);
    expect(snapshot.trace).not.toBe(source.trace);
    expect(snapshot.trace.motiveScores).not.toBe(source.trace.motiveScores);
    expect(snapshot.temperament).not.toBe(source.temperament);

    source.inventions.handcart!.visibility = "public";
    source.inventions.handcart!.source = "board";
    expect(snapshot.inventions.handcart!.visibility).toBe("secret");
    expect(snapshot.inventions.handcart!.source).toBe("invented");

    const [firstKey] = Object.keys(source.beliefs);
    if (firstKey !== undefined) {
      const index = Number(firstKey);
      const clonedBelief = snapshot.beliefs[index]!;
      const sourceBelief = source.beliefs[index]!;
      expect(clonedBelief).not.toBe(sourceBelief);
      sourceBelief.learnedValue = -1;
      expect(clonedBelief.learnedValue).not.toBe(-1);
    }
    source.outgroupTrust = -0.9;
    source.trace.reason = "mutated";
    expect(snapshot.outgroupTrust).toBe(originalTrust);
    expect(snapshot.trace.reason).toBe(originalReason);
  });
});

import { describe, expect, it } from "vitest";

import { inspectWorldSim } from "../inspectWorldSim";
import { createWorldSim, stepWorldSim } from "../worldSim";

describe("inspectWorldSim", () => {
  it("is deterministic for the same seed and step count", () => {
    const seed = 42;
    const a = createWorldSim({ seed, westSpecies: "otter", eastSpecies: "badger" });
    const b = createWorldSim({ seed, westSpecies: "otter", eastSpecies: "badger" });

    expect(inspectWorldSim(a)).toEqual(inspectWorldSim(b));

    let steppedA = a;
    let steppedB = b;
    for (let i = 0; i < 12; i += 1) {
      steppedA = stepWorldSim(steppedA, 0.5);
      steppedB = stepWorldSim(steppedB, 0.5);
    }
    expect(inspectWorldSim(steppedA)).toEqual(inspectWorldSim(steppedB));
  });

  it("includes agents and building tiles after creation", () => {
    const base = createWorldSim({
      seed: 42,
      westSpecies: "otter",
      eastSpecies: "badger",
    });
    const initial = inspectWorldSim(base);
    expect(initial.population).toBe(base.agents.length);
    expect(initial.agents.length).toBe(base.agents.length);
    expect(initial.agents[0]).toMatchObject({
      id: base.agents[0]!.id,
      name: base.agents[0]!.name,
      species: "otter",
      faction: "west",
      intent: base.agents[0]!.intent,
      outgroupTrust: base.agents[0]!.outgroupTrust,
    });
    expect(initial.agents[0]!.trace.reason).toBe(base.agents[0]!.trace.reason);
    expect(initial.buildings).toEqual([]);

    const withBuilding = {
      ...base,
      tiles: base.tiles.map((tile, index) =>
        index === 0
          ? {
              ...tile,
              building: "cottage" as const,
              owner: "west" as const,
              scorch: 0.4,
            }
          : index === 1
            ? {
                ...tile,
                building: "ruin" as const,
                owner: "east" as const,
                burningUntilElapsed: base.elapsedSeconds + 2,
              }
            : tile
      ),
    };
    const inspected = inspectWorldSim(withBuilding);
    expect(inspected.buildings).toEqual([
      { x: 0, y: 0, kind: "cottage", owner: "west", scorch: 0.4 },
      { x: 1, y: 0, kind: "ruin", owner: "east", burning: true },
    ]);
  });

  it("is JSON-serializable without loss", () => {
    let state = createWorldSim({
      seed: 7,
      westSpecies: "rabbit",
      eastSpecies: "fox",
    });
    for (let i = 0; i < 8; i += 1) state = stepWorldSim(state, 0.5);
    const inspection = inspectWorldSim(state);
    const roundTripped = JSON.parse(JSON.stringify(inspection)) as unknown;
    expect(roundTripped).toEqual(inspection);
    expect(JSON.stringify(inspection)).not.toContain("undefined");
  });
});

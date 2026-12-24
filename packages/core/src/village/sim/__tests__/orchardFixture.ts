/**
 * Test-only orchard custom producer fixture.
 *
 * The orchard is just another site with metadata `kind` and the existing
 * `produce` rule. It deliberately lives in tests/fixtures only: no new site
 * kind, scheduler branch or production module is needed to run it.
 */
import {
  createProduceRule,
  createVillageSimState,
  createStoreRule,
  type VillageLayout,
  type VillageSimState,
} from "..";

export const VILLAGE_ORCHARD_LAYOUT: VillageLayout = {
  graph: {
    nodes: [{ id: "cell:0,0" }, { id: "cell:1,0" }, { id: "cell:2,0" }],
    edges: [
      {
        id: "edge:cell:0,0~cell:1,0",
        from: "cell:0,0",
        to: "cell:1,0",
        kind: "path",
        passable: true,
      },
      {
        id: "edge:cell:1,0~cell:2,0",
        from: "cell:1,0",
        to: "cell:2,0",
        kind: "path",
        passable: true,
      },
    ],
  },
  sites: [
    {
      id: "store",
      kind: "storehouse",
      nodeIds: ["cell:0,0"],
      rule: createStoreRule(),
    },
    {
      id: "orchard",
      kind: "orchard",
      nodeIds: ["cell:2,0"],
      rule: createProduceRule({
        workSeconds: 0.2,
        inputs: {},
        outputs: { apples: 1 },
      }),
    },
  ],
};

export function createVillageOrchardFixtureState(
  seed = 42
): VillageSimState {
  return createVillageSimState({
    seed,
    environment: {
      revision: 0,
      layout: VILLAGE_ORCHARD_LAYOUT,
      factors: {},
    },
    residents: [
      { id: "orchard-keeper", nodeId: "cell:0,0", homeNodeId: "cell:0,0", capacity: 1 },
    ],
    storeCargo: { apples: 0 },
    config: {
      edgeTravelSeconds: 0.05,
      hungerPerSecond: 0,
      targetStock: { apples: 1 },
    },
  });
}

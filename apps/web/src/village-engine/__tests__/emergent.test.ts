import { describe, expect, it } from "vitest";

import { injectVillageEmergentSites } from "../emergent";
import type { VillageLayout } from "@blocks/core";

function cellNode(x: number, z: number): string {
  return `cell:${x},${z}`;
}

describe("injectVillageEmergentSites", () => {
  it("places a berry grove in a short scout band from the settlement", () => {
    const nodes = [];
    const edges = [];
    const nodeCells = new Map<string, { x: number; z: number }>();
    const terrainKinds: string[][] = [];
    for (let z = 0; z <= 12; z += 1) {
      terrainKinds[z] = [];
      for (let x = 0; x <= 12; x += 1) {
        terrainKinds[z]![x] = "meadow";
        const id = cellNode(x, z);
        nodes.push({ id });
        nodeCells.set(id, { x, z });
        if (x > 0) {
          edges.push({
            id: `e:${x - 1},${z}-${x},${z}`,
            from: cellNode(x - 1, z),
            to: id,
            kind: "path" as const,
            passable: true,
          });
        }
        if (z > 0) {
          edges.push({
            id: `e:${x},${z - 1}-${x},${z}`,
            from: cellNode(x, z - 1),
            to: id,
            kind: "path" as const,
            passable: true,
          });
        }
      }
    }
    const layout: VillageLayout = {
      graph: { nodes, edges },
      sites: [
        {
          id: "home",
          kind: "home",
          nodeIds: [cellNode(2, 2)],
          rule: { type: "home", capacity: 2 },
        },
        {
          id: "store",
          kind: "storehouse",
          nodeIds: [cellNode(3, 2)],
          rule: { type: "store" },
        },
      ],
    };
    const injected = injectVillageEmergentSites({
      layout,
      nodeCells,
      terrainKinds,
    });
    const grove = injected.sites.find((site) => site.kind === "berry_grove");
    const hearth = injected.sites.find((site) => site.kind === "hearth");
    expect(grove).toBeTruthy();
    expect(hearth).toBeTruthy();
    const groveCell = nodeCells.get(grove!.nodeIds[0]!)!;
    const distance = Math.min(
      Math.abs(groveCell.x - 2) + Math.abs(groveCell.z - 2),
      Math.abs(groveCell.x - 3) + Math.abs(groveCell.z - 2)
    );
    expect(distance).toBeGreaterThanOrEqual(4);
    expect(distance).toBeLessThanOrEqual(8);
    expect(grove!.nodeIds[0]).not.toBe(hearth!.nodeIds[0]);
  });
});

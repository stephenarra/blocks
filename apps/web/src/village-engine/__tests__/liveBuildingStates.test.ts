import { describe, expect, it } from "vitest";

import { createVillageMeshLayer } from "../buildings";
import { resolveWorld } from "../resolve";
import { createVillageWorld } from "../world";

describe("live village mesh layer sim building states", () => {
  it("mounts scaffolding, ruin, scorch wear and burning fire on live buildings", () => {
    const layer = createVillageMeshLayer();
    try {
      const world = createVillageWorld(42);
      const state = world.getState();
      const plan = resolveWorld(state);
      const cottage = plan.buildings.find(
        (building) => building.kind === "cottage"
      );
      expect(cottage).toBeDefined();
      const building = cottage!;
      const key = `${building.x},${building.z}`;

      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "complete",
              wear: { age: 0.2, scorch: 0, overgrowth: 0.1 },
              season: "bloom",
            },
          ],
        ])
      );
      layer.setSeason("winter");
      layer.sync(state, plan);
      layer.update(0.1, 0.1, false);
      const container = layer.group.getObjectByName(`building-${building.id}`);
      expect(container).toBeDefined();
      expect(container!.getObjectByName("building-wear")).toBeDefined();

      // Sketchy active building -> scaffolding.
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "building",
              wear: { age: 0.2, scorch: 0, overgrowth: 0.2 },
              season: "high_water",
            },
          ],
        ])
      );
      expect(container!.getObjectByName("scaffolding")).toBeDefined();

      // Ruined -> rubble + overgrowth, scorched wear remains.
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "ruined",
              wear: { age: 0.8, scorch: 0.8, overgrowth: 0.7 },
              season: "high_water",
            },
          ],
        ])
      );
      expect(container!.getObjectByName("scaffolding")).toBeUndefined();
      expect(container!.getObjectByName("rubble-overgrowth")).toBeDefined();
      expect(container!.getObjectByName("building-wear")).toBeDefined();

      // Raid burning beat -> dynamic fire overlay, then back to ruin.
      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "burning",
              wear: { age: 0.8, scorch: 0.9, overgrowth: 0.7 },
              season: "bloom",
            },
          ],
        ])
      );
      const fire = container!.getObjectByName("fire-overlay");
      expect(fire).toBeDefined();
      expect(fire!.userData.dynamic).toBe(true);
      layer.update(0.1, 0.3, false);

      layer.setSimBuildingVisuals(
        new Map([
          [
            key,
            {
              lifecycle: "ruined",
              wear: { age: 0.8, scorch: 0.8, overgrowth: 0.7 },
              season: "bloom",
            },
          ],
        ])
      );
      expect(container!.getObjectByName("fire-overlay")).toBeUndefined();
      expect(container!.getObjectByName("rubble-overgrowth")).toBeDefined();
      layer.update(0.1, 0.5, false);
    } finally {
      layer.dispose();
      layer.dispose();
    }
  });
});

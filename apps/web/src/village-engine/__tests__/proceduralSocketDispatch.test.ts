import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { createVillageMaterialKit } from "../kit";
import {
  dispatchRecipeSockets,
  resolveActiveSockets,
} from "../buildings/procedural/proceduralSocketDispatch";
import { HARBOR_WORKSHOP_RECIPE } from "../buildings/procedural/proceduralRecipe";

describe("proceduralSocketDispatch", () => {
  it("skips upper-storey half-timber sockets until the upper storey is shown", () => {
    const sockets = resolveActiveSockets(HARBOR_WORKSHOP_RECIPE, "cottage", {
      hasLeadedWindows: true,
      showRoof: true,
      showUpperTimber: false,
    });
    expect(sockets.some((socket) => socket.kind === "half-timber")).toBe(false);
    expect(sockets.some((socket) => socket.kind === "corner-quoins")).toBe(true);
  });

  it("mounts architectural part groups for a complete workshop recipe", () => {
    const parent = new THREE.Group();
    const kit = createVillageMaterialKit();
    try {
      const layout = {
        bodyWidth: 0.86,
        bodyDepth: 0.76,
        frontZ: 0.38,
        eaveY: 0.8,
        roofWidth: 0.92,
        roofHeight: 0.36,
        roofDepth: 0.82,
        chimneyX: 0.24,
      };
      dispatchRecipeSockets(
        parent,
        kit,
        HARBOR_WORKSHOP_RECIPE,
        layout,
        {
          seed: 42,
          hasLeadedWindows: true,
          showRoof: true,
          showUpperTimber: true,
          housingTier: "cottage",
        }
      );
      expect(parent.getObjectByName("recipe-sockets")).not.toBeNull();
      let meshCount = 0;
      parent.traverse((node) => {
        if (node.type === "Mesh") meshCount += 1;
      });
      expect(meshCount).toBeGreaterThan(20);
    } finally {
      kit.dispose();
    }
  });
});

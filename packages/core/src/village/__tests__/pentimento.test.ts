import { describe, expect, it } from "vitest";
import {
  PENTIMENTO_MAX_STAINS,
  PENTIMENTO_PIGMENT_HEX,
  PentimentoStainSchema,
  VillageWorldSchema,
  addPentimentoStain,
  applyVillageCommand,
  clearPentimentoStainsAt,
  createStarterVillage,
  decodeVillageWorld,
  encodeVillageWorld,
  pentimentoPigmentHex,
  recordRemovedBuildingsAsPentimento,
  type PentimentoStain,
  type VillageBuilding,
  type VillageWorld,
} from "../../index";

const worldWithBuilding = (
  world: VillageWorld,
  building: VillageBuilding
): VillageWorld => ({
  ...world,
  buildings: { ...world.buildings, [building.id]: building },
});

const idWorld = (): VillageWorld => createStarterVillage("meadow_island", 7);

describe("pentimento core rules", () => {
  it("records a muted watercolor stain when a building is removed", () => {
    const base = idWorld();
    const building = base.buildings.cottage_west!;
    const removed = applyVillageCommand(base, {
      type: "remove_building",
      id: building.id,
    });

    expect(removed.buildings[building.id]).toBeUndefined();
    const stains = removed.pentimentoStains ?? [];
    expect(stains).toHaveLength(1);
    expect(stains[0]).toMatchObject({
      x: building.gx,
      z: building.gz,
      kind: "cottage",
      pigmentHex: PENTIMENTO_PIGMENT_HEX.cottage,
      createdTick: 1,
    });
    expect(stains[0]!.id).toContain("pentimento_");
    expect(stains[0]!.pigmentHex).toMatch(/^#[0-9a-f]{6}$/);
    // Pure command: the input world is untouched.
    expect(base.pentimentoStains).toBeUndefined();
    expect(VillageWorldSchema.parse(removed)).toEqual(removed);
  });

  it("uses a different muted pigment for each building kind and ignores missing ids", () => {
    const base = idWorld();
    const expectedKinds = [
      ["cottage", "cottage_garden"],
      ["market", "market_east"],
      ["mill", "mill_east"],
    ] as const;
    for (const [kind, id] of expectedKinds) {
      const building = base.buildings[id]!;
      const removed = applyVillageCommand(base, {
        type: "remove_building",
        id,
      });
      const stain = removed.pentimentoStains![0]!;
      expect(stain.kind).toBe(kind);
      expect(stain.pigmentHex).toBe(pentimentoPigmentHex(kind));
      expect(stain.pigmentHex).toBe(
        PENTIMENTO_PIGMENT_HEX[
          kind as keyof typeof PENTIMENTO_PIGMENT_HEX
        ]
      );
      expect(building.gx).toBe(stain.x);
      expect(building.gz).toBe(stain.z);
    }

    expect(pentimentoPigmentHex("town_center")).toBe(
      PENTIMENTO_PIGMENT_HEX.town_center
    );
    expect(pentimentoPigmentHex("tower")).toBe(PENTIMENTO_PIGMENT_HEX.tower);
    const hexes = new Set(Object.values(PENTIMENTO_PIGMENT_HEX));
    expect(hexes.size).toBe(Object.keys(PENTIMENTO_PIGMENT_HEX).length);

    const unchanged = applyVillageCommand(base, {
      type: "remove_building",
      id: "not-a-building",
    });
    expect(unchanged.pentimentoStains).toBeUndefined();
  });

  it("records a stain when terrain painting removes a building", () => {
    const base = idWorld();
    const building = base.buildings.cottage_garden!;
    const next = applyVillageCommand(base, {
      type: "paint_terrain",
      cells: [{ gx: building.gx, gz: building.gz }],
      terrain: "water",
    });
    expect(next.buildings[building.id]).toBeUndefined();
    expect(next.pentimentoStains).toEqual([
      expect.objectContaining({
        x: building.gx,
        z: building.gz,
        kind: "cottage",
        pigmentHex: PENTIMENTO_PIGMENT_HEX.cottage,
      }),
    ]);
  });

  it("covers a stain when a new building is placed on the same cell", () => {
    const base = idWorld();
    const building = base.buildings.cottage_west!;
    const demolished = applyVillageCommand(base, {
      type: "remove_building",
      id: building.id,
    });
    expect(demolished.pentimentoStains).toHaveLength(1);

    const rebuilt = applyVillageCommand(demolished, {
      type: "place_building",
      id: "rebuilt_cottage",
      gx: building.gx,
      gz: building.gz,
      kind: "cottage",
      color: "sage",
    });
    expect(rebuilt.buildings.rebuilt_cottage).toBeDefined();
    expect(rebuilt.pentimentoStains).toBeUndefined();
  });

  it("leaves stains elsewhere alone when a new building is placed", () => {
    const base = idWorld();
    const removed = applyVillageCommand(base, {
      type: "remove_building",
      id: "market_east",
    });
    const placed = applyVillageCommand(removed, {
      type: "place_building",
      id: "east_cottage",
      gx: 6,
      gz: 7,
      kind: "cottage",
      color: "sage",
    });
    expect(placed.pentimentoStains).toHaveLength(1);
    expect(placed.pentimentoStains![0]).toMatchObject({ kind: "market" });
  });

  it("clears cells directly with clearPentimentoStainsAt", () => {
    let stains: readonly PentimentoStain[] = [];
    stains = addPentimentoStain(stains, { x: 1, z: 2, kind: "cottage" });
    stains = addPentimentoStain(stains, { x: 3, z: 4, kind: "market" });
    expect(clearPentimentoStainsAt(stains, 1, 2)).toEqual([stains[1]]);
    expect(clearPentimentoStainsAt(stains, 9, 9)).toEqual(stains);
  });

  it("caps the stain record at the newest 16, evicting the oldest", () => {
    let stains: readonly PentimentoStain[] = [];
    for (let index = 0; index < PENTIMENTO_MAX_STAINS + 5; index += 1) {
      stains = addPentimentoStain(stains, {
        x: index,
        z: 0,
        kind: "cottage",
      });
    }
    expect(PENTIMENTO_MAX_STAINS).toBe(16);
    expect(stains).toHaveLength(PENTIMENTO_MAX_STAINS);
    expect(stains.map((stain) => stain.x)).toEqual(
      Array.from({ length: PENTIMENTO_MAX_STAINS }, (_, offset) => offset + 5)
    );
    const ticks = stains.map((stain) => stain.createdTick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
    expect(new Set(stains.map((stain) => stain.id)).size).toBe(
      PENTIMENTO_MAX_STAINS
    );
  });

  it("is deterministic and layers one stain per cell", () => {
    const first = addPentimentoStain([], { x: 4, z: 8, kind: "mill" });
    const second = addPentimentoStain([], { x: 4, z: 8, kind: "mill" });
    expect(first).toEqual(second);

    const repeated = addPentimentoStain(first, { x: 4, z: 8, kind: "mill" });
    expect(repeated).toBe(first);
    expect(repeated).toHaveLength(1);

    const rebuiltThenLost = addPentimentoStain(repeated, {
      x: 4,
      z: 8,
      kind: "tower",
    });
    expect(rebuiltThenLost).toHaveLength(1);
    expect(rebuiltThenLost[0]).toMatchObject({
      x: 4,
      z: 8,
      kind: "tower",
      pigmentHex: PENTIMENTO_PIGMENT_HEX.tower,
      createdTick: 2,
    });
    expect(PentimentoStainSchema.parse(rebuiltThenLost[0])).toEqual(
      rebuiltThenLost[0]
    );
  });

  it("records a stain when undo removes a building, and clears it when restored", () => {
    const base = idWorld();
    const placed: VillageBuilding = {
      id: "fresh_cottage",
      gx: 6,
      gz: 7,
      kind: "cottage",
      color: "sage",
      floors: 1,
      roofStyle: "gable",
      rotation: 0,
    };
    const beforeUndo = worldWithBuilding(base, placed);
    const afterUndo = recordRemovedBuildingsAsPentimento(beforeUndo, base);
    expect(afterUndo.pentimentoStains).toEqual([
      expect.objectContaining({
        x: placed.gx,
        z: placed.gz,
        kind: "cottage",
        pigmentHex: PENTIMENTO_PIGMENT_HEX.cottage,
      }),
    ]);
    // Inputs are not mutated.
    expect(base.pentimentoStains).toBeUndefined();
    expect(beforeUndo.pentimentoStains).toBeUndefined();

    // Repeated undo reconciliation keeps one stable stain.
    const again = recordRemovedBuildingsAsPentimento(beforeUndo, afterUndo);
    expect(again.pentimentoStains).toHaveLength(1);
    expect(again.pentimentoStains![0]!.id).toBe(
      afterUndo.pentimentoStains![0]!.id
    );

    // Restoring the building covers the stain.
    const restored = recordRemovedBuildingsAsPentimento(
      afterUndo,
      worldWithBuilding(afterUndo, placed)
    );
    expect(restored.pentimentoStains).toBeUndefined();
  });

  it("round-trips the stain record through the Yjs village codec", () => {
    const base = idWorld();
    const removed = applyVillageCommand(base, {
      type: "remove_building",
      id: "market_east",
    });
    const decoded = decodeVillageWorld(encodeVillageWorld(removed));
    expect(decoded?.pentimentoStains).toEqual(removed.pentimentoStains);
  });

  it("replaces a different building on the same cell without a stale ghost", () => {
    const base = idWorld();
    const removed = applyVillageCommand(base, {
      type: "remove_building",
      id: "mill_east",
    });
    const replaced = applyVillageCommand(removed, {
      type: "place_building",
      id: "new_market",
      gx: 14,
      gz: 13,
      kind: "market",
      color: "ochre",
    });
    expect(replaced.pentimentoStains).toBeUndefined();
  });
});

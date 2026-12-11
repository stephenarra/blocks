import { describe, expect, it } from "vitest";
import {
  applyCommand,
  applyCommandsToYDoc,
  CommandSchema,
  createDefaultSceneState,
  createEmptyYDoc,
  decodeSceneState,
  DEFAULT_LAYER_ID,
  describeCatalogForLLM,
  encodeSceneForLLM,
  encodeYDoc,
  inspectSceneDiagnostics,
  querySceneBounds,
  readSceneStateFromYDoc,
} from "../index";

describe("LLM scene codec and batch YDoc executor", () => {
  it("encodes an empty scene compactly", () => {
    const state = createDefaultSceneState();
    const summary = encodeSceneForLLM(state);

    expect(summary.version).toBe(3);
    expect(summary.stats.totalParts).toBe(0);
    expect(summary.stats.visibleParts).toBe(0);
    expect(summary.stats.occupiedBounds).toBeNull();
    expect(summary.parts).toEqual([]);
    expect(summary.partsIncluded).toBe(0);
    expect(summary.partsTruncated).toBe(false);
    expect(summary.layers).toHaveLength(1);
    expect(summary.layers[0]?.id).toBe(DEFAULT_LAYER_ID);
  });

  it("auto-includes compact parts for small scenes and omits default rot/scale", () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      kind: "cube",
      color: "#FF0000",
      material: "matte",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(state, {
      type: "add_parts",
      positions: [[0.75, 0.5, -0.5]],
      kind: "wedge",
      color: "#38BDF8",
      material: "glossy",
      rotation: [0, 1, 0],
      scale: [0.5, 0.5, 0.5],
      label: "FIN1",
      decal: "shark_gills",
      behaviors: [{ type: "spinner", config: { spinTorque: 8 } }],
      layer: DEFAULT_LAYER_ID,
    });

    const summary = encodeSceneForLLM(state);
    expect(summary.partsIncluded).toBe(2);
    expect(summary.partsTruncated).toBe(false);
    expect(summary.parts).toHaveLength(2);
    expect(summary.stats.occupiedBounds).toEqual({
      min: [0, 0, -0.5],
      max: [0.75, 0.5, 0],
    });

    const first = summary.parts?.find((p) => p.kind === "cube");
    expect(first).toBeDefined();
    expect(first?.rot).toBeUndefined();
    expect(first?.scale).toBeUndefined();
    expect(first?.label).toBeUndefined();
    expect(first?.decal).toBeUndefined();
    expect(first?.behaviors).toBeUndefined();

    const second = summary.parts?.find((p) => p.kind === "wedge");
    expect(second).toMatchObject({
      pos: [0.75, 0.5, -0.5],
      kind: "wedge",
      color: "#38BDF8",
      mat: "glossy",
      rot: [0, 1, 0],
      scale: [0.5, 0.5, 0.5],
      label: "FIN1",
      decal: "shark_gills",
      behaviors: [{ type: "spinner", config: { spinTorque: 8 } }],
    });
  });

  it("truncates large scenes in auto mode with a hint and supports layer filtering / includeParts", () => {
    const state = createDefaultSceneState();
    applyCommand(state, { type: "add_layer", id: "detail", name: "Detail" });

    for (let i = 0; i < 6; i++) {
      applyCommand(state, {
        type: "add_parts",
        positions: [[i, 0, 0]],
        color: "#EF4444",
        layer: DEFAULT_LAYER_ID,
      });
    }
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, 1, 0]],
      color: "#22C55E",
      layer: "detail",
    });

    const autoTruncated = encodeSceneForLLM(state, { maxParts: 5 });
    expect(autoTruncated.parts).toBeUndefined();
    expect(autoTruncated.partsIncluded).toBe(0);
    expect(autoTruncated.partsTruncated).toBe(true);
    expect(autoTruncated.hint).toContain("query_bounds");

    const filteredLayer = encodeSceneForLLM(state, {
      maxParts: 5,
      layer: "detail",
    });
    expect(filteredLayer.partsIncluded).toBe(1);
    expect(filteredLayer.partsTruncated).toBe(false);
    expect(filteredLayer.parts?.[0]?.color).toBe("#22C55E");

    const includeAll = encodeSceneForLLM(state, {
      maxParts: 5,
      includeParts: "all",
    });
    expect(includeAll.partsIncluded).toBe(7);
    expect(includeAll.partsTruncated).toBe(false);
    expect(includeAll.parts).toHaveLength(7);

    const includeNone = encodeSceneForLLM(state, { includeParts: "none" });
    expect(includeNone.parts).toBeUndefined();
    expect(includeNone.partsIncluded).toBe(0);
    expect(includeNone.partsTruncated).toBe(true);
  });

  it("queries 3D bounds including sub-grid parts, respects hidden layers, and includes attached wires", () => {
    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_layer",
      id: "hidden_layer",
      name: "Hidden",
    });
    applyCommand(state, {
      type: "add_parts",
      positions: [
        [0, 0, 0],
        [1.25, 0.5, 1.5],
        [5, 0, 5],
      ],
      color: "#3B82F6",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, 1, 0]],
      color: "#F97316",
      layer: "hidden_layer",
    });

    const partIds = Object.keys(state.parts);
    const inBoxIds = partIds.filter(
      (id) =>
        state.parts[id]!.position[0] <= 2 &&
        state.parts[id]!.layer === DEFAULT_LAYER_ID
    );
    const outBoxId = partIds.find((id) => state.parts[id]!.position[0] === 5)!;

    applyCommand(state, {
      type: "add_wire",
      id: "w_inside",
      fromPartId: inBoxIds[0]!,
      toPartId: outBoxId,
      kind: "signal",
    });
    applyCommand(state, {
      type: "update_layer",
      id: "hidden_layer",
      patch: { visible: false },
    });

    const visibleResult = querySceneBounds(state, {
      min: [-1, -1, -1],
      max: [2, 2, 2],
    });
    expect(visibleResult.totalMatched).toBe(2);
    expect(visibleResult.parts.map((p) => p.pos)).toEqual([
      [0, 0, 0],
      [1.25, 0.5, 1.5],
    ]);
    expect(visibleResult.wires.map((w) => w.id)).toEqual(["w_inside"]);

    const includingHidden = querySceneBounds(
      state,
      { min: [-1, -1, -1], max: [2, 2, 2] },
      { visibleOnly: false }
    );
    expect(includingHidden.totalMatched).toBe(3);
  });

  it("describes the full part/material/decal/behavior/stamp catalog and diagnostics", () => {
    const catalog = describeCatalogForLLM();
    expect(catalog.conventions.defaultLayerId).toBe(DEFAULT_LAYER_ID);
    expect(
      catalog.partKindsByCategory.shape.some((p) => p.kind === "cube")
    ).toBe(true);
    expect(
      catalog.partKindsByCategory.functional.some((p) => p.kind === "thruster")
    ).toBe(true);
    expect(
      catalog.partKindsByCategory.circuit.some((p) => p.kind === "and_gate")
    ).toBe(true);
    expect(
      catalog.partKindsByCategory.decor.some((p) => p.kind === "dorsal_fin")
    ).toBe(true);
    expect(catalog.materials.map((m) => m.id)).toContain("emissive");
    expect(catalog.palettes.map((family) => family.id)).toEqual([
      "toy",
      "plaster",
      "harbor",
      "night",
    ]);
    expect(catalog.conventions.colorPalette.toLowerCase()).toContain(
      "curated palette"
    );
    const paletteHexes = new Set(
      catalog.palettes.flatMap((family) =>
        family.swatches.map((swatch) => swatch.hex.toLowerCase())
      )
    );
    const toyAndPlasterHexes = new Set(
      catalog.palettes
        .filter((family) => family.id === "toy" || family.id === "plaster")
        .flatMap((family) =>
          family.swatches.map((swatch) => swatch.hex.toLowerCase())
        )
    );
    for (const family of catalog.palettes) {
      expect(family.swatches.length).toBeGreaterThanOrEqual(6);
      expect(family.swatches.length).toBeLessThanOrEqual(8);
      for (const swatch of family.swatches) {
        expect(swatch.hex).toMatch(/^#[0-9a-fA-F]{6}$/);
        expect(swatch.name.length).toBeGreaterThan(0);
        expect(swatch.finish.length).toBeGreaterThan(0);
        expect(swatch.material.length).toBeGreaterThan(0);
        expect(paletteHexes.has(swatch.hex.toLowerCase())).toBe(true);
      }
    }
    for (const example of [
      catalog.commandExamples.fill_box,
      catalog.commandExamples.paint_box,
      catalog.commandExamples.add_parts,
    ]) {
      expect(toyAndPlasterHexes.has(example.color.toLowerCase())).toBe(true);
      expect(["#4a5568", "#00f5ff"]).not.toContain(example.color.toLowerCase());
      const swatch = catalog.palettes
        .flatMap((family) => family.swatches)
        .find(
          (entry) => entry.hex.toLowerCase() === example.color.toLowerCase()
        );
      expect(example.material).toBe(swatch?.material);
    }
    expect(catalog.conventions.proportionQuantum).toBe(0.25);
    expect(catalog.conventions.proportionPresets.map((preset) => preset.id)).toEqual([
      "brick",
      "plate",
      "slab",
      "panel",
      "post",
      "beam",
      "arch",
      "slope",
    ]);
    expect(catalog.conventions.proportions).toContain("Q = 0.25");
    expect(catalog.conventions.scale).toContain("plate");
    expect(catalog.commandExamples.add_plate).toMatchObject({
      kind: "plate",
      positions: [[0, -0.375, 0]],
      scale: [1, 0.25, 1],
    });
    expect(catalog.commandExamples.add_panel).toMatchObject({
      kind: "cube",
      positions: [[-0.375, 0, 0]],
      scale: [0.25, 1, 1],
    });
    expect(catalog.decals?.map((d) => d.id)).toContain("shark_gills");
    expect(catalog.behaviors?.map((b) => b.type)).toContain("patrol");
    expect(catalog.stamps?.length).toBeGreaterThan(0);

    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 0]],
      kind: "cockpit",
      color: "#38BDF8",
      layer: DEFAULT_LAYER_ID,
    });
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, 0, 1]],
      kind: "thruster",
      color: "#F97316",
      layer: DEFAULT_LAYER_ID,
    });

    const diag = inspectSceneDiagnostics(state);
    expect(diag.totalParts).toBe(2);
    expect(diag.vehicleDiagnosticsApplicable).toBe(true);
    expect(diag.structural.groundedPartCount).toBe(2);
    expect(diag.structural.floatingPartCount).toBe(0);
    expect(diag.ship?.coreId).toBeTruthy();
    expect(diag.contraption?.thrusterCount).toBe(1);
    expect(diag.coach?.patches.length).toBeGreaterThanOrEqual(0);
  });

  it("supports inclusive integer from/to box commands aligned with add_parts and detects floating parts", () => {
    expect(
      CommandSchema.safeParse({
        type: "fill_box",
        color: "#ffffff",
        layer: DEFAULT_LAYER_ID,
      }).success
    ).toBe(false);

    expect(
      CommandSchema.safeParse({
        type: "fill_box",
        from: [-1, 0, -1],
        to: [1, 2, 1],
        color: "#4a5568",
        layer: DEFAULT_LAYER_ID,
      }).success
    ).toBe(true);

    const state = createDefaultSceneState();
    applyCommand(state, {
      type: "fill_box",
      from: [-1, 0, -1],
      to: [1, 2, 1],
      color: "#4a5568",
      layer: DEFAULT_LAYER_ID,
    });
    // Hollow out interior + doorway
    applyCommand(state, {
      type: "erase_box",
      from: [0, 1, 0],
      to: [0, 1, 1],
    });
    // Paint roof
    applyCommand(state, {
      type: "paint_box",
      from: [-1, 2, -1],
      to: [1, 2, 1],
      color: "#00f5ff",
      material: "emissive",
    });
    // Add a rooftop beacon on the exact same integer grid
    applyCommand(state, {
      type: "add_parts",
      positions: [[0, 3, 0]],
      kind: "cube",
      color: "#ff00ff",
      material: "emissive",
      layer: DEFAULT_LAYER_ID,
    });

    const groundedDiag = inspectSceneDiagnostics(state);
    expect(groundedDiag.vehicleDiagnosticsApplicable).toBe(false);
    expect(groundedDiag.ship).toBeUndefined();
    expect(groundedDiag.structural.floatingPartCount).toBe(0);
    expect(groundedDiag.structural.componentCount).toBe(1);
    expect(groundedDiag.structural.groundedPartCount).toBe(
      groundedDiag.totalParts
    );

    // Add a genuinely floating block
    applyCommand(state, {
      type: "add_parts",
      positions: [[5, 4, 5]],
      kind: "cube",
      color: "#facc15",
      layer: DEFAULT_LAYER_ID,
    });

    const floatingDiag = inspectSceneDiagnostics(state);
    expect(floatingDiag.structural.floatingPartCount).toBe(1);
    expect(floatingDiag.structural.floatingComponentCount).toBe(1);
    expect(floatingDiag.structural.floatingSample).toHaveLength(1);
    expect(floatingDiag.structural.floatingSample[0]?.pos).toEqual([5, 4, 5]);

    const shapeCatalog = describeCatalogForLLM({ category: "shape" });
    expect(shapeCatalog.partKindsByCategory.shape.length).toBeGreaterThan(0);
    expect(shapeCatalog.partKindsByCategory.functional).toHaveLength(0);
    expect(shapeCatalog.conventions.shapeOrientations.wedge).toContain("ry=0");
    expect(shapeCatalog.commandExamples.fill_box.from).toEqual([-3, 0, -3]);
    expect(shapeCatalog.palettes).toHaveLength(4);

    const stacked = createDefaultSceneState();
    for (const y of [-0.375, -0.125, 0.125, 0.375]) {
      applyCommand(stacked, {
        type: "add_parts",
        positions: [[0, y, 0]],
        kind: "plate",
        scale: [1, 0.25, 1],
        color: "#38BDF8",
        layer: DEFAULT_LAYER_ID,
      });
    }
    applyCommand(stacked, {
      type: "add_parts",
      positions: [[4, 3, 4]],
      kind: "plate",
      scale: [1, 0.25, 1],
      color: "#FACC15",
      layer: DEFAULT_LAYER_ID,
    });
    const plateDiag = inspectSceneDiagnostics(stacked);
    expect(plateDiag.structural.componentCount).toBe(2);
    expect(plateDiag.structural.groundedPartCount).toBe(4);
    expect(plateDiag.structural.floatingPartCount).toBe(1);
    expect(plateDiag.structural.floatingSample[0]?.pos).toEqual([4, 3, 4]);
  });

  it("validates add_parts with label + behaviors and applies batches atomically in one Yjs transaction", () => {
    const parsed = CommandSchema.safeParse({
      type: "add_parts",
      positions: [[0, 0, 0]],
      color: "#FACC15",
      layer: DEFAULT_LAYER_ID,
      label: "BOT1",
      behaviors: [{ type: "patrol", config: { speed: 6 } }],
    });
    expect(parsed.success).toBe(true);

    const ydoc = createEmptyYDoc();
    let txCount = 0;
    ydoc.on("afterTransaction", () => {
      txCount += 1;
    });

    let seq = 0;
    const batch = applyCommandsToYDoc(
      ydoc,
      [
        { type: "add_layer", id: "layer_ai", name: "AI Layer" },
        {
          type: "add_parts",
          positions: [
            [0, 0, 0],
            [2, 0, 0],
            [4, 0, 0],
          ],
          kind: "cube",
          color: "#3B82F6",
          layer: "layer_ai",
          label: "NODE",
          behaviors: [{ type: "patrol", config: { speed: 4 } }],
        },
        {
          type: "update_parts",
          ids: ["id_2"],
          patch: { color: "#EF4444", material: "emissive" },
        },
        {
          type: "remove_parts",
          ids: ["id_3"],
        },
        {
          type: "add_wire",
          id: "wire_1",
          fromPartId: "id_1",
          toPartId: "id_2",
          kind: "signal",
        },
      ],
      {
        generateId: () => `id_${++seq}`,
        origin: "mcp",
      }
    );

    expect(txCount).toBe(1);
    expect(batch.changed).toBe(true);
    expect(batch.appliedCount).toBe(5);
    expect(batch.createdLayerIds).toEqual(["layer_ai"]);
    expect(batch.createdPartIds).toEqual(["id_1", "id_2", "id_3"]);
    expect(batch.updatedPartIds).toEqual(["id_2"]);
    expect(batch.removedPartIds).toEqual(["id_3"]);
    expect(batch.createdWireIds).toEqual(["wire_1"]);

    const roundTrip = decodeSceneState(encodeYDoc(ydoc));
    expect(roundTrip.layers.layer_ai?.name).toBe("AI Layer");
    expect(roundTrip.parts.id_1?.label).toBe("NODE");
    expect(roundTrip.parts.id_1?.behaviors).toEqual([
      { type: "patrol", config: { speed: 4 } },
    ]);
    expect(roundTrip.parts.id_2?.color).toBe("#EF4444");
    expect(roundTrip.parts.id_2?.material).toBe("emissive");
    expect(roundTrip.parts.id_3).toBeUndefined();
    expect(roundTrip.wires?.wire_1?.fromPartId).toBe("id_1");

    const resetBatch = applyCommandsToYDoc(
      ydoc,
      [
        { type: "reset_scene" },
        {
          type: "add_parts",
          positions: [[0, 0, 0]],
          color: "#10B981",
          layer: DEFAULT_LAYER_ID,
        },
      ],
      { origin: "mcp" }
    );
    expect(resetBatch.changed).toBe(true);
    const afterReset = readSceneStateFromYDoc(ydoc);
    expect(Object.keys(afterReset.parts)).toHaveLength(1);
    expect(Object.values(afterReset.parts)[0]?.color).toBe("#10B981");
    expect(Object.keys(afterReset.wires ?? {})).toHaveLength(0);

    ydoc.destroy();
  });
});

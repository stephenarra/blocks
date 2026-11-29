import { describe, expect, it } from "vitest";
import {
  CIRCUIT_PART_KINDS,
  createDefaultPart,
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  exportSceneToNetlist,
  exportSceneToVox,
  getPartDefinition,
  importLDrawToScene,
  importNetlistToScene,
  importVoxToScene,
  migrateSceneState,
  SCENE_SCHEMA_VERSION,
  SHAPED_PART_KINDS,
} from "../index";

describe("SceneState v3 migration & expanded part catalog", () => {
  it("migrates a legacy v2 SceneState cleanly to v3", () => {
    const legacyV2 = {
      version: 2,
      bounds: { min: [-8, 0, -8], max: [8, 16, 8] },
      parts: {
        p1: {
          position: [0, 0, 0],
          color: "#FF0000",
          layer: DEFAULT_LAYER_ID,
          kind: "switch",
          material: "glossy",
          rotation: [0, 0, 0],
        },
        p2: {
          position: [2, 0, 0],
          color: "#FACC15",
          layer: DEFAULT_LAYER_ID,
          kind: "lamp",
          material: "emissive",
          rotation: [0, 0, 0],
        },
      },
      assemblies: {},
      wires: {
        w1: { id: "w1", fromPartId: "p1", toPartId: "p2" },
      },
      layers: { [DEFAULT_LAYER_ID]: { name: "Layer 1", visible: true } },
      layerOrder: [DEFAULT_LAYER_ID],
    };

    const migrated = migrateSceneState(legacyV2);
    expect(migrated.version).toBe(SCENE_SCHEMA_VERSION);
    expect(migrated.version).toBe(3);
    expect(Object.keys(migrated.parts)).toEqual(["p1", "p2"]);
    expect(migrated.wires?.w1?.kind).toBe("signal");
    expect(migrated.wires?.w1?.fromPartId).toBe("p1");
    expect(migrated.wires?.w1?.toPartId).toBe("p2");
  });

  it("registers all expanded LEGO/engineering shapes and circuit parts", () => {
    for (const kind of SHAPED_PART_KINDS) {
      expect(getPartDefinition(kind).kind).toBe(kind);
    }
    for (const kind of CIRCUIT_PART_KINDS) {
      const def = getPartDefinition(kind);
      expect(def.kind).toBe(kind);
      expect(def.category).toBe("circuit");
      expect(def.ports && def.ports.length > 0).toBe(true);
    }
  });
});

describe("MagicaVoxel (.vox) codec", () => {
  it("round-trips coordinates, colors, and MATL materials", () => {
    const scene = createDefaultSceneState();
    scene.parts["a"] = createDefaultPart({
      position: [0, 0, 0],
      color: "#FF3366",
      layer: DEFAULT_LAYER_ID,
      material: "matte",
    });
    scene.parts["b"] = createDefaultPart({
      position: [1, 2, -1],
      color: "#38BDF8",
      layer: DEFAULT_LAYER_ID,
      material: "glass",
    });
    scene.parts["c"] = createDefaultPart({
      position: [-1, 1, 2],
      color: "#FACC15",
      layer: DEFAULT_LAYER_ID,
      material: "emissive",
    });
    scene.parts["d"] = createDefaultPart({
      position: [2, 0, 1],
      color: "#CBD5E1",
      layer: DEFAULT_LAYER_ID,
      material: "metallic",
    });

    const bytes = exportSceneToVox(scene);
    expect(bytes.byteLength).toBeGreaterThan(20);

    const imported = importVoxToScene(bytes, { center: false });
    const parts = Object.values(imported.parts);
    expect(parts).toHaveLength(4);

    const byColor = new Map(parts.map((p) => [p.color.toUpperCase(), p]));
    expect(byColor.get("#FF3366")?.material).toBe("matte");
    expect(byColor.get("#38BDF8")?.material).toBe("glass");
    expect(byColor.get("#FACC15")?.material).toBe("emissive");
    expect(byColor.get("#CBD5E1")?.material).toBe("metallic");

    // Verify relative Y-up vertical height survived Z-up conversion
    const baseY = byColor.get("#FF3366")!.position[1];
    expect(byColor.get("#38BDF8")!.position[1] - baseY).toBe(2);
    expect(byColor.get("#FACC15")!.position[1] - baseY).toBe(1);
  });

  it("throws on invalid non-VOX input", () => {
    expect(() => importVoxToScene(new Uint8Array([1, 2, 3, 4]))).toThrow(
      /Invalid \.vox/
    );
  });
});

describe("LDraw (.ldr / .mpd) codec", () => {
  it("imports standard LEGO bricks, plates, slopes, and MPD sub-models", () => {
    const mpd = [
      "0 FILE main.ldr",
      "1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat",
      "1 14 0 -24 0 1 0 0 0 1 0 0 0 1 3039.dat",
      "1 41 40 -24 0 1 0 0 0 1 0 0 0 1 tower.ldr",
      "0 FILE tower.ldr",
      "1 16 0 0 0 1 0 0 0 1 0 0 0 1 4589.dat",
      "1 71 0 -24 0 1 0 0 0 1 0 0 0 1 3701.dat",
    ].join("\n");

    const scene = importLDrawToScene(mpd, { center: false });
    const parts = Object.values(scene.parts);
    expect(parts).toHaveLength(4);

    const brick = parts.find((p) => p.label === "3001");
    expect(brick?.kind).toBe("cube");
    expect(brick?.scale).toEqual([4, 1, 2]);
    expect(brick?.studs).toBe(true);
    expect(brick?.color).toBe("#B40000");

    const slope = parts.find((p) => p.label === "3039");
    expect(slope?.kind).toBe("wedge");
    expect(slope?.position[1]).toBe(1); // -24 LDU -> +1 Y up

    // Inherited color 16 from parent (41 = Trans Light Blue -> glass)
    const cone = parts.find((p) => p.label === "4589");
    expect(cone?.kind).toBe("cone");
    expect(cone?.material).toBe("glass");

    const beam = parts.find((p) => p.label === "3701");
    expect(beam?.kind).toBe("beam");
    expect(beam?.scale).toEqual([4, 1, 1]);
  });
});

describe("Circuit Netlist codec", () => {
  it("imports a netlist with auto-layout and round-trips pin-to-pin nets", () => {
    const netlist = {
      format: "blocks-netlist" as const,
      version: 1 as const,
      name: "Half Adder",
      components: [
        { ref: "SW1", kind: "switch" },
        { ref: "SW2", kind: "switch" },
        { ref: "U1", kind: "xor_gate" },
        { ref: "U2", kind: "and_gate" },
        { ref: "SUM", kind: "lamp" },
        { ref: "CARRY", kind: "lamp" },
      ],
      nets: [
        { name: "A", from: "SW1.out", to: ["U1.in_a", "U2.in_a"] },
        { name: "B", from: "SW2.out", to: ["U1.in_b", "U2.in_b"] },
        { name: "S", from: "U1.out", to: ["SUM.in"] },
        { name: "C", from: "U2.out", to: ["CARRY.in"] },
      ],
    };

    const scene = importNetlistToScene(netlist);
    expect(Object.keys(scene.parts)).toHaveLength(6);
    expect(Object.keys(scene.wires ?? {})).toHaveLength(6);

    const exported = exportSceneToNetlist(scene, "Half Adder");
    expect(exported.format).toBe("blocks-netlist");
    expect(exported.components).toHaveLength(6);
    expect(exported.nets).toHaveLength(4);

    const netA = exported.nets.find((n) => n.name === "A");
    expect(netA?.from).toBe("SW1.out");
    expect(netA?.to.sort()).toEqual(["U1.in_a", "U2.in_a"]);
  });
});

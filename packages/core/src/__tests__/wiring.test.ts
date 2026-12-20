import { describe, expect, it } from "vitest";
import {
  analyzeWireGraph,
  createDefaultPart,
  createWireSignalSnapshot,
  DEFAULT_LAYER_ID,
  diffWireSignalSnapshots,
  getPartSignalCapabilities,
  wireSignalDeltaIsEmpty,
  wireSignalSnapshotsEqual,
  type Part,
  type Wire,
} from "../index";

const part = (
  kind: string,
  props?: Record<string, unknown>,
  layer = DEFAULT_LAYER_ID
): Part =>
  createDefaultPart({
    position: [0, 0, 0],
    color: "#38BDF8",
    layer,
    kind,
    props,
  });

const wire = (id: string, fromPartId: string, toPartId: string, extra: Partial<Wire> = {}): Wire => ({
  id,
  fromPartId,
  toPartId,
  ...extra,
});

describe("Engineering Lab wiring diagnostics", () => {
  it("classifies signal capabilities across sources, logic, actuators, and automation parts", () => {
    expect(getPartSignalCapabilities(part("switch"))).toMatchObject({
      role: "source",
      hasOutput: true,
      hasInput: false,
    });
    expect(getPartSignalCapabilities(part("lamp"))).toMatchObject({
      role: "actuator",
      hasInput: true,
      hasOutput: false,
      requiresInput: true,
    });
    expect(getPartSignalCapabilities(part("and_gate"))).toMatchObject({
      role: "logic",
      hasInput: true,
      hasOutput: true,
      requiresInput: true,
    });
    expect(getPartSignalCapabilities(part("cube"))).toMatchObject({
      role: "passive",
      hasInput: false,
      hasOutput: false,
    });
    const sensor = getPartSignalCapabilities(part("sensor", { range: 2 }));
    expect(sensor).toMatchObject({
      role: "source",
      hasOutput: true,
      sensor: true,
    });
    // A pusher only requires a wired signal when explicitly configured.
    expect(getPartSignalCapabilities(part("pusher"))).toMatchObject({
      role: "actuator",
      requiresInput: false,
    });
    expect(
      getPartSignalCapabilities(part("pusher", { requiresSignal: true }))
        .requiresInput
    ).toBe(true);
  });

  it("reports a healthy switch -> lamp circuit with no diagnostics", () => {
    const analysis = analyzeWireGraph({
      parts: { sw: part("switch"), lamp: part("lamp") },
      wires: { w1: wire("w1", "sw", "lamp") },
    });
    expect(analysis.diagnostics).toEqual([]);
    expect(analysis.errorCount).toBe(0);
    expect(analysis.components.map((component) => component.id)).toEqual([
      "sw",
      "lamp",
    ]);
  });

  it("accepts engineering sensor -> pusher kits and includes automation components", () => {
    const analysis = analyzeWireGraph({
      parts: {
        feeder: part("feeder"),
        conveyor: part("conveyor"),
        sensor: part("sensor"),
        pusher: part("pusher"),
        collector: part("collector"),
      },
      wires: {
        item: wire("item", "sensor", "pusher", {
          fromPort: "out",
          toPort: "in",
        }),
      },
    });
    expect(analysis.diagnostics).toEqual([]);
    expect(analysis.components.map((component) => component.id)).toEqual(
      expect.arrayContaining([
        "feeder",
        "conveyor",
        "sensor",
        "pusher",
        "collector",
      ])
    );
  });

  it("emits actionable dangling, self, duplicate, port, and direction diagnostics", () => {
    const analysis = analyzeWireGraph({
      parts: {
        sw: part("switch"),
        sw2: part("switch"),
        lamp: part("lamp"),
        gate: part("and_gate"),
      },
      wires: {
        dangling: wire("dangling", "sw", "missing"),
        self: wire("self", "sw", "sw"),
        reversed: wire("reversed", "lamp", "sw2"),
        dupA: wire("dupA", "sw", "lamp"),
        dupB: wire("dupB", "sw", "lamp"),
        badPort: wire("badPort", "sw", "gate", { toPort: "bogus" }),
      },
    });

    const byCode = (code: string) =>
      analysis.diagnostics.filter((diagnostic) => diagnostic.code === code);

    expect(byCode("dangling_endpoint")[0]?.severity).toBe("error");
    expect(byCode("dangling_endpoint")[0]?.action).toMatchObject({
      kind: "remove_wire",
      wireId: "dangling",
    });
    expect(byCode("self_wire")[0]?.partIds).toEqual(["sw"]);
    expect(byCode("reversed_direction")[0]?.action).toMatchObject({
      kind: "reverse_wire",
      wireId: "reversed",
    });
    expect(byCode("duplicate_wire")[0]?.action).toMatchObject({
      kind: "remove_wire",
      wireId: "dupB",
    });
    expect(byCode("invalid_port")[0]).toMatchObject({
      wireIds: ["badPort"],
      action: {
        kind: "update_wire",
        wireId: "badPort",
        patch: { toPort: "in_a" },
      },
    });
  });

  it("flags gate input gaps, unconnected inputs/outputs, and hidden endpoints", () => {
    const analysis = analyzeWireGraph({
      parts: {
        sw: part("switch"),
        gate: part("and_gate"),
        lamp: part("lamp"),
        clock: part("clock", undefined, "hidden"),
      },
      layers: {
        [DEFAULT_LAYER_ID]: { visible: true },
        hidden: { visible: false },
      },
      wires: {
        w1: wire("w1", "sw", "gate", { toPort: "in_a" }),
        hidden: wire("hidden", "clock", "lamp"),
      },
    });

    const codes = analysis.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain("gate_missing_inputs");
    expect(codes).toContain("hidden_endpoint");
    // Lamp is wired (by hidden clock) so only gateway/unconnected outputs remain.
    expect(codes).not.toContain("unconnected_input");
    const gateDiagnostic = analysis.diagnostics.find(
      (diagnostic) => diagnostic.code === "gate_missing_inputs"
    );
    expect(gateDiagnostic?.message).toContain("1/2");

    const standalone = analyzeWireGraph({
      parts: { sw: part("switch"), lamp: part("lamp") },
      wires: {},
    });
    expect(standalone.diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining(["unconnected_output", "unconnected_input"])
    );
    const wireAction = standalone.diagnostics.find(
      (diagnostic) => diagnostic.code === "unconnected_output"
    )?.action;
    expect(wireAction).toMatchObject({ kind: "start_wire", partId: "sw" });
  });

  it("detects sensor condition drift and offers a one-click condition patch", () => {
    const analysis = analyzeWireGraph({
      parts: {
        sensor: part("touch_bumper"),
        lamp: part("lamp"),
      },
      wires: {
        w1: wire("w1", "sensor", "lamp", { fromPort: "out" }),
      },
    });
    const drift = analysis.diagnostics.find(
      (diagnostic) => diagnostic.code === "condition_mismatch"
    );
    expect(drift).toBeDefined();
    expect(drift?.action).toMatchObject({
      kind: "update_wire",
      wireId: "w1",
      patch: {
        condition: {
          mode: "pulse",
          pulseDurationSec: 1,
        },
      },
    });

    const matched = analyzeWireGraph({
      parts: {
        sensor: part("touch_bumper"),
        lamp: part("lamp"),
      },
      wires: {
        w1: wire("w1", "sensor", "lamp", {
          fromPort: "out",
          condition: {
            target: "any",
            mode: "pulse",
            range: 1.6,
            fov: 360,
            pulseDurationSec: 1,
          },
        }),
      },
    });
    expect(matched.diagnostics.some((d) => d.code === "condition_mismatch")).toBe(
      false
    );
  });

  it("flags multiple drivers and feedback loops", () => {
    const multiple = analyzeWireGraph({
      parts: {
        swA: part("switch"),
        swB: part("switch"),
        lamp: part("lamp"),
      },
      wires: {
        w1: wire("w1", "swA", "lamp"),
        w2: wire("w2", "swB", "lamp"),
      },
    });
    expect(
      multiple.diagnostics.find((d) => d.code === "multiple_drivers")?.wireIds
    ).toEqual(["w1", "w2"]);

    const loop = analyzeWireGraph({
      parts: { n1: part("not_gate"), n2: part("not_gate") },
      wires: {
        w1: wire("w1", "n1", "n2", { fromPort: "out", toPort: "in" }),
        w2: wire("w2", "n2", "n1", { fromPort: "out", toPort: "in" }),
      },
    });
    expect(loop.diagnostics.some((d) => d.code === "feedback_loop")).toBe(true);

    const brokenLoop = analyzeWireGraph({
      parts: { n1: part("not_gate"), d1: part("delay") },
      wires: {
        w1: wire("w1", "n1", "d1", { fromPort: "out", toPort: "in" }),
        w2: wire("w2", "d1", "n1", { fromPort: "out", toPort: "in" }),
      },
    });
    expect(
      brokenLoop.diagnostics.find((d) => d.code === "feedback_loop")?.severity
    ).toBe("info");
  });

  it("resolves parts inside assemblies and supports wire arrays", () => {
    const assembly = {
      id: "asm1",
      name: "Assembly",
      parts: {
        sw: { ...part("switch") },
        lamp: { ...part("lamp") },
      },
      transform: {
        position: [0, 0, 0] as [number, number, number],
        quaternion: [0, 0, 0, 1] as [number, number, number, number],
        scale: 1,
      },
      physicsMode: "static" as const,
    };
    const analysis = analyzeWireGraph({
      parts: {},
      assemblies: { asm1: assembly },
      wires: [wire("w1", "sw", "lamp")],
    });
    expect(analysis.diagnostics).toEqual([]);
    expect(analysis.components).toHaveLength(2);
  });

  it("builds deterministic signal snapshots and transition deltas", () => {
    const first = createWireSignalSnapshot(["b", "a", "a"], ["w2"]);
    expect(first).toEqual({ activeSignals: ["a", "b"], activeWires: ["w2"] });
    expect(
      createWireSignalSnapshot(new Set(["a"]), new Set())
    ).toEqual({
      activeSignals: ["a"],
      activeWires: [],
    });
    expect(wireSignalSnapshotsEqual(first, { ...first })).toBe(true);
    const second = createWireSignalSnapshot(["b", "c"], ["w1", "w2"]);
    expect(wireSignalSnapshotsEqual(first, second)).toBe(false);
    const delta = diffWireSignalSnapshots(first, second);
    expect(delta).toEqual({
      risingSignals: ["c"],
      fallingSignals: ["a"],
      risingWires: ["w1"],
      fallingWires: [],
    });
    expect(wireSignalDeltaIsEmpty(delta)).toBe(false);
    expect(wireSignalDeltaIsEmpty(diffWireSignalSnapshots(second, second))).toBe(
      true
    );
  });
});

import { z } from "zod";
import { getPartDefinition } from "./parts";
import type { Assembly, Layer, Part, Wire } from "./schema";

/**
 * Intuitive Trigger -> Action Wiring & Sensor Condition Primitives.
 *
 * Allows 90% of contraptions to be wired with 1 drag ("When -> Do") and
 * zero logic gates by placing lightweight condition config directly on
 * sensors and wires while remaining 100% backward-compatible with v3 scenes.
 */

export const SENSOR_TARGET_MODES = [
  "rival",
  "ground",
  "wall",
  "any",
] as const;

export const SensorTargetModeSchema = z.enum(SENSOR_TARGET_MODES);
export type SensorTargetMode = z.infer<typeof SensorTargetModeSchema>;

export const WIRE_TRIGGER_MODES = [
  "while_active",
  "pulse",
  "toggle",
  "invert",
] as const;

export const WireTriggerModeSchema = z.enum(WIRE_TRIGGER_MODES);
export type WireTriggerMode = z.infer<typeof WireTriggerModeSchema>;

export const SensorConfigSchema = z.object({
  target: SensorTargetModeSchema.optional(),
  mode: WireTriggerModeSchema.optional(),
  range: z.number().positive().max(64).optional(),
  /** Detection cone field-of-view in degrees (360 = omnidirectional sphere) */
  fov: z.number().min(10).max(360).optional(),
  /** Pulse duration in seconds when mode === "pulse" (default 1.0) */
  pulseDurationSec: z.number().positive().max(30).optional(),
  /** Tilt threshold in degrees (for tilt_sensor) */
  tiltAngleDeg: z.number().min(5).max(90).optional(),
  /** Altitude threshold Y (for altitude_sensor) */
  altitudeY: z.number().optional(),
});
export type SensorConfig = z.infer<typeof SensorConfigSchema>;

export const WireConditionSchema = z.object({
  target: SensorTargetModeSchema.optional(),
  mode: WireTriggerModeSchema.optional(),
  range: z.number().positive().max(64).optional(),
  fov: z.number().min(10).max(360).optional(),
  pulseDurationSec: z.number().positive().max(30).optional(),
});
export type WireCondition = z.infer<typeof WireConditionSchema>;

/** Intuitive Trigger part kinds ("When ...") */
export const TRIGGER_PART_KINDS = [
  "proximity_eye",
  "touch_bumper",
  "tilt_sensor",
  "timer_pulse",
  "altitude_sensor",
  "pressure_plate",
  "switch",
  "clock",
  "sensor",
] as const;

export type TriggerPartKind = (typeof TRIGGER_PART_KINDS)[number];

/** Intuitive Action part kinds ("... Do") */
export const ACTION_PART_KINDS = [
  "thruster",
  "piston",
  "motor",
  "turret",
  "launcher",
  "lamp",
  "spawner",
  "fan",
  "pusher",
] as const;

export type ActionPartKind = (typeof ACTION_PART_KINDS)[number];

/** Sensor kinds that render a 3D detection cone/volume */
export const VISUAL_SENSOR_PART_KINDS = [
  "proximity_eye",
  "touch_bumper",
  "tilt_sensor",
  "altitude_sensor",
  "pressure_plate",
] as const;

export const isTriggerPartKind = (kind: string): boolean =>
  (TRIGGER_PART_KINDS as readonly string[]).includes(kind);

export const isActionPartKind = (kind: string): boolean =>
  (ACTION_PART_KINDS as readonly string[]).includes(kind);

export const isVisualSensorPartKind = (kind: string): boolean =>
  (VISUAL_SENSOR_PART_KINDS as readonly string[]).includes(kind);

export interface ResolvedSensorConfig {
  sensorKind: string;
  target: SensorTargetMode;
  mode: WireTriggerMode;
  range: number;
  fov: number;
  pulseDurationSec: number;
  tiltAngleDeg: number;
  altitudeY: number;
}

const DEFAULT_SENSOR_CONFIG_BY_KIND: Record<
  string,
  Partial<ResolvedSensorConfig>
> = {
  proximity_eye: {
    target: "rival",
    mode: "while_active",
    range: 6.5,
    fov: 70,
    pulseDurationSec: 1.0,
  },
  touch_bumper: {
    target: "any",
    mode: "pulse",
    range: 1.6,
    fov: 360,
    pulseDurationSec: 1.0,
  },
  tilt_sensor: {
    target: "ground",
    mode: "while_active",
    range: 1.5,
    fov: 360,
    tiltAngleDeg: 25,
  },
  altitude_sensor: {
    target: "ground",
    mode: "while_active",
    range: 2.5,
    fov: 360,
    altitudeY: 2.5,
  },
  pressure_plate: {
    target: "any",
    mode: "while_active",
    range: 1.4,
    fov: 360,
  },
  sensor: {
    target: "any",
    mode: "while_active",
    range: 1,
    fov: 80,
  },
};

/**
 * Resolves normalized sensor configuration from a part's `props` and kind defaults.
 */
export const getPartSensorConfig = (
  part: Pick<Part, "kind" | "props">
): ResolvedSensorConfig => {
  const defaults = DEFAULT_SENSOR_CONFIG_BY_KIND[part.kind] ?? {};
  const props = part.props ?? {};

  const target =
    typeof props.target === "string" &&
    (SENSOR_TARGET_MODES as readonly string[]).includes(props.target)
      ? (props.target as SensorTargetMode)
      : defaults.target ?? "any";

  const mode =
    typeof props.mode === "string" &&
    (WIRE_TRIGGER_MODES as readonly string[]).includes(props.mode)
      ? (props.mode as WireTriggerMode)
      : defaults.mode ?? "while_active";

  const rawRange =
    typeof props.range === "number"
      ? props.range
      : typeof props.triggerRadius === "number"
        ? props.triggerRadius
        : defaults.range ??
          (part.kind === "sensor" ? 1 : 3.5);

  const rawFov =
    typeof props.fov === "number" ? props.fov : defaults.fov ?? 360;

  const pulseDurationSec =
    typeof props.pulseDurationSec === "number" && props.pulseDurationSec > 0
      ? props.pulseDurationSec
      : defaults.pulseDurationSec ?? 1.0;

  const tiltAngleDeg =
    typeof props.tiltAngleDeg === "number"
      ? props.tiltAngleDeg
      : defaults.tiltAngleDeg ?? 25;

  const altitudeY =
    typeof props.altitudeY === "number"
      ? props.altitudeY
      : defaults.altitudeY ?? 2.5;

  return {
    sensorKind: part.kind,
    target,
    mode,
    range: Math.max(0.5, Math.min(64, rawRange)),
    fov: Math.max(10, Math.min(360, rawFov)),
    pulseDurationSec,
    tiltAngleDeg,
    altitudeY,
  };
};

export interface SmartWireBinding {
  fromPartId: string;
  toPartId: string;
  fromPort?: string;
  toPort?: string;
  condition?: WireCondition;
  color: string;
}

export const WIRE_MODE_COLORS: Record<WireTriggerMode, string> = {
  while_active: "#06B6D4",
  pulse: "#F59E0B",
  toggle: "#10B981",
  invert: "#F43F5E",
};

/**
 * Smart 1-drag "When -> Do" port binder.
 *
 * - Automatically normalizes direction if the user drags from an Action onto a Trigger
 *   (so dragging either way connects Trigger -> Action with zero friction).
 * - Picks the smart default output port ("out") and first open signal input port
 *   ("in", "in_a", "in_b", or "trigger") without requiring a pin-picker dialog.
 * - Inherits default trigger condition from the source sensor if present.
 */
export const resolveSmartWirePorts = (
  sourcePartId: string,
  sourcePart: Pick<Part, "kind" | "color" | "props">,
  targetPartId: string,
  targetPart: Pick<Part, "kind" | "color" | "props">,
  existingWires: readonly Wire[] = []
): SmartWireBinding => {
  let fromPartId = sourcePartId;
  let fromPart = sourcePart;
  let toPartId = targetPartId;
  let toPart = targetPart;

  const srcDef = getPartDefinition(sourcePart.kind);
  const dstDef = getPartDefinition(targetPart.kind);

  const srcHasOut =
    isTriggerPartKind(sourcePart.kind) ||
    Boolean(srcDef.ports?.some((p) => p.kind === "signal_out"));
  const dstHasOut =
    isTriggerPartKind(targetPart.kind) ||
    Boolean(dstDef.ports?.some((p) => p.kind === "signal_out"));
  const srcIsPureInput = !srcHasOut && isActionPartKind(sourcePart.kind);
  const dstIsPureOutput = dstHasOut && !isActionPartKind(targetPart.kind);

  if (srcIsPureInput && dstIsPureOutput) {
    fromPartId = targetPartId;
    fromPart = targetPart;
    toPartId = sourcePartId;
    toPart = sourcePart;
  }

  const fromDef = getPartDefinition(fromPart.kind);
  const toDef = getPartDefinition(toPart.kind);

  const outPort =
    fromDef.ports?.find((p) => p.kind === "signal_out")?.id ??
    (isTriggerPartKind(fromPart.kind) ? "out" : undefined);

  const inPorts = (toDef.ports ?? []).filter((p) => p.kind === "signal_in");
  let inPort: string | undefined;
  if (inPorts.length > 0) {
    const usedToPorts = new Set(
      existingWires
        .filter((w) => w.toPartId === toPartId && w.toPort)
        .map((w) => w.toPort!)
    );
    const openPort = inPorts.find((p) => !usedToPorts.has(p.id));
    inPort = (openPort ?? inPorts[0])?.id;
  } else if (isActionPartKind(toPart.kind)) {
    inPort = "trigger";
  }

  let condition: WireCondition | undefined;
  if (isVisualSensorPartKind(fromPart.kind)) {
    const sensorCfg = getPartSensorConfig(fromPart);
    condition = {
      target: sensorCfg.target,
      mode: sensorCfg.mode,
      range: sensorCfg.range,
      fov: sensorCfg.fov,
      ...(sensorCfg.mode === "pulse"
        ? { pulseDurationSec: sensorCfg.pulseDurationSec }
        : {}),
    };
  }

  const modeColor = condition?.mode
    ? WIRE_MODE_COLORS[condition.mode]
    : undefined;

  return {
    fromPartId,
    toPartId,
    ...(outPort ? { fromPort: outPort } : {}),
    ...(inPort ? { toPort: inPort } : {}),
    ...(condition ? { condition } : {}),
    color: modeColor ?? fromPart.color ?? "#06B6D4",
  };
};

export interface WireSignalState {
  prevRaw: boolean;
  toggled: boolean;
  pulseRemainingSec: number;
}

export const createWireSignalState = (): WireSignalState => ({
  prevRaw: false,
  toggled: false,
  pulseRemainingSec: 0,
});

/**
 * Pure deterministic evaluator for Trigger -> Action wire modes:
 * - `while_active`: HIGH whenever source sensor is active
 * - `pulse`: rising edge latches HIGH for `pulseDurationSec` (default 1.0s)
 * - `toggle`: each rising edge flips latched state ON/OFF
 * - `invert`: logical NOT of source sensor
 */
export const evaluateWireMode = (
  rawActive: boolean,
  mode: WireTriggerMode | undefined,
  state: WireSignalState,
  dt: number,
  pulseDurationSec = 1.0
): boolean => {
  const risingEdge = rawActive && !state.prevRaw;
  state.prevRaw = rawActive;

  switch (mode ?? "while_active") {
    case "invert":
      return !rawActive;
    case "toggle": {
      if (risingEdge) {
        state.toggled = !state.toggled;
      }
      return state.toggled;
    }
    case "pulse": {
      if (risingEdge) {
        state.pulseRemainingSec = Math.max(0.05, pulseDurationSec);
      } else if (state.pulseRemainingSec > 0) {
        state.pulseRemainingSec = Math.max(0, state.pulseRemainingSec - dt);
      }
      return state.pulseRemainingSec > 0;
    }
    case "while_active":
    default:
      return rawActive;
  }
};

// ── Engineering Lab Signal Diagnostics, Snapshots & Trace Helpers ─────────────

const LOGIC_GATE_REQUIRED_INPUTS: Record<string, number> = {
  and_gate: 2,
  or_gate: 2,
  xor_gate: 2,
  not_gate: 1,
};

const LOGIC_GATE_KINDS = new Set(Object.keys(LOGIC_GATE_REQUIRED_INPUTS));

const INTERACTIVE_SIGNAL_KINDS = new Set(["switch", "spawner", "launcher"]);

const ENGINEERING_AUTOMATION_KINDS = new Set([
  "feeder",
  "conveyor",
  "sensor",
  "pusher",
  "collector",
]);

export type SignalComponentRole =
  | "source"
  | "logic"
  | "actuator"
  | "passive";

export interface PartSignalCapabilities {
  role: SignalComponentRole;
  hasInput: boolean;
  hasOutput: boolean;
  inputPorts: readonly string[];
  outputPorts: readonly string[];
  requiresInput: boolean;
  sensor: boolean;
  interactive: boolean;
}

/**
 * Describes how a part participates in the signal graph (source / logic /
 * actuator / passive), including its typed signal ports and whether an idle
 * input is considered a wiring problem.
 */
export const getPartSignalCapabilities = (
  part: Pick<Part, "kind" | "props">
): PartSignalCapabilities => {
  const def = getPartDefinition(part.kind);
  const defaultProps = def.defaultProps ?? {};
  const props = part.props ?? {};
  const readProp = (key: string): unknown =>
    props[key] !== undefined ? props[key] : defaultProps[key];

  const ports = def.ports ?? [];
  const inputPorts = ports
    .filter((port) => port.kind === "signal_in")
    .map((port) => port.id);
  const outputPorts = ports
    .filter((port) => port.kind === "signal_out")
    .map((port) => port.id);
  const signalRoleProp = readProp("signalRole");
  const isGateOrDelay =
    LOGIC_GATE_KINDS.has(part.kind) || part.kind === "delay";
  const hasOutput =
    isTriggerPartKind(part.kind) ||
    part.kind === "sensor" ||
    outputPorts.length > 0 ||
    signalRoleProp === "output" ||
    signalRoleProp === "logic" ||
    isGateOrDelay;
  const hasInput =
    isActionPartKind(part.kind) ||
    inputPorts.length > 0 ||
    signalRoleProp === "input" ||
    signalRoleProp === "logic" ||
    isGateOrDelay;

  let role: SignalComponentRole = "passive";
  if (hasInput && hasOutput) {
    role = "logic";
  } else if (hasOutput) {
    role = "source";
  } else if (hasInput) {
    role = "actuator";
  }

  let requiresInput = false;
  if (role === "logic") {
    requiresInput = true;
  } else if (role === "actuator") {
    const needsSignal = readProp("needsSignal");
    if (part.kind === "thruster" || part.kind === "spinner") {
      requiresInput = needsSignal !== false;
    } else if (part.kind === "turret" || part.kind === "fan") {
      requiresInput = needsSignal === true;
    } else if (part.kind === "pusher") {
      requiresInput = readProp("requiresSignal") === true;
    } else {
      requiresInput = true;
    }
  }

  return {
    role,
    hasInput,
    hasOutput,
    inputPorts,
    outputPorts,
    requiresInput,
    sensor: isVisualSensorPartKind(part.kind) || part.kind === "sensor",
    interactive: INTERACTIVE_SIGNAL_KINDS.has(part.kind),
  };
};

export type WireDiagnosticSeverity = "error" | "warning" | "info";

export type WireDiagnosticCode =
  | "dangling_endpoint"
  | "self_wire"
  | "duplicate_wire"
  | "reversed_direction"
  | "source_has_no_output"
  | "target_has_no_input"
  | "invalid_port"
  | "hidden_endpoint"
  | "multiple_drivers"
  | "gate_missing_inputs"
  | "unconnected_input"
  | "unconnected_output"
  | "condition_mismatch"
  | "feedback_loop";

export type WireDiagnosticActionKind =
  | "select_part"
  | "remove_wire"
  | "update_wire"
  | "reverse_wire"
  | "start_wire";

export type WirePatch = Partial<
  Pick<Wire, "fromPort" | "toPort" | "kind" | "condition" | "label" | "color">
>;

export interface WireDiagnosticAction {
  kind: WireDiagnosticActionKind;
  label: string;
  partId?: string;
  wireId?: string;
  patch?: WirePatch;
}

export interface WireDiagnostic {
  id: string;
  code: WireDiagnosticCode;
  severity: WireDiagnosticSeverity;
  title: string;
  message: string;
  suggestion?: string;
  partIds: string[];
  wireIds: string[];
  action?: WireDiagnosticAction;
}

export interface WireGraphComponent {
  id: string;
  kind: string;
  label: string;
  definitionLabel: string;
  capabilities: PartSignalCapabilities;
  layerVisible: boolean;
  incomingWireIds: string[];
  outgoingWireIds: string[];
}

export interface WireGraphAnalysis {
  components: WireGraphComponent[];
  diagnostics: WireDiagnostic[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
}

export interface WireGraphAnalysisInput {
  parts: Record<string, Part>;
  wires?: Record<string, Wire> | readonly Wire[];
  assemblies?: Record<string, Assembly>;
  layers?: Record<string, Pick<Layer, "visible">>;
}

const conditionFromSensorConfig = (cfg: ResolvedSensorConfig): WireCondition => ({
  target: cfg.target,
  mode: cfg.mode,
  range: cfg.range,
  fov: cfg.fov,
  ...(cfg.mode === "pulse"
    ? { pulseDurationSec: cfg.pulseDurationSec }
    : {}),
});

const collectWireList = (
  input: WireGraphAnalysisInput["wires"]
): Wire[] => {
  if (!input) return [];
  if (Array.isArray(input)) return [...input];
  return Object.values(input as Record<string, Wire>);
};

/**
 * Static, deterministic wire graph analysis for the Engineering Lab debugger.
 * Produces actionable diagnostics without mutating the scene and resolves wires
 * that target parts inside Assemblies.
 */
export const analyzeWireGraph = (
  input: WireGraphAnalysisInput
): WireGraphAnalysis => {
  const partEntries = new Map<string, Part>();
  for (const [id, part] of Object.entries(input.parts)) {
    if (part) partEntries.set(id, part);
  }
  for (const assembly of Object.values(input.assemblies ?? {})) {
    for (const [id, part] of Object.entries(assembly.parts)) {
      if (part && !partEntries.has(id)) partEntries.set(id, part);
    }
  }

  const wireList = collectWireList(input.wires);
  const incomingByPart = new Map<string, Wire[]>();
  const outgoingByPart = new Map<string, Wire[]>();
  for (const wire of wireList) {
    if (partEntries.has(wire.fromPartId)) {
      const list = outgoingByPart.get(wire.fromPartId) ?? [];
      list.push(wire);
      outgoingByPart.set(wire.fromPartId, list);
    }
    if (partEntries.has(wire.toPartId)) {
      const list = incomingByPart.get(wire.toPartId) ?? [];
      list.push(wire);
      incomingByPart.set(wire.toPartId, list);
    }
  }

  const capabilitiesById = new Map<string, PartSignalCapabilities>();
  const getCapabilities = (id: string, part: Part) => {
    let capabilities = capabilitiesById.get(id);
    if (!capabilities) {
      capabilities = getPartSignalCapabilities(part);
      capabilitiesById.set(id, capabilities);
    }
    return capabilities;
  };

  const isLayerVisible = (part: Part): boolean =>
    input.layers?.[part.layer]?.visible !== false;

  const labelOf = (partId: string): string => {
    const part = partEntries.get(partId);
    if (!part) return partId;
    return part.label?.trim() || getPartDefinition(part.kind).label;
  };

  const makeDiagnostic = (
    diagnostic: Omit<WireDiagnostic, "id"> & { id?: string }
  ): WireDiagnostic => ({
    ...diagnostic,
    id: diagnostic.id ?? diagnostic.code,
  });

  const diagnostics: WireDiagnostic[] = [];
  const seenWireKeys = new Map<string, string>();
  const driverGroups = new Map<
    string,
    { toPartId: string; port: string; wires: Wire[] }
  >();

  const wireKeyOf = (wire: Wire): string =>
    [
      wire.fromPartId,
      wire.fromPort ?? "",
      wire.toPartId,
      wire.toPort ?? "",
      wire.kind ?? "signal",
    ].join("|");

  for (const wire of wireList) {
    const fromPart = partEntries.get(wire.fromPartId);
    const toPart = partEntries.get(wire.toPartId);

    if (!fromPart || !toPart) {
      const missing = !fromPart ? wire.fromPartId : wire.toPartId;
      const danglingSide = !fromPart ? "source" : "target";
      diagnostics.push(
        makeDiagnostic({
          id: `dangling_endpoint:${wire.id}`,
          code: "dangling_endpoint",
          severity: "error",
          title: "Wire points to a missing part",
          message: `Wire ${wire.id} has a missing ${danglingSide} part (${missing}). It will never transmit a signal.`,
          suggestion: "Remove the broken wire or reconnect it to a valid part.",
          partIds: [wire.fromPartId, wire.toPartId].filter((id) =>
            partEntries.has(id)
          ),
          wireIds: [wire.id],
          action: {
            kind: "remove_wire",
            wireId: wire.id,
            label: "Remove wire",
          },
        })
      );
      continue;
    }

    if (wire.fromPartId === wire.toPartId) {
      diagnostics.push(
        makeDiagnostic({
          id: `self_wire:${wire.id}`,
          code: "self_wire",
          severity: "error",
          title: "Wire loops back to the same part",
          message: `${labelOf(wire.fromPartId)} is wired to itself, which cannot drive a useful signal.`,
          suggestion: "Connect the output to a different component's input.",
          partIds: [wire.fromPartId],
          wireIds: [wire.id],
          action: {
            kind: "remove_wire",
            wireId: wire.id,
            label: "Remove wire",
          },
        })
      );
      continue;
    }

    const wireKey = wireKeyOf(wire);
    const duplicateOf = seenWireKeys.get(wireKey);
    if (duplicateOf) {
      diagnostics.push(
        makeDiagnostic({
          id: `duplicate_wire:${wire.id}`,
          code: "duplicate_wire",
          severity: "warning",
          title: "Duplicate wire detected",
          message: `Wire ${wire.id} duplicates wire ${duplicateOf} between the same ports (${labelOf(wire.fromPartId)} → ${labelOf(wire.toPartId)}).`,
          suggestion: "Keep one wire per port connection to avoid redundant drivers.",
          partIds: [wire.fromPartId, wire.toPartId],
          wireIds: [wire.id, duplicateOf],
          action: {
            kind: "remove_wire",
            wireId: wire.id,
            label: "Remove duplicate",
          },
        })
      );
      continue;
    }
    seenWireKeys.set(wireKey, wire.id);

    const fromCap = getCapabilities(wire.fromPartId, fromPart);
    const toCap = getCapabilities(wire.toPartId, toPart);
    const reversed = !fromCap.hasOutput && toCap.hasOutput;

    if (reversed) {
      diagnostics.push(
        makeDiagnostic({
          id: `reversed_direction:${wire.id}`,
          code: "reversed_direction",
          severity: "error",
          title: "Wire direction is reversed",
          message: `${labelOf(wire.fromPartId)} has no signal output, while ${labelOf(wire.toPartId)} can emit one. Signals flow from outputs to inputs.`,
          suggestion: `Reverse the wire to connect ${labelOf(wire.toPartId)} → ${labelOf(wire.fromPartId)}.`,
          partIds: [wire.fromPartId, wire.toPartId],
          wireIds: [wire.id],
          action: {
            kind: "reverse_wire",
            wireId: wire.id,
            label: "Reverse wire",
          },
        })
      );
    } else if (!fromCap.hasOutput) {
      diagnostics.push(
        makeDiagnostic({
          id: `source_has_no_output:${wire.id}`,
          code: "source_has_no_output",
          severity: "error",
          title: "Source part cannot emit a signal",
          message: `${labelOf(wire.fromPartId)} has no signal output, so this wire will always stay LOW.`,
          suggestion:
            "Start the wire from a switch, sensor, clock, or logic gate output.",
          partIds: [wire.fromPartId, wire.toPartId],
          wireIds: [wire.id],
          action: {
            kind: "remove_wire",
            wireId: wire.id,
            label: "Remove wire",
          },
        })
      );
    }

    if (!toCap.hasInput) {
      diagnostics.push(
        makeDiagnostic({
          id: `target_has_no_input:${wire.id}`,
          code: "target_has_no_input",
          severity: "error",
          title: "Target part has no signal input",
          message: `${labelOf(wire.toPartId)} does not accept an incoming signal, so it will ignore this wire.`,
          suggestion:
            "Connect to a lamp, actuator, logic gate, or delay input instead.",
          partIds: [wire.fromPartId, wire.toPartId],
          wireIds: [wire.id],
          action: {
            kind: "remove_wire",
            wireId: wire.id,
            label: "Remove wire",
          },
        })
      );
    }

    // Validate typed ports when supplied. Trigger sources may omit physical
    // port definitions (smart binder uses "out"), and action sinks accept
    // implicit "trigger"/"in" ports.
    const fromDef = getPartDefinition(fromPart.kind);
    const toDef = getPartDefinition(toPart.kind);
    if (wire.fromPort) {
      const fromPortDef = fromDef.ports?.find(
        (port) => port.id === wire.fromPort
      );
      const implicitTriggerOut =
        !fromPortDef &&
        isTriggerPartKind(fromPart.kind) &&
        wire.fromPort === "out";
      if (!fromPortDef && !implicitTriggerOut) {
        const suggestedPort =
          fromCap.outputPorts[0] ??
          (isTriggerPartKind(fromPart.kind) ? "out" : undefined);
        diagnostics.push(
          makeDiagnostic({
            id: `invalid_port:from:${wire.id}`,
            code: "invalid_port",
            severity: "error",
            title: "Unknown output port",
            message: `${labelOf(wire.fromPartId)} has no output port "${wire.fromPort}".`,
            suggestion: suggestedPort
              ? `Use port "${suggestedPort}" instead.`
              : "Remove the explicit output port or wire from a valid output.",
            partIds: [wire.fromPartId],
            wireIds: [wire.id],
            ...(suggestedPort
              ? {
                  action: {
                    kind: "update_wire" as const,
                    wireId: wire.id,
                    patch: { fromPort: suggestedPort },
                    label: `Use ${suggestedPort}`,
                  },
                }
              : {
                  action: {
                    kind: "select_part" as const,
                    partId: wire.fromPartId,
                    label: "Select source",
                  },
                }),
          })
        );
      } else if (fromPortDef && fromPortDef.kind !== "signal_out") {
        diagnostics.push(
          makeDiagnostic({
            id: `invalid_port:from_kind:${wire.id}`,
            code: "invalid_port",
            severity: "error",
            title: "Output port is not a signal pin",
            message: `${labelOf(wire.fromPartId)}.${wire.fromPort} is a ${fromPortDef.kind} port, not a signal output.`,
            suggestion: "Wire from a signal_out port instead.",
            partIds: [wire.fromPartId],
            wireIds: [wire.id],
            action: {
              kind: "select_part",
              partId: wire.fromPartId,
              label: "Select source",
            },
          })
        );
      }
    }
    if (wire.toPort) {
      const toPortDef = toDef.ports?.find((port) => port.id === wire.toPort);
      const implicitActionInput =
        !toPortDef &&
        isActionPartKind(toPart.kind) &&
        (wire.toPort === "trigger" || wire.toPort === "in");
      if (!toPortDef && !implicitActionInput) {
        const suggestedPort =
          toCap.inputPorts[0] ??
          (isActionPartKind(toPart.kind) ? "trigger" : undefined);
        diagnostics.push(
          makeDiagnostic({
            id: `invalid_port:to:${wire.id}`,
            code: "invalid_port",
            severity: "error",
            title: "Unknown input port",
            message: `${labelOf(wire.toPartId)} has no input port "${wire.toPort}".`,
            suggestion: suggestedPort
              ? `Use port "${suggestedPort}" instead.`
              : "Remove the explicit input port or target a valid input.",
            partIds: [wire.toPartId],
            wireIds: [wire.id],
            ...(suggestedPort
              ? {
                  action: {
                    kind: "update_wire" as const,
                    wireId: wire.id,
                    patch: { toPort: suggestedPort },
                    label: `Use ${suggestedPort}`,
                  },
                }
              : {
                  action: {
                    kind: "select_part" as const,
                    partId: wire.toPartId,
                    label: "Select target",
                  },
                }),
          })
        );
      } else if (toPortDef && toPortDef.kind !== "signal_in") {
        diagnostics.push(
          makeDiagnostic({
            id: `invalid_port:to_kind:${wire.id}`,
            code: "invalid_port",
            severity: "error",
            title: "Input port is not a signal pin",
            message: `${labelOf(wire.toPartId)}.${wire.toPort} is a ${toPortDef.kind} port, not a signal input.`,
            suggestion: "Wire to a signal_in port instead.",
            partIds: [wire.toPartId],
            wireIds: [wire.id],
            action: {
              kind: "select_part",
              partId: wire.toPartId,
              label: "Select target",
            },
          })
        );
      }
    }

    if (!isLayerVisible(fromPart) || !isLayerVisible(toPart)) {
      const hiddenPartId = !isLayerVisible(fromPart)
        ? wire.fromPartId
        : wire.toPartId;
      diagnostics.push(
        makeDiagnostic({
          id: `hidden_endpoint:${wire.id}`,
          code: "hidden_endpoint",
          severity: "warning",
          title: "Wire endpoint is on a hidden layer",
          message: `${labelOf(hiddenPartId)} is on a hidden layer, so this wire is hidden and its part will not simulate.`,
          suggestion: "Show the layer or move the part to a visible layer.",
          partIds: [wire.fromPartId, wire.toPartId],
          wireIds: [wire.id],
          action: {
            kind: "select_part",
            partId: hiddenPartId,
            label: "Select hidden part",
          },
        })
      );
    }

    const driverKey = `${wire.toPartId}\u0000${wire.toPort ?? "default"}`;
    const group = driverGroups.get(driverKey);
    if (group) {
      group.wires.push(wire);
    } else {
      driverGroups.set(driverKey, {
        toPartId: wire.toPartId,
        port: wire.toPort ?? "default",
        wires: [wire],
      });
    }

    if (fromCap.sensor) {
      const cfg = getPartSensorConfig(fromPart);
      const wireMode = wire.condition?.mode ?? "while_active";
      const pulseDurationMismatch =
        wireMode === "pulse" &&
        cfg.mode === "pulse" &&
        Math.abs(
          (wire.condition?.pulseDurationSec ?? 1.0) - cfg.pulseDurationSec
        ) > 0.001;
      if (wireMode !== cfg.mode || pulseDurationMismatch) {
        const nextCondition = conditionFromSensorConfig(cfg);
        diagnostics.push(
          makeDiagnostic({
            id: `condition_mismatch:${wire.id}`,
            code: "condition_mismatch",
            severity: "warning",
            title: "Wire trigger mode is out of sync",
            message: `${labelOf(wire.fromPartId)} is set to ${cfg.mode}, but this wire uses ${wireMode}. The wire condition overrides the sensor's mode in simulation.`,
            suggestion: `Match the wire condition to ${cfg.mode}.`,
            partIds: [wire.fromPartId, wire.toPartId],
            wireIds: [wire.id],
            action: {
              kind: "update_wire",
              wireId: wire.id,
              patch: { condition: nextCondition },
              label: `Match ${cfg.mode}`,
            },
          })
        );
      }
    }
  }

  for (const group of driverGroups.values()) {
    if (group.wires.length <= 1) continue;
    const wireIds = group.wires.map((wire) => wire.id);
    diagnostics.push(
      makeDiagnostic({
        id: `multiple_drivers:${group.toPartId}:${group.port}`,
        code: "multiple_drivers",
        severity: "warning",
        title: "Multiple drivers share one input",
        message: `${labelOf(group.toPartId)} port "${group.port}" receives ${group.wires.length} wires. Their signals are OR-combined unless one is removed.`,
        suggestion:
          "Use separate input ports (for example in_a / in_b) or remove unintended drivers.",
        partIds: [group.toPartId],
        wireIds,
        action: {
          kind: "select_part",
          partId: group.toPartId,
          label: "Inspect drivers",
        },
      })
    );
  }

  const componentIds = new Set<string>();
  for (const [id, part] of partEntries) {
    const cap = getCapabilities(id, part);
    if (
      cap.role !== "passive" ||
      incomingByPart.has(id) ||
      outgoingByPart.has(id) ||
      ENGINEERING_AUTOMATION_KINDS.has(part.kind)
    ) {
      componentIds.add(id);
    }
  }

  const roleRank: Record<SignalComponentRole, number> = {
    source: 0,
    logic: 1,
    actuator: 2,
    passive: 3,
  };

  const components: WireGraphComponent[] = Array.from(componentIds)
    .map((id) => {
      const part = partEntries.get(id)!;
      const def = getPartDefinition(part.kind);
      return {
        id,
        kind: part.kind,
        label: part.label?.trim() || def.label,
        definitionLabel: def.label,
        capabilities: getCapabilities(id, part),
        layerVisible: isLayerVisible(part),
        incomingWireIds: (incomingByPart.get(id) ?? []).map(
          (wire) => wire.id
        ),
        outgoingWireIds: (outgoingByPart.get(id) ?? []).map(
          (wire) => wire.id
        ),
      };
    })
    .sort((a, b) => {
      const rankDiff =
        roleRank[a.capabilities.role] - roleRank[b.capabilities.role];
      if (rankDiff !== 0) return rankDiff;
      const labelDiff = a.label.localeCompare(b.label);
      return labelDiff !== 0 ? labelDiff : a.id.localeCompare(b.id);
    });

  for (const component of components) {
    const { capabilities: cap, id } = component;
    const incoming = component.incomingWireIds;
    const outgoing = component.outgoingWireIds;
    const required = LOGIC_GATE_REQUIRED_INPUTS[component.kind];

    if (required !== undefined && incoming.length < required) {
      const missing = required - incoming.length;
      diagnostics.push(
        makeDiagnostic({
          id: `gate_missing_inputs:${id}`,
          code: "gate_missing_inputs",
          severity: "warning",
          title: `${component.definitionLabel} needs ${required === 1 ? "1 input" : "2 inputs"}`,
          message: `${component.label} has ${incoming.length}/${required} input wire${incoming.length === 1 ? "" : "s"} connected. Its output stays LOW until ${missing} more ${missing === 1 ? "input is" : "inputs are"} wired.`,
          suggestion:
            "Wire a switch, sensor, clock, or upstream logic output into this gate.",
          partIds: [id],
          wireIds: incoming,
          action: {
            kind: "select_part",
            partId: id,
            label: "Select gate",
          },
        })
      );
    } else if (
      required === undefined &&
      cap.hasInput &&
      cap.requiresInput &&
      incoming.length === 0
    ) {
      diagnostics.push(
        makeDiagnostic({
          id: `unconnected_input:${id}`,
          code: "unconnected_input",
          severity: "warning",
          title: `${component.definitionLabel} has no input signal`,
          message:
            component.kind === "lamp"
              ? `${component.label} has no incoming wire and will stay OFF.`
              : `${component.label} waits for an input signal but has no incoming wire, so it will never activate.`,
          suggestion: "Wire a trigger, sensor, or logic output to this input.",
          partIds: [id],
          wireIds: [],
          action: {
            kind: "select_part",
            partId: id,
            label: "Select component",
          },
        })
      );
    }

    if (cap.hasOutput && outgoing.length === 0) {
      diagnostics.push(
        makeDiagnostic({
          id: `unconnected_output:${id}`,
          code: "unconnected_output",
          severity: "info",
          title: `${component.definitionLabel} output is not wired`,
          message: `${component.label} can emit a signal, but no outgoing wire is connected.`,
          suggestion: "Wire it to an action, lamp, or logic input.",
          partIds: [id],
          wireIds: [],
          action: {
            kind: "start_wire",
            partId: id,
            label: "Wire from here",
          },
        })
      );
    }
  }

  // Detect directed feedback loops and note whether a delay/toggle breaks them.
  const adjacency = new Map<string, Set<string>>();
  for (const wire of wireList) {
    if (
      !partEntries.has(wire.fromPartId) ||
      !partEntries.has(wire.toPartId) ||
      wire.fromPartId === wire.toPartId
    ) {
      continue;
    }
    const targets = adjacency.get(wire.fromPartId) ?? new Set<string>();
    targets.add(wire.toPartId);
    adjacency.set(wire.fromPartId, targets);
  }

  const visitColor = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seenCycles = new Set<string>();
  const visit = (node: string) => {
    visitColor.set(node, 1);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      const color = visitColor.get(next) ?? 0;
      if (color === 1) {
        const startIndex = stack.indexOf(next);
        if (startIndex >= 0) {
          const cycle = stack.slice(startIndex);
          const key = [...cycle].sort().join("|");
          if (!seenCycles.has(key)) {
            seenCycles.add(key);
            cycles.push(cycle);
          }
        }
      } else if (color === 0) {
        visit(next);
      }
    }
    stack.pop();
    visitColor.set(node, 2);
  };
  for (const node of adjacency.keys()) {
    if ((visitColor.get(node) ?? 0) === 0) visit(node);
  }

  for (const cycle of cycles) {
    const cycleSet = new Set(cycle);
    const hasBreaker =
      cycle.some((id) => {
        const kind = partEntries.get(id)?.kind;
        return kind === "delay" || kind === "clock" || kind === "timer_pulse";
      }) ||
      wireList.some(
        (wire) =>
          wire.condition?.mode === "toggle" &&
          cycleSet.has(wire.fromPartId) &&
          cycleSet.has(wire.toPartId)
      );
    const path = [...cycle, cycle[0]!].map(labelOf).join(" → ");
    const firstPartId = cycle[0]!;
    const cycleWireIds = wireList
      .filter(
        (wire) =>
          cycleSet.has(wire.fromPartId) && cycleSet.has(wire.toPartId)
      )
      .map((wire) => wire.id);
    diagnostics.push(
      makeDiagnostic({
        id: `feedback_loop:${[...cycle].sort().join(",")}`,
        code: "feedback_loop",
        severity: hasBreaker ? "info" : "warning",
        title: hasBreaker ? "Feedback loop with timing element" : "Feedback loop detected",
        message: hasBreaker
          ? `Signal loop detected: ${path}. A delay, clock, or toggle wire inside the loop breaks the cycle.`
          : `Signal loop detected: ${path}. Logic gates without a delay or toggle can oscillate rapidly.`,
        suggestion: hasBreaker
          ? "This loop is intentional if you want latching or periodic behavior."
          : "Insert a Delay or set one wire to Toggle mode to stabilize the loop.",
        partIds: cycle,
        wireIds: cycleWireIds,
        action: {
          kind: "select_part",
          partId: firstPartId,
          label: "Inspect loop",
        },
      })
    );
  }

  const errorCount = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  ).length;
  const warningCount = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "warning"
  ).length;
  const infoCount = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "info"
  ).length;

  return {
    components,
    diagnostics,
    errorCount,
    warningCount,
    infoCount,
  };
};

export interface WireSignalSnapshot {
  activeSignals: string[];
  activeWires: string[];
}

const toSortedIdArray = (
  values: ReadonlySet<string> | readonly string[] | undefined
): string[] => {
  if (!values) return [];
  const unique = new Set<string>();
  for (const value of values) unique.add(value);
  return Array.from(unique).sort();
};

export const createWireSignalSnapshot = (
  activeSignals?: ReadonlySet<string> | readonly string[],
  activeWires?: ReadonlySet<string> | readonly string[]
): WireSignalSnapshot => ({
  activeSignals: toSortedIdArray(activeSignals),
  activeWires: toSortedIdArray(activeWires),
});

export const wireSignalSnapshotsEqual = (
  a: WireSignalSnapshot,
  b: WireSignalSnapshot
): boolean => {
  if (
    a.activeSignals.length !== b.activeSignals.length ||
    a.activeWires.length !== b.activeWires.length
  ) {
    return false;
  }
  for (let i = 0; i < a.activeSignals.length; i += 1) {
    if (a.activeSignals[i] !== b.activeSignals[i]) return false;
  }
  for (let i = 0; i < a.activeWires.length; i += 1) {
    if (a.activeWires[i] !== b.activeWires[i]) return false;
  }
  return true;
};

export interface WireSignalDelta {
  risingSignals: string[];
  fallingSignals: string[];
  risingWires: string[];
  fallingWires: string[];
}

const diffSortedIds = (
  previous: readonly string[],
  next: readonly string[]
): { added: string[]; removed: string[] } => {
  const prevSet = new Set(previous);
  const nextSet = new Set(next);
  const added: string[] = [];
  const removed: string[] = [];
  for (const id of next) {
    if (!prevSet.has(id)) added.push(id);
  }
  for (const id of previous) {
    if (!nextSet.has(id)) removed.push(id);
  }
  return { added, removed };
};

export const diffWireSignalSnapshots = (
  previous: WireSignalSnapshot | null | undefined,
  next: WireSignalSnapshot
): WireSignalDelta => {
  const prev = previous ?? { activeSignals: [], activeWires: [] };
  const signalDiff = diffSortedIds(prev.activeSignals, next.activeSignals);
  const wireDiff = diffSortedIds(prev.activeWires, next.activeWires);
  return {
    risingSignals: signalDiff.added,
    fallingSignals: signalDiff.removed,
    risingWires: wireDiff.added,
    fallingWires: wireDiff.removed,
  };
};

export const wireSignalDeltaIsEmpty = (delta: WireSignalDelta): boolean =>
  delta.risingSignals.length === 0 &&
  delta.fallingSignals.length === 0 &&
  delta.risingWires.length === 0 &&
  delta.fallingWires.length === 0;

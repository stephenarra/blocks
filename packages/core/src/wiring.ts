import { z } from "zod";
import { getPartDefinition } from "./parts";
import type { Part, Wire } from "./schema";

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
        : defaults.range ?? 3.5;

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
